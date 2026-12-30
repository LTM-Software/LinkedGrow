import { companyKey } from "./briefs";
import { createHash } from "node:crypto";
import type { InStatement, Row } from "@libsql/client";
import { db } from "@/lib/db";
import { encrypt, decrypt } from "@/lib/encryption";
import {
  balance,
  day,
  HunterError,
  maxCredits,
  normalized,
  reveal,
  search,
  sectorNames,
  type Candidate,
  type Contact,
  type Sector,
} from "./hunter";
import { validText, type Stage } from "./types";

const client = db.$client;
const seal = (v: unknown) => encrypt(JSON.stringify(v));
const unpack = <T>(value: unknown): T => JSON.parse(decrypt(String(value))) as T;
const digest = (...parts: string[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const sql = (sql: string, ...args: (number | string | null)[]): InStatement => ({ sql, args });
const exec = (...params: Parameters<typeof sql>) => client.execute(sql(...params));
const single = async (...params: Parameters<typeof sql>) =>
  (await exec(...params)).rows[0] as Row | undefined;
const invalid = () =>
  new HunterError("La operación no está disponible. Actualizá el panel e intentá de nuevo.");
type Scan = { pages: number; rows: number; results: number; after: string };
type Progress = Partial<Record<Sector, Scan>>;
const progress = (row?: Row): Progress => JSON.parse(String(row?.pages ?? "{}"));
const searchState = (owner: string) => single("SELECT * FROM sdr_search WHERE owner=?", owner);
function monthStart(now: number) {
  const local = new Date(now - 3 * 3600000);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1, 3);
}

export async function overview(owner: string, page = 0) {
  const now = Date.now(),
    cutoff = now - 30 * day;
  const row = await searchState(owner);
  const scans = progress(row);
  const queued = await exec(
    "SELECT sector,COUNT(*) AS n FROM sdr_candidates WHERE owner=? GROUP BY sector",
    owner,
  );
  const counts = await exec(
    "SELECT sector,COUNT(*) AS n,SUM(CASE WHEN captured>=? AND verified>=? AND stage<>'descartado' THEN 1 ELSE 0 END) AS ok FROM sdr_verified WHERE owner=? GROUP BY sector",
    monthStart(now),
    cutoff,
    owner,
  );
  const employers = Number(
    (
      await single(
        "SELECT COUNT(DISTINCT company_id) AS n FROM sdr_verified WHERE owner=? AND captured>=? AND verified>=? AND stage<>'descartado'",
        owner,
        monthStart(now),
        cutoff,
      )
    )?.n ?? 0,
  );
  const coverage = Number(
    (await single("SELECT COUNT(DISTINCT company_id) AS n FROM sdr_candidates WHERE owner=?", owner))
      ?.n ?? 0,
  );
  const sectors = sectorNames.map((name) => ({
    name,
    read: scans[name]?.rows ?? 0,
    total: scans[name]?.results ?? null,
    candidates: Number(queued.rows.find((q) => q.sector === name)?.n ?? 0),
    accepted: Number(counts.rows.find((c) => c.sector === name)?.ok ?? 0),
  }));
  const contacts = (
    await exec(
      "SELECT v.id,v.stage,v.payload,v.verified,l.prospect,v.company_id FROM sdr_verified v LEFT JOIN sdr_review_link l ON l.owner=v.owner AND v.id=l.contact WHERE v.owner=? ORDER BY (l.prospect IS NOT NULL) DESC,v.captured DESC,v.id LIMIT 20 OFFSET ?",
      owner,
      page * 20,
    )
  ).rows.map((r) => ({
    ...unpack<Contact>(r.payload),
    id: String(r.id),
    reviewId: r.prospect ? String(r.prospect) : "",
    stage: String(r.stage) as Stage,
    current: Number(r.verified) >= cutoff,
  }));
  const siblings = await exec(
    "SELECT company_id,payload FROM sdr_verified WHERE owner=? AND stage<>'descartado' AND verified>=? AND company_id IN (SELECT company_id FROM sdr_verified WHERE owner=? AND id IN (" +
      (contacts.map(() => "?").join(",") || "NULL") +
      "))",
    owner,
    cutoff,
    owner,
    ...contacts.map((c) => c.id),
  );
  const seen = new Map<string, number>();
  for (const r of siblings.rows) {
    const c = unpack<Contact>(r.payload);
    const title = String(r.company_id) + ":" + normalized(c.title);
    seen.set(title, (seen.get(title) ?? 0) + 1);
  }
  return {
    sectors,
    employers,
    coverage,
    contacts: contacts.map((c) => ({
      ...c,
      similar: (seen.get(companyKey(owner, c.domain) + ":" + normalized(c.title)) ?? 0) > 1,
    })),
    page,
    total: counts.rows.reduce((n, c) => n + Number(c.n), 0),
    connected: !!row?.credential,
    phase: String(row?.phase ?? "offline"),
    last: Number(row?.updated ?? 0),
    problem: row?.problem ? String(row.problem) : "",
    allowance: Number(row?.allowance ?? 0),
    balance: Number(row?.balance ?? 0),
    spent: Number(row?.spent ?? 0),
    reserved: Number(row?.reserved ?? 0),
    goal: 10000,
    limit: maxCredits,
    accepted: sectors.reduce((total, s) => total + s.accepted, 0),
  };
}
export type Overview = Awaited<ReturnType<typeof overview>>;

export async function command(owner: string, input: Record<string, unknown>) {
  const { action, key, credits, id, stage, prior } = input;
  if (
    action === "stage" &&
    validText(id, 64) &&
    /^[a-f0-9]{64}$/.test(id) &&
    validText(stage, 20) &&
    validText(prior, 20) &&
    ["pendiente", "revisado", "descartado"].includes(stage)
  ) {
    if (
      !(
        await exec(
          "UPDATE sdr_verified SET stage=? WHERE owner=? AND id=? AND stage=? AND NOT EXISTS(SELECT 1 FROM sdr_review_link l WHERE l.owner=sdr_verified.owner AND l.contact=sdr_verified.id)",
          stage,
          owner,
          id,
          prior,
        )
      ).rowsAffected
    )
      throw invalid();
    return;
  }
  if (action === "connect" && validText(key, 256) && /^[A-Za-z0-9_-]{24,256}$/.test(key)) {
    const available = await balance(key);
    const res = await exec(
      "INSERT INTO sdr_search(owner,credential,phase,balance) VALUES(?,?,'preview',?) ON CONFLICT(owner) DO UPDATE SET credential=excluded.credential,balance=excluded.balance,phase='preview',pages='{}',next_at=0,problem=NULL WHERE credential IS NULL AND reserved=0 AND lease<=?",
      owner,
      encrypt(key),
      available,
      Date.now(),
    );
    if (!res.rowsAffected) throw invalid();
    return;
  }
  if (action === "survey") {
    const res = await exec(
      "UPDATE sdr_search SET phase='survey',next_at=0,problem=NULL WHERE owner=? AND credential IS NOT NULL AND phase IN ('ready','paused','error','quota') AND reserved=0 AND lease<=?",
      owner,
      Date.now(),
    );
    if (!res.rowsAffected) throw invalid();
    return;
  }
  if (action === "pause") {
    if (
      !(
        await exec(
          "UPDATE sdr_search SET phase='paused' WHERE owner=? AND phase IN ('preview','running','waiting','survey')",
          owner,
        )
      ).rowsAffected
    )
      throw invalid();
    return;
  }
  if (action === "disconnect" || action === "preview") {
    const statement = action === "disconnect" ? "credential=NULL,phase='offline'" : "phase='preview'";
    const res = await client.batch(
      [
        sql(
          "UPDATE sdr_search SET " +
            statement +
            ",pages='{}',next_at=0,problem=NULL WHERE owner=? AND credential IS NOT NULL AND lease<=? AND reserved=0",
          owner,
          Date.now(),
        ),
        sql("DELETE FROM sdr_candidates WHERE owner=? AND status='ready' AND changes()=1", owner),
      ],
      "write",
    );
    if (!res[0].rowsAffected) throw invalid();
    return;
  }
  if (
    action === "start" &&
    typeof credits === "number" &&
    Number.isSafeInteger(credits) &&
    credits > 0 &&
    credits <= maxCredits
  ) {
    // Absolute lifetime ceiling, never an additive grant. A reconnect cannot replenish it.
    const res = await exec(
      "UPDATE sdr_search SET phase='running',allowance=?,problem=NULL,next_at=0 WHERE owner=? AND credential IS NOT NULL AND phase IN ('ready','paused','error','quota','surveyed') AND reserved=0 AND lease<=? AND spent<? AND balance>0",
      credits,
      owner,
      Date.now(),
      credits,
    );
    if (!res.rowsAffected) throw invalid();
    return;
  }
  throw invalid();
}

function nextSector(state: Progress) {
  return sectorNames
    .filter((s) => !state[s] || (state[s].after && state[s].pages < 100))
    .sort((a, b) => (state[a]?.pages ?? 0) - (state[b]?.pages ?? 0))[0];
}
function enqueue(owner: string, c: Candidate) {
  const key = digest(owner, c.domain, normalized(c.name), normalized(c.title));
  return sql(
    "INSERT INTO sdr_candidates(owner,id,company_id,sector,priority,payload) VALUES(?,?,?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET payload=excluded.payload,priority=excluded.priority,sector=excluded.sector WHERE status='ready'",
    owner,
    key,
    digest(owner, c.domain),
    c.sector,
    c.priority,
    seal(c),
  );
}
function accept(owner: string, c: Contact, now: number) {
  return sql(
    "INSERT INTO sdr_verified(owner,id,person,profile,company_id,sector,payload,captured,verified) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
    owner,
    digest(owner, c.email),
    digest(owner, normalized(c.name), c.domain),
    c.profile ? digest(owner, c.profile.toLowerCase().split("/in/")[1].replace(/\/$/, "")) : null,
    digest(owner, c.domain),
    c.sector,
    seal(c),
    now,
    Date.parse(c.date + "T00:00:00Z"),
  );
}

// One non-overlapping page or bounded reveal per tick. Persist an uncertain debit before
// any reveal so a crash or a timeout can never trigger an automatic replay.
export async function runCycle(owner: string) {
  const now = Date.now(),
    lease = now + 150000;
  await exec(
    "UPDATE sdr_search SET phase='error',problem='Lote interrumpido. Verificá el consumo en Hunter antes de continuar.',lease=0 WHERE owner=? AND lease>0 AND lease<=? AND reserved>0",
    owner,
    now,
  );
  const row = await single(
    "UPDATE sdr_search SET lease=? WHERE owner=? AND lease<=? AND next_at<=? AND phase IN ('preview','running','waiting','survey') AND credential IS NOT NULL AND reserved=0 RETURNING *",
    lease,
    owner,
    now,
    now,
  );
  if (!row) return 30000;
  const finish = async (
    phase: string,
    available: number,
    scans: Progress,
    statements: InStatement[] = [],
    charged = 0,
  ) => {
    const updated = Date.now();
    await client.batch(
      [
        ...statements,
        sql(
          "UPDATE sdr_search SET lease=0,phase=CASE WHEN phase='paused' THEN 'paused' ELSE ? END,updated=?,balance=?,pages=?,next_at=?,spent=spent+?,reserved=0,problem=NULL WHERE owner=? AND lease=?",
          phase,
          updated,
          available,
          JSON.stringify(scans),
          phase === "waiting" ? updated + day : 0,
          charged,
          owner,
          lease,
        ),
      ],
      "write",
    );
    return phase === "survey" ? 2000 : 4000;
  };
  try {
    const mode = row.phase === "preview" || row.phase === "survey" ? row.phase : "running";
    const state = row.phase === "waiting" ? ({} as Progress) : progress(row);
    const key = decrypt(String(row.credential));
    const budget = Number(row.allowance) - Number(row.spent);
    const sector = nextSector(state);
    const read = () => Object.values(state).reduce((n, s) => n + s.rows, 0);
    if (mode === "survey" && (!sector || read() >= 10000))
      return await finish("surveyed", Number(row.balance), state);

    const ready = Number(
      (await single("SELECT COUNT(*) AS n FROM sdr_candidates WHERE owner=? AND status='ready'", owner))
        ?.n ?? 0,
    );
    const employers =
      mode === "running"
        ? Number(
            (
              await single(
                "SELECT COUNT(DISTINCT company_id) AS n FROM sdr_candidates c WHERE owner=? AND status='ready' AND NOT EXISTS (SELECT 1 FROM sdr_verified v WHERE v.owner=c.owner AND v.company_id=c.company_id)",
                owner,
              )
            )?.n ?? 0,
          )
        : 0;
    if (sector && (mode !== "running" || !state[sector] || ready < budget * 3 || employers < budget)) {
      const result = await search(key, sector, state[sector]?.after);
      const prior = state[sector];
      state[sector] = {
        pages: (prior?.pages ?? 0) + 1,
        rows: (prior?.rows ?? 0) + result.count,
        results: result.results,
        after: result.next,
      };
      const phase =
        mode === "survey" && (read() >= 10000 || !nextSector(state))
          ? "surveyed"
          : mode === "preview" && sectorNames.every((name) => state[name])
            ? "ready"
            : mode;
      return await finish(
        phase,
        Number(row.balance),
        state,
        result.candidates.map((c) => enqueue(owner, c)),
      );
    }
    if (mode !== "running")
      return await finish(mode === "survey" ? "surveyed" : "ready", Number(row.balance), state);
    if (ready === 0) return await finish("waiting", Number(row.balance), state);
    const available = await balance(key);
    const size = Math.min(10, budget, available);
    if (size <= 0) return await finish("quota", available, state);
    // Prefer unseen employers, then the most relevant role per company across all sectors.
    const picked = (
      await exec(
        "WITH ranked AS (SELECT *,ROW_NUMBER() OVER(PARTITION BY company_id ORDER BY priority DESC,id) AS rank FROM sdr_candidates WHERE owner=? AND status='ready') SELECT id,payload FROM ranked r WHERE rank=1 ORDER BY EXISTS(SELECT 1 FROM sdr_verified v WHERE v.owner=r.owner AND v.company_id=r.company_id), priority DESC,id LIMIT ?",
        owner,
        size,
      )
    ).rows;
    if (!picked.length) return await finish("waiting", available, state);
    const candidates = picked.map((r) => unpack<Candidate>(r.payload));
    const locked = await exec(
      "UPDATE sdr_search SET reserved=? WHERE owner=? AND phase IN ('running','waiting') AND lease=? AND lease>? AND reserved=0 AND spent+?<=allowance",
      candidates.length,
      owner,
      lease,
      Date.now() + 35000,
      candidates.length,
    );
    if (!locked.rowsAffected) {
      await exec("UPDATE sdr_search SET lease=0 WHERE owner=? AND lease=?", owner, lease);
      return 30000;
    }
    const { contacts, charged } = await reveal(key, candidates, now);
    const done = charged >= budget || charged >= available;
    return await finish(
      done ? "quota" : "running",
      available - charged,
      state,
      [
        ...picked.map((r) =>
          sql(
            "UPDATE sdr_candidates SET status='processed',payload=NULL WHERE owner=? AND id=?",
            owner,
            String(r.id),
          ),
        ),
        ...contacts.map((c) => accept(owner, c, now)),
      ],
      charged,
    );
  } catch (e) {
    const problem =
      e instanceof HunterError ? e.message : "No se pudo completar la consulta. Probá de nuevo.";
    await exec(
      "UPDATE sdr_search SET lease=0,phase='error',updated=?,problem=? WHERE owner=? AND lease=?",
      Date.now(),
      problem,
      owner,
      lease,
    );
    return 60000;
  }
}

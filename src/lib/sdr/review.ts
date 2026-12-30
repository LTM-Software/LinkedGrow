import { createHash } from "node:crypto";
import { read, save } from "./store";
import { type Prospect, type RecordView, type Signal, parseSignal, validText } from "./types";

export function shortlist(values: unknown) {
  if (!Array.isArray(values) || !values.length || values.length > 8) return null;
  const batch: Signal[] = [];
  for (const value of values) {
    const parsed = parseSignal(value);
    if (
      !parsed ||
      (batch.length && batch[0].company !== parsed.company) ||
      batch.some((x) => x.profile.toLowerCase() === parsed.profile.toLowerCase())
    )
      return null;
    batch.push(parsed);
  }
  return batch;
}

export async function analyze(owner: string, batch: Signal[]) {
  const key = process.env.SDR_REVIEW_TOKEN;
  if (!key || !/^[a-f0-9]{64}$/.test(key)) return null;
  const now = new Date();
  const items = batch.map((entry) => ({
    id: createHash("sha256")
      .update(JSON.stringify([entry.profile.toLowerCase(), entry.url, entry.evidence]))
      .digest("hex"),
    ...entry,
    step: "found",
    blocked: false,
    score: null,
    reason: null,
    found: entry.sourceDate ? new Date(entry.sourceDate).toISOString() : now.toISOString(),
    updated: Math.floor(now.valueOf() / 1000),
  }));
  // A fresh import cannot replace human edits or reset an existing disposition.
  for (const item of items) {
    const stored = await read<Prospect>(owner, "prospect", item.id);
    if (stored && stored.data.decision !== "manual") return "duplicate";
  }
  const output = await fetch("http://outbound:7332/api/review", {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(106000),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({ version: 1, more: false, items }),
  });
  if (!output.ok) return null;
  const { rows, model } = (await output.json()) as { rows: Prospect[]; model: string };
  if (model !== "claude-opus-5-6" || !Array.isArray(rows) || rows.length !== items.length) return null;
  const prepared = items.map((item, i): Prospect => {
    const row = rows[i];
    if (
      !row ||
      row.id !== item.id ||
      !Array.isArray(row.drafts) ||
      !validText(row.reason, 1200) ||
      !["priorizar", "revisar", "omitir", "manual", "blocked", "weak", "incomplete"].includes(
        row.decision,
      ) ||
      (row.analysis && (!item.evidence.includes(row.analysis.quote) || row.analysis.model !== model)) ||
      (row.drafts.length && (row.drafts.length !== 3 || row.decision !== "priorizar" || !row.analysis))
    )
      throw new Error("Invalid preview");
    return {
      ...batch[i],
      id: item.id,
      decision: row.decision,
      reason: row.reason,
      stage: "pendiente",
      analysis: row.analysis,
      drafts: row.drafts,
      original: row.drafts,
    };
  });
  if (prepared.filter((p) => p.drafts.length).length > 1) return null;
  const results: RecordView[] = [];
  for (const prospect of prepared) {
    const old = await read<Prospect>(owner, "prospect", prospect.id);
    if (old && (old.data.decision !== "manual" || old.data.stage !== "pendiente")) return "duplicate";
    const revision = await save(owner, "prospect", prospect.id, prospect, old?.revision ?? 0);
    if (!revision) return "duplicate";
    results.push({ ...prospect, revision });
  }
  return results;
}

export async function demo() {
  try {
    const response = await fetch("http://outbound:7332/api/status", {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return null;
    const { rows } = (await response.json()) as { rows: Prospect[] };
    return rows.map(
      (row): RecordView => ({
        ...row,
        profile: "",
        stage: "pendiente",
        revision: 0,
        sourceDate: "",
        roleSource: "",
        caution: "",
        kind: "post",
      }),
    );
  } catch {
    return null;
  }
}

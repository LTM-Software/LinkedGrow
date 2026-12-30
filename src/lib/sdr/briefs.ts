import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { encrypt, decrypt } from "@/lib/encryption";
import { HunterError, day, normalized, type Contact } from "./hunter";
import {
  publicSource,
  validText,
  type Draft,
  type Prospect,
  type Opportunity,
  parseSignal,
} from "./types";

export const companyKey = (owner: string, domain: string) =>
  createHash("sha256")
    .update(JSON.stringify([owner, domain]))
    .digest("hex");
const client = db.$client;
type Brief = {
  domain: string;
  role: string;
  source: string;
  evidence: string;
  caution: string;
  reason: string;
  topic: string;
  opening: string;
  followSubject: string;
  followUp: string;
  note: string;
};
const limits: Record<keyof Brief, number> = {
  domain: 253,
  role: 140,
  source: 2000,
  evidence: 1300,
  caution: 440,
  reason: 680,
  topic: 65,
  opening: 720,
  followSubject: 65,
  followUp: 430,
  note: 275,
};
function isBrief(input: unknown): input is Brief {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const b = input as Brief;
  return (
    (Object.keys(limits) as (keyof Brief)[]).every((k) => validText(b[k], limits[k], 3)) &&
    /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(b.domain) &&
    publicSource(b.source) &&
    b.evidence.length >= 20 &&
    normalized(b.role).length >= 4 &&
    ![b.topic, b.followSubject].some((v) => /[\n\r]/.test(v)) &&
    ![b.opening, b.followUp, b.note, b.topic, b.followSubject].some((v) =>
      /[<>@{}]|https?:|www\.|\r/i.test(v),
    )
  );
}

// Match role phrases as complete words. Never break a tie with arbitrary provider order.
export function chooseContact<T extends Pick<Contact, "title">>(candidates: T[], role: string) {
  const tag = " " + normalized(role) + " ";
  const matching = candidates.filter((c) => (" " + normalized(c.title) + " ").includes(tag));
  return matching.length === 1 ? matching[0] : null;
}

export function matchArticle(person: Contact, news: Opportunity[]) {
  if (!person.profile) return null;
  const firm = normalized(person.company);
  if (
    firm.length < 5 ||
    /^(grupo|laboratorios|industria|argentina|transporte|logistica|alimentos|industrial|servicios|analytical)$/.test(
      firm,
    )
  )
    return null;
  const article = news.find((item) => (" " + normalized(item.title) + " ").includes(" " + firm + " "));
  if (!article) return null;
  return parseSignal({
    name: person.name,
    title: person.title,
    company: person.company,
    profile: person.profile,
    kind: "company",
    url: article.url,
    evidence: article.title,
    sourceDate: article.sourceDate,
    roleSource: person.profile,
    caution:
      "Coincidencia por empresa en el titular. Confirmar sede y función actual. El correo verificado no acredita autoridad de compra.",
  });
}

// A direct profile or authored post can disambiguate a repeated job title.
// A share by an unrelated employee is never an identity match.
export function sourceIdentity(url: string) {
  const u = new URL(url);
  if (!/^(?:[a-z]{2}\.|www\.)?linkedin\.com$/i.test(u.hostname)) return "";
  return (
    /^\/in\/([\w%-]+)\/?$/.exec(u.pathname)?.[1] ??
    /^\/posts\/([a-zA-Z0-9%-]+)_/.exec(u.pathname)?.[1] ??
    ""
  ).toLowerCase();
}

// Import research by company and function, never contacts or recipients. Recheck eligibility
// at the point of writing. Protect existing drafts, including edited and discarded ones.
export async function prepareBriefs(
  owner: string,
  input: unknown,
  origin: "research" | "news" = "research",
) {
  if (
    !Array.isArray(input) ||
    !input.length ||
    input.length > 24 ||
    !input.every(isBrief) ||
    new Set(input.map((b) => b.domain)).size !== input.length
  )
    throw new HunterError("Revisá la evidencia del lote.");
  let added = 0;
  const now = Date.now();
  for (const b of input as Brief[]) {
    const firm = companyKey(owner, b.domain);
    const { rows } = await client.execute({
      sql: "SELECT id,payload FROM sdr_verified WHERE owner=? AND company_id=? AND verified>=? AND stage='pendiente' LIMIT 101",
      args: [owner, firm, now - 30 * day],
    });
    if (rows.length > 100) continue;
    const group = rows.map((r) => ({
      ...(JSON.parse(decrypt(String(r.payload))) as Contact),
      id: String(r.id),
    }));
    const slug = sourceIdentity(b.source);
    const c = chooseContact(
      slug ? group.filter((x) => x.profile && sourceIdentity(x.profile) === slug) : group,
      b.role,
    );
    if (!c || c.domain !== b.domain) continue;
    const key = createHash("sha256")
      .update(JSON.stringify(["review", owner, c.id, b.source]))
      .digest("hex");
    const first = c.name.split(/\s+/)[0];
    const drafts: Draft[] = [
      { channel: "Email", day: 0, subject: b.topic, body: "Hola " + first + ", " + b.opening },
      ...(c.profile
        ? [
            {
              channel: "LinkedIn" as const,
              day: 3,
              subject: null,
              body: "Hola " + first + ", " + b.note,
            },
          ]
        : []),
      { channel: "Email", day: 6, subject: b.followSubject, body: first + ", " + b.followUp },
    ];
    const card: Prospect = {
      id: key,
      name: c.name,
      company: c.company,
      profile: c.profile,
      title: c.title,
      kind: slug && new URL(b.source).pathname.startsWith("/posts/") ? "post" : "company",
      sourceDate: "",
      roleSource: c.profile,
      url: b.source,
      evidence: b.evidence,
      decision: "priorizar",
      stage: "pendiente",
      reason: b.reason,
      caution: b.caution,
      drafts,
      original: drafts,
      origin,
      workEmail: c.email,
      verifiedOn: c.date,
    };
    const result = await client.batch(
      [
        {
          sql: "INSERT INTO sdr_review_link(owner,contact,company_id,prospect) SELECT owner,id,company_id,? FROM sdr_verified WHERE owner=? AND id=? AND verified>=? AND stage='pendiente' ON CONFLICT DO NOTHING",
          args: [key, owner, c.id, now - 30 * day],
        },
        {
          sql: "INSERT INTO sdr_private(owner,kind,id,payload,updated) SELECT ?,'prospect',?,?,? WHERE changes()=1",
          args: [owner, key, encrypt(JSON.stringify(card)), now],
        },
      ],
      "write",
    );
    added += result[1].rowsAffected;
  }
  return added;
}

export function newsBrief(contact: Contact, news: Opportunity[]): Brief | null {
  const signal = matchArticle(contact, news);
  if (!signal) return null;
  const title = normalized(contact.title);
  const article = normalized(signal.evidence);
  if (
    !/\b(inaugur\w*|ampli\w*|moderniz\w*|invirtio|automatiz\w*|expansion|abre|instal\w*|constru\w*)\b/.test(
      article,
    ) ||
    /\b(cierre|freno|susp\w*|despid\w*|rechaz\w*|denunci\w*|judicial|accidente|paraliz\w*)\b/.test(
      article,
    )
  )
    return null;
  const warehouse = /\b(distribucion|logistic\w*|deposito|almacen\w*)\b/.test(article);
  if (
    warehouse
      ? !/\b(logistic\w*|deposito|warehouse|distribucion|almacen\w*)\b/.test(title)
      : !/\b(plant|planta|produccion|production|manufactur\w*)\b/.test(title)
  )
    return null;
  return {
    domain: contact.domain,
    role: contact.title,
    source: signal.url,
    evidence: signal.evidence,
    caution: signal.caution,
    reason: warehouse
      ? "El puesto está ligado al flujo del depósito. Confirmar que tiene a cargo el sitio de la noticia."
      : "El cargo se relaciona con la operación de planta. Confirmar si trabaja en la sede mencionada.",
    topic: warehouse ? "Cambios en el despacho" : "Cambios de turno",
    opening: warehouse
      ? "leí la nota sobre " +
        contact.company +
        " en " +
        news.find((n) => n.url === signal.url)?.source +
        ". Cuando cambia una entrega con el pedido ya armado, ¿cómo se entera quien está en el muelle? En LTM conectamos esos cambios con la preparación del pedido."
      : "leí la nota sobre " +
        contact.company +
        " en " +
        news.find((n) => n.url === signal.url)?.source +
        ". ¿Cómo le llega al turno siguiente lo que quedó pendiente de cada orden? En LTM trabajamos en conectar esos partes con el plan de producción.",
    note: warehouse
      ? "si cambia un pedido que ya pasó a preparación, ¿quién coordina el cambio con despacho? Estoy viendo ese circuito desde LTM."
      : "desde LTM trabajamos con equipos de producción. Una consulta, ¿quién coordina los cambios de prioridad entre turnos?",
    followSubject: warehouse ? "Una excepción en muelle" : "Pendientes por orden",
    followUp: warehouse
      ? "un ejemplo concreto sería marcar el bulto afectado y dejar el resto del despacho listo. ¿Les serviría ver cómo se resuelve ese caso?"
      : "pensaba en algo puntual. Que al recibir una orden abierta se vea qué falta fabricar y qué la frenó. ¿Ese dato lo sigue tu equipo?",
  };
}

let lastScan = "";
export async function matchNews(owner: string, news: Opportunity[], checkedAt: number) {
  if (!news.length) return;
  const row = (
    await client.execute({
      sql: "SELECT MAX(captured) AS latest FROM sdr_verified WHERE owner=?",
      args: [owner],
    })
  ).rows[0];
  const stamp = owner + ":" + checkedAt + ":" + String(row?.latest);
  if (!row?.latest || stamp === lastScan) return;
  const byDomain = new Map<string, Brief | null>();
  let after = "";
  for (;;) {
    const page = await client.execute({
      sql: "SELECT v.id,v.payload FROM sdr_verified v WHERE v.owner=? AND v.stage='pendiente' AND v.id>? AND v.verified>=? AND NOT EXISTS (SELECT 1 FROM sdr_review_link l WHERE l.company_id=v.company_id AND l.owner=v.owner) ORDER BY v.id LIMIT 200",
      args: [owner, after, Date.now() - 30 * day],
    });
    for (const r of page.rows) {
      after = String(r.id);
      const contact = JSON.parse(decrypt(String(r.payload))) as Contact;
      const b = newsBrief(contact, news);
      if (b) byDomain.set(b.domain, byDomain.has(b.domain) ? null : b);
    }
    if (page.rows.length < 200) break;
  }
  const briefs = Array.from(byDomain.values()).filter((b) => b !== null && isBrief(b));
  for (let i = 0; i < briefs.length; i += 24)
    await prepareBriefs(owner, briefs.slice(i, i + 24), "news");
  lastScan = stamp;
}

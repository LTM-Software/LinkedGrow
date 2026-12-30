export type Provider = "google" | "linkedin";
export const providers = ["google", "linkedin"] as const;
export const origin = "http://127.0.0.1:13031";
export const callback = (provider: Provider) => origin + "/api/prospeccion/callback/" + provider;
export const providerName = { google: "Gmail", linkedin: "LinkedIn" };
export type Connection = {
  provider: Provider;
  configured: boolean;
  identity?: string;
  expires?: number;
};
export type Draft = { channel: "Email" | "LinkedIn"; day: number; subject: string | null; body: string };
export type Stage = "pendiente" | "revisado" | "descartado";
export type Signal = {
  name: string;
  company: string;
  title: string;
  profile: string;
  kind: "company" | "post";
  url: string;
  evidence: string;
  sourceDate: string;
  roleSource: string;
  caution: string;
};
export type Prospect = Signal & {
  origin?: "research" | "news";
  workEmail?: string;
  verifiedOn?: string;
  id: string;
  decision: string;
  reason: string;
  stage: Stage;
  analysis?: { buyer: string; quote: string; role: string; model: string };
  drafts: Draft[];
  original?: Draft[];
};
export type RecordView = Prospect & { revision: number };

export function validText(value: unknown, max: number, min = 1): value is string {
  return (
    typeof value === "string" &&
    value.length <= max &&
    value.trim().length >= min &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)
  );
}
export function publicSource(value: unknown): value is string {
  if (!validText(value, 2000)) return false;
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) &&
      !/\.(?:local|internal|localhost|lan)$/i.test(u.hostname) &&
      u.pathname.length > 1
    );
  } catch {
    return false;
  }
}

export function parseSignal(raw: unknown): Signal | null {
  if (!raw || typeof raw !== "object") return null;
  const { name, company, title, profile, kind, url, evidence, sourceDate, roleSource, caution } =
    raw as Record<string, unknown>;
  if (
    !validText(name, 160) ||
    !validText(company, 160) ||
    !validText(title, 180) ||
    !validText(profile, 500) ||
    !/^https:\/\/(?:[a-z]{2}\.|www\.)?linkedin\.com\/in\/[\w%-]+\/?$/i.test(profile) ||
    !publicSource(url) ||
    (roleSource !== "" && !publicSource(roleSource)) ||
    (kind !== "company" && kind !== "post") ||
    (kind === "post" && !/^https:\/\/(?:www\.)?linkedin\.com\/(?:posts|feed\/update)\//i.test(url)) ||
    !validText(evidence, 1800, 15) ||
    !validText(caution, 500, 0) ||
    !validText(sourceDate, 10, 0)
  )
    return null;
  if (sourceDate) {
    const date = new Date(sourceDate);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(sourceDate) ||
      !Number.isFinite(date.valueOf()) ||
      date.toISOString().slice(0, 10) !== sourceDate ||
      date.valueOf() > Date.now()
    )
      return null;
  }
  return {
    name: name.trim(),
    title: title.trim(),
    company: company.trim(),
    kind,
    url,
    evidence: evidence.trim(),
    profile: profile
      .replace(/^https:\/\/(?:[a-z]{2}\.|www\.)?linkedin\.com/i, "https://www.linkedin.com")
      .replace(/\/$/, ""),
    sourceDate,
    roleSource,
    caution: caution.trim(),
  };
}

// An edit changes text only. No new channels, recipients, dates or executable fields.
export function editProspect(current: Prospect, stage: unknown, edits: unknown): Prospect | null {
  if (stage !== "pendiente" && stage !== "revisado" && stage !== "descartado") return null;
  if (!Array.isArray(edits) || edits.length !== current.drafts.length) return null;
  const drafts: Draft[] = [];
  for (const [index, original] of current.drafts.entries()) {
    const next = edits[index];
    if (
      !next ||
      !validText(next.body, 2500) ||
      (original.subject === null
        ? next.subject !== null
        : !validText(next.subject, 160) || /[\r\n]/.test(next.subject))
    )
      return null;
    drafts.push({ ...original, body: next.body.trim(), subject: next.subject?.trim() ?? null });
  }
  return { ...current, stage, drafts };
}

export type Opportunity = {
  url: string;
  title: string;
  source: string;
  sourceDate: string;
  role: string;
};
export type News = { available: number; checkedAt: number; items: Opportunity[] };

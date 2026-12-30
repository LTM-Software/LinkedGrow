import { validText } from "./types";

// Hunter's industry_ids.json. Location refers to the employer, not the person's residence.
export const sectors = {
  Industria: [25, 54, 23, 142, 65, 521, 504, 743, 146, 117, 55, 135, 147, 807, 112, 852, 26, 1029, 3223],
  Logística: [116, 87, 92, 93, 3222, 3229, 95],
  Agro: [201, 63, 256, 64, 66, 709, 481, 1250],
  Laboratorios: [2069, 15, 12, 3238],
} as const;
export type Sector = keyof typeof sectors;
export const sectorNames = Object.keys(sectors) as Sector[];
export const maxCredits = 50;
export const day = 86400000;
export class HunterError extends Error {}
export function normalized(s: string) {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
export function fit(job: string) {
  const role = normalized(job);
  if (
    /\b(sales|venta\w*|consult\w*|comercial\w*|marketing|rrhh|human\w*|recruit\w*|talent\w*|assistant|asistente|auxiliar|analista|analyst|estudiante|junior|former|ex|intern|pasante|administrative|financ\w*|legal|executive assistant|customer|representante|account manager|business development|retirado|retired)\b/.test(
      role,
    )
  )
    return 0;
  const leads =
    /\b(jef[ea]|gerent[ea]|responsable|director[ae]?|directora|vicepresidente|head|chief|manager|vp|lider|lead|superintendente)\b/.test(
      role,
    );
  if (
    /\bcoo\b/.test(role) ||
    (leads &&
      /\b(operacion\w*|operativ\w*|operations?|operating|produccion|industria\w*|manufactur\w*|production|plant[as]?|fabrica|supply chain|logistic\w*|abastecimiento|distribucion|warehouse|almacen\w*|depositos?|wms)\b/.test(
        role,
      ))
  )
    return 100;
  if (
    /\b(cio|cto)\b/.test(role) ||
    (leads &&
      /\b(it|ti|sistemas|tecnologi\w*|technology|informatic\w*|information|erp|sap|transformacion digital|digital transformation|automatizacion|automation|calidad|quality|mantenimiento|maintenance|procesos|mejora continua|ingenieria|engineering|compras|procurement)\b/.test(
        role,
      ))
  )
    return 80;
  return /\b(ceo|director general|gerente general|managing director|general manager|chief executive officer|presidente)\b/.test(
    role,
  )
    ? 60
    : 0;
}

type RecordData = Record<string, unknown>;
function obj(v: unknown): RecordData {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as RecordData) : {};
}
const isDomain = (s: unknown): s is string =>
  validText(s, 253) &&
  /^(?:[a-z\d][a-z\d-]{0,62}\.)+[a-z]{2,}$/i.test(s) &&
  !/(^|\.)(gmail|live|hotmail|outlook|icloud|yahoo|protonmail|proton|aol|msn|me|fibertel|speedy|arnet|ltmsoftware|ltmsoluciones)\./i.test(
    s,
  );
export function preview(input: unknown, sector: Sector) {
  const {
    reveal_handle: handle,
    position: title,
    domain,
    company_name: company,
    name,
    type,
    verification,
    full_name_exists,
    linkedin_exists,
    decision_maker,
  } = obj(input);
  if (
    type !== "personal" ||
    !isDomain(domain) ||
    !validText(name, 160, 2) ||
    !validText(title, 180, 2) ||
    !validText(company, 160, 2) ||
    !validText(handle, 4096) ||
    full_name_exists !== true ||
    obj(verification).status !== "valid"
  )
    return null;
  const priority = fit(title);
  if (!priority) return null;
  return {
    handle,
    name,
    title,
    domain: domain.toLowerCase(),
    company,
    sector,
    priority: priority + (linkedin_exists ? 6 : 0) + (decision_maker ? 3 : 0),
  };
}
export type Candidate = NonNullable<ReturnType<typeof preview>>;
export function verified(input: unknown, c: Candidate, now: number) {
  const {
    reveal_handle,
    email,
    first_name,
    last_name,
    domain,
    position,
    verification,
    type,
    linkedin_url,
    outcome,
    provenance,
  } = obj(input);
  const { date, status } = obj(verification);
  if (
    reveal_handle !== c.handle ||
    type !== "personal" ||
    !isDomain(domain) ||
    domain.toLowerCase() !== c.domain ||
    !["revealed", "already_revealed"].includes(String(outcome)) ||
    !validText(position, 180) ||
    !fit(position) ||
    !validText(first_name, 80, 2) ||
    !validText(last_name, 80, 2) ||
    ![first_name, last_name].every(
      (v) => /^[\p{L}\p{M}'’ .-]+$/u.test(v) && v.replace(/[^\p{L}]/gu, "").length >= 2,
    ) ||
    !validText(email, 254) ||
    !/^[a-z0-9_+.'-]{1,64}@[a-z0-9.-]+$/i.test(email) ||
    email.split("@")[1].toLowerCase() !== c.domain ||
    status !== "valid" ||
    !validText(date, 10) ||
    !/^\d{4}-\d\d-\d\d$/.test(date)
  )
    return null;
  const time = Date.parse(date + "T00:00:00Z");
  if (
    !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 10) !== date ||
    time > now ||
    time < now - 30 * day
  )
    return null;
  const local = email.split("@")[0].toLowerCase();
  if (
    /^(info|hello|hola|general|office|rrhh|personal|administracion|sistemas?|admin|marketing|ventas?|comercial|purchasing|contacto?|logistica|compras|sales|soporte|support|produccion|operaciones|gerencia|calidad|recepcion|atencion|consultas|it|noreply|facturacion)(?:\d|[.+_-]|$)/.test(
      local,
    ) ||
    local.includes("..")
  )
    return null;
  const profile =
    validText(linkedin_url, 500) &&
    /^https:\/\/(?:[a-z]{2}\.|www\.)?linkedin\.com\/in\/[\w%-]+\/?$/i.test(linkedin_url)
      ? linkedin_url
      : "";
  return {
    name: first_name.trim() + " " + last_name.trim(),
    title: position,
    company: c.company,
    domain: c.domain,
    profile,
    email: email.toLowerCase(),
    sector: c.sector,
    date,
    provenance:
      provenance === "found" ? "Público" : provenance === "inferred" ? "Inferido" : "Sin detalle",
  };
}
export type Contact = NonNullable<ReturnType<typeof verified>>;

async function request(
  key: string,
  path: "account" | "search" | "reveal",
  params = "",
  handles?: string[],
) {
  const result = await fetch("http://local-web:8091/hunter/" + path + params, {
    method: path === "account" ? "GET" : "POST",
    headers: { "X-API-KEY": key, "Content-Type": "application/json" },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
    body: handles ? JSON.stringify({ handles }) : undefined,
  });
  if (!result.ok)
    throw new HunterError(
      (
        {
          400: "Hunter rechazó los filtros.",
          401: "Revisá la clave de Hunter.",
          402: "Hunter requiere otro plan.",
          403: "Hunter no habilitó esta operación.",
          429: "Hunter informó un límite de uso.",
        } as Record<number, string>
      )[result.status] ?? "Hunter no disponible (" + result.status + ").",
    );
  const json = obj(await result.json());
  return { data: json.data, meta: obj(json.meta) };
}
export async function balance(key: string) {
  const account = obj((await request(key, "account")).data);
  if (!validText(account.plan_name, 70) || !/^free(?: plan)?$/i.test(account.plan_name.trim()))
    throw new HunterError("La prueba solo admite cuentas Free de Hunter.");
  const requests = obj(account.requests);
  const remaining = obj(requests.credits).remaining ?? obj(requests.searches).remaining;
  if (typeof remaining !== "number" || !Number.isFinite(remaining) || remaining < 0)
    throw new HunterError("No se pudo confirmar el saldo gratuito.");
  return Math.floor(remaining);
}

export async function search(key: string, sector: Sector, cursor?: string) {
  const params = new URLSearchParams({
    location: "AR",
    industry: sectors[sector].join(","),
    type: "personal",
    verification_status: "valid",
    required_field: "full_name,position",
    limit: "100",
    ...(cursor ? { search_after: cursor } : {}),
  });
  const { data, meta } = await request(key, "search", "?" + params);
  const { location, industry } = obj(meta.params);
  if (
    !Array.isArray(data) ||
    data.length > 100 ||
    typeof meta.results !== "number" ||
    !Array.isArray(location) ||
    location.length !== 1 ||
    location[0] !== "AR" ||
    !Array.isArray(industry) ||
    !industry.length ||
    industry.some((id) => !(sectors[sector] as readonly number[]).includes(Number(id)))
  )
    throw new HunterError("Hunter no confirmó el país y el sector solicitados.");
  const next = meta.next_search_after;
  if (next != null && next !== "" && (!validText(next, 8192) || next === cursor))
    throw new HunterError("Paginación de Hunter inválida.");
  return {
    count: data.length,
    results: meta.results,
    next: data.length && typeof next === "string" ? next : "",
    candidates: data.flatMap((row) => {
      const c = preview(row, sector);
      return c ? [c] : [];
    }),
  };
}

export async function reveal(key: string, rows: Candidate[], now: number) {
  if (!rows.length || rows.length > maxCredits) throw new HunterError("Lote inválido.");
  const known = new Map(rows.map((row) => [row.handle, row]));
  const { data, meta } = await request(key, "reveal", "", Array.from(known.keys()));
  const charged = meta.credits_charged;
  if (
    !Array.isArray(data) ||
    typeof charged !== "number" ||
    !Number.isSafeInteger(charged) ||
    charged < 0 ||
    charged > rows.length ||
    data.length > rows.length ||
    !Array.isArray(meta.handles) ||
    meta.handles.length !== rows.length ||
    new Set(meta.handles.map((h) => obj(h).handle)).size !== rows.length ||
    !meta.handles.every((h) => known.has(String(obj(h).handle)))
  )
    throw new HunterError("Revisá el consumo de este lote en Hunter.");
  const contacts = data.flatMap((row) => {
    const candidate = known.get(String(obj(row).reveal_handle));
    const person = candidate && verified(row, candidate, now);
    return person ? [person] : [];
  });
  return { contacts, charged };
}

import { NextResponse } from "next/server";
import { ownerId, sameSite } from "@/lib/sdr/auth";
import { analyze, shortlist } from "@/lib/sdr/review";
import { read, remove, save, listProspects } from "@/lib/sdr/store";
import { editProspect, type Prospect } from "@/lib/sdr/types";
import { configure, connections, cookieName, renew, start, validProvider } from "@/lib/sdr/oauth";
import { rateLimit } from "@/lib/rate-limit";

export const maxDuration = 115;
const reply = (data: object, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const fail = (error: string, status = 400) => reply({ error }, status);
const invalid = () => fail("Revisá los campos ingresados.");
const conflict = () =>
  fail("La ficha ya existe o cambió en otra pestaña. Recargá antes de continuar.", 409);

export async function GET() {
  const owner = await ownerId();
  if (!owner) return fail("Sin acceso.", 403);
  return reply({ records: await listProspects(owner), accounts: await connections(owner) });
}

export async function POST(request: Request) {
  const owner = await ownerId();
  if (!owner || !sameSite(request)) return fail("Sin acceso.", 403);
  if (!rateLimit("sdr:" + owner, { maxRequests: 60, windowMs: 60000 }).success)
    return fail("Esperá un minuto.", 429);
  if (Number(request.headers.get("content-length")) > 65536) return invalid();
  try {
    const input = await request.json();
    if (!input || typeof input !== "object") return invalid();
    const { action, provider } = input;
    if (action === "analyze") {
      const batch = shortlist(input.signals);
      if (!batch) return invalid();
      const records = await analyze(owner, batch);
      if (records === "duplicate") return conflict();
      if (!records)
        return fail(
          "El análisis no está disponible. Verificá la conexión con Claude y volvé a intentar.",
          503,
        );
      return reply({ records });
    }
    if (action === "save") {
      if (typeof input.id !== "string" || !/^[a-f0-9]{64}$/.test(input.id)) return invalid();
      const old = await read<Prospect>(owner, "prospect", input.id);
      if (!old || old.revision !== input.revision) return conflict();
      const data = editProspect(old.data, input.stage, input.drafts);
      if (!data) return invalid();
      const revision = await save(owner, "prospect", input.id, data, old.revision);
      return revision ? reply({ record: { ...data, revision } }) : conflict();
    }
    if (!validProvider(provider)) return invalid();
    if (action === "configure") {
      if (!(await configure(owner, provider, input.clientId, input.secret))) return invalid();
    } else if (action === "disconnect") {
      await remove(owner, "state", provider);
      await remove(owner, "connection", provider);
    } else if (action === "connect") {
      const pending = await start(owner, provider);
      if (!pending) return fail("Falta configurar el cliente OAuth.");
      const response = reply({ redirect: pending.url });
      response.cookies.set(cookieName(provider), pending.binding, {
        httpOnly: true,
        sameSite: "lax",
        path: "/api/prospeccion/callback/" + provider,
        maxAge: 600,
      });
      return response;
    } else if (action === "renew") {
      if (!(await renew(owner, provider))) return fail("Volvé a conectar la cuenta desde el proveedor.");
    } else return invalid();
    return reply({ accounts: await connections(owner) });
  } catch {
    return fail("No se pudo completar la operación. Los envíos siguen bloqueados.", 502);
  }
}

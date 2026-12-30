import { prepareBriefs } from "@/lib/sdr/briefs";
import { NextResponse } from "next/server";
import { ownerId, sameSite } from "@/lib/sdr/auth";
import { command, overview } from "@/lib/sdr/bulk";
import { HunterError } from "@/lib/sdr/hunter";
import { rateLimit } from "@/lib/rate-limit";

const reply = (data: object, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
async function handle(request: Request, write: boolean) {
  const owner = await ownerId();
  if (!owner || (write && !sameSite(request))) return reply({ error: "Sin acceso." }, 403);
  const page = new URL(request.url).searchParams.get("page") ?? "0";
  if (!/^\d{1,5}$/.test(page)) return reply({ error: "Página inválida." }, 400);
  try {
    if (write) {
      if (!rateLimit("bulk:" + owner, { maxRequests: 40, windowMs: 60000 }).success)
        return reply({ error: "Esperá un minuto." }, 429);
      if (Number(request.headers.get("content-length")) > 65536)
        return reply({ error: "Solicitud inválida." }, 413);
      const input = await request.json();
      if (!input || typeof input !== "object" || Array.isArray(input))
        return reply({ error: "Solicitud inválida." }, 400);
      if (input.action === "research")
        return reply({ created: await prepareBriefs(owner, input.briefs) });
      await command(owner, input);
    }
    return reply(await overview(owner, Number(page)));
  } catch (e) {
    return e instanceof HunterError
      ? reply({ error: e.message }, 400)
      : reply({ error: "No se pudo actualizar la búsqueda." }, 503);
  }
}
export const GET = (request: Request) => handle(request, false);
export const POST = (request: Request) => handle(request, true);

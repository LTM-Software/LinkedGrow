import { ownerId } from "@/lib/sdr/auth";
import { getNews } from "@/lib/sdr/signals";

export async function GET() {
  const owner = await ownerId();
  if (!owner) return new Response(null, { status: 403 });
  return Response.json(await getNews(), { headers: { "Cache-Control": "private, no-store" } });
}

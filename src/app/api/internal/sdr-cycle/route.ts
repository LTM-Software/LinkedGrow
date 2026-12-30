import { setTimeout as wait } from "node:timers/promises";
import { isSelfHosted } from "@/lib/edition";
import { sharedSecretMatches } from "@/lib/cron-auth";
import { runCycle } from "@/lib/sdr/bulk";
import { matchNews } from "@/lib/sdr/briefs";
import { getNews } from "@/lib/sdr/signals";
import { refreshGmail } from "@/lib/sdr/oauth";

async function scan(owner: string) {
  let next = await runCycle(owner);
  // Only mask-only survey pages may be grouped. Every page reacquires the lease.
  for (let page = 1; page < 4 && next === 2000; page++) {
    await wait(2000);
    next = await runCycle(owner);
  }
  return next;
}
export const maxDuration = 140;
export async function POST(request: Request) {
  const key = process.env.SDR_REVIEW_TOKEN;
  const owner = process.env.SDR_WORKSPACE_ID;
  if (
    !isSelfHosted() ||
    process.env.SDR_REVIEW_ONLY !== "1" ||
    !key ||
    !owner ||
    !/^[a-f0-9]{64}$/.test(key)
  )
    return new Response(null, { status: 404 });
  const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("authorization") ?? "");
  if (!token || !sharedSecretMatches(token[1], key)) return new Response(null, { status: 401 });
  const [result, articles] = await Promise.allSettled([
    scan(owner),
    getNews().then((n) => matchNews(owner, n.items, n.checkedAt)),
    refreshGmail(owner),
  ]);
  if (result.status === "rejected" || articles.status === "rejected")
    return new Response(null, { status: 503 });
  return Response.json({ next: result.value }, { headers: { "Cache-Control": "no-store" } });
}

import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, gt, or } from "drizzle-orm";
import { agentLeads, agents, db } from "@/lib/db";
import { isSelfHosted } from "@/lib/edition";
import { sharedSecretMatches } from "@/lib/cron-auth";
import { rateLimit } from "@/lib/rate-limit";

// This service credential reads one observation queue. It is never a dashboard,
// MCP or publishing key. Neither tenant nor agent can be selected by the caller.
export async function GET(request: NextRequest) {
  const token = process.env.SDR_EXPORT_TOKEN;
  const workspace = process.env.SDR_WORKSPACE_ID;
  const agent = process.env.SDR_AGENT_ID;
  const respond = (data: object, status = 200) =>
    NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
  if (!isSelfHosted() || !workspace || !agent || !token || !/^[a-f0-9]{64}$/.test(token)) {
    return respond({ error: "Observation export is not configured." }, 404);
  }
  const given = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("authorization") ?? "");
  if (!given || !sharedSecretMatches(given[1], token)) {
    return respond({ error: "Unauthorized" }, 401);
  }
  if (!rateLimit("observe:" + agent, { maxRequests: 100, windowMs: 60000 }).success) {
    return respond({ error: "Try again later." }, 429);
  }

  const params = request.nextUrl.searchParams;
  const cursor = params.get("after") ?? "0";
  const id = params.get("id") ?? "";
  const size = params.get("limit") ?? "100";
  if (!/^\d{1,11}$/.test(cursor) || !/^[a-zA-Z0-9_-]{0,128}$/.test(id)
      || !/^\d{1,3}$/.test(size) || +size < 1 || +size > 200) {
    return respond({ error: "Invalid cursor or page size." }, 400);
  }
  const after = new Date(Number(cursor) * 1000);
  try {
    const scope = and(eq(agents.id, agent), eq(agents.workspaceId, workspace), eq(agents.observeOnly, true));
    const [source] = await db.select({ id: agents.id }).from(agents).where(scope).limit(1);
    if (!source) return respond({ error: "Observation agent unavailable." }, 409);

    // Stable seek including ties. Returning the disposition lets the receiver
    // remove rejected leads even when no other fields changed.
    const rows = await db.select({
      id: agentLeads.id,
      name: agentLeads.fullName,
      title: agentLeads.jobTitle,
      company: agentLeads.company,
      profile: agentLeads.profileUrl,
      score: agentLeads.matchScore,
      reason: agentLeads.matchReason,
      kind: agentLeads.signalType,
      evidence: agentLeads.signalText,
      url: agentLeads.signalUrl,
      step: agentLeads.step,
      rejected: agentLeads.rejectedAt,
      excluded: agentLeads.excludedReason,
      found: agentLeads.foundAt,
      updated: agentLeads.updatedAt,
    }).from(agentLeads).innerJoin(agents, eq(agentLeads.agentId, agents.id))
      .where(and(scope, eq(agentLeads.workspaceId, workspace),
        or(gt(agentLeads.updatedAt, after), and(eq(agentLeads.updatedAt, after), gt(agentLeads.id, id)))))
      .orderBy(asc(agentLeads.updatedAt), asc(agentLeads.id)).limit(+size + 1);
    const items = rows.slice(0, +size).map(({ rejected, excluded, updated, ...row }) => ({
      ...row, blocked: Boolean(rejected || excluded || !["found", "queued"].includes(row.step)),
      updated: Math.floor(updated.getTime() / 1000),
    }));
    return respond({ version: 1, items, more: rows.length > +size });
  } catch {
    return respond({ error: "Could not read observation queue." }, 500);
  }
}

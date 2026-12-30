import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { runMigrations } from "../db/migrate";
import { fit, preview, verified } from "./hunter";

const mock = {
  reveal_handle: "a",
  name: "Alex E.",
  domain: "example.com",
  company_name: "Ejemplo",
  position: "Gerente de producción",
  type: "personal",
  full_name_exists: true,
  verification: { status: "valid", date: new Date().toISOString().slice(0, 10) },
};
const person = {
  ...mock,
  email: "alex@example.com",
  first_name: "Alex",
  last_name: "Ejemplo",
  outcome: "revealed",
};

test("requires an operational decision maker, a named corporate mailbox and a recent verification", () => {
  for (const title of [
    "Jefa de planta",
    "Plant Manager",
    "Director de Sistemas",
    "Responsable de logística",
    "COO",
    "Jefe de calidad",
    "Head of Supply Chain",
  ])
    assert.ok(fit(title), title);
  for (const title of [
    "Sales Operations Manager",
    "Jefe comercial",
    "Gerente de recursos humanos",
    "Analista de logística",
    "Ex gerente de planta",
    "IT recruiter",
    "CEO assistant",
  ])
    assert.equal(fit(title), 0, title);
  const row = preview(mock, "Industria")!;
  assert.equal(verified(person, row, Date.now())?.email, person.email);
  for (const invalid of [
    { email: "info@example.com" },
    { email: "alex@other.example.com" },
    { position: "Sales manager" },
    { last_name: "E." },
    { type: "generic" },
    { outcome: "not_found" },
    { verification: { date: mock.verification.date, status: "accept_all" } },
    { verification: { date: null, status: "valid" } },
    { verification: { date: "2020-01-01", status: "valid" } },
    { verification: { date: "2035-01-01", status: "valid" } },
  ])
    assert.equal(verified({ ...person, ...invalid }, row, Date.now()), null);
  assert.equal(preview({ ...mock, domain: "gmail.com" }, "Industria"), null);
});

test("10,000 synthetic profiles across four sectors, bounded debits, isolation and no replay", async () => {
  process.env.TURSO_DATABASE_URL = "file::memory:";
  process.env.ENCRYPTION_KEY = "fa".repeat(32);
  const { db } = await import("../db");
  const client = db.$client;
  await runMigrations(client, join(process.cwd(), "docker", "migrations"));
  await client.execute(
    "INSERT INTO users (id,email) VALUES ('owner','owner@example.com'),('second','second@example.com')",
  );
  const { overview, command, runCycle } = await import("./bulk");
  const key = "test".repeat(10);
  let plan = "Pro",
    charges = 0,
    calls = 0,
    fail = false;
  const original = global.fetch;
  global.fetch = async (url, opts) => {
    const target = new URL(String(url));
    assert.equal(target.host, "local-web:8091");
    assert.equal(new Headers(opts?.headers).get("X-API-KEY"), key);
    assert.equal(target.href.includes(key), false);
    if (target.pathname === "/hunter/account")
      return Response.json({
        data: { plan_name: plan, requests: { credits: { remaining: 50 - charges } } },
      });
    if (target.pathname === "/hunter/search") {
      assert.equal(target.searchParams.get("location"), "AR");
      const industry = target.searchParams.get("industry")!.split(",");
      const page = Number(target.searchParams.get("search_after") ?? 0);
      const data = Array.from({ length: 100 }, (_, i) => {
        const handle = [industry[0], page, i].join("-");
        return {
          ...mock,
          domain: handle + ".example.com",
          reveal_handle: handle,
          position: page === 24 && i < 4 ? mock.position : "Ventas",
        };
      });
      return Response.json({
        data,
        meta: {
          params: { location: ["AR"], industry },
          results: 2500,
          next_search_after: page === 24 ? null : String(page + 1),
        },
      });
    }
    assert.equal(target.pathname, "/hunter/reveal");
    calls++;
    const handles = JSON.parse(String(opts?.body)).handles as string[];
    charges += handles.length;
    if (fail) throw new Error("Unknown outcome");
    return Response.json({
      data: handles.map((handle, i) => ({
        ...person,
        reveal_handle: handle,
        domain: handle + ".example.com",
        email: (i ? "alex" : "ventas") + "@" + handle + ".example.com",
      })),
      meta: {
        credits_charged: handles.length,
        handles: handles.map((handle) => ({ handle, outcome: "revealed" })),
      },
    });
  };
  try {
    const connect = { action: "connect", key };
    await assert.rejects(command("owner", connect), /Free/);
    plan = "Free";
    await command("owner", connect);
    for (let i = 0; i < 4; i++) await runCycle("owner");
    assert.equal((await overview("owner")).phase, "ready");
    assert.equal(charges, 0);
    await assert.rejects(command("owner", { action: "start", credits: 51 }));
    await command("owner", { action: "survey" });
    for (let i = 0; i < 96; i++) await runCycle("owner");
    const scan = await overview("owner");
    assert.equal(scan.phase, "surveyed");
    assert.equal(scan.spent, 0);
    assert.equal(scan.coverage, 16);
    await command("owner", { action: "start", credits: 10 });
    await Promise.all([runCycle("owner"), runCycle("owner")]);
    const view = await overview("owner");
    assert.equal(
      view.sectors.reduce((n, s) => n + s.read, 0),
      10000,
    );
    assert.equal(view.accepted, 9);
    assert.equal(view.spent, 10);
    assert.equal(view.phase, "quota");
    assert.equal(calls, 1);
    assert.equal(JSON.stringify(view).includes(key), false);
    assert.equal((await overview("second")).total, 0);
    assert.equal((await overview("owner", 1)).contacts.length, 0);
    assert.ok(
      !JSON.stringify((await client.execute("SELECT * FROM sdr_verified")).rows).includes("alex@"),
    );
    await command("owner", {
      action: "stage",
      id: view.contacts[0].id,
      prior: "pendiente",
      stage: "descartado",
    });
    assert.equal((await overview("owner")).accepted, 8);
    const { prepareBriefs, chooseContact, newsBrief, sourceIdentity } = await import("./briefs");
    assert.equal(
      chooseContact(
        [mock, mock].map(() => ({ title: "Head of Production" })),
        "production",
      ),
      null,
    );
    assert.equal(sourceIdentity("https://ar.linkedin.com/in/test-sdr/"), "test-sdr");
    assert.equal(sourceIdentity("https://es.linkedin.com/posts/test-sdr_public-update"), "test-sdr");
    assert.equal(sourceIdentity("https://example.com/in/test-sdr"), "");
    const one = view.contacts[1];
    const firm = { ...one, company: "Envases Ejemplo", profile: "https://www.linkedin.com/in/test-sdr" };
    const event = {
      title: "Envases Ejemplo amplía su planta de producción",
      url: "https://example.com/news",
      role: "Planta",
      source: "Industria",
      sourceDate: "2025-01-01",
    };
    assert.equal(newsBrief({ ...firm, company: "Ejemplos" }, [event]), null);
    const brief = newsBrief(firm, [event])!;
    assert.ok(brief);
    await assert.rejects(prepareBriefs("owner", [{ ...brief, source: "javascript:alert(1)" }]));
    assert.equal(await prepareBriefs("second", [brief]), 0);
    assert.equal(await prepareBriefs("owner", [brief]), 1);
    assert.equal(await prepareBriefs("owner", [brief]), 0);
    const { listProspects, save } = await import("./store");
    const [card] = await listProspects("owner");
    assert.equal(card.drafts.length, 2);
    assert.equal(card.workEmail, one.email);
    assert.equal(await save("owner", "prospect", card.id, { ...card, stage: "descartado" }, 1), 2);
    assert.equal((await overview("owner")).accepted, 7);
    assert.equal(await save("owner", "prospect", card.id, { ...card, stage: "revisado" }, 1), 0);
    assert.equal((await overview("owner")).accepted, 7);
    await command("owner", { action: "start", credits: 12 });
    fail = true;
    await runCycle("owner");
    await runCycle("owner");
    const failed = await overview("owner");
    assert.equal(failed.phase, "error");
    assert.equal(failed.reserved, 2);
    await assert.rejects(command("owner", { action: "start", credits: 15 }));
    await assert.rejects(command("owner", { action: "disconnect" }));
    assert.equal(charges, 12);
    assert.equal(calls, 2);
  } finally {
    global.fetch = original;
    client.close();
  }
});

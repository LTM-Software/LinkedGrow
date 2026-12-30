import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { runMigrations } from "../db/migrate";
import { editProspect, parseSignal, publicSource, type Prospect } from "./types";

const signal = {
  name: "Alex Ejemplo",
  company: "Envases de Prueba",
  title: "Responsable de planta",
  profile: "https://ar.linkedin.com/in/test-sdr/",
  url: "https://press.example.com/plant",
  evidence: "Anunciaron la ampliación del depósito de la planta.",
  kind: "company",
  sourceDate: "2025-01-02",
  caution: "",
  roleSource: "",
} as const;

test("distinguishes news from personal posts, rejects unsafe URLs and impossible dates", () => {
  assert.equal(parseSignal(signal)?.profile, "https://www.linkedin.com/in/test-sdr");
  assert.equal(parseSignal({ ...signal, kind: "post" }), null);
  assert.equal(
    parseSignal({ ...signal, profile: "https://linkedin.com.example.com/in/test-sdr" }),
    null,
  );
  assert.equal(parseSignal({ ...signal, sourceDate: "2025-02-30" }), null);
  for (const url of [
    "http://example.com/signal",
    "https://127.0.0.1/a",
    "file:///etc/hosts",
    "https://x@example.com/x",
    "javascript:1",
  ])
    assert.equal(publicSource(url), false);
});

test("review edits cannot add a channel or activate delivery", () => {
  const draft = {
    channel: "Email",
    day: 0,
    subject: "Control de depósito",
    body: "Consulta de prueba",
  } as const;
  const item: Prospect = {
    ...signal,
    id: "test",
    reason: "Prueba",
    decision: "priorizar",
    stage: "pendiente",
    drafts: [draft],
    original: [draft],
  };
  assert.equal(editProspect(item, "send", [draft]), null);
  assert.equal(editProspect(item, "revisado", [draft, draft]), null);
  assert.equal(editProspect(item, "pendiente", [{ ...draft, subject: "subject\nBCC: test" }]), null);
  const updated = editProspect(item, "revisado", [
    { ...draft, body: "Nuevo texto", day: 2, channel: "SMS", send: true },
  ]);
  assert.deepEqual(updated?.drafts, [{ ...draft, body: "Nuevo texto" }]);
  assert.deepEqual(updated?.original, [draft]);
});

test("private storage, duplicate protection, OAuth identity binding, single use and minimum scopes", async (t) => {
  process.env.TURSO_DATABASE_URL = "file::memory:";
  process.env.ENCRYPTION_KEY = "fa".repeat(32);
  const { db } = await import("../db");
  const client = db.$client;
  t.after(() => client.close());
  await runMigrations(client, join(process.cwd(), "docker", "migrations"));
  await client.execute("INSERT INTO users (id,email) VALUES ('owner','owner@example.com')");
  const { save, read, consumeState } = await import("./store");
  const { configure, start, complete, connections, checkScope } = await import("./oauth");
  const { shortlist } = await import("./review");
  assert.equal(shortlist([signal, signal]), null);
  assert.equal(
    shortlist([signal, { ...signal, company: "Otra", profile: "https://www.linkedin.com/in/test-b" }]),
    null,
  );
  assert.equal(shortlist([signal])?.length, 1);
  assert.equal(await save("owner", "prospect", "x", signal, 0), 1);
  assert.equal(await save("owner", "prospect", "x", signal, 0), 0);
  assert.equal(await save("owner", "prospect", "x", signal, 1), 2);
  assert.equal(await read("someone", "prospect", "x"), null);
  assert.equal(await save("owner", "connection", "absent", signal, 2), 0);
  const blob = (await client.execute("SELECT payload FROM sdr_private WHERE id='x'")).rows[0].payload;
  assert.equal(String(blob).includes(signal.name), false);
  assert.equal(
    await configure("owner", "google", "test.apps.googleusercontent.com", "mock_credential"),
    true,
  );
  const pending = await start("owner", "google");
  assert.ok(pending);
  const url = new URL(pending.url);
  const scope = "https://www.googleapis.com/auth/gmail.metadata";
  assert.equal(url.searchParams.get("scope"), scope);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.has("client_secret"), false);
  assert.equal(checkScope("google", scope + " https://www.googleapis.com/auth/gmail.send"), false);
  assert.equal(checkScope("linkedin", "openid profile w_member_social"), false);
  const state = url.searchParams.get("state");
  assert.equal(await complete("owner", "google", state, "wrong-browser", "code"), false);
  assert.equal(await complete("owner", "linkedin", state, pending.binding, "code"), false);
  const realFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  const calls: string[] = [];
  globalThis.fetch = async (url, opts) => {
    calls.push((opts?.method || "GET") + " " + url);
    return Response.json(
      calls.length === 1
        ? { access_token: "private-example", scope, expires_in: 3600 }
        : { emailAddress: "owner@example.com" },
    );
  };
  assert.equal(await complete("owner", "google", state, pending.binding, "code"), true);
  assert.equal(await complete("owner", "google", state, pending.binding, "code"), false);
  assert.deepEqual(calls, [
    "POST http://local-web:8091/google/token",
    "GET http://local-web:8091/google/me",
  ]);
  const published = await connections("owner");
  assert.equal(published[0].identity, "owner@example.com");
  assert.equal(JSON.stringify(published).includes("private-example"), false);
  await save("owner", "state", "expired", { test: true });
  await client.execute("UPDATE sdr_private SET updated=0 WHERE id='expired'");
  assert.equal(await consumeState("owner", "expired"), null);
});

test("public signals require a recent change at a facility and an allowlisted source", async () => {
  const { selectNews } = await import("./signals");
  const article = {
    date: "2026-11-19T18:02:00",
    link: "https://www.serindustria.com.ar/example/",
    title: { rendered: "<span>Se inaugura una nueva planta</span>" },
    excerpt: { rendered: "El equipo industrial cambia los procesos." },
  };
  const now = Date.UTC(2026, 11, 29);
  const selected = selectNews(
    "industry",
    [
      article,
      { ...article, link: "https://untrusted.example.com/site" },
      { ...article, date: "2025-04-01T00:00:00" },
      { ...article, title: { rendered: "Nuevo libro sobre plantas y biodiversidad" } },
      { ...article, title: { rendered: "Debate sobre el mercado financiero" } },
    ],
    now,
  );
  assert.equal(selected.length, 1);
  assert.equal(selected[0].title, "Se inaugura una nueva planta");
  assert.equal(selected[0].role, "Planta u Operaciones");
  assert.equal(selectNews("forest", [article], now).length, 0);
});

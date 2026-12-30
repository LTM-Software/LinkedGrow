import { createHash, randomBytes } from "node:crypto";
import { read, save, remove, consumeState } from "./store";
import { callback, providers, validText, type Connection, type Provider } from "./types";

const gmail = "https://www.googleapis.com/auth/gmail.metadata";
const scopes = { google: [gmail], linkedin: ["openid", "profile"] };
const endpoints = {
  google: "https://accounts.google.com/o/oauth2/v2/auth",
  linkedin: "https://www.linkedin.com/oauth/v2/authorization",
};
type App = { clientId: string; secret: string };
type Grant = { token: string; refresh?: string; identity: string; expires: number; appRevision: number };
type Pending = { state: string; binding: string; verifier: string; appRevision: number };
const random = () => randomBytes(32).toString("base64url");
export const cookieName = (provider: Provider) => "lg-review-" + provider;
export function validProvider(value: unknown): value is Provider {
  return value === "google" || value === "linkedin";
}
export async function configure(owner: string, provider: Provider, clientId: unknown, secret: unknown) {
  if (
    !validText(clientId, 255, 5) ||
    !validText(secret, 512, 8) ||
    /\s/.test(clientId + secret) ||
    (provider === "google" && !clientId.endsWith(".apps.googleusercontent.com"))
  )
    return false;
  await remove(owner, "connection", provider);
  await remove(owner, "state", provider);
  await save(owner, "client", provider, { clientId, secret });
  return true;
}

export async function connections(owner: string): Promise<Connection[]> {
  return Promise.all(
    providers.map(async (provider) => {
      const app = await read<App>(owner, "client", provider);
      const grant = (await read<Grant>(owner, "connection", provider))?.data;
      const connected = grant && app && grant.appRevision === app.revision ? grant : null;
      return { provider, configured: !!app, identity: connected?.identity, expires: connected?.expires };
    }),
  );
}
export async function start(owner: string, provider: Provider) {
  const app = await read<App>(owner, "client", provider);
  if (!app) return null;
  const pending: Pending = {
    state: random(),
    binding: random(),
    verifier: random(),
    appRevision: app.revision,
  };
  await save(owner, "state", provider, pending);
  const url = new URL(endpoints[provider]);
  url.search = new URLSearchParams({
    client_id: app.data.clientId,
    redirect_uri: callback(provider),
    response_type: "code",
    scope: scopes[provider].join(" "),
    state: pending.state,
  }).toString();
  if (provider === "google") {
    url.searchParams.set("prompt", "select_account consent");
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("include_granted_scopes", "false");
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set(
      "code_challenge",
      createHash("sha256").update(pending.verifier).digest("base64url"),
    );
  }
  return { url: url.toString(), binding: pending.binding };
}

export function checkScope(provider: Provider, given: unknown) {
  if (given === undefined) return provider === "linkedin";
  if (typeof given !== "string") return false;
  const actual = given.split(/[ ,]+/);
  return (
    actual.every((s) => scopes[provider].includes(s)) &&
    scopes[provider].every((s) => actual.includes(s))
  );
}

// Calls go through the internal, method-restricted allowlist, never to a URL from a form.
async function exchange(provider: Provider, app: App, params: Record<string, string>, prior?: Grant) {
  const gateway = "http://local-web:8091/" + provider;
  const response = await fetch(gateway + "/token", {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(17000),
    body: new URLSearchParams({ client_id: app.clientId, client_secret: app.secret, ...params }),
  });
  if (!response.ok) throw new Error("Authorization failed");
  const result = await response.json();
  if (
    !validText(result.access_token, 12000) ||
    !checkScope(provider, result.scope) ||
    !Number.isSafeInteger(result.expires_in) ||
    result.expires_in < 1 ||
    (result.refresh_token !== undefined && !validText(result.refresh_token, 12000))
  )
    throw new Error("Unexpected grant");
  const profile = await fetch(gateway + "/me", {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(17000),
    headers: { Authorization: "Bearer " + result.access_token },
  });
  if (!profile.ok) throw new Error("Identity not verified");
  const data = await profile.json();
  const identity = provider === "google" ? data.emailAddress : data.name;
  if (
    !validText(identity, 320) ||
    (provider === "linkedin" && !validText(data.sub, 256)) ||
    (prior && prior.identity !== identity)
  )
    throw new Error("Unexpected identity");
  return {
    identity,
    token: result.access_token,
    refresh: result.refresh_token ?? prior?.refresh,
    expires: Date.now() + result.expires_in * 1000,
  };
}

export async function complete(
  owner: string,
  provider: Provider,
  state: string | null,
  binding: string | undefined,
  code: string | null,
) {
  if (!state || !binding || !validText(code, 8192)) return false;
  const current = await read<Pending>(owner, "state", provider);
  if (!current || current.data.state !== state || current.data.binding !== binding) return false;
  const pending = await consumeState<Pending>(owner, provider);
  const app = await read<App>(owner, "client", provider);
  if (
    !pending ||
    pending.state !== state ||
    pending.binding !== binding ||
    !app ||
    app.revision !== pending.appRevision
  )
    return false;
  const grant = await exchange(provider, app.data, {
    grant_type: "authorization_code",
    redirect_uri: callback(provider),
    code,
    ...(provider === "google" ? { code_verifier: pending.verifier } : {}),
  });
  if ((await read<App>(owner, "client", provider))?.revision !== app.revision) return false;
  await save(owner, "connection", provider, { ...grant, appRevision: app.revision });
  return true;
}

export async function renew(owner: string, provider: Provider) {
  const app = await read<App>(owner, "client", provider);
  const prior = await read<Grant>(owner, "connection", provider);
  if (!app || !prior?.data.refresh || prior.data.appRevision !== app.revision) return false;
  const grant = await exchange(
    provider,
    app.data,
    { grant_type: "refresh_token", refresh_token: prior.data.refresh },
    prior.data,
  );
  return !!(await save(
    owner,
    "connection",
    provider,
    { ...grant, appRevision: app.revision },
    prior.revision,
  ));
}

let nextCheck = 0;
export async function refreshGmail(owner: string) {
  if (Date.now() < nextCheck) return;
  nextCheck = Date.now() + 300000;
  const prior = (await read<Grant>(owner, "connection", "google"))?.data;
  if (prior?.refresh && prior.expires < Date.now() + 6 * 60000) await renew(owner, "google");
}

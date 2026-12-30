import { publicSource, validText } from "./types";
import type { News, Opportunity } from "./types";

const channels = {
  industry: { host: "www.serindustria.com.ar", name: "Ser Industria" },
  forest: { host: "www.argentinaforestal.com", name: "Argentina Forestal" },
} as const;
type Channel = keyof typeof channels;

// Treat articles as untrusted data. No redirects, HTML rendering or follow-up requests.
function plain(raw: string) {
  return raw
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:nbsp|amp|quot|apos|#\d{1,6});/gi, (entity) => {
      if (entity.startsWith("&#")) return String.fromCodePoint(Number(entity.slice(2, -1)));
      return ({ "&amp;": "&", "&quot;": '"', "&apos;": "'" } as Record<string, string>)[entity] ?? " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}

export function selectNews(channel: Channel, input: unknown, now: number): Opportunity[] {
  if (!Array.isArray(input)) throw new Error("Unexpected feed");
  const channelInfo = channels[channel];
  const results: Opportunity[] = [];
  for (const post of input.slice(0, 70)) {
    if (
      !post ||
      !publicSource(post.link) ||
      new URL(post.link).hostname !== channelInfo.host ||
      !validText(post.title?.rendered, 600) ||
      !validText(post.excerpt?.rendered, 6000) ||
      !validText(post.date, 30) ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(post.date)
    )
      continue;
    const sourceDate = post.date.slice(0, 10);
    const age = now - Date.parse(sourceDate + "T00:00:00Z");
    if (!Number.isFinite(age) || age < 0 || age > 120 * 86400000) continue;
    const title = plain(post.title.rendered);
    const text = (title + " " + plain(post.excerpt.rendered))
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "");
    const logistics =
      /centro (?:de distribucion|logistico)|abastecimiento|movimientos? de deposito|trazabilidad/.test(
        text,
      );
    const factory =
      /\b(plantas?|refineria|aserradero|fabrica|linea de produccion|parque industrial|capacidad productiva)\b/.test(
        text,
      );
    const change =
      /\b(inaugur\w*|ampli\w*|nuev[ao]s?|moderniz\w*|inv(irtio|ersion\w*)|automatiz\w*|incorpor\w*|construir\w*|puesta en marcha|plan de abastecimiento|expansion)\b/.test(
        text,
      );
    if (
      (!logistics && !factory) ||
      !change ||
      /\b(cierre definitivo|paralizo|despid\w*|plantaciones?|plantines|biodiversidad)\b/.test(text)
    )
      continue;
    results.push({
      url: post.link,
      sourceDate,
      title: title.split(" ").slice(0, 24).join(" ") + (title.split(" ").length > 24 ? "…" : ""),
      source: channelInfo.name,
      role: logistics ? "Logística o Abastecimiento" : "Planta u Operaciones",
    });
  }
  return results;
}

async function loadNews(): Promise<News> {
  const checkedAt = Date.now();
  const feeds = await Promise.allSettled(
    (Object.keys(channels) as Channel[]).map(async (channel) => {
      const response = await fetch("http://local-web:8091/news/" + channel, {
        redirect: "error",
        signal: AbortSignal.timeout(16000),
        cache: "no-store",
      });
      if (
        !response.ok ||
        !response.headers.get("content-type")?.includes("application/json") ||
        !response.body
      )
        throw new Error("Feed unavailable");
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 1024 * 1024) {
          await reader.cancel();
          throw new Error("Oversized feed");
        }
        chunks.push(value);
      }
      return selectNews(channel, JSON.parse(Buffer.concat(chunks).toString("utf8")), checkedAt);
    }),
  );
  const successful = feeds.filter((f) => f.status === "fulfilled");
  const unique = new Map(successful.flatMap((f) => f.value).map((item) => [item.url, item]));
  return {
    checkedAt,
    available: successful.length,
    items: [...unique.values()].sort((a, b) => b.sourceDate.localeCompare(a.sourceDate)).slice(0, 30),
  };
}

let current: Promise<News> | undefined;
let expires = 0;
export async function getNews() {
  if (!current || Date.now() >= expires) {
    expires = Date.now() + 4 * 3600000;
    current = loadNews()
      .then((snapshot) => {
        if (snapshot.available < 2) expires = Date.now() + 5 * 60000;
        return snapshot;
      })
      .catch((error) => {
        current = undefined;
        throw error;
      });
  }
  return current;
}

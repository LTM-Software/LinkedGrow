"use client";

import { useEffect, useState } from "react";
import { Bulk } from "./bulk";
import { signOut } from "next-auth/react";
import {
  ArrowUpRight,
  Building2,
  Check,
  ChevronRight,
  FileText,
  Linkedin,
  LockKeyhole,
  LogOut,
  Mail,
  Plus,
  Search,
  Settings2,
} from "lucide-react";
import { Logo } from "@/components/ui/logo";
import {
  type Connection,
  type Draft,
  type RecordView,
  type News,
  type Opportunity,
  type Stage,
  providerName,
} from "@/lib/sdr/types";
import { AccountEditor, SignalForm, api, button, card, field, muted, primary } from "./controls";

const byChoice = (a: RecordView, b: RecordView) =>
  Number(!!b.workEmail) - Number(!!a.workEmail) ||
  b.drafts.length - a.drafts.length ||
  a.name.localeCompare(b.name);
const labels: Record<string, string> = {
  priorizar: "Para revisar",
  revisar: "Verificar cargo",
  manual: "Revisar señal",
  omitir: "Baja afinidad",
  weak: "Señal débil",
  incomplete: "Faltan datos",
  blocked: "Excluido",
  quality: "Calidad",
  maintenance: "Mantenimiento",
  role: "Revisar cargo",
};
function status(p: RecordView) {
  return p.stage === "revisado"
    ? "Revisado"
    : p.stage === "descartado"
      ? "Descartado"
      : (labels[p.decision] ?? "Pendiente");
}

function DraftEditor({
  item,
  disabled,
  save,
  dirty,
}: {
  item: RecordView;
  disabled: boolean;
  save: (r: RecordView) => void;
  dirty: (changed: boolean) => void;
}) {
  const [drafts, setDrafts] = useState(item.drafts);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  function edit(index: number, patch: Partial<Draft>) {
    const next = drafts.map((d, i) => (index === i ? { ...d, ...patch } : d));
    setDrafts(next);
    dirty(JSON.stringify(next) !== JSON.stringify(item.drafts));
    setMessage("");
  }
  async function persist(stage: Stage) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { record } = await api({
        action: "save",
        id: item.id,
        revision: item.revision,
        stage,
        drafts,
      });
      if (record) {
        setDrafts(record.drafts);
        save(record);
        dirty(false);
        setMessage("Guardado en LinkedGrow. No se programó ningún envío.");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={card + " min-w-0 overflow-hidden"}>
      <div className="border-b border-slate-200 p-5 sm:p-6 dark:border-slate-800">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="review-detail" className="scroll-mt-5 text-2xl font-semibold tracking-tight">
              {item.name}
            </h2>
            <p className="mt-1 text-sm">
              <strong>{item.company}</strong> · {item.title}
            </p>
            {item.workEmail && (
              <p className="mt-1 break-all text-sm font-medium text-blue-700 dark:text-blue-300">
                {item.workEmail} · Hunter {item.verifiedOn}
              </p>
            )}
          </div>
          {item.profile && (
            <a href={item.profile} target="_blank" rel="noreferrer" className={button}>
              <Linkedin size={15} />
              Ver perfil
              <ArrowUpRight size={14} />
            </a>
          )}
        </div>
        <div className="mt-5 rounded-xl bg-slate-50 p-4 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Building2 size={15} />
              {disabled
                ? "Ejemplo ficticio"
                : item.kind === "company"
                  ? "Señal de la empresa"
                  : "Publicación de la persona"}
            </span>
            {item.sourceDate && <span>{item.sourceDate.split("-").reverse().join("/")}</span>}
            {!disabled && (
              <a
                className="inline-flex items-center text-blue-600 hover:underline dark:text-blue-400"
                target="_blank"
                rel="noreferrer"
                href={item.url}
              >
                Ver fuente <ArrowUpRight size={14} />
              </a>
            )}
            {item.roleSource && (
              <a
                className="inline-flex items-center text-blue-600 hover:underline dark:text-blue-400"
                target="_blank"
                rel="noreferrer"
                href={item.roleSource}
              >
                Ver cargo <ArrowUpRight size={14} />
              </a>
            )}
          </div>
          <p className="mt-2 text-sm leading-relaxed">{item.evidence || "Sin señal verificable."}</p>
        </div>
        <h3 className="mb-1 mt-4 text-sm font-semibold">¿Por qué esta persona?</h3>
        <p className="text-sm leading-relaxed">{item.reason}</p>
        {item.analysis && (
          <p className={muted + " mt-2"}>
            Interlocutor sugerido · {item.analysis.buyer} ({item.analysis.role})
          </p>
        )}
        {item.caution && (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
            <strong>A verificar · </strong>
            {item.caution}
          </p>
        )}
      </div>
      <div className="space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold">Borradores ({drafts.length})</h3>
          {item.analysis && <span className={muted}>Claude Opus 5.6</span>}
          {item.origin && (
            <span className={muted}>
              Borrador local · {item.origin === "news" ? "Noticia" : "Investigación"}
            </span>
          )}
        </div>
        {!drafts.length ? (
          <p className={muted}>No se generaron mensajes para esta ficha.</p>
        ) : (
          <p className={muted}>
            Secuencia sugerida, sin fechas de envío.
            {!disabled && !item.workEmail && " Sin dirección de correo verificada."}
          </p>
        )}
        {drafts.map((d, i) => {
          const original = item.original?.[i];
          const changed = original && (original.body !== d.body || original.subject !== d.subject);
          const title =
            d.channel === "LinkedIn" ? "LinkedIn" : i === 0 ? "Correo inicial" : "Correo de seguimiento";
          return (
            <div key={d.day} className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                  {d.channel === "LinkedIn" ? <Linkedin size={17} /> : <Mail size={17} />}
                </span>
                <strong className="text-sm">{title}</strong>
                <span className={muted}>· {d.day ? "Día " + d.day : "Inicio"}</span>
                {changed && <span className="ml-auto text-xs text-slate-500">Editado</span>}
              </div>
              {d.subject !== null && (
                <label className="block text-xs font-medium">
                  Asunto
                  <input
                    value={d.subject}
                    disabled={disabled || busy}
                    maxLength={160}
                    className={field}
                    onChange={(e) => edit(i, { subject: e.target.value })}
                  />
                </label>
              )}
              <textarea
                aria-label={title}
                className={field + " min-h-28 resize-y"}
                rows={d.channel === "LinkedIn" ? 4 : 5}
                value={d.body}
                disabled={disabled || busy}
                maxLength={2500}
                onChange={(e) => edit(i, { body: e.target.value })}
              />
              {changed && (
                <details className={muted}>
                  <summary className="cursor-pointer font-medium text-blue-600 dark:text-blue-400">
                    Comparar con el original{item.analysis ? " de Claude" : ""}
                  </summary>
                  <p className="mt-2 font-semibold">{original.subject}</p>
                  <p className="my-2 whitespace-pre-line">{original.body}</p>
                  <button className={button} disabled={busy} onClick={() => edit(i, original)}>
                    Usar original
                  </button>
                </details>
              )}
            </div>
          );
        })}
        {!disabled && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {JSON.stringify(drafts) !== JSON.stringify(item.drafts) && (
                <button
                  className={button}
                  disabled={busy}
                  onClick={() => {
                    setDrafts(item.drafts);
                    dirty(false);
                    setError("");
                  }}
                >
                  Deshacer cambios
                </button>
              )}
              {!!drafts.length && (
                <button className={primary} onClick={() => void persist("pendiente")} disabled={busy}>
                  Guardar cambios
                </button>
              )}
              {item.stage === "pendiente" ? (
                <>
                  <button className={button} onClick={() => void persist("revisado")} disabled={busy}>
                    <Check size={16} />
                    Marcar revisado
                  </button>
                  <button className={button} onClick={() => void persist("descartado")} disabled={busy}>
                    Descartar
                  </button>
                </>
              ) : (
                <button className={button} onClick={() => void persist("pendiente")} disabled={busy}>
                  Volver a pendientes
                </button>
              )}
            </div>
            <p className={muted}>La revisión es interna. No activa campañas ni envía mensajes.</p>
            {message && (
              <p className="text-sm text-emerald-700 dark:text-emerald-400" role="status">
                {message}
              </p>
            )}
            {error && (
              <p className="text-sm text-red-600" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function Review({
  initial,
  fixtures,
  accounts,
  callbackResult,
}: {
  initial: RecordView[];
  fixtures: RecordView[] | null;
  accounts: Connection[];
  callbackResult?: string;
}) {
  const [rows, setRows] = useState(initial);
  const [links, setLinks] = useState(accounts);
  const [mode, setMode] = useState<"real" | "demo">("real");
  const [drawer, setDrawer] = useState(callbackResult ? "accounts" : "");
  const [filter, setFilter] = useState("");
  const [stage, setStage] = useState("todos");
  const [id, setId] = useState("");
  const [dirty, setDirty] = useState(false);
  const [news, setNews] = useState<News>();
  const [source, setSource] = useState<Opportunity>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      let next = 300000;
      try {
        const response = await fetch("/api/prospeccion/signals", {
          cache: "no-store",
          signal: ctrl.signal,
        });
        if (!response.ok) throw new Error("No disponible");
        const data: News = await response.json();
        if (ctrl.signal.aborted) return;
        setNews(data);
        setFailed(false);
        if (data.available === 2)
          next = Math.max(60000, data.checkedAt + 4 * 3600000 - Date.now() + 1000);
      } catch {
        if (!ctrl.signal.aborted) setFailed(true);
      }
      if (!ctrl.signal.aborted) timer = setTimeout(update, next);
    }
    void update();
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, []);
  const opportunities = news?.items.filter((x) => !rows.some((p) => p.url === x.url)) ?? [];
  function startEntry(value?: Opportunity) {
    if (dirty) {
      window.alert("Guardá los cambios en la ficha antes de agregar otra señal.");
      return;
    }
    setSource(value);
    setDrawer("signal");
  }
  const sample = mode === "demo";
  const list = [...(sample ? (fixtures ?? []) : rows)].sort(byChoice);
  const visible = list.filter(
    (p) =>
      (stage === "todos" || stage === p.stage) &&
      [p.name, p.title, p.company].join(" ").toLowerCase().includes(filter.toLowerCase().trim()),
  );
  const current = visible.find((p) => p.id === id) ?? visible[0];
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function navigate(action: () => void) {
    if (dirty) {
      window.alert("Guardá los cambios antes de salir de la ficha.");
      return;
    }
    setDirty(false);
    action();
  }
  function switchList(which: "real" | "demo", selected = "") {
    setFilter("");
    setStage("todos");
    setId(selected);
    setMode(which);
  }
  return (
    <>
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-card">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-4 sm:px-7">
          <Logo size="lg" />
          <span className="hidden border-l border-slate-200 pl-3 text-sm font-medium sm:inline">
            LTM Software
          </span>
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
            <LockKeyhole size={14} />
            Envíos bloqueados
          </span>
          <button
            className={button}
            aria-label="Cerrar sesión"
            onClick={() =>
              navigate(() => {
                void signOut({ callbackUrl: "/sign-in" });
              })
            }
          >
            <LogOut size={16} />
          </button>
        </div>
      </header>
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-7 sm:py-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Prospección</h1>
            <p className={muted + " mt-1"}>
              {list.length} perfiles · {list.reduce((sum, p) => sum + p.drafts.length, 0)} borradores ·{" "}
              {sample ? "Ejemplos ficticios" : "Para revisión"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              className={button}
              aria-expanded={drawer === "accounts"}
              onClick={() => setDrawer(drawer === "accounts" ? "" : "accounts")}
            >
              <Settings2 size={16} />
              Cuentas
            </button>
            <button
              className={primary}
              onClick={() => (drawer === "signal" ? setDrawer("") : startEntry())}
            >
              <Plus size={16} />
              Agregar señal
            </button>
          </div>
        </div>
        <div className="mb-5 flex flex-wrap items-center gap-2">
          {links.map((a) => (
            <button key={a.provider} className={button} onClick={() => setDrawer("accounts")}>
              {a.provider === "google" ? <Mail size={16} /> : <Linkedin size={16} />}
              {providerName[a.provider]}
              <span className={muted}>
                {a.identity && a.expires && a.expires > Date.now()
                  ? a.identity
                  : a.identity
                    ? "Acceso vencido"
                    : "Sin conectar"}
              </span>
            </button>
          ))}
          <button
            className={button + " sm:ml-auto"}
            aria-expanded={drawer === "news"}
            onClick={() => setDrawer(drawer === "news" ? "" : "news")}
          >
            <Search size={15} />
            Señales públicas{" "}
            {news ? "(" + opportunities.length + ")" : failed ? "· Revisar" : "· Buscando…"}
          </button>
        </div>
        {!sample && (
          <Bulk
            revision={rows.reduce((n, item) => n + item.revision, 0)}
            review={(selected) =>
              navigate(() => {
                if (!rows.some((p) => p.id === selected)) {
                  window.location.reload();
                  return;
                }
                switchList("real", selected);
                setDrawer("");
                requestAnimationFrame(() =>
                  document.getElementById("review-detail")?.scrollIntoView({ block: "start" }),
                );
              })
            }
          />
        )}
        {drawer === "news" && (
          <section className={card + " mb-5 p-5"}>
            <h2 className="text-lg font-semibold">Novedades de industria y logística</h2>
            <p className={muted + " mt-1"}>
              Se consultan Ser Industria y Argentina Forestal cada cuatro horas con la bandeja abierta.
              El filtro por palabras clave sugiere el área que podría intervenir. Verificá el hecho y el
              cargo antes de redactar.
            </p>
            {news && (
              <p className={muted + " mt-2"}>
                {news.available} de 2 fuentes · Última consulta{" "}
                {new Date(news.checkedAt).toLocaleString("es-AR", {
                  timeZone: "America/Argentina/Buenos_Aires",
                })}
              </p>
            )}
            {(failed || (news && news.available < 2)) && (
              <p role="status" className="mt-3 text-sm text-amber-600">
                Hay fuentes sin conexión. Se reintentará en cinco minutos.
              </p>
            )}
            {news && !opportunities.length && (
              <p className={muted + " mt-2"}>Sin novedades para revisar.</p>
            )}
            <div className="mt-3 max-h-96 divide-y divide-slate-200 overflow-auto dark:divide-slate-700">
              {opportunities.map((item) => (
                <article key={item.url} className="flex flex-wrap items-center gap-3 py-3 pr-2">
                  <div className="min-w-52 flex-1">
                    <span className="text-xs text-slate-500">
                      {item.sourceDate.split("-").reverse().join("/")} · {item.source}
                    </span>
                    <a
                      className="block text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {item.title} <ArrowUpRight className="inline-block" size={14} />
                    </a>
                    <p className={muted}>Área sugerida · {item.role}</p>
                  </div>
                  <button className={button} onClick={() => startEntry(item)}>
                    Usar señal
                  </button>
                </article>
              ))}
            </div>
          </section>
        )}
        {callbackResult && drawer === "accounts" && (
          <p role="status" className="mb-3 text-sm">
            {callbackResult === "error" ||
            !links.some((account) => account.provider === callbackResult && account.identity)
              ? "No se completó la autorización. Revisá el cliente y los permisos de lectura y volvé a intentar."
              : "La cuenta se conectó a LinkedGrow."}
          </p>
        )}
        {drawer === "accounts" && <AccountEditor initial={links} update={setLinks} />}
        {drawer === "signal" && (
          <SignalForm
            source={source}
            close={() => setDrawer("")}
            add={(fresh) => {
              setRows((old) => [...fresh, ...old.filter((p) => !fresh.some((f) => f.id === p.id))]);
              setDrawer("");
              switchList("real", fresh[0].id);
            }}
          />
        )}
        <div className="grid items-start gap-5 md:grid-cols-[255px_minmax(0,1fr)] lg:grid-cols-[315px_minmax(0,1fr)]">
          <aside className={card + " min-w-0 p-3"}>
            <div className="mb-3 flex rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
              {(["real", "demo"] as const).map((value) => (
                <button
                  key={value}
                  aria-pressed={mode === value}
                  className={
                    "flex-1 cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold " +
                    (mode === value ? "bg-white shadow-sm dark:bg-slate-700" : "text-slate-500")
                  }
                  onClick={() => navigate(() => switchList(value))}
                >
                  {value === "real" ? "Prospectos" : "Demo"}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-3 text-slate-400" size={16} />
              <input
                type="search"
                value={filter}
                onChange={(e) => navigate(() => setFilter(e.target.value))}
                aria-label="Buscar prospectos"
                placeholder="Persona, empresa o cargo"
                className={field + " pl-9"}
              />
            </div>
            {!sample && (
              <select
                value={stage}
                onChange={(e) => navigate(() => setStage(e.target.value))}
                className={field}
                aria-label="Filtrar por estado"
              >
                <option value="todos">Todos los estados</option>
                <option value="pendiente">Pendientes</option>
                <option value="revisado">Revisados</option>
                <option value="descartado">Descartados</option>
              </select>
            )}
            <div className="mt-3 max-h-80 space-y-1 overflow-auto md:max-h-[65vh]">
              {visible.map((p) => (
                <button
                  key={p.id}
                  onClick={() => navigate(() => setId(p.id))}
                  aria-pressed={p.id === current?.id}
                  className={
                    "block w-full cursor-pointer rounded-xl border p-3 text-left " +
                    (p.id === current?.id
                      ? "border-blue-200 bg-blue-50 dark:border-blue-900 dark:bg-blue-950"
                      : "border-transparent hover:bg-slate-50 dark:hover:bg-slate-900")
                  }
                >
                  <span className="flex items-center justify-between gap-2 text-sm font-semibold">
                    {p.name}
                    <ChevronRight size={16} className="text-slate-400" />
                  </span>
                  <span className="mt-1 block text-xs font-medium">{p.company}</span>
                  <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
                    {p.title}
                  </span>
                  <span className="mt-2 flex items-center justify-between text-xs">
                    <span
                      className={
                        p.drafts.length
                          ? "text-blue-700 dark:text-blue-300"
                          : "text-amber-700 dark:text-amber-400"
                      }
                    >
                      {status(p)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <FileText size={13} />
                      {p.drafts.length}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </aside>
          {current ? (
            <DraftEditor
              key={current.id}
              item={current}
              disabled={sample}
              dirty={setDirty}
              save={(next) => {
                setRows((old) => old.map((p) => (p.id === next.id ? next : p)));
                setId(next.id);
                setStage("todos");
              }}
            />
          ) : (
            <p className={card + " p-8 text-sm"}>
              {sample && !fixtures
                ? "La demo todavía no está disponible."
                : !list.length
                  ? "Agregá una señal para analizar el primer perfil."
                  : "No hay prospectos para este filtro."}
            </p>
          )}
        </div>
      </div>
    </>
  );
}

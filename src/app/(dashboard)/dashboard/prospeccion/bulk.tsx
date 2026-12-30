"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronUp, Database, Pause, RefreshCw } from "lucide-react";
import type { Overview } from "@/lib/sdr/bulk";
import { button, primary, field, card, muted } from "./controls";

const label: Record<string, string> = {
  offline: "Sin conectar",
  preview: "Buscando por sector",
  ready: "Vista previa completa",
  running: "Procesando lotes",
  quota: "Tope alcanzado",
  survey: "Relevando cobertura",
  surveyed: "Relevamiento completo",
  paused: "En pausa",
  error: "Revisar conexión",
  waiting: "Próxima consulta en 24 h",
};
const fmt = (value: number) => value.toLocaleString("es-AR");
const active = (state?: string) =>
  state === "survey" || state === "preview" || state === "running" || state === "waiting";
type Task = Record<string, unknown>;
export function Bulk({ review, revision }: { review: (id: string) => void; revision: number }) {
  const [data, setData] = useState<Overview>();
  const [open, show] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, error] = useState("");
  const [credits, setCredits] = useState(50);
  const key = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const request = useCallback(async (page: number, action?: Task, quiet = false) => {
    const current = ++seq.current;
    if (!quiet) setBusy(true);
    try {
      const res = await fetch("/api/prospeccion/bulk?page=" + page, {
        method: action ? "POST" : "GET",
        cache: "no-store",
        ...(action
          ? {
              headers: { "Content-Type": "application/json", "X-LinkedGrow-Review": "1" },
              body: JSON.stringify(action),
            }
          : {}),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Revisá tu sesión.");
      if (current === seq.current) {
        setData(result);
        error("");
      }
    } catch (e) {
      if (current === seq.current)
        error(e instanceof Error ? e.message : "No se pudo actualizar el panel.");
    } finally {
      if (current === seq.current) setBusy(false);
    }
  }, []);
  useEffect(() => {
    void request(0);
    return () => {
      seq.current++;
    };
  }, [request, revision]);
  const phase = data?.phase;
  const page = data?.page ?? 0;
  useEffect(() => {
    if (!data || busy || !active(phase)) return;
    const timer = setInterval(
      () => {
        if (!document.hidden) void request(page, undefined, true);
      },
      phase === "waiting" ? 60000 : 5000,
    );
    return () => clearInterval(timer);
  }, [busy, data, phase, page, request]);
  const task = (action: string, fields?: Task) => void request(page, { action, ...fields });
  const n = data?.sectors.reduce((x, s) => x + s.candidates, 0) ?? 0;
  const read = data?.sectors.reduce((x, s) => x + s.read, 0) ?? 0;
  return (
    <section className={card + " mb-5 overflow-hidden"} aria-label="Búsqueda masiva">
      <button
        className="flex w-full cursor-pointer flex-wrap items-center gap-3 px-4 py-4 text-left sm:px-5"
        aria-expanded={open}
        onClick={() => show(!open)}
      >
        <span className="rounded-xl bg-blue-50 p-2.5 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
          <Database size={19} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Búsqueda masiva</span>
          <span className={muted + " block"}>
            Argentina · {data ? label[data.phase] : "Consultando…"}
            {read > 0 ? " · " + fmt(read) + " perfiles explorados" : ""}
          </span>
        </span>
        {data && (
          <span className="text-right">
            <span className="block font-semibold tabular-nums">
              {fmt(data.accepted)} / {fmt(data.goal)}
            </span>
            <span className={muted}>Válidos del mes</span>
          </span>
        )}
        {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>
      {(err || data?.problem) && (
        <p role="alert" className="mx-5 mb-3 text-sm text-amber-800 dark:text-amber-300">
          {err || data?.problem}{" "}
          {data?.reserved ? data.reserved + " créditos reservados. No se reintentará el lote." : ""}
        </p>
      )}
      {open && (
        <div className="space-y-4 border-t border-slate-100 px-4 py-5 sm:px-5 dark:border-slate-800">
          <p className={muted}>
            Empresas de Argentina · Decisores de planta, operaciones, logística, sistemas, calidad y
            dirección. Solo cuentan personas únicas con correo laboral individual validado por Hunter en
            los últimos 30 días. El mes se calcula en horario de Buenos Aires.
          </p>
          {data && (
            <>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                {data.sectors.map((s) => (
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900" key={s.name}>
                    <p className="font-medium">{s.name}</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums">{fmt(s.accepted)} válidos</p>
                    <p className={muted}>{fmt(s.candidates)} con cargo relevante</p>
                    <p className={muted}>
                      {fmt(s.read)} explorados{s.total !== null ? " de " + fmt(s.total) : ""}
                    </p>
                  </div>
                ))}
              </div>
              {!data.connected ? (
                <form
                  className="space-y-2"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    if (!key.current) return;
                    const value = key.current.value.trim();
                    key.current.value = "";
                    task("connect", { key: value });
                  }}
                >
                  <label className="block max-w-lg text-sm font-medium">
                    Clave de API de Hunter
                    <input
                      ref={key}
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      required
                      minLength={24}
                      maxLength={256}
                      className={field}
                    />
                  </label>
                  <p className={muted}>
                    Solo plan Free. La clave se guarda cifrada en el servidor. La vista previa no
                    desbloquea correos.
                  </p>
                  <button disabled={busy} type="submit" className={primary}>
                    Conectar y ver cobertura
                  </button>
                </form>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">
                      Hunter Free · {data.spent} de {data.limit} créditos usados
                    </span>
                    <span className={muted}>
                      {data.balance} disponibles{" "}
                      {data.reserved ? " · " + data.reserved + " en reserva" : ""}
                    </span>
                    <button
                      className={button + " sm:ml-auto"}
                      disabled={busy}
                      onClick={() => void request(page)}
                    >
                      <RefreshCw size={14} />
                      Actualizar
                    </button>
                    {active(phase) ? (
                      <button disabled={busy} className={button} onClick={() => task("pause")}>
                        <Pause size={14} />
                        Pausar búsqueda
                      </button>
                    ) : (
                      <>
                        {read < 10000 && phase !== "surveyed" && (
                          <button
                            className={button}
                            disabled={busy || !!data.reserved}
                            onClick={() => task("survey")}
                          >
                            Explorar hasta 10.000 sin desbloquear
                          </button>
                        )}
                        <button
                          className={button}
                          disabled={busy || !!data.reserved}
                          onClick={() => task("preview")}
                        >
                          Reiniciar vista previa
                        </button>
                        <button
                          className={button}
                          disabled={busy || !!data.reserved}
                          onClick={() => task("disconnect")}
                        >
                          Desconectar Hunter
                        </button>
                      </>
                    )}
                  </div>
                  {data.last > 0 && (
                    <p className={muted}>
                      Última consulta{" "}
                      {new Date(data.last).toLocaleString("es-AR", {
                        timeZone: "America/Argentina/Buenos_Aires",
                        hour12: false,
                      })}{" "}
                      · {fmt(n)} perfiles relevantes en {fmt(data.coverage)} empresas. Un perfil
                      enmascarado todavía no cuenta como válido.
                    </p>
                  )}
                  {!active(phase) && data.spent < data.limit && data.balance > 0 && !data.reserved && (
                    <div className="flex flex-wrap items-end gap-3">
                      <label className="text-sm font-medium">
                        Tope total de la prueba
                        <input
                          className={field + " max-w-32"}
                          type="number"
                          min={data.spent + 1}
                          max={data.limit}
                          step={1}
                          value={credits || ""}
                          onChange={(e) => setCredits(Number(e.target.value))}
                        />
                      </label>
                      <button
                        className={primary}
                        disabled={
                          busy ||
                          !Number.isInteger(credits) ||
                          credits > data.limit ||
                          credits <= data.spent
                        }
                        onClick={() => task("start", { credits })}
                      >
                        Buscar y validar en lotes
                      </button>
                      <p className={muted + " w-full"}>
                        Hasta{" "}
                        {Math.max(
                          0,
                          Math.min(credits - data.spent, data.limit - data.spent, data.balance),
                        )}{" "}
                        créditos gratuitos adicionales. Sin renovación automática. No se envían mensajes.
                      </p>
                    </div>
                  )}
                </>
              )}
              {data.total > 0 && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold">
                      Contactos encontrados ({fmt(data.total)}) · {fmt(data.employers)} empresas válidas
                      este mes
                    </h2>
                    <div className="flex items-center gap-2">
                      <button
                        className={button}
                        disabled={busy || !page}
                        onClick={() => void request(page - 1)}
                      >
                        Anterior
                      </button>
                      <span className={muted}>
                        {page + 1} / {Math.ceil(data.total / 20)}
                      </span>
                      <button
                        className={button}
                        disabled={busy || (page + 1) * 20 >= data.total}
                        onClick={() => void request(page + 1)}
                      >
                        Siguiente
                      </button>
                    </div>
                  </div>
                  <p className={muted + " mt-2"}>
                    El cargo y la empresa provienen de Hunter. La verificación corresponde al correo. Un
                    correo inferido se obtuvo a partir del nombre y el patrón de la empresa.
                  </p>
                  {data.contacts.map((c) => (
                    <div
                      key={c.id}
                      className="mt-3 grid items-center gap-2 border-t border-slate-100 pt-3 text-sm md:grid-cols-[1fr_1.3fr_1.2fr_auto] dark:border-slate-800"
                    >
                      <div className="min-w-0 break-words">
                        <strong>{c.name}</strong>
                        {c.profile && (
                          <a
                            className="ml-2 inline-flex items-center text-blue-600"
                            rel="noreferrer noopener"
                            target="_blank"
                            href={c.profile}
                          >
                            LinkedIn
                            <ArrowUpRight size={13} />
                          </a>
                        )}
                        <p className={muted}>
                          {c.company} · {c.sector}
                        </p>
                      </div>
                      <span className="break-words">
                        {c.title}
                        {c.similar && (
                          <span className="mt-1 block text-xs text-amber-800 dark:text-amber-300">
                            Cargo repetido en la empresa · confirmar alcance
                          </span>
                        )}
                      </span>
                      <div className="break-all">
                        <span>{c.email}</span>
                        <p className={muted}>
                          {c.current ? "Verificado" : "Vencido"} · {c.date} · {c.provenance}
                        </p>
                      </div>
                      {c.reviewId ? (
                        <button className={button} onClick={() => review(c.reviewId)}>
                          Ver borradores
                        </button>
                      ) : (
                        <select
                          className={field + " mt-0"}
                          disabled={busy}
                          aria-label={"Estado de " + c.name}
                          value={c.stage}
                          onChange={(e) =>
                            task("stage", { id: c.id, prior: c.stage, stage: e.target.value })
                          }
                        >
                          <option value="pendiente">Pendiente</option>
                          <option value="revisado">Revisado</option>
                          <option value="descartado">Descartado</option>
                        </select>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          {!data && (
            <button className={button} disabled={busy} onClick={() => void request(0)}>
              Actualizar
            </button>
          )}
        </div>
      )}
    </section>
  );
}

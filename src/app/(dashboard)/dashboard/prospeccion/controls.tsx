"use client";

import { useState } from "react";
import { ArrowUpRight, CheckCircle2, X } from "lucide-react";
import {
  callback,
  providerName,
  type Connection,
  type RecordView,
  type Opportunity,
} from "@/lib/sdr/types";

type Result = {
  accounts?: Connection[];
  redirect?: string;
  records?: RecordView[];
  record?: RecordView;
};
export async function api(body: object): Promise<Result> {
  const response = await fetch("/api/prospeccion", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-LinkedGrow-Review": "1" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error ?? "No se pudo guardar. Probá de nuevo.");
  return data;
}
export const button =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-blue-400 disabled:cursor-wait disabled:opacity-60 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-200";
export const primary =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60";
export const field =
  "mt-1.5 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal leading-relaxed outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-900";
export const card =
  "rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-card";
export const muted = "text-sm text-slate-500 dark:text-slate-400";
const link =
  "inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400";

export function AccountEditor({
  initial,
  update,
}: {
  initial: Connection[];
  update: (a: Connection[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState("");
  async function action(data: object) {
    setBusy(true);
    setError("");
    try {
      const res = await api(data);
      if (res.redirect) window.location.assign(res.redirect);
      if (res.accounts) {
        update(res.accounts);
        setEditing("");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={card + " mb-5 p-5"}>
      <h2 className="text-lg font-semibold">Cuentas de trabajo</h2>
      <p className={muted}>
        Los borradores se guardan en LinkedGrow. Ninguna cuenta recibe permisos para enviar.
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="mt-5 grid gap-6 md:grid-cols-2">
        {initial.map(({ provider, configured, identity, expires }) => {
          const google = provider === "google";
          const active = identity && expires && expires > Date.now();
          return (
            <div key={provider} className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{providerName[provider]}</h3>
                <span className={muted}>
                  {active ? "Conectada" : identity ? "Acceso vencido" : "Sin conectar"}
                </span>
              </div>
              <p className={muted}>
                {google
                  ? "Permiso de metadatos. Se consulta solo la dirección del buzón, sin leer el contenido de los correos."
                  : "Identidad y perfil del titular. El inicio de sesión no permite buscar personas ni leer su actividad."}
              </p>
              {identity && (
                <p className="flex items-center gap-2 break-all text-sm">
                  {active && <CheckCircle2 size={16} />}
                  {identity}
                </p>
              )}
              {!configured || editing === provider ? (
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const values = new FormData(e.currentTarget);
                    void action({
                      action: "configure",
                      provider,
                      clientId: values.get("clientId"),
                      secret: values.get("secret"),
                    });
                  }}
                >
                  <a
                    target="_blank"
                    rel="noreferrer"
                    className={link}
                    href={
                      google
                        ? "https://console.cloud.google.com/auth/clients"
                        : "https://www.linkedin.com/developers/apps"
                    }
                  >
                    {google ? "Abrir Google Cloud" : "Abrir LinkedIn Developers"}{" "}
                    <ArrowUpRight size={15} />
                  </a>
                  <p className={muted}>
                    {google
                      ? "Habilitá Gmail API y creá un cliente web con gmail.metadata."
                      : "Activá Sign In with LinkedIn using OpenID Connect."}{" "}
                    Registrá esta URL de retorno.
                  </p>
                  <code className="block select-all break-all rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-900">
                    {callback(provider)}
                  </code>
                  <label className="block text-sm font-medium">
                    ID de cliente OAuth
                    <input
                      name="clientId"
                      className={field}
                      required
                      maxLength={255}
                      autoComplete="off"
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    Secreto de la aplicación
                    <input
                      name="secret"
                      className={field}
                      type="password"
                      required
                      maxLength={512}
                      autoComplete="new-password"
                      placeholder="No ingreses tu contraseña personal"
                    />
                  </label>
                  <button className={button} disabled={busy}>
                    Guardar configuración local
                  </button>
                  {configured && (
                    <button type="button" className={button} onClick={() => setEditing("")}>
                      Cancelar
                    </button>
                  )}
                </form>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {!active && (
                    <button
                      className={primary}
                      disabled={busy}
                      onClick={() => void action({ provider, action: "connect" })}
                    >
                      Conectar {providerName[provider]}
                    </button>
                  )}
                  {identity && !active && google && (
                    <button
                      className={button}
                      disabled={busy}
                      onClick={() => void action({ provider, action: "renew" })}
                    >
                      Renovar acceso
                    </button>
                  )}
                  {identity ? (
                    <button
                      className={button}
                      disabled={busy}
                      onClick={() => void action({ provider, action: "disconnect" })}
                    >
                      Desconectar de LinkedGrow
                    </button>
                  ) : (
                    <button className={button} onClick={() => setEditing(provider)}>
                      Editar configuración
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function SignalForm({
  add,
  close,
  source,
}: {
  source?: Opportunity;
  add: (rows: RecordView[]) => void;
  close: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className={card + " mb-5 p-5"}
      onSubmit={async (e) => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(e.currentTarget));
        setBusy(true);
        setError("");
        try {
          const { records } = await api({ action: "analyze", signals: [values] });
          if (records) add(records);
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex justify-between">
        <h2 className="text-lg font-semibold">Analizar una señal</h2>
        <button type="button" className={button} onClick={close} disabled={busy} aria-label="Cerrar">
          <X size={16} />
        </button>
      </div>
      <p className={muted}>
        Claude recibe empresa, cargo, tipo de señal y resumen. Evitá datos sensibles. Los enlaces quedan
        como referencia.
      </p>
      {source && (
        <p className="mt-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-950 dark:bg-blue-950 dark:text-blue-100">
          {source.title} · Verificá la empresa y quién está a cargo de {source.role}.
        </p>
      )}
      <div className="my-4 grid gap-3 text-sm font-medium sm:grid-cols-2 lg:grid-cols-3">
        {(
          [
            ["name", "Nombre"],
            ["company", "Empresa"],
            ["title", "Cargo"],
            ["profile", "Perfil de LinkedIn"],
            ["url", "Fuente pública de la señal"],
            ["roleSource", "Fuente del cargo (opcional)"],
          ] as const
        ).map(([name, title], i) => (
          <label key={name}>
            {title}
            <input
              className={field}
              name={name}
              defaultValue={name === "url" ? source?.url : undefined}
              required={i !== 5}
              type={i > 2 ? "url" : "text"}
              maxLength={i > 2 ? 2000 : 160}
              placeholder={i > 2 ? "https://" : undefined}
            />
          </label>
        ))}
        <label>
          Origen
          <select name="kind" className={field}>
            <option value="company">Novedad de la empresa</option>
            <option value="post">Publicación de la persona</option>
          </select>
        </label>
        <label>
          Fecha de la fuente (opcional)
          <input className={field} type="date" name="sourceDate" defaultValue={source?.sourceDate} />
        </label>
        <label>
          Dato a verificar (opcional)
          <input name="caution" className={field} maxLength={500} />
        </label>
        <label className="sm:col-span-2 lg:col-span-3">
          Resumen de la señal
          <textarea
            className={field}
            name="evidence"
            minLength={15}
            maxLength={1800}
            rows={3}
            required
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="mb-3 text-sm text-red-600">
          {error}
        </p>
      )}
      <button className={primary} disabled={busy}>
        {busy ? "Analizando con Claude…" : "Analizar y generar borradores"}
      </button>
    </form>
  );
}

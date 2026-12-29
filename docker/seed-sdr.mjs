// Only included in the dedicated fixtures target, never in the app or worker.
import { createClient } from "@libsql/client";
import bcrypt from "bcryptjs";

const url = process.env.TURSO_DATABASE_URL;
const password = process.env.SDR_DEMO_PASSWORD;
if (url !== "http://observations-db:8080" || !password || password.length < 24) {
  throw new Error("This seed requires an isolated local demo database.");
}
const client = createClient({ url });
const now = Math.floor(Date.now() / 1000);
const user = "demo-observer";
const agent = "demo-plant";
const email = "demo@example.com";
const commands = [];
const insert = (sql, ...args) => commands.push({ sql, args });
const other = await client.execute("SELECT id FROM users WHERE id <> 'demo-observer' LIMIT 1");
if (other.rows.length) throw new Error("Refusing to seed a shared database.");
const existing = await client.execute("SELECT id FROM users WHERE id = 'demo-observer'");
if (!existing.rows.length) {
  insert(`INSERT INTO users (id, name, email, password, email_verified, is_admin, plan, created_at, updated_at)
          VALUES (?, 'Demo SDR', ?, ?, ?, 1, 'business', ?, ?)`,
    user, email, await bcrypt.hash(password, 12), now, now, now);
  insert(`UPDATE instance_settings SET setup_completed=1, allow_signups=0, instance_name='Demo SDR',
          admin_email=?, updated_at=? WHERE id=1`, email, now);
  insert(`INSERT INTO linkedin_accounts (id,workspace_id,created_by,email,password_encrypted,
          full_name,country,status,created_at,updated_at)
          VALUES ('demo-offline',?,?,?,'','Demo sin conexión','AR','disconnected',?,?)`,
    user, user, email, now, now);
  insert(`INSERT INTO agents (id,workspace_id,created_by,linkedin_account_id,name,
          observe_only,review_mode,status,created_at,updated_at)
          VALUES (?,?,?,'demo-offline','Industria · Demo',1,1,'paused',?,?)`, agent,user,user,now,now);
}

const cases = [
  ["01", "Julia Ríos", "Jefa de Control de Calidad", "Envases del Sur", 94, "question",
   "¿Cómo registran la liberación del primer lote cuando cambia el molde?",
   "Es responsable del proceso y describe una necesidad concreta."],
  ["02", "Bruno Soto", "Analista de Selección", "Envases del Sur", 86, "intent",
   "Buscamos un inspector para la nueva línea de soplado.",
   "La búsqueda puede indicar expansión. El autor pertenece a RR. HH."],
  ["03", "Malena Paz", "Gerente de Producción", "Plásticos del Valle", 82, "reaction",
   "Reaccionó a una publicación sobre mantenimiento de inyectoras.",
   "El cargo coincide. Una reacción aislada aporta poca evidencia."],
  ["04", "Diego Vidal", "Supervisor de Turno", "Planta Oeste", 67, "search", null,
   "Perfil encontrado sin una señal verificable."],
];
if (process.argv[2] === "extra") {
  cases.push(["05", "Nora Gil", "Responsable de Mantenimiento", "Moldeo Central", 92, "question",
    "¿Qué usan para registrar paradas por máquina desde cada turno?",
    "Describe un problema que corresponde a su área."]);
}
for (const [id, name, role, company, score, kind, text, reason] of cases) {
  const key = "local-sdr-" + id;
  insert(`INSERT INTO agent_leads (id,workspace_id,agent_id,profile_id,profile_url,full_name,job_title,
          company,match_score,match_reason,signal_type,signal_text,signal_url,found_at,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`,
    key,user,agent,key,"https://www.linkedin.com/in/" + key,name,role,company,score,reason,
    kind,text,text ? "https://example.com/signals/" + key : null,now,now,now);
}
await client.batch(commands, "write");
client.close();
process.stdout.write("Isolated demo observations ready. No external accounts connected.\n");

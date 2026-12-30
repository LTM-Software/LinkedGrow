import { db } from "@/lib/db";
import { decrypt, encrypt } from "@/lib/encryption";
import type { Prospect, RecordView } from "./types";

type Kind = "client" | "connection" | "state" | "prospect";
const client = db.$client;
const seal = (data: unknown) => encrypt(JSON.stringify(data));
function unpack<T>(value: unknown): T {
  return JSON.parse(decrypt(String(value))) as T;
}

export async function read<T>(owner: string, kind: Kind, id: string) {
  const { rows } = await client.execute({
    sql: "SELECT payload, revision FROM sdr_private WHERE owner=? AND kind=? AND id=?",
    args: [owner, kind, id],
  });
  if (!rows.length) return null;
  return { data: unpack<T>(rows[0].payload), revision: Number(rows[0].revision) };
}

export async function save(owner: string, kind: Kind, id: string, value: unknown, revision?: number) {
  // A late edit or refresh must never re-create a record removed in another tab.
  if (revision !== undefined && revision > 0) {
    const [result] = await client.batch(
      [
        {
          sql: "UPDATE sdr_private SET payload=?,updated=?,revision=revision+1 WHERE owner=? AND kind=? AND id=? AND revision=? RETURNING revision",
          args: [seal(value), Date.now(), owner, kind, id, revision],
        },
        ...(kind === "prospect"
          ? [
              {
                sql: "UPDATE sdr_verified SET stage=? WHERE changes()=1 AND owner=? AND id=(SELECT contact FROM sdr_review_link WHERE owner=? AND prospect=?)",
                args: [(value as Prospect).stage ?? "pendiente", owner, owner, id],
              },
            ]
          : []),
      ],
      "write",
    );
    return Number(result.rows[0]?.revision ?? 0);
  }
  const args = [owner, kind, id, seal(value), Date.now()];
  if (revision !== undefined) args.push(revision);
  const result = await client.execute({
    sql:
      "INSERT INTO sdr_private (owner,kind,id,payload,updated) VALUES (?,?,?,?,?) " +
      "ON CONFLICT(owner,kind,id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated,revision=revision+1" +
      (revision === undefined ? "" : " WHERE revision=?") +
      " RETURNING revision",
    args,
  });
  return Number(result.rows[0]?.revision || 0);
}

export async function remove(owner: string, kind: Kind, id: string) {
  await client.execute({
    sql: "DELETE FROM sdr_private WHERE owner=? AND kind=? AND id=?",
    args: [owner, kind, id],
  });
}

export async function consumeState<T>(owner: string, id: string) {
  const { rows } = await client.execute({
    sql: "DELETE FROM sdr_private WHERE owner=? AND kind='state' AND id=? RETURNING payload, updated",
    args: [owner, id],
  });
  return rows.length && Date.now() - Number(rows[0].updated) <= 600000
    ? unpack<T>(rows[0].payload)
    : null;
}

export async function listProspects(owner: string): Promise<RecordView[]> {
  const { rows } = await client.execute({
    sql: "SELECT payload,revision FROM sdr_private WHERE owner=? AND kind='prospect' ORDER BY updated DESC",
    args: [owner],
  });
  return rows.map((row) => ({ ...unpack<Prospect>(row.payload), revision: Number(row.revision) }));
}

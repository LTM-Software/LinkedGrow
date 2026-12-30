-- No foreign key or trigger to agent, publishing, or messaging queues.
CREATE TABLE IF NOT EXISTS sdr_private (
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('prospect','client','connection','state')),
  id TEXT NOT NULL,
  payload TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated INTEGER NOT NULL,
  PRIMARY KEY (owner,kind,id)
);
CREATE INDEX IF NOT EXISTS sdr_private_queue ON sdr_private(owner,kind,updated DESC);

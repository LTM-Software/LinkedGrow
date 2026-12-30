-- A one-time free allowance belongs to the workspace. Do not reset on reconnect or rollover.
CREATE TABLE IF NOT EXISTS sdr_search (
  owner TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  credential TEXT,
  phase TEXT NOT NULL DEFAULT 'paused',
  pages TEXT NOT NULL DEFAULT '{}',
  balance INTEGER NOT NULL DEFAULT 0,
  allowance INTEGER NOT NULL DEFAULT 0 CHECK(allowance BETWEEN 0 AND 50),
  spent INTEGER NOT NULL DEFAULT 0 CHECK(spent >= 0),
  reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved >= 0),
  updated INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0,
  lease INTEGER NOT NULL DEFAULT 0,
  problem TEXT,
  CHECK(spent + reserved <= allowance)
);
CREATE TABLE IF NOT EXISTS sdr_candidates (
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  sector TEXT NOT NULL,
  priority INTEGER NOT NULL,
  payload TEXT,
  status TEXT NOT NULL DEFAULT 'ready',
  PRIMARY KEY(owner,id)
);
CREATE INDEX IF NOT EXISTS sdr_next ON sdr_candidates(owner,status,priority DESC,company_id);
CREATE TABLE IF NOT EXISTS sdr_verified (
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  person TEXT NOT NULL,
  profile TEXT,
  company_id TEXT NOT NULL,
  sector TEXT NOT NULL,
  payload TEXT NOT NULL,
  captured INTEGER NOT NULL,
  verified INTEGER NOT NULL,
  stage TEXT NOT NULL DEFAULT 'pendiente' CHECK(stage IN ('pendiente','revisado','descartado')),
  PRIMARY KEY(owner,id),
  UNIQUE(owner,person),
  UNIQUE(owner,profile)
);
CREATE INDEX IF NOT EXISTS sdr_month ON sdr_verified(owner,captured DESC,verified);
CREATE INDEX IF NOT EXISTS sdr_company ON sdr_verified(owner,company_id);

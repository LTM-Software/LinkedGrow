-- The worker checks both queues even with all observation agents paused.
-- Match commentDrafts and accountInsights in src/lib/db/schema.ts.
CREATE TABLE IF NOT EXISTS comment_drafts (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  linkedin_account_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  post_url TEXT NOT NULL,
  post_author TEXT,
  post_author_url TEXT,
  post_excerpt TEXT,
  comment TEXT NOT NULL,
  original_comment TEXT,
  verify_ok INTEGER,
  verify_note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  minutes_old_at_draft INTEGER,
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  posted_at INTEGER,
  we_liked INTEGER,
  comment_likes INTEGER,
  comment_replies INTEGER,
  insights_read_at INTEGER,
  error TEXT
);
CREATE TABLE IF NOT EXISTS account_insights (
  linkedin_account_id TEXT NOT NULL,
  day INTEGER NOT NULL,
  impressions_7d INTEGER,
  members_reached INTEGER,
  in_network_percent INTEGER,
  reactions INTEGER,
  comments INTEGER,
  reposts INTEGER,
  saves INTEGER,
  followers INTEGER,
  profile_viewers INTEGER,
  search_appearances INTEGER,
  demographics TEXT,
  overview_tiles TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (linkedin_account_id, day)
);

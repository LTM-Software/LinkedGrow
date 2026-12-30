-- A review may point to one verified person. This is never an enrollment.
CREATE TABLE IF NOT EXISTS sdr_review_link (
  owner TEXT NOT NULL,
  contact TEXT NOT NULL,
  company_id TEXT NOT NULL,
  prospect TEXT NOT NULL,
  PRIMARY KEY(owner,contact),
  UNIQUE(owner,company_id),
  UNIQUE(owner,prospect),
  FOREIGN KEY (owner,contact) REFERENCES sdr_verified(owner,id) ON DELETE CASCADE
);

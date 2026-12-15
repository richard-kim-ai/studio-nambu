-- LED 시뮬레이션 서버 스키마 (Cloudflare D1 · SQLite). 시간은 모두 유닉스 초.
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL DEFAULT 'beta',      -- beta | paid | stopped
  created_at INTEGER NOT NULL
);
-- 메일로 보내는 1회용 로그인 링크. 토큰 원문은 저장하지 않고 SHA-256만 둔다
CREATE TABLE IF NOT EXISTS login_tokens (
  hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  poll_hash TEXT,                          -- 앱 로그인: 앱이 결과를 물어볼 때 쓰는 비밀값의 해시
  claimed_at INTEGER,                      -- 앱이 세션을 받아 간 시각 (한 번만)
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS login_tokens_poll ON login_tokens (poll_hash);
CREATE INDEX IF NOT EXISTS login_tokens_email ON login_tokens (email, created_at);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
-- 고객 공유 링크. spec은 공유 시점의 현장 사양(JSON) 사본
CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  title TEXT NOT NULL,
  spec TEXT NOT NULL,
  hide_prices INTEGER NOT NULL DEFAULT 1,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  views INTEGER NOT NULL DEFAULT 0,
  extended INTEGER NOT NULL DEFAULT 0,     -- 기간을 연장한 횟수
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS shares_account ON shares (account_id, created_at);

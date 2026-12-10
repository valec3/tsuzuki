-- Better Auth + aislamiento por usuario. Los datos previos de la biblioteca se descartan.
DROP TABLE IF EXISTS progress_history;
DROP TABLE IF EXISTS media_sources;
DROP TABLE IF EXISTS media_items;

CREATE TABLE IF NOT EXISTS user (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  emailVerified INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  createdAt DATE NOT NULL,
  updatedAt DATE NOT NULL
);

CREATE TABLE IF NOT EXISTS session (
  id TEXT PRIMARY KEY,
  expiresAt DATE NOT NULL,
  token TEXT NOT NULL UNIQUE,
  createdAt DATE NOT NULL,
  updatedAt DATE NOT NULL,
  ipAddress TEXT,
  userAgent TEXT,
  userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS session_userId_idx ON session(userId);

CREATE TABLE IF NOT EXISTS account (
  id TEXT PRIMARY KEY,
  accountId TEXT NOT NULL,
  providerId TEXT NOT NULL,
  userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  accessToken TEXT,
  refreshToken TEXT,
  idToken TEXT,
  accessTokenExpiresAt DATE,
  refreshTokenExpiresAt DATE,
  scope TEXT,
  password TEXT,
  createdAt DATE NOT NULL,
  updatedAt DATE NOT NULL
);
CREATE INDEX IF NOT EXISTS account_userId_idx ON account(userId);

CREATE TABLE IF NOT EXISTS verification (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expiresAt DATE NOT NULL,
  createdAt DATE NOT NULL,
  updatedAt DATE NOT NULL
);
CREATE INDEX IF NOT EXISTS verification_identifier_idx ON verification(identifier);

CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  registrations_open INTEGER NOT NULL DEFAULT 1 CHECK (registrations_open IN (0, 1)),
  max_users INTEGER NOT NULL DEFAULT 100 CHECK (max_users > 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO app_settings (id, registrations_open, max_users) VALUES (1, 1, 100);

-- Refuerzo en SQLite: el cupo se comprueba en el mismo INSERT del usuario,
-- evitando que dos registros simultáneos excedan el límite.
CREATE TRIGGER enforce_registration_limit
BEFORE INSERT ON user
WHEN (SELECT registrations_open FROM app_settings WHERE id = 1) <> 1
  OR (SELECT COUNT(*) FROM user) >= (SELECT max_users FROM app_settings WHERE id = 1)
BEGIN
  SELECT RAISE(ABORT, 'REGISTRATION_CLOSED_OR_LIMIT_REACHED');
END;

CREATE TABLE media_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'otro' CHECK (type IN ('anime', 'manga', 'manhwa', 'manhua', 'novela_ligera', 'novela_web', 'donghua', 'otro')),
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('en_curso', 'completado', 'pendiente', 'en_pausa', 'abandonado', 'reconsumiendo')),
  cover_url TEXT,
  synopsis TEXT,
  current_chapter INTEGER NOT NULL DEFAULT 0,
  total_chapters INTEGER,
  score INTEGER CHECK (score >= 1 AND score <= 10),
  notes TEXT,
  source_url TEXT,
  external_id TEXT,
  external_source TEXT DEFAULT 'manual' CHECK (external_source IN ('anilist', 'manual')),
  started_at TEXT,
  finished_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CONSTRAINT valid_chapter CHECK (current_chapter >= 0 AND (total_chapters IS NULL OR current_chapter <= total_chapters))
);
CREATE INDEX idx_items_user_status ON media_items(user_id, status);
CREATE INDEX idx_items_user_type ON media_items(user_id, type);
CREATE INDEX idx_items_user_updated ON media_items(user_id, updated_at DESC);
CREATE INDEX idx_items_user_title ON media_items(user_id, title COLLATE NOCASE);

CREATE TABLE media_sources (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  label TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_sources_item ON media_sources(item_id);

CREATE TABLE progress_history (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  from_chapter INTEGER NOT NULL,
  to_chapter INTEGER NOT NULL,
  changed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_history_item ON progress_history(item_id, changed_at);

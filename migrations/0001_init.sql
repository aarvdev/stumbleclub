-- STUMBLE CLUB — D1 schema (SQLite dialect)
PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id TEXT PRIMARY KEY,                       -- 128-bit random, hex
  anonymous_alias TEXT NOT NULL UNIQUE,
  recovery_hash TEXT,                        -- sha256 of recovery code
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','banned','system')),
  created_at INTEGER NOT NULL,
  last_seen_day TEXT,
  visit_days INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_users_status ON users(status);
CREATE INDEX idx_users_recovery ON users(recovery_hash);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,                       -- sha256 of the cookie token, never the token itself
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE discoveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  url TEXT NOT NULL,
  url_norm TEXT NOT NULL UNIQUE,
  domain TEXT NOT NULL,
  image_url TEXT,
  favicon_url TEXT,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','removed')),
  featured INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'community' CHECK (source IN ('seed','community','quest')),
  meta_status TEXT NOT NULL DEFAULT 'none',  -- none | fetched | failed
  safety_status TEXT NOT NULL DEFAULT 'unchecked', -- unchecked | clean | flagged
  reaction_count INTEGER NOT NULL DEFAULT 0,
  save_count INTEGER NOT NULL DEFAULT 0,
  open_count INTEGER NOT NULL DEFAULT 0,
  report_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  approved_at INTEGER,
  moderation_note TEXT
);
CREATE INDEX idx_disc_status_created ON discoveries(status, created_at DESC);
CREATE INDEX idx_disc_status_approved ON discoveries(status, approved_at DESC);
CREATE INDEX idx_disc_category ON discoveries(category_id, status);
CREATE INDEX idx_disc_featured ON discoveries(featured, status);
CREATE INDEX idx_disc_domain ON discoveries(domain);
CREATE INDEX idx_disc_creator ON discoveries(created_by);
CREATE INDEX idx_disc_reactions ON discoveries(status, reaction_count DESC);

CREATE TABLE tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE
);
CREATE TABLE discovery_tags (
  discovery_id INTEGER NOT NULL REFERENCES discoveries(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (discovery_id, tag_id)
);
CREATE INDEX idx_dtags_tag ON discovery_tags(tag_id);

CREATE TABLE reactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discovery_id INTEGER NOT NULL REFERENCES discoveries(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reaction_type TEXT NOT NULL CHECK (reaction_type IN ('interesting','weird','beautiful','useful','mind_blowing')),
  created_at INTEGER NOT NULL,
  UNIQUE (discovery_id, user_id, reaction_type)
);
CREATE INDEX idx_reactions_disc ON reactions(discovery_id, reaction_type);
CREATE INDEX idx_reactions_created ON reactions(created_at);
CREATE TRIGGER trg_reaction_add AFTER INSERT ON reactions BEGIN
  UPDATE discoveries SET reaction_count = reaction_count + 1 WHERE id = NEW.discovery_id; END;
CREATE TRIGGER trg_reaction_del AFTER DELETE ON reactions BEGIN
  UPDATE discoveries SET reaction_count = MAX(reaction_count - 1, 0) WHERE id = OLD.discovery_id; END;

CREATE TABLE bookmarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discovery_id INTEGER NOT NULL REFERENCES discoveries(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  UNIQUE (discovery_id, user_id)
);
CREATE INDEX idx_bookmarks_user ON bookmarks(user_id, created_at DESC);
CREATE INDEX idx_bookmarks_created ON bookmarks(created_at);
CREATE TRIGGER trg_bookmark_add AFTER INSERT ON bookmarks BEGIN
  UPDATE discoveries SET save_count = save_count + 1 WHERE id = NEW.discovery_id; END;
CREATE TRIGGER trg_bookmark_del AFTER DELETE ON bookmarks BEGIN
  UPDATE discoveries SET save_count = MAX(save_count - 1, 0) WHERE id = OLD.discovery_id; END;

CREATE TABLE collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,                 -- random, unguessable
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','public')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_collections_user ON collections(user_id);
CREATE TABLE collection_items (
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  discovery_id INTEGER NOT NULL REFERENCES discoveries(id) ON DELETE CASCADE,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (collection_id, discovery_id)
);

CREATE TABLE trails (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  slug TEXT NOT NULL UNIQUE,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','unlisted','private')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','removed')),
  save_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_trails_user ON trails(user_id);
CREATE INDEX idx_trails_public ON trails(visibility, status, created_at DESC);
CREATE TABLE trail_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trail_id INTEGER NOT NULL REFERENCES trails(id) ON DELETE CASCADE,
  discovery_id INTEGER NOT NULL REFERENCES discoveries(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  UNIQUE (trail_id, discovery_id)
);
CREATE INDEX idx_trail_items_trail ON trail_items(trail_id, position);
CREATE INDEX idx_trail_items_disc ON trail_items(discovery_id);
CREATE TABLE trail_saves (
  trail_id INTEGER NOT NULL REFERENCES trails(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (trail_id, user_id)
);
CREATE TRIGGER trg_trail_save_add AFTER INSERT ON trail_saves BEGIN
  UPDATE trails SET save_count = save_count + 1 WHERE id = NEW.trail_id; END;
CREATE TRIGGER trg_trail_save_del AFTER DELETE ON trail_saves BEGIN
  UPDATE trails SET save_count = MAX(save_count - 1, 0) WHERE id = OLD.trail_id; END;

-- "Seen" set so the random engine avoids repeats per anonymous visitor.
CREATE TABLE views (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  discovery_id INTEGER NOT NULL REFERENCES discoveries(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, discovery_id)
);
CREATE INDEX idx_views_user_time ON views(user_id, created_at DESC);

CREATE TABLE daily_quests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  active_date TEXT NOT NULL UNIQUE           -- YYYY-MM-DD (UTC)
);
CREATE TABLE quest_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quest_id INTEGER NOT NULL REFERENCES daily_quests(id) ON DELETE CASCADE,
  discovery_id INTEGER NOT NULL REFERENCES discoveries(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','featured','rejected')),
  created_at INTEGER NOT NULL,
  UNIQUE (quest_id, discovery_id)
);
CREATE INDEX idx_qsub_quest ON quest_submissions(quest_id, status);

CREATE TABLE same_thought_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  active_date TEXT NOT NULL UNIQUE
);
CREATE TABLE same_thought_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES same_thought_questions(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  answer TEXT NOT NULL,
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending','approved','rejected','hidden')),
  report_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (question_id, user_id)
);
CREATE INDEX idx_sta_question ON same_thought_answers(question_id, moderation_status);

CREATE TABLE unsent_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  recipient_label TEXT NOT NULL DEFAULT '',  -- generic, e.g. "my younger self"; never a name
  message TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending','approved','rejected','hidden')),
  report_count INTEGER NOT NULL DEFAULT 0,
  reaction_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_unsent_status ON unsent_messages(moderation_status, created_at DESC);
CREATE INDEX idx_unsent_hash ON unsent_messages(content_hash);
CREATE TABLE unsent_reactions (
  message_id INTEGER NOT NULL REFERENCES unsent_messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reaction_type TEXT NOT NULL CHECK (reaction_type IN ('felt','same','hope')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id, reaction_type)
);
CREATE TRIGGER trg_unsent_react_add AFTER INSERT ON unsent_reactions BEGIN
  UPDATE unsent_messages SET reaction_count = reaction_count + 1 WHERE id = NEW.message_id; END;
CREATE TRIGGER trg_unsent_react_del AFTER DELETE ON unsent_reactions BEGIN
  UPDATE unsent_messages SET reaction_count = MAX(reaction_count - 1, 0) WHERE id = OLD.message_id; END;

CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('discovery','trail','unsent','answer','collection')),
  target_id INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('unsafe','spam','harassment','personal_info','broken','other')),
  details TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  UNIQUE (reporter_id, target_type, target_id)
);
CREATE INDEX idx_reports_status ON reports(status, created_at DESC);
CREATE INDEX idx_reports_target ON reports(target_type, target_id);

CREATE TABLE shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'link',
  referral_code TEXT NOT NULL UNIQUE,
  visits INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_shares_created ON shares(created_at);

-- Privacy-friendly analytics: no user id, no IP, only aggregate-able facts.
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,                        -- stumble | open | visit | referral_visit | share | submit
  target_type TEXT,
  target_id TEXT,
  referral_code TEXT,
  ref_host TEXT,
  day TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_events_type_time ON events(type, created_at);
CREATE INDEX idx_events_day ON events(day, type);
CREATE INDEX idx_events_target ON events(target_type, target_id, type);

-- Rate limiting. Subjects are salted hashes (IP hashes rotate daily and are purged).
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_rl_expires ON rate_limits(expires_at);

CREATE TABLE admin_sessions (
  id TEXT PRIMARY KEY,                       -- sha256 of token
  role TEXT NOT NULL CHECK (role IN ('admin','moderator')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE admin_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_admin_log_time ON admin_log(created_at DESC);

CREATE TABLE domain_blocklist (
  domain TEXT PRIMARY KEY,
  reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

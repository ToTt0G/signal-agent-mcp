export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  chat_type TEXT NOT NULL CHECK(chat_type IN ('dm', 'group', 'self')),
  display_name TEXT NOT NULL,
  phone_number TEXT,
  uuid TEXT,
  group_id TEXT,
  policy TEXT NOT NULL DEFAULT 'ignored' CHECK(policy IN ('ignored', 'read_only', 'draft_only', 'auto_send')),
  metadata_json TEXT,
  last_message_at INTEGER,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chats_policy ON chats(policy);
CREATE INDEX IF NOT EXISTS idx_chats_last_msg ON chats(last_message_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  signal_timestamp INTEGER NOT NULL,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  is_from_self INTEGER NOT NULL DEFAULT 0,
  is_hub_sent INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL DEFAULT '',
  quote_timestamp INTEGER,
  quote_author TEXT,
  mentions_json TEXT,
  attachments_json TEXT,
  reactions_json TEXT,
  extras_json TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  raw_type TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_chat_ts ON messages(chat_id, signal_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_messages_chat_ts_sender ON messages(chat_id, signal_timestamp, sender_id);
CREATE INDEX IF NOT EXISTS idx_messages_quote ON messages(chat_id, quote_timestamp);
CREATE INDEX IF NOT EXISTS idx_messages_ts ON messages(signal_timestamp);

CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
  body,
  sender_name,
  content='messages',
  content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid, body, sender_name)
  VALUES (new.rowid, new.body, new.sender_name);
END;

CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, body, sender_name)
  VALUES ('delete', old.rowid, old.body, old.sender_name);
END;

CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, body, sender_name)
  VALUES ('delete', old.rowid, old.body, old.sender_name);
  INSERT INTO messages_fts(rowid, body, sender_name)
  VALUES (new.rowid, new.body, new.sender_name);
END;

CREATE TABLE IF NOT EXISTS hub_sent_timestamps (
  signal_timestamp INTEGER PRIMARY KEY,
  chat_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  attachments_json TEXT,
  send_options_json TEXT,
  quote_timestamp INTEGER,
  quote_author TEXT,
  reason TEXT,
  created_by TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'sent', 'discarded', 'failed')),
  approval_msg_timestamp INTEGER,
  sent_signal_timestamp INTEGER,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_drafts_status_updated ON drafts(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_drafts_approval_ts ON drafts(approval_msg_timestamp);

CREATE TABLE IF NOT EXISTS targets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK(kind IN ('t3_webhook', 'claude_routine', 'generic_webhook')),
  url TEXT NOT NULL,
  secret TEXT,
  header_name TEXT,
  signature_prefix TEXT,
  signature_encoding TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  metadata_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  target_id TEXT NOT NULL REFERENCES targets(id) ON DELETE CASCADE,
  chat_ids_json TEXT,
  chat_types_json TEXT,
  sender_allowlist_json TEXT,
  sender_blocklist_json TEXT,
  direction TEXT NOT NULL DEFAULT 'incoming' CHECK(direction IN ('incoming', 'self', 'both')),
  match_type TEXT NOT NULL DEFAULT 'all' CHECK(match_type IN ('all', 'prefix', 'keywords', 'regex', 'mentioned_only')),
  match_value TEXT,
  require_attachment INTEGER NOT NULL DEFAULT 0,
  coalesce_seconds INTEGER NOT NULL DEFAULT 15,
  cooldown_seconds INTEGER NOT NULL DEFAULT 0,
  extra_instructions TEXT,
  last_fired_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mcp_subscriptions (
  id TEXT PRIMARY KEY,
  principal TEXT NOT NULL,
  event_name TEXT NOT NULL,
  arguments_json TEXT NOT NULL,
  canonical_key TEXT NOT NULL UNIQUE,
  delivery_mode TEXT NOT NULL CHECK(delivery_mode IN ('webhook', 'poll')),
  webhook_url TEXT,
  webhook_secret TEXT,
  cursor TEXT,
  expires_at TEXT,
  last_delivered_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS event_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  event_name TEXT NOT NULL,
  chat_id TEXT,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_event_log_name_seq ON event_log(event_name, seq);

CREATE TABLE IF NOT EXISTS delivery_log (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  destination_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  status TEXT NOT NULL,
  http_status INTEGER,
  error_message TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_log_created ON delivery_log(created_at DESC);

CREATE TABLE IF NOT EXISTS oauth_clients (
  client_id TEXT PRIMARY KEY,
  client_secret_hash TEXT,
  client_name TEXT,
  redirect_uris_json TEXT NOT NULL,
  token_endpoint_auth_method TEXT NOT NULL,
  is_cimd INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  scope TEXT NOT NULL,
  resource TEXT,
  code_challenge TEXT NOT NULL,
  code_challenge_method TEXT NOT NULL,
  principal TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS oauth_tokens (
  token_hash TEXT PRIMARY KEY,
  token_type TEXT NOT NULL CHECK(token_type IN ('access', 'refresh')),
  client_id TEXT NOT NULL,
  principal TEXT NOT NULL,
  scope TEXT NOT NULL,
  resource TEXT,
  refresh_family_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_oauth_tokens_family ON oauth_tokens(refresh_family_id);

CREATE TABLE IF NOT EXISTS admin_sessions (
  session_hash TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK(source IN ('signal_incoming', 'approvals_upload', 'agent_upload', 'admin_upload')),
  chat_id TEXT REFERENCES chats(id) ON DELETE SET NULL,
  message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  signal_attachment_id TEXT,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  caption TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attachments_created ON attachments(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_attachments_chat ON attachments(chat_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_attachments_source ON attachments(source, created_at DESC);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  phone_number TEXT,
  uuid TEXT,
  username TEXT,
  display_name TEXT NOT NULL,
  contact_name TEXT,
  given_name TEXT,
  family_name TEXT,
  nickname TEXT,
  nickname_given_name TEXT,
  nickname_family_name TEXT,
  profile_given_name TEXT,
  profile_family_name TEXT,
  profile_full_name TEXT,
  about TEXT,
  about_emoji TEXT,
  signal_note TEXT,
  color TEXT,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  is_unregistered INTEGER NOT NULL DEFAULT 0,
  profile_sharing INTEGER NOT NULL DEFAULT 0,
  message_expiration_time INTEGER NOT NULL DEFAULT 0,
  has_avatar INTEGER NOT NULL DEFAULT 0,
  is_self INTEGER NOT NULL DEFAULT 0,
  profile_updated_at INTEGER,
  raw_json TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_contacts_phone ON contacts(phone_number);
CREATE INDEX IF NOT EXISTS idx_contacts_uuid ON contacts(uuid);
CREATE INDEX IF NOT EXISTS idx_contacts_username ON contacts(username);
CREATE INDEX IF NOT EXISTS idx_contacts_display_name ON contacts(display_name);

CREATE TABLE IF NOT EXISTS group_members (
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  member_key TEXT NOT NULL,
  contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
  phone_number TEXT,
  uuid TEXT,
  username TEXT,
  role TEXT NOT NULL CHECK(role IN ('admin', 'member', 'pending', 'requesting', 'banned')),
  label TEXT,
  label_emoji TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (chat_id, member_key, role)
);

CREATE INDEX IF NOT EXISTS idx_group_members_chat ON group_members(chat_id);
CREATE INDEX IF NOT EXISTS idx_group_members_contact ON group_members(contact_id);
CREATE INDEX IF NOT EXISTS idx_group_members_phone ON group_members(phone_number);
CREATE INDEX IF NOT EXISTS idx_group_members_uuid ON group_members(uuid);

CREATE TABLE IF NOT EXISTS entity_context (
  entity_type TEXT NOT NULL CHECK(entity_type IN ('contact', 'chat')),
  entity_id TEXT NOT NULL,
  aliases_json TEXT,
  relationship TEXT,
  tags_json TEXT,
  preferred_language TEXT,
  tone TEXT,
  notes TEXT,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id)
);

CREATE TABLE IF NOT EXISTS poll_votes (
  chat_id TEXT NOT NULL,
  poll_author TEXT NOT NULL,
  poll_timestamp INTEGER NOT NULL,
  vote_count INTEGER NOT NULL DEFAULT 0,
  last_options_json TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (chat_id, poll_author, poll_timestamp)
);

CREATE TABLE IF NOT EXISTS scheduled_messages (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '',
  attachments_json TEXT,
  send_options_json TEXT,
  quote_timestamp INTEGER,
  quote_author TEXT,
  draft_id TEXT REFERENCES drafts(id) ON DELETE SET NULL,
  scheduled_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  sent_signal_timestamp INTEGER,
  error_message TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_scheduled_messages_due ON scheduled_messages(status, scheduled_at ASC);
`;

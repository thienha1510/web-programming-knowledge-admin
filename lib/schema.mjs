export function bindStore(db, transaction) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      displayName TEXT NOT NULL,
      passwordHash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'learner')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
      createdAt TEXT NOT NULL,
      lastActive TEXT,
      lastStep TEXT
    ) STRICT;

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expiresAt INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS session_user ON sessions(userId);

    CREATE TABLE IF NOT EXISTS learner_support (
      userId INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      flag TEXT NOT NULL CHECK(flag IN ('none', 'needs_help', 'in_progress', 'resolved')),
      note TEXT NOT NULL,
      revision INTEGER NOT NULL,
      updatedAt TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS password_resets (
      userId INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      token TEXT UNIQUE NOT NULL,
      expiresAt INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS password_reset_expiry ON password_resets(expiresAt);

    CREATE TABLE IF NOT EXISTS account_events (
      id INTEGER PRIMARY KEY,
      learnerId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      actorId INTEGER NOT NULL REFERENCES users(id),
      kind TEXT NOT NULL,
      at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS account_event_learner ON account_events(learnerId, id DESC);

    CREATE TABLE IF NOT EXISTS page_codes (
      code TEXT PRIMARY KEY,
      verifier TEXT NOT NULL,
      role TEXT NOT NULL,
      sessionToken TEXT NOT NULL REFERENCES sessions(token) ON DELETE CASCADE,
      expiresAt INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS page_code_session ON page_codes(sessionToken);
    CREATE INDEX IF NOT EXISTS page_code_expiry ON page_codes(expiresAt);

    CREATE TABLE IF NOT EXISTS page_tokens (
      token TEXT PRIMARY KEY,
      role TEXT NOT NULL,
      sessionToken TEXT NOT NULL REFERENCES sessions(token) ON DELETE CASCADE,
      expiresAt INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS page_token_session ON page_tokens(sessionToken);
    CREATE INDEX IF NOT EXISTS page_token_expiry ON page_tokens(expiresAt);

    CREATE TABLE IF NOT EXISTS scores (
      userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      value INTEGER NOT NULL,
      at TEXT NOT NULL,
      PRIMARY KEY (userId, key)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY,
      userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      step TEXT NOT NULL,
      at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS event_time ON events(at DESC);
    CREATE INDEX IF NOT EXISTS event_user ON events(userId, id DESC);
  `);

  const statement = sql => db.prepare(sql);
  const byId = statement('SELECT * FROM users WHERE id = ?');
  const byName = statement('SELECT * FROM users WHERE username = ?');
  const learners = statement(`SELECT u.id, u.username, u.displayName, u.status, u.createdAt, u.lastActive, u.lastStep,
    COALESCE(s.flag, 'none') AS supportFlag FROM users u LEFT JOIN learner_support s ON s.userId = u.id
    WHERE u.role = 'learner' ORDER BY u.id DESC`);
  const addUser = statement('INSERT INTO users (username, displayName, passwordHash, role, createdAt) VALUES (?, ?, ?, ?, ?) ON CONFLICT(username) DO NOTHING RETURNING id');
  const setStatus = statement("UPDATE users SET status = ? WHERE id = ? AND role = 'learner'");
  const setPassword = statement("UPDATE users SET passwordHash = ? WHERE id = ?");
  const setDisplayName = statement("UPDATE users SET displayName = ? WHERE id = ? AND role = 'learner'");
  const supportProfile = statement('SELECT flag, note, revision, updatedAt FROM learner_support WHERE userId = ?');
  const saveSupportProfile = statement(`INSERT INTO learner_support VALUES (?, ?, ?, 1, ?)
    ON CONFLICT(userId) DO UPDATE SET flag = excluded.flag, note = excluded.note,
    revision = learner_support.revision + 1, updatedAt = excluded.updatedAt`);
  const recordAccountEvent = statement('INSERT INTO account_events (learnerId, actorId, kind, at) VALUES (?, ?, ?, ?)');
  const eventProjection = `SELECT e.id, e.learnerId, e.kind, e.at, actor.displayName AS actorName,
    actor.role AS actorRole, learner.displayName AS learnerName, learner.username AS learnerUsername
    FROM account_events e JOIN users actor ON actor.id = e.actorId JOIN users learner ON learner.id = e.learnerId`;
  const accountEvents = statement(eventProjection + ' WHERE e.id < ? ORDER BY e.id DESC LIMIT ?');
  const learnerAccountEvents = statement(eventProjection + ' WHERE e.learnerId = ? AND e.id < ? ORDER BY e.id DESC LIMIT ?');
  const savePasswordReset = statement(`INSERT INTO password_resets VALUES (?, ?, ?)
    ON CONFLICT(userId) DO UPDATE SET token = excluded.token, expiresAt = excluded.expiresAt`);
  const activePasswordReset = statement('SELECT expiresAt FROM password_resets WHERE userId = ? AND expiresAt > ?');
  const canRedeemReset = statement(`SELECT 1 FROM password_resets r JOIN users u ON u.id = r.userId
    WHERE r.token = ? AND r.expiresAt > ? AND u.role = 'learner' AND u.status = 'active'`);
  const redeemPasswordReset = statement(`DELETE FROM password_resets WHERE token = ? AND expiresAt > ?
    AND userId IN (SELECT id FROM users WHERE role = 'learner' AND status = 'active') RETURNING userId`);
  const removePasswordReset = statement('DELETE FROM password_resets WHERE userId = ?');
  const expirePasswordResets = statement('DELETE FROM password_resets WHERE expiresAt <= ?');
  const insertSession = statement('INSERT INTO sessions VALUES (?, ?, ?)');
  const session = statement("SELECT u.* FROM sessions s JOIN users u ON u.id = s.userId WHERE s.token = ? AND s.expiresAt > ? AND u.status = 'active'");
  const removeSession = statement('DELETE FROM sessions WHERE token = ?');
  const removeSessions = statement('DELETE FROM sessions WHERE userId = ?');
  const activeSessions = statement('SELECT count(*) AS count FROM sessions WHERE userId = ? AND expiresAt > ?');
  const expire = statement('DELETE FROM sessions WHERE expiresAt <= ?');
  const issueCode = statement('INSERT INTO page_codes VALUES (?, ?, ?, ?, ?)');
  const takeCode = statement('DELETE FROM page_codes WHERE code = ? AND verifier = ? AND role = ? AND expiresAt > ? RETURNING sessionToken');
  const expireCodes = statement('DELETE FROM page_codes WHERE expiresAt <= ?');
  const issuePageToken = statement('INSERT INTO page_tokens VALUES (?, ?, ?, ?)');
  const pageToken = statement('SELECT sessionToken FROM page_tokens WHERE token = ? AND role = ? AND expiresAt > ?');
  const expirePageTokens = statement('DELETE FROM page_tokens WHERE expiresAt <= ?');
  const touch = statement('UPDATE users SET lastActive = ?, lastStep = COALESCE(?, lastStep) WHERE id = ?');
  const addEvent = statement('INSERT INTO events (userId, kind, step, at) VALUES (?, ?, ?, ?)');
  const lastEvent = statement('SELECT at, kind, step FROM events WHERE userId = ? ORDER BY id DESC LIMIT 1');
  const recentEvents = statement(`SELECT e.*, u.username, u.displayName FROM events e JOIN users u ON u.id = e.userId
    WHERE u.role = 'learner' ORDER BY e.id DESC LIMIT ?`);
  const userEvents = statement('SELECT * FROM events WHERE userId = ? ORDER BY id DESC LIMIT ?');
  const activity = statement(`SELECT date(e.at, '+7 hours') AS day, count(DISTINCT e.userId) AS count FROM events e
    JOIN users u ON u.id = e.userId WHERE e.at >= ? AND e.kind <> 'registered' AND u.role = 'learner' GROUP BY day`);
  const viewed = statement("SELECT DISTINCT userId, substr(step, 1, instr(step, '/') - 1) AS course FROM events WHERE kind = 'view' AND step <> ''");
  const getScores = statement('SELECT key, value, at FROM scores WHERE userId = ?');
  const allScores = statement('SELECT userId, key, value, at FROM scores');
  const bestScore = statement(`INSERT INTO scores VALUES (?, ?, ?, ?) ON CONFLICT(userId, key)
    DO UPDATE SET value = excluded.value, at = excluded.at WHERE excluded.value > scores.value RETURNING key`);

  return { db, transaction, byId, byName, learners, addUser, setStatus, setPassword, setDisplayName,
    supportProfile, saveSupportProfile, recordAccountEvent, accountEvents, learnerAccountEvents, savePasswordReset,
    activePasswordReset, canRedeemReset, redeemPasswordReset, removePasswordReset, expirePasswordResets,
    activeSessions, insertSession, session,
    removeSession, removeSessions, expire, issueCode, takeCode, expireCodes, issuePageToken, pageToken, expirePageTokens, touch, addEvent, lastEvent, recentEvents, userEvents, activity,
    viewed, getScores, allScores, bestScore };
}

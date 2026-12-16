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
  const learners = statement("SELECT id, username, displayName, status, createdAt, lastActive, lastStep FROM users WHERE role = 'learner' ORDER BY id DESC");
  const addUser = statement('INSERT INTO users (username, displayName, passwordHash, role, createdAt) VALUES (?, ?, ?, ?, ?) ON CONFLICT(username) DO NOTHING RETURNING id');
  const setStatus = statement("UPDATE users SET status = ? WHERE id = ? AND role = 'learner'");
  const setPassword = statement("UPDATE users SET passwordHash = ? WHERE id = ?");
  const insertSession = statement('INSERT INTO sessions VALUES (?, ?, ?)');
  const session = statement("SELECT u.* FROM sessions s JOIN users u ON u.id = s.userId WHERE s.token = ? AND s.expiresAt > ? AND u.status = 'active'");
  const removeSession = statement('DELETE FROM sessions WHERE token = ?');
  const removeSessions = statement('DELETE FROM sessions WHERE userId = ?');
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

  return { db, transaction, byId, byName, learners, addUser, setStatus, setPassword, insertSession, session,
    removeSession, removeSessions, expire, issueCode, takeCode, expireCodes, issuePageToken, pageToken, expirePageTokens, touch, addEvent, lastEvent, recentEvents, userEvents, activity,
    viewed, getScores, allScores, bestScore };
}

import { createHash } from 'node:crypto';
import { renderAccessPage } from './access-page.mjs';
import { day, hashPassword, verifyPassword, normalizeUsername, validUsername, validPassword, validHash,
  newToken, tokenHash, readToken, sessionCookie } from './auth.mjs';
import { publicUser, dashboard, listReports, detailReport, filterReports, learnerCsv, describeStep,
  supportLabels } from './reports.mjs';


export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function json(status, data, headers) {
  return Response.json(data, { status, headers });
}

async function body(req, limit = 32_768) {
  if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    throw new HttpError(415, 'Yêu cầu phải dùng định dạng JSON.');
  }
  const chunks = [];
  let size = 0;
  if (Number(req.headers.get('content-length')) > limit) throw new HttpError(413, 'Dữ liệu quá lớn.');
  for await (const chunk of req.body ?? []) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Dữ liệu quá lớn.');
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {}
  throw new HttpError(400, 'Dữ liệu không hợp lệ.');
}

function limitAuth() {
  const attempts = new Map();
  const windowMs = 10 * 60_000;
  let lastCleanup = 0;
  let pending = 0;
  return async (key, max, work) => {
    const now = Date.now();
    if (now - lastCleanup > 60_000) {
      for (const [address, item] of attempts) if (item.expires <= now) attempts.delete(address);
      lastCleanup = now;
    }
    let entry = attempts.get(key);
    if (!entry || entry.expires <= now) entry = { count: 0, expires: now + windowMs };
    if (entry.count >= max || pending >= 1 || (attempts.size >= 5000 && !attempts.has(key))) {
      throw new HttpError(429, 'Có quá nhiều yêu cầu. Vui lòng thử lại sau.');
    }
    entry.count++;
    attempts.set(key, entry);
    pending++;
    try { return await work(); }
    finally { pending--; }
  };
}


const secretPattern = /^[\w-]{43}$/;
const roles = ['admin', 'learner'];
// Administrators can study, while learner-scoped tokens still cannot call admin APIs.
const canAccessRole = (user, role) => user?.role === role || (role === 'learner' && user?.role === 'admin');
const resetLifetime = 30 * 60_000;
const emptySupport = { flag: 'none', note: '', revision: 0, updatedAt: null };
const challengeFor = verifier => createHash('sha256').update(verifier).digest('base64url');
const redirect = location => new Response(null, { status: 303, headers: { Location: location } });

function displayNameFor(value, fallback = '') {
  const name = (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '') || fallback;
  if (name.length < 2 || name.length > 60 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new HttpError(400, 'Họ tên cần có từ 2 đến 60 ký tự.');
  }
  return name;
}

function newPasswordFor(data, confirmRequired) {
  if (!validPassword(data.password)) throw new HttpError(400, 'Mật khẩu cần từ 8 ký tự, tối đa 256 byte.');
  if ((confirmRequired || data.confirm !== undefined) && data.password !== data.confirm) {
    throw new HttpError(400, 'Mật khẩu xác nhận chưa khớp.');
  }
  return data.password;
}

export async function createService({ env, store, catalog, authPage }) {
  const pages = env.PAGES_SITE_URL ? new URL(env.PAGES_SITE_URL) : null;
  const secure = env.PUBLIC_ORIGIN?.startsWith('https://') ?? env.COOKIE_SECURE === 'true';
  const adminName = normalizeUsername(env.ADMIN_USERNAME ?? 'hant12');
  if (!validUsername(adminName)) throw new Error('ADMIN_USERNAME không hợp lệ.');
  const authGuard = limitAuth();
  if (!store.byName.get(adminName)) {
    const suppliedHash = env.ADMIN_PASSWORD_HASH;
    if (!validHash(suppliedHash) && !validPassword(env.ADMIN_PASSWORD)) {
      throw new Error('Cần cấu hình ADMIN_PASSWORD hoặc ADMIN_PASSWORD_HASH để khởi tạo tài khoản quản trị.');
    }
    const hash = validHash(suppliedHash) ? suppliedHash : await hashPassword(env.ADMIN_PASSWORD);
    store.addUser.get(adminName, 'Quản trị viên', hash, 'admin', new Date().toISOString());
  }
  if (store.byName.get(adminName)?.role !== 'admin') {
    throw new Error('ADMIN_USERNAME đang được sử dụng bởi một học viên.');
  }

  const cookieName = role => (secure ? '__Host-' : '') + 'wf_' + role;
  function cookieToken(headers, role) {
    const token = readToken(headers, cookieName(role));
    const id = token ? tokenHash(token) : null;
    if (role !== 'learner' || (id && store.session.get(id, Date.now()))) return id;
    const adminToken = readToken(headers, cookieName('admin'));
    return adminToken ? tokenHash(adminToken) : null;
  }
  function sessionId(headers, role) {
    const bearer = /^Bearer ([\w-]{43})$/.exec(headers.get('authorization') ?? '');
    if (bearer && headers.get('origin') === pages?.origin) {
      return store.pageToken.get(tokenHash(bearer[1]), role, Date.now())?.sessionToken ?? null;
    }
    return cookieToken(headers, role);
  }
  function userFor(headers, role) {
    const id = sessionId(headers, role);
    const user = id && store.session.get(id, Date.now());
    return canAccessRole(user, role) ? user : null;
  }
  const authorize = (req, role) => {
    const user = userFor(req.headers, role);
    if (!canAccessRole(user, role)) throw new HttpError(401, 'Vui lòng đăng nhập để tiếp tục.');
    return user;
  };

  function startSession(id, role) {
    const token = newToken();
    const lifetime = store.byId.get(id)?.role === 'admin' ? day / 3 : 7 * day;
    store.expire.run(Date.now());
    store.insertSession.run(tokenHash(token), id, Date.now() + lifetime);
    return { 'Set-Cookie': sessionCookie(cookieName(role), token, lifetime, secure) };
  }

  function signOut(req, role) {
    const token = sessionId(req.headers, role);
    if (token) store.removeSession.run(token);
    return json(200, { ok: true }, { 'Set-Cookie': sessionCookie(cookieName(role), '', 0, secure) });
  }

  const profileKey = user => tokenHash(user.id + '/' + user.username + '/' + user.createdAt).slice(0, 24);

  async function handleAuth(req, path, now, address) {
    const role = path.includes('/admin/') ? 'admin' : 'learner';
    const action = path.split('/').at(-1);
    if (action === 'session' && req.method === 'GET') return json(200, { user: publicUser(authorize(req, role)) });
    if (req.method !== 'POST') throw new HttpError(405, 'Phương thức không hợp lệ.');
    const data = await body(req, 4096);
    if (action === 'logout') {
      const user = userFor(req.headers, role);
      if (role === 'learner' && user && data.profile !== profileKey(user)) throw new HttpError(409, 'Tài khoản học đã thay đổi.');
      return signOut(req, role);
    }
    const username = normalizeUsername(data.username);
    if (!validUsername(username) || !validPassword(data.password)) {
      throw new HttpError(400, action === 'login' ? 'Tên đăng nhập hoặc mật khẩu không đúng.' :
        'Tên đăng nhập phải có 3–32 ký tự ASCII (chữ, số, dấu chấm, gạch dưới hoặc gạch ngang). Mật khẩu từ 8 ký tự, tối đa 256 byte.');
    }
    const guard = (max, work) => authGuard(address + '/' + role + '/' + action, max, work);
    if (action === 'register' && role === 'learner') {
      if (data.confirmPassword !== data.password) throw new HttpError(400, 'Mật khẩu nhập lại không khớp.');
      const displayName = displayNameFor(data.displayName, username);
      const hash = await guard(12, () => hashPassword(data.password));
      const user = store.transaction(() => {
        const result = store.addUser.get(username, displayName, hash, role, now);
        if (!result) throw new HttpError(409, 'Tên đăng nhập đã được sử dụng.');
        store.addEvent.run(result.id, 'registered', '', now);
        return store.byId.get(result.id);
      });
      return json(201, { user: publicUser(user) });
    }
    if (action !== 'login') throw new HttpError(404, 'Không tìm thấy API.');
    const candidate = store.byName.get(username);
    const matches = await guard(18, () => verifyPassword(data.password, candidate?.passwordHash));
    const user = store.byName.get(username);
    if (!matches || !canAccessRole(user, role) || user.status !== 'active' || user.passwordHash !== candidate.passwordHash) {
      throw new HttpError(401, 'Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản đã bị tạm khóa.');
    }
    return json(200, { user: publicUser(user) }, startSession(user.id, role));
  }

  async function changePassword(req, role, address) {
    if (req.method !== 'POST') throw new HttpError(405, 'Phương thức không hợp lệ.');
    const user = authorize(req, role);
    const data = await body(req, 4096);
    const password = newPasswordFor(data, role === 'learner');
    if (!validPassword(data.currentPassword)) throw new HttpError(400, 'Mật khẩu hiện tại chưa đúng.');
    if (data.currentPassword === password) throw new HttpError(400, 'Hãy chọn mật khẩu mới khác mật khẩu hiện tại.');
    const hash = await authGuard(address + '/' + role + '/password', 8, async () => {
      if (!await verifyPassword(data.currentPassword, user.passwordHash)) throw new HttpError(400, 'Mật khẩu hiện tại chưa đúng.');
      return hashPassword(password);
    });
    const current = userFor(req.headers, role);
    if (current?.id !== user.id || current.passwordHash !== user.passwordHash) {
      throw new HttpError(401, 'Phiên đăng nhập đã kết thúc.');
    }
    const headers = store.transaction(() => {
      store.setPassword.run(hash, user.id);
      store.removeSessions.run(user.id);
      if (role === 'learner') {
        store.removePasswordReset.run(user.id);
        store.recordAccountEvent.run(user.id, user.id, 'password_changed', new Date().toISOString());
      }
      return startSession(user.id, role);
    });
    return json(200, { ok: true }, headers);
  }

  async function resetPassword(req, address) {
    if (req.method !== 'POST') throw new HttpError(405, 'Phương thức không hợp lệ.');
    const data = await body(req, 4096);
    const password = newPasswordFor(data, true);
    const invalid = () => new HttpError(400, 'Liên kết không hợp lệ, đã dùng hoặc đã hết hạn. Hãy xin liên kết mới.');
    if (typeof data.token !== 'string' || !secretPattern.test(data.token)) throw invalid();
    const digest = tokenHash(data.token);
    if (!store.canRedeemReset.get(digest, Date.now())) throw invalid();
    const hash = await authGuard(address + '/learner/reset', 10, () => hashPassword(password));
    const session = userFor(req.headers, 'learner');
    const userId = store.transaction(() => {
      const grant = store.redeemPasswordReset.get(digest, Date.now());
      if (!grant) throw invalid();
      store.setPassword.run(hash, grant.userId);
      store.removeSessions.run(grant.userId);
      store.recordAccountEvent.run(grant.userId, grant.userId, 'password_reset', new Date().toISOString());
      return grant.userId;
    });
    const headers = session?.id === userId ? { 'Set-Cookie': sessionCookie(cookieName('learner'), '', 0, secure) } : undefined;
    return json(200, { ok: true }, headers);
  }

  async function learner(req, pathname, now) {
    const user = authorize(req, 'learner');
    if (pathname === '/api/learner/progress' && req.method === 'GET') {
      const scores = Object.fromEntries(store.getScores.all(user.id).filter(row => catalog.scores.has(row.key))
        .map(row => [row.key, row.value]));
      return json(200, { user: publicUser(user), profile: profileKey(user), scores });
    }
    if (req.method !== 'POST') throw new HttpError(404, 'Không tìm thấy API.');
    const data = await body(req);
    const current = userFor(req.headers, 'learner');
    if (!current) throw new HttpError(401, 'Phiên học đã hết hạn.');
    if (current.id !== user.id || data.profile !== profileKey(current)) throw new HttpError(409, 'Tài khoản học đã thay đổi.');
    if (pathname === '/api/learner/activity') {
      if (!catalog.steps.has(data.step)) throw new HttpError(400, 'Bài học hoặc bài kiểm tra không hợp lệ.');
      store.transaction(() => {
        const last = store.lastEvent.get(user.id);
        store.touch.run(now, data.step, user.id);
        if (last?.kind !== 'view' || last.step !== data.step || Date.parse(now) - Date.parse(last.at) >= 300_000) {
          store.addEvent.run(user.id, 'view', data.step, now);
        }
      });
    } else if (pathname === '/api/learner/progress') {
      if (!Array.isArray(data.scores) || data.scores.length > catalog.scores.size ||
        data.scores.some(item => !catalog.scores.has(item?.key) || !Number.isInteger(item.value) ||
          item.value < 0 || item.value > catalog.scores.get(item.key).max)) {
        throw new HttpError(400, 'Mã bài hoặc điểm không hợp lệ.');
      }
      store.transaction(() => {
        const before = new Map(store.getScores.all(user.id).map(row => [row.key, row]));
        const touched = new Set();
        for (const { key, value } of data.scores) {
          if (!store.bestScore.get(user.id, key, value, now)) continue;
          touched.add(catalog.scores.get(key).step);
        }
        if (!touched.size) return;
        const after = new Map(store.getScores.all(user.id).map(row => [row.key, row]));
        store.touch.run(now, null, user.id);
        for (const step of touched) {
          const passed = describeStep(step, after, catalog).passed && !describeStep(step, before, catalog).passed;
          store.addEvent.run(user.id, passed ? (step.type === 'exam' ? 'exam_passed' : 'lesson_done') : 'scored', step.key, now);
        }
      });
    } else throw new HttpError(404, 'Không tìm thấy API.');
    return json(200, { ok: true });
  }

  async function admin(req, url, now) {
    const user = authorize(req, 'admin');
    const path = url.pathname;
    if (req.method === 'GET' && path === '/api/admin/dashboard') {
      const days = Number(url.searchParams.get('days'));
      return json(200, dashboard(store, catalog, Date.parse(now), [7, 14, 30].includes(days) ? days : 7));
    }
    if (req.method === 'GET' && ['/api/admin/learners', '/api/admin/learners.csv'].includes(path)) {
      const rows = filterReports(listReports(store, catalog, Date.parse(now)), url.searchParams, catalog);
      if (path.endsWith('.csv')) {
        return new Response(learnerCsv(rows), { headers: { 'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="web-foundations-learners.csv"' } });
      }
      const size = 10;
      const pages = Math.max(1, Math.ceil(rows.length / size));
      const page = Math.min(pages, Math.max(1, Number.parseInt(url.searchParams.get('page'), 10) || 1));
      return json(200, { rows: rows.slice((page - 1) * size, page * size), total: rows.length, page, pages,
        courses: [...catalog.tracks.values()].map(({ id, title }) => ({ id, title })) });
    }
    if (req.method === 'GET' && path === '/api/admin/account-events') {
      const learnerId = Number(url.searchParams.get('learner'));
      const before = Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER);
      if (!Number.isSafeInteger(before) || before < 1 || !Number.isSafeInteger(learnerId) || learnerId < 0) {
        throw new HttpError(400, 'Bộ lọc nhật ký không hợp lệ.');
      }
      const learner = learnerId ? store.byId.get(learnerId) : null;
      if (learnerId && learner?.role !== 'learner') throw new HttpError(404, 'Không tìm thấy học viên.');
      const size = 20;
      const records = learner ? store.learnerAccountEvents.all(learnerId, before, size + 1) :
        store.accountEvents.all(before, size + 1);
      const rows = records.slice(0, size);
      return json(200, { rows, next: records.length > size ? rows.at(-1).id : null,
        learner: learner ? publicUser(learner) : null });
    }
    const match = /^\/api\/admin\/learners\/(\d+)(?:\/(profile|password-reset|sessions))?$/.exec(path);
    if (!match) throw new HttpError(404, 'Không tìm thấy API.');
    return learnerAccount(req, user, Number(match[1]), match[2], now);
  }

  async function learnerAccount(req, adminUser, id, action, now) {
    if (!Number.isSafeInteger(id)) throw new HttpError(404, 'Không tìm thấy học viên.');
    const record = store.byId.get(id);
    if (record?.role !== 'learner') throw new HttpError(404, 'Không tìm thấy học viên.');
    if (!action && req.method === 'GET') {
      const time = Date.parse(now);
      const support = store.supportProfile.get(id) ?? emptySupport;
      const reset = store.activePasswordReset.get(id, time);
      return json(200, { ...detailReport(store, { ...record, supportFlag: support.flag }, catalog, time), support,
        account: { sessions: store.activeSessions.get(id, time).count,
          resetExpiresAt: reset ? new Date(reset.expiresAt).toISOString() : null,
          events: store.learnerAccountEvents.all(id, Number.MAX_SAFE_INTEGER, 5) } });
    }
    const methods = { profile: ['PATCH'], 'password-reset': ['POST', 'DELETE'], sessions: ['DELETE'] };
    if (!(methods[action] ?? ['PATCH']).includes(req.method)) throw new HttpError(405, 'Phương thức không hợp lệ.');
    const data = await body(req, 4096);
    if (userFor(req.headers, 'admin')?.id !== adminUser.id) throw new HttpError(401, 'Phiên quản trị đã hết hạn.');
    return store.transaction(() => {
      const current = store.byId.get(id);
      const audit = kind => store.recordAccountEvent.run(id, adminUser.id, kind, new Date().toISOString());
      if (action === 'profile') {
        const stored = store.supportProfile.get(id) ?? emptySupport;
        if (data.revision !== stored.revision) throw new HttpError(409, 'Hồ sơ đã thay đổi. Hãy tải lại trước khi lưu.');
        const displayName = displayNameFor(data.displayName);
        if (typeof data.flag !== 'string' || !Object.hasOwn(supportLabels, data.flag) || typeof data.note !== 'string' ||
          data.note.length > 700 || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(data.note.replace(/\r\n/g, '\n'))) {
          throw new HttpError(400, 'Chọn trạng thái hỗ trợ hợp lệ và nhập ghi chú tối đa 700 ký tự.');
        }
        const note = data.note.replace(/\r\n/g, '\n').trim();
        if (displayName === current.displayName && data.flag === stored.flag && note === stored.note) return json(200, { ok: true });
        if (displayName !== current.displayName) store.setDisplayName.run(displayName, id);
        store.saveSupportProfile.run(id, data.flag, note, new Date().toISOString());
        audit('profile_updated');
        return json(200, { ok: true });
      }
      const time = Date.now();
      if (action === 'password-reset') {
        store.expirePasswordResets.run(time);
        if (req.method === 'DELETE') {
          if (store.activePasswordReset.get(id, time)) {
            store.removePasswordReset.run(id);
            audit('reset_cancelled');
          }
          return json(200, { ok: true });
        }
        if (current.status !== 'active') throw new HttpError(409, 'Hãy mở khóa tài khoản trước khi cấp liên kết.');
        const token = newToken();
        const expiresAt = time + resetLifetime;
        store.savePasswordReset.run(id, tokenHash(token), expiresAt);
        audit('reset_issued');
        return json(201, { path: '/reset-password#' + token, expiresAt: new Date(expiresAt).toISOString() });
      }
      if (action === 'sessions') {
        const { count } = store.activeSessions.get(id, time);
        if (count > 0) {
          store.removeSessions.run(id);
          audit('sessions_revoked');
        }
        return json(200, { count });
      }
      if (!['active', 'suspended'].includes(data.status)) throw new HttpError(400, 'Trạng thái không hợp lệ.');
      if (data.status !== current.status) {
        store.setStatus.run(data.status, id);
        if (data.status === 'suspended') {
          store.removeSessions.run(id);
          store.removePasswordReset.run(id);
        }
        audit(data.status === 'suspended' ? 'account_suspended' : 'account_reopened');
      }
      return json(200, { status: data.status });
    });
  }

  function pageFor(role) {
    return new URL(role === 'admin' ? 'admin/' : './', pages);
  }

  async function pageAuthorize(req, url) {
    if (!pages || req.method !== 'GET') throw new HttpError(404, 'Không tìm thấy trang.');
    const { role, challenge, state } = Object.fromEntries(url.searchParams);
    if (!roles.includes(role) || !secretPattern.test(challenge ?? '') || !secretPattern.test(state ?? '')) {
      throw new HttpError(400, 'Phiên đăng nhập không hợp lệ. Hãy mở lại cổng Web Foundations.');
    }
    const parent = cookieToken(req.headers, role);
    if (!parent || !userFor(req.headers, role)) {
      const html = renderAccessPage(await authPage('access.html'), role).replace('</head>',
        '  <meta name="wf-pages-site" content="' + safeAttribute(pages.href) + '">\n</head>');
      return authHtml(html);
    }
    const code = newToken();
    store.expireCodes.run(Date.now());
    store.issueCode.run(tokenHash(code), challenge, role, parent, Date.now() + 120_000);
    const target = pageFor(role);
    target.hash = new URLSearchParams({ code, state }).toString();
    return redirect(target.href);
  }

  function safeAttribute(value) { return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;'); }

  function authHtml(html) {
    return new Response(html, { headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
    } });
  }

  async function securityPage(req, url) {
    if (req.method !== 'GET') throw new HttpError(404, 'Không tìm thấy trang.');
    const role = url.searchParams.get('role') === 'learner' ? 'learner' : 'admin';
    const reset = url.pathname === '/reset-password';
    const home = pages ? pageFor(reset ? 'learner' : role).href : role === 'learner' || reset ? '/learn/' : '/';
    if (!reset && !userFor(req.headers, role)) return redirect(home);
    const title = reset ? 'Đặt lại mật khẩu học viên' : role === 'learner' ? 'Đổi mật khẩu học viên' : 'Đổi mật khẩu quản trị';
    const fields = { home: safeAttribute(home), title, mode: reset ? 'reset' : role,
      currentPassword: reset ? '' : '<label>Mật khẩu hiện tại<input type="password" required name="currentPassword" autocomplete="current-password" minlength="8" maxlength="256"></label>',
      backLabel: role === 'admin' && !reset ? 'Quay lại quản trị' : 'Về trang học' };
    return authHtml((await authPage('security.html')).replace(/\{\{(\w+)\}\}/g, (_, field) => fields[field]));
  }

  async function pageExchange(req) {
    if (!pages || req.method !== 'POST' || req.headers.get('origin') !== pages.origin) {
      throw new HttpError(403, 'Nguồn yêu cầu không hợp lệ.');
    }
    const { code, verifier, role } = await body(req, 2048);
    if (!roles.includes(role) || typeof code !== 'string' || typeof verifier !== 'string' ||
      !secretPattern.test(code) || !secretPattern.test(verifier)) throw new HttpError(400, 'Mã đăng nhập không hợp lệ.');
    const token = newToken();
    store.transaction(() => {
      const now = Date.now();
      const grant = store.takeCode.get(tokenHash(code), challengeFor(verifier), role, now);
      const user = grant && store.session.get(grant.sessionToken, now);
      if (!canAccessRole(user, role)) throw new HttpError(401, 'Mã đăng nhập đã hết hạn.');
      store.expirePageTokens.run(now);
      store.issuePageToken.run(tokenHash(token), role, grant.sessionToken, now + 30 * 60_000);
    });
    return json(200, { token });
  }

  async function handle(req, address) {
    const url = new URL(req.url);
    const path = url.pathname;
    const origin = req.headers.get('origin');
    const fromPages = pages && origin === pages.origin;
    const headers = new Headers({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',
    });
    if (fromPages) {
      headers.set('Access-Control-Allow-Origin', pages.origin);
      headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      headers.set('Access-Control-Max-Age', '600');
    }
    try {
      let result;
      const now = new Date().toISOString();
      if (path.startsWith('/api/') && req.method === 'OPTIONS' && fromPages) {
        result = new Response(null, { status: 204 });
      } else if (path === '/authorize') result = await pageAuthorize(req, url);
      else if (path === '/security' || path === '/reset-password') result = await securityPage(req, url);
      else if (path === '/api/pages/exchange') result = await pageExchange(req);
      else {
        const isWrite = ['POST', 'PATCH', 'DELETE'].includes(req.method);
        if (isWrite && origin && origin !== (env.PUBLIC_ORIGIN ?? url.origin) && !fromPages) {
          throw new HttpError(403, 'Nguồn yêu cầu không hợp lệ.');
        }
        if (path === '/api/health' && req.method === 'GET') result = json(200, { ok: true });
        else if (['/api/admin/password', '/api/learner/password', '/api/learner/reset-password'].includes(path)) {
          if (fromPages) throw new HttpError(403, 'Hãy nhập mật khẩu tại màn hình xác thực.');
          result = path === '/api/learner/reset-password' ? await resetPassword(req, address) :
            await changePassword(req, path.includes('/admin/') ? 'admin' : 'learner', address);
        }
        else if (/^\/api\/auth\/(admin|learner)\/(session|login|logout|register)$/.test(path)) {
          if (fromPages && /\/(login|register)$/.test(path)) throw new HttpError(403, 'Hãy nhập mật khẩu tại màn hình xác thực.');
          result = await handleAuth(req, path, now, address);
        } else if (path.startsWith('/api/learner/')) result = await learner(req, path, now);
        else if (path.startsWith('/api/admin/')) result = await admin(req, url, now);
        else throw new HttpError(404, 'Không tìm thấy API.');
      }
      for (const [key, value] of headers) result.headers.set(key, value);
      return result;
    } catch (error) {
      if (error instanceof HttpError) return json(error.status, { error: error.message }, headers);
      console.error(error);
      return json(500, { error: 'Hệ thống gặp lỗi. Vui lòng thử lại.' }, headers);
    }
  }

  return { handle, userFor };
}

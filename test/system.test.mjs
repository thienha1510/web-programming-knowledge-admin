import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server.mjs';

test('learner and administrator sessions handle progress, reports, suspension and restart', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'web-foundations-'));
  const env = {
    DATABASE_PATH: join(folder, 'test.sqlite'),
    ADMIN_USERNAME: 'admin-test',
    ADMIN_PASSWORD: 'test-admin-password',
    PAGES_SITE_URL: 'https://pages.example/foundations/',
  };
  let server;
  let origin;
  async function launch() {
    server = await createApp(env);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = 'http://127.0.0.1:' + server.address().port;
  }
  async function stop() {
    if (!server?.listening) return;
    await new Promise(resolve => server.close(resolve));
  }
  async function call(path, { method = 'GET', data, cookie, from, token, redirect = 'manual' } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (from) headers.Origin = from;
    if (token) headers.Authorization = 'Bearer ' + token;
    if (data !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(origin + path, { method, headers, redirect,
      body: data === undefined ? undefined : JSON.stringify(data) });
    const content = response.headers.get('Content-Type') ?? '';
    return {
      status: response.status,
      cookie: response.headers.get('Set-Cookie')?.split(';')[0],
      cookieHeader: response.headers.get('Set-Cookie'),
      location: response.headers.get('Location'),
      cors: response.headers.get('Access-Control-Allow-Origin'),
      data: content.startsWith('application/json') ? await response.json() : await response.text(),
    };
  }

  try {
    await launch();
    assert.equal((await call('/')).status, 200);
    assert.equal((await call('/learn/')).location, '/learn/access');
    assert.equal((await call('/learn/app.js')).status, 401);
    assert.equal((await call('/api/admin/dashboard')).status, 401);
    const access = await call('/learn/access');
    assert.match(access.data, /CỔNG HỌC VIÊN/);
    assert.doesNotMatch(access.data, /href="\/"|Dành cho quản trị|\{\{/);
    assert.match((await call('/')).data, /QUẢN TRỊ ĐÀO TẠO/);

    const learnerInfo = { username: 'demo.student', displayName: 'Nguyễn Thị Mai', password: 'student-demo-password', confirmPassword: 'student-demo-password' };
    const register = () => call('/api/auth/learner/register', { method: 'POST', data: learnerInfo });
    assert.equal((await call('/api/auth/learner/register', {
      method: 'POST', from: 'https://other.example', data: learnerInfo,
    })).status, 403);
    assert.equal((await call('/api/auth/learner/register', {
      method: 'POST', data: { ...learnerInfo, confirmPassword: 'different-password' },
    })).status, 400);
    const registration = await register();
    assert.equal(registration.status, 201);
    assert.equal(registration.cookie, undefined);
    assert.equal((await call('/api/auth/learner/session')).status, 401);
    assert.equal((await call('/learn/')).location, '/learn/access');
    const learner = await call('/api/auth/learner/login', { method: 'POST', data: learnerInfo });
    assert.equal(learner.status, 200);
    assert.match(learner.cookieHeader, /HttpOnly; SameSite=Lax/);
    assert.equal((await register()).status, 409);
    assert.equal((await call('/api/auth/admin/login', { method: 'POST', data: learnerInfo })).status, 401);

    const admin = await call('/api/auth/admin/login', {
      method: 'POST', data: { username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD },
    });
    assert.equal(admin.status, 200);
    assert.equal(admin.data.user.role, 'admin');
    const from = new URL(env.PAGES_SITE_URL).origin;
    const verifier = randomBytes(32).toString('base64url');
    const state = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const query = new URLSearchParams({ role: 'admin', challenge, state });
    const authorization = await call('/authorize?' + query, { cookie: admin.cookie });
    assert.equal(authorization.status, 303);
    const callback = new URL(authorization.location);
    assert.equal(callback.origin + callback.pathname, env.PAGES_SITE_URL + 'admin/');
    const fragment = new URLSearchParams(callback.hash.slice(1));
    assert.equal(fragment.get('state'), state);
    const exchange = data => call('/api/pages/exchange', {
      method: 'POST', from, data: { role: 'admin', code: fragment.get('code'), verifier, ...data },
    });
    assert.equal((await exchange({ verifier: state })).status, 401);
    const grant = await exchange();
    assert.equal(grant.status, 200);
    assert.equal(grant.cors, from);
    assert.equal((await exchange()).status, 401);
    assert.equal((await call('/api/admin/dashboard', { from, token: grant.data.token })).status, 200);
    assert.equal((await call('/api/learner/progress', { from, token: grant.data.token })).status, 401);
    const adminStudy = await call('/api/learner/progress', { cookie: admin.cookie });
    assert.equal(adminStudy.status, 200);
    assert.equal(adminStudy.data.user.role, 'admin');
    assert.deepEqual(adminStudy.data.scores, {});
    const studyLogin = await call('/api/auth/learner/login', {
      method: 'POST', data: { username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD },
    });
    assert.equal(studyLogin.status, 200);
    assert.equal(studyLogin.data.user.role, 'admin');
    assert.match(studyLogin.cookieHeader, /Max-Age=28800/);
    const studyQuery = new URLSearchParams({ role: 'learner', challenge, state });
    const studyAuthorization = await call('/authorize?' + studyQuery, { cookie: studyLogin.cookie });
    assert.equal(studyAuthorization.status, 303);
    const studyCallback = new URL(studyAuthorization.location);
    assert.equal(studyCallback.origin + studyCallback.pathname, env.PAGES_SITE_URL);
    const studyCode = new URLSearchParams(studyCallback.hash.slice(1)).get('code');
    const studyGrant = await call('/api/pages/exchange', {
      method: 'POST', from, data: { role: 'learner', code: studyCode, verifier },
    });
    assert.equal(studyGrant.status, 200);
    const studyProgress = await call('/api/learner/progress', { from, token: studyGrant.data.token });
    assert.equal(studyProgress.status, 200);
    assert.equal(studyProgress.data.user.role, 'admin');
    assert.equal((await call('/api/admin/dashboard', { from, token: studyGrant.data.token })).status, 401);
    assert.equal((await call('/api/learner/progress', { from: 'https://other.example', token: studyGrant.data.token })).status, 401);
    assert.equal((await call('/api/learner/progress', {
      method: 'POST', from, token: studyGrant.data.token,
      data: { profile: studyProgress.data.profile, scores: [{ key: 'html-css/01/legacy/1', value: 100 }] },
    })).status, 200);
    assert.equal((await call('/api/auth/learner/logout', {
      method: 'POST', from, token: studyGrant.data.token, data: { profile: studyProgress.data.profile },
    })).status, 200);
    assert.equal((await call('/api/learner/progress', { from, token: studyGrant.data.token })).status, 401);
    assert.equal((await call('/api/admin/dashboard', { cookie: admin.cookie })).status, 200);
    assert.equal((await call('/api/admin/dashboard', { cookie: learner.cookie })).status, 401);
    assert.doesNotMatch((await call('/', { cookie: learner.cookie })).data, /src="\/assets\/dashboard.js"/);
    const course = await call('/learn/', { cookie: learner.cookie });
    assert.match(course.data, /web-foundations-managed/);
    assert.equal((await call('/learn/app.js', { cookie: learner.cookie })).status, 200);

    const progress = await call('/api/learner/progress', { cookie: learner.cookie });
    const profile = progress.data.profile;
    const visit = (step, key = profile) => call('/api/learner/activity', {
      method: 'POST', cookie: learner.cookie, data: { step, profile: key },
    });
    const score = (...scores) => call('/api/learner/progress', {
      method: 'POST', cookie: learner.cookie, data: { profile, scores },
    });
    assert.equal((await visit('html-css/01', 'wrong-account')).status, 409);
    assert.equal((await visit('html-css/999')).status, 400);
    assert.equal((await visit('html-css/01')).status, 200);

    assert.equal((await score({ key: 'html-css/01/legacy/1', value: 101 })).status, 400);
    assert.equal((await score(
      { key: 'html-css/01/legacy/1', value: 97 },
      { key: 'html-css/01/2/1', value: 95 },
      { key: 'html-css/01/3/1', value: 91 },
      { key: 'html-css/01/quiz', value: 0 },
      { key: 'html-css/test/1/quiz', value: 20 },
      { key: 'html-css/test/1/1', value: 95 },
      { key: 'html-css/test/1/2', value: 90 },
    )).status, 200);
    await score({ key: 'html-css/01/legacy/1', value: 20 });
    const dashboard = await call('/api/admin/dashboard?days=14', { cookie: admin.cookie });
    assert.equal(dashboard.data.total, 1);
    assert.equal(dashboard.data.completed, 1);
    assert.equal(dashboard.data.passed, 1);
    assert.equal(dashboard.data.average, 95);
    assert.equal(dashboard.data.series.length, 14);
    assert.equal(dashboard.data.events.filter(event => event.kind === 'lesson_done').length, 1);
    const list = await call('/api/admin/learners?q=nguyen%20thi&course=html-css&status=recent', { cookie: admin.cookie });
    assert.equal(list.data.total, 1);
    assert.equal(list.data.rows[0].last.title, 'Cài công cụ và mở trang đầu tiên');
    const id = learner.data.user.id;
    const detailPath = '/api/admin/learners/' + id;
    const detail = await call(detailPath, { cookie: admin.cookie });
    assert.equal(detail.data.courses[0].lessons[0].parts[0].value, 97);
    assert.equal(detail.data.courses[0].lessons[0].quiz, 0);
    assert.match((await call('/api/admin/learners.csv?course=html-css', { cookie: admin.cookie })).data, /Nguyễn Thị Mai/);

    const patch = status => call(detailPath, { method: 'PATCH', cookie: admin.cookie, data: { status } });
    assert.equal((await patch('suspended')).status, 200);
    assert.equal((await call('/api/learner/progress', { cookie: learner.cookie })).status, 401);
    const login = () => call('/api/auth/learner/login', { method: 'POST', data: learnerInfo });
    assert.equal((await login()).status, 401);
    assert.equal((await patch('active')).status, 200);
    const updated = await login();
    assert.equal(updated.status, 200);
    assert.notEqual(updated.cookie, learner.cookie);

    // Run support mutations through the same authorized requests as GitHub Pages.
    const adminFromPages = (path, method, data = {}) => call(path, { method, data, from, token: grant.data.token });
    const privateNote = 'Theo dõi sau buổi học tiếp theo.';
    const profileInput = { displayName: 'Nguyễn Mai', flag: 'needs_help', note: privateNote, revision: 0 };
    assert.equal((await call(detailPath + '/profile', { method: 'PATCH', cookie: updated.cookie, data: profileInput })).status, 401);
    assert.equal((await adminFromPages(detailPath + '/profile', 'PATCH', profileInput)).status, 200);
    assert.equal((await adminFromPages(detailPath + '/profile', 'PATCH', profileInput)).status, 409);
    const supported = await call('/api/admin/learners?support=needs_help', { cookie: admin.cookie });
    assert.equal(supported.data.rows[0].user.displayName, 'Nguyễn Mai');
    assert.doesNotMatch(JSON.stringify(supported.data), /Theo dõi sau/);
    const supportDetail = (await call(detailPath, { cookie: admin.cookie })).data;
    assert.equal(supportDetail.support.note, privateNote);
    assert.equal(supportDetail.account.sessions, 1);
    assert.doesNotMatch(JSON.stringify((await call('/api/learner/progress', { cookie: updated.cookie })).data), /Theo dõi sau/);

    const issue = async () => {
      const response = await adminFromPages(detailPath + '/password-reset', 'POST');
      assert.equal(response.status, 201);
      assert.match(response.data.path, /^\/reset-password#[\w-]{43}$/);
      return response.data.path.split('#')[1];
    };
    const password = 'student-recovered-password';
    const recover = token => call('/api/learner/reset-password', {
      method: 'POST', data: { token, password, confirm: password },
    });
    const superseded = await issue();
    const cancelled = await issue();
    assert.equal((await recover(superseded)).status, 400);
    assert.equal((await adminFromPages(detailPath + '/password-reset', 'DELETE')).status, 200);
    assert.equal((await recover(cancelled)).status, 400);

    const expired = await issue();
    const sqlite = new DatabaseSync(env.DATABASE_PATH);
    try { sqlite.prepare('UPDATE password_resets SET expiresAt = ? WHERE userId = ?').run(Date.now() - 1, id); }
    finally { sqlite.close(); }
    assert.equal((await recover(expired)).status, 400);
    const locked = await issue();
    assert.equal((await patch('suspended')).status, 200);
    assert.equal((await adminFromPages(detailPath + '/password-reset', 'POST')).status, 409);
    assert.equal((await recover(locked)).status, 400);
    assert.equal((await patch('active')).status, 200);
    const liveToken = await issue();
    const oldSession = await login();
    assert.equal(oldSession.status, 200);
    assert.equal((await call('/api/learner/reset-password', { method: 'POST', from, data: {
      token: liveToken, password, confirm: password,
    } })).status, 403);
    assert.equal((await recover(liveToken)).status, 200);
    assert.equal((await recover(liveToken)).status, 400);
    assert.equal((await call('/api/learner/progress', { cookie: oldSession.cookie })).status, 401);
    assert.equal((await login()).status, 401);
    const recoveredLogin = await call('/api/auth/learner/login', { method: 'POST', data: { ...learnerInfo, password } });
    assert.equal(recoveredLogin.status, 200);
    const remaining = await issue();
    const selfChange = await call('/api/learner/password', { method: 'POST', cookie: recoveredLogin.cookie, data: {
      currentPassword: password, password: 'student-rotated-password', confirm: 'student-rotated-password',
    } });
    assert.equal(selfChange.status, 200);
    assert.equal((await recover(remaining)).status, 400);
    assert.equal((await call('/api/learner/progress', { cookie: recoveredLogin.cookie })).status, 401);
    assert.equal((await call('/api/learner/progress', { cookie: selfChange.cookie })).data.scores['html-css/01/legacy/1'], 97);
    assert.equal((await adminFromPages(detailPath + '/sessions', 'DELETE')).data.count, 1);
    assert.equal((await call('/api/learner/progress', { cookie: selfChange.cookie })).status, 401);
    const audit = (await call('/api/admin/account-events?learner=' + id, { cookie: admin.cookie })).data;
    assert.deepEqual(audit.rows.slice(0, 2).map(row => row.kind), ['sessions_revoked', 'password_changed']);
    assert.ok(audit.rows.some(row => row.kind === 'password_reset' && row.actorRole === 'learner'));
    assert.doesNotMatch(JSON.stringify(audit), new RegExp(liveToken));
    assert.equal((await call('/api/admin/account-events', { cookie: selfChange.cookie })).status, 401);

    const changed = await call('/api/admin/password', {
      method: 'POST', cookie: admin.cookie, data: { currentPassword: env.ADMIN_PASSWORD, password: 'updated-test-password' },
    });
    assert.equal(changed.status, 200);
    assert.equal((await call('/api/admin/dashboard', { cookie: admin.cookie })).status, 401);
    assert.equal((await call('/api/admin/dashboard', { cookie: changed.cookie })).status, 200);
    await stop();
    await launch();
    assert.equal((await call('/api/admin/dashboard', { cookie: changed.cookie })).status, 200);
    const persisted = await call(detailPath, { cookie: changed.cookie });
    assert.equal(persisted.data.courses[0].lessons[0].parts[0].value, 97);
    assert.equal(persisted.data.support.note, privateNote);
  } finally {
    await stop();
    await rm(folder, { recursive: true });
  }
});

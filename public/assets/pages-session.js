export const pagesApi = document.querySelector('meta[name="wf-pages-api"]')?.content;
export const pagesRole = document.querySelector('#view') ? 'admin' : 'learner';
const key = 'wf-login:' + location.pathname + ':' + pagesRole;
let session;

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export async function pagesAccess() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const state = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const hash = location.hash.startsWith('#/') ? location.hash : '';
  sessionStorage.setItem(key, JSON.stringify({ verifier, state, hash }));
  const query = new URLSearchParams({ role: pagesRole, challenge, state });
  location.replace(pagesApi + '/authorize?' + query.toString());
}

async function authenticate() {
  const callback = new URLSearchParams(location.hash.slice(1));
  const code = callback.get('code');
  if (!code) {
    await pagesAccess();
    throw new DOMException('Đang chuyển đến cổng đăng nhập.', 'AbortError');
  }
  const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null');
  sessionStorage.removeItem(key);
  history.replaceState(null, '', location.pathname + location.search + (saved?.hash ?? ''));
  if (!saved || callback.get('state') !== saved.state) {
    await pagesAccess();
    throw new DOMException('Đang mở lại cổng đăng nhập.', 'AbortError');
  }
  const response = await fetch(pagesApi + '/api/pages/exchange', {
    method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, verifier: saved.verifier, role: pagesRole }),
  });
  if (response.status === 401) {
    await pagesAccess();
    throw new DOMException('Đang mở lại cổng đăng nhập.', 'AbortError');
  }
  if (!response.ok) throw new Error('Không thể kết nối cổng tài khoản.');
  return (await response.json()).token;
}

export async function pagesFetch(path, options = {}) {
  if (!pagesApi) return fetch(path, options);
  session ??= authenticate().catch(error => {
    session = null;
    throw error;
  });
  const token = await session;
  const headers = new Headers(options.headers);
  headers.set('Authorization', 'Bearer ' + token);
  return fetch(pagesApi + path, { ...options, headers, credentials: 'omit', cache: 'no-store' });
}

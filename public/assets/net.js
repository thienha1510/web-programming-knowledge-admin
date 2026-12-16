import { pagesFetch } from './pages-session.js';

export async function api(path, { method = 'GET', data, signal } = {}) {
  const response = await pagesFetch(path, {
    method, signal,
    ...(data !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error ?? 'Không thể kết nối máy chủ.');
    error.status = response.status;
    throw error;
  }
  return result;
}

const characters = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = value => String(value ?? '').replace(/[&<>"']/g, character => characters[character]);
export const icon = name => '<i class="ph ph-' + name + '" aria-hidden="true"></i>';

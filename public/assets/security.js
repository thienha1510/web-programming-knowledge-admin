import { api } from './net.js';
const form = document.querySelector('#security-form');
const status = document.querySelector('#security-status');
const button = form.querySelector('button');
const back = document.querySelector('.access-switch');
const mode = form.dataset.mode;
const reset = mode === 'reset';
const token = reset ? location.hash.slice(1) : '';
const endpoint = reset ? '/api/learner/reset-password' : '/api/' + mode + '/password';

function report(message, error = false) {
  status.textContent = message;
  status.hidden = false;
  status.classList.toggle('form-error', error);
}

if (reset) history.replaceState(null, '', location.pathname);
if (reset && !/^[\w-]{43}$/.test(token)) {
  for (const input of form.querySelectorAll('input')) input.disabled = true;
  report('Hãy mở liên kết đặt lại từ quản trị viên. Nếu liên kết đã hết hạn, hãy xin liên kết mới.', true);
} else button.disabled = false;

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  const data = Object.fromEntries(new FormData(form));
  button.disabled = true;
  let completed = false;
  try {
    if (data.password !== data.confirm) throw new Error('Mật khẩu xác nhận chưa khớp.');
    await api(endpoint, { method: 'POST', data: reset ? { ...data, token } : data });
    form.reset();
    completed = true;
    report(reset ? 'Đã đặt lại mật khẩu. Hãy quay về trang học và đăng nhập bằng mật khẩu mới.' :
      'Đã đổi mật khẩu. Các phiên đăng nhập khác đã kết thúc.');
    if (reset) back.focus();
  } catch (error) {
    if (error.status === 401) location.replace(back.href);
    else report(error.message, true);
  } finally { button.disabled = completed && reset; }
});

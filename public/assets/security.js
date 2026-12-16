import { api } from './net.js';
const form = document.querySelector('#security-form');
const status = document.querySelector('#security-status');
const button = form.querySelector('button');
const back = document.querySelector('.access-switch');
form.addEventListener('submit', async event => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  button.disabled = true;
  status.hidden = false;
  try {
    if (data.password !== data.confirm) throw new Error('Mật khẩu xác nhận chưa khớp.');
    await api('/api/admin/password', { method: 'POST', data });
    form.reset();
    status.textContent = 'Đã đổi mật khẩu. Bạn có thể quay lại trang quản trị.';
    status.classList.remove('form-error');
  } catch (error) {
    if (error.status === 401) location.replace(back.href);
    else {
      status.textContent = error.message;
      status.classList.add('form-error');
    }
  } finally { button.disabled = false; }
});

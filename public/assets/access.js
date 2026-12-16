import { api, icon } from './net.js';

const pages = document.querySelector('meta[name="wf-pages-site"]')?.content;
const params = new URLSearchParams(location.search);
const learner = pages ? params.get('role') === 'learner' : location.pathname.startsWith('/learn/');
const role = learner ? 'learner' : 'admin';
const form = document.querySelector('#access-form');
const submit = document.querySelector('#access-submit');
const error = document.querySelector('#access-error');
const title = document.querySelector('#access-title');
const nameField = document.querySelector('#name-field');
const confirmField = document.querySelector('#confirm-field');
const success = document.querySelector('#access-success');
const mode = document.querySelector('#access-mode');
const modeButton = document.querySelector('#access-mode-button');
const password = form.elements.password;
const showPassword = document.querySelector('#show-password');
const accessSwitch = document.querySelector('#access-switch');
let register = false;

function paint() {
  title.textContent = learner ? (register ? 'Tạo tài khoản học viên' : 'Đăng nhập học viên') : 'Đăng nhập quản trị';
  document.title = title.textContent + ' · Web Foundations';
  document.querySelector('#access-copy').textContent = learner
    ? register ? 'Đăng ký để bắt đầu học và lưu tiến độ cho từng giáo trình.' : 'Tiếp tục học với tiến độ đã lưu trong tài khoản của bạn.'
    : 'Nhập tài khoản quản trị để xem và quản lý tiến độ học tập.';
  nameField.hidden = !register;
  form.elements.displayName.disabled = !register;
  confirmField.hidden = !register;
  form.elements.confirmPassword.disabled = !register;
  form.elements.confirmPassword.required = register;
  document.querySelector('#signup-hint').hidden = !register;
  document.querySelector('#access-help').hidden = !learner || register;
  password.autocomplete = register ? 'new-password' : 'current-password';
  submit.innerHTML = (register ? 'Tạo tài khoản' : 'Đăng nhập') + icon('arrow-right');
  document.querySelector('#access-mode-text').textContent = register ? 'Đã có tài khoản?' : 'Chưa có tài khoản?';
  modeButton.textContent = register ? 'Đăng nhập' : 'Đăng ký';
  if (learner) {
    mode.hidden = false;
    accessSwitch?.remove();
    document.querySelector('.brand').href = pages ?? '/learn/';
    document.querySelector('.access-icon').innerHTML = icon('graduation-cap');
    document.querySelector('#access-brand-label').textContent = 'CỔNG HỌC VIÊN';
    document.querySelector('#visual-title').textContent = 'Học lập trình web';
    document.querySelector('#visual-copy').textContent = 'Năm giáo trình lập trình web, với bài thực hành và kiểm tra theo từng trình độ.';
  }
  if (pages && !learner) {
    document.querySelector('.brand').href = new URL('admin/', pages).href;
    if (accessSwitch) accessSwitch.href = pages;
  }
}

modeButton.addEventListener('click', () => {
  register = !register;
  error.hidden = true;
  success.hidden = true;
  form.elements.confirmPassword.value = '';
  form.elements.confirmPassword.setCustomValidity('');
  paint();
  (register ? form.elements.displayName : form.elements.username).focus();
});
form.elements.confirmPassword.addEventListener('input', () => form.elements.confirmPassword.setCustomValidity(''));
password.addEventListener('input', () => form.elements.confirmPassword.setCustomValidity(''));
showPassword.addEventListener('click', () => {
  const visible = password.type === 'password';
  password.type = visible ? 'text' : 'password';
  showPassword.setAttribute('aria-pressed', String(visible));
  showPassword.setAttribute('aria-label', visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  showPassword.innerHTML = icon(visible ? 'eye-slash' : 'eye');
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  error.hidden = true;
  success.hidden = true;
  if (register && password.value !== form.elements.confirmPassword.value) {
    form.elements.confirmPassword.setCustomValidity('Mật khẩu nhập lại không khớp.');
    form.elements.confirmPassword.reportValidity();
    return;
  }
  submit.disabled = true;
  modeButton.disabled = true;
  submit.textContent = 'Đang xử lý…';
  try {
    await api('/api/auth/' + role + '/' + (register ? 'register' : 'login'), {
      method: 'POST', data: Object.fromEntries(new FormData(form)),
    });
    if (register) {
      register = false;
      password.value = '';
      password.type = 'password';
      showPassword.setAttribute('aria-pressed', 'false');
      showPassword.setAttribute('aria-label', 'Hiện mật khẩu');
      showPassword.innerHTML = icon('eye');
      form.elements.confirmPassword.value = '';
      success.textContent = 'Đăng ký thành công. Hãy đăng nhập bằng tài khoản vừa tạo.';
      success.hidden = false;
      password.focus();
      return;
    }
    const next = new URLSearchParams(location.search).get('return');
    if (pages) location.reload();
    else if (learner) location.replace(next?.startsWith('/learn/#/') ? next : '/learn/' + (location.hash.startsWith('#/') ? location.hash : ''));
    else location.reload();
  } catch (failure) {
    error.textContent = failure.status ? failure.message : 'Không kết nối được máy chủ. Hãy thử lại.';
    error.hidden = false;
  } finally {
    submit.disabled = false;
    modeButton.disabled = false;
    paint();
  }
});
paint();
// The server renders the form before this module may finish downloading on mobile.
// Enable submission only after the JSON submit handler has been installed.
submit.disabled = false;

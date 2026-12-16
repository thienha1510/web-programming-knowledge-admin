import { api, esc, icon } from './net.js';
import { pagesApi } from './pages-session.js';

export const supportLabels = {
  none: 'Chưa đánh dấu', needs_help: 'Cần hỗ trợ', in_progress: 'Đang hỗ trợ', resolved: 'Đã xử lý',
};
const tones = { none: 'slate', needs_help: 'yellow', in_progress: 'lilac', resolved: 'mint' };
const eventLabels = {
  profile_updated: ['note-pencil', 'Cập nhật hồ sơ hỗ trợ'],
  reset_issued: ['key', 'Cấp liên kết đặt lại'],
  reset_cancelled: ['link-break', 'Thu hồi liên kết đặt lại'],
  password_reset: ['shield-check', 'Đã đặt lại mật khẩu'],
  password_changed: ['shield-check', 'Đã đổi mật khẩu'],
  sessions_revoked: ['sign-out', 'Đăng xuất các thiết bị'],
  account_suspended: ['lock', 'Tạm khóa tài khoản'],
  account_reopened: ['lock-open', 'Mở khóa tài khoản'],
};

export const accountTime = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok',
});
export const supportPill = flag => '<span class="pill ' + tones[flag] + '"><span></span>' + supportLabels[flag] + '</span>';

export function accountEventFeed(rows, withLearner = false) {
  if (!rows.length) return '<p class="account-empty">Chưa có thao tác nào được ghi nhận.</p>';
  return '<ol class="event-feed">' + rows.map(event => {
    const [symbol, label] = eventLabels[event.kind] ?? ['clock', 'Cập nhật tài khoản'];
    const name = esc(event.learnerName) + ' · @' + esc(event.learnerUsername);
    const actor = event.actorRole === 'learner' ? 'Học viên · ' : 'Quản trị viên · ';
    return '<li class="event-row"><span class="icon-chip mint">' + icon(symbol) +
      '</span><div class="event-title"><strong>' + label + '</strong><small>' + actor + esc(event.actorName) +
      (withLearner ? ' <span aria-hidden="true">→</span> <a href="#/hoc-vien/' + event.learnerId + '">' + name + '</a>' : '') +
      '</small></div><time datetime="' + esc(event.at) + '">' + accountTime.format(new Date(event.at)) + '</time></li>';
  }).join('') + '</ol>';
}

export function learnerSupport(data) {
  const { user, support, account } = data;
  const reset = account.resetExpiresAt;
  const readOnly = data.status === 'suspended';
  return '<div class="account-grid" data-support-learner="' + user.id + '">' +
    '<section class="card account-panel"><div class="card-head"><div><h2>Hỗ trợ học viên</h2>' +
    '<p>Ghi chú và trạng thái chỉ hiển thị trong khu quản trị.</p></div>' + supportPill(support.flag) + '</div>' +
    '<form class="account-form" id="support-profile"><div class="account-fields">' +
    '<label>Tên hiển thị<input name="displayName" value="' + esc(user.displayName) + '" autocomplete="off" minlength="2" maxlength="60" required></label>' +
    '<label>Trạng thái hỗ trợ<select name="flag">' +
    Object.entries(supportLabels).map(([key, label]) => '<option value="' + key + '"' + (key === support.flag ? ' selected' : '') + '>' + label + '</option>').join('') +
    '</select></label></div><label>Ghi chú nội bộ<textarea name="note" rows="3" maxlength="700" placeholder="Ghi lại vấn đề và bước hỗ trợ tiếp theo…">' +
    esc(support.note) + '</textarea></label><p class="form-error" role="alert" hidden></p><div class="account-save">' +
    '<button class="button primary" type="submit">Lưu hồ sơ</button>' +
    (support.updatedAt ? '<small class="muted">Cập nhật ' + accountTime.format(new Date(support.updatedAt)) + '</small>' : '') +
    '</div></form></section>' +
    '<section class="card account-panel"><div class="card-head"><div><h2>Bảo mật tài khoản</h2>' +
    '<p>Khôi phục quyền truy cập và xử lý phiên đăng nhập.</p></div><span class="icon-chip mint">' + icon('shield-check') + '</span></div>' +
    '<div class="access-actions"><div class="account-action"><div><strong>Đặt lại mật khẩu</strong><p>' +
    (readOnly ? 'Hãy mở khóa tài khoản để cấp liên kết.' : reset ? 'Liên kết hết hạn lúc ' + accountTime.format(new Date(reset)) + '.' :
      'Cấp liên kết dùng một lần, hiệu lực trong 30 phút.') + '</p></div><div class="account-buttons">' +
    '<button type="button" class="button secondary" data-account-action="issue"' + (readOnly ? ' disabled' : '') + '>' +
    icon('key') + (reset ? 'Cấp lại liên kết' : 'Tạo liên kết đặt lại') + '</button>' +
    (reset ? '<button type="button" class="button secondary" data-account-action="cancel">Thu hồi liên kết</button>' : '') +
    '</div></div><div class="account-action"><div><strong>Phiên đang có hiệu lực</strong><p>' + account.sessions +
    ' phiên đăng nhập</p></div><div class="account-buttons"><button type="button" class="button secondary" data-account-action="revoke"' +
    (account.sessions === 0 ? ' disabled' : '') + '>' + icon('sign-out') + 'Đăng xuất tất cả</button></div></div></div></section></div>' +
    '<section class="card account-log-panel"><div class="card-head"><div><h2>Nhật ký tài khoản</h2></div>' +
    '<a class="text-link" href="#/nhat-ky?learner=' + user.id + '">Xem toàn bộ ' + icon('arrow-right') + '</a></div>' +
    accountEventFeed(account.events) + '</section>';
}

export function confirmAccount(title, copy, label) {
  const dialog = document.querySelector('#confirm-account');
  dialog.querySelector('#confirm-title').textContent = title;
  dialog.querySelector('#confirm-copy').textContent = copy;
  dialog.querySelector('#confirm-action').textContent = label;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
  });
}

function showResetLink(result) {
  const origin = pagesApi ?? location.origin;
  const link = new URL(result.path, origin);
  if (link.origin !== origin || link.pathname !== '/reset-password' || !/^#[\w-]{43}$/.test(link.hash)) {
    throw new Error('Liên kết trả về không hợp lệ.');
  }
  const dialog = document.querySelector('#reset-link');
  const field = dialog.querySelector('input');
  const message = dialog.querySelector('#reset-copy-status');
  const copyButton = dialog.querySelector('[data-copy-reset]');
  field.value = link.href;
  dialog.querySelector('#reset-expiry').textContent = 'Hết hạn lúc ' + accountTime.format(new Date(result.expiresAt)) + '.';
  message.textContent = '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      message.textContent = 'Đã sao chép liên kết.';
    } catch {
      field.focus();
      field.select();
      message.textContent = 'Liên kết đã được chọn. Hãy dùng phím sao chép.';
    }
  };
  copyButton.addEventListener('click', copy);
  dialog.addEventListener('close', () => {
    copyButton.removeEventListener('click', copy);
    field.value = '';
    message.textContent = '';
    document.querySelector('[data-account-action="issue"]')?.focus();
  }, { once: true });
  dialog.showModal();
}

export function wireLearnerSupport(view, data, { refresh, notify }) {
  const { user, support, account } = data;
  const base = '/api/admin/learners/' + user.id;
  const form = view.querySelector('#support-profile');
  const currentProfile = () => view.querySelector('[data-support-learner]')?.dataset.supportLearner === String(user.id);

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    const error = form.querySelector('.form-error');
    error.hidden = true;
    button.disabled = true;
    try {
      const input = Object.fromEntries(new FormData(form));
      await api(base + '/profile', { method: 'PATCH', data: { ...input, revision: support.revision } });
      notify('Đã lưu hồ sơ hỗ trợ.');
      if (currentProfile()) {
        await refresh();
        if (currentProfile()) view.querySelector('#support-profile button')?.focus();
      }
    } catch (failure) {
      if (failure.status === 401) location.reload();
      else {
        error.textContent = failure.message;
        error.hidden = false;
      }
    } finally { button.disabled = false; }
  });

  const controls = {
    issue: ['Tạo liên kết đặt lại?', (account.resetExpiresAt ? 'Liên kết đã cấp sẽ hết hiệu lực. ' : '') +
      'Hãy xác minh danh tính và gửi liên kết mới riêng cho học viên.', 'Tạo liên kết', '/password-reset', 'POST'],
    cancel: ['Thu hồi liên kết?', 'Học viên sẽ cần liên kết mới để đặt lại mật khẩu.', 'Thu hồi', '/password-reset', 'DELETE'],
    revoke: ['Đăng xuất tất cả thiết bị?', 'Học viên có thể đăng nhập lại bằng mật khẩu hiện tại.', 'Đăng xuất', '/sessions', 'DELETE'],
  };
  for (const button of view.querySelectorAll('[data-account-action]')) {
    button.addEventListener('click', async () => {
      const action = button.dataset.accountAction;
      const [title, copy, label, path, method] = controls[action];
      if (!await confirmAccount(title, copy, label) || !currentProfile()) return;
      const buttons = [...view.querySelectorAll('[data-account-action]:enabled')];
      for (const control of buttons) control.disabled = true;
      try {
        const result = await api(base + path, { method, data: {} });
        if (!currentProfile()) return;
        await refresh();
        if (!currentProfile()) return;
        if (action === 'issue') showResetLink(result);
        else {
          notify(action === 'cancel' ? 'Đã thu hồi liên kết.' : 'Đã kết thúc ' + result.count + ' phiên đăng nhập.');
          view.querySelector('[data-account-action="issue"]:enabled')?.focus();
        }
      } catch (error) {
        if (error.status === 401) location.reload();
        else notify(error.message);
      } finally {
        for (const control of buttons) control.disabled = false;
      }
    });
  }
}

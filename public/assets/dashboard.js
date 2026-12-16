import { api, esc, icon } from './net.js';
import { pagesApi, pagesFetch } from './pages-session.js';
import { accountEventFeed, confirmAccount, learnerSupport, supportLabels, supportPill,
  wireLearnerSupport } from './learner-support.js';

const view = document.querySelector('#view');
const breadcrumb = document.querySelector('#breadcrumb');
const menu = document.querySelector('#menu-toggle');
const backdrop = document.querySelector('#nav-backdrop');
const notice = document.querySelector('#notification');
const formatNumber = new Intl.NumberFormat('vi-VN');
const formatDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'Asia/Bangkok' });
const formatTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' });
const shortDate = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'Asia/Bangkok' });
const courseStyle = {
  'html-css': ['code', 'peach'], javascript: ['lightning', 'yellow'], nextjs: ['triangle', 'slate'],
  nodejs: ['cube', 'mint'], postgresql: ['database', 'lilac'],
};
const eventNames = {
  registered: ['user-plus', 'mint', 'Đăng ký tài khoản'],
  view: ['book-open', 'slate', 'Mở nội dung'],
  scored: ['chart-line-up', 'lilac', 'Cập nhật điểm'],
  lesson_done: ['check-circle', 'mint', 'Hoàn thành bài học'],
  exam_passed: ['medal', 'yellow', 'Đạt bài kiểm tra'],
};
const labels = { home: 'Tổng quan', learners: 'Học viên', courses: 'Giáo trình',
  audit: 'Nhật ký tài khoản', settings: 'Tài khoản quản trị' };
let activeRequest;
let period = 7;
let toastTimeout;

const number = value => formatNumber.format(value);
const date = value => value ? formatDate.format(new Date(value)) : '—';
const time = value => value ? formatTime.format(new Date(value)) : '—';
const pct = (done, total) => total ? Math.round(100 * done / total) : 0;
const grade = value => value === null ? '—' : number(value) + '%';
const empty = (symbol, title, copy, action = '') => '<div class="empty">' + chip(symbol, 'mint') +
  '<strong>' + title + '</strong><p>' + copy + '</p>' + action + '</div>';
const pill = (label, tone) => '<span class="pill ' + tone + '"><span></span>' + label + '</span>';
const chip = (symbol, tone) => '<span class="icon-chip ' + tone + '">' + icon(symbol) + '</span>';
const courseIcon = id => chip(...(courseStyle[id] ?? ['book-open', 'mint']));
const meter = (percent, label) => '<progress class="meter" max="100" value="' + percent + '" aria-label="' + esc(label) + '"></progress>';
const courseHref = item => '#/hoc-vien?course=' + encodeURIComponent(item.id);
const learnerHref = id => '#/hoc-vien/' + id;
const pageTitle = (title, text, actions = '') => '<div class="page-heading"><div><h1 tabindex="-1">' + title +
  '</h1><p>' + text + '</p></div><div class="page-actions">' + actions + '</div></div>';
const refreshButton = '<button class="button secondary" type="button" data-refresh>' + icon('arrows-clockwise') + 'Làm mới</button>';
const learningPath = pagesApi ? '../' : '/learn/';
const portalLink = '<a class="button primary" href="' + learningPath + '" target="_blank" rel="noopener">Mở trang học' + icon('arrow-up-right') + '</a>';

function toast(message) {
  clearTimeout(toastTimeout);
  notice.textContent = message;
  notice.hidden = false;
  toastTimeout = setTimeout(() => { notice.hidden = true; }, 4200);
}

function failed(error) {
  if (error.name === 'AbortError') return;
  if (error.status === 401) {
    location.reload();
    return;
  }
  view.innerHTML = empty('warning-circle', 'Không tải được dữ liệu',
    esc(error.status ? error.message : 'Hãy kiểm tra kết nối rồi thử lại.'), refreshButton);
}

function setMenu(open) {
  document.body.classList.toggle('menu-open', open);
  menu.setAttribute('aria-expanded', String(open));
  backdrop.hidden = !open;
  if (open) document.querySelector('[data-nav][aria-current="page"]')?.focus();
}

function stat(symbol, tone, label, value, foot) {
  return '<article class="card stat"><div class="stat-top"><span>' + label + '</span>' + chip(symbol, tone) +
    '</div><strong class="stat-number">' + value + '</strong><span class="stat-caption">' + foot + '</span></article>';
}

function chart(series) {
  const ceiling = Math.max(4, Math.ceil(Math.max(...series.map(day => day.count)) / 4) * 4);
  const hasActivity = series.some(day => day.count > 0);
  const ticks = series.length === 7 ? 1 : series.length === 14 ? 2 : 5;
  const labels = series.map(({ date: day, count }, index) => {
    const label = shortDate.format(new Date(day + 'T00:00:00+07:00'));
    const showDate = index === series.length - 1 || (index % ticks === 0 && index <= series.length - 1 - ticks);
    return '<div class="chart-day" title="' + label + ' · ' + number(count) + ' học viên"><span class="chart-bar" style="--bar:' +
      (100 * count / ceiling) + '%"></span><span class="chart-date">' + (showDate ? label : '') + '</span></div>';
  }).join('');
  return '<div class="chart" aria-hidden="true" style="--days:' + series.length + '"><div class="chart-axis">' +
    [4, 3, 2, 1, 0].map(step => '<span>' + number(ceiling * step / 4) + '</span>').join('') +
    '</div><div class="chart-plot"><div class="chart-strokes">' + '<span></span>'.repeat(5) +
    '</div><div class="chart-days">' + labels + '</div>' +
    (!hasActivity ? '<div class="chart-empty"><span>Chưa có lượt học trong khoảng này</span></div>' : '') +
    '</div></div><details class="chart-data"><summary>Xem số liệu theo ngày</summary><ul>' +
    series.map(day => '<li><span>' + date(day.date + 'T00:00:00+07:00') + '</span><strong>' + number(day.count) + '</strong></li>').join('') + '</ul></details>';
}

function courseRow(course) {
  return '<a class="course-row" href="' + courseHref(course) + '">' + courseIcon(course.id) +
    '<span class="course-item"><span class="course-line"><strong>' + esc(course.title) +
    '</strong><span>' + number(course.percent) + '%</span></span>' +
    meter(course.percent, 'Tiến độ trung bình môn ' + course.title) +
    '<small>' + number(course.learners) + ' học viên tham gia</small></span></a>';
}

function eventFeed(events, withPeople = true) {
  if (!events.length) return empty('clock-counter-clockwise', 'Chưa có hoạt động', 'Các lượt học, điểm và đăng ký mới sẽ xuất hiện ở đây.');
  return '<ol class="event-feed">' + events.map(event => {
    const [symbol, tone, label] = eventNames[event.kind] ?? ['clock', 'slate', 'Hoạt động học tập'];
    const subject = event.title ? esc(event.course) + ' · ' + esc(event.title) : 'Tham gia Web Foundations';
    return '<li class="event-row">' + chip(symbol, tone) + '<div class="event-title">' +
      (withPeople ? '<a href="' + learnerHref(event.userId) + '">' + esc(event.displayName) + '</a>' : '<strong>' + label + '</strong>') +
      '<small>' + (withPeople ? label + ' · ' : '') + subject + '</small></div><time datetime="' +
      esc(event.at) + '">' + time(event.at) + '</time></li>';
  }).join('') + '</ol>';
}

function showHome(data) {
  const totalLessons = data.courses.reduce((total, item) => total + item.lessons, 0);
  view.innerHTML = pageTitle('Tổng quan học tập', 'Theo dõi học viên, tiến độ và kết quả trong toàn bộ chương trình.', refreshButton) +
    '<section class="hero"><div class="hero-content"><div class="hero-kicker">' + icon('graduation-cap') +
    '<span>CHƯƠNG TRÌNH WEB FOUNDATIONS</span></div><h2>Nền tảng lập trình web</h2><p>' +
    number(data.courses.length) + ' giáo trình · ' + number(totalLessons) + ' bài học · Mất gốc đến Fresher</p><a href="#/giao-trinh" class="hero-link">' +
    'Xem giáo trình' + icon('arrow-right') + '</a></div><div class="hero-orbit" aria-hidden="true"><span></span><span></span><span></span><div>' +
    icon('code') + '</div><i></i><b></b></div></section>' +
    '<div class="stats">' +
    stat('users', 'mint', 'Tổng học viên', number(data.total), number(data.newLearners) + ' đăng ký trong 7 ngày') +
    stat('pulse', 'peach', 'Hoạt động 7 ngày', number(data.active), number(data.inactive) + ' học viên đã học và đang vắng') +
    stat('check-circle', 'lilac', 'Bài học hoàn thành', number(data.completed), 'Tổng lượt hoàn thành của học viên') +
    stat('medal', 'yellow', 'Điểm kiểm tra TB', grade(data.average), number(data.passed) + ' lượt vượt qua bài kiểm tra') +
    '</div><div class="overview-grid"><section class="card graph-panel"><div class="card-head"><div><h2>Hoạt động học tập</h2>' +
    '<p>Số học viên có hoạt động theo ngày</p></div><label class="sr-only" for="range">Khoảng thời gian</label><select id="range">' +
    [7, 14, 30].map(days => '<option value="' + days + '"' + (days === period ? ' selected' : '') + '>' + days + ' ngày</option>').join('') +
    '</select></div>' + chart(data.series) + '</section>' +
    '<section class="card course-panel"><div class="card-head"><div><h2>Tiến độ theo môn</h2><p>Trung bình của học viên đã bắt đầu</p></div>' +
    '<a href="#/giao-trinh" class="icon-link" aria-label="Xem tất cả giáo trình">' + icon('arrow-up-right') + '</a></div><div class="course-list">' +
    data.courses.map(courseRow).join('') + '</div></section></div>' +
    '<section class="card activity-panel"><div class="card-head"><div><h2>Hoạt động gần đây</h2><p>Các cập nhật mới nhất từ trang học</p></div>' +
    '<a href="#/hoc-vien" class="text-link">Xem học viên ' + icon('arrow-right') + '</a></div>' + eventFeed(data.events) + '</section>';
}

function showCourses(data) {
  view.innerHTML = pageTitle('Giáo trình', 'Xem mức độ tham gia và kết quả học tập theo từng môn.', portalLink) +
    '<div class="catalog-grid">' + data.courses.map(course =>
      '<article class="card catalog-card"><div class="catalog-top">' + courseIcon(course.id) +
      '<div><h2>' + esc(course.title) + '</h2><p>' + number(course.lessons) + ' bài học · ' +
      number(course.exams) + ' bài kiểm tra</p></div></div><dl><div><dt>Đã bắt đầu</dt><dd>' + number(course.learners) +
      '</dd></div><div><dt>Bài đã xong</dt><dd>' + number(course.completed) +
      '</dd></div><div><dt>Lượt đạt kiểm tra</dt><dd>' + number(course.passed) +
      '</dd></div></dl><div class="catalog-progress"><span>Tiến độ trung bình</span><strong>' + number(course.percent) +
      '%</strong></div>' + meter(course.percent, 'Tiến độ trung bình ' + course.title) +
      '<footer><a href="' + courseHref(course) + '" class="text-link">Xem học viên ' + icon('arrow-right') + '</a>' +
      '<a href="' + learningPath + '#/' + esc(course.id) + '" target="_blank" rel="noopener" class="icon-link" aria-label="Mở giáo trình ' + esc(course.title) +
      '">' + icon('arrow-up-right') + '</a></footer></article>').join('') + '</div>';
}

const statuses = { '': 'Mọi trạng thái', recent: 'Hoạt động gần đây', inactive: 'Vắng trên 7 ngày', new: 'Chưa bắt đầu', suspended: 'Tạm khóa' };

function statusPill(learner) {
  if (learner.status === 'suspended') return pill('Tạm khóa', 'red');
  return pill(statuses[learner.engagement], { recent: 'mint', inactive: 'yellow', new: 'slate' }[learner.engagement]);
}

function avatar(user) {
  const words = user.displayName.trim().split(/\s+/);
  const initials = (words.length > 1 ? [words[0], words.at(-1)] : words)
    .map(word => Array.from(word)[0]?.toLocaleUpperCase('vi') ?? '').join('');
  const colors = ['mint', 'peach', 'slate', 'lilac', 'yellow'];
  return '<span class="avatar ' + colors[user.id % colors.length] + '" aria-hidden="true">' + esc(initials) + '</span>';
}

function showLearners(data, params) {
  const option = (key, label, current) => '<option value="' + esc(key) + '"' +
    (key === current ? ' selected' : '') + '>' + esc(label) + '</option>';
  const course = params.get('course') ?? '';
  const status = params.get('status') ?? '';
  const support = params.get('support') ?? '';
  const exportParams = new URLSearchParams(params);
  exportParams.delete('page');
  view.innerHTML = pageTitle('Học viên', 'Tra cứu tài khoản, theo dõi tiến độ và quản lý quyền học.',
    '<a class="button secondary" data-export href="/api/admin/learners.csv?' + esc(exportParams.toString()) + '">' + icon('download-simple') + 'Xuất CSV</a>') +
    '<section class="card learners-panel"><div class="card-head"><div><h2>Danh sách học viên</h2><p>' +
    number(data.total) + ' học viên' + (exportParams.size ? ' theo bộ lọc' : '') + '</p></div></div>' +
    '<form class="filter-bar" id="filters"><label class="search-control">' + icon('magnifying-glass') +
    '<span class="sr-only">Tìm tên hoặc tài khoản</span><input name="q" type="search" maxlength="90" placeholder="Tìm tên hoặc tài khoản…" value="' + esc(params.get('q')) + '"></label>' +
    '<label><span class="sr-only">Trạng thái</span><select name="status">' +
    Object.entries(statuses).map(([key, label]) => option(key, label, status)).join('') + '</select></label>' +
    '<label><span class="sr-only">Giáo trình</span><select name="course">' + option('', 'Mọi giáo trình', course) +
    data.courses.map(item => option(item.id, item.title, course)).join('') + '</select></label>' +
    '<label><span class="sr-only">Tình trạng hỗ trợ</span><select name="support">' + option('', 'Mọi tình trạng hỗ trợ', support) +
    Object.entries(supportLabels).map(([key, label]) => option(key, label, support)).join('') + '</select></label>' +
    '<button class="button primary" type="submit">Lọc</button>' +
    (exportParams.size ? '<a class="button secondary" href="#/hoc-vien">Xóa lọc</a>' : '') + '</form>' +
    (data.rows.length ? learnerTable(data.rows) : empty('users', exportParams.size ? 'Không tìm thấy học viên' : 'Chưa có học viên',
      exportParams.size ? 'Thử thay đổi tên tìm kiếm hoặc bộ lọc.' : 'Danh sách sẽ cập nhật khi học viên đăng ký từ trang học.',
      exportParams.size ? '<a class="button secondary" href="#/hoc-vien">Xóa bộ lọc</a>' : portalLink)) +
    '<div class="pagination"><span>Trang ' + data.page + ' / ' + data.pages + '</span><div>' +
    pageLink(params, data.page - 1, 'Trang trước', 'caret-left', data.page > 1) +
    pageLink(params, data.page + 1, 'Trang sau', 'caret-right', data.page < data.pages) + '</div></div></section>';
}

function pageLink(params, page, label, symbol, enabled) {
  const query = new URLSearchParams(params);
  query.set('page', page);
  return enabled ? '<a href="#/hoc-vien?' + esc(query.toString()) + '" class="icon-button" aria-label="' + label + '">' +
    icon(symbol) + '</a>' : '<button disabled type="button" class="icon-button" aria-label="' + label + '">' + icon(symbol) + '</button>';
}

function learnerTable(rows) {
  return '<div class="table-scroll" tabindex="0" role="region" aria-label="Danh sách học viên"><table><thead><tr><th scope="col">Học viên</th>' +
    '<th scope="col">Trạng thái</th><th scope="col">Hỗ trợ</th><th scope="col">Tiến độ</th><th scope="col">Điểm kiểm tra</th>' +
    '<th scope="col">Hoạt động gần nhất</th><th scope="col"><span class="sr-only">Hồ sơ</span></th></tr></thead><tbody>' +
    rows.map(learner => '<tr><th scope="row"><a class="learner-name" href="' + learnerHref(learner.user.id) + '">' + avatar(learner.user) +
      '<span><strong>' + esc(learner.user.displayName) + '</strong><small>@' + esc(learner.user.username) + '</small></span></a></th>' +
      '<td>' + statusPill(learner) + '</td><td>' + (learner.supportFlag === 'none' ? '—' : supportPill(learner.supportFlag)) +
      '</td><td class="table-progress">' + number(learner.completed) + '/' + number(learner.lessonCount) +
      meter(pct(learner.completed, learner.lessonCount), 'Tiến độ của ' + learner.user.displayName) + '</td><td>' +
      grade(learner.average) + '</td><td>' + time(learner.lastActive) +
      (learner.last ? '<small class="muted table-subtitle">' + esc(learner.last.course) + ' · ' + esc(learner.last.title) + '</small>' : '') +
      '</td><td><a class="icon-link" href="' + learnerHref(learner.user.id) + '" aria-label="Xem hồ sơ ' +
      esc(learner.user.displayName) + '">' + icon('caret-right') + '</a></td></tr>').join('') + '</tbody></table></div>';
}

function stepDetails(step) {
  const state = step.passed ? pill('Đã đạt', 'mint') : step.scored || step.quiz !== null ? pill('Đang làm', 'yellow') : '';
  return '<details class="step-details"><summary><span>' + esc(step.title) + '</span>' + state +
    (step.grade === null ? '' : '<strong>' + grade(step.grade) + '</strong>') + '</summary><dl class="part-scores">' +
    step.parts.map(part => '<div><dt>' + esc(part.title) + '</dt><dd>' + (part.value === null ? '—' : number(part.value) + '/' + number(part.max)) +
      '</dd></div>').join('') +
    (step.type === 'lesson' && step.quiz !== null ? '<div><dt>Câu hỏi ôn bài</dt><dd>' + number(step.quiz) + '/1</dd></div>' : '') +
    '</dl></details>';
}

function showDetail(data) {
  const user = data.user;
  const suspend = data.status === 'active';
  view.innerHTML = '<a class="back-link text-link" href="#/hoc-vien">' + icon('arrow-left') + 'Danh sách học viên</a>' +
    '<div class="page-heading"><div class="profile-title">' + avatar(user) + '<div><h1 tabindex="-1">' + esc(user.displayName) +
    '</h1><p>@' + esc(user.username) + ' <span class="middle-dot">·</span> ' + statusPill(data) + '</p></div></div>' +
    '<button type="button" id="change-status" class="button ' + (suspend ? 'secondary danger-text' : 'primary') + '">' +
    icon(suspend ? 'lock' : 'lock-open') + (suspend ? 'Tạm khóa' : 'Mở khóa') + ' tài khoản</button></div>' +
    '<div class="stats profile-stats">' +
    stat('calendar', 'mint', 'Ngày tham gia', date(data.createdAt), 'Tạo tài khoản học viên') +
    stat('check-circle', 'lilac', 'Bài học hoàn thành', number(data.completed) + '/' + number(data.lessonCount), 'Trên toàn bộ giáo trình') +
    stat('medal', 'yellow', 'Điểm kiểm tra TB', grade(data.average), number(data.passed) + '/' + number(data.examCount) + ' bài kiểm tra đã đạt') +
    stat('clock', 'peach', 'Hoạt động gần nhất', data.lastActive ? date(data.lastActive) : '—',
      esc(data.last ? data.last.course + ' · ' + data.last.title : 'Chưa mở bài học')) + '</div>' + learnerSupport(data) +
    '<section class="card detail-panel"><div class="card-head"><div><h2>Tiến độ và điểm theo giáo trình</h2>' +
    '<p>Điểm cao nhất theo từng phần, ghi nhận từ trình chấm trên trang học.</p></div></div><div class="outline">' +
    data.courses.map(course => '<details class="track-details"><summary>' + courseIcon(course.id) +
      '<span><strong>' + esc(course.title) + '</strong><small>' + course.completed + '/' + course.lessonCount + ' bài học · ' +
      course.passed + '/' + course.examCount + ' bài kiểm tra đạt</small></span>' +
      meter(pct(course.completed, course.lessonCount), 'Tiến độ ' + course.title) +
      icon('caret-down') + '</summary><div class="step-list"><h3>Bài học</h3>' +
      course.lessons.map(stepDetails).join('') + '<h3>Bài kiểm tra</h3>' + course.exams.map(stepDetails).join('') + '</div></details>').join('') +
    '</div></section><section class="card activity-panel"><div class="card-head"><div><h2>Hoạt động gần đây</h2></div></div>' +
    eventFeed(data.events, false) + '</section>';
  wireLearnerSupport(view, data, { refresh: render, notify: toast });
  view.querySelector('#change-status').addEventListener('click', async event => {
    const button = event.currentTarget;
    const label = suspend ? 'Tạm khóa' : 'Mở khóa';
    const details = suspend
      ? user.displayName + ' sẽ bị đăng xuất. Liên kết đặt lại đang có hiệu lực cũng sẽ bị thu hồi.'
      : user.displayName + ' có thể đăng nhập và tiếp tục học với tiến độ đã lưu.';
    if (!await confirmAccount(label + ' tài khoản?', details, label) || !button.isConnected) return;
    button.disabled = true;
    try {
      await api('/api/admin/learners/' + user.id, { method: 'PATCH', data: { status: suspend ? 'suspended' : 'active' } });
      toast('Đã ' + label.toLowerCase() + ' tài khoản.');
      if (button.isConnected) {
        await render();
        view.querySelector('#change-status')?.focus();
      }
    } catch (error) {
      if (error.status === 401) location.reload();
      else toast(error.message);
    } finally { button.disabled = false; }
  });
}

function showAudit(data, params) {
  const learner = data.learner;
  const first = new URLSearchParams(params);
  first.delete('before');
  const next = new URLSearchParams(first);
  if (data.next) next.set('before', data.next);
  view.innerHTML = pageTitle('Nhật ký tài khoản', learner ?
    'Lịch sử hỗ trợ và bảo mật của ' + esc(learner.displayName) + ' · @' + esc(learner.username) :
    'Theo dõi các thay đổi về hồ sơ, khôi phục tài khoản và phiên đăng nhập.', refreshButton) +
    '<section class="card"><div class="card-head"><div><h2>' + (learner ? 'Thao tác trên học viên' : 'Thao tác gần đây') +
    '</h2></div>' + (learner ? '<a class="text-link" href="#/nhat-ky">Tất cả học viên ' + icon('arrow-right') + '</a>' : '') +
    '</div>' + accountEventFeed(data.rows, !learner) +
    ((params.has('before') || data.next) ? '<div class="pagination audit-pagination">' +
      (params.has('before') ? '<a class="button secondary" href="#/nhat-ky?' + esc(first.toString()) + '">Mới nhất</a>' : '') +
      (data.next ? '<a class="button secondary" href="#/nhat-ky?' + esc(next.toString()) + '">Xem thao tác cũ hơn ' + icon('caret-right') + '</a>' : '') +
      '</div>' : '') + '</section>';
}

function showSettings() {
  if (pagesApi) {
    view.innerHTML = pageTitle('Tài khoản quản trị', 'Quản lý thông tin xác thực cho khu vực quản trị.') +
      '<section class="card settings-panel"><div class="card-head"><div><h2>Đổi mật khẩu quản trị</h2>' +
      '<p>Mật khẩu được nhập tại cổng xác thực Web Foundations.</p></div></div><div class="card-head">' +
      '<a class="button primary" href="' + esc(pagesApi + '/security') + '">Mở cổng xác thực ' + icon('arrow-up-right') + '</a></div></section>';
    return;
  }
  view.innerHTML = pageTitle('Tài khoản quản trị', 'Quản lý thông tin xác thực cho khu vực quản trị.') +
    '<section class="card settings-panel"><div class="card-head"><div><h2>Đổi mật khẩu quản trị</h2>' +
    '<p>Các phiên quản trị khác sẽ kết thúc sau khi lưu.</p></div>' + chip('shield-check', 'mint') +
    '</div><form id="settings-form"><label>Mật khẩu hiện tại<input type="password" required autocomplete="current-password" name="currentPassword" minlength="8" maxlength="256"></label>' +
    '<label>Mật khẩu mới<input type="password" required autocomplete="new-password" name="password" minlength="8" maxlength="256"></label>' +
    '<label>Xác nhận mật khẩu mới<input type="password" required autocomplete="new-password" name="confirm" minlength="8" maxlength="256"></label>' +
    '<p id="settings-error" class="form-error" role="alert" hidden></p><button class="button primary" type="submit">Lưu mật khẩu</button></form></section>';
}

function route() {
  const [path = '', query = ''] = location.hash.slice(1).split('?');
  const match = /^\/hoc-vien\/(\d+)$/.exec(path);
  const page = path.startsWith('/hoc-vien') ? 'learners' : path === '/giao-trinh' ? 'courses' :
    path === '/nhat-ky' ? 'audit' : path === '/tai-khoan' ? 'settings' : 'home';
  return { page, id: match?.[1], params: new URLSearchParams(query) };
}

async function render(moveFocus = false) {
  activeRequest?.abort();
  const request = new AbortController();
  activeRequest = request;
  const { signal } = request;
  if (pagesApi) {
    try { await api('/api/auth/admin/session', { signal }); }
    catch (error) {
      if (!signal.aborted) {
        view.removeAttribute('aria-busy');
        failed(error);
      }
      return;
    }
    if (signal.aborted) return;
  }
  const { page, id, params } = route();
  breadcrumb.textContent = labels[page];
  document.title = labels[page] + ' · Web Foundations Admin';
  document.querySelectorAll('[data-nav]').forEach(link => {
    if (link.dataset.nav === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  view.setAttribute('aria-busy', 'true');
  if (moveFocus) {
    setMenu(false);
    window.scrollTo(0, 0);
    view.innerHTML = '<p class="loading" role="status">Đang tải dữ liệu…</p>';
  }
  try {
    if (page === 'home' || page === 'courses') {
      const data = await api('/api/admin/dashboard?days=' + period, { signal });
      if (signal.aborted) return;
      (page === 'home' ? showHome : showCourses)(data);
    } else if (page === 'learners') {
      const data = await api('/api/admin/learners' + (id ? '/' + id : '?' + params.toString()), { signal });
      if (signal.aborted) return;
      if (id) showDetail(data);
      else showLearners(data, params);
    } else if (page === 'audit') {
      const data = await api('/api/admin/account-events?' + params.toString(), { signal });
      if (signal.aborted) return;
      showAudit(data, params);
    } else showSettings();
    if (moveFocus) view.querySelector('h1')?.focus({ preventScroll: true });
  } catch (error) {
    if (!signal.aborted) failed(error);
  } finally {
    if (!signal.aborted) view.removeAttribute('aria-busy');
  }
}

view.addEventListener('click', async event => {
  const exportLink = event.target.closest('[data-export]');
  if (pagesApi && exportLink) {
    event.preventDefault();
    try {
      const response = await pagesFetch(exportLink.pathname + exportLink.search);
      if (response.status === 401) return location.reload();
      if (!response.ok) throw new Error('Không thể tải CSV.');
      const url = URL.createObjectURL(await response.blob());
      const download = Object.assign(document.createElement('a'), { href: url, download: 'web-foundations-learners.csv' });
      download.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (error) { toast(error.message); }
  }
  if (event.target.closest('[data-refresh]')) {
    render().then(() => view.querySelector('[data-refresh]')?.focus());
  }
});
view.addEventListener('change', event => {
  if (event.target.id === 'range') {
    period = Number(event.target.value);
    render().then(() => view.querySelector('#range')?.focus());
  }
});
view.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  if (form.id === 'filters') {
    const params = new URLSearchParams(Object.entries(data).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
    location.hash = '/hoc-vien' + (params.size ? '?' + params.toString() : '');
  }
  if (form.id !== 'settings-form') return;
  const error = form.querySelector('#settings-error');
  error.hidden = true;
  if (data.password !== data.confirm) {
    error.textContent = 'Mật khẩu xác nhận chưa khớp.';
    error.hidden = false;
    form.elements.confirm.focus();
    return;
  }
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    await api('/api/admin/password', { method: 'POST', data });
    form.reset();
    toast('Đã đổi mật khẩu quản trị.');
  } catch (failure) {
    if (failure.status === 401) location.reload();
    else {
      error.textContent = failure.message;
      error.hidden = false;
    }
  } finally {
    button.disabled = false;
  }
});
menu.addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
backdrop.addEventListener('click', () => { setMenu(false); menu.focus(); });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('menu-open')) {
    setMenu(false);
    menu.focus();
  }
});
document.querySelector('#sidebar nav').addEventListener('click', event => {
  if (event.target.closest('a')?.getAttribute('href') === location.hash && document.body.classList.contains('menu-open')) {
    setMenu(false);
    menu.focus();
  }
});
document.querySelector('#logout').addEventListener('click', async event => {
  event.currentTarget.disabled = true;
  try {
    await api('/api/auth/admin/logout', { method: 'POST', data: {} });
    if (pagesApi) location.reload();
    else location.replace('/');
  } catch (error) {
    document.querySelector('#logout').disabled = false;
    toast(error.message);
  }
});
window.addEventListener('hashchange', () => { render(true); });
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  view.focus();
});
api('/api/auth/admin/session').then(({ user }) => {
  document.querySelector('#admin-display').textContent = user.displayName;
  document.querySelector('#admin-user').textContent = '@' + user.username;
}).catch(failed);
render();

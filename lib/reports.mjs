import { day } from './auth.mjs';

const period = 7 * day;
const isRecent = (date, now) => Boolean(date && Date.parse(date) >= now - period);
const localDate = timestamp => new Date(timestamp + 7 * 3_600_000).toISOString().slice(0, 10);

export const publicUser = ({ id, username, displayName, role }) => ({ id, username, displayName, role });
export const supportLabels = { none: 'Chưa đánh dấu', needs_help: 'Cần hỗ trợ', in_progress: 'Đang hỗ trợ', resolved: 'Đã xử lý' };

export function describeStep(step, values, catalog) {
  const parts = step.tasks.map(key => ({ ...catalog.scores.get(key), ...values.get(key) }));
  const passed = parts.length > 0 && parts.every(part => (part.value ?? -1) >= part.minimum);
  const scored = parts.some(part => part.value !== undefined);
  const grade = step.type === 'exam' && scored
    ? Math.round(parts.reduce((total, part) => total + ((part.value ?? 0) / part.max) * 100, 0) / parts.length)
    : null;
  return {
    key: step.key, title: step.title, type: step.type, route: step.route, passed, scored, grade,
    quiz: values.get(step.quiz)?.value ?? null,
    parts: parts.map(({ title, value, max, minimum }) => ({ title, value: value ?? null, max, minimum })),
  };
}

export function describeEvent(event, catalog) {
  const step = catalog.steps.get(event.step);
  return { id: event.id, kind: event.kind, at: event.at, userId: event.userId,
    displayName: event.displayName, username: event.username,
    title: step?.title, route: step?.route, course: catalog.tracks.get(step?.course)?.title };
}

function learnerReport(user, values, visits, catalog, now, detailed = false) {
  const courses = [...catalog.tracks.values()].map(track => {
    const lessons = track.lessons.map(step => describeStep(step, values, catalog));
    const exams = track.exams.map(step => describeStep(step, values, catalog));
    const attempted = exams.filter(exam => exam.grade !== null);
    const summary = {
      id: track.id, title: track.title, lessonCount: lessons.length, examCount: exams.length,
      completed: lessons.filter(lesson => lesson.passed).length,
      passed: exams.filter(exam => exam.passed).length,
      examTotal: attempted.reduce((total, exam) => total + exam.grade, 0),
      attempted: attempted.length,
      started: visits.has(track.id) || lessons.some(lesson => lesson.scored || lesson.quiz !== null) || attempted.length > 0,
    };
    return detailed ? { ...summary, lessons, exams } : summary;
  });
  const last = catalog.steps.get(user.lastStep);
  const count = field => courses.reduce((total, course) => total + course[field], 0);
  const examAttempts = count('attempted');
  return {
    user: publicUser(user), status: user.status, createdAt: user.createdAt, lastActive: user.lastActive,
    supportFlag: user.supportFlag ?? 'none',
    engagement: !user.lastActive ? 'new' : isRecent(user.lastActive, now) ? 'recent' : 'inactive',
    last: last ? { title: last.title, route: last.route, course: catalog.tracks.get(last.course).title } : null,
    completed: count('completed'), lessonCount: count('lessonCount'),
    passed: count('passed'), examCount: count('examCount'), examAttempts, examTotal: count('examTotal'),
    average: examAttempts ? Math.round(count('examTotal') / examAttempts) : null, courses,
  };
}

export function listReports(store, catalog, now) {
  const scores = new Map();
  const visits = new Map();
  for (const row of store.allScores.iterate()) {
    if (!catalog.scores.has(row.key)) continue;
    if (!scores.has(row.userId)) scores.set(row.userId, new Map());
    scores.get(row.userId).set(row.key, row);
  }
  for (const { userId, course } of store.viewed.iterate()) {
    if (!visits.has(userId)) visits.set(userId, new Set());
    visits.get(userId).add(course);
  }
  return store.learners.all().map(user => learnerReport(user, scores.get(user.id) ?? new Map(),
    visits.get(user.id) ?? new Set(), catalog, now));
}

export function detailReport(store, user, catalog, now) {
  const visits = new Set(store.db.prepare("SELECT DISTINCT substr(step, 1, instr(step, '/') - 1) AS course FROM events WHERE kind = 'view' AND userId = ?").all(user.id).map(row => row.course));
  const values = new Map(store.getScores.all(user.id).map(row => [row.key, row]));
  return { ...learnerReport(user, values, visits, catalog, now, true),
    events: store.userEvents.all(user.id, 25).map(event => describeEvent(event, catalog)) };
}

export function dashboard(store, catalog, now, days) {
  const learners = listReports(store, catalog, now);
  const active = learners.filter(item => item.engagement === 'recent').length;
  const newLearners = learners.filter(item => isRecent(item.createdAt, now)).length;
  const inactive = learners.filter(item => item.engagement === 'inactive' && item.status === 'active').length;
  const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
  const attempts = sum(learners, 'examAttempts');
  const start = Date.parse(localDate(now) + 'T00:00:00+07:00') - (days - 1) * day;
  const counts = new Map(store.activity.all(new Date(start).toISOString()).map(row => [row.day, row.count]));
  const series = Array.from({ length: days }, (_, index) => {
    const date = localDate(start + index * day);
    return { date, count: counts.get(date) ?? 0 };
  });
  const courses = [...catalog.tracks.values()].map(({ id, title, lessons, exams }, index) => {
    const reports = learners.map(item => item.courses[index]);
    const members = reports.filter(report => report.started);
    const completed = sum(members, 'completed');
    return { id, title, lessons: lessons.length, exams: exams.length, learners: members.length, completed,
      percent: members.length ? Math.round(completed * 100 / (members.length * lessons.length)) : 0,
      passed: sum(members, 'passed') };
  });
  return {
    total: learners.length, active, newLearners, inactive, completed: sum(learners, 'completed'),
    passed: sum(learners, 'passed'), average: attempts ? Math.round(sum(learners, 'examTotal') / attempts) : null,
    series, courses, events: store.recentEvents.all(7).map(event => describeEvent(event, catalog)),
  };
}

export function filterReports(rows, params, catalog) {
  const query = searchable(params.get('q') ?? '').trim().slice(0, 90);
  const status = params.get('status');
  const course = params.get('course');
  const support = params.get('support');
  return rows.filter(item => {
    if (status === 'suspended' && item.status !== 'suspended') return false;
    if (['recent', 'inactive', 'new'].includes(status) &&
      (item.engagement !== status || item.status !== 'active')) return false;
    if (catalog.tracks.has(course) && !item.courses.some(track => track.id === course && track.started)) return false;
    if (Object.hasOwn(supportLabels, support) && item.supportFlag !== support) return false;
    return !query || searchable(item.user.displayName + ' ' + item.user.username).includes(query);
  });
}

function searchable(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}

export function learnerCsv(rows) {
  const encode = value => {
    const text = String(value ?? '');
    const escaped = /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + escaped.replaceAll('"', '""') + '"';
  };
  const columns = [
    ['Họ và tên', row => row.user.displayName], ['Tên đăng nhập', row => row.user.username],
    ['Trạng thái', row => row.status === 'suspended' ? 'Tạm khóa' : 'Mở'],
    ['Trạng thái hỗ trợ', row => supportLabels[row.supportFlag]],
    ['Ngày tham gia (UTC)', row => row.createdAt], ['Hoạt động gần nhất (UTC)', row => row.lastActive],
    ['Bài đã hoàn thành', row => row.completed], ['Bài kiểm tra đã đạt', row => row.passed],
    ['Điểm kiểm tra TB (%)', row => row.average], ['Nội dung gần nhất', row => row.last?.title],
  ];
  return '\uFEFF' + [columns.map(([title]) => encode(title)).join(','),
    ...rows.map(row => columns.map(([, get]) => encode(get(row))).join(','))].join('\r\n');
}

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function loadCatalog(root) {
  const load = file => import(pathToFileURL(resolve(root, file)).href);
  const [{ courses }, { practicesFor, passingScore }, examsModule] = await Promise.all([
    load('curriculum.js'), load('practices.js'), load('exams.js'),
  ]);
  const { examFor, questionCount, quizMinimum } = examsModule;
  const scores = new Map();
  const steps = new Map();
  const tracks = new Map();
  const add = (step, id, title, max, minimum) => {
    const key = step.key + '/' + id;
    scores.set(key, { key, step, title, max, minimum });
    return key;
  };

  for (const course of courses) {
    const track = { id: course.id, title: course.short, lessons: [], exams: [] };
    tracks.set(track.id, track);
    for (const lesson of course.lessons) {
      const key = course.id + '/' + lesson.id;
      const step = { key, title: lesson.title, course: course.id, type: 'lesson', route: key };
      step.tasks = practicesFor(course.id, lesson.id).map(task =>
        add(step, task.id + '/' + (task.revision ?? 1), task.title, 100, passingScore));
      step.quiz = add(step, 'quiz', 'Câu hỏi ôn bài', 1, 1);
      track.lessons.push(step);
      steps.set(key, step);
    }
    for (const [index, [label]] of course.path.entries()) {
      const level = String(index + 1);
      const key = course.id + '/test/' + level;
      const step = { key, title: 'Kiểm tra · ' + label.split('·')[0].trim(),
        course: course.id, type: 'exam', route: key };
      step.quiz = add(step, 'quiz', 'Trắc nghiệm', questionCount, quizMinimum);
      step.tasks = [step.quiz, ...examFor(course.id, level).tasks.map(task =>
        add(step, task.id, task.title, 100, task.minimum))];
      track.exams.push(step);
      steps.set(key, step);
    }
  }
  return { tracks, steps, scores };
}

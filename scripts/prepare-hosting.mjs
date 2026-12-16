import { cp, copyFile, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from '../lib/catalog.mjs';

const root = dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const site = resolve(root, process.env.LEARNING_SITE ?? '../E-learning/fundamental-web-programming-knowledge/site');
const out = resolve(root, '.generated');
const mode = process.argv[2];

async function copyAssets(destination) {
  await cp(join(root, 'public/assets'), join(destination, 'assets'), { recursive: true });
  await cp(join(site, 'vendor/font'), join(destination, 'assets/font'), { recursive: true });
  const source = join(root, 'node_modules/@phosphor-icons/web/src/regular');
  await mkdir(join(destination, 'assets/icons'), { recursive: true });
  for (const file of ['style.css', 'Phosphor.woff2']) {
    await copyFile(join(source, file), join(destination, 'assets/icons', file));
  }
}

if (mode === 'worker') {
  const { tracks, steps, scores } = await loadCatalog(site);
  const assets = join(out, 'worker-assets');
  await rm(assets, { recursive: true, force: true });
  await mkdir(assets, { recursive: true });
  await copyAssets(assets);
  await cp(join(root, 'public/access.html'), join(assets, 'access.html'));
  await cp(join(root, 'public/security.html'), join(assets, 'security.html'));
  await writeFile(join(out, 'catalog.json'), JSON.stringify({
    tracks: [...tracks.values()], steps: [...steps.values()], scores: [...scores.values()],
  }));
} else if (mode === 'pages') {
  const api = new URL(process.env.PAGES_API_ORIGIN ?? 'https://invalid.example');
  if (!process.env.PAGES_API_ORIGIN || (api.protocol !== 'https:' && api.hostname !== '127.0.0.1') ||
    api.href !== api.origin + '/') throw new Error('PAGES_API_ORIGIN cần là origin HTTPS của Worker.');
  const meta = '<meta name="wf-pages-api" content="' + api.origin + '">';
  const dest = join(out, 'pages');
  await rm(dest, { recursive: true, force: true });
  await cp(site, dest, { recursive: true });
  const admin = join(dest, 'admin');
  await mkdir(admin, { recursive: true });
  await copyAssets(admin);
  const original = await readFile(join(dest, 'index.html'), 'utf8');
  const learnerNav = '<a class="header-button managed-admin-link" href="./admin/" aria-label="Trang quản trị" title="Trang quản trị">QT</a>';
  await writeFile(join(dest, 'index.html'), original.replace('</head>', '  ' + meta +
    '\n  <meta name="web-foundations-managed" content="true">\n</head>').replace(
    '<div class="header-actions">', '<div class="header-actions">' + learnerNav));
  const dashboard = await readFile(join(root, 'public/dashboard.html'), 'utf8');
  await writeFile(join(admin, 'index.html'), dashboard.replaceAll('"/assets/', '"./assets/')
    .replaceAll('"/learn/', '"../').replace('</head>', '  ' + meta + '\n</head>'));
  await writeFile(join(dest, '.nojekyll'), '');
} else {
  throw new Error('Dùng worker hoặc pages.');
}

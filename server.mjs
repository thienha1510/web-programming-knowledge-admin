import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { createReadStream } from 'node:fs';
import { stat, readFile } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { openStore } from './lib/store.mjs';
import { loadCatalog } from './lib/catalog.mjs';
import { renderAccessPage } from './lib/access-page.mjs';
import { createService, HttpError } from './lib/service.mjs';

const project = dirname(fileURLToPath(import.meta.url));
const contentTypes = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.zip': 'application/zip', '.json': 'application/json; charset=utf-8',
}));
const csp = "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'";
const pageFile = (res, path) => asset(res, resolve(project, 'public'), path);

function nodeError(res, status, message) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: message }));
}

async function asset(res, root, path) {
  const file = resolve(root, '.' + path);
  if (!file.startsWith(root + sep) || path.split('/').some(part => part.startsWith('.')) || path.includes('\\')) {
    throw new HttpError(404, 'Không tìm thấy trang.');
  }
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) throw new HttpError(404, 'Không tìm thấy tệp.');
  res.writeHead(200, {
    'Content-Type': contentTypes.get(extname(file)) ?? 'application/octet-stream',
    'Content-Length': info.size,
  });
  if (res.req.method === 'HEAD') return res.end();
  await pipeline(createReadStream(file), res);
}

export async function createApp(env = process.env) {
  const learningRoot = resolve(project, env.LEARNING_SITE ?? '../E-learning/fundamental-web-programming-knowledge/site');
  const catalog = await loadCatalog(learningRoot);
  const secure = env.PUBLIC_ORIGIN?.startsWith('https://') ?? false;
  const learnerIndex = (await readFile(resolve(learningRoot, 'index.html'), 'utf8'))
    .replace('</head>', '  <meta name="web-foundations-managed" content="true">\n</head>');
  const store = openStore(env.DATABASE_PATH === ':memory:' ? ':memory:' : resolve(project, env.DATABASE_PATH ?? 'data/foundations.sqlite'));
  const service = await createService({ env, store, catalog, authPage: file => readFile(resolve(project, 'public', file), 'utf8') });

  async function accessPage(req, res, role) {
    const template = await readFile(resolve(project, 'public/access.html'), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(req.method === 'HEAD' ? undefined : renderAccessPage(template, role));
  }

  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'no-store');
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = decodeURIComponent(url.pathname);
      if (path.startsWith('/api/') || ['/authorize', '/security', '/reset-password'].includes(path)) {
        const host = env.PUBLIC_ORIGIN ?? 'http://' + req.headers.host;
        const request = new Request(host + url.pathname + url.search, {
          method: req.method, headers: req.headers,
          ...(['GET', 'HEAD'].includes(req.method) ? {} : { body: Readable.toWeb(req), duplex: 'half' }),
        });
        const result = await service.handle(request, req.socket.remoteAddress);
        for (const [key, value] of result.headers) if (key !== 'set-cookie') res.setHeader(key, value);
        const cookies = result.headers.getSetCookie();
        if (cookies.length) res.setHeader('Set-Cookie', cookies);
        res.writeHead(result.status);
        return res.end(req.method === 'HEAD' ? undefined : Buffer.from(await result.arrayBuffer()));
      }
      if (!['GET', 'HEAD'].includes(req.method)) throw new HttpError(405, 'Phương thức không hợp lệ.');
      if (path.startsWith('/learn/') && path !== '/learn/access') {
        if (!service.userFor(new Headers(req.headers), 'learner')) {
          if (path === '/learn/' || path === '/learn/index.html') return res.writeHead(302, { Location: '/learn/access' }).end();
          throw new HttpError(401, 'Vui lòng đăng nhập để tiếp tục.');
        }
        if (path === '/learn/' || path === '/learn/index.html') {
          res.setHeader('X-Frame-Options', 'DENY');
          return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(req.method === 'HEAD' ? undefined : learnerIndex);
        }
        return await asset(res, learningRoot, path.slice('/learn'.length));
      }
      res.setHeader('Content-Security-Policy', csp);
      if (path === '/') {
        return service.userFor(new Headers(req.headers), 'admin') ? await pageFile(res, '/dashboard.html') : await accessPage(req, res, 'admin');
      }
      if (path === '/learn') return res.writeHead(308, { Location: '/learn/' }).end();
      if (path === '/learn/access') {
        return service.userFor(new Headers(req.headers), 'learner') && !url.searchParams.has('return')
          ? res.writeHead(302, { Location: '/learn/' }).end()
          : await accessPage(req, res, 'learner');
      }
      if (path.startsWith('/assets/font/')) return await asset(res, resolve(learningRoot, 'vendor/font'), path.slice('/assets/font'.length));
      if (path.startsWith('/assets/icons/')) return await asset(res,
        resolve(project, 'node_modules/@phosphor-icons/web/src/regular'), path.slice('/assets/icons'.length));
      if (path.startsWith('/assets/')) return await pageFile(res, path);
      throw new HttpError(404, 'Không tìm thấy trang.');
    } catch (error) {
      if (res.destroyed) return;
      if (res.headersSent) return res.destroy();
      if (error instanceof HttpError) return nodeError(res, error.status, error.message);
      if (error instanceof URIError) return nodeError(res, 400, 'Đường dẫn không hợp lệ.');
      console.error(error);
      nodeError(res, 500, 'Hệ thống gặp lỗi. Vui lòng thử lại.');
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.on('close', () => store.db.close());
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4300);
  const host = process.env.HOST ?? '127.0.0.1';
  const app = await createApp();
  app.listen(port, host, () => console.log('Web Foundations Admin · ' + (process.env.PUBLIC_ORIGIN ?? 'http://' + host + ':' + port)));
}

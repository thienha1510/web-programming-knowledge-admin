import { DurableObject } from 'cloudflare:workers';
import { bindStore } from './lib/schema.mjs';
import { createService } from './lib/service.mjs';
import packed from './.generated/catalog.json';

const catalog = {
  tracks: new Map(packed.tracks.map(track => [track.id, track])),
  steps: new Map(packed.steps.map(step => [step.key, step])),
  scores: new Map(packed.scores.map(score => [score.key, score])),
};

export class FoundationsData extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    const db = {
      exec: source => sql.exec(source).toArray(),
      prepare: source => ({
        get: (...values) => sql.exec(source, ...values).toArray()[0],
        all: (...values) => sql.exec(source, ...values).toArray(),
        run: (...values) => sql.exec(source, ...values).toArray(),
        iterate: (...values) => sql.exec(source, ...values),
      }),
    };
    const store = bindStore(db, work => ctx.storage.transactionSync(work));
    this.service = ctx.blockConcurrencyWhile(() => createService({
      env, store, catalog,
      authPage: async file => (await env.ASSETS.fetch('https://assets.invalid/' + file)).text(),
    }));
  }

  async fetch(request) {
    return (await this.service).handle(request, request.headers.get('CF-Connecting-IP') ?? 'local');
  }
}

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/') return Response.redirect(env.PAGES_SITE_URL);
    if (['/authorize', '/security', '/reset-password'].includes(url.pathname) || url.pathname.startsWith('/api/')) {
      return env.FOUNDATIONS.getByName('web-foundations').fetch(request);
    }
    return new Response('Không tìm thấy trang.', { status: 404 });
  },
};

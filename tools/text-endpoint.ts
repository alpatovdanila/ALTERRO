import type { Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validate, type Catalog } from './text-catalog';

const version = (source: string) => createHash('sha256').update(source).digest('hex');
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

// Local Vite only. No user-controlled filenames or server routes in the build.
export function textEndpoint(): Plugin {
  return {
    name: 'alterro-text-catalog',
    apply: 'serve',
    configureServer(server) {
      const file = join(server.config.root, 'src/i18n/texts.json');
      server.middlewares.use('/__texts', async (req, res) => {
        const send = (status: number, result: unknown) => {
          res.statusCode = status;
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(result));
        };
        const host = req.headers.host ?? '';
        if (
          !loopback.has(req.socket.remoteAddress ?? '') ||
          !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
        )
          return send(403, { error: 'Откройте редактор через localhost или 127.0.0.1' });
        try {
          if (req.method === 'GET') {
            const source = readFileSync(file, 'utf8');
            return send(200, { texts: JSON.parse(source), version: version(source) });
          }
          if (req.method !== 'PUT') return send(405, { error: 'GET / PUT' });
          if (req.headers.origin !== 'http://' + host || req.headers['content-type'] !== 'application/json')
            return send(403, { error: 'Запись разрешена только из локального редактора' });
          let body = '';
          req.setEncoding('utf8');
          for await (const chunk of req) {
            body += chunk;
            if (body.length > 1_000_000) return send(413, { error: 'Слишком большой файл' });
          }
          const { texts, version: base } = JSON.parse(body);
          const source = readFileSync(file, 'utf8');
          if (base !== version(source))
            return send(409, { error: 'Файл уже изменён. Скачайте черновик и обновите страницу.' });
          const current: Catalog = JSON.parse(source);
          const keys = Object.keys(current);
          if (!texts || Object.keys(texts).length !== keys.length)
            return send(400, { error: 'Изменился набор строк' });
          const next = [];
          for (const key of keys) {
            const entry = texts[key],
              error = validate(entry, current[key]);
            if (error) return send(400, { error: key + ' — ' + error });
            next.push('  ' + JSON.stringify(key) + ': ' + JSON.stringify({ ru: entry.ru, en: entry.en }));
          }
          const json = '{\n' + next.join(',\n') + '\n}\n';
          if (json !== source) {
            const temp = file + '.' + process.pid + '.tmp';
            writeFileSync(temp, json);
            renameSync(temp, file);
          }
          send(200, { version: version(json) });
        } catch (e) {
          send(400, {
            error:
              e instanceof SyntaxError ? 'Некорректный JSON' : 'Не удалось прочитать или сохранить каталог',
          });
        }
      });
    },
  };
}

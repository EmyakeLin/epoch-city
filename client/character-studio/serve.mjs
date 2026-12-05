/**
 * Epoch City 角色建模台 — 零依赖本地静态开发服务 (`client/character-studio/serve.mjs`).
 * 显式声明 `.js` / `.mjs` 的 `text/javascript` MIME 类型，避免 Windows 注册表影响浏览器加载 ES 模块。
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentFilePath = fileURLToPath(import.meta.url);
const currentDirPath = path.dirname(currentFilePath);
const PROJECT_ROOT = path.resolve(currentDirPath, '..', '..');
const DEFAULT_PORT = 8080;

const MIME_TYPE_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const envPortNumber = Number(process.env.PORT);
const listenPort = Number.isInteger(envPortNumber) && envPortNumber > 0 ? envPortNumber : DEFAULT_PORT;

const server = http.createServer((req, res) => {
  const rawUrlPath = (req.url || '/').split('?')[0];
  const decodedPath = decodeURIComponent(rawUrlPath);
  const isRootPath = decodedPath === '/';
  if (isRootPath) {
    res.writeHead(302, { Location: '/client/character-studio.html' });
    res.end();
    return;
  }

  const targetRelPath = decodedPath.replace(/^\/+/, '');
  const resolvedFilePath = path.resolve(PROJECT_ROOT, targetRelPath);

  const rootPrefix = `${PROJECT_ROOT}${path.sep}`;
  const isInsideProject = resolvedFilePath === PROJECT_ROOT || resolvedFilePath.startsWith(rootPrefix);
  if (!isInsideProject) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.readFile(resolvedFilePath, (readErr, fileBuffer) => {
    if (readErr) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const fileExt = path.extname(resolvedFilePath).toLowerCase();
    const contentType = MIME_TYPE_BY_EXT[fileExt] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
    });
    res.end(fileBuffer);
  });
});

server.listen(listenPort, '127.0.0.1', () => {
  console.log(`Epoch City 角色建模台已启动: http://localhost:${listenPort}/client/character-studio.html`);
});

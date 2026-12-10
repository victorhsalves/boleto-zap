import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from '../config.js';
import { runDailyCheck, isCheckRunning } from '../core/pipeline.js';
import { listRuns, getRun, listErrors } from '../core/history.js';
import {
  verifyCredentials,
  createSession,
  destroySession,
  getSession,
  parseCookies,
  sessionCookie,
  clearSessionCookie,
  getAuthConfig,
  saveAuthConfig,
} from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(config.rootDir, 'web');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...extraHeaders,
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error('Payload muito grande'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON invalido'));
      }
    });
    req.on('error', reject);
  });
}

function requireAuth(req, res) {
  const cookies = parseCookies(req.headers.cookie);
  const session = getSession(cookies.bz_session);
  if (!session) {
    sendJson(res, 401, { error: 'Nao autenticado' });
    return null;
  }
  return session;
}

function safeJoin(root, requestPath) {
  const cleaned = decodeURIComponent(requestPath.split('?')[0]).replace(/^\/+/, '');
  const full = path.resolve(root, cleaned || 'index.html');
  if (!full.startsWith(root)) return null;
  return full;
}

function serveStatic(req, res, urlPath) {
  let filePath = safeJoin(WEB_ROOT, urlPath === '/' ? '/index.html' : urlPath);
  if (!filePath) {
    sendJson(res, 400, { error: 'Caminho invalido' });
    return;
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }

  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    sendJson(res, 404, { error: 'Nao encontrado' });
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const data = fs.readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': data.length,
    'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600',
  });
  res.end(data);
}

async function handleApi(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/me') {
    const cookies = parseCookies(req.headers.cookie);
    const session = getSession(cookies.bz_session);
    if (!session) {
      sendJson(res, 401, { authenticated: false });
      return;
    }
    sendJson(res, 200, { authenticated: true, username: session.username });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/login') {
    const body = await readBody(req);
    if (!verifyCredentials(body.username, body.password)) {
      sendJson(res, 401, { error: 'Usuario ou senha invalidos' });
      return;
    }
    const token = createSession(body.username);
    sendJson(res, 200, { ok: true, username: body.username }, {
      'Set-Cookie': sessionCookie(token),
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/logout') {
    const cookies = parseCookies(req.headers.cookie);
    destroySession(cookies.bz_session);
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie() });
    return;
  }

  const session = requireAuth(req, res);
  if (!session) return;

  if (req.method === 'GET' && pathname === '/api/runs') {
    sendJson(res, 200, { runs: listRuns(40) });
    return;
  }

  if (req.method === 'GET' && pathname.startsWith('/api/runs/')) {
    const id = pathname.slice('/api/runs/'.length);
    const run = getRun(id);
    if (!run) {
      sendJson(res, 404, { error: 'Execucao nao encontrada' });
      return;
    }
    sendJson(res, 200, { run });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/errors') {
    sendJson(res, 200, { errors: listErrors(60) });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/status') {
    sendJson(res, 200, {
      running: isCheckRunning(),
      username: session.username,
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/run') {
    if (isCheckRunning()) {
      sendJson(res, 409, { error: 'Coleta ja em andamento' });
      return;
    }
    try {
      const result = await runDailyCheck({ trigger: 'manual' });
      sendJson(res, 200, { ok: true, result });
    } catch (err) {
      sendJson(res, 500, { error: err.message || 'Falha na coleta' });
    }
    return;
  }

  if (req.method === 'GET' && pathname === '/api/settings') {
    const auth = getAuthConfig();
    sendJson(res, 200, { username: auth.username });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/settings/password') {
    const body = await readBody(req);
    const auth = getAuthConfig();
    if (body.currentPassword !== auth.password) {
      sendJson(res, 400, { error: 'Senha atual incorreta' });
      return;
    }
    if (!body.newPassword || String(body.newPassword).length < 4) {
      sendJson(res, 400, { error: 'Nova senha deve ter ao menos 4 caracteres' });
      return;
    }
    saveAuthConfig({ password: body.newPassword });
    sendJson(res, 200, { ok: true });
    return;
  }

  sendJson(res, 404, { error: 'Rota nao encontrada' });
}

export function startWebServer(port = Number(process.env.WEB_PORT || 8787)) {
  if (!fs.existsSync(WEB_ROOT)) {
    throw new Error(`Pasta web nao encontrada: ${WEB_ROOT}`);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const host = req.headers.host || 'localhost';
      const url = new URL(req.url || '/', `http://${host}`);
      if (url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url.pathname);
        return;
      }
      serveStatic(req, res, url.pathname);
    } catch (err) {
      console.error('[web]', err);
      sendJson(res, 500, { error: err.message || 'Erro interno' });
    }
  });

  server.listen(port, () => {
    console.log(`[web] Painel em http://localhost:${port}`);
  });

  return server;
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  startWebServer();
}

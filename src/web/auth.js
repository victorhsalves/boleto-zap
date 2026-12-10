import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { config } from '../config.js';

const EXAMPLE_PATH = path.resolve(config.rootDir, 'config', 'web-auth.example.json');
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** @type {Map<string, { username: string, expiresAt: number }>} */
const sessions = new Map();

function authPath() {
  return config.web.authPath;
}

function ensureAuthFile() {
  const target = authPath();
  if (fs.existsSync(target)) return;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (fs.existsSync(EXAMPLE_PATH)) {
    fs.copyFileSync(EXAMPLE_PATH, target);
  } else {
    fs.writeFileSync(
      target,
      `${JSON.stringify({ username: 'admin', password: 'admin' }, null, 2)}\n`
    );
  }
}

export function getAuthConfig() {
  ensureAuthFile();
  const raw = JSON.parse(fs.readFileSync(authPath(), 'utf8'));
  return {
    username: String(raw.username || 'admin'),
    password: String(raw.password || ''),
  };
}

export function saveAuthConfig({ username, password }) {
  ensureAuthFile();
  const current = getAuthConfig();
  const next = {
    username: username == null ? current.username : String(username).trim(),
    password: password == null ? current.password : String(password),
  };
  if (!next.username) throw new Error('Usuario nao pode ser vazio');
  if (!next.password) throw new Error('Senha nao pode ser vazia');
  fs.writeFileSync(authPath(), `${JSON.stringify(next, null, 2)}\n`);
  return { username: next.username };
}

export function verifyCredentials(username, password) {
  const auth = getAuthConfig();
  return username === auth.username && password === auth.password;
}

export function createSession(username) {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, {
    username,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

export function destroySession(token) {
  if (token) sessions.delete(token);
}

export function getSession(token) {
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session;
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

export function sessionCookie(token) {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  return `bz_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

export function clearSessionCookie() {
  return 'bz_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}

import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function resolvePath(value, fallback) {
  const raw = value || fallback;
  return path.isAbsolute(raw) ? raw : path.resolve(rootDir, raw);
}

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

export const config = {
  rootDir,
  gmail: {
    enabled: bool(process.env.GMAIL_ENABLED, true),
    clientId: process.env.GMAIL_CLIENT_ID || '',
    clientSecret: process.env.GMAIL_CLIENT_SECRET || '',
    redirectUri: process.env.GMAIL_REDIRECT_URI || 'http://localhost:3000/oauth2callback',
    refreshToken: process.env.GMAIL_REFRESH_TOKEN || '',
    credentialsPath: resolvePath(process.env.GMAIL_CREDENTIALS_PATH, './credentials/gmail-oauth.json'),
    tokenPath: resolvePath(process.env.GMAIL_TOKEN_PATH, './credentials/gmail-token.json'),
    user: process.env.GMAIL_USER || 'me',
  },
  outlook: {
    enabled: bool(process.env.OUTLOOK_ENABLED, true),
    user: process.env.OUTLOOK_USER || '',
    appPassword: process.env.OUTLOOK_APP_PASSWORD || '',
    host: process.env.OUTLOOK_HOST || 'outlook.office365.com',
    port: Number(process.env.OUTLOOK_PORT || 993),
    tls: bool(process.env.OUTLOOK_TLS, true),
  },
  whatsapp: {
    number: (process.env.WHATSAPP_NUMBER || '').replace(/\D/g, ''),
    sessionPath: resolvePath(process.env.WHATSAPP_SESSION_PATH, './auth_info_baileys'),
  },
  callMeBot: {
    enabled: bool(process.env.CALLMEBOT_ENABLED, false),
    apiKey: process.env.CALLMEBOT_API_KEY || '',
    phone: (process.env.CALLMEBOT_PHONE || '').replace(/\D/g, ''),
  },
  rulesPath: resolvePath(process.env.RULES_PATH, './config/rules.json'),
  lookbackDays: Number(process.env.LOOKBACK_DAYS || 1),
  downloadsDir: path.resolve(rootDir, 'downloads'),
  web: {
    port: Number(process.env.WEB_PORT || 8787),
    authPath: resolvePath(process.env.WEB_AUTH_PATH, './config/web-auth.json'),
  },
};

export function loadRules() {
  const examplePath = path.resolve(rootDir, 'config', 'rules.example.json');
  const target = config.rulesPath;

  if (!fs.existsSync(target)) {
    if (fs.existsSync(examplePath)) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(examplePath, target);
      console.warn(`[config] rules.json nao encontrado. Copiado de rules.example.json para ${target}`);
    } else {
      throw new Error(`Arquivo de regras nao encontrado: ${target}`);
    }
  }

  const raw = fs.readFileSync(target, 'utf8');
  const parsed = JSON.parse(raw);
  const rules = Array.isArray(parsed) ? parsed : parsed.rules;

  if (!Array.isArray(rules)) {
    throw new Error('Formato invalido de regras: esperado { "rules": [...] }');
  }

  return rules.filter((rule) => rule.enabled !== false);
}

export function ensureDirs() {
  for (const dir of [
    path.dirname(config.gmail.credentialsPath),
    path.dirname(config.gmail.tokenPath),
    config.whatsapp.sessionPath,
    config.downloadsDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

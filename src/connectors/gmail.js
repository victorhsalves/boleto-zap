import fs from 'fs';
import path from 'path';
import { auth, gmail as gmailApi } from '@googleapis/gmail';
import { config } from '../config.js';

const SCOPES = ['https://www.googleapis.com/auth/gmail.readonly'];
const METADATA_HEADERS = ['Subject', 'From', 'To', 'Cc', 'Date'];

function loadOAuthClient() {
  let clientId = config.gmail.clientId;
  let clientSecret = config.gmail.clientSecret;
  let redirectUri = config.gmail.redirectUri;

  if ((!clientId || !clientSecret) && fs.existsSync(config.gmail.credentialsPath)) {
    const file = JSON.parse(fs.readFileSync(config.gmail.credentialsPath, 'utf8'));
    const installed = file.installed || file.web || file;
    clientId = clientId || installed.client_id;
    clientSecret = clientSecret || installed.client_secret;
    redirectUri = redirectUri || (installed.redirect_uris && installed.redirect_uris[0]) || redirectUri;
  }

  if (!clientId || !clientSecret) {
    throw new Error(
      'Gmail OAuth incompleto. Preencha GMAIL_CLIENT_ID/SECRET no .env ou coloque credentials/gmail-oauth.json'
    );
  }

  // Usar auth.OAuth2 do proprio @googleapis/gmail (AuthPlus).
  // OAuth2Client solto do google-auth-library nao e aceito e gera 401 Login Required.
  const oAuth2Client = new auth.OAuth2(clientId, clientSecret, redirectUri);

  if (config.gmail.refreshToken) {
    oAuth2Client.setCredentials({ refresh_token: config.gmail.refreshToken });
    return oAuth2Client;
  }

  if (fs.existsSync(config.gmail.tokenPath)) {
    const token = JSON.parse(fs.readFileSync(config.gmail.tokenPath, 'utf8'));
    oAuth2Client.setCredentials(token);
    return oAuth2Client;
  }

  throw new Error(
    'Token Gmail ausente. Gere um refresh token OAuth2 (escopo gmail.readonly) e salve em GMAIL_REFRESH_TOKEN ou credentials/gmail-token.json'
  );
}

function headerValue(headers, name) {
  const found = (headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase());
  return found ? found.value : '';
}

function decodeBodyData(data) {
  if (!data) return Buffer.alloc(0);
  return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function collectParts(payload, acc = []) {
  if (!payload) return acc;
  if (payload.filename && payload.body && (payload.body.attachmentId || payload.body.data)) {
    acc.push(payload);
  }
  for (const part of payload.parts || []) {
    collectParts(part, acc);
  }
  return acc;
}

async function downloadAttachment(gmail, messageId, part) {
  const filename = part.filename || 'anexo.bin';
  let buffer;

  if (part.body.attachmentId) {
    const res = await gmail.users.messages.attachments.get({
      userId: config.gmail.user,
      messageId,
      id: part.body.attachmentId,
    });
    buffer = decodeBodyData(res.data.data);
  } else {
    buffer = decodeBodyData(part.body.data);
  }

  const safeName = `${messageId}-${filename}`.replace(/[<>:"/\\|?*]/g, '_');
  const filePath = path.join(config.downloadsDir, safeName);
  fs.writeFileSync(filePath, buffer);

  return {
    filename,
    contentType: part.mimeType || 'application/octet-stream',
    size: buffer.length,
    path: filePath,
  };
}

function getClient() {
  const oAuth = loadOAuthClient();
  return gmailApi({ version: 'v1', auth: oAuth });
}

async function listMessageIds(gmail, sinceDays) {
  const after = Math.floor((Date.now() - sinceDays * 24 * 60 * 60 * 1000) / 1000);
  const q = `after:${after}`;
  const ids = [];
  let pageToken;

  do {
    const list = await gmail.users.messages.list({
      userId: config.gmail.user,
      q,
      maxResults: 100,
      pageToken,
    });
    for (const item of list.data.messages || []) {
      ids.push(item.id);
    }
    pageToken = list.data.nextPageToken || undefined;
  } while (pageToken);

  return ids;
}

/**
 * Busca e-mails recentes no Gmail (somente lookback), com metadados para matching.
 * Anexos sao baixados depois, so para e-mails que casarem com regra.
 */
export async function fetchGmailEmails({ sinceDays = config.lookbackDays } = {}) {
  if (!config.gmail.enabled) {
    console.log('[gmail] Desabilitado (GMAIL_ENABLED=false)');
    return [];
  }

  const gmail = getClient();
  const ids = await listMessageIds(gmail, sinceDays);
  const emails = [];

  for (const id of ids) {
    const meta = await gmail.users.messages.get({
      userId: config.gmail.user,
      id,
      format: 'metadata',
      metadataHeaders: METADATA_HEADERS,
    });

    const headers = meta.data.payload?.headers || [];
    emails.push({
      id: `gmail:${id}`,
      source: 'gmail',
      gmailId: id,
      subject: headerValue(headers, 'Subject'),
      from: headerValue(headers, 'From'),
      to: headerValue(headers, 'To'),
      cc: headerValue(headers, 'Cc'),
      date: headerValue(headers, 'Date'),
      snippet: meta.data.snippet || '',
      attachments: [],
    });
  }

  console.log(`[gmail] ${emails.length} mensagem(ns) no lookback`);
  return emails;
}

/**
 * Baixa anexos de um e-mail Gmail ja selecionado por regra.
 */
export async function loadGmailAttachments(email) {
  if (!email || email.source !== 'gmail' || !email.gmailId) return email;

  const gmail = getClient();
  const full = await gmail.users.messages.get({
    userId: config.gmail.user,
    id: email.gmailId,
    format: 'full',
  });

  const attachmentParts = collectParts(full.data.payload).filter((p) => p.filename);
  const attachments = [];

  for (const part of attachmentParts) {
    try {
      attachments.push(await downloadAttachment(gmail, email.gmailId, part));
    } catch (err) {
      console.warn(`[gmail] Falha ao baixar anexo de ${email.gmailId}:`, err.message);
    }
  }

  email.attachments = attachments;
  email.snippet = full.data.snippet || email.snippet || '';
  return email;
}

export { SCOPES };

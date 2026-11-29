import Imap from 'imap';
import { simpleParser } from 'mailparser';
import fs from 'fs';
import path from 'path';
import { config } from '../config.js';

function openInbox(imap) {
  return new Promise((resolve, reject) => {
    imap.openBox('INBOX', true, (err, box) => {
      if (err) reject(err);
      else resolve(box);
    });
  });
}

function searchSince(imap, sinceDate) {
  return new Promise((resolve, reject) => {
    imap.search([['SINCE', sinceDate]], (err, results) => {
      if (err) reject(err);
      else resolve(results || []);
    });
  });
}

function fetchMessage(imap, uid) {
  return new Promise((resolve, reject) => {
    const f = imap.fetch(uid, { bodies: '', struct: true });
    let buffer = Buffer.alloc(0);

    f.on('message', (msg) => {
      msg.on('body', (stream) => {
        const chunks = [];
        stream.on('data', (chunk) => chunks.push(chunk));
        stream.on('end', () => {
          buffer = Buffer.concat(chunks);
        });
      });
    });

    f.once('error', reject);
    f.once('end', () => resolve(buffer));
  });
}

/**
 * Busca e-mails recentes no Outlook via IMAP (senha de aplicativo).
 */
export async function fetchOutlookEmails({ sinceDays = config.lookbackDays } = {}) {
  if (!config.outlook.enabled) {
    console.log('[outlook] Desabilitado (OUTLOOK_ENABLED=false)');
    return [];
  }

  if (!config.outlook.user || !config.outlook.appPassword) {
    throw new Error('Outlook incompleto: defina OUTLOOK_USER e OUTLOOK_APP_PASSWORD no .env');
  }

  const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);
  const sinceStr = since.toUTCString().slice(5, 16);

  const imap = new Imap({
    user: config.outlook.user,
    password: config.outlook.appPassword,
    host: config.outlook.host,
    port: config.outlook.port,
    tls: config.outlook.tls,
    tlsOptions: { rejectUnauthorized: false },
  });

  const emails = await new Promise((resolve, reject) => {
    imap.once('ready', async () => {
      try {
        await openInbox(imap);
        const uids = await searchSince(imap, sinceStr);
        const results = [];

        for (const uid of uids.slice(-50)) {
          const raw = await fetchMessage(imap, uid);
          const parsed = await simpleParser(raw);
          const attachments = [];

          for (const att of parsed.attachments || []) {
            const filename = att.filename || 'anexo.bin';
            const safeName = `outlook-${uid}-${filename}`.replace(/[<>:"/\\|?*]/g, '_');
            const filePath = path.join(config.downloadsDir, safeName);
            fs.writeFileSync(filePath, att.content);
            attachments.push({
              filename,
              contentType: att.contentType || 'application/octet-stream',
              size: att.size || att.content.length,
              path: filePath,
            });
          }

          results.push({
            id: `outlook:${uid}`,
            source: 'outlook',
            subject: parsed.subject || '',
            from: parsed.from?.text || '',
            to: parsed.to?.text || '',
            cc: parsed.cc?.text || '',
            date: parsed.date ? parsed.date.toISOString() : '',
            snippet: (parsed.text || '').slice(0, 200),
            attachments,
          });
        }

        imap.end();
        resolve(results);
      } catch (err) {
        try {
          imap.end();
        } catch {
          // ignore
        }
        reject(err);
      }
    });

    imap.once('error', reject);
    imap.connect();
  });

  console.log(`[outlook] ${emails.length} mensagem(ns) lida(s)`);
  return emails;
}

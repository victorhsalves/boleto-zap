import fs from 'fs';
import path from 'path';
import { config, loadRules, ensureDirs } from '../config.js';
import { fetchGmailEmails } from '../connectors/gmail.js';
import { fetchOutlookEmails } from '../connectors/outlook.js';
import { matchEmails } from './matcher.js';
import { sendBoletoAlert } from '../whatsapp/sender.js';

const STATE_PATH = path.resolve(config.rootDir, 'credentials', 'processed.json');

function loadProcessed() {
  try {
    if (!fs.existsSync(STATE_PATH)) return new Set();
    const data = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    return new Set(Array.isArray(data) ? data : data.ids || []);
  } catch {
    return new Set();
  }
}

function saveProcessed(ids) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  const list = [...ids].slice(-500);
  fs.writeFileSync(STATE_PATH, JSON.stringify({ ids: list }, null, 2));
}

/**
 * Executa uma passagem completa: busca e-mails, aplica regras e notifica no WhatsApp.
 */
export async function runDailyCheck() {
  ensureDirs();
  const rules = loadRules();
  console.log(`[pipeline] ${rules.length} regra(s) ativa(s)`);

  const processed = loadProcessed();
  const batches = await Promise.allSettled([
    fetchGmailEmails({ sinceDays: config.lookbackDays }),
    fetchOutlookEmails({ sinceDays: config.lookbackDays }),
  ]);

  const emails = [];
  for (const result of batches) {
    if (result.status === 'fulfilled') {
      emails.push(...result.value);
    } else {
      console.error('[pipeline] Conector falhou:', result.reason?.message || result.reason);
    }
  }

  const matches = matchEmails(emails, rules).filter(({ email }) => !processed.has(email.id));
  console.log(`[pipeline] ${matches.length} e-mail(ns) novos com match`);

  for (const item of matches) {
    const ok = await sendBoletoAlert(item);
    if (ok) {
      processed.add(item.email.id);
    } else {
      // Mesmo com falha parcial de anexo, marca para nao spammar texto
      processed.add(item.email.id);
    }
  }

  saveProcessed(processed);
  console.log('[pipeline] Verificacao concluida');
  return { scanned: emails.length, matched: matches.length };
}

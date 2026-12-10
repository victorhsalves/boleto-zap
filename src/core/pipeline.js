import fs from 'fs';
import path from 'path';
import { config, loadRules, ensureDirs } from '../config.js';
import { fetchGmailEmails, loadGmailAttachments } from '../connectors/gmail.js';
import { fetchOutlookEmails } from '../connectors/outlook.js';
import { matchEmails } from './matcher.js';
import { sendBoletoAlert } from '../whatsapp/sender.js';
import { recordRun } from './history.js';

const STATE_PATH = path.resolve(config.rootDir, 'credentials', 'processed.json');

let running = null;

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

async function hydrateAttachments(email) {
  if (email.source === 'gmail') {
    return loadGmailAttachments(email);
  }
  return email;
}

export function isCheckRunning() {
  return Boolean(running);
}

/**
 * Executa uma passagem completa: busca e-mails, aplica regras e notifica no WhatsApp.
 * @param {{ trigger?: string }} [options]
 */
export async function runDailyCheck({ trigger = 'manual' } = {}) {
  if (running) {
    const err = new Error('Ja existe uma coleta em andamento');
    err.code = 'BUSY';
    throw err;
  }

  running = Promise.resolve().then(async () => {
    ensureDirs();
    const startedAt = new Date().toISOString();
    const runErrors = [];
    let fetched = [];
    let ruleMatches = [];
    let newMatches = [];

    try {
      const rules = loadRules();
      console.log(`[pipeline] ${rules.length} regra(s) ativa(s)`);

      const processed = loadProcessed();
      const batches = await Promise.allSettled([
        fetchGmailEmails({ sinceDays: config.lookbackDays }),
        fetchOutlookEmails({ sinceDays: config.lookbackDays }),
      ]);

      const sources = ['gmail', 'outlook'];
      for (let i = 0; i < batches.length; i += 1) {
        const result = batches[i];
        if (result.status === 'fulfilled') {
          fetched.push(...result.value);
        } else {
          const message = result.reason?.message || String(result.reason);
          console.error('[pipeline] Conector falhou:', message);
          runErrors.push({ source: sources[i], message });
        }
      }

      ruleMatches = matchEmails(fetched, rules);
      newMatches = ruleMatches.filter(({ email }) => !processed.has(email.id));
      console.log(
        `[pipeline] ${fetched.length} no lookback · ${ruleMatches.length} com regra · ${newMatches.length} novo(s)`
      );

      for (const item of newMatches) {
        try {
          await hydrateAttachments(item.email);
          const ok = await sendBoletoAlert(item);
          processed.add(item.email.id);
          if (!ok) {
            runErrors.push({
              source: 'whatsapp',
              message: `Falha ao enviar alerta: ${item.rule.accountName}`,
              detail: item.email.subject,
            });
          }
        } catch (err) {
          processed.add(item.email.id);
          runErrors.push({
            source: 'whatsapp',
            message: err.message || 'Falha no envio WhatsApp',
            detail: item.email.subject,
          });
        }
      }

      saveProcessed(processed);
      console.log('[pipeline] Verificacao concluida');

      const run = recordRun({
        trigger,
        startedAt,
        ruleMatches,
        newMatches,
        fetchedCount: fetched.length,
        errors: runErrors,
        status: runErrors.length ? 'partial' : 'ok',
      });

      return {
        fetched: fetched.length,
        scanned: ruleMatches.length,
        matched: newMatches.length,
        runId: run.id,
        status: run.status,
      };
    } catch (err) {
      recordRun({
        trigger,
        startedAt,
        ruleMatches,
        newMatches,
        fetchedCount: fetched.length,
        errors: [
          ...runErrors,
          { source: 'pipeline', message: err.message || String(err) },
        ],
        status: 'error',
      });
      throw err;
    }
  });

  try {
    return await running;
  } finally {
    running = null;
  }
}

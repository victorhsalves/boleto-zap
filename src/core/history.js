import fs from 'fs';
import path from 'path';
import { config } from '../config.js';

const RUNS_PATH = path.resolve(config.rootDir, 'credentials', 'runs.json');
const ERRORS_PATH = path.resolve(config.rootDir, 'credentials', 'errors.json');
const MAX_RUNS = 50;
const MAX_ERRORS = 100;

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

function summarizeEmail(email, matchInfo, { alreadyProcessed = false } = {}) {
  const processed = Boolean(alreadyProcessed);
  return {
    id: email.id,
    source: email.source || '',
    subject: email.subject || '(sem assunto)',
    from: email.from || '',
    to: email.to || '',
    date: email.date || '',
    matched: true,
    alreadyProcessed: processed,
    processed,
    accountName: matchInfo?.rule?.accountName || null,
    attachments: (email.attachments || []).map((a) => a.filename || path.basename(a.path || '')),
  };
}

export function listRuns(limit = 30) {
  const data = readJson(RUNS_PATH, { runs: [] });
  return (data.runs || []).slice(0, limit);
}

export function getRun(id) {
  return listRuns(MAX_RUNS).find((run) => run.id === id) || null;
}

export function listErrors(limit = 50) {
  const data = readJson(ERRORS_PATH, { errors: [] });
  return (data.errors || []).slice(0, limit);
}

export function recordError({ source = 'system', message, detail = null }) {
  const data = readJson(ERRORS_PATH, { errors: [] });
  const entry = {
    id: `err_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
    source,
    message: String(message || 'Erro desconhecido'),
    detail: detail ? String(detail).slice(0, 2000) : null,
  };
  data.errors = [entry, ...(data.errors || [])].slice(0, MAX_ERRORS);
  writeJson(ERRORS_PATH, data);
  return entry;
}

/**
 * Persiste o resultado de uma execucao.
 * `ruleMatches` = todos que casaram com regra (listados no painel).
 * `newMatches` = subset ainda nao processado (enviados nesta rodada).
 */
export function recordRun({
  trigger = 'manual',
  startedAt,
  finishedAt = new Date().toISOString(),
  ruleMatches = [],
  newMatches = [],
  fetchedCount = 0,
  errors = [],
  status = 'ok',
}) {
  const newIds = new Set(newMatches.map((item) => item.email.id));
  const run = {
    id: `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    trigger,
    startedAt: startedAt || finishedAt,
    finishedAt,
    status,
    fetched: fetchedCount,
    scanned: ruleMatches.length,
    matched: newMatches.length,
    errorCount: errors.length,
    emails: ruleMatches.map((item) =>
      summarizeEmail(item.email, item, { alreadyProcessed: !newIds.has(item.email.id) })
    ),
    errors,
  };

  const data = readJson(RUNS_PATH, { runs: [] });
  data.runs = [run, ...(data.runs || [])].slice(0, MAX_RUNS);
  writeJson(RUNS_PATH, data);

  for (const err of errors) {
    recordError({
      source: err.source || 'pipeline',
      message: err.message,
      detail: err.detail || null,
    });
  }

  return run;
}

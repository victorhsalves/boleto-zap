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

function summarizeEmail(email, matchInfo = null) {
  return {
    id: email.id,
    source: email.source || '',
    subject: email.subject || '(sem assunto)',
    from: email.from || '',
    to: email.to || '',
    date: email.date || '',
    matched: Boolean(matchInfo),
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
 * Persiste o resultado de uma execucao (sucesso ou falha parcial).
 */
export function recordRun({
  trigger = 'manual',
  startedAt,
  finishedAt = new Date().toISOString(),
  emails = [],
  matches = [],
  errors = [],
  status = 'ok',
}) {
  const matchById = new Map(matches.map((item) => [item.email.id, item]));
  const run = {
    id: `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    trigger,
    startedAt: startedAt || finishedAt,
    finishedAt,
    status,
    scanned: emails.length,
    matched: matches.length,
    errorCount: errors.length,
    emails: emails.map((email) => summarizeEmail(email, matchById.get(email.id) || null)),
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

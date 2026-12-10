import { ensureDirs, config } from './config.js';
import { runDailyCheck } from './core/pipeline.js';
import { startWebServer } from './web/server.js';
import { recordError } from './core/history.js';

/**
 * Perfil homelab:
 * - default / --once: uma coleta e encerra (cron do sistema)
 * - --web: painel HTTP persistente (systemd)
 *
 * Exemplo crontab:
 *   0 8 * * * cd /root/apps/boleto-zap && /usr/local/bin/node src/index.js --once >> /var/log/boletozap.log 2>&1
 */
async function main() {
  ensureDirs();
  const webOnly = process.argv.includes('--web');
  const once = process.argv.includes('--once') || !webOnly;

  if (webOnly) {
    startWebServer(config.web.port);
    console.log('[boletozap] Painel web ativo');
    return;
  }

  console.log('[boletozap] Execucao unica');
  await runDailyCheck({ trigger: once ? 'cron' : 'manual' });
  process.exit(0);
}

main().catch((err) => {
  console.error('[boletozap] Erro fatal:', err);
  try {
    recordError({ source: 'fatal', message: err.message || String(err) });
  } catch {
    // ignore
  }
  process.exit(1);
});

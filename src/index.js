import { ensureDirs } from './config.js';
import { runDailyCheck } from './core/pipeline.js';

/**
 * Perfil homelab: uma execucao e encerra.
 * Agende no cron do sistema, ex.:
 *   0 8 * * * cd /opt/boleto-zap && /usr/bin/node src/index.js >> /var/log/boletozap.log 2>&1
 */
async function main() {
  ensureDirs();
  console.log('[boletozap] Execucao unica');
  await runDailyCheck();
  process.exit(0);
}

main().catch((err) => {
  console.error('[boletozap] Erro fatal:', err);
  process.exit(1);
});

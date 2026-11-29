import { ensureDirs } from './config.js';
import { runDailyCheck } from './core/pipeline.js';
import { startScheduler } from './scheduler/cron.js';

async function main() {
  ensureDirs();
  const once = process.argv.includes('--once');

  if (once) {
    console.log('[boletozap] Execucao unica (--once)');
    await runDailyCheck();
    process.exit(0);
    return;
  }

  console.log('[boletozap] Iniciando agendador diario');
  // Rodada imediata ao subir, depois o cron diario
  await runDailyCheck();
  startScheduler(runDailyCheck);
  console.log('[boletozap] Processo ativo. Ctrl+C para encerrar.');
}

main().catch((err) => {
  console.error('[boletozap] Erro fatal:', err);
  process.exit(1);
});

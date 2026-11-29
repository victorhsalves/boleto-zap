import cron from 'node-cron';
import { config } from '../config.js';

/**
 * Agenda a verificacao diaria. Retorna o task do node-cron.
 */
export function startScheduler(runCheck) {
  if (!cron.validate(config.cron.schedule)) {
    throw new Error(`CRON_SCHEDULE invalido: ${config.cron.schedule}`);
  }

  console.log(
    `[scheduler] Agendado: "${config.cron.schedule}" (${config.cron.timezone})`
  );

  const task = cron.schedule(
    config.cron.schedule,
    async () => {
      console.log(`[scheduler] Disparo em ${new Date().toISOString()}`);
      try {
        await runCheck();
      } catch (err) {
        console.error('[scheduler] Erro na verificacao:', err);
      }
    },
    {
      scheduled: true,
      timezone: config.cron.timezone,
    }
  );

  return task;
}

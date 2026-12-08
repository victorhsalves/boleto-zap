import makeWASocket, {
  DisconnectReason,
  delay,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import fs from 'fs';
import path from 'path';
import { config } from '../config.js';

let sockPromise = null;

/** Logger minimo aceito pelo Baileys (evita dependencia pino). */
const silentLogger = {
  level: 'silent',
  child() {
    return this;
  },
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
};

function jidFromNumber(number) {
  const digits = String(number || '').replace(/\D/g, '');
  if (!digits) throw new Error('WHATSAPP_NUMBER nao configurado no .env');
  return `${digits}@s.whatsapp.net`;
}

async function printQr(qr) {
  try {
    const qrcode = await import('qrcode-terminal');
    const mod = qrcode.default || qrcode;
    console.log('\n[whatsapp] Escaneie o QR Code abaixo com o WhatsApp do numero destino:\n');
    mod.generate(qr, { small: true });
  } catch {
    console.log(
      '\n[whatsapp] qrcode-terminal ausente. Instale para parear nesta maquina:\n' +
        '  npm i qrcode-terminal\n' +
        'Ou pareie em outro host e copie a pasta auth_info_baileys.\n'
    );
  }
}

/**
 * Abre (ou reutiliza) a sessao Baileys. Na primeira vez, exibe QR no terminal.
 */
export async function getWhatsAppSocket() {
  if (sockPromise) return sockPromise;

  sockPromise = (async () => {
    fs.mkdirSync(config.whatsapp.sessionPath, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(config.whatsapp.sessionPath);

    const sock = makeWASocket({
      auth: state,
      logger: silentLogger,
      printQRInTerminal: false,
    });

    sock.ev.on('creds.update', saveCreds);

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Timeout aguardando conexao WhatsApp (QR / sessao)'));
      }, 120000);

      sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          printQr(qr).catch(() => {});
        }

        if (connection === 'open') {
          clearTimeout(timeout);
          console.log('[whatsapp] Conectado');
          resolve();
        }

        if (connection === 'close') {
          const code = lastDisconnect?.error?.output?.statusCode;
          const shouldReconnect = code !== DisconnectReason.loggedOut;
          console.warn(`[whatsapp] Conexao fechada (code=${code}). reconnect=${shouldReconnect}`);
          sockPromise = null;
          if (shouldReconnect) {
            // proxima chamada recria
          } else {
            clearTimeout(timeout);
            reject(new Error('Sessao WhatsApp encerrada (logged out). Delete auth_info_baileys e pareie novamente.'));
          }
        }
      });
    });

    return sock;
  })();

  return sockPromise;
}

async function sendViaCallMeBot(text) {
  if (!config.callMeBot.enabled) return false;
  if (!config.callMeBot.apiKey || !config.callMeBot.phone) {
    console.warn('[callmebot] Habilitado, mas API key ou telefone ausentes');
    return false;
  }

  const url = new URL('https://api.callmebot.com/whatsapp.php');
  url.searchParams.set('phone', config.callMeBot.phone);
  url.searchParams.set('text', text);
  url.searchParams.set('apikey', config.callMeBot.apiKey);

  const res = await fetch(url);
  if (!res.ok) {
    console.warn(`[callmebot] Falha HTTP ${res.status}`);
    return false;
  }
  console.log('[callmebot] Mensagem de texto enviada (fallback)');
  return true;
}

/**
 * Envia texto e, se houver, anexos do boleto para o WhatsApp do usuario.
 */
export async function sendBoletoAlert({ rule, email }) {
  const account = rule.accountName || rule.id || 'Conta';
  const payment = rule.paymentInfo || 'Verificar dados de pagamento no e-mail/anexo.';
  const text = [
    `*BoletoZap* — ${account}`,
    '',
    `Origem: ${email.source}`,
    `Assunto: ${email.subject || '(sem assunto)'}`,
    `De: ${email.from || '-'}`,
    '',
    payment,
  ].join('\n');

  try {
    const sock = await getWhatsAppSocket();
    const jid = jidFromNumber(config.whatsapp.number);

    await sock.sendMessage(jid, { text });
    await delay(500);

    for (const att of email.attachments || []) {
      if (!att.path || !fs.existsSync(att.path)) continue;
      const buffer = fs.readFileSync(att.path);
      const isPdf = (att.contentType || '').includes('pdf') || att.filename?.toLowerCase().endsWith('.pdf');

      await sock.sendMessage(jid, {
        document: buffer,
        mimetype: att.contentType || (isPdf ? 'application/pdf' : 'application/octet-stream'),
        fileName: att.filename || path.basename(att.path),
        caption: `Anexo — ${account}`,
      });
      await delay(800);
    }

    console.log(`[whatsapp] Alerta enviado para ${config.whatsapp.number} (${account})`);
    return true;
  } catch (err) {
    console.error('[whatsapp] Falha no envio Baileys:', err.message);
    await sendViaCallMeBot(text);
    return false;
  }
}

// Pareamento manual: node src/whatsapp/sender.js --pair
const isPair = process.argv.includes('--pair');
if (isPair) {
  getWhatsAppSocket()
    .then(() => {
      console.log('[whatsapp] Sessao pronta. Pode encerrar com Ctrl+C.');
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

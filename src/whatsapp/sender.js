import makeWASocket, {
  DisconnectReason,
  delay,
  fetchLatestBaileysVersion,
  jidDecode,
  jidNormalizedUser,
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

function sessionPhoneDigits(sock) {
  const meId = sock?.user?.id;
  if (!meId) return '';
  return jidDecode(jidNormalizedUser(meId))?.user || '';
}

/**
 * Destino do alerta. No self-send, prefere LID da sessao
 * (PN @s.whatsapp.net costuma responder bad-request nesta conta).
 */
async function resolveDestinationJid(sock) {
  const configured = String(config.whatsapp.number || '').replace(/\D/g, '');
  const mePn = sock?.user?.id ? jidNormalizedUser(sock.user.id) : '';
  const meLid = sock?.user?.lid ? jidNormalizedUser(sock.user.lid) : '';
  const meDigits = sessionPhoneDigits(sock);

  if (meDigits || meLid || mePn) {
    const sameAsSession =
      !configured ||
      !meDigits ||
      configured === meDigits ||
      meDigits.endsWith(configured) ||
      configured.endsWith(meDigits);

    if (meDigits && !sameAsSession) {
      console.warn(
        `[whatsapp] WHATSAPP_NUMBER (${configured}) difere da sessao pareada (${meDigits}). Usando a sessao.`
      );
    }

    // Self-send: LID primeiro; PN so como reserva
    if (meLid) {
      console.log(`[whatsapp] Destino self-send: ${meLid}${mePn ? ` (pn=${mePn})` : ''}`);
      return meLid;
    }
    if (mePn) {
      console.log(`[whatsapp] Destino self-send: ${mePn} (sem lid na sessao)`);
      return mePn;
    }
  }

  const jid = jidFromNumber(configured);
  try {
    const checked = await sock.onWhatsApp(configured);
    if (checked?.[0]?.exists && checked[0].jid) {
      return jidNormalizedUser(checked[0].jid);
    }
  } catch (err) {
    console.warn('[whatsapp] onWhatsApp falhou, usando JID montado:', err.message);
  }
  return jid;
}

function formatSendError(err) {
  const bits = [err?.message || String(err)];
  if (err?.output?.statusCode) bits.push(`status=${err.output.statusCode}`);
  if (err?.data) bits.push(`data=${JSON.stringify(err.data)}`);
  return bits.join(' | ');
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
 * Busca a versao atual do WhatsApp Web — versao antiga causa 405 sem QR.
 */
export async function getWhatsAppSocket() {
  if (sockPromise) return sockPromise;

  sockPromise = connectWhatsApp().catch((err) => {
    sockPromise = null;
    throw err;
  });

  return sockPromise;
}

async function connectWhatsApp() {
  fs.mkdirSync(config.whatsapp.sessionPath, { recursive: true });

  const { version, isLatest } = await fetchLatestBaileysVersion();
  console.log(
    `[whatsapp] Usando WA Web ${version.join('.')}${isLatest ? ' (latest)' : ''}`
  );

  return new Promise((resolve, reject) => {
    let settled = false;
    let attempts = 0;
    const maxAttempts = 5;

    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      sockPromise = null;
      reject(new Error('Timeout aguardando conexao WhatsApp (QR / sessao)'));
    }, 180000);

    const start = async () => {
      attempts += 1;
      try {
        const { state, saveCreds } = await useMultiFileAuthState(config.whatsapp.sessionPath);
        const sock = makeWASocket({
          auth: state,
          version,
          logger: silentLogger,
          printQRInTerminal: false,
        });

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', (update) => {
          const { connection, lastDisconnect, qr } = update;

          if (qr) {
            printQr(qr).catch(() => {});
          }

          if (connection === 'open') {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            console.log('[whatsapp] Conectado');
            resolve(sock);
            return;
          }

          if (connection !== 'close') return;

          const code = lastDisconnect?.error?.output?.statusCode;
          const detail = lastDisconnect?.error?.message || '';
          const loggedOut = code === DisconnectReason.loggedOut;
          console.warn(
            `[whatsapp] Conexao fechada (code=${code}). reconnect=${!loggedOut}${detail ? ` detail=${detail}` : ''}`
          );

          if (loggedOut) {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            sockPromise = null;
            reject(
              new Error(
                'Sessao WhatsApp encerrada (logged out). Delete auth_info_baileys e pareie novamente.'
              )
            );
            return;
          }

          if (settled) {
            sockPromise = null;
            return;
          }

          if (attempts >= maxAttempts) {
            settled = true;
            clearTimeout(timeout);
            sockPromise = null;
            reject(
              new Error(
                `Falha ao conectar WhatsApp apos ${maxAttempts} tentativas (ultimo code=${code}). ` +
                  'Se for 405, atualize o Baileys ou confira a rede. Preferivel parear no PC e copiar auth_info_baileys.'
              )
            );
            return;
          }

          console.log(`[whatsapp] Reconectando (${attempts}/${maxAttempts})...`);
          setTimeout(() => {
            start().catch((err) => {
              if (settled) return;
              settled = true;
              clearTimeout(timeout);
              sockPromise = null;
              reject(err);
            });
          }, 1500);
        });
      } catch (err) {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        sockPromise = null;
        reject(err);
      }
    };

    start().catch((err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      sockPromise = null;
      reject(err);
    });
  });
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
    // Pequena espera pos-open evita bad-request logo apos o handshake
    await delay(1500);
    let jid = await resolveDestinationJid(sock);

    try {
      await sock.sendMessage(jid, { text });
    } catch (err) {
      // Fallback: se LID falhar, tenta PN da sessao
      const mePn = sock?.user?.id ? jidNormalizedUser(sock.user.id) : '';
      if (mePn && mePn !== jid) {
        console.warn(`[whatsapp] Envio LID falhou (${formatSendError(err)}); tentando PN ${mePn}`);
        await sock.sendMessage(mePn, { text });
        jid = mePn;
      } else {
        throw err;
      }
    }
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

    console.log(`[whatsapp] Alerta enviado para ${jid} (${account})`);
    return true;
  } catch (err) {
    console.error('[whatsapp] Falha no envio Baileys:', formatSendError(err));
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

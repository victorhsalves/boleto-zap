const loginView = document.getElementById('login-view');
const appView = document.getElementById('app-view');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const runsList = document.getElementById('runs-list');
const runsEmpty = document.getElementById('runs-empty');
const errorsList = document.getElementById('errors-list');
const errorsEmpty = document.getElementById('errors-empty');
const btnRun = document.getElementById('btn-run');
const btnLogout = document.getElementById('btn-logout');
const hello = document.getElementById('hello');
const toast = document.getElementById('toast');
const modal = document.getElementById('run-modal');
const modalTitle = document.getElementById('modal-title');
const modalMeta = document.getElementById('modal-meta');
const modalEmails = document.getElementById('modal-emails');
const passwordForm = document.getElementById('password-form');
const settingsUser = document.getElementById('settings-user');
const settingsMsg = document.getElementById('settings-msg');

let toastTimer = null;
let pollTimer = null;

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const err = new Error((data && data.error) || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), 3200);
}

function fmtDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function triggerLabel(trigger) {
  if (trigger === 'cron') return 'Agendada';
  if (trigger === 'startup') return 'Ao iniciar';
  return 'Manual';
}

function statusBadge(status) {
  const map = {
    ok: ['ok', 'OK'],
    partial: ['partial', 'Parcial'],
    error: ['error', 'Erro'],
  };
  const [cls, label] = map[status] || ['partial', status || '-'];
  return `<span class="badge ${cls}">${label}</span>`;
}

function setAuthed(username) {
  loginView.classList.add('hidden');
  appView.classList.remove('hidden');
  hello.textContent = username ? `Conectado como ${username}` : '';
  refreshAll();
  clearInterval(pollTimer);
  pollTimer = setInterval(refreshAll, 20000);
}

function setLoggedOut() {
  appView.classList.add('hidden');
  loginView.classList.remove('hidden');
  clearInterval(pollTimer);
}

function switchTab(name) {
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === name);
  });
  document.querySelectorAll('.panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${name}`);
  });
}

function renderRuns(runs) {
  runsList.innerHTML = '';
  runsEmpty.classList.toggle('hidden', runs.length > 0);

  for (const run of runs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'row';
    btn.innerHTML = `
      <div class="row-title">
        <span>${fmtDate(run.finishedAt || run.startedAt)}</span>
        ${statusBadge(run.status)}
      </div>
      <div class="row-meta">
        <span>${triggerLabel(run.trigger)}</span>
        <span>${run.scanned || 0} com regra</span>
        <span class="badge new">${run.matched || 0} novo(s)</span>
        <span class="badge processed">${Math.max((run.scanned || 0) - (run.matched || 0), 0)} processado(s)</span>
      </div>
    `;
    btn.addEventListener('click', () => openRun(run.id));
    runsList.appendChild(btn);
  }
}

function renderErrors(errors) {
  errorsList.innerHTML = '';
  errorsEmpty.classList.toggle('hidden', errors.length > 0);

  for (const err of errors) {
    const row = document.createElement('div');
    row.className = 'row';
    row.style.cursor = 'default';
    row.innerHTML = `
      <div class="row-title">
        <span>${fmtDate(err.at)}</span>
        <span class="badge error">${escapeHtml(err.source || 'sistema')}</span>
      </div>
      <div class="row-meta">
        <span>${escapeHtml(err.message || '')}</span>
      </div>
      ${err.detail ? `<div class="row-meta"><span>${escapeHtml(err.detail)}</span></div>` : ''}
    `;
    errorsList.appendChild(row);
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

async function openRun(id) {
  const { run } = await api(`/api/runs/${encodeURIComponent(id)}`);
  modalTitle.textContent = fmtDate(run.finishedAt || run.startedAt);
  modalMeta.textContent = `${triggerLabel(run.trigger)} · ${run.scanned || 0} com regra · ${run.matched || 0} novo(s)`;

  const emails = run.emails || [];
  if (!emails.length) {
    modalEmails.innerHTML = '<p class="empty">Nenhum e-mail com regra nesta execucao.</p>';
  } else {
    modalEmails.innerHTML = emails.map((email) => {
      const processed = Boolean(email.alreadyProcessed || email.processed);
      return `
      <article class="email-card ${processed ? 'is-processed' : 'is-new'}">
        <div class="row-title">
          <strong>${escapeHtml(email.subject)}</strong>
          <span class="email-flag ${processed ? 'processed' : 'new'}">
            ${processed ? 'Processado' : 'Nao processado'}
          </span>
        </div>
        <p>De: ${escapeHtml(email.from || '-')}</p>
        <p>Para: ${escapeHtml(email.to || '-')}</p>
        <p>Data: ${escapeHtml(email.date || '-')}</p>
        <p>
          <span class="badge ${processed ? 'processed' : 'new'}">
            ${processed ? 'Ja processado' : 'Novo nesta execucao'}
          </span>
          ${email.accountName ? `<span class="badge ok">${escapeHtml(email.accountName)}</span>` : ''}
          ${email.attachments?.length ? `<span class="badge">${email.attachments.length} anexo(s)</span>` : ''}
        </p>
      </article>
    `;
    }).join('');
  }

  if (typeof modal.showModal === 'function') modal.showModal();
}

async function refreshAll() {
  try {
    const [runsData, errorsData, settings, status] = await Promise.all([
      api('/api/runs'),
      api('/api/errors'),
      api('/api/settings'),
      api('/api/status'),
    ]);
    renderRuns(runsData.runs || []);
    renderErrors(errorsData.errors || []);
    settingsUser.textContent = settings.username || '-';
    btnRun.disabled = Boolean(status.running);
    btnRun.textContent = status.running ? 'Coletando...' : 'Coletar agora';
  } catch (err) {
    if (err.status === 401) setLoggedOut();
  }
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  loginError.hidden = true;
  try {
    const data = await api('/api/login', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('login-user').value.trim(),
        password: document.getElementById('login-pass').value,
      }),
    });
    setAuthed(data.username);
  } catch (err) {
    loginError.textContent = err.message || 'Falha no login';
    loginError.hidden = false;
  }
});

btnLogout.addEventListener('click', async () => {
  try {
    await api('/api/logout', { method: 'POST', body: '{}' });
  } catch {
    // ignore
  }
  setLoggedOut();
});

btnRun.addEventListener('click', async () => {
  btnRun.disabled = true;
  btnRun.textContent = 'Coletando...';
  try {
    const data = await api('/api/run', { method: 'POST', body: '{}' });
    showToast(
      `Coleta concluida · ${data.result?.scanned || 0} com regra · ${data.result?.matched || 0} novo(s)`
    );
    await refreshAll();
  } catch (err) {
    showToast(err.message || 'Falha na coleta');
    btnRun.disabled = false;
    btnRun.textContent = 'Coletar agora';
  }
});

document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

passwordForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  settingsMsg.hidden = true;
  const currentPassword = document.getElementById('pass-current').value;
  const newPassword = document.getElementById('pass-new').value;
  const confirm = document.getElementById('pass-confirm').value;

  if (newPassword !== confirm) {
    settingsMsg.textContent = 'A confirmacao nao confere com a nova senha';
    settingsMsg.hidden = false;
    return;
  }

  try {
    await api('/api/settings/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    passwordForm.reset();
    settingsMsg.style.color = 'var(--ok)';
    settingsMsg.textContent = 'Senha atualizada';
    settingsMsg.hidden = false;
    showToast('Senha atualizada');
  } catch (err) {
    settingsMsg.style.color = 'var(--danger)';
    settingsMsg.textContent = err.message || 'Nao foi possivel salvar';
    settingsMsg.hidden = false;
  }
});

async function boot() {
  try {
    const me = await api('/api/me');
    if (me.authenticated) setAuthed(me.username);
    else setLoggedOut();
  } catch {
    setLoggedOut();
  }
}

boot();

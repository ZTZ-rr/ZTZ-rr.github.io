'use strict';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n)) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = n;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
  return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function toast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  $('#toasts').appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity .25s';
    setTimeout(() => el.remove(), 300);
  }, 5000);
}

async function api(method, url, body) {
  const options = { method, headers: {} };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const res = await fetch(url, options);
  let data = {};
  try { data = await res.json(); } catch { /* no body */ }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

const state = {
  version: '',
  games: [],
  profiles: [],
  selectedId: null,
  detail: null,
  tab: 'overview',
  logs: [],
  lastSeq: 0,
  instanceId: null,
  eventSource: null,
  eventGeneration: 0,
  cvarsByGame: new Map(),
  players: null,
  bans: null,
  admins: null,
  addons: null,
  maps: null,
  fileDir: null,
  fileEntry: null,
};

const gameById = (id) => state.games.find((g) => g.id === id) || null;
const selectedProfile = () => state.profiles.find((p) => p.id === state.selectedId) || null;

/* ------------------------------------------------------------------ */
/* Modal                                                               */
/* ------------------------------------------------------------------ */

function openModal({ title, body = '', actions = [], wide = false, onClose = null }) {
  const root = $('#modal-root');
  root.classList.remove('hidden');
  root.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
        <div class="modal-head">
          <h3>${escapeHtml(title)}</h3>
          <button class="modal-close" type="button" aria-label="Close">&times;</button>
        </div>
        <div class="modal-body">${body}</div>
        <div class="modal-actions"></div>
      </div>
    </div>`;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    root.classList.add('hidden');
    root.innerHTML = '';
    if (onClose) onClose();
  };
  $('.modal-close', root).addEventListener('click', close);
  $('.modal-backdrop', root).addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-backdrop')) close();
  });
  const actionsEl = $('.modal-actions', root);
  for (const action of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn ${action.cls || ''}`;
    btn.textContent = action.label;
    btn.addEventListener('click', () => (action.onClick ? action.onClick(close, btn) : close()));
    actionsEl.appendChild(btn);
  }
  if (!actions.length) actionsEl.remove();
  return { close, root, body: $('.modal-body', root), isClosed: () => closed };
}

function confirmDialog(title, messageHtml, confirmLabel = 'Confirm', danger = true) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const modal = openModal({
      title,
      body: `<p class="note" style="font-size:13px;line-height:1.6">${messageHtml}</p>`,
      actions: [
        { label: 'Cancel', onClick: () => { finish(false); modal.close(); } },
        { label: confirmLabel, cls: danger ? 'danger' : 'primary', onClick: () => { finish(true); modal.close(); } },
      ],
      onClose: () => finish(false),
    });
  });
}

/* ------------------------------------------------------------------ */
/* Initial load                                                        */
/* ------------------------------------------------------------------ */

async function init() {
  bindGlobalEvents();
  try {
    await refreshState();
  } catch (err) {
    $('#top-status').textContent = 'Launcher offline';
    toast(err.message, 'error');
    return;
  }
  const last = localStorage.getItem('csl.lastProfile');
  const initial = state.profiles.find((p) => p.id === last) || state.profiles[0];
  if (initial) await selectProfile(initial.id);
  else showEmpty();
}

async function refreshState() {
  const data = await api('GET', '/api/state');
  state.version = data.version;
  state.games = data.games;
  state.profiles = data.profiles;
  $('#app-version').textContent = `v${data.version}`;
  $('#top-status').textContent = `${data.games.length} games supported`;
  renderProfileList();
}

function renderProfileList() {
  $('#profile-count').textContent = state.profiles.length;
  const list = $('#profile-list');
  if (!state.profiles.length) {
    list.innerHTML = '<div class="empty-inline">No servers yet</div>';
    return;
  }
  list.innerHTML = state.profiles.map((profile) => {
    const game = gameById(profile.gameId);
    const status = profile.status?.status || 'stopped';
    const dotClass = status === 'running' ? 'running' : status === 'starting' ? 'starting' : '';
    return `
      <button class="profile-item ${profile.id === state.selectedId ? 'active' : ''}" data-profile="${escapeHtml(profile.id)}" type="button">
        <span class="dot ${dotClass}"></span>
        <span class="names">
          <span class="p-name">${escapeHtml(profile.name)}</span>
          <span class="p-game">${escapeHtml(game?.shortName || profile.gameId)}${profile.installed ? '' : ' · not installed'}</span>
        </span>
      </button>`;
  }).join('');
}

function showEmpty() {
  $('#empty-state').classList.remove('hidden');
  $('#profile-view').classList.add('hidden');
}

function showProfile() {
  $('#empty-state').classList.add('hidden');
  $('#profile-view').classList.remove('hidden');
}

/* ------------------------------------------------------------------ */
/* Selecting a profile                                                 */
/* ------------------------------------------------------------------ */

async function selectProfile(id) {
  state.eventGeneration++;
  if (state.eventSource) {
    state.eventSource.close();
    state.eventSource = null;
  }
  state.selectedId = id;
  localStorage.setItem('csl.lastProfile', id);
  state.logs = [];
  state.lastSeq = 0;
  state.instanceId = null;
  state.players = state.bans = state.admins = state.addons = state.maps = null;
  state.fileDir = null;
  state.fileEntry = null;
  state.tab = 'overview';
  renderProfileList();
  try {
    await refreshDetail();
  } catch (err) {
    toast(err.message, 'error');
    return;
  }
  showProfile();
  openEvents();
}

async function refreshDetail() {
  if (!state.selectedId) return;
  state.detail = await api('GET', `/api/profiles/${state.selectedId}`);
  renderHeader();
  await renderCurrentTab();
}

function renderHeader() {
  const detail = state.detail;
  if (!detail) return;
  const profile = detail.profile;
  $('#profile-name').textContent = profile.name;
  $('#profile-game').textContent = detail.game.shortName;
  $('#profile-install-state').textContent = detail.installed ? 'Files installed' : 'Not installed';
  $('#profile-port').textContent = `Port ${profile.settings.port}`;
  updateStatus(detail.status);
}

function updateStatus(status) {
  if (!status) return;
  if (status.instanceId) {
    if (state.instanceId && status.instanceId !== state.instanceId) {
      state.logs = [];
      state.lastSeq = 0;
      const box = $('#console-output');
      if (box) box.innerHTML = '';
    }
    state.instanceId = status.instanceId;
  }
  if (state.detail) state.detail.status = status;
  const profile = state.profiles.find((p) => p.id === state.selectedId);
  if (profile) profile.status = status;
  const pill = $('#server-status');
  if (pill) {
    const value = status.status || 'stopped';
    pill.className = `status-pill ${value}`;
    pill.textContent = value === 'running' ? 'Running' : value === 'starting' ? 'Starting' : 'Stopped';
  }
  const running = status.status === 'running';
  const starting = status.status === 'starting';
  const start = $('#btn-start');
  const stop = $('#btn-stop');
  const restart = $('#btn-restart');
  if (start) start.classList.toggle('hidden', running || starting);
  if (stop) stop.classList.toggle('hidden', !running && !starting);
  if (restart) restart.classList.toggle('hidden', !running);
  renderProfileList();
}

/* ------------------------------------------------------------------ */
/* Live events                                                         */
/* ------------------------------------------------------------------ */

function openEvents() {
  if (!state.selectedId) return;
  const generation = ++state.eventGeneration;
  if (state.eventSource) state.eventSource.close();
  const source = new EventSource(`/api/profiles/${state.selectedId}/events?since=${state.lastSeq}`);
  source.addEventListener('log', (event) => {
    try { appendLog(JSON.parse(event.data)); } catch { /* ignore */ }
  });
  source.addEventListener('status', (event) => {
    try { updateStatus(JSON.parse(event.data)); } catch { /* ignore */ }
  });
  source.onerror = () => {
    source.close();
    if (generation !== state.eventGeneration) return;
    setTimeout(() => {
      if (generation === state.eventGeneration) openEvents();
    }, 3000);
  };
  state.eventSource = source;
}

function appendLog(entry) {
  if (!entry || typeof entry.seq !== 'number') return;
  if (entry.instanceId) {
    if (state.instanceId && entry.instanceId !== state.instanceId) {
      state.logs = [];
      state.lastSeq = 0;
      const box = $('#console-output');
      if (box) box.innerHTML = '';
    }
    state.instanceId = entry.instanceId;
  }
  if (entry.seq <= state.lastSeq) return;
  state.lastSeq = entry.seq;
  state.logs.push(entry);
  if (state.logs.length > 2500) state.logs.splice(0, state.logs.length - 2500);
  if (state.tab === 'console') appendConsoleLine(entry);
}

/* ------------------------------------------------------------------ */
/* Tabs                                                                */
/* ------------------------------------------------------------------ */

async function renderCurrentTab() {
  $$('#tabs button').forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === state.tab));
  $$('.tab-panel').forEach((panel) => panel.classList.add('hidden'));
  const panel = $(`#tab-${state.tab}`);
  if (!panel) return;
  panel.classList.remove('hidden');
  switch (state.tab) {
    case 'overview': return renderOverview();
    case 'settings': return renderSettings();
    case 'console': return renderConsole();
    case 'admin': return renderAdmin();
    case 'mods': return renderMods();
    case 'files': return renderFiles();
    default: return undefined;
  }
}

function switchTab(tab) {
  if (state.tab === tab) return;
  state.tab = tab;
  renderCurrentTab();
}

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

async function renderOverview() {
  const detail = state.detail;
  if (!detail) return;
  const profile = detail.profile;
  const s = profile.settings;
  const game = detail.game;
  const panel = $('#tab-overview');
  let connect = null;
  try { connect = await api('GET', `/api/profiles/${profile.id}/connect`); } catch { /* optional */ }

  const visibility = s.svLan ? 'LAN / private' : 'Public internet';
  const tips = [];
  if (s.svLan) {
    tips.push('LAN mode is on: the server is not listed publicly, but friends on your network can join. For internet play, turn it off in Settings.');
  } else {
    if (!s.gslToken) tips.push(game.id === 'cs2'
      ? 'CS2 public servers need a free Steam Game Server Login Token (GSLT), otherwise players cannot find or join it. Add one in Settings.'
      : 'For a public server, a Steam Game Server Login Token (GSLT) is recommended and may be required by Valve for listing.');
    tips.push('Open the game port in your router and firewall. The launcher shows the exact ports below.');
  }
  if (!s.rconPassword) tips.push('Set an RCON password in Settings to use the Admin tab, players management and quick actions.');

  panel.innerHTML = `
    <div class="card-grid">
      <div class="card">
        <h3>Server files <span class="hint">${escapeHtml(game.engine)}</span></h3>
        ${detail.installed ? `
          <p class="small" style="margin-bottom:10px">Installed in <span class="mono">${escapeHtml(detail.paths.installDir)}</span></p>
          <div class="btn-row">
            <button class="btn" data-action="update" type="button">Update files</button>
            <button class="btn subtle" data-action="open-install" type="button">Open folder</button>
          </div>` : `
          <p class="note" style="margin-bottom:12px">The dedicated server is free. The first install downloads several GB with SteamCMD, so give it some time.</p>
          <button class="btn primary" data-action="install" type="button">Install server files</button>`}
        <p class="note" style="margin-top:12px">SteamCMD app id: <span class="mono">${escapeHtml(s.customAppId || game.appId || 'not set')}</span></p>
      </div>

      <div class="card">
        <h3>Server summary</h3>
        <dl class="kv">
          <dt>Name</dt><dd>${escapeHtml(s.hostname)}</dd>
          <dt>Map</dt><dd class="mono">${escapeHtml(s.map)}</dd>
          <dt>Slots</dt><dd>${escapeHtml(s.maxPlayers)}</dd>
          <dt>Visibility</dt><dd>${escapeHtml(visibility)}${s.serverPassword ? ' · password protected' : ''}</dd>
          <dt>RCON</dt><dd>${s.rconPassword ? 'Password set' : 'Not configured'}</dd>
          <dt>GSLT</dt><dd>${s.gslToken ? 'Token set' : 'None'}</dd>
          <dt>Tickrate</dt><dd>${s.tickrate ? escapeHtml(s.tickrate) : 'Default'}</dd>
        </dl>
      </div>
    </div>

    ${tips.length ? `<div class="card"><h3>Getting players in</h3>${tips.map((tip) => `<div class="notice warn">${escapeHtml(tip)}</div>`).join('')}</div>` : ''}

    <div class="card">
      <h3>Connect</h3>
      ${connect ? `
        <dl class="kv">
          <dt>This PC</dt><dd class="mono">${escapeHtml(connect.local)}</dd>
          <dt>LAN address</dt><dd class="mono">${connect.lan ? escapeHtml(connect.lan) : 'No LAN address found'}</dd>
          <dt>Steam console</dt><dd class="mono">${escapeHtml(connect.steamConnect)}</dd>
        </dl>
        <div class="btn-row" style="margin-top:10px">
          <button class="btn small subtle" data-copy="${escapeHtml(connect.steamConnect)}" type="button">Copy connect command</button>
        </div>
        <div class="table-wrap" style="margin-top:14px">
          <table>
            <thead><tr><th>Port</th><th>Protocol</th><th>Purpose</th></tr></thead>
            <tbody>${connect.ports.map((p) => `<tr><td class="mono">${escapeHtml(p.port)}</td><td>${escapeHtml(p.protocol)}</td><td>${escapeHtml(p.purpose)}</td></tr>`).join('')}</tbody>
          </table>
        </div>
        <p class="note" style="margin-top:8px">Public hosting: forward the game port (UDP and TCP) on your router and allow it in your firewall. On Windows you can run this in an admin terminal:<br>
        <span class="mono">netsh advfirewall firewall add rule name="CS Server ${escapeHtml(s.port)}" dir=in action=allow protocol=UDP localport=${escapeHtml(s.port)}</span></p>
      ` : '<div class="empty-inline">Connect information unavailable.</div>'}
    </div>

    <div class="card">
      <h3>Quick actions <span class="hint">uses RCON</span></h3>
      ${s.rconPassword ? `
        <div class="form-row" style="margin-bottom:8px">
          <input id="quick-map" placeholder="Map name, e.g. de_dust2">
          <button class="btn" id="btn-quick-map" type="button">Change map</button>
        </div>
        <div class="form-row" style="margin-bottom:8px">
          <input id="quick-say" placeholder="Message to all players">
          <button class="btn" id="btn-quick-say" type="button">Say</button>
        </div>
        <div class="btn-row">
          <button class="btn small subtle" data-rcon="status" type="button">status</button>
          <button class="btn small subtle" data-rcon="stats" type="button">stats</button>
          <button class="btn small subtle" data-rcon="mp_restartgame 1" type="button">Restart round</button>
        </div>
        <pre class="output" id="quick-output" style="display:none"></pre>` : `
        <p class="note">Set an RCON password in Settings (and start the server) to unlock quick actions, player management and the admin console.</p>`}
    </div>

    <div class="card danger">
      <h3>Danger zone</h3>
      <p class="note" style="margin-bottom:10px">Deleting the profile does not delete the downloaded server files. You can remove them from the install folder yourself.</p>
      <button class="btn danger" data-action="delete" type="button">Delete this profile</button>
    </div>`;

  panel.querySelector('[data-action="install"]')?.addEventListener('click', () => startInstall('install'));
  panel.querySelector('[data-action="update"]')?.addEventListener('click', () => startInstall('update'));
  panel.querySelector('[data-action="open-install"]')?.addEventListener('click', () => openFolder(''));
  panel.querySelector('[data-action="delete"]')?.addEventListener('click', deleteProfile);
  panel.querySelectorAll('[data-copy]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(btn.dataset.copy);
      toast('Copied to clipboard', 'success');
    } catch {
      toast(btn.dataset.copy, 'info');
    }
  }));
  panel.querySelector('[data-rcon="status"]')?.addEventListener('click', (e) => quickRcon('status', e.target));
  panel.querySelector('[data-rcon="stats"]')?.addEventListener('click', (e) => quickRcon('stats', e.target));
  panel.querySelector('[data-rcon="mp_restartgame 1"]')?.addEventListener('click', (e) => quickRcon('mp_restartgame 1', e.target));
  $('#btn-quick-map')?.addEventListener('click', () => {
    const map = $('#quick-map').value.trim();
    if (!/^[A-Za-z0-9_-]+$/.test(map)) return toast('Enter a valid map name', 'error');
    quickRcon(`changelevel ${map}`);
  });
  $('#btn-quick-say')?.addEventListener('click', () => {
    const message = $('#quick-say').value.trim();
    if (!message) return;
    quickRcon(`say ${message.replace(/"/g, "'")}`);
    $('#quick-say').value = '';
  });
}

async function quickRcon(command, button) {
  if (button) button.disabled = true;
  try {
    const { output } = await api('POST', `/api/profiles/${state.selectedId}/rcon`, { command });
    const out = $('#quick-output');
    if (out) {
      out.style.display = 'block';
      out.textContent = `> ${command}\n${output || '(no output)'}`;
    }
    toast('Command sent', 'success');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (button) button.disabled = false;
  }
}

async function deleteProfile() {
  const profile = selectedProfile();
  if (!profile) return;
  const ok = await confirmDialog(
    'Delete server profile?',
    `Remove <strong>${escapeHtml(profile.name)}</strong> from the launcher? The downloaded server files stay on disk.`,
    'Delete profile'
  );
  if (!ok) return;
  try {
    await api('DELETE', `/api/profiles/${state.selectedId}`);
    state.selectedId = null;
    state.detail = null;
    await refreshState();
    const next = state.profiles[0];
    if (next) await selectProfile(next.id);
    else showEmpty();
    toast('Profile deleted', 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ------------------------------------------------------------------ */
/* Install / update jobs                                               */
/* ------------------------------------------------------------------ */

async function startInstall(mode) {
  try {
    const { jobId } = await api('POST', `/api/profiles/${state.selectedId}/${mode}`);
    watchJob(jobId, mode === 'install' ? 'Installing server files' : 'Updating server files');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function watchJob(jobId, title) {
  const modal = openModal({
    title,
    wide: true,
    body: `
      <div class="job-status"><span class="spinner"></span><span id="job-status-text">Starting SteamCMD...</span></div>
      <div class="job-log" id="job-log"></div>
      <p class="note" style="margin-top:10px">SteamCMD downloads the free dedicated server files. The first install can take a while - you can close this window, the job keeps running.</p>`,
    actions: [
      { label: 'Cancel job', cls: 'danger', onClick: async (close, btn) => {
        btn.disabled = true;
        try { await api('POST', `/api/jobs/${jobId}/cancel`); toast('Cancelling...', 'info'); } catch (err) { toast(err.message, 'error'); }
      } },
      { label: 'Close', onClick: (close) => close() },
    ],
  });

  let after = 0;
  const poll = async () => {
    try {
      const job = await api('GET', `/api/jobs/${jobId}?after=${after}`);
      after = job.next;
      const log = $('#job-log');
      if (log) {
        for (const line of job.lines) {
          const div = document.createElement('div');
          div.textContent = line;
          log.appendChild(div);
        }
        log.scrollTop = log.scrollHeight;
      }
      const statusText = $('#job-status-text');
      if (job.status === 'running') {
        if (statusText) statusText.textContent = 'Working... SteamCMD output is shown below.';
        setTimeout(poll, 900);
        return;
      }
      const spinner = $('.job-status .spinner');
      if (spinner) spinner.remove();
      if (statusText) {
        statusText.innerHTML = job.status === 'done'
          ? '<span class="chip">Finished</span> Server files are ready.'
          : `<span class="chip subtle" style="color:#ff8a87;border-color:#5a2a2a">Failed</span> ${escapeHtml(job.error || 'Unknown error')}`;
      }
      await refreshState().catch(() => {});
      if (state.selectedId) await refreshDetail().catch(() => {});
      toast(job.status === 'done' ? 'Server files ready' : `Install failed: ${job.error || 'see log'}`, job.status === 'done' ? 'success' : 'error');
    } catch (err) {
      const statusText = $('#job-status-text');
      if (statusText) statusText.textContent = `Lost track of the job: ${err.message}`;
    }
  };
  poll();
  return modal;
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

async function getCvarCatalog(gameId) {
  if (!state.cvarsByGame.has(gameId)) {
    const { cvars } = await api('GET', `/api/games/${encodeURIComponent(gameId)}/cvars`);
    state.cvarsByGame.set(gameId, cvars);
  }
  return state.cvarsByGame.get(gameId);
}

function cvarRow(cvar) {
  return `
    <div class="form-row cvar-row">
      <input class="cvar-key" value="${escapeHtml(cvar.key)}" placeholder="cvar name">
      <input class="cvar-value" value="${escapeHtml(cvar.value)}" placeholder="value">
      <button class="btn small subtle btn-remove-cvar" type="button" title="Remove">&times;</button>
    </div>`;
}

async function renderSettings() {
  const detail = state.detail;
  if (!detail) return;
  const profile = detail.profile;
  const s = profile.settings;
  const game = detail.game;
  const catalog = await getCvarCatalog(game.id);
  const panel = $('#tab-settings');
  if (!state.detail || state.detail.profile.id !== profile.id) return;

  panel.innerHTML = `
    <form id="settings-form">
      <div class="card">
        <h3>Server identity</h3>
        <div class="form-grid">
          <label class="field">Profile label
            <input type="text" name="profileName" value="${escapeHtml(profile.name)}" maxlength="64">
            <span class="sub">Only used inside the launcher.</span>
          </label>
          <label class="field">In-game server name
            <input type="text" name="hostname" value="${escapeHtml(s.hostname)}" maxlength="128">
          </label>
          <label class="field">Start map
            <input type="text" name="map" value="${escapeHtml(s.map)}" placeholder="${escapeHtml(game.defaultMap)}" pattern="[A-Za-z0-9_\\-]+">
          </label>
          <label class="field">Max players
            <input type="number" name="maxPlayers" value="${escapeHtml(s.maxPlayers)}" min="1" max="64">
          </label>
          <label class="field">Game port
            <input type="number" name="port" value="${escapeHtml(s.port)}" min="1" max="65535">
            <span class="sub">Default ${game.defaultPort}. Use another port to run multiple servers.</span>
          </label>
          <label class="field">Region
            <select name="region">
              ${[[-1, 'World'], [0, 'East Coast US'], [1, 'West Coast US'], [2, 'South America'], [3, 'Europe'], [4, 'Asia'], [5, 'Australia'], [6, 'Middle East'], [7, 'Africa']].map(([value, label]) => `<option value="${value}" ${Number(s.region) === value ? 'selected' : ''}>${label}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="form-grid" style="margin-top:12px">
          <label class="field">Tickrate
            <input type="number" name="tickrate" value="${escapeHtml(s.tickrate)}" min="0" max="128">
            <span class="sub">0 = game default. Ignored by GoldSrc and mostly by CS2.</span>
          </label>
          <label class="field">Workshop collection id
            <input type="text" name="workshopCollection" value="${escapeHtml(s.workshopCollection)}" placeholder="optional, e.g. 123456789">
            <span class="sub">Added as +host_workshop_collection for games that support it.</span>
          </label>
        </div>
      </div>

      <div class="card">
        <h3>Access &amp; admin</h3>
        <div class="form-grid">
          <label class="field">RCON password
            <input type="password" name="rconPassword" value="${escapeHtml(s.rconPassword)}" autocomplete="off">
            <span class="sub">Required for admin commands, bans and the console. Stored locally in data/profiles.json.</span>
          </label>
          <label class="field">Join password
            <input type="text" name="serverPassword" value="${escapeHtml(s.serverPassword)}" placeholder="empty = no password">
          </label>
          <label class="field">Steam Game Server Token (GSLT)
            <input type="text" name="gslToken" value="${escapeHtml(s.gslToken)}" placeholder="optional / required for CS2 public">
            <span class="sub">Free at <a href="https://steamcommunity.com/dev/managegameservers" target="_blank" rel="noreferrer">steamcommunity.com/dev/managegameservers</a></span>
          </label>
        </div>
        <label class="check" style="margin-top:14px">
          <input type="checkbox" name="svLan" ${s.svLan ? 'checked' : ''}>
          LAN mode (sv_lan 1) - private, not listed on the public server browser
        </label>
        <p class="note" style="margin-top:6px">Turn this off for a public server. Private internet play works with it off plus a join password.</p>
      </div>

      <div class="card">
        <h3>Message of the day <span class="hint">MOTD - written to motd.txt for GoldSrc / Source</span></h3>
        <textarea name="motd" rows="4" placeholder="Welcome to the server!">${escapeHtml(s.motd)}</textarea>
      </div>

      <div class="card">
        <h3>Custom cvars <span class="hint">applied after the basic settings</span></h3>
        <div id="cvar-rows" class="stack" style="gap:8px">
          ${(profile.cvars || []).map(cvarRow).join('')}
        </div>
        <div class="form-row" style="margin-top:10px">
          <select id="cvar-picker">
            <option value="">Add a common cvar...</option>
            ${catalog.map((c) => `<option value="${escapeHtml(c.key)}" data-default="${escapeHtml(c.value)}">${escapeHtml(c.key)} - ${escapeHtml(c.description)}</option>`).join('')}
          </select>
          <button class="btn small" id="btn-add-cvar" type="button">Add blank row</button>
        </div>
      </div>

      <div class="card">
        <h3>Extra config <span class="hint">raw lines appended to server.cfg</span></h3>
        <textarea name="extraConfig" rows="5" placeholder="// e.g. exec custom.cfg">${escapeHtml(profile.extraConfig || '')}</textarea>
      </div>

      <div class="card">
        <h3>Advanced</h3>
        <div class="form-grid">
          <label class="field">SteamCMD app id override
            <input type="text" name="customAppId" value="${escapeHtml(s.customAppId)}" placeholder="${escapeHtml(game.appId || 'e.g. 730')}">
            <span class="sub">Leave empty for the default of this game.</span>
          </label>
          <label class="field">SteamCMD login
            <input type="text" name="steamLogin" value="${escapeHtml(s.steamLogin)}" placeholder="anonymous">
            <span class="sub">Anonymous works for most games. Some need an account that owns the game.</span>
          </label>
          <label class="field">Executable override
            <input type="text" name="exePath" value="${escapeHtml(s.exePath)}" placeholder="${escapeHtml(detail.game.id === 'cs2' ? 'game/bin/win64/cs2.exe' : 'srcds.exe')}">
          </label>
          <label class="field">Game folder override
            <input type="text" name="gameDirOverride" value="${escapeHtml(s.gameDirOverride)}" placeholder="${escapeHtml(s.gameDirOverride || 'cstrike')}">
          </label>
          <label class="field">Config path override
            <input type="text" name="cfgPathOverride" value="${escapeHtml(s.cfgPathOverride)}" placeholder="cstrike/cfg/server.cfg">
          </label>
          <label class="field span-2">Extra launch arguments
            <input type="text" name="extraArgs" value="${escapeHtml(s.extraArgs)}" placeholder='e.g. -tickrate 128 +sv_pure 0'>
          </label>
        </div>
        <p class="note" style="margin-top:10px">Only change these if Valve changed a path or you know what you are doing. Saving rewrites <span class="mono">${escapeHtml(detail.paths.cfgPath)}</span>.</p>
      </div>

      <div class="form-actions">
        <button class="btn primary" type="submit">Save settings</button>
      </div>
    </form>`;

  const form = $('#settings-form');
  $('#btn-add-cvar').addEventListener('click', () => {
    $('#cvar-rows').insertAdjacentHTML('beforeend', cvarRow({ key: '', value: '' }));
  });
  $('#cvar-picker').addEventListener('change', (event) => {
    const option = event.target.selectedOptions[0];
    if (!option || !option.value) return;
    $('#cvar-rows').insertAdjacentHTML('beforeend', cvarRow({ key: option.value, value: option.dataset.default || '' }));
    event.target.value = '';
  });
  $('#cvar-rows').addEventListener('click', (event) => {
    if (event.target.closest('.btn-remove-cvar')) event.target.closest('.cvar-row').remove();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    const fd = new FormData(form);
    const payload = {
      name: fd.get('profileName'),
      settings: {
        hostname: fd.get('hostname'),
        map: fd.get('map'),
        maxPlayers: fd.get('maxPlayers'),
        port: fd.get('port'),
        region: fd.get('region'),
        tickrate: fd.get('tickrate'),
        workshopCollection: fd.get('workshopCollection'),
        rconPassword: fd.get('rconPassword'),
        serverPassword: fd.get('serverPassword'),
        gslToken: fd.get('gslToken'),
        svLan: fd.get('svLan') === 'on',
        motd: fd.get('motd'),
        customAppId: fd.get('customAppId'),
        steamLogin: fd.get('steamLogin'),
        exePath: fd.get('exePath'),
        gameDirOverride: fd.get('gameDirOverride'),
        cfgPathOverride: fd.get('cfgPathOverride'),
        extraArgs: fd.get('extraArgs'),
      },
      cvars: $$('.cvar-row', form).map((row) => ({
        key: $('.cvar-key', row).value,
        value: $('.cvar-value', row).value,
      })).filter((c) => c.key.trim()),
      extraConfig: $('[name="extraConfig"]', form).value,
    };
    try {
      await api('PUT', `/api/profiles/${state.selectedId}`, payload);
      toast('Settings saved and server.cfg updated. Restart the server to apply.', 'success');
      await refreshState();
      await refreshDetail();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      button.disabled = false;
    }
  });
}

/* ------------------------------------------------------------------ */
/* Console                                                            */
/* ------------------------------------------------------------------ */

function renderConsole() {
  const panel = $('#tab-console');
  panel.innerHTML = `
    <div class="card">
      <div class="console-toolbar">
        <strong>Live server output</strong>
        <span class="chip subtle">stdout + console log</span>
        <span class="spacer"></span>
        <label class="check"><input type="checkbox" id="autoscroll" checked> Auto-scroll</label>
        <button class="btn small subtle" id="btn-clear-console" type="button">Clear</button>
      </div>
      <div class="console-box" id="console-output"></div>
      <div class="command-row">
        <input id="console-command" placeholder="Server command, e.g. status / say hello / changelevel de_dust2" autocomplete="off">
        <button class="btn primary" id="btn-console-send" type="button">Send</button>
      </div>
      <p class="note" style="margin-top:8px">This writes commands to the server process console. If the server is not running, use the RCON console in the Admin tab instead.</p>
    </div>
    <div class="card">
      <h3>Quick commands</h3>
      <div class="btn-row">
        ${['status', 'users', 'stats', 'say Hello!', 'mp_restartgame 1', 'bot_kick'].map((cmd) => `<button class="btn small subtle" data-quick-cmd="${escapeHtml(cmd)}" type="button">${escapeHtml(cmd)}</button>`).join('')}
      </div>
    </div>`;

  const output = $('#console-output');
  for (const entry of state.logs) appendConsoleLine(entry, false);
  output.scrollTop = output.scrollHeight;

  const send = async () => {
    const input = $('#console-command');
    const command = input.value.trim();
    if (!command) return;
    try {
      await api('POST', `/api/profiles/${state.selectedId}/console`, { command });
      input.value = '';
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  $('#btn-console-send').addEventListener('click', send);
  $('#console-command').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') send();
  });
  $('#btn-clear-console').addEventListener('click', () => {
    state.logs = [];
    output.innerHTML = '';
  });
  $$('[data-quick-cmd]').forEach((btn) => btn.addEventListener('click', () => {
    $('#console-command').value = btn.dataset.quickCmd;
    $('#console-command').focus();
  }));
}

function appendConsoleLine(entry, autoScroll = true) {
  const box = $('#console-output');
  if (!box) return;
  const line = document.createElement('div');
  line.className = `log-line ${entry.source || ''}`;
  const src = document.createElement('span');
  src.className = 'src';
  src.textContent = `[${entry.source || 'server'}]`;
  line.appendChild(src);
  line.appendChild(document.createTextNode(entry.line));
  box.appendChild(line);
  while (box.children.length > 2500) box.removeChild(box.firstChild);
  if (autoScroll && ($('#autoscroll')?.checked ?? true)) box.scrollTop = box.scrollHeight;
}

/* ------------------------------------------------------------------ */
/* Admin                                                               */
/* ------------------------------------------------------------------ */

function relToInstall(absPath) {
  const root = (state.detail?.paths.installDir || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const target = String(absPath || '').replace(/\\/g, '/');
  if (root && target.toLowerCase().startsWith(root.toLowerCase())) {
    return target.slice(root.length).replace(/^\/+/, '');
  }
  return '';
}

async function renderAdmin() {
  const detail = state.detail;
  if (!detail) return;
  const s = detail.profile.settings;
  const panel = $('#tab-admin');
  panel.innerHTML = `
    <div class="card">
      <div class="row between">
        <h3 style="margin:0">RCON connection</h3>
        <span class="chip subtle">127.0.0.1:${escapeHtml(s.port)}</span>
      </div>
      <p class="note" style="margin:8px 0 10px">${s.rconPassword ? 'An RCON password is configured. The server must be running to use admin features.' : 'No RCON password configured. Add one in Settings → Access & admin.'}</p>
      <div class="btn-row">
        <button class="btn" id="btn-test-rcon" type="button" ${s.rconPassword ? '' : 'disabled'}>Test RCON</button>
        <span id="rcon-test-result" class="note"></span>
      </div>
    </div>

    <div class="card">
      <div class="row between" style="margin-bottom:10px">
        <h3 style="margin:0">Players</h3>
        <button class="btn small subtle" id="btn-refresh-players" type="button">Refresh</button>
      </div>
      <div id="players-body"></div>
    </div>

    <div class="card">
      <h3>RCON console</h3>
      <form id="rcon-form">
        <div class="form-row">
          <input id="rcon-command" placeholder="Command, e.g. status" autocomplete="off">
          <button class="btn primary" type="submit">Run</button>
        </div>
      </form>
      <div class="btn-row" style="margin-top:8px">
        ${['status', 'users', 'stats', 'say Hello!', 'bot_kick'].map((cmd) => `<button class="btn small subtle" data-rcon-quick="${escapeHtml(cmd)}" type="button">${escapeHtml(cmd)}</button>`).join('')}
      </div>
      <pre class="output" id="rcon-output">Ready.</pre>
    </div>

    <div class="card">
      <div class="row between" style="margin-bottom:10px">
        <h3 style="margin:0">Bans</h3>
        <button class="btn small subtle" id="btn-refresh-bans" type="button">Refresh</button>
      </div>
      <div id="bans-body"></div>
    </div>

    <div class="card">
      <div class="row between" style="margin-bottom:10px">
        <h3 style="margin:0">Admins <span class="hint" id="admins-type"></span></h3>
        <button class="btn small subtle" id="btn-refresh-admins" type="button">Refresh</button>
      </div>
      <div id="admins-body"></div>
    </div>`;

  $('#btn-test-rcon').addEventListener('click', async (event) => {
    event.target.disabled = true;
    const result = $('#rcon-test-result');
    result.textContent = 'Testing...';
    try {
      const { output } = await api('POST', `/api/profiles/${state.selectedId}/rcon`, { command: 'echo rcon-ok' });
      result.textContent = `Connected: ${output.trim() || 'OK'}`;
      toast('RCON works', 'success');
    } catch (err) {
      result.textContent = err.message;
      toast(err.message, 'error');
    } finally {
      event.target.disabled = false;
    }
  });

  $('#btn-refresh-players').addEventListener('click', () => loadPlayers());
  $('#btn-refresh-bans').addEventListener('click', () => loadBans());
  $('#btn-refresh-admins').addEventListener('click', () => loadAdmins());

  $('#rcon-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await runRconCommand($('#rcon-command').value);
  });
  $$('[data-rcon-quick]').forEach((btn) => btn.addEventListener('click', () => {
    $('#rcon-command').value = btn.dataset.rconQuick;
    runRconCommand(btn.dataset.rconQuick);
  }));

  if (state.detail.status?.status === 'running' && s.rconPassword) loadPlayers();
  else $('#players-body').innerHTML = '<div class="empty-inline">Start the server and set an RCON password to manage players here.</div>';
  loadBans();
  loadAdmins();
}

async function runRconCommand(command) {
  const output = $('#rcon-output');
  if (!command.trim()) return;
  output.textContent = `> ${command}\n...`;
  try {
    const result = await api('POST', `/api/profiles/${state.selectedId}/rcon`, { command });
    output.textContent = `> ${command}\n${result.output || '(no output)'}`;
  } catch (err) {
    output.textContent = `> ${command}\n${err.message}`;
  }
}

async function loadPlayers() {
  const el = $('#players-body');
  if (!el) return;
  el.innerHTML = '<div class="job-status"><span class="spinner"></span>Querying server...</div>';
  try {
    const { players } = await api('GET', `/api/profiles/${state.selectedId}/players`);
    state.players = players;
    el.innerHTML = players.length ? `
      <div class="table-wrap">
        <table>
          <thead><tr><th>#</th><th>Name</th><th>SteamID</th><th>Ping</th><th>State</th><th></th></tr></thead>
          <tbody>
            ${players.map((p) => `
              <tr>
                <td>${escapeHtml(p.userId)}</td>
                <td>${escapeHtml(p.name)}${p.isBot ? ' <span class="chip subtle">bot</span>' : ''}</td>
                <td class="mono">${escapeHtml(p.steamId)}</td>
                <td>${p.ping ?? '-'}</td>
                <td>${escapeHtml(p.state)}</td>
                <td class="actions">
                  <button class="btn small subtle" data-kick="${p.userId}" data-name="${escapeHtml(p.name)}" type="button">Kick</button>
                  <button class="btn small danger" data-ban="${p.userId}" data-name="${escapeHtml(p.name)}" type="button">Ban</button>
                </td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>` : '<div class="empty-inline">No players connected.</div>';
    el.querySelectorAll('[data-kick]').forEach((btn) => btn.addEventListener('click', () => kickPlayer(Number(btn.dataset.kick), btn.dataset.name)));
    el.querySelectorAll('[data-ban]').forEach((btn) => btn.addEventListener('click', () => banPlayerDialog(Number(btn.dataset.ban), btn.dataset.name)));
  } catch (err) {
    el.innerHTML = `<div class="notice warn">${escapeHtml(err.message)}</div>
      <p class="note">Start the server and make sure the RCON password in Settings matches server.cfg.</p>`;
  }
}

async function kickPlayer(userId, name) {
  const ok = await confirmDialog('Kick player', `Kick <strong>${escapeHtml(name)}</strong> from the server?`, 'Kick');
  if (!ok) return;
  try {
    await api('POST', `/api/profiles/${state.selectedId}/players/${userId}/kick`, { reason: 'Kicked by admin' });
    toast(`${name} kicked`, 'success');
    loadPlayers();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function banPlayerDialog(userId, name) {
  openModal({
    title: `Ban ${name}`,
    body: `
      <label class="field">Duration in minutes <span class="sub">0 = permanent</span>
        <input id="ban-minutes" type="number" min="0" value="0">
      </label>
      <label class="field" style="margin-top:12px">Reason
        <input id="ban-reason" value="Banned by admin">
      </label>
      <p class="note" style="margin-top:10px">Uses SourceMod / AMX Mod X when installed, otherwise the engine ban commands followed by writeid.</p>`,
    actions: [
      { label: 'Cancel' },
      { label: 'Ban player', cls: 'danger', onClick: async (close, btn) => {
        btn.disabled = true;
        try {
          const result = await api('POST', `/api/profiles/${state.selectedId}/players/${userId}/ban`, {
            minutes: Number($('#ban-minutes').value) || 0,
            reason: $('#ban-reason').value,
          });
          close();
          toast('Ban command sent', 'success');
          loadPlayers();
          loadBans();
          if (result.outputs?.length) {
            const output = $('#rcon-output');
            if (output) output.textContent = result.outputs.map((o) => `> ${o.command}\n${o.output || '(no output)'}`).join('\n\n');
          }
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      } },
    ],
  });
}

async function loadBans() {
  const el = $('#bans-body');
  if (!el) return;
  el.innerHTML = '<div class="job-status"><span class="spinner"></span>Reading ban files...</div>';
  try {
    const { files } = await api('GET', `/api/profiles/${state.selectedId}/bans`);
    state.bans = files;
    const withEntries = files.filter((f) => f.entries.length);
    el.innerHTML = files.length === 0
      ? '<div class="empty-inline">No ban files found yet. They are created when the server saves bans (writeid / writeip).</div>'
      : files.map((file) => `
          <h4 class="mono" style="font-size:12px;margin:10px 0 6px;color:var(--muted)">${escapeHtml(file.name)}</h4>
          ${file.entries.length ? `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Type</th><th>Identity</th><th>Minutes</th><th></th></tr></thead>
                <tbody>${file.entries.map((entry) => `
                  <tr>
                    <td>${escapeHtml(entry.kind)}</td>
                    <td class="mono">${escapeHtml(entry.identity)}</td>
                    <td>${entry.minutes === 0 ? 'permanent' : escapeHtml(entry.minutes)}</td>
                    <td class="actions"><button class="btn small subtle" data-unban="${escapeHtml(entry.identity)}" type="button">Unban</button></td>
                  </tr>`).join('')}
                </tbody>
              </table>
            </div>` : '<div class="empty-inline">No entries in this file.</div>'}
        `).join('');
    el.querySelectorAll('[data-unban]').forEach((btn) => btn.addEventListener('click', async () => {
      try {
        await api('POST', `/api/profiles/${state.selectedId}/bans/remove`, { identity: btn.dataset.unban });
        toast('Ban removed', 'success');
        loadBans();
      } catch (err) {
        toast(err.message, 'error');
      }
    }));
    if (!withEntries.length && files.length) {
      // nothing extra to show
    }
  } catch (err) {
    el.innerHTML = `<div class="notice warn">${escapeHtml(err.message)}</div>`;
  }
}

function adminRow(entry, type) {
  if (type === 'amxx') {
    return `
      <tr>
        <td><input data-f="identity" value="${escapeHtml(entry.identity)}" placeholder="STEAM_0:1:123"></td>
        <td><input data-f="access" value="${escapeHtml(entry.access)}" placeholder="abcdefghijklmnopqrstu"></td>
        <td><input data-f="account" value="${escapeHtml(entry.account)}" placeholder="ce"></td>
        <td><input data-f="password" value="${escapeHtml(entry.password)}" placeholder=""></td>
        <td class="actions"><button class="btn small subtle" data-remove-admin type="button">&times;</button></td>
      </tr>`;
  }
  return `
    <tr>
      <td><input data-f="name" value="${escapeHtml(entry.name)}" placeholder="Admin name"></td>
      <td><input data-f="identity" value="${escapeHtml(entry.identity)}" placeholder="STEAM_0:1:123"></td>
      <td><input data-f="flags" value="${escapeHtml(entry.flags)}" placeholder="z"></td>
      <td><input data-f="immunity" type="number" value="${escapeHtml(entry.immunity)}" placeholder="0"></td>
      <td class="actions"><button class="btn small subtle" data-remove-admin type="button">&times;</button></td>
    </tr>`;
}

function adminTable(type, entries) {
  const head = type === 'amxx'
    ? '<tr><th>SteamID / name / IP</th><th>Access flags</th><th>Account flags</th><th>Password</th><th></th></tr>'
    : '<tr><th>Name</th><th>SteamID / identity</th><th>Flags</th><th>Immunity</th><th></th></tr>';
  return `
    <div class="table-wrap">
      <table>
        <thead>${head}</thead>
        <tbody id="admins-rows">${entries.map((entry) => adminRow(entry, type)).join('')}</tbody>
      </table>
    </div>`;
}

async function loadAdmins() {
  const el = $('#admins-body');
  if (!el) return;
  el.innerHTML = '<div class="job-status"><span class="spinner"></span>Reading admin file...</div>';
  try {
    const data = await api('GET', `/api/profiles/${state.selectedId}/admins`);
    state.admins = data;
    $('#admins-type').textContent = data.type === 'amxx' ? 'AMX Mod X' : 'SourceMod';
    el.innerHTML = `
      <p class="note mono" style="margin-bottom:8px">${escapeHtml(data.file)}</p>
      ${adminTable(data.type, data.entries)}
      <div class="btn-row" style="margin-top:10px">
        <button class="btn small" id="btn-add-admin" type="button">+ Add admin</button>
        <button class="btn small primary" id="btn-save-admins" type="button">Save admins</button>
        <button class="btn small subtle" id="btn-reload-admins" type="button">Reload on server</button>
        <button class="btn small subtle" id="btn-open-admin-folder" type="button">Open folder</button>
      </div>
      <p class="note" style="margin-top:8px">${data.type === 'amxx' ? 'Account flags: c = SteamID, d = IP, e = no password check.' : 'Flag z = full root admin. A SteamID looks like STEAM_0:1:123456.'} Changes are saved to the file; use “Reload on server” to apply them live.</p>`;

    $('#btn-add-admin').addEventListener('click', () => {
      $('#admins-rows').insertAdjacentHTML('beforeend', adminRow({}, data.type));
    });
    el.querySelector('#admins-rows').addEventListener('click', (event) => {
      if (event.target.closest('[data-remove-admin]')) event.target.closest('tr').remove();
    });
    $('#btn-save-admins').addEventListener('click', async () => {
      const entries = $$('#admins-rows tr').map((row) => {
        const get = (field) => row.querySelector(`[data-f="${field}"]`)?.value ?? '';
        return data.type === 'amxx'
          ? { identity: get('identity'), access: get('access'), account: get('account'), password: get('password') }
          : { name: get('name'), identity: get('identity'), flags: get('flags'), immunity: get('immunity') };
      }).filter((entry) => entry.identity);
      try {
        await api('PUT', `/api/profiles/${state.selectedId}/admins`, { entries });
        toast('Admin list saved', 'success');
        loadAdmins();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    $('#btn-reload-admins').addEventListener('click', async () => {
      try {
        const { output } = await api('POST', `/api/profiles/${state.selectedId}/admins/reload`);
        toast(output.trim() || 'Admins reloaded', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    $('#btn-open-admin-folder').addEventListener('click', () => {
      const rel = relToInstall(data.file) || '';
      openFolder(rel.split('/').slice(0, -1).join('/'));
    });
  } catch (err) {
    el.innerHTML = `<div class="notice warn">${escapeHtml(err.message)}</div>`;
  }
}

/* ------------------------------------------------------------------ */
/* Mods & maps                                                         */
/* ------------------------------------------------------------------ */

async function renderMods() {
  const detail = state.detail;
  if (!detail) return;
  const panel = $('#tab-mods');
  panel.innerHTML = `
    <div class="card">
      <h3>Addons &amp; plugins</h3>
      <div id="addons-body"><div class="job-status"><span class="spinner"></span>Scanning addons...</div></div>
      <div class="form-grid" style="margin-top:12px">
        <label class="field span-2">Install a .zip addon (local path or URL)
          <div class="form-row">
            <input id="addon-source" placeholder="C:\\Downloads\\sourcemod-1.12.zip or https://.../addon.zip">
            <button class="btn primary" id="btn-install-addon" type="button">Install</button>
          </div>
          <span class="sub">Extracted into the game folder by default, so packages that contain addons/sourcemod or addons/amxmodx land in the right place.</span>
        </label>
        <label class="field">Extract into subfolder <span class="sub">optional, relative to the server install dir</span>
          <input id="addon-target" placeholder="cstrike">
        </label>
      </div>
      <p class="note" style="margin-top:8px">Get addons from
        <a href="https://www.sourcemod.net/downloads.php" target="_blank" rel="noreferrer">SourceMod</a>,
        <a href="https://www.sourcemm.net/downloads.php" target="_blank" rel="noreferrer">MetaMod</a> or
        <a href="https://www.amxmodx.org/downloads.php" target="_blank" rel="noreferrer">AMX Mod X</a>.
      </p>
    </div>

    <div class="card">
      <h3>Maps &amp; map cycle</h3>
      <div id="maps-body"><div class="job-status"><span class="spinner"></span>Scanning maps...</div></div>
    </div>

    <div class="card">
      <h3>Workshop &amp; FastDL</h3>
      <p class="note">Workshop collection: <span class="mono">${escapeHtml(detail.profile.settings.workshopCollection) || 'not set'}</span> (edit in Settings).</p>
      <p class="note" style="margin-top:6px">FastDL: upload your maps/materials/models/sounds to a web host, then set <span class="mono">sv_downloadurl</span> in Settings → Custom cvars. Clients download custom content from there.</p>
    </div>`;

  $('#btn-install-addon').addEventListener('click', async (event) => {
    const source = $('#addon-source').value.trim();
    const targetDir = $('#addon-target').value.trim();
    if (!source) return toast('Enter a zip path or URL', 'error');
    event.target.disabled = true;
    try {
      await api('POST', `/api/profiles/${state.selectedId}/addons/install`, { source, targetDir: targetDir || undefined });
      toast('Addon installed', 'success');
      $('#addon-source').value = '';
      loadAddons();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      event.target.disabled = false;
    }
  });
  loadAddons();
  loadMaps();
}

async function loadAddons() {
  const el = $('#addons-body');
  if (!el) return;
  try {
    const data = await api('GET', `/api/profiles/${state.selectedId}/addons`);
    state.addons = data;
    el.innerHTML = `
      <div class="row between" style="margin-bottom:8px">
        <span class="note">${escapeHtml(data.addonsDir)}</span>
        <span class="chip subtle">${data.adminInstalled ? `${data.adminType === 'amxx' ? 'AMX Mod X' : 'SourceMod'} detected` : 'no admin plugin detected'}</span>
      </div>
      ${data.entries.length ? `<div class="list">${data.entries.map((entry) => `<div class="list-item"><span class="mono">${escapeHtml(entry.name)}</span><span class="muted small">${escapeHtml(entry.type)}</span></div>`).join('')}</div>` : '<div class="empty-inline">No addons installed yet.</div>'}
      <div class="btn-row" style="margin-top:10px">
        <button class="btn small subtle" id="btn-open-addons" type="button">Open addons folder</button>
      </div>`;
    $('#btn-open-addons').addEventListener('click', () => openFolder(relToInstall(data.addonsDir)));
  } catch (err) {
    el.innerHTML = `<div class="notice warn">${escapeHtml(err.message)}</div>`;
  }
}

async function loadMaps() {
  const el = $('#maps-body');
  if (!el) return;
  try {
    const data = await api('GET', `/api/profiles/${state.selectedId}/maps`);
    state.maps = data;
    const all = [...new Set([...data.maps, ...data.cycle])].sort();
    el.innerHTML = `
      <p class="note mono" style="margin-bottom:8px">${escapeHtml(data.mapsDir)}</p>
      ${all.length ? `
        <div class="check-list">
          ${all.map((map) => `<label><input type="checkbox" class="map-check" value="${escapeHtml(map)}" ${data.cycle.includes(map) ? 'checked' : ''}> <span class="mono">${escapeHtml(map)}</span>${data.maps.includes(map) ? '' : ' <span class="chip subtle">missing</span>'}</label>`).join('')}
        </div>
        <div class="btn-row" style="margin-top:10px">
          <button class="btn" id="btn-save-cycle" type="button">Save map cycle</button>
          <span class="note">Checked maps are written to ${escapeHtml(data.mapcycle.split(/[\\/]/).pop())}.</span>
        </div>` : '<div class="empty-inline">No maps found. Install the server files first, or add a map below.</div>'}
      <div class="form-row" style="margin-top:12px">
        <input id="map-source" placeholder="Path to a .bsp or .bsp.bz2 file">
        <button class="btn" id="btn-add-map" type="button">Add map</button>
      </div>`;

    $('#btn-save-cycle')?.addEventListener('click', async () => {
      const maps = $$('.map-check:checked').map((input) => input.value);
      try {
        await api('PUT', `/api/profiles/${state.selectedId}/maps/cycle`, { maps });
        toast('Map cycle saved', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    $('#btn-add-map').addEventListener('click', async () => {
      const sourcePath = $('#map-source').value.trim();
      if (!sourcePath) return toast('Enter a map path', 'error');
      try {
        await api('POST', `/api/profiles/${state.selectedId}/maps/add`, { sourcePath });
        toast('Map added', 'success');
        $('#map-source').value = '';
        loadMaps();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  } catch (err) {
    el.innerHTML = `<div class="notice warn">${escapeHtml(err.message)}</div>`;
  }
}

/* ------------------------------------------------------------------ */
/* Files                                                               */
/* ------------------------------------------------------------------ */

async function renderFiles(dir) {
  const detail = state.detail;
  if (!detail) return;
  const target = dir !== undefined ? dir : state.fileDir;
  const panel = $('#tab-files');
  let data;
  try {
    const query = target === null || target === undefined ? '' : `?dir=${encodeURIComponent(target)}`;
    data = await api('GET', `/api/profiles/${state.selectedId}/files${query}`);
  } catch (err) {
    panel.innerHTML = `<div class="card"><div class="notice warn">${escapeHtml(err.message)}</div></div>`;
    return;
  }
  state.fileDir = data.dir;
  const cfgRelDir = relToInstall(detail.paths.cfgPath).split('/').slice(0, -1).join('/');
  panel.innerHTML = `
    <div class="card">
      <div class="file-toolbar">
        <span class="path">/${escapeHtml(data.dir || '.')}</span>
        <button class="btn small subtle" id="btn-file-up" type="button">Up</button>
        <button class="btn small subtle" id="btn-file-refresh" type="button">Refresh</button>
        <button class="btn small subtle" id="btn-file-open" type="button">Open folder</button>
      </div>
      <div class="btn-row" style="margin-bottom:10px">
        <button class="btn small ghost" data-goto="${escapeHtml(cfgRelDir)}" type="button">cfg</button>
        <button class="btn small ghost" data-goto="${escapeHtml(relToInstall(detail.paths.mapsDir))}" type="button">maps</button>
        <button class="btn small ghost" data-goto="${escapeHtml(relToInstall(detail.paths.adminDir))}" type="button">admin plugin</button>
        <button class="btn small ghost" data-goto="." type="button">server root</button>
      </div>
      <div class="list" id="file-list">
        ${data.entries.length ? data.entries.map((entry) => `
          <button class="file-entry" data-file-path="${escapeHtml(entry.path)}" data-file-type="${entry.type}" type="button">
            <span class="icon">${entry.type === 'dir' ? '&#128193;' : '&#128196;'}</span>
            <span>${escapeHtml(entry.name)}</span>
            <span class="size">${entry.type === 'dir' ? '' : formatBytes(entry.size)}</span>
          </button>`).join('') : '<div class="empty-inline">Empty folder.</div>'}
      </div>
      <div id="file-editor"></div>
    </div>`;

  $('#btn-file-up').addEventListener('click', () => {
    const dirNow = data.dir || '';
    const up = dirNow.includes('/') ? dirNow.split('/').slice(0, -1).join('/') : '.';
    renderFiles(up === '' ? '.' : up);
  });
  $('#btn-file-refresh').addEventListener('click', () => renderFiles(state.fileDir));
  $('#btn-file-open').addEventListener('click', () => openFolder(state.fileDir || '.'));
  $$('[data-goto]', panel).forEach((btn) => btn.addEventListener('click', () => renderFiles(btn.dataset.goto)));
  $$('#file-list .file-entry').forEach((btn) => btn.addEventListener('click', () => {
    if (btn.dataset.fileType === 'dir') renderFiles(btn.dataset.filePath);
    else openFile(btn.dataset.filePath);
  }));
  if (state.fileEntry) openFile(state.fileEntry.path, false);
}

async function openFile(filePath) {
  const editor = $('#file-editor');
  if (!editor) return;
  try {
    const data = await api('GET', `/api/profiles/${state.selectedId}/file?path=${encodeURIComponent(filePath)}`);
    state.fileEntry = data;
    editor.innerHTML = `
      <div class="file-editor-head">
        <strong class="mono">${escapeHtml(data.path)}</strong>
        <span class="muted small">${formatBytes(data.size)}</span>
      </div>
      ${data.binary
        ? '<div class="notice warn">This looks like a binary file. It can not be edited here.</div>'
        : `<textarea id="file-content" style="min-height:340px" spellcheck="false">${escapeHtml(data.content)}</textarea>
           <div class="form-actions">
             <button class="btn subtle" id="btn-close-file" type="button">Close</button>
             <button class="btn primary" id="btn-save-file" type="button">Save file</button>
           </div>`}`;
    $('#btn-close-file')?.addEventListener('click', () => {
      state.fileEntry = null;
      editor.innerHTML = '';
    });
    $('#btn-save-file')?.addEventListener('click', async (event) => {
      event.target.disabled = true;
      try {
        await api('PUT', `/api/profiles/${state.selectedId}/file`, { path: data.path, content: $('#file-content').value });
        toast('File saved', 'success');
        state.fileEntry = null;
        renderFiles(state.fileDir);
      } catch (err) {
        toast(err.message, 'error');
        event.target.disabled = false;
      }
    });
  } catch (err) {
    editor.innerHTML = `<div class="notice warn">${escapeHtml(err.message)}</div>`;
  }
}

function openFolder(relPath) {
  const pathValue = String(relPath || '');
  api('POST', `/api/profiles/${state.selectedId}/open-folder`, { path: pathValue || undefined })
    .catch((err) => toast(err.message, 'error'));
}

/* ------------------------------------------------------------------ */
/* Global events                                                       */
/* ------------------------------------------------------------------ */

function bindGlobalEvents() {
  $('#btn-new-profile').addEventListener('click', openNewProfileModal);
  $('#btn-empty-new').addEventListener('click', openNewProfileModal);
  $('#profile-list').addEventListener('click', (event) => {
    const item = event.target.closest('[data-profile]');
    if (item) selectProfile(item.dataset.profile);
  });
  $('#tabs').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-tab]');
    if (btn) switchTab(btn.dataset.tab);
  });
  $('#btn-start').addEventListener('click', () => serverAction('start'));
  $('#btn-stop').addEventListener('click', () => serverAction('stop'));
  $('#btn-restart').addEventListener('click', () => serverAction('restart'));
}

async function serverAction(action) {
  const button = action === 'start' ? $('#btn-start') : action === 'stop' ? $('#btn-stop') : $('#btn-restart');
  if (button) button.disabled = true;
  try {
    const result = await api('POST', `/api/profiles/${state.selectedId}/${action}`);
    if (result.status) updateStatus(result.status);
    toast(action === 'start' ? 'Server starting...' : action === 'stop' ? 'Server stopping...' : 'Server restarted', 'success');
    await refreshState().catch(() => {});
    if (state.detail) {
      const status = await api('GET', `/api/profiles/${state.selectedId}/status`).catch(() => null);
      if (status) updateStatus(status);
    }
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (button) button.disabled = false;
  }
}

function openNewProfileModal() {
  let gameId = state.games[0]?.id || 'cs16';
  const gamesHtml = state.games.map((game) => `
    <button class="game-option ${game.id === gameId ? 'selected' : ''}" data-game="${escapeHtml(game.id)}" type="button">
      <span class="g-name">${escapeHtml(game.shortName)}</span>
      <span class="g-sub">${escapeHtml(game.engine)}</span>
    </button>`).join('');
  const modal = openModal({
    title: 'New server profile',
    body: `
      <label class="field">Profile name
        <input id="new-profile-name" placeholder="My server" maxlength="64">
      </label>
      <div style="margin-top:14px">
        <div class="field" style="margin-bottom:6px">Game <span class="sub">(you can run several servers per game)</span></div>
        <div class="game-grid" id="game-grid">${gamesHtml}</div>
      </div>
      <p class="note" style="margin-top:12px">Server files are installed into <span class="mono">&lt;launcher&gt;/servers/</span> by default. Everything is free - SteamCMD downloads the dedicated servers anonymously for most games.</p>`,
    actions: [
      { label: 'Cancel' },
      { label: 'Create server', cls: 'primary', onClick: async (close, btn) => {
        btn.disabled = true;
        try {
          const name = $('#new-profile-name').value.trim();
          const { profile } = await api('POST', '/api/profiles', { name, gameId });
          close();
          await refreshState();
          await selectProfile(profile.id);
          toast('Server profile created', 'success');
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      } },
    ],
  });
  $('#game-grid', modal.root).addEventListener('click', (event) => {
    const option = event.target.closest('[data-game]');
    if (!option) return;
    gameId = option.dataset.game;
    $$('#game-grid .game-option', modal.root).forEach((el) => el.classList.toggle('selected', el === option));
    const nameInput = $('#new-profile-name');
    if (!nameInput.value) nameInput.placeholder = `${gameById(gameId)?.shortName || ''} server`;
  });
}

init();

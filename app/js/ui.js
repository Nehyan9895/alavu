'use strict';
/* UI plumbing: icons, small components, navigation, sheets, event dispatch. */

const $ = (s, r = document) => r.querySelector(s);
const inFrame = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();

const ICONS = {
  today: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  leads: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  visits: '<path d="M3 17 17 3l4 4L7 21z"/><path d="m7 13 2 2m1-5 2 2m1-5 2 2"/>',
  orders: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7"/>',
  production: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3"/>',
  installs: '<path d="M14 6a4 4 0 0 0 5 5l-9 9a2 2 0 0 1-3-3z"/>',
  accounts: '<path d="M7 5h10M7 9h10M7 5c6 0 6 8 0 8l7 7"/>',
  dashboard: '<path d="M5 20V10m7 10V4m7 16v-7"/>',
  setup: '<path d="M4 7h10m4 0h2M4 17h2m4 0h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="m14 6-6 6 6 6"/>',
  phone: '<path d="M5 4h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
};
const icon = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;

/* ---------- navigation ---------- */
const NAV = [
  { id: 'today', label: 'Today', roles: ALL_ROLES },
  { id: 'leads', label: 'Leads', roles: ['sales'] },
  { id: 'visits', label: 'Visits', roles: ['measurer', 'sales'] },
  { id: 'orders', label: 'Projects', roles: ['sales', 'accounts'] },
  { id: 'production', label: 'Production', roles: ['workshop'] },
  { id: 'installs', label: 'Installation', roles: ['installer'] },
  { id: 'accounts', label: 'Accounts', roles: ['accounts'] },
  { id: 'dashboard', label: 'Dashboard', roles: [] },
  { id: 'setup', label: 'Setup', roles: [] },
];
const navFor = () => NAV.filter(n => can(...n.roles));
const V = { tab: 'today', jobId: null, filter: { leads: 'open', orders: 'all' } };
const VIEWS = {};     // tab id -> () => html, filled by views.js and setup.js
const ACT = {};       // data-act handlers
const FORM = {};      // data-form submit handlers
const LIVE = {};      // data-live input handlers

function go(tab) {
  V.tab = tab; V.jobId = null;
  try { if (location.hash !== '#' + tab) location.hash = tab; } catch (e) { /* no hash here */ }
  render(); $('#main').scrollTop = 0; window.scrollTo(0, 0);
}
function openJob(id) { V.jobId = id; render(); $('#main').scrollTop = 0; window.scrollTo(0, 0); }
function commit() { Store.save(); render(); }

function render() {
  if (!S) return;
  document.documentElement.classList.toggle('big', !!S.business.bigText);
  const nav = navFor();
  if (!nav.find(n => n.id === V.tab)) V.tab = 'today';
  const job = V.jobId && jobById(V.jobId);
  const cur = NAV.find(n => n.id === V.tab);
  const u = me();
  $('#side').innerHTML = `
    <div class="brand"><span class="brand-mark" aria-hidden="true"></span><span>${APP_NAME}</span></div>
    <div class="side-biz">${esc(S.business.name)}</div>
    <nav>${nav.map(n => `<button type="button" class="nav-item${n.id === V.tab ? ' on' : ''}" data-act="go" data-tab="${n.id}">${icon(n.id)}<span>${n.label}</span></button>`).join('')}</nav>`;
  $('#top').innerHTML = `
    <div class="top-title">${job ? `<button type="button" class="btn ghost" data-act="back">${icon('back')}<span>${cur.label}</span></button>` : `<h1>${cur.label}</h1>`}</div>
    <div class="top-actions">
      ${can('sales') && !job ? `<button type="button" class="btn primary" data-act="newLead">${icon('plus')}<span>New lead</span></button>` : ''}
      <button type="button" class="user-chip" data-act="users" title="Account"><span class="avatar">${esc(initials(u.name))}</span><span class="user-name">${esc(u.name.split(' ')[0])}</span></button>
    </div>`;
  const tabs = nav.length > 5 ? nav.slice(0, 4) : nav;
  $('#bottom').innerHTML = tabs.map(n => `<button type="button" class="tab${n.id === V.tab ? ' on' : ''}" data-act="go" data-tab="${n.id}">${icon(n.id)}<span>${n.label}</span></button>`).join('') +
    (nav.length > 5 ? `<button type="button" class="tab${tabs.find(n => n.id === V.tab) ? '' : ' on'}" data-act="more">${icon('more')}<span>More</span></button>` : '');
  $('#main').innerHTML = (saveFailed ? `<div class="banner crit">${Sync.on ? 'No internet. Keep this page open: your changes will be saved as soon as you are back online.' : 'This browser is not saving changes. Export a backup from Setup before closing.'}</div>` : '') +
    (job ? jobView(job) : VIEWS[V.tab]());
  hydratePhotos();
}
const initials = n => String(n || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();

/* ---------- components ---------- */
const attrs = d => Object.entries(d || {}).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ');
const btn = (label, act, data, cls = '') => `<button type="button" class="btn ${cls}" data-act="${act}" ${attrs(data)}>${label}</button>`;
const pill = (text, tone = '') => `<span class="pill ${tone}">${esc(text)}</span>`;
const STAGE_TONE = { lead: 'info', visit: 'info', quote: 'warn', production: 'accent', install: 'accent', payment: 'crit', closed: 'good', lost: 'mute' };
const stagePill = j => { const s = jobStage(j); return pill(STAGES[s], STAGE_TONE[s]); };
const PROD_TONE = { pending: 'warn', to_send: 'warn', in_progress: 'accent', sent: 'accent', in_production: 'accent', ready: 'good', received: 'good', na: 'mute' };
const prodPill = it => pill(PROD_LABEL[it.prod.status], PROD_TONE[it.prod.status]);

function jobRow(j, o = {}) {
  const c = j.customer;
  return `<div class="row" role="button" tabindex="0" data-act="openJob" data-id="${j.id}" data-q="${esc((c.name + ' ' + c.phone + ' ' + c.place + ' ' + j.ref).toLowerCase())}">
    <div class="row-main">
      <div class="row-title">${esc(c.name)}<span class="muted"> · ${esc(c.place || 'No place')}</span></div>
      <div class="row-sub">${o.sub || esc(j.ref)}</div>
    </div>
    <div class="row-side">${o.side !== undefined ? o.side : stagePill(j)}</div>
    ${o.action || ''}
  </div>`;
}
function section(title, rows, o = {}) {
  if (!rows.length && !o.empty) return '';
  return `<section class="sec">
    <header class="sec-head"><h2>${title}</h2>${rows.length ? `<span class="count">${rows.length}</span>` : ''}${o.tools || ''}</header>
    <div class="list">${rows.join('') || `<p class="empty">${o.empty}</p>`}</div>
  </section>`;
}
const chips = (name, options, value) => `<div class="chips" role="tablist">${Object.entries(options).map(([k, l]) =>
  `<button type="button" class="chip${k === value ? ' on' : ''}" data-act="filter" data-name="${name}" data-value="${k}">${l}</button>`).join('')}</div>`;
const tile = (label, value, sub = '', tone = '') => `<div class="tile ${tone}"><div class="tile-label">${label}</div><div class="tile-value">${value}</div>${sub ? `<div class="tile-sub">${sub}</div>` : ''}</div>`;

/* form fields */
function field(label, name, value = '', o = {}) {
  const a = [`id="f-${name}"`, `name="${name}"`, `type="${o.type || 'text'}"`, `value="${esc(value)}"`];
  if (o.num) a.push('inputmode="decimal"', 'autocomplete="off"');
  if (o.required) a.push('required');
  if (o.ph) a.push(`placeholder="${esc(o.ph)}"`);
  if (o.list) a.push(`list="${o.list}"`);
  return `<label class="field ${o.cls || ''}" for="f-${name}"><span>${label}</span><input ${a.join(' ')}></label>`;
}
function selectField(label, name, options, value, o = {}) {
  const opts = Array.isArray(options) ? options.map(x => [x, x]) : Object.entries(options);
  return `<label class="field ${o.cls || ''}" for="f-${name}"><span>${label}</span><select id="f-${name}" name="${name}">${opts.map(([k, l]) =>
    `<option value="${esc(k)}"${String(k) === String(value) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
}
const textArea = (label, name, value = '') => `<label class="field" for="f-${name}"><span>${label}</span><textarea id="f-${name}" name="${name}" rows="2">${esc(value)}</textarea></label>`;
const radios = (name, options, value) => `<div class="seg">${options.map((x, i) =>
  `<label><input type="radio" id="f-${name}-${i}" name="${name}" value="${esc(x)}"${x === value ? ' checked' : ''}><span>${esc(x)}</span></label>`).join('')}</div>`;

/* ---------- sheet (dialog), toast ---------- */
function openSheet(title, html) {
  $('#sheet').innerHTML = `<div class="sheet-back" data-act="closeSheet"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <header><h2>${esc(title)}</h2><button type="button" class="btn ghost icon-only" data-act="closeSheet" aria-label="Close">${icon('close')}</button></header>
      <div class="sheet-body">${html}</div>
    </div>`;
  $('#sheet').hidden = false;
  const first = $('#sheet input:not([type=hidden]):not([type=radio]):not([type=file]), #sheet select');
  if (first && window.matchMedia('(min-width: 720px)').matches) first.focus();
  hydratePhotos();
}
function closeSheet() { $('#sheet').hidden = true; $('#sheet').innerHTML = ''; }
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}
function hydratePhotos() {
  document.querySelectorAll('img[data-photo]').forEach(img => {
    const id = img.dataset.photo; img.removeAttribute('data-photo');
    Photos.get(id).then(src => { if (src) img.src = src; else img.remove(); });
  });
}
function copyText(text, done = 'Copied') {
  const fallback = () => {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(done); } catch (e) { toast('Could not copy. Select the text and copy it yourself.'); }
    ta.remove();
  };
  try { navigator.clipboard.writeText(text).then(() => toast(done), fallback); } catch (e) { fallback(); }
}
/* Save a file where the browser allows it; inside an embedded frame, copy instead. */
function saveFile(name, text, mime) {
  if (inFrame) return copyText(text, `${name} copied. Paste it into a file to keep it.`);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  toast(`${name} downloaded`);
}

/* ---------- event dispatch ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACT[el.dataset.act];
  if (!fn) return;
  if (el.tagName !== 'A') e.preventDefault();
  fn(el.dataset, el, e);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (!$('#doc').hidden) ACT.closeDoc(); else closeSheet(); }
  if (e.key === 'Enter' && e.target.matches('.row[data-act]')) e.target.click();
});
document.addEventListener('submit', e => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  FORM[f.dataset.form](Object.fromEntries(new FormData(f)), f, e.submitter);
});
document.addEventListener('input', e => {
  const f = e.target.closest('[data-live]');
  if (f) LIVE[f.dataset.live](f, e.target);
});

ACT.go = d => go(d.tab);
ACT.back = () => { V.jobId = null; render(); };
ACT.openJob = d => openJob(d.id);
ACT.closeSheet = closeSheet;
ACT.filter = d => { V.filter[d.name] = d.value; render(); };
ACT.more = () => openSheet('More', `<div class="menu">${navFor().slice(4).map(n =>
  `<button type="button" class="menu-item" data-act="goClose" data-tab="${n.id}">${icon(n.id)}<span>${n.label}</span></button>`).join('')}</div>`);
ACT.goClose = d => { closeSheet(); go(d.tab); };
ACT.users = () => openSheet('Who is using the app?', `
  <p class="hint">Each person sees only the screens for their roles. Switch here to see the app the way they do.</p>
  <div class="menu">${S.users.map(u => `<button type="button" class="menu-item${u.id === S.currentUser ? ' on' : ''}" data-act="switchUser" data-id="${u.id}">
    <span class="avatar">${esc(initials(u.name))}</span><span><strong>${esc(u.name)}</strong><br><small>${u.roles.includes('owner') ? 'All roles' : u.roles.map(r => ROLES[r]).join(', ')}</small></span></button>`).join('')}</div>
  ${can() ? `<div class="actions">${btn('Manage team', 'goClose', { tab: 'setup' })}</div>` : ''}`);
ACT.switchUser = d => { S.currentUser = d.id; closeSheet(); V.jobId = null; V.tab = 'today'; commit(); toast('Now viewing as ' + me().name); };
LIVE.search = (box, input) => {
  const q = input.value.trim().toLowerCase();
  document.querySelectorAll('#main .row[data-q]').forEach(r => { r.hidden = !!q && !r.dataset.q.includes(q); });
};

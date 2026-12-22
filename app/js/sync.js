'use strict';
/* Shared mode. When the page is served by the Alavu server, people sign in and the company's data lives on the
   server, shared by the whole team. Without the server (the demo page, or the single file) the app keeps working
   from this browser alone, exactly as before. */
const ARRAYS = { user: 'users', type: 'types', vendor: 'vendors', job: 'jobs', expense: 'expenses' };
const Sync = {
  on: false, user: null, rev: 0, shadow: new Map(), timer: null, busy: false, again: false, stale: false, logins: {},

  async api(method, path, body) {
    let r, j = null;
    try {
      r = await fetch(path, { method, credentials: 'same-origin', cache: 'no-store',
        headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Alavu': '1' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
      j = await r.json();
    } catch (e) { /* offline, or not our server */ }
    if (!r || !r.ok || !j || !j.ok) { const err = new Error((j && j.error) || 'No connection. Check your internet.'); err.status = r ? r.status : 0; throw err; }
    return j;
  },
  /* Is our server behind this page? */
  async detect() {
    if (!/^https?:$/.test(location.protocol) || inFrame) return false;
    try { const r = await this.api('GET', '/api/me'); this.on = true; this.user = r.user; this.pollMs = (r.poll || 6) * 1000; } catch (e) { this.on = false; }
    return this.on;
  },

  /* The state as separate records, so two people changing different jobs never overwrite each other. */
  snapshot(st = S) {
    const m = new Map(), put = (kind, id, d) => m.set(kind + '/' + id, JSON.stringify(d));
    put('business', 'main', st.business); put('seq', 'main', st.seq);
    for (const [kind, arr] of Object.entries(ARRAYS)) (st[arr] || []).forEach(x => put(kind, x.id, x));
    return m;
  },
  split: key => { const i = key.indexOf('/'); return { kind: key.slice(0, i), id: key.slice(i + 1) }; },

  async open() {
    S = { v: 1, demo: false, business: { ...blankState().business }, users: [], currentUser: this.user.userId, types: [], vendors: [], jobs: [], expenses: [], seq: { job: 1000, quote: 0, inv: 0 } };
    this.rev = 0; this.shadow.clear();
    await this.pull(true);
    this.shadow = this.snapshot();
    if (!this.ticking) {
      this.ticking = true;
      Store.save = () => this.queue();
      const put = Photos.put.bind(Photos), get = Photos.get.bind(Photos);
      Photos.put = (id, data) => { put(id, data); this.api('PUT', '/api/photo', { id, data }).catch(() => toast('Photo not uploaded. Check your internet')); };
      Photos.get = async id => (await get(id)) || this.api('GET', '/api/photo?id=' + encodeURIComponent(id)).then(r => { Photos.cache.set(id, r.data); return r.data; }).catch(() => null);
      ACT.users = accountSheet;
      ACT.switchUser = () => {};
      setInterval(() => { if (!document.hidden) this.flush(); }, this.pollMs || 6000);   // the server says how often to check
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.flush(); });
    }
    this.loadLogins();
  },
  async loadLogins() {
    if (!can()) return;
    try { const r = await this.api('GET', '/api/logins'); this.logins = Object.fromEntries(r.logins.map(l => [l.userId, l.phone])); } catch (e) { /* shown as unknown */ }
  },

  queue() { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 400); },

  /* Send what changed here, then fetch what changed elsewhere. */
  async flush() {
    if (!this.on || !this.user || !S) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      const cur = this.snapshot(), out = [];
      for (const [k, v] of cur) if (this.shadow.get(k) !== v) out.push({ ...this.split(k), data: JSON.parse(v), text: v });
      for (const k of this.shadow.keys()) if (!cur.has(k)) out.push({ ...this.split(k), deleted: true });
      for (let i = 0; i < out.length; i += 300) {           // large saves go up in parts
        const part = out.slice(i, i + 300);
        await this.api('POST', '/api/push', { records: part.map(({ text, ...r }) => r) });
        for (const r of part) r.deleted ? this.shadow.delete(r.kind + '/' + r.id) : this.shadow.set(r.kind + '/' + r.id, r.text);
      }
      await this.pull(false);
      this.setOffline(false);
    } catch (e) {
      if (e.status === 401) this.signedOut(e.message);
      else if (e.status === 403 || e.status === 400 || e.status === 413) { toast(e.message); await this.open().catch(() => {}); render(); }   // drop the refused change, show what the server has
      else this.setOffline(true);
    } finally {
      this.busy = false;
      if (this.again) { this.again = false; this.queue(); }
    }
  },

  async pull(first) {
    const r = await this.api('GET', '/api/pull?since=' + this.rev);
    if (!S) return;
    const local = first ? new Map() : this.snapshot();
    let changed = false, jobsAdded = false;
    for (const rec of r.records) {
      const key = rec.kind + '/' + rec.id, text = rec.deleted ? undefined : JSON.stringify(rec.data);
      if (!first) {
        if (this.shadow.get(key) === text) continue;                 // our own change coming back
        if (local.get(key) !== this.shadow.get(key)) continue;       // changed here too and not sent yet: ours goes up next
      }
      if (rec.kind === 'business') { if (!rec.deleted) S.business = rec.data; }
      else if (rec.kind === 'seq') { if (!rec.deleted) S.seq = rec.data; }
      else {
        const arr = S[ARRAYS[rec.kind]], i = arr.findIndex(x => x.id === rec.id);
        if (rec.deleted) { if (i >= 0) arr.splice(i, 1); }
        else if (i >= 0) arr[i] = rec.data;
        else { arr.push(rec.data); if (rec.kind === 'job') jobsAdded = true; }
      }
      text === undefined ? this.shadow.delete(key) : this.shadow.set(key, text);
      changed = true;
    }
    this.rev = r.rev;
    if (jobsAdded) S.jobs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (first) return;
    if (!S.users.some(u => u.id === this.user.userId)) return this.signedOut('You are no longer on this team.');
    if (changed) this.stale = true;
    // Redraw only when it will not disturb someone in the middle of typing or reading a paper.
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
    if (this.stale && $('#sheet').hidden && $('#doc').hidden && $('#welcome').hidden && !typing) { this.stale = false; if (V.jobId && !jobById(V.jobId)) V.jobId = null; render(); }
  },

  setOffline(off) { if (saveFailed !== off) { saveFailed = off; if (S) render(); } },
  signedOut(msg) { this.user = null; S = null; $('#side').innerHTML = $('#top').innerHTML = $('#main').innerHTML = $('#bottom').innerHTML = ''; closeSheet(); showSignIn(); if (msg) toast(msg); },
};

/* ---------- sign in ---------- */
function showSignIn() {
  $('#welcome').innerHTML = `<div class="welcome narrow">
    <div class="brand"><span class="brand-mark" aria-hidden="true"></span><span>${APP_NAME}</span></div>
    <h1>Sign in</h1>
    <p class="muted">Use the mobile number and password for your business.</p>
    <form data-form="signin">
      ${field('Mobile number', 'phone', '', { type: 'tel', required: true, ph: '10-digit mobile' })}
      ${field('Password', 'password', '', { type: 'password', required: true })}
      <div class="actions"><button class="btn primary big" type="submit">Sign in</button></div>
    </form>
    <p class="muted gap">New here?</p>
    <div class="actions">${btn('Create my business account', 'signup', {}, 'big')}</div>
    <p class="hint gap">Forgot your password? Ask the owner of your business to set a new one for you.</p></div>`;
  $('#welcome').hidden = false;
}
ACT.signin = showSignIn;
ACT.signup = () => showWelcome();
FORM.signin = async d => {
  try {
    const r = await Sync.api('POST', '/api/login', { phone: d.phone, password: d.password });
    Sync.user = r.user;
    await Sync.open();
    hideWelcome(); V.tab = 'today'; V.jobId = null; render(); hydratePhotos();
  } catch (e) { toast(e.message); }
};

/* Create the company on the server from the three welcome questions. */
async function signUp(d, st) {
  st.users[0].phone = String(d.phone).replace(/\D/g, '').slice(-10);
  st.business.phone = st.users[0].phone;
  const records = [...Sync.snapshot(st)].map(([k, v]) => ({ ...Sync.split(k), data: JSON.parse(v) }));
  const r = await Sync.api('POST', '/api/signup', { business: d.name, owner: d.owner, phone: d.phone, password: d.password, userId: st.users[0].id, records });
  Sync.user = r.user;
  await Sync.open();
}

/* ---------- my account ---------- */
function accountSheet() {
  const u = me();
  openSheet('My account', `
    <dl class="kv"><dt>Name</dt><dd>${esc(u.name)}</dd><dt>Business</dt><dd>${esc(S.business.name)}</dd>
      <dt>Signed in with</dt><dd>${esc(Sync.user.phone)}</dd><dt>Roles</dt><dd>${u.roles.includes('owner') ? 'Owner, all roles' : u.roles.map(r => ROLES[r]).join(', ')}</dd></dl>
    <form data-form="myPassword"><h3>Change my password</h3>
      <div class="grid2">${field('Current password', 'current', '', { type: 'password', required: true })}${field('New password', 'password', '', { type: 'password', required: true })}</div>
      <div class="actions"><button class="btn" type="submit">Change password</button>${btn('Sign out', 'signOut', {}, 'danger')}</div></form>`);
}
FORM.myPassword = async d => {
  try { await Sync.api('POST', '/api/password', { current: d.current, password: d.password }); closeSheet(); toast('Password changed'); } catch (e) { toast(e.message); }
};
ACT.signOut = async () => {
  await Sync.flush();
  try { await Sync.api('POST', '/api/logout'); } catch (e) { /* signed out here either way */ }
  location.reload();
};
/* Owner gives a team member their sign-in. */
async function setLogin(userId, phone, password) {
  await Sync.flush();                         // the person must exist on the server before they can sign in
  try { await Sync.api('POST', '/api/password', { userId, phone, password }); await Sync.loadLogins(); render(); toast('Saved. They can sign in with their mobile number and this password'); }
  catch (e) { toast(e.message); }
}

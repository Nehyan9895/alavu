'use strict';
/* Setup: business profile, item catalog, team, vendors, data, first-run onboarding. */

VIEWS.setup = () => {
  const b = S.business;
  const groups = {};
  S.types.forEach(t => { (groups[t.trade] = groups[t.trade] || []).push(t); });
  const unused = Object.keys(TRADES).filter(k => !groups[k]);
  return `
  <section class="card"><header class="card-head"><h2>Business</h2>${btn('Edit', 'editBiz', {}, 'small')}</header>
    <dl class="kv">
      <dt>Name</dt><dd>${esc(b.name)}</dd><dt>Phone</dt><dd>${esc(b.phone)}</dd><dt>Address</dt><dd>${esc(b.address || 'Not set')}</dd>
      <dt>GSTIN</dt><dd>${esc(b.gstin || 'Not registered. Invoices go out without GST')}</dd>
      <dt>UPI ID</dt><dd>${esc(b.upi || 'Not set. Add it to put a payment QR on quotes')}</dd>
      <dt>Payment stages</dt><dd>${esc(b.schedule)}</dd><dt>You measure in</dt><dd>${esc(b.inputUnit)}</dd>
    </dl></section>

  <section class="card"><header class="card-head"><h2>Item types and rates</h2>${btn(icon('plus') + '<span>Item type</span>', 'editType', {}, 'small')}</header>
    <p class="hint">Each item type decides how it is measured and who makes it. Tap one to change its rate, unit or default.</p>
    ${Object.entries(groups).map(([k, ts]) => `<h3 class="group">${esc(TRADES[k] ? TRADES[k].name : 'Your own items')}</h3><div class="list">${ts.map(t => `<div class="row" role="button" tabindex="0" data-act="editType" data-id="${t.id}">
      <div class="row-main"><div class="row-title">${esc(t.name)}</div><div class="row-sub">${MODES[t.mode].split(' (')[0]} · ${money(t.rate)} per ${esc(t.unit)}${num(t.minQty) ? ` · min ${t.minQty}` : ''}${num(t.wastePct) ? ` · +${t.wastePct}% wastage` : ''}</div></div>
      <div class="row-side">${pill(FULFILL[t.fulfillment], t.fulfillment === 'inhouse' ? 'accent' : t.fulfillment === 'outsourced' ? 'warn' : 'mute')}</div></div>`).join('')}</div>`).join('')}
    ${unused.length ? `<h3 class="group">Add a ready-made trade</h3><div class="chips wrap">${unused.map(k => `<button type="button" class="chip" data-act="addTrade" data-trade="${k}">+ ${esc(TRADES[k].name)}</button>`).join('')}</div>` : ''}
  </section>

  <section class="card"><header class="card-head"><h2>Team</h2>${btn(icon('plus') + '<span>Person</span>', 'editUser', {}, 'small')}</header>
    <p class="hint">${isSolo() ? 'You hold every role, so Today shows everything in one list. Add a person to hand roles over.' : 'Each person sees the screens for their roles.'}</p>
    <div class="list">${S.users.map(u => `<div class="row" role="button" tabindex="0" data-act="editUser" data-id="${u.id}">
      <span class="avatar">${esc(initials(u.name))}</span><div class="row-main"><div class="row-title">${esc(u.name)}</div><div class="row-sub">${u.roles.includes('owner') ? 'Owner, all roles' : u.roles.map(r => ROLES[r]).join(', ') || 'No roles'}</div></div></div>`).join('')}</div>
  </section>

  <section class="card"><header class="card-head"><h2>Vendors and workshops</h2>${btn(icon('plus') + '<span>Vendor</span>', 'editVendor', {}, 'small')}</header>
    <p class="hint">Carpenters, blind makers, upholsterers and other outside workshops you send work orders to. They do not need the app.</p>
    <div class="list">${S.vendors.map(v => `<div class="row" role="button" tabindex="0" data-act="editVendor" data-id="${v.id}">
      <div class="row-main"><div class="row-title">${esc(v.name)}</div><div class="row-sub">${esc(v.phone)} · ${esc(v.makes || '')}</div></div></div>`).join('') || '<p class="empty">None saved yet.</p>'}</div>
  </section>

  <section class="card"><h2>Your data</h2>
    ${Sync.on ? `<p class="hint">Your data is kept on the server and shared with your team. Everyone sees changes within a few seconds.</p>
    <div class="actions">${btn('Export a copy', 'exportAll')}${btn('Import leads from CSV', 'importLeads')}</div></section>` : `
    <p class="hint">Everything is stored in this browser on this device, and works without internet. Export a backup to move it to another device.</p>
    <div class="actions">${btn('Export backup', 'exportAll')}<label class="btn" for="importFile">Import backup<input id="importFile" type="file" accept=".json,application/json" hidden></label>
      ${btn('Import leads from CSV', 'importLeads')}${btn('Load sample studio', 'loadDemo')}${btn('Start fresh with my business', 'onboard', {}, 'danger')}</div>
  </section>`}`;
};

/* ---------- business ---------- */
ACT.editBiz = () => {
  const b = S.business;
  openSheet('Business', `<form data-form="biz">
    ${field('Business name', 'name', b.name, { required: true })}
    <div class="grid2">${field('Phone', 'phone', b.phone, { type: 'tel' })}${field('GSTIN (optional)', 'gstin', b.gstin)}</div>
    ${field('Address', 'address', b.address)}
    ${field('UPI ID for customer payments', 'upi', b.upi, { ph: 'yourshop@bank' })}
    <div class="grid2">${field("Payment stages", "schedule", b.schedule)}${field('Quote valid for (days)', 'validDays', b.validDays, { num: true })}</div>
    ${selectField('You usually measure in', 'inputUnit', Object.keys(LEN), b.inputUnit)}
    ${textArea('Terms printed on quotes and invoices', 'terms', b.terms)}
    <label class="check" for="f-bigText"><input id="f-bigText" type="checkbox" name="bigText"${b.bigText ? ' checked' : ''}><span>Larger text and buttons</span></label>
    <div class="actions"><button class="btn primary" type="submit">Save</button></div></form>`);
};
FORM.biz = d => {
  if (!parseSchedule(d.schedule)) return toast("Payment stages must add up to 100, like: Advance 50, On completion 50");
  Object.assign(S.business, d, { validDays: num(d.validDays), bigText: !!d.bigText });
  closeSheet(); commit(); toast("Saved");
};

/* ---------- item types: the configurable unit-of-measurement engine ---------- */
const unitsFor = mode => mode === 'area' ? Object.keys(AREA_UNITS) : mode === 'linear' ? Object.keys(LINEAR_UNITS) : COUNT_UNITS;
ACT.editType = d => {
  const t = (d.id && typeById(d.id)) || { name: '', mode: 'area', unit: 'sq ft', rate: '', fulfillment: 'none', hsn: '', gst: 18, minQty: '', wastePct: '' };
  openSheet(d.id ? 'Edit item type' : 'New item type', `<form data-form="type" data-live="type" data-mode="${t.mode}">
    <input type="hidden" name="id" value="${d.id || ''}">
    ${field('Name', 'name', t.name, { required: true, ph: 'Zebra blind, vinyl plank, ridge cap' })}
    ${selectField('How it is measured', 'mode', MODES, t.mode)}
    <div class="m-area m-linear m-count">${selectField('Priced per', 'unit', unitsFor(t.mode), t.unit)}</div>
    <div class="m-custom">${field('Your unit name', 'customUnit', t.mode === 'custom' ? t.unit : '', { ph: 'cu ft, kg, panel' })}</div>
    <div class="grid2">${field('Rate per unit (₹)', 'rate', t.rate, { num: true })}${selectField('Usually made by', 'fulfillment', FULFILL, t.fulfillment)}</div>
    <div class="grid2 m-area m-linear">${field('Minimum billed per piece', 'minQty', t.minQty || '', { num: true, cls: 'm-area' })}${field('Wastage added (%)', 'wastePct', t.wastePct || '', { num: true })}</div>
    <div class="grid2">${field('HSN / SAC code', 'hsn', t.hsn)}${field('GST (%)', 'gst', t.gst, { num: true })}</div>
    <div class="actions"><button class="btn primary" type="submit">Save</button>${d.id ? btn('Delete', 'delType', { id: d.id }, 'danger') : ''}</div></form>`);
};
LIVE.type = (form, target) => {
  if (!target || target.name !== 'mode') return;
  form.dataset.mode = target.value;
  form.unit.innerHTML = unitsFor(target.value).map(u => `<option>${esc(u)}</option>`).join('');
};
FORM.type = d => {
  const unit = d.mode === 'custom' ? (d.customUnit || 'unit').trim() : d.unit;
  const v = { name: d.name.trim(), mode: d.mode, unit, rate: num(d.rate), fulfillment: d.fulfillment, hsn: d.hsn, gst: num(d.gst), minQty: d.mode === 'area' ? num(d.minQty) : 0, wastePct: d.mode === 'area' || d.mode === 'linear' ? num(d.wastePct) : 0 };
  const t = d.id && typeById(d.id);
  if (t) Object.assign(t, v); else S.types.push({ id: uid(), trade: 'own', ...v });
  closeSheet(); commit(); toast('Saved. New quotes will use it');
};
ACT.delType = d => { S.types = S.types.filter(t => t.id !== d.id); closeSheet(); commit(); toast('Item type deleted. Existing quotes keep their items'); };
ACT.addTrade = d => { S.types.push(...typesFromTrade(d.trade)); commit(); toast(TRADES[d.trade].name + ' added'); };

/* ---------- team ---------- */
ACT.editUser = d => {
  const u = (d.id && S.users.find(x => x.id === d.id)) || { name: '', phone: '', roles: [] };
  openSheet(d.id ? 'Edit person' : 'Add person', `<form data-form="user"><input type="hidden" name="id" value="${d.id || ''}">
    <div class="grid2">${field('Name', 'name', u.name, { required: true })}${field('Phone', 'phone', u.phone, { type: 'tel' })}</div>
    <div class="field"><span>Roles</span><div class="checks">${ALL_ROLES.map(r => `<label class="check" for="f-role-${r}"><input id="f-role-${r}" type="checkbox" name="role-${r}"${u.roles.includes(r) ? ' checked' : ''}><span>${ROLES[r]}</span></label>`).join('')}</div></div>
    <p class="hint">Owner / admin can see and do everything, including this Setup screen.</p>
    ${Sync.on && d.id !== S.currentUser ? field(Sync.logins[d.id] ? 'New password for their sign-in (leave empty to keep it)' : 'Password for their sign-in (8 or more characters)', 'password', '') + `<p class="hint">${Sync.logins[d.id] ? 'They can sign in with ' + esc(Sync.logins[d.id]) + '.' : 'They cannot sign in yet.'} They sign in with their mobile number and this password. Tell it to them yourself.</p>` : ''}
    <div class="actions"><button class="btn primary" type="submit">Save</button>${d.id && S.users.length > 1 ? btn('Remove person', 'delUser', { id: d.id }, 'danger') : ''}</div></form>`);
};
FORM.user = d => {
  const roles = ALL_ROLES.filter(r => d['role-' + r]);
  const u = d.id && S.users.find(x => x.id === d.id);
  const otherOwner = S.users.some(x => x.id !== d.id && x.roles.includes('owner'));
  if (!roles.includes('owner') && !otherOwner) return toast('At least one person must be Owner / admin');
  if (Sync.on && d.password && (d.password.length < 8 || String(d.phone).replace(/\D/g, '').length < 10)) return toast('To sign in they need a 10-digit mobile number and a password of 8 or more characters');
  const id = u ? u.id : uid();
  if (u) Object.assign(u, { name: d.name, phone: d.phone, roles }); else S.users.push({ id, name: d.name, phone: d.phone, roles });
  closeSheet(); commit(); toast(Sync.on && !d.password && !Sync.logins[id] && id !== S.currentUser ? 'Saved. Set a password for them when they need to sign in' : 'Saved');
  if (Sync.on && d.password) setLogin(id, d.phone, d.password);
};
ACT.delUser = d => {
  if (!S.users.some(x => x.id !== d.id && x.roles.includes('owner'))) return toast('At least one person must be Owner / admin');
  S.users = S.users.filter(x => x.id !== d.id);
  if (S.currentUser === d.id) S.currentUser = S.users.find(x => x.roles.includes('owner')).id;
  closeSheet(); commit(); toast('Person removed. Their jobs stay');
};

/* ---------- manufacturers ---------- */
ACT.editVendor = d => {
  const v = (d.id && vendorById(d.id)) || { name: '', phone: '', makes: '' };
  openSheet(d.id ? 'Edit vendor' : 'Add vendor', `<form data-form="vendor"><input type="hidden" name="id" value="${d.id || ''}">
    ${field('Name', 'name', v.name, { required: true })}${field('WhatsApp number', 'phone', v.phone, { type: 'tel' })}
    ${field('What they make', 'makes', v.makes, { ph: 'Wardrobes, sofas, blinds' })}
    <div class="actions"><button class="btn primary" type="submit">Save</button>${d.id ? btn('Delete', 'delVendor', { id: d.id }, 'danger') : ''}</div></form>`);
};
FORM.vendor = d => {
  const v = d.id && vendorById(d.id), val = { name: d.name, phone: d.phone, makes: d.makes };
  if (v) Object.assign(v, val); else S.vendors.push({ id: uid(), ...val });
  closeSheet(); commit();
};
ACT.delVendor = d => { S.vendors = S.vendors.filter(v => v.id !== d.id); closeSheet(); commit(); };

/* ---------- data ---------- */
ACT.exportAll = () => saveFile(`${APP_NAME.toLowerCase()}-backup-${todayISO()}.json`, JSON.stringify(S), 'application/json');
ACT.loadDemo = () => openSheet('Load the sample studio?', `<p>This replaces everything in this browser with the made-up sample studio. Export a backup first if you have real data.</p>
  <div class="actions">${btn('Replace with sample studio', 'loadDemoGo', {}, 'danger')}${btn('Cancel', 'closeSheet')}</div>`);
ACT.loadDemoGo = () => { seedDemo(); closeSheet(); V.tab = 'today'; V.jobId = null; commit(); toast('Sample studio loaded'); };
document.addEventListener('change', e => {
  if (e.target.id !== 'importFile' || !e.target.files[0]) return;
  const fr = new FileReader();
  fr.onload = () => {
    try { const s = JSON.parse(fr.result); if (!s.business || !Array.isArray(s.jobs)) throw 0; S = migrate(s); V.jobId = null; commit(); toast('Backup imported'); }
    catch (err) { toast('That file is not a backup from this app'); }
  };
  fr.readAsText(e.target.files[0]);
});
ACT.importLeads = () => openSheet('Import leads', `<form data-form="importLeads">
  <p class="hint">Paste rows copied from Excel or a billing app export. One customer per line: name, phone, place.</p>
  ${textArea('Customers', 'rows', '')}
  <div class="actions"><button class="btn primary" type="submit">Import</button></div></form>`);
FORM.importLeads = d => {
  const rows = d.rows.split(/\r?\n/).map(r => r.split(/\t|,/).map(c => c.trim().replace(/^"|"$/g, ''))).filter(r => r[0] && !/^name$/i.test(r[0]));
  rows.reverse().forEach(r => newJob({ name: r[0], phone: r[1] || '', place: r[2] || '', source: 'Other' }));
  closeSheet(); commit(); toast(rows.length ? `${rows.length} leads imported` : 'No rows found');
};

/* ---------- welcome: three questions, then straight into the app ---------- */
function showWelcome() {
  const first = !S;
  closeSheet();
  $('#welcome').innerHTML = `<div class="welcome">
    <div class="brand"><span class="brand-mark" aria-hidden="true"></span><span>${APP_NAME}</span></div>
    <h1>${first ? 'Welcome. Let’s set up your work book' : 'Start fresh with your business'}</h1>
    <p class="muted">Three short questions. You can change everything later.</p>
    ${first ? '' : '<p class="banner crit">This clears what is saved in this browser now. Export a backup from Setup first if you need it.</p>'}
    <form data-form="welcome">
      <fieldset><legend><span class="num">1</span>What work do you do?</legend>
        <p class="hint">Pick one or more. Each comes with ready items and sample rates.</p>
        <div class="tcards">${Object.entries(TRADES).map(([k, t]) => `<label class="tcard" for="w-${k}"><input id="w-${k}" type="checkbox" name="trade-${k}">
          <span><b>${esc(t.name)}</b><small>${t.items.slice(0, 3).map(i => esc(i[0])).join(', ')}</small></span></label>`).join('')}</div>
      </fieldset>
      <fieldset><legend><span class="num">2</span>Your business</legend>
        ${field('Business name', 'name', '', { required: true, ph: 'Laya Interiors' })}
        <div class="grid2">${field('Your name', 'owner', '', { required: true })}${field(Sync.on ? 'Mobile number (you sign in with it)' : 'Phone', 'phone', '', { type: 'tel', ph: '10-digit mobile', required: Sync.on })}</div>
        ${Sync.on ? field('Choose a password (8 or more characters)', 'password', '', { type: 'password', required: true }) : ''}
      </fieldset>
      <fieldset><legend><span class="num">3</span>Who will use it?</legend>
        <div class="tcards two">
          <label class="tcard" for="w-solo"><input id="w-solo" type="radio" name="team" value="solo" checked><span><b>Just me</b><small>One simple list of everything to do today</small></span></label>
          <label class="tcard" for="w-team"><input id="w-team" type="radio" name="team" value="team"><span><b>Me and my team</b><small>Each person sees only their own work</small></span></label>
        </div>
      </fieldset>
      <div class="actions"><button class="btn primary big" type="submit">Start using ${APP_NAME}</button>
        ${Sync.on ? btn('I already have an account', 'signin', {}, 'big') : first ? btn('Look around a sample studio first', 'sample', {}, 'big') : btn('Cancel', 'closeWelcome', {}, 'big')}</div>
    </form></div>`;
  $('#welcome').hidden = false;
}
const hideWelcome = () => { $('#welcome').hidden = true; $('#welcome').innerHTML = ''; };
ACT.onboard = () => (Sync.on && S ? toast('Not available for a shared business account') : showWelcome());
ACT.closeWelcome = hideWelcome;
ACT.sample = () => { seedDemo(); hideWelcome(); V.tab = 'today'; V.jobId = null; commit(); };
FORM.welcome = async (d, form) => {
  const trades = Object.keys(TRADES).filter(k => d['trade-' + k]);
  if (!trades.length) return toast('Pick at least one kind of work');
  const withStages = trades.find(k => TRADE_SCHEDULE[k]);
  const st = blankState({ name: d.name, owner: d.owner, phone: d.phone, ...(withStages ? { schedule: TRADE_SCHEDULE[withStages] } : {}) });
  trades.forEach(k => st.types.push(...typesFromTrade(k)));
  if (Sync.on) {
    const go = form.querySelector('[type=submit]');
    go.disabled = true;
    try { await signUp(d, st); } catch (e) { go.disabled = false; return toast(e.message); }
  } else S = st;
  hideWelcome(); V.tab = 'today'; V.jobId = null; commit();
  if (d.team === 'team') { ACT.editUser({}); toast('Add the first person who works with you'); }
  else toast(`Welcome, ${d.owner.split(' ')[0]}. Add your first lead`);
};


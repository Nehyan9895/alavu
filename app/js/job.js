'use strict';
/* One job from lead to final payment: the detail screen, its forms and its actions. */

const J = d => jobById(d.id || d.job);
const itemOf = (j, id) => j.items.find(i => i.id === id);
const editable = j => !j.order && j.leadStage !== 'lost';
const wa = (phone, text, label, cls = '', act = '', id = '') =>
  `<a class="btn ${cls}" target="_blank" rel="noopener" href="${esc(waLink(phone, text))}"${act ? ` data-act="${act}" data-id="${id}"` : ''}>${icon('chat')}<span>${label}</span></a>`;

function jobView(j) {
  const st = jobStage(j), t = jobTotals(j), c = j.customer;
  const steps = ['lead', 'visit', 'quote', 'production', 'install', 'payment'];
  const at = st === 'closed' ? steps.length : steps.indexOf(st);
  return `<article class="job">
    <header class="job-head">
      <div><h2>${esc(c.name)}</h2>
        <div class="muted">${j.ref} · ${esc(c.place || 'No place')} · ${esc(j.source)} · ${stagePill(j)}</div></div>
      <div class="actions">
        <a class="btn" href="tel:${esc(c.phone)}">${icon('phone')}<span>${esc(c.phone || 'No phone')}</span></a>
        ${c.phone ? wa(c.phone, `Hello ${c.name}, this is ${S.business.name}.`, 'WhatsApp') : ''}
      </div>
    </header>
    ${st === 'lost' ? '' : `<ol class="steps">${steps.map((s, i) => `<li class="${i < at ? 'done' : i === at ? 'now' : ''}"><span>${{ lead: 'Lead', visit: 'Visit', quote: 'Quote', production: 'Make', install: 'Install', payment: 'Paid' }[s]}</span></li>`).join('')}</ol>`}
    ${nextCard(j, st, t)}
    ${j.visit || j.quote ? itemsCard(j, t) : ''}
    ${j.order ? prodSection(j) : ''}
    ${j.order ? installCard(j) : ''}
    ${j.order ? paymentsCard(j, t) : ''}
    ${timelineCard(j)}
    ${leadCard(j)}
  </article>`;
}

/* The one thing to do next, with its button. */
function nextCard(j, st, t) {
  const id = { id: j.id };
  let title = '', body = '', acts = '';
  if (st === 'lead') {
    title = 'Next: fix a site visit';
    body = `<div class="seg static">${['new', 'contacted'].map(s => `<button type="button" class="chip${j.leadStage === s ? ' on' : ''}" data-act="leadStage" data-id="${j.id}" data-stage="${s}">${LEAD_STAGES[s]}</button>`).join('')}</div>`;
    acts = btn('Schedule visit', 'scheduleVisit', id, 'primary') + btn('Quote without a visit', 'quoteDirect', id) + btn('Mark lost', 'markLost', id, 'danger');
  } else if (st === 'visit') {
    const v = j.visit;
    title = `Site visit ${fmtDate(v.date)}${v.time ? ' at ' + fmtTime(v.time) : ''}`;
    body = `<p>${esc(userName(v.assignee))} · ${esc(v.location || c0(j))}</p><p class="hint">Add each window, wall or run you measure. The quote builds itself.</p>`;
    acts = (can('measurer', 'sales') ? btn(icon('plus') + '<span>Add measurement</span>', 'addItem', id, 'primary') + btn('Finish visit, build quote', 'completeVisit', id, j.items.length ? 'primary' : '') : '') +
      btn('Reschedule', 'scheduleVisit', id) + wa(j.customer.phone, visitMessage(j), 'Confirm on WhatsApp') + btn('Mark lost', 'markLost', id, 'danger');
  } else if (st === 'quote') {
    const sent = j.quote.status === 'sent';
    title = sent ? `Quote ${j.quote.no} sent. Waiting for the customer` : `Quote ${j.quote.no} is ready to send`;
    body = `<p class="big-num">${money(t.total)}<small> ${money(t.advance)} to confirm (${esc(scheduleOf(j)[0].label)}, ${scheduleOf(j)[0].pct}%)</small></p>`;
    acts = (j.items.length ? wa(j.customer.phone, quoteMessage(j), sent ? 'Send again' : 'Send on WhatsApp', sent ? '' : 'primary', 'quoteSent', j.id) + btn('View quote', 'doc', { id: j.id, kind: 'quote' }) : btn(icon('plus') + '<span>Add item</span>', 'addItem', id, 'primary')) +
      (j.items.length && can('sales') ? btn('Customer accepted', 'acceptQuote', id, sent ? 'primary' : '') + btn('Rejected', 'markLost', id, 'danger') : '');
  } else if (st === 'production') {
    title = `In production: ${j.items.filter(itemDone).length} of ${j.items.length} items ready`;
    body = `<p class="hint">Installation opens up when every item is ready or received.</p>`;
    if (!j.payments.length && can('accounts')) acts = btn(`Record advance ${money(t.advance)}`, 'pay', id, 'primary');
  } else if (st === 'install') {
    if (!j.install) { title = 'All items ready. Schedule the installation'; acts = btn('Schedule installation', 'scheduleInstall', id, 'primary'); }
    else { title = `Installation ${fmtDate(j.install.date)}`; body = `<p>${esc(userName(j.install.assignee))}</p>`; acts = (can('installer') ? btn('Mark installed', 'installDone', id, 'primary') : '') + btn('Reschedule', 'scheduleInstall', id); }
  } else if (st === 'payment') {
    title = `Installed. Balance to collect: ${money(t.balance)}`;
    acts = (can('accounts') ? btn('Record payment', 'pay', id, 'primary') : '') + btn('Show UPI QR', 'upi', id) + wa(j.customer.phone, reminderMessage(j), 'Send reminder');
  } else if (st === 'closed') {
    title = 'Closed. Paid in full'; body = `<p>${money(t.total)} received. Installed ${fmtDate(j.install.doneAt)}.</p>`;
    acts = btn('Invoice', 'doc', { id: j.id, kind: 'invoice' });
  } else {
    title = 'Lost'; body = j.notes ? `<p>${esc(j.notes)}</p>` : ''; acts = btn('Reopen lead', 'reopen', id);
  }
  return `<section class="card next ${st}"><h3>${title}</h3>${body}<div class="actions">${acts}</div></section>`;
}
const c0 = j => j.customer.place;

/* Measurements and prices */
function itemsCard(j, t) {
  const ed = editable(j) && can('measurer', 'sales');
  const itemRow = it => `<div class="item"${ed ? ` role="button" tabindex="0" data-act="editItem" data-id="${j.id}" data-item="${it.id}"` : ''}>
      ${it.photoId ? `<img class="thumb" alt="Photo of ${esc(it.label || it.typeName)}" data-photo="${it.photoId}">` : ''}
      <div class="item-main">
        <div class="row-title">${esc(it.typeName)} <span class="muted">${esc(it.label)}</span></div>
        <div class="dim">${dimText(it) ? esc(dimText(it)) + ' <span class="muted">=</span> ' : ''}<b>${fmtNum(calcQty(it))}</b> ${esc(it.unit)} <span class="muted">× ${money(it.rate)}</span></div>
        ${it.spec ? `<div class="spec">${esc(it.spec)}</div>` : ''}
        <div class="item-tags">${pill(FULFILL[it.fulfillment], it.fulfillment === 'inhouse' ? 'accent' : it.fulfillment === 'outsourced' ? 'warn' : 'mute')}${num(it.wastePct) ? pill(`+${it.wastePct}% wastage`, 'mute') : ''}${it.spec ? (it.approved ? pill('Client approved', 'good') : pill('Awaiting approval', 'warn') + (can('sales') ? `<button type="button" class="link" data-act="approve" data-id="${j.id}" data-item="${it.id}">Mark approved</button>` : '')) : ''}${it.notes ? `<span class="muted">${esc(it.notes)}</span>` : ''}</div>
      </div>
      <div class="item-amt">${money(itemAmount(it))}</div>
    </div>`;
  /* Room-wise estimate: items grouped under each room with its own subtotal. */
  const rooms = [...new Set(j.items.map(it => it.room || ''))];
  const rows = rooms.map(r => {
    const its = j.items.filter(it => (it.room || '') === r);
    const head = rooms.length > 1 || r ? `<div class="room"><span>${esc(r || 'Whole project')}</span><span>${money(its.reduce((s, it) => s + itemAmount(it), 0))}</span></div>` : '';
    return head + its.map(itemRow).join('');
  }).join('');
  const toApprove = j.items.filter(it => it.spec && !it.approved).length;
  return `<section class="card">
    <header class="card-head"><h3>Measurements and prices</h3>${ed ? btn(icon('plus') + '<span>Add</span>', 'addItem', { id: j.id }, 'small') : ''}</header>
    ${rows || '<p class="empty">No measurements yet.</p>'}
    ${j.items.length ? `<dl class="totals">
      <dt>Subtotal</dt><dd>${money(t.subtotal)}</dd>
      ${t.discount ? `<dt>Discount</dt><dd>- ${money(t.discount)}</dd>` : ''}
      ${t.gstOn ? `<dt>GST</dt><dd>${money(t.gst)}</dd>` : ''}
      <dt class="grand">Total</dt><dd class="grand">${money(t.total)}</dd>
      ${can() && j.order && (t.cost || t.spent) ? `<dt>Vendor cost</dt><dd>${money(t.cost)}</dd><dt>Project expenses</dt><dd>${money(t.spent)}</dd><dt>Margin before tax</dt><dd>${money(t.margin)} (${t.taxable ? Math.round(t.margin / t.taxable * 100) : 0}%)</dd>` : ''}
    </dl>
    <div class="actions">${editable(j) && can('sales') ? btn('Price and terms', 'pricing', { id: j.id }, 'small') : ''}${toApprove && j.customer.phone ? wa(j.customer.phone, approvalMessage(j), `Send ${toApprove} for approval`, 'small') : ''}${j.quote ? btn('Quote', 'doc', { id: j.id, kind: 'quote' }, 'small') : ''}${j.order ? btn('Invoice', 'doc', { id: j.id, kind: 'invoice' }, 'small') : ''}</div>` : ''}
  </section>`;
}
function prodSection(j) {
  const list = j.items.filter(it => it.fulfillment !== 'none');
  if (!list.length) return `<section class="card"><h3>Production</h3><p class="empty">Nothing to make for this order. It goes straight to installation.</p></section>`;
  const outs = list.filter(it => it.fulfillment === 'outsourced');
  return `<section class="card"><header class="card-head"><h3>Production</h3>${outs.length ? btn('Work order', 'doc', { id: j.id, kind: 'workorder' }, 'small') : ''}</header>
    <div class="pgrid">${list.map(it => itemDone(it)
      ? `<div class="pcard done"><div class="pcard-top"><div><strong>${esc(it.typeName)}</strong> <span class="muted">${esc(it.label)}</span></div>${prodPill(it)}</div>${it.fulfillment === 'outsourced' ? `<div class="pcard-meta"><span>${esc((vendorById(it.prod.vendorId) || {}).name || '')} · cost ${it.prod.cost ? money(it.prod.cost) : 'not entered'}</span>${btn('Edit cost', 'prodEdit', { id: j.id, item: it.id }, 'small')}</div>` : ''}</div>`
      : prodCard(j, it)).join('')}</div></section>`;
}
function installCard(j) {
  const i = j.install;
  if (!i) return '';
  return `<section class="card"><h3>Installation</h3>
    <p>${i.status === 'done' ? `Installed ${fmtDate(i.doneAt)} at ${new Date(i.doneAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : `Scheduled for ${fmtDate(i.date)}`} · ${esc(userName(i.assignee))}</p>
    ${i.note ? `<p class="note">${esc(i.note)}</p>` : ''}
    ${i.photoId ? `<img class="photo" alt="Completed installation" data-photo="${i.photoId}">` : ''}</section>`;
}
function paymentsCard(j, t) {
  const pct = t.total ? Math.min(100, Math.round(t.paid / t.total * 100)) : 0;
  return `<section class="card">
    <header class="card-head"><h3>Payments</h3><span class="muted">${j.order.invNo}</span></header>
    <div class="paybar"><span style="width:${pct}%"></span></div>
    <dl class="totals three"><dt>Order total</dt><dd>${money(t.total)}</dd><dt>Received</dt><dd class="good-text">${money(t.paid)}</dd><dt class="grand">Balance</dt><dd class="grand ${t.balance > 0.5 ? 'crit-text' : ''}">${money(t.balance)}</dd></dl>
    <ol class="ms">${milestones(j).map(m => `<li class="${m.due < 0.5 ? 'paid' : m.got > 0 ? 'part' : ''}"><span>${esc(m.label)} <small>${m.pct}%</small></span><span>${m.due < 0.5 ? 'Paid' : m.got > 0 ? `${money(m.due)} left` : 'Due'}</span><strong>${money(m.amount)}</strong></li>`).join('')}</ol>
    ${j.payments.map(p => `<div class="pay"><span>${fmtDate(p.at)} · ${esc(p.method)}${p.note ? ' · ' + esc(p.note) : ''}</span><strong>${money(p.amount)}</strong>${can('accounts') ? `<button type="button" class="link" data-act="delPay" data-id="${j.id}" data-pay="${p.id}">Remove</button>` : ''}</div>`).join('')}
    <div class="actions">
      ${can('accounts') && t.balance > 0.5 ? btn('Record payment', 'pay', { id: j.id }, 'primary') : ''}
      ${t.balance > 0.5 ? btn('UPI QR', 'upi', { id: j.id }) + wa(j.customer.phone, reminderMessage(j), 'Reminder') : ''}
      ${btn('Invoice', 'doc', { id: j.id, kind: 'invoice' })}
    </div></section>`;
}
function leadCard(j) {
  const c = j.customer;
  return `<section class="card"><header class="card-head"><h3>Customer</h3>${can('sales') ? btn('Edit', 'editLead', { id: j.id }, 'small') : ''}</header>
    <dl class="kv">
      <dt>Phone</dt><dd>${esc(c.phone || 'Not given')}</dd>
      <dt>Place</dt><dd>${esc(c.place || 'Not given')}</dd>
      ${c.address ? `<dt>Address</dt><dd>${esc(c.address)}</dd>` : ''}
      <dt>Source</dt><dd>${esc(j.source)}</dd>
      ${j.preferredDate ? `<dt>Preferred date</dt><dd>${fmtDate(j.preferredDate, true)}</dd>` : ''}
      <dt>Enquiry</dt><dd>${fmtDate(j.createdAt, true)}</dd>
      ${j.notes ? `<dt>Notes</dt><dd>${esc(j.notes)}</dd>` : ''}
    </dl></section>`;
}

/* ---------- lead ---------- */
function leadSheet(j) {
  const c = j ? j.customer : {};
  openSheet(j ? 'Edit customer' : 'New lead', `<form data-form="lead">
    <input type="hidden" name="id" value="${j ? j.id : ''}">
    ${field('Customer name', 'name', c.name, { required: true })}
    <div class="grid2">${field('Phone', 'phone', c.phone, { type: 'tel', ph: '10-digit mobile' })}${field('Place', 'place', c.place, { ph: 'Area or town' })}</div>
    ${field('Address (optional)', 'address', c.address)}
    <div class="grid2">${selectField('Source', 'source', SOURCES, j ? j.source : 'Referral')}${field('Preferred visit date', 'preferredDate', j ? j.preferredDate : '', { type: 'date' })}</div>
    ${textArea('Notes', 'notes', j ? j.notes : '')}
    <div class="actions"><button class="btn primary" type="submit">${j ? 'Save' : 'Add lead'}</button></div>
  </form>`);
}
ACT.newLead = () => leadSheet(null);
ACT.editLead = d => leadSheet(J(d));
FORM.lead = d => {
  let j = d.id && jobById(d.id);
  if (j) { Object.assign(j.customer, { name: d.name, phone: d.phone, place: d.place, address: d.address }); Object.assign(j, { source: d.source, preferredDate: d.preferredDate, notes: d.notes }); }
  else { j = newJob(d); V.jobId = j.id; }
  closeSheet(); commit(); toast(d.id ? 'Saved' : 'Lead added');
};
ACT.leadStage = d => { J(d).leadStage = d.stage; commit(); };
ACT.markLost = d => { const j = J(d); j.leadStage = 'lost'; if (j.quote) j.quote.status = 'rejected'; commit(); toast('Marked as lost'); };
ACT.reopen = d => { const j = J(d); j.leadStage = j.visit ? 'visit_scheduled' : 'contacted'; if (j.quote) j.quote.status = 'draft'; commit(); };

/* ---------- visit ---------- */
ACT.scheduleVisit = d => {
  const j = J(d), v = j.visit || {};
  openSheet('Schedule site visit', `<form data-form="visit">
    <input type="hidden" name="id" value="${j.id}">
    <p class="hint">${esc(j.customer.name)} · ${esc(j.customer.place)}</p>
    <div class="grid2">${field('Date', 'date', v.date || j.preferredDate || todayISO(), { type: 'date', required: true })}${field('Time', 'time', v.time || '10:00', { type: 'time' })}</div>
    ${selectField('Who will measure', 'assignee', Object.fromEntries(usersWith('measurer').map(u => [u.id, u.name])), v.assignee || me().id)}
    ${field('Location', 'location', v.location || j.customer.address || j.customer.place)}
    <div class="actions"><button class="btn primary" type="submit">Save visit</button></div>
  </form>`);
};
FORM.visit = d => {
  const j = jobById(d.id);
  j.visit = { ...(j.visit || {}), date: d.date, time: d.time, assignee: d.assignee, location: d.location, status: 'pending' };
  j.leadStage = 'visit_scheduled';
  closeSheet(); V.jobId = j.id; commit(); toast('Visit scheduled for ' + fmtDate(d.date));
};
ACT.completeVisit = d => {
  const j = J(d);
  if (!j.items.length) return toast('Add at least one measurement first');
  j.visit.status = 'completed'; j.visit.completedAt = new Date().toISOString();
  ensureQuote(j); commit(); toast(`Visit completed. Quote ${j.quote.no} is ready`);
};
ACT.quoteDirect = d => { const j = J(d); ensureQuote(j); j.leadStage = 'contacted'; commit(); };

/* ---------- measurement line item: the form follows the item type's calculation mode ---------- */
let draft = null;
function itemSheet(j, it) {
  if (!S.types.length) return toast('Add item types in Setup first');
  draft = it ? { ...it } : itemFromType(S.types[0]);
  const groups = {};
  S.types.forEach(t => { (groups[t.trade] = groups[t.trade] || []).push(t); });
  const opts = Object.entries(groups).map(([k, ts]) => `<optgroup label="${esc(TRADES[k] ? TRADES[k].name : 'Other')}">${ts.map(t => `<option value="${t.id}"${t.id === draft.typeId ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>`).join('');
  openSheet(it ? 'Edit measurement' : 'Add measurement', `<form data-form="item" data-live="item" data-mode="${draft.mode}">
    <input type="hidden" name="job" value="${j.id}"><input type="hidden" name="item" value="${it ? it.id : ''}">
    <label class="field" for="f-typeId"><span>Item type</span><select id="f-typeId" name="typeId">${opts}</select></label>
    <div class="grid2">${field('Room', 'room', draft.room, { ph: 'Living room', list: 'rooms' })}${field('Position (optional)', 'label', draft.label, { ph: 'Window, north wall' })}</div>
    <datalist id="rooms">${['Living room', 'Master bedroom', 'Bedroom 2', 'Kids room', 'Kitchen', 'Dining', 'Balcony', 'Study', 'Office cabin', 'Roof, front slope', 'Roof, rear slope'].map(r => `<option value="${r}">`).join('')}</datalist>
    <div class="dims m-area">${field('Width', 'w', draft.w, { num: true })}<span class="x" aria-hidden="true">×</span>${field('Height', 'h', draft.h, { num: true })}</div>
    <div class="dims m-linear">${field('Length', 'len', draft.len, { num: true })}</div>
    <div class="grid2 m-area m-linear">${selectField('Measured in', 'inputUnit', Object.keys(LEN), draft.inputUnit)}${field('How many the same', 'count', draft.count, { num: true })}</div>
    <div class="dims m-count m-custom">${field('Quantity', 'qty', draft.qty, { num: true })}</div>
    <div class="grid2">${field('Rate per unit (₹)', 'rate', draft.rate, { num: true })}${selectField('Made by', 'fulfillment', FULFILL, draft.fulfillment)}</div>
    <output class="calc" id="calc" for="f-w f-h f-len f-qty f-rate"></output>
    ${field('Material, finish or colour chosen (optional)', 'spec', draft.spec, { ph: 'Walnut laminate, matt' })}
    <label class="check" for="f-approved"><input id="f-approved" type="checkbox" name="approved"${draft.approved ? ' checked' : ''}><span>Client has approved this selection</span></label>
    ${field('Note for the workshop (optional)', 'notes', draft.notes)}
    <label class="field file" for="f-photo"><span>${icon('camera')} Photo ${draft.photoId ? '(replace)' : '(optional)'}</span><input id="f-photo" name="photo" type="file" accept="image/*" capture="environment"></label>
    ${draft.photoId ? `<img class="photo" alt="Current photo" data-photo="${draft.photoId}">` : ''}
    <div class="actions"><button class="btn primary" type="submit">${it ? 'Save' : 'Add to quote'}</button>
      ${it ? btn('Remove item', 'delItem', { id: j.id, item: it.id }, 'danger') : `<button class="btn" type="submit" name="again" value="1">Save and add another</button>`}</div>
  </form>`);
  LIVE.item($('#sheet form'), null);
}
LIVE.item = (form, target) => {
  if (target && target.name === 'typeId') {
    const t = typeById(target.value);
    Object.assign(draft, { typeId: t.id, typeName: t.name, mode: t.mode, unit: t.unit, hsn: t.hsn, gst: t.gst, minQty: t.minQty || 0, wastePct: t.wastePct || 0 });
    form.rate.value = t.rate; form.fulfillment.value = t.fulfillment; form.dataset.mode = t.mode;
  }
  for (const k of ['w', 'h', 'len', 'qty', 'count', 'rate', 'inputUnit', 'fulfillment', 'room', 'label', 'spec', 'notes']) draft[k] = form.elements[k].value;
  draft.approved = form.elements.approved.checked;
  const q = calcQty(draft);
  const min = draft.mode === 'area' && num(draft.minQty) && q > 0 && q <= num(draft.minQty) * (num(draft.count) || 1) + 0.001 ? ` (minimum ${draft.minQty} ${draft.unit} each)` : '';
  $('#calc').innerHTML = `<span><b>${fmtNum(q)}</b> ${esc(draft.unit)}${min}${num(draft.wastePct) ? ` incl. ${draft.wastePct}% wastage` : ''} × ${money(draft.rate)}</span><strong>${money(itemAmount(draft))}</strong>`;
  form.querySelector('[for="f-qty"] span').textContent = `Quantity (${draft.unit})`;
};
ACT.addItem = d => itemSheet(J(d), null);
ACT.editItem = d => itemSheet(J(d), itemOf(J(d), d.item));
ACT.delItem = d => { const j = J(d); j.items = j.items.filter(i => i.id !== d.item); closeSheet(); commit(); toast('Item removed'); };
FORM.item = async (d, form, submitter) => {
  const j = jobById(d.job);
  if (calcQty(draft) <= 0) return toast('Enter the measurement first');
  const again = !!submitter && submitter.name === 'again';
  const file = form.photo.files[0];
  if (file) { try { draft.photoId = draft.photoId || uid(); Photos.put(draft.photoId, await shrinkImage(file)); } catch (e) { toast('Could not read that photo'); } }
  const i = j.items.findIndex(x => x.id === d.item);
  if (i >= 0) j.items[i] = draft; else j.items.push(draft);
  closeSheet(); commit(); toast('Saved');
  if (again) itemSheet(j, null);
};

/* ---------- quote ---------- */
ACT.pricing = d => {
  const j = J(d);
  openSheet('Price and terms', `<form data-form="pricing"><input type="hidden" name="id" value="${j.id}">
    ${field('Discount (₹)', 'discount', j.discount || '', { num: true })}
    ${field('Payment stages for this project', 'schedule', scheduleText(scheduleOf(j)))}
    <p class="hint">Write each stage and its share, separated by commas. The shares must add up to 100.</p>
    ${field('Handover target date (optional)', 'dueDate', j.dueDate || '', { type: 'date' })}
    ${S.business.gstin ? `<label class="check" for="f-gstOn"><input id="f-gstOn" type="checkbox" name="gstOn"${j.gstOn ? ' checked' : ''}><span>Add GST on top of these rates</span></label>` : '<p class="hint">Add your GSTIN in Setup to charge GST.</p>'}
    <div class="actions"><button class="btn primary" type="submit">Save</button></div></form>`);
};
FORM.pricing = d => {
  const j = jobById(d.id), sch = parseSchedule(d.schedule);
  if (!sch) return toast('Payment stages must add up to 100, like: Advance 50, On completion 50');
  j.discount = num(d.discount); j.gstOn = !!d.gstOn; j.schedule = sch; j.dueDate = d.dueDate;
  closeSheet(); commit();
};
ACT.approve = d => { itemOf(J(d), d.item).approved = true; commit(); toast('Marked as approved by the client'); };

function timelineCard(j) {
  const t = todayISO(), ev = timeline(j);
  return `<section class="card"><h3>Timeline</h3><ol class="tl">${ev.map(e =>
    `<li class="${e.date > t ? 'future' : ''}"><time>${fmtDate(e.date)}</time><span>${esc(e.text)}</span></li>`).join('')}</ol></section>`;
}
ACT.quoteSent = d => { const j = J(d); if (j.quote.status !== 'sent') { j.quote.status = 'sent'; j.quote.sentAt = new Date().toISOString(); setTimeout(commit, 50); } };
ACT.acceptQuote = d => {
  const j = J(d);
  confirmOrder(j); V.jobId = j.id; commit();
  toast(`Order confirmed. Invoice ${j.order.invNo}`);
  if (can('accounts')) ACT.pay({ id: j.id });
};

/* ---------- production ---------- */
ACT.prodNext = d => {
  const j = J(d), it = itemOf(j, d.item);
  advanceItem(it); commit();
  toast(allItemsReady(j) ? 'All items ready. This order can be installed' : `${it.typeName}: ${PROD_LABEL[it.prod.status].toLowerCase()}`);
};
ACT.prodEdit = d => {
  const j = J(d), it = itemOf(j, d.item);
  openSheet('Vendor and cost', `<form data-form="prod"><input type="hidden" name="id" value="${j.id}"><input type="hidden" name="item" value="${it.id}">
    <p class="hint">${esc(it.typeName)} ${esc(it.label)} · you charge ${money(itemAmount(it))}</p>
    ${S.vendors.length ? selectField('Vendor', 'vendorId', { '': 'Not chosen', ...Object.fromEntries(S.vendors.map(v => [v.id, v.name])) }, it.prod.vendorId) : '<p class="hint">Save vendors in Setup to pick them here.</p>'}
    ${field('Their price for this item (₹)', 'cost', it.prod.cost || '', { num: true })}
    <label class="check" for="f-vendorPaid"><input id="f-vendorPaid" type="checkbox" name="vendorPaid"${it.prod.vendorPaid ? ' checked' : ''}><span>Already paid to the vendor</span></label>
    <div class="actions"><button class="btn primary" type="submit">Save</button></div></form>`);
};
FORM.prod = d => {
  const it = itemOf(jobById(d.id), d.item);
  Object.assign(it.prod, { vendorId: d.vendorId || '', cost: num(d.cost), vendorPaid: !!d.vendorPaid });
  closeSheet(); commit();
};

/* ---------- installation ---------- */
ACT.scheduleInstall = d => {
  const j = J(d), i = j.install || {};
  openSheet('Schedule installation', `<form data-form="install"><input type="hidden" name="id" value="${j.id}">
    <p class="hint">${esc(j.customer.name)} · ${esc(j.customer.place)} · ${j.items.length} items</p>
    ${field('Date', 'date', i.date || addDays(1), { type: 'date', required: true })}
    ${selectField('Installer', 'assignee', Object.fromEntries(usersWith('installer').map(u => [u.id, u.name])), i.assignee || me().id)}
    <div class="actions"><button class="btn primary" type="submit">Save</button></div></form>`);
};
FORM.install = d => { const j = jobById(d.id); j.install = { date: d.date, assignee: d.assignee, status: 'scheduled' }; closeSheet(); commit(); toast('Installation scheduled for ' + fmtDate(d.date)); };
ACT.installDone = d => {
  const j = J(d);
  openSheet('Confirm installation', `<form data-form="installDone"><input type="hidden" name="id" value="${j.id}">
    <p class="hint">${esc(j.customer.name)} · the time is saved automatically.</p>
    <label class="field file" for="f-photo"><span>${icon('camera')} Photo of finished work (optional)</span><input id="f-photo" name="photo" type="file" accept="image/*" capture="environment"></label>
    ${field('Note (optional)', 'note', '')}
    <div class="actions"><button class="btn primary" type="submit">${icon('check')}<span>Installed</span></button></div></form>`);
};
FORM.installDone = async (d, form) => {
  const j = jobById(d.id), file = form.photo.files[0];
  Object.assign(j.install, { status: 'done', doneAt: new Date().toISOString(), note: d.note });
  if (file) { try { j.install.photoId = uid(); Photos.put(j.install.photoId, await shrinkImage(file)); } catch (e) { j.install.photoId = ''; } }
  closeSheet(); commit(); toast('Installation confirmed. Ready for final billing');
};

/* ---------- payments: one tap, since this is the only record that money arrived ---------- */
ACT.pay = d => {
  const j = J(d), t = jobTotals(j);
  const due = milestones(j).filter(m => m.due >= 0.5);
  const suggest = jobStage(j) !== 'payment' && due.length ? due[0].due : Math.max(0, t.balance);
  openSheet(j.payments.length ? 'Record payment' : 'Record advance', `<form data-form="pay"><input type="hidden" name="id" value="${j.id}">
    <p class="hint">${esc(j.customer.name)} · total ${money(t.total)} · balance ${money(t.balance)}</p>
    ${field('Amount received (₹)', 'amount', Math.round(suggest), { num: true, required: true, cls: 'big' })}
    <div class="quick">${due.slice(0, 2).map(m => btn(`${esc(m.label)} ${money(m.due)}`, 'payAmt', { v: Math.round(m.due) }, 'small')).join('')}${btn(`Full balance ${money(t.balance)}`, 'payAmt', { v: Math.round(t.balance) }, 'small')}</div>
    <div class="field"><span>Paid by</span>${radios('method', ['UPI', 'Cash', 'Bank transfer', 'Card', 'Cheque'], 'UPI')}</div>
    ${field('Note (optional)', 'note', '')}
    <div class="actions"><button class="btn primary" type="submit">${icon('check')}<span>Mark received</span></button>${S.business.upi ? btn('Show UPI QR', 'upi', { id: j.id }) : ''}</div></form>`);
};
ACT.payAmt = d => { $('#f-amount').value = d.v; };
FORM.pay = d => {
  const j = jobById(d.id);
  if (num(d.amount) <= 0) return toast('Enter the amount received');
  j.payments.push({ id: uid(), amount: num(d.amount), method: d.method || 'UPI', note: d.note, at: new Date().toISOString(), by: me().id });
  closeSheet(); commit();
  const b = jobTotals(j).balance;
  toast(b > 0.5 ? `${money(d.amount)} received. Balance ${money(b)}` : `${money(d.amount)} received. Paid in full`);
};
ACT.delPay = d => { const j = J(d); j.payments = j.payments.filter(p => p.id !== d.pay); commit(); toast('Payment removed'); };

function qrSvg(text) {
  try { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
  catch (e) { return ''; }
}
ACT.upi = d => {
  const j = J(d), t = jobTotals(j), b = S.business;
  if (!b.upi) return openSheet('UPI payment', `<p>Add your shop's UPI ID in Setup. The QR pays straight into your own account.</p><div class="actions">${btn('Open Setup', 'goClose', { tab: 'setup' }, 'primary')}</div>`);
  const amount = !j.payments.length && j.order && jobStage(j) !== 'payment' || !j.order ? t.advance : Math.max(0, t.balance);
  const link = upiLink(j, amount);
  openSheet('Scan to pay by UPI', `<div class="qr-wrap"><div class="qr">${qrSvg(link)}</div>
    <div class="big-num">${money(amount)}</div><p>${esc(b.name)}<br><strong>${esc(b.upi)}</strong></p>
    <p class="hint">Money goes directly to your UPI ID. ${APP_NAME} never touches it, so mark the payment received yourself once it arrives.</p></div>
    <div class="actions">${btn('Copy UPI ID', 'copy', { text: b.upi })}${j.order && can('accounts') ? btn('Mark received', 'pay', { id: j.id }, 'primary') : ''}</div>`);
};
ACT.copy = d => copyText(d.text);

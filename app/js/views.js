'use strict';
/* Tab screens: Today, Leads, Visits, Orders, Production, Installation, Accounts, Dashboard. */

/* A person who is not the owner sees only the visits and installations given to them (or to nobody). */
const mineOnly = (list, key) => me().roles.includes('owner') ? list : list.filter(j => !j[key].assignee || j[key].assignee === me().id);
const visitSub = j => `${fmtDate(j.visit.date)}${j.visit.time ? ', ' + fmtTime(j.visit.time) : ''} · ${esc(userName(j.visit.assignee))}`;
const installSub = j => `${fmtDate(j.install.date)} · ${esc(userName(j.install.assignee))} · ${j.items.length} item${j.items.length > 1 ? 's' : ''}`;
const readyCount = j => `${j.items.filter(itemDone).length} of ${j.items.length} items ready`;
const overdue = d => d < todayISO() ? ' <span class="late">overdue</span>' : '';
const searchBox = () => `<div class="search" data-live="search"><input id="q" type="search" placeholder="Search name, phone or place" aria-label="Search"></div>`;

/* ---------- Today: one merged list, like the page of a notebook ---------- */
VIEWS.today = () => {
  const b = buckets(), out = [];
  const outstanding = S.jobs.filter(j => j.order).reduce((s, j) => s + Math.max(0, jobTotals(j).balance), 0);
  const d = new Date();
  out.push(`<div class="hello">
    <div><div class="hello-date">${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}</div>
    <div class="hello-sub">${isSolo() ? 'Everything that needs you today, in one list.' : `${esc(me().name)} · ${me().roles.includes('owner') ? 'all roles' : me().roles.map(r => ROLES[r]).join(', ')}`}</div></div>
  </div>`);
  if (S.demo) out.push(`<div class="banner">Sample studio with made-up clients. Try anything. ${btn('Set up my business', 'onboard', {}, 'small')}</div>`);
  if (!S.demo && can() && !S.business.upi) out.push(`<div class="banner">Add your UPI ID so every quote carries a payment QR. ${btn('Add UPI ID', 'editBiz', {}, 'small')}</div>`);
  out.push(`<div class="quick-row">
    ${can('sales') ? `<button type="button" class="qa" data-act="newLead">${icon('leads')}<span>New lead</span></button>` : ''}
    ${can('sales') ? `<button type="button" class="qa" data-act="go" data-tab="orders">${icon('orders')}<span>Projects</span></button>` : ''}
    ${can('accounts') ? `<button type="button" class="qa" data-act="addExpense">${icon('accounts')}<span>Add expense</span></button>` : ''}
    ${can('workshop') ? `<button type="button" class="qa" data-act="go" data-tab="production">${icon('production')}<span>Production</span></button>` : ''}
  </div>`);
  const base = out.length;

  if (can('measurer')) {
    const v = mineOnly(b.visitsDue, 'visit');
    out.push(section('Site visits', v.map(j => jobRow(j, { sub: visitSub(j) + overdue(j.visit.date), side: pill('Measure', 'info'), action: btn('Open', 'openJob', { id: j.id }, 'small') }))));
  }
  if (can('sales')) {
    out.push(section('Leads to follow up', b.followUp.map(j => jobRow(j, { sub: `${LEAD_STAGES[j.leadStage]} · ${esc(j.source)} · ${fmtDate(j.createdAt)}`, side: '', action: btn('Schedule visit', 'scheduleVisit', { id: j.id }, 'small') }))));
    out.push(section('Quotes to send', b.quotesDraft.map(j => jobRow(j, { sub: `${j.quote.no} · ${j.items.length} items`, side: `<strong>${money(jobTotals(j).total)}</strong>` }))));
    out.push(section('Waiting for the customer', b.quotesSent.map(j => jobRow(j, { sub: `${j.quote.no} · sent ${fmtDate(j.quote.sentAt || j.quote.date)}`, side: `<strong>${money(jobTotals(j).total)}</strong>`, action: btn('Accepted', 'acceptQuote', { id: j.id }, 'small') }))));
  }
  if (can('accounts')) {
    out.push(section('Advance to collect', b.advanceDue.map(j => jobRow(j, { sub: `${j.order.invNo} · order confirmed ${fmtDate(j.order.at)}`, side: `<strong>${money(jobTotals(j).advance)}</strong>`, action: btn('Record', 'pay', { id: j.id }, 'small') }))));
  }
  if (can('workshop')) {
    out.push(section('In production', b.production.map(j => jobRow(j, { sub: readyCount(j), side: pill('Production', 'accent') }))));
  }
  if (can('installer', 'sales')) {
    out.push(section('Ready to install, not scheduled', b.toSchedule.map(j => jobRow(j, { sub: `${j.items.length} items ready`, side: '', action: btn('Schedule', 'scheduleInstall', { id: j.id }, 'small') }))));
  }
  if (can('installer')) {
    const i = mineOnly(b.installsDue, 'install');
    out.push(section('Installations', i.map(j => jobRow(j, { sub: installSub(j) + overdue(j.install.date), side: '', action: btn('Mark installed', 'installDone', { id: j.id }, 'small') }))));
  }
  if (can('accounts')) {
    out.push(section('Balance to collect', b.balanceDue.map(j => jobRow(j, { sub: `${j.order.invNo} · installed ${fmtDate(j.install.doneAt)}`, side: `<strong class="crit-text">${money(jobTotals(j).balance)}</strong>`, action: btn('Record', 'pay', { id: j.id }, 'small') }))));
  }
  const next = [
    ...(can('measurer') ? mineOnly(b.visitsLater, 'visit').map(j => jobRow(j, { sub: 'Visit · ' + visitSub(j), side: '' })) : []),
    ...(can('installer') ? mineOnly(b.installsLater, 'install').map(j => jobRow(j, { sub: 'Installation · ' + installSub(j), side: '' })) : []),
  ];
  if (!out.slice(base).join('')) out.push(`<p class="empty big">Nothing is waiting on you. ${can('sales') ? 'Add a lead to start a job.' : ''}</p>`);
  out.push(section('Coming up', next));
  if (can('accounts')) out.push(`<p class="foot-note">Outstanding across all open orders: <strong>${money(outstanding)}</strong></p>`);
  return out.join('');
};

/* ---------- Leads ---------- */
VIEWS.leads = () => {
  const f = V.filter.leads;
  const open = j => ['new', 'contacted', 'visit_scheduled'].includes(j.leadStage) && !j.quote;
  const list = S.jobs.filter(j => f === 'all' ? true : f === 'open' ? open(j) : j.leadStage === f && (f !== 'visit_scheduled' || !j.quote));
  const n = k => S.jobs.filter(j => j.leadStage === k).length;
  return `${chips('leads', { open: 'Open', new: `New ${n('new')}`, contacted: `Contacted ${n('contacted')}`, visit_scheduled: 'Visit scheduled', converted: `Converted ${n('converted')}`, lost: `Lost ${n('lost')}`, all: 'All' }, f)}
    ${searchBox()}
    ${section('', list.map(j => jobRow(j, {
      sub: `${esc(j.customer.phone)} · ${esc(j.source)} · ${fmtDate(j.createdAt)}`,
      side: pill(LEAD_STAGES[j.leadStage], { new: 'warn', contacted: 'info', visit_scheduled: 'accent', converted: 'good', lost: 'mute' }[j.leadStage]),
    })), { empty: 'No leads here yet. Use New lead to add one.' })}`;
};

/* ---------- Visits ---------- */
VIEWS.visits = () => {
  const b = buckets();
  const done = S.jobs.filter(j => j.visit && j.visit.status === 'completed').slice(0, 12);
  return section('Today and overdue', mineOnly(b.visitsDue, 'visit').map(j => jobRow(j, { sub: visitSub(j) + overdue(j.visit.date), side: pill('Pending', 'warn'), action: btn('Measure', 'openJob', { id: j.id }, 'small') })), { empty: 'No visits due today.' }) +
    section('Upcoming', mineOnly(b.visitsLater, 'visit').map(j => jobRow(j, { sub: visitSub(j), side: pill('Pending', 'warn') }))) +
    section('Completed', done.map(j => jobRow(j, { sub: `${visitSub(j)} · ${j.items.length} items measured`, side: pill('Completed', 'good') })));
};

/* ---------- Orders (quotes and everything after) ---------- */
VIEWS.orders = () => {
  const f = V.filter.orders;
  const list = S.jobs.filter(j => (j.quote || j.order) && (f === 'all' ? jobStage(j) !== 'lost' : jobStage(j) === f));
  return `${chips('orders', { all: 'All', quote: 'Quotes', production: 'Production', install: 'Installation', payment: 'Balance due', closed: 'Closed' }, f)}
    ${searchBox()}
    ${section('', list.map(j => { const t = jobTotals(j); return jobRow(j, {
      sub: `${j.order ? j.order.invNo : j.quote.no} · ${money(t.total)}${j.order && t.balance > 0 ? ` · balance ${money(t.balance)}` : ''}`,
    }); }), { empty: 'Nothing here yet. A quote appears once a site visit is completed.' })}`;
};

/* ---------- Production ---------- */
function prodCard(j, it) {
  const f = PROD_FLOW[it.fulfillment], i = f.indexOf(it.prod.status);
  const nextLabel = { in_progress: 'Start work', ready: 'Mark ready', sent: 'Mark sent', in_production: 'In production', received: 'Mark received' }[f[i + 1]];
  const v = vendorById(it.prod.vendorId);
  const out = it.fulfillment === 'outsourced';
  return `<div class="pcard">
    <div class="pcard-top"><div><strong>${esc(it.typeName)}</strong> <span class="muted">${esc(it.label)}</span></div>${prodPill(it)}</div>
    <div class="dim">${esc(dimText(it) || fmtNum(calcQty(it)) + ' ' + it.unit)}<span class="muted"> = ${fmtNum(calcQty(it))} ${esc(it.unit)}</span></div>
    ${it.notes ? `<div class="note">${esc(it.notes)}</div>` : ''}
    <div class="pcard-meta"><button type="button" class="link" data-act="openJob" data-id="${j.id}">${esc(j.customer.name)} · ${j.ref}</button>
      ${out ? `<span>${v ? esc(v.name) : 'No vendor chosen'} · cost ${it.prod.cost ? money(it.prod.cost) : 'not entered'}</span>` : ''}</div>
    <div class="actions">
      ${nextLabel ? btn(nextLabel, 'prodNext', { id: j.id, item: it.id }, 'primary small') : ''}
      ${out ? btn('Vendor and cost', 'prodEdit', { id: j.id, item: it.id }, 'small') : ''}
      ${out ? `<a class="btn small" target="_blank" rel="noopener" href="${esc(waLink(v ? v.phone : '', workOrderMessage(j, [it])))}">Send work order</a>` : ''}
    </div>
  </div>`;
}
VIEWS.production = () => {
  const open = [];
  S.jobs.filter(j => j.order).forEach(j => j.items.forEach(it => { if (!itemDone(it)) open.push([j, it]); }));
  const inh = open.filter(([, it]) => it.fulfillment === 'inhouse'), outs = open.filter(([, it]) => it.fulfillment === 'outsourced');
  const col = (title, hint, list) => `<section class="sec"><header class="sec-head"><h2>${title}</h2><span class="count">${list.length}</span></header>
    <p class="hint">${hint}</p><div class="pgrid">${list.map(([j, it]) => prodCard(j, it)).join('') || '<p class="empty">Nothing waiting.</p>'}</div></section>`;
  return `<div class="two-col">${col('Own workshop', 'Pending, then in progress, then ready.', inh)}${can('sales', 'accounts') || me().roles.includes('owner') ? col('With vendors', 'Sent, in production, then received. Enter the cost to see your margin.', outs) : ''}</div>`;
};

/* ---------- Installation ---------- */
VIEWS.installs = () => {
  const b = buckets();
  const done = S.jobs.filter(j => j.install && j.install.status === 'done').slice(0, 10);
  return section('Ready to install, not scheduled', b.toSchedule.map(j => jobRow(j, { sub: `${j.items.length} items ready`, side: '', action: btn('Schedule', 'scheduleInstall', { id: j.id }, 'small') }))) +
    section('Today and overdue', mineOnly(b.installsDue, 'install').map(j => jobRow(j, { sub: installSub(j) + overdue(j.install.date), side: '', action: btn('Mark installed', 'installDone', { id: j.id }, 'small') })), { empty: 'No installations due today.' }) +
    section('Upcoming', mineOnly(b.installsLater, 'install').map(j => jobRow(j, { sub: installSub(j), side: pill('Scheduled', 'accent') }))) +
    section('Completed', done.map(j => jobRow(j, { sub: `Installed ${fmtDate(j.install.doneAt)} by ${esc(userName(j.install.assignee))}`, side: pill('Done', 'good') })));
};

/* ---------- Accounts ---------- */
const allPayments = () => S.jobs.flatMap(j => j.payments.map(p => ({ ...p, job: j }))).sort((a, b) => b.at.localeCompare(a.at));
VIEWS.accounts = () => {
  const b = buckets(), orders = S.jobs.filter(j => j.order);
  const receivable = orders.reduce((s, j) => s + Math.max(0, jobTotals(j).balance), 0);
  const month = todayISO().slice(0, 7), pays = allPayments();
  const collected = pays.filter(p => isoOf(new Date(p.at)).startsWith(month)).reduce((s, p) => s + num(p.amount), 0);
  const payables = [];
  orders.forEach(j => j.items.forEach(it => { if (it.fulfillment === 'outsourced' && num(it.prod.cost) && !it.prod.vendorPaid) payables.push([j, it]); }));
  const payable = payables.reduce((s, [, it]) => s + num(it.prod.cost), 0);
  const other = orders.filter(j => !b.advanceDue.includes(j) && !b.balanceDue.includes(j) && jobTotals(j).balance > 0.5);
  const row = (j, amt, sub) => jobRow(j, { sub, side: `<strong>${money(amt)}</strong>`, action: btn('Record', 'pay', { id: j.id }, 'small') });
  return `<div class="tiles four">
      ${tile('Spent this month', money(monthSpent()), `${S.expenses.filter(e => e.date.startsWith(month)).length} expenses`)}
      ${tile('To collect from customers', money(receivable), `${orders.filter(j => jobTotals(j).balance > 0.5).length} orders`, 'crit')}
      ${tile('Collected this month', money(collected), `${pays.filter(p => isoOf(new Date(p.at)).startsWith(month)).length} payments`, 'good')}
      ${tile('To pay vendors', money(payable), `${payables.length} items`, 'warn')}
    </div>
    ${section('Balance due after installation', b.balanceDue.map(j => row(j, jobTotals(j).balance, `${j.order.invNo} · installed ${fmtDate(j.install.doneAt)}`)))}
    ${section('Advance not yet received', b.advanceDue.map(j => row(j, jobTotals(j).advance, `${j.order.invNo} · confirmed ${fmtDate(j.order.at)}`)))}
    ${section('Balance on orders in progress', other.map(j => row(j, jobTotals(j).balance, `${j.order.invNo} · paid ${money(jobTotals(j).paid)} of ${money(jobTotals(j).total)}`)))}
    ${section('Payable to vendors', payables.map(([j, it]) => `<div class="row">
      <div class="row-main"><div class="row-title">${esc((vendorById(it.prod.vendorId) || {}).name || 'Vendor not chosen')}</div>
      <div class="row-sub">${esc(it.typeName)} · ${esc(j.customer.name)} · ${j.ref}</div></div>
      <div class="row-side"><strong>${money(it.prod.cost)}</strong></div>${btn('Mark paid', 'vendorPaid', { id: j.id, item: it.id }, 'small')}</div>`))}
    ${section('Expenses', [...S.expenses].sort((a, c) => c.date.localeCompare(a.date)).slice(0, 12).map(e => `<div class="row" role="button" tabindex="0" data-act="addExpense" data-id="${e.id}">
      <div class="row-main"><div class="row-title">${esc(e.category)}${e.note ? `<span class="muted"> · ${esc(e.note)}</span>` : ''}</div>
      <div class="row-sub">${fmtDate(e.date)} · ${e.jobId && jobById(e.jobId) ? esc(jobById(e.jobId).customer.name) + ' project' : 'General, not for one project'}</div></div>
      <div class="row-side"><strong>${money(e.amount)}</strong></div></div>`), { empty: 'No expenses yet. Add what you spend to see real profit.', tools: `<span class="tools">${btn(icon('plus') + '<span>Add expense</span>', 'addExpense', {}, 'small')}</span>` })}
    ${section('Recent payments', pays.slice(0, 10).map(p => `<div class="row" role="button" tabindex="0" data-act="openJob" data-id="${p.job.id}">
      <div class="row-main"><div class="row-title">${esc(p.job.customer.name)}</div><div class="row-sub">${fmtDate(p.at)} · ${esc(p.method)} · ${p.job.order ? p.job.order.invNo : p.job.ref}</div></div>
      <div class="row-side"><strong class="good-text">${money(p.amount)}</strong></div></div>`), { empty: 'No payments recorded yet.', tools: `<span class="tools">${btn('Payments CSV', 'exportPayments', {}, 'small')}${btn('Invoice register CSV', 'exportInvoices', {}, 'small')}</span>` })}`;
};
/* ---------- expenses ---------- */
const EXPENSE_TYPES = ['Materials', 'Labour', 'Transport', 'Tools', 'Rent', 'Salary', 'Other'];
const monthSpent = () => S.expenses.filter(e => e.date.startsWith(todayISO().slice(0, 7))).reduce((s, e) => s + num(e.amount), 0);
const monthCollected = () => allPayments().filter(p => isoOf(new Date(p.at)).startsWith(todayISO().slice(0, 7))).reduce((s, p) => s + num(p.amount), 0);
ACT.addExpense = d => {
  const e = (d.id && S.expenses.find(x => x.id === d.id)) || { date: todayISO(), amount: '', category: 'Materials', jobId: d.job || '', note: '' };
  const projects = { '': 'General, not for one project', ...Object.fromEntries(S.jobs.filter(j => j.order).map(j => [j.id, `${j.customer.name} (${j.ref})`])) };
  openSheet(d.id ? 'Edit expense' : 'Add expense', `<form data-form="expense"><input type="hidden" name="id" value="${d.id || ''}">
    ${field('Amount spent (₹)', 'amount', e.amount, { num: true, required: true, cls: 'big' })}
    <div class="field"><span>What for</span>${radios('category', EXPENSE_TYPES, e.category)}</div>
    ${selectField('Which project', 'jobId', projects, e.jobId)}
    <div class="grid2">${field('Date', 'date', e.date, { type: 'date', required: true })}${field('Note (optional)', 'note', e.note)}</div>
    <div class="actions"><button class="btn primary" type="submit">Save</button>${d.id ? btn('Delete', 'delExpense', { id: d.id }, 'danger') : ''}</div></form>`);
};
FORM.expense = d => {
  if (num(d.amount) <= 0) return toast('Enter the amount spent');
  const v = { date: d.date, amount: num(d.amount), category: d.category || 'Other', jobId: d.jobId, note: d.note };
  const e = d.id && S.expenses.find(x => x.id === d.id);
  if (e) Object.assign(e, v); else S.expenses.push({ id: uid(), ...v });
  closeSheet(); commit(); toast(`${money(v.amount)} expense saved`);
};
ACT.delExpense = d => { S.expenses = S.expenses.filter(e => e.id !== d.id); closeSheet(); commit(); toast('Expense deleted'); };

const csv = rows => rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
ACT.exportPayments = () => saveFile('payments.csv', csv([['Date', 'Customer', 'Invoice', 'Method', 'Amount', 'Note'],
  ...allPayments().map(p => [isoOf(new Date(p.at)), p.job.customer.name, p.job.order ? p.job.order.invNo : p.job.ref, p.method, p.amount, p.note || ''])]), 'text/csv');
ACT.exportInvoices = () => saveFile('invoice-register.csv', csv([['Invoice no', 'Date', 'Customer', 'Place', 'Taxable value', 'CGST', 'SGST', 'Total', 'Received', 'Balance'],
  ...S.jobs.filter(j => j.order).map(j => { const t = jobTotals(j); return [j.order.invNo, j.order.at.slice(0, 10), j.customer.name, j.customer.place, t.taxable, round2(t.gst / 2), round2(t.gst / 2), t.total, t.paid, t.balance]; })]), 'text/csv');
ACT.vendorPaid = d => { jobById(d.id).items.find(i => i.id === d.item).prod.vendorPaid = true; commit(); toast('Marked as paid to the vendor'); };

/* ---------- Dashboard (owner) ---------- */
function bars(pairs, fmt = v => v) {
  const max = Math.max(1, ...pairs.map(p => p[1]));
  return `<div class="bars">${pairs.map(([l, v]) => `<div class="bar-row"><span class="bar-label">${esc(l)}</span>
    <span class="bar-track"><span class="bar-fill" style="width:${Math.round(v / max * 100)}%"></span></span><span class="bar-val">${fmt(v)}</span></div>`).join('')}</div>`;
}
VIEWS.dashboard = () => {
  const b = buckets(), orders = S.jobs.filter(j => j.order);
  const outstanding = orders.reduce((s, j) => s + Math.max(0, jobTotals(j).balance), 0);
  const leadsOpen = b.followUp.length + b.visitsDue.length + b.visitsLater.length + b.quotesDraft.length + b.quotesSent.length;
  const decided = orders.length + b.lost.length;
  const value = orders.reduce((s, j) => s + jobTotals(j).total, 0);
  const months = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); months.push([`${MONTHS[d.getMonth()]}`, isoOf(d).slice(0, 7)]); }
  const perMonth = months.map(([l, k]) => [l, orders.filter(j => isoOf(new Date(j.order.at)).startsWith(k)).length]);
  const src = {}; S.jobs.forEach(j => { src[j.source] = (src[j.source] || 0) + 1; });
  const withCost = orders.filter(j => jobTotals(j).cost > 0);
  const stageCounts = ['lead', 'visit', 'quote', 'production', 'install', 'payment', 'closed'].map(s => [STAGES[s], S.jobs.filter(j => jobStage(j) === s).length]);
  const prodItems = orders.flatMap(j => j.items.filter(it => !itemDone(it)));
  return `<div class="tiles four">
      ${tile('Leads in pipeline', leadsOpen, `${b.quotesSent.length} quote${b.quotesSent.length === 1 ? '' : 's'} waiting for a reply`)}
      ${tile('Orders in production', b.production.length, `${prodItems.filter(i => i.fulfillment === 'inhouse').length} in-house, ${prodItems.filter(i => i.fulfillment === 'outsourced').length} outsourced items`)}
      ${tile('Installations scheduled', b.installsDue.length + b.installsLater.length, `${b.toSchedule.length} ready to schedule`)}
      ${tile('Payments outstanding', money(outstanding), `${b.balanceDue.length} after installation`, 'crit')}
    </div>
    <div class="two-col">
      <section class="card"><h2>Jobs by stage</h2>${bars(stageCounts)}</section>
      <section class="card"><h2>Orders per month</h2>${bars(perMonth)}</section>
      <section class="card"><h2>Numbers that matter</h2><dl class="kv">
        <dt>Money in this month</dt><dd>${money(monthCollected())}</dd>
        <dt>Money out this month</dt><dd>${money(monthSpent())}<small> expenses entered</small></dd>
        <dt>Lead to order conversion</dt><dd>${decided ? Math.round(orders.length / decided * 100) + '%' : 'No data'}<small> ${orders.length} won, ${b.lost.length} lost</small></dd>
        <dt>Average order value</dt><dd>${orders.length ? money(value / orders.length) : 'No data'}</dd>
        <dt>Total order value</dt><dd>${money(value)}</dd>
        <dt>Margin where items were bought in</dt><dd>${withCost.length ? money(withCost.reduce((s, j) => s + jobTotals(j).margin, 0)) : 'Enter vendor costs'}<small> ${withCost.length} orders with cost entered</small></dd>
      </dl></section>
      <section class="card"><h2>Where leads come from</h2>${bars(Object.entries(src).sort((a, c) => c[1] - a[1]))}</section>
    </div>
    ${section('Everything in production', b.production.map(j => jobRow(j, { sub: `${readyCount(j)} · ${j.items.filter(i => !itemDone(i)).map(i => esc(i.typeName) + ' (' + PROD_LABEL[i.prod.status].toLowerCase() + ')').join(', ')}`, side: '' })))}`;
};

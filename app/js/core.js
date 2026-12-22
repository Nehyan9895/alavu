'use strict';
/* Core: utilities, units, trade templates, state, job logic. No DOM here. */

const APP_NAME = 'Alavu';           // working name; change in one place
const STORE_KEY = 'alavu.v1';

/* ---------- small utilities ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : 0; };
const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const fmtNum = n => (Math.round(n * 100) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const money = n => '₹' + Math.round(n || 0).toLocaleString('en-IN');

const pad = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => isoOf(new Date());
const addDays = (n, from) => { const d = from ? new Date(from + 'T00:00') : new Date(); d.setDate(d.getDate() + n); return isoOf(d); };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(iso, plain) {
  if (!iso) return '';
  const day = iso.slice(0, 10);
  if (!plain) {
    if (day === todayISO()) return 'Today';
    if (day === addDays(1)) return 'Tomorrow';
    if (day === addDays(-1)) return 'Yesterday';
  }
  const [y, m, d] = day.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${y !== new Date().getFullYear() || plain ? ' ' + y : ''}`;
}
function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'am' : 'pm'}`;
}
/* Indian financial year, e.g. 2026-27 */
function fyOf(iso) {
  const [y, m] = iso.split('-').map(Number);
  const s = m >= 4 ? y : y - 1;
  return `${s}-${String(s + 1).slice(2)}`;
}
function inWords(n) {
  n = Math.round(n);
  if (n === 0) return 'Zero';
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = x => x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? ' ' + a[x % 10] : '');
  const three = x => (x >= 100 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') + (x % 100 ? two(x % 100) : '');
  let out = '';
  const parts = [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand']];
  for (const [v, name] of parts) {
    if (n >= v) { out += three(Math.floor(n / v)) + ' ' + name + ' '; n %= v; }
  }
  if (n) out += three(n);
  return out.trim();
}

/* ---------- units of measurement ---------- */
const LEN = { mm: 0.001, cm: 0.01, m: 1, inch: 0.0254, ft: 0.3048 };            // input units, in metres
const AREA_UNITS = { 'sq ft': 0.09290304, 'sq m': 1, 'sq yd': 0.83612736, 'square (100 sq ft)': 9.290304 };
const LINEAR_UNITS = { 'running ft': 0.3048, 'running m': 1, 'inch': 0.0254, 'cm': 0.01 };
const COUNT_UNITS = ['piece', 'set', 'pair', 'box', 'roll', 'point', 'bag', 'window'];
const MODES = { area: 'Area (width × height)', linear: 'Linear (length)', count: 'Count (quantity)', custom: 'Custom unit' };
const FULFILL = { inhouse: 'In-house', outsourced: 'Outsourced', none: 'No production' };

/* Quantity for one line item. Area and linear convert from the input unit; count and custom are entered directly. */
function calcQty(it) {
  const n = num(it.count) || 1;
  const waste = 1 + num(it.wastePct) / 100;
  if (it.mode === 'area') {
    const f = LEN[it.inputUnit] || 0.01;
    let q = (num(it.w) * f) * (num(it.h) * f) / (AREA_UNITS[it.unit] || 1);
    if (q > 0 && num(it.minQty)) q = Math.max(q, num(it.minQty));
    return round2(q * waste * n);
  }
  if (it.mode === 'linear') {
    const f = LEN[it.inputUnit] || 0.01;
    return round2(num(it.len) * f / (LINEAR_UNITS[it.unit] || 1) * waste * n);
  }
  return round2(num(it.qty));
}
const itemAmount = it => round2(calcQty(it) * num(it.rate));
function dimText(it) {
  const n = num(it.count) > 1 ? ` × ${num(it.count)} nos` : '';
  if (it.mode === 'area') return `${fmtNum(num(it.w))} × ${fmtNum(num(it.h))} ${it.inputUnit}${n}`;
  if (it.mode === 'linear') return `${fmtNum(num(it.len))} ${it.inputUnit}${n}`;
  return '';
}

/* ---------- trade templates (ready-made catalogs) ---------- */
/* [name, mode, unit, rate, fulfillment, hsn, gst%, extras] */
const TRADES = {
  interior: { name: 'Interior design & décor', items: [
    ['Design consultation', 'custom', 'sq ft', 60, 'none', '9983', 18],
    ['3D visualisation', 'custom', 'room', 3500, 'none', '9983', 18],
    ['Wall panelling', 'area', 'sq ft', 480, 'outsourced', '9403', 18],
    ['TV unit', 'linear', 'running ft', 3200, 'outsourced', '9403', 18],
    ['Custom sofa', 'linear', 'running ft', 4200, 'outsourced', '9401', 18],
    ['Upholstered headboard', 'area', 'sq ft', 650, 'outsourced', '9404', 18],
    ['Decorative light', 'count', 'piece', 2800, 'none', '9405', 18],
    ['Loose furniture and décor', 'count', 'piece', 5000, 'none', '9403', 18],
    ['Site supervision', 'custom', 'visit', 1500, 'none', '9983', 18],
  ] },
  curtains: { name: 'Curtains & blinds', items: [
    ['Zebra blind', 'area', 'sq ft', 180, 'inhouse', '6303', 18, { minQty: 10 }],
    ['Roller blind', 'area', 'sq ft', 150, 'inhouse', '6303', 18, { minQty: 10 }],
    ['Roman blind', 'area', 'sq ft', 260, 'outsourced', '6303', 18, { minQty: 10 }],
    ['Venetian blind', 'area', 'sq ft', 220, 'outsourced', '6303', 18, { minQty: 10 }],
    ['Vertical blind', 'area', 'sq ft', 140, 'outsourced', '6303', 18],
    ['Wooden blind', 'area', 'sq ft', 380, 'outsourced', '4421', 18],
    ['Curtain, eyelet', 'area', 'sq ft', 120, 'inhouse', '6303', 18],
    ['Sheer curtain', 'area', 'sq ft', 90, 'inhouse', '6303', 18],
    ['Curtain track', 'linear', 'running ft', 110, 'none', '8302', 18],
    ['Motor for blinds', 'count', 'piece', 6500, 'none', '8501', 18],
  ] },
  flooring: { name: 'Flooring', items: [
    ['SPC vinyl plank', 'area', 'sq ft', 115, 'none', '3918', 18, { wastePct: 8 }],
    ['Laminate wood floor', 'area', 'sq ft', 140, 'none', '4411', 18, { wastePct: 8 }],
    ['Vitrified tile laying', 'area', 'sq ft', 65, 'none', '9954', 18, { wastePct: 5 }],
    ['Skirting', 'linear', 'running ft', 45, 'none', '3918', 18],
    ['Floor polishing', 'area', 'sq ft', 28, 'none', '9954', 18],
  ] },
  wallpaper: { name: 'Wallpaper & wall panels', items: [
    ['Wallpaper', 'area', 'sq ft', 75, 'none', '4814', 18, { wastePct: 10 }],
    ['Customised wall mural', 'area', 'sq ft', 160, 'outsourced', '4814', 18],
    ['PVC fluted panel', 'area', 'sq ft', 190, 'none', '3925', 18],
    ['WPC louver panel', 'area', 'sq ft', 260, 'none', '3925', 18],
    ['Panel end trim', 'linear', 'running ft', 60, 'none', '3925', 18],
  ] },
  painting: { name: 'Painting & waterproofing', items: [
    ['Interior emulsion, 2 coats', 'area', 'sq ft', 22, 'none', '9954', 18],
    ['Exterior weather coat', 'area', 'sq ft', 28, 'none', '9954', 18],
    ['Wall putty, 2 coats', 'area', 'sq ft', 14, 'none', '9954', 18],
    ['Texture finish', 'area', 'sq ft', 85, 'none', '9954', 18],
    ['Waterproof coating', 'area', 'sq ft', 48, 'none', '9954', 18],
    ['Enamel on grills and doors', 'area', 'sq ft', 35, 'none', '9954', 18],
  ] },
  roofing: { name: 'Roofing', items: [
    ['Metal roofing sheet', 'area', 'sq ft', 95, 'none', '7308', 18, { wastePct: 5 }],
    ['Clay roof tile', 'area', 'sq ft', 120, 'none', '6905', 18, { wastePct: 7 }],
    ['Shingles roofing', 'area', 'square (100 sq ft)', 14500, 'none', '6807', 18],
    ['Truss and steel structure', 'area', 'sq ft', 160, 'inhouse', '7308', 18],
    ['Ridge cap', 'linear', 'running ft', 140, 'none', '7308', 18],
    ['Rain gutter', 'linear', 'running ft', 210, 'none', '3925', 18],
    ['Polycarbonate sheet', 'area', 'sq ft', 180, 'none', '3920', 18],
  ] },
  ceiling: { name: 'False ceiling', items: [
    ['Gypsum false ceiling', 'area', 'sq ft', 85, 'none', '9954', 18],
    ['PVC ceiling', 'area', 'sq ft', 95, 'none', '9954', 18],
    ['Grid ceiling, 2×2', 'area', 'sq ft', 70, 'none', '9954', 18],
    ['Cove with profile light', 'linear', 'running ft', 180, 'none', '9954', 18],
    ['Spotlight cut-out', 'count', 'piece', 60, 'none', '9954', 18],
  ] },
  modular: { name: 'Modular kitchen & wardrobes', items: [
    ['Kitchen base cabinet', 'linear', 'running ft', 5200, 'inhouse', '9403', 18],
    ['Kitchen wall cabinet', 'linear', 'running ft', 3800, 'inhouse', '9403', 18],
    ['Wardrobe with shutters', 'area', 'sq ft', 1450, 'inhouse', '9403', 18],
    ['Loft unit', 'area', 'sq ft', 950, 'inhouse', '9403', 18],
    ['Granite countertop', 'area', 'sq ft', 420, 'outsourced', '6802', 18],
    ['Hardware set, soft close', 'count', 'set', 2400, 'none', '8302', 18],
  ] },
  windows: { name: 'Windows, doors & glass', items: [
    ['UPVC sliding window', 'area', 'sq ft', 520, 'outsourced', '3925', 18],
    ['Aluminium window', 'area', 'sq ft', 380, 'inhouse', '7610', 18],
    ['Mosquito mesh', 'area', 'sq ft', 130, 'inhouse', '7314', 18],
    ['Toughened glass partition', 'area', 'sq ft', 450, 'outsourced', '7007', 18],
    ['Door frame', 'linear', 'running ft', 320, 'inhouse', '4418', 18],
    ['Flush door with fitting', 'count', 'piece', 7800, 'none', '4418', 18],
  ] },
  civil: { name: 'Civil & masonry', items: [
    ['Block work', 'area', 'sq ft', 95, 'none', '9954', 18],
    ['Plastering', 'area', 'sq ft', 42, 'none', '9954', 18],
    ['Wall tiling', 'area', 'sq ft', 70, 'none', '9954', 18, { wastePct: 5 }],
    ['Compound wall', 'linear', 'running ft', 1450, 'none', '9954', 18],
    ['Concrete work', 'custom', 'cu ft', 380, 'none', '9954', 18],
    ['Interlock paving', 'area', 'sq ft', 75, 'none', '6810', 18],
  ] },
};
function typesFromTrade(key) {
  return TRADES[key].items.map(([name, mode, unit, rate, fulfillment, hsn, gst, x]) =>
    ({ id: uid(), trade: key, name, mode, unit, rate, fulfillment, hsn, gst, minQty: 0, wastePct: 0, ...(x || {}) }));
}

/* ---------- roles ---------- */
const ROLES = {
  owner: 'Owner / admin', sales: 'Sales', measurer: 'Site measurer',
  workshop: 'Workshop', installer: 'Installer', accounts: 'Accounts',
};
const ALL_ROLES = Object.keys(ROLES);

/* ---------- state ---------- */
let S = null;          // the whole business, one JSON document
let saveFailed = false;

function blankState(b = {}) {
  const ownerId = uid();
  return {
    v: 1, demo: false,
    business: { name: '', owner: '', phone: '', address: '', gstin: '', upi: '', schedule: 'Advance 50, On completion 50', validDays: 15, inputUnit: 'cm', bigText: false, terms: 'Advance is non-refundable once production starts. Balance is due on installation.', ...b },
    users: [{ id: ownerId, name: b.owner || 'Owner', phone: b.phone || '', roles: [...ALL_ROLES] }],
    currentUser: ownerId,
    types: [], vendors: [], jobs: [], expenses: [],
    seq: { job: 1000, quote: 0, inv: 0 },
  };
}
const Store = {
  load() { try { const s = localStorage.getItem(STORE_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; } },
  save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); saveFailed = false; } catch (e) { saveFailed = true; } },
};

/* Photos live in IndexedDB (too big for localStorage); memory is the fallback. */
const Photos = {
  cache: new Map(), db: null,
  open() {
    return new Promise(res => {
      try {
        const r = indexedDB.open('alavu-photos', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('p');
        r.onsuccess = () => { this.db = r.result; res(); };
        r.onerror = () => res();
      } catch (e) { res(); }
    });
  },
  put(id, dataUrl) {
    this.cache.set(id, dataUrl);
    try { this.db && this.db.transaction('p', 'readwrite').objectStore('p').put(dataUrl, id); } catch (e) { /* memory only */ }
  },
  get(id) {
    if (this.cache.has(id)) return Promise.resolve(this.cache.get(id));
    return new Promise(res => {
      try {
        const r = this.db.transaction('p').objectStore('p').get(id);
        r.onsuccess = () => { if (r.result) this.cache.set(id, r.result); res(r.result || null); };
        r.onerror = () => res(null);
      } catch (e) { res(null); }
    });
  },
};
function shrinkImage(file, max = 1000) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onerror = rej;
    fr.onload = () => {
      const img = new Image();
      img.onerror = rej;
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.7));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

/* ---------- lookups ---------- */
const me = () => S.users.find(u => u.id === S.currentUser) || S.users[0];
const can = (...roles) => { const r = me().roles; return r.includes('owner') || roles.some(x => r.includes(x)); };
const isSolo = () => S.users.length === 1;
const userName = id => (S.users.find(u => u.id === id) || {}).name || 'Unassigned';
const usersWith = role => S.users.filter(u => u.roles.includes(role) || u.roles.includes('owner'));
const typeById = id => S.types.find(t => t.id === id);
const vendorById = id => S.vendors.find(v => v.id === id);
const jobById = id => S.jobs.find(j => j.id === id);

/* ---------- job logic ---------- */
const LEAD_STAGES = { new: 'New', contacted: 'Contacted', visit_scheduled: 'Visit scheduled', converted: 'Converted', lost: 'Lost' };
const SOURCES = ['Referral', 'Architect', 'Builder', 'Instagram', 'Google', 'Walk-in', 'Phone call', 'Other'];
const STAGES = {
  lead: 'Lead', visit: 'Site visit', quote: 'Quote', production: 'Production',
  install: 'Installation', payment: 'Balance due', closed: 'Closed', lost: 'Lost',
};
const PROD_FLOW = {
  inhouse: ['pending', 'in_progress', 'ready'],
  outsourced: ['to_send', 'sent', 'in_production', 'received'],
  none: ['na'],
};
const PROD_LABEL = {
  pending: 'Pending', in_progress: 'In progress', ready: 'Ready',
  to_send: 'To send', sent: 'Sent to vendor', in_production: 'In production', received: 'Received', na: 'No production',
};
const itemDone = it => { const f = PROD_FLOW[it.fulfillment] || PROD_FLOW.none; return !it.prod || it.prod.status === f[f.length - 1]; };
const allItemsReady = j => j.items.every(itemDone);

function jobTotals(j) {
  const subtotal = round2(j.items.reduce((s, it) => s + itemAmount(it), 0));
  const discount = Math.min(num(j.discount), subtotal);
  const taxable = round2(subtotal - discount);
  const k = subtotal ? taxable / subtotal : 0;
  const gstOn = !!(j.gstOn && S.business.gstin);
  const gst = gstOn ? round2(j.items.reduce((s, it) => s + itemAmount(it) * k * num(it.gst) / 100, 0)) : 0;
  const total = Math.round(taxable + gst);
  const paid = round2((j.payments || []).reduce((s, p) => s + num(p.amount), 0));
  const cost = round2(j.items.reduce((s, it) => s + (it.fulfillment === 'outsourced' ? num(it.prod && it.prod.cost) : 0), 0));
  const payable = round2(j.items.reduce((s, it) => s + (it.fulfillment === 'outsourced' && it.prod && !it.prod.vendorPaid ? num(it.prod.cost) : 0), 0));
  const spent = round2((S.expenses || []).reduce((s, e) => s + (e.jobId === j.id ? num(e.amount) : 0), 0));
  return { subtotal, discount, taxable, gst, gstOn, total, paid, balance: round2(total - paid), cost, payable, spent, margin: round2(taxable - cost - spent), advance: Math.round(total * scheduleOf(j)[0].pct / 100) };
}

/* Stage payments. A schedule is written the way people say it: "Booking 10, Before production 40, On delivery 40, Handover 10". */
function parseSchedule(s) {
  const out = String(s || '').split(',').map(p => { const m = p.trim().match(/^(.*?)[\s:]+(\d+(?:\.\d+)?)\s*%?$/); return m && m[1].trim() ? { label: m[1].trim(), pct: num(m[2]) } : null; }).filter(Boolean);
  const sum = out.reduce((a, x) => a + x.pct, 0);
  return out.length && Math.abs(sum - 100) < 0.01 ? out : null;
}
const DEFAULT_SCHEDULE = [{ label: 'Advance', pct: 50 }, { label: 'On completion', pct: 50 }];
const scheduleOf = j => j.schedule || parseSchedule(S.business.schedule) || DEFAULT_SCHEDULE;
const scheduleText = sch => sch.map(m => `${m.label} ${m.pct}`).join(', ');
/* Each stage with its amount, and how much of it the money received so far covers. */
function milestones(j) {
  const t = jobTotals(j);
  let cum = 0, left = t.paid;
  return scheduleOf(j).map((m, i, a) => {
    const amount = i === a.length - 1 ? t.total - cum : Math.round(t.total * m.pct / 100);
    cum += amount;
    const got = Math.max(0, Math.min(amount, left)); left -= got;
    return { label: m.label, pct: m.pct, amount, got, due: round2(amount - got) };
  });
}
/* Dated story of the project, oldest first. */
function timeline(j) {
  const ev = [[j.createdAt, 'Enquiry received']];
  if (j.visit) ev.push([j.visit.completedAt || j.visit.date, j.visit.status === 'completed' ? 'Site visit done' : 'Site visit planned']);
  if (j.quote) ev.push([j.quote.sentAt || j.quote.date, j.quote.sentAt ? 'Quote sent' : 'Quote prepared']);
  if (j.order) ev.push([j.order.at, 'Order confirmed']);
  (j.payments || []).forEach(p => ev.push([p.at, `${money(p.amount)} received`]));
  if (j.install) ev.push([j.install.doneAt || j.install.date, j.install.status === 'done' ? 'Installed' : 'Installation planned']);
  if (j.dueDate) ev.push([j.dueDate, 'Handover target']);
  const day = d => (d.length > 10 ? isoOf(new Date(d)) : d);
  return ev.map(([d, text]) => ({ date: day(d), text })).sort((a, b) => a.date.localeCompare(b.date));
}
/* Bring a saved business up to the current shape. */
function migrate(s) {
  s.expenses = s.expenses || [];
  if (!s.business.schedule) { const a = num(s.business.advancePct) || 50; s.business.schedule = `Advance ${a}, On completion ${100 - a}`; }
  return s;
}
function jobStage(j) {
  if (j.leadStage === 'lost') return 'lost';
  if (j.order) {
    if (!allItemsReady(j)) return 'production';
    if (!j.install || j.install.status !== 'done') return 'install';
    return jobTotals(j).balance > 0.5 ? 'payment' : 'closed';
  }
  if (j.quote) return 'quote';
  if (j.visit) return 'visit';
  return 'lead';
}
function newJob(d) {
  S.seq.job += 1;
  const j = {
    id: uid(), ref: 'J-' + S.seq.job, createdAt: new Date().toISOString(),
    customer: { name: d.name || '', phone: d.phone || '', place: d.place || '', address: d.address || '' },
    source: d.source || 'Referral', preferredDate: d.preferredDate || '', notes: d.notes || '',
    leadStage: 'new', items: [], payments: [], discount: 0, gstOn: !!S.business.gstin,
  };
  S.jobs.unshift(j);
  return j;
}
function ensureQuote(j) {
  if (j.quote) return;
  S.seq.quote += 1;
  j.quote = { no: 'Q-' + String(S.seq.quote).padStart(4, '0'), date: todayISO(), status: 'draft' };
}
function confirmOrder(j) {
  S.seq.inv += 1;
  j.quote.status = 'accepted';
  j.leadStage = 'converted';
  j.schedule = scheduleOf(j);          // freeze the stages agreed with this client
  j.order = { at: new Date().toISOString(), invNo: `INV/${fyOf(todayISO())}/${String(S.seq.inv).padStart(4, '0')}` };
  j.items.forEach(it => { it.prod = { status: PROD_FLOW[it.fulfillment][0], cost: 0, vendorId: defaultVendor(it), vendorPaid: false }; });
}
function defaultVendor(it) {
  if (it.fulfillment !== 'outsourced') return '';
  const v = S.vendors.find(v => (v.makes || '').toLowerCase().includes(it.typeName.toLowerCase().split(' ')[0])) || S.vendors[0];
  return v ? v.id : '';
}
function advanceItem(it) {
  const f = PROD_FLOW[it.fulfillment];
  const i = f.indexOf(it.prod.status);
  if (i < f.length - 1) { it.prod.status = f[i + 1]; it.prod.at = new Date().toISOString(); }
}

/* What needs doing, grouped the way a notebook page would be. */
function buckets() {
  const t = todayISO(), b = {
    followUp: [], visitsDue: [], visitsLater: [], quotesDraft: [], quotesSent: [], advanceDue: [],
    production: [], toSchedule: [], installsDue: [], installsLater: [], balanceDue: [], closed: [], lost: [],
  };
  for (const j of S.jobs) {
    const st = jobStage(j);
    if (st === 'lead') b.followUp.push(j);
    else if (st === 'visit') (j.visit.date <= t ? b.visitsDue : b.visitsLater).push(j);
    else if (st === 'quote') (j.quote.status === 'sent' ? b.quotesSent : b.quotesDraft).push(j);
    else if (st === 'production') b.production.push(j);
    else if (st === 'install') {
      if (!j.install) b.toSchedule.push(j);
      else (j.install.date <= t ? b.installsDue : b.installsLater).push(j);
    }
    else if (st === 'payment') b.balanceDue.push(j);
    else b[st].push(j);
    if (j.order && !j.payments.length && st !== 'payment') b.advanceDue.push(j);
  }
  const byVisit = (a, c) => (a.visit.date + (a.visit.time || '')).localeCompare(c.visit.date + (c.visit.time || ''));
  b.visitsDue.sort(byVisit); b.visitsLater.sort(byVisit);
  const byInst = (a, c) => a.install.date.localeCompare(c.install.date);
  b.installsDue.sort(byInst); b.installsLater.sort(byInst);
  return b;
}

/* ---------- messages and payment links ---------- */
function waLink(phone, text) {
  let p = String(phone || '').replace(/\D/g, '');
  if (p.length === 10) p = '91' + p;
  return `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
}
function upiLink(j, amount) {
  const b = S.business;
  if (!b.upi) return '';
  const q = new URLSearchParams({ pa: b.upi, pn: b.name, am: String(Math.round(amount)), cu: 'INR', tn: `${j.quote ? j.quote.no : j.ref} ${j.customer.name}`.slice(0, 50) });
  return 'upi://pay?' + q.toString();
}
function itemLine(it, withPrice) {
  const d = dimText(it);
  const where = [it.room, it.label].filter(Boolean).join(', ');
  return `${where ? where + ' - ' : ''}${it.typeName}${d ? ': ' + d : ''} = ${fmtNum(calcQty(it))} ${it.unit}` + (withPrice ? ` × ${money(it.rate)} = ${money(itemAmount(it))}` : '');
}
function quoteMessage(j) {
  const t = jobTotals(j), b = S.business;
  return [
    `Hello ${j.customer.name},`, `Your quotation ${j.quote.no} from ${b.name}:`, '',
    ...j.items.map((it, i) => `${i + 1}. ${itemLine(it, true)}`), '',
    t.discount ? `Discount: -${money(t.discount)}` : null,
    t.gstOn ? `GST: ${money(t.gst)}` : null,
    `*Total: ${money(t.total)}*`,
    `Payment stages: ${milestones(j).map(m => `${m.label} ${money(m.amount)}`).join(', ')}`,
    `To confirm the order: ${money(t.advance)}`,
    b.upi ? `Pay by UPI to ${b.upi} (note: ${j.quote.no})` : null,
    `Valid for ${b.validDays} days. Thank you!`,
  ].filter(x => x !== null).join('\n');
}
function workOrderMessage(j, items) {
  return [
    `Work order from ${S.business.name}`, `Ref: ${j.ref}${j.order ? ' / ' + j.order.invNo : ''}`, '',
    ...items.map((it, i) => `${i + 1}. ${itemLine(it, false)}${it.notes ? '\n   Note: ' + it.notes : ''}`), '',
    'Please confirm the delivery date.',
  ].join('\n');
}
function reminderMessage(j) {
  const t = jobTotals(j), b = S.business;
  return `Hello ${j.customer.name}, a gentle reminder from ${b.name}: the balance of ${money(t.balance)} for ${j.order ? j.order.invNo : j.ref} is pending.` +
    (b.upi ? ` You can pay by UPI to ${b.upi}.` : '') + ' Thank you!';
}
function approvalMessage(j) {
  const list = j.items.filter(it => it.spec && !it.approved);
  return [`Hello ${j.customer.name},`, `Please confirm these selections for your project with ${S.business.name}:`, '',
    ...list.map((it, i) => `${i + 1}. ${[it.room, it.typeName].filter(Boolean).join(' - ')}: ${it.spec}`), '',
    'Reply OK to approve, or tell us what to change. Work starts once these are confirmed.'].join('\n');
}
const TRADE_SCHEDULE = { interior: 'Booking 10, Before production 40, On delivery 40, Handover 10', modular: 'Booking 10, Before production 40, On delivery 40, Handover 10' };
function visitMessage(j) {
  return `Hello ${j.customer.name}, your site visit with ${S.business.name} is fixed for ${fmtDate(j.visit.date, true)}${j.visit.time ? ' at ' + fmtTime(j.visit.time) : ''}. See you then!`;
}

/* Alavu on Cloudflare: the same API as server/server.js, written for Workers (code) and D1 (database).
   The app's files in app/ are served by Cloudflare directly; this Worker answers /api/*.
   Local run:  npx wrangler d1 migrations apply alavu --local  then  npx wrangler dev
   Settings (optional vars): PW_ITERATIONS (password hashing rounds, default 20000), POLL_SECONDS (default 20). */
const SESSION_DAYS = 30;
const MAX_BODY = 2 * 1024 * 1024;
const KINDS = ['business', 'seq', 'user', 'type', 'vendor', 'job', 'expense'];
const OWNER_ONLY = ['business', 'user', 'type', 'vendor'];     // only an owner may change these

/* ---------- small helpers ---------- */
const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const unhex = s => new Uint8Array((s.match(/../g) || []).map(h => parseInt(h, 16)));
const randHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const newId = () => randHex(12);
const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const normPhone = p => String(p || '').replace(/\D/g, '').slice(-10);
const okId = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s);
class Fail extends Error { constructor(status, message) { super(message); this.status = status; } }

/* Passwords: PBKDF2-SHA256. The free plan allows about 10 ms of computing per request, which caps the rounds;
   the rounds used are stored with each hash, so they can be raised later without locking anyone out. */
async function pbkdf2(password, salt, rounds) {
  const key = await crypto.subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(salt), iterations: rounds }, key, 256));
}
async function hashPassword(c, password) {
  const rounds = Math.min(100000, Math.max(10000, parseInt(c.env.PW_ITERATIONS, 10) || 20000)), salt = randHex(16);
  return { salt, hash: `${rounds}:${await pbkdf2(password, salt, rounds)}` };
}
async function checkPassword(password, acc) {
  const [rounds, want] = String(acc.hash).split(':');
  if (!want || !(parseInt(rounds, 10) > 0)) return false;
  const got = await pbkdf2(password ?? '', acc.salt, parseInt(rounds, 10));
  let diff = got.length ^ want.length;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i % want.length);
  return diff === 0;
}

/* Sign-in attempts: at most 10 per key in 15 minutes, counted in the database so every server copy agrees. */
async function throttle(c, key) {
  const t = Date.now();
  const r = await c.db.batch([
    c.db.prepare('DELETE FROM attempts WHERE at < ?').bind(t - 15 * 60e3),
    c.db.prepare('INSERT INTO attempts (key, at) VALUES (?, ?)').bind(key, t),
    c.db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE key = ?').bind(key),
  ]);
  if (r[2].results[0].n > 10) throw new Fail(429, 'Too many tries. Wait 15 minutes and try again.');
}
const ipOf = c => c.req.headers.get('cf-connecting-ip') || 'local';

/* ---------- sessions ---------- */
function cookieOf(c) {
  const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(c.req.headers.get('cookie') || '');
  return m ? m[1] : null;
}
const cookieTail = c => `HttpOnly; SameSite=Lax; Path=/${c.url.protocol === 'https:' ? '; Secure' : ''}`;
async function startSession(c, accountId, batch) {
  const token = randHex(32);
  const stmt = c.db.prepare('INSERT INTO sessions (token_hash, account_id, expires) VALUES (?, ?, ?)').bind(await sha(token), accountId, Date.now() + SESSION_DAYS * 864e5);
  if (batch) batch.push(stmt); else await stmt.run();
  c.cookie = `sid=${token}; Max-Age=${SESSION_DAYS * 86400}; ${cookieTail(c)}`;
}
async function endSession(c) {
  const t = cookieOf(c);
  if (t) await c.db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha(t)).run();
  c.cookie = `sid=; Max-Age=0; ${cookieTail(c)}`;
}
/* The signed-in account with its roles, in one query. roles is null when the person was removed from the team. */
const ACCOUNT_SQL = `SELECT a.*, r.data AS udata, r.deleted AS udel FROM accounts a
  LEFT JOIN records r ON r.company_id = a.company_id AND r.kind = 'user' AND r.id = a.user_id`;
function withRoles(row) {
  if (!row) return null;
  let roles = null;
  if (row.udata != null && !row.udel) { try { roles = JSON.parse(row.udata).roles || []; } catch (e) { roles = []; } }
  return { ...row, roles };
}
async function accountOf(c) {
  const t = cookieOf(c);
  if (!t) return null;
  return withRoles(await c.db.prepare(`${ACCOUNT_SQL} JOIN sessions s ON s.account_id = a.id WHERE s.token_hash = ? AND s.expires > ?`).bind(await sha(t), Date.now()).first());
}
async function need(c) {
  const acc = await accountOf(c);
  if (!acc) throw new Fail(401, 'Please sign in again.');
  return acc;
}
async function member(c) {
  const acc = await need(c);
  if (!acc.roles) throw new Fail(401, 'You are no longer on this team.');
  return acc;
}
const who = acc => ({ userId: acc.user_id, companyId: acc.company_id, phone: acc.phone });

/* Statements that save records. Each row's revision is counted back from the company's revision, which the caller
   has already raised by rows.length earlier in the same batch. D1 allows 100 values per statement: 19 rows each. */
function recordStatements(c, companyId, rows) {
  const out = [];
  for (let i = 0; i < rows.length; i += 19) {
    const part = rows.slice(i, i + 19), args = [companyId];
    const values = part.map((r, k) => {
      args.push(r.kind, r.id, r.text, rows.length - 1 - (i + k), r.deleted ? 1 : 0);
      return '(?1, ?, ?, ?, (SELECT rev FROM companies WHERE id = ?1) - ?, ?)';
    });
    out.push(c.db.prepare(`INSERT INTO records (company_id, kind, id, data, rev, deleted) VALUES ${values.join(', ')}
      ON CONFLICT (company_id, kind, id) DO UPDATE SET data = excluded.data, rev = excluded.rev, deleted = excluded.deleted`).bind(...args));
  }
  return out;
}
/* Later entries for the same record win, so one statement never touches a row twice. */
function distinct(list) {
  const m = new Map();
  for (const r of list) m.set(r.kind + '/' + r.id, r);
  return [...m.values()];
}

/* ---------- api ---------- */
const API = {
  'GET /api/me': async c => {
    const acc = await accountOf(c);
    return { ok: true, user: acc && acc.roles ? who(acc) : null, poll: Math.max(5, parseInt(c.env.POLL_SECONDS, 10) || 20) };
  },

  'POST /api/signup': async (c, b) => {
    const phone = normPhone(b.phone), name = String(b.business || '').trim().slice(0, 120);
    if (phone.length !== 10) throw new Fail(400, 'Enter a 10-digit mobile number.');
    if (String(b.password || '').length < 8) throw new Fail(400, 'Choose a password of at least 8 characters.');
    if (!name || !okId(b.userId)) throw new Fail(400, 'Enter your business name.');
    await throttle(c, 'signup ' + ipOf(c));
    if (await c.db.prepare('SELECT id FROM accounts WHERE phone = ?').bind(phone).first()) throw new Fail(409, 'That mobile number already has an account. Sign in instead.');
    const first = Array.isArray(b.records) ? b.records : [];
    if (first.length > 300 || first.some(r => !r || !KINDS.includes(r.kind) || !okId(r.id) || typeof r.data !== 'object' || !r.data)) throw new Fail(400, 'That request could not be read.');
    const mine = first.find(r => r.kind === 'user' && r.id === b.userId);
    if (first.some(r => r.kind === 'user' && r !== mine) || (mine && !(mine.data.roles || []).includes('owner'))) throw new Fail(400, 'That request could not be read.');
    const companyId = newId(), accountId = newId(), { salt, hash } = await hashPassword(c, b.password), at = new Date().toISOString();
    // The owner exists from the first moment; the starting catalog is saved with the account or not at all.
    const rows = distinct([{ kind: 'user', id: b.userId, data: { id: b.userId, name: String(b.owner || 'Owner').slice(0, 80), phone, roles: ['owner'] } }, ...first])
      .map(r => ({ kind: r.kind, id: r.id, text: JSON.stringify(r.data) }));
    const batch = [
      c.db.prepare('INSERT INTO companies (id, name, created_at, rev) VALUES (?, ?, ?, ?)').bind(companyId, name, at, rows.length),
      c.db.prepare('INSERT INTO accounts (id, company_id, user_id, phone, salt, hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(accountId, companyId, b.userId, phone, salt, hash, at),
      ...recordStatements(c, companyId, rows),
    ];
    await startSession(c, accountId, batch);
    try { await c.db.batch(batch); }
    catch (e) { c.cookie = null; if (/UNIQUE/i.test(String(e && e.message))) throw new Fail(409, 'That mobile number already has an account. Sign in instead.'); throw e; }
    return { ok: true, user: { userId: b.userId, companyId, phone } };
  },

  'POST /api/login': async (c, b) => {
    const phone = normPhone(b.phone);
    await throttle(c, `login ${phone} ${ipOf(c)}`);
    const acc = withRoles(await c.db.prepare(`${ACCOUNT_SQL} WHERE a.phone = ?`).bind(phone).first());
    if (!acc || !acc.roles || !(await checkPassword(b.password, acc))) throw new Fail(401, 'Mobile number or password is not right.');
    await startSession(c, acc.id);
    return { ok: true, user: who(acc) };
  },

  'POST /api/logout': async c => { await endSession(c); return { ok: true }; },

  /* Everything changed since the revision the browser already has. */
  'GET /api/pull': async c => {
    const acc = await need(c);
    if (!acc.roles) { await endSession(c); throw new Fail(401, 'You are no longer on this team.'); }
    const since = Math.max(0, parseInt(c.url.searchParams.get('since'), 10) || 0);
    const [rev, rows] = await c.db.batch([
      c.db.prepare('SELECT rev FROM companies WHERE id = ?').bind(acc.company_id),
      c.db.prepare('SELECT kind, id, data, deleted, rev FROM records WHERE company_id = ? AND rev > ? ORDER BY rev').bind(acc.company_id, since),
    ]);
    return { ok: true, rev: rev.results[0].rev, records: rows.results.map(r => ({ kind: r.kind, id: r.id, deleted: !!r.deleted, rev: r.rev, data: r.deleted ? null : JSON.parse(r.data) })) };
  },

  /* Save changed records. Last save wins per record (one job, one expense, one team member...). */
  'POST /api/push': async (c, b) => {
    const acc = await member(c), owner = acc.roles.includes('owner');
    const list = Array.isArray(b.records) ? b.records : [];
    if (list.length > 500) throw new Fail(413, 'Too many changes in one go.');
    for (const r of list) {
      if (!r || !KINDS.includes(r.kind) || !okId(r.id) || (!r.deleted && (typeof r.data !== 'object' || !r.data))) throw new Fail(400, 'That change could not be read.');
      if (!owner && OWNER_ONLY.includes(r.kind)) throw new Fail(403, 'Only the owner can change business settings, rates, vendors and the team.');
    }
    const rows = [], batch = [], gone = [];
    for (const r of distinct(list)) {
      let data = r.deleted ? {} : r.data;
      if (r.kind === 'seq' && !r.deleted) {            // counters only ever go up, so two phones never reuse a number
        const old = await c.db.prepare("SELECT data FROM records WHERE company_id = ? AND kind = 'seq' AND id = ?").bind(acc.company_id, r.id).first();
        const o = old ? JSON.parse(old.data) : {};
        data = { ...o, ...data };
        for (const k of Object.keys(data)) data[k] = Math.max(Number(o[k]) || 0, Number(data[k]) || 0);
      }
      rows.push({ kind: r.kind, id: r.id, text: JSON.stringify(data), deleted: !!r.deleted });
      if (r.kind === 'user' && r.deleted) gone.push(r.id);   // removing a person ends their sign-in
    }
    if (rows.length) {
      batch.push(c.db.prepare('UPDATE companies SET rev = rev + ? WHERE id = ?').bind(rows.length, acc.company_id), ...recordStatements(c, acc.company_id, rows));
      for (const id of gone) batch.push(
        c.db.prepare('DELETE FROM sessions WHERE account_id IN (SELECT id FROM accounts WHERE company_id = ? AND user_id = ?)').bind(acc.company_id, id),
        c.db.prepare('DELETE FROM accounts WHERE company_id = ? AND user_id = ?').bind(acc.company_id, id));
    }
    batch.push(c.db.prepare('SELECT rev FROM companies WHERE id = ?').bind(acc.company_id));
    const res = await c.db.batch(batch);
    return { ok: true, rev: res[res.length - 1].results[0].rev };
  },

  /* Which team members can sign in (owner only). */
  'GET /api/logins': async c => {
    const acc = await need(c);
    if (!(acc.roles || []).includes('owner')) throw new Fail(403, 'Only the owner can see sign-ins.');
    const r = await c.db.prepare('SELECT user_id, phone FROM accounts WHERE company_id = ?').bind(acc.company_id).all();
    return { ok: true, logins: r.results.map(l => ({ userId: l.user_id, phone: l.phone })) };
  },

  /* Owner sets or resets a team member's sign-in; anyone can change their own password. */
  'POST /api/password': async (c, b) => {
    const acc = await need(c), roles = acc.roles || [];
    const userId = b.userId || acc.user_id, self = userId === acc.user_id;
    if (!self && !roles.includes('owner')) throw new Fail(403, 'Only the owner can set sign-ins for the team.');
    if (!okId(userId)) throw new Fail(400, 'Unknown person.');
    if (String(b.password || '').length < 8) throw new Fail(400, 'Choose a password of at least 8 characters.');
    if (self && !(await checkPassword(b.current, acc))) throw new Fail(401, 'Your current password is not right.');
    const target = self ? acc : await c.db.prepare('SELECT * FROM accounts WHERE company_id = ? AND user_id = ?').bind(acc.company_id, userId).first();
    const phone = normPhone(b.phone) || (target && target.phone);
    if (!phone || phone.length !== 10) throw new Fail(400, 'Enter their 10-digit mobile number.');
    const taken = await c.db.prepare('SELECT id FROM accounts WHERE phone = ?').bind(phone).first();
    if (taken && (!target || taken.id !== target.id)) throw new Fail(409, 'That mobile number already has a sign-in.');
    const { salt, hash } = await hashPassword(c, b.password);
    if (target) {
      const batch = [c.db.prepare('UPDATE accounts SET phone = ?, salt = ?, hash = ? WHERE id = ?').bind(phone, salt, hash, target.id)];
      if (!self) batch.push(c.db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(target.id));
      await c.db.batch(batch);
    } else {
      await c.db.prepare('INSERT INTO accounts (id, company_id, user_id, phone, salt, hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(newId(), acc.company_id, userId, phone, salt, hash, new Date().toISOString()).run();
    }
    return { ok: true };
  },

  'PUT /api/photo': async (c, b) => {
    const acc = await member(c);
    if (!okId(b.id) || typeof b.data !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(b.data)) throw new Fail(400, 'That photo could not be read.');
    await c.db.prepare('INSERT INTO photos (company_id, id, data) VALUES (?, ?, ?) ON CONFLICT (company_id, id) DO UPDATE SET data = excluded.data').bind(acc.company_id, b.id, b.data).run();
    return { ok: true };
  },
  'GET /api/photo': async c => {
    const acc = await need(c);
    const row = acc.roles && await c.db.prepare('SELECT data FROM photos WHERE company_id = ? AND id = ?').bind(acc.company_id, c.url.searchParams.get('id') || '').first();
    if (!row) throw new Fail(404, 'No such photo.');
    return { ok: true, data: row.data };
  },
};

/* ---------- http ---------- */
function json(c, status, body) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (c.cookie) headers['Set-Cookie'] = c.cookie;
  return new Response(JSON.stringify(body), { status, headers });
}
async function readBody(req) {
  if (Number(req.headers.get('content-length')) > MAX_BODY) throw new Fail(413, 'That is too large to save.');
  const text = await req.text();
  if (text.length > MAX_BODY) throw new Fail(413, 'That is too large to save.');
  try { return text ? JSON.parse(text) : {}; } catch (e) { throw new Fail(400, 'That request could not be read.'); }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);      // anything else is one of the app's files
    const c = { req, env, url, db: env.DB, cookie: null };
    try {
      const handler = API[`${req.method} ${url.pathname}`];
      if (!handler) throw new Fail(404, 'Not found.');
      let body = {};
      if (req.method !== 'GET') {
        // Changes must come from our own page: a custom header cannot be sent cross-site without permission we never give.
        if (req.headers.get('x-alavu') !== '1' || !/^application\/json/.test(req.headers.get('content-type') || '')) throw new Fail(403, 'Request refused.');
        body = await readBody(req);
        if (!body || typeof body !== 'object') throw new Fail(400, 'That request could not be read.');
      }
      return json(c, 200, await handler(c, body));
    } catch (e) {
      if (!(e instanceof Fail)) console.error(req.method, url.pathname, e && e.stack || e);
      return json(c, e.status || 500, { ok: false, error: e instanceof Fail ? e.message : 'Something went wrong on the server.' });
    }
  },
};

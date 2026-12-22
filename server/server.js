'use strict';
/* Alavu server: serves the web app and keeps each company's data in one SQLite file.
   No packages to install. Needs Node 22.13 or newer (built-in node:sqlite).
   Run:  node server/server.js
   Settings: PORT (default 8080), IP (address to listen on, default all), DATA_DIR (default ./data),
             TRUST_PROXY=1 when a host's proxy sits in front. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 8080;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const APP_DIR = path.resolve(__dirname, '..', 'app');
const SESSION_DAYS = 30;
const MAX_BODY = 2 * 1024 * 1024;
const KINDS = ['business', 'seq', 'user', 'type', 'vendor', 'job', 'expense'];
const OWNER_ONLY = ['business', 'user', 'type', 'vendor'];     // only an owner may change these

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'alavu.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS companies (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), user_id TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, hash TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS records (company_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, rev INTEGER NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (company_id, kind, id));
  CREATE INDEX IF NOT EXISTS records_rev ON records (company_id, rev);
  CREATE TABLE IF NOT EXISTS photos (company_id TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (company_id, id));
`);
const q = sql => db.prepare(sql);
const Q = {
  company: q('SELECT * FROM companies WHERE id = ?'),
  addCompany: q('INSERT INTO companies (id, name, created_at) VALUES (?, ?, ?)'),
  bump: q('UPDATE companies SET rev = rev + 1 WHERE id = ? RETURNING rev'),
  byPhone: q('SELECT * FROM accounts WHERE phone = ?'),
  byUser: q('SELECT * FROM accounts WHERE company_id = ? AND user_id = ?'),
  addAccount: q('INSERT INTO accounts (id, company_id, user_id, phone, salt, hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
  setLogin: q('UPDATE accounts SET phone = ?, salt = ?, hash = ? WHERE id = ?'),
  delAccount: q('DELETE FROM accounts WHERE company_id = ? AND user_id = ?'),
  logins: q('SELECT user_id, phone FROM accounts WHERE company_id = ?'),
  addSession: q('INSERT INTO sessions (token_hash, account_id, expires) VALUES (?, ?, ?)'),
  session: q('SELECT a.* FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND s.expires > ?'),
  delSession: q('DELETE FROM sessions WHERE token_hash = ?'),
  delSessionsOf: q('DELETE FROM sessions WHERE account_id = ?'),
  sweep: q('DELETE FROM sessions WHERE expires <= ?'),
  record: q('SELECT data, deleted FROM records WHERE company_id = ? AND kind = ? AND id = ?'),
  put: q(`INSERT INTO records (company_id, kind, id, data, rev, deleted) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (company_id, kind, id) DO UPDATE SET data = excluded.data, rev = excluded.rev, deleted = excluded.deleted`),
  since: q('SELECT kind, id, data, deleted, rev FROM records WHERE company_id = ? AND rev > ? ORDER BY rev'),
  putPhoto: q('INSERT INTO photos (company_id, id, data) VALUES (?, ?, ?) ON CONFLICT (company_id, id) DO UPDATE SET data = excluded.data'),
  photo: q('SELECT data FROM photos WHERE company_id = ? AND id = ?'),
};

/* ---------- small helpers ---------- */
const now = () => Date.now();
const newId = () => crypto.randomBytes(12).toString('hex');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const normPhone = p => String(p || '').replace(/\D/g, '').slice(-10);
const okId = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s);
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(String(password), salt, 64).toString('hex') };
}
function checkPassword(password, acc) {
  const a = Buffer.from(hashPassword(password, acc.salt).hash, 'hex'), b = Buffer.from(acc.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
class Fail extends Error { constructor(status, message) { super(message); this.status = status; } }
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

/* Sign-in attempts: at most 10 per phone-and-address in 15 minutes. */
const attempts = new Map();
function throttle(key) {
  const t = now(), a = (attempts.get(key) || []).filter(x => t - x < 15 * 60e3);
  if (a.length >= 10) throw new Fail(429, 'Too many tries. Wait 15 minutes and try again.');
  a.push(t); attempts.set(key, a);
}
setInterval(() => { attempts.clear(); Q.sweep.run(now()); }, 60 * 60e3).unref();

/* ---------- sessions ---------- */
function cookieOf(req) {
  const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '');
  return m ? m[1] : null;
}
const isHttps = req => req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted;
function startSession(req, res, accountId) {
  const token = crypto.randomBytes(32).toString('hex');
  Q.addSession.run(sha(token), accountId, now() + SESSION_DAYS * 864e5);
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${isHttps(req) ? '; Secure' : ''}`);
}
function endSession(req, res) {
  const t = cookieOf(req);
  if (t) Q.delSession.run(sha(t));
  res.setHeader('Set-Cookie', `sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${isHttps(req) ? '; Secure' : ''}`);
}
function accountOf(req) {
  const t = cookieOf(req);
  return t ? Q.session.get(sha(t), now()) : null;
}
function need(req) {
  const acc = accountOf(req);
  if (!acc) throw new Fail(401, 'Please sign in again.');
  return acc;
}
function rolesOf(acc) {
  const r = Q.record.get(acc.company_id, 'user', acc.user_id);
  if (!r || r.deleted) return null;                 // removed from the team
  try { return JSON.parse(r.data).roles || []; } catch (e) { return []; }
}
/* Behind a host's proxy (TRUST_PROXY=1) the visitor's address is the last one the proxy added. */
const ipOf = req => (process.env.TRUST_PROXY === '1' && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;
const who = acc => ({ userId: acc.user_id, companyId: acc.company_id, phone: acc.phone });

/* ---------- api ---------- */
const API = {
  'GET /api/me': req => { const acc = accountOf(req); return { ok: true, user: acc && rolesOf(acc) ? who(acc) : null }; },

  'POST /api/signup': (req, res, b) => {
    const phone = normPhone(b.phone), name = String(b.business || '').trim().slice(0, 120);
    if (phone.length !== 10) throw new Fail(400, 'Enter a 10-digit mobile number.');
    if (String(b.password || '').length < 8) throw new Fail(400, 'Choose a password of at least 8 characters.');
    if (!name || !okId(b.userId)) throw new Fail(400, 'Enter your business name.');
    throttle('signup ' + ipOf(req));
    if (Q.byPhone.get(phone)) throw new Fail(409, 'That mobile number already has an account. Sign in instead.');
    const first = Array.isArray(b.records) ? b.records : [];
    if (first.length > 500 || first.some(r => !r || !KINDS.includes(r.kind) || !okId(r.id) || typeof r.data !== 'object' || !r.data)) throw new Fail(400, 'That request could not be read.');
    const mine = first.find(r => r.kind === 'user' && r.id === b.userId);
    if (first.some(r => r.kind === 'user' && r !== mine) || (mine && !(mine.data.roles || []).includes('owner'))) throw new Fail(400, 'That request could not be read.');
    const companyId = newId(), accountId = newId(), { salt, hash } = hashPassword(b.password), at = new Date().toISOString();
    tx(() => {
      Q.addCompany.run(companyId, name, at);
      Q.addAccount.run(accountId, companyId, b.userId, phone, salt, hash, at);
      const rev = Q.bump.get(companyId).rev;         // the owner exists from the first moment, so they can write the rest
      Q.put.run(companyId, 'user', b.userId, JSON.stringify({ id: b.userId, name: String(b.owner || 'Owner').slice(0, 80), phone, roles: ['owner'] }), rev, 0);
      for (const r of first) Q.put.run(companyId, r.kind, r.id, JSON.stringify(r.data), Q.bump.get(companyId).rev, 0);   // starting catalog, saved with the account or not at all
    });
    startSession(req, res, accountId);
    return { ok: true, user: { userId: b.userId, companyId, phone } };
  },

  'POST /api/login': (req, res, b) => {
    const phone = normPhone(b.phone);
    throttle(`login ${phone} ${ipOf(req)}`);
    const acc = Q.byPhone.get(phone);
    if (!acc || !checkPassword(b.password, acc) || !rolesOf(acc)) throw new Fail(401, 'Mobile number or password is not right.');
    startSession(req, res, acc.id);
    return { ok: true, user: who(acc) };
  },

  'POST /api/logout': (req, res) => { endSession(req, res); return { ok: true }; },

  /* Everything changed since the revision the browser already has. */
  'GET /api/pull': (req, res, b, url) => {
    const acc = need(req);
    if (!rolesOf(acc)) { endSession(req, res); throw new Fail(401, 'You are no longer on this team.'); }
    const since = Math.max(0, parseInt(url.searchParams.get('since'), 10) || 0);
    const rows = Q.since.all(acc.company_id, since);
    return { ok: true, rev: Q.company.get(acc.company_id).rev, records: rows.map(r => ({ kind: r.kind, id: r.id, deleted: !!r.deleted, rev: r.rev, data: r.deleted ? null : JSON.parse(r.data) })) };
  },

  /* Save changed records. Last save wins per record (one job, one expense, one team member...). */
  'POST /api/push': (req, res, b) => {
    const acc = need(req), roles = rolesOf(acc);
    if (!roles) throw new Fail(401, 'You are no longer on this team.');
    const owner = roles.includes('owner'), list = Array.isArray(b.records) ? b.records : [];
    if (list.length > 2000) throw new Fail(413, 'Too many changes in one go.');
    for (const r of list) {
      if (!r || !KINDS.includes(r.kind) || !okId(r.id)) throw new Fail(400, 'That change could not be read.');
      if (!owner && OWNER_ONLY.includes(r.kind)) throw new Fail(403, 'Only the owner can change business settings, rates, vendors and the team.');
    }
    const rev = tx(() => {
      let rev = 0;
      for (const r of list) {
        let data = r.deleted ? {} : r.data;
        if (r.kind === 'seq' && !r.deleted) {        // counters only ever go up, so two phones never reuse a number
          const old = Q.record.get(acc.company_id, 'seq', r.id), o = old ? JSON.parse(old.data) : {};
          data = { ...o, ...data };
          for (const k of Object.keys(data)) data[k] = Math.max(Number(o[k]) || 0, Number(data[k]) || 0);
        }
        rev = Q.bump.get(acc.company_id).rev;
        Q.put.run(acc.company_id, r.kind, r.id, JSON.stringify(data), rev, r.deleted ? 1 : 0);
        if (r.kind === 'user' && r.deleted) Q.delAccount.run(acc.company_id, r.id);   // removing a person ends their sign-in
      }
      return rev || Q.company.get(acc.company_id).rev;
    });
    return { ok: true, rev };
  },

  /* Which team members can sign in (owner only). */
  'GET /api/logins': req => {
    const acc = need(req);
    if (!(rolesOf(acc) || []).includes('owner')) throw new Fail(403, 'Only the owner can see sign-ins.');
    return { ok: true, logins: Q.logins.all(acc.company_id).map(l => ({ userId: l.user_id, phone: l.phone })) };
  },

  /* Owner sets or resets a team member's sign-in; anyone can change their own password. */
  'POST /api/password': (req, res, b) => {
    const acc = need(req), roles = rolesOf(acc) || [];
    const userId = b.userId || acc.user_id, self = userId === acc.user_id;
    if (!self && !roles.includes('owner')) throw new Fail(403, 'Only the owner can set sign-ins for the team.');
    if (!okId(userId)) throw new Fail(400, 'Unknown person.');
    if (String(b.password || '').length < 8) throw new Fail(400, 'Choose a password of at least 8 characters.');
    if (self && !checkPassword(b.current, acc)) throw new Fail(401, 'Your current password is not right.');
    const target = Q.byUser.get(acc.company_id, userId);
    const phone = normPhone(b.phone) || (target && target.phone);
    if (!phone || phone.length !== 10) throw new Fail(400, 'Enter their 10-digit mobile number.');
    const taken = Q.byPhone.get(phone);
    if (taken && (!target || taken.id !== target.id)) throw new Fail(409, 'That mobile number already has a sign-in.');
    const { salt, hash } = hashPassword(b.password);
    if (target) { Q.setLogin.run(phone, salt, hash, target.id); if (!self) Q.delSessionsOf.run(target.id); }
    else Q.addAccount.run(newId(), acc.company_id, userId, phone, salt, hash, new Date().toISOString());
    return { ok: true };
  },

  'PUT /api/photo': (req, res, b) => {
    const acc = need(req);
    if (!rolesOf(acc)) throw new Fail(401, 'You are no longer on this team.');
    if (!okId(b.id) || typeof b.data !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(b.data)) throw new Fail(400, 'That photo could not be read.');
    Q.putPhoto.run(acc.company_id, b.id, b.data);
    return { ok: true };
  },
  'GET /api/photo': (req, res, b, url) => {
    const acc = need(req), row = rolesOf(acc) && Q.photo.get(acc.company_id, url.searchParams.get('id') || '');
    if (!row) throw new Fail(404, 'No such photo.');
    return { ok: true, data: row.data };
  },
};

/* ---------- http ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
function send(res, status, body, type = 'application/json') {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(status, { ...HEADERS, 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'no-cache' });
  res.end(buf);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(new Fail(413, 'That is too large to save.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(new Fail(400, 'That request could not be read.')); } });
    req.on('error', reject);
  });
}
function serveFile(req, res, pathname) {
  let rel; try { rel = decodeURIComponent(pathname); } catch (e) { return send(res, 400, 'Bad request', 'text/plain'); }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(APP_DIR, '.' + rel);
  if (file !== APP_DIR && !file.startsWith(APP_DIR + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.readFile(file, (err, buf) => err ? send(res, 404, 'Not found', 'text/plain') : send(res, 200, buf, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream'));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', 'text/plain');
      return serveFile(req, res, url.pathname);
    }
    const handler = API[`${req.method} ${url.pathname}`];
    if (!handler) throw new Fail(404, 'Not found.');
    let body = {};
    if (req.method !== 'GET') {
      // Changes must come from our own page: a custom header cannot be sent cross-site without permission we never give.
      if (req.headers['x-alavu'] !== '1' || !/^application\/json/.test(req.headers['content-type'] || '')) throw new Fail(403, 'Request refused.');
      body = await readBody(req);
    }
    send(res, 200, handler(req, res, body, url));
  } catch (e) {
    if (!(e instanceof Fail)) console.error(new Date().toISOString(), req.method, url.pathname, e);
    if (!res.headersSent) send(res, e.status || 500, { ok: false, error: e instanceof Fail ? e.message : 'Something went wrong on the server.' });
  }
});
server.listen(PORT, process.env.IP || undefined, () => console.log(`Alavu is running on http://localhost:${PORT}  (data in ${DATA_DIR})`));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => { db.close(); process.exit(0); }));

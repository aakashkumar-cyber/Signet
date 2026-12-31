// Signet (IDCUBE Email Signature Manager) — zero-dependency Node server (Node 18+).
// Serves the dashboard, stores shared state in data.json, and pushes signatures
// into Gmail via the Gmail API using a Google Workspace service account
// with domain-wide delegation.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

// ---- .env ----
try {
  for (const l of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !l.trim().startsWith('#') && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
} catch {}
const PORT = +process.env.PORT || 8080;
const PASS = process.env.ADMIN_PASSWORD || '';
const DOMAIN = (process.env.ALLOWED_DOMAIN || 'idcubesystems.com').toLowerCase();
const KEYFILE = path.resolve(__dirname, process.env.GOOGLE_SERVICE_ACCOUNT_FILE || './service-account.json');
const DATA = path.join(process.env.DATA_DIR || __dirname, 'data.json');
const HOST = process.env.HOST || (process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1');
const SCOPE = 'https://www.googleapis.com/auth/gmail.settings.basic';

let sa = null;
try { sa = JSON.parse(fs.readFileSync(KEYFILE, 'utf8')); } catch {}

// ---- Google auth (JWT bearer, impersonating each user) ----
const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
async function tokenFor(user) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
    iss: sa.client_email, sub: user, scope: SCOPE,
    aud: sa.token_uri || 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3000 });
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
  const r = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + sig }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error_description || j.error || 'token error');
  return j.access_token;
}
async function setSignature(email, html) {
  if (html.length > 10000) throw new Error('Signature is ' + html.length + ' chars; Gmail limit is 10,000');
  const tok = await tokenFor(email);
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/settings/sendAs/' + encodeURIComponent(email), {
    method: 'PATCH', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify({ signature: html }) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error?.message || 'Gmail error ' + r.status); }
}

// ---- http ----
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
const readBody = req => new Promise((ok, no) => { let d = ''; req.on('data', c => { d += c; if (d.length > 8e6) { no(new Error('too large')); req.destroy(); } }); req.on('end', () => ok(d)); });
const readBuf = req => new Promise((ok, no) => { const c = []; let n = 0; req.on('data', d => { n += d.length; if (n > 25e6) { no(new Error('file too large')); req.destroy(); } else c.push(d); }); req.on('end', () => ok(Buffer.concat(c))); });
const { parseMaster, mergeMaster } = require('./master-import');
const okAuth = req => {
  if (!PASS) return true;
  const h = (req.headers.authorization || '').split(' ')[1] || '';
  const p = Buffer.from(h, 'base64').toString().split(':').slice(1).join(':');
  const a = Buffer.from(p), b = Buffer.from(PASS);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

http.createServer(async (req, res) => {
  try {
    if (!okAuth(req)) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Signet"' }); return res.end('Login required'); }
    const url = req.url.split('?')[0];
    if (req.method === 'GET' && (url === '/' || url === '/index.html'))
      return send(res, 200, fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8'), 'text/html; charset=utf-8');
    if (req.method === 'GET' && url.startsWith('/assets/')) {
      const f = path.join(__dirname, 'assets', path.basename(url));
      if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }); return res.end(fs.readFileSync(f)); }
    }
    if (url === '/api/status') return send(res, 200, { configured: !!sa, domain: DOMAIN, serviceAccount: sa?.client_email || null });
    if (url === '/api/state' && req.method === 'GET')
      return send(res, 200, fs.existsSync(DATA) ? fs.readFileSync(DATA, 'utf8') : 'null');
    if (url === '/api/state' && req.method === 'PUT') {
      const body = await readBody(req); JSON.parse(body); fs.writeFileSync(DATA, body); return send(res, 200, { ok: true });
    }
    if (url === '/api/import-master' && req.method === 'POST') {
      const parsed = parseMaster(await readBuf(req));
      const S = fs.existsSync(DATA) ? JSON.parse(fs.readFileSync(DATA, 'utf8')) : { emps: [], nid: 1 };
      if (fs.existsSync(DATA)) fs.copyFileSync(DATA, DATA.replace(/data\.json$/, 'data.backup.json'));
      const summary = mergeMaster(S, parsed); fs.writeFileSync(DATA, JSON.stringify(S));
      return send(res, 200, { summary, state: S });
    }
    if (url === '/api/push' && req.method === 'POST') {
      if (!sa) return send(res, 400, { error: 'Google service account not configured on the server (see README).' });
      const { items } = JSON.parse(await readBody(req)); // [{email, html}]
      if ((items || []).length > 25) return send(res, 400, { error: 'Safety limit: at most 25 signatures per request. Push employees individually or in small groups.' });
      const results = [];
      for (const { email, html } of items || []) {
        const e = String(email || '').toLowerCase();
        if (!e.endsWith('@' + DOMAIN)) { results.push({ email, ok: false, error: 'Outside allowed domain' }); continue; }
        try { await setSignature(e, String(html)); results.push({ email, ok: true }); }
        catch (err) { results.push({ email, ok: false, error: err.message }); }
      }
      return send(res, 200, { results });
    }
    send(res, 404, { error: 'not found' });
  } catch (e) { send(res, 500, { error: e.message }); }
}).listen(PORT, HOST, () => console.log(`Signet: http://localhost:${PORT}  (Gmail push: ${sa ? 'configured' : 'NOT configured'})`));

// HNTR AI backend on Cloudflare Workers.
//  POST /            Ask HNTR: gpt-oss-120b (Apache 2.0) on Workers AI. The browser never sees a key.
//  POST /auth/signup {email,password}   POST /auth/login {email,password}   POST /auth/logout
//  POST /contact {name,reply_to,message}  (stored in D1 table messages; read them in the Cloudflare D1 console)
//  GET  /me          GET /company       PUT /company {data}                 POST /account/delete {password}
// Accounts live in D1 (binding DB). Passwords: PBKDF2-SHA256, 100k iterations, per-user salt.
// Sessions: random 256-bit bearer token; only its SHA-256 is stored; 30-day expiry.
const ALLOWED = [/^https:\/\/hunterhassan09\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^https:\/\/([a-z0-9-]+\.)*hntr[a-z0-9-]*\.[a-z]+$/];
const MODEL = '@cf/openai/gpt-oss-120b';
const DAY = 86400e3, SESSION_DAYS = 30, MAX_COMPANY = 600000;
const enc = new TextEncoder();
function cors(origin) {
  const ok = ALLOWED.some(r => r.test(origin || ''));
  return { 'access-control-allow-origin': ok ? origin : 'https://hunterhassan09.github.io', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS', 'access-control-allow-headers': 'content-type, authorization', 'access-control-max-age': '86400', 'vary': 'origin' };
}
const json = (h, obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...h, 'content-type': 'application/json', 'cache-control': 'no-store' } });
function pickText(out) {
  if (!out) return '';
  if (typeof out === 'string') return out;
  if (typeof out.response === 'string') return out.response;
  if (Array.isArray(out.choices)) return out.choices.map(c => c.message?.content || c.text || '').join('');
  if (Array.isArray(out.output)) { const msg = out.output.filter(o => o.type === 'message'); return (msg.length ? msg : out.output.slice(-1)).flatMap(o => o.content || []).filter(c => !c.type || c.type === 'output_text' || c.type === 'text').map(c => c.text || '').join(''); }
  if (typeof out.output_text === 'string') return out.output_text;
  return '';
}
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = n => b64u(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => b64u(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function pbkdf2(pw, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return b64u(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, key, 256));
}
function same(a, b) { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
const okEmail = e => typeof e === 'string' && e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
const okPw = p => typeof p === 'string' && p.length >= 8 && p.length <= 200;
async function limited(env, key, max, windowMs) {
  const now = Date.now(), r = await env.DB.prepare('SELECT n, reset_at FROM attempts WHERE key=?').bind(key).first();
  if (!r || r.reset_at < now) { await env.DB.prepare('INSERT OR REPLACE INTO attempts (key,n,reset_at) VALUES (?,1,?)').bind(key, now + windowMs).run(); return false; }
  if (r.n >= max) return true;
  await env.DB.prepare('UPDATE attempts SET n=n+1 WHERE key=?').bind(key).run(); return false;
}
async function newSession(env, uid) {
  const token = rand(32);
  await env.DB.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').bind(await sha(token), uid, Date.now() + SESSION_DAYS * DAY).run();
  return token;
}
async function userFrom(req, env) {
  const m = (req.headers.get('authorization') || '').match(/^Bearer ([A-Za-z0-9_-]{20,80})$/); if (!m) return null;
  const th = await sha(m[1]);
  const r = await env.DB.prepare('SELECT u.id, u.email, s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?').bind(th).first();
  if (!r || r.expires_at < Date.now()) return null;
  return { id: r.id, email: r.email, th };
}
async function body(req, max = 20000) { const t = await req.text(); if (t.length > max) throw new Error('too large'); return JSON.parse(t || '{}'); }

async function chat(req, env, h) {
  let b; try { b = await body(req, 40000); } catch { return json(h, { error: 'bad request' }, 400); }
  const msgs = Array.isArray(b.messages) ? b.messages.slice(-8) : [];
  if (!msgs.length) return json(h, { error: 'bad request' }, 400);
  const ip = req.headers.get('cf-connecting-ip') || 'x';
  if (env.DB && await limited(env, 'chat:' + ip, 240, 3600e3)) return json(h, { error: 'Too many requests. Try again in an hour.' }, 429);
  const system = msgs.filter(m => m.role === 'system').map(m => String(m.content)).join('\n');
  const input = msgs.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content) }));
  try {
    const out = await env.AI.run(MODEL, { instructions: system, input, reasoning: { effort: 'low' } });
    return json(h, { text: pickText(out) });
  } catch (e) { return json(h, { error: 'model unavailable' }, 502); }
}

export default {
  async fetch(req, env) {
    const h = cors(req.headers.get('origin')), url = new URL(req.url), p = url.pathname.replace(/\/+$/, '') || '/';
    if (req.method === 'OPTIONS') return new Response(null, { headers: h });
    try {
      if (p === '/' && req.method === 'GET') return json(h, { ok: true, model: MODEL, accounts: !!env.DB });
      if (p === '/' && req.method === 'POST') return chat(req, env, h);
      if (!env.DB) return json(h, { error: 'Accounts are not configured.' }, 503);
      const ip = req.headers.get('cf-connecting-ip') || 'x';

      if (p === '/contact' && req.method === 'POST') {
        let b; try { b = await body(req, 8000); } catch { return json(h, { error: 'Message is too long.' }, 400); }
        const msg = String(b.message || '').trim().slice(0, 4000), reply = String(b.reply_to || '').trim().slice(0, 200), name = String(b.name || '').trim().slice(0, 120);
        if (msg.length < 5) return json(h, { error: 'Write a message first.' }, 400);
        if (!reply) return json(h, { error: 'Add an email or phone number so we can reply.' }, 400);
        if (await limited(env, 'contact:' + ip, 5, 3600e3)) return json(h, { error: 'Too many messages. Try again in an hour.' }, 429);
        await env.DB.prepare('INSERT INTO messages (id,name,reply_to,message,created_at) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(), name, reply, msg, Date.now()).run();
        return json(h, { ok: true });
      }

      if ((p === '/auth/signup' || p === '/auth/login') && req.method === 'POST') {
        let b; try { b = await body(req); } catch { return json(h, { error: 'Bad request.' }, 400); }
        const email = String(b.email || '').trim().toLowerCase(), pw = b.password;
        if (!okEmail(email)) return json(h, { error: 'Enter a valid email address.' }, 400);
        if (!okPw(pw)) return json(h, { error: 'Password must be at least 8 characters.' }, 400);
        if (await limited(env, 'auth-ip:' + ip, 30, 900e3) || await limited(env, 'auth-em:' + email, 10, 900e3)) return json(h, { error: 'Too many attempts. Wait 15 minutes and try again.' }, 429);
        if (p === '/auth/signup') {
          if (await env.DB.prepare('SELECT 1 FROM users WHERE email=?').bind(email).first()) return json(h, { error: 'An account with this email already exists. Sign in instead.' }, 409);
          const id = crypto.randomUUID(), salt = rand(16);
          await env.DB.prepare('INSERT INTO users (id,email,pw_hash,salt,created_at) VALUES (?,?,?,?,?)').bind(id, email, await pbkdf2(pw, salt), salt, Date.now()).run();
          return json(h, { token: await newSession(env, id), email });
        }
        const u = await env.DB.prepare('SELECT id,pw_hash,salt FROM users WHERE email=?').bind(email).first();
        const hash = await pbkdf2(pw, u ? u.salt : 'no-such-user-salt');
        if (!u || !same(hash, u.pw_hash)) return json(h, { error: 'Email or password is wrong.' }, 401);
        await env.DB.prepare('DELETE FROM sessions WHERE user_id=? AND expires_at<?').bind(u.id, Date.now()).run();
        return json(h, { token: await newSession(env, u.id), email });
      }

      const u = await userFrom(req, env);
      if (!u) return json(h, { error: 'Please sign in again.' }, 401);
      if (p === '/auth/logout' && req.method === 'POST') { await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(u.th).run(); return json(h, { ok: true }); }
      if (p === '/me' && req.method === 'GET') { const c = await env.DB.prepare('SELECT updated_at FROM companies WHERE user_id=?').bind(u.id).first(); return json(h, { email: u.email, saved_at: c ? c.updated_at : null }); }
      if (p === '/company' && req.method === 'GET') { const c = await env.DB.prepare('SELECT data, updated_at FROM companies WHERE user_id=?').bind(u.id).first(); return json(h, c ? { data: JSON.parse(c.data), saved_at: c.updated_at } : { data: null }); }
      if (p === '/company' && req.method === 'PUT') {
        let b; try { b = await body(req, MAX_COMPANY); } catch { return json(h, { error: 'Company file is too large.' }, 413); }
        if (!b.data || typeof b.data !== 'object') return json(h, { error: 'Nothing to save.' }, 400);
        if (await limited(env, 'save:' + u.id, 300, 3600e3)) return json(h, { error: 'Too many saves. Try again later.' }, 429);
        const now = Date.now();
        await env.DB.prepare('INSERT INTO companies (user_id,data,updated_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at').bind(u.id, JSON.stringify(b.data), now).run();
        return json(h, { ok: true, saved_at: now });
      }
      if (p === '/account/delete' && req.method === 'POST') {
        let b; try { b = await body(req); } catch { return json(h, { error: 'Bad request.' }, 400); }
        const r = await env.DB.prepare('SELECT pw_hash,salt FROM users WHERE id=?').bind(u.id).first();
        if (!r || !same(await pbkdf2(String(b.password || ''), r.salt), r.pw_hash)) return json(h, { error: 'Password is wrong.' }, 401);
        await env.DB.batch([env.DB.prepare('DELETE FROM companies WHERE user_id=?').bind(u.id), env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(u.id), env.DB.prepare('DELETE FROM users WHERE id=?').bind(u.id)]);
        return json(h, { ok: true });
      }
      return json(h, { error: 'Not found.' }, 404);
    } catch (e) { return json(h, { error: 'Server error. Try again.' }, 500); }
  }
};

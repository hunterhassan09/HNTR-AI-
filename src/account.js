// ---------- accounts, cloud saving, contact ----------
const API = HNTR_AI_ENDPOINT, TOK = 'hntr-ai-session-v1';
let session = null; try { session = JSON.parse(localStorage.getItem(TOK) || 'null'); } catch (e) {}
const amsg = t => { $('acct-msg').textContent = t || ''; };
async function api(path, opt = {}) {
  const r = await fetch(API + path, { ...opt, headers: { 'content-type': 'application/json', ...(session ? { authorization: 'Bearer ' + session.token } : {}), ...(opt.headers || {}) } });
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (r.status === 401 && session && !/^\/auth\//.test(path)) { setSession(null); }
  if (!r.ok) throw new Error(j.error || 'Could not reach the server. Check your connection.');
  return j;
}
const when = ts => ts ? new Date(ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
function setSession(s) { session = s; try { s ? localStorage.setItem(TOK, JSON.stringify(s)) : localStorage.removeItem(TOK); } catch (e) {} renderAcct(); }
function renderAcct() {
  $('acct-btn').textContent = session ? session.email.split('@')[0].slice(0, 18) : 'Sign in';
  $('acct-btn').title = session ? 'Signed in as ' + session.email : 'Sign in or create a free account';
  $('acct-out').hidden = !!session; $('acct-in').hidden = !session;
  if (session) { $('acct-who').textContent = session.email; $('acct-saved').textContent = session.saved_at ? `Your company is saved to your account. Last saved ${when(session.saved_at)}. Changes save automatically.` : 'Nothing saved to your account yet. Changes save automatically from now on.'; }
}
let mode = 'in';
function setMode(m) { mode = m; $('acct-m-in').setAttribute('aria-pressed', m === 'in'); $('acct-m-up').setAttribute('aria-pressed', m === 'up'); $('acct-go').textContent = m === 'in' ? 'Sign in' : 'Create free account'; $('acct-pw').autocomplete = m === 'in' ? 'current-password' : 'new-password'; amsg(''); }
$('acct-m-in').addEventListener('click', () => setMode('in')); $('acct-m-up').addEventListener('click', () => setMode('up'));
$('acct-btn').addEventListener('click', () => { renderAcct(); amsg(''); $('acct').showModal(); });
let saveT = null, saving = false;
async function pushCompany(manual) {
  if (!session) return; saving = true;
  try { const j = await api('/company', { method: 'PUT', body: JSON.stringify({ data: D }) }); session.saved_at = j.saved_at; setSession(session); if (manual) amsg('Saved to your account.'); }
  catch (e) { if (manual) amsg(e.message); else console.warn('cloud save failed', e); } saving = false;
}
window.cloudSave = () => { if (!session) return; clearTimeout(saveT); saveT = setTimeout(() => pushCompany(false), 1500); };
async function pullCompany(confirmReplace) {
  const j = await api('/company');
  if (!j.data) return false;
  if (confirmReplace && EDITED && !confirm(`Replace the company in this browser with "${j.data.company || 'your saved company'}" from your account (saved ${when(j.saved_at)})?`)) return true;
  const d = IO.normCo(j.data); session.saved_at = j.saved_at; setSession(session);
  D = d; EDITED = true; save(false); renderEditors(); renderSetup(); coLine(); renderSourceOptions(); SC = BASE_SC; SCNAME = 'Baseline'; busy(rebase);
  return true;
}
$('acct-form').addEventListener('submit', async e => { e.preventDefault();
  const email = $('acct-email').value.trim(), password = $('acct-pw').value; $('acct-go').disabled = true; amsg(mode === 'in' ? 'Signing in…' : 'Creating your account…');
  try {
    const j = await api(mode === 'in' ? '/auth/login' : '/auth/signup', { method: 'POST', body: JSON.stringify({ email, password }) });
    setSession({ token: j.token, email: j.email, saved_at: null }); $('acct-pw').value = '';
    const me = await api('/me'); session.saved_at = me.saved_at; setSession(session);
    if (me.saved_at) { await pullCompany(true); amsg(`Signed in. Loaded ${D.company} from your account.`); }
    else { await pushCompany(false); amsg(mode === 'in' ? 'Signed in. This browser\u2019s company is now saved to your account.' : 'Account created. Your company is saved to it and will save automatically.'); }
  } catch (err) { amsg(err.message); }
  $('acct-go').disabled = false; });
$('acct-save').addEventListener('click', () => pushCompany(true));
$('acct-load').addEventListener('click', async () => { try { amsg('Loading…'); const ok = await pullCompany(true); amsg(ok ? 'Loaded from your account.' : 'Nothing saved in your account yet.'); } catch (e) { amsg(e.message); } });
$('acct-out-btn').addEventListener('click', async () => { try { await api('/auth/logout', { method: 'POST' }); } catch (e) {} setSession(null); amsg('Signed out. The company stays in this browser.'); });
$('acct-del').addEventListener('click', async () => { const pw = $('acct-del-pw').value; if (!pw) { amsg('Type your password to confirm.'); return; }
  if (!confirm('Delete your HNTR account and the company saved in it? This cannot be undone.')) return;
  try { await api('/account/delete', { method: 'POST', body: JSON.stringify({ password: pw }) }); setSession(null); amsg('Your account and its saved company were deleted.'); } catch (e) { amsg(e.message); } });
// refresh session state on load
if (session) api('/me').then(me => { session.saved_at = me.saved_at; setSession(session); }).catch(() => {});
renderAcct();
// contact
document.addEventListener('click', e => { if (e.target.closest('[data-contact]')) { $('ct-out').textContent = ''; $('contact').showModal(); } });
$('ct-form').addEventListener('submit', async e => { e.preventDefault(); $('ct-send').disabled = true; $('ct-out').textContent = 'Sending…';
  try { await api('/contact', { method: 'POST', body: JSON.stringify({ name: $('ct-name').value, reply_to: $('ct-reply').value, message: $('ct-msg').value }) }); $('ct-out').textContent = 'Sent. We will reply to ' + $('ct-reply').value.trim() + '.'; $('ct-msg').value = ''; }
  catch (err) { $('ct-out').textContent = err.message; } $('ct-send').disabled = false; });

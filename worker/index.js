// Server-side model for "Ask HNTR AI": gpt-oss-120b (Apache 2.0) on Cloudflare Workers AI.
// The browser never sees a key: this Worker calls the model through its AI binding.
const ALLOWED = [/^https:\/\/hunterhassan09\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^https:\/\/([a-z0-9-]+\.)*hntr[a-z0-9-]*\.[a-z]+$/];
const MODEL = '@cf/openai/gpt-oss-120b';
function cors(origin) {
  const ok = ALLOWED.some(r => r.test(origin || ''));
  return { 'access-control-allow-origin': ok ? origin : 'https://hunterhassan09.github.io', 'access-control-allow-methods': 'POST, GET, OPTIONS', 'access-control-allow-headers': 'content-type', 'vary': 'origin' };
}
function pickText(out) {
  if (!out) return '';
  if (typeof out === 'string') return out;
  if (typeof out.response === 'string') return out.response;
  if (Array.isArray(out.choices)) return out.choices.map(c => c.message?.content || c.text || '').join('');
  if (Array.isArray(out.output)) { const msg = out.output.filter(o => o.type === 'message'); return (msg.length ? msg : out.output.slice(-1)).flatMap(o => o.content || []).filter(c => !c.type || c.type === 'output_text' || c.type === 'text').map(c => c.text || '').join(''); }
  if (typeof out.output_text === 'string') return out.output_text;
  return '';
}
export default {
  async fetch(req, env) {
    const h = cors(req.headers.get('origin'));
    if (req.method === 'OPTIONS') return new Response(null, { headers: h });
    if (req.method === 'GET') return new Response(JSON.stringify({ ok: true, model: MODEL }), { headers: { ...h, 'content-type': 'application/json' } });
    if (req.method !== 'POST') return new Response('POST only', { status: 405, headers: h });
    let body; try { body = await req.json(); } catch { return new Response('bad json', { status: 400, headers: h }); }
    const msgs = Array.isArray(body.messages) ? body.messages.slice(-8) : [];
    if (!msgs.length || JSON.stringify(msgs).length > 40000) return new Response('bad request', { status: 400, headers: h });
    const system = msgs.filter(m => m.role === 'system').map(m => String(m.content)).join('\n');
    const input = msgs.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content) }));
    try {
      const out = await env.AI.run(MODEL, { instructions: system, input, reasoning: { effort: 'low' } });
      return new Response(JSON.stringify({ text: pickText(out) }), { headers: { ...h, 'content-type': 'application/json' } });
    } catch (e) {
      return new Response(JSON.stringify({ error: String(e && e.message || e) }), { status: 502, headers: { ...h, 'content-type': 'application/json' } });
    }
  }
};

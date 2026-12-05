// Optional server-side model for "Ask HNTR AI": gpt-oss-120b (Apache 2.0) on Cloudflare Workers AI.
// Deploy:  npx wrangler deploy   (needs a Cloudflare account; wrangler.toml binds Workers AI as AI)
// Then set window.HNTR_AI_ENDPOINT = 'https://<your-worker>.workers.dev' before the site script.
// The browser never sees an API key: the Worker calls the model through its own binding.
const ALLOWED_ORIGINS = ['https://hunterhassan09.github.io'];
export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin') || '';
    const cors = { 'access-control-allow-origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0], 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'POST') return new Response('POST only', { status: 405, headers: cors });
    let body; try { body = await req.json(); } catch { return new Response('bad json', { status: 400, headers: cors }); }
    const msgs = Array.isArray(body.messages) ? body.messages.slice(-6) : [];
    if (!msgs.length || JSON.stringify(msgs).length > 20000) return new Response('bad request', { status: 400, headers: cors });
    const system = msgs.filter(m => m.role === 'system').map(m => String(m.content)).join('\n');
    const input = msgs.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content) }));
    const out = await env.AI.run('@cf/openai/gpt-oss-120b', { instructions: system, input, reasoning: { effort: 'low' } });
    const text = out?.output_text ?? (out?.output || []).flatMap(o => o.content || []).map(c => c.text || '').join('') ?? '';
    return new Response(JSON.stringify({ text }), { headers: { ...cors, 'content-type': 'application/json' } });
  }
};

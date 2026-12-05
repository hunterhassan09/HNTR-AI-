// ===== Ask HNTR: natural language -> optimization scenario -> solver -> explained answer =====
// Tier 1 (always on): bilingual intent parser + solver.  Tier 2 (optional): open-source LLM
// running in the visitor's browser via WebLLM (Qwen3.5, Apache-2.0) to understand free-form
// questions and write the explanation.  Tier 3 (optional): a server endpoint (see /worker)
// serving gpt-oss-120b, set in HNTR_AI_ENDPOINT.
const HNTR_AI_ENDPOINT = window.HNTR_AI_ENDPOINT || '';
const WEBLLM_URL = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.88/+esm';
const LLM_MODELS = { fast: 'Qwen3.5-2B-q4f16_1-MLC', strong: 'Qwen3.5-4B-q4f16_1-MLC' };
let llm = null, llmBusy = false;
const AR = s => /[؀-ۿ]/.test(s);
const T = (ar, en, isAr) => isAr ? ar : en;
const arDigits = s => s.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

function parseIntent(raw) {
  const q = arDigits(raw.toLowerCase());
  const sc = {}, bits = [];
  const pctM = q.match(/([+-]?\d+(?:\.\d+)?)\s*(%|٪|percent|بالمئة|في المية)/);
  let pct = pctM ? parseFloat(pctM[1]) : null;
  const down = /(down|less|drop|decreas|fall|cut|short|lower|reduce|نقص|قل|انخفاض|تقل|ينقص|اقل|أقل)/.test(q);
  if (pct !== null && down && pct > 0) pct = -pct;
  const weeks = [...q.matchAll(/(?:w|week|weeks|اسبوع|أسبوع|الاسبوع|الأسبوع|اسابيع|أسابيع)\s*(\d)(?:\s*(?:-|to|and|و|الى|إلى|ل)\s*(\d))?/g)];
  let wk = [];
  weeks.forEach(m => { const a = +m[1], b = m[2] ? +m[2] : a; for (let i = a; i <= b; i++) if (i >= 1 && i <= 6) wk.push(i - 1); });
  // line breakdown
  const lm = q.match(/(?:line|خط)\s*([abcأبج])/);
  if (lm && /(down|break|fail|stop|outage|maint|off|عطل|تعطل|وقف|توقف|صيانة|عطلان|وقع)/.test(q)) {
    const L = { a: 'A', b: 'B', c: 'C', 'أ': 'A', 'ب': 'B', 'ج': 'C' }[lm[1]];
    const w = wk.length ? wk : [2, 3];
    sc.avail = { [L]: D.weeks.map((x, t) => w.includes(t) ? 0 : 1) };
    bits.push(T(`خط ${L} متوقف في ${w.map(t => D.weeks[t]).join('، ')}`, `Line ${L} down in ${w.map(t => D.weeks[t]).join(', ')}`, AR(raw)));
  }
  if (/(ramadan|رمضان|eid|عيد)/.test(q) && pct === null) pct = 30;
  const PW = { yog: /(yog|زبادي|زبادى|روب)/, lab: /(labn|لبنة|لبنه)/, flav: /(flavou?r|choc|strawberr|نكه|شوكولات|فراول|فليفر)/, milk: /(fresh milk|milk demand|demand for milk|لبن طازج|حليب طازج|طلب (على |ع )?(ال)?(لبن|حليب))/ };
  let prods = D.products.filter(p => (PW[p.id] && PW[p.id].test(q)) || (!PW[p.id] && (q.includes(p.name.toLowerCase()) || (p.name.split(' ')[0].length > 2 && q.includes(p.name.split(' ')[0].toLowerCase()))))).map(p => p.id);
  if (prods.includes('flav') && prods.includes('milk') && !/(fresh milk|لبن طازج|حليب طازج)/.test(q)) prods = prods.filter(x => x !== 'milk');
  if (/(demand|sales|orders|ramadan|peak|طلب|مبيعات|رمضان|عيد|اوردر|يزيد|زاد|زيادة)/.test(q) && pct !== null && !/(milk supply|raw milk|diesel|fuel|سولار|بنزين|وقود|توريد|خام)/.test(q)) {
    const m = 1 + pct / 100, w = wk.length ? wk : [3, 4, 5], wl = w.map(t => D.weeks[t]);
    if (prods.length) { sc.prodWeekMult = {}; prods.forEach(id => sc.prodWeekMult[id] = D.weeks.map((x, t) => w.includes(t) ? m : 1)); }
    else sc.demandMult = D.weeks.map((x, t) => w.includes(t) ? m : 1);
    const who = prods.length ? prods.map(id => D.products.find(p => p.id === id).name).join(' + ') : T('كل المنتجات', 'all products', AR(raw));
    bits.push(T(`طلب ${who} ${pct > 0 ? '+' : ''}${pct}% في ${wl.join('، ')}`, `${who} demand ${pct > 0 ? '+' : ''}${pct}% in ${wl.join(', ')}`, AR(raw)));
  }
  if (/(milk|لبن|حليب|خام)/.test(q) && /(supply|shortage|supplier|raw|توريد|نقص|خام|مورد)/.test(q) && !sc.prodWeekMult && !sc.demandMult) {
    const p = pct !== null ? pct : -15; sc.milkMult = 1 + p / 100;
    bits.push(T(`توريد اللبن الخام ${p > 0 ? '+' : ''}${p}%`, `raw milk supply ${p > 0 ? '+' : ''}${p}%`, AR(raw)));
  }
  if (/(diesel|fuel|truck cost|transport cost|سولار|وقود|بنزين|نقل)/.test(q)) {
    const p = pct !== null ? pct : 40; sc.fuelMult = 1 + p / 100;
    bits.push(T(`تكلفة النقل ${p > 0 ? '+' : ''}${p}%`, `trucking cost ${p > 0 ? '+' : ''}${p}%`, AR(raw)));
  }
  const src = /(borg|برج)/.test(q) ? 'p2' : /(10th|tenth|العاشر)/.test(q) ? 'p1' : /(sadat|السادات)/.test(q) ? 'p3' : null;
  if (src && /(offline|close|shut|down|stop|fail|lost|قفل|اغلاق|إغلاق|توقف|وقف|عطل|خرج)/.test(q)) {
    sc.srcAvail = { [src]: 0 }; bits.push(T(`${D.sources.find(s => s.id === src).name} متوقف`, `${D.sources.find(s => s.id === src).name} offline`, AR(raw)));
  }
  if (/(lead time|supplier delay|delay|late deliver|تأخير|تاخير|المورد)/.test(q) && !sc.milkMult) {
    const p = pct !== null ? pct : 60; sc.leadMult = 1 + p / 100; bits.push(T(`مدة توريد الموردين ${p > 0 ? '+' : ''}${p}%`, `supplier lead times +${p}%`, AR(raw)));
  }
  let kind = bits.length ? 'scenario' : 'info';
  let topic = /(bottleneck|constraint|limit|expensive|اختناق|عنق|قيد)/.test(q) ? 'bottleneck'
    : /(do today|should i|what to do|action|decision|recommend|plan|اعمل|قرار|قرارات|اوصي|توصي|الخطة)/.test(q) ? 'actions'
    : /(truck|ship|deliver|distribut|lane|depot|شاحن|توزيع|نقل|مخزن)/.test(q) ? 'dist'
    : /(buy|purchase|order|stock|inventor|packag|شراء|مشتريات|مخزون|تعبئة)/.test(q) ? 'buy'
    : /(overtime|اوفر|إضافي|اضافي)/.test(q) ? 'ot'
    : /(summary|status|overview|how are we|كيف|الوضع|ملخص|التكلفة|cost|service|تلبية)/.test(q) ? 'summary'
    : 'unknown';
  if (/(add|new product|create|اضيف|أضيف|اضافة منتج|منتج جديد)/.test(q) && kind === 'info') topic = 'setup';
  return { kind, sc, label: bits.join(AR(raw) ? '، ' : ', '), topic };
}

const AR_WORDS = [['Fresh milk 1L', 'لبن طازج 1 لتر'], ['Yogurt 4-pack', 'زبادي 4 قطع'], ['Labneh 500g', 'لبنة 500 جم'], ['Flavoured milk 200ml', 'لبن بالنكهات 200 مل'],
  ['10th of Ramadan plant', 'مصنع العاشر من رمضان'], ['10th of Ramadan', 'العاشر من رمضان'], ['Borg El Arab plant', 'مصنع برج العرب'], ['Borg El Arab', 'برج العرب'], ['Sadat hub', 'مركز السادات'],
  ['Cairo East', 'شرق القاهرة'], ['Giza', 'الجيزة'], ['Alexandria', 'الإسكندرية'], ['Mansoura', 'المنصورة'], ['Tanta', 'طنطا'], ['Assiut', 'أسيوط'],
  ['PET bottle 1L', 'زجاجات PET 1 لتر'], ['Yogurt cup 125g', 'أكواب زبادي 125 جم'], ['Foil lid', 'أغطية ألومنيوم'], ['Labneh tub 500g', 'علب لبنة 500 جم'], ['Carton 200ml', 'كراتين 200 مل'], ['Yogurt culture (kg)', 'بادئ زبادي (كجم)'], ['Sugar (t)', 'سكر (طن)'],
  ['Litre of raw milk', 'لتر لبن خام'], ['Cold-room slot', 'مكان في الثلاجة'], ['all products', 'كل المنتجات']];
function trAr(x) {
  let s = x;
  s = s.replace(/^Approve ([\d.]+) h overtime on Line (\w) in (W\d)$/, 'اعتمد $1 ساعة إضافية على خط $2 في $3')
   .replace(/^(W\d) Line (\w): overtime (\d+) h → (\d+) h$/, '$1 خط $2: الساعات الإضافية من $3 إلى $4 ساعة')
   .replace(/^(W\d) Line (\w): (.+) (\d+) h → (\d+) h$/, '$1 خط $2: $3 من $4 إلى $5 ساعة')
   .replace(/^(.+) → (.+): (\d+) → (\d+) trucks$/, '$1 ← $2: من $3 إلى $4 شاحنة')
   .replace(/^(.+) depot short ([\d,]+) units this week$/, 'عجز $2 وحدة في مخزن $1 هذا الأسبوع')
   .replace(/^(W\d): ([\d,]+) units of (.+) cannot be supplied$/, '$1: لا يمكن توفير $2 وحدة من $3')
   .replace(/^Raise a purchase order for ([\d,]+) (.+)$/, 'أصدر أمر شراء بكمية $1 من $2')
   .replace(/^Build ([\d,]+) extra (.+) in (W\d) for the (W\d) peak$/, 'أنتج $1 إضافية من $2 في $3 استعدادًا لذروة $4')
   .replace(/^Send (\d+) trucks? (.+) to (.+)$/, 'أرسل $1 شاحنة من $2 إلى $3')
   .replace(/^(W\d) on Line (\w): (.+)$/, '$1 على خط $2: $3')
   .replace(/^(.+): now needs a purchase order$/, '$1: يحتاج أمر شراء الآن').replace(/^(.+): no longer needs an order$/, '$1: لم يعد يحتاج أمر شراء')
   .replace(/^Line (\w) hour$/, 'ساعة على خط $1').replace(/Line (\w)/g, 'خط $1').replace(/(\d) h\b/g, '$1 ساعة');
  AR_WORDS.forEach(([e, a]) => { s = s.split(e).join(a); });
  return s;
}
function factsFor(intent, R, isAr) {
  const b = BASE, f = { scenario: intent.label || T('الخطة الحالية', 'current plan', isAr) };
  const P = R.prod, Bp = b.prod;
  if (P.ok) Object.assign(f, { operating_cost_egp: Math.round(P.opCost), lost_margin_egp: Math.round(P.lostVal), demand_served_pct: +(P.fill * 100).toFixed(1), overtime_hours: Math.round(P.otH) });
  else f.production = 'infeasible';
  if (R !== b && Bp.ok) Object.assign(f, { baseline: { operating_cost_egp: Math.round(Bp.opCost), lost_margin_egp: Math.round(Bp.lostVal), demand_served_pct: +(Bp.fill * 100).toFixed(1), overtime_hours: Math.round(Bp.otH), trucks_per_week: b.dist.trucks, distribution_cost_egp: Math.round(b.dist.cost) } });
  if (R.dist.ok) Object.assign(f, { trucks_per_week: R.dist.trucks, distribution_cost_egp: Math.round(R.dist.cost), depots_short: R.dist.short.map(s => D.dcs.find(d => d.id === s.k).name + ' ' + Math.round(s.u)) });
  f.plan_changes = R === b ? [] : planChanges(R, b).slice(0, 8).map(c => c.txt);
  f.top_actions = decisions(R).slice(0, 6).map(d => d.txt + (d.why ? ' (' + d.why + ')' : ''));
  if (intent.topic === 'bottleneck' || intent.kind === 'info') f.value_of_one_more_unit_egp = marginals(intent.sc, P).map(m => m.name + ': ' + m.v.toFixed(2));
  return f;
}

function templateAnswer(intent, R, f, isAr) {
  const b = BASE, P = R.prod, lines = [];
  const dl = (v, bv, fm, lower) => { if (bv == null || fm(Math.abs(v - bv)).replace(/[^1-9]/g, '') === '') return T(' (بدون تغيير)', ' (no change)', isAr); const x = v - bv; return ` (${x > 0 ? '+' : '−'}${fm(Math.abs(x))} ${T('عن الأساس', 'vs baseline', isAr)})`; };
  if (intent.kind === 'info' && intent.topic === 'setup') return [T('لإضافة منتجاتك وخطوطك ومصانعك استخدم تبويب «البيانات»: عدّل الطلب والخطوط أو الصق بياناتك من Excel، ثم اضغط «تطبيق وإعادة التحسين». تُحفظ بياناتك على هذا الجهاز.', 'To model your own operation, open the Data tab: edit demand and lines or paste them from Excel, then press "Apply and re-optimize". Your data is saved on this device.', isAr)];
  if (intent.kind === 'info' && intent.topic === 'unknown') return [T('أجيب على أسئلة «ماذا لو» عن الطلب والخطوط وتوريد اللبن والسولار والمصانع والموردين، وعن الاختناقات والإجراءات المقترحة. جرّب مثلًا: «طلب الزبادي يزيد 40% في رمضان» أو «خط ب عطلان الأسبوع 3».', 'I answer what-if questions about demand, production lines, raw milk supply, diesel, plants and suppliers, plus bottlenecks and recommended actions. Try "yogurt demand +40% in Ramadan" or "Line B down in week 3".', isAr)];
  if (intent.kind === 'scenario') lines.push(T(`أعدت حساب الخطة لسيناريو: ${intent.label}.`, `I re-solved the plan for: ${intent.label}.`, isAr));
  if (!P.ok) { lines.push(T('لا توجد خطة إنتاج ممكنة بهذه المدخلات.', 'There is no feasible production plan for these inputs.', isAr)); return lines; }
  const isSc = R !== b;
  if (intent.topic === 'bottleneck') {
    lines.push(T('قيمة وحدة إضافية من كل مورد (بالجنيه):', 'Value of one more unit of each resource (EGP saved over 6 weeks):', isAr));
    marginals(intent.sc, P).forEach(m => lines.push(`• ${isAr ? trAr(m.name) : m.name}: ${m.v > 0.005 ? m.v.toFixed(2) : T('ليس قيدًا الآن', 'not limiting', isAr)}`));
  }
  lines.push(`• ${T('تكلفة التشغيل (6 أسابيع)', 'Operating cost (6 weeks)', isAr)}: ${egp(P.opCost)}${isSc ? dl(P.opCost, b.prod.opCost, egp) : ''}`);
  lines.push(`• ${T('نسبة تلبية الطلب', 'Demand served', isAr)}: ${pct(P.fill)}${isSc ? dl(P.fill, b.prod.fill, v => (v * 100).toFixed(1) + T(' نقطة', ' pts', isAr)) : ''}`);
  if (P.lostVal > 1 || (isSc && b.prod.lostVal > 1)) lines.push(`• ${T('هامش ربح ضائع', 'Lost margin', isAr)}: ${egp(P.lostVal)}${isSc ? dl(P.lostVal, b.prod.lostVal, egp) : ''}`);
  lines.push(`• ${T('ساعات إضافية', 'Overtime', isAr)}: ${n0(P.otH)} h${isSc ? dl(P.otH, b.prod.otH, v => n0(v) + ' h') : ''}`);
  if (R.dist.ok) lines.push(`• ${T('شاحنات أسبوعيًا', 'Trucks per week', isAr)}: ${R.dist.trucks}${isSc ? dl(R.dist.trucks, b.dist.trucks, n0) : ''}, ${T('تكلفة التوزيع', 'distribution cost', isAr)} ${egp(R.dist.cost)}${isSc ? dl(R.dist.cost, b.dist.cost, egp) : ''}`);
  if (f.plan_changes.length) { lines.push(T('أهم التغييرات في الخطة:', 'Biggest plan changes:', isAr)); f.plan_changes.slice(0, 4).forEach(c => lines.push('• ' + c)); }
  const rank = { Risk: 0, Overtime: 1, 'Pre-build': 2, Dispatch: 3, Schedule: 4, Buy: 5 };
  const buyRelevant = intent.sc.leadMult || intent.sc.skuDemandMult || intent.topic === 'buy' || intent.kind === 'info';
  const acts = decisions(R).filter(d => intent.topic === 'dist' ? d.tag === 'Dispatch' || d.tag === 'Risk' : intent.topic === 'buy' ? d.tag === 'Buy' : intent.topic === 'ot' ? d.tag === 'Overtime' : (d.tag !== 'Buy' || buyRelevant))
    .sort((x, y) => intent.kind === 'scenario' ? rank[x.tag] - rank[y.tag] : 0).slice(0, 4);
  if (acts.length) { lines.push(T('الإجراءات المقترحة:', 'Recommended actions:', isAr)); acts.forEach(d => lines.push('• ' + d.txt)); }
  return isAr ? lines.map(l => l.startsWith('• ') ? '• ' + trAr(l.slice(2)) : trAr(l)) : lines;
}

async function llmChat(messages, onTok, json) {
  if (HNTR_AI_ENDPOINT) {
    const r = await fetch(HNTR_AI_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages, json: !!json }) });
    if (!r.ok) throw new Error('endpoint ' + r.status);
    const j = await r.json(); onTok && onTok(j.text); return j.text;
  }
  if (!llm) return null;
  const req = { messages, temperature: 0.2, max_tokens: json ? 200 : 450, extra_body: { enable_thinking: false } };
  if (json) { req.response_format = { type: 'json_object' }; const r = await llm.chat.completions.create(req); return r.choices[0].message.content; }
  req.stream = true; let out = '';
  for await (const ch of await llm.chat.completions.create(req)) { out += ch.choices[0]?.delta?.content || ''; onTok && onTok(out); }
  return out;
}
const SYS = `If FACTS has no answer to the question, say what you can answer instead. You are HNTR AI, an operations decision assistant for a dairy producer. You never invent numbers: every figure you give must come from the FACTS JSON, which was computed by a mathematical optimization solver. Answer in the user's language (Arabic or English), in at most 8 short sentences or bullets. Lead with the answer, then the 2-4 numbers that matter (with change vs baseline when given), then the concrete actions. Currency is EGP.`;

async function llmIntent(q) {
  const sys = `Convert the user's operations question into JSON with keys: line_down ("A","B","C" or null), weeks (array of week numbers 1-6), demand_pct (number or null), milk_supply_pct (number or null), fuel_pct (number or null), source_offline ("borg","tenth","sadat" or null), lead_time_pct (number or null). Use null when not mentioned. Reply with JSON only.`;
  const txt = await llmChat([{ role: 'system', content: sys }, { role: 'user', content: q }], null, true);
  if (!txt) return null;
  const j = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
  const parts = [];
  if (j.line_down) parts.push(`line ${j.line_down} down` + (j.weeks?.length ? ' weeks ' + j.weeks.join(' and ') : ''));
  if (j.demand_pct) parts.push(`demand ${j.demand_pct}%` + (j.weeks?.length && !j.line_down ? ' week ' + j.weeks.join(' and ') : ''));
  if (j.milk_supply_pct) parts.push(`raw milk supply ${j.milk_supply_pct}%`);
  if (j.fuel_pct) parts.push(`diesel ${j.fuel_pct}%`);
  if (j.source_offline) parts.push(`${j.source_offline === 'tenth' ? '10th' : j.source_offline} plant offline`);
  if (j.lead_time_pct) parts.push(`supplier delay ${j.lead_time_pct}%`);
  return parts.length ? parseIntent(parts.join(', ')) : null;
}

const chat = $('ai-log');
function bubble(who, html) { const d = document.createElement('div'); d.className = 'msg ' + who; d.innerHTML = html; chat.append(d); chat.scrollTop = chat.scrollHeight; return d; }
const linesHTML = ls => ls.map(l => l.startsWith('• ') ? `<li>${esc(l.slice(2))}</li>` : `<p>${esc(l)}</p>`).join('').replace(/(<li>.*?<\/li>)+/g, m => `<ul>${m}</ul>`);
async function ask(q) {
  q = q.trim(); if (!q || llmBusy) return;
  llmBusy = true; $('ai-send').disabled = true;
  const isAr = AR(q);
  bubble('me', esc(q)).dir = isAr ? 'rtl' : 'ltr';
  const out = bubble('ai', `<p class="mute">${T('أحلل السؤال وأشغل المُحسِّن…', 'Reading the question and running the optimizer…', isAr)}</p>`); out.dir = isAr ? 'rtl' : 'ltr';
  try {
    let intent = parseIntent(q);
    if (intent.kind === 'info' && (llm || HNTR_AI_ENDPOINT)) { try { const li = await llmIntent(q); if (li && li.kind === 'scenario') intent = li; } catch (e) { /* keep rule-based intent */ } }
    await new Promise(r => setTimeout(r, 30));
    const t0 = performance.now();
    const R = intent.kind === 'scenario' ? runAll(intent.sc) : CUR;
    const ms = performance.now() - t0, f = factsFor(intent, R, isAr);
    const quiet = intent.kind === 'info' && (intent.topic === 'unknown' || intent.topic === 'setup');
    const meta = quiet ? '' : `<div class="meta">${intent.kind === 'scenario' ? T(`حُلّ في ${ms.toFixed(0)} م.ث`, `Solved in ${ms.toFixed(0)} ms`, isAr) + ' · ' : ''}${T('الأرقام من المُحسِّن', 'Numbers from the optimizer', isAr)}${llm || HNTR_AI_ENDPOINT ? ' · ' + T('الصياغة بنموذج مفتوح المصدر', 'wording by open-source LLM', isAr) : ''}</div>`;
    const btn = intent.kind === 'scenario' ? `<button class="chip apply">${T('اعرض في مركز القيادة', 'Open in command center', isAr)}</button>` : '';
    const base = templateAnswer(intent, R, f, isAr);
    if (llm || HNTR_AI_ENDPOINT) {
      out.innerHTML = '<p></p>' + meta;
      try {
        const txt = await llmChat([{ role: 'system', content: SYS }, { role: 'user', content: `FACTS:\n${JSON.stringify(f)}\n\nQUESTION: ${q}` }], t => { out.firstChild.innerHTML = esc(t).replace(/\n/g, '<br>'); chat.scrollTop = chat.scrollHeight; });
        if (!txt || !txt.trim()) throw new Error('empty');
        out.insertAdjacentHTML('beforeend', `<details><summary>${T('الأرقام الكاملة', 'Solver figures', isAr)}</summary>${linesHTML(base)}</details>` + btn);
      } catch (e) { out.innerHTML = linesHTML(base) + meta + btn; }
    } else out.innerHTML = linesHTML(base) + meta + btn;
    const ab = out.querySelector('.apply'); if (ab) ab.addEventListener('click', () => { apply(intent.sc, 'Ask HNTR: ' + intent.label); document.querySelector('.tabs [data-t=ov]').click(); $('app').scrollIntoView(); });
  } catch (e) { out.innerHTML = `<p>${T('حدث خطأ، جرّب صياغة أخرى.', 'Something went wrong; try rephrasing.', isAr)}</p>`; console.error(e); }
  llmBusy = false; $('ai-send').disabled = false; chat.scrollTop = chat.scrollHeight;
}
$('ai-form').addEventListener('submit', e => { e.preventDefault(); const v = $('ai-q').value; $('ai-q').value = ''; ask(v); });
$('ai-sugg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) ask(b.textContent); });
$('ai-load').addEventListener('click', async () => {
  const st = $('ai-llm');
  if (!navigator.gpu) { st.textContent = 'This browser has no WebGPU, so the language model cannot run here. Use Chrome or Edge on a laptop. The optimizer assistant still works.'; return; }
  try { if (!(await navigator.gpu.requestAdapter())) throw new Error('no GPU'); } catch (e) { st.textContent = 'This device has no usable WebGPU graphics, so the language model cannot run in this browser. The optimizer assistant above still answers in English and Arabic.'; return; }
  const id = LLM_MODELS[$('ai-size').value];
  $('ai-load').disabled = true; st.textContent = 'Loading the open-source model library…';
  try {
    const webllm = await import(WEBLLM_URL);
    llm = await webllm.CreateMLCEngine(id, { initProgressCallback: p => { st.textContent = `${p.text}`; $('ai-bar').style.width = Math.round((p.progress || 0) * 100) + '%'; } });
    st.textContent = `${id.replace('-q4f16_1-MLC', '')} is running on this device. Questions now get free-form understanding and a written explanation; every number still comes from the optimizer.`;
    $('ai-bar').style.width = '100%'; $('ai-mode').textContent = 'Optimizer + ' + id.replace('-q4f16_1-MLC', '');
  } catch (e) { llm = null; $('ai-load').disabled = false; st.textContent = /GPU/i.test(String(e.message || e)) ? 'This device has no usable WebGPU graphics, so the language model cannot run in this browser. The optimizer assistant above still answers in English and Arabic.' : 'Could not load the model (' + String(e.message || e).slice(0, 120) + '). The optimizer assistant still works.'; }
});
if (HNTR_AI_ENDPOINT) $('ai-mode').textContent = 'Optimizer + gpt-oss-120b';
bubble('ai', linesHTML(['Ask me about the plan in English or Arabic. I turn your question into a scenario, re-run the optimizer and explain what changes and what to do.']));
$('nav-ai').addEventListener('click', () => document.querySelector('.tabs [data-t=ai]').click());

// ===== Ask HNTR: natural language -> optimization scenario -> solver -> explained answer =====
// Tier 1 (always on): bilingual intent parser + solver.  Tier 2 (optional): open-source LLM
// running in the visitor's browser via WebLLM (Qwen3.5, Apache-2.0) to understand free-form
// questions and write the explanation.  Tier 3 (optional): a server endpoint (see /worker)
// serving gpt-oss-120b, set in HNTR_AI_ENDPOINT.
const HNTR_AI_ENDPOINT = window.HNTR_AI_ENDPOINT || 'https://hntr-ai-assistant.hassan-abaza-tt.workers.dev';
let llmBusy = false, llmOK = true;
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
  const qNoPlace = q.replace(/(10th of ramadan|العاشر من رمضان|١٠ رمضان|10 رمضان)/g, ' ');
  if (/(ramadan|رمضان|eid|عيد)/.test(qNoPlace) && pct === null) pct = 30;
  const PW = { yog: /(yog|زبادي|زبادى|روب)/, lab: /(labn|لبنة|لبنه)/, flav: /(flavou?r|choc|strawberr|نكه|شوكولات|فراول|فليفر)/, milk: /(fresh milk|milk demand|demand for milk|لبن طازج|حليب طازج|طلب (على |ع )?(ال)?(لبن|حليب))/ };
  let prods = D.products.filter(p => (PW[p.id] && PW[p.id].test(q)) || (!PW[p.id] && (q.includes(p.name.toLowerCase()) || (p.name.split(' ')[0].length > 2 && q.includes(p.name.split(' ')[0].toLowerCase()))))).map(p => p.id);
  if (prods.includes('flav') && prods.includes('milk') && !/(fresh milk|لبن طازج|حليب طازج)/.test(q)) prods = prods.filter(x => x !== 'milk');
  if (/(demand|sales|orders|ramadan|peak|طلب|مبيعات|رمضان|عيد|اوردر|يزيد|زاد|زيادة)/.test(qNoPlace) && pct !== null && !/(milk supply|raw milk|diesel|fuel|سولار|بنزين|وقود|توريد|خام)/.test(q)) {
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
  ['showing the scenario in the plan', 'عرضت السيناريو في الخطة'], ['back to the normal plan', 'رجعت للخطة العادية'], ['service level', 'مستوى الخدمة'],
  ['downloaded purchase orders', 'نزّلت أوامر الشراء'], ['downloaded dispatch', 'نزّلت خطة الشحن'], ['downloaded company', 'نزّلت ملف الشركة'], ['downloaded plan', 'نزّلت الخطة'],
  ['added product', 'أضفت منتج'], ['added line', 'أضفت خط'], ['added depot', 'أضفت مخزن'], ['added plant', 'أضفت مصنع'], ['removed', 'حذفت'], ['updated raw material supply', 'حدّثت توريد الخامات'],
  ['updated', 'حدّثت'], ['opened', 'فتحت'], ['restored the sample data', 'رجّعت البيانات التجريبية'], ['started a blank company', 'بدأت شركة فارغة'], ['renamed company to', 'غيّرت اسم الشركة إلى'], [' demand', ' الطلب'], ['set ', 'ضبطت '],
  [' · bottling', ' · تعبئة'], [' · cups', ' · أكواب'], [' · flexible', ' · مرن'], ['Sahel Foods (sample)', 'ساحل فودز (تجريبي)'], ['Raw milk', 'لبن خام'], ['Sadat', 'السادات'],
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
function diffs(R, b) { const P = R.prod, Bp = b.prod, sg = x => (x > 0 ? '+' : '') + Math.round(x).toLocaleString('en-US');
  if (!P.ok || !Bp.ok) return {}; return { operating_cost_egp: sg(P.opCost - Bp.opCost), lost_margin_egp: sg(P.lostVal - Bp.lostVal), demand_served_pts: ((P.fill - Bp.fill) * 100 > 0 ? '+' : '') + ((P.fill - Bp.fill) * 100).toFixed(1), overtime_hours: sg(P.otH - Bp.otH), trucks_per_week: sg(R.dist.trucks - b.dist.trucks), distribution_cost_egp_per_week: sg(R.dist.cost - b.dist.cost) }; }
function factsFor(intent, R, isAr) {
  const b = BASE, f = { scenario: intent.label || T('الخطة الحالية', 'current plan', isAr) };
  const P = R.prod, Bp = b.prod;
  if (P.ok) Object.assign(f, { operating_cost_egp: Math.round(P.opCost), lost_margin_egp: Math.round(P.lostVal), demand_served_pct: +(P.fill * 100).toFixed(1), overtime_hours: Math.round(P.otH) });
  else f.production = 'infeasible';
  if (R !== b && Bp.ok) Object.assign(f, { baseline: { operating_cost_egp: Math.round(Bp.opCost), lost_margin_egp: Math.round(Bp.lostVal), demand_served_pct: +(Bp.fill * 100).toFixed(1), overtime_hours: Math.round(Bp.otH), trucks_per_week: b.dist.trucks, distribution_cost_egp: Math.round(b.dist.cost) } });
  if (R.dist.ok) Object.assign(f, { trucks_per_week: R.dist.trucks, distribution_cost_egp: Math.round(R.dist.cost), depots_short: R.dist.short.map(s => D.dcs.find(d => d.id === s.k).name + ' ' + Math.round(s.u)) });
  f.plan_changes = R === b ? [] : planChanges(R, b).slice(0, 8).map(c => c.txt);
  f.recommended_actions = decisions(R).filter(d => d.tag !== 'Schedule').slice(0, 6).map(d => (isAr ? trAr(d.txt) : d.txt) + (d.why ? ' (' + d.why + ')' : ''));
  f.products = D.products.map(p => ({ name: isAr ? trAr(p.name) : p.name, margin_per_unit_egp: p.margin, demand_next_week: Math.round(D.demand[p.id][0]) }));
  f.plants = D.sources.map(x => isAr ? trAr(x.name) : x.name); f.depots = D.dcs.map(x => isAr ? trAr(x.name) : x.name); f.lines = D.lines.map(l => isAr ? trAr(l.name) : l.name);
  if (P.ok) f.demand_served_pct = P.fill < 1 && P.fill > 0.9995 ? 99.9 : f.demand_served_pct;
  if (f.baseline && P.ok) f.change_vs_baseline = diffs(R, b);
  if (intent.topic === 'bottleneck' || intent.kind === 'info') f.value_of_one_more_unit_egp = marginals(intent.sc, P).map(m => m.name + ': ' + m.v.toFixed(2));
  return f;
}

function templateAnswer(intent, R, f, isAr) {
  const b = BASE, P = R.prod, lines = [];
  const dl = (v, bv, fm, lower) => { if (bv == null || fm(Math.abs(v - bv)).replace(/[^1-9]/g, '') === '') return T(' (بدون تغيير)', ' (no change)', isAr); const x = v - bv; return ` (${x > 0 ? '+' : '−'}${fm(Math.abs(x))} ${T('عن الأساس', 'vs baseline', isAr)})`; };
  if (intent.kind === 'info' && intent.topic === 'setup') return [T('لإضافة منتجاتك وخطوطك ومصانعك استخدم تبويب «البيانات»: عدّل الطلب والخطوط أو الصق بياناتك من Excel، ثم اضغط «تطبيق وإعادة التحسين». تُحفظ بياناتك على هذا الجهاز.', 'To model your own operation, open the Data tab: edit demand and lines or paste them from Excel, then press "Apply and re-optimize". Your data is saved on this device.', isAr)];
  if (intent.kind === 'info' && intent.topic === 'unknown') return [T('أجيب على أسئلة «ماذا لو» عن الطلب والخطوط وتوريد اللبن والسولار والمصانع والموردين، وعن الاختناقات والإجراءات المقترحة. جرّب مثلًا: «طلب الزبادي يزيد 40% في رمضان» أو «خط ب عطلان الأسبوع 3».', 'I answer what-if questions about demand, production lines, raw milk supply, diesel, plants and suppliers, plus bottlenecks and recommended actions. Try "yogurt demand +40% in Ramadan" or "Line B down in week 3".', isAr)];
  if (intent.topic === 'margin') { lines.push(T('هامش الربح لكل وحدة (من بياناتك):', 'Profit margin per unit, from Your data:', isAr)); D.products.forEach(p => lines.push(`• ${isAr ? trAr(p.name) : p.name}: EGP ${p.margin}`));
    if (P.ok) lines.push(T(`الهامش الضائع في الخطة الحالية: ${egp(P.lostVal)}.`, `Margin lost in the current plan: ${egp(P.lostVal)}.`, isAr)); lines.push(T('غيّر الهامش من «بياناتك».', 'Change margins under Your data.', isAr)); return lines; }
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


// ---------- model calls (gpt-oss-120b on Cloudflare Workers AI) ----------
async function llmChat(messages, ms = 15000) {
  if (!HNTR_AI_ENDPOINT || !llmOK) return null;
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(HNTR_AI_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages }), signal: ctl.signal });
    if (!r.ok) throw new Error('endpoint ' + r.status);
    const j = await r.json(); return (j.text || '').trim() || null;
  } catch (e) { console.warn('HNTR model unavailable', e); return null; } finally { clearTimeout(to); }
}
const VIEWS = { overview: 'ov', production: 'pr', distribution: 'di', purchasing: 'pu', scenarios: 'sc', data: 'da', setup: 'da', about: 'ab' };
function companyBrief() {
  return { company: D.company || 'Sahel Foods (sample)', weeks: D.weeks, products: D.products.map(p => ({ id: p.id, name: p.name, weekly_demand: D.demand[p.id].map(Math.round), margin: p.margin })),
    lines: D.lines.map(l => ({ id: l.id, name: l.name, hours: l.hours, overtime_max: l.ot, cost_per_hour: l.cost, rates: l.rate })), sources: D.sources.map(s => ({ id: s.id, name: s.name, capacity: s.cap })),
    depots: D.dcs.map(d => ({ id: d.id, name: d.name, weekly_units: d.dem })), materials: D.skus.map(s => ({ id: s.id, name: s.name })), raw_material_per_week: D.milkSupply[0], service_level: +$('svc').value,
    current_view_scenario: SCNAME };
}
const PLAN_SYS = `You control HNTR AI, a free operations-planning web app (production, distribution, purchasing) that uses a mathematical optimizer. Turn the user's message into actions. Reply with ONE JSON object only: {"actions":[...]}.
Available actions (use ids from COMPANY):
{"do":"scenario","line_down":"<line id>|null","weeks":[1-6],"demand_pct":n|null,"products":["<product id>"],"raw_material_pct":n|null,"fuel_pct":n|null,"source_offline":"<source id>|null","lead_time_pct":n|null}  what-if; re-solves and shows it
{"do":"baseline"}  go back to the normal plan
{"do":"set_demand","product":"<id>","weeks":[1-6] or [],"value":n|null,"pct":n|null}  permanently change the company's demand (weeks [] = all)
{"do":"set_line","line":"<id>","hours":n?,"overtime":n?,"cost":n?,"rate":{"<product id>":n}?}
{"do":"add_product","name":"...","weekly_demand":n,"margin":n,"line":"<line id>","rate":n}
{"do":"remove_product","product":"<id>"}
{"do":"add_line","name":"...","hours":n,"rates":{"<product id>":n}}
{"do":"add_depot","name":"...","weekly_units":n}
{"do":"add_plant","name":"...","capacity":n}
{"do":"set_raw_material","per_week":n}
{"do":"set_service_level","pct":n}
{"do":"rename_company","name":"..."}
{"do":"blank_company"}  {"do":"reset_sample"}
{"do":"export","what":"plan|purchase_orders|dispatch|company"}
{"do":"open","view":"overview|production|distribution|purchasing|scenarios|data|setup|about"}
{"do":"answer"}  only explain / answer from the current plan
Rules: "Ramadan" means demand +30% in weeks 4-6 unless numbers are given. Only change company data when the user clearly asks to change, add, remove or set something; questions like "what if" are scenarios. Use [] when nothing applies.`;
const EXPLAIN_SYS = `You are HNTR AI, a free operations-planning assistant. Every number you give must come from FACTS, which were computed by a mathematical optimizer; never invent figures, names or actions, and never do arithmetic yourself. Copy plant, depot, line and product names exactly as written in FACTS; never translate or guess a place name. Recommended actions must be taken from FACTS.recommended_actions only. If demand_served_pct is 100, do not talk about lost sales. Do not write field names, keys, labels like DONE or NEXT, or anything in CAPS_WITH_UNDERSCORES. Do not repeat what was changed (the app shows it). For differences quote only the precomputed change fields (change_vs_baseline, change_caused_by_this_edit). If a change field is missing, do not claim anything is unchanged. Answer only in the language given as LANGUAGE (Arabic means simple Egyptian Arabic) in at most 7 short lines: lead with the answer, then the 2-4 numbers that matter (with change vs baseline if given), then concrete next actions. Mention what you changed in the app (DONE list) in one line. Currency EGP. No markdown headings, no tables.`;
function scFromArgs(a) {
  const sc = {}, wk = (a.weeks || []).map(w => +w - 1).filter(t => t >= 0 && t < D.weeks.length), bits = [];
  if (a.line_down && D.lines.find(l => l.id === a.line_down)) { const w = wk.length ? wk : [2, 3]; sc.avail = { [a.line_down]: D.weeks.map((x, t) => w.includes(t) ? 0 : 1) }; bits.push(`${D.lines.find(l => l.id === a.line_down).name.split(' · ')[0]} down in ${w.map(t => D.weeks[t]).join(', ')}`); }
  if (a.demand_pct) { const m = 1 + a.demand_pct / 100, w = wk.length ? wk : [3, 4, 5], pr = (a.products || []).filter(id => D.demand[id]);
    if (pr.length) { sc.prodWeekMult = {}; pr.forEach(id => sc.prodWeekMult[id] = D.weeks.map((x, t) => w.includes(t) ? m : 1)); } else sc.demandMult = D.weeks.map((x, t) => w.includes(t) ? m : 1);
    bits.push(`${pr.length ? pr.map(id => D.products.find(p => p.id === id).name).join(' + ') : 'all products'} demand ${a.demand_pct > 0 ? '+' : ''}${a.demand_pct}% in ${w.map(t => D.weeks[t]).join(', ')}`); }
  if (a.raw_material_pct) { sc.milkMult = 1 + a.raw_material_pct / 100; bits.push(`raw material ${a.raw_material_pct > 0 ? '+' : ''}${a.raw_material_pct}%`); }
  if (a.fuel_pct) { sc.fuelMult = 1 + a.fuel_pct / 100; bits.push(`trucking cost ${a.fuel_pct > 0 ? '+' : ''}${a.fuel_pct}%`); }
  if (a.source_offline && D.sources.find(s => s.id === a.source_offline)) { sc.srcAvail = { [a.source_offline]: 0 }; bits.push(`${D.sources.find(s => s.id === a.source_offline).name} offline`); }
  if (a.lead_time_pct) { sc.leadMult = 1 + a.lead_time_pct / 100; bits.push(`supplier lead times ${a.lead_time_pct > 0 ? '+' : ''}${a.lead_time_pct}%`); }
  return { sc, label: bits.join(', ') };
}
const posNum = v => { const n = +v; return isFinite(n) && n >= 0 ? n : null; };
function openView(v) { const t = VIEWS[v] || v; const b = document.querySelector(`.tabs [data-t="${t}"]`); if (b) b.click(); }
function dataChanged() { EDITED = true; save(); renderEditors(); renderSetup(); coLine(); renderSourceOptions(); }
// Executes actions; returns { R, label, done[], scenario }
function execute(actions, isAr) {
  const done = [], rejected = []; let scen = null, dataEdit = false, R = null;
  const find = (arr, id) => { const q = String(id || '').toLowerCase().trim(); if (!q) return null;
    return arr.find(x => x.id === id) || arr.find(x => String(x.id).toLowerCase() === q) || arr.find(x => String(x.name).toLowerCase() === q)
      || arr.find(x => String(x.name).toLowerCase().startsWith(q)) || arr.find(x => String(x.name).toLowerCase().split(' · ')[0] === q.replace(/^خط\s*/, 'line '))
      || arr.find(x => /^line /i.test(x.name) && q.replace(/^(line|خط)\s*/, '').toUpperCase() === x.name.split(' · ')[0].slice(5).toUpperCase()); };
  const avgMargin = () => D.products.reduce((s, p) => s + p.margin, 0) / Math.max(1, D.products.length);
  for (const a of (actions || []).slice(0, 8)) {
    try {
      switch (a.do) {
        case 'scenario': { const s = scFromArgs(a); if (s.label) { scen = s; } break; }
        case 'baseline': apply(BASE_SC, 'Baseline'); done.push('back to the normal plan'); break;
        case 'set_demand': { const p = find(D.products, a.product); if (!p) break; const wk = (a.weeks || []).map(w => +w - 1).filter(t => t >= 0 && t < D.weeks.length), all = !wk.length;
          if ((a.value != null && !(+a.value >= 0)) || (a.pct != null && +a.pct < -100)) { rejected.push(T(`لم أغيّر طلب ${trAr(p.name)}: لا يمكن أن يكون الطلب سالبًا.`, `I did not change ${p.name} demand: demand can't be negative.`, isAr)); break; }
          if (a.value == null && !+a.pct) break;
          D.demand[p.id] = D.demand[p.id].map((v, t) => all || wk.includes(t) ? (posNum(a.value) ?? Math.max(0, v * (1 + (+a.pct || 0) / 100))) : v).map(v => Math.min(v, 5e6));
          dataEdit = true; done.push(`set ${p.name} demand`); break; }
        case 'set_line': { const l = find(D.lines, a.line); if (!l) break; if (posNum(a.hours) != null) l.hours = Math.min(168, posNum(a.hours)); if (posNum(a.overtime) != null) l.ot = Math.min(80, posNum(a.overtime)); if (posNum(a.cost) != null) l.cost = posNum(a.cost);
          Object.entries(a.rate || {}).forEach(([pid, v]) => { const p = find(D.products, pid); if (p && posNum(v) != null) { if (+v > 0) l.rate[p.id] = +v; else delete l.rate[p.id]; } }); dataEdit = true; done.push(`updated ${l.name}`); break; }
        case 'add_product': { const id = uid('p'), l = find(D.lines, a.line) || D.lines[0]; D.products.push({ id, name: String(a.name || 'New product').slice(0, 40), liters: 1, hold: 0.3, margin: posNum(a.margin) > 0 ? posNum(a.margin) : Math.round(avgMargin() * 10) / 10, cover: 1, color: PALETTE[D.products.length % PALETTE.length] });
          D.demand[id] = D.weeks.map(() => Math.min(5e6, posNum(a.weekly_demand) ?? 10000)); D.init[id] = 0; l.rate[id] = posNum(a.rate) || 1000; dataEdit = true; done.push(`added product ${a.name}`); break; }
        case 'remove_product': { const p = find(D.products, a.product); if (!p || D.products.length < 2) break; D.products = D.products.filter(x => x !== p); delete D.demand[p.id]; delete D.init[p.id]; D.lines.forEach(l => delete l.rate[p.id]); D.skus.forEach(s => s.uses = (s.uses || []).filter(x => x !== p.id)); dataEdit = true; done.push(`removed ${p.name}`); break; }
        case 'add_line': { const rate = {}; Object.entries(a.rates || {}).forEach(([pid, v]) => { const p = find(D.products, pid); if (p && +v > 0) rate[p.id] = +v; }); if (!Object.keys(rate).length) rate[D.products[0].id] = 1000;
          D.lines.push({ id: uid('L'), name: String(a.name || 'New line').slice(0, 40), hours: Math.min(168, posNum(a.hours) ?? 80), ot: 16, cost: 1200, rate }); dataEdit = true; done.push(`added line ${a.name}`); break; }
        case 'add_depot': D.dcs.push({ id: uid('d'), name: String(a.name || 'New depot').slice(0, 40), dem: posNum(a.weekly_units) ?? 20000 }); D.sources.forEach(s => D.km[s.id].push(100)); dataEdit = true; done.push(`added depot ${a.name}`); break;
        case 'add_plant': { const id = uid('s'); D.sources.push({ id, name: String(a.name || 'New plant').slice(0, 40), cap: posNum(a.capacity) ?? 50000 }); D.km[id] = D.dcs.map(() => 100); dataEdit = true; done.push(`added plant ${a.name}`); break; }
        case 'set_raw_material': if (posNum(a.per_week) != null) { D.milkSupply = D.weeks.map(() => posNum(a.per_week)); dataEdit = true; done.push('updated raw material supply'); } break;
        case 'set_service_level': { const v = Math.min(99.5, Math.max(85, +a.pct)); if (isFinite(v)) { $('svc').value = v / 100; $('svc').dispatchEvent(new Event('input')); done.push(`service level ${v}%`); } break; }
        case 'rename_company': if (a.name) { D.company = String(a.name).slice(0, 80); dataEdit = true; done.push(`renamed company to ${D.company}`); } break;
        case 'blank_company': $('su-blank').click(); $('su-apply').click(); done.push('started a blank company'); break;
        case 'reset_sample': $('reset').click(); done.push('restored the sample data'); break;
        case 'export': { const m = { plan: 'x-plan', purchase_orders: 'x-po', dispatch: 'x-disp', company: 'x-co' }[a.what] || 'x-plan'; $(m).click(); done.push(`downloaded ${String(a.what || 'plan').replace('_', ' ')}`); break; }
        case 'open': openView(a.view); done.push(`opened ${a.view}`); break;
      }
    } catch (e) { console.warn('action failed', a, e); }
  }
  let prev = null; if (dataEdit) { prev = BASE; dataChanged(); BASE = runAll(BASE_SC); if (!scen) apply(SC, SCNAME); }
  if (scen) { R = runAll(scen.sc); SC = scen.sc; SCNAME = 'Ask HNTR: ' + scen.label; CUR = R; renderAll(); done.push('showing the scenario in the plan'); }
  return { R: R || CUR, scen, done, prev, rejected };
}
function rulePlan(q) {
  const t = arDigits(q.toLowerCase()).replace(/[٬,](?=\d{3})/g, ''), acts = [];
  const num = x => { const s = String(x); return /k$/.test(s) ? parseFloat(s) * 1000 : +s; };
  const ex = t.match(/(export|download|excel|csv|تحميل|نزل|نزّل|اكسل|إكسل)/) ? (/(purchase|po\b|order|شراء)/.test(t) ? 'purchase_orders' : /(dispatch|truck|شاحن|توزيع)/.test(t) ? 'dispatch' : /(company|file|ملف الشركة)/.test(t) ? 'company' : 'plan') : null;
  if (ex) acts.push({ do: 'export', what: ex });
  const sl = t.match(/service level\D{0,12}(\d{2}(?:\.\d)?)|مستوى الخدمة\D{0,12}(\d{2}(?:\.\d)?)/); if (sl) acts.push({ do: 'set_service_level', pct: +(sl[1] || sl[2]) });
  if (/(reset|sample data|البيانات التجريبية|ارجع للعينة)/.test(t)) acts.push({ do: 'reset_sample' });
  if (/(blank company|start (from )?(scratch|blank)|شركة فاضية|شركة فارغة)/.test(t)) acts.push({ do: 'blank_company' });
  const ap = t.match(/(?:add|create|new)\s+(?:a\s+)?(?:new\s+)?product\s+(?:called\s+|named\s+)?["“]?(.+?)["”]?(?:\s+(?:with|at|selling|demand(?: of)?)\s+([\d.]+k?)\b.*)?$/) || t.match(/(?:ضيف|أضف|اضف|زود)\s+منتج\s+(?:اسمه\s+)?(.+?)(?:\s+(?:ب|بطلب|طلبه)\s*([\d.]+)\b.*)?$/);
  if (ap) acts.push({ do: 'add_product', name: q.trim().slice(t.indexOf(ap[1]), t.indexOf(ap[1]) + ap[1].length).trim() || ap[1], weekly_demand: ap[2] ? num(ap[2]) : undefined });
  const ad = t.match(/(?:add|create|new)\s+(?:a\s+)?(?:new\s+)?(depot|warehouse|plant|factory|line)\s+(?:called\s+|named\s+|in\s+)?(.+?)(?:\s+(?:with|of|at)\s+([\d.]+k?)\b.*)?$/);
  if (ad) { const kind = /depot|warehouse/.test(ad[1]) ? 'add_depot' : /plant|factory/.test(ad[1]) ? 'add_plant' : 'add_line'; const nm = q.trim().slice(t.indexOf(ad[2]), t.indexOf(ad[2]) + ad[2].length).trim();
    acts.push(kind === 'add_depot' ? { do: kind, name: nm, weekly_units: ad[3] ? num(ad[3]) : undefined } : kind === 'add_plant' ? { do: kind, name: nm, capacity: ad[3] ? num(ad[3]) : undefined } : { do: kind, name: nm, hours: ad[3] ? num(ad[3]) : undefined }); }
  const rn = t.match(/(?:rename|call) (?:the |my )?company (?:to )?(.+)$/); if (rn) acts.push({ do: 'rename_company', name: q.trim().slice(t.indexOf(rn[1])).trim() });
  const op = t.match(/^(?:open|show|go to|افتح|وريني)\s+(?:the\s+)?(overview|production|distribution|purchasing|scenarios|what-if|data|setup|about|الإنتاج|التوزيع|المشتريات|البيانات)/);
  if (op) acts.push({ do: 'open', view: { 'what-if': 'scenarios', 'الإنتاج': 'production', 'التوزيع': 'distribution', 'المشتريات': 'purchasing', 'البيانات': 'data' }[op[1]] || op[1] });
 const sd = t.match(/(?:set|change|make)\s+(?:the\s+)?(.+?)\s+demand\s+(?:to|=|at)\s*(-?[\d.]+k?)/) || t.match(/طلب\s+(.+?)\s+(?:يبقى|خليه|إلى|الى|=)\s*(-?[\d.]+)/);
  if (sd) { const p = D.products.find(x => x.name.toLowerCase().includes(sd[1].trim()) || sd[1].includes(x.name.toLowerCase()) || trAr(x.name).includes(sd[1].trim())); if (p) acts.push({ do: 'set_demand', product: p.id, value: num(sd[2]) }); }
  if (/(baseline|normal plan|الخطة العادية|الأساس)/.test(t) && !acts.length) acts.push({ do: 'baseline' });
  if (!acts.length && /(margin|profit|هامش|ربح|مكسب)/.test(t)) return { acts, intent: { kind: 'info', sc: {}, label: '', topic: 'margin' } };
  const it = acts.some(a => /^(add_|blank|rename|reset)/.test(a.do)) ? { kind: 'info', sc: {}, label: '', topic: 'summary' } : parseIntent(q);
  return { acts, intent: it };
}
// ---------- chat ----------
const chat = $('ai-log');
function bubble(who, html) { const d = document.createElement('div'); d.className = 'msg ' + who; d.innerHTML = html; chat.append(d); chat.scrollTop = chat.scrollHeight; return d; }
const linesHTML = ls => ls.map(l => l.startsWith('• ') ? `<li>${esc(l.slice(2))}</li>` : `<p>${esc(l)}</p>`).join('').replace(/(<li>.*?<\/li>)+/g, m => `<ul>${m}</ul>`);
const textHTML = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split(/\n+/).map(l => /^\s*[-•*]\s+/.test(l) ? `<li>${l.replace(/^\s*[-•*]\s+/, '')}</li>` : `<p>${l}</p>`).join('').replace(/(<li>.*?<\/li>)+/g, m => `<ul>${m}</ul>`);
const HIST = [];
const clean = t => String(t || '').replace(/^\s*(DONE|NEXT|RESULT|ACTIONS?|ANSWER|SUMMARY|النتيجة)\s*:\s*/gim, '').replace(/\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\b\s*[=:]?\s*/g, (m, w) => w.toLowerCase().replace(/_/g, ' ').replace(/ egp$/, '') + ': ').replace(/^.*\b(DONE|done)\b.*$/gm, '').replace(/^.*(عرض(ت)? السيناريو|showing the scenario|scenario is (now )?shown).*$/gim, '').replace(/\n{3,}/g, '\n\n').trim();
async function ask(q) {
  q = q.trim(); if (!q || llmBusy) return;
  llmBusy = true; $('ai-send').disabled = true; document.body.classList.add('asking');
  const isAr = AR(q);
  bubble('me', esc(q)).dir = 'auto';
  const out = bubble('ai', `<p class="mute">${T('أشغّل المُحسِّن…', 'Working on it…', isAr)}</p>`); out.dir = isAr ? 'rtl' : 'ltr'; out.lang = isAr ? 'ar' : 'en';
  try {
    // 1) rules first: instant for what-ifs and common commands; the model is only asked to plan when rules find nothing.
    const rp = rulePlan(q); let intent = rp.intent, actions = rp.acts, viaModel = false;
    const ruleHit = actions.length || intent.kind === 'scenario' || (intent.topic !== 'unknown' && intent.topic !== 'setup');
    if (!ruleHit && llmOK) {
      const planTxt = await llmChat([{ role: 'system', content: PLAN_SYS }, ...HIST.slice(-4), { role: 'user', content: `COMPANY:\n${JSON.stringify(companyBrief())}\n\nUSER: ${q}` }]);
      if (planTxt) { try { const j = JSON.parse(planTxt.slice(planTxt.indexOf('{'), planTxt.lastIndexOf('}') + 1)); if (Array.isArray(j.actions)) { actions = j.actions; viaModel = true; } } catch (e) {} }
    }
    await new Promise(r => setTimeout(r, 10));
    const t0 = performance.now();
    let res;
    if (!viaModel && intent.kind === 'scenario') { res = execute(actions, isAr); const R = runAll(intent.sc); SC = intent.sc; SCNAME = 'Ask HNTR: ' + intent.label; CUR = R; renderAll(); res = { ...res, R, scen: { sc: intent.sc, label: intent.label }, done: [...res.done, 'showing the scenario in the plan'] }; }
    else res = execute(actions, isAr);
    const ms = performance.now() - t0;
    const answered = false;
    const it2 = res.scen ? { kind: 'scenario', sc: res.scen.sc, label: res.scen.label, topic: intent.topic === 'unknown' ? 'summary' : intent.topic } : (viaModel ? { kind: 'info', sc: {}, label: '', topic: intent.topic === 'unknown' ? 'summary' : intent.topic } : intent);
    const f = factsFor(it2, res.R, isAr); f.done = res.done; if (res.prev && !res.scen) f.change_caused_by_this_edit = diffs(BASE, res.prev);
    const doneLine = res.done.length ? T('نفّذت: ', 'Done: ', isAr) + (isAr ? res.done.map(trAr).join('، ') : res.done.join(', ')) + '.' : '';
    const B0 = BASE; if (res.prev && !res.scen) BASE = res.prev;
    let base = templateAnswer(it2, res.R, f, isAr);
    if (res.done.length && !res.scen && it2.kind !== 'scenario' && it2.topic === 'summary') base = base.slice(0, 4);
    if ((res.done.length || res.rejected.length) && it2.kind === 'info' && (it2.topic === 'unknown' || it2.topic === 'setup')) base = res.done.some(d => /^(set|added|removed|updated|renamed|started|restored)/.test(d)) ? templateAnswer({ ...it2, topic: 'summary' }, res.R, f, isAr).slice(0, 4) : [];
    BASE = B0;
    const head = [...res.rejected, ...(doneLine ? [doneLine] : [])];
    const meta = extra => `<div class="meta">${res.scen ? T(`حُلّ في ${ms.toFixed(0)} م.ث · `, `Solved in ${ms.toFixed(0)} ms · `, isAr) : ''}${T('الأرقام من المُحسِّن', 'Numbers from the optimizer', isAr)}${extra || ''}</div>`;
    // 2) show the solver's answer immediately
    const quick = linesHTML([...head, ...base]);
    out.innerHTML = quick + meta(llmOK && !answered ? T(' · أكتب الشرح…', ' · writing a short explanation…', isAr) : '');
    chat.scrollTop = chat.scrollHeight;
    // 3) then a short explanation from the model, if available
    let txt = null;
    if (!txt && llmOK && (it2.kind === 'scenario' || !['unknown', 'setup', 'margin'].includes(it2.topic))) txt = await llmChat([{ role: 'system', content: EXPLAIN_SYS }, { role: 'user', content: `LANGUAGE: ${isAr ? 'Arabic' : 'English'}\nFACTS:\n${JSON.stringify(f)}\n\nUSER: ${q}` }], 25000);
    txt = clean(txt);
    if (txt && isAr !== AR(txt.replace(/EGP|W\d|[A-Z][a-z]+ ?\d*\w*/g, ''))) txt = null; // wrong language: keep the solver answer
    out.innerHTML = (txt ? linesHTML(head) + textHTML(txt) + `<details><summary>${T('أرقام المُحسِّن', 'Optimizer figures', isAr)}</summary>${linesHTML(base)}</details>` : quick) + meta(txt ? ' · gpt-oss-120b' : '');
    HIST.push({ role: 'user', content: q }, { role: 'assistant', content: (txt || base.join('\n')).slice(0, 600) });
  } catch (e) { out.innerHTML = `<p>${T('حدث خطأ، جرّب صياغة أخرى.', 'Something went wrong; try rephrasing.', isAr)}</p>`; console.error(e); }
  llmBusy = false; $('ai-send').disabled = false; document.body.classList.remove('asking'); chat.scrollTop = chat.scrollHeight;
}
let scenFromIntent = null;
$('ai-form').addEventListener('submit', e => { e.preventDefault(); const v = $('ai-q').value; if (!v.trim()) return; $('ai-q').value = ''; document.body.classList.add('chatted'); ask(v); });
$('ai-q').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('ai-form').requestSubmit(); } });
$('ai-sugg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { document.body.classList.add('chatted'); ask(b.textContent); } });
fetch(HNTR_AI_ENDPOINT).then(r => { llmOK = r.ok; $('ai-mode').textContent = r.ok ? 'gpt-oss-120b · solver' : 'Solver only'; }).catch(() => { llmOK = false; $('ai-mode').textContent = 'Solver only'; });
bubble('ai', linesHTML(['Tell me what you need, in English or Arabic. I can run what-ifs, change your data, add products, lines, plants or depots, set the service level, open any page and download plans. Every number comes from the solver.']));
const wide = () => matchMedia('(min-width: 1181px)').matches;
try { if (localStorage.getItem('hntr-ask-closed') && wide()) document.body.classList.add('ai-closed'); } catch (e) {}
$('nav-ai').addEventListener('click', () => { const b = document.body;
  if (wide()) { b.classList.toggle('ai-closed'); try { b.classList.contains('ai-closed') ? localStorage.setItem('hntr-ask-closed', '1') : localStorage.removeItem('hntr-ask-closed'); } catch (e) {} }
  else { b.classList.remove('ai-closed'); b.classList.toggle('ai-open'); }
  if (!b.classList.contains('ai-closed') && (wide() || b.classList.contains('ai-open'))) $('ai-q').focus(); });
$('ai-x').addEventListener('click', () => { const b = document.body; if (wide()) { b.classList.add('ai-closed'); try { localStorage.setItem('hntr-ask-closed', '1'); } catch (e) {} } else b.classList.remove('ai-open'); });

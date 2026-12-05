{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf = new Intl.NumberFormat('en-US');
const n0 = v => nf.format(Math.round(v));
const k = v => Math.abs(v) >= 1e6 ? (v/1e6).toFixed(2).replace(/\.?0+$/,'') + 'M' : Math.abs(v) >= 1e4 ? Math.round(v/1e3) + 'k' : n0(v);
const egp = v => 'EGP ' + k(v);
const pct = v => (v < 1 && v > 0.9995 ? '99.9' : (v*100).toFixed(1)) + '%';
const STORE = 'hntr-ai-company-v1';
let D = clone(DATA0), BASE = null, CUR = null, SC = {}, SCNAME = 'Baseline', EDITED = false;
try { const saved = JSON.parse(localStorage.getItem(STORE) || 'null'); if (saved) { D = IO.normCo(saved); EDITED = true; } } catch (e) {}
function save(cloud = true) { try { localStorage.setItem(STORE, JSON.stringify(D)); } catch (e) {} if (cloud && window.cloudSave) window.cloudSave(); }
function busy(fn) { const st = $('stat'); st.textContent = 'Solving…'; document.body.classList.add('busy'); document.querySelectorAll('#resolve,#s-run,#apply').forEach(b => b.disabled = true);
  setTimeout(() => { try { fn(); } finally { document.body.classList.remove('busy'); document.querySelectorAll('#resolve,#s-run,#apply').forEach(b => b.disabled = false); } }, 30); }

function runAll(sc) {
  const t0 = performance.now();
  const prod = solveProduction(D, sc), links = linkPlans(prod);
  const dist = solveDistribution(D, { ...sc, dcMult: links.dcMult }), inv = solveInventory(D, { service: +$('svc').value, holdRate: +$('hr').value, leadMult: +$('lt').value, ...sc, skuMult: links.skuMult });
  return { prod, dist, inv, links, ms: performance.now() - t0 };
}
// The planners feed each other: depots receive what production actually serves, and
// packaging/ingredient demand follows the planned output of the products that use it.
function linkPlans(prod) {
  if (!prod.ok) return { dcMult: 1, skuMult: {} };
  const T = D.weeks.length, served = id => prod.dem.reduce((a, w, t) => a + w[id] - prod.unmet[t][id], 0);
  const totServed = D.products.reduce((a, p) => a + served(p.id), 0) / T, dcTot = D.dcs.reduce((a, d) => a + d.dem, 0);
  const ref = id => D.demand[id] ? D.demand[id].reduce((a, b) => a + b, 0) : 0, skuMult = {};
  D.skus.forEach(s => { const u = (s.uses || []).filter(id => ref(id) > 0); if (u.length) skuMult[s.id] = u.reduce((a, id) => a + served(id), 0) / u.reduce((a, id) => a + ref(id), 0); });
  return { dcMult: dcTot ? totServed / dcTot : 1, skuMult };
}
function marginals(sc, prod) {
  if (!prod.ok) return [];
  const out = [];
  D.lines.forEach(l => { const d2 = clone(D); d2.lines.find(x => x.id === l.id).hours += 8;
    const r = solveProduction(d2, sc); if (r.ok) out.push({ name: l.name.split(' · ')[0] + ' hour', v: (prod.cost - r.cost) / (8 * D.weeks.length) }); });
  const d3 = clone(D); d3.milkSupply = d3.milkSupply.map(v => v + 1000);
  const r3 = solveProduction(d3, sc); if (r3.ok) out.push({ name: 'Litre of raw milk', v: (prod.cost - r3.cost) / (1000 * D.weeks.length) });
  const d4 = clone(D); d4.storage += 1000; const r4 = solveProduction(d4, sc); if (r4.ok) out.push({ name: 'Cold-room slot', v: (prod.cost - r4.cost) / 1000 });
  return out;
}
function heat(el, prod, dark) {
  if (!prod.ok) { el.innerHTML = '<p>No feasible plan for these inputs.</p>'; return; }
  const head = '<div class="r"><div></div>' + D.weeks.map(w => `<div class="wk">${w}</div>`).join('') + '</div>';
  el.innerHTML = head + D.lines.map((l, i) => '<div class="r"><div class="lab">' + esc(dark ? l.name.split(' · ')[0] : l.name) + '</div>' + prod.util[i].map(u => {
    if (!u.avail) return `<div class="c" style="background:var(--sub);color:var(--mute)"><b>Down</b><small>0 h</small></div>`;
    const r = u.used / u.cap, ot = u.used > u.cap + 0.5;
    const bg = ot ? 'var(--risk)' : `color-mix(in srgb, var(--heat) ${Math.round(6 + r * 62)}%, var(--bg))`;
    const fg = ot || r > .62 ? '#fff' : 'var(--ink)';
    return `<div class="c" style="background:${bg};color:${fg}"><b>${Math.round(r * 100)}%</b><small>${Math.round(u.used)} h${ot ? ' incl. OT' : ''}</small></div>`;
  }).join('') + '</div>').join('');
}
// ---------- hero ----------
const HERO = { none: {}, brk: { avail: { B: [1, 1, 0, 0, 1, 1] } }, peak: { demandMult: [1, 1, 1, 1.3, 1.3, 1.3] } };
let heroBase = null;
function hero(key) {
  ['none', 'brk', 'peak'].forEach(x => $('h-' + x).setAttribute('aria-pressed', x === key));
  const r = solveProduction(DATA0, HERO[key]); if (!heroBase) heroBase = r;
  heat($('h-heat'), r, false);
  $('h-cost').textContent = egp(r.opCost); $('h-fill').textContent = pct(r.fill); $('h-ot').textContent = n0(r.otH) + ' h';
  const d = (a, b, inv, f) => { const x = a - b; if (Math.abs(x) < 1e-6) return ''; const bad = inv ? x < 0 : x > 0; return `<span class="${bad ? 'up' : 'dn'}">${x > 0 ? '+' : '−'}${f(Math.abs(x))} vs normal</span>`; };
  $('h-dc').innerHTML = d(r.opCost, heroBase.opCost, false, egp); $('h-df').innerHTML = d(r.fill, heroBase.fill, true, v => (v * 100).toFixed(1) + ' pts'); $('h-do').innerHTML = d(r.otH, heroBase.otH, false, v => n0(v) + ' h');
  const notes = { none: 'Line hours used against capacity, solved live in your browser on sample dairy plant data.',
    brk: `Line B is out for two weeks. The solver pre-builds cups in weeks 1 and 2, shifts yogurt and labneh onto Line C and adds overtime. Re-solved in ${r.ms.toFixed(0)} ms.`,
    peak: `Demand jumps 30% for three weeks. Every line runs into overtime and raw milk becomes the limit, so the solver keeps the highest-margin products whole. Re-solved in ${r.ms.toFixed(0)} ms.` };
  $('h-note').textContent = notes[key];
}
['none', 'brk', 'peak'].forEach(x => $('h-' + x).addEventListener('click', () => hero(x)));
// ---------- decisions ----------
function decisions(R) {
  const out = [], P = D.products, { prod, dist, inv } = R;
  if (prod.ok) {
    D.weeks.forEach((w, t) => P.forEach(p => { if (prod.unmet[t][p.id] > 50) out.push({ tag: 'Risk', cls: 't-risk', w: 0 + t, txt: `${w}: ${n0(prod.unmet[t][p.id])} units of ${p.name} cannot be supplied`, why: `Short on ${prod.util.some(r => r[t].used > r[t].cap + 0.5) ? 'line hours and ' : ''}raw material; lost margin ${egp(prod.unmet[t][p.id] * p.margin)}` }); }));
    D.weeks.forEach((w, t) => D.lines.forEach(l => { const o = prod.ot[t][l.id]; if (o > 0.5) out.push({ tag: 'Overtime', cls: '', w: 10 + t, txt: `Approve ${o.toFixed(1)} h overtime on ${l.name.split(' · ')[0]} in ${w}`, why: `Costs ${egp(o * l.cost * 1.5)}; cheaper than losing sales` }); }));
    D.weeks.forEach((w, t) => P.forEach(p => { const i = prod.inv[t][p.id]; if (t < D.weeks.length - 1 && i > 4000 && prod.dem[t + 1][p.id] > prod.dem[t][p.id] * 1.02) out.push({ tag: 'Pre-build', cls: '', w: 20 + t, txt: `Build ${n0(i)} extra ${p.name} in ${w} for the ${D.weeks[t + 1]} peak`, why: `Holding cost ${egp(i * p.hold)} for one week` }); }));
    const t = 0; D.lines.forEach(l => { const h = Object.entries(prod.hours[t][l.id]).filter(e => e[1] > 0.5); if (h.length) out.push({ tag: 'Schedule', cls: '', w: 30, txt: `${D.weeks[0]} on ${l.name.split(' · ')[0]}: ` + h.map(([pid, v]) => `${P.find(p => p.id === pid).name} ${v.toFixed(1)} h`).join(', '), why: '' }); });
  }
  if (dist.ok) { dist.short.forEach(s => out.push({ tag: 'Risk', cls: 't-risk', w: 1, txt: `${D.dcs.find(d => d.id === s.k).name} depot short ${n0(s.u)} units this week`, why: 'Not enough source capacity' }));
    dist.flows.slice().sort((a, b) => b.y - a.y).slice(0, 4).forEach(f => out.push({ tag: 'Dispatch', cls: 't-ship', w: 40, txt: `Send ${f.y} truck${f.y > 1 ? 's' : ''} ${D.sources.find(s => s.id === f.s).name} to ${D.dcs.find(d => d.id === f.k).name}`, why: `${n0(f.q)} units, trucks ${Math.round(f.fillPct * 100)}% full` })); }
  inv.filter(s => s.reorder).forEach(s => out.push({ tag: 'Buy', cls: 't-buy', w: 5, txt: `Raise a purchase order for ${n0(s.eoq)} ${s.name}`, why: `Stock ${n0(s.stock)} is below reorder point ${n0(s.rop)}` }));
  return out.sort((a, b) => a.w - b.w).slice(0, 12);
}
function dqHTML(list) { return list.length ? list.map(d => `<li><span class="tag ${d.cls}">${esc(d.tag)}</span><span>${esc(d.txt)}</span>${d.why ? `<small>${esc(d.why)}</small>` : ''}</li>`).join('') : '<li class="empty"><span class="mute">Nothing to act on.</span></li>'; }
// ---------- overview ----------
function kpis(R) {
  const b = BASE, sameBase = R === BASE;
  const row = (label, v, bv, f, lowerBetter, fd) => { let d = '';
    if (!sameBase && bv != null && Math.abs(v - bv) > 1e-6) { const x = v - bv, bad = lowerBetter ? x > 0 : x < 0; d = `<div class="delta ${bad ? 'up' : 'dn'}">${x > 0 ? '+' : '−'}${(fd || f)(Math.abs(x))} vs normal</div>`; }
    return `<div><div class="n">${f(v)}</div><div class="l">${label}</div>${d}</div>`; };
  const p = R.prod, d = R.dist, bp = b.prod, bd = b.dist, cash = R.inv.reduce((s, x) => s + x.avgVal, 0), bcash = b.inv.reduce((s, x) => s + x.avgVal, 0);
  $('kpis').innerHTML = (p.ok ? row('Operating cost, 6 weeks', p.opCost, bp.ok ? bp.opCost : null, egp, true) + row('Demand served', p.fill, bp.ok ? bp.fill : null, pct, false, v => (v * 100).toFixed(1) + ' pts') + row('Lost margin', p.lostVal, bp.ok ? bp.lostVal : null, egp, true) + row('Overtime hours', p.otH, bp.ok ? bp.otH : null, v => n0(v) + ' h', true) : '<div><div class="n">Infeasible</div><div class="l">Production plan</div></div>')
    + (d.ok ? row('Trucks per week', d.trucks, bd.ok ? bd.trucks : null, n0, true) + row('Distribution cost per week', d.cost, bd.ok ? bd.cost : null, egp, true) + (d.shortU > 0.5 || (bd.ok && bd.shortU > 0.5) ? row('Units short at depots', d.shortU, bd.ok ? bd.shortU : null, n0, true) : '') : '')
    + row('Cash in stock', cash, bcash, egp, true);
}
function ovTitle(R) {
  const p = R.prod, d = R.dist, n = decisions(R).length;
  if (!p.ok) return 'No plan fits these inputs. Check demand, line hours and raw material under Your data.';
  const short = d.ok && d.shortU > 0.5 ? ` Depots are ${n0(d.shortU)} units a week short.` : '';
  const lost = D.weeks.reduce((s, w, t) => s + D.products.reduce((a, x) => a + (p.unmet[t][x.id] || 0), 0), 0);
  const head = lost < 0.5 ? `Every order is covered for the next ${D.weeks.length} weeks at an operating cost of ${egp(p.opCost)}.`
    : `${pct(p.fill)} of demand can be met over ${D.weeks.length} weeks; ${n0(lost)} units are out of reach.`;
  return head + short + (n ? ` ${n} decision${n > 1 ? 's' : ''} below.` : '');
}
function renderOverview(R) {
  $('ov-title').textContent = ovTitle(R);
  kpis(R); $('dq').innerHTML = dqHTML(decisions(R));
  const mv = marginals(SC, R.prod), mx = Math.max(1e-9, ...mv.map(m => m.v));
  $('mv').innerHTML = mv.map(m => `<div class="bar" style="grid-template-columns:minmax(7em,9em) minmax(0,1fr) 6.5em"><span>${esc(m.name)}</span><span class="t"><i style="width:${Math.max(0, m.v / mx * 100)}%;background:${m.v > 0.01 ? 'var(--g2)' : 'var(--line)'}"></i></span><span class="v">${m.v > 0.005 ? 'EGP ' + (m.v >= 100 ? n0(m.v) : m.v.toFixed(2)) : 'not binding'}</span></div>`).join('');
  heat($('o-heat'), R.prod, false);
}
// ---------- production ----------
function renderProduction(R) {
  const p = R.prod, P = D.products;
  heat($('p-heat'), p, false);
  if (!p.ok) { ['pbars', 'ptab', 'itab'].forEach(i => $(i).innerHTML = ''); return; }
  const tot = D.weeks.map((w, t) => P.map(x => D.lines.reduce((s, l) => s + (p.plan[t][l.id + x.id] || 0), 0)));
  const dem = D.weeks.map((w, t) => P.reduce((s, x) => s + p.dem[t][x.id], 0));
  const mx = Math.max(...tot.map(a => a.reduce((s, v) => s + v, 0)), ...dem) * 1.05;
  $('pbars').innerHTML = D.weeks.map((w, t) => { const sum = tot[t].reduce((s, v) => s + v, 0);
    return `<div class="bar"><span>${w}</span><span class="t">${tot[t].map((v, i) => `<i style="width:${v / mx * 100}%;background:${P[i].color}" title="${esc(P[i].name)}: ${n0(v)}"></i>`).join('')}<span class="dm" style="left:${dem[t] / mx * 100}%" title="Demand"></span></span><span class="v">${k(sum)}</span></div>`; }).join('');
  $('plg').innerHTML = P.map(x => `<span><i style="background:${x.color}"></i>${esc(x.name)}</span>`).join('') + '<span><i style="background:var(--ink);width:3px"></i>Demand</span>';
  let h = '<thead><tr><th>Line and product</th>' + D.weeks.map(w => `<th>${w}</th>`).join('') + '<th>Total</th></tr></thead><tbody>';
  D.lines.forEach(l => P.forEach(x => { if (!l.rate[x.id]) return; const v = D.weeks.map((w, t) => p.plan[t][l.id + x.id] || 0);
    h += `<tr><td>${esc(l.name.split(' · ')[0])} · ${esc(x.name)}</td>${v.map(a => `<td>${a > 0.5 ? n0(a) : '–'}</td>`).join('')}<td><b>${n0(v.reduce((s, a) => s + a, 0))}</b></td></tr>`; }));
  h += '<tr><td>Overtime hours</td>' + D.weeks.map((w, t) => { const o = D.lines.reduce((s, l) => s + p.ot[t][l.id], 0); return `<td class="${o > 0.5 ? 'bad' : ''}">${o > 0.5 ? o.toFixed(1) : '–'}</td>`; }).join('') + `<td><b>${p.otH.toFixed(1)}</b></td></tr>`;
  h += '<tr><td>Raw milk used (L)</td>' + p.milkUse.map(v => `<td>${k(v)}</td>`).join('') + `<td><b>${k(p.milkUse.reduce((s, v) => s + v, 0))}</b></td></tr></tbody>`;
  $('ptab').innerHTML = h;
  $('itab').innerHTML = '<thead><tr><th>Product</th>' + D.weeks.map(w => `<th>${w}</th>`).join('') + '</tr></thead><tbody>' + P.map(x => `<tr><td>${esc(x.name)}</td>${D.weeks.map((w, t) => { const u = p.unmet[t][x.id], i = p.inv[t][x.id]; return u > 50 ? `<td class="bad">short ${k(u)}</td>` : `<td>${i > 50 ? k(i) : '–'}</td>`; }).join('')}</tr>`).join('') + '</tbody>';
}
// ---------- distribution ----------
let netR = null;
const net = $('net');
function drawNet() {
  const d = netR; if (!d) return;
  const W = net.clientWidth, H = net.clientHeight; if (!W) return;
  if (!d.ok) { net.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">No feasible dispatch plan</text>`; return; }
  const narrow = W < 520, xs = narrow ? 96 : W * .26, xd = W - (narrow ? 92 : W * .26);
  const S = D.sources, K = D.dcs, ys = i => S.length > 1 ? 40 + i * (H - 80) / (S.length - 1) : H / 2, yd = i => K.length > 1 ? 26 + i * (H - 52) / (K.length - 1) : H / 2;
  const mx = Math.max(...d.flows.map(f => f.q));
  let s = d.flows.map(f => { const i = S.findIndex(x => x.id === f.s), j = K.findIndex(x => x.id === f.k), y1 = ys(i), y2 = yd(j), mxp = (xs + xd) / 2;
    return `<path d="M${xs},${y1} C${mxp},${y1} ${mxp},${y2} ${xd},${y2}" fill="none" stroke="var(--g2)" stroke-opacity=".55" stroke-width="${2 + f.q / mx * 16}"><title>${f.y} trucks, ${n0(f.q)} units</title></path>`; }).join('');
  const used = id => d.flows.filter(f => f.s === id).reduce((a, f) => a + f.q, 0), recv = id => d.flows.filter(f => f.k === id).reduce((a, f) => a + f.q, 0);
  s += S.map((x, i) => { const off = (SC.srcAvail?.[x.id] ?? 1) === 0; return `<circle cx="${xs}" cy="${ys(i)}" r="9" fill="${off ? 'var(--coral)' : 'var(--g)'}"/><text x="${xs - 14}" y="${ys(i) - 4}" text-anchor="end">${esc(narrow ? x.name.split(' ')[0] + (x.name.includes('Ramadan') ? ' Ramadan' : '') : x.name)}</text><text x="${xs - 14}" y="${ys(i) + 14}" text-anchor="end" style="fill:var(--mute)">${off ? 'offline' : k(used(x.id)) + ' of ' + k(x.cap)}</text>`; }).join('');
  s += K.map((x, j) => { const sh = d.short.find(q => q.k === x.id); return `<rect x="${xd - 7}" y="${yd(j) - 7}" width="14" height="14" rx="3" fill="${sh ? 'var(--coral)' : 'var(--g)'}"/><text x="${xd + 14}" y="${yd(j) + 1}">${esc(x.name)}</text><text x="${xd + 14}" y="${yd(j) + 17}" style="fill:var(--mute)">${k(recv(x.id))}${sh ? ' short' : ''}</text>`; }).join('');
  net.innerHTML = s;
}
const netObs = new ResizeObserver(drawNet); netObs.observe(net);
function renderDist(R) {
  const d = R.dist; netR = d; drawNet();
  if (!d.ok) { $('dtab').innerHTML = ''; return; }
  $('dtitle').textContent = `${d.trucks} trucks a week, ${egp(d.cost)}`;
  $('dtab').innerHTML = '<thead><tr><th>Lane</th><th>Units</th><th>Trucks</th><th>Fill</th><th>Cost</th></tr></thead><tbody>' + d.flows.slice().sort((a, b) => b.q - a.q).map(f => `<tr><td>${esc(D.sources.find(s => s.id === f.s).name.replace(' plant', '').replace(' hub', ''))} → ${esc(D.dcs.find(x => x.id === f.k).name)}</td><td>${k(f.q)}</td><td>${f.y}</td><td>${Math.round(f.fillPct * 100)}%</td><td>${egp(f.cost)}</td></tr>`).join('') + '</tbody>';
  $('dnote').textContent = `Mixed-integer model: whole refrigerated trucks of ${n0(D.truck.cap)} units, ${d.vars} variables, ${d.cons} constraints, ${d.nodes} branch-and-bound nodes in ${d.ms.toFixed(0)} ms. ` + (d.gap > 1e-4 ? `Within ${(d.gap * 100).toFixed(1)}% of the proven lower bound.` : 'Proven optimal.');
}
// ---------- purchasing ----------
function renderPurch(R) {
  $('svc-v').textContent = (+$('svc').value * 100).toFixed(1) + '%'; $('hr-v').textContent = Math.round(+$('hr').value * 100) + '% of value'; $('lt-v').textContent = '×' + (+$('lt').value).toFixed(2);
  $('pu-cash').textContent = egp(R.inv.reduce((s, x) => s + x.avgVal, 0));
  $('utab').innerHTML = '<thead><tr><th>Item</th><th>On hand</th><th>Reorder at</th><th>Safety stock</th><th>Order size</th><th>Action</th></tr></thead><tbody>' + R.inv.map(s => `<tr><td>${esc(s.name)}</td><td>${k(s.stock)}</td><td>${k(s.rop)}</td><td>${k(s.ss)}</td><td>${k(s.eoq)}</td><td class="${s.reorder ? 'bad' : 'ok'}">${s.reorder ? 'Order now' : s.weeksCover.toFixed(1) + ' wks cover'}</td></tr>`).join('') + '</tbody>';
}
['svc', 'hr', 'lt'].forEach(id => $(id).addEventListener('input', () => { CUR.inv = solveInventory(D, { service: +$('svc').value, holdRate: +$('hr').value, leadMult: +$('lt').value, ...SC, skuMult: CUR.links?.skuMult }); if (SC === BASE_SC) BASE.inv = CUR.inv; renderPurch(CUR); kpis(CUR); $('dq').innerHTML = dqHTML(decisions(CUR)); }));
// ---------- scenarios ----------
const BASE_SC = {};
const PRESETS = [
  { name: 'Baseline', d: 'Your plan with nothing changed', sc: BASE_SC },
  { name: 'Line B breakdown', d: 'Cup line out in weeks 3 and 4', sc: { avail: { B: [1, 1, 0, 0, 1, 1] } } },
  { name: 'Ramadan peak', d: 'Demand +30% in weeks 4 to 6', sc: { demandMult: [1, 1, 1, 1.3, 1.3, 1.3] } },
  { name: 'Milk shortage', d: 'Raw milk supply −15%', sc: { milkMult: 0.85 } },
  { name: 'Diesel up 40%', d: 'Trucking cost per km +40%', sc: { fuelMult: 1.4 } },
  { name: 'Borg El Arab offline', d: 'Second plant stops shipping', sc: { srcAvail: { p2: 0 } } },
  { name: 'Supplier delays', d: 'Packaging lead times ×1.6', sc: { leadMult: 1.6 } }
];
function setLeadSlider(sc) { $('lt').value = sc.leadMult ?? 1; }
function renderPresets() { $('presets').innerHTML = PRESETS.map((p, i) => `<button class="preset" data-i="${i}" aria-pressed="${p.name === SCNAME}"><b>${esc(p.name === 'Baseline' ? 'Normal plan' : p.name)}</b><span>${esc(p.d)}</span></button>`).join(''); }
$('presets').addEventListener('click', e => { const b = e.target.closest('.preset'); if (!b) return; const p = PRESETS[+b.dataset.i]; setLeadSlider(p.sc); busy(() => apply(p.sc, p.name)); });
function renderSourceOptions() { $('s-plant').innerHTML = '<option value="">None</option>'; D.sources.forEach(s => { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; $('s-plant').append(o); }); }
renderSourceOptions();
const lbl = () => { $('s-dem-v').textContent = Math.round(+$('s-dem').value * 100) + '%'; $('s-milk-v').textContent = Math.round(+$('s-milk').value * 100) + '%'; $('s-fuel-v').textContent = Math.round(+$('s-fuel').value * 100) + '%'; const w = +$('s-wk').value; $('s-wk-v').textContent = w === 1 ? 'W3' : 'W3 to W' + Math.min(6, 2 + w); };
['s-dem', 's-milk', 's-fuel', 's-wk'].forEach(id => $(id).addEventListener('input', lbl)); lbl();
$('s-run').addEventListener('click', () => { const sc = {}; const dm = +$('s-dem').value; if (dm !== 1) { sc.demandMult = [1, 1, 1, dm, dm, dm]; }
  if (+$('s-milk').value !== 1) sc.milkMult = +$('s-milk').value; if (+$('s-fuel').value !== 1) sc.fuelMult = +$('s-fuel').value;
  const ln = $('s-line').value; if (ln) { const w = +$('s-wk').value; sc.avail = { [ln]: D.weeks.map((x, t) => t >= 2 && t < 2 + w ? 0 : 1) }; }
  if ($('s-plant').value) sc.srcAvail = { [$('s-plant').value]: 0 };
  busy(() => apply(sc, 'Custom scenario')); });
function planChanges(R, b) {
  const ch = [];
  if (R.prod.ok && b.prod.ok) { D.weeks.forEach((w, t) => D.lines.forEach(l => { D.products.forEach(p => { const a = b.prod.hours[t][l.id][p.id] || 0, z = R.prod.hours[t][l.id][p.id] || 0; if (Math.abs(z - a) > 3) ch.push({ m: Math.abs(z - a), tag: z > a ? 'More' : 'Less', cls: z > a ? '' : 't-risk', txt: `${w} ${l.name.split(' · ')[0]}: ${p.name} ${a.toFixed(0)} h → ${z.toFixed(0)} h` }); }); }));
    D.weeks.forEach((w, t) => D.lines.forEach(l => { const a = b.prod.ot[t][l.id], z = R.prod.ot[t][l.id]; if (Math.abs(z - a) > 1) ch.push({ m: 100 + Math.abs(z - a), tag: 'Overtime', cls: 't-buy', txt: `${w} ${l.name.split(' · ')[0]}: overtime ${a.toFixed(0)} h → ${z.toFixed(0)} h` }); })); }
  if (R.dist.ok && b.dist.ok) { const key = f => f.s + f.k, bm = Object.fromEntries(b.dist.flows.map(f => [key(f), f.y])), sm = Object.fromEntries(R.dist.flows.map(f => [key(f), f.y]));
    new Set([...Object.keys(bm), ...Object.keys(sm)]).forEach(kk => { const a = bm[kk] || 0, z = sm[kk] || 0; if (a !== z) { const f = (R.dist.flows.find(x => key(x) === kk) || b.dist.flows.find(x => key(x) === kk)); ch.push({ m: 50 + Math.abs(z - a) * 5, tag: 'Trucks', cls: 't-ship', txt: `${D.sources.find(s => s.id === f.s).name.replace(' plant', '')} → ${D.dcs.find(x => x.id === f.k).name}: ${a} → ${z} trucks` }); } }); }
  R.inv.forEach((s, i) => { if (s.reorder !== b.inv[i].reorder) ch.push({ m: 40, tag: 'Buy', cls: 't-buy', txt: `${s.name}: ${s.reorder ? 'now needs a purchase order' : 'no longer needs an order'}` }); });
  ch.sort((x, y) => y.m - x.m);
  return ch;
}
function renderCompare(R) {
  $('cmp-t').textContent = SCNAME === 'Baseline' ? 'Pick a scenario to compare with your normal plan' : `${SCNAME} against normal plan`;
  const b = BASE, M = [
    ['Operating cost', x => x.prod.ok ? x.prod.opCost : NaN, egp, true], ['Lost margin', x => x.prod.ok ? x.prod.lostVal : NaN, egp, true],
    ['Demand served', x => x.prod.ok ? x.prod.fill : NaN, pct, false], ['Overtime hours', x => x.prod.ok ? x.prod.otH : NaN, v => n0(v) + ' h', true],
    ['Distribution per week', x => x.dist.ok ? x.dist.cost : NaN, egp, true], ['Cash in stock', x => x.inv.reduce((s, i) => s + i.avgVal, 0), egp, true]];
  $('cmp').innerHTML = M.map(([name, f, fm, lower]) => { const bv = f(b), sv = f(R); if (isNaN(sv)) return `<div class="r"><span>${name}</span><span class="trk"></span><span class="bad">infeasible</span></div>`;
    const mx = Math.max(bv, sv, 1e-9) * 1.1, mn = name === 'Demand served' ? Math.min(bv, sv) * 0.95 : 0, X = v => (v - mn) / (mx - mn) * 100;
    const worse = lower ? sv > bv + 1e-9 : sv < bv - 1e-9, same = Math.abs(sv - bv) < 1e-6 * Math.max(1, bv), col = same ? 'var(--mute)' : worse ? 'var(--coral)' : 'var(--g2)';
    return `<div class="r"><span>${name}</span><span class="trk"><span class="seg" style="left:${Math.min(X(bv), X(sv))}%;width:${Math.abs(X(sv) - X(bv))}%"></span><span class="p" style="left:${X(bv)}%;background:var(--mute)"></span><span class="p" style="left:${X(sv)}%;background:${col}"></span></span><span style="text-align:right;white-space:nowrap"><b>${fm(sv)}</b></span></div>`; }).join('');
  const ch = planChanges(R, b);
  $('chg').innerHTML = SCNAME === 'Baseline' ? '<li class="empty"><span class="mute">Pick a scenario above, build your own, or ask HNTR a what-if.</span></li>' : ch.length ? ch.slice(0, 12).map(c => `<li><span class="tag ${c.cls}">${esc(c.tag)}</span><span>${esc(c.txt)}</span></li>`).join('') + (ch.length > 12 ? `<li><span></span><span class="mute">and ${ch.length - 12} smaller changes</span></li>` : '') : '<li><span></span><span class="mute">The optimal plan did not need to change.</span></li>';
}
// ---------- data editors ----------
function renderEditors() {
  $('dem-ed').innerHTML = '<thead><tr><th>Product</th>' + D.weeks.map(w => `<th>${w}</th>`).join('') + '</tr></thead><tbody>' + D.products.map(p => `<tr><td>${esc(p.name)}</td>${D.demand[p.id].map((v, t) => `<td><input type="number" min="0" step="1000" id="dm-${p.id}-${t}" value="${Math.round(v)}" aria-label="${esc(p.name)} ${D.weeks[t]}"></td>`).join('')}</tr>`).join('') + '</tbody>';
  $('line-ed').innerHTML = '<thead><tr><th>Line</th><th>Hours per week</th><th>Max overtime</th><th>Cost per hour</th>' + D.products.map(p => `<th>${esc(p.name.split(' ')[0])} per h</th>`).join('') + '</tr></thead><tbody>' + D.lines.map(l => `<tr><td>${esc(l.name)}</td><td><input type="number" min="0" id="ln-${l.id}-hours" value="${l.hours}"></td><td><input type="number" min="0" id="ln-${l.id}-ot" value="${l.ot}"></td><td><input type="number" min="0" id="ln-${l.id}-cost" value="${l.cost}"></td>${D.products.map(p => `<td><input type="number" min="0" step="100" id="ln-${l.id}-r-${p.id}" value="${l.rate[p.id] || 0}"></td>`).join('')}</tr>`).join('') + '</tbody>';
}
const LIM = { dm: [0, 5e6], hours: [0, 168], ot: [0, 80], cost: [0, 1e6], r: [0, 1e5] };
function readNum(id, kind, errs, label) {
  const el = $(id), v = parseFloat(el.value), [lo, hi] = LIM[kind];
  const bad = !isFinite(v) || v < lo || v > hi; el.classList.toggle('bad-in', bad);
  if (bad) errs.push(`${label}: enter a number from ${n0(lo)} to ${n0(hi)}`);
  return v;
}
$('apply').addEventListener('click', () => {
  const errs = [], nd = {}, nl = [];
  D.products.forEach(p => nd[p.id] = D.demand[p.id].map((v, t) => readNum(`dm-${p.id}-${t}`, 'dm', errs, `${p.name} ${D.weeks[t]}`)));
  D.lines.forEach(l => { const x = { hours: readNum(`ln-${l.id}-hours`, 'hours', errs, `${l.name} hours`), ot: readNum(`ln-${l.id}-ot`, 'ot', errs, `${l.name} overtime`), cost: readNum(`ln-${l.id}-cost`, 'cost', errs, `${l.name} cost`), rate: {} };
    D.products.forEach(p => { const r = readNum(`ln-${l.id}-r-${p.id}`, 'r', errs, `${l.name} rate`); if (r > 0) x.rate[p.id] = r; }); nl.push(x); });
  if (errs.length) { $('apply-msg').textContent = errs.length + ' value' + (errs.length > 1 ? 's need' : ' needs') + ' fixing. ' + errs[0] + '.'; return; }
  D.products.forEach(p => D.demand[p.id] = nd[p.id]); D.lines.forEach((l, i) => Object.assign(l, nl[i]));
  EDITED = true; save(); $('apply-msg').textContent = 'Saved on this device and re-optimized.'; busy(rebase); });
$('reset').addEventListener('click', () => { D = clone(DATA0); EDITED = false; try { localStorage.removeItem(STORE); } catch (e) {} renderEditors(); renderSetup(); coLine(); renderSourceOptions(); $('apply-msg').textContent = 'Sample data restored.'; busy(rebase); });
$('csv-go').addEventListener('click', () => {
  const rows = $('csv').value.trim().split(/\r?\n/).map(r => r.split(/[,\t;]/).map(x => parseFloat(x.replace(/[^0-9.\-]/g, ''))).filter(isFinite));
  if (rows.length < D.products.length || rows.slice(0, D.products.length).some(r => r.length < 6)) { $('csv-msg').textContent = `Need ${D.products.length} rows of 6 numbers; found ${rows.length} rows.`; return; }
  if (rows.slice(0, D.products.length).some(r => r.slice(0, 6).some(v => v < 0 || v > 5e6))) { $('csv-msg').textContent = 'Demand must be between 0 and 5,000,000 units per week.'; return; }
  D.products.forEach((p, i) => D.demand[p.id] = rows[i].slice(0, 6));
  EDITED = true; save(); renderEditors(); $('csv-msg').textContent = 'Loaded, saved and re-optimized.'; busy(rebase); });
// ---------- company setup ----------
const PALETTE = ['#00463c', '#3f8f6f', '#9cc97a', '#c9a86a', '#2f6f8f', '#b5654a', '#7a6fb0', '#5b8c2a', '#a0526b', '#4a7f9e'];
let DS = null;
const uid = p => p + Math.random().toString(36).slice(2, 7);
function setupTables() {
  const W = DS.weeks.length;
  const inp = (path, v, type = 'number', extra = '') => `<input type="${type}" data-p="${path}" value="${esc(v)}" ${type === 'number' ? 'min="0" step="any"' : ''} ${extra}>`;
  const rm = (kind, i) => `<button class="rm" data-rm="${kind}" data-i="${i}" aria-label="Remove">×</button>`;
  const tbl = (head, rows) => `<div class="scroll"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  $('su-tables').innerHTML = '<div class="su">'
    + '<h4>Products</h4>' + tbl(['Name', 'Raw material per unit', 'Holding cost per unit-week', 'Margin per unit', 'Max stock (weeks of next demand)', ''], DS.products.map((p, i) => `<tr><td>${inp(`products.${i}.name`, p.name, 'text')}</td><td>${inp(`products.${i}.liters`, p.liters)}</td><td>${inp(`products.${i}.hold`, p.hold)}</td><td>${inp(`products.${i}.margin`, p.margin)}</td><td>${inp(`products.${i}.cover`, p.cover)}</td><td>${rm('products', i)}</td></tr>`)) + '<button class="btn ghost add" data-add="products">Add product</button>'
    + '<h4>Production lines</h4>' + tbl(['Name', 'Hours per week', 'Max overtime', 'Cost per hour', ...DS.products.map(p => esc(p.name) + ' per hour'), ''], DS.lines.map((l, i) => `<tr><td>${inp(`lines.${i}.name`, l.name, 'text')}</td><td>${inp(`lines.${i}.hours`, l.hours)}</td><td>${inp(`lines.${i}.ot`, l.ot)}</td><td>${inp(`lines.${i}.cost`, l.cost)}</td>${DS.products.map(p => `<td>${inp(`lines.${i}.rate.${p.id}`, l.rate[p.id] || 0)}</td>`).join('')}<td>${rm('lines', i)}</td></tr>`)) + '<button class="btn ghost add" data-add="lines">Add line</button>'
    + '<h4>Plants and warehouses that ship</h4>' + tbl(['Name', 'Weekly capacity (units)', ...DS.dcs.map(d => 'km to ' + esc(d.name)), ''], DS.sources.map((s, i) => `<tr><td>${inp(`sources.${i}.name`, s.name, 'text')}</td><td>${inp(`sources.${i}.cap`, s.cap)}</td>${DS.dcs.map((d, j) => `<td>${inp(`km.${s.id}.${j}`, DS.km[s.id][j])}</td>`).join('')}<td>${rm('sources', i)}</td></tr>`)) + '<button class="btn ghost add" data-add="sources">Add plant</button>'
    + '<h4>Depots and customers</h4>' + tbl(['Name', 'Weekly demand share (units)', ''], DS.dcs.map((d, i) => `<tr><td>${inp(`dcs.${i}.name`, d.name, 'text')}</td><td>${inp(`dcs.${i}.dem`, d.dem)}</td><td>${rm('dcs', i)}</td></tr>`)) + '<button class="btn ghost add" data-add="dcs">Add depot</button>'
    + '<h4>Purchased materials</h4>' + tbl(['Name', 'Yearly use', 'Unit cost', 'Cost per order', 'Lead time (weeks)', 'Demand variability (0 to 1)', 'On hand', 'Used by', ''], DS.skus.map((s, i) => `<tr><td>${inp(`skus.${i}.name`, s.name, 'text')}</td><td>${inp(`skus.${i}.annual`, s.annual)}</td><td>${inp(`skus.${i}.cost`, s.cost)}</td><td>${inp(`skus.${i}.order`, s.order)}</td><td>${inp(`skus.${i}.lead`, s.lead)}</td><td>${inp(`skus.${i}.sd`, s.sd)}</td><td>${inp(`skus.${i}.stock`, s.stock)}</td><td><select data-p="skus.${i}.uses" aria-label="Used by">${['', ...DS.products.map(p => p.id)].map(id => `<option value="${esc(id)}" ${(s.uses || [])[0] === id ? 'selected' : ''}>${id ? esc(DS.products.find(p => p.id === id).name) : 'Not linked'}</option>`).join('')}</select></td><td>${rm('skus', i)}</td></tr>`)) + '<button class="btn ghost add" data-add="skus">Add material</button>'
    + '</div>';
}
function renderSetup() {
  DS = clone(D);
  $('co-name').value = DS.company || 'Sahel Foods (sample)'; $('co-mat').value = Math.round(DS.milkSupply[0]); $('co-store').value = DS.storage; $('co-truck').value = DS.truck.cap;
  setupTables();
}
function coLine() { $('co-line').textContent = `${D.company || 'Sahel Foods, a sample dairy producer'}: ${D.lines.length} lines, ${D.products.length} products, ${D.sources.length} sources, ${D.dcs.length} depots, ${D.weeks.length}-week horizon.`; }
$('su-tables').addEventListener('input', e => { const el = e.target, path = el.dataset.p; if (!path) return;
  const ks = path.split('.'); let o = DS; for (let i = 0; i < ks.length - 1; i++) { o = o[ks[i]] ?? (o[ks[i]] = {}); }
  const key = ks[ks.length - 1];
  if (key === 'uses') o.uses = el.value ? [el.value] : []; else if (el.type === 'number') { const v = parseFloat(el.value); el.classList.toggle('bad-in', !(v >= 0)); o[key] = v; } else o[key] = el.value;
  if (el.tagName === 'SELECT' || (el.type === 'text' && /products|dcs/.test(ks[0]))) {} });
$('su-tables').addEventListener('change', e => { if (e.target.type === 'text' && /^(products|dcs)\./.test(e.target.dataset.p || '')) setupTables(); });
$('su-tables').addEventListener('click', e => {
  const add = e.target.closest('[data-add]'), rmb = e.target.closest('[data-rm]'), W = DS.weeks.length;
  if (add) { const k = add.dataset.add;
    if (k === 'products') { const id = uid('p'); DS.products.push({ id, name: 'New product', liters: 1, hold: 0.3, margin: 10, cover: 1, color: PALETTE[DS.products.length % PALETTE.length] }); DS.demand[id] = Array(W).fill(10000); DS.init[id] = 0; }
    if (k === 'lines') DS.lines.push({ id: uid('L'), name: 'New line', hours: 80, ot: 16, cost: 1200, rate: {} });
    if (k === 'sources') { const id = uid('s'); DS.sources.push({ id, name: 'New plant', cap: 50000 }); DS.km[id] = DS.dcs.map(() => 100); }
    if (k === 'dcs') { DS.dcs.push({ id: uid('d'), name: 'New depot', dem: 20000 }); DS.sources.forEach(s => DS.km[s.id].push(100)); }
    if (k === 'skus') DS.skus.push({ id: uid('m'), name: 'New material', annual: 100000, cost: 1, order: 2000, lead: 2, sd: 0.2, stock: 10000, uses: [] });
    setupTables(); }
  if (rmb) { const k = rmb.dataset.rm, i = +rmb.dataset.i;
    if (DS[k].length <= 1) { $('su-msg').textContent = 'Keep at least one in each list.'; return; }
    const [gone] = DS[k].splice(i, 1);
    if (k === 'products') { delete DS.demand[gone.id]; delete DS.init[gone.id]; DS.lines.forEach(l => delete l.rate[gone.id]); DS.skus.forEach(s => s.uses = (s.uses || []).filter(x => x !== gone.id)); }
    if (k === 'sources') delete DS.km[gone.id];
    if (k === 'dcs') DS.sources.forEach(s => DS.km[s.id].splice(i, 1));
    setupTables(); }
});
$('su-apply').addEventListener('click', () => {
  const nums = ['co-mat', 'co-store', 'co-truck'].map(id => parseFloat($(id).value));
  const bad = [...$('su-tables').querySelectorAll('input[type=number]')].filter(el => !(parseFloat(el.value) >= 0));
  bad.forEach(el => el.classList.add('bad-in'));
  if (bad.length || nums.some(v => !(v >= 0)) || !(nums[2] > 0)) { $('su-msg').textContent = 'Some numbers are missing or negative; fix the red boxes.'; return; }
  if (!DS.lines.some(l => DS.products.some(p => l.rate[p.id] > 0))) { $('su-msg').textContent = 'Give at least one line a production rate for a product.'; return; }
  DS.company = $('co-name').value.trim().slice(0, 80) || 'My company';
  DS.milkSupply = DS.weeks.map(() => nums[0]); DS.storage = nums[1]; DS.truck.cap = nums[2];
  DS.lines.forEach(l => Object.keys(l.rate).forEach(id => { if (!(l.rate[id] > 0)) delete l.rate[id]; }));
  D = DS; EDITED = true; save(); renderEditors(); renderSetup(); coLine(); renderSourceOptions();
  $('su-msg').textContent = 'Company setup saved on this device and re-optimized.'; busy(rebase);
});
$('su-blank').addEventListener('click', () => {
  const W = DATA0.weeks.length, pid = uid('p');
  DS = { company: 'My company', weeks: DATA0.weeks.slice(), products: [{ id: pid, name: 'Product 1', liters: 1, hold: 0.3, margin: 10, cover: 1, color: PALETTE[0] }],
    lines: [{ id: uid('L'), name: 'Line 1', hours: 80, ot: 16, cost: 1200, rate: { [pid]: 1000 } }], demand: { [pid]: Array(W).fill(50000) }, init: { [pid]: 0 },
    milkSupply: Array(W).fill(1e6), storage: 100000, sources: [{ id: 's1', name: 'Plant 1', cap: 100000 }], dcs: [{ id: 'd1', name: 'Depot 1', dem: 50000 }], km: { s1: [100] },
    truck: clone(DATA0.truck), skus: [{ id: uid('m'), name: 'Packaging', annual: 2.6e6, cost: 0.5, order: 3000, lead: 2, sd: 0.2, stock: 100000, uses: [pid] }] };
  $('co-name').value = DS.company; $('co-mat').value = DS.milkSupply[0]; $('co-store').value = DS.storage; $('co-truck').value = DS.truck.cap; setupTables();
  $('su-msg').textContent = 'Blank company ready. Fill it in, then press Apply company setup.';
});
// ---------- export / import ----------
function download(name, text, type) {
  const blob = new Blob([text], { type }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
const csvCell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const csv = rows => '\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function poRows(R) { return [['Item', 'On hand', 'Reorder point', 'Safety stock', 'Order quantity', 'Action']].concat(R.inv.map(s => [s.name, Math.round(s.stock), Math.round(s.rop), Math.round(s.ss), Math.round(s.eoq), s.reorder ? 'Order now' : 'OK'])); }
function dispRows(R) { return R.dist.ok ? [['From', 'To', 'Units', 'Trucks', 'Truck fill %', 'Distance km', 'Cost EGP']].concat(R.dist.flows.map(f => [D.sources.find(s => s.id === f.s).name, D.dcs.find(x => x.id === f.k).name, Math.round(f.q), f.y, Math.round(f.fillPct * 100), f.km, Math.round(f.cost)])) : [['No feasible dispatch plan']]; }
$('x-plan').addEventListener('click', () => { const R = CUR, p = R.prod, rows = [[`HNTR AI plan`, SCNAME === 'Baseline' && EDITED ? 'Your data' : SCNAME, stamp()], []];
  if (p.ok) { rows.push(['Production (units)', ...D.weeks, 'Total']);
    D.lines.forEach(l => D.products.forEach(x => { if (!l.rate[x.id]) return; const v = D.weeks.map((w, t) => Math.round(p.plan[t][l.id + x.id] || 0)); rows.push([`${l.name} / ${x.name}`, ...v, v.reduce((a, b) => a + b, 0)]); }));
    rows.push(['Overtime hours', ...D.weeks.map((w, t) => D.lines.reduce((a, l) => a + p.ot[t][l.id], 0).toFixed(1))]);
    rows.push([], ['Closing stock (units)', ...D.weeks]); D.products.forEach(x => rows.push([x.name, ...D.weeks.map((w, t) => Math.round(p.inv[t][x.id]))]));
    rows.push([], ['Unmet demand (units)', ...D.weeks]); D.products.forEach(x => rows.push([x.name, ...D.weeks.map((w, t) => Math.round(p.unmet[t][x.id]))]));
    rows.push([], ['Operating cost EGP', Math.round(p.opCost)], ['Demand served %', (p.fill * 100).toFixed(1)], ['Lost margin EGP', Math.round(p.lostVal)]); }
  rows.push([], ['Weekly dispatch']); dispRows(R).forEach(r => rows.push(r)); rows.push([], ['Purchasing']); poRows(R).forEach(r => rows.push(r));
  download(`hntr-plan-${stamp()}.csv`, csv(rows), 'text/csv;charset=utf-8'); $('x-msg').textContent = 'Plan downloaded. It opens in Excel.'; });
$('x-po').addEventListener('click', () => { download(`hntr-purchase-orders-${stamp()}.csv`, csv(poRows(CUR)), 'text/csv;charset=utf-8'); $('x-msg').textContent = 'Purchase orders downloaded.'; });
$('x-disp').addEventListener('click', () => { download(`hntr-dispatch-${stamp()}.csv`, csv(dispRows(CUR)), 'text/csv;charset=utf-8'); $('x-msg').textContent = 'Dispatch list downloaded.'; });
$('x-co').addEventListener('click', () => { download(`hntr-company-${stamp()}.json`, JSON.stringify(D, null, 1), 'application/json'); $('apply-msg').textContent = 'Company file downloaded. Import it on any device to continue.'; });
function loadCompany(d, msg) { D = d; EDITED = true; save(); renderEditors(); renderSetup(); coLine(); renderSourceOptions(); SC = BASE_SC; SCNAME = 'Baseline'; busy(rebase); if (msg) { $('up-msg').textContent = msg; $('apply-msg').textContent = msg; } }
$('i-co').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; $('up-msg').textContent = 'Reading ' + f.name + '…';
  try { const d = await IO.readFile(f); loadCompany(d, `Loaded ${d.company}: ${d.products.length} products, ${d.lines.length} lines, ${d.sources.length} plants, ${d.dcs.length} depots. Plan re-solved.`); }
  catch (err) { $('up-msg').textContent = 'Could not read that file: ' + err.message + '.'; } e.target.value = ''; });
$('x-xlsx').addEventListener('click', () => { const b = IO.writeXlsx(IO.toSheets(D)), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `hntr-company-${stamp()}.xlsx`; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); $('up-msg').textContent = 'Workbook downloaded. Edit it in Excel, then upload it here.'; });
$('x-csvt').addEventListener('click', () => { download(`hntr-company-${stamp()}.csv`, IO.sheetsToCSV(IO.toSheets(D)), 'text/csv;charset=utf-8'); $('up-msg').textContent = 'CSV downloaded. Keep the #Sheet lines when you edit it.'; });
// ---------- orchestration ----------
function renderAll() {
  renderOverview(CUR); renderProduction(CUR); renderDist(CUR); renderPurch(CUR); renderPresets(); renderCompare(CUR);
  const p = CUR.prod, nm = SCNAME === 'Baseline' ? (EDITED ? 'Your data' : 'Normal plan') : SCNAME; $('scen-back').hidden = SCNAME === 'Baseline'; $('stat').textContent = `${nm} · ${(p.vars || 0) + (CUR.dist.vars || 0)} decision variables · solved in ${CUR.ms.toFixed(0)} ms`;
}
function apply(sc, name) { SC = sc; SCNAME = name; CUR = sc === BASE_SC ? BASE : runAll(sc); renderAll(); }
function rebase() { BASE = runAll(BASE_SC); apply(SC, SCNAME); }
$('resolve').addEventListener('click', () => busy(rebase));
$('scen-back').addEventListener('click', () => busy(() => apply(BASE_SC, 'Baseline')));
function showPane(t) { const b = document.querySelector(`.tabs [data-t="${t}"]`); if (b) { b.click(); return; }
  document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', 'false')); document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + t)); window.scrollTo({ top: 0 }); }
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); showPane(g.dataset.go); } });
// screen-reader labels for every table input: "<row name>, <column header>"
function labelTables(root) { root.querySelectorAll('table').forEach(tb => { const hs = [...tb.querySelectorAll('thead th, tr:first-child th')].map(th => th.textContent.trim());
  tb.querySelectorAll('tbody tr, tr').forEach(tr => { const cells = [...tr.children], first = cells[0], rn = first ? (first.querySelector('input')?.value || first.textContent).trim() : '';
    cells.forEach((td, i) => td.querySelectorAll('input,select').forEach(el => { if (!el.getAttribute('aria-label') || el.dataset.auto) { el.setAttribute('aria-label', i === 0 ? (hs[0] || 'Name') : `${rn}, ${hs[i] || ''}`.trim()); el.dataset.auto = '1'; } })); }); }); }
new MutationObserver(() => { clearTimeout(window.__lt); window.__lt = setTimeout(() => labelTables(document.getElementById('p-da')), 50); }).observe(document.getElementById('p-da'), { childList: true, subtree: true });
try { if (localStorage.getItem('hntr-intro-off')) $('intro').hidden = true; } catch (e) {}
$('intro-x').addEventListener('click', () => { $('intro').hidden = true; try { localStorage.setItem('hntr-intro-off', '1'); } catch (e) {} });
document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
  document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + b.dataset.t)); if (b.dataset.t === 'di') drawNet(); window.scrollTo({ top: 0 }); });
hero('none'); renderEditors(); renderSetup(); coLine(); rebase(); if (EDITED) $('apply-msg').textContent = 'Showing your saved data from this device.';
}

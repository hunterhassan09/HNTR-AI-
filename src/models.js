const DATA0 = {
  weeks: ['W1','W2','W3','W4','W5','W6'],
  products: [
    { id:'milk', name:'Fresh milk 1L', liters:1.02, hold:0.40, margin:9,  cover:0.3, color:'#00463c' },
    { id:'yog',  name:'Yogurt 4-pack', liters:0.50, hold:0.30, margin:14, cover:0.6, color:'#3f8f6f' },
    { id:'lab',  name:'Labneh 500g',   liters:1.60, hold:0.80, margin:22, cover:1.0, color:'#9cc97a' },
    { id:'flav', name:'Flavoured milk 200ml', liters:0.18, hold:0.15, margin:6, cover:1.5, color:'#c9a86a' }
  ],
  lines: [
    { id:'A', name:'Line A · bottling', hours:80, ot:24, cost:1800, rate:{milk:2400, flav:3000} },
    { id:'B', name:'Line B · cups',     hours:80, ot:24, cost:1500, rate:{yog:1800, lab:900} },
    { id:'C', name:'Line C · flexible', hours:80, ot:24, cost:1300, rate:{milk:1500, yog:1100, lab:700, flav:1800} }
  ],
  demand: { milk:[148e3,150e3,152e3,165e3,172e3,170e3], yog:[88e3,90e3,92e3,104e3,112e3,110e3],
            lab:[29e3,30e3,30e3,36e3,40e3,39e3], flav:[118e3,120e3,122e3,126e3,130e3,128e3] },
  init: { milk:8e3, yog:10e3, lab:4e3, flav:20e3 },
  milkSupply: [292e3,292e3,292e3,300e3,300e3,300e3],
  storage: 120e3,
  sources: [ { id:'p1', name:'10th of Ramadan plant', cap:260e3 }, { id:'p2', name:'Borg El Arab plant', cap:140e3 }, { id:'p3', name:'Sadat hub', cap:90e3 } ],
  dcs: [ { id:'cai', name:'Cairo East', dem:120e3 }, { id:'giz', name:'Giza', dem:80e3 }, { id:'alx', name:'Alexandria', dem:70e3 },
         { id:'man', name:'Mansoura', dem:55e3 }, { id:'tan', name:'Tanta', dem:40e3 }, { id:'asy', name:'Assiut', dem:45e3 } ],
  km: { p1:[55,85,230,120,120,400], p2:[230,200,45,200,140,560], p3:[110,85,140,150,70,420] },
  truck: { cap:9000, fixed:1500, perKm:28, handling:0.12 },
  skus: [
    { uses:['milk'], id:'PET-1L', name:'PET bottle 1L', annual:8.2e6, cost:1.35, order:4200, lead:2, sd:0.18, stock:310e3 },
    { uses:['yog'], id:'CUP-125', name:'Yogurt cup 125g', annual:19e6, cost:0.42, order:3500, lead:3, sd:0.22, stock:1.6e6 },
    { uses:['yog','lab'], id:'LID-FOIL', name:'Foil lid', annual:21e6, cost:0.11, order:2800, lead:4, sd:0.20, stock:2.6e6 },
    { uses:['lab'], id:'TUB-500', name:'Labneh tub 500g', annual:1.7e6, cost:1.10, order:3000, lead:3, sd:0.25, stock:110e3 },
    { uses:['flav'], id:'CTN-200', name:'Carton 200ml', annual:6.4e6, cost:0.65, order:5000, lead:5, sd:0.15, stock:900e3 },
    { uses:['yog'], id:'CULT-Y', name:'Yogurt culture (kg)', annual:2600, cost:950, order:6000, lead:6, sd:0.30, stock:520 },
    { uses:['flav'], id:'SUG', name:'Sugar (t)', annual:420, cost:38000, order:8000, lead:1, sd:0.25, stock:9 }
  ]
};
function clone(o){return JSON.parse(JSON.stringify(o));}
// ---------- production planning LP ----------
function solveProduction(D, sc) {
  const V = HNTR.Vars(), c = [], rows = [], P = D.products, L = D.lines, T = D.weeks.length;
  const dem = (p,t) => D.demand[p.id][t] * (sc.demandMult?.[t] ?? 1) * (sc.prodMult?.[p.id] ?? 1) * (sc.prodWeekMult?.[p.id]?.[t] ?? 1);
  const avail = (l,t) => sc.avail?.[l.id]?.[t] ?? 1;
  const set = (k, cost) => { const j = V.add(k); c[j] = cost; return j; };
  P.forEach(p => L.forEach(l => { if (l.rate[p.id]) for (let t=0;t<T;t++) set(`x|${p.id}|${l.id}|${t}`, l.cost / l.rate[p.id]); }));
  L.forEach(l => { for (let t=0;t<T;t++) set(`o|${l.id}|${t}`, l.cost * 0.5); }); // OT premium on top of hourly cost already in x
  P.forEach(p => { for (let t=0;t<T;t++) { set(`i|${p.id}|${t}`, p.hold); set(`u|${p.id}|${t}`, p.margin); } });
  const X = V.idx;
  L.forEach(l => { for (let t=0;t<T;t++) {
    const a = {}; P.forEach(p => { const k=`x|${p.id}|${l.id}|${t}`; if (k in X) a[X[k]] = 1 / l.rate[p.id]; });
    a[X[`o|${l.id}|${t}`]] = -1; rows.push({ a, op:'<=', b: l.hours * avail(l,t), tag:`cap|${l.id}|${t}` });
    a; rows.push({ a:{ [X[`o|${l.id}|${t}`]]:1 }, op:'<=', b: l.ot * avail(l,t) });
    // OT hours only paid at premium; regular capacity: sum x/rate - o <= hours
  }});
  P.forEach(p => { for (let t=0;t<T;t++) {
    const a = {}; L.forEach(l => { const k=`x|${p.id}|${l.id}|${t}`; if (k in X) a[X[k]] = 1; });
    a[X[`u|${p.id}|${t}`]] = 1; a[X[`i|${p.id}|${t}`]] = -1; if (t>0) a[X[`i|${p.id}|${t-1}`]] = 1;
    rows.push({ a, op:'=', b: dem(p,t) - (t===0 ? D.init[p.id] : 0) });
    const nxt = t+1<T ? dem(p,t+1) : dem(p,t);
    rows.push({ a:{ [X[`i|${p.id}|${t}`]]:1 }, op:'<=', b: p.cover * nxt });
    rows.push({ a:{ [X[`u|${p.id}|${t}`]]:1 }, op:'<=', b: dem(p,t) });
  }});
  for (let t=0;t<T;t++) {
    const a = {}; P.forEach(p => L.forEach(l => { const k=`x|${p.id}|${l.id}|${t}`; if (k in X) a[X[k]] = p.liters; }));
    rows.push({ a, op:'<=', b: D.milkSupply[t] * (sc.milkMult ?? 1), tag:`milk|${t}` });
    const s = {}; P.forEach(p => s[X[`i|${p.id}|${t}`]] = 1); rows.push({ a:s, op:'<=', b: D.storage });
  }
  const r = HNTR.solve({ n:V.n, c, rows });
  if (r.status !== 'optimal') return { ok:false, status:r.status };
  const g = k => r.x[X[k]] ?? 0;
  const out = { ok:true, ms:r.ms, iters:r.iters, vars:V.n, cons:rows.length, cost:r.z, plan:[], ot:[], inv:[], unmet:[], hours:[], dem:[] };
  let totalDem=0, totalUnmet=0, prodCost=0, otCost=0, holdCost=0, lostVal=0, otH=0;
  for (let t=0;t<T;t++) {
    out.plan[t] = {}; out.ot[t] = {}; out.inv[t] = {}; out.unmet[t] = {}; out.hours[t] = {}; out.dem[t] = {};
    L.forEach(l => { out.ot[t][l.id] = g(`o|${l.id}|${t}`); otH += out.ot[t][l.id]; otCost += out.ot[t][l.id]*l.cost*0.5; out.hours[t][l.id] = {};
      P.forEach(p => { const v = g(`x|${p.id}|${l.id}|${t}`); out.plan[t][l.id+p.id] = v; out.hours[t][l.id][p.id] = l.rate[p.id] ? v / l.rate[p.id] : 0; if (l.rate[p.id]) prodCost += v*l.cost/l.rate[p.id]; }); });
    P.forEach(p => { out.inv[t][p.id] = g(`i|${p.id}|${t}`); out.unmet[t][p.id] = g(`u|${p.id}|${t}`); out.dem[t][p.id] = dem(p,t);
      totalDem += dem(p,t); totalUnmet += out.unmet[t][p.id]; holdCost += out.inv[t][p.id]*p.hold; lostVal += out.unmet[t][p.id]*p.margin; });
  }
  Object.assign(out, { fill: 1 - totalUnmet/totalDem, totalDem, totalUnmet, prodCost, otCost, holdCost, lostVal, otH,
    opCost: prodCost + otCost + holdCost });
  out.util = L.map(l => D.weeks.map((w,t) => { const used = Object.values(out.hours[t][l.id]).reduce((a,b)=>a+b,0); const cap = l.hours*avail(l,t); return { used, cap, avail: avail(l,t), pct: cap ? used/(cap + (l.ot*avail(l,t))) : 0, reg: cap ? Math.min(1, used/cap) : 0 }; }));
  out.milkUse = D.weeks.map((w,t) => P.reduce((s,p)=>s + L.reduce((a,l)=>a + (out.plan[t][l.id+p.id]||0),0)*p.liters, 0));
  return out;
}
// ---------- distribution MIP ----------
function solveDistribution(D, sc) {
  const V = HNTR.Vars(), c = [], rows = [], ints = [], S = D.sources, K = D.dcs, tr = D.truck;
  const perKm = tr.perKm * (sc.fuelMult ?? 1);
  S.forEach(s => K.forEach((k,j) => { const a = V.add(`x|${s.id}|${k.id}`); c[a] = tr.handling;
    const b = V.add(`y|${s.id}|${k.id}`); c[b] = tr.fixed + D.km[s.id][j]*2*perKm; ints.push(b); }));
  K.forEach(k => { const u = V.add(`u|${k.id}`); c[u] = 40; });
  const X = V.idx;
  S.forEach(s => { const a = {}; K.forEach(k => a[X[`x|${s.id}|${k.id}`]] = 1); rows.push({ a, op:'<=', b: s.cap * (sc.srcAvail?.[s.id] ?? 1) }); });
  K.forEach(k => { const a = { [X[`u|${k.id}`]]: 1 }; S.forEach(s => a[X[`x|${s.id}|${k.id}`]] = 1); rows.push({ a, op:'>=', b: k.dem * (sc.dcMult ?? 1) }); });
  S.forEach(s => K.forEach(k => rows.push({ a:{ [X[`x|${s.id}|${k.id}`]]:1, [X[`y|${s.id}|${k.id}`]]: -tr.cap }, op:'<=', b:0 })));
  const r = HNTR.solve({ n:V.n, c, rows, int:ints }, { maxNodes: (sc.__nodes || 600), roundUp: true });
  if (r.status !== 'optimal') return { ok:false, status:r.status };
  const flows = []; let trucks = 0, km = 0;
  S.forEach(s => K.forEach((k,j) => { const q = r.x[X[`x|${s.id}|${k.id}`]], y = Math.round(r.x[X[`y|${s.id}|${k.id}`]]);
    if (q > 0.5 || y > 0) { flows.push({ s:s.id, k:k.id, q, y, km:D.km[s.id][j], cost: y*(tr.fixed + D.km[s.id][j]*2*perKm) + q*tr.handling, fillPct: y ? q/(y*tr.cap) : 0 }); trucks += y; km += y*D.km[s.id][j]*2; } }));
  const short = K.map(k => ({ k:k.id, u:r.x[X[`u|${k.id}`]] })).filter(o => o.u > 0.5);
  const shortU = short.reduce((a,o)=>a+o.u,0);
  return { ok:true, cost:r.z - 40*shortU, shortU, short, flows, trucks, km, ms:r.ms, nodes:r.nodes, gap:r.gap||0, vars:V.n, cons:rows.length };
}
// ---------- inventory policy (EOQ + safety stock) ----------
function invNorm(p){ // Acklam approximation
  const a=[-39.6968302866538,220.946098424521,-275.928510446969,138.357751867269,-30.6647980661472,2.50662827745924],
  b=[-54.4760987982241,161.585836858041,-155.698979859887,66.8013118877197,-13.2806815528857],
  c=[-0.00778489400243029,-0.322396458041136,-2.40075827716184,-2.54973253934361,4.37466414146497,2.93816398269878],
  d=[0.00778469570904146,0.32246712907004,2.445134137143,3.75440866190742];
  const q=Math.sqrt(-2*Math.log(p<.5?p:1-p));
  if (p<0.02425) return (((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5])/((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);
  if (p>1-0.02425) return -(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5])/((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);
  const r=(p-.5)**2, s=p-.5; return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*s/(((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
}
function solveInventory(D, sc) {
  const z = invNorm(sc.service ?? 0.97), h = sc.holdRate ?? 0.22, lm = sc.leadMult ?? 1;
  return D.skus.map(s => { const dm = (sc.skuDemandMult ?? 1) * (sc.skuMult?.[s.id] ?? 1), A = s.annual*dm, wk = A/52, L = s.lead*lm;
    const eoq = Math.sqrt(2*A*s.order/(h*s.cost)), ss = z*s.sd*wk*Math.sqrt(L), rop = wk*L + ss;
    const cost = A/eoq*s.order + (eoq/2+ss)*h*s.cost;
    return { ...s, eoq, ss, rop, cost, avgVal:(eoq/2+ss)*s.cost, reorder: s.stock <= rop, weeksCover: s.stock/wk }; });
}
if (typeof module!=='undefined') module.exports={DATA0,solveProduction,solveDistribution,solveInventory,clone};

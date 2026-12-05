// ===== HNTR solver: two-phase simplex + branch & bound =====
const HNTR = (() => {
  const EPS = 1e-9;
  // model: {n, c:[n], rows:[{a:{idx:coef}, op:'<='|'>='|'=', b}], ub?:[n] (Infinity ok), int?:[idx]}
  function simplex(n, c, rows) {
    // normalise rhs >= 0
    const R = rows.map(r => { const a = Object.assign({}, r.a); let op = r.op, b = r.b;
      if (b < 0) { for (const k in a) a[k] = -a[k]; b = -b; op = op === '<=' ? '>=' : op === '>=' ? '<=' : '='; }
      return { a, op, b }; });
    const m = R.length;
    let ns = 0, na = 0;
    R.forEach(r => { if (r.op !== '=') ns++; if (r.op !== '<=') na++; });
    const N = n + ns + na, W = N + 1;
    const T = new Float64Array((m + 1) * W);
    const basis = new Int32Array(m);
    let si = n, ai = n + ns;
    const art = [];
    R.forEach((r, i) => {
      const row = i * W;
      for (const k in r.a) T[row + +k] = r.a[k];
      T[row + N] = r.b;
      if (r.op === '<=') { T[row + si] = 1; basis[i] = si++; }
      else if (r.op === '>=') { T[row + si++] = -1; T[row + ai] = 1; art.push(ai); basis[i] = ai++; }
      else { T[row + ai] = 1; art.push(ai); basis[i] = ai++; }
    });
    const obj = m * W;
    const isArt = new Uint8Array(N); art.forEach(j => isArt[j] = 1);
    let iters = 0;
    function pivot(pr, pc) {
      const prow = pr * W, pv = T[prow + pc];
      for (let j = 0; j < W; j++) T[prow + j] /= pv;
      for (let i = 0; i <= m; i++) { if (i === pr) continue; const r = i * W, f = T[r + pc];
        if (Math.abs(f) > EPS) for (let j = 0; j < W; j++) T[r + j] -= f * T[prow + j]; }
      basis[pr] = pc;
    }
    function run(allowed) {
      for (;;) {
        if (++iters > 50000) return 'iter';
        // Dantzig with Bland fallback after many iters
        let pc = -1, best = -1e-9;
        const bland = iters > 5000;
        for (let j = 0; j < N; j++) { if (!allowed(j)) continue; const v = T[obj + j];
          if (v < best) { if (bland) { pc = j; break; } best = v; pc = j; } }
        if (pc < 0) return 'opt';
        let pr = -1, ratio = Infinity;
        for (let i = 0; i < m; i++) { const a = T[i * W + pc]; if (a > 1e-9) { const q = T[i * W + N] / a;
          if (q < ratio - 1e-12 || (Math.abs(q - ratio) <= 1e-12 && basis[i] < basis[pr])) { ratio = q; pr = i; } } }
        if (pr < 0) return 'unbounded';
        pivot(pr, pc);
      }
    }
    // phase 1
    if (art.length) {
      for (let j = 0; j < W; j++) T[obj + j] = 0;
      art.forEach(j => T[obj + j] = 1);
      for (let i = 0; i < m; i++) if (isArt[basis[i]]) for (let j = 0; j < W; j++) T[obj + j] -= T[i * W + j];
      const s = run(() => true);
      if (s === 'iter') return { status: 'iter' };
      if (-T[obj + N] > 1e-6 * Math.max(1, ...R.map(r => r.b))) return { status: 'infeasible' };
      // drive artificials out of basis
      for (let i = 0; i < m; i++) if (isArt[basis[i]]) {
        let pc = -1; for (let j = 0; j < n + ns; j++) if (Math.abs(T[i * W + j]) > 1e-9) { pc = j; break; }
        if (pc >= 0) pivot(i, pc);
      }
    }
    // phase 2
    for (let j = 0; j < W; j++) T[obj + j] = 0;
    for (let j = 0; j < n; j++) T[obj + j] = c[j] || 0;
    for (let i = 0; i < m; i++) { const f = T[obj + basis[i]]; if (Math.abs(f) > EPS) for (let j = 0; j < W; j++) T[obj + j] -= f * T[i * W + j]; }
    const s = run(j => !isArt[j]);
    if (s !== 'opt') return { status: s };
    const x = new Float64Array(n);
    for (let i = 0; i < m; i++) if (basis[i] < n) x[basis[i]] = T[i * W + N];
    let z = 0; for (let j = 0; j < n; j++) z += (c[j] || 0) * x[j];
    // duals (shadow prices) for original rows: from slack/artificial reduced costs
    return { status: 'optimal', x: Array.from(x), z, iters };
  }
  function solve(model, opts = {}) {
    const t0 = performance.now();
    const { n, c } = model;
    const base = model.rows.slice();
    if (model.ub) model.ub.forEach((u, j) => { if (isFinite(u)) base.push({ a: { [j]: 1 }, op: '<=', b: u }); });
    const ints = model.int || [];
    if (!ints.length) { const r = simplex(n, c, base); r.ms = performance.now() - t0; r.nodes = 1; return r; }
    let best = null, nodes = 0; const maxNodes = opts.maxNodes || 3000;
    const open = [{ extra: [], bound: -Infinity }];
    let rootBound = null;
    const tryInc = (x) => { // rounding-up heuristic for incumbent
      if (!opts.roundUp) return;
      const fix = ints.map(j => ({ a: { [j]: 1 }, op: '=', b: Math.ceil(x[j] - 1e-6) }));
      const r = simplex(n, c, base.concat(fix));
      if (r.status === 'optimal' && (!best || r.z < best.z - 1e-6)) best = r;
    };
    while (open.length && nodes < maxNodes) {
      // best-first
      let bi = 0; for (let i = 1; i < open.length; i++) if (open[i].bound < open[bi].bound) bi = i;
      const node = open.splice(bi, 1)[0];
      if (best && node.bound >= best.z - 1e-6) continue;
      nodes++;
      const r = simplex(n, c, base.concat(node.extra));
      if (r.status !== 'optimal') continue;
      if (rootBound === null) { rootBound = r.z; tryInc(r.x); }
      if (best && r.z >= best.z - 1e-6) continue;
      let bj = -1, bf = 0;
      for (const j of ints) { const f = r.x[j] - Math.floor(r.x[j]); const d = Math.min(f, 1 - f); if (d > 1e-6 && d > bf) { bf = d; bj = j; } }
      if (bj < 0) { best = r; continue; }
      if (nodes % 25 === 0) tryInc(r.x);
      const v = r.x[bj];
      open.push({ extra: [...node.extra, { a: { [bj]: 1 }, op: '<=', b: Math.floor(v) }], bound: r.z });
      open.push({ extra: [...node.extra, { a: { [bj]: 1 }, op: '>=', b: Math.ceil(v) }], bound: r.z });
    }
    const lb = open.length ? Math.min(...open.map(o => o.bound)) : (best ? best.z : rootBound);
    if (!best) return { status: 'infeasible', ms: performance.now() - t0, nodes };
    best.nodes = nodes; best.ms = performance.now() - t0; best.bound = rootBound;
    best.x = best.x.map((v, j) => ints.includes(j) ? Math.round(v) : v);
    best.gap = Math.max(0, (best.z - lb) / Math.max(1, Math.abs(best.z)));
    return best;
  }
  // variable index helper
  function Vars() { const names = []; const idx = {}; return { add(k) { idx[k] = names.length; names.push(k); return idx[k]; }, idx, names, get n() { return names.length; } }; }
  return { simplex, solve, Vars };
})();
if (typeof module !== 'undefined') module.exports = HNTR;

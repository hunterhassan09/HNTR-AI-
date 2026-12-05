// ---------- company file I/O: validation, Excel (.xlsx) read/write without libraries, CSV ----------
const IO = (() => {
  const num = (v, lo = 0, hi = 1e12, def = 0) => { const x = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[,\s٬]/g, '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))); return isFinite(x) ? Math.min(hi, Math.max(lo, x)) : def; };
  const str = (v, n = 80) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n);
  const COLORS = ['#0b5d4b', '#3f8f6f', '#9cc97a', '#c9a86a', '#2f6f8f', '#b5654a', '#7a6fb0', '#5b8c2a', '#a0526b', '#4a7f9e'];
  const idOk = s => /^[A-Za-z0-9_-]{1,24}$/.test(s);

  // Normalises any company object (saved, imported, cloud) into a safe, complete structure. Throws on unusable input.
  function normCo(d) {
    if (!d || typeof d !== 'object') throw new Error('not a company file');
    const weeks = Array.isArray(d.weeks) && d.weeks.length >= 1 && d.weeks.length <= 26 ? d.weeks.map((w, i) => str(w, 12) || 'W' + (i + 1)) : ['W1', 'W2', 'W3', 'W4', 'W5', 'W6'];
    const W = weeks.length, used = new Set(), mkId = (raw, p) => { let id = idOk(String(raw || '')) ? String(raw) : p + (used.size + 1); while (used.has(id)) id += 'x'; used.add(id); return id; };
    const products = (Array.isArray(d.products) ? d.products : []).slice(0, 60).map((p, i) => ({ id: mkId(p.id, 'p'), name: str(p.name) || 'Product ' + (i + 1), liters: num(p.liters, 0, 1e6, 1), hold: num(p.hold, 0, 1e6, 0.3), margin: num(p.margin, 0, 1e7, 10), cover: num(p.cover, 0, 52, 1), color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : COLORS[i % COLORS.length] }));
    if (!products.length) throw new Error('no products');
    const pid = new Set(products.map(p => p.id));
    const lines = (Array.isArray(d.lines) ? d.lines : []).slice(0, 40).map((l, i) => { const rate = {}; Object.entries(l.rate || {}).forEach(([k, v]) => { if (pid.has(k) && num(v) > 0) rate[k] = num(v); });
      return { id: mkId(l.id, 'L'), name: str(l.name) || 'Line ' + (i + 1), hours: num(l.hours, 0, 168, 80), ot: num(l.ot, 0, 168, 16), cost: num(l.cost, 0, 1e7, 1200), rate }; });
    if (!lines.length) throw new Error('no production lines');
    if (!lines.some(l => Object.keys(l.rate).length)) throw new Error('no line has a production rate');
    const arr = (a, def) => Array.from({ length: W }, (_, t) => num(Array.isArray(a) ? a[t] : a, 0, 1e9, def));
    const demand = {}, init = {}; products.forEach(p => { demand[p.id] = arr(d.demand?.[p.id], 0); init[p.id] = num(d.init?.[p.id], 0, 1e9, 0); });
    const sources = (Array.isArray(d.sources) ? d.sources : []).slice(0, 30).map((s, i) => ({ id: mkId(s.id, 's'), name: str(s.name) || 'Plant ' + (i + 1), cap: num(s.cap, 0, 1e9, 50000) }));
    const dcs = (Array.isArray(d.dcs) ? d.dcs : []).slice(0, 80).map((k, i) => ({ id: mkId(k.id, 'd'), name: str(k.name) || 'Depot ' + (i + 1), dem: num(k.dem, 0, 1e9, 10000) }));
    if (!sources.length) sources.push({ id: mkId('s1', 's'), name: 'Plant 1', cap: 100000 });
    if (!dcs.length) dcs.push({ id: mkId('d1', 'd'), name: 'Depot 1', dem: 50000 });
    const km = {}; sources.forEach(s => { km[s.id] = dcs.map((k, j) => num(d.km?.[s.id]?.[j], 0, 1e5, 100)); });
    const t = d.truck || {}, truck = { cap: num(t.cap, 1, 1e8, 9000), fixed: num(t.fixed, 0, 1e8, 1500), perKm: num(t.perKm, 0, 1e6, 28), handling: num(t.handling, 0, 1e4, 0.12) };
    const skus = (Array.isArray(d.skus) ? d.skus : []).slice(0, 200).map((s, i) => ({ id: mkId(s.id, 'm'), name: str(s.name) || 'Material ' + (i + 1), annual: num(s.annual, 0, 1e12, 0), cost: num(s.cost, 0, 1e9, 1), order: num(s.order, 0, 1e9, 1000), lead: num(s.lead, 0, 52, 2), sd: num(s.sd, 0, 1, 0.2), stock: num(s.stock, 0, 1e12, 0), uses: (Array.isArray(s.uses) ? s.uses : []).filter(x => pid.has(x)).slice(0, 10) }));
    return { company: str(d.company) || 'My company', weeks, products, lines, demand, init, milkSupply: arr(d.milkSupply, 1e6), storage: num(d.storage, 0, 1e12, 100000), sources, dcs, km, truck, skus };
  }

  // ---- workbook <-> company ----
  const SHEETS = ['Company', 'Products', 'Demand', 'Lines', 'Plants', 'Depots', 'Materials'];
  function toSheets(D) {
    const W = D.weeks;
    return {
      Company: [['Setting', 'Value'], ['Company name', D.company || ''], ['Raw material per week', D.milkSupply[0]], ['Finished-goods storage (units)', D.storage], ['Truck capacity (units)', D.truck.cap], ['Truck fixed cost per trip', D.truck.fixed], ['Truck cost per km', D.truck.perKm], ['Handling cost per unit', D.truck.handling]],
      Products: [['Product', 'Raw material per unit', 'Holding cost per unit-week', 'Margin per unit', 'Max stock (weeks of next demand)', 'Opening stock']].concat(D.products.map(p => [p.name, p.liters, p.hold, p.margin, p.cover, D.init[p.id] || 0])),
      Demand: [['Product', ...W]].concat(D.products.map(p => [p.name, ...D.demand[p.id].map(Math.round)])),
      Lines: [['Line', 'Hours per week', 'Max overtime per week', 'Cost per hour', ...D.products.map(p => p.name + ' per hour')]].concat(D.lines.map(l => [l.name, l.hours, l.ot, l.cost, ...D.products.map(p => l.rate[p.id] || 0)])),
      Plants: [['Plant or warehouse', 'Weekly capacity (units)', ...D.dcs.map(k => 'km to ' + k.name)]].concat(D.sources.map(s => [s.name, s.cap, ...D.km[s.id]])),
      Depots: [['Depot or customer', 'Weekly demand (units)']].concat(D.dcs.map(k => [k.name, k.dem])),
      Materials: [['Material', 'Yearly use', 'Unit cost', 'Cost per order', 'Lead time (weeks)', 'Demand variability (0 to 1)', 'On hand', 'Used by product']].concat(D.skus.map(s => [s.name, s.annual, s.cost, s.order, s.lead, s.sd, s.stock, (s.uses || []).map(id => (D.products.find(p => p.id === id) || {}).name || '').join('; ')]))
    };
  }
  const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();
  function fromSheets(sh) {
    const get = n => { const k = Object.keys(sh).find(x => norm(x) === norm(n)); return k ? sh[k].filter(r => r.some(c => String(c ?? '').trim() !== '')) : null; };
    const P = get('Products'), Dm = get('Demand'), L = get('Lines');
    if (!P || P.length < 2) throw new Error('the Products sheet is missing or empty');
    if (!L || L.length < 2) throw new Error('the Lines sheet is missing or empty');
    const d = { products: [], lines: [], demand: {}, init: {}, sources: [], dcs: [], km: {}, skus: [] }, byName = {};
    P.slice(1).forEach((r, i) => { const id = 'p' + (i + 1); byName[norm(r[0])] = id; d.products.push({ id, name: r[0], liters: r[1], hold: r[2], margin: r[3], cover: r[4] }); d.init[id] = r[5]; });
    if (Dm && Dm.length > 1) { d.weeks = Dm[0].slice(1).filter(x => String(x ?? '').trim() !== '').map(String); Dm.slice(1).forEach(r => { const id = byName[norm(r[0])]; if (id) d.demand[id] = r.slice(1, 1 + d.weeks.length); }); }
    const lh = L[0].slice(4).map(h => byName[norm(String(h).replace(/per hour$/i, ''))]);
    L.slice(1).forEach((r, i) => { const rate = {}; lh.forEach((id, j) => { if (id) rate[id] = r[4 + j]; }); d.lines.push({ id: 'L' + (i + 1), name: r[0], hours: r[1], ot: r[2], cost: r[3], rate }); });
    const C = get('Company'); if (C) { const v = k => (C.find(r => norm(r[0]).startsWith(norm(k))) || [])[1];
      d.company = v('Company name'); const m = v('Raw material'); if (m != null) d.milkSupply = m; d.storage = v('Finished'); d.truck = { cap: v('Truck capacity'), fixed: v('Truck fixed'), perKm: v('Truck cost per km'), handling: v('Handling') }; }
    const Dp = get('Depots'); if (Dp) Dp.slice(1).forEach((r, i) => d.dcs.push({ id: 'd' + (i + 1), name: r[0], dem: r[1] }));
    const Pl = get('Plants'); if (Pl) { const kh = Pl[0].slice(2).map(h => norm(String(h).replace(/^km to /i, '')));
      Pl.slice(1).forEach((r, i) => { const id = 's' + (i + 1); d.sources.push({ id, name: r[0], cap: r[1] }); d.km[id] = d.dcs.map(k => { const j = kh.indexOf(norm(k.name)); return j >= 0 ? r[2 + j] : 100; }); }); }
    const M = get('Materials'); if (M) M.slice(1).forEach((r, i) => d.skus.push({ id: 'm' + (i + 1), name: r[0], annual: r[1], cost: r[2], order: r[3], lead: r[4], sd: r[5], stock: r[6], uses: String(r[7] ?? '').split(/[;,،]/).map(x => byName[norm(x)]).filter(Boolean) }));
    return normCo(d);
  }

  // ---- CSV: one file, sections separated by a line "#Sheet name" (what Download template (CSV) writes) ----
  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false; text = text.replace(/^﻿/, '');
    const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : (text.includes('\t') && !text.includes(',') ? '\t' : ',');
    for (let i = 0; i < text.length; i++) { const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true; else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += c; }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  function csvToSheets(text) {
    const rows = parseCSV(text), sh = {}; let cur = null;
    rows.forEach(r => { const m = String(r[0] || '').match(/^#\s*(.+)/); if (m) { cur = m[1].trim(); sh[cur] = []; } else if (cur) sh[cur].push(r); });
    if (!Object.keys(sh).length) throw new Error('no "#Products" style sections found; use the template');
    return sh;
  }
  function sheetsToCSV(sh) { const cell = v => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return '﻿' + Object.entries(sh).map(([n, rows]) => ['#' + n, ...rows.map(r => r.map(cell).join(','))].join('\r\n')).join('\r\n\r\n'); }

  // ---- minimal ZIP + XLSX ----
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) { // stored (no compression); files: [{name, data:Uint8Array}]
    const te = new TextEncoder(), parts = [], cen = []; let off = 0;
    files.forEach(f => { const nm = te.encode(f.name), c = crc32(f.data), h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, c, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, nm.length, true);
      parts.push(new Uint8Array(h.buffer), nm, f.data);
      const e = new DataView(new ArrayBuffer(46)); e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint32(16, c, true); e.setUint32(20, f.data.length, true); e.setUint32(24, f.data.length, true); e.setUint16(28, nm.length, true); e.setUint32(42, off, true);
      cen.push(new Uint8Array(e.buffer), nm); off += 30 + nm.length + f.data.length; });
    const cs = cen.reduce((s, x) => s + x.length, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cs, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...cen, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  async function unzip(buf) {
    const u = new Uint8Array(buf), dv = new DataView(buf), out = {}; let e = u.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('not an Excel file');
    let p = dv.getUint32(e + 16, true); const n = dv.getUint16(e + 10, true);
    for (let i = 0; i < n; i++) { const method = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      if (!/^xl\/(workbook\.xml|sharedStrings\.xml|worksheets\/sheet\d+\.xml|_rels\/workbook\.xml\.rels)$/.test(name)) continue;
      const ds = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true), raw = u.subarray(ds, ds + csz);
      if (csz > 30e6) throw new Error('file too large');
      out[name] = method === 0 ? new TextDecoder().decode(raw) : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); }
    return out;
  }
  const xesc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colName = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
  function writeXlsx(sh) {
    const te = new TextEncoder(), names = Object.keys(sh), f = [];
    const sheetXml = rows => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="32" customWidth="1"/><col min="2" max="40" width="16" customWidth="1"/></cols><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => { const ref = colName(j) + (i + 1), st = i === 0 ? ' s="1"' : ''; return typeof v === 'number' && isFinite(v) ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${xesc(v ?? '')}</t></is></c>`; }).join('')}</row>`).join('')}</sheetData></worksheet>`;
    f.push({ name: '[Content_Types].xml', x: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((n, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` });
    f.push({ name: '_rels/.rels', x: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` });
    f.push({ name: 'xl/workbook.xml', x: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xesc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` });
    f.push({ name: 'xl/_rels/workbook.xml.rels', x: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((n, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` });
    f.push({ name: 'xl/styles.xml', x: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>` });
    names.forEach((n, i) => f.push({ name: `xl/worksheets/sheet${i + 1}.xml`, x: sheetXml(sh[n]) }));
    return zip(f.map(x => ({ name: x.name, data: te.encode(x.x) })));
  }
  async function readXlsx(buf) {
    const z = await unzip(buf), P = s => new DOMParser().parseFromString(s, 'application/xml');
    if (!z['xl/workbook.xml']) throw new Error('not an Excel workbook');
    const ss = z['xl/sharedStrings.xml'] ? [...P(z['xl/sharedStrings.xml']).getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent).join('')) : [];
    const rels = {}; if (z['xl/_rels/workbook.xml.rels']) [...P(z['xl/_rels/workbook.xml.rels']).getElementsByTagName('Relationship')].forEach(r => rels[r.getAttribute('Id')] = r.getAttribute('Target').replace(/^\/?(xl\/)?/, 'xl/'));
    const out = {};
    [...P(z['xl/workbook.xml']).getElementsByTagName('sheet')].forEach((s, i) => {
      const rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'), path = rels[rid] || `xl/worksheets/sheet${i + 1}.xml`;
      if (!z[path]) return; const rows = [];
      [...P(z[path]).getElementsByTagName('row')].forEach(r => { const ri = (+r.getAttribute('r') || rows.length + 1) - 1, row = rows[ri] = [];
        [...r.getElementsByTagName('c')].forEach((c, k) => { const ref = c.getAttribute('r') || '', col = ref ? ref.replace(/\d+/g, '').split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : k, t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0]?.textContent;
          row[col] = t === 's' ? ss[+v] : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map(x => x.textContent).join('') : t === 'str' || t === 'b' ? v : v != null && v !== '' ? +v : ''; }); });
      out[s.getAttribute('name')] = Array.from(rows, r => Array.from(r || [], x => x ?? ''));
    });
    return out;
  }
  async function readFile(file) {
    if (file.size > 20e6) throw new Error('file is larger than 20 MB');
    if (/\.json$/i.test(file.name)) return normCo(JSON.parse(await file.text()));
    if (/\.xlsx$/i.test(file.name)) return fromSheets(await readXlsx(await file.arrayBuffer()));
    if (/\.(csv|txt)$/i.test(file.name)) return fromSheets(csvToSheets(await file.text()));
    if (/\.xls$/i.test(file.name)) throw new Error('old .xls files are not supported; in Excel use Save As, Excel Workbook (.xlsx)');
    throw new Error('use an .xlsx, .csv or .json file');
  }
  return { normCo, toSheets, fromSheets, writeXlsx, readXlsx, readFile, sheetsToCSV, csvToSheets };
})();

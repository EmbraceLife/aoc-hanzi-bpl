// BPL-lite 解析器（原 Dotfield app.js 第 2-2037 行），挂在 window.BPL_LITE
// 供「逐步执行」面板做 planProgram / planCalls。勿手改核心。
window.BPL_LITE = (() => {
'use strict';
// ===== BPL-lite core: errors, numbers, arrays, comparison, display =====
// A compact JavaScript model of BasedPL values. Display follows src/display.rs and src/array/text.rs of BPL 0.1.48.

class BplError extends Error {
  constructor(kind, msg, span) { super(msg); this.kind = kind; this.span = span; }
}
const err = (kind, msg) => { throw new BplError(kind, msg); };
const unsupported = what => { throw new BplError('UNSUPPORTED', what); };

// ---------- numbers ----------
// {t:'n', k:'f'|'x'|'r'|'b', v, d}: float, exact integer, exact rational (v/d), boolean (v 0|1)
const F = v => ({ t: 'n', k: 'f', v });
const X = v => {
  if (!Number.isSafeInteger(v)) {
    if (!Number.isFinite(v)) return F(v);
    err('LIMIT', 'exact integer too large for this explainer');
  }
  return { t: 'n', k: 'x', v: v === 0 ? 0 : v };
};
const Bo = b => ({ t: 'n', k: 'b', v: b ? 1 : 0 });
const C = ch => ({ t: 'c', v: ch });
function gcdInt(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { [a, b] = [b, a % b]; } return a; }
function R(n, d) {
  if (d === 0) return F(n === 0 ? NaN : n > 0 ? Infinity : -Infinity);
  if (d < 0) { n = -n; d = -d; }
  const g = gcdInt(n, d) || 1; n /= g; d /= g;
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) err('LIMIT', 'exact rational too large for this explainer');
  return d === 1 ? X(n) : { t: 'n', k: 'r', v: n, d };
}
const isNum = x => x != null && x.t === 'n';
const isChr = x => x != null && x.t === 'c';
const isFn = x => x != null && x.t === 'f';
const isFBox = x => x != null && x.t === 'fb';   // 函数标量：0.1.95 写作 fˢ
const isArr = x => x != null && x.t === 'a';
const isExact = n => n.k !== 'f';
const nv = n => (n.k === 'r' ? n.v / n.d : n.v);
const rat = n => (n.k === 'r' ? [n.v, n.d] : [n.v, 1]);
const isIntN = n => n.k === 'x' || n.k === 'b' || (n.k === 'f' && Number.isFinite(n.v) && Math.abs(n.v - Math.round(n.v)) <= 1e-14 * Math.max(1, Math.abs(n.v)));
const TOL = 1e-14;
function teq(a, b) { // tolerant equality of numbers
  if (isExact(a) && isExact(b)) { const [an, ad] = rat(a), [bn, bd] = rat(b); return an * bd === bn * ad; }
  const x = nv(a), y = nv(b);
  if (x === y) return true;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return Math.abs(x - y) <= TOL * Math.max(Math.abs(x), Math.abs(y));
}
function ncmp(a, b) { // exact order, no tolerance (grade)
  if (isExact(a) && isExact(b)) { const [an, ad] = rat(a), [bn, bd] = rat(b); return Math.sign(an * bd - bn * ad); }
  const x = nv(a), y = nv(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
// integer value of a number used as count/position
function toInt(x, what) {
  if (!isNum(x)) err('DOMAIN', (what || 'value') + ' must be a number');
  if (!isIntN(x)) err('DOMAIN', (what || 'value') + ' must be an integer');
  return Math.round(nv(x));
}

// ---------- arrays ----------
const SIZE_LIMIT = 2e6;
function checkSize(n) { if (!(n <= SIZE_LIMIT)) err('LIMIT', 'that array is too large for the explainer'); return n; }
function A(shape, data, proto) { const a = { t: 'a', shape, data }; if (proto !== undefined) a.proto = proto; return a; }
const vec = (items, proto) => A([items.length], items, proto);
const prod = s => s.reduce((a, b) => a * b, 1);
const rankOf = x => (isArr(x) ? x.shape.length : 0);
const shapeOf = x => (isArr(x) ? x.shape : []);
const enclose = x => A([], [x]);
const isUnit = x => !isArr(x) || x.shape.length === 0;
const unitItem = x => (isArr(x) ? x.data[0] : x);
function fillOf(x) {
  if (isNum(x)) return x.k === 'f' ? F(0) : x.k === 'b' ? Bo(0) : X(0);
  if (isChr(x)) return C(' ');
  if (isArr(x)) return A(x.shape.slice(), x.data.map(fillOf), x.proto);
  if (x && x.t === 'p') return { t: 'pfill', v: fillOf(x.v) };
  return x;
}
function protoOf(x) {
  if (!isArr(x)) return fillOf(x);
  if (x.data.length) return fillOf(x.data[0]);
  return x.proto !== undefined ? x.proto : F(0);
}
function tally(x) { if (isFBox(x)) return 1; return isArr(x) && x.shape.length ? x.shape[0] : 1; }
// Major cells: a vector's items (atoms or arrays), a higher rank's sub-arrays
function cells(x) {
  if (!isArr(x)) return [x];
  if (x.shape.length === 0) return [x.data[0]];
  const [n, ...rest] = x.shape;
  if (!rest.length) return x.data.slice();
  const sz = prod(rest), p = protoOf(x);
  const out = [];
  for (let i = 0; i < n; i++) out.push(A(rest.slice(), x.data.slice(i * sz, (i + 1) * sz), p));
  return out;
}
function cellShape(x) { return isArr(x) ? x.shape.slice(1) : []; }
// Stack major cells that share a shape (cellSh) into one array
function fromCells(cs, cellSh, proto) {
  if (cellSh.length === 0) return A([cs.length], cs.slice(), cs.length ? undefined : proto);
  const data = [];
  for (const c of cs) data.push(...c.data);
  return A([cs.length, ...cellSh], data, data.length ? undefined : proto);
}
function idxToMulti(i, shape) { const r = new Array(shape.length); for (let k = shape.length - 1; k >= 0; k--) { r[k] = i % shape[k]; i = Math.floor(i / shape[k]); } return r; }
function multiToIdx(m, shape) { let i = 0; for (let k = 0; k < shape.length; k++) i = i * shape[k] + m[k]; return i; }
// Place `v` (extended to cellSh) into a padded cell; returns data array of size prod(cellSh)
function padTo(v, cellSh, fill) {
  const n = prod(cellSh);
  if (!isArr(v)) return n === 1 ? [v] : [v, ...Array(n - 1).fill(fill)];
  let sh = v.shape.slice();
  while (sh.length < cellSh.length) sh.push(1);
  const out = new Array(n).fill(fill);
  const total = prod(sh);
  for (let i = 0; i < total; i++) {
    const m = idxToMulti(i, sh);
    if (m.every((x, k) => x < cellSh[k])) out[multiToIdx(m, cellSh)] = v.data[i];
  }
  return out;
}
// Assembly: one result per frame position, padded with fill to a common shape
function assemble(frame, results) {
  if (frame.length === 0 && results.length === 1) return results[0];
  const r = Math.max(0, ...results.map(rankOf));
  if (r === 0) return A(frame, results.map(unitItem), results.length ? undefined : F(0));
  const csh = new Array(r).fill(0);
  for (const v of results) {
    const s = shapeOf(v).slice(); while (s.length < r) s.push(1);
    s.forEach((d, k) => { csh[k] = Math.max(csh[k], d); });
  }
  const fill = results.length ? protoOf(results[0]) : F(0);
  const data = [];
  for (const v of results) {
    if (isArr(v) && v.shape.length === r && v.shape.every((d, k) => d === csh[k])) data.push(...v.data);
    else data.push(...padTo(isArr(v) && v.shape.length === 0 ? v.data[0] : v, csh, fill));
  }
  return unifyNumeric(A([...frame, ...csh], data, data.length ? undefined : fill));
}
function emptyProto(f, p) {
  try { const r = f(); if (isNum(r) && !Number.isFinite(nv(r))) return p; return fillOf(r); } catch (e) { return p; }
}
function mapArr(x, f) {
  const data = x.data.map(f);
  const proto = x.data.length ? undefined : emptyProto(() => f(protoOf(x)), protoOf(x));
  return A(x.shape.slice(), data, proto);
}
// Functions that merge two typed arrays (catenate, under) give one numeric storage: floats absorb exact integers and Booleans
function unifyNumeric(x, base) {
  if (!isArr(x) || !x.data.length || !x.data.every(isNum)) return x;
  const ks = new Set(x.data.map(n => n.k));
  if (base && isArr(base) && base.data.length && base.data.every(isNum)) { const bs = storage(base); if (bs === 'float') ks.add('f'); else if (bs === 'integer') ks.add('x'); }
  if (ks.size < 2 || ks.has('r')) return x;
  const to = ks.has('f') ? 'f' : 'x';
  return A(x.shape, x.data.map(n => (n.k === to ? n : to === 'f' ? F(nv(n)) : X(n.v))), x.proto);
}
const ravelData = x => (isArr(x) ? x.data : [x]);

// ---------- matching & ordering ----------
function match(a, b) {
  if (a && a.t === 'p') a = a.v; if (b && b.t === 'p') b = b.v;
  if (isNum(a) && isNum(b)) return teq(a, b);
  if (isChr(a) && isChr(b)) return a.v === b.v;
  if (isArr(a) && isArr(b)) {
    if (a.shape.length !== b.shape.length || a.shape.some((d, i) => d !== b.shape[i])) return false;
    for (let i = 0; i < a.data.length; i++) if (!match(a.data[i], b.data[i])) return false;
    return true;
  }
  if (isFn(a) && isFn(b)) return a === b || a.text === b.text;
  return false;
}
// total order used by grade/sort/interval index: numbers < characters < arrays
function cmpVal(a, b) {
  if (a && a.t === 'p') a = a.v; if (b && b.t === 'p') b = b.v;
  const cls = v => (isNum(v) ? 0 : isChr(v) ? 1 : isArr(v) ? 2 : 3);
  const ca = cls(a), cb = cls(b);
  if (ca !== cb) return ca - cb;
  if (ca === 0) {
    if (Number.isNaN(nv(a)) || Number.isNaN(nv(b))) return 0;
    return ncmp(a, b);
  }
  if (ca === 1) { const x = a.v.codePointAt(0), y = b.v.codePointAt(0); return x < y ? -1 : x > y ? 1 : 0; }
  if (ca === 2) {
    if (a.shape.length !== b.shape.length) return a.shape.length - b.shape.length;
    const n = Math.min(a.data.length, b.data.length);
    for (let i = 0; i < n; i++) { const c = cmpVal(a.data[i], b.data[i]); if (c) return c; }
    if (a.data.length !== b.data.length) return a.data.length - b.data.length;
    for (let i = 0; i < a.shape.length; i++) if (a.shape[i] !== b.shape[i]) return a.shape[i] - b.shape[i];
    return 0;
  }
  return 0;
}

// ---------- number text ----------
const SUPDIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const hm = s => s.replace(/-/g, '¯');
function fmtFloat(x) {
  if (Number.isNaN(x)) return '$n';
  if (x === Infinity) return '∞';
  if (x === -Infinity) return '¯∞';
  if (Object.is(x, -0)) return '¯0';
  const y = Number(x.toPrecision(10));
  if (y !== 0 && (Math.abs(y) < 1e-6 || Math.abs(y) >= 1e17)) {
    const [m, e] = y.toExponential().split('e');
    return hm(m) + 'ₑ' + hm(e.replace('+', ''));
  }
  return hm(String(y));
}
function fmtNum(n, mark = true) {
  switch (n.k) {
    case 'b': return n.v ? '$t' : '$f';
    case 'x': return hm(String(n.v)) + (mark ? 'ₓ' : '');
    case 'r': return hm(String(n.v)) + 'ᵣ' + n.d;
    default: return fmtFloat(n.v);
  }
}

// ---------- display (plain) ----------
const cpLen = s => Array.from(s).length;
// storage of an array: 'boolean' | 'integer' | 'float' | 'char' | 'values'
function storage(x) {
  const d = x.data;
  if (!d.length) {
    const p = x.proto;
    if (isNum(p)) return p.k === 'b' ? 'boolean' : p.k === 'x' ? 'integer' : p.k === 'f' ? 'float' : 'values';
    if (isChr(p)) return 'char';
    return 'values';
  }
  let k = null;
  for (const e of d) {
    let s;
    if (isNum(e)) s = e.k === 'b' ? 'boolean' : e.k === 'x' ? 'integer' : e.k === 'f' ? 'float' : 'values';
    else if (isChr(e)) s = 'char';
    else return 'values';
    if (k === null) k = s; else if (k !== s) return 'values';
    if (s === 'values') return s;
  }
  return k;
}
const markOf = x => (x.data.length && storage(x) === 'integer' ? 'ₓ' : null);
const isString = x => isArr(x) && x.shape.length === 1 && x.data.length > 0 && x.data.every(isChr);
const isStringLit = x => isArr(x) && x.shape.length === 1 && x.data.every(isChr) && (x.data.length > 0 || isChr(x.proto));
const quoted = s => '"' + s.replace(/"/g, '""') + '"';
const strOf = x => x.data.map(c => c.v).join('');
const ELIDE_LIMIT = 1000, EDGES = 3;
function positions(len, edges) { // shown positions, null for a gap
  if (edges != null && len > 2 * edges) {
    const out = []; for (let i = 0; i < edges; i++) out.push(i); out.push(null); for (let i = len - edges; i < len; i++) out.push(i); return out;
  }
  return Array.from({ length: len }, (_, i) => i);
}
function outsideHas(text, test) {
  let depth = 0; const cs = Array.from(text);
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i];
    if (c === '[' || c === '(' || c === '{') depth++;
    else if (c === ']' || c === ')' || c === '}') depth--;
    else if (c === '"') { i++; while (i < cs.length) { if (cs[i] === '"') { if (cs[i + 1] === '"') { i += 2; continue; } break; } i++; } }
    else if (c === "'") { i += 2; }
    else if (depth === 0 && test(c)) return true;
  }
  return false;
}
function source(x, edges) {
  if (isNum(x)) return fmtNum(x, true);
  if (isChr(x)) return "'" + x.v + "'";
  if (isFn(x)) return x.text.includes(' ') ? '(' + x.text + ')' : x.text;
  if (isFBox(x)) return x.text || '⊂函数';
  if (!isArr(x)) return String(x);
  const ed = x.shape.length === 1 ? edgesFor(x.shape) : edgesFor(x.shape);
  if (isStringLit(x) && x.data.length) return quoted(elidedText(x, ed));
  if (!x.data.length) return emptyLiteral(x);
  const mark = markOf(x);
  const r = x.shape.length;
  if (r === 0) return '⊂' + itemText(x.data[0]);
  if (r === 1 && mark) return '[' + bracketItems(x, unmarkedItem, ed) + ']' + mark;
  if (r === 1) return vectorLiteral(x, ed);
  if (mark) return blockLiteral(x, unmarkedItem, ed) + mark;
  return blockLiteral(x, itemText, ed);
}
function edgesFor(shape) { return prod(shape) > ELIDE_LIMIT ? EDGES : null; }
function elidedText(x, ed) { return positions(x.data.length, ed).map(i => (i == null ? '…' : x.data[i].v)).join(''); }
function emptyLiteral(x) {
  const p = x.proto !== undefined ? x.proto : F(0);
  if (x.shape.length === 1) {
    if (isNum(p)) return p.k === 'b' ? '0⍴$f' : (p.k === 'x' || p.k === 'r') ? '⍬ₓ' : '⍬';
    if (isChr(p)) return '""';
  }
  const fill = isArr(p) ? '⊂' + itemText(p) : source(p);
  return x.shape.join(' ') + '⍴' + fill;
}
function unmarkedItem(v) { return fmtNum(v, false); }
function itemText(v) { const t = source(v); return outsideHas(t, c => c === ' ' || c === ':') ? '(' + t + ')' : t; }
function bracketItems(x, item, ed) { return positions(x.data.length, ed).map(i => (i == null ? '…' : item(x.data[i]))).join(' '); }
const isRow = v => isArr(v) && v.shape.length === 1 && v.data.length > 0 && !isString(v);
function vectorLiteral(x, ed) {
  if (x.data.length >= 2 && x.data.every(isRow)) {
    const marks = x.data.map(markOf);
    const mark = marks.every(m => m === marks[0]) ? marks[0] : null;
    const item = mark ? unmarkedItem : itemText;
    const rows = positions(x.data.length, ed).map(i => (i == null ? '…' : bracketItems(x.data[i], item, edgesFor(x.data[i].shape))));
    return '(' + rows.join('⋄') + ')' + (mark || '');
  }
  return '[' + bracketItems(x, itemText, ed) + ']';
}
function rowText(c, item, ed) {
  if (isArr(c) && c.shape.length === 1 && !isStringLit(c)) {
    if (c.data.length === 1) return '[' + item(c.data[0]) + ']';
    return positions(c.data.length, ed).map(i => (i == null ? '…' : item(c.data[i]))).join(' ');
  }
  if (isArr(c) && c.shape.length > 1) return blockLiteral(c, item, ed);
  return item(c);
}
function blockLiteral(x, item, ed) {
  const cs = cells(x);
  const rows = positions(cs.length, ed).map(i => (i == null ? '…' : rowText(cs[i], item, ed)));
  return rows.length === 1 ? '[' + rows[0] + '⋄]' : '[' + rows.join('⋄') + ']';
}
function isStrand(x) {
  if (!isArr(x) || x.shape.length !== 1 || x.data.length < 2 || isStringLit(x)) return false;
  if (storage(x) === 'integer') return false;
  return x.data.every(e => isNum(e) || isChr(e) || isString(e));
}
function decimals(text) { let l = 0, r = 0; for (const c of Array.from(text)) { if (r > 0 || c === '.') r++; else l++; } return [l, r]; }
// Rows of a rank>=2 array with gaps; returns [{breaks, spots:[index|'…'|'⋮'|'⋱']}]
function gridRows(shape, ed) {
  const cols = shape[shape.length - 1], lead = shape.slice(0, -1);
  let frames = [[null, []]];
  lead.forEach((len, axis) => {
    const next = [];
    for (const [changed, index] of frames) {
      if (index == null) { next.push([changed, null]); continue; }
      positions(len, ed).forEach((p, i) => next.push([i === 0 ? changed : axis, p == null ? null : [...index, p]]));
    }
    frames = next;
  });
  return frames.map(([changed, index]) => {
    const breaks = changed == null ? 0 : shape.length - 2 - changed;
    const start = index == null ? null : index.reduce((n, i, k) => n * lead[k] + i, 0) * cols;
    const spots = positions(cols, ed).map(j => (start != null ? (j != null ? start + j : '…') : (j != null ? '⋮' : '⋱')));
    return { breaks, spots };
  });
}
function plainMatrix(x) {
  const ed = edgesFor(x.shape);
  let spaced = false;
  const rows = gridRows(x.shape, ed).map(({ breaks, spots }) => ({
    breaks,
    cells: spots.map(s => {
      if (typeof s === 'string') return { text: s, num: decimals(s) };
      const v = x.data[s];
      if (isChr(v)) return { text: v.v };
      spaced = true;
      if (isNum(v)) { const t = fmtNum(v, true); return { text: t, num: decimals(t) }; }
      return { text: itemText(v) };
    }),
  }));
  const ncol = rows[0].cells.length;
  const widths = new Array(ncol).fill(1), dec = Array.from({ length: ncol }, () => [0, 0]);
  for (const r of rows) r.cells.forEach((c, k) => {
    widths[k] = Math.max(widths[k], cpLen(c.text));
    if (c.num) { dec[k][0] = Math.max(dec[k][0], c.num[0]); dec[k][1] = Math.max(dec[k][1], c.num[1]); }
  });
  dec.forEach((d, k) => { widths[k] = Math.max(widths[k], d[0] + d[1]); });
  const lines = [];
  for (const r of rows) {
    for (let b = 0; b < r.breaks; b++) lines.push('');
    let line = '';
    r.cells.forEach((c, k) => {
      if (k > 0 && spaced) line += ' ';
      const w = cpLen(c.text);
      let before, after;
      if (c.num) { before = dec[k][0] - c.num[0] + widths[k] - (dec[k][0] + dec[k][1]); after = dec[k][1] - c.num[1]; }
      else { before = widths[k] - w; after = 0; }
      line += ' '.repeat(before) + c.text + ' '.repeat(after);
    });
    lines.push(line);
  }
  return lines.join('\n');
}
function display(x) {
  if (x === undefined) return '';
  if (isNum(x)) return fmtNum(x, true);
  if (isChr(x)) return "'" + x.v + "'";
  if (isFn(x)) return x.text;
  if (isFBox(x)) return x.text || '⊂函数';
  if (x.shape.length <= 1) {
    if (x.shape.length === 1 && x.data.length && x.data.every(isChr)) return elidedText(x, edgesFor(x.shape));
    if (isStrand(x)) return positions(x.data.length, edgesFor(x.shape)).map(i => (i == null ? '…' : source(x.data[i]))).join(' ');
    return source(x);
  }
  if (!x.data.length) return emptyLiteral(x);
  return plainMatrix(x);
}

const FNGLYPHS_EXTRA = [];
// ===== Primitive functions =====

// ---------- pervasion ----------
function perv1(fn, x) { return isArr(x) ? mapArr(x, e => perv1(fn, e)) : fn(x); }
function agreeShape(as, ws) {
  const r = Math.max(as.length, ws.length), out = [];
  for (let i = 0; i < r; i++) {
    const a = i < as.length ? as[i] : 1, w = i < ws.length ? ws[i] : 1;
    if (a === w) out.push(a); else if (a === 1) out.push(w); else if (w === 1) out.push(a);
    else err('LENGTH', 'array shapes do not agree');
  }
  return out;
}
// Leading-axis agreement: call f on paired items (atoms or nested arrays)
function pairUp(a, w, f) {
  if (!isArr(a) && !isArr(w)) return f(a, w);
  if (!isArr(a)) return mapArr(w, e => f(a, e));
  if (!isArr(w)) return mapArr(a, e => f(e, w));
  const sh = agreeShape(a.shape, w.shape), n = prod(sh), data = new Array(n);
  const sub = (x, m) => { let i = 0; for (let k = 0; k < x.shape.length; k++) i = i * x.shape[k] + (x.shape[k] === 1 ? 0 : m[k]); return i; };
  for (let i = 0; i < n; i++) { const m = idxToMulti(i, sh); data[i] = f(a.data[sub(a, m)], w.data[sub(w, m)]); }
  const proto = n ? undefined : emptyProto(() => f(protoOf(a), protoOf(w)), protoOf(w));
  return A(sh, data, proto);
}
function perv2(fn, a, w) { return pairUp(a, w, (x, y) => (isArr(x) || isArr(y) ? perv2(fn, x, y) : fn(x, y))); }

// ---------- scalar arithmetic ----------
const needNum = (x, g) => { if (!isNum(x)) err('DOMAIN', `${g} needs numbers`); return x; };
function exactOp(a, b, op) {
  const [an, ad] = rat(a), [bn, bd] = rat(b);
  switch (op) {
    case '+': return R(an * bd + bn * ad, ad * bd);
    case '-': return R(an * bd - bn * ad, ad * bd);
    case '×': return R(an * bn, ad * bd);
    case '÷': return bn === 0 ? F(an === 0 ? NaN : (an > 0 ? Infinity : -Infinity)) : R(an * bd, ad * bn);
  }
}
const chk = v => { if (!Number.isFinite(v) && !Number.isNaN(v)) return v; return v; };
function arith(op, a, b) {
  if (isChr(a) || isChr(b)) {
    if (op === '+' && isChr(a) && isNum(b)) return C(String.fromCodePoint(a.v.codePointAt(0) + toInt(b)));
    if (op === '+' && isNum(a) && isChr(b)) return C(String.fromCodePoint(b.v.codePointAt(0) + toInt(a)));
    if (op === '-' && isChr(a) && isNum(b)) return C(String.fromCodePoint(a.v.codePointAt(0) - toInt(b)));
    if (op === '-' && isChr(a) && isChr(b)) return X(a.v.codePointAt(0) - b.v.codePointAt(0));
    err('DOMAIN', `${op} can't combine these characters`);
  }
  if (!isNum(a) || !isNum(b)) err('DOMAIN', 'arithmetic needs numbers');
  if (a.k === 'f' || b.k === 'f') {
    const x = nv(a), y = nv(b);
    return F(op === '+' ? x + y : op === '-' ? x - y : op === '×' ? x * y : x / y);
  }
  return exactOp(a, b, op);
}
function power(a, b) {
  needNum(a, '*'); needNum(b, '*');
  if (a.k !== 'f' && b.k !== 'f' && b.k !== 'r') {
    const e = b.v, [n, d] = rat(a);
    if (e >= 0) return R(Math.pow(n, e), Math.pow(d, e));
    if (n === 0) return F(Infinity);
    return R(Math.pow(d, -e), Math.pow(n, -e));
  }
  const x = nv(a), y = nv(b);
  if (x < 0 && !Number.isInteger(y)) unsupported('complex results (negative number to a fractional power)');
  return F(Math.pow(x, y));
}
function residue(a, w) {
  needNum(a, '|'); needNum(w, '|');
  if (a.k !== 'f' && w.k !== 'f') {
    const [an, ad] = rat(a), [wn, wd] = rat(w);
    if (an === 0) return w.k === 'b' ? X(w.v) : w;
    // w - a×floor(w÷a)
    const q = Math.floor((wn * ad) / (wd * an));
    return R(wn * ad - q * an * wd, wd * ad);
  }
  const x = nv(a), y = nv(w);
  if (x === 0) return F(y);
  const q = y / x, rq = Math.round(q);
  if (Math.abs(q - rq) <= TOL * Math.max(1, Math.abs(q))) return F(0);
  return F(y - x * Math.floor(q));
}
function floorN(x) {
  needNum(x, '⌊');
  if (x.k === 'x') return x; if (x.k === 'b') return X(x.v);
  if (x.k === 'r') return X(Math.floor(x.v / x.d));
  if (!Number.isFinite(x.v)) return x;
  const r = Math.round(x.v);
  return X(Math.abs(x.v - r) <= TOL * Math.max(1, Math.abs(x.v)) ? r : Math.floor(x.v));
}
function ceilN(x) {
  needNum(x, '⌈');
  if (x.k === 'x') return x; if (x.k === 'b') return X(x.v);
  if (x.k === 'r') return X(Math.ceil(x.v / x.d));
  if (!Number.isFinite(x.v)) return x;
  const r = Math.round(x.v);
  return X(Math.abs(x.v - r) <= TOL * Math.max(1, Math.abs(x.v)) ? r : Math.ceil(x.v));
}
function minmax(a, w, max) {
  needNum(a, max ? '⌈' : '⌊'); needNum(w, max ? '⌈' : '⌊');
  if (Number.isNaN(nv(a))) return a; if (Number.isNaN(nv(w))) return w;
  const pick = (ncmp(a, w) >= 0) === max ? a : w;
  if (a.k === 'f' || w.k === 'f') return F(nv(pick));
  if (a.k === 'b' && w.k === 'b') return pick;
  return pick.k === 'b' ? X(pick.v) : pick;
}
function lanczosGamma(z) {
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * lanczosGamma(1 - z));
  z -= 1;
  const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  let x = c[0]; for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
  const t = z + g + 0.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
}
function factorial(x) {
  needNum(x, '!');
  if (x.k !== 'f' && x.k !== 'r') {
    if (x.v < 0) return F(NaN);
    if (x.v > 170) err('LIMIT', 'exact factorial too large for this explainer');
    let p = 1; for (let i = 2; i <= x.v; i++) p *= i; return X(p);
  }
  const v = nv(x);
  if (Number.isInteger(v) && v > 170) return F(Infinity);
  if (Number.isInteger(v) && v >= 0) { let p = 1; for (let i = 2; i <= v; i++) p *= i; return F(p); }
  if (Number.isInteger(v) && v < 0) return F(NaN);
  return F(lanczosGamma(v + 1));
}
function binomial(a, w) {
  needNum(a, '!'); needNum(w, '!');
  const k = nv(a), n = nv(w);
  if (Number.isInteger(k) && Number.isInteger(n) && n >= 0) {
    let r = 0;
    if (k >= 0 && k <= n) { r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; r = Math.round(r); }
    return a.k === 'f' || w.k === 'f' ? F(r) : X(r);
  }
  if (Number.isInteger(k) && Number.isInteger(n)) unsupported('binomials of negative integers');
  return F(lanczosGamma(n + 1) / (lanczosGamma(k + 1) * lanczosGamma(n - k + 1)));
}
function gcdN(a, w) {
  needNum(a, '∨'); needNum(w, '∨');
  if (a.k === 'b' && w.k === 'b') return Bo(a.v || w.v);
  if (a.k !== 'f' && w.k !== 'f') { const [an, ad] = rat(a), [wn, wd] = rat(w); const g = gcdInt(an * wd, wn * ad); return R(g, ad * wd); }
  let x = Math.abs(nv(a)), y = Math.abs(nv(w));
  const tol = 1e-10 * Math.max(x, y, 1);
  while (y > tol) { [x, y] = [y, x - y * Math.floor(x / y)]; }
  return F(x);
}
function lcmN(a, w) {
  needNum(a, '∧'); needNum(w, '∧');
  if (a.k === 'b' && w.k === 'b') return Bo(a.v && w.v);
  const g = gcdN(a, w);
  if (nv(g) === 0) return a.k === 'f' || w.k === 'f' ? F(0) : X(0);
  return arith('×', a, arith('÷', w, g));
}
const asBool = (x, g) => { if (!isNum(x) || !(nv(x) === 0 || nv(x) === 1)) err('DOMAIN', 'expected a Boolean'); return nv(x); };
function cmpOp(op, a, w) {
  if (op === '=' || op === '≠') {
    let eq;
    if (isNum(a) && isNum(w)) eq = teq(a, w);
    else if (isChr(a) && isChr(w)) eq = a.v === w.v;
    else eq = false;
    return Bo(op === '=' ? eq : !eq);
  }
  if (!isNum(a) || !isNum(w)) err('DOMAIN', 'ordering needs real numbers');
  if (Number.isNaN(nv(a)) || Number.isNaN(nv(w))) return Bo(false);
  const eq = teq(a, w), lt = !eq && ncmp(a, w) < 0, gt = !eq && ncmp(a, w) > 0;
  switch (op) { case '<': return Bo(lt); case '≤': return Bo(!gt); case '>': return Bo(gt); case '≥': return Bo(!lt); }
}
const toX = n => (n.k === 'b' ? X(n.v) : n);
const scalarMonads = {
  '+': x => (isChr(x) ? x : toX(needNum(x, '+'))),
  '-': x => { needNum(x, '-'); return x.k === 'f' ? F(-x.v) : x.k === 'r' ? R(-x.v, x.d) : X(-x.v); },
  '×': x => { needNum(x, '×'); const v = nv(x); return Number.isNaN(v) ? x : X(Math.sign(v)); },
  '÷': x => { needNum(x, '÷'); return x.k === 'f' ? F(1 / x.v) : exactOp(X(1), x, '÷'); },
  '⌊': floorN, '⌈': ceilN,
  '|': x => { needNum(x, '|'); return x.k === 'f' ? F(Math.abs(x.v)) : x.k === 'r' ? R(Math.abs(x.v), x.d) : X(Math.abs(x.v)); },
  '*': x => F(Math.exp(nv(needNum(x, '*')))),
  '⍟': x => { const v = nv(needNum(x, '⍟')); if (v < 0) unsupported('complex logarithms'); return F(Math.log(v)); },
  'π': x => F(Math.PI * nv(needNum(x, 'π'))),
  '√': x => { const v = nv(needNum(x, '√')); if (v < 0) unsupported('square roots of negative numbers (complex results)'); return F(Math.sqrt(v)); },
  '!': factorial,
  '⊼': x => arith('×', toX(needNum(x, '⊼')), toX(x)),
  '⊽': x => arith('+', toX(needNum(x, '⊽')), toX(x)),
  '≤': x => (isChr(x) ? arith('-', x, X(1)) : arith('-', toX(needNum(x, '≤')), X(1))),
  '≥': x => (isChr(x) ? arith('+', x, X(1)) : arith('+', toX(needNum(x, '≥')), X(1))),
  '~': x => Bo(!asBool(x, '~')),
};
const scalarDyads = {
  '+': (a, w) => arith('+', a, w), '-': (a, w) => arith('-', a, w), '×': (a, w) => arith('×', a, w), '÷': (a, w) => arith('÷', a, w),
  '⌊': (a, w) => minmax(a, w, false), '⌈': (a, w) => minmax(a, w, true),
  '|': residue, '*': power,
  '⍟': (a, w) => { const x = nv(needNum(a, '⍟')), y = nv(needNum(w, '⍟')); if (x < 0 || y < 0) unsupported('complex logarithms'); return F(Math.log(y) / Math.log(x)); },
  'π': (a, w) => F((Math.PI * nv(needNum(a, 'π'))) / nv(needNum(w, 'π'))),
  '√': (a, w) => {
    const n = nv(needNum(a, '√')), x = nv(needNum(w, '√'));
    if (n === 0) err('DOMAIN', 'root degree must be nonzero');
    if (x < 0) { if (Number.isInteger(n) && Math.abs(n) % 2 === 1) return F(-Math.pow(-x, 1 / n)); unsupported('even roots of negative numbers (complex results)'); }
    return F(Math.pow(x, 1 / n));
  },
  '!': binomial, '∨': gcdN, '∧': lcmN,
  '⊼': (a, w) => { const x = asBool(a, '⊼'), y = asBool(w, '⊼'); return Bo(!(x && y)); },
  '⊽': (a, w) => { const x = asBool(a, '⊽'), y = asBool(w, '⊽'); return Bo(!(x || y)); },
  '=': (a, w) => cmpOp('=', a, w), '≠': (a, w) => cmpOp('≠', a, w), '<': (a, w) => cmpOp('<', a, w),
  '≤': (a, w) => cmpOp('≤', a, w), '>': (a, w) => cmpOp('>', a, w), '≥': (a, w) => cmpOp('≥', a, w),
};

// ---------- structural helpers ----------
const xvec = ns => A([ns.length], ns.map(X), ns.length ? undefined : X(0));
function asVecInts(x, what) { return ravelData(x).map(v => toInt(v, what)); }
function wrapPos(i, n) { const j = i < 0 ? i + n : i; if (j < 0 || j >= n) err('INDEX', `position ${i} is outside an axis of length ${n}`); return j; }
// Take/drop along multiple leading axes
function extendRank(x, r) {
  if (!isArr(x)) x = A([], [x]);
  if (x.shape.length >= r) return x;
  return A([...x.shape, ...new Array(r - x.shape.length).fill(1)], x.data, x.proto);
}
function selectAxes(x, sels) { // sels: array per leading axis of index arrays (with -1 = fill)
  const sh = x.shape, fill = protoOf(x);
  const newSh = sh.map((d, k) => (k < sels.length ? sels[k].length : d));
  const n = checkSize(prod(newSh)), data = new Array(n);
  for (let i = 0; i < n; i++) {
    const m = idxToMulti(i, newSh);
    let ok = true; const src = m.map((v, k) => { if (k < sels.length) { const s = sels[k][v]; if (s < 0) ok = false; return s; } return v; });
    data[i] = ok ? x.data[multiToIdx(src, sh)] : fill;
  }
  return A(newSh, data, n ? undefined : fill);
}
function take(nx, w) {
  const ns = asVecInts(nx, 'take count');
  if (!isUnit(w) && ns.length > w.shape.length) err('RANK', 'counts exceed argument rank');
  const x = extendRank(w, Math.max(ns.length, 1));
  const sels = ns.map((c, k) => {
    const d = x.shape[k], len = Math.abs(c), out = [];
    for (let i = 0; i < len; i++) { const src = c >= 0 ? i : d - len + i; out.push(src >= 0 && src < d ? src : -1); }
    return out;
  });
  return selectAxes(x, sels);
}
function drop(nx, w) {
  const ns = asVecInts(nx, 'drop count');
  if (!isUnit(w) && ns.length > w.shape.length) err('RANK', 'counts exceed argument rank');
  const x = extendRank(w, Math.max(ns.length, 1));
  const sels = ns.map((c, k) => {
    const d = x.shape[k], len = Math.max(0, d - Math.abs(c)), out = [];
    for (let i = 0; i < len; i++) out.push(c >= 0 ? i + c : i);
    return out;
  });
  return selectAxes(x, sels);
}
function reshape(s, w) {
  const sh = isArr(s) ? asVecInts(s, 'shape') : [toInt(s, 'shape')];
  if (sh.some(d => d < 0)) err('DOMAIN', 'shape lengths must be nonnegative');
  const src = ravelData(w), n = checkSize(prod(sh)), fill = protoOf(w), data = new Array(n);
  for (let i = 0; i < n; i++) data[i] = src.length ? src[i % src.length] : fill;
  return A(sh, data, n ? undefined : fill);
}
function ravel(w) { return isArr(w) ? A([w.data.length], w.data.slice(), w.data.length ? undefined : protoOf(w)) : vec([w]); }
function reverseAxis(w, ax) {
  if (!isArr(w) || w.shape.length === 0) return w;
  ax = ax < 0 ? w.shape.length + ax : ax;
  const d = w.shape[ax];
  return selectAxis(w, ax, Array.from({ length: d }, (_, i) => d - 1 - i));
}
function selectAxis(w, ax, idx) {
  const sh = w.shape.slice(); sh[ax] = idx.length;
  const n = prod(sh), data = new Array(n);
  for (let i = 0; i < n; i++) { const m = idxToMulti(i, sh); m[ax] = idx[m[ax]]; data[i] = w.data[multiToIdx(m, w.shape)]; }
  return A(sh, data, n ? undefined : protoOf(w));
}
function rotateAxis(a, w, ax) {
  if (!isArr(w) || w.shape.length === 0) return w;
  ax = ax < 0 ? w.shape.length + ax : ax;
  if (!isUnit(a)) unsupported('rotating by a vector of amounts');
  const k = toInt(unitItem(a), 'rotation'), d = w.shape[ax];
  if (!d) return w;
  return selectAxis(w, ax, Array.from({ length: d }, (_, i) => (((i + k) % d) + d) % d));
}
function transpose(w) {
  if (!isArr(w) || w.shape.length < 2) return w;
  const r = w.shape.length, sh = w.shape.slice().reverse(), n = prod(sh), data = new Array(n);
  for (let i = 0; i < n; i++) { const m = idxToMulti(i, sh).reverse(); data[i] = w.data[multiToIdx(m, w.shape)]; }
  return A(sh, data, n ? undefined : protoOf(w));
}
function reorderAxes(a, w) {
  const p = asVecInts(a, 'axis');
  const r = rankOf(w);
  if (p.length !== r || [...p].sort((x, y) => x - y).some((v, i) => v !== i)) unsupported('reorder-axes with repeated or missing axes');
  const sh = new Array(r); p.forEach((q, i) => { sh[q] = w.shape[i]; });
  const n = prod(sh), data = new Array(n);
  for (let i = 0; i < n; i++) { const m = idxToMulti(i, sh); data[i] = w.data[multiToIdx(p.map(q => m[q]), w.shape)]; }
  return A(sh, data, n ? undefined : protoOf(w));
}
// catenate along the last axis (first=false) or first axis (first=true)
function catenate(a, w, first) {
  if (isUnit(a) && isUnit(w)) return unifyNumeric(vec([unitItem(a), unitItem(w)]));
  const ra = rankOf(a), rw = rankOf(w), r = Math.max(ra, rw);
  const ax = first ? 0 : r - 1;
  const fit = (x, other) => {
    const rx = rankOf(x);
    if (rx === 0) { const sh = other.shape.slice(); sh[ax] = 1; return A(sh, new Array(prod(sh)).fill(unitItem(x))); }
    if (rx === r - 1) { const sh = x.shape.slice(); sh.splice(ax, 0, 1); return A(sh, x.data, x.proto); }
    if (rx !== r) err('RANK', 'catenate needs arguments whose ranks differ by at most 1');
    return x;
  };
  const big = ra >= rw ? a : w;
  const A1 = fit(a, big), W1 = fit(w, big);
  for (let k = 0; k < r; k++) if (k !== ax && A1.shape[k] !== W1.shape[k]) err('LENGTH', 'catenate needs matching lengths on the other axes');
  const sh = A1.shape.slice(); sh[ax] = A1.shape[ax] + W1.shape[ax];
  const n = prod(sh), data = new Array(n);
  for (let i = 0; i < n; i++) {
    const m = idxToMulti(i, sh);
    if (m[ax] < A1.shape[ax]) data[i] = A1.data[multiToIdx(m, A1.shape)];
    else { m[ax] -= A1.shape[ax]; data[i] = W1.data[multiToIdx(m, W1.shape)]; }
  }
  return unifyNumeric(A(sh, data, n ? undefined : protoOf(a)));
}
function table(w) {
  if (!isArr(w) || w.shape.length === 0) return A([1, 1], [unitItem(w)]);
  const n = w.shape[0], rest = prod(w.shape.slice(1));
  return A([n, rest], w.data.slice(), w.data.length ? undefined : protoOf(w));
}
function first(w) {
  if (!isArr(w)) return w;
  if (w.shape.length === 0) return w.data[0];
  if (w.shape[0] === 0) { const cs = w.shape.slice(1); return cs.length ? reshape(xvec(cs), protoOf(w)) : protoOf(w); }
  return cells(w)[0];
}
function split(w) {
  if (!isArr(w) || w.shape.length === 0) return enclose(w);
  const r = w.shape.length, n = w.shape[r - 1], fr = w.shape.slice(0, -1), out = [];
  for (let i = 0; i < prod(fr); i++) out.push(A([n], w.data.slice(i * n, (i + 1) * n), n ? undefined : protoOf(w)));
  return A(fr, out);
}
function mix(w) {
  if (!isArr(w)) return A([], [w]);
  if (w.shape.length === 0) return isArr(w.data[0]) ? w.data[0] : w;
  return assemble(w.shape, w.data);
}
function depth(w) {
  if (isFBox(w)) return 1;          // 函数标量是一层“盒子”，和官方 ≡+ˢ 一致
  if (!isArr(w)) return 0;
  let m = 0; for (const e of w.data) m = Math.max(m, depth(e));
  return 1 + m;
}
function enlist(w) { const out = []; const go = x => { if (isArr(x)) x.data.forEach(go); else out.push(x); }; go(w); return A([out.length], out, out.length ? undefined : F(0)); }
function nest(w) { if (!isArr(w) || w.data.every(e => !isArr(e))) return enclose(w); return w; }
// index ⌷: one selector per leading axis
function squad(i, w) {
  if (!isArr(w)) err('RANK', 'index needs an array');
  const sels = isArr(i) && i.shape.length === 1 ? i.data : [unitItem(i)];
  if (isArr(i) && i.shape.length > 1) err('RANK', 'index needs a vector of selectors');
  if (sels.length > w.shape.length) err('LENGTH', 'squad needs one index item per selected axis');
  let shape = [], axes = [], anyArr = false;
  sels.forEach((s, k) => {
    const d = w.shape[k];
    if (isNum(s) && nv(s) === Infinity) { axes.push({ sh: [d], idx: Array.from({ length: d }, (_, j) => j) }); }
    else if (isNum(s) && nv(s) === -Infinity) { axes.push({ sh: [d], idx: Array.from({ length: d }, (_, j) => d - 1 - j) }); }
    else if (isNum(s)) axes.push({ sh: [], idx: [wrapPos(toInt(s, 'position'), d)] });
    else if (isArr(s)) { anyArr = true; if (s.data.some(v => !isNum(v))) unsupported('choose-indexing with coordinate vectors'); axes.push({ sh: s.shape.slice(), idx: s.data.map(v => wrapPos(toInt(v, 'position'), d)) }); }
    else err('DOMAIN', 'positions must be numbers');
  });
  const rest = w.shape.slice(sels.length);
  axes.forEach(a => shape.push(...a.sh));
  const fullShape = [...shape, ...rest];
  const counts = axes.map(a => a.idx.length);
  const nsel = prod(counts), rs = prod(rest), data = [];
  for (let s = 0; s < nsel; s++) {
    const m = idxToMulti(s, counts).map((v, k) => axes[k].idx[v]);
    const base = multiToIdx([...m, ...rest.map(() => 0)], w.shape);
    for (let j = 0; j < rs; j++) data.push(w.data[base + j]);
  }
  if (fullShape.length === 0) return anyArr ? A([], data) : data[0];
  return A(fullShape, data, data.length ? undefined : protoOf(w));
}
function pick(p, w) {
  if (isArr(p) && p.shape.length === 1 && p.data.length === 0) return w;
  if (!isArr(w)) err('RANK', 'pick needs an array');
  const ps = ravelData(p);
  if (ps.some(v => !isNum(v))) unsupported('pick with nested or keyed coordinates');
  return squad(isArr(p) ? A([ps.length], ps) : p, w);
}
// ---------- search ----------
// split x into cells of rank c; returns {frame, cells}
function cellsOfRank(x, c) {
  const sh = shapeOf(x), r = sh.length;
  if (c >= r) return { frame: [], list: [x] };
  const frame = sh.slice(0, r - c), csh = sh.slice(r - c), sz = prod(csh), out = [];
  const data = ravelData(x);
  for (let i = 0; i < prod(frame); i++) out.push(csh.length ? A(csh, data.slice(i * sz, (i + 1) * sz), protoOf(x)) : data[i]);
  return { frame, list: out };
}
function checkCellShapes(searched, list, g) {
  const csh = searched.shape.slice(1);
  if (!csh.length) return;
  for (const c of list) { const s = shapeOf(c); if (s.length !== csh.length || s.some((d, i) => d !== csh[i])) err('LENGTH', 'search cell shapes do not agree'); }
}
function searchSetup(searched, other, g) {
  if (isUnit(searched)) err('RANK', `${g}: the searched argument must not be a unit`);
  const c = searched.shape.length - 1;
  if (rankOf(other) < c) err('RANK', `${g}: cells of the other argument must have the rank of the searched argument's major cells`);
  const { frame, list } = cellsOfRank(other, c);
  checkCellShapes(searched, list, g);
  return { majors: cells(searched), frame, list };
}
const unwrapScalar = x => (isArr(x) && x.shape.length === 0 ? x.data[0] : x);
function shapeResult(frame, items, proto) { return frame.length === 0 ? items[0] : A(frame, items, items.length ? undefined : proto); }
function indexOf(a, w) {
  const { majors, frame, list } = searchSetup(a, w, '⍳');
  const res = list.map(c => { const cc = unwrapScalar(c); const i = majors.findIndex(m => match(m, cc)); return X(i < 0 ? majors.length : i); });
  return shapeResult(frame, res, X(0));
}
function member(a, w) {
  const { majors, frame, list } = searchSetup(w, a, '∊');
  const res = list.map(c => { const cc = unwrapScalar(c); return Bo(majors.some(m => match(m, cc))); });
  return shapeResult(frame, res, Bo(0));
}
function uniqueCells(cs) { const out = []; for (const c of cs) if (!out.some(u => match(u, c))) out.push(c); return out; }
function cellsBack(x, cs) { return fromCells(cs, cellShape(x), protoOf(x)); }
function needCells(x, g) { if (isUnit(x)) err('RANK', `${g} needs an array with major cells`); return cells(x); }
const unitCells = x => (isUnit(x) ? [unitItem(x)] : cells(x));
const asCellArray = x => (isUnit(x) ? A([1], [unitItem(x)]) : x);
const prims = {};
function prim(g, monad, dyad) { prims[g] = { monad, dyad }; }
const pervMonad = g => w => perv1(scalarMonads[g], w);
const pervDyad = g => (a, w) => perv2(scalarDyads[g], a, w);
for (const g of '+-×÷⌊⌈|*⍟π√!⊼⊽≤≥~') prim(g, pervMonad(g), scalarDyads[g] ? pervDyad(g) : null);
for (const g of '∨∧=≠<>') prim(g, null, pervDyad(g));
prims['~'].dyad = (a, w) => {
  if (isUnit(w)) err('RANK', '~: the searched argument must not be a unit');
  const majors = cells(w), ac = unitCells(a);
  checkCellShapes(w, ac, '~');
  const keep = ac.filter(c => !majors.some(m => match(m, c)));
  return cellsBack(asCellArray(a), keep);
};
prims['∨'].monad = () => unsupported('real-imag (complex numbers)');
prims['∧'].monad = () => unsupported('polar (complex numbers)');
prims['='].monad = w => {
  const cs = unitCells(w), u = uniqueCells(cs);
  return A([u.length, cs.length], u.flatMap(x => cs.map(c => Bo(match(x, c)))), Bo(0));
};
prims['≠'].monad = w => {
  const cs = unitCells(w), seen = [];
  return A([cs.length], cs.map(c => { const fresh = !seen.some(s => match(s, c)); if (fresh) seen.push(c); return Bo(fresh); }), Bo(0));
};
function sortCells(w, desc) {
  if (isUnit(w)) return w;
  const cs = cells(w), idx = cs.map((_, i) => i);
  idx.sort((i, j) => (desc ? cmpVal(cs[j], cs[i]) : cmpVal(cs[i], cs[j])) || i - j);
  return cellsBack(w, idx.map(i => cs[i]));
}
prims['<'].monad = w => sortCells(w, false);
prims['>'].monad = w => sortCells(w, true);
prims['≡'] = { monad: w => X(depth(w)), dyad: (a, w) => Bo(match(a, w)) };
prims['≢'] = { monad: w => X(tally(w)), dyad: (a, w) => Bo(!match(a, w)) };
prims['⍴'] = { monad: w => xvec(shapeOf(w)), dyad: reshape };
prims[','] = { monad: ravel, dyad: (a, w) => catenate(a, w, false) };
prims['⍪'] = { monad: table, dyad: (a, w) => catenate(a, w, true) };
prims['⌽'] = { monad: w => reverseAxis(w, -1), dyad: (a, w) => rotateAxis(a, w, -1) };
prims['⊖'] = { monad: w => reverseAxis(w, 0), dyad: (a, w) => rotateAxis(a, w, 0) };
prims['⍉'] = { monad: transpose, dyad: reorderAxes };
prims['↑'] = { monad: first, dyad: take };
prims['↓'] = { monad: split, dyad: drop };
prims['⊣'] = { monad: w => w, dyad: (a, w) => a };
prims['⊢'] = { monad: w => w, dyad: (a, w) => w };
prims['⊂'] = {
  monad: enclose,
  dyad: (a, w) => {
    const marks = asVecInts(a, 'partition mark');
    if (marks.some(m => m !== 0 && m !== 1)) unsupported('partitioned enclose with counts other than 0 and 1');
    const cs = needCells(w, '⊂');
    if (marks.length !== cs.length) err('LENGTH', 'partition marks must match the major cells');
    const parts = []; let cur = null;
    cs.forEach((c, i) => { if (marks[i]) { cur = []; parts.push(cur); } if (cur) cur.push(c); });
    return A([parts.length], parts.map(p => cellsBack(w, p)), enclose(protoOf(w)));
  },
};
prims['⊆'] = {
  monad: nest,
  dyad: (a, w) => {
    const cs = needCells(w, '⊆');
    let marks = asVecInts(a, 'partition mark');
    if (marks.length === 1) marks = new Array(cs.length).fill(marks[0]);
    if (marks.some(m => m < 0)) err('DOMAIN', 'partition marks must be nonnegative');
    if (marks.length !== cs.length) err('LENGTH', 'partition marks must match the major cells');
    const parts = []; let cur = null, prev = 0;
    cs.forEach((c, i) => { const m = marks[i]; if (m === 0) { cur = null; } else { if (!cur || m > prev) { cur = []; parts.push(cur); } cur.push(c); } prev = m; });
    return A([parts.length], parts.map(p => cellsBack(w, p)));
  },
};
prims['⊃'] = { monad: mix, dyad: pick };
prims['⌷'] = { monad: w => w, dyad: squad };
function iotaMonad(w) {
  const ns = ravelData(w);
  const mk = (i, n) => (n.k === 'f' ? F(i) : X(i));
  if (isArr(w) && w.shape.length === 1 && w.data.length === 0) { const p = protoOf(w); return A([], [A([0], [], isNum(p) && p.k !== 'f' ? X(0) : F(0))]); }
  if (!isArr(w) || w.shape.length === 0) {
    const n = unitItem(w), c = toInt(n, 'count'), len = checkSize(Math.abs(c));
    const out = []; for (let i = 0; i < len; i++) out.push(mk(c >= 0 ? i : len - 1 - i, n));
    return A([len], out, mk(0, n));
  }
  if (w.shape.length !== 1) unsupported('indices of a matrix argument');
  const cs = ns.map(n => toInt(n, 'count')), sh = cs.map(Math.abs), total = checkSize(prod(sh)), out = [];
  for (let i = 0; i < total; i++) { const m = idxToMulti(i, sh); out.push(unifyNumeric(A([m.length], m.map((v, k) => mk(cs[k] >= 0 ? v : sh[k] - 1 - v, ns[k]))))); }
  return A(sh, out, unifyNumeric(A([sh.length], ns.map(n => mk(0, n)))));
}
prims['⍳'] = { monad: iotaMonad, dyad: indexOf };
function rangeTo(a, w) {
  if (isChr(a) && isChr(w)) {
    const s = a.v.codePointAt(0), e = w.v.codePointAt(0), st = e >= s ? 1 : -1, out = [];
    for (let c = s; st > 0 ? c <= e : c >= e; c += st) out.push(C(String.fromCodePoint(c)));
    return A([out.length], out, C(' '));
  }
  needNum(a, '↦'); needNum(w, '↦');
  const x = nv(a), y = nv(w), dist = y - x, st = dist >= 0 ? 1 : -1;
  const cnt = checkSize(Math.floor(Math.abs(dist) + Math.max(TOL * Math.max(Math.abs(x), Math.abs(y)), 1e-9)) + 1);
  const out = []; for (let k = 0; k < cnt; k++) out.push(arith('+', toX(a), X(st * k)));
  return A([out.length], out, fillOf(a));
}
function rangeMonad(w) {
  if (isArr(w)) { if (w.data.some(isArr)) err('DOMAIN', 'range needs real numbers or two characters'); return assemble(w.shape, w.data.map(rangeMonad)); }
  needNum(w, '↦');
  const n = toInt(w, 'count');
  if (n === 0) return A([0], [], fillOf(toX(w)));
  const one = w.k === 'f' ? F(n > 0 ? 1 : -1) : X(n > 0 ? 1 : -1);
  return rangeTo(one, toX(w));
}
prims['↦'] = { monad: rangeMonad, dyad: (a, w) => {
  if (isUnit(a) && isUnit(w)) return rangeTo(unitItem(a), unitItem(w));
  const pr = pairUp(a, w, (x, y) => { if (isArr(x) || isArr(y)) err('DOMAIN', 'range needs real numbers or two characters'); return rangeTo(x, y); });
  if (!pr.data.length) { const p = pr.proto; return A([...pr.shape, ...shapeOf(p)], [], isArr(p) ? protoOf(p) : F(0)); }
  return assemble(pr.shape, pr.data);
} };
prims['⍸'] = {
  monad: w => {
    if (rankOf(w) !== 1) unsupported('where on arrays other than vectors');
    const out = [];
    w.data.forEach((v, i) => { const c = toInt(v, 'count'); if (c < 0) err('DOMAIN', 'where needs nonnegative counts'); for (let j = 0; j < c; j++) out.push(X(i)); });
    return A([out.length], out, X(0));
  },
  dyad: (a, w) => {
    if (rankOf(a) !== 1) unsupported('interval index with a non-vector left argument');
    const { frame, list } = cellsOfRank(w, 0);
    const res = list.map(y => { const yy = unwrapScalar(y); let lo = 0, n = a.data.length; if (!n) return X(0); while (n > 1) { const half = n >> 1; if (cmpVal(a.data[lo + half], yy) <= 0) lo += half; n -= half; } return X(lo + (cmpVal(a.data[lo], yy) <= 0 ? 1 : 0)); });
    return shapeResult(frame, res, X(0));
  },
};
prims['∊'] = { monad: enlist, dyad: member };
prims['∪'] = {
  monad: w => cellsBack(asCellArray(w), uniqueCells(unitCells(w))),
  dyad: (a, w) => {
    const ca = needCells(a, '∪'), cw = unitCells(w);
    checkCellShapes(a, cw, '∪');
    return cellsBack(a, [...ca, ...cw.filter(c => !ca.some(m => match(m, c)))]);
  },
};
prims['∩'] = {
  monad: w => {
    const cs = unitCells(w), out = [];
    cs.forEach((c, i) => { if (!out.some(u => match(u, c)) && cs.some((d, j) => j !== i && match(d, c))) out.push(c); });
    return cellsBack(asCellArray(w), out);
  },
  dyad: (a, w) => {
    const cw = needCells(w, '∩'), ca = unitCells(a);
    if (!isUnit(a) && a.shape.length !== w.shape.length) err('RANK', 'set functions need cells of the same rank');
    return cellsBack(asCellArray(a), ca.filter(c => cw.some(m => match(m, c))));
  },
};
prims['⍷'] = {
  monad: w => {
    const cs = unitCells(w), u = uniqueCells(cs);
    return A([u.length], u.map(x => { const p = []; cs.forEach((c, i) => { if (match(c, x)) p.push(X(i)); }); return A([p.length], p, X(0)); }));
  },
  dyad: (a, w) => {
    if (rankOf(w) !== 1) unsupported('find in arrays other than vectors');
    const pat = isArr(a) ? a.data : [a], n = w.data.length;
    if (isArr(a) && a.shape.length > 1) unsupported('find with a matrix pattern');
    return A([n], w.data.map((_, i) => Bo(i + pat.length <= n && pat.every((p, j) => match(p, w.data[i + j])))), Bo(0));
  },
};
function grade(w, desc) {
  if (isUnit(w)) err('RANK', 'grade needs arrays of rank at least one');
  const cs = cells(w), idx = cs.map((_, i) => i);
  idx.sort((i, j) => (desc ? cmpVal(cs[j], cs[i]) : cmpVal(cs[i], cs[j])) || i - j);
  return A([idx.length], idx.map(X), X(0));
}
function gradeBy(a, w, desc) {
  if (![a, w].every(x => isArr(x) && x.data.every(isChr))) err('DOMAIN', 'dyadic grade needs simple character arrays');
  if (rankOf(a) !== 1 || rankOf(w) !== 1) unsupported('grade-by beyond vectors');
  const key = v => { const i = a.data.findIndex(x => match(x, v)); return i < 0 ? a.data.length : i; };
  const ks = w.data.map(key), idx = ks.map((_, i) => i);
  idx.sort((i, j) => (desc ? ks[j] - ks[i] : ks[i] - ks[j]) || i - j);
  return A([idx.length], idx.map(X), X(0));
}
prims['⍋'] = { monad: w => grade(w, false), dyad: (a, w) => gradeBy(a, w, false) };
prims['⍒'] = { monad: w => grade(w, true), dyad: (a, w) => gradeBy(a, w, true) };
prims['#'] = {
  monad: w => {
    if (isUnit(w)) return vec([X(1), unitItem(w)]);
    const cs = cells(w), counts = [], vals = [];
    cs.forEach(c => { if (vals.length && match(vals[vals.length - 1], c)) counts[counts.length - 1]++; else { vals.push(c); counts.push(1); } });
    return vec([xvec(counts), cellsBack(w, vals)]);
  },
  dyad: (a, w) => {
    const cs = isUnit(w) ? [unitItem(w)] : cells(w);
    let ns = asVecInts(a, 'count');
    let cl = cs;
    if (ns.length === 1 && cs.length !== 1) ns = new Array(cs.length).fill(ns[0]);
    else if (cs.length === 1 && ns.length !== 1) cl = new Array(ns.length).fill(cs[0]);
    if (ns.length !== cl.length) err('LENGTH', 'replicate needs one count per major cell');
    const fill = fillOf(cl[0] !== undefined ? cl[0] : protoOf(w)), out = [];
    checkSize(ns.reduce((t, n) => t + Math.abs(n), 0));
    ns.forEach((n, i) => { for (let j = 0; j < Math.abs(n); j++) out.push(n > 0 ? cl[i] : fill); });
    const proto = protoOf(w);
    return isUnit(w) ? A([out.length], out, unitItem(w) !== undefined ? fillOf(unitItem(w)) : proto) : cellsBack(w, out);
  },
};
function bitsOf(n) { const out = []; let v = n; while (v > 0) { out.unshift(v % 2); v = Math.floor(v / 2); } return out; }
prims['⊤'] = {
  monad: w => {
    const items = ravelData(w);
    if (items.some(v => toInt(v, 'binary encode') < 0)) unsupported('binary-encode of negative numbers');
    const mk = (b, src) => (src.k === 'f' ? F(b) : X(b));
    const rows = items.map(v => bitsOf(toInt(v)));
    if (!isArr(w)) return A([rows[0].length], rows[0].map(b => mk(b, w)), mk(0, w));
    const L = Math.max(0, ...rows.map(r => r.length));
    return A([...w.shape, L], rows.flatMap((r, i) => [...new Array(L - r.length).fill(0), ...r].map(b => mk(b, items[i]))), mk(0, protoOf(w)));
  },
  dyad: (a, w) => {
    if (rankOf(a) > 1) unsupported('encode with a matrix of radices');
    if (ravelData(w).some(v => !isNum(v)) || ravelData(a).some(v => !isNum(v))) err('DOMAIN', 'expected numeric elements');
    const rad = ravelData(a), unitR = isUnit(a);
    const enc = n => {
      const out = new Array(rad.length); let v = n;
      for (let k = rad.length - 1; k >= 0; k--) {
        const r = rad[k];
        if (nv(r) === 0) { out[k] = v; v = isExact(v) ? X(0) : F(0); }
        else { const d = residue(r, v); out[k] = d; v = arith('÷', arith('-', v, d), r); if (isExact(v) && v.k === 'r') v = floorN(v); }
      }
      return out;
    };
    if (!isArr(w) || w.shape.length === 0) { const d = enc(unitItem(w)); return unitR ? (isArr(w) ? enclose(d[0]) : d[0]) : A([d.length], d); }
    const ds = w.data.map(enc);
    return unitR ? A(w.shape.slice(), ds.map(d => d[0])) : A([...w.shape, rad.length], ds.flat());
  },
};
prims['⊥'] = {
  monad: w => prims['⊥'].dyad(X(2), w),
  dyad: (a, w) => {
    if (rankOf(a) > 1) unsupported('decode with a matrix of radices');
    const rows = rankOf(w) === 0 ? [new Array(isUnit(a) ? 1 : ravelData(a).length).fill(unitItem(w))] : rankOf(w) === 1 ? [ravelData(w)] : cells(A([prod(w.shape.slice(0, -1)), w.shape[w.shape.length - 1]], w.data)).map(c => c.data);
    const dec = digits => {
      const rad = isUnit(a) ? new Array(digits.length).fill(unitItem(a)) : ravelData(a);
      if (rad.length !== digits.length && digits.length !== 1) err('LENGTH', 'decode needs one radix per digit');
      if (digits.some(d => !isNum(d)) || rad.some(r => !isNum(r))) err('DOMAIN', 'expected numeric elements');
      const radKinds = isUnit(a) ? [unitItem(a)] : rad;
      let acc = digits.every(isExact) && radKinds.every(isExact) ? X(0) : F(0);
      digits.forEach((d, k) => { acc = arith('+', arith('×', acc, rad[k] !== undefined ? rad[k] : rad[0]), d); });
      return acc;
    };
    const res = rows.map(dec);
    return rankOf(w) <= 1 ? res[0] : A(w.shape.slice(0, -1), res);
  },
};
function windows(a, w) {
  if (rankOf(a) > 1) unsupported('windows with movements');
  const ns = asVecInts(a, 'window size');
  if (ns.some(n => n < 0)) unsupported('windows with negative sizes (padding)');
  if (isUnit(w)) err('RANK', 'window specification has more axes than its argument');
  const x = w;
  if (ns.length > x.shape.length) err('RANK', 'window specification has more axes than its argument');
  const k = ns.length, fr = ns.map((n, i) => x.shape[i] - n + 1);
  if (fr.some(d => d < 0)) { const sh = [...fr.map(d => Math.max(0, d)), ...ns, ...x.shape.slice(k)]; return A(sh, [], protoOf(x)); }
  const rest = x.shape.slice(k), sh = [...fr, ...ns, ...rest], n = checkSize(prod(sh)), data = new Array(n);
  for (let i = 0; i < n; i++) {
    const m = idxToMulti(i, sh), src = [];
    for (let j = 0; j < k; j++) src.push(m[j] + m[k + j]);
    src.push(...m.slice(2 * k));
    data[i] = x.data[multiToIdx(src, x.shape)];
  }
  return A(sh, data, n ? undefined : protoOf(x));
}
prims['↕'] = { monad: w => windows(X(2), w), dyad: windows };

// ---------- circular functions, roll/deal (Dotfield additions) ----------
function circCode(k) {
  if (!isNum(k)) err('DOMAIN', 'circle code must be a number');
  if (!isIntN(k)) err('DOMAIN', 'circle code must be an integer');
  const c = Math.round(nv(k));
  if (c < 0 || c > 8) err('DOMAIN', 'circle code must be from 0 to 8');
  return c;
}
const complexOnly = what => unsupported(`${what} gives a complex number here`);
function circular(k, w) {
  const c = circCode(k); needNum(w, '○'); const y = nv(w);
  switch (c) {
    case 0: if (Math.abs(y) > 1) complexOnly('0○ beyond ±1'); return F(Math.sqrt(1 - y * y));
    case 1: return F(Math.sin(y));
    case 2: return F(Math.cos(y));
    case 3: return F(Math.tan(y));
    case 4: return F(Math.sqrt(1 + y * y));
    case 5: return F(Math.sinh(y));
    case 6: return F(Math.cosh(y));
    case 7: return F(Math.tanh(y));
    default: complexOnly('8○');
  }
}
function circularInverse(k, w) {
  const c = circCode(k); needNum(w, '○'); const y = nv(w);
  switch (c) {
    case 0: if (Math.abs(y) > 1) complexOnly('0○⁻¹ beyond ±1'); return F(Math.sqrt(1 - y * y));
    case 1: if (Math.abs(y) > 1) complexOnly('1○⁻¹ beyond ±1'); return F(Math.asin(y));
    case 2: if (Math.abs(y) > 1) complexOnly('2○⁻¹ beyond ±1'); return F(Math.acos(y));
    case 3: return F(Math.atan(y));
    case 4: if (Math.abs(y) < 1) complexOnly('4○⁻¹ inside ±1'); return F(Math.sign(y) * Math.sqrt(y * y - 1));
    case 5: return F(Math.asinh(y));
    case 6: if (y < 1) complexOnly('6○⁻¹ below 1'); return F(Math.acosh(y));
    case 7: if (Math.abs(y) >= 1) complexOnly('7○⁻¹ at or beyond ±1'); return F(Math.atanh(y));
    default: complexOnly('8○⁻¹');
  }
}
FNGLYPHS_EXTRA.push('○', '¿');
prims['○'] = {
  monad: () => unsupported('monadic ○ (cis) gives complex numbers; for a sine wave use 1○, for cosine 2○'),
  dyad: (a, w) => perv2(circular, a, w),
};
function roll(n) {
  needNum(n, '¿');
  const c = toInt(n, 'roll bound');
  if (c < 0) err('DOMAIN', 'roll needs a nonnegative bound');
  if (c === 0) return F(Math.random());
  const r = Math.floor(Math.random() * c);
  return n.k === 'f' ? F(r) : X(r);
}
prims['¿'] = {
  monad: w => perv1(roll, w),
  dyad: (a, w) => {
    const m = toInt(unitItem(a), 'deal count'), n = toInt(unitItem(w), 'deal bound');
    if (m < 0 || n < 0 || m > n) err('DOMAIN', 'deal needs 0 ≤ count ≤ bound');
    checkSize(n);
    const pool = Array.from({ length: n }, (_, i) => i);
    for (let i = 0; i < m; i++) { const j = i + Math.floor(Math.random() * (n - i)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const exact = isExact(unitItem(a)) && isExact(unitItem(w));
    return A([m], pool.slice(0, m).map(v => (exact ? X(v) : F(v))), exact ? X(0) : F(0));
  },
};

// ===== Operators, tokenizer, parser, evaluator, tracing =====

// ---------- tracing context ----------
const STEP_LIMIT = 200000;
class Ctx {
  constructor() { this.top = []; this.stack = []; this.steps = 0; this.out = []; }
  call(f, a, w, node) {
    if (++this.steps > STEP_LIMIT) err('LIMIT', 'this expression takes too many steps for the explainer');
    const parent = this.stack[this.stack.length - 1];
    const rec = { f, a, w, node, kids: [], nkids: 0 };
    if (parent) { parent.nkids++; if (parent.kids.length < 60) parent.kids.push(rec); } else this.top.push(rec);
    this.stack.push(rec);
    try {
      const impl = a === undefined ? f.monad : f.dyad;
      if (!impl) err('SYNTAX', `${f.text} has no ${a === undefined ? 'one-argument (monadic)' : 'two-argument (dyadic)'} form`);
      const r = a === undefined ? impl(w, this) : impl(a, w, this);
      rec.result = r;
      return r;
    } catch (e) {
      if (e instanceof BplError && !e.span && node) e.span = node.span;
      rec.error = e;
      throw e;
    } finally { this.stack.pop(); }
  }
}
const mkFn = (text, monad, dyad, extra) => Object.assign({ t: 'f', text, monad, dyad }, extra || {});
const asFn = x => (isFn(x) ? x : isFBox(x) ? x.fn : mkFn(source(x), () => x, () => x, { constant: true }));

// ---------- operators ----------
const identities = { '+': 0, '-': 0, '∨': 0, '|': 0, '×': 1, '÷': 1, '∧': 1, '!': 1, '*': 1, '⌊': Infinity, '⌈': -Infinity };
const boolIdentities = { '<': 0, '>': 0, '≠': 0, '≤': 1, '≥': 1, '=': 1 };
function identityFor(f, proto) {
  if (f.glyph in boolIdentities) return Bo(boolIdentities[f.glyph]);
  if (!(f.glyph in identities)) err('DOMAIN', `reducing an empty array needs an identity, and ${f.text} has none`);
  const v = identities[f.glyph];
  return proto && isNum(proto) && proto.k !== 'f' && Number.isFinite(v) ? X(v) : F(v);
}
function foldItems(f, items, ctx, seed, proto) {
  if (!items.length) return seed !== undefined ? seed : identityFor(f, proto);
  let acc, i;
  if (seed !== undefined) { acc = seed; i = items.length - 1; } else { acc = items[items.length - 1]; i = items.length - 2; }
  for (; i >= 0; i--) acc = ctx.call(f, items[i], acc);
  return acc;
}
function rowsOf(w) { // cells along last axis: {frame, rows:[item arrays]}
  const n = w.shape[w.shape.length - 1], fr = w.shape.slice(0, -1), rows = [];
  for (let i = 0; i < prod(fr); i++) rows.push(w.data.slice(i * n, (i + 1) * n));
  return { fr, rows, n };
}
function reduceLast(f, w, ctx, seed) {
  if (!isArr(w)) return seed !== undefined ? ctx.call(f, w, seed) : w;
  if (w.shape.length === 0) return seed !== undefined ? ctx.call(f, w.data[0], seed) : w.data[0];
  if (w.shape.length === 1) return foldItems(f, w.data, ctx, seed, protoOf(w));
  const { fr, rows } = rowsOf(w);
  return assemble(fr, rows.map(r => foldItems(f, r, ctx, seed, protoOf(w))));
}
function reduceFirst(f, w, ctx, seed) {
  if (!isArr(w) || w.shape.length <= 1) return reduceLast(f, w, ctx, seed);
  const cs = cells(w);
  if (!cs.length) { if (seed !== undefined) return seed; const id = identityFor(f, protoOf(w)); return reshape(xvec(w.shape.slice(1)), id); }
  return foldItems(f, cs, ctx, seed);
}
function scanItems(f, items, ctx, seed) {
  const out = []; let acc;
  items.forEach((x, i) => { acc = i === 0 ? (seed !== undefined ? ctx.call(f, seed, x) : x) : ctx.call(f, acc, x); out.push(acc); });
  return out;
}
function scanLast(f, w, ctx, seed) {
  if (!isArr(w)) return seed !== undefined ? ctx.call(f, seed, w) : w;
  if (w.shape.length === 0) return enclose(seed !== undefined ? ctx.call(f, seed, w.data[0]) : w.data[0]);
  if (w.shape.length === 1) return unifyNumeric(A([w.data.length], scanItems(f, w.data, ctx, seed), w.data.length ? undefined : protoOf(w)));
  const { fr, rows, n } = rowsOf(w);
  const res = rows.map(r => unifyNumeric(A([n], scanItems(f, r, ctx, seed))));
  return assemble(fr, res);
}
function scanFirst(f, w, ctx, seed) {
  if (!isArr(w) || w.shape.length <= 1) return scanLast(f, w, ctx, seed);
  if (!w.shape[0]) return w;
  const cs = cells(w), out = scanItems(f, cs, ctx, seed);
  return assemble([out.length], out);
}
function eachM(f, w, ctx) {
  if (!isArr(w)) return ctx.call(f, undefined, w);
  return mapArr(w, e => ctx.call(f, undefined, e));
}
function eachD(f, a, w, ctx) { return pairUp(a, w, (x, y) => ctx.call(f, x, y)); }
function rankSpec(r) {
  const v = ravelData(r).map(x => (isNum(x) && nv(x) === Infinity ? 1e9 : isNum(x) && nv(x) === -Infinity ? -1e9 : toInt(x, 'rank')));
  if (v.length === 1) return [v[0], v[0], v[0]];
  if (v.length === 2) return [v[1], v[0], v[1]];
  if (v.length === 3) return v;
  err('LENGTH', 'rank takes 1 to 3 numbers');
}
function cellsForRank(x, k) {
  const r = rankOf(x); let c = k < 0 ? Math.max(0, r + k) : Math.min(k, r);
  if (c === 0 && isArr(x)) return { frame: x.shape.slice(), list: x.data.map(e => (isArr(e) ? enclose(e) : e)) };
  return cellsOfRank(x, c);
}
function rankM(f, k, w, ctx) {
  const { frame, list } = cellsForRank(w, k);
  return assemble(frame, list.map(c => ctx.call(f, undefined, c)));
}
function rankD(f, ka, kw, a, w, ctx) {
  const ca = cellsForRank(a, ka), cw = cellsForRank(w, kw);
  const sh = agreeShape(ca.frame, cw.frame), n = prod(sh), res = [];
  const sub = (fr, m) => { let i = 0; for (let k = 0; k < fr.length; k++) i = i * fr[k] + (fr[k] === 1 ? 0 : m[k]); return i; };
  for (let i = 0; i < n; i++) { const m = idxToMulti(i, sh); res.push(ctx.call(f, ca.list[sub(ca.frame, m)], cw.list[sub(cw.frame, m)])); }
  return assemble(sh, res);
}
function powerOp(f, g, w, ctx, a) {
  const step = x => (a === undefined ? ctx.call(f, undefined, x) : ctx.call(f, a, x));
  if (isFn(g)) {
    let cur = w;
    for (let i = 0; i < 10000; i++) {
      const nx = step(cur);
      const stop = ctx.call(g, nx, cur);
      if (!isNum(unitItem(stop)) || ![0, 1].includes(nv(unitItem(stop)))) err('DOMAIN', 'the power condition must give a Boolean');
      cur = nx;
      if (nv(unitItem(stop))) return cur;
    }
    err('LIMIT', 'the power loop did not stop');
  }
  const cs = ravelData(g);
  if (cs.some(c => !isNum(c)) || (isArr(g) && g.data.some(isArr))) unsupported('power with a history condition (⍣[…])');
  if (cs.length > 1 && cs.some(c => !Number.isFinite(nv(c)))) unsupported('power histories that run to a fixed point');
  if (cs.length === 1 && isNum(cs[0]) && nv(cs[0]) === Infinity) {
    let cur = w;
    for (let i = 0; i < 10000; i++) { const nx = step(cur); if (match(nx, cur)) return nx; cur = nx; }
    err('LIMIT', 'no fixed point found');
  }
  const counts = cs.map(c => toInt(c, 'power count'));
  // 0.1.84 起官方把 ⁻¹ 让给了「秩」，逆运算改写成 f⍣¯1 —— 这里跟着认这一种写法。
  if (counts.length === 1 && counts[0] === -1) {
    const inv = invertFn(f, String(f.text || 'f') + '⍣¯1');
    return ctx.call(inv, a, w);
  }
  if (counts.some(c => c < 0)) unsupported('negative power counts (inverses)');
  const mx = Math.max(0, ...counts), hist = [w];
  if (mx > 100000) err('LIMIT', 'too many power iterations for the explainer');
  for (let i = 1; i <= mx; i++) hist.push(step(hist[i - 1]));
  if (!isArr(g)) return hist[counts[0]];
  return unifyNumeric(A(g.shape.slice(), counts.map(c => hist[c])));
}
function outerD(f, a, w, ctx) {
  if (!isArr(a) && !isArr(w)) return ctx.call(f, a, w);
  const as = ravelData(a), ws = ravelData(w), out = [];
  checkSize(as.length * ws.length);
  for (const x of as) for (const y of ws) out.push(ctx.call(f, x, y));
  return A([...shapeOf(a), ...shapeOf(w)], out, out.length ? undefined : emptyProto(() => new Ctx().call(f, protoOf(a), protoOf(w)), protoOf(w)));
}
function innerD(f, g, a, w, ctx) {
  const ra = rankOf(a), rw = rankOf(w);
  if (ra > 2 || rw > 2) unsupported('inner product beyond matrices');
  const av = isArr(a) ? a : vec([a]), wv = isArr(w) ? w : vec([w]);
  const rowsA = ra <= 1 ? [av.data] : rowsOf(av).rows;
  let colsW;
  if (rw <= 1) colsW = [wv.data];
  else { const [n, m] = wv.shape; colsW = Array.from({ length: m }, (_, j) => Array.from({ length: n }, (_, i) => wv.data[i * m + j])); }
  const res = [];
  for (const r of rowsA) for (const c of colsW) {
    const x = r.length === 1 && c.length !== 1 ? new Array(c.length).fill(r[0]) : r;
    const y = c.length === 1 && r.length !== 1 ? new Array(r.length).fill(c[0]) : c;
    if (x.length !== y.length) err('LENGTH', 'inner product needs matching lengths');
    res.push(foldItems(f, x.map((v, i) => ctx.call(g, v, y[i])), ctx));
  }
  const sh = [...(ra === 2 ? [av.shape[0]] : []), ...(rw === 2 ? [wv.shape[1]] : [])];
  return sh.length ? A(sh, res) : res[0];
}
function keyOp(f, a, w, ctx) {
  if (a === undefined) {
    const cs = needCells(w, '⌸'), u = uniqueCells(cs);
    const res = u.map(k => { const p = []; cs.forEach((c, i) => { if (match(c, k)) p.push(X(i)); }); return ctx.call(f, k, A([p.length], p, X(0))); });
    return assemble([u.length], res);
  }
  const ka = needCells(a, '⌸'), cw = needCells(w, '⌸');
  if (ka.length !== cw.length) err('LENGTH', 'key needs one key per major cell');
  const u = uniqueCells(ka);
  const res = u.map(k => ctx.call(f, k, cellsBack(w, cw.filter((_, i) => match(ka[i], k)))));
  return assemble([u.length], res);
}
// Under: positions, a mask function in brackets, a structural selection, or a bound arithmetic transform
const TAG = 'p';
function tagDeep(x, path) {
  if (isArr(x)) return A(x.shape.slice(), x.data.map((e, i) => tagDeep(e, [...path, i])), x.proto);
  return { t: TAG, path, v: x };
}
function setPath(x, path, val) {
  if (!path.length) return val;
  const [i, ...rest] = path, data = x.data.slice();
  data[i] = setPath(data[i], rest, val);
  return A(x.shape.slice(), data, x.proto);
}
function writeBack(sel, res, base) {
  if (sel && sel.t === TAG) return setPath(base, sel.path, res);
  if (sel && sel.t === 'pfill') return base;
  if (isArr(sel)) {
    if (!isArr(res) || res.data.length !== sel.data.length) {
      if (!isArr(res) && sel.data.length) { sel.data.forEach(s => { base = writeBack(s, res, base); }); return base; }
      err('LENGTH', 'under: the result must keep the shape of the selection');
    }
    sel.data.forEach((s, i) => { base = writeBack(s, res.data[i], base); });
  }
  return base;
}
const isTagLeaf = x => x && (x.t === TAG || x.t === 'pfill');
function pureSelection(x) { return isArr(x) ? x.data.every(pureSelection) : isTagLeaf(x); }
function invertBound(g) {
  // returns inverse JS fn or null
  if (g.boundTo && g.boundFn && g.boundFn.glyph) {
    const k = g.boundTo, fg = g.boundFn.glyph, P = prims;
    if (fg === '×') return y => P['÷'].dyad(y, k);
    if (fg === '+') return y => P['-'].dyad(y, k);
    if (fg === '-') return y => P['-'].dyad(k, y);
    if (fg === '÷') return y => P['÷'].dyad(k, y);
  }
  if (g.glyph === '-') return y => prims['-'].monad(y);
  if (g.glyph === '÷') return y => prims['÷'].monad(y);
  if (g.glyph === '⌽') return y => prims['⌽'].monad(y);
  if (g.glyph === '⊖') return y => prims['⊖'].monad(y);
  if (g.glyph === '⍉' ) return y => prims['⍉'].monad(y);
  return null;
}
function underOp(f, g, a, w, ctx) {
  const callF = s => (a === undefined ? ctx.call(f, undefined, s) : ctx.call(f, a, s));
  if (isArr(g) && g.shape.length === 1 && g.data.length === 1 && isFn(g.data[0])) {
    const mask = ctx.call(g.data[0], undefined, w);
    const flat = ravelData(w), m = ravelData(mask);
    if (m.length !== flat.length) err('LENGTH', 'the mask must match the argument');
    const idx = []; m.forEach((b, i) => { if (asBool(b, 'mask')) idx.push(i); });
    const sel = A([idx.length], idx.map(i => flat[i]), protoOf(w));
    const res = callF(sel);
    const rd = isArr(res) ? res.data : new Array(idx.length).fill(res);
    if (rd.length !== idx.length) err('LENGTH', 'under: the result must keep the shape of the selection');
    const data = flat.slice(); idx.forEach((p, k) => { data[p] = rd[k]; });
    return isArr(w) ? unifyNumeric(A(w.shape.slice(), data, w.proto), w) : data[0];
  }
  if (!isFn(g)) {
    const ps = ravelData(g);
    if (ps.some(p => !isNum(p))) unsupported('under with nested positions');
    if (!isArr(w) || w.shape.length === 0) err('RANK', 'under with positions needs an array');
    const cs = cells(w), idx = ps.map(p => wrapPos(toInt(p, 'position'), cs.length));
    const selCells = idx.map(i => cs[i]);
    const sel = isArr(g) ? (w.shape.length === 1 ? A(g.shape.slice(), selCells) : assemble(g.shape.slice(), selCells)) : selCells[0];
    const res = callF(sel);
    const out = cs.slice();
    const rc = isArr(g) ? (w.shape.length === 1 ? (isArr(res) ? res.data : new Array(idx.length).fill(res)) : cells(res)) : [res];
    idx.forEach((p, k) => { out[p] = rc[k]; });
    return unifyNumeric(cellsBack(w, out), w);
  }
  // structural selection: run g on a tagged copy
  let selT = null;
  const probe = new Ctx();
  try { selT = probe.call(g, undefined, tagDeep(w, [])); } catch (e) { selT = null; }
  if (selT !== null && !pureSelection(selT)) selT = null;
  const strip = x => (x && (x.t === TAG || x.t === 'pfill') ? x.v : isArr(x) ? A(x.shape.slice(), x.data.map(strip), x.proto && strip(x.proto)) : x);
  if (selT !== null) {
    const sel = ctx.call(g, undefined, w);
    const res = a === undefined ? ctx.call(f, undefined, sel) : ctx.call(f, ctx.call(g, undefined, a), sel);
    const mark = x => (x && x.t === TAG) || (isArr(x) && x.data.some(mark));
    if (!mark(selT)) return res;
    return unifyNumeric(writeBack(selT, res, w), w);
  }
  const inv = invertBound(g);
  if (!inv) unsupported('under with this transform');
  const gw = ctx.call(g, undefined, w);
  const r = a === undefined ? ctx.call(f, undefined, gw) : ctx.call(f, ctx.call(g, undefined, a), gw);
  return unifyNumeric(inv(r), w);
}
const OPS = {
  '/': (L) => { const f = asFn(L); if (f.constant) err('SYNTAX', 'reduce needs a function on its left; replicate is #'); return { monad: (w, c) => reduceLast(f, w, c), dyad: (a, w, c) => reduceLast(f, w, c, a) }; },
  '⌿': (L) => { const f = asFn(L); return { monad: (w, c) => reduceFirst(f, w, c), dyad: (a, w, c) => reduceFirst(f, w, c, a) }; },
  '\\': (L) => { const f = asFn(L); if (f.constant) err('SYNTAX', 'scan needs a function'); return { monad: (w, c) => scanLast(f, w, c), dyad: (a, w, c) => scanLast(f, w, c, a) }; },
  '⍀': (L) => { const f = asFn(L); return { monad: (w, c) => scanFirst(f, w, c), dyad: (a, w, c) => scanFirst(f, w, c, a) }; },
  '¨': (L) => { const f = asFn(L); return { monad: (w, c) => eachM(f, w, c), dyad: (a, w, c) => eachD(f, a, w, c) }; },
  '⍨': (L) => { if (!isFn(L)) return { monad: () => L, dyad: () => L }; return { monad: (w, c) => c.call(L, w, w), dyad: (a, w, c) => c.call(L, w, a) }; },
  '⊗': (L) => { const f = asFn(L); return { monad: () => unsupported('monadic outer product'), dyad: (a, w, c) => outerD(f, a, w, c) }; },
  '⌸': (L) => { const f = asFn(L); return { monad: (w, c) => keyOp(f, undefined, w, c), dyad: (a, w, c) => keyOp(f, a, w, c) }; },
  '∘': (L, Rr) => { const f = asFn(L), g = asFn(Rr); return { monad: (w, c) => c.call(f, undefined, c.call(g, undefined, w)), dyad: (a, w, c) => c.call(f, undefined, c.call(g, a, w)) }; },
  '⍥': (L, Rr) => { const f = asFn(L), g = asFn(Rr); return { monad: (w, c) => c.call(f, undefined, c.call(g, undefined, w)), dyad: (a, w, c) => { const gw = c.call(g, undefined, w), ga = c.call(g, undefined, a); return c.call(f, ga, gw); } }; },
  '↣': (L, Rr) => { const f = asFn(L), g = asFn(Rr); return { monad: (w, c) => c.call(g, f.constant ? L : c.call(f, undefined, w), w), dyad: (a, w, c) => c.call(g, f.constant ? L : c.call(f, undefined, a), w) }; },
  '↢': (L, Rr) => { const f = asFn(L), g = asFn(Rr); return { monad: (w, c) => c.call(f, w, g.constant ? Rr : c.call(g, undefined, w)), dyad: (a, w, c) => c.call(f, a, g.constant ? Rr : c.call(g, undefined, w)) }; },
  '⍣': (L, Rr) => { const f = asFn(L); return { monad: (w, c) => powerOp(f, Rr, w, c), dyad: (a, w, c) => powerOp(f, Rr, w, c, a) }; },
  '⍤': (L, Rr) => {
    const f = asFn(L);
    const spec = () => { if (isFn(Rr)) unsupported('rank with a function right operand'); return rankSpec(Rr); };
    return { monad: (w, c) => rankM(f, spec()[0], w, c), dyad: (a, w, c) => { const [, l, r] = spec(); return rankD(f, l, r, a, w, c); } };
  },
  '⊘': (L, Rr) => { const f = asFn(L), g = asFn(Rr); return { monad: (w, c) => c.call(f, undefined, w), dyad: (a, w, c) => c.call(g, a, w) }; },
  '@': (L, Rr) => { const f = asFn(L); return { monad: (w, c) => underOp(f, Rr, undefined, w, c), dyad: (a, w, c) => underOp(f, Rr, a, w, c) }; },
  '.': (L, Rr) => { const f = asFn(L), g = asFn(Rr); return { monad: () => unsupported('the determinant form f.g'), dyad: (a, w, c) => innerD(f, g, a, w, c) }; },
};
const MONOPS = '/⌿\\⍀¨⍨⊗⌸', DYOPS = '∘⍥↣↢⍣⍤⊘@.';
const FNGLYPHS = '+-×÷⌊⌈|*⍟π√!∨∧⊼⊽~=≠<≤>≥≡≢⍴,⍪⌽⊖⍉↑↓↕⊂⊆⊃⌷⍳↦⍸∊∪∩⍷⍋⍒#⊤⊥⊣⊢' + FNGLYPHS_EXTRA.join('');
const UNSUP_GLYPHS = { '⍭': 'primes (⍭)', '⨸': 'factors (⨸)', '⌻': 'polynomials (⌻)', '⌹': 'matrix division (⌹)', '⍎': 'execute (⍎)', '⍕': 'format (⍕)', ':': 'keys and records (:)', '⍠': 'the axis operator (⍠)', '⇄': 'minimize (⇄)', '∂': 'derivatives (∂)', '⍚': 'agenda (⍚)', '⌺': 'stencil (⌺)', '⍶': 'operator dfns (⍶)', '⍹': 'operator dfns (⍹)', '⍢': 'operator recursion (⍢)', '⎕': 'quad input/output (⎕)', '•': 'system functions (•)', '::': 'error guards (::)' };
// Planning (parse without evaluating) lets glyphs the model can't evaluate through as functions and operators
let LENIENT = false;
const PLAN_FNS = '⍭⨸⌻⌹⍎⍕:', PLAN_MOPS = '∂⇄', PLAN_DOPS = '⍠⍚⌺';
function primFn(g) {
  const p = prims[g];
  return mkFn(g, p.monad ? w => p.monad(w) : null, p.dyad ? (a, w) => p.dyad(a, w) : null, { glyph: g, prim: true });
}
const PRIMFN = {}; for (const g of FNGLYPHS) PRIMFN[g] = primFn(g);

// ---------- tokenizer ----------
const SUBS = '₀₁₂₃₄₅₆₇₈₉', SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/* 动词后面的字母下标（ₐ 小数个数、ₓ 整数个数…）是动词修饰记号，不是变量名。
   规划器只借它认形状，真正求值仍交真引擎；这里把它吸进前一个动词，不另立节点。 */
const LETTER_SUBS = 'ₐₓᵣⱼₑₛₕₚ';
/* 0.1.87 起官方换了写法：⌽₀ 取代 ⊖，ι/ρ/α/ω/⊛ 取代 ⍳/⍴/⍺/⍵/⍟。逐步面板内部仍用老写法，
   读进来时换名，span 的长度不变，红框才能对得准。 */
const GLYPH_ALIAS = { 'ι': '⍳', 'ρ': '⍴', 'α': '⍺', 'ω': '⍵', '⊛': '⍟', '◇': '⋄' };
const isLetter = c => /[A-Za-z∆⍙_]/.test(c) || (/\p{L}/u.test(c) && !/\p{Script=Han}/u.test(c) && !'⍺⍵∇⍬ₓᵣⱼₑₛₕₚᵀᵘˢπ'.includes(c));
function tokenize(cps, i0, close) {
  const toks = []; let i = i0, sp = false;
  const push = t => { t.sp = sp; sp = false; toks.push(t); };
  while (i < cps.length) {
    const c = cps[i];
    if (c === ' ' || c === '\t' || c === '\r') { sp = true; i++; continue; }
    /* ⁝ 三连点（tricolon，0.1.78 起的新写法，汉字「隔」）：把相邻两个 token 隔开，
       但不结束一段 run —— 相当于「隐形空格」。老模型没有它，读到就整句解析失败，
       逐步面板于是只能写「暂不可用」。这里只是跳过这个字、不设 sp，
       两边的 token 照样落在同一段 run 里。只影响逐步面板的结构解析，求值走真引擎。 */
    if (c === '⁝') { i++; continue; }
    if (c === '⍝') { while (i < cps.length && cps[i] !== '\n') i++; continue; }
    if (close && c === close) return { toks, end: i + 1 };
    if (c === ')' || c === ']' || c === '}') err('SYNTAX', `unexpected ${c}`);
    const s = i;
    if (c === '\n' || c === '⋄' || c === '◇' || c === '句') { push({ type: 'sep', nl: c === '\n', s, e: i + 1 }); i++; continue; }
    if (c === ';') { push({ type: 'semi', s, e: i + 1 }); i++; continue; }
    if (c === '?' || c === '若') { push({ type: 'pred', s, e: i + 1 }); i++; continue; }
    if (c === '←' || c === '是') { push({ type: 'assign', s, e: i + 1 }); i++; continue; }
    if (c === ':' && cps[i + 1] === ':') err('UNSUPPORTED', UNSUP_GLYPHS['::'] + " aren't covered by this explainer yet");
    if (/[0-9]/.test(c) || (c === '¯' && /[0-9.∞]/.test(cps[i + 1] || '')) || (c === '.' && /[0-9]/.test(cps[i + 1] || '') && (!toks.length || sp || ['fn', 'sep', 'assign'].includes(toks[toks.length - 1].type)))) {
      if (c === '¯' && cps[i + 1] === '∞') { push({ type: 'lit', value: F(-Infinity), s, e: i + 2 }); i += 2; continue; }
      let j = i, txt = '';
      const digits = () => { while (j < cps.length && /[0-9]/.test(cps[j])) txt += cps[j++]; };
      if (cps[j] === '¯') { txt += '-'; j++; }
      digits(); if (cps[j] === '.' && /[0-9]/.test(cps[j + 1] || '')) { txt += cps[j++]; digits(); }
      if (/[eEₑ]/.test(cps[j] || '') && /[0-9¯]/.test(cps[j + 1] || '') && (cps[j + 1] !== '¯' || /[0-9]/.test(cps[j + 2] || ''))) { j++; txt += 'e'; if (cps[j] === '¯') { txt += '-'; j++; } digits(); }
      let value;
      if (/[rᵣ]/.test(cps[j] || '') && /[0-9¯]/.test(cps[j + 1] || '')) {
        j++; let dt = ''; if (cps[j] === '¯') { dt = '-'; j++; } while (j < cps.length && /[0-9]/.test(cps[j])) dt += cps[j++];
        value = R(parseInt(txt, 10), parseInt(dt, 10));
      } else if (/[jJⱼ]/.test(cps[j] || '') && /[0-9¯]/.test(cps[j + 1] || '')) {
        if (!LENIENT) err('UNSUPPORTED', "complex numbers aren't covered by this explainer yet");
        j++; if (cps[j] === '¯') j++; while (j < cps.length && /[0-9.]/.test(cps[j])) j++;
        value = F(0);
      } else value = F(parseFloat(txt));
      if (cps[j] === 'ₓ' && /[0-9]/.test(cps[j + 1] || '')) err('SYNTAX', 'invalid exact numeric literal');
      if (cps[j] === 'ₓ') { j++; if (value.k === 'f') { if (!Number.isInteger(value.v)) err('DOMAIN', 'ₓ needs an integer'); value = X(value.v); } }
      else if ('ₛₕₚ'.includes(cps[j] || '\u0000')) { if (!LENIENT) err('UNSUPPORTED', "float widths aren't covered by this explainer yet"); j++; }
      push({ type: 'lit', value, s, e: j }); i = j; continue;
    }
    if (c === '∞') { push({ type: 'lit', value: F(Infinity), s, e: i + 1 }); i++; continue; }
    if (c === '⍬') { const t = { type: 'lit', value: A([0], [], F(0)), s, e: i + 1, zilde: true }; i++; if (cps[i] === 'ₓ') { t.value = A([0], [], X(0)); i++; t.e = i; } push(t); continue; }
    if (c === '"') {
      let j = i + 1, str = '';
      for (;;) { if (j >= cps.length) err('SYNTAX', 'unterminated string'); if (cps[j] === '"') { if (cps[j + 1] === '"') { str += '"'; j += 2; continue; } break; } str += cps[j++]; }
      const chars = Array.from(str).map(C);
      push({ type: 'lit', value: A([chars.length], chars, C(' ')), s, e: j + 1, str: true }); i = j + 1; continue;
    }
    if (c === "'") {
      if (cps[i + 1] === "'" && cps[i + 2] === "'") { push({ type: 'lit', value: C("'"), s, e: i + 3 }); i += 3; continue; }
      if (cps[i + 1] === "'") { push({ type: 'lit', value: A([0], [], C(' ')), s, e: i + 2, str: true }); i += 2; continue; }
      if (cps[i + 2] !== "'") err('SYNTAX', "a character literal holds one character, like 'a'");
      push({ type: 'lit', value: C(cps[i + 1]), s, e: i + 3 }); i += 3; continue;
    }
    if (c === '$') {
      const k = cps[i + 1];
      const map = { t: Bo(1), f: Bo(0), n: F(NaN) };
      if (k in map) { push({ type: 'lit', value: map[k], s, e: i + 2 }); i += 2; continue; }
      if (k === 'a') { const v = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ').map(C); push({ type: 'lit', value: A([26], v), s, e: i + 2, str: true }); i += 2; continue; }
      if (k === 'd') { const v = Array.from('0123456789').map(C); push({ type: 'lit', value: A([10], v), s, e: i + 2, str: true }); i += 2; continue; }
      if (LENIENT && /[a-z]/.test(k || '')) { push({ type: 'lit', value: F(0), s, e: i + 2 }); i += 2; continue; }
      err('UNSUPPORTED', `the constant $${k || ''} isn't covered by this explainer yet`);
    }
    if (c === '(' || c === '[' || c === '{') {
      const cl = { '(': ')', '[': ']', '{': '}' }[c];
      const r = tokenize(cps, i + 1, cl);
      const t = { type: { '(': 'paren', '[': 'brack', '{': 'brace' }[c], toks: r.toks, s, e: r.end };
      i = r.end;
      if (cps[i] === 'ₓ' && c !== '{') { t.exact = true; i++; t.e = i; }
      push(t); continue;
    }
    if (c === '⍺' || c === '⍵' || c === '∇') { push({ type: 'arg', v: c, s, e: i + 1 }); i++; continue; }
    if (SUBS.includes(c) || (c === '₋' && SUBS.includes(cps[i + 1] || '\u0000'))) {
      let j = i, neg = false, n = '';
      if (cps[j] === '₋') { neg = true; j++; }
      while (j < cps.length && SUBS.includes(cps[j])) n += SUBS.indexOf(cps[j++]);
      push({ type: 'sub', v: (neg ? -1 : 1) * parseInt(n, 10), s, e: j }); i = j; continue;
    }
    if (SUPS.includes(c) || c === '⁻') {
      let j = i, neg = false, n = '';
      if (cps[j] === '⁻') { neg = true; j++; }
      while (j < cps.length && SUPS.includes(cps[j])) n += SUPS.indexOf(cps[j++]);
      if (n === '') err('SYNTAX', 'a superscript needs digits');
      push({ type: 'sup', v: (neg ? -1 : 1) * parseInt(n, 10), s, e: j }); i = j; continue;
    }
    if (c === 'ᵀ') { push({ type: 'sup', v: 'T', s, e: i + 1 }); i++; continue; }
    /* 0.1.95 把“函数装箱”上标从 ᵘ 换成 ˢ。旧代码里的 ᵘ 也认，
       这样老的讲解/缓存不会突然打不开；新代码统一写 ˢ。 */
    if (c === 'ˢ' || c === 'ᵘ') { push({ type: 'sup', v: 'S', s, e: i + 1 }); i++; continue; }
    if (c === '⌽' && cps[i + 1] === '₀') { push({ type: 'fn', v: '⊖', s, e: i + 2 }); i += 2; continue; }
    if (GLYPH_ALIAS[c] && FNGLYPHS.includes(GLYPH_ALIAS[c])) { push({ type: 'fn', v: GLYPH_ALIAS[c], s, e: i + 1 }); i++; continue; }
    if (FNGLYPHS.includes(c)) { push({ type: 'fn', v: c, s, e: i + 1 }); i++; continue; }
    if (MONOPS.includes(c)) { push({ type: 'mop', v: c, s, e: i + 1 }); i++; continue; }
    if (DYOPS.includes(c)) { push({ type: 'dop', v: c, s, e: i + 1 }); i++; continue; }
    if (LENIENT && c === ':' && close === ']') err('UNSUPPORTED', 'keyed brackets');
    if (LENIENT && PLAN_FNS.includes(c)) { push({ type: 'fn', v: c, s, e: i + 1 }); i++; continue; }
    if (LENIENT && PLAN_MOPS.includes(c)) { push({ type: 'mop', v: c, s, e: i + 1 }); i++; continue; }
    if (LENIENT && PLAN_DOPS.includes(c)) { push({ type: 'dop', v: c, s, e: i + 1 }); i++; continue; }
    if (UNSUP_GLYPHS[c]) err('UNSUPPORTED', `${UNSUP_GLYPHS[c]} isn't covered by this explainer yet`);
    if (LETTER_SUBS.includes(c)) {
      /* 动词修饰下标：跟在动词/算子后面，规划器不当成名字。 */
      push({ type: 'mod', v: c, s, e: i + 1 });
      i++; continue;
    }
    if (isLetter(c)) {
      let j = i, name = '';
      while (j < cps.length) {
        if (cps[j] === '_' && j + 1 < cps.length && cps[j + 1] !== ' ') { name += '_' + cps[j + 1]; j += 2; while (j < cps.length && /[0-9]/.test(cps[j]) && /[0-9]/.test(cps[j - 1])) name += cps[j++]; continue; }
        if (isLetter(cps[j]) && cps[j] !== '_') { name += cps[j++]; continue; }
        break;
      }
      if (name === '') { name = '_'; j++; }
      push({ type: 'name', v: name, s, e: j }); i = j; continue;
    }
    err('SYNTAX', `unknown symbol ${c}`);
  }
  if (close) err('SYNTAX', `missing ${close}`);
  return { toks, end: i };
}

// ---------- environment ----------
class Env {
  constructor(parent) { this.vars = new Map(); this.parent = parent || null; }
  lookup(n) { for (let e = this; e; e = e.parent) if (e.vars.has(n)) return e.vars.get(n); return undefined; }
  has(n) { return this.lookup(n) !== undefined; }
  set(n, v) { this.vars.set(n, v); }
}

// ---------- parser ----------
// Node kinds: S (subject), F (function), M (monadic op), D (dyadic op)
const spanOf = toks => [Math.min(...toks.map(t => t.s)), Math.max(...toks.map(t => t.e))];
function splitTop(toks, type) { const parts = [[]]; for (const t of toks) { if (t.type === type) parts.push([]); else parts[parts.length - 1].push(t); } return parts; }
function cleanSeps(toks) { // drop newline separators that separate nothing
  const out = [];
  toks.forEach((t, i) => {
    if (t.type === 'sep' && t.nl) {
      const prev = out[out.length - 1], next = toks[i + 1];
      if (!prev || !next || ['sep', 'semi', 'pred'].includes(prev.type) || ['sep', 'semi', 'pred'].includes(next.type)) return;
    }
    out.push(t);
  });
  return out;
}
const isLitTok = t => t.type === 'lit';
function litStrandValue(ts) {
  if (ts.length === 1) return ts[0].value;
  const items = ts.map(t => t.value);
  return A([items.length], items);
}
function parseExpr(toks, env, P) {
  // 1. touching superscripts on literals, then literal strands
  let ts = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const nx = toks[i + 1];
    if (isLitTok(t) && nx && nx.type === 'sup' && !nx.sp && typeof nx.v === 'number') {
      ts.push(Object.assign({}, t, { value: perv2(power, t.value, F(nx.v)), e: nx.e })); i++; continue;
    }
    ts.push(t);
  }
  const merged = [];
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    if (isLitTok(t) && !t.script) {
      const group = [t];
      while (i + 1 < ts.length && isLitTok(ts[i + 1]) && ts[i + 1].sp) group.push(ts[++i]);
      if (group.length > 1) { merged.push({ type: 'strand', items: group, sp: group[0].sp, s: group[0].s, e: group[group.length - 1].e }); continue; }
    }
    merged.push(t);
  }
  // 2. runs
  let runs = [];
  for (const t of merged) { if (t.sp || !runs.length) runs.push([t]); else runs[runs.length - 1].push(t); }
  // scripts standing alone apply to the run before
  const r2 = [];
  for (const r of runs) {
    if (r2.length && r.every(t => t.type === 'sub' || t.type === 'sup')) { const prev = r2.pop(); r2.push([{ type: 'run', toks: prev, s: prev[0].s, e: prev[prev.length - 1].e }, ...r]); }
    else r2.push(r);
  }
  runs = r2;
  // 3. operator rules across runs
  const r3 = [];
  for (let i = 0; i < runs.length; i++) {
    let r = runs[i];
    if ((r[0].type === 'mop' || r[0].type === 'dop') && r3.length) {
      const prev = r3.pop();
      r = [{ type: 'run', toks: prev, s: prev[0].s, e: prev[prev.length - 1].e }, ...r];
    }
    while (r[r.length - 1].type === 'dop' && i + 1 < runs.length) {
      const nx = runs[++i];
      r = [...r, { type: 'run', toks: nx, s: nx[0].s, e: nx[nx.length - 1].e }];
    }
    r3.push(r);
  }
  const items = r3.map(r => (r.length === 1 ? tokNode(r[0], env, P) : runNode(r, env, P)));
  return bindItems(items, env, P);
}
function runNode(toks, env, P) {
  const items = [];
  for (let ti = 0; ti < toks.length; ti++) {
    const t = toks[ti];
    if (t.type === 'dop' && t.v === '.' && items.length && items[items.length - 1].kind === 'S' && toks[ti + 1] && toks[ti + 1].type === 'brack') {
      const prev = items.pop(), bt = toks[++ti], sel = bracketNode(bt, env, P);
      items.push({ k: 'call', fn: { k: 'prim', g: '⌷', kind: 'F', span: [t.s, t.e] }, left: sel, right: prev, kind: 'S', span: [prev.span[0], bt.e], dotIndex: true });
      continue;
    }
    if (t.type === 'dop' && t.v === '.' && items.length && items[items.length - 1].kind === 'S' && toks[ti + 1] && toks[ti + 1].type === 'name') err('UNSUPPORTED', "record fields (T.name) aren't covered by this explainer yet");
    if (t.type === 'mod') {
      /* 动词修饰下标吸进前一个节点，跨度一并拉长，红框才对得准。 */
      const prev = items[items.length - 1];
      if (prev) prev.span[1] = t.e;
      continue;
    }
    if (t.type === 'sub' || t.type === 'sup') {
      const prev = items[items.length - 1];
      if (!prev) err('SYNTAX', 'a script needs something before it');
      // After a function or operator, a superscript takes the whole function to its left, as a monadic operator does
      if (t.type === 'sup' && prev.kind !== 'S') { items.push({ k: 'supop', t, kind: 'M', g: 'sup', span: [t.s, t.e] }); continue; }
      items.pop();
      items.push(scriptNode(prev, t));
      continue;
    }
    items.push(tokNode(t, env, P));
  }
  const n = bindItems(items, env, P);
  return n;
}
function scriptNode(target, t) {
  const span = [target.span[0], t.e];
  if (t.type === 'sub') { if (target.kind !== 'S') err('SYNTAX', 'a subscript selects from an array'); return { k: 'sub', target, idx: t.v, kind: 'S', span }; }
  if (t.v === 'T') return { k: 'call', fn: { k: 'prim', g: '⍉', kind: 'F', span: [t.s, t.e] }, right: target, kind: target.kind === 'S' ? 'S' : err('SYNTAX', 'ᵀ transposes an array'), span, script: 'ᵀ' };
  if (t.v === 'S') {
    if (target.kind !== 'F') err('DOMAIN', 'ˢ makes a scalar that holds a function. Enclose a subject with ⊂');
    return { k: 'fnbox', fn: target, kind: 'S', span: [target.span[0], t.e], script: 'ˢ' };
  }
  if (target.kind === 'S') return { k: 'sup', target, pow: t.v, kind: 'S', span };
  if (target.kind === 'F' && t.v === -1) return { k: 'inverse', fn: target, kind: 'F', span };
  if (target.kind === 'F' && t.v < 0) err('UNSUPPORTED', 'inverse powers other than ⁻¹');
  if (target.kind === 'F') return { k: 'derived', op: '⍣', L: target, R: { k: 'lit', value: F(t.v), kind: 'S', span: [t.s, t.e] }, kind: 'F', span, script: true };
  err('SYNTAX', 'a superscript needs an array or a function before it');
}
function tokNode(t, env, P) {
  const span = [t.s, t.e];
  switch (t.type) {
    case 'lit': return { k: 'lit', value: t.value, kind: 'S', span };
    case 'strand': return { k: 'lit', value: litStrandValue(t.items), kind: 'S', span, strand: true };
    case 'fn': return { k: 'prim', g: t.v, kind: 'F', span };
    case 'mop': return { k: 'op', g: t.v, kind: 'M', span };
    case 'dop': return { k: 'op', g: t.v, kind: 'D', span };
    case 'run': return runNode(t.toks, env, P);
    case 'name': {
      const v = env.lookup(t.v);
      if (v === undefined) err('VALUE', `${t.v} has no value`);
      return { k: 'name', name: t.v, kind: isFn(v) ? 'F' : 'S', span };
    }
    case 'arg': {
      if (t.v === '∇') { if (!env.has('∇')) err('SYNTAX', '∇ is only for use inside a dfn'); return { k: 'name', name: '∇', kind: 'F', span }; }
      if (!env.has(t.v)) err('VALUE', `${t.v} is only for use inside a dfn`);
      return { k: 'name', name: t.v, kind: 'S', span };
    }
    case 'paren': {
      const toks = cleanSeps(t.toks);
      if (!toks.length) err('SYNTAX', 'empty parentheses');
      if (toks.some(x => x.type === 'sep')) {
        const rows = splitTop(toks, 'sep');
        if (rows[rows.length - 1].length === 0) rows.pop();
        return { k: 'rows', rows: rows.map(r => bracketRow(r, env, P)), kind: 'S', span, exact: t.exact };
      }
      const inner = parseStatement(toks, env, P);
      const node = Object.assign({}, inner, { span, paren: true });
      if (t.exact) return { k: 'exact', target: node, kind: 'S', span };
      return node;
    }
    case 'brack': return bracketNode(t, env, P);
    case 'brace': return { k: 'dfn', toks: t.toks, kind: 'F', span };
    case 'semi': err('SYNTAX', '; only separates items in brackets or bodies in a dfn');
    case 'pred': err('SYNTAX', '? only follows a predicate inside a dfn');
    case 'assign': err('SYNTAX', 'unexpected ←');
    case 'sep': err('SYNTAX', 'unexpected ⋄');
  }
  err('SYNTAX', 'unexpected token');
}
function bracketRow(toks, env, P) { // items of one row of a bracket list
  if (!toks.length) return [];
  if (toks.some(t => t.type === 'semi')) return splitTop(toks, 'semi').map(p => { if (!p.length) err('SYNTAX', 'empty item in brackets'); return parseStatement(p.map((t, i) => (i === 0 ? Object.assign({}, t, { sp: false }) : t)), env, P); });
  const items = [];
  for (const t of toks) { if (t.sp || !items.length) items.push([t]); else items[items.length - 1].push(t); }
  return items.map(r => (r.length === 1 ? tokNode(Object.assign({}, r[0], { sp: false }), env, P) : runNode(r, env, P)));
}
function bracketNode(t, env, P) {
  const toks = cleanSeps(t.toks), span = [t.s, t.e];
  if (toks.some(x => x.type === 'semi' && false)) return null;
  if (toks.some(x => x.type === 'lit' && false)) return null;
  // records are not supported
  const hasSep = toks.some(x => x.type === 'sep');
  const rows = hasSep ? splitTop(toks, 'sep') : [toks];
  let trailing = false;
  if (hasSep && rows[rows.length - 1].length === 0) { rows.pop(); trailing = true; }
  const parsed = rows.map(r => bracketRow(r, env, P));
  return { k: 'brack', rows: parsed, multi: hasSep, kind: 'S', span, exact: t.exact };
}
function bindItems(items, env, P) {
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.kind === 'M' || it.kind === 'D') {
      const L = out.pop();
      if (!L) err('SYNTAX', `${it.g} needs an operand on its left`);
      if (L.kind !== 'F' && L.kind !== 'S') err('SYNTAX', `${it.g} needs a function or array on its left`);
      if (it.k === 'supop') { out.push(scriptNode(L, it.t)); continue; }
      if (it.kind === 'M') { out.push({ k: 'derived', op: it.g, L, kind: 'F', span: [L.span[0], it.span[1]], opSpan: it.span }); continue; }
      const Rn = items[++i];
      if (!Rn) err('SYNTAX', `${it.g} needs an operand on its right`);
      if (Rn.kind !== 'F' && Rn.kind !== 'S') err('SYNTAX', `${it.g} needs a function or array on its right`);
      out.push({ k: 'derived', op: it.g, L, R: Rn, kind: 'F', span: [L.span[0], Rn.span[1]], opSpan: it.span });
      continue;
    }
    out.push(it);
  }
  if (!out.length) err('SYNTAX', 'empty expression');
  const last = out[out.length - 1];
  if (last.kind === 'F') return buildTrain(out);
  return buildExpr(out);
}
function buildTrain(items) {
  const parts = [];
  for (let j = items.length - 1; j >= 0; j--) {
    const it = items[j];
    if (it.kind === 'S') {
      const nx = parts[0];
      if (!nx || nx.kind !== 'F') err('SYNTAX', 'two arrays side by side in a train');
      parts[0] = { k: 'bound', subj: it, fn: nx, kind: 'F', span: [it.span[0], nx.span[1]], bound: true };
    } else parts.unshift(it);
  }
  if (parts.length === 1) return parts[0];
  let T = parts[parts.length - 1], i = parts.length - 2;
  while (i >= 0) {
    const p = parts[i];
    if (p.bound || i === 0) { T = { k: 'atop', f: p, g: T, kind: 'F', span: [p.span[0], T.span[1]] }; i--; }
    else { const l = parts[i - 1]; T = { k: 'fork', l, m: p, r: T, kind: 'F', span: [l.span[0], T.span[1]] }; i -= 2; }
  }
  return T;
}
function buildExpr(items) {
  // 函数标量既能当“数据”被 ≡/ρ 检查，也能像函数一样直接吃右边的参数：
  //   +ˢ 1  → 先把 + 装进盒子，再对 1 调用（官方给 1）
  // 最左边是 fnbox、右边全是数据时，按调用处理，别误并成一条 strand。
  if (items.length > 1 && items[0].k === 'fnbox' && items.slice(1).every(it => it.kind === 'S')) {
    const right = items.length === 2 ? items[1] : { k: 'strand', items: items.slice(1), kind: 'S', span: [items[1].span[0], items[items.length - 1].span[1]] };
    return { k: 'call', fn: items[0], right, kind: 'S', span: [items[0].span[0], right.span[1]] };
  }
  let i = items.length - 1, j = i;
  while (j - 1 >= 0 && items[j - 1].kind === 'S') j--;
  let val = j === i ? items[i] : { k: 'strand', items: items.slice(j, i + 1), kind: 'S', span: [items[j].span[0], items[i].span[1]] };
  i = j - 1;
  while (i >= 0) {
    const f = items[i];
    if (f.kind !== 'F' && f.k !== 'fnbox') err('SYNTAX', 'these parts do not bind');
    if (i - 1 >= 0 && items[i - 1].kind === 'S') {
      const l = items[i - 1];
      val = { k: 'call', fn: f, left: l, right: val, kind: 'S', span: [l.span[0], val.span[1]] }; i -= 2;
    } else { val = { k: 'call', fn: f, right: val, kind: 'S', span: [f.span[0], val.span[1]] }; i -= 1; }
    if (i >= 0 && items[i].kind === 'S') {
      let k = i; while (k - 1 >= 0 && items[k - 1].kind === 'S') k--;
      val = { k: 'strand', items: [...items.slice(k, i + 1), val], kind: 'S', span: [items[k].span[0], val.span[1]] };
      i = k - 1;
    }
  }
  return val;
}
function parseStatement(toks, env, P) {
  toks = toks.filter(t => !(t.type === 'arg' && t.v === '⍺' && !env.has('⍺') && !(P && P.allowAlphaAssign)));
  const ai = toks.findIndex(t => t.type === 'assign');
  if (ai >= 0) {
    const target = toks.slice(0, ai), rest = toks.slice(ai + 1);
    if (target.length === 1 && (target[0].type === 'name' || (target[0].type === 'arg' && target[0].v === '⍺'))) {
      if (!rest.length) err('SYNTAX', 'nothing to assign');
      const value = parseStatement(rest.map((t, i) => (i === 0 ? Object.assign({}, t, { sp: false }) : t)), env, P);
      const name = target[0].type === 'name' ? target[0].v : '⍺';
      // record the kind so later statements parse correctly
      return { k: 'assign', name, value, kind: value.kind, span: [target[0].s, value.span[1]] };
    }
    if (target.length && target[0].type === 'brack') err('UNSUPPORTED', "destructuring assignment isn't covered by this explainer yet");
    err('UNSUPPORTED', 'this kind of assignment (modified or selective) isn\'t covered by this explainer yet');
  }
  if (!toks.length) err('SYNTAX', 'empty statement');
  const first = Object.assign({}, toks[0], { sp: false });
  return parseExpr([first, ...toks.slice(1)], env, P);
}

// ---------- evaluator ----------
function nodeText(node, P) { return P.cps.slice(node.span[0], node.span[1]).join(''); }
function exactify(v) {
  if (isNum(v)) { if (v.k === 'f') { if (!Number.isInteger(v.v)) err('DOMAIN', 'ₓ needs integers'); return X(v.v); } return v; }
  if (isArr(v)) return A(v.shape.slice(), v.data.map(exactify), v.proto && exactify(v.proto));
  return v;
}
function evalS(node, env, ctx, P) {
  switch (node.k) {
    case 'lit': return node.value;
    case 'name': return env.lookup(node.name);
    case 'assign': {
      if (node.name === '⍺' && env.has('⍺') && env.vars.has('⍺')) return env.lookup('⍺');
      const v = node.kind === 'F' ? evalF(node.value, env, ctx, P) : evalS(node.value, env, ctx, P);
      env.set(node.name, v);
      return v;
    }
    case 'strand': {
      const vals = []; for (let i = node.items.length - 1; i >= 0; i--) vals.unshift(evalS(node.items[i], env, ctx, P));
      return A([vals.length], vals);
    }
    case 'call': {
      const w = evalS(node.right, env, ctx, P);
      const f = evalF(node.fn, env, ctx, P);
      const a = node.left ? evalS(node.left, env, ctx, P) : undefined;
      return ctx.call(f, a, w, node);
    }
    case 'sub': {
      const v = evalS(node.target, env, ctx, P);
      return prims['⌷'].dyad(F(node.idx), v);
    }
    case 'sup': {
      const v = evalS(node.target, env, ctx, P);
      return perv2(power, v, F(node.pow));
    }
    case 'fnbox': {
      const f = evalF(node.fn, env, ctx, P);
      return { t: 'fb', fn: f, text: nodeText(node, P) };
    }
    case 'exact': return exactify(evalS(node.target, env, ctx, P));
    case 'brack': {
      const rowVals = node.rows.map(r => r.map(it => (it.kind === 'F' ? evalF(it, env, ctx, P) : evalS(it, env, ctx, P))));
      let v;
      if (!node.multi) v = A([rowVals[0].length], rowVals[0], rowVals[0].length ? undefined : F(0));
      else {
        const rowsV = rowVals.map(r => (r.length === 1 ? r[0] : A([r.length], r)));
        v = assemble([rowsV.length], rowsV.map(x => (isArr(x) && x.shape.length === 0 ? x.data[0] : x)));
        if (!isArr(v) || v.shape.length === 0) v = A([1], [v]);
      }
      return node.exact ? exactify(v) : v;
    }
    case 'rows': {
      const rowsV = node.rows.map(r => { const vals = r.map(it => evalS(it, env, ctx, P)); return A([vals.length], vals); });
      const v = A([rowsV.length], rowsV);
      return node.exact ? exactify(v) : v;
    }
  }
  if (node.kind === 'F') return evalF(node, env, ctx, P);
  err('SYNTAX', 'cannot evaluate this');
}
function evalF(node, env, ctx, P) {
  const text = nodeText(node, P);
  switch (node.k) {
    case 'prim': return PRIMFN[node.g];
    case 'fnbox': return evalF(node.fn, env, ctx, P);   // 当函数用：掏出盒子里那个函数
    case 'name': return env.lookup(node.name);
    case 'assign': { const f = evalF(node.value, env, ctx, P); env.set(node.name, f); return f; }
    case 'derived': {
      const R = node.R ? (node.R.kind === 'F' ? evalF(node.R, env, ctx, P) : evalS(node.R, env, ctx, P)) : undefined;
      const L = node.L.kind === 'F' ? evalF(node.L, env, ctx, P) : evalS(node.L, env, ctx, P);
      const impl = OPS[node.op](L, R);
      return mkFn(text, impl.monad, impl.dyad, { op: node.op, L, R, derived: true });
    }
    case 'bound': {
      const f = evalF(node.fn, env, ctx, P), s = evalS(node.subj, env, ctx, P);
      return mkFn(text, (w, c) => c.call(f, s, w), () => err('SYNTAX', `${text} is bound to a left argument, so it takes only one argument`), { boundTo: s, boundFn: f, bound: true });
    }
    case 'atop': {
      const g = evalF(node.g, env, ctx, P), f = evalF(node.f, env, ctx, P);
      return mkFn(text, (w, c) => c.call(f, undefined, c.call(g, undefined, w)), (a, w, c) => c.call(f, undefined, c.call(g, a, w)), { train: 'atop', parts: [f, g] });
    }
    case 'fork': {
      const r = evalF(node.r, env, ctx, P), m = evalF(node.m, env, ctx, P), l = node.l.kind === 'F' ? evalF(node.l, env, ctx, P) : asFn(evalS(node.l, env, ctx, P));
      return mkFn(text, (w, c) => { const rv = c.call(r, undefined, w); const lv = c.call(l, undefined, w); return c.call(m, lv, rv); },
        (a, w, c) => { const rv = c.call(r, a, w); const lv = c.call(l, a, w); return c.call(m, lv, rv); }, { train: 'fork', parts: [l, m, r] });
    }
    case 'dfn': return makeDfn(node, env, P, text);
    case 'inverse': { const f = evalF(node.fn, env, ctx, P); return invertFn(f, text); }
  }
  if (node.paren && node.kind === 'F') return evalF(Object.assign({}, node, { paren: false }), env, ctx, P);
  err('SYNTAX', 'expected a function');
}
function makeDfn(node, defEnv, P, text) {
  const toks = cleanSeps(node.toks);
  if (toks.some(t => t.type === 'name' && false)) return null;
  const bodies = splitTop(toks, 'semi');
  const self = mkFn(text, null, null, { dfn: true });
  const run = (a, w, ctx) => {
    const env = new Env(defEnv);
    env.set('⍵', w); if (a !== undefined) env.set('⍺', a); env.set('∇', self);
    for (const body of bodies) {
      // statements separated by ⋄; a statement may be followed by ? (predicate)
      const parts = []; let cur = [];
      for (const t of body) { if (t.type === 'sep') { parts.push({ toks: cur, pred: false }); cur = []; } else if (t.type === 'pred') { parts.push({ toks: cur, pred: true }); cur = []; } else cur.push(t); }
      parts.push({ toks: cur, pred: false });
      let result, failed = false;
      for (const p of parts) {
        if (!p.toks.length) continue;
        const isAlphaDefault = p.toks[0].type === 'arg' && p.toks[0].v === '⍺' && p.toks[1] && p.toks[1].type === 'assign';
        if (isAlphaDefault && env.vars.has('⍺')) continue;
        const n = parseStatement(p.toks, env, Object.assign({}, P, { allowAlphaAssign: isAlphaDefault }));
        const v = n.kind === 'F' && n.k !== 'assign' ? evalF(n, env, ctx, P) : evalS(n, env, ctx, P);
        if (p.pred) {
          if (!isUnit(v)) err('LENGTH', 'a predicate requires a Boolean singleton');
          const b = unitItem(v);
          if (!isNum(b) || ![0, 1].includes(nv(b))) err('DOMAIN', 'a predicate must give a Boolean');
          if (!nv(b)) { failed = true; break; }
        } else result = v;
      }
      if (!failed) return result;
    }
    err('DOMAIN', 'no body of the dfn applied');
  };
  self.monad = (w, ctx) => run(undefined, w, ctx);
  self.dyad = (a, w, ctx) => run(a, w, ctx);
  return self;
}

// ---------- program ----------
function runProgram(src, opts) {
  opts = opts || {};
  const cps = Array.from(src);
  const P = { cps };
  const ctx = new Ctx();
  const env = opts.env || new Env();
  const results = [];
  let tok;
  try { tok = tokenize(cps, 0, null).toks; } catch (e) { return { error: e, results, ctx, cps }; }
  const stmts = splitTop(cleanSeps(tok), 'sep').filter(s => s.length);
  for (const st of stmts) {
    let node;
    try {
      node = parseStatement(st, env, P);
      const v = node.kind === 'F' && node.k !== 'assign' ? evalF(node, env, ctx, P) : evalS(node, env, ctx, P);
      results.push({ node, value: v, shy: node.k === 'assign', span: spanOf(st) });
    } catch (e) {
      if (!(e instanceof BplError)) {
        const be = new BplError(e instanceof RangeError ? 'LIMIT' : 'INTERNAL', e instanceof RangeError ? 'recursion too deep for the explainer' : String(e.message || e));
        be.span = node ? node.span : spanOf(st);
        return { error: be, results, ctx, cps, env };
      }
      if (!e.span) e.span = node ? node.span : spanOf(st);
      return { error: e, results, ctx, cps, env };
    }
  }
  return { results, ctx, cps, env };
}
// ---------- planning: the structure of a program without running it ----------
// Each statement's parse tree, with names given placeholder values of the kind their assignment gives them, so later
// statements parse as BPL would. Real BPL then supplies the values.
const PLAN_FN = mkFn('f', w => w, (a, w) => w), PLAN_ARR = A([0], [], F(0));
function planProgram(src, arrays, funcs) {
  const cps = Array.from(src), P = { cps, plan: true };
  LENIENT = true;
  try {
    const tok = tokenize(cps, 0, null).toks;
    const stmts = splitTop(cleanSeps(tok), 'sep').filter(s => s.length);
    const env = new Env(), nodes = [];
    for (const name of arrays || []) env.set(name, PLAN_ARR);   // names the caller provides, such as Dotfield's t and ⍵
    for (const name of funcs || []) env.set(name, PLAN_FN);     // 已定义的函数名要当函数解析，否则「名字 参数」会被当成一个数组
    for (const st of stmts) {
      const node = parseStatement(st, env, P);
      nodes.push({ node, span: spanOf(st) });
      if (node.k === 'assign') env.set(node.name, node.kind === 'F' ? PLAN_FN : PLAN_ARR);
    }
    return { nodes, cps };
  } catch (e) {
    return { error: e instanceof BplError ? e : new BplError('INTERNAL', String(e.message || e)), cps };
  } finally { LENIENT = false; }
}
// Every function call in a plan, in the order BPL runs them: statements in order, and within one, right to left
function planCalls(plan) {
  const out = [];
  const isNode = n => n && typeof n === 'object' && !Array.isArray(n) && Array.isArray(n.span) && typeof n.k === 'string' && n.kind;
  const kidsOf = n => {
    const kids = [];
    const add = v => { if (Array.isArray(v)) v.forEach(add); else if (isNode(v)) kids.push(v); };
    for (const key of Object.keys(n)) if (!['span', 'opSpan', 'value', 'toks', 't'].includes(key)) add(n[key]);
    return kids.sort((a, b) => b.span[0] - a.span[0]);
  };
  const visit = n => {
    if (!isNode(n) || n.k === 'dfn') return;
    if (n.k === 'assign') { visit(n.value); return; }   // kidsOf skips `value`, which literals use for their number
    kidsOf(n).forEach(visit);
    if (n.k === 'call') out.push(n);
  };
  for (const { node } of plan.nodes || []) visit(node);
  return out;
}
function evaluate(src) { // convenience: display text of last value or error text
  const r = runProgram(src);
  if (r.error) return { error: r.error, text: r.error.kind + ' ERROR: ' + r.error.message };
  const shown = r.results.filter(x => !x.shy);
  const last = shown[shown.length - 1];
  return { value: last && last.value, text: shown.map(x => display(x.value)).join('\n'), run: r };
}

// ---------- inverses (⁻¹) for arithmetic and circular functions ----------
const PI1 = x => F(nv(needNum(x, 'π')) / Math.PI);
const P2 = (g, a, w) => prims[g].dyad(a, w), P1 = (g, w) => prims[g].monad(w);
const MONAD_INV = {
  '+': w => P1('+', w), '-': w => P1('-', w), '÷': w => P1('÷', w), '*': w => P1('⍟', w), '⍟': w => P1('*', w),
  '√': w => P2('×', w, w), 'π': w => perv1(PI1, w), '⊼': w => P1('√', w), '⊽': w => P2('÷', w, F(2)),
  '≤': w => P1('≥', w), '≥': w => P1('≤', w), '~': w => P1('~', w), '⌽': w => P1('⌽', w), '⊖': w => P1('⊖', w),
  '⍉': w => P1('⍉', w), '⊢': w => w, '⊣': w => w,
};
const DYAD_INV = { // X f⁻¹ Y solves X f Z = Y for Z
  '+': (a, w) => P2('-', w, a), '-': (a, w) => P2('-', a, w), '×': (a, w) => P2('÷', w, a), '÷': (a, w) => P2('÷', a, w),
  '*': (a, w) => P2('⍟', a, w), '⍟': (a, w) => P2('*', a, w), '√': (a, w) => P2('*', w, a), 'π': (a, w) => P2('π', a, w),
  '○': (a, w) => perv2(circularInverse, a, w), '⌽': (a, w) => P2('⌽', P1('-', a), w), '⊖': (a, w) => P2('⊖', P1('-', a), w),
};
const AFTER_INV = { // (f↢k)⁻¹ Y solves Z f k = Y for Z
  '+': (k, w) => P2('-', w, k), '-': (k, w) => P2('+', w, k), '×': (k, w) => P2('÷', w, k), '÷': (k, w) => P2('×', w, k), '*': (k, w) => P2('√', k, w),
};
const cantInvert = f => unsupported(`inverting ${f.text}`);
function inverseParts(f) { // {monad, dyad} plain functions (a, w) without ctx
  if (f.prim) {
    const m = MONAD_INV[f.glyph], d = DYAD_INV[f.glyph];
    return { monad: m ? (w => m(w)) : null, dyad: d ? ((a, w) => d(a, w)) : null };
  }
  if (f.bound && f.boundFn.prim && DYAD_INV[f.boundFn.glyph]) { const k = f.boundTo, d = DYAD_INV[f.boundFn.glyph]; return { monad: w => d(k, w), dyad: null }; }
  if (f.derived && f.op === '↣' && !isFn(f.L) && isFn(f.R) && f.R.prim && DYAD_INV[f.R.glyph]) { const k = f.L, d = DYAD_INV[f.R.glyph]; return { monad: w => d(k, w), dyad: null }; }
  if (f.derived && f.op === '↢' && !isFn(f.R) && isFn(f.L) && f.L.prim && AFTER_INV[f.L.glyph]) { const k = f.R, d = AFTER_INV[f.L.glyph]; return { monad: w => d(k, w), dyad: null }; }
  if ((f.derived && f.op === '∘') || f.train === 'atop') {
    const [outer, inner] = f.derived ? [f.L, f.R] : f.parts;
    const o = inverseParts(outer), i = inverseParts(inner);
    if (o.monad && i.monad) return { monad: w => i.monad(o.monad(w)), dyad: null };
  }
  return { monad: null, dyad: null };
}
function invertFn(f, text) {
  const { monad, dyad } = inverseParts(f);
  if (!monad && !dyad) cantInvert(f);
  return mkFn(text, monad ? (w => monad(w)) : () => cantInvert(f), dyad ? ((a, w) => dyad(a, w)) : () => cantInvert(f), { inverseOf: f });
}
return { runProgram, evaluate, planProgram, planCalls, display, source, tokenize, BplError, Env, Ctx, isArr, isNum, isChr, isFn, F, X, Bo, C, A, vec, nv, match, prims, PRIMFN, FNGLYPHS, MONOPS, DYOPS, fmtNum };
})();

/* AoC · 逐步执行面板
   把 dotfield_zh 里的「一句一组、红色方块一点点长大」原样搬到 AoC 的结果卡里。
   真正算值仍然走 AoC 自己的 BPL WASM；这里只负责逐步展开、排版和点阵图。 */
window.AOC_STEP = (() => {
  'use strict';
  /* 文件自己的版本号：徽章读这个，才能分辨「URL 是新的、文件是旧的」。
     0.1.205 起只管一期「试算树」；二期「拼装建议」按用户要求撤掉。
     0.1.207 起试算树的样值按体里的算子挑；0.1.208 起内层 { … } 折成一片；0.1.209 起带若的只判一次、只摊走的那一支；0.1.210 起递归那一处折成一片标 ↻（见 tree_view.js 的样值表）。
     0.1.228 起试算树的样值可以自己填：卡上两个小框（吃哪个参数才给哪个框）+「试算一次」，
     填坏了退回自动挑的那组并说明原因；每张卡按源码记住自己那组，刷新不重置。
     0.1.229 起没起名字的花括号函数（含尾巴带实参的 `{ … } 1 2 3`）也挂结构：
     树画不了就给骨架，一句一个盒子。
     0.1.230 起引擎的英文报错底下补一句人话（kb/err_hint.js）：串不能赋值、名字还没定义，
     都说清楚该改成什么写法，不再一句「可能这一格没跑过」糊过去。
     0.1.231 起借会话算完会把「自己吃自己」的赋值写回去（`a 是 a 加 3`），
     开一次面板不再让 a 偷偷 +3；这一格刚跑过就直接读会话里的结果。
     0.1.232 起不再借用户的会话：面板自己 import 一份引擎（?drill=1）当「演练会话」，
     每展开一次就从这一格之前重放一遍再算——a 是 10，那 `a 是 a 加 3` 永远是 13，
     开几次都一样；顺手把修改赋值（`a加←3`、`s连"d"`）的显示值改成「左边那个变量跑完是多少」。
     0.1.237 起结构/骨架解析也认汉字别名：分句符 句、赋值 是、条件 若 与 ◇/←/? 同等看待，
     全汉字写法的代码块不再丢骨架图。
     0.1.238 起多句花括号体（体内用 句/◇ 隔开两句以上）按左到右逐句出步骤，
     末句的值作为整个函数的结果；其余既有写法照旧走老规划，行为不动。
     0.1.239 起花括号函数自己带的实参优先：`{乙乘2}3`、`2{甲加乙}3` 的试算树
     直接拿这一行的实参画（先核一遍值，对得上才用），没有再挑样值。
     0.1.242 起「看值」不再顺手改账：整行先跑一遍拿末值、再逐句重放，
     跑完立刻把这一行开始前的样子摆回去；读回名字、取显示文本也都是“白看”，
     看完摆回原样——`aa加是乙` 那种修改赋值连看两次会变成 13，就是这条账没记。
     另外修改赋值那一句会把「aa：3 → 8」写出来，不只给一个“加进去的 5”。
     0.1.241 起多句花括号体也「带数据」：逐句真跑的值摆成一棵树，遍 的那句展开到
     每一遍（喂了什么、交回什么、被写的名字怎么走），不再只描一段骨架。
     0.1.240 起修两处：① 逐句单跑替实参时只替最外层，嵌套花括号里的甲/乙 是它自己的参数，
     不能换成外层实参（`{s加是乙}遍1 2 3` 以前被替成“每遍加整条数列”，s 最后长成 3 6 9）；
     ② 这一句是 遍 就一遍一遍重放，把被写的名字逐遍的值写出来（s：1 → 3 → 6），
     不再只给一句“3 个 [1, 2, 3]”让人自己猜。
     0.1.252 起自呼的链也认 循（⍢）：递 一轮只换乙，循 连操作数一起重新递进去，
     链上一样一轮一行写清「乙 = 几：几 乘 几 = 几」，两种自呼共用一张结构树。
     0.1.254 起只写了函数、没跟调用的那一行，骨架尾巴直说为什么没有「每轮」，
     并给出写法：调用跟定义同一行、中间隔一个 ◇，再整行展开就有链。
     0.1.255 起没名字的花括号函数也认「左操作数在外头」（`加{…} 3`）：每轮要重算的
     那句话拿「左操作数 + 花括号」拼出来，跟起了名字的写法一样出全链。 */
  const VER = '0.1.256';

  const Bi = () => window.AOC_BILINGUAL;
  const BPL = () => window.BPL_LITE;
  let cfg = { getModule: null, getSeed: null, prefix: '', version: '', getTrace: null, getStateSeq: null,
    getLiveSession: null, rowLive: null, afterLive: null };
  /* 前面的代码重放一遍要多久，超过这个数就不现场算了：
     直接用 Run 时记下的那一行（trace），面板秒开。 */
  const TRACE_PREFIX_MS = 150;
  /* 另一道闸：这一行本身就贵（>0.8 秒），现场拆每一步只会更贵。 */
  const TRACE_CHUNK_MS = 800;
  const secs = ms => (Number(ms) || 0) / 1000;
  /* 引擎把函数值交给 JS 时一定报这句。这不是“算错了”，而是“这一句算出来的是一个动作”。
     碰见它就别当错误写出来，前后都得当成函数处理。 */
  const FN_CROSS = /cross into JavaScript|can't cross/i;
  const isFnCross = msg => FN_CROSS.test(String(msg || ''));
  const configure = c => { cfg = Object.assign(cfg, c || {}); };

  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const note = text => h('div', { class: 'stepNote' }, text);

  /* ── 试算样值：自己填的那组要记住 ──
     每张卡按「这一行的源码」记一份，代码改了 key 就换了，旧样值不会串到新函数上
     （按行号记的话，上面插一行、删一行就全串位了）。
     存的是 { l, r } 一对（不吃左边就存 null），刷新页面照旧。 */
  const probeKey = raw => {
    const s = String(raw || '').replace(/\s+/g, ' ');
    let a = 2166136261, b = 0;
    for (let i = 0; i < s.length; i++) {
      a = ((a ^ s.charCodeAt(i)) * 16777619) >>> 0;
      b = ((b * 131) + s.charCodeAt(i)) >>> 0;
    }
    return 'aoc.probe.' + a.toString(36) + '.' + b.toString(36) + '.' + s.length;
  };
  const sampleLoad = key => {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  };
  const sampleStore = (key, val) => {
    try { if (val == null) localStorage.removeItem(key); else localStorage.setItem(key, val); } catch (e) {}
  };

  /* ── 值 → 形状 / 点阵 ───────────────────────────────────────── */
  function itemsOf(v) {
    if (typeof v === 'number') return { shape: [], items: [v] };
    if (typeof v === 'boolean' || typeof v === 'bigint') return { shape: [], items: [Number(v)] };
    if (typeof v === 'string') return { shape: [Array.from(v).length], items: Array.from(v) };
    if (v && Array.isArray(v.shape) && v.data != null) {
      const d = v.data;
      const items = ArrayBuffer.isView(d) ? Array.from(d, Number)
        : Array.from(d, e => (typeof e === 'boolean' || typeof e === 'bigint' ? Number(e) : e));
      return { shape: v.shape.map(Number), items };
    }
    return { shape: [], items: [null] };
  }
  /* 值有多大：只用来决定“要不要走昂贵路线”，数到上限就停。
     真正去数 200 万项本身就要几十毫秒，所以看到超长数组直接判大。 */
  const MAX_ITEMS = 20000;
  function itemCount(v, cap) {
    let n = 0;
    const walk = x => {
      if (n > cap) return;
      if (Array.isArray(x) || ArrayBuffer.isView(x)) {
        if (x.length > cap) { n = cap + 1; return; }
        for (const y of x) { walk(y); if (n > cap) return; }
        return;
      }
      if (x && typeof x === 'object' && Array.isArray(x.shape) && x.data != null) {
        n += x.shape.reduce((a, b) => a * b, 1) || 1;
        return;
      }
      n++;
    };
    walk(v);
    return n;
  }
  /* 项数不多也可能很长：`全串` 是一个值、1500 万个字符。
     项数管不住的，用字符数再兜一道，只数到上限就停。 */
  const MAX_CHARS = 20000;
  function charCount(v, cap) {
    let n = 0;
    const walk = x => {
      if (n > cap) return;
      if (typeof x === 'string') { n += x.length; return; }
      if (x == null || typeof x !== 'object') { n += 1; return; }
      if (Array.isArray(x) || ArrayBuffer.isView(x)) {
        for (const y of x) { walk(y); if (n > cap) return; }
        return;
      }
      if (Array.isArray(x.shape) && x.data != null) { walk(x.data); return; }
      n += 1;
    };
    walk(v);
    return n;
  }
  /* 大了就不画点阵、不取引擎显示文本、不做“展开”：
     这些路每一层都会把整份数据复制一遍，2M 项时单个动作就要几百毫秒。 */
  const tooBig = v => v !== undefined && (itemCount(v, MAX_ITEMS) > MAX_ITEMS || charCount(v, MAX_CHARS) > MAX_CHARS);
  function grid(shape) {
    const k = shape.length;
    if (k === 0) return { rows: 1, cols: 1, at: () => [0, 0] };
    if (k === 1) return { rows: 1, cols: shape[0], at: i => [0, i] };
    const r = shape[k - 2], c = shape[k - 1], P = shape.slice(0, k - 2).reduce((a, b) => a * b, 1);
    if (P === 1) return { rows: r, cols: c, at: i => [Math.floor(i / c), i % c] };
    let pc = 1, best = Infinity;
    for (let n = 1; n <= P; n++) {
      const pr = Math.ceil(P / n), W = n * c + n - 1, H = pr * r + pr - 1;
      const e = Math.abs(Math.log(Math.max(W, 1) / Math.max(H, 1)));
      if (e < best - 1e-9) { best = e; pc = n; }
    }
    const pr = Math.ceil(P / pc);
    return { rows: pr * r + pr - 1, cols: pc * c + pc - 1, at: i => {
      const p = Math.floor(i / (r * c)), q = i % (r * c);
      return [Math.floor(p / pc) * (r + 1) + Math.floor(q / c), (p % pc) * (c + 1) + q % c];
    } };
  }
  const BOX = { box: true };
  const shapeText = sh => (sh.length ? sh.join('×') : '一个数');
  function layout(v) {
    /* 200 万项的点阵画不出信息，只会把每个点画成亚像素、
       再花半秒把数组复制一遍；直接给一个“画不下”的空盘。 */
    if (tooBig(v)) {
      const n = Array.isArray(v) ? v.length : 0;
      return { rows: 1, cols: 1, cells: [], scale: 1, label: `太大画不下（${n} 块）` };
    }
    const top = itemsOf(v), g = grid(top.shape);
    const nested = top.items.some(e => e && typeof e === 'object');
    let rows, cols, cells, flat = null, blocks = null, label = shapeText(top.shape);
    if (!nested) {
      rows = g.rows; cols = g.cols; cells = new Array(rows * cols).fill(null);
      top.items.forEach((e, i) => { const [r, c] = g.at(i); cells[r * cols + c] = e; });
      if (top.shape.length <= 2 && top.items.every(e => typeof e === 'number')) {
        flat = (r, c) => (top.shape.length === 2 ? r * cols + c : top.shape.length === 1 ? c : 0);
      }
    } else {
      const inner = top.items.map(e => (e && typeof e === 'object' ? itemsOf(e) : { shape: [], items: [e] }));
      const ig = inner.map(x => grid(x.shape));
      const br = Math.max(1, ...ig.map(x => x.rows)), bc = Math.max(1, ...ig.map(x => x.cols));
      rows = g.rows * br + Math.max(0, g.rows - 1); cols = g.cols * bc + Math.max(0, g.cols - 1);
      if (rows * cols > 40000) return { rows: 1, cols: 1, cells: [], scale: 1, label: label + '，太大画不下' };
      cells = new Array(rows * cols).fill(null); blocks = [];
      inner.forEach((x, i) => {
        const [R, C] = g.at(i);
        blocks.push([R * (br + 1), C * (bc + 1), ig[i].rows, ig[i].cols]);
        x.items.forEach((e, j) => {
          const [r, c] = ig[i].at(j);
          cells[(R * (br + 1) + r) * cols + C * (bc + 1) + c] = e && typeof e === 'object' ? BOX : e;
        });
      });
      const sh = new Set(inner.map(x => shapeText(x.shape)));
      const what = sh.size === 1 ? [...sh][0] : '形状不一';
      label = top.shape.length ? `${label} 的 ${what}` : `包起来的 ${what}`;
    }
    let lo = Infinity, hi = -Infinity;
    for (const e of cells) if (typeof e === 'number' && Number.isFinite(e)) { lo = Math.min(lo, e); hi = Math.max(hi, e); }
    return { rows, cols, cells, scale: 1, label, range: lo <= hi ? [lo, hi] : null, flat, blocks };
  }

  const POS = '#f4f6f9', NEG = '#ff4433', FAINT = '#3a3f47', ZERO = '#2b3038', FRAME = '#2a2e36';
  function fit(canvas) {
    const dpr = Math.min(3, window.devicePixelRatio || 1), cw = canvas.clientWidth || 64;
    if (canvas.width !== Math.round(cw * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(cw * dpr); }
    return canvas.width;
  }
  function draw(canvas, lay) {
    const size = fit(canvas), ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    if (!lay || !lay.rows || !lay.cols) return;
    const cell = size / Math.max(lay.rows, lay.cols);
    const ox = (size - cell * lay.cols) / 2, oy = (size - cell * lay.rows) / 2;
    let font = false;
    if (lay.blocks) {
      ctx.strokeStyle = FRAME; ctx.lineWidth = Math.max(1, cell * 0.07);
      for (const [r, c, hh, ww] of lay.blocks) {
        const pad = cell * 0.2;
        ctx.beginPath();
        (ctx.roundRect ? ctx.roundRect.bind(ctx) : ctx.rect.bind(ctx))(ox + c * cell - pad, oy + r * cell - pad, ww * cell + 2 * pad, hh * cell + 2 * pad, cell * 0.3);
        ctx.stroke();
      }
    }
    const speck = cell * 0.09;
    for (let r = 0; r < lay.rows; r++) for (let c = 0; c < lay.cols; c++) {
      const e = lay.cells[r * lay.cols + c];
      if (e == null) continue;
      const x = ox + cell * (c + 0.5), y = oy + cell * (r + 0.5);
      if (typeof e === 'number') {
        const v = Number.isFinite(e) ? e / lay.scale : e > 0 ? 1 : e < 0 ? -1 : 0;
        if (!v || Math.abs(v) * 0.47 < 0.09) {
          if (speck >= 0.6) { ctx.fillStyle = ZERO; ctx.beginPath(); ctx.arc(x, y, speck, 0, Math.PI * 2); ctx.fill(); }
          if (!v) continue;
        }
        ctx.fillStyle = v > 0 ? POS : NEG;
        ctx.beginPath(); ctx.arc(x, y, Math.min(1, Math.abs(v)) * cell * 0.47, 0, Math.PI * 2); ctx.fill();
      } else if (typeof e === 'string') {
        if (!e.trim()) {
          if (speck >= 0.6) { ctx.fillStyle = ZERO; ctx.beginPath(); ctx.arc(x, y, speck, 0, Math.PI * 2); ctx.fill(); font = false; }
          continue;
        }
        if (!font) {
          ctx.font = `${Math.max(6, cell * 0.78)}px SAX2B, 'PingFang SC', sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = POS; font = true;
        }
        ctx.fillText(e, x, y + cell * 0.04);
      } else {
        ctx.strokeStyle = FAINT; ctx.lineWidth = Math.max(1, cell * 0.06);
        ctx.strokeRect(x - cell * 0.3, y - cell * 0.3, cell * 0.6, cell * 0.6);
      }
    }
  }

  /* ── 结果文字：固定 6 格宽、前 5 + … + 后 5 ─────────────────── */
  const W = 6, CAP = 10, KEEP = 5;
  const numText = x => {
    if (x && typeof x === 'object' && Array.isArray(x.shape)) {
      const sh = x.shape.map(Number);
      /* “包着 2”只说了形状长度，容易被读成“里面只有一个 2”。
         一维数组写成“包着 2 项”，短数值数组再直接带上 [2, 4]。 */
      if (sh.length === 1) {
        const it = itemsOf(x), n = sh[0];
        if (it.items.length === n && it.items.every(e => typeof e === 'number') && n <= CAP) {
          const parts = dimIdx(n).map(i => i === '…' ? '…' : numText(it.items[i]));
          return `包着 [${parts.join(', ')}]`;
        }
        return `包着 ${n} 项`;
      }
      return '包着 ' + shapeText(sh);
    }
    if (x && typeof x === 'object') return '?';
    if (typeof x !== 'number') return typeof x === 'string' ? JSON.stringify(x) : String(x);
    if (!Number.isFinite(x)) return String(x);
    let t = Number.isInteger(x) ? String(x) : String(+x.toPrecision(4));
    if (t.length > W) t = String(+x.toFixed(3));
    return t.replace(/-/g, '¯');
  };
  const cell = t => t.padStart(W, ' ');
  const dimIdx = n => (n <= CAP ? Array.from({ length: n }, (_, i) => i)
    : [0, 1, 2, 3, 4, '…'].concat(Array.from({ length: KEEP }, (_, i) => n - KEEP + i)));

  /* 只给“包着”的结果补一行展开，不改变真正传下去的值。
     点阵和 resultText 仍然读原值；这里只读一份副本做展示。 */
  const traceIdx = n => (n <= 20 ? Array.from({ length: n }, (_, i) => i)
    : [0, 1, 2, 3, 4, '…'].concat(Array.from({ length: KEEP }, (_, i) => n - KEEP + i)));
  function inlineValue(v) {
    if (v && typeof v === 'object' && Array.isArray(v.shape)) {
      const it = itemsOf(v);
      if (!it.shape.length) return inlineValue(it.items[0]);
      const parts = traceIdx(it.items.length).map(i => i === '…' ? '…' : inlineValue(it.items[i]));
      return '[' + parts.join(', ') + ']';
    }
    if (typeof v === 'number') return numText(v);
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'boolean') return v ? '$t' : '$f';
    if (v == null) return '·';
    return String(v);
  }
  function expandedTrace(v) {
    const top = itemsOf(v);
    if (!top.items.some(e => e && typeof e === 'object' && Array.isArray(e.shape))) return null;
    const n = top.items.length;
    const idx = traceIdx(n);
    const cut = idx.includes('…');
    const label = cut
      ? `展开：${n} 项（前 ${Math.min(n, KEEP)} + 后 ${Math.min(n, KEEP)}）`
      : `展开：${n} 项`;
    return { label, lines: idx.map(i => i === '…' ? '…' : `[${i}] ${inlineValue(top.items[i])}`) };
  }
  function flatText(shape, items) {
    if (!shape.length) return cell(numText(items[0]));
    const n = shape[0], rest = shape.slice(1), stride = Math.max(1, Math.round(items.length / n));
    const parts = dimIdx(n).map(i => i === '…' ? ' …' : flatText(rest, items.slice(i * stride, (i + 1) * stride)));
    return '[' + parts.join(',') + ']';
  }
  /* 大值也给个样子：前 5 项 + 后 5 项，每项剪短；不再只说一句“有多少”。
     只取头尾几个格子，不复制整份数据，所以再大也不慢。 */
  /* 一个值如果自己就是“包着 N 项”的数组，别只报 N——给点头尾小样。
     字符串带引号，和引擎打印的样子一致；不然 "9100" 看着像数字 9100。 */
  const DIG_HEAD = 3, DIG_TAIL = 2, DIG_CHARS = 16;
  const isShaped = x => !!(x && typeof x === 'object' && Array.isArray(x.shape));
  const dataOf = x => {
    if (!x || typeof x !== 'object') return null;
    const d = x.data;
    return (Array.isArray(d) || ArrayBuffer.isView(d)) ? d : null;
  };
  /* 一格可能是什么：数字、带引号的字符串、$t/$f，或者“盒起来”的标量。
     引擎在不同路径下会把同一个数字盒成 {shape:[],data:[4]} 或 {shape:[1],data:['4']}，
     以前一律当成不认识的物件打成 '…'，看着就像把结果算丢了。现在按里面的东西认。 */
  function tokenOf(x, depth) {
    depth = depth || 0;
    if (x == null) return '空';
    const t = typeof x;
    if (t === 'string') {
      const a = Array.from(x);
      return '"' + (a.length > DIG_CHARS ? a.slice(0, DIG_CHARS).join('') + '…' : x) + '"';
    }
    if (t === 'number' || t === 'bigint') return numText(x);
    if (t === 'boolean') return x ? '$t' : '$f';
    if (t !== 'object') return String(x);
    const d = dataOf(x);
    if (d && isShaped(x)) {
      const n = x.shape.map(Number).reduce((a, b) => a * b, 1);
      if (!n) return '空';
      const first = d[0];
      /* 盒子分两种，不能混：
         - 0 维盒（shape 是空的）：里面就是一个标量，直接拿出来；
         - 1 维长度 1（shape 是 [1]）：这是“一个元素的向量”，
           比如字符串的 ρ 给出来的 [4]。这一层中括号必须留着，
           否则 [4] 掉成 4，看起来就像没包起来。 */
      if (n === 1) {
        const dims = x.shape ? Array.from(x.shape) : [];
        if (!dims.length) return (typeof first === 'string' && Array.from(first).length === 1)
          ? first : tokenOf(first, depth + 1);
        if (typeof first === 'string' && Array.from(first).length === 1) return '"' + first + '"';
        return '[' + tokenOf(first, depth + 1) + ']';
      }
      /* 一串单字符 = 一个字符串（有的路径会把字符串按字符向量给）。 */
      if (typeof first === 'string' && Array.from(first).length === 1) {
        let str = '';
        for (let i = 0; i < Math.min(n, DIG_CHARS * 4); i++) str += String(d[i]);
        const a = Array.from(str);
        return '"' + (a.length > DIG_CHARS ? a.slice(0, DIG_CHARS).join('') + '…' : str) + '"';
      }
      if (depth >= 2) return `[${Number(n).toLocaleString()} 项]`;
      return joinBits(d, n, depth + 1);
    }
    if (ArrayBuffer.isView(x)) {
      if (!x.length) return '空';
      return joinBits(x, x.length, depth + 1);
    }
    if (Array.isArray(x)) {
      if (!x.length) return '空';
      if (x.length === 1) return tokenOf(x[0], depth + 1);
      if (depth >= 2) return `[${x.length.toLocaleString()} 项]`;
      return joinBits(x, x.length, depth + 1);
    }
    return '…';
  }
  /* 一行最多“前 5 + … + 后 5”；短的就全给。 */
  function joinBits(d, n, depth) {
    const parts = [];
    if (n <= 10) {
      for (let i = 0; i < n; i++) parts.push(tokenOf(d[i], depth));
      return parts.join(' ');
    }
    for (let i = 0; i < 5; i++) parts.push(tokenOf(d[i], depth));
    parts.push('…');
    for (let i = n - 5; i < n; i++) parts.push(tokenOf(d[i], depth));
    return parts.join(' ');
  }
  function seqOf(x) {
    if (!x || typeof x !== 'object') return null;
    const shape = Array.isArray(x.shape) ? x.shape.map(Number) : null;
    if (!shape || !shape.length) return null;
    const data = Array.isArray(x.data) ? x.data : (ArrayBuffer.isView(x.data) ? x.data : null);
    if (!data) return null;
    const n = shape.reduce((a, b) => a * b, 1);
    return { shape, data, n };
  }
  function digestOf(x) {
    const s = seqOf(x);
    if (!s || s.n <= DIG_HEAD + DIG_TAIL) return null;
    const inner = s.data[0];
    if (inner && typeof inner === 'object') return null;
    const parts = [];
    for (let i = 0; i < DIG_HEAD; i++) parts.push(tokenOf(s.data[i]));
    parts.push('…');
    for (let i = s.n - DIG_TAIL; i < s.n; i++) parts.push(tokenOf(s.data[i]));
    return `${Number(s.n).toLocaleString()} 项：${parts.join(' ')}`;
  }
  function shortCell(x) {
    if (x == null) return '空';
    const dig = digestOf(x);
    if (dig) return dig;
    if (typeof x === 'number' || typeof x === 'boolean' || typeof x === 'bigint') return numText(x);
    if (typeof x === 'string') { const a = Array.from(x); return a.length > 24 ? a.slice(0, 24).join('') + '…' : x; }
    if (ArrayBuffer.isView(x) || Array.isArray(x)) return `[${Number(x.length).toLocaleString()} 项]`;
    if (x && Array.isArray(x.shape)) return x.shape.map(n => Number(n).toLocaleString()).join('×');
    return '…';
  }
  /* 分组数组（比如 40 段区间、每段里几千个字符串）：给“几段 + 一共几项 + 最里面的头 5 尾 5”，
     这样大小数据看起来一致，也不会只剩一串段长。 */
  function nestedHeadTail(v) {
    const top = seqOf(v);
    if (!top || top.shape.length !== 1 || top.n < 2) return null;
    const first = seqOf(top.data[0]), last = seqOf(top.data[top.n - 1]);
    if (!first || !last || !first.n || !last.n) return null;
    let total = 0;
    for (let i = 0; i < top.n; i++) { const s = seqOf(top.data[i]); total += s ? s.n : 0; }
    const head = [], tail = [];
    for (let i = 0; i < Math.min(KEEP, first.n); i++) head.push(tokenOf(first.data[i]));
    for (let i = Math.max(0, last.n - KEEP); i < last.n; i++) tail.push(tokenOf(last.data[i]));
    return `${Number(top.n).toLocaleString()} 段 · 共 ${Number(total).toLocaleString()} 项：${head.join(' ')} … ${tail.join(' ')}`;
  }
  function headTailText(v) {
    if (typeof v === 'string') {
      const a = Array.from(v);
      if (a.length <= 40) return null;
      return `头 ${a.slice(0, 30).join('')}… 尾 ${a.slice(-30).join('')}（共 ${a.length.toLocaleString()} 个字符）`;
    }
    const nest = nestedHeadTail(v);
    if (nest) return nest;
    const arr = Array.isArray(v) ? v
      : ArrayBuffer.isView(v) ? v
      : (v && Array.isArray(v.shape) && v.data != null ? v.data : null);
    if (!arr || !arr.length || arr.length <= 10) return null;
    const head = [], tail = [];
    for (let i = 0; i < 5; i++) head.push(tokenOf(arr[i]));
    for (let i = arr.length - 5; i < arr.length; i++) tail.push(tokenOf(arr[i]));
    const total = Array.isArray(v) ? v.length
      : (v && Array.isArray(v.shape)) ? v.shape.reduce((a, b) => a * b, 1) : arr.length;
    return `${Number(total).toLocaleString()} 项：${head.join(' ')} … ${tail.join(' ')}（中间省略 ${Number(total - 10).toLocaleString()} 项）`;
  }
  function resultText(v) {
    /* 大值也给头尾看：前 5 项 + 后 5 项，中间写省略。
       完整内容在右边结果卡里，逐步面板只负责让你看清这一步长什么样。 */
    if (tooBig(v)) {
      const ht = headTailText(v);
      if (ht) return ht;
      if (typeof v === 'string' || (v && typeof v === 'object' && !Array.isArray(v) && typeof v.data === 'string')) {
        const len = typeof v === 'string' ? v.length : v.data.length;
        return `${len.toLocaleString()} 个字符（太长，只给长度；完整值看右边结果卡）`;
      }
      const n = Array.isArray(v) ? v.length : (v && Array.isArray(v.shape) ? v.shape.reduce((a, b) => a * b, 1) : 0);
      const blocks = Array.isArray(v) && Array.isArray(v[0]);
      return blocks ? `${n} 块（太大，只给数量；完整值看右边结果卡）`
        : `${n} 项（太大，只给数量；完整值看右边结果卡）`;
    }
    const it = itemsOf(v);
    if (!it.items.length) return '空';
    if (!it.shape.length) return numText(it.items[0]);
    const pre = it.shape.length === 1 ? `${it.shape[0]} 个` : shapeText(it.shape);
    if (it.shape.length === 1) {
      const one = flatText(it.shape, it.items);
      return `${pre}：` + (one.length + pre.length > 66 ? '\n' : '') + one;
    }
    const rows = it.shape[0], rest = it.shape.slice(1), stride = Math.max(1, Math.round(it.items.length / rows));
    const lines = dimIdx(rows).map(i => i === '…' ? '[' + cell('…') + ']' : flatText(rest, it.items.slice(i * stride, (i + 1) * stride)));
    return `${pre}：\n` + lines.join('\n');
  }

  /* ── 代码逐字格 + 红色方块 ─────────────────────────────────── */
  let FNS = '', OPS = '';
  function glyphSets() {
    const B = BPL();
    if (!B) return;
    FNS = B.FNGLYPHS || '';
    OPS = (B.MONOPS || '') + (B.DYOPS || '');
  }
  function codeCells(code, hl) {
    const cps = Array.from(code);
    let out = '', inStr = false;
    for (let i = 0; i < cps.length; i++) {
      const c = cps[i];
      if (hl && i === hl[0]) out += '<mark class="hl">';
      let cls = null;
      if (c === '"') { cls = 'c-str'; inStr = !inStr; }
      else if (inStr) cls = 'c-str';
      else if (/[0-9¯∞⍬ₓᵣ]/.test(c) || (c === '.' && /[0-9]/.test(cps[i + 1] || ''))) cls = 'c-num';
      else if (FNS.includes(c)) cls = 'c-fn';
      else if (OPS.includes(c) || '²⁻¹ᵀˢ'.includes(c)) cls = 'c-op';
      else if ('[](){}◇;←?句是'.includes(c)) cls = 'c-p';
      out += `<i class="cc${cls ? ' ' + cls : ''}">${c === ' ' ? '&#160;' : esc(c)}</i>`;
      if (hl && i + 1 === hl[1]) out += '</mark>';
    }
    return out;
  }
  function closeOpen(s) {
    const pair = { '(': ')', '[': ']', '{': '}' };
    const stack = []; let q = null;
    for (const ch of Array.from(s)) {
      if (q) { if (ch === q) q = null; continue; }
      if (ch === "'" || ch === '"') { q = ch; continue; }
      if (pair[ch]) stack.push(pair[ch]);
      else if (ch === ')' || ch === ']' || ch === '}') { if (stack[stack.length - 1] === ch) stack.pop(); }
    }
    return s + stack.reverse().join('');
  }
  const sameValue = (a, b) => {
    try {
      const A = itemsOf(a), B = itemsOf(b);
      return JSON.stringify(A.shape) === JSON.stringify(B.shape) && JSON.stringify(A.items) === JSON.stringify(B.items);
    } catch (e) { return false; }
  };

  function gloss(n, cps) {
    const B = BPL(), f = n.fn, T = x => cps.slice(x.span[0], x.span[1]).join('');
    const nm = (g, dy) => (Bi() ? Bi().nameOf(g, dy) : g);
    if (!f) return '';
    if (f.k === 'prim') return nm(f.g, !!n.left);
    /* 派生函数只说它“是什么德性”，原文由 fnText 单独摆（之前写「∘ · 减」，
       只写了左半边，看着像少了一半）。 */
    if (f.k === 'derived') return f.op === '∘' ? '拼成' : f.op === '/' ? '归约' : f.op === '\\' ? '扫描' : '派生';
    if (f.k === 'inverse') return '逆运算';
    if (f.k === 'fork') return '分叉';
    if (f.k === 'atop') return '套娃';
    if (f.k === 'dfn') return '自定义函数';
    if (f.k === 'bound') return '绑定参数';
    return '';
  }
  /* 裸动词节点（prim）的词条名：外层步只框这一个动词时用。 */
  function primName(p) {
    if (!p || !p.g) return '';
    return Bi() ? Bi().nameOf(p.g, false) : p.g;
  }

  /* ── 逐步计划：真账本 + 草稿本 ─────────────────────────────── */
  const STEP_CAP = 10;
  /* 0.1.98 引擎接受新写法（ι/ρ/α/ω/⊛/◇、⌽₀），逐步面板内部仍用老写法。
     求值和显示前把老写法换回新写法；解析器的 span 不动。 */
  const ENGINE_ALIAS = { '⍳':'ι', '⍴':'ρ', '⍺':'α', '⍵':'ω', '⍟':'⊛', '⋄':'◇', '⊖':'⌽₀' };
  function engineCode(text) {
    const chars = Array.from(String(text || ''));
    let out = '', q = null;
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (q) { out += ch; if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; out += ch; continue; }
      out += ENGINE_ALIAS[ch] || ch;
    }
    return out;
  }

  /* 只读跑一句，只收显示文本；出错不抛，交回调用方。跟树视图同一个路子。 */
  function runText(sess, code) {
    let text = '', err = null;
    try {
      const e = sess.run(code, ev => {
        const t = ev && ev.data && ev.data['text/plain'];
        if (t != null && text.length <= 2000) text += String(t);
      });
      if (e) err = String((e && (e.display || e.message)) || e);
    } catch (x) { err = String((x && (x.display || x.message)) || x); }
    return { text, err };
  }

  /* 字母类型下标：ₐ 实、ₓ 整、ᵣ 有理……只认这些，别把别的符号当成标记。 */
  const LETTER_MARK = 'ₐₓᵣⱑₑₛₕₚ';

  /* 问引擎结构树：顶层那个下标是不是包在整个组合（∘ / 承）上。
     树拿不到、枝丫认不出，一律返回 false，维持原来的拆法。 */
  function compositionMarkOnTop(treeText) {
    const lines = String(treeText || '').split('\n').filter(l => /[├└│]/.test(l));
    const depthOf = l => Math.floor((l.match(/^[│├└\s]*/)[0] || '').length / 3);
    const labelOf = l => l.replace(/^[\s├└│─]+/, '').trim();
    const isCompose = l => l === '∘' || l === '承';
    for (let i = 0; i < lines.length; i++) {
      if (labelOf(lines[i]) !== 'ₐ') continue;
      const d = depthOf(lines[i]);
      for (let j = i + 1; j < lines.length; j++) {
        const dj = depthOf(lines[j]);
        if (dj <= d) break;
        if (dj === d + 1) return isCompose(labelOf(lines[j]));
      }
    }
    return false;
  }

  /* 查一次 ]dissect（只读，不改算式、不带前缀）；trees 开关临时打开，查完复原。 */
  function dissectCompositionMark(sess, expr) {
    if (!sess || !expr || !String(expr).trim()) return false;
    try {
      const before = runText(sess, '•prefs ⍬').text;
      const wasTrees = /"trees":\s*(真|\$t|1)/.test(before);
      if (!wasTrees) runText(sess, '•prefs ["trees":$t]');
      const d = runText(sess, ']dissect ' + engineCode(expr));
      if (!wasTrees) runText(sess, '•prefs ["trees":$f]');
      return compositionMarkOnTop(d.text);
    } catch (e) { return false; }
  }

  /* 按顶层换行切句：括号、引号里的换行不算断句。 */
  function splitLines(cps) {
    const out = [];
    let start = 0, depth = 0, q = null;
    for (let i = 0; i < cps.length; i++) {
      const c = cps[i];
      if (q) { if (c === q) q = null; continue; }
      if (c === '"' || c === "'") { q = c; continue; }
      if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) depth = Math.max(0, depth - 1);
      else if (c === '\n' && depth === 0) { out.push([start, i]); start = i + 1; }
    }
    out.push([start, cps.length]);
    return out;
  }

  /* ── 演练会话：面板自己的那一份引擎 ─────────────────────────────
     引擎一个模块实例背后只有一份全局工作区，`new Session()` 会把变量全清空，
     所以面板不能在自己这摊上把页面正在用的那份冲掉（冲掉了，用户跑的 v、d 就全没了，
     后面的格子立刻报「undefined name」）。办法是另 import 一份模块
     （带 ?drill= 让浏览器给一个独立实例），每次展开都 new Session() 从头来：
     先把这一格前面的代码重放一遍，再算这一行。
     于是 `a 是 10` 之后，`a 是 a 加 3` 永远是 13——开一次面板 +3、再开又 +3 的老账一笔勾销，
     而且用户的会话一根汗毛都不动。 */
  let drillMod = null, drillWasm = null, drillSess = null, structSess = null, structKey = null;
  const DRILL_BUDGET_MS = 4000;
  async function openDrill() {
    if (!drillMod) {
      /* 这个文件是老式 script，import() 会拿它自己的 URL 当基准（会找成 kb/engine/…），
         所以一律按页面的地址算成绝对 URL 再 import。 */
      const murl = new URL(cfg.drillModule || './engine/basedpl_wasm.js', document.baseURI).href;
      const wurl = new URL(cfg.drillWasm || './engine/bpl-core.wasm', document.baseURI).href;
      const mod = await import(murl + (murl.indexOf('?') >= 0 ? '&' : '?') + 'drill=1');
      if (!drillWasm) drillWasm = fetch(wurl).then(r => r.arrayBuffer()).then(b => new Uint8Array(b));
      await mod.default({ module_or_path: await drillWasm });
      try { mod.configure(location.href, m => console.warn('BPL·演练', m)); } catch (e) {}
      drillMod = mod;
    }
    try { drillSess = new drillMod.Session(); } catch (e) { drillSess = null; }
    return drillSess;
  }
  /* 把这一格前面的代码按顺序重放进去。前面某格自己报错就不硬算它，
     后面照旧往下走（跟整页运行时一个脾气）。 */
  function replayInto(sess, items) {
    const prefix = cfg.prefix || '';
    const t0 = performance.now();
    for (const it of (items || [])) {
      const code = String((it && it.code) || '');
      if (!code.trim()) continue;
      if (performance.now() - t0 > DRILL_BUDGET_MS) break;
      try { sess.run(prefix + engineCode(code), () => {}); } catch (e) { /* 前面某格报错，跳过 */ }
    }
    return sess;
  }
  /* 左边的名字跑完现在是多少。`a加←3` 这种修改赋值的左边是「a 加」，
     直接拿整串去读会读成半个函数；先整串读一次，读不出值就把尾巴上的算子剥掉再读。 */
  const MODOP = '加减乘除连模幂交并或与取最';
  function readBack(sess, left, prefix) {
    const base = String(left || '').replace(/[←是\s]+$/g, '').trim();
    if (!base || !/^[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*$/.test(base)) return { name: '', value: undefined };
    const B = BPL();
    const tryName = nm => {
      if (!nm) return { ok: false };
      try {
        const v = sess.eval(prefix + engineCode(nm));
        if (v === undefined) return { ok: false };
        /* BPL 里数组本身就是常数函数，`isFn` 对数组也说“是”：
           先放数组过去（`x转←` 算出来的就是 3 2 1），只挡真正拼出来的动词。 */
        if (!Array.isArray(v) && !(v && typeof v === 'object' && typeof v.length === 'number') && B && B.isFn && B.isFn(v)) return { ok: false };
        return { ok: true, value: v };
      } catch (e) { return { ok: false }; }
    };
    const full = tryName(base);
    if (full.ok) return { name: base, value: full.value };
    /* 修改赋值的左边是「名字 + 动词」：`x乘`、`x转`、`x隔f`。
       那个动词不是名字的一部分，剥掉它才是抽屉的名字（`x转←` 里装的是 x，不是 x转）。 */
    const md = window.AOC_TREE && window.AOC_TREE.modSplit ? window.AOC_TREE.modSplit(base) : null;
    if (md && md.op && md.base && md.base !== base) {
      const got = tryName(md.base);
      if (got.ok) return { name: md.base, value: got.value };
    }
    let nm = base;
    while (nm.length > 1 && MODOP.indexOf(nm[nm.length - 1]) >= 0) {
      nm = nm.slice(0, -1);
      const got = tryName(nm);
      if (got.ok) return { name: nm, value: got.value };
    }
    return { name: base, value: undefined };
  }

  /* 把花括号体按顶层分句符（◇ / 句 / 换行）切成一句一句；
     花括号、圆括号、引号里面的分句符不算。返回 { text, span }。 */
  function splitDfnBody(cps, openIdx, closeIdx) {
    const out = [];
    let cur = [], depth = 0, quote = null, segStart = openIdx + 1;
    const push = (end) => {
      const t = cur.join('');
      if (!t.trim()) return;
      const lead = t.match(/^\s*/)[0].length;
      const trail = t.match(/\s*$/)[0].length;
      out.push({ text: t.trim(), span: [segStart + lead, end - trail] });
      cur = [];
    };
    for (let i = openIdx + 1; i < closeIdx; i++) {
      const ch = cps[i];
      if (quote) { cur.push(ch); if (ch === quote) quote = null; continue; }
      if (ch === '"' || ch === "'") { quote = ch; cur.push(ch); continue; }
      if (ch === '{' || ch === '(' || ch === '[') depth++;
      else if (ch === '}' || ch === ')' || ch === ']') depth--;
      if (depth === 0 && (ch === '◇' || ch === '句' || ch === '\n')) {
        push(i); segStart = i + 1;
      } else cur.push(ch);
    }
    push(closeIdx);
    return out;
  }

  /* 顶层按分号（`;` / `；`）切成几截：括号、花括号、引号里的不算。
     `a大9若"big";a大0若"small";"none"` 就是三截——两道门加一条兜底。 */
  function splitTopSeps(text, seps) {
    const out = [];
    let cur = '', depth = 0, q = null;
    for (const ch of String(text || '')) {
      if (q) { cur += ch; if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
      if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
      if (depth === 0 && seps.includes(ch)) { out.push(cur); cur = ''; continue; }
      cur += ch;
    }
    out.push(cur);
    return out;
  }
  /* 一截里最外层最后一个「若 / ?」：它前面是门，后面是走这一支时的值。 */
  function lastGateAt(text) {
    let depth = 0, q = null, at = -1;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; continue; }
      if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
      else if (depth === 0 && (ch === '若' || ch === '?')) at = i;
    }
    return at;
  }
  /* 体里是一条「门」链就把它拆开：每道门 = 条件 + 走这一支的值，最后一条是兜底。
     只要有哪一截没带门就返回 null——那就不是门链，别硬拆。 */
  function gateChain(text) {
    const t0 = String(text || '').trim();
    if (!/[若?]/.test(t0)) return null;
    const parts = splitTopSeps(t0, ';；');
    if (parts.length < 2) return null;
    const items = [];
    for (let i = 0; i < parts.length; i++) {
      const t = parts[i].trim();
      if (!t) return null;
      if (i === parts.length - 1) { items.push({ cond: '', val: t, last: true }); continue; }
      const at = lastGateAt(t);
      if (at <= 0) return null;
      const cond = t.slice(0, at).trim();
      if (!cond) return null;
      items.push({ cond, val: t.slice(at + 1).trim(), last: false });
    }
    return items;
  }

  /* 一段文本顶层按「这个字是分隔符」切成几截，回来每截的起止下标（两头空白已去掉）。
     花括号、圆括号、引号里的分隔符不算。 */
  function splitSpans(text, isSep) {
    const cs = Array.from(String(text || ''));
    const cut = [];
    let depth = 0, q = null, from = 0;
    for (let i = 0; i < cs.length; i++) {
      const ch = cs[i];
      if (q) { if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; continue; }
      if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
      else if (depth === 0 && isSep(ch)) { cut.push([from, i]); from = i + 1; }
    }
    cut.push([from, cs.length]);
    const out = [];
    for (const [a0, b0] of cut) {
      let a = a0, b = b0;
      while (a < b && /\s/.test(cs[a])) a++;
      while (b > a && /\s/.test(cs[b - 1])) b--;
      if (b > a) out.push({ a, b, text: cs.slice(a, b).join('') });
    }
    return out;
  }

  /* ── 花括号体怎么切：分号先切「门」，句只在「一支的体」里排先后 ─────────
     `乙小0若a是减乙 句 a乘2;乙` 是一条两道门的链：
       门：乙 小 0 成立 → 走 `a是减乙 句 a乘2`（这一支自己还排着两句，末句交回值）
       兜底：`乙`
     以前先拿「句」从头切，就切成 `乙小0若a是减乙` / `a乘2;乙` 两句——正好把一道门
     从中间劈开了，条件句里那句被当成独立的第 1 句，条件本身也就没了。
     引擎的优先级是反过来的：分号（一道谓词配一条体）管得比「句」紧。
     返回 { gate: [...] } 或 { sents: [...] }；sents 里每一句带自己的下标（base 是它在整行里的起点）。 */
  function planBody(sym, hz, base) {
    const text = String(sym || '');
    const raw = String(hz == null ? text : hz);
    const same = Array.from(text).length === Array.from(raw).length;
    const hzOf = (a, b) => (same ? Array.from(raw).slice(a, b).join('') : Array.from(text).slice(a, b).join(''));
    const bars = splitSpans(text, ch => ch === ';' || ch === '；');
    if (bars.length >= 2) {
      const items = [];
      let ok = true;
      for (let k = 0; k < bars.length; k++) {
        const sg = bars[k];
        if (k === bars.length - 1) {
          items.push({
            kind: 'fallback', cond: '', condHz: '', hz: hzOf(sg.a, sg.b),
            body: planBody(sg.text, hzOf(sg.a, sg.b), base + sg.a),
          });
          continue;
        }
        const at = lastGateAt(sg.text);
        if (at <= 0) { ok = false; break; }
        const cond = sg.text.slice(0, at).trim();
        const vs = sg.text.slice(at + 1);
        const valSym = vs.trim();
        if (!cond || !valSym) { ok = false; break; }
        /* 条件里夹着「句」：那不是一道门，是「一句话里面裹着条件句」的另一头，
           这个方向就别硬拆（`X 句 a大9若"big";"none"` 正是这种）。 */
        if (/[◇句]/.test(cond)) { ok = false; break; }
        const lead = vs.length - vs.trimStart().length;
        const valHz = hzOf(sg.a + at + 1 + lead, sg.a + at + 1 + lead + valSym.length);
        items.push({
          kind: 'gate', cond, condHz: hzOf(sg.a, sg.a + at).trim(), hz: valHz,
          body: planBody(valSym, valHz, base + sg.a + at + 1 + lead),
        });
      }
      if (ok) return { gate: items };
    }
    const sents = splitSpans(text, ch => ch === '◇' || ch === '句' || ch === '\n')
      .map(sg => ({ sym: sg.text, hz: hzOf(sg.a, sg.b), span: [base + sg.a, base + sg.b] }));
    return { sents };
  }

  /* trace 模式：Run 的时候每一行都算过了，值就在手上。
     这里不再开新会话、不再重放前缀，直接把那一行的值摆出来。 */
  function planFromTrace(tr, rawCode, symCode) {
    const cps = Array.from(symCode);
    return {
      groups: [{
        span: [0, cps.length], text: symCode, rawText: rawCode,
        exprText: symCode, rawExprText: rawCode,
        assign: !!tr.assign, assignName: tr.assignName || '',
        /* 文本被剪过就别当全文用：留空，让下面按值自己画（大值会给几段 + 头尾）。 */
        steps: [], probes: [], value: tr.value, display: tr.clipped ? '' : (tr.text || ''),
        err: tr.err || null, onlyFn: false, covered: false, rest: 0,
        fallback: false, fromTrace: true, ms: tr.ms || 0,
      }],
      verified: null, total: 1, truncated: 0,
      fromTrace: true, prefixMs: tr.prefixMs || 0, chunkMs: tr.ms || 0,
    };
  }

  async function planSteps(symCode, rawCode, seedItems, names, funcs, opts) {
    const B = BPL();
    if (!B) return null;
    const force = !!(opts && opts.force);
    let tr = null;
    if (cfg.getTrace) {
      try { tr = cfg.getTrace({ row: opts && opts.row, start: opts && opts.start, code: rawCode, lang: opts && opts.lang }); } catch (e) { tr = null; }
    }
    /* 一行算得比“一眨眼”还久（150ms）就别现场重算了：
       Run 的时候这一行的值已经记下来了，秒出；想看每一步再点按钮。 */
    const traceHeavy = !!(tr && tr.ready && (tr.ms || 0) > TRACE_PREFIX_MS);
    /* 重活一律不现场算：直接用 Run 时记下的那一行。 */
    if (!force && traceHeavy) return planFromTrace(tr, rawCode, symCode);
    /* 引擎的“会话”不是各自独立的工作区：它背后只有一份全局工作区，
       `new mod.Session()` 会把前一个会话里所有变量清空（实测）。
       所以绝不拿页面正在用的那份去试算——面板另开一个「演练会话」（见 openDrill），
       每次从头重放这一格前面的代码，算完就丢，用户的变量一丝不动。 */
    let live = null, drilled = false;
    try { live = await openDrill(); } catch (e) { live = null; }
    if (live) {
      drilled = true;
      structSess = live;
      try { replayInto(live, seedItems); } catch (e) { /* 重放崩了也还能用空会话算这一行 */ }
    } else {
      /* 演练会话起不来（老浏览器、独立实例被拦）：退回借页面会话，靠下面的护栏兜着。 */
      structSess = null;
      try { live = cfg.getLiveSession ? cfg.getLiveSession() : null; } catch (e) { live = null; }
    }
    if (!live) {
      /* 会话正被一格占着（或引擎没起来）：能看 trace 就看 trace，不再自己造会话。 */
      if (tr && tr.ready) return planFromTrace(tr, rawCode, symCode);
      return { noSession: true, groups: [], total: 0 };
    }
    const mod = await cfg.getModule();
    if (!mod) return null;
    const prefix = cfg.prefix || '';
    const draft = live;
    /* 引擎的显示文本是 0.1.98 的显示层；lite 只算值。
       这里只用 run 的显示副作用，不改值；没有输出就回退旧结果文字。
       大值不再跑第二遍：嵌套数组的显示文本不会被头尾截断，
       `⎕← 长们` 这种一次就是 4.3MB、`⎕← 偶` 6.1MB。 */
    /* 「出是 / ⎕← / □←」只是打印副作用，逐步面板已经把它单独摆成「先看看」一步。
       算某一步的值时再让引擎印一遍，就会把已经看过的数据混进这一步的结果里；
       抹成等长空格后位置不变、值不变，只是不再多印。 */
    const stripPrints = txt => String(txt || '').replace(/出是|⎕\s*←|□\s*←/g, m => ' '.repeat(m.length));
    const displayOf = (sess, expr, value) => {
      if (tooBig(value)) return '';
      let text = '';
      try {
        const e = sess.run(prefix + engineCode(expr), x => {
          const t = x && x.data && x.data['text/plain'];
          /* 打印出来的文本可能上百万字符（一个 17 万项的区间就是 1.5MB），
             这种文本一进 DOM 就是几秒的排版。超长直接当“没有可显示的文本”。 */
          if (t != null && text.length <= MAX_CHARS) text += String(t);
          else if (x && x.data && x.data['image/svg+xml']) text = '（这一句是画图，图形在右边的结果卡里）';
        });
        if (e) return '';
      } catch (e) { return ''; }
      return text.length > MAX_CHARS ? '' : text;
    };
    /* eval 只认标量表达式：数组/矩阵（`3 个 1`、`⍉ 表`）在 eval 里会报
       “undefined name” 或 “can't cross into JavaScript”，但 run 完全跑得动。
       这一步就是退路：用 run 打印一次，拿回显示文本，让面板至少把值摆出来。 */
    const displayViaRun = (sess, expr) => {
      const src = String(expr || '').trim();
      if (!src) return '';
      let text = '';
      try {
        sess.run(prefix + engineCode('出是 ' + src), x => {
          const t = x && x.data && x.data['text/plain'];
          if (t != null && text.length <= MAX_CHARS) text += String(t);
        });
      } catch (e) { return ''; }
      return text.length > MAX_CHARS ? '' : text;
    };
    const cps = Array.from(symCode);
    const rawCps = Array.from(String(rawCode || ''));
    /* lite 解析器用 ASCII 占位名，引擎则直接用原始汉字和别名。
       两边长度通常一致；只有长度一致时才能按 span 切回原始代码。 */
    const rawOf = span => rawCps.length === cps.length ? rawCps.slice(span[0], span[1]).join('') : null;
    /* ── 护栏：万一只能用页面会话，也别把它算脏 ────────────────────
       正常情况下面板算的是自己那份演练会话，写脏了直接丢就行。
       只有演练会话起不来、退回借页面会话时，这条护栏才顶用：
       碰上「自己吃自己」的写法（`a 是 a 加 3`、`v ← v , 新`），
       每开一次面板就再叠一次，所以先把旧值记下来，算完再写回去。 */
    const NAME_RE = '[A-Za-z_\\u4e00-\\u9fff][A-Za-z0-9_\\u4e00-\\u9fff]*';
    const selfRefs = new Map();   // name -> { had, value }（value 是 JS 那边的描述）
    const mentions = (rhs, name) => new RegExp('(^|[^A-Za-z0-9_\\u4e00-\\u9fff])' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z0-9_\\u4e00-\\u9fff]|$)').test(rhs);
    const guardRef = line => {
      if (drilled) return;   // 演练会话是一次性的，写脏了也不还
      const m = String(line || '').match(new RegExp('^\\s*(' + NAME_RE + ')\\s*(?:←|是)\\s*([\\s\\S]+)$'));
      if (!m || selfRefs.has(m[1])) return;
      if (!mentions(m[2], m[1])) return;
      let old, had = false;
      try { old = live.eval(prefix + engineCode(m[1])); had = old !== undefined; } catch (e) { had = false; }
      selfRefs.set(m[1], { had, value: old });
    };
    const restoreRefs = () => {      if (!selfRefs.size) return;
      const put = {};
      for (const [name, s] of selfRefs) if (s.had) put[name] = s.value;
      selfRefs.clear();
      if (!Object.keys(put).length) return;
      try { live.bind(put); } catch (e) { /* 还写不回去就算了，不能让面板把自己搞崩 */ }
    };
    const encoded = Bi() && Bi().planCode ? Bi().planCode(symCode, Array.from(names || []), Array.from(funcs || [])) : { code:symCode, names:Array.from(names || []), funcs:Array.from(funcs || []) };
    /* ── 特例：花括号函数体内用「句」隔开的多句体 ──────────────────
       普通表达式调用是右到左算；花括号体里的句子却是左到右一句一句跑，
       最后一句的值才是整个函数的结果（引擎语义本就如此，这里只是把步骤
       顺序也摆成左到右）。只认这种「花括号 + 两句以上」的新写法；
       单句花括号、普通算式、赋值行一律照旧走下面的老规划，行为不动。 */
    const dfnOpen = cps.indexOf('{'), dfnClose = cps.lastIndexOf('}');
    if (dfnOpen >= 0 && dfnClose > dfnOpen) {
      const pre = cps.slice(0, dfnOpen).join('').trim();
      const body = cps.slice(dfnOpen + 1, dfnClose).join('');
      const after = cps.slice(dfnClose + 1).join('').trim();
      const nameDef = /^[A-Za-z_一-龥][A-Za-z0-9_一-龥]*\s*(?:是|←)\s*$/.test(pre);
      const dfnSent = splitDfnBody(cps, dfnOpen, dfnClose);
      const refsParam = /乙|ω|甲|α/.test(body);
      /* 体里只有一句、却是一整条「门」链（`条件 若 这一支 ; … ; 兜底`）时，
         也照带数据那套算：门开没开是能量出来的，走了哪一支、那一支是几也能量。
         以前这种只在骨架里摆个样子，实参明明给了却没用上。 */
      const gateSym = gateChain(body);
      const gateHz = gateChain(rawOf([dfnOpen + 1, dfnClose]) || '');
      /* 体的切法：先拿分号切「门」，每一支的体里再按「句」排先后。
         `乙小0若a是减乙 句 a乘2;乙` 这样切才对——门是一道，条件乙小0，
         支里是两句；而不是「第1句 乙小0若a是减乙 / 第2句 a乘2;乙」。 */
      const bodyHzRaw = rawOf([dfnOpen + 1, dfnClose]) || body;
      const bodyHz = Array.from(bodyHzRaw).length === Array.from(body).length ? bodyHzRaw : body;
      const bodyPlan = planBody(body, bodyHz, dfnOpen + 1);
      const planSent = [];
      (function walk(pl) {
        if (!pl) return;
        if (pl.gate) pl.gate.forEach(it => walk(it.body));
        else (pl.sents || []).forEach(sn => planSent.push(sn));
      })(bodyPlan);
      const scanTexts = dfnSent.map(sd => sd.text).concat(planSent.map(sn => sn.sym));
      /* 没带实参、体里又用到甲/乙的命名定义行：这一行只是把函数存进名字，
         没有样例参数就没法逐句求值，退回老规划，不在特例外里硬算。 */
      if ((dfnSent.length >= 2 || gateSym || bodyPlan.gate) && (after || !refsParam)) {
        const rightArg = after;
        const leftArg = nameDef ? '' : pre;
        /* 体里的甲/乙是占位名：逐句单跑时把它们换成调用处给的实参。
           但嵌套的那层花括号是「另一个函数」——它里面的甲/乙 是它自己的参数
           （`遍` 挨个喂进来的那一个），不是外层的。换错了就把整条数列当一格喂：
           `{s加是乙}遍1 2 3` 会被写成 `{s加是(1 2 3)}遍(1 2 3)`，
           于是 s 一遍一遍地加整条数列，最后变成 3 6 9。所以只换最外层那层。 */
        const substOne = (t, syms, val) => {
          if (!val) return t;
          let out = '', depth = 0, quote = null;
          for (let i = 0; i < t.length; i++) {
            const ch = t[i];
            if (quote) { out += ch; if (ch === quote) quote = null; continue; }
            if (ch === '"' || ch === "'") { quote = ch; out += ch; continue; }
            if (ch === '{') { depth++; out += ch; continue; }
            if (ch === '}') { depth = Math.max(0, depth - 1); out += ch; continue; }
            if (depth === 0 && syms.indexOf(ch) >= 0) {
              const prev = i > 0 ? t[i - 1] : '';
              const next = i + 1 < t.length ? t[i + 1] : '';
              if (!/[A-Za-z0-9_]/.test(prev) && !/[A-Za-z0-9_]/.test(next)) { out += '(' + val + ')'; continue; }
            }
            out += ch;
          }
          return out;
        };
        const subst = t => substOne(substOne(t, '甲α', leftArg), '乙ω', rightArg);
        /* 体里被写过的那几个名字。`遍` 挨个喂的时候，就看它们一遍一遍怎么长：
           “S 第 1 遍 1、第 2 遍 3、第 3 遍 6”这串数就是这么量出来的。 */
        const bodyNames = (() => {
          const set = new Set();
          const re = new RegExp('(?:^|\\s)(' + NAME_RE + ')[^\\s是为←]{0,2}\\s*(?:是|←)');
          for (const t of scanTexts) {
            const m = String(t).match(re);
            if (m && m[1]) set.add(m[1]);
          }
          return Array.from(set).slice(0, 3);
        })();
        const readName = nm => { try { return draft.eval(prefix + engineCode(nm)); } catch (e) { return undefined; } };
        /* 这一行会被写的那几个名字：体里写过的 + 句子里左边带修改赋值的。
           「看值」得能原样摆回去——`aa加是乙` 是修改赋值，一跑就真把 aa 加上去了，
           同一句连跑两三次，面板看见的 8 就变成 13、18 了。 */
        const watchNames = (() => {
          const set = new Set(bodyNames);
          const re2 = new RegExp('(?:^|\\s)(' + NAME_RE + ')[^\\s是为←]{0,2}\\s*(?:是|←)');
          for (const t of scanTexts) {
            const m = String(t).match(re2);
            if (m && m[1]) set.add(m[1]);
          }
          return Array.from(set).slice(0, 6);
        })();
        const snapNow = () => {
          const o = {};
          for (const nm of watchNames) { const v = readName(nm); if (v !== undefined) o[nm] = v; }
          return o;
        };
        const putBack = o => {
          const put = {};
          for (const k in o) put[k] = o[k];
          if (!Object.keys(put).length) return;
          try { draft.bind(put); } catch (e) { /* 摆不回去就拉倒，演练会话是一次性的 */ }
        };
        /* 整段先跑一遍：拿到整个函数的结果（末句的值）。跑完立刻把这一行开始前的
           样子摆回去——下面还要逐句重放，不能从「已经算过一次」的状态起跑，
           否则第一句就会在已经加过的 aa 上再加一遍。 */
        let finalVal, finalErr = null;
        const preLine = snapNow();
        guardRef(symCode);
        try { finalVal = draft.eval(prefix + engineCode(symCode)); }
        catch (e) {
          const msg = String((e && (e.display || e.message)) || e).split('\n')[0];
          if (isFnCross(msg)) finalVal = undefined; else finalErr = msg;
        }
        putBack(preLine);
        /* 看值（读回名字、拿显示文本）都是“白看”：拍下状态，看完摆回去。
           读一次 `aa加是乙` 也是真跑，不摆回去就等于又加了一遍。 */
        const peek = fn => { const snapd = snapNow(); try { return fn(); } finally { putBack(snapd); } };
        /* ── 体的根是「门」时：一道门一道门地问，走的那一支再逐句真跑 ─────────
           `乙小0若a是减乙 句 a乘2;乙` 这一类：乙 = -3，门成立，这一支里排着两句，
           第一句把 a 存成 3，第二句 a乘2 交回 6 —— 6 就是这道门交回的值，也是函数的值。
           以前先按「句」切，门被劈开了：第 1 句 `乙小0若a是减乙` 单独跑不了，
           第 2 句 `a乘2;乙` 又只剩后半截，两边的账都对不上。 */
        if (bodyPlan.gate) {
          const showVal = (t, v) => {
            if (v === undefined) return '';
            const d = peek(() => displayOf(draft, String(t || ''), v));
            return d || resultText(v);
          };
          /* 一句真跑：跑完读回名字，量「从几变到几」，出显示文本。
             commit=false 的那几支只看不动，跑完立刻摆回去。 */
          const runOne = (sn, commit) => {
            const bare = String(sn.sym || '').replace(/^(?:出是|⎕←|□←)\s*/, '').trim();
            const am = bare.match(/^(.*?)\s*(?:是|←)\s*([\s\S]+)$/);
            const runText = subst(bare);
            const snapd = snapNow();
            let value, err = null;
            try { value = draft.eval(prefix + engineCode(runText)); }
            catch (e) {
              err = String((e && (e.display || e.message)) || e).split('\n')[0];
              value = undefined;
            }
            const afterS = snapNow();
            const nm0 = am ? String(am[1]).trim() : '';
            const rb = (am && nm0) ? peek(() => readBack(draft, nm0, prefix)) : null;
            if (rb && rb.value !== undefined) value = rb.value;
            const nm = (rb && rb.name) ? rb.name
              : ((nm0.match(/[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*/) || [])[0] || '');
            let display = '';
            if (nm) display = peek(() => displayOf(draft, nm, value));
            if (!display) display = peek(() => displayOf(draft, bare, value));
            let mut = null;
            if (am && nm) {
              const from = snapd[nm] === undefined ? '' : resultText(snapd[nm]);
              const to = afterS[nm] === undefined
                ? (value === undefined ? '' : resultText(value))
                : resultText(afterS[nm]);
              mut = { name: nm, from, to };
            }
            if (!commit) putBack(snapd);
            return { value, display, err, mut };
          };
          /* ── 体里带 ∇（自呼）的那一句：它单跑一定跑不动（∇ 只活在自己的函数体里）。
             真被走到的那一支，末句交回的值就是整个函数的值（finalVal 已经算过）；
             再顺着「自呼」把一层一层喂了什么、交回几量出来。 */
          const hasSelf = t => /[∇⍢循]/.test(String(t || ''));
          const recTrace = (src0, hz0) => {
            /* 两种「自己再来一遍」：递（∇）只换参数，操作数不动；
               循（⍢）连操作数一起重新递进去。长得像，账不一样。 */
            const src = String(src0 || body);
            const atOr = src.lastIndexOf('⍢'), atNab = src.lastIndexOf('∇');
            const isOp = atOr >= 0 && atOr > atNab;
            const at = isOp ? atOr : atNab;
            if (at < 0) return null;
            const argTxt = String(after || '').trim();
            if (!isOp && (leftArg || !argTxt)) return null;
            /* 自呼时喂下去的那个数：∇ 后面那一截表达式算出来就是它（`∇≤乙` 就是 乙-1）。 */
            const tailSp = splitSpans(src.slice(at + 1), ch => ch === ';' || ch === '；' || ch === '◇' || ch === '句' || ch === '\n');
            const tailSrc = tailSp.length ? tailSp[0].text.trim() : '';
            if (!tailSrc) return null;
            /* 循 的每一层：整条调用（`+op 5`）把末尾那个数换成 k 再算一次；
               递 的每一层：整段 `{ … }` 拿 k 当实参。 */
            let callHead = '';
            if (isOp) {
              const call = argTxt.replace(/^[◇；;\s句]+/, '').replace(/[◇；;\s句]+$/, '').trim();
              const cm = call.match(/^([\s\S]*?)\s*(-?\d+(?:\.\d+)?)$/);
              if (cm && cm[1].trim()) callHead = cm[1].trim();
              else if (leftArg) {
                /* 函数没有名字、左操作数挂在花括号外面（`加{…} 3`）：
                   每轮重算的那句话就是「左操作数 + 花括号 + 这一轮的数」。
                   以前只认函数名，这里拼不出调用头就整条链放弃，于是明明能算出的行
                   也只给骨架——跟有名的那种写法长得不一样，正是这个原因。 */
                callHead = String(leftArg).trim() + cps.slice(0, dfnClose + 1).join('');
              }
              if (!callHead) return null;
            }
            let cur = (isOp ? (argTxt.match(/-?\d+(?:\.\d+)?/g) || []).slice(-1)[0] : argTxt.replace(/负/g, '-').trim()) || '';
            if (!/^-?\d+(?:\.\d+)?$/.test(cur)) return null;
            if (Math.abs(Number(cur)) > 12) return null;
            const headSrc = cps.slice(0, dfnClose + 1).join('');
            const valAt = k => {
              try { return draft.eval(prefix + engineCode(isOp ? callHead + ' ' + String(k) : headSrc + ' ' + String(k))); } catch (e) { return undefined; }
            };
            const argAt = k => {
              const t = isOp
                ? substOne(tailSrc, '乙ω', String(k))
                : substOne(substOne(tailSrc, '甲α', String(k)), '乙ω', String(k));
              try { return draft.eval(prefix + engineCode(t)); } catch (e) { return undefined; }
            };
            /* 循 的「这一轮先算出来的那一截」在 ⍢ 左边、左操作数再往左一格；
               递 的就是 ∇ 左边那一截。 */
            const leadSrc = (isOp
              ? src.slice(0, at).replace(/\s+$/, '').slice(0, -1).replace(/\s+$/, '')
              : src.slice(0, at)
            ).replace(/\s+$/, '').replace(/[×+\u00f7*\/≡<>~-]+$/, '').trim();
            const leadAt = k => {
              if (!leadSrc) return null;
              /* `≥`（进）就是「加一」：这一轮拿固定 1 去加「里面那遍」的数，
                 单看左边的字面值读不出数来，直接写 1。 */
              if (/^[≥进]$/.test(leadSrc.trim())) return 1;
              const t = substOne(substOne(leadSrc, '甲α', String(k)), '乙ω', String(k));
              try {
                const r = draft.eval(prefix + engineCode(t));
                return typeof r === 'number' ? r : null;
              } catch (e) { return null; }
            };
            const levels = [], nums = [];
            let k = Number(cur);
            for (let i = 0; i < 8; i++) {
              const v = peek(() => valAt(k));
              const nk = peek(() => argAt(k));
              const vt = (v === undefined) ? ''
                : (typeof v === 'number' ? resultText(v)
                  : (peek(() => displayOf(draft, headSrc + ' ' + String(k), v)) || resultText(v)));
              nums.push(typeof v === 'number' ? v : null);
              levels.push({ k: String(k), v: vt, lead: peek(() => leadAt(k)) });
              const nn = Number(nk);
              if (!Number.isFinite(nn) || nn === k || nn < 0) break;
              k = nn;
            }
            if (levels.length < 2) return null;
            /* 循 的每一层都得是算出来的数：只要有一层不是数（比如操作数没绑上，
               引擎把整段函数原样还回来），就别硬画一条看着像的链。 */
            if (isOp && nums.some(x => x === null)) return null;
            /* 这一轮到底在算几乘几：算子取这一句汉字写法里紧挨着「递」前面那个字（乘 / 加 / 减）。
               算出来的式子必须真等于这一轮的值，对不上就不写，绝不摆一个假的算式。 */
            const hzText = String(hz0 || '');
            const di = isOp ? hzText.lastIndexOf('循') : hzText.lastIndexOf('递');
            let opPre = di > 0 ? hzText.slice(0, di) : '';
            /* 循 的写法是 `X 循 Y 参数`：紧贴着「循」的那个字是左操作数，先摘掉它再看运算符。 */
            if (isOp) opPre = opPre.replace(/\s+$/, '').slice(0, -1);
            const opCh = opPre.trim().slice(-1);
            const opHz = '乘加减除'.includes(opCh) ? opCh
              : (opCh === '≥' || opCh === '进') ? '加'
                : (opCh === '≤' || opCh === '限' || opCh === '退') ? '减' : '';
            const calc = (a, b) => (opHz === '乘' ? a * b : opHz === '加' ? a + b : opHz === '减' ? a - b : opHz === '除' ? (b ? a / b : null) : null);
            const n = levels.length;
            levels.forEach((lv, i) => {
              lv.res = nums[i];
              lv.inner = i + 1 < n ? nums[i + 1] : null;
              lv.eq = '';
              if (i + 1 < n && typeof lv.lead === 'number' && typeof lv.inner === 'number' && opHz && typeof lv.res === 'number') {
                const r = calc(lv.lead, lv.inner);
                if (r !== null && Math.abs(r - lv.res) < 1e-9) {
                  lv.mul = `${resultText(lv.lead)} ${opHz} ${resultText(lv.inner)}`;
                  lv.eq = `${lv.mul} = ${resultText(lv.res)}`;
                }
              }
            });
            /* 自呼喂下去的那个名字：符号里是 ω（喂在右边的那一个），汉字写法跟它同一位置。 */
            let pName = '乙';
            const symB = Array.from(String(body)), hzB = Array.from(String(bodyHz || ''));
            if (symB.length === hzB.length) {
              const wi = symB.indexOf('ω');
              if (wi >= 0 && hzB[wi]) pName = hzB[wi];
            }
            const lastCh = t => Array.from(String(t || '').trim()).slice(-1)[0] || '';
            return {
              levels,
              sym: String(sn0Hz || '').trim() || String(body).trim(),
              pName,
              kind: isOp ? '循' : '递',
              leftOp: isOp ? lastCh(hzText.slice(0, di)) : '',
              rightOp: isOp ? (String(hzText.slice(di + 1)).trim()[0] || '') : '',
            };
          };
          let sn0Hz = '';
          /* 跑一份体：是门就继续问门，是一串句就一句一句跑（末句的值就是交回的值）。 */
          const runPlan = (pl, commit) => {
            if (pl.gate) {
              const items = [];
              let taken = -1, value, text = '';
              for (let k = 0; k < pl.gate.length; k++) {
                const it = pl.gate[k];
                let truthy = false;
                if (it.kind === 'gate') {
                  let cv;
                  try { cv = peek(() => draft.eval(prefix + engineCode(subst(it.cond)))); } catch (e) { cv = undefined; }
                  truthy = (cv === true || cv === 1);
                } else truthy = true;
                const takeNow = truthy && taken < 0;
                const sub = runPlan(it.body, !!commit && takeNow);
                items.push({
                  kind: it.kind,
                  cond: it.condHz || it.cond,
                  condTxt: it.kind === 'gate' ? (truthy ? '真' : '假') : '',
                  val: it.hz,
                  valVal: sub.text,
                  taken: takeNow,
                  sub: sub.rows,
                  rec: sub.rec || null,
                });
                if (takeNow) { taken = k; value = sub.value; text = sub.text; }
              }
              return { value, text, rows: [], gate: { items } };
            }
            const sents = pl.sents || [];
            const rows = [];
            let value, text = '', mut = null, err = null, self = false, selfSym = '', selfHz = '';
            for (const sn of sents) {
              const r = runOne(sn, commit);
              if (r.err) err = r.err;
              /* ∇ 单跑报「不认识 ∇」，这一句就是自呼：整道函数算得出的那个数才是它的值。 */
              if (hasSelf(sn.sym) && r.value === undefined) { self = true; selfSym = String(sn.sym); selfHz = String(sn.hz); }
              rows.push({
                label: sn.hz,
                val: r.mut ? `${r.mut.name} = ${r.mut.to}` : (r.display || (r.value === undefined ? '' : resultText(r.value))),
                eq: !r.mut,
              });
              value = r.value;
              mut = r.mut || null;
              text = r.display || (r.value === undefined ? '' : resultText(r.value));
            }
            let rec = null;
            if (self) {
              sn0Hz = sents.length ? sents[sents.length - 1].hz : '';
              if (commit && finalVal !== undefined) {
                value = finalVal;
                text = peek(() => displayOf(draft, symCode, finalVal)) || resultText(finalVal);
                rec = recTrace(selfSym, selfHz);
              } else {
                text = '';
              }
              err = null;
            }
            /* 一支里只有一句时，那句话的值就是这一支的值，不用再单列一行。 */
            return { value, text, rows: sents.length > 1 ? rows : [], mut, err, rec };
          };
          const keep0 = snapNow();
          const gp = runPlan(bodyPlan, true);
          /* 门算出来的值必须跟整行跑出来的对得上；对不上说明这个切法不是引擎认的那个，
             把状态摆回去，老老实实走下面按句跑的老路。 */
          const branchOk = !(finalVal !== undefined && gp.value !== undefined
            && resultText(gp.value) !== resultText(finalVal));
          if (branchOk) {
            const dv = finalVal !== undefined ? finalVal : gp.value;
            let gDisp = gp.text;
            if (finalVal !== undefined) {
              const d2 = peek(() => displayOf(draft, symCode, finalVal));
              if (d2) gDisp = d2;
            }
            const step = {
              node: { fn: { k: 'dfn' }, left: !!leftArg }, value: dv, display: gDisp,
              flat: false, ran: String(body).trim(), span: [dfnOpen + 1, dfnClose], mut: null,
            };
            const groups = [{
              span: [dfnOpen + 1, dfnClose], text: body, rawText: bodyHz,
              exprText: body, rawExprText: bodyHz,
              assign: false, assignName: '', scan: null, mut: null, gate: gp.gate, flat: false,
              steps: [step], probes: [], value: dv, display: gDisp,
              err: finalErr || null, onlyFn: false, covered: false, rest: 0,
            }];
            restoreRefs();
            const dfn = {
              left: String(leftArg || '').replace(/^[◇；;\s句]+/, '').trim(),
              right: String(rightArg || '').replace(/^[◇；;\s句]+/, '').trim(),
              final: dv === undefined ? '' : (typeof dv === 'number' ? resultText(dv) : (gDisp || resultText(dv))),
              sentences: [{
                hz: String(bodyHz).trim(), sym: String(body).trim(),
                val: gDisp || (dv === undefined ? '' : resultText(dv)),
                mut: null, gate: gp.gate, scan: null,
              }],
            };
            return { groups, verified: null, live: true, total: 1, truncated: 0, dfn };
          }
          putBack(keep0);
        }
        /* 一段「门链」（`条件 若 这一支 ; … ; 兜底`）真算一遍：一道门一道门地问，
          开门的那一支再算出它是几。条件、支都拿这一行自己的实参代进去。
          全是 peek，问完把状态摆回原样，接着往下跑不受影响。 */
        const gateOf = (symText, hzText) => {
          const gs = gateChain(symText);
          if (!gs) return null;
          const gh = gateChain(hzText);
          const hzItems = (gh && gh.length === gs.length) ? gh : gs;
          const runGate = t => draft.eval(prefix + engineCode(subst(t)));
          /* 值的写法跟结果卡一样（`"big"` 这种），别把一串字符写成「3 个：[…]」。 */
          const showVal = (t, v) => {
            if (v === undefined) return '';
            const d = peek(() => displayOf(draft, subst(t), v));
            return d || resultText(v);
          };
          const items = [];
          let result, takenIdx = -1;
          gs.forEach((it, k) => {
            const hzIt = hzItems[k] || it;
            if (it.last) {
              const v = peek(() => runGate(it.val));
              items.push({ kind: 'fallback', cond: '', condTxt: '', val: hzIt.val,
                valVal: showVal(it.val, v), taken: takenIdx < 0 });
              if (takenIdx < 0) result = v;
              return;
            }
            const cv = peek(() => runGate(it.cond));
            const truthy = (cv === true || cv === 1);
            const bv = peek(() => runGate(it.val));
            items.push({ kind: 'gate', cond: hzIt.cond, condTxt: truthy ? '真' : '假',
              val: hzIt.val, valVal: showVal(it.val, bv),
              taken: truthy && takenIdx < 0 });
            if (truthy && takenIdx < 0) { takenIdx = k; result = bv; }
          });
          return { items, result: result === undefined ? '' : resultText(result) };
        };
        let sentBefore = Object.assign({}, preLine);
        /* 引擎交回来的数列是 { shape: [n], data: {0:…,1:…} } 这个形状，
           不是 JS 数组；长度在 shape 里。 */
        const flatNums = v => {
          if (!v) return null;
          const sh = v.shape, dat = v.data;
          if (!sh || sh.length !== 1 || !dat) return null;
          const n = sh[0];
          if (!n || n > 12) return null;
          const arr = [];
          for (let k = 0; k < n; k++) {
            const x = dat[k];
            if (typeof x !== 'number') return null;
            arr.push(x);
          }
          return arr;
        };
        /* 这一句是不是「<花括号函数>遍<一串数>」：是的话就能一遍一遍地重放，
           把被写的名字每一遍的值都量出来（这才是“逐遍”的真账）。 */
        const scanShape = text => {
          let depth = 0, quote = null, at = -1;
          for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (quote) { if (ch === quote) quote = null; continue; }
            if (ch === '"' || ch === "'") { quote = ch; continue; }
            if (ch === '{' || ch === '(' || ch === '[') depth++;
            else if (ch === '}' || ch === ')' || ch === ']') depth--;
            /* 逐句的文本是符号写法：遍 写成 ¨；汉字写法也认。 */
            else if (depth === 0 && (ch === '遍' || ch === '¨')) at = i;
          }
          if (at < 0) return null;
          const fnPart = text.slice(0, at).trim();
          if (!fnPart) return null;
          /* 实参可能被套了几层括号：`(1 2 3)`、`(1 2 3)` 外面再套一层、
             或者写成 `[1 2 3]`。剥掉外面的壳，剩下必须正好是一串数字。 */
          const strip = t => {
            if (t.length < 3) return null;
            const o = t[0], c = t[t.length - 1];
            if (!((o === '(' && c === ')') || (o === '[' && c === ']'))) return null;
            let d = 0;
            for (let i = 1; i < t.length - 1; i++) {
              const q = t[i];
              if (q === '(' || q === '[' || q === '{') d++;
              else if (q === ')' || q === ']' || q === '}') { d--; if (d < 0) return null; }
            }
            return d === 0 ? t.slice(1, -1).trim() : null;
          };
          let inner = text.slice(at + 1).trim();
          for (let k = 0; k < 3; k++) {
            const t2 = strip(inner);
            if (t2 === null || !t2) break;
            inner = t2;
          }
          if (!inner) return null;
          const toks = inner.split(/\s+/).filter(Boolean);
          if (toks.length < 2 || toks.length > 12) return null;
          /* 只认纯数字串：矩阵、算出来的式子不敢乱截。 */
          if (!toks.every(t => /^-?\d+(?:\.\d+)?$/.test(t))) return null;
          return { fnPart, toks };
        };
        /* 交回来的那一串里第 idx 个。引擎的数列可能是 {shape,data}，
           也可能只有一项时直接给一个标量。 */
        const nthOf = (v, idx) => {
          if (v === undefined || v === null) return undefined;
          if (typeof v.length === 'number') return v[idx];
          if (v.shape && v.data) { const sh = v.shape; return sh.length === 1 ? v.data[idx] : undefined; }
          return undefined;
        };
        const groups = dfnSent.map((sd, i) => {
          const sentSym = sd.text;
          const rawSent = rawOf(sd.span) || sentSym;
          const bare = sentSym.replace(/^(?:出是|⎕←|□←)\s*/, '').trim();
          const am = bare.match(/^(.*?)\s*(?:是|←)\s*([\s\S]+)$/);
          const runText = subst(bare);
          const sc = scanShape(runText);
          const before = {};
          if (sc) for (const nm of bodyNames) before[nm] = readName(nm);
          let value, err = null, display = '', assign = false, assignName = '';
          try { value = draft.eval(prefix + engineCode(runText)); }
          catch (e) {
            err = String((e && (e.display || e.message)) || e).split('\n')[0];
            value = undefined;
          }
          /* 这一句跑完，被写的那个名字从几变到几：`aa加是乙` 就该写 aa：3 → 8，
             而不是让人对着一个 5 猜。 */
          const curSent = snapNow();
          let mut = null;
          if (am) {
            const rb = peek(() => readBack(draft, am[1], prefix));
            if (rb.value !== undefined) value = rb.value;
            assign = true; assignName = rb.name || am[1];
            const nm = rb.name || (String(am[1]).match(/^\s*([A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*)/) || [])[1];
            if (nm && sentBefore[nm] !== undefined && curSent[nm] !== undefined) {
              const from = resultText(sentBefore[nm]), to = resultText(curSent[nm]);
              if (from !== to) mut = { name: nm, from, to };
            }
            if (rb.name) display = peek(() => displayOf(draft, rb.name, value));
          }
          if (!display) display = peek(() => displayOf(draft, bare, value));
          if (!display) display = peek(() => displayViaRun(draft, bare));
          /* 这一句本身是一条门链（`a大9若"big";a大0若"small";"none"`）：
             门开没开、走的哪一支、那一支是几，都量出来，不只给个末值。 */
          let gate = null;
          if (!am && /[若?]/.test(bare)) gate = gateOf(bare, rawSent);
          sentBefore = curSent;
          /* 这一句交回一串数时，引擎本来是把它印成 `1 2 3`；
             拿回来的数组如果落到“包着 [1, 2, 3]”，容易被读成一个矩阵。 */
          let flatUsed = false;
          if (!display) { const flat = flatNums(value); if (flat) { display = flat.join(' '); flatUsed = true; } }
          /* 逐遍的真账：把 遍 拆成 1、2、3 截，一遍一遍重放，量被写的那几个名字。
             截到最后一截就是整句，所以重放完状态和“整句跑过”一模一样。 */
          let scan = null;
          if (sc && bodyNames.length) {
            /* 整句跑完的样子先记下来：截着跑如果不通，就照这个摆回去。 */
            const after = {};
            for (const nm of bodyNames) after[nm] = readName(nm);
            try {
              const rows = [];
              for (let k = 1; k <= sc.toks.length; k++) {
                const put = {};
                for (const nm of bodyNames) if (before[nm] !== undefined) put[nm] = before[nm];
                if (Object.keys(put).length) draft.bind(put);
                let ret;
                try {
                  const rv = draft.eval(prefix + engineCode(sc.fnPart + '遍(' + sc.toks.slice(0, k).join(' ') + ')'));
                  /* 这一遍自己交回来的那个数：只有一遍时引擎直接给标量，多遍给一串。 */
                  ret = (k === 1 && !(rv && (typeof rv.length === 'number' || rv.shape))) ? rv : nthOf(rv, k - 1);
                } catch (e2) { ret = undefined; }
                const cur = {};
                for (const nm of bodyNames) cur[nm] = readName(nm);
                rows.push({ cur, ret });
              }
              /* 遍 挨个喂的是哪一个参数：体内只写 甲 就喂甲，否则喂乙。 */
              const param = (/甲|α/.test(sc.fnPart) && !/乙|ω/.test(sc.fnPart)) ? '甲' : '乙';
              for (const nm of bodyNames) {
                const vals = rows.map(r => resultText(r.cur[nm]));
                if (vals.length > 1 && new Set(vals).size > 1 && vals[vals.length - 1] === resultText(after[nm])) {
                  scan = {
                    name: nm, vals, param,
                    steps: rows.map((r, idx) => ({
                      k: idx + 1,
                      arg: sc.toks[idx],
                      ret: r.ret === undefined ? '' : resultText(r.ret),
                      from: resultText(idx ? rows[idx - 1].cur[nm] : before[nm]),
                      to: resultText(r.cur[nm]),
                    })),
                  };
                  break;
                }
              }
            } catch (e) {
              /* 截着跑不通就把状态摆回整句跑完的样子，后面几句别跟着歪。 */
              try {
                const put = {};
                for (const nm of bodyNames) if (after[nm] !== undefined) put[nm] = after[nm];
                if (Object.keys(put).length) draft.bind(put);
              } catch (e2) { /* 摆不回去就算了，演练会话是一次性的 */ }
              scan = null;
            }
          }
          const isLast = i === dfnSent.length - 1;
          if (isLast && finalVal !== undefined) { value = finalVal; err = null; }
          if (isLast && finalErr) err = finalErr;
          if (isLast && !display) display = peek(() => displayOf(draft, symCode, finalVal));
          /* 中间句子单跑不出来（守卫、谓词本来就只活在花括号体里）不亮红：
             真正成败以整段跑的结果为准，错只挂在最后一句上。 */
          const shownErr = isLast ? err : null;
          const step = { node: { fn: { k: 'dfn' }, left: !!leftArg }, value, display, flat: flatUsed, ran: bare, span: sd.span, mut };
          return {
            span: sd.span, text: sentSym, rawText: rawSent,
            exprText: sentSym, rawExprText: rawSent,
            assign, assignName, scan, mut, gate, flat: flatUsed,
            steps: [step], probes: [], value, display, err: shownErr,
            onlyFn: false, covered: false, rest: 0,
          };
        });
        restoreRefs();
        /* 给「结构」那一块留一份能带数据画的分句表：每句的源码 + 这一句真算出来的值，
           遍 的那句再带上每一遍的输入、交回值和被写的名字怎么走。 */
        const lastDisp = groups.length ? (groups[groups.length - 1].display || '') : '';
        const dfn = {
          /* 调用处的实参：`◇ +op 5` 里那个 ◇ 只是分句符，不该混进「实参」里。 */
          left: String(leftArg || '').replace(/^[◇；;\s句]+/, '').trim(),
          right: String(rightArg || '').replace(/^[◇；;\s句]+/, '').trim(),
          /* 末句的值就是整个函数的结果。数字直接写；不是数字（比如一串字符）时，
             优先用这一句真正的显示文本，别把 "small" 写成「5 个：[…]」。 */
          final: finalVal === undefined ? ''
               : (typeof finalVal === 'number' ? resultText(finalVal)
               : (lastDisp || resultText(finalVal))),
          sentences: groups.map(g2 => ({
            hz: g2.rawText, sym: g2.text,
            val: g2.mut ? `${g2.mut.name}：${g2.mut.from} → ${g2.mut.to}`
                        : (g2.display || (g2.value === undefined ? '' : resultText(g2.value))),
            mut: g2.mut || null,
            gate: g2.gate || null,
            scan: g2.scan || null,
          })),
        };
        return { groups, verified: null, live: true, total: groups.length, truncated: 0, dfn };
      }
    }
    const plan = B.planProgram(encoded.code, encoded.names, encoded.funcs);
    if (plan.error) {
      /* lite 解析器只覆盖常见写法。整格退回时不要一次把整段算完（Day 2 的真实输入
         整段就是 7 秒，点开逐步面板等于又卡一次），改成按行顺推 + 同一条预算，
         每行只给“这一行算出的值”。 */
      const lines = splitLines(cps);
      const walk = live;
      const BUDGET = 900, t0 = performance.now();
      const late = () => performance.now() - t0 > BUDGET;
      const groups = [];
      let truncated = 0;
      for (let k = 0; k < lines.length; k++) {
        if (late()) { truncated = k; break; }
        const [ls, le] = lines[k];
        const text = cps.slice(ls, le).join('');
        if (!text.trim()) continue;
        const rawLine = rawCps.length === cps.length ? rawCps.slice(ls, le).join('') : text;
        /* 右边可以是空的（`x转←`、`x乘←` 这种「就地把动词用一遍」的写法）：
           以前这里要求 ← 后面至少一个字，于是这种行连值都读不出来。 */
        const asg = rawLine.match(/^(.*?)\s*(?:←|是)\s*([\s\S]*)$/);
        guardRef(rawLine);
        let value, err = null, onlyFn = false;
        try { value = walk.eval(prefix + engineCode(rawLine)); }
        catch (e) {
          const msg = String((e && (e.display || e.message)) || e).split('\n')[0];
          /* 这一行算出来是个函数：不是错，让它照常往下画（值由 run 显示出来）。 */
          if (isFnCross(msg)) onlyFn = true; else err = msg;
        }
        /* 赋值句要的是「左边那个变量跑完是多少」，不是等号右边那一截。
           `a加←3`（a 本来 10）右边只有 3，读右边就显示成 3；
           `s连"d"` 右边是 "d"，读右边就显示成 "d"。整句跑完去读左边的名字才看得见 13 和 "abcd"。 */
        let assignName = asg ? asg[1].trim() : '';
        let display = '';
        if (!err && asg) {
          const rb = readBack(walk, asg[1], prefix);
          if (rb.name) assignName = rb.name;
          if (rb.value !== undefined) value = rb.value;
          if (rb.name) display = displayOf(walk, rb.name, value);
        }
        if (!display) display = displayOf(walk, rawLine, value);
        groups.push({ span:[ls, le], text, rawText: rawLine, steps:[], value, display, err, onlyFn,
          rest:0, fallback:true, assign: !!asg, assignName });
        if (err) break;
        if (late()) { truncated = k + 1; break; }
      }
      if (!groups.length) {
        let value, err, onlyFn = false;
        guardRef(rawCode || symCode);
        const asg0 = String(rawCode || '').match(/^(.*?)\s*(?:←|是)\s*([\s\S]*)$/);
        try { value = walk.eval(prefix + engineCode(symCode)); }
        catch (e) {
          const msg = String((e && (e.display || e.message)) || e).split('\n')[0];
          if (isFnCross(msg)) onlyFn = true; else err = msg;
        }
        let display = '';
        if (asg0) {
          const rb0 = readBack(walk, asg0[1], prefix);
          if (rb0.value !== undefined) value = rb0.value;
          if (rb0.name) display = displayOf(walk, rb0.name, value);
        }
        if (!display) display = displayOf(walk, symCode, value);
        restoreRefs();
        return { groups:[{ span:[0, cps.length], text:symCode, rawText:rawCode, steps:[], value, display, err, onlyFn, rest:0, fallback:true }], verified:true, total:1 };
      }
      restoreRefs();
      return { groups, verified:true, live:true, total: lines.filter(l => cps.slice(l[0], l[1]).join('').trim()).length, truncated, ms: Math.round(performance.now() - t0) };
    }
    const nodes = plan.nodes || [];
    if (!nodes.length) return null;
    const calls = B.planCalls(plan);

    const bare = s => s.replace(/[ \t\n]/g, '');
    const groups = [];
    /* 顺推：整段只用一个会话从头走到尾。
       以前是“每句开一个空会话，把前面所有句子重放一遍”——
       17 句就要把 200 万项的数据重算十几遍（实测重放到第 24 句单次就 10 秒）。
       现在只算一遍；再配一道时间预算，超时就停下，把已经算好的部分交出去。 */
    /* 顺推也走同一个活会话：每一步 eval 都是纯表达式，不会把用户的数据算脏；
       赋值句写回的是同一个值。 */
    const walk = live;
    /* 平时 0.9 秒就收手，绝不让点开变成假死；
       只有用户主动点「精确展开每一步」时，才放到 8 秒真算一次。 */
    const BUDGET_MS = force ? 8000 : 1500, started = performance.now();
    const outOfTime = () => performance.now() - started > BUDGET_MS;
    let truncated = 0;
    for (let k = 0; k < nodes.length; k++) {
      /* 预算按“句”卡：宁可少展开两句，也不让点击变成几十秒的假死。 */
      if (outOfTime()) { truncated = k; break; }
      const nd = nodes[k].node || {};
      const isAssign = nd.k === 'assign' && nd.value && nd.value.span;
      const st = nodes[k].span[0], en = nodes[k].span[1];
      const text = cps.slice(st, en).join('');
      // 赋值语句整行没有返回值；逐步要看的是等号右边那个表达式。
      const exprSpan = isAssign ? nd.value.span : [st, en];
      // 赋值行里可能有多个「出是」（⎕← / □←）。它们是打印副作用，不是值；
      // 逐步求值前必须抹掉，否则 call 片段会变成“+\⎕←每步距离”，整段 eval 失败。
      const fmt = s => String(s).replace(/[⎕□]←/g, ' ');
      /* 取一个节点在用户原始写法里的那段源码（汉字/符号原样保留）。 */
      const armSrc = nd => (rawOf(nd.span) || cps.slice(nd.span[0], nd.span[1]).join('')).trim();
      /* 取出一个调用里该先单独成步的胳膊：fork 左右支、承（atop）内层。 */
      const innerArms = call => {
        const out = [];
        const fn = call.fn;
        if (!fn) return out;
        if (fn.k === 'fork') out.push([fn.l, 'l'], [fn.r, 'r']);
        else if (fn.k === 'derived' && fn.op === '∘') out.push([fn.R, 'in']);
        else if (fn.k === 'atop') out.push([fn.g, 'in']);
        return out;
      };
      /* 胳膊（裸动词碎片）单独成一步：拼上整句实参喂给引擎；啃不动就兜底隐藏。
         fork 的左右支、承的内层、花括号体内层都走这一条。
         srcOf 可换成本地源码解析器（花括号体内的节点坐标不在外层源码上）。 */
      const pushArmStep = (arm, side, args, srcOf, spanOverride, stripMark, rightNode) => {
        if (!arm || !arm.span) return;
        const resolver = srcOf || armSrc;
        let verb = resolver(arm);
        /* 胳膊步框住「动词 + 它吃到的参数」：起点取动词，终点取右侧参数子树的尾巴，
           和普通调用内层步的整棵子树框法一致；没给右侧参数时退回只框动词。 */
        let span = spanOverride || (rightNode && rightNode.span
          ? [arm.span[0], rightNode.span[1]] : arm.span);
        /* 下标归整个组合时，内层动词按裸动词算：把尾巴上的字母下标摘掉。 */
        if (stripMark) {
          const stripped = verb.replace(new RegExp('[' + LETTER_MARK + ']\\s*$'), '');
          if (stripped !== verb) verb = stripped;
        }
        const armCand = closeOpen(fmt(stripPrints(verb + (args ? ' ' + args : ''))));
        try {
          const value = walk.eval(prefix + engineCode(armCand));
          const display = displayOf(walk, armCand, value);
          steps.push({ node: arm, arm: side, value, display, ran: bare(armCand), span });
        } catch (e) {
          const text2 = displayViaRun(walk, armCand);
          if (text2) steps.push({ node: arm, arm: side, value: undefined, display: text2, ran: bare(armCand), span });
          else steps.push({ node: arm, arm: side, hide: true, span });
        }
      };
      const exprText = fmt(cps.slice(exprSpan[0], exprSpan[1]).join(''));
      const rawText = rawOf([st, en]) || text;
      const rawExprText = rawOf(exprSpan) ? fmt(rawOf(exprSpan)) : exprText;
      guardRef(rawText);
      const mine = calls.filter(c => c.span[0] >= st && c.span[0] < en);
      const steps = [], probes = [], noff = st;
      const visibleCalls = mine.slice(0, STEP_CAP);
      /* 「出是」（⎕←）只是打印副作用：真正算值时这里已经把它抹成空格。
         但逐步面板可以把它当成一个探针：在读某个变量之前，先把它的值
         单独摆出来。只认简单的数据变量，函数和未定义的名字直接跳过。 */
      const isNameStart = ch => !!ch && /[A-Za-z_\u4e00-\u9fff]/.test(ch);
      const isNamePart = ch => !!ch && /[A-Za-z0-9_\u4e00-\u9fff]/.test(ch);
      const probeNameSpan = at => {
        if (!isNameStart(cps[at])) return null;
        let j = at + 1;
        while (j < cps.length && isNamePart(cps[j])) j++;
        // 「⎕← 名字 ← 值」里的名字是赋值目标，不是要读的旧值。
        let k = j;
        while (k < cps.length && /\s/.test(cps[k])) k++;
        if (cps[k] === '←') return null;
        return [at, j];
      };
      const contains = (c, s, e) => c.span[0] <= s && c.span[1] >= e;
      const probeAt = new Map();
      for (const p of (encoded.prints || [])) {
        if (!(p.start >= st && p.start < en)) continue;
        const span = probeNameSpan(p.start);
        if (!span) continue;
        let best = null, before = 0;
        visibleCalls.forEach((c, i) => {
          if (!contains(c, span[0], span[1])) return;
          if (!best || (c.span[1] - c.span[0]) < (best.span[1] - best.span[0])) { best = c; before = i; }
        });
        const list = probeAt.get(before) || [];
        list.push({
          before,
          name: cps.slice(span[0], span[1]).join(''),
          rawName: rawOf(span) || cps.slice(span[0], span[1]).join(''),
          span,
          markerSpan: [p.mark[0], span[1]],
        });
        probeAt.set(before, list);
      }
      for (const list of probeAt.values()) list.sort((a, b) => b.span[0] - a.span[0]);
      const readProbe = p => {
        try {
          /* 一定用用户原样写的名字去算：toBpl 是逐字替换的显示层，
             「转置」「个」这种多字名字会被拆坏（转→⌽ + 置）。 */
          const v = walk.eval(prefix + engineCode(p.rawName || p.name));
          if (v === undefined || (B.isFn && B.isFn(v))) return;
          probes.push({
            before: p.before,
            name: p.name,
            rawName: p.rawName,
            /* span 一律用「整行」坐标（从第 0 个字符算起）：
               画的时候单句行画整行、多句行自己 slice，谁都不再二次减偏移。 */
            span: [p.span[0], p.span[1]],
            markerSpan: [p.markerSpan[0], p.markerSpan[1]],
            value: v,
            display: displayOf(walk, p.rawName || p.name, v),
          });
        } catch (e) { /* 变量还没定义，就不硬造一步 */ }
      };
      for (let ci = 0; ci < visibleCalls.length; ci++) {
        /* 大数据下每一步也可能要几百毫秒：一句里也别一口气全算完。 */
        if (outOfTime()) break;
        for (const p of (probeAt.get(ci) || [])) readProbe(p);
        const c = visibleCalls[ci];
        const ctSym = fmt(cps.slice(c.span[0], c.span[1]).join(''));
        /* 真正交给引擎的那段要还原成用户写的样子：
           lite 规划器用的是 ASCII 占位名/符号表，直接喂给引擎会「undefined name」。 */
        const ctRaw = rawOf([c.span[0], c.span[1]]);
        /* 「出是」已经是上面单独摆出来的「先看看」那一步了。带着它算这一步，
           引擎会先把左右两个操作数各印一遍、再印结果——数据就又混进结果里了
           （左边数据在第 0 步、右边数据在第 1 步都看过了，第三步只要结果）。
           所以交给引擎的这段先把打印记号抹成等长空格：位置一一对得上，值照样算。 */
        const candSym = closeOpen(ctSym), ran = bare(candSym);
        const cand = closeOpen(fmt(stripPrints(ctRaw != null ? ctRaw : ctSym)));
        /* 分叉（fork）、承（∘ 流水线）：先把各胳膊喂上实盘算出来，再交给外层合。
           规划器里承可能记成 derived(∘) 用 R 装内层，也可能记成 atop 用 g 装内层。
           内层动词尾巴上的字母下标，引擎可能归到整个组合上（`÷∘≢ₐ`），也可能归到
           动词自己（`÷≢ₐ`）。问一次结构树：归组合的，内层步按裸动词算。 */
        const fn0 = c.fn;
        const isComp = fn0 && ((fn0.k === 'derived' && fn0.op === '∘') || fn0.k === 'atop');
        const markTop = isComp ? dissectCompositionMark(walk, candSym) : false;
        for (const [arm, side] of innerArms(c)) {
          const args = c.right ? armSrc(c.right) : '';
          pushArmStep(arm, side, args, null, null, markTop && side === 'in', c.right);
        }
        /* 链式外层步：组合有内层步算出来后，外层动词接着这个结果走。
           外层动词取 derived 的 L / atop 的 f；内层步没算出来就不链，退回整句整步。 */
        const outerNode = isComp ? (fn0.k === 'atop' ? fn0.f : fn0.L) : null;
        const innerStep = steps.find(s => s.arm === 'in' && !s.hide);
        const chained = !!(outerNode && outerNode.span && innerStep);
        /* 花括号函数（dfn）：体是单句普通表达式时，参数换成实参后重走一遍规划器，
           把体内的 fork/承内层也拆出来。体里的节点坐标不在外层源码上，源码按本地体解析，
           高亮退回整把调用框；复杂体（赋值/门链/自呼）规划不出来就不拆，照旧整步显示。 */
        if (c.fn && c.fn.k === 'dfn') {
          const o0 = c.fn.span[0], o1 = c.fn.span[1];
          const bodySym = cps.slice(o0 + 1, o1 - 1).join('');
          const bodyHzRaw = rawOf([o0 + 1, o1 - 1]);
          const rightArgs = c.right ? armSrc(c.right) : '';
          const leftArgs = c.left ? armSrc(c.left) : '';
          const subSym = bodySym.replace(/ω/g, rightArgs ? ' ' + rightArgs : '').replace(/α/g, leftArgs ? ' ' + leftArgs : '');
          const subHz = (bodyHzRaw || bodySym).replace(/乙/g, rightArgs ? ' ' + rightArgs : '').replace(/甲/g, leftArgs ? ' ' + leftArgs : '');
          const bodyPlan = B.planProgram(subSym, [], []);
          if (!bodyPlan.error) {
            const bCalls = B.planCalls(bodyPlan);
            const bSymArr = Array.from(subSym), bHzArr = Array.from(subHz);
            const bSrc = nd => {
              const useHz = bHzArr.length === bSymArr.length;
              return (useHz ? bHzArr : bSymArr).slice(nd.span[0], nd.span[1]).join('').trim();
            };
            /* 体内胳膊的坐标是替换后体串上的：参数之前的片段没移位，按花括号内偏移
               映射回外层行坐标；跨到替换参数块上的片段对不齐，退回整把调用框。
               paren:true 的胳膊 span 把外层括号也算进去了，高亮往里收一格，只框动词本身。 */
            const paramIdx = Math.max(bodySym.indexOf('ω'), bodySym.indexOf('α'));
            const mapOuter = arm => {
              let a = arm.span[0], b = arm.span[1];
              if (arm.paren) { a += 1; b -= 1; }
              if (paramIdx < 0 || b <= paramIdx) return [o0 + 1 + a, o0 + 1 + b];
              return c.span;
            };
            for (const bc of bCalls) {
              const bArgs = bc.right ? bSrc(bc.right) : '';
              for (const [arm, side] of innerArms(bc)) pushArmStep(arm, side, bArgs, bSrc, mapOuter(arm));
            }
          }
        }
        try {
          const value = walk.eval(prefix + engineCode(cand));
          const display = displayOf(walk, cand, value);
          /* 外层步的高亮框回整句：内层已经算过的动词和数据一起框住，
             只在函数位和标签上标明这一步走的是外层动词。 */
          if (chained) steps.push({ node: c, outer: outerNode, inner: innerStep, chained: true, value, display, ran, span: [c.span[0], c.span[1]] });
          else steps.push({ node: c, value, display, ran, span: [c.span[0], c.span[1]] });
        }
        catch (e) {
          /* eval 啃不动的数组/矩阵调用：用 run 打印一次，至少把值当“显示文本”摆出来。 */
          const text2 = displayViaRun(walk, cand);
          if (text2) steps.push({ node: c, value: undefined, display: text2, ran, span: [c.span[0], c.span[1]] });
          else steps.push({ node: c, hide: true, span: [c.span[0], c.span[1]] });
        }
      }
      for (const p of (probeAt.get(visibleCalls.length) || [])) readProbe(p);
      const lastStep = steps[steps.length - 1];
      const covered = !!(lastStep && !lastStep.hide && lastStep.ran === bare(exprText));
      /* 赋值句必须整句跑一次，否则这个名字根本没被写进会话（下一步就会说“未定义”）。
         非赋值句的最后一个调用就是整句时，值已经算过了，不必重算。 */
      /* 整句要跑原始写法：lite 规划用的 ASCII 占位名（α、ω…）在引擎里是保留符号，
         写成 α ← … 会报 “cannot be assigned here”，所以这里换回用户自己写的那段。 */
      const stmtText = rawOf([st, en]) || text;
      const leftRaw = isAssign ? (rawOf([st, exprSpan[0]]) || '') : '';
      let value, err = null, onlyFn = false;
      if (covered && lastStep.value !== undefined && !isAssign) value = lastStep.value;
      else {
        let ran = false;
        try { value = walk.eval(prefix + engineCode(stmtText)); ran = true; }
        catch (e) {
          const msg = String((e && e.message) || e).split('\n')[0];
          if (isFnCross(msg)) onlyFn = true; else err = msg;
        }
        if (isAssign) {
          /* 赋值句的 eval 返回值是「右边算出来那一截」，不是这一格最后落下的值。
             变量已经写进会话了，去把它读回来——`a加←3` 要读的是 a，不是右边那个 3。 */
          if (ran) {
            const rb0 = readBack(walk, leftRaw, prefix);
            if (rb0.value !== undefined) value = rb0.value;
          } else if (!onlyFn) {
            /* 整句写不进会话时（个别名字和引擎保留名撞车），至少把右边算出来给人看。 */
            try { value = walk.eval(prefix + engineCode(rawOf(exprSpan) || exprText)); err = null; } catch (e3) {}
          }
        }
      }
      const rbA = isAssign ? readBack(walk, leftRaw, prefix) : { name: '', value: undefined };
      let display = '';
      if (rbA.name) display = displayOf(walk, rbA.name, value);
      if (!display) display = displayOf(walk, rawExprText || exprText, value);
      if (!display && (err || value === undefined)) {
        /* 整句 eval 失败（数组/矩阵、或 hanzi 别名只认 run 不认 eval）时，
           换成“打印一次”把值取回来，别让这一行变成空白。 */
        const viaRun = displayViaRun(walk, rawExprText || exprText);
        if (viaRun) { display = viaRun; if (/undefined name/i.test(String(err || '')) || isFnCross(err)) err = null; }
      }
      /* 数列的最后一步：把前面算出的几项并成一个向量。
         这一步以前根本不存在——`( 进 3 ) 5` 只画出 `( 进 3 )` = 4，
         紧跟着就没了：5 没露过面，「并成 4 5」也没露过面，看着像只算了一步。
         只在「确实有调用步骤、整句又没被最后那一步覆盖」时补，
         纯字面量行（`1 2 3`）不凭空加一步。 */
      const exprNode = isAssign ? (nd.value || {}) : nd;
      if (exprNode.k === 'strand' && steps.length && !err
          && !(covered && lastStep.value !== undefined)
          && (value !== undefined || display)) {
        /* 赋值句高亮等号右边那一串，不要连名字一起框上。 */
        steps.push({ join: true, node: exprNode, value, display,
          span: isAssign ? [exprSpan[0], exprSpan[1]] : [st, en], ran: '', covered: false });
      }
      const shown = steps.filter(s => !s.hide).length;
      const nameText = isAssign ? (rbA.name || leftRaw.replace(/[←是\s]+$/,'').trim()) : '';
      groups.push({ span: [st, en], text, rawText, exprText, rawExprText, assign: isAssign, assignName: nameText, steps, probes, value, display, err, onlyFn,
        covered: covered && lastStep.value !== undefined,
        rest: Math.max(0, mine.length - Math.max(shown, covered && lastStep.value !== undefined ? 1 : 0)) });
      if (err) break;
      if (outOfTime()) { truncated = k + 1; break; }
    }
    /* 这一行太长，逐句预算用完了（rest>0）、又没算出值：
       直接用 Run 时记下的这一行的值，别让面板只剩“还有 N 个没显示”。 */
    if (tr && tr.ready) {
      for (const g of groups) {
        if (g.rest > 0 && g.display === '' && g.value === undefined && !g.err) {
          g.value = tr.value;
          g.display = tr.clipped ? '' : (tr.text || '');
          g.fromRun = true;
        }
      }
    }
    /* 以前这里会为了“核对”再开一个新会话重跑一遍。引擎只有一份全局工作区，
       新开会话 = 把用户的变量全清空，所以核对这步取消：verified 一律 null。 */
    const verified = null;
    // 解析器没认出任何一句（例如「形」「个」这类不在 lite 语法里的写法）时，
    // 不要留一个空面板：至少把整句算出的值摆出来，保证结果卡不是空的。
    if (!groups.length && !/^\s*(?:⍝|#)/.test(symCode)) {
      let value, err;
      guardRef(rawCode || symCode);
      try { value = draft.eval(prefix + engineCode(rawCode || symCode)); }
      catch (e) { err = String(e && e.message || e); }
      const asg1 = String(rawCode || '').match(/^(.*?)\s*(?:←|是)\s*([\s\S]+)$/);
      let display = '';
      if (asg1) {
        const rb1 = readBack(draft, asg1[1], prefix);
        if (rb1.value !== undefined) value = rb1.value;
        if (rb1.name) display = displayOf(draft, rb1.name, value);
      }
      if (!display) display = displayOf(draft, asg1 ? asg1[2].trim() : (rawCode || symCode), value);
      restoreRefs();
      return { groups:[{ span:[0, cps.length], text:symCode, rawText:rawCode, steps:[], value, display, err, rest:0, fallback:true }], verified:true, total:1 };
    }
    restoreRefs();
    return { groups, verified, live:true, total: nodes.length, truncated, ms: Math.round(performance.now() - started) };
  }

  /* ── 渲染 ─────────────────────────────────────────────────── */
  const BASE_FS = 10.24, BASE_CODE_FS = 16, MIN_META_FS = 9.5;
  /* 预览只给“一眼的量”。规则三条：
     ① 9.5px 下能一行放下 → 原样显示；
     ② 放不下 → 前 5 + … + 后 5，标总共几项；
     ③ 还放不下 → 缩到前 3 + 后 3；再不行按字数留两头。最多占两行。
     完整值不丢：「展开」行和右边结果卡都还是全长。 */
  const PREVIEW_KEEP = 5, PREVIEW_KEEP_MIN = 3, PREVIEW_LINES = 8, PREVIEW_ROW_KEEP = 3;
  const charUnits = s => { let w = 0; for (const ch of s) w += (ch.charCodeAt(0) > 0x2e7f && ch !== '…') ? 2 : 1; return w; };
  function clipPreviewLine(line, cap) {
    const toks = line.match(/"[^"]*"|\S+/g) || [];
    if (toks.length > PREVIEW_KEEP_MIN * 2) {
      for (const k of [PREVIEW_KEEP, PREVIEW_KEEP_MIN]) {
        if (toks.length <= k * 2) continue;
        const cand = toks.slice(0, k).join(' ') + ' … ' + toks.slice(-k).join(' ') + `（共 ${toks.length} 项）`;
        if (charUnits(cand) <= cap) return cand;
      }
    }
    /* 单项本身就很长（一整个长字符串、一个大块）：按字数从两头留。 */
    const cps = Array.from(line);
    const tailLen = Math.max(12, Math.floor(cap / 6));
    const headLen = Math.max(12, cap - tailLen - 26);
    if (cps.length <= headLen + tailLen) return line;
    return cps.slice(0, headLen).join('') + ' … ' + cps.slice(-tailLen).join('') + `（共 ${cps.length} 字）`;
  }
  function previewText(txt, avail) {
    const cap = Math.max(24, Math.floor((avail || 474) / (0.6 * MIN_META_FS)));
    const lines = String(txt == null ? '' : txt).split('\n');
    const clipped = lines.length > PREVIEW_LINES;
    const shown = clipped
      ? lines.slice(0, PREVIEW_ROW_KEEP).concat(['…'], lines.slice(-PREVIEW_ROW_KEEP))
      : lines;
    /* 一行放得下就不动；放不下才截，且最多占两行的宽度。 */
    const out = shown.map(ln => (ln === '…' ? ln : (charUnits(ln) <= cap ? ln : clipPreviewLine(ln, cap * 2))));
    if (clipped) out[out.length - 1] += `（共 ${lines.length} 行）`;
    return out.join('\n');
  }
  function fitMeta(meta, txt) {
    const lines = txt.split('\n');
    let L = 0;
    for (const ln of lines) {
      let w = 0;
      for (const ch of ln) w += (ch.charCodeAt(0) > 0x2e7f && ch !== '…') ? 2 : 1;
      if (w > L) L = w;
    }
    const avail = (meta.clientWidth || 480) - 6;
    if (!L || !avail) { meta.style.fontSize = BASE_FS + 'px'; return; }
    /* 不再为了塞进一行把字压到 6px：9.5px 是地板，放不下就换行（CSS 里 pre-wrap）。 */
    meta.style.fontSize = Math.max(MIN_META_FS, Math.min(BASE_FS, avail / (L * 0.6))).toFixed(2) + 'px';
  }
  function fitCodeRow(el) {
    const L = Number(el.dataset.len) || 0;
    if (!L) return;
    const avail = (el.clientWidth || 480) - 4;
    if (!avail) return;
    el.style.fontSize = Math.max(7, Math.min(BASE_CODE_FS, avail / (1.2 * L))).toFixed(2) + 'px';
  }
  /* 大值也给一份“展开”：前 5 行 + 后 5 行，每行前 5 个 + 后 5 个。
     只读这几十个格子，不复制整份数据，200 万项也一样快。 */
  const VIEW = 5;
  function rowIdx(n) {
    if (n <= VIEW * 2) return Array.from({ length: n }, (_, i) => i);
    return [0, 1, 2, 3, 4, '…'].concat(Array.from({ length: VIEW }, (_, i) => n - VIEW + i));
  }
  function rowBits(x) {
    const s = seqOf(x);
    if (!s) return tokenOf(x);
    const n = s.n;
    if (!n) return '空';
    if (n <= VIEW * 2) {
      const parts = []; for (let i = 0; i < n; i++) parts.push(tokenOf(s.data[i]));
      return parts.join(' ');
    }
    const parts = [];
    for (let i = 0; i < VIEW; i++) parts.push(tokenOf(s.data[i]));
    parts.push('…');
    for (let i = n - VIEW; i < n; i++) parts.push(tokenOf(s.data[i]));
    return parts.join(' ');
  }
  function bigExpansion(v) {
    const top = seqOf(v);
    if (!top || top.shape.length !== 1 || top.n < 2) return null;
    let shaped = false;
    for (let i = 0; i < Math.min(top.n, 2); i++) {
      const it = top.data[i];
      if (it && typeof it === 'object') { shaped = true; break; }
    }
    if (!shaped) return null;
    const idx = rowIdx(top.n), cut = idx.includes('…');
    return {
      label: cut ? `展开：${Number(top.n).toLocaleString()} 项（前 ${VIEW} + 后 ${VIEW}，每行前 ${VIEW} + 后 ${VIEW}）`
        : `展开：${Number(top.n).toLocaleString()} 项`,
      lines: idx.map(i => i === '…' ? '…' : `[${i}] ${rowBits(top.data[i])}`),
    };
  }
  /* 一维纯数值/字符串：没有“行”可分，就按每行 10 个排开，同样只给前 5 行 + 后 5 行。
     这样“只要是数列就有展开”是真的，而不是只有嵌套数组才展开。 */
  const FLAT_ROW = 10;
  function flatExpansion(v) {
    const s = seqOf(v);
    if (!s || s.shape.length !== 1 || s.n < 2) return null;
    const first = s.data[0];
    if (first && typeof first === 'object') return null;   // 嵌套的交给 bigExpansion / expandedTrace
    const n = s.n;
    const starts = [], ends = [];
    for (let i = 0; i < n; i += FLAT_ROW) {
      starts.push(i); ends.push(Math.min(n, i + FLAT_ROW) - 1);
    }
    let si = starts, ei = ends;
    if (starts.length > VIEW * 2) {
      si = starts.slice(0, VIEW).concat(['…']).concat(starts.slice(-VIEW));
      ei = ends.slice(0, VIEW).concat(['…']).concat(ends.slice(-VIEW));
    }
    const lines = si.map((st, i) => {
      if (st === '…') return '…';
      const en = ei[i], bits = [];
      for (let j = st; j <= en; j++) bits.push(tokenOf(s.data[j]));
      return `[${st}${en > st ? '–' + en : ''}] ${bits.join(' ')}`;
    });
    return {
      label: `展开：${Number(n).toLocaleString()} 项（每行 ${FLAT_ROW} 个，前 ${VIEW} 行 + 后 ${VIEW} 行）`,
      lines,
    };
  }
  /* 只要值是一串东西就给一份展开；单个字符串 / 单个数值才没有展开可言。 */
  function expansionOf(v) {
    if (v == null || typeof v !== 'object') return null;
    const t = tooBig(v) ? bigExpansion(v) : expandedTrace(v);
    return t || flatExpansion(v);
  }
  function appendExpanded(meta, v) {
    const t = expansionOf(v);
    if (!t) return;
    const box = h('div', { class: 'stepExpand' });
    box.append(h('b', {}, t.label), '\n', t.lines.join('\n'));
    meta.append(box);
  }

  function stepRow(hzHTML, symHTML, fnText, glossText, cv, meta, hzLen, symLen) {
    const hz = h('div', { class: 'stepSrc', html: hzHTML });
    const sym = h('div', { class: 'stepSym', html: symHTML });
    hz.dataset.len = String(hzLen); sym.dataset.len = String(symLen);
    return h('li', { class: 'stepRow' }, cv, h('div', { class: 'stepRight' },
      hz, sym, h('div', { class: 'stepGl' }, fnText ? h('b', {}, fnText) : null, fnText ? ' ' : null, glossText), meta));
  }

  /* 展开过的面板按「哪一格 + 第几行 + 这段代码 + 会话版本」记着：
     同样的东西再展开一次，直接把算好的结果画出来（连 trace 都不用看）。 */
  const planCache = new Map();
  const PLAN_CACHE_MAX = 24;
  /* 画好的结构树也存一份：同一行代码再来一次就整块搬过去，不重跑引擎。 */
  const structCache = new Map();
  function hashText(s) {
    let x = 2166136261;
    for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); }
    return (x >>> 0).toString(36);
  }
  function planKey(info, raw, seed) {
    /* 只认「这一行的代码 + 前面几格代码」：代码一个字没改，展开结果就该原样复用，
       跟会话已经跑过多少格、跑过几次无关（演练会话每次都从同一个起点重放，结果只由代码决定）。 */
    return [info.row, info.start, hashText(raw), hashText((seed || []).map(s2 => String(s2.code || '')).join('\u0001'))].join('|');
  }
  function rememberPlan(key, plan) {
    if (planCache.size >= PLAN_CACHE_MAX) planCache.delete(planCache.keys().next().value);
    planCache.set(key, plan);
  }

  function preciseButton(host, info, ms, label) {
    const cost = secs(ms);
    const ok = cost < 6;
    const btn = h('button', { class: 'stepPrecise', type: 'button' },
      ok ? `${label}（约 ${cost.toFixed(1)} 秒）` : `${label}（约 ${cost.toFixed(0)} 秒，先不展开）`);
    if (ok) btn.addEventListener('click', () => {
      btn.disabled = true;
      btn.textContent = '正在算…';
      render(host, info, { force: true });
    });
    else btn.disabled = true;
    return btn;
  }

  /* 演练会话是「一个模块实例一份工作区」：两个面板同时展开会互相 reset，
     算出来的值就会时好时坏。所以所有用演练会话的活排队跑，一次只跑一个。 */
  let drillQ = Promise.resolve();
  const withDrill = fn => {
    const p = drillQ.then(fn, fn);
    drillQ = p.then(() => {}, () => {});
    return p;
  };
  function render(host, info, opts) { return withDrill(() => renderInner(host, info, opts)); }
  async function renderInner(host, info, opts) {
    const body = host.querySelector('.stepBody');
    if (!body) return;
    const raw = String(info.code || '');
    if (!raw.trim()) { body.replaceChildren(note('这一行是空的。')); return; }
    const B = BPL();
    if (!B) { body.replaceChildren(note('逐步展开的解析器没加载上。')); return; }
    glyphSets();
    const symCode = Bi() ? Bi().toBpl(raw) : raw;
    const force = !!(opts && opts.force);
    const seed0 = cfg.getSeed ? cfg.getSeed(info.row, raw, info.lang, info.start) : [];
    const key = planKey(info, raw, seed0);
    let plan = (!force && planCache.get(key)) || null;
    if (plan && structCache.has(key)) {
      /* 代码一个字没改：结果和结构都原样搬回来，一处都不重算（不重放、不探测）。 */
      await drawPlan(plan, host, info, raw, symCode);
      addStructure(host, raw, info && info.bare, key);
      return;
    }
    /* 结果有、结构还没有（缓存被清过之类）：这一行照正常流程再算一次，顺手把结构也画上。 */
    plan = null;
    body.innerHTML = '<div class="stepNote">正在展开这一步…</div>';
    try {
      const seed = seed0;
      const names = new Set(cfg.getNames ? cfg.getNames() : []);
      const funcs = new Set();
      for(const it of (seed || [])){
        const code = String(it.code || '');
      // 名字用非贪婪匹配：像「每步距离是出是每步走向…」这种一行里有两个“是”，
      // 贪婪会把名字吃成「每步距离是出」，下一步解析就找不到「每步距离」。
      for(const m of code.matchAll(/(^|\n|◇|句)\s*([A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*?)\s*(←|是)/g)) names.add(m[2]);
      /* 函数名的来源跟「上色」用同一张表（window.AOC_DEFS）。
         以前这里只认 `名字 是 { … }`：点free 定义 `均 是 加总 除 数` 不算函数，
         于是 `12 形 均 样本` 被当成「两个名字并排」，解析直接失败，
         整行只能退成一步——用户看到的就是“明明能拆两步，却只给一个值”。
         AOC_DEFS 是页面那个扫描器挂出来的，扫不扫得着由它一张嘴决定；
         扫不到（老页面/表没挂上）才退回老的花括号规则。 */
      const scanDefs = (typeof window !== 'undefined' && window.AOC_DEFS && window.AOC_DEFS.scan)
        ? window.AOC_DEFS : null;
      if(scanDefs){
        /* known 传 funcs：前面几行认出来的函数，能帮这一行判「点free 的 train」，
           比如 `散 是 {…}` 先认成函数，下一行 `标差 是 根 承 散` 才判得动。 */
        for(const d of scanDefs.scan(code, { known:funcs })) if(d.kind === 'fn' && d.name) funcs.add(d.name);
      }
      // 花括号定义照旧再记一遍：两种来源都收，宁可多认一个，不要漏。
      if(/^[^\s]+\s*(?:是|←)\s*\{[\s\S]*\}\s*$/.test(code.trim())){
        const fm = code.trim().match(/^([^\s]+)\s*(?:是|←)/);
        if(fm) funcs.add(fm[1]);
      }
      }
      plan = await planSteps(symCode, raw, seed || [], names, funcs, { row: info.row, start: info.start, lang: info.lang, force });
    } catch (e) { plan = null; console.warn('逐步展开失败', e); }
    if (plan && plan.noSession) {
      /* 会话正被某一格占着。等它跑完自己再来一次，别让用户盯着空面板。 */
      const tries = Number((opts && opts.idleRetry) || 0);
      if (tries < 40) {
        body.replaceChildren(note('正在跑别的格，等它跑完这里自动展开…'));
        setTimeout(() => render(host, info, Object.assign({}, opts, { idleRetry: tries + 1, force: false })), 700);
        return;
      }
      body.replaceChildren(note('这一格还在跑，跑完再点一次就行。'));
      return;
    }
    if (!plan) { body.replaceChildren(note('该代码的逐步展开暂不可用。结果照常显示。')); return; }
    try { host.__plan = plan; } catch (e) {}
    /* 走「读上次跑完的记录」这条路时没有会话：结构树要拿样值真跑一遍，
       这里补一个演练会话（前面几格重放进去），否则结构要等第二次打开才出现。 */
    if (!structSess || structKey !== key) {
      try {
        const live = await openDrill();
        if (live) { structSess = live; structKey = key; replayInto(live, seed0 || []); }
      } catch (e) { structSess = null; structKey = null; }
    }
    /* 这个会话是「这一行 + 这段前文」的，认个门牌号，别拿别人的会话去探结构。 */
    if (structSess) structKey = key;
    if (!plan.fromTrace) rememberPlan(key, plan);
    await drawPlan(plan, host, info, raw, symCode);
    addStructure(host, raw, info && info.bare, key);
  }

  /* ── 结构树：只挂在「名字 是 …」这种定义/赋值行、以及「这一行本身就是函数」的行上 ──
     别的行一根汗毛都不动。树由引擎画（trees 开关临时打开又关回），
     跑在面板自己的演练会话上，不碰页面正在用的那一份。 */
  function addStructure(host, raw, bare, key) {
    const body = host && host.querySelector('.stepBody');
    if (!body) return;
    const old = body.querySelector('.stepStruct');
    if (old) old.remove();
    const TREE = window.AOC_TREE;
    if (!TREE) return;
    /* 画过就存一份：同一个 key（同一行代码 + 同样的前文）再来一次，直接把这棵画好的树搬过来，
       事件、小三角、点击摊开都还在，一点计算都不用重做。 */
    if (key && structCache.has(key)) {
      const cached = structCache.get(key);
      body.append(cached);
      return;
    }
    /* 结构树也用演练会话：它要拿样值真跑一遍（把 { … } 当函数调用），
       跑在页面会话上一样有把变量算脏的风险；演练会话算完就丢，最干净。 */
    let live = (structSess && structKey === key) ? structSess : null;
    if (!live && drillMod) { try { live = new drillMod.Session(); } catch (e) { live = null; } }
    if (!live) { try { live = cfg.getLiveSession ? cfg.getLiveSession() : null; } catch (e) { live = null; } }
    if (!live) return;
    let out = null;
    try { out = TREE.of(live, cfg.prefix || '', raw, { bare: !!bare }); } catch (e) { out = null; }
    if (!out) return;
    const block = h('div', { class: 'stepStruct' });
    if (key) {
      if (structCache.size >= 24) structCache.delete(structCache.keys().next().value);
      structCache.set(key, block);
    }
    block.append(h('div', { class: 'stepStructHead' }, '结构'));
    /* ── 多句花括号体：把「这一行真跑的那一遍」摆成树 ──────────────────
       引擎对这种体不给树（体里挤着好几句，一张树装不下），但我们刚才逐句单跑
       时已经拿到了真值。这里就把这份真账画出来：一句一行，遍 的那句再展开成
       每一遍（喂了什么、交回什么、被写的名字怎么走），右边一列是这一句的值。
       和前面「带实参的树」是同一个意思：不是照着源码描骨架，是拿数据真算一遍。 */
    const dt = (host && host.__plan && host.__plan.dfn) || null;
    if (dt && dt.sentences && dt.sentences.length) {
      const rows = [];
      const push = (ticks, label, val, eq) => rows.push({ ticks, label, val: val || '', eq: !!eq });
      const argTxt = (dt.left && dt.right)
        ? `左边 ${dt.left}、右边 ${dt.right}`
        : (dt.right ? `${dt.right}` : (dt.left ? `${dt.left}` : ''));
      push([], '这一行', dt.final, true);
      dt.sentences.forEach((sg, i) => {
        const last = i === dt.sentences.length - 1;
        push(last ? ['end'] : ['el'], `第 ${i + 1} 句　${sg.hz}`, sg.scan ? '交回 ' + sg.val : sg.val, true);
        if (sg.scan && sg.scan.steps && sg.scan.steps.length) {
          const base = last ? [''] : ['v'];
          sg.scan.steps.forEach((sd, k) => {
            const lastK = k === sg.scan.steps.length - 1;
            const ticks = base.concat([lastK ? 'end' : 'el']);
            const val = (sd.from !== sd.to ? `${sg.scan.name} ${sd.from} → ${sd.to}` : '')
              + (sd.ret ? `　交回 ${sd.ret}` : '');
            push(ticks, `第 ${sd.k} 遍　${sg.scan.param || '乙'} = ${sd.arg}`, val.trim(), false);
          });
        }
        /* 体是一条门链：门开没开、走的是哪一支、那一支是几，一道一道摆出来。 */
        if (sg.gate && sg.gate.items && sg.gate.items.length) {
          const base = last ? [''] : ['v'];
          let no = 0;
          sg.gate.items.forEach((it, k) => {
            const lastIt = k === sg.gate.items.length - 1;
            const ticks = base.concat([lastIt ? 'end' : 'el']);
            if (it.kind === 'gate') {
              no += 1;
              push(ticks, `门 ${no}　${it.cond}`,
                `${it.condTxt}　→ ${it.val} = ${it.valVal}${it.taken ? '（走这支）' : ''}`, false);
            } else {
              push(ticks, `兜底　${it.val}`,
                `${it.valVal}${it.taken ? '（走这支）' : '（没走）'}`, false);
            }
            /* 这一支里还排着几句：一句一行挂在门的下面，末句的值就是这一支交回的。 */
            const sub = it.sub || [];
            sub.forEach((sd, j) => {
              const lastJ = j === sub.length - 1;
              push(base.concat(['v', lastJ ? 'end' : 'el']), sd.label, sd.val, sd.eq !== false);
            });
            /* 自呼的那一支：递（∇）一轮一轮往下；循（⍢）同样一轮一轮，只是操作数也重新给。
               这一轮拿谁乘谁、乘出几，链上直接写算式。 */
            const rec = it.rec && it.rec.levels ? it.rec.levels : [];
            const pNm2 = (it.rec && it.rec.pName) || '乙';
            const kd2 = (it.rec && it.rec.kind) || '递';
            rec.forEach((lv, j) => {
              const lastJ = j === rec.length - 1;
              /* 一轮比一轮深一格：自呼就是「往里再套一层」。 */
              const label = lastJ
                ? `${kd2} ${j + 1}　${pNm2} = ${lv.k}`
                : `${kd2} ${j + 1}　${pNm2} = ${lv.k}：${lv.mul || '这一轮'}`;
              push(base.concat(Array(Math.min(j, 5)).fill('v'), [lastJ ? 'end' : 'el']),
                label,
                lv.v === '' ? '' : (lastJ ? `${lv.v}（不用再往里走）` : lv.v), false);
            });
          });
        }
      });
      /* 一张窄卡里两列并排，值会被挤掉；这一棵树是「真算的账」，汉字一列就够看，
         符号写法在左边逐步执行里本来已经并排摆着了。 */
      const box = h('div', { class: 'stepTree' });
      for (const r of rows) {
        const line = h('div', { class: 'tvRow', style: 'display:flex;align-items:baseline' });
        for (const t of r.ticks) line.append(h('span', { class: 'tvTick' + (t ? ' ' + t : '') }));
        line.append(h('span', { class: 'tvLabel', style: 'flex:0 1 auto;min-width:0;white-space:normal' }, r.label));
        if (r.val) {
          line.append(h('span', { style: 'flex:1 1 auto;min-width:6px' }, ''));
          line.append(h('span', { style: 'flex:0 0 auto;opacity:.72;font-size:12px;padding-left:8px;white-space:nowrap' },
            (r.eq ? '= ' : '') + r.val));
        }
        box.append(line);
      }
      block.append(h('div', { class: 'stepTreeNote' }, '这一行真跑的那一遍' + (argTxt ? `：实参 ${argTxt}` : '') + '；右边是这一句（或这一遍）算出来的。'));
      block.append(box);
      block.append(h('div', { class: 'stepTreeNote' },
        '每一句的值、遍 的每一遍喂了什么、交回什么、谁跟着变了，都是这一行自己真跑出来的，不是照源码描的形状；末句的值就是整个函数的结果。'));
      body.append(block);
      return;
    }
    /* 树是前端画的：只把每行的「枝位 + 名字」交给 CSS，线由边框生成，
       这样行高放开给汉字，竖线也不会断。 */
    const treeBox = (text, hole, depth) => {
      const box = h('div', { class: 'stepTree' });
      const rows = TREE.rowsOf ? TREE.rowsOf(text) : [];
      if (!rows.length) { box.append(h('div', { class: 'tvRow' }, h('span', { class: 'tvLabel' }, text))); return box; }
      for (const row of rows) {
        const line = h('div', { class: 'tvRow' });
        for (const t of row.ticks) line.append(h('span', { class: 'tvTick' + (t ? ' ' + t : '') }));
        /* 两种折起来的叶子长得像，意思不一样：
           ▸ 是体里套着的内层函数，整段折成一片；
           ↻ 是「这里要再来一遍」的转圈那一处，回环不画，留给流程图。 */
        const label = String(row.label || '').trim();
        const recHole = !!hole && label === hole;
        const folded = /^\{[\s\S]*\}$/.test(label);
        line.append(h('span', { class: 'tvLabel' + (folded ? ' fold' : '') + (recHole ? ' hole' : '') }, row.label));
        if (recHole) line.append(h('span', {
          class: 'tvFold rec',
          title: '这一处是「再来一遍」：算式形状照旧，回环本身交给流程图',
        }, '↻'));
        else if (folded) {
          const mark = h('span', {
            class: 'tvFold foldClick',
            title: '这一段是体里套着的内层函数；点一下摊开看它里面怎么套',
          }, '▸');
          const pane = h('div', { class: 'tvOpen' });
          /* 点一下，就在这一行下面摊开：能摊成树就摊树，摊不成就摊骨架，再不成只给源码。
             最多再往里点两层，别让人一路点下去点不完。 */
          if ((depth || 0) < 2) {
            mark.addEventListener('click', ev => {
              ev.preventDefault();
              if (pane.dataset.built) { pane.classList.toggle('on'); return; }
              pane.dataset.built = '1';
              pane.classList.add('on');
              openInner(pane, label, (depth || 0) + 1);
              if (line.parentNode) line.parentNode.insertBefore(pane, line.nextSibling);
            });
          }
          line.append(mark);
        }
        box.append(line);
      }
      return box;
    };
    /* 摊开树里折着的那一片 `{ … }`：
       先试引擎——给一小段样值 ]dissect 一次，就有它自己那张树；
       摊不成（有门、多语句、里层还套着函数）就退一步摊骨架；
       骨架也说不清，就把这段源码照原文摆出来，不硬画。 */
    function openInner(pane, label, depth) {
      let out = null;
      try { out = TREE.expandInner ? TREE.expandInner(live, cfg.prefix || '', label) : null; } catch (e) { out = null; }
      if (out && (out.hz || out.apl)) {
        pane.append(h('div', { class: 'tvOpenHead' },
          '▸ 摊开这一段：' + (out.sample ? '拿 ' + out.sample + ' 试算一次' : '原样摊开一次')));
        const grid = h('div', { class: 'stepTreeGrid' });
        for (const [tag, text] of [['汉字', out.hz], ['符号', out.apl]]) {
          if (!text) continue;
          const col = h('div', { class: 'tvCol' });
          col.append(h('span', { class: 'stepTreeTag' }, tag), treeBox(text, '', depth));
          grid.append(col);
        }
        pane.append(grid);
        if (out.cut) pane.append(h('div', { class: 'stepTreeNote' }, `树太长，只画了前 32 行（一共 ${out.lines} 行）。`));
        if (out.value) pane.append(h('div', { class: 'stepTreeNote' }, `这一次算出来是 ${out.value}。`));
        return;
      }
      pane.append(h('div', { class: 'tvOpenHead' }, '▸ 这一段摊不成一张树'));
      let fl = null;
      try {
        const f = TREE.flowOf ? TREE.flowOf(label) : null;
        fl = (f && window.AOC_FLOW && window.AOC_FLOW.of) ? window.AOC_FLOW.of({ flow: f, sample: null }) : null;
      } catch (e) { fl = null; }
      if (fl) {
        pane.append(h('div', { class: 'stepTreeNote' }, '这一段里有门、或者要回头，一张树装不下——交给骨架来看：'));
        pane.append(fl);
      } else {
        pane.append(h('div', { class: 'stepTreeNote' }, '这一段摊不成图（里层还套着函数、或者带读屏），就照原文给：'));
      }
      pane.append(h('pre', { class: 'tvOpenSrc' }, label));
    }

    if (out.hz || out.apl) {
      /* 两棵树并排：一样的形状，一行一行对得上，汉字看右边符号、符号看左边汉字。 */
      const grid = h('div', { class: 'stepTreeGrid' });
      for (const [tag, text] of [['汉字', out.hz], ['符号', out.apl]]) {
        if (!text) continue;
        const col = h('div', { class: 'tvCol' });
        col.append(h('span', { class: 'stepTreeTag' }, tag), treeBox(text));
        grid.append(col);
      }
      block.append(grid);
      /* 这一次算出来的值：单独占一行放在树下面。引擎会把它粘在树尾（`└─ [2 7 1 8]$t $f …`），
         上面已经把那段剪掉了，这里重新摆出来，别让结果和枝丫缠在一起。 */
      const calcVal = out.assign && out.assign.value ? String(out.assign.value) : '';
      if (calcVal) {
        block.append(h('div', { class: 'stepTreeValue' },
          h('span', { class: 'stepTreeValueTag' }, '结果'),
          h('pre', { class: 'stepTreeValueText' }, calcVal)));
      }
      if (out.cut) block.append(h('div', { class: 'stepTreeNote' }, `树太长，只画了前 32 行（一共 ${out.lines} 行）。`));
      /* 赋值那层是我们补上去的：引擎自己画树时会先把 ← 剥掉，只剩左边一小截。 */
      if (out.assign) {
        block.append(h('div', { class: 'stepTreeNote' },
          `最上面那层「写回 ${out.assign.base}」是补上去的：引擎单摊 ${out.assign.lhs} 时`
          + `只画得出「值 ↣ ${out.assign.op || '动词'}」这一小截，`
          + `← 这个写回动作${out.assign.monadic ? '' : '，还有右边的操作数'}都不进树。`
          + `这里把动词接上去算成 ${out.assign.calc}，摊成一次真正的调用，`
          + `再标出算完要放回抽屉 ${out.assign.base}——树底下那些分支就是这次真算的式子。`));
      }
    } else if (out.kind === 'source') {
      /* 一期「试算树」：不改写、不拆行，只让引擎拿一小段样值把「这一次怎么算的」画出来。
         树是引擎打的；试不了就什么都不加，只留一句实话。
         0.1.228 起样值可以自己填，并且按这一行的源码记住（localStorage），刷新不重置。 */
      let pr = null, fellBack = false;
      const saved = sampleLoad(probeKey(raw));
      try { pr = TREE.probe ? TREE.probe(live, cfg.prefix || '', raw, saved) : null; } catch (e) { pr = null; }
      if (saved && (!pr || pr.fail)) {
        /* 记下的那组数现在摊不开了（代码改过、或者本来就不合用）：退回自动挑的，并说一句。 */
        try { pr = TREE.probe ? TREE.probe(live, cfg.prefix || '', raw, null) : null; } catch (e) { pr = null; }
        sampleStore(probeKey(raw), null);
        fellBack = true;
      }
      const probes = !!(pr && (pr.hz || pr.apl));
      /* 这一行自己带的实参（`{乙乘2}3` 的 3）：有就默认拿它算，没有才挑样值。 */
      const realArg = (pr && pr.realArg) ? pr.realArg : '';
      const realOn = !!(pr && pr.real);
      /* 骨架的料光看源码就算得出来：树装不下去的那几种（门里套门），骨架照样摆。 */
      let flSrc = null;
      if (probes && pr.flow) {
        flSrc = { flow: pr.flow, sample: pr.sample };
      } else if (!probes && TREE.flowOf) {
        try { const f = TREE.flowOf(raw); if (f) flSrc = { flow: f, sample: null }; } catch (e) { flSrc = null; }
      }
      /* 这一行没起名字、花括号前后还喂着东西（`{ … } 3`、`2{ … } 3`）：先说一句，
         免得人以为结构是拿整行算出来的。结构只看花括号那一段。
         喂了又真拿它算了，就再说明白：树画的就是这一行这一遍。 */
      /* 这一行到底喂了什么：喂了两边就两边都写；只喂一边就说另一边空着，
         空着不是「还没填」，引擎本来就把它当空算（`{甲减乙}3` 得 -3）。 */
      const anyAbsentOf = p2 => !!(p2 && ((p2.usesLeft && p2.realL == null) || (p2.usesRight && p2.realR == null)));
      const anyAbsent = anyAbsentOf(pr);
      const feedTxt = p2 => {
        if (!p2) return '';
        const parts = [];
        if (p2.usesLeft) parts.push(p2.realL != null ? '甲 换成了 ' + p2.realL : '左边空着（甲 当空）');
        if (p2.usesRight) parts.push(p2.realR != null ? '乙 换成了 ' + p2.realR : '右边空着（乙 当空）');
        return parts.join('、');
      };
      const argsNote = out.call
        ? (out.call.left && out.call.right
          ? '这一行是没起名字的花括号函数，左边喂了 ' + out.call.left + '、右边喂了 ' + out.call.right + '；结构只看花括号里那一段。'
          : '这一行是没起名字的花括号函数，后面直接跟着实参 ' + (out.call.right || out.call.left) + '；结构只看花括号里那一段。')
        : (out.args
          ? '这一行是没起名字的花括号函数，后面直接跟着实参 ' + out.args + '；结构只看花括号里那一段。'
          : '');
      const realNote = (realArg && probes) ? (realOn
        ? '下面这张树就是拿这一行自己喂的数真算的：花括号里 ' + feedTxt(pr)
          + (anyAbsent ? '——空着的那一边就照引擎的规矩当空，算子按单目算' : '')
          + '，跟这一行算出来的结果是同一个。想换个数的样子看看，改框里的数再按「试算一次」。'
        : '这个实参 ' + realArg + ' 喂进去摊不开（它可能不是个数，而是个函数、或者别的整块东西），下面改用一段样值看形状。')
        : '';
      block.append(h('div', { class: 'stepTreeNote' }, argsNote + (probes
        ? realNote || '这个函数是 { … } 直接写出来的，引擎不会把它拆成零件；下面拿一小段样值试算一次，让它把「这次怎么算的」画出来。'
        : (flSrc
          ? '这一段引擎不肯画成树（门里套门、要回头、或者一段体里挤着好几句，一张树装不下）；但门、回头、先后顺序本来就该由骨架来说，下面这张就是。'
          : (realNote || '这个函数是 { … } 直接写出来的，引擎的结构视图就是这段源码本身，没有另一棵树。')))));

      /* 骨架图：门、顺序、回头这些树画不出来的事，交给它摆。
         单独装在一个盒子里，是因为样值一改，骨架上的「拿 … 试算一次」也得跟着换。
         AOC_FLOW 不在就一个都不加，不留半成品。 */
      const flowWrap = h('div');
      const drawFlow = src => {
        flowWrap.innerHTML = '';
        if (!src || !window.AOC_FLOW || !window.AOC_FLOW.of) return;
        let fl = null;
        try { fl = window.AOC_FLOW.of(src); } catch (e) { fl = null; }
        if (!fl) return;
        flowWrap.append(h('div', { class: 'stepStructHead' }, '骨架'));
        flowWrap.append(fl);
        /* 盒子里提到的小助手：这一页里真定义过，才在盒子尾巴挂一个「点进去」。
           找不到定义就一个入口都不给，图上不多一个字。 */
        try {
          if (window.AOC_FLOW.wire) {
            const doc = cfg.getDoc ? String(cfg.getDoc() || '') : '';
            const defs = TREE.defsOf ? TREE.defsOf(doc) : {};
            window.AOC_FLOW.wire(fl, {
              defs: defs,
              self: TREE.nameOf ? TREE.nameOf(raw) : '',
              depth: 0, stack: [],
            });
          }
        } catch (e) {}
        flowWrap.append(h('div', { class: 'stepTreeNote' }, probes
          ? '骨架只摆门、回头、出口这几件事；盒子里的算式怎么套，看上面那张树。'
          : '骨架只摆门、回头、出口这几件事；这一行没有树，盒子里的算式就是源码原样。'));
        /* 自呼（循 / 递）只写了函数、后面没跟调用：门和回头画得出，
           一轮一轮的账却算不出——不知道拿谁开始算。把原因和写法直说，
           免得人以为面板漏了「每轮」那一段。 */
        try {
          const hzRaw = String(raw || '');
          const isOr = /[循⍢]/.test(hzRaw);
          const isNab = !isOr && /[递∇]/.test(hzRaw);
          if ((isOr || isNab) && (!dt || (!dt.right && !dt.left))) {
            const nm = (hzRaw.trim().match(/^(\S+?)\s*(?:是|←)/) || [])[1] || '';
            const kind = isOr ? '循' : '递';
            const sample = isOr
              ? (nm ? `${nm}是{…} ◇ 加${nm} 3` : '{…} ◇ 加 3')
              : (nm ? `${nm}是{…} 3` : '{…} 3');
            flowWrap.append(h('div', { class: 'stepTreeNote' },
              `${kind} 要一轮一轮摆出来，得先知道「拿谁算」；这一行只写了定义、后面没跟调用，`
              + `所以只画到门和回头。把调用写在同一行、整行一起展开，链就出来了：`
              + `${sample}（里面的数换成你要算的）。`));
          }
        } catch (e) {}
      };

      /* 试算树这一块：头一行就是样值的输入槽 + 两个按钮，底下才是树。
         为什么要挨着树放而不是放到别处：输入框里写着的数，必须和树上画的那组是同一组，
         一眼就看得见，改完立刻重画，不用猜「刚才那棵树用的是哪组数」。 */
      const drawProbe = (box, prx, msg) => {
        box.innerHTML = '';
        const usesL = !!(prx && prx.usesLeft), usesR = !!(prx && prx.usesRight);
        const curL = prx && prx.l != null ? prx.l : (prx && prx.autoL != null ? prx.autoL : '');
        const curR = prx && prx.r != null ? prx.r : (prx && prx.autoR != null ? prx.autoR : '');
        const row = h('div', { class: 'spRow' });
        /* 这一行自己给了实参，框里就是那一段实参（标签写「实参」），
           和「拿一小段样值试算」分清：一个是用代码自己给的数据，一个是我们挑的。 */
        const realNow = !!(prx && prx.real);
        row.append(h('span', { class: 'spLab' }, realNow ? '实参' : '试算'));
        let inL = null, inR = null;
        if (usesL) {
          inL = h('input', { class: 'spIn', type: 'text', spellcheck: 'false', value: curL,
            placeholder: '留空当空', 'aria-label': '甲（左边）的样值' });
          row.append(h('span', { class: 'spTag' }, '甲 ='), inL);
        }
        if (usesR) {
          inR = h('input', { class: 'spIn', type: 'text', spellcheck: 'false', value: curR,
            placeholder: '留空当空', 'aria-label': '乙（右边）的样值' });
          row.append(h('span', { class: 'spTag' }, '乙 ='), inR);
        }
        if (!usesL && !usesR) row.append(h('span', { class: 'spTag' }, '它不吃参数，原样摊开一次'));
        const msgEl = h('div', { class: 'spMsg' }, msg || '');
        const bodyEl = h('div', { class: 'spBody' });
        box.append(row, msgEl, bodyEl);

        /* 树的正文：跟以前一样，一样不少——条件、回头、两张树、截断提示、算出来的值。 */
        if (prx) {
          if (prx.cond) {
            bodyEl.append(h('div', { class: 'stepProbeCond' },
              `先判 ${prx.cond.test}，得 ${prx.cond.verdict}，就走${prx.cond.branch}那一支；另一支不画。`));
          }
          if (prx.rec) {
            bodyEl.append(h('div', { class: 'stepProbeRec' },
              (prx.rec.kind === '递'
                ? '体里写了「递」，它要自己再来一遍。'
                : '体里它自己的名字又叫了一次，它要自己再来一遍。')
              + '转圈那一处折成一片、标着 ↻；回环本身不画，交给流程图。'));
          }
          const pgrid = h('div', { class: 'stepTreeGrid' });
          for (const [tag, text] of [['汉字', prx.hz], ['符号', prx.apl]]) {
            if (!text) continue;
            const pcol = h('div', { class: 'tvCol' });
            pcol.append(h('span', { class: 'stepTreeTag' }, tag), treeBox(text, prx.rec && prx.rec.hole));
            pgrid.append(pcol);
          }
          bodyEl.append(pgrid);
          if (prx.cut) bodyEl.append(h('div', { class: 'stepTreeNote' }, `树太长，只画了前 32 行（一共 ${prx.lines} 行）。`));
          if (prx.folds && prx.folds.length) {
            bodyEl.append(h('div', { class: 'stepTreeNote' },
              `图里 ${prx.folds.length} 处 { … } 是内层函数，整段折成一片（标着 ▸），里面先不展开。`));
          }
          bodyEl.append(h('div', { class: 'stepTreeNote' },
            (prx.value ? `这次算出来是 ${prx.value}。` : '')
            + (prx.real
              ? (prx.manual ? '树是照你填的这组数算的：花括号里 ' : '树就是这一行自己算的那一遍：花括号里 ') + feedTxt(prx)
                + (anyAbsentOf(prx) ? '——空着的那一边当空，算子按单目算。' : '。')
              : '树是引擎照这组样值画的：换一批数、换个形状，树就跟着变。')));
        }

        if (!usesL && !usesR) return;
        const goBtn = h('button', { class: 'spGo', type: 'button', title: '拿这两个框里的数试算一次' }, '试算一次');
        const autoBtn = h('button', { class: 'spAuto', type: 'button',
          title: realArg
            ? '回到这一行自己给的实参，并忘掉你填的这组'
            : '回到按体里的算子自动挑的那组样值，并忘掉你填的这组' }, '自动');
        row.append(goBtn, autoBtn);

        const ask = manual => {
          try { return TREE.probe ? TREE.probe(live, cfg.prefix || '', raw, manual) : null; } catch (e) { return null; }
        };
        const rerun = manual => {
          goBtn.disabled = true;
          const got = ask(manual);
          goBtn.disabled = false;
          if (manual && (!got || got.fail)) {
            /* 填坏了：退回自动挑的那组，原因写出来，输入框也改回那组——
               不能留一张空卡，也不能让框里写着 A 树上画着 B。 */
            const back = ask(null);
            sampleStore(probeKey(raw), null);
            if (back && (back.hz || back.apl)) {
              const backTxt = [
                back.usesLeft ? `甲 = ${back.l == null ? '—' : back.l}` : '',
                back.usesRight ? `乙 = ${back.r == null ? '—' : back.r}` : '',
              ].filter(Boolean).join('、');
              drawProbe(box, back, '这组数摊不开' + (got && got.why ? `：${got.why}` : '')
                + `，已退回自动挑的${backTxt ? '：' + backTxt : ''}。`);
              drawFlow(back.flow ? { flow: back.flow, sample: back.sample } : null);
            } else if (got && got.why) {
              msgEl.textContent = '这组数摊不开：' + got.why + '。';
            } else {
              msgEl.textContent = '这一行试算不出树来：引擎不肯画这一组数。';
            }
            return;
          }
          if (!got || (!got.hz && !got.apl)) {
            msgEl.textContent = '这一行试算不出树来：引擎不肯画这一组数。';
            return;
          }
          if (manual) sampleStore(probeKey(raw), JSON.stringify({ l: got.l, r: got.r }));
          drawProbe(box, got, manual ? '这组数是你自己填的，树就照这组数画。' : '');
          drawFlow(got.flow ? { flow: got.flow, sample: got.sample } : null);
        };
        goBtn.addEventListener('click', () => rerun({
          l: inL ? inL.value : null, r: inR ? inR.value : null,
        }));
        autoBtn.addEventListener('click', () => { sampleStore(probeKey(raw), null); rerun(null); });
        const onKey = ev => { if (ev.key === 'Enter') { ev.preventDefault(); goBtn.click(); } };
        if (inL) inL.addEventListener('keydown', onKey);
        if (inR) inR.addEventListener('keydown', onKey);
      };

      let pbox = null;
      if (probes) {
        pbox = h('div', { class: 'stepProbe' });
        block.append(pbox);
      }
      block.append(flowWrap);
      drawFlow(flSrc);
      if (pbox) drawProbe(pbox, pr, fellBack ? '上次记下的那组数这行摊不开了，已退回自动挑的。' : '');
    } else {
      return;
    }
    body.append(block);
  }

  async function drawPlan(plan, host, info, raw, symCode) {
    const body = host && host.querySelector('.stepBody');
    if (!body) return;
    const { groups, verified, total, truncated } = plan;
    const cps = Array.from(symCode);

    const typedHanzi = Bi() ? Bi().toBpl(raw) !== raw : false;
    const hzText = typedHanzi ? raw : (Bi() ? Bi().toHanzi(raw) : raw);
    const symText = typedHanzi ? (Bi() ? Bi().toBpl(raw) : raw) : raw;
    const sameLen = Array.from(hzText).length === Array.from(symText).length;

    const root = h('div', { class: 'stepPanel' });
    const list = h('ol', { class: 'stepList' });
    const paints = [];
    const stepNote = text => h('li', { class: 'stepNote' }, text);
    /* 体是一条门链：一道门一道门地问过去，开的那一支再报它是几。
       门、支都是这一行自己的实参算出来的，不是照源码摆个样子。 */
    const gateBox = gate => {
      const box = h('div', { class: 'stepScan' });
      let no = 0;
      gate.items.forEach(it => {
        const line = h('div', { class: 'stepScanRow', style: 'display:flex;gap:10px;flex-wrap:wrap;align-items:baseline;padding:2px 0 2px 14px;font-size:12.5px;color:#4a4438' });
        if (it.kind === 'gate') {
          no += 1;
          line.append(h('span', { style: 'flex:0 0 auto;opacity:.72' }, `门 ${no}`));
          line.append(h('span', { style: 'flex:0 0 auto' }, `${it.cond} = ${it.condTxt}`));
          line.append(h('span', { style: 'flex:0 0 auto;opacity:.8' }, `→ 这一支 ${it.val} = ${it.valVal}`));
          if (it.taken) line.append(h('span', { style: 'margin-left:auto;flex:0 0 auto;color:#b4522a' }, '走的是这一支'));
        } else {
          line.append(h('span', { style: 'flex:0 0 auto;opacity:.72' }, '都不成立就走'));
          line.append(h('span', { style: 'flex:0 0 auto' }, `${it.val} = ${it.valVal}`));
          line.append(h('span', { style: 'margin-left:auto;flex:0 0 auto;opacity:.72' }, it.taken ? '这次走的是这一支' : '这次没走这条'));
        }
        box.append(line);
        /* 走的那一支里还排着几句：一句一句把真值摆出来（末句的值就是这一支交回的）。 */
        (it.sub || []).forEach((sd, k) => {
          const sub = h('div', { class: 'stepScanRow', style: 'display:flex;gap:10px;flex-wrap:wrap;align-items:baseline;padding:1px 0 1px 40px;font-size:12.5px;color:#4a4438;opacity:.92' });
          sub.append(h('span', { style: 'flex:0 0 auto;opacity:.6' }, `支里第 ${k + 1} 句`));
          sub.append(h('span', { style: 'flex:0 0 auto' }, sd.label));
          if (sd.val) sub.append(h('span', { style: 'margin-left:auto;flex:0 0 auto;opacity:.72' }, `${sd.eq === false ? '' : '= '}${sd.val}`));
          box.append(sub);
        });
        /* 这一支是「自呼」：递（∇）只换数；循（⍢）连操作数一起重新递进去。
           一轮一轮往下走，每轮拿谁乘谁、乘出几，一行一轮摆清楚。 */
        if (it.rec && it.rec.levels && it.rec.levels.length) {
          const rc = it.rec, pNm = rc.pName || '乙', kd = rc.kind || '递';
          box.append(h('div', { class: 'stepScanRow', style: 'padding:4px 0 2px 40px;font-size:12.5px;color:#4a4438;opacity:.9' },
            h('span', { style: 'opacity:.72' }, `${kd}：${rc.sym} 一轮一轮往下走`)));
          box.append(h('div', { class: 'stepScanRow', style: 'padding:0 0 4px 52px;font-size:12px;color:#5b5449;opacity:.85;line-height:1.6' },
            kd === '循'
              ? `每轮不只用这一轮的 ${pNm}，还把操作数重新递给里面（${rc.leftOp || '左'} 和 ${rc.rightOp || '右'}）；递 只换数、操作数照旧，循 连操作数一起换——这是两者唯一的差别。往里喂的数一轮比一轮小，到 ${pNm} = 0 就不再往里走。`
              : `每轮都拿这一轮的 ${pNm}，配上「再往里走一遍算完的数」算一次；往里喂的数一轮比一轮小，到 ${pNm} = 0 就不再往里走。`));
          rc.levels.forEach((lv, i) => {
            const lastOne = i === rc.levels.length - 1;
            const row = h('div', { class: 'stepScanRow', style: `display:flex;gap:10px;flex-wrap:wrap;align-items:baseline;padding:1px 0 1px ${52 + Math.min(i, 5) * 10}px;font-size:12.5px;color:#4a4438;opacity:.92` });
            row.append(h('span', { style: 'flex:0 0 auto;opacity:.62' }, lastOne ? '到底那轮' : `第 ${i + 1} 轮`));
            const feed = !lastOne && i + 1 < rc.levels.length ? rc.levels[i + 1].k : '';
            row.append(h('span', { style: 'flex:0 0 auto' }, `${pNm} = ${lv.k}${feed ? `，往里喂 ${feed}` : ''}`));
            const right = lastOne
              ? (lv.v ? `${lv.v}（不再往里走）` : '')
              : (lv.eq || (lv.v ? `这一轮得 ${lv.v}` : ''));
            if (right) row.append(h('span', { style: 'margin-left:auto;flex:0 0 auto;opacity:.78' }, right));
            box.append(row);
          });
          box.append(h('div', { class: 'stepScanRow', style: 'padding:3px 0 2px 52px;font-size:12px;color:#5b5449;opacity:.8;line-height:1.6' },
            `算式里后头那个数，就是「再往里走一遍」算完带出来的：上一行的结果，正是下一行算式里的第二个数，一层套一层。`));
        }
      });
      return box;
    };
    let firstRow = true;

    const oneStepRow = (parent, g, gi, s, hzStr, symStr, noff, box) => {
      firstRow = false;
      const n = s.node;
      const cv = h('canvas', { 'aria-hidden': 'true' }), meta = h('div', { class: 'stepMeta' });
      paints.push({ kind: 'step', gi, si: g.steps.indexOf(s), cv, meta });
      /* 数列合拢这一步没有「函数」，不能去切 n.fn 的 span。 */
      const join = !!s.join;
      /* 链式外层步：函数位只摆外层那个动词（derived 的 L / atop 的 f）。 */
      const on = s.chained && s.outer ? s.outer : n;
      const fnSpan = on && (on.fn ? on.fn.span : on.span);
      const fnText = (!join && fnSpan) ? cps.slice(fnSpan[0], fnSpan[1]).join('') : '';
      const gl = join ? '' : (s.chained ? primName(on) : gloss(n, cps));
      /* 分叉胳膊 / 承内层单独成步：左支 / 右支 / 内层。 */
      const armLabel = s.arm === 'l' ? '左支' : s.arm === 'r' ? '右支' : s.arm === 'in' ? '内层' : null;
      const b = box || s.span;
      const symSpan = [b[0] - noff, b[1] - noff];
      const span = sameLen ? symSpan : null;
      const rowLabel = join ? '把这几项并成一个数列'
        : armLabel ? `${armLabel} · ${gl}`
        : s.chained ? `外层 · ${gl}`
        : `${gl} · ${n.left ? '双目' : '单目'}`;
      parent.append(stepRow(
        codeCells(hzStr, span), codeCells(symStr, symSpan),
        (join || gl === fnText) ? '' : fnText,
        rowLabel,
        cv, meta, Array.from(hzStr).length, Array.from(symStr).length));
    };

    /* 探针行：只显示“出是”后面的变量当前长什么样，不参与真正的运算。 */
    const oneProbeRow = (parent, g, gi, p, hzStr, symStr, noff) => {
      const isFirst = firstRow;
      firstRow = false;
      const cv = h('canvas', { 'aria-hidden': 'true' }), meta = h('div', { class: 'stepMeta' });
      paints.push({ kind: 'probe', gi, pi: g.probes.indexOf(p), cv, meta });
      const b = p.markerSpan || p.span;
      const symSpan = [b[0] - noff, b[1] - noff];
      const span = sameLen ? symSpan : null;
      const row = stepRow(
        codeCells(hzStr, span), codeCells(symStr, symSpan),
        '', '', cv, meta, Array.from(hzStr).length, Array.from(symStr).length);
      const gl = row.querySelector('.stepGl');
      if (gl) gl.replaceChildren(h('b', {}, isFirst ? '第 0 步 · 先看看' : '先看看'), ` ${p.rawName || p.name} · 数据`);
      row.classList.add('probeRow');
      parent.append(row);
    };

    const probesBefore = (g, before) => (g.probes || [])
      .filter(p => p.before === before)
      .sort((a, b) => b.span[0] - a.span[0]);

    groups.forEach((g, gi) => {
      const st = g.span[0], en = g.span[1], isLast = gi === groups.length - 1;
      const visSteps = g.steps.filter(s => !s.hide);
      // 高亮框什么时候「长大」：只有这一步的范围把上一步的框整个包住（里 → 外）才合并，
      // 并排的兄弟步骤（例如左右两个参数，先算右再算左）就换成自己那一段。
      // 否则左右一取并集正好拼成整行，看着像「这一步算了整句」。
      const grow = [];
      let lo = Infinity, hi = -Infinity;
      for (const s of visSteps) {
        if (lo === Infinity) { lo = s.span[0]; hi = s.span[1]; }
        else if (s.span[0] <= lo && s.span[1] >= hi) { lo = Math.min(lo, s.span[0]); hi = Math.max(hi, s.span[1]); }
        else { lo = s.span[0]; hi = s.span[1]; }
        grow.push([lo, hi]);
      }
      const growBy = new Map();
      visSteps.forEach((s, i) => growBy.set(s, grow[i]));

      if (groups.length === 1) {
        g.steps.forEach((s, ci) => {
          probesBefore(g, ci).forEach(p => oneProbeRow(list, g, gi, p, hzText, symText, 0));
          if (!s.hide) oneStepRow(list, g, gi, s, hzText, symText, 0, growBy.get(s));
        });
        probesBefore(g, g.steps.length).forEach(p => oneProbeRow(list, g, gi, p, hzText, symText, 0));
        /* 一行只拆出一整步、而且它的函数是拼出来的（f∘g、分叉、套娃）：
           引擎是把整句一次算完的，源码里没有能单独高亮的中间片段。
           说清楚原因，免得看着像逐步执行漏了。
           数列合拢那一步不算“拆不开”，它本来就是最后一步。 */
        const only = visSteps.length === 1 && !visSteps[0].join ? visSteps[0] : null;
        const fk = only && only.node && only.node.fn && only.node.fn.k;
        if (!g.err && (fk === 'derived' || fk === 'fork' || fk === 'atop')) {
          list.append(stepNote('这一句只拆得出一整步：它的函数是把几段拼成的一个整体，引擎一次算完，源码里没有能单独高亮的中间片段。'));
        }
        /* 这一行算出来是函数（`onlyFn`）时，以前一律不画——它没有数值。现在它
           有“显示文本”（引擎把函数当动作摆出来），所以照样画一行：不带名字
           的函数也是函数，下面还会跟两张结构树。 */
        if ((!visSteps.length || g.rest) && (g.display || !g.onlyFn) && (g.value !== undefined || g.display)) {
          const cv = h('canvas', { 'aria-hidden': 'true' }), meta = h('div', { class: 'stepMeta' });
          paints.push({ kind: 'group', gi, cv, meta });
          const row = h('li', { class: 'stepRow' }, cv, h('div', { class: 'stepRight' },
            h('div', { class: 'stepSrc', html: codeCells(hzText, sameLen ? [0, Array.from(hzText).length] : null) }),
            h('div', { class: 'stepSym', html: codeCells(symText, [0, Array.from(symText).length]) }),
            h('div', { class: 'stepGl' }, g.onlyFn
              ? '这一行算出来是一个函数（动作），不是数；它的结构看下面'
              : g.fallback ? '这一句暂时拆不开，先显示整行算出的值'
                : (g.assign ? `这一句直接赋给 ${g.assignName || '变量'} 一个值` : '这一句没有函数调用，直接算出一个值')), meta));
          if (g.fromRun) {
            const gl = row.querySelector('.stepGl');
            if (gl) gl.replaceChildren('这一句太长，逐步只画了前面几步 · 这里是整句的值');
          }
          row.querySelectorAll('.stepSrc, .stepSym').forEach(el => { el.dataset.len = String(Array.from(el.textContent).length); });
          list.append(row);
          firstRow = false;
        }
        /* 一个调用都没算出来，又没值可画：把真实原因写出来，
           而不是只留一句“还有 N 个调用没显示”。 */
        if (g.err && !visSteps.length && !g.display && g.value === undefined) {
          /* 引擎的英文报错单独成一句，底下再补一句人话：它认可怎么写、或者缺了哪一步。
             kb/err_hint.js 认不出来的，才退回那句「可能没跑过」的老话。 */
          let hint = '';
          try { hint = window.AOC_ERRHINT ? window.AOC_ERRHINT(g.err, raw) : ''; } catch (e) { hint = ''; }
          list.append(stepNote(`这一步没算出来：${String(g.err).split('\n')[0]}。`
            + (hint || '这句写法引擎不认，或者这一格还没在当前会话里跑过（先按 ⌘↵ 跑一次）。')));
          return;
        }
        /* 整句的值已经画出来了就不再提“还有 N 个调用没显示”：
           那句话只说明每一步没法逐个画，不代表结果缺了。 */
        if (g.rest && g.display === '' && g.value === undefined) {
          list.append(stepNote(`这一句太长了，只画了前 ${visSteps.length} 步；整句的结果看右边。`));
        }
        if (g.gate && g.gate.items && g.gate.items.length) list.append(gateBox(g.gate));
        return;
      }

      const gHz = sameLen ? Array.from(hzText).slice(st, en).join('') : null;
      const gSym = Array.from(symText).slice(st, en).join('');
      const wholeSym = [0, Array.from(gSym).length];
      const wholeHz = sameLen ? [0, Array.from(gHz).length] : null;
      const cv = h('canvas', { 'aria-hidden': 'true' }), meta = h('div', { class: 'stepMeta' });
      paints.push({ kind: 'group', gi, cv, meta });
      /* 遍 的这一句：交回来的是一串「每一遍各交回一个」，说清楚，别让人当成输入那段数。 */
      const scanN = (g.scan && g.scan.steps && g.scan.steps.length) ? g.scan.steps.length : 0;
      const glText = scanN
        ? (`遍 走了 ${scanN} 遍，这一串是每一遍交回来的数` + (isLast ? ' · 下一张图' : ''))
        : (isLast ? '这一句算出来的值 · 下一张图' : '这一句算出来的值');
      const grpRow = h('li', { class: 'stepRow grpRow' }, cv, h('div', { class: 'stepRight' },
        h('div', { class: 'stepSrc', html: codeCells(gHz != null ? gHz : gSym, wholeHz) }),
        gHz != null ? h('div', { class: 'stepSym', html: codeCells(gSym, wholeSym) }) : null,
        h('div', { class: 'stepGl' }, glText),
        /* 这一句是修改赋值：把被写的那个名字从几变到几摆出来，
           别让人拿一个“加进去的 5”去猜抽屉里现在是几。 */
        g.mut ? h('div', { class: 'stepGl', style: 'opacity:.9' }, `${g.mut.name}：${g.mut.from} → ${g.mut.to}`) : null, meta));
      grpRow.querySelectorAll('.stepSrc, .stepSym').forEach(el => { el.dataset.len = String(Array.from(el.textContent).length); });

      const shown = g.covered ? visSteps.slice(0, -1) : visSteps;
      const stmtLen = Array.from(gSym).length;
      /* grow 用的是整行的绝对坐标，判「这一步把整句都框住了」得换算回本句：
         以前拿绝对坐标跟 0 / 句长比，第 2 句以后永远比不中，
         整句那一步就留在子列表里，和下面「这一句算出来的值」重复一遍。 */
      while (shown.length && (grow[shown.length - 1][0] - st) <= 0 && (grow[shown.length - 1][1] - st) >= stmtLen) shown.pop();
      const shownSet = new Set(shown);
      const sub = h('ol', { class: 'stepList stepSub' });
      g.steps.forEach((s, ci) => {
        probesBefore(g, ci).forEach(p => oneProbeRow(sub, g, gi, p, gHz != null ? gHz : gSym, gSym, st));
        if (shownSet.has(s)) oneStepRow(sub, g, gi, s, gHz != null ? gHz : gSym, gSym, st, growBy.get(s));
      });
      probesBefore(g, g.steps.length).forEach(p => oneProbeRow(sub, g, gi, p, gHz != null ? gHz : gSym, gSym, st));
      if (g.rest) sub.append(stepNote(`这一句太长，逐步只画了前 ${shown.length} 步；整句的值见下面这张图。`));
      list.append(h('li', { class: 'stepGroup' }, h('div', { class: 'stepGroupNo' }, `第 ${gi + 1} 句`), sub, grpRow));
      /* 这一句是 遍：一遍一遍真算过，就把每一遍的输入、交回的数、
         还有被写的那几个名字怎么走，一行一行摆出来。
         只有量不出逐遍（实参不是一串明确的数）时，才退回一句总结。 */
      if (g.scan && g.scan.steps && g.scan.steps.length) {
        const box = h('div', { class: 'stepScan' });
        g.scan.steps.forEach(sd => {
          const line = h('div', { class: 'stepScanRow', style: 'display:flex;gap:10px;flex-wrap:wrap;align-items:baseline;padding:2px 0 2px 14px;font-size:12.5px;color:#4a4438' });
          line.append(h('span', { style: 'flex:0 0 auto;opacity:.72' }, `第 ${sd.k} 遍`));
          line.append(h('span', { style: 'flex:0 0 auto' }, `${g.scan.param || '乙'} = ${sd.arg}`));
          if (sd.from !== sd.to) line.append(h('span', { style: 'flex:0 0 auto' }, `→ ${g.scan.name}：${sd.from} 到 ${sd.to}`));
          if (sd.ret) line.append(h('span', { style: 'margin-left:auto;flex:0 0 auto;opacity:.72' }, `这一遍交回 ${sd.ret}`));
          box.append(line);
        });
        box.append(h('div', { class: 'stepScanRow', style: 'padding:4px 0 2px 14px;font-size:12.5px;opacity:.85' },
          `${g.scan.name} 一共走了 ${g.scan.vals.join(' → ')}；整句交回来的是 ${g.scan.steps.map(sd => sd.ret).filter(Boolean).join(' ')}。`));
        list.append(box);
      } else if (g.scan && g.scan.vals && g.scan.vals.length > 1) {
        list.append(stepNote(`遍 是一遍一遍喂的：${g.scan.name} 每一遍过后是 ${g.scan.vals.join(' → ')}（一共 ${g.scan.vals.length} 遍）。`));
      }
      if (g.gate && g.gate.items && g.gate.items.length) list.append(gateBox(g.gate));
    });

    if (truncated) list.append(stepNote(`这段数据太大，逐步只展开到第 ${truncated} 句（共 ${total} 句）；再往下算页面会卡住。剩下的句子照常跑完，结果看右边。`));
    else if (groups.length < total) list.append(stepNote('后面的句子没展开：前面那句就没跑通。'));
    if (verified === false) list.append(stepNote('这句程序的逐句结果和整段跑出来的对不上，只当参考。'));

    /* 这一段是从“刚才运行算好的值”里直接拿的：没有重放、没有重算。 */
    if (plan.fromTrace) {
      /* 现在只借用户的活会话，不再重放前面的代码：
         想看清每一步，代价只是把这一行再算几遍，跟前面那几行无关。 */
      const cm = secs(plan.chunkMs);
      if (plan.chunkMs > TRACE_CHUNK_MS) {
        list.append(stepNote(`这一行算出来花了 ${cm.toFixed(1)} 秒，面板直接用了刚才运行的结果，没有现场重算。`));
      }
      list.append(h('li', { class: 'stepPreciseRow' },
        preciseButton(host, info, (plan.chunkMs || 0) * 2.5, '逐步展开每一步')));
    }

    root.append(list);
    body.replaceChildren(root);
    /* 每一步的结果值在这一帧才写进 .stepMeta；把这一帧包成可 await 的 Promise，
       drawPlan/loadHost 只有等结果值都落进 DOM 后才 resolve，调用方不会在值还没写时就克隆。 */
    await new Promise(resolve => {
      requestAnimationFrame(() => {
      list.querySelectorAll('.stepSrc, .stepSym').forEach(fitCodeRow);
      const body = host.closest('.resBody');
      // 鼠标正 hover 着、那一条飘在外面时，结果框的滚动量是和代码行对齐的基准，
      // 这里绝不能动（一动整排结果就错行）。
      if (body && body.dataset.peekFreeze !== '1') {
        const br = body.getBoundingClientRect(), hr = host.getBoundingClientRect();
        if (hr.top < br.top || hr.bottom > br.bottom) body.scrollTop += hr.top - br.top - 8;
      }
      paints.forEach(p => {
        let st;
        if (p.kind === 'fn') st = { value: info.value };
        else if (p.kind === 'probe') st = groups[p.gi].probes[p.pi];
        else {
          const g = groups[p.gi];
          st = p.kind === 'group' ? { value: g.value, display: g.display, flat: g.flat, fail: !!g.err, err: g.err } : g.steps[p.si];
        }
        const { cv, meta } = p;
        if (st && st.fail && p.kind === 'group' && st.err) {
          draw(cv, null); meta.textContent = '这一句跑不通：' + st.err; meta.style.fontSize = ''; return;
        }
        if (st && st.value === undefined && st.display) {
          draw(cv, null);
          /* 引擎印这串函数文字时也是「第一个名字」，跟我们改过的树对不上，
             所以拿同一张对照表把它也改一遍（夹着引号的一律不动）。 */
          const TREE = window.AOC_TREE;
          const disp = (TREE && TREE.retitlePlain) ? TREE.retitlePlain(st.display, raw) : st.display;
          const shownText = previewText(disp, meta.clientWidth || 474);
          if (shownText !== disp) meta.title = disp;
          meta.textContent = shownText;
          fitMeta(meta, shownText);
          return;
        }
        if (!st || st.fail || st.value === undefined) {
          draw(cv, null);
          const fg = p.kind === 'group' ? groups[p.gi] : null;
          meta.textContent = (fg && fg.onlyFn) ? '这一句得到的是函数，要喂给图才算得出值' : '单独跑不了';
          meta.style.fontSize = '';
          return;
        }
        const lay = layout(st.value);
        draw(cv, lay);
        const txt = (cfg.displayMode !== 'legacy' && st.display) ? st.display : resultText(st.value);
        const full = (txt === 'null') ? '（这一句没有文本输出）' : txt;
        const shown = previewText(full, meta.clientWidth || 474);
        if (shown !== full) meta.title = full + '\n（这是预览，完整值看「展开」或右边结果卡）';
        meta.textContent = shown;
        /* 值就是一串数、上面已经一个不落地写出来了，就别再挂一个“展开”。 */
        if (!st.flat) appendExpanded(meta, st.value);
        fitMeta(meta, shown);
      });
        resolve();
      });
    });
  }

  /* ── 结果卡里的入口：details.toggle 时懒加载 ───────────────── */
  function loadHost(host) {
    if (!host || host.dataset.stepLoaded === '1') return Promise.resolve();
    host.dataset.stepLoaded = '1';
    return render(host, {
      row: Number(host.dataset.row || -1),
      code: host.dataset.code || '',
      lang: host.dataset.lang || 'zh',
      start: Number(host.dataset.start || 0),
      bare: host.dataset.bare === '1',
    }).then(() => {
      // host 在绝对定位的结果行里，offsetTop 是相对那一行的，不是相对 .resBody。
      // 直接拿它当 scrollTop 会把结果框拉回顶部（注释多时看起来就是“跳回最上面”）。
      // 这里只按屏幕坐标补差：host 已经露在可视区里就不动；露出去才滚到它。
      const body = host.closest('.resBody');
      if(body && body.dataset.peekFreeze !== '1'){
        const br = body.getBoundingClientRect(), hr = host.getBoundingClientRect();
        if(hr.top < br.top || hr.bottom > br.bottom){
          body.scrollTop = Math.max(0, body.scrollTop + hr.top - br.top - 8);
        }
      }
    }).catch(e => {
      host.dataset.stepLoaded = '0';
      const b = host.querySelector('.stepBody');
      if (b) b.replaceChildren(note('逐步展开失败了：' + String(e && e.message || e)));
    });
  }
  function load(fold) { loadHost(fold && fold.closest('.stepHost')); }
  function refreshCard(host) {
    const card = host && host.closest('.resCard');
    if (!card) return;
    // 逐行对齐时，结果卡必须保持和代码框同高，靠里面的 .resBody 自己滚。
    // 一旦加 stepOpen，卡片会变成 height:auto，resBody 被撑到整份内容高度，
    // scrollTop 会被浏览器夹回 0，接着反向同步把代码也拉回顶部，整排结果就“跳走”了。
    const lineFixed = !!card.querySelector('.diagWrap.lineAligned');
    const open = [...card.querySelectorAll('.stepFold[open]')].length
      || [...card.querySelectorAll('details.diagItem[open] .stepHost[data-auto="1"]')].length;
    card.classList.toggle('stepOpen', !!open && !lineFixed);
  }
  function wire(fold) {
    if (!fold) return;
    if (fold.dataset.stepWired !== '1') {
      fold.dataset.stepWired = '1';
      fold.addEventListener('toggle', () => { if (fold.open) load(fold); });
    }
    if (fold.open) load(fold);
  }
  document.addEventListener('toggle', e => {
    const t = e.target;
    if (!t || !t.closest) return;
    const fold = t.closest('details.stepFold');
    if (fold) { wire(fold); refreshCard(fold.closest('.stepHost')); return; }
    const item = t.closest('details.diagItem');
    if (item) {
      /* 「全部展开」一次打开的那种：页面只想给“结果与输出”，不让这里顺手跑逐步执行。 */
      if (item.dataset.skipStep === '1') {
        delete item.dataset.skipStep;
        refreshCard(item);
        return;
      }
      if (item.open) item.querySelectorAll('.stepHost[data-auto="1"]').forEach(loadHost);
      refreshCard(item);
    }
  }, true);

  return { VER, configure, render, wire, loadHost, layout, draw, resultText, itemsOf, planSteps };
})();

/* AoC · 拼装建议（第二期）——【已停用】
   2026-12-09：卡片里的「拼装建议」按用户要求撤掉（半成品不如不要），首页也不再加载本文件。
   算法留在这里当参考：以后改由豆包直接写无花括号版（见 bpl-exp-writing-rules.md 第四节）。

   花括号函数 `{ … }` 在引擎里是一块封好的积木：FunctionNode::Defined 没有子零件，
   所以永远画不出结构树。这里干一件更贪心的事：把函数体那条算式「点消去」成
   BPL 的拼装写法（承 / 叉 / 单目替代），让引擎能把它画成树。

   三条铁律：
   1. 只给建议，绝不写进用户的代码；界面上的「复制 / 送去实验」才落地。
   2. 不猜：改写完必须拿几组样值跟原函数对照跑，全对上才敢显示；有一组不对就整段不显示。
   3. 只认干净形态：一条算式、只吃右边参数、没有读屏 / 递归 / 条件 / 多语句 / 嵌套花括号。
      认不出的写法一律返回 null，让界面老实闭嘴。
*/
window.AOC_PF = (() => {
  'use strict';

  let lastReason = '';
  const MAX_CHARS = 2000;
  const SAMPLE = ['1 2 3 4', '0 5 3', '2', '¯1 2 3'];
  /* 常量没法当拼装的零件用（`己 2` 这种写法引擎不认，我实测过：
     `(右 幂 (己 2))` 直接语法错），所以只有几个「单目同名函数」能替换。 */
  const DYAD = {
    '幂': { 2: '方', 0.5: '根', 1: '右' },
    '加': { 1: '进' },
    '减': { 1: '退' },
    '乘': { 2: '双' },
  };
  /* 起名字的候选：单字，先避开字形表里的符号。 */
  const NAME_POOL = ['差', '积', '比', '半', '件', '程', '块', '环', '步', '草', '叶', '光', '风', '雨', '山', '云'];

  function run(sess, code) {
    let text = '', err = null;
    try {
      const e = sess.run(code, ev => {
        const t = ev && ev.data && ev.data['text/plain'];
        if (t != null && text.length <= MAX_CHARS) text += String(t);
      });
      if (e) err = String((e && (e.display || e.message)) || e);
    } catch (x) { err = String((x && (x.display || x.message)) || x); }
    return { text, err };
  }

  function bodyOf(code) {
    const m = String(code || '').trim().match(/(?:是|←)\s*\{([\s\S]*)\}\s*$/);
    return m ? m[1] : '';
  }
  function nameOf(code) {
    const m = String(code || '').trim().match(/^([^\s]+?)\s*(?:是|←)\s*[\s\S]+$/);
    return m ? m[1].trim() : '';
  }

  /* ── 词性：一个名字是函数还是值？问引擎，别猜 ──────────────────
     `均` 单独跑打出来的是它的形状（fork…），`派` 单独跑打出来的是 3.14。
     问不出来（没定义 / 出错）就当「不知道」，整条算式宁可不解析。 */
  function valence(sess, name, cache) {
    if (cache.has(name)) return cache.get(name);
    const r = run(sess, name);
    let kind = null;
    if (!r.err) kind = /^[¯\-0-9.]/.test(String(r.text || '').trim()) ? 'val' : 'fn';
    cache.set(name, kind);
    return kind;
  }

  /* ── 解析：从右往左吃 ─────────────────────────────────────────
     最右一个是参数，它左边那个是函数；再往左如果还是「值」，
     就当这个函数的左参数（双目）；这一次调用的结果继续当左边函数的右参数。
     词性都问过引擎，所以 `乙 减 均 乙`（均 先吃 乙）不会被读错。 */
  /* 括号里几个函数名并排，是「叉」（train），不是调用：
     `(加总 除 数)` 三个，`(加 总)` 两个。词性一样问引擎，问不出来就不认。 */
  function trainOf(sess, src, cache) {
    const parts = String(src || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2 || parts.length > 3) return null;
    for (const p of parts) {
      if (!/^[^\s()（）0-9¯乙ω]+$/.test(p)) return null;
      if (valence(sess, p, cache) !== 'fn') return null;
    }
    return { t: 'train', parts };
  }

  function parseRight(sess, items, cache) {
    if (items.length === 1) return items[0];
    if (items.length < 2) return null;
    const r = items[items.length - 1];
    if (r.t === 'name' && valence(sess, r.n, cache) === 'fn') return null;   // 函数挨着函数：外面没写括号，认不出
    const f = items[items.length - 2];
    if (f.t === 'train') {
      /* `(f g h) 乙` 跟 `(f g h)` 是同一个函数，后面那个乙只是把它拿去用一次。
         换掉最后两项继续往左吃，别把左边的 减、均 丢掉。 */
      if (r.t !== 'omega') return null;
      return parseRight(sess, items.slice(0, items.length - 2).concat([f]), cache);
    }
    if (f.t !== 'name' || valence(sess, f.n, cache) !== 'fn') return null;
    let rest = items.slice(0, items.length - 2);
    let left = null;
    if (rest.length) {
      const cand = rest[rest.length - 1];
      const isVal = cand.t === 'omega' || cand.t === 'num' || cand.t === 'call' ||
                    (cand.t === 'name' && valence(sess, cand.n, cache) === 'val');
      const unknown = cand.t === 'name' && valence(sess, cand.n, cache) == null;
      if (unknown) return null;
      if (isVal) { left = cand; rest = rest.slice(0, rest.length - 1); }
    }
    const call = { t: 'call', f: f.n, l: left, r };
    if (!rest.length) return call;
    return parseRight(sess, rest.concat([call]), cache);
  }

  function tokenize(sess, src, cache) {
    const items = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '(' || ch === '（') {
        let depth = 0, j = i;
        for (; j < src.length; j++) {
          if (src[j] === '(' || src[j] === '（') depth++;
          else if (src[j] === ')' || src[j] === '）') { depth--; if (!depth) break; }
        }
        if (j >= src.length) return null;
        const raw = src.slice(i + 1, j);
        const inner = trainOf(sess, raw, cache) || parse(sess, raw, cache);
        if (!inner) return null;
        items.push(inner);
        i = j + 1;
        continue;
      }
      if (ch === ')' || ch === '）') return null;
      if (/[0-9]/.test(ch) || (ch === '¯' && /[0-9]/.test(src[i + 1] || ''))) {
        let s = '';
        if (ch === '¯') { s = '¯'; i++; }
        while (i < src.length && /[0-9.]/.test(src[i])) s += src[i++];
        items.push({ t: 'num', v: Number(s.replace('¯', '-')) });
        continue;
      }
      items.push(ch === '乙' || ch === 'ω' ? { t: 'omega' } : { t: 'name', n: ch });
      i++;
    }
    return items;
  }

  function parse(sess, src, cache) {
    cache = cache || new Map();
    const items = tokenize(sess, src, cache);
    if (!items || !items.length) return null;
    return parseRight(sess, items, cache);
  }

  function hasOmega(n) {
    if (!n) return false;
    if (n.t === 'omega') return true;
    if (n.t === 'train') return true;                // 叉本身就是一个吃参数的函数
    if (n.t === 'name' && n.dep) return true;        // 替进来的中间名字，本身就是「靠参数」的函数
    if (n.t === 'call') return hasOmega(n.l) || hasOmega(n.r);
    return false;
  }
  /* 子拼法带空格就是好几项，得加括号，否则会跟旁边的词粘成一个叉。 */
  function wrap(code) {
    if (!/\s/.test(code)) return code;
    if (code[0] === '(' && code[code.length - 1] === ')') return code;   // 已经是整块，别再套一层
    return '(' + code + ')';
  }

  /* 把一条算式变成「只吃右边参数」的函数写法。失败返回 { ok:false }。 */
  function abs(n) {
    if (!n) return { ok: false };
    if (n.t === 'omega') return { ok: true, code: '右' };
    if (n.t === 'name') return { ok: true, code: n.n };
    if (n.t === 'num') return { ok: false };                     // 光一个数，变不成函数
    if (n.t === 'train') {
      /* 叉原样保留：`(加 总)` 本身就是合法的两元叉，写成 `加 承 总` 反而语法错
         （双目函数不能被 承 串起来，我实测过）。 */
      return { ok: true, code: '(' + n.parts.join(' ') + ')' };
    }
    if (n.t === 'call') {
      if (n.l == null) {
        if (n.r && n.r.t === 'num') return { ok: false };         // 单目吃常数＝常数函数，拼不出来
        const a = abs(n.r);
        if (!a.ok) return a;
        if (a.code === '右') return { ok: true, code: n.f };   // f 承 右 就是 f，别绕弯
        return { ok: true, code: n.f + ' 承 ' + wrap(a.code) };
      }
      if (n.r && n.r.t === 'num') {
        /* `L 幂 2` 这整块先算 L、再平方，所以是「方 承 L」，不能把 L 丢掉。 */
        if (!hasOmega(n.l)) return { ok: false };
        const alias = DYAD[n.f] && DYAD[n.f][n.r.v];
        if (!alias) return { ok: false };
        const L = abs(n.l);
        if (!L.ok) return { ok: false };
        if (L.code === '右') return { ok: true, code: alias };   // ω 幂 2 就是 方，不用写字
        return { ok: true, code: alias + ' 承 ' + wrap(L.code) };
      }
      if (!hasOmega(n.l) || !hasOmega(n.r)) return { ok: false };  // 一边是常量：拼不出来
      const L = abs(n.l), R = abs(n.r);
      if (!L.ok || !R.ok) return { ok: false };
      return { ok: true, code: '(' + wrap(L.code) + ' ' + n.f + ' ' + wrap(R.code) + ')' };
    }
    return { ok: false };
  }

  /* 把一棵语法树还原成 BPL 源码（给「翻不动、只能留在花括号里」的那一段用）。 */
  function render(n) {
    if (!n) return '';
    if (n.t === 'omega') return '乙';
    if (n.t === 'name') return n.n;
    if (n.t === 'train') return '(' + n.parts.join(' ') + ')';
    if (n.t === 'num') return (n.v < 0 ? '¯' + String(-n.v) : String(n.v));
    if (n.t === 'call') {
      if (n.l == null) return n.f + ' ' + wrap(render(n.r));
      return '(' + wrap(render(n.l)) + ' ' + n.f + ' ' + wrap(render(n.r)) + ')';
    }
    return '';
  }

  /* 混合拆解：翻不动的一小段就包成 `{ … }` 起个名字，当零件塞回拼装里。
     这样常量、`幂 3` 这种没有单字替身的东西不会再让整段作废。 */
  function lift(n, ctx) {
    if (n === ctx.root) return { ok: false };          // 整条算式都翻不动，就没意义了
    if (ctx.defs.length >= 3) return { ok: false };    // 行数别失控
    const src = render(n);
    if (!src) return { ok: false };
    /* 同一个子算式只起一次名字。 */
    for (const d of ctx.defs) if (d.src === src) return { ok: true, code: d.name };
    const nm = pickName(ctx.sess, ctx.used);
    if (!nm) return { ok: false };
    ctx.used.add(nm);
    const def = { name: nm, src, code: '{ ' + src + ' }' };
    ctx.defs.push(def);
    return { ok: true, code: nm };
  }

  /* abs 的「混合」版：能翻的直接翻，翻不动就起个名字兜住。 */
  function absMix(n, ctx) {
    if (!n) return { ok: false };
    if (n.t === 'omega') return { ok: true, code: '右' };
    if (n.t === 'name') return { ok: true, code: n.n };
    if (n.t === 'train') return { ok: true, code: '(' + n.parts.join(' ') + ')' };
    if (n.t === 'num') return lift(n, ctx);
    if (n.t === 'call') {
      if (n.l == null) {
        if (n.r && n.r.t === 'num') return lift(n, ctx);
        const a = absMix(n.r, ctx);
        if (!a.ok) return lift(n, ctx);
        if (a.code === '右') return { ok: true, code: n.f };
        return { ok: true, code: n.f + ' 承 ' + wrap(a.code) };
      }
      if (n.r && n.r.t === 'num') {
        const alias = DYAD[n.f] && DYAD[n.f][n.r.v];
        if (alias && hasOmega(n.l)) {
          const L = absMix(n.l, ctx);
          if (L.ok) {
            if (L.code === '右') return { ok: true, code: alias };
            return { ok: true, code: alias + ' 承 ' + wrap(L.code) };
          }
        }
        return lift(n, ctx);
      }
      if (!hasOmega(n.l) || !hasOmega(n.r)) return lift(n, ctx);
      const L = absMix(n.l, ctx), R = absMix(n.r, ctx);
      if (!L.ok || !R.ok) return lift(n, ctx);
      return { ok: true, code: '(' + wrap(L.code) + ' ' + n.f + ' ' + wrap(R.code) + ')' };
    }
    return { ok: false };
  }

  /* 验证用：把起过名字的零件就地展开成 `({ … })`，不往会话里写定义。 */
  function inlineCode(code, defs) {
    let out = code;
    for (const d of defs) out = out.split(d.name).join('({ ' + d.src + ' })');
    return out;
  }

  /* 找最里层那个「两边都靠参数」的叉：它最适合单独起个名字。 */
  function deepestFork(n, depth, best) {
    if (!n || n.t !== 'call') return best;
    if (n.l != null && hasOmega(n.l) && hasOmega(n.r) && (!best || depth > best.depth)) best = { node: n, depth };
    best = deepestFork(n.r, depth + 1, best);
    best = deepestFork(n.l, depth + 1, best);
    return best;
  }
  function replace(n, target, sub) {
    if (!n) return n;
    if (n === target) return sub;
    if (n.t !== 'call') return n;
    return { t: 'call', f: n.f, l: replace(n.l, target, sub), r: replace(n.r, target, sub) };
  }

  function usedNames(src) {
    const set = new Set();
    for (const ch of Array.from(String(src || ''))) if (/[\u3400-\u9fff]/u.test(ch)) set.add(ch);
    return set;
  }
  /* 名字能不能用：字形表里没有、代码里没出现、会话里没绑过（读一下就知道，不写）。 */
  function pickName(sess, used) {
    const glyphs = (typeof HZMAP !== 'undefined') ? HZMAP : {};
    for (const cand of NAME_POOL) {
      if (used.has(cand) || (glyphs && glyphs[cand])) continue;
      const r = run(sess, cand);
      if (r.err && /undefined name/.test(r.err)) return cand;
    }
    return '';
  }

  /* 拼装建议的入口。返回 null 表示「这个函数不给建议」。 */
  function build(sess, code) {
    lastReason = '';
    if (!sess) return null;
    const body = bodyOf(code);
    if (!body) { lastReason = '这行不是「名字 是 { … }」的形状，没得拆。'; return null; }
    if (!/[乙ω]/.test(body)) { lastReason = '函数体里没有 乙（ω），它不吃参数，拆不出流水线。'; return null; }
    if (/[{}]/.test(body)) { lastReason = '函数体里还套了花括号，我暂时不往里钻。'; return null; }
    if (/[甲α]/.test(body)) { lastReason = '这条算式要左右两个参数；拼装只有一根进水管，翻不出来。'; return null; }
    if (/[⎕•系递循若]/.test(body)) { lastReason = '这条算式里有读屏／系统调用／递归／条件／循环，翻不出来。'; return null; }
    if (/[◇句\n]/.test(body)) { lastReason = '这条算式不止一句（有 ◇ 或换行），翻不出来。'; return null; }
    const ast = parse(sess, body);
    if (!ast) { lastReason = '这条算式的写法我还没认出来（可能是括号没配对，或几项挨着没空格）。'; return null; }
    const root = nameOf(code);
    const used = usedNames(body + root);
    const ctx = { sess, used, defs: [], root: ast };
    const a = absMix(ast, ctx);
    if (!a.ok || !a.code) {
      lastReason = '整条算式都压在常数或怪写法上，没有无花括号的对应写法。';
      return null;
    }
    const one = a.code;
    const defs = ctx.defs;

    /* 闸门：拿几组样值，原函数和改写各跑一遍，对不上就整段不显示。 */
    let same = 0;
    for (const s of SAMPLE) {
      const o = run(sess, '{ ' + body + ' } ' + s);
      if (o.err) continue;
      const c = run(sess, '(' + inlineCode(one, defs) + ') ' + s);
      if (c.err) return null;
      if (String(o.text).trim() !== String(c.text).trim()) return null;
      same++;
    }
    if (same < 2) { lastReason = '改写和原函数在样值上对不上，我不敢给。'; return null; }

    /* 拆行：已经起过零件名的，就把它们和最后那行拼成一串；
       没起过名字的，退回老办法——把最里层的叉单独拎出来当一行。 */
    let lines = defs.length ? defs.map(d => ({ name: d.name, code: d.code }))
                              .concat([{ name: root, code: one }]) : null;
    const fork = defs.length || !root ? null : deepestFork(ast, 0, null);
    if (fork && root) {
      const nm = pickName(sess, usedNames(body + root));
      if (nm) {
        const subCode = abs(fork.node);
        const outer = subCode.ok ? abs(replace(ast, fork.node, { t: 'name', n: nm, dep: true })) : { ok: false };
        /* 拆完第二行只是换个名字（`九 是 差`），那这一拆没意义，不如不给。 */
        if (subCode.ok && outer.ok && outer.code !== nm) {
          lines = [{ name: nm, code: subCode.code }, { name: root, code: outer.code }];
        }
      }
    }
    if (lines && lines.length === 2 && lines[1].code === lines[0].name) lines = null;   // 第二行只是换个名字，没意义
    return { one, lines, same, root, defs };
  }

  return { VER: '0.1.204', build, parse, abs, reason: () => lastReason };
})();

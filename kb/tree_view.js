/* AoC · 函数结构树
   「自定义函数 / 赋值」那一行的逐步面板里，除了汉字 ⇄ 符号的代码对照，
   再补两张结构图：让引擎自己把函数画成树（汉字一张、符号一张）。

   两条硬约束，都是引擎的脾气，绕不过去：
   1. •prefs 是整个进程共用一把尺子。想把函数显示成树，只能临时把 trees 打开，
      看完立刻关回去；中间不许 await，否则别的格正好跑起来就会沾上这个设置。
   2. 引擎背后只有一份工作区：new Session() 会把用户的变量清空。
      所以这里只借正在用的那个会话，绝不自己新开一个。 */
window.AOC_TREE = (() => {
  'use strict';

  const MAX_CHARS = 6000;     // 一棵树通常几十到几百字符，这里只是兜底
  const MAX_LINES = 32;       // 太高的树截断，别把结果卡撑穿
  const TREE_MARK = /[├└│]/;  // 引擎画树一定带这几个枝丫；没有就不是树

  /* 跑一段代码，只收显示文本。出错也不抛，交回调用方决定怎么办。 */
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

  /* 现在这两个开关是什么：trees 开没开、notation 是哪种字形。
     •prefs ⍬ 原样打出来的记录形如 ["box":假 "trees":假 … "notation":"apl" …]，
     真/假 会跟着 notation 变成汉字，所以两种写法都认。 */
  function readPrefs(sess) {
    const { text } = run(sess, '•prefs ⍬');
    const t = text.match(/"trees":\s*(真|假|\$t|\$f|1|0)/);
    const n = text.match(/"notation":"([^"]+)"/);
    return { trees: !!(t && /真|\$t|1/.test(t[1])), notation: n ? n[1] : 'apl' };
  }

  /* 「名字 是 …」「名字 ← …」里的名字。别的行（出是、注释、纯表达式）一概不认。 */
  function nameOf(code) {
    const m = String(code || '').trim().match(/^([^\s]+?)\s*(?:是|←)\s*[\s\S]+$/);
    return m ? m[1].trim() : '';
  }

  /* ── 改名层：代码里敲的是哪个字，树里就印哪个字 ─────────────────
     引擎给每个符号只留「一个」首选名：`≥` 永远印「达」、`≤` 永远印「限」，
     哪怕你写的是「进」「退」。前端手里本来就有整张汉字别名表
     （kb/hanzi_data.js 的 HZMAP / HZBOOK，每个符号的单目、双目读法都在），
     所以拿这一行的代码当尺子，把树里那个字换成你敲的字。
     只换「恰好一个字」的标签：多字的一律是你自己起的名字（限速之类），
     碰都不碰；同一个符号你一行里两种写法都用了，就认不出你到底想哪个，
     这符号整个不换，宁可保持引擎原样。 */

  /* 代码 → 树里该用的字。返回 Map(引擎印的字 → 你敲的字)，没得换就空表。 */
  function renameMap(code) {
    const map = new Map();
    if (typeof HZMAP === 'undefined' || typeof HZBOOK === 'undefined') return map;
    const typed = new Map();          // 符号 → 这一行里敲过的字
    for (const ch of Array.from(String(code || ''))) {
      const glyph = HZMAP[ch];
      if (!glyph) continue;
      const key = String(glyph).charAt(0);   // 「⌽₀」这种带下标的，只认主干
      if (!typed.has(key)) typed.set(key, new Set());
      typed.get(key).add(ch);
    }
    for (const [glyph, chars] of typed) {
      if (chars.size !== 1) continue;        // 两种写法都在，猜不了，放弃这个符号
      const want = Array.from(chars)[0];
      const row = HZBOOK[glyph];
      if (!row) continue;
      /* 单目、双目两套读法都算「引擎可能印出来的字」，逐个改过去。 */
      for (const part of ['m', 'd']) {
        const name = row[part] && row[part].z;
        if (!name || Array.from(name).length !== 1 || name === want) continue;
        map.set(name, want);
      }
    }
    return map;
  }

  /* 把树文本里单字的叶子名换掉。枝丫那些 ├ └ │ 不碰，因为它们不是汉字，
     而且后面的标签长度会变，只能在「标签」这一小段里改。 */
  function retitle(text, map) {
    if (!map.size) return text;
    return String(text || '').split('\n').map(line => {
      const chars = Array.from(line);
      let i = 0;
      while (i + 3 <= chars.length) {
        const g = chars[i] + chars[i + 1] + chars[i + 2];
        if (g[0] === '├' || g[0] === '└' || g[0] === '│' || g === '   ') { i += 3; continue; }
        break;
      }
      const label = chars.slice(i).join('').replace(/\s+$/, '');
      if (Array.from(label).length !== 1) return line;   // 多字 = 你起的名字，别动
      const to = map.get(label);
      return to ? chars.slice(0, i).join('') + to : line;
    }).join('\n');
  }

  /* 截断得太长的树：只留前面的行，末尾补一个省略号。 */
  function clip(text) {
    const lines = String(text || '').replace(/\s+$/,'').split('\n');
    if (lines.length <= MAX_LINES) return { text: lines.join('\n'), cut: false, lines: lines.length };
    return { text: lines.slice(0, MAX_LINES).join('\n') + '\n…', cut: true, lines: lines.length };
  }

  /* 就这一件事：给我会话和那一行的代码，我把两张树算出来。
     返回 null 表示这一行不是函数，不用挂结构。
     opts.bare：这一行本身就是函数（`退 承 进` 这种拼出来的动作，没起名字）。
                引擎显示「一个函数值」和显示「一个函数名」是同一套程序，
                所以直接把这一行原样显示一遍，树就出来了。
     kind：
       'tree'   —— 引擎真给了树（拼出来的函数，点叉、组合、fork 这些）
       'source' —— 函数是 { … } 直接写的，引擎把源码本身当结构，没有第二棵树
       ''       —— 显示出来的不是函数（比如赋值的是个数值），就别硬画 */
  function of(sess, prefix, code, opts) {
    if (!sess) return null;
    const bare = !!(opts && opts.bare);
    const name = nameOf(code);
    if (!name && !bare) return null;
    /* 有名字就显示名字；没名字就把整行括起来显示——括号保证「承 加」这种
       两个词的组合不会被当成并列的两项。 */
    const expr = name ? name : '(' + String(code || '').trim() + ')';
    const before = readPrefs(sess);
    const P = prefix + '•prefs ["hanzi_aliases":$t "notation":"';
    const rename = renameMap(code);
    let hz = '', apl = '';
    try {
      apl = run(sess, P + 'apl" "trees":$t] ◇ ' + expr).text;
      hz  = retitle(run(sess, P + 'simplified" "trees":$t] ◇ ' + expr).text, rename);
    } finally {
      /* 一定要还回去：trees 和 notation 都恢复成进来时的样子。
         只动这两个，别的设置（hanzi_aliases 之类）一根汗毛都不碰。 */
      run(sess, '•prefs ["trees":$' + (before.trees ? 't' : 'f') + ' "notation":"' + before.notation + '"] ◇');
    }
    const aplOn = TREE_MARK.test(apl), hzOn = TREE_MARK.test(hz);
    if (!aplOn && !hzOn) {
      /* { … } 直接写的函数，引擎显示出来就是那段源码本身（有时干脆一个字都不显示），
         没有分叉可画。认出来就说一句实话，别让它悄悄空着。 */
      const src = /^\s*\{/.test(hz) || /^\s*\{/.test(apl) || /(?:是|←)\s*\{/.test(String(code || ''));
      return { name, kind: src ? 'source' : '', hz: '', apl: '', cut: false, lines: 0 };
    }
    const h = clip(hz), a = clip(apl);
    return {
      name, kind: 'tree',
      hz: hzOn ? h.text : '', apl: aplOn ? a.text : '',
      cut: h.cut || a.cut, lines: Math.max(h.lines, a.lines),
    };
  }

  /* 把引擎画好的树切成一行一行，交给前端用 CSS 画枝丫。
     为什么不用原来的字符：`│ ├ └` 这些线段的字身高度和汉字不一样，
     行高一放大，竖线就断成一截一截，看着像坏了。改成自己画线，
     行高想多大都行，线永远是连着的。 */
  function rowsOf(text) {
    const lines = String(text || '').split('\n');
    const rows = [];
    for (const line of lines) {
      const chars = Array.from(line);
      const ticks = [];
      let i = 0;
      while (i + 3 <= chars.length) {
        const g = chars[i] + chars[i + 1] + chars[i + 2];
        if (g[0] === '├') { ticks.push('el'); i += 3; continue; }   // 有下一枝：上接、右转
        if (g[0] === '└') { ticks.push('end'); i += 3; continue; }  // 最后一枝：上接、右转、不再往下
        if (g[0] === '│') { ticks.push('v'); i += 3; continue; }    // 只是竖线：上下都要连
        if (g === '   ') { ticks.push(''); i += 3; continue; }      // 空位：什么都不画
        break;
      }
      const label = chars.slice(i).join('').replace(/\s+$/, '');
      if (!label && !ticks.length) continue;
      rows.push({ ticks, label });
    }
    return rows;
  }

  /* 同上，但给「不是树」的纯文字用：引擎把函数当动作摆出来时印的那串字
     （`限承达` 这种）。夹着引号的可能是绑住的字符串，一个字都不改。 */
  function retitlePlain(text, code) {
    const map = renameMap(code);
    if (!map.size) return text;
    const s = String(text || '');
    if (/['"“‘’”]/.test(s)) return s;
    return Array.from(s).map(ch => map.get(ch) || ch).join('');
  }

  return { of, nameOf, rowsOf, retitlePlain };
})();

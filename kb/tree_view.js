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
    const d = text.match(/"dissect":\s*(真|假|\$t|\$f|1|0)/);
    const n = text.match(/"notation":"([^"]+)"/);
    return {
      trees: !!(t && /真|\$t|1/.test(t[1])),
      dissect: !!(d && /真|\$t|1/.test(d[1])),
      notation: n ? n[1] : 'apl',
    };
  }

  /* 「名字 是 …」「名字 ← …」里的名字。别的行（出是、注释、纯表达式）一概不认。
     以 `{` 开头的是没起名字的函数字面量：`{s←0 ◇ …}` 里那个 `←` 是体内
     的赋值，不是给整行起名字，所以这里必须先挡掉，免得把 `{s` 当名字。 */
  function nameOf(code) {
    const src = String(code || '').trim();
    if (src[0] === '{') return '';
    const m = src.match(/^([^\s]+?)\s*(?:是|←)\s*[\s\S]+$/);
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

  /* ── 试算树：{ … } 写出来的函数，引擎不肯给「结构树」──
     树画的是「函数由哪些零件拼成」，闭包是一个原子零件，没有子节点，
     所以永远只有一个叶子。但引擎另有一套视图：`]dissect` 会把「这一次怎么算的」
     画成调用树（call ├ 幂 ├ 减 …）。于是只要把参数换成一小段样值跑一次，
     就能看见函数内部长什么样。

     两件事值得说清：
     · `]dissect` 是「只摊这一句」的一次性命令，摊完什么都不改；常开的那个
       `dissect` 开关我们一次都不碰，要还原的只剩 `trees` 和 `notation`。
     · 左边参数（甲）也喂：两边都换成样值，照样摊得开，所以「左参数也参与运算」
       的函数不再是「没有另一棵树」。

     三条底线：
     1. 这是「试算」，不是函数本身的结构。换一批数、换个形状，树会变，界面上必须写清楚。
     2. 一个字符都不猜：树是引擎自己打的，前端只负责换参数、截图、还原设置。
     3. 有一点风险的就不试：最外层的读屏、系统指令、控制流、多语句一律返回 null，
        让界面老实说「没有另一棵树」。
        体里套着的内层 `{ … }` 是另一回事：它有自己的甲、乙，我们不替它填参数，
        就让它整段折成一片叶子（树上标一个 ▸），再往里套一层就不试了。
        递归也照样画：转圈那一处换成一个「什么都不改」的小函数占位（记作 HOLE），
        算式形状一个字都不动，值另外让真函数跑一遍拿。回环本身不画，留给流程图。 */

  /* ── 样值表 ──
     每一行写清两件事：这一串数是什么「料」（tags），给谁用（use）。
       `展示` —— 摆给人看的，能摊开、形状好看；
       `判停` —— 给递归、循环留的小数，小、能收敛、撞上限就停（第 6 条才吃它）。
     两种用途写在同一张表里，将来不用再造一张。 */
  const SAMPLES = [
    { text: '1 2 3 4',        tags: ['串'],           use: '展示' },
    { text: '3',              tags: ['单值'],         use: '展示 判停' },
    { text: '2 3',            tags: ['串'],           use: '展示 判停' },
    { text: '¯2 3 1',         tags: ['串', '负数'],   use: '展示' },
    { text: '2.5 1.5 0.5',    tags: ['串', '小数'],   use: '展示' },
    { text: '1 0 1 1',        tags: ['串', '布尔'],   use: '展示' },
    { text: '1 2 2 3',        tags: ['串', '带重复'], use: '展示' },
    { text: '2 2 形 1 2 3 4', tags: ['串', '矩阵'],   use: '展示' },
    { text: '5',              tags: ['单值'],         use: '展示' },
  ];

  /* 左右都吃的，两边都得喂，而且形状要配得上
     （同样多的数、一个数配一串、两个都是单个数、两个同形的矩阵）。 */
  const PAIRS = [
    { l: '2 4',            r: '1 3',         tags: ['串'],                use: '展示' },
    { l: '4',              r: '1 2 3 4',     tags: ['单值', '串'],        use: '展示' },
    { l: '4',              r: '3',           tags: ['单值'],              use: '展示 判停' },
    { l: '¯2 3 1',         r: '1 0 1',       tags: ['串', '负数', '布尔'], use: '展示' },
    { l: '2.5 1.5',        r: '0.5 1.5',     tags: ['串', '小数'],        use: '展示' },
    { l: '2 2 形 1 2 3 4', r: '2 2 形 1 0 0 1', tags: ['串', '矩阵'],     use: '展示' },
    { l: '1 2 2 3',        r: '1 2',         tags: ['串', '带重复'],      use: '展示' },
    { l: '3',              r: '2',           tags: ['单值'],              use: '展示 判停' },
  ];

  /* 体里出现这些字或符号，就说明它想要一份什么样的料。
     汉字和符号两套写法都得认，免得用户用哪个都漏。 */
  const NEED = [
    ['矩阵',   /[⌹内⍉⍪↕解逆翻接矩窗]/],
    ['负数',   /[¯绝余]/],
    ['小数',   /[⌈⌊√上下根]/],
    ['布尔',   /[∧∨~⊼⊽极且析或非无方否双莫]/],
    ['带重复', /[∪∩⌸并独交重组]/],
    ['串',     /[/⌿\\⍀¨⍴↑↓⌽≢∊⍷⊂⊆⌷遍按形取去拆转数异属展寻群包巢段索总汇累续]/],
  ];

  /* 按体里的算子挑样值：要什么料就给什么料，不要就按表里的次序。
     命中得多的排前面；命中一样多就保持表里的顺序，结果稳定、可复现。 */
  function pick(body, dyadic) {
    const want = NEED.filter(([, re]) => re.test(body)).map(([tag]) => tag);
    const list = dyadic ? PAIRS : SAMPLES;
    return list
      .map((s, i) => ({ s, i, n: s.tags.filter(t => want.includes(t)).length }))
      .sort((a, b) => b.n - a.n || a.i - b.i)
      .map(x => x.s);
  }

  /* 从 s 里第 i 个 `{` 开始，找跟它配对的那个 `}` 在哪；配不平返回 -1。 */
  function braceEnd(s, i) {
    let depth = 0;
    for (let k = i; k < s.length; k++) {
      if (s[k] === '{') depth++;
      else if (s[k] === '}') { depth--; if (!depth) return k; }
    }
    return -1;
  }

  /* 顶层第一个花括号在哪儿：只有最外层才认，引号里的不算。
     一行里花括号函数可能站在中间（`2{甲加乙}3`），也可能是整行的开头。 */
  function topBrace(s) {
    let depth = 0, quote = null;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quote) { if (ch === quote) quote = null; continue; }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '{') { if (!depth) return i; depth++; continue; }
      if (ch === '}') depth = Math.max(0, depth - 1);
    }
    return -1;
  }

  /* 一行里的花括号函数，连同它左右两边各喂了什么：
     `{ … } 3`（只有右边）、`2 { … } 3`（两边都喂）、`{ … }`（一个都没喂）都认。
     不认的：左边是「名字 是」的定义行、前后还夹着别的花括号、左右带赋值或分句。
     花瓣号函数的实参就是它前后那两段，别的地方多一个字都不算。 */
  function braceLiteral(code) {
    const src = String(code || '').trim();
    if (!src) return null;
    const open = topBrace(src);
    if (open < 0) return null;
    const end = braceEnd(src, open);
    if (end < 0) return null;
    const left = src.slice(0, open).trim();
    const right = src.slice(end + 1).trim();
    if (/[{}]/.test(left) || /[{}]/.test(right)) return null;
    if (/(?:是|←)\s*$/.test(left)) return null;      // `名字 是 { … }` 是定义，不是调用
    if (/[◇←\n⎕•系]/.test(left) || /[◇←\n⎕•系]/.test(right)) return null;
    if (Array.from(left).length > 60 || Array.from(right).length > 60) return null;
    const body = src.slice(open + 1, end);
    if (!body.trim()) return null;
    return { open, end, left, right, body, src };
  }

  /* 「名字 是 { 体 }」里的体。两种写法也认：
       · 光秃秃的一段 `{ … }`：没起名字的函数字面量（`{s←0 ◇ … ◇ s}`）；
       · 尾巴跟着实参的 `{ … } 1 2 3`：先剥掉尾巴上的实参，只看那对花括号。
     以前的正则要求「以 } 收尾」，这两种一律认不出来，结构面板就什么都不挂。
     没花括号的点free 定义单独走下面那条路（整格一个定义句才算）。 */
  function dfnBody(code) {
    const lit = braceLiteral(code);
    if (lit) return lit.body;
    const src = String(code || '').trim();
    const m = src.match(/(?:是|←)\s*\{/);
    if (m) {
      const start = m.index + m[0].length - 1;
      const end = braceEnd(src, start);
      return end > 0 ? src.slice(start + 1, end) : '';
    }
    /* 点free 定义（`均 是 加总 除 数`）：没有花括号，体就是 `是` 后面那一串。
       只认「整格就是一个定义句」那种——变量赋值（`x 是 3`）、后面还跟着别的句子
       的，都不算，免得把普通一行算式当成函数体画出来。 */
    try {
      const D = window.AOC_DEFS;
      if (D && D.isDef && D.isDef(src)) {
        const pl = src.match(/^[^\s{}()\[\]←是]{1,24}\s+(?:是|←)\s+([\s\S]*)$/);
        if (pl) return pl[1].trim();
      }
    } catch (e) {}
    return '';
  }

  /* 体里套着的 `{ … }` 是它自己的函数，有自己的甲、乙。所以下面两件事
     一律只看「最外层」：内层整段换成空格，一个字都不碰。 */
  function outerOnly(body) {
    let s = '', depth = 0;
    for (const ch of String(body || '')) {
      if (ch === '{') { depth++; s += ' '; continue; }
      if (ch === '}') { depth = Math.max(0, depth - 1); s += ' '; continue; }
      s += depth ? ' ' : ch;
    }
    return s;
  }

  /* 这一行自己喂给花括号函数的实参：左边那段、右边那段，有就用它。
     为什么先看它：实参是这一行真正喂进去的东西，拿它试算，画出来的就是
     这一行真算的那一遍；另挑一串 1 2 3 4 去试，画的其实是别人家的算式。
     缺哪一边就不认哪一边：花括号里用到甲、可左边又没写，那就是个没喂饱的调用，
     拿半组数去摊会摊出一个这一行根本没算过的样子。
     最要紧的一步是核对：整行算出来是什么，把实参填进体里也得算出同一个东西。
     对不上（实参是个函数、形状不合、引擎读不了）就一个都不认，退回样值。
     递归的不认：实参给大了它会转很多圈（那一路仍旧喂表里的小整数）。 */
  function argSample(sess, code, body, usesLeft, usesRight, rk) {
    if (rk) return null;
    const lit = braceLiteral(code);
    if (!lit) return null;
    if (!usesLeft && !usesRight) return null;
    if (!lit.left && !lit.right) return null;
    const v1 = run(sess, lit.src);
    if (v1.err) return null;
    const t1 = String(v1.text || '').trim();
    if (!t1) return null;
    /* 两边都喂了：填进去必须算出同一个数，才承认这棵树画的就是这一行。
       只喂了一边：另一边本身就是「空」——`{α-ω}3` 得 -3 就是引擎自己这么算的，
       算不算得动由引擎说了算（`{α}3` 它会报「α 缺席」，那就不算）。 */
    if (lit.left && lit.right) {
      const v2 = run(sess, fill(body, lit.left, lit.right));
      if (v2.err) return null;
      if (String(v2.text || '').trim() !== t1) return null;
    }
    return { l: lit.left || null, r: lit.right || null, val: t1, real: true };
  }

  /* 把体里最外层的占位名换成样值。同一个名字出现几次都换同一个数：
     函数里「甲 减 甲」前后就是同一个左边，不能喂两样。
     内层 `{ … }` 整个跳过：那里的乙是它自己的，替它填参数就错了。 */
  function fill(body, left, right) {
    let out = '', depth = 0;
    for (const ch of String(body || '')) {
      if (ch === '{') { depth++; out += ch; continue; }
      if (ch === '}') { depth = Math.max(0, depth - 1); out += ch; continue; }
      if (depth === 0) {
        if (left != null && (ch === '甲' || ch === 'α')) { out += '(' + left + ')'; continue; }
        if (right != null && (ch === '乙' || ch === 'ω')) { out += '(' + right + ')'; continue; }
      }
      out += ch;
    }
    return out;
  }

  /* 缺一边的实参 = 空。引擎的规矩是：这一边没有东西喂进来，算子就按单目来
     （`{α-ω}3` 得 -3，`{甲加乙}3` 得 3）。要在树上画这件事，就把缺的那一边
     名字本身拿掉，让后缀算子只剩右边一个操作数；拿掉以后算得对不对，
     由调用它的地方跟这一行的结果对一遍，对不上就不用这条路。 */
  function fillEmpty(body, left, right, dropL, dropR) {
    let out = '', depth = 0;
    for (const ch of String(body || '')) {
      if (ch === '{') { depth++; out += ch; continue; }
      if (ch === '}') { depth = Math.max(0, depth - 1); out += ch; continue; }
      if (depth === 0) {
        if (dropL && (ch === '甲' || ch === 'α')) continue;
        if (dropR && (ch === '乙' || ch === 'ω')) continue;
      }
      out += ch;
    }
    return fill(out, left, right);
  }

  /* 递归那一处先折成这一片：一个「进来什么、出去还是什么」的小函数。
     它一进一出什么都没改，所以整条算式的形状不受影响；
     树上看它就是一片折起来的叶子，意思是「这里要再来一遍」。
     为什么不直接画成一片写着「回头」的叶子：树是引擎打的，我们只能给它
     合法的代码；给它一个不改变算式的函数，形状就保住了。 */
  const HOLE = '{ 乙 }';

  /* 手动填的样值，先挡两道：
     · 太长（一行最多 80 个字）——那已经不是「一小段样值」了；
     · 数太大（过 99）——递归、循环的函数是「一直做到不再变」，喂 1000 就要转 1000 圈，
       引擎会卡在那儿一动不动。界面上先说清楚，别让人以为是页面死了。
     只认数字串，理由是样值本来就是数；`2 2 形 1 2 3 4` 这种形状写法照样过。 */
  function tooBig(s) {
    const t = String(s == null ? '' : s);
    if (t.length > 80) return 'long';
    const nums = t.match(/\d+(?:\.\d+)?/g) || [];
    if (nums.some(n => parseFloat(n) > 99)) return 'big';
    return '';
  }

  /* 「名字 是 { 体 }」里那个名字；没起名字就当没有。
     一行以 `{` 开头就是函数字面量，整行没有名字可取——不能把 `{s←0`
     当成名字（那会拿 `{s` 去引擎里查，查不到就整块不画）。 */
  function dfnName(code) {
    const src = String(code || '').trim();
    if (src[0] === '{') return '';
    const m = src.match(/^(\S+?)\s*(?:是|←)\s*\{/);
    return m ? m[1] : '';
  }

  /* 体里有没有「自己再来一遍」。两种写法都认：
       递（∇）—— 明写一句「再来一遍」；
       自己的名字在体里又出现 —— 也是自调。
     循（⍢ 换一份操作数再来一遍）不算：那是算子在转，一条项链装不下，老实不给树。 */
  function recKind(body, name) {
    const o = outerOnly(body);
    if (/[循⍢]/.test(o)) return null;
    if (/[递∇]/.test(o)) return '递';
    if (name && name.length > 1 && o.includes(name)) return '自名';
    return null;
  }

  /* 把最外层「转圈那一处」换成 to（默认是那一片 HOLE），数一下换了几处。
     内层 `{ … }` 一个字都不碰：那里面的递是它自己的事。
     换个替换物 `↻` 是为了画骨架图：图上不摆代码，只标一句「这里再来一遍」。 */
  function punch(body, name, to) {
    const rep = to || HOLE;
    const s = String(body || '');
    let out = '', depth = 0, n = 0;
    /* 回头分两种，画的线不一样：
         tail = 回到这一段体的开头（递归、循）——多语句里得连到第 ① 句去；
         loop = 只在这一句里转（次 永）——就在这一句上绕自环。 */
    let tail = 0, loop = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '{') { depth++; out += ch; continue; }
      if (ch === '}') { depth = Math.max(0, depth - 1); out += ch; continue; }
      if (!depth) {
        if (ch === '递' || ch === '∇') { out += rep; n++; tail++; continue; }
        /* 循（⍢）是「换一份操作数再来一遍」的转圈；只在骨架那一档折成 ↻，
           树那头照样不认它（树装不下算子在转）。 */
        if (to === '↻' && (ch === '循' || ch === '⍢')) { out += rep; n++; tail++; continue; }
        /* 「次 永」（⍣∞）= 一直做到不再变。实测能跑：步 次 永 s 会收敛。
           它只在自己这一句里转，不回到上面重来，所以记成 loop。 */
        if (to === '↻' && (ch === '次' || ch === '⍣')) {
          const m = /^(次\s*永|次永|⍣\s*∞)/.exec(s.slice(i));
          if (m) { out += rep; n++; loop++; i += m[0].length - 1; continue; }
        }
        if (name && name.length > 1 && s.startsWith(name, i)) {
          out += rep; n++; tail++; i += name.length - 1; continue;
        }
      }
      out += ch;
    }
    return { text: out, n, tail, loop };
  }

  /* 门里套门：把体切成一张「门的小树」。
     只切最外层那一刀；某一支里要是还写着「有若、也有分号」的整句，
     就把它当又一道门再切一层，最多往里三层。切不干净就收手，不瞎切。 */
  /* 门里套门的时候，分号按「最近那道「若」先收口」来配：
     乙 大 0 若 乙 小 10 若 乙 ; 0
     只有一个分号，它收的是里那道门，外面那道就是「只写一支」。
     写成两道门都带另一支（两个分号），两个分号才一对一。
     分号多出来、对不上号的，一律不猜，返回 false。 */
  function splitGate(s) {
    const str = String(s || '');
    let depth = 0;
    const first = str.search(/[?若]/);
    if (first < 0) return null;
    const opens = [];
    const semis = [];
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '{') { depth++; continue; }
      if (ch === '}') { depth = Math.max(0, depth - 1); continue; }
      if (depth) continue;
      if (ch === '?' || ch === '若') opens.push(i);
      else if (ch === ';') semis.push(i);
    }
    if (!semis.length) return 'one';    // 一道门都没写另一支
    if (opens.length > 1 && semis.length > 1) return 'bad';   // 两道门都写另一支：引擎跑不通，不猜
    const stack = [];
    let outerSemi = -1;
    depth = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '{') { depth++; continue; }
      if (ch === '}') { depth = Math.max(0, depth - 1); continue; }
      if (depth) continue;
      if (ch === '?' || ch === '若') { stack.push(i); continue; }
      if (ch === ';') {
        if (!stack.length) return 'bad';  // 多出来的分号：配不上，不猜
        const op = stack.pop();
        if (op === opens[0]) outerSemi = i;
      }
    }
    if (outerSemi < 0) return 'one';    // 最外那道门没写另一支
    const out = { test: str.slice(0, opens[0]), a: str.slice(opens[0] + 1, outerSemi), b: str.slice(outerSemi + 1) };
    if (!out.test.trim() || !out.a.trim() || !out.b.trim()) return 'bad';
    out.nested = !!(/[?若]/.test(outerOnly(out.a)) || /[?若]/.test(outerOnly(out.b)));
    return out;
  }

  function gatesOf(body, name, depth) {
    const d = depth || 0;
    if (d > 2) return null;
    const cut = splitGate(body);
    if (cut === 'bad') return null;   // 分号对不上号：不猜，这块就不画
    if (!cut || cut === 'one') {
      /* 只写了「条件 + 一支」，没有分号：也算一道门，只是另一支空着。
         图上把「空着」明说出来，别让人以为漏画了。 */
      const o = outerOnly(body);
      const q = o.search(/[?若]/);
      if (q < 0) return null;
      return {
        test: String(body).slice(0, q).trim(),
        yes: armOf(String(body).slice(q + 1), name, d + 1),
        no: { text: '（没写另一支）' },
      };
    }
    return {
      test: String(cut.test).trim(),
      yes: armOf(cut.a, name, d + 1),
      no: armOf(cut.b, name, d + 1),
    };
  }

  /* 一支要么是一句话（折成盒子里的文字），要么是又一道门。 */
  function armOf(t, name, depth) {
    const g = gatesOf(t, name, depth);
    return g || { text: punch(t, name, '↻').text.trim() };
  }

  /* 骨架要的料，光看源码就能算出来：不开引擎、不试算。
     所以「树装不下」的那几种（门里套门、多语句之外的门），骨架照样摆得出来。 */
  /* 一段体里可能有好几句：`◇` 和换行都是分句符，只切最外层。
     切出来的每一句自己带门、自己带回头，谁也不影响谁。 */
  function splitSteps(body) {
    const s = String(body || '');
    let depth = 0, cur = '';
    const parts = [];
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '{') { depth++; cur += ch; continue; }
      if (ch === '}') { depth = Math.max(0, depth - 1); cur += ch; continue; }
      if (!depth && (ch === '◇' || ch === '句' || ch === '\n')) { parts.push(cur); cur = ''; continue; }
      cur += ch;
    }
    parts.push(cur);
    return parts.map(t => t.trim()).filter(Boolean);
  }

  /* 这一页里定义过哪些函数：名 → 整段源码（含 `名字 是 { … }`）。
     名单优先问 index.html 那张统一的表（window.AOC_DEFS）：带不带花括号都认，
     花括号里跨几行、点free 一行写完，答案都一样。它不在（老页面/独立打开）才退回
     自己扫一遍，只认「名字 + 是/← + {」，花括号配不平就丢掉这一段，不硬猜。 */
  function defsOf(text) {
    const src = String(text || '');
    const out = {};
    try {
      if (window.AOC_DEFS && window.AOC_DEFS.scan) {
        for (const d of window.AOC_DEFS.scan(src)) {
          if (d && d.name) out[d.name] = src.slice(d.start, d.end).trim();
        }
        return out;
      }
    } catch (e) {}
    const re = /(^|\n)\s*([^\s←{]{1,24})\s+(?:是|←)\s*\{/g;
    let m;
    while ((m = re.exec(src))) {
      const name = m[2];
      const start = m.index + m[0].length - 1;
      let i = start, depth = 0;
      for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (!depth) break; }
      }
      if (depth || i >= src.length) continue;
      out[name] = src.slice(m.index + m[1].length, i + 1).trim();
    }
    return out;
  }

  /* 树里折着的那一片 `{ … }`：把它摊开成自己一张树。
     跟探针一个路子：挑一小段样值填进它的甲/乙，]dissect 一次。
     里面还套着花括号、带门、多语句、读屏——一律不摊，返回 null，
     界面那头只给源码和骨架，不硬画一张假树。 */
  function expandInner(sess, prefix, code) {
    if (!sess) return null;
    const src = String(code || '').trim();
    if (!/^\{[\s\S]*\}$/.test(src)) return null;
    const inner = src.slice(1, -1).trim();
    if (!inner || inner.indexOf('{') >= 0) return null;
    if (/[⎕•系◇句\n循⍢?若]/.test(inner)) return null;
    const usesLeft = /[甲α]/.test(inner), usesRight = /[乙ω]/.test(inner);
    if (!usesLeft && !usesRight) return null;
    const tries = (usesLeft ? pick(inner, true) : pick(inner, false)).slice(0, 4);
    if (!tries.length) return null;
    /* 「甲、乙」两边混着用的一对一对喂；只吃右边的一串一串喂。 */
    const pairs = usesLeft
      ? (usesRight ? tries.map(t => [t.l, t.r]) : tries.map(t => [t.l, null]))
      : tries.map(t => [null, t.text]);
    const before = readPrefs(sess);
    let hz = '', apl = '', sample = '', part0 = '';
    try {
      for (const [l, r] of pairs) {
        const part = fill(inner, l, r);
        const a = dissect(sess, prefix, 'apl', part);
        if (a.err || !TREE_MARK.test(a.text)) continue;
        const z = dissect(sess, prefix, 'simplified', part);
        hz = (!z.err && TREE_MARK.test(z.text)) ? retitle(z.text, '') : '';
        apl = a.text;
        sample = (l != null ? '甲 = ' + l : '') + (r != null ? (l != null ? '、' : '') + '乙 = ' + r : '');
        part0 = part;
        break;
      }
    } finally {
      run(sess, '•prefs ["trees":$' + (before.trees ? 't' : 'f')
            + ' "notation":"' + before.notation + '"] ◇');
    }
    if (!apl) return null;
    let value = '';
    if (part0) {
      const v = run(sess, part0);
      if (!v.err) value = String(v.text || '').trim();
    }
    /* `]dissect` 会把这次的答案粘在树最后一行尾巴上（`└─ 2` 后面紧跟 `1.5 1.5 …`）。
       先把这段剪掉，再把值单独说一遍，免得树上出现一个看着像 21.5 的怪数。 */
    const strip = (text, v) => {
      if (!text || !v) return text;
      let lines = String(text).split('\n');
      const vs = String(v).split('\n');
      const rest = vs.slice(1);
      if (rest.length && lines.slice(-rest.length).join('\n') === rest.join('\n')) lines = lines.slice(0, -rest.length);
      const lastLine = lines[lines.length - 1];
      if (lastLine && lastLine.endsWith(vs[0])) {
        lines[lines.length - 1] = lastLine.slice(0, lastLine.length - vs[0].length).replace(/\s+$/, '');
      }
      return lines.join('\n');
    };
    hz = strip(hz, value);
    apl = strip(apl, value);
    const h = clip(hz || ''), a = clip(apl || '');
    return { hz: h.text, apl: a.text, sample: sample, value: value, cut: h.cut || a.cut, lines: Math.max(h.lines, a.lines) };
  }

  /* 这个名字在不在这段话里，而且要「独立成词」：
     `s` 夹在 `step` 里不算，`均值` 夹在 `均值偏差` 里也不算。 */
  function nameHits(s, nm) {
    if (!nm) return false;
    const word = ch => /[A-Za-z0-9_\u4e00-\u9fa5]/.test(ch || '');
    let i = String(s || '').indexOf(nm);
    while (i >= 0) {
      if (!word(s[i - 1]) && !word(s[i + nm.length])) return true;
      i = s.indexOf(nm, i + 1);
    }
    return false;
  }

  /* 一句里「名字 ← 算式」切一刀：只认最外层那个箭头。
     `{s加←乙}遍乙` 这种是内层函数在改名字，不是给整句起名字——一刀都不切，
     不然名字会切出个 `{s加` 来，盒子上的字就变成半截。 */
  function splitAssign(t) {
    const s = String(t || '');
    let depth = 0, at = -1;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '{') { depth++; continue; }
      if (ch === '}') { depth = Math.max(0, depth - 1); continue; }
      if (!depth && (ch === '←' || ch === '是')) { at = i; break; }
    }
    if (at < 0) return null;
    const lhs = s.slice(0, at).trim();
    if (!lhs || /[\s{}]/.test(lhs)) return null;      // 名字里不夹空格、不夹花括号
    return { lhs, rhs: s.slice(at + 1) };
  }

  /* `]dissect` 会把这次算出来的值粘在树最后一行尾巴上（`└─ 412` 其实是 4 和结果 12）。
     手里已经有干净的值了，就从树尾把它剪掉，免得树上冒出一个看着像 412 的怪数。
     值可能有很多行（矩阵就是一行一行印的），而且汉字段和符号段印出来的不一样
     （`真 假` 对 `$t $f`），所以把两种写法的值都递进来，哪个对得上剪哪个。 */
  function stripTail(text, value) {
    if (!text || !value) return String(text || '');
    let lines = String(text).split('\n');
    const cands = (Array.isArray(value) ? value : [value])
      .map(v => String(v || '').trim()).filter(Boolean);
    if (!cands.length) return String(text);
    let hit = false;
    for (const cand of cands) {
      const v = cand.split('\n');
      const rest = v.slice(1);
      if (rest.length && lines.slice(-rest.length).join('\n') === rest.join('\n')) {
        lines = lines.slice(0, -rest.length);
      }
      const last = lines[lines.length - 1];
      if (last && last.endsWith(v[0])) {
        lines[lines.length - 1] = last.slice(0, last.length - v[0].length).replace(/\s+$/, '');
        hit = true;
        break;
      }
    }
    /* 兜底：值太长、字宽对不上时上面可能没剪干净。树行一定带枝丫记号
       （├ └ │ ─），末尾那些一个记号都没有的行只可能是漏下的值，整行删掉。 */
    if (!hit) {
      let k = lines.length - 1;
      while (k > 0 && !/[├└│─]/.test(lines[k])) k -= 1;
      if (k < lines.length - 1 && /[├└│─]/.test(lines[k])) lines = lines.slice(0, k + 1);
    }
    return lines.join('\n');
  }
  /* 把引擎画好的树整体降一级，挂到一个新根底下：
     新根那一行写「写回 x」，原来那棵树变成它唯一的那一枝。
     缩进按 3 个字符一格走，和 rowsOf 认的枝丫记号正好对得上。 */
  function wrapTree(text, label) {
    const lines = String(text || '').split('\n').filter(l => l.trim());
    if (!lines.length) return '';
    const body = lines.map((l, i) => (i === 0 ? '└─ ' + l.trim() : '   ' + l));
    return [String(label || '').trim()].concat(body).join('\n');
  }
  /* 汉字写法里 `名字 是 值` 就是 `名字 ← 值`。赋值那一层要认出来才能补，
     所以先把这个顶层第一个「是」换成箭头；引号里的「是」不动（那是字符串里的字）。 */
  function toArrow(src) {
    const s = String(src || '');
    let q = null, depth = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) { if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; continue; }
      if (ch === '{') { depth++; continue; }
      if (ch === '}') { depth = Math.max(0, depth - 1); continue; }
      if (depth) continue;
      if (ch === '←') return s;
      if (ch === '是') return s.slice(0, i) + '←' + s.slice(i + 1);
    }
    return s;
  }

  /* 修改赋值左边那点名堂：名字后面还贴着个「动词」，剥掉它才是抽屉的名字。
     三种贴法都得认：`x乘`（算子直接贴）、`x转`（单目动词直接贴）、
     `x隔f`（用「格」把存着动词的那个名字接上来，`f` 里装的是乘也好、转也好）。 */
  const OPTAIL = '加减乘除连模幂交并或与取最转';
  const ONE_NAME = /^[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*$/;
  const GLUE = /^(.+?)(?:隔|格|⁝)(.+)$/;
  function splitMod(t) {
    const whole = String(t || '').trim();
    /* 先按算子尾巴剥：`x乘`、`x转` 都走这一路。 */
    let base = whole, op = '';
    while (base.length > 1 && OPTAIL.indexOf(base[base.length - 1]) >= 0) {
      op = base[base.length - 1] + op;
      base = base.slice(0, -1);
    }
    if (op) {
      /* 剥完还得是干净的一个名字，剥出来的东西才可信。 */
      if (ONE_NAME.test(base)) return { base, op, glue: false };
      return { base: whole, op: '' };
    }
    /* 再认「格」：左边得是干净的一个名字，右边得是真有个动词接着。 */
    const g = GLUE.exec(whole);
    if (g && ONE_NAME.test(g[1].trim()) && g[2].trim()) return { base: g[1].trim(), op: g[2].trim(), glue: true };
    return { base: whole, op: '' };
  }

  function flowOf(code) {
    /* 体从 dfnBody 拿：光秃秃的一段 `{ … }`、尾巴跟着实参的 `{ … } 1 2 3`、
       以及 `名字 是/← { … }` 三种形状都认。
       骨架是给「树画不出来」的场合兜底的，所以体里套体（`{s加←乙}遍乙`
       这种内层函数）照样往里走：内层整段当一个零件，门上、顺序上都不拆它。 */
    const rawSrc = String(code || '').trim();
    const body = dfnBody(rawSrc);
    if (!body) return null;
    const outer = outerOnly(body);
    if (/[⎕•系]/.test(outer)) return null;      // 读屏 / 系统指令：骨架也不摆
    const name = dfnName(rawSrc);

    /* 好几句的：按分句切开，一句一个节点，前后用箭头串起来。
       每一句自己再带上门、带上回头，互不影响。 */
    const steps = splitSteps(body);
    if (steps.length > 1) {
      const seq = steps.map(t => {
        /* 「n ← 算式」这种给名字的一句：名字单摆一处，门和回头只算右边那段算式，
           不然门上会顶着「n ←」变成一句读不通的话。 */
        const as = splitAssign(t);
        const lhs = as ? as.lhs : '';
        const rhs = as ? as.rhs : t;
        const pg = punch(rhs, name, '↻');
        const g = gatesOf(rhs, name, 0);
        /* rounds 只管「这一句自己转」；tail 是「回到开头重来」，
           画线的时候 tail 要连到第 ① 句去，不能当成自环。 */
        return { lhs, text: pg.text.trim(), gate: g || null, rounds: pg.loop, tail: pg.tail };
      });
      /* 每句引用了前面哪一句给的名字：照名字往上连，连不上就空着。
         有了这一栏，盒子才说得清「这个值是从上面哪一句来的」。 */
      /* 边扫边记：问的是「在这一句之前，这个名字是哪一句给的」，
         所以先拿旧的 owner 查，再把这一句自己记进去（免得自己算自己）。 */
      const owner = {};
      /* 这一句有没有在原处改这个名字（`s加←乙`、`s减←1` 这种改一下）：
         改了就算这一句写的，下一句读它时值是从这一句来的。
         内层 `{s加←乙}遍乙` 也算：修改赋值是顺着外层找同名绑定的，
         那个 s 就是这一句外面的那个 s。只认「加了个算子再 ←」的写法，
         光秃秃 `s←` 在内层是另起一个局部名字，不算改外面。 */
      const modifies = (t, nm) => {
        let i = t.indexOf(nm);
        while (i >= 0) {
          const before = i === 0 || !/[A-Za-z0-9_\u4e00-\u9fa5]/.test(t[i - 1]);
          if (before && /^[^\s←是{}◇句?]+(←|是)/.test(t.slice(i + nm.length))) return true;
          i = t.indexOf(nm, i + 1);
        }
        return false;
      };
      seq.forEach((st, i) => {
        const refs = [];
        const ot = st.text;
        Object.keys(owner).forEach(nm => {
          if (nameHits(st.text, nm)) refs.push(owner[nm]);
        });
        if (refs.length) st.from = refs.sort((a, b) => a - b);
        if (st.lhs) owner[st.lhs] = i;
        Object.keys(owner).forEach(nm => { if (modifies(ot, nm)) owner[nm] = i; });
      });
      const rounds = seq.reduce((a, b) => a + b.rounds + b.tail, 0);
      return { seq, rounds };
    }

    const pg = punch(body, name, '↻');
    const g = gatesOf(body, name, 0);
    if (g) { g.rounds = pg.n; g.act = pg.text.trim(); return g; }
    if (pg.n) return { test: '', yes: { text: '' }, no: { text: '' }, rounds: pg.n, act: pg.text.trim() };
    return null;
  }

  /* 体里带「若」，就只在最外层切一刀，切成 条件 / 真那一支 / 假那一支。
     没有「若」返回 null；有一刀但切不干净（没有分号、某一支空着、
     两支里还套着「若」）返回 false——不猜。 */
  function splitIf(body, nested) {
    const s = String(body || '');
    let depth = 0, q = -1, semi = -1;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '{') { depth++; continue; }
      if (ch === '}') { depth = Math.max(0, depth - 1); continue; }
      if (depth) continue;
      if (q < 0 && (ch === '?' || ch === '若')) { q = i; continue; }
      if (q >= 0 && ch === ';') { semi = i; break; }
    }
    if (q < 0) return null;
    if (semi < 0) return false;
    const out = { test: s.slice(0, q), a: s.slice(q + 1, semi), b: s.slice(semi + 1) };
    if (!out.test.trim() || !out.a.trim() || !out.b.trim()) return false;
    /* 默认不认「支里还套着若」；骨架那边要往里再切一层，才把 nested 打开。 */
    if (!nested && (/[?若]/.test(outerOnly(out.a)) || /[?若]/.test(outerOnly(out.b)))) return false;
    out.nested = !!(nested && (/[?若]/.test(outerOnly(out.a)) || /[?若]/.test(outerOnly(out.b))));
    return out;
  }

  /* 摊一次：先把 trees 打开（不开就没有树可看），再让 `]dissect` 画。
     `]dissect` 不认 `◇` 后面的位置，必须自己单独一句，所以分两次跑。 */
  function dissect(sess, prefix, notation, src) {
    run(sess, prefix + '•prefs ["hanzi_aliases":$t "notation":"' + notation + '" "trees":$t]');
    return run(sess, ']dissect ' + src);
  }

  function probe(sess, prefix, code, opts) {
    if (!sess) return null;
    const body = dfnBody(code);
    if (!body) return null;
    /* 内外层的甲、乙各归各的，所以底下的事一律只看最外层；
       内层 `{ … }` 就当一个零件，别的都不管它。 */
    const outer = outerOnly(body);
    const usesLeft = /[甲α]/.test(outer);
    const usesRight = /[乙ω]/.test(outer);
    if (/[⎕•系]/.test(outer)) return null;         // 最外层有读屏 / 系统指令：不试
    const name = dfnName(code);
    const rk = recKind(body, name);              // 递归：认出来，转圈那一处挖个洞
    if (/[循⍢]/.test(outer)) return null;        // 循 = 换个操作数再来一遍，是算子在转
    if (/[◇句\n]/.test(outer)) return null;       // 最外层多语句：一张树画不下
    /* 一层套一层就够看了：花括号里再套花括号，说明结构不止两层，不硬猜。 */
    let depth = 0, maxDepth = 0;
    for (const ch of body) {
      if (ch === '{') maxDepth = Math.max(maxDepth, ++depth);
      else if (ch === '}') depth = Math.max(0, depth - 1);
    }
    if (maxDepth > 1) return null;
    /* 条件：只判一次、只摊走的那一支。两条枝不在树里画，判定结果挂在树上说一句。 */
    const cut = splitIf(body);
    if (cut === false) return null;
    const before = readPrefs(sess);
    const rename = renameMap(code);
    /* 自动挑的那一组样值，先算出来放着。它有两个用处：
       没人手动改的时候就直接拿它试；有人手动改的时候，它是「退路」——
       自己填的数摊不开，界面就把输入框改回这一组，并说一句为什么。 */
    /* 这一行自己给的实参优先：给了就默认用它，没给才按体里的算子挑样值。
       两件事互斥，界面那头也照这个说法分两句讲。 */
    const real = argSample(sess, code, body, usesLeft, usesRight, rk);
    const autoPick = real ? null
                    : (usesLeft ? (pick(outer, true)[0] || null)
                    : (usesRight ? (pick(outer, false)[0] || null) : null));
    const autoL = real ? real.l : ((usesLeft && autoPick) ? autoPick.l : null);
    const autoR = real ? real.r : (usesLeft
      ? ((usesRight && autoPick) ? autoPick.r : null)
      : (usesRight && autoPick ? autoPick.text : null));
    /* 手动样值：界面给的。只认这一组试一次，不再偷偷换别的——
       换了别的，输入框里写着的数就和树上画的对不上了。
       填得不完整、太长、数太大，就直接把原因说回去，不出半张画。 */
    const manualOf = o => {
      if (!o || (o.l == null && o.r == null)) return null;
      const ml = usesLeft ? String(o.l == null ? '' : o.l).trim() : null;
      const mr = usesRight ? String(o.r == null ? '' : o.r).trim() : null;
      /* 留空是合法的：引擎本来就认「这一边没喂，就当空」（`{α-ω}3` 得 -3）。
         只有两边都空、一个数都不给，才真的没东西可算。 */
      if ((usesLeft || usesRight) && !ml && !mr) {
        return { bad: '两边都空着：至少给一边，另一边留空就当空' };
      }
      const why = tooBig(ml || '') || tooBig(mr || '');
      if (why === 'long') return { bad: '样值太长：一行最多 80 个字，给一小段就够看' };
      if (why === 'big') {
        return { bad: rk
          ? '这是要回头重来的函数：数给大了它会转很多圈，先给 99 以内的数'
          : '这个数太大了，试算会跑很久，先给 99 以内的数' };
      }
      /* 空着就是「没有」，不是空字符串——两者在树上是两件事。 */
      return { l: ml ? ml : null, r: mr ? mr : null };
    };
    let manual = null;
    /* 挑样值：按体里的算子挑。吃左边的喂一对，只吃右边的喂一串，
       一个参数都不吃，就原样摊开（也能看见它里面怎么调用）。 */
    let tries;
    if (opts && (opts.l != null || opts.r != null)) {
      const m = manualOf(opts);
      if (!m || m.bad) {
        return { fail: 'sample', why: (m && m.bad) || '引擎没给树',
                 usesLeft, usesRight, autoL, autoR, l: null, r: null,
                 manual: true, hz: '', apl: '',
                 realArg: real ? (usesLeft ? real.l : real.r) : '', real: '', realFail: false };
      }
      manual = m;
      tries = [[m.l, m.r]];
    } else if (rk) {
      /* 递归是真要转圈的：样值开大就算不完，只喂「判停」那几栏里最靠前的几个小整数。 */
      tries = usesLeft ? [['3', '2'], ['4', '3'], ['2', '3']]
            : usesRight ? [[null, '3'], [null, '2'], [null, '1'], [null, '1 2 3']]
            : [[null, null]];
    } else {
      if (usesLeft) tries = pick(body, true).slice(0, 6).map(s => [s.l, s.r]);
      else if (usesRight) tries = pick(body, false).slice(0, 6).map(s => [null, s.text]);
      else tries = [[null, null]];
      /* 有实参就先拿实参试一次；万一摊不开（实参是个函数、是个奇怪的东西），
         后面还留着样值那一组，至少能看个形状，界面会说明「实参喂不进去」。 */
      if (real) tries = [[real.l, real.r]].concat(tries);
    }
    /* 这一行只喂了一边（`{甲减乙}3`）：缺的那边就是空。树上要照这个算法画，
       就把缺的那一边名字拿掉，让算子按单目来（`甲减乙` → `减3`）。
       这条路算出来的数得跟这一行一模一样才算走对了；对不上（有的算子单目不成话），
       退回「整次调用」那张树：`{甲减乙}` 套着 3。 */
    const partialL = !!(usesLeft && real && real.l == null);
    const partialR = !!(usesRight && real && real.r == null);
    let absentMode = '';
    if (partialL || partialR) {
      const mono = fillEmpty(body, real.l, real.r, partialL, partialR);
      const mv = run(sess, mono);
      const mvs = mv.err ? '' : String(mv.text || '').trim();
      absentMode = (real.val && mvs === real.val) ? 'monadic' : 'call';
    }
    const mkSrc = (part, l, r) => {
      if (absentMode === 'call') {
        return (l != null ? '(' + l + ') ' : '') + '{ ' + body + ' }' + (r != null ? ' (' + r + ')' : '');
      }
      return fillEmpty(part, l, r, usesLeft && l == null, usesRight && r == null);
    };
    let sample = '', hz = '', apl = '', tried = '', tailSrc = '', cond = null, rec = null, noValue = false;
    /* 最后真用上的那一对样值：界面要拿它填回输入框。 */
    let usedL = null, usedR = null;
    /* 真用上的到底是不是这一行自己的实参：界面要照这个说法讲。 */
    let usedReal = false;
    /* 骨架图要的那点料：门是什么、两支各是什么样、有几处要回头。
       文字都换成画图的样子——转圈那一处写成 ↻，不留原来的名字。 */
    let flow = null;
    try {
      for (const [l, r] of tries) {
        /* 样值一律括起来：括号保证它当成一个整体，
           不会被前后的函数粘成一个长得奇怪的“串”。 */
        const src = mkSrc(body, l, r);
        /* 先判条件（这时不许开树，不然条件本身也画成一张树，读不出真假）；
           判不出单个真假就换下一组样值。 */
        let part = src;
        if (cut) {
          run(sess, prefix + '•prefs ["trees":$f]');
          const tv = run(sess, mkSrc(cut.test, l, r));
          const vz = tv.err ? '' : String(tv.text || '').trim();
          const yes = /^(真|1)$/.test(vz) ? true : /^(假|0)$/.test(vz) ? false : null;
          if (yes === null) continue;
          const raw = yes ? cut.a : cut.b;
          part = mkSrc(raw, l, r);
          const po = outerOnly(raw);
          if (/[⎕•系循⍢?若]/.test(po) || /[◇句\n]/.test(po)) continue;
          cond = { test: cut.test.trim(), verdict: yes ? '真' : '假', branch: yes ? '真' : '假' };
          flow = { test: cut.test.trim(), yes: punch(cut.a, name, '↻').text,
                   no: punch(cut.b, name, '↻').text, rounds: 0, act: '' };
        }
        /* 递归：把「转圈那一处」换成那一片什么都不改的叶子，算式形状原样留着。 */
        const pg = punch(part, name);
        if (pg.n) part = pg.text;
        const a = dissect(sess, prefix, 'apl', part);
        if (a.err || !TREE_MARK.test(a.text)) continue;
        usedL = l; usedR = r;
        usedReal = !!(real && l === real.l && r === real.r);
        /* 界面上说清楚喂了什么：喂了两边就两边都写，只喂右边就只写右边。 */
        sample = usesLeft
          ? ('甲 = ' + (l == null ? '空' : l) + (usesRight ? '、乙 = ' + (r == null ? '空' : r) : ''))
          : (usesRight ? (r == null ? '空' : r) : '');
        /* 取最终值要跑「整段体」，可是带「若」的那一段出了花括号就不是一句合法的
           表达式了。走的那一支算出来的就是整段的结果，所以直接拿它取。
           递归更不行：占位把那一片换掉了，算出来的不是它自己的答案，
           得把原样的体包成函数，带着真样值真跑一遍。 */
        apl = a.text;
        if (pg.n) {
          /* 体里没有「若」就是没有收手的地方：真跑会一直转，那就不跑，
             只画树、不报值（卡片上不出现「这次算出来是」）。 */
          if (/[?若]/.test(body)) {
            tried = (usesLeft ? '(' + l + ') ' : '')
                  + '{ ' + body + ' }'
                  + (usesRight ? ' (' + r + ')' : '');
          } else {
            tried = part; noValue = true;
          }
          rec = { kind: rk, hole: HOLE, rounds: pg.n };
          flow = flow || { test: '', yes: '', no: '', rounds: 0, act: '' };
          flow.rounds = pg.n; flow.act = punch(body, name, '↻').text;
        } else {
          tried = cut ? part : src;
        }
        tailSrc = part;
        const z = dissect(sess, prefix, 'simplified', part);
        if (!z.err && TREE_MARK.test(z.text)) hz = retitle(z.text, rename);
        break;
      }
    } finally {
      /* 还回去：trees / notation 两个都回到进来时的样子。 */
      run(sess, '•prefs ["trees":$' + (before.trees ? 't' : 'f')
            + ' "notation":"' + before.notation + '"] ◇');
    }
    if (!tried) {
      /* 手动填的那一组试不成：把原因带回去，界面好退回自动挑的并说一句，
         不能留一个空白卡片。 */
      if (manual) {
        return { fail: 'sample', why: '引擎没给树',
                 usesLeft, usesRight, autoL, autoR, l: manual.l, r: manual.r,
                 manual: true, hz: '', apl: '',
                 realArg: real ? (usesLeft ? real.l : real.r) : '', real: '', realFail: false };
      }
      /* 这一行自己给的实参喂进去摊不开：说清楚，别让人以为这是「没有树」。
         界面拿到这一份就在结构那一段补一句实话。 */
      if (real) {
        return { hz: '', apl: '', usesLeft, usesRight,
                 l: null, r: null, autoL, autoR,
                 realArg: usesLeft ? real.l : real.r, real: '', realFail: true };
      }
      return null;
    }
    /* 试算值单独再跑一次：这时 trees 已经还回去了，
       打出来的才是数值本身，而不是又一张树。 */
    let value = '';
    if (!noValue) {
      const v = run(sess, tried);
      if (!v.err) value = String(v.text || '').trim();
    }
    /* `]dissect` 会把「这一次的结果」直接粘在树的最后一行末尾（`21.25` 其实是
       右操作数 2 和结果 1.25 粘在一起）。我们手里已经有干净的结果了，
       就从树尾上把它剥掉，免得界面上出现一个看着像 21.25 的数字。
       结果本身可能是多行的（矩阵、外积那种），那就先按整块退掉后面几行，
       再把它的第一行从树最后一行尾巴上剪掉。
       剥的是「树那一次」算出来的值：递归的树是用占位跑的，它算出来的数
       和真函数算出来的不是同一个，所以这份值单独再取一遍。 */
    let tailVal = value;
    if (tailSrc) {
      const t = run(sess, tailSrc);
      if (!t.err) tailVal = String(t.text || '').trim();
    }
    const untail = text => {
      if (!text || !tailVal) return text;
      let lines = String(text).split('\n');
      const v = String(tailVal).split('\n');
      const rest = v.slice(1);
      if (rest.length && lines.slice(-rest.length).join('\n') === rest.join('\n')) {
        lines = lines.slice(0, -rest.length);
      }
      const last = lines[lines.length - 1];
      if (last && last.endsWith(v[0])) {
        lines[lines.length - 1] = last.slice(0, last.length - v[0].length).replace(/\s+$/, '');
      }
      return lines.join('\n');
    };
    hz = untail(hz); apl = untail(apl);
    const h = clip(hz), a = clip(apl);
    /* 树里「一整段 { … }」的叶子，就是体里那个内层函数：现在折成一片。
       记下来，界面上打个 ▸ 标出来；将来要展开，就从这份名单里取。 */
    const foldOf = text => {
      const out = [];
      for (const line of String(text || '').split('\n')) {
        const label = line.replace(/^[\s├└│─]+/, '').replace(/\s+$/, '');
        if (label.startsWith('{') && label.endsWith('}') && label.length > 2 && label !== HOLE) out.push(label);
      }
      return out;
    };
    const folds = foldOf(hz).length ? foldOf(hz) : foldOf(apl);
    return {
      sample, value, folds, cond, rec, flow: flowOf(code) || flow,
      hz: hz ? h.text : '', apl: a.text,
      cut: h.cut || a.cut, lines: Math.max(h.lines, a.lines),
      /* 界面要的那几样：这一组样值是什么、自动挑的是哪一组、
         这个函数到底吃不吃甲、吃不吃乙（决定摆一个框还是两个框）。
         real：这一行自己喂的实参真用上了没有；realL/realR 是喂进去的那两段；
         realFail：喂了却摊不开（界面上要说明改用样值了）。 */
      l: usedL, r: usedR, autoL, autoR,
      usesLeft, usesRight, manual: !!manual,
      realArg: real ? [real.l, real.r].filter(Boolean).join('、') : '',
      realL: real ? real.l : null, realR: real ? real.r : null,
      real: !!usedReal,
      realFail: !!(real && !usedReal && !manual),
    };
  }

  /* 就这一件事：给我会话和那一行的代码，我把两张树算出来。
     返回 null 表示这一行不是函数，不用挂结构。
     opts.bare：这一行本身就是函数（`退 承 进` 这种拼出来的动作，没起名字）。
                引擎显示「一个函数值」和显示「一个函数名」是同一套程序，
                所以直接把这一行原样显示一遍，树就出来了。
     kind：
       'tree'   —— 引擎真给了树（拼出来的函数，点叉、组合、fork 这些）
       'source' —— 函数是 { … } 直接写的，引擎把源码本身当结构，没有第二棵树
       ''       —— 显示出来的不是函数（比如赋值的是个数值），就别硬画
     args：这一行尾巴跟着的实参（`{ … } 1 2 3` 那种）；有的话界面说一句，
           告诉人「结构只看花括号那一段」。 */
  function of(sess, prefix, code, opts) {
    if (!sess) return null;
    const src = String(code || '').trim();
    /* 一行里有花括号函数：可能是整行开头（`{ … } 3`），也可能站在中间
       （`2{甲加乙}3`，左右两边各喂一段）。只把花括号那一段当「函数值」看，
       它左右喂了什么另外记下来，界面要说这几句。 */
    const lit = braceLiteral(src);
    const end = src[0] === '{' ? braceEnd(src, 0) : -1;
    const literal = lit ? src.slice(lit.open, lit.end + 1) : (end > 0 ? src.slice(0, end + 1) : '');
    const args = literal ? src.slice(lit ? lit.end + 1 : literal.length).trim() : '';
    const call = (lit && (lit.left || lit.right)) ? { left: lit.left, right: lit.right } : null;
    const bare = !!(opts && opts.bare) || !!literal;
    /* 赋值行（顶层一个 ←）引擎只摊左边那一小截：`x乘` 摊成「先 3 乘」，
       右边的 4 和「算完放回抽屉」整个丢了。这里把右边接回左边变成真正的算式
       （`x 乘 4` = 3 乘 4），摊出调用树，外面再补一层「写回 x」。
       拼不出树就退回老路子（只摊名字），原来能画的照样能画。 */
    const asg = /^\s*\{/.test(src) ? null : splitAssign(toArrow(src));
    /* `x转←` 右边是空的，单看名字那一截认不出来（名字得是 `x转`）：
       认不出名字但有赋值左半边，就拿左半边顶名字，反正画树用的是 base。 */
    const name = nameOf(src) || (asg ? asg.lhs.trim() : '');
    /* 花括号函数带着实参（`{ … } 3`、`2{ … } 3`）：这一行算出来是个「值」，
       不是函数本身，引擎摊不出第二棵树。直接照「结构只看花括号那一段」交代，
       别去 dissect 整行——整行一 dissect 只是把结果印出来，白算一趟。 */
    if (literal && call) {
      return { name, kind: 'source', hz: '', apl: '', cut: false, lines: 0, args, call };
    }
    /* 兜底认出来的普通算式：没花括号、没起名字、不是赋值、不带读屏/命令、只有一句。
       这种行整行算出来是个数，也能拿整行去 `]dissect` 摊 call 调用树。 */
    const PRINT_RE = /^\s*(?:出是|⎕\s*←|□\s*←)\s*/;
    let plainExpr = null;
    if (!literal && !call && !name && !asg) {
      const t = src.replace(PRINT_RE, '').trim();
      if (t && !/^[•系]/.test(t)) {
        let depth = 0, q = null, multi = false;
        for (let i = 0; i < t.length; i++) {
          const ch = t[i];
          if (q) { if (ch === q) q = null; continue; }
          if (ch === '"' || ch === "'") { q = ch; continue; }
          if (ch === '{' || ch === '(') depth++;
          else if (ch === '}' || ch === ')') depth = Math.max(0, depth - 1);
          else if (!depth && (ch === '◇' || ch === '句')) { multi = true; break; }
        }
        if (!multi) plainExpr = t;
      }
    }
    if (!name && !bare && !plainExpr) return null;
    /* 有名字就显示名字；没名字就把整行括起来显示——括号保证「承 加」这种
       两个词的组合不会被当成并列的两项。 */
    const expr = name ? name : '(' + (literal || src) + ')';
    const before = readPrefs(sess);
    const P = prefix + '•prefs ["hanzi_aliases":$t "notation":"';
    const rename = renameMap(code);
    let hz = '', apl = '', assign = null;
    try {
      const md = asg ? splitMod(asg.lhs) : { base: '', op: '' };
      const rgt = asg ? asg.rhs.trim() : '';
      /* 修改赋值的右边可以是空的（`x转←`：整个动词作用一遍，不用再给操作数）。
         普通赋值右边空了就没东西可摊，照老路子走。 */
      if (asg && !literal && (rgt || md.op) && !/^\s*\{/.test(asg.rhs)) {
        /* 中间留空格：`x 乘 4`、`x f 4`、`转 x` 才读成一次调用。
           贴在一起写 `x乘 4` 会被读成「先挂上乘，再拿 4 去调」，树上凭空多一层 先。 */
        const calc = md.op ? (rgt ? md.base + ' ' + md.op + ' ' + rgt : md.op + ' ' + md.base) : rgt;
        /* 先把算式单跑一次，拿到干净的答案（树尾上会把这个答案粘着印出来）；
           再用 `]dissect` 让它把算式摊成树——直接跑算式只会印结果，不出树。
           答案要按两种写法各取一份：汉字段印「真 假」，符号段印「$t $f」，
           对不上的那种剪不掉，就会粘在树尾巴上。 */
        run(sess, P + 'simplified" "trees":$f]');
        const valHzRun = run(sess, calc);
        const valHz = valHzRun.err ? '' : String(valHzRun.text || '').trim();
        run(sess, P + 'apl" "trees":$f]');
        const valAplRun = run(sess, calc);
        const valApl = valAplRun.err ? '' : String(valAplRun.text || '').trim();
        const valAll = [valApl, valHz].filter(Boolean);
        let a2 = '', h2 = '';
        run(sess, P + 'apl" "trees":$t]');
        const a2r = run(sess, ']dissect ' + calc);
        a2 = stripTail(a2r.text, valAll);
        run(sess, P + 'simplified" "trees":$t]');
        const h2r = run(sess, ']dissect ' + calc);
        h2 = stripTail(retitle(h2r.text, rename), valAll);
        if (TREE_MARK.test(a2) || TREE_MARK.test(h2)) {
          apl = TREE_MARK.test(a2) ? wrapTree(a2, md.base + ' ←') : '';
          hz  = TREE_MARK.test(h2) ? wrapTree(h2, '写回 ' + md.base) : '';
          assign = { lhs: asg.lhs, base: md.base, op: md.op, calc: calc.trim(), monadic: !rgt,
                     value: valHz || valApl };
        }
      }
      /* 没有补出「写回」那一层（普通数值赋值、或者拼不出树）：照老规矩只摊名字。 */
      if (!hz && !apl) {
        apl = run(sess, P + 'apl" "trees":$t] ◇ ' + expr).text;
        hz  = retitle(run(sess, P + 'simplified" "trees":$t] ◇ ' + expr).text, rename);
      }
      /* 兜底：普通算式（`除承(数 a) 2 8`）整行算出个数，老路子只印结果不出树；
         拿整行去 `]dissect`，引擎照样摊出 call 调用树，和花括号那一行同款。 */
      if (plainExpr && !TREE_MARK.test(apl) && !TREE_MARK.test(hz)) {
        run(sess, P + 'simplified" "trees":$f]');
        const vRun = run(sess, plainExpr);
        const valTxt = vRun.err ? '' : String(vRun.text || '').trim();
        const dA = dissect(sess, prefix, 'apl', plainExpr);
        if (!dA.err && TREE_MARK.test(dA.text)) {
          const dZ = dissect(sess, prefix, 'simplified', plainExpr);
          apl = stripTail(dA.text, valTxt);
          hz = (!dZ.err && TREE_MARK.test(dZ.text)) ? retitle(stripTail(dZ.text, valTxt), rename) : '';
        }
      }
    } finally {
      /* 一定要还回去：trees 和 notation 都恢复成进来时的样子。
         只动这两个，别的设置（hanzi_aliases 之类）一根汗毛都不碰。 */
      run(sess, '•prefs ["trees":$' + (before.trees ? 't' : 'f') + ' "notation":"' + before.notation + '"] ◇');
    }
    const aplOn = TREE_MARK.test(apl), hzOn = TREE_MARK.test(hz);
    if (!aplOn && !hzOn) {
      /* { … } 直接写的函数，引擎显示出来就是那段源码本身（有时干脆一个字都不显示），
         没有分叉可画。认出来就说一句实话，别让它悄悄空着。 */
      const litSrc = /^\s*\{/.test(hz) || /^\s*\{/.test(apl) || /(?:是|←)\s*\{/.test(src);
      return { name, kind: litSrc ? 'source' : '', hz: '', apl: '', cut: false, lines: 0, args };
    }
    const h = clip(hz), a = clip(apl);
    return {
      name, kind: 'tree', assign,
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

  return { of, probe, nameOf, rowsOf, retitlePlain, flowOf, defsOf, expandInner, modSplit: splitMod };
})();

/* BPL 手册（]help）的中文 / 汉字版。
   上游的 `]help` 只给英文原文；这里放的是我们自己译的页，
   一个字也不改引擎，只在“显示”这一层接管：中文界面下先查本地，
   查不到再把英文原文照常跑出来，并在前面挂一句“这页还没翻”。

   数据：
     kb/help_src.json  —— 上游每一页的清单（id、标题、字形、汉字名、指纹 sha）
     kb/help_zh.json   —— 我们译好的页（每页记着自己译自哪一版 sha）

   用法：
     await AOC_HELP.ready()
     AOC_HELP.lookup('形')      → {id, title, zh, stale} 或 null
     AOC_HELP.indexMd()         → 中文目录页（]help 不带名字时用）
     AOC_HELP.pending()         → 还没翻的页清单
*/
(function () {
  'use strict';

  let src = null, zh = null, loading = null;

  function fetchJson(url) {
    return fetch(url, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  }

  function load() {
    if (loading) return loading;
    loading = Promise.all([fetchJson('kb/help_src.json'), fetchJson('kb/help_zh.json')])
      .then(([s, z]) => { src = s; zh = z || { pages: {} }; return true; })
      .catch(() => { src = null; zh = { pages: {} }; return false; });
    return loading;
  }

  const ready = () => load();

  function pages() { return (src && src.pages) || []; }
  function zhPages() { return (zh && zh.pages) || {}; }

  function norm(x) {
    return String(x == null ? '' : x).trim().replace(/`/g, '').replace(/^\]help\??\s*/i, '').trim();
  }

  /* 一个参数能有好几种写法：页码 id（rho）、字形（ρ）、汉字（形）、
     英文名（shape / reshape）、中文目录里的标题词。全部归一化后比较。 */
  function matchOne(p, q) {
    if (!q) return false;
    const low = q.toLowerCase();
    if (p.id.toLowerCase() === low) return true;
    if (p.path && p.path.toLowerCase() === low) return true;
    if (p.glyph && p.glyph === q) return true;
    if (p.hanzi && Array.from(p.hanzi).some(c => c === q)) return true;
    if ((p.aliases || []).some(a => a.toLowerCase() === low)) return true;
    const words = String(p.names || '').toLowerCase().split(/[\s/·,()]+/).filter(Boolean);
    if (words.includes(low)) return true;
    const titleWords = String(p.title || '').toLowerCase().split(/[\s/·,()—-]+/).filter(Boolean);
    if (titleWords.includes(low)) return true;
    return false;
  }

  /* 上游少数页没有汉字名（比如引号页），这里补几个中文叫法。 */
  const ZH_ALIAS = { '引号': 'quote', '撇号': 'quote', '字符串': 'quote', '守卫': 'error-guard', '出错': 'error-guard' };

  function resolve(q) {
    let q2 = norm(q);
    if (!q2) return null;
    // 「形⁻」「形⁻¹」这种带逆标记的写法：只取主体
    q2 = q2.replace(/[⁻¹ᵀ]+$/g, '').trim();
    // 汉字名可能带下标（转₀）：整串先试，再退化到第一个汉字
    const cands = [q2];
    const firstHan = Array.from(q2).find(c => /[\u4e00-\u9fff]/.test(c));
    if (firstHan && firstHan !== q2) cands.push(firstHan);
    for (const c of cands) {
      const aliasId = ZH_ALIAS[c];
      if (aliasId) {
        const ap = pages().find(p => p.id === aliasId);
        if (ap) return ap;
      }
      const hit = pages().find(p => matchOne(p, c));
      if (hit) return hit;
    }
    return null;
  }

  /* 中文页里的代码块由我们自己写成汉字 BPL；这里只把 `$t`/`$f`
     这类“美元记号”换成 真 / 假，别的一律不动。 */
  function localize(md) {
    return String(md || '')
      .replace(/\$t\b/g, '真')
      .replace(/\$f\b/g, '假');
  }

  function entryFor(id) {
    const z = zhPages()[id];
    if (!z) return null;
    return z;
  }

  function lookup(q) {
    const p = resolve(q);
    if (!p) return null;
    const z = entryFor(p.id);
    const same = z && z.sha && p.sha && z.sha === p.sha;
    return {
      id: p.id,
      title: p.title,
      glyph: p.glyph || '',
      hanzi: p.hanzi || '',
      names: p.names || '',
      kind: p.kind || '',
      ranks: p.ranks || {},
      zh: z ? localize(z.zh) : null,
      stale: !!(z && !same),
      seed: !!(z && z.seed),
      translated: !!z,
    };
  }

  function stats() {
    const all = pages();
    const gly = all.filter(p => p.glyph);
    let hand = 0, seed = 0;
    gly.forEach(p => {
      const z = entryFor(p.id);
      if (!z) return;
      if (z.seed) seed += 1; else hand += 1;
    });
    return { translated: hand + seed, hand: hand, seed: seed, total: gly.length, glyphs: gly.length };
  }

  function pending() {
    return pages().filter(p => p.glyph && !entryFor(p.id)).map(p => p.id);
  }

  /* `]help` 不带名字时的目录：只列字形页——`]help 敲汉字` 能查到的就是这些；
     站点文章（getting-started、web 这些）]help 根本查不到，不列进来占地方。
     ✓ = 手写精译，○ = 自动整理的简版，· = 还没有。 */
  function indexMd() {
    const gly = pages().filter(p => p.glyph);
    const st = stats();
    let s = '# BPL 手册 · 字形目录\n\n';
    s += `一共 ${st.glyphs} 张字形页，全都能出中文：手写精译 ${st.hand} 张，简版 ${st.seed} 张（自动整理，正文还没逐句精译）。\n`;
    s += '用法：`]help 形`、`]help 加`、`]help rho` 都行；带 `?` 是搜索，例如 `]help? sort`。\n';
    s += '想看引擎里的英文原文，就在名字前面或后面加 `en`：`]help en 表` 或 `]help 表 en`；想强制中文，加 `cn`。\n\n';
    s += gly.map(p => {
      const z = entryFor(p.id);
      const mark = !z ? '·' : (z.seed ? '○' : '✓');
      const hz = p.hanzi ? `「${p.hanzi}」` : '';
      return `${mark} \`${p.glyph}\`${hz} ${p.names || p.title}`;
    }).join('\n');
    s += '\n\n---\n\n站点文章（getting-started、web、xml 这类）不在 `]help` 里，也就不译；'
      + '上游改过某张字形页时，`python3 deploy/help_zh_build.py check` 会点名。\n';
    return s;
  }

  /* 没翻的页：给英文原文前面加一句中文提醒，别让人以为翻坏了。 */
  function englishNotice(p) {
    const hz = p.hanzi ? `「${p.hanzi}」` : '';
    return `# ${p.title}\n\n> **这一页还没有中文版**（${p.glyph || p.id}${hz}）。下面是引擎里的英文原文；`
      + '想看中文版，把它加进 `kb/help_zh/` 就自动生效。\n\n---\n\n';
  }

  window.AOC_HELP = { ready, lookup, resolve, indexMd, stats, pending, englishNotice, localize };
})();

/* AoC · 汉字 ⇄ 符号 逐字互译（逐步执行面板专用）
   词表直接用 kb/hanzi_data.js 里的 HZMAP / HZBOOK，不另造一套。 */
window.AOC_BILINGUAL = (() => {
  'use strict';
  const HZM = (typeof HZMAP !== 'undefined' ? HZMAP : null) || window.HZMAP || {};
  const HZB = (typeof HZBOOK !== 'undefined' ? HZBOOK : null) || window.HZBOOK || {};
  // ⌽₀ 的官方汉字是「转₀」；倒/倒置/纵/縱 是早先自造的别名，已删掉，倒字留作自定义函数名
  const PHRASES = { '单': 'ˢ', '單': 'ˢ' };
  const HZ_KEYS = Object.keys(HZM).filter(k => k.length > 1).sort((a, b) => b.length - a.length);
  const SYM_KEYS = Object.keys(HZB).filter(k => k.length > 1).sort((a, b) => b.length - a.length);

  function leftIsValue(chars, i) {
    let j = i - 1;
    while (j >= 0 && /\s/.test(chars[j])) j--;
    if (j < 0) return false;
    const c = chars[j];
    return c === ')' || c === ']' || /[A-Za-z0-9]/.test(c) || '甲乙丙丁⎕⍺⍵'.includes(c);
  }

  function toBpl(text) {
    const chars = Array.from(String(text || ''));
    let out = '', q = null;
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (q) { out += ch; if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; out += ch; continue; }
      let hit = null;
      for (const key of HZ_KEYS) if (chars.slice(i, i + Array.from(key).length).join('') === key) { hit = key; break; }
      if (!hit) {
        for (const key of Object.keys(PHRASES)) if (chars.slice(i, i + Array.from(key).length).join('') === key) { hit = key; break; }
      }
      if (hit) {
        out += HZM[hit] || PHRASES[hit];
        i += Array.from(hit).length - 1;
        continue;
      }
      if (HZM[ch]) { out += HZM[ch]; continue; }
      out += ch;
    }
    return out;
  }

  function toHanzi(text) {
    const chars = Array.from(String(text || ''));
    let out = '', q = null;
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (q) { out += ch; if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; out += ch; continue; }
      let glyph = ch, used = 1;
      for (const key of SYM_KEYS) {
        if (chars.slice(i, i + Array.from(key).length).join('') === key) { glyph = key; used = Array.from(key).length; break; }
      }
      const rec = HZB[glyph];
      if (!rec) { out += glyph; i += used - 1; continue; }
      const dy = leftIsValue(chars, i);
      const nm = (dy && (rec.d || rec.m)) || rec.m || rec.d;
      out += (nm && nm.z) || glyph;
      i += used - 1;
    }
    return out;
  }

  const ALIAS = { '−': '-', '⍳': 'ι', '⍴': 'ρ', '⍺': 'α', '⍵': 'ω', '⍟': '⊛', '⋄': '◇' };
  /* 「单」译成 ᵘ，是前置一元标记（ᵘ⌸ = 单组）。lite 规划器把 ᵘ
     当成函数装箱上标，遇到「ᵘ⌸」会报 a script needs something before it，
     于是整句退回 fallback，连“第 0 步 · 先看看”也不生成。
     规划时只把紧贴在函数/算子前的 ᵘ 抹成空格：长度不变，span 不动；
     真正求值仍用原码，交给引擎处理。 */
  const UNARY_TARGETS = new Set(Array.from('+-×÷⌊⌈|*⍟π√!∨∧⊼⊽~=≠<≤>≥≡≢⍴,⍪⌽⊖⍉↑↓↕⊂⊆⊃⌷⍳↦⍸∊∪∩⍷⍋⍒#⊤⊥⊣⊢/⌿⍀¨⍨⊗⌸∘⍥↣↢⍣⍤⊘@.'));
  UNARY_TARGETS.add('\\');

  /* BPL_LITE 的解释器只认 ASCII 名字；AoC 的汉字变量（步长、每步距离…）
     先换成等长 ASCII 占位名，span 才不会错位。 */
  function planCode(text, names, funcs) {
    const src = String(text || '');
    const map = new Map(), used = new Set();
    for (const m of src.matchAll(/[A-Za-z][A-Za-z0-9]*/g)) used.add(m[0]);
    const ALPHA = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const encode = run => {
      if (map.has(run)) return map.get(run);
      const n = Array.from(run).length;
      let idx = 0, cand = '';
      do {
        let x = idx, a = '';
        for (let i = 0; i < n; i++) { a = ALPHA[x % 52] + a; x = Math.floor(x / 52); }
        cand = a.padStart(n, 'a');
        idx++;
      } while (used.has(cand));
      used.add(cand); map.set(run, cand);
      return cand;
    };
    let out = '', q = null;
    const prints = [];
    const chars = Array.from(src);
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (q) { out += ch; if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; out += ch; continue; }
      if (ch === 'ᵘ') {
        let j = i + 1;
        while (j < chars.length && /\s/.test(chars[j])) j++;
        if (j < chars.length && UNARY_TARGETS.has(chars[j])) { out += ' '; continue; }
      }
      /* AoC 汉字版常把“出”当输出用，译成 ⎕←值。输出只是副作用，
         解析前把 ⎕← 抹成等长空格，保留右边的值表达式和 span。
         这里顺手记下打印标记的位置：逐步面板可以据此在真正用到
         这个值之前插入一步“先看看”，但不让解析器看到 ⎕←。 */
      if (ch === '⎕' || ch === '□') {
        let j = i + 1;
        while (j < chars.length && chars[j] === ' ') j++;
        if (chars[j] === '←') {
          let k = j + 1;
          while (k < chars.length && chars[k] === ' ') k++;
          prints.push({ mark:[i, j + 1], start:k });
          out += ' '.repeat(j - i + 1); i = j; continue;
        }
      }
      if (/\p{Script=Han}/u.test(ch)) {
        let j = i, run = '';
        while (j < chars.length && /\p{Script=Han}/u.test(chars[j])) { run += chars[j]; j++; }
        out += encode(run); i = j - 1; continue;
      }
      out += ch;
    }
    return { code: out, prints, names: (names || []).map(n => {
      const t = String(n || '');
      return /^[A-Za-z][A-Za-z0-9]*$/.test(t) ? t : encode(t);
    }), funcs: (funcs || []).map(n => {
      const t = String(n || '');
      return /^[A-Za-z][A-Za-z0-9]*$/.test(t) ? t : encode(t);
    }) };
  }
  function nameOf(glyph, dyadic) {
    const g = ALIAS[glyph] || glyph;
    const rec = HZB[g];
    if (!rec) return glyph;
    const nm = (dyadic && (rec.d || rec.m)) || rec.m || rec.d;
    return (nm && nm.z) || glyph;
  }

  return { toBpl, toHanzi, nameOf, planCode };
})();

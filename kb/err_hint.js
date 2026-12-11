/* AoC · 引擎报错的中文说法
   引擎的报错是英文，而且用的是它自己的术语（strand、selection、bound function）。
   对正在学着写 BPL 的人，这些话等于没说：明明只是想「改一格」，屏幕上却是一串英文。

   这里只做一件事：把最常见的几种翻成人话，并给出引擎自己认可的写法（都实测过）。
   认不出来的报错一律返回空串——不猜、不硬编，界面上就照原样显示引擎的话。 */
window.AOC_ERRHINT = (() => {
  'use strict';

  /* 报错的那一行代码：取含 `←` 的第一句；没有 `←` 就取第一句。 */
  const lineOf = code => {
    const parts = String(code || '').split(/◇|\n/).map(s => s.trim()).filter(Boolean);
    return parts.find(p => p.indexOf('←') >= 0) || parts[0] || '';
  };

  /* `x[1]←4`：名字后面直接跟方括号。引擎把它读成「x 和一串下标并排」。 */
  const bracketLeft = left => left.match(/^([^\s.[\](){}]+)\[([^\]]*)\]$/);

  /* 「一串并排的名字」：用 隔（⁝）拼起来的、纯名字、没有下标的。 */
  const strandNames = left => {
    const names = String(left).split(/隔|⁝/).map(s => s.trim()).filter(Boolean);
    if (names.length < 2) return null;
    if (!names.every(n => /^[^\s.[\](){}]+$/.test(n))) return null;
    return names;
  };

  function strandHint(code) {
    const left = (String(lineOf(code).split('←')[0] || '')).trim();
    const m = bracketLeft(left);
    if (m) {
      return '引擎把 ← 左边当成「一串并排的东西」，串不是能改的格子。想把 ' + m[1] + ' 里的某一格换成新值，'
        + '要写 ' + m[1] + '.[' + m[2] + ']←…（名字和方括号中间那个点不能省），或者写成 (' + m[2] + '⌷' + m[1] + ')←…。';
    }
    const names = strandNames(left);
    if (names) {
      return '引擎把 ← 左边（' + names.join(' 与 ') + '）整串读成了「并排的几样东西」，串不是能改的格子。'
        + '最可能的原因：其中一个是函数名（比如 f）而这会儿会话里还没有它，这一串就只是串——先把定义它的那一格跑一遍（⌘↵），再点逐步执行。'
        + '真要按这串来：一次给几个名字各配一个值写 [' + names.join(' ') + ']←…（右边按顺序给同样多个值）；'
        + '改某一格写 名字.[下标]←…；只想要「拿它们算一下」就别写 ←，直接写算式。';
    }
    return '引擎把 ← 左边当成了一串并排的东西（它的措辞是 strand），串不是能改的格子。'
      + '改某一格写 名字.[下标]←…；一次给几个名字赋值写 [a b]←…。';
  }

  const MAP = [
    [/strand can't be assigned/i, (code) => strandHint(code)],
    [/undefined name[:：]\s*([^\s\n]+)/i, (code, m) => '名字 ' + m[1] + ' 在这一格里还没有定义：要么拼错了，'
      + '要么定义它的那一格还没跑过——先整格跑一次（⌘↵），再点逐步执行。'],
    [/a bound function takes one argument/i, () => '这个函数只吃一个参数（它是「绑住了一半」的那种，比如 1+），'
      + '这一句却给了它一串。一个参数就只能配一样东西。'],
  ];

  return function errHint(err, code) {
    const text = String(err || '');
    for (const [re, fn] of MAP) {
      const m = text.match(re);
      if (m) return fn(String(code || ''), m);
    }
    return '';
  };
})();

/* ── 骨架图（流程图的最小样张） v0.1.211 ──
   树只管「这一串纯计算怎么套」，门、顺序、回头这些它画不出来。
   所以另起一张图，专画那几件事，盒子是小圆角方块、箭头是竖着一条，
   一点都不玄：看得懂「先干什么、什么情况下走哪边、哪一处要回头」。

   料从 AOC_TREE.probe() 里拿（它已经把那几件事摸清了）：
     flow.test   门那句话（没有门就是空）
     flow.yes    门成立时那一支的源码，转圈那一处已经写成 ↻
     flow.no     门不成立时那一支的源码，同上
     flow.rounds 有几处要回头
     flow.act    整段体（没有门的时候用它当「这一圈要干的事」）

   还有一条底线：这张图不自己解析源码，只摆 probe 已经认出来的事实。
   认不出来就不画，绝不去凑一张看着像流程图的图。 */
window.AOC_FLOW = (() => {
  const VER = '0.1.211';
  const MAX = 72;          // 一个盒子里最多放这么多个字，再长就截断

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  const cut = s => {
    const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return t.length > MAX ? t.slice(0, MAX - 1) + '…' : t;
  };

  /* 一张最小的骨架图：入口 → 门 → 两支 → （回头）→ 出口。
     只有「有门」或「要回头」才有得画；两样都没有就是一条直流水线，树已经说完了。 */
  function of(pr) {
    const f = pr && pr.flow;
    if (!f) return null;
    const gate = String(f.test || '').trim();
    const rounds = Number(f.rounds || 0);
    if (!gate && !rounds) return null;

    const wrap = el('div', 'flowWrap');
    /* 第一行：喂了什么进去。不喂参数就写清楚「不吃参数」。 */
    wrap.append(el('div', 'flowBox flowEntry',
      pr.sample ? '入口：' + pr.sample : '入口：它不吃参数'));

    const up = el('div', 'flowArrow', '↓');
    wrap.append(up);

    if (gate) {
      const row = el('div', 'flowRow');
      row.append(el('div', 'flowBox flowGate', '门：' + cut(gate)));
      const yes = el('div', 'flowBox flowYes');
      yes.append(el('span', 'flowTag', '真'), el('span', null, cut(f.yes)));
      row.append(el('div', 'flowArrow flowArrowSide', '──▶'), yes);
      /* 门成立那一支不再往下走：有回头时它就是出口，没回头时两支最后都到出口。 */
      if (rounds) row.append(el('span', 'flowExitTag', '走完就结束'));
      wrap.append(row);
      wrap.append(el('div', 'flowArrow', '↓ 假'));
    }

    if (rounds) {
      /* 有回头：这一支就是「这一圈的活」，回头那条箭头画在下面。 */
      wrap.append(el('div', 'flowBox flowNo',
        (gate ? '假这一支：' : '这一圈的活：') + cut(gate ? f.no : f.act)));
      wrap.append(el('div', 'flowBack',
        rounds > 1
          ? `↻ ${rounds} 处要回头，都回到门那儿再判一次`
          : '↻ 回到门那儿，再判一次'));
      if (!gate) wrap.append(el('div', 'flowNote', '没有门：这条路停不下来，图上没有出口。'));
    } else {
      /* 没有回头：两支各自往下，都到出口。 */
      wrap.append(el('div', 'flowBox flowNo', '假这一支：' + cut(f.no)));
      wrap.append(el('div', 'flowArrow', '↓'));
      wrap.append(el('div', 'flowBox flowExit', '出口：两支走完都到这里'));
    }
    return wrap;
  }

  return { VER, of };
})();

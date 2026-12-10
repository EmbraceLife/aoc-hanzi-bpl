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
  const VER = '0.1.212';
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
    wrap.dataset.rounds = String(rounds);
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
    scheduleDraw(wrap);
    return wrap;
  }

  /* ── 回边：从「假这一支」左边出去，沿左边的空槽往上，箭头指回门的左边 ──
     盒子是 HTML 排的（文字好换行），线就得自己量：量出三块的位置，
     再用一条 SVG 把「出去、往上、进门」画成折线。量不到就什么都不画，
     原位留着那句 ↻ 的话——宁可少一条线，不许画一条位置错的线。 */
  function drawBacks(wrap) {
    const gate = wrap.querySelector('.flowGate');
    const no = wrap.querySelector('.flowNo');
    if (!gate || !no) return;
    const wb = wrap.getBoundingClientRect(), gb = gate.getBoundingClientRect(), nb = no.getBoundingClientRect();
    if (!wb.width || !nb.height) return;
    const rounds = Math.max(1, Number(wrap.dataset.rounds || 1));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'flowSvg');
    svg.setAttribute('width', wb.width);
    svg.setAttribute('height', wb.height);
    svg.setAttribute('viewBox', '0 0 ' + wb.width + ' ' + wb.height);
    const x0 = nb.left - wb.left;          // 假这一支的左边
    const xg = gb.left - wb.left;          // 门的左边
    const yNo = nb.top - wb.top + nb.height / 2;
    const yGate = gb.top - wb.top + gb.height / 2;
    /* 几处回头就画几条，一条比一条靠里，看得见是几条。 */
    for (let i = 0; i < rounds; i++) {
      const rail = 8 + i * 9;
      const dy = (i - (rounds - 1) / 2) * 6;
      const r = 5;                       // 拐弯抹个圆角，不像散落的碎线
      const y1 = yNo + dy, y2 = yGate;
      const dir = y1 > y2 ? -1 : 1;      // 往上还是往下（一般都往上）
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d',
        `M ${x0} ${y1} H ${rail + r} Q ${rail} ${y1} ${rail} ${y1 + dir * r}`
        + ` V ${y2 - dir * r} Q ${rail} ${y2} ${rail + r} ${y2} H ${xg - 1}`);
      path.setAttribute('class', 'flowRail');
      path.setAttribute('marker-end', 'url(#flowHead)');
      /* 箭头往右指进门的左边 */
      svg.append(path);
    }
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    defs.innerHTML = '<marker id="flowHead" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">'
      + '<path d="M0,0 L7,3.5 L0,7 z" fill="#4a6e96"/></marker>';
    svg.append(defs);
    const old = wrap.querySelector('.flowSvg');
    if (old) old.remove();
    wrap.append(svg);
  }

  /* 挂上去以后再量、再画；窗口一变就重画（不然线会落在旧位置）。 */
  function scheduleDraw(wrap) {
    const run = () => { try { drawBacks(wrap); } catch (e) {} };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else run();
    if (typeof ResizeObserver === 'function') {
      let last = 0;
      const ro = new ResizeObserver(() => {
        const w = wrap.getBoundingClientRect().width;
        if (Math.abs(w - last) < 2) return;
        last = w; run();
      });
      ro.observe(wrap);
    }
  }

  return { VER, of };
})();

/* ── 骨架图（流程图的最小样张） v0.1.221 ──
   树只管「这一串纯计算怎么套」，门、顺序、回头这些它画不出来。
   所以另起一张图，专画那几件事：盒子一行一句话，回边是真画出来的折线。

   料从 AOC_TREE.flowOf() / probe().flow 里拿（光看源码就能算，不用引擎）：
     flow.test    门那句话；没有门就是空
     flow.yes     门成立那一支：要么 { text }，要么又是一道门
     flow.no      门不成立那一支：同上
     flow.rounds  有几处要回头
     flow.act     整段体（没有门的时候用它当「这一圈要干的事」）

   两条底线：
   · 只摆已经认出来的事，不自己解析源码；认不出来就不画；
   · 盒子的位置量得到才画线，量不到就不画，绝不画一条位置错的线。 */
window.AOC_FLOW = (() => {
  const VER = '0.1.220';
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

  /* 一支是「又一道门」还是「一句话」。 */
  const isGate = a => !!(a && typeof a === 'object' && String(a.test || '').trim());
  const armText = a => (a && typeof a === 'object' ? String(a.text || '') : String(a == null ? '' : a));

  /* 一道门画一行：门、箭头、真那一支；再一行「↓ 假」和假那一支。
     真/假某一支本身又是一道门，就缩进一块，接着画那道门。 */
  function drawGate(parent, gate, depth, rounds) {
    const row = el('div', 'flowRow');
    row.append(el('div', 'flowBox flowGate', '门：' + cut(gate.test)));
    if (isGate(gate.yes)) {
      /* 真那一支是又一道门：这一行只放门，下一块用箭头带着标题接上。 */
      parent.append(row);
      const sub = el('div', 'flowSub');
      sub.append(el('div', 'flowSubTag', '──▶ 真这一支里还有一道门'));
      drawGate(sub, gate.yes, depth + 1, 0);
      parent.append(sub);
    } else {
      const yes = el('div', 'flowBox flowYes');
      yes.append(el('span', 'flowTag', '真'), el('span', null, cut(armText(gate.yes))));
      row.append(el('div', 'flowArrow flowArrowSide', '──▶'), yes);
      /* 门成立那一支不再往下：有回头时它就是出口；没回头时两支最后都到出口。 */
      if (!depth && rounds) row.append(el('span', 'flowExitTag', '走完就结束'));
      parent.append(row);
    }
    parent.append(el('div', 'flowArrow', '↓ 假'));
    if (isGate(gate.no)) {
      const sub = el('div', 'flowSub');
      sub.append(el('div', 'flowSubTag', '假这一支里还有一道门'));
      drawGate(sub, gate.no, depth + 1, 0);
      parent.append(sub);
    } else {
      parent.append(el('div', 'flowBox flowNo', '假这一支：' + cut(armText(gate.no))));
    }
  }

  /* 一张骨架：入口 →（门）→ 这一圈的活 → 回头 → 出口。
     没有门也没有回头，就是不画：那是一条直流水线，树已经说完了。 */
  /* 一句一个节点：入口 → ① → ② → … → 出口。
     某一句自己带门、带回头，就缩进一块画在那句底下。 */
  function drawSeq(wrap, seq) {
    wrap.dataset.seq = '1';
    seq.forEach((st, i) => {
      wrap.append(el('div', 'flowArrow', '↓'));
      const box = el('div', 'flowBox flowStep');
      box.dataset.rounds = String(Number(st.rounds || 0));
      box.dataset.tail = String(Number(st.tail || 0));
      box.append(el('span', 'flowTag', String(i + 1)));
      const lead = st.lhs ? st.lhs + ' ← ' : '';
      box.append(el('span', null, cut(lead + String(st.text || ''))));
      /* 这个值是从上面哪一句来的：盒子尾巴上挂一个小牌，省得人顺着名字往上翻。 */
      if (Array.isArray(st.from) && st.from.length) {
        const NUM = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨'];
        box.append(el('span', 'flowFrom', '取自 ' + st.from.map(i2 => NUM[i2] || (i2 + 1)).join('、')));
      }
      wrap.append(box);
      if (isGate(st.gate)) {
        const sub = el('div', 'flowSub');
        sub.append(el('div', 'flowSubTag', '这一句里有一道门'));
        drawGate(sub, st.gate, 0, Number(st.rounds || 0));
        wrap.append(sub);
      } else if (Number(st.rounds || 0)) {
        wrap.append(el('div', 'flowBack',
          '↻ 这一句要回头再来一遍' + (Number(st.rounds) > 1 ? '（' + st.rounds + ' 处）' : '')));
      }
      /* 递归这种回头不是「回到这一句」，是「回到开头从头再走一遍」，
         所以线要连到第 ① 句，话也得这么说。 */
      if (i > 0 && Number(st.tail || 0)) {
        wrap.append(el('div', 'flowBack',
          '↻ 这一句要回到第 ① 句，从头再走一遍'
          + (Number(st.tail) > 1 ? '（' + st.tail + ' 处）' : '')));
      }
    });
    wrap.append(el('div', 'flowArrow', '↓'));
    wrap.append(el('div', 'flowBox flowExit', '出口：最后一句算出来的就是结果'));
  }

  function of(pr) {
    const f = pr && pr.flow;
    if (!f) return null;
    /* 多语句：一句一个节点，串起来（顺序本身就是骨架要说的事之一）。 */
    if (Array.isArray(f.seq)) {
      const wrap = el('div', 'flowWrap');
      wrap.append(el('div', 'flowBox flowEntry',
        pr.sample === '' ? '入口：它不吃参数'
          : (pr.sample ? '入口：' + pr.sample : '入口')));
      drawSeq(wrap, f.seq);
      scheduleDraw(wrap);
      return wrap;
    }
    const gate = String(f.test || '').trim();
    const rounds = Number(f.rounds || 0);
    if (!gate && !rounds) return null;

    const wrap = el('div', 'flowWrap');
    wrap.dataset.rounds = String(rounds);
    /* 「循」这类是在算子上转的：丙、丁 是外面递进来的操作数，不是它自己的参数，
       入口就照实说一句，别装作它吃一个参数。 */
    const ops = /[丙丁⍶⍹]/.test(String(f.act || ''));
    wrap.append(el('div', 'flowBox flowEntry',
      pr.sample === '' ? '入口：它不吃参数'
        : (pr.sample ? '入口：' + pr.sample
          : (ops ? '入口：算子在转，丙丁由外面给' : '入口'))));
    wrap.append(el('div', 'flowArrow', '↓'));

    if (gate) {
      drawGate(wrap, f, 0, rounds);
    } else {
      /* 没有门：这一圈要干的事，画成一个盒子，下面挂回头。 */
      wrap.append(el('div', 'flowBox flowNo', '这一圈的活：' + cut(f.act)));
    }

    if (rounds) {
      wrap.append(el('div', 'flowBack',
        rounds > 1
          ? `↻ ${rounds} 处要回头，都回到门那儿再判一次`
          : '↻ 回到门那儿，再判一次'));
      if (!gate) wrap.append(el('div', 'flowNote', '没有门：这条路停不下来，图上没有出口。'));
    } else {
      wrap.append(el('div', 'flowArrow', '↓'));
      wrap.append(el('div', 'flowBox flowExit', '出口：两支走完都到这里'));
    }
    scheduleDraw(wrap);
    return wrap;
  }

  /* ── 回边 ──
     盒子是 HTML 排的（文字好换行），线就得自己量：量出盒子的位置，
     再用一条 SVG 把「出去、往上、回来」画成圆角折线。
     一张骨架只挂一个 svg，所有线都往同一张里放——后画的一条不会把先画的删掉。
     量不到就什么都不画，原位留着那句 ↻ 的话：宁可少一条线，不许画一条位置错的线。 */
  const NS = 'http://www.w3.org/2000/svg';

  function newSvg(wrap) {
    const wb = wrap.getBoundingClientRect();
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'flowSvg');
    svg.setAttribute('width', wb.width);
    svg.setAttribute('height', wb.height);
    svg.setAttribute('viewBox', '0 0 ' + wb.width + ' ' + wb.height);
    return { svg, wb };
  }

  function addPath(svg, d) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', 'flowRail');
    path.setAttribute('marker-end', 'url(#flowHead)');
    svg.append(path);
  }

  function finishSvg(wrap, svg) {
    const defs = document.createElementNS(NS, 'defs');
    defs.innerHTML = '<marker id="flowHead" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">'
      + '<path d="M0,0 L7,3.5 L0,7 z" fill="#4a6e96"/></marker>';
    svg.append(defs);
    const old = wrap.querySelector('.flowSvg');
    if (old) old.remove();
    wrap.append(svg);
  }

  /* 自环：从盒子下方出去、贴着左边往上、箭头指回盒子自己的上方。 */
  function selfLoopInto(svg, wb, box, rounds, base) {
    const nb = box.getBoundingClientRect();
    if (!wb.width || !nb.height) return;
    const x0 = nb.left - wb.left;
    const y1 = nb.top - wb.top + nb.height - 6;
    const y2 = nb.top - wb.top + 6;
    if (y1 - y2 < 10) return;
    /* 盒子只有一行高，圆角就按这点高度算，别让两个拐角挤成一团。 */
    const r = Math.max(3, Math.min(9, (y1 - y2) / 2 - 1));
    for (let i = 0; i < rounds; i++) {
      const rail = 8 + (Number(base || 0) + i) * 9;
      const dx = x0 - (rail + r);
      if (dx < 4) continue;         // 左边没有空槽就不画，别让线压住字
      addPath(svg,
        `M ${x0} ${y1} H ${rail + r} Q ${rail} ${y1} ${rail} ${y1 - r}`
        + ` V ${y2 + r} Q ${rail} ${y2} ${rail + r} ${y2} H ${x0 - 1}`);
    }
  }

  /* 跨句回边：从这一句的左边出去、贴着左边空槽往上，箭头指到前面某一句的左边。
     递归就是这种：第 ② 句里喊自己，等于回到第 ① 句从头再走一遍。 */
  function crossLoopInto(svg, wb, from, to, k) {
    const fb = from.getBoundingClientRect(), tb = to.getBoundingClientRect();
    if (!wb.width || !fb.height || !tb.height) return;
    const x0 = fb.left - wb.left;
    const xt = tb.left - wb.left;
    const y0 = fb.top - wb.top + fb.height / 2;
    const yt = tb.top - wb.top + tb.height / 2;
    const rail = 8 + (Number(k || 0)) * 9;
    const r = 5;
    const dir = y0 > yt ? -1 : 1;
    addPath(svg,
      `M ${x0} ${y0} H ${rail + r} Q ${rail} ${y0} ${rail} ${y0 + dir * r}`
      + ` V ${yt - dir * r} Q ${rail} ${yt} ${rail + r} ${yt} H ${xt - 1}`);
  }

  /* 门那一档：从「假这一支」左边出去、贴着左边空槽往上、箭头指回门的左边。 */
  function gateLoopInto(svg, wb, gate, no, rounds) {
    const gb = gate.getBoundingClientRect(), nb = no.getBoundingClientRect();
    if (!wb.width || !nb.height) return;
    const x0 = nb.left - wb.left;
    const xg = gb.left - wb.left;
    const yNo = nb.top - wb.top + nb.height / 2;
    const yGate = gb.top - wb.top + gb.height / 2;
    for (let i = 0; i < rounds; i++) {
      const rail = 8 + i * 9;
      const dy = (i - (rounds - 1) / 2) * 6;
      const r = 5;
      const y1 = yNo + dy, y2 = yGate;
      const dir = y1 > y2 ? -1 : 1;
      addPath(svg,
        `M ${x0} ${y1} H ${rail + r} Q ${rail} ${y1} ${rail} ${y1 + dir * r}`
        + ` V ${y2 - dir * r} Q ${rail} ${y2} ${rail + r} ${y2} H ${xg - 1}`);
    }
  }

  function drawBacks(wrap) {
    /* 多语句：每一句自己一个盒子，哪句要回头就在那句上绕一条自环。 */
    if (wrap.dataset.seq) {
      const steps = Array.prototype.slice.call(wrap.querySelectorAll('.flowStep'));
      const want = steps.reduce((a, b) => a + Number(b.dataset.rounds || 0) + Number(b.dataset.tail || 0), 0);
      if (!want) return;
      const made = newSvg(wrap);
      /* k 是左边空槽的序号：一条线一个槽，自环和跨句回边排着队用，谁也不压住谁。 */
      let k = 0;
      steps.forEach((b, i) => {
        const lp = Number(b.dataset.rounds || 0);
        const tl = Number(b.dataset.tail || 0);
        if (lp) { selfLoopInto(made.svg, made.wb, b, lp, k); k += lp; }
        if (!tl) return;
        /* 第 ① 句喊自己，那还是这一句上绕自环；往后的句子喊自己，就是回到第 ① 句。 */
        if (i === 0) { selfLoopInto(made.svg, made.wb, b, tl, k); k += tl; return; }
        for (let j = 0; j < tl; j++) { crossLoopInto(made.svg, made.wb, b, steps[0], k); k++; }
      });
      finishSvg(wrap, made.svg);
      return;
    }
    const rounds = Number(wrap.dataset.rounds || 0);
    const gate = wrap.querySelector('.flowGate');
    const no = wrap.querySelector('.flowNo');
    if (!no || !rounds) return;
    const made = newSvg(wrap);
    if (!gate) selfLoopInto(made.svg, made.wb, no, rounds);
    else gateLoopInto(made.svg, made.wb, gate, no, rounds);
    finishSvg(wrap, made.svg);
  }

  /* ── 点进去 ──
     盒子里提到的名字，如果这一页里真定义过，就在盒子尾巴上挂一个小入口：
     点一下，盒子下面摊开它自己那张骨架。
     只摊骨架（光看源码就能算），不叫引擎，点一下就出；认不出的名字一个入口都不给。 */
  function wire(wrap, opts) {
    const o = opts || {};
    const defs = o.defs || {};
    const self = String(o.self || '');
    const depth = Number(o.depth || 0);
    const stack = Array.isArray(o.stack) ? o.stack.slice() : [];
    if (!wrap || depth > 2) return;
    const T = window.AOC_TREE;
    const boxes = Array.prototype.slice.call(wrap.querySelectorAll('.flowBox'))
      .filter(b => !b.dataset.open && !/flowEntry|flowExit/.test(b.className));
    boxes.forEach(box => {
      const text = String(box.textContent || '');
      /* 名字得是「独立一个词」：前后挨着别的汉字，就说明它是长词里的一截，不算。
         比如「均值」出现在「均值偏差」里，不该冒出「▸ 均值」。 */
      const hit = (s, nm) => {
        let i = s.indexOf(nm);
        while (i >= 0) {
          const before = s[i - 1] || '', after = s[i + nm.length] || '';
          if (!/[\u4e00-\u9fa5]/.test(before) && !/[\u4e00-\u9fa5]/.test(after)) return true;
          i = s.indexOf(nm, i + 1);
        }
        return false;
      };
      /* 一个字的名字不给入口：太容易把「加」「和」这种算子当成函数名。 */
      const names = Object.keys(defs).filter(nm => nm && nm.length > 1 && nm !== self
        && !stack.includes(nm) && hit(text, nm));
      if (!names.length) return;
      const nm = names[0];
      box.dataset.open = nm;
      const chip = el('span', 'flowOpen', '▸ ' + nm);
      chip.title = '点一下，看 ' + nm + ' 自己那张骨架';
      box.append(chip);
      const pane = el('div', 'flowOpenBox');
      /* 摊开的那块要挂在这一句的末尾：先让这句自己的门、自己那句 ↻ 说完，
         再摊开小助手，别把「这一句要回头」挤到展开块后面去。 */
      let anchor = box;
      while (anchor.nextSibling && !(anchor.nextSibling.classList
        && anchor.nextSibling.classList.contains('flowArrow'))) anchor = anchor.nextSibling;
      anchor.parentNode.insertBefore(pane, anchor.nextSibling);
      chip.addEventListener('click', ev => {
        ev.preventDefault();
        if (pane.dataset.built) { pane.classList.toggle('on'); return; }
        pane.dataset.built = '1';
        pane.classList.add('on');
        pane.append(el('div', 'flowOpenHead', '▸ ' + nm + ' 自己怎么走'));
        let f = null;
        try { f = T && T.flowOf ? T.flowOf(defs[nm]) : null; } catch (e) { f = null; }
        let sub = null;
        try { sub = f ? of({ flow: f, sample: null }) : null; } catch (e) { sub = null; }
        if (sub) {
          pane.append(sub);
          try { wire(sub, { defs, self: nm, depth: depth + 1, stack: stack.concat([nm]) }); } catch (e) {}
        } else {
          pane.append(el('div', 'flowOpenNote',
            nm + ' 这一段没有门、也没有回头，是一串直流水线——树已经说完了，这里就不另画一张。'));
        }
      });
    });
  }

  /* 挂上去以后再量、再画；宽度一变就重画（不然线会落在旧位置）。 */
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

  return { VER, of, wire };
})();

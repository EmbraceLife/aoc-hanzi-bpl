  /* ── 汉字 BPL 键盘：顶栏「键盘」三态（关 / 汉字 / 英文符号），点亮后点输入框就弹出来 ──
     抄自自家 array_forge 的 hanzi_search.js：打拼音、字形英文名、David 的英文含义都能找字；
     BPL Series 这边再往前一步：候选详情从 kb/hanzi_index.json 读（单目/双目、用在、官方文档全都在），
     最右还有一颗默认点亮的 JEV 开关，能用一句人话找字。JSON 没读到时用本页 HZBOOK + 生成的 HZDET 兜底。 */
  const dv_KB_KEY = 'series:kb';          // '0' 关 | 'hz' 汉字 | 'sym' 英文符号
  const dv_KB_MAX = 11;
  const dv_KB_NL_KEY = 'series:kb-nl';    // '0' 关 | 没存过 = 开
  const dv_KB_KEY_STORE = 'openrouter-key';   // 和 David ReForge 共用同一把本机 key
  const dv_KB_MODEL = 'typesafe/jev-1.14';
  const dv_KB_DECISIONS = 'https://openrouter.ai/api/alpha/decisions';
  const dv_KB_NL_MAX = 6;
  const dv_KB_CRIT_CHARS = 250;

  const dv_kbArr = v => Array.isArray(v) ? v : (v == null || v === '' ? [] : [v]);
  const dv_kbUniq = a => { const o = [], s = new Set(); for (const v of a) { const x = String(v == null ? '' : v).trim(); if (x && !s.has(x)) { s.add(x); o.push(x); } } return o; };

  function dv_kbNorm(t) {
    return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  const dv_kbEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 先按 HZBOOK 搭一份能立刻用的索引；hanzi_index.json 一到就换成完整版（带同义词、详情、文档）。
  let dv_kbDet = (typeof HZDET !== 'undefined' && HZDET) || {};
  let dv_kbIdx = (() => {
    const out = [], seen = new Set();
    for (const sym of Object.keys(HZBOOK)) {
      const hb = HZBOOK[sym];
      for (const role of ['m', 'd']) {
        const c = hb[role];
        if (!c || !c.z) continue;
        const k = c.z + '·' + sym;
        if (seen.has(k)) continue;
        seen.add(k);
        const syn = (typeof HZSYN !== 'undefined' && HZSYN[c.z]) || {};
        out.push({ hz: c.z, sym, py: c.p || '', py0: dv_kbNorm(c.p), pyn: c.p || '',
          en: dv_kbUniq([c.n, syn.en]).join(' / '), en0: dv_kbUniq([dv_kbNorm(c.n), dv_kbNorm(syn.en)]),
          gl: syn.gl && syn.gl.length ? syn.gl : (c.g ? [c.g] : []),
          mean: syn.mean && syn.mean.length ? syn.mean : (c.e ? [c.e] : []),
          mean0: (syn.mean && syn.mean.length ? syn.mean : (c.e ? [c.e] : [])).map(dv_kbNorm), role });
      }
    }
    return out;
  })();
  let dv_kbJsonReady = false;

  function dv_kbIndexFromJson(items) {
    return items.map(it => ({
      hz: it.hz, sym: it.sym, py: it.py || '', py0: it.py0 || dv_kbNorm(it.py),
      en: it.en || '', en0: dv_kbUniq([it.en0, dv_kbNorm(it.en)]),
      mean: dv_kbArr(it.mean), mean0: dv_kbArr(it.mean0).length ? dv_kbArr(it.mean0) : dv_kbArr(it.mean).map(dv_kbNorm),
      gl: dv_kbArr(it.gl), kind: it.kind || '', role: it.dyad ? 'd' : 'm'
    }));
  }

  const dv_kbJsonHref = (() => {
    try { return new URL('hanzi_index.json', document.currentScript.src).href; }
    catch (e) { return 'hanzi_index.json'; }
  })();
  fetch(dv_kbJsonHref, { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))
    .then(data => {
      const items = Array.isArray(data) ? data : (data && data.items);
      if (!Array.isArray(items) || !items.length) return;
      dv_kbIdx = dv_kbIndexFromJson(items);
      dv_kbDet = Object.fromEntries(items.map(it => [it.hz, it]));
      dv_kbJsonReady = true;
      if (dv_kbPanel && !dv_kbPanel.hidden) dv_kbRender();
    }).catch(() => { /* 本地 file:// 或断网：继续用 HZBOOK + HZDET 兜底 */ });

  function dv_kbSearch(q) {
    const ql = String(q || '').trim().toLowerCase(), qn = dv_kbNorm(ql);
    if (!ql) return [];
    const out = [];
    for (const it of dv_kbIdx) {
      let sc = 0;
      if (it.hz === ql) sc = 1010;
      else if (it.hz.indexOf(ql) === 0) sc = 420;
      if (it.sym === ql) sc = Math.max(sc, 1000);
      if (qn && it.py0) {
        if (it.py0 === qn) sc = Math.max(sc, 950);
        else if (it.py0.startsWith(qn)) sc = Math.max(sc, 810 - (it.py0.length - qn.length) * 6);
        else if (it.py0.indexOf(qn) >= 0) sc = Math.max(sc, 530 - it.py0.indexOf(qn) * 6);
      }
      if (qn) {
        for (const v of dv_kbUniq([it.en0].concat(dv_kbArr(it.en)))) {
          const nm = dv_kbNorm(v);
          if (!nm) continue;
          if (nm === qn) sc = Math.max(sc, 900);
          else if (nm.startsWith(qn)) sc = Math.max(sc, 770 - (nm.length - qn.length) * 4);
          else if (nm.indexOf(qn) >= 0) sc = Math.max(sc, 480 - nm.indexOf(qn) * 5);
        }
        for (const v of dv_kbUniq(dv_kbArr(it.mean0).concat(dv_kbArr(it.mean)))) {
          const mn = dv_kbNorm(v);
          if (!mn) continue;
          if (mn === qn) sc = Math.max(sc, 880);
          else if (qn.length > 1 && mn.startsWith(qn)) sc = Math.max(sc, 740 - (mn.length - qn.length) * 4);
          else if (qn.length > 2 && mn.indexOf(qn) >= 0) sc = Math.max(sc, 470 - mn.indexOf(qn) * 5);
        }
      }
      if (!sc && dv_kbArr(it.gl).some(g => String(g).toLowerCase().indexOf(ql) >= 0)) sc = 210;
      if (sc) out.push({ sc, it });
    }
    out.sort((a, b) => b.sc - a.sc || a.it.py0.length - b.it.py0.length || a.it.hz.localeCompare(b.it.hz, 'zh'));
    return out.slice(0, dv_KB_MAX).map(x => x.it);
  }

  let dv_kbNL = (() => { try { return localStorage.getItem(dv_KB_NL_KEY) !== '0'; } catch (e) { return true; } })();
  let dv_kbNLHits = [], dv_kbNLQ = '', dv_kbNLReq = '', dv_kbNLState = '', dv_kbNLError = '';
  let dv_kbNLInfo = '', dv_kbJevCalls = 0, dv_kbJevCost = 0;
  let dv_kbNLInputQ = '';   // 键盘上方那条「一句话」输入框里的内容
  let dv_kbNLSeq = 0, dv_kbNLTimer = 0;
  const dv_kbCleanKey = v => String(v == null ? '' : v).trim()
    .replace(/^Bearer\s+/i, '').replace(/^["']|["']$/g, '').trim();
  const dv_kbGetKey = () => { try { return dv_kbCleanKey(localStorage.getItem(dv_KB_KEY_STORE) || ''); } catch (e) { return ''; } };
  const dv_kbSetKey = v => { try { localStorage.setItem(dv_KB_KEY_STORE, dv_kbCleanKey(v)); } catch (e) {} };
  const dv_kbDropKey = () => { try { localStorage.removeItem(dv_KB_KEY_STORE); } catch (e) {} };
  const dv_kbNatural = q => /[\u3400-\u9fff]/.test(q) || /\s/.test(String(q).trim()) || String(q).trim().length > 14;
  const dv_kbCurQ = () => String(dv_kbNLInputQ || dv_kbBuf || '').trim();
  const dv_kbMoney = n => { const v = Number(n); return '$' + (Number.isFinite(v) ? v : 0).toFixed(6); };
  const dv_kbJevName = () => 'JEV ' + String(dv_KB_MODEL).replace('typesafe/', '').replace(/^jev-/, '');
  function dv_kbJevInfo(calls, cost) {
    const c = Number(cost); const spent = Number.isFinite(c) ? c : 0;
    dv_kbJevCalls += calls; dv_kbJevCost += spent;
    return dv_kbJevName() + ' · ' + calls + ' 次 API · ' + dv_kbMoney(spent);
  }

  function dv_kbPostJev(key, payload) {
    const post = url => fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(r => {
      if (!r.ok) return r.text().then(t => { const err = new Error((t && t.slice(0, 240)) || ('HTTP ' + r.status)); err.status = r.status; throw err; });
      return r.json();
    });
    return post(dv_KB_DECISIONS);
  }

  function dv_kbNLText(it) {
    const d = dv_kbDet[it.hz] || {};
    const means = dv_kbUniq(dv_kbArr(it.mean).concat(dv_kbArr(d.mean)));
    return [
      it.hz + ' ' + it.sym,
      '拼音 ' + (it.py || ''),
      '英文名 ' + (it.en || d.en || ''),
      means.length ? '英文含义 ' + means.join(' / ') : '',
      d.kind ? '类别 ' + d.kind : '',
      d.mono ? '单目 ' + d.mono : '',
      d.dyad ? '双目 ' + d.dyad : '',
      d.use ? '用在 ' + d.use : '',
      d.note ? '附注 ' + d.note : '',
      d.doc ? '文档 ' + d.doc : ''
    ].filter(Boolean).join('；').slice(0, dv_KB_CRIT_CHARS);
  }

  function dv_kbNLKick(q, local) {
    if (!dv_kbNL) return;
    const raw = String(q || '').trim();
    if (!raw || !dv_kbNatural(raw)) return;
    if (dv_kbNLQ === raw || dv_kbNLReq === raw) return;
    if (!dv_kbGetKey()) { dv_kbNLState = 'no-key'; return; }
    // 单字、单词已经本地命中就不再多花一次模型钱；一句话或本地没找到才走 JEV。
    if (!dv_kbNLInputQ && local.length && local.length <= 2 && !/\s/.test(raw) && raw.length <= 6) return;
    clearTimeout(dv_kbNLTimer);
    dv_kbNLState = 'wait';
    dv_kbNLTimer = setTimeout(() => dv_kbRunNL(raw), 340);
  }

  function dv_kbRunNL(q) {
    const key = dv_kbGetKey();
    if (!key) { dv_kbNLState = 'no-key'; dv_kbRender(); return; }
    const seq = ++dv_kbNLSeq;
    dv_kbNLReq = q; dv_kbNLState = 'loading'; dv_kbNLError = ''; dv_kbNLInfo = '';
    dv_kbRender();
    const criteria = {}, idmap = {};
    dv_kbIdx.forEach((it, i) => {
      const cid = 'g' + String(i).padStart(4, '0');
      criteria[cid] = dv_kbNLText(it);
      idmap[cid] = it;
    });
    dv_kbPostJev(key, {
      model: dv_KB_MODEL,
      state: { user_instruction: q },
      questions: { pick: { type: 'choice', instructions: 'Which BPL glyph best matches the natural-language description? Weigh the English meanings, mono/dyad explanations, use and docs.', criteria } }
    }).then(d => {
      if (seq !== dv_kbNLSeq || q !== dv_kbCurQ()) return;
      const probs = (((d.answers || {}).pick || {}).probabilities) || {};
      const hits = Object.keys(probs).map(cid => ({ it: idmap[cid], prob: Number(probs[cid]) || 0 }))
        .filter(x => x.it).sort((a, b) => b.prob - a.prob).slice(0, dv_KB_NL_MAX)
        .map(x => Object.assign({}, x.it, { jev: 1, jevProb: x.prob }));
      dv_kbNLHits = hits; dv_kbNLQ = q; dv_kbNLReq = ''; dv_kbNLState = 'done';
      if (!hits.length) dv_kbNLState = 'empty';
      const u = d.usage || {};
      dv_kbNLInfo = dv_kbJevInfo(1, Number(u.cost || u.total_cost || 0));
      dv_kbRender();
    }).catch(err => {
      if (seq !== dv_kbNLSeq || q !== dv_kbCurQ()) return;
      if (err.status === 401) dv_kbDropKey();
      dv_kbNLHits = []; dv_kbNLReq = ''; dv_kbNLState = 'err'; dv_kbNLQ = q;   // 同一个问题时别自动重试，免得 402/429 变成死循环
      dv_kbNLError = err.status === 402 || err.status === 429
        ? '模型说余额不够或问得太快（HTTP ' + err.status + '）'
        : (err.message || String(err));
      dv_kbRender();
    });
  }

  function dv_kbPaintNL() {
    if (!dv_kbPanel) return;
    const b = dv_kbPanel.querySelector('#kb-nl');
    if (!b) return;
    b.classList.toggle('on', dv_kbNL);
    b.setAttribute('aria-pressed', dv_kbNL ? 'true' : 'false');
    b.title = dv_kbNL ? 'JEV 自然语言搜索：开（点一下只走拼音、英文名、英文含义）' : 'JEV 自然语言搜索：关（点一下打开）';
    const bar = dv_kbPanel.querySelector('#kb-nlbar');
    if (bar) bar.hidden = !dv_kbNL;
  }

  function dv_kbSetNL(on) {
    dv_kbNL = !!on;
    try { localStorage.setItem(dv_KB_NL_KEY, dv_kbNL ? '1' : '0'); } catch (e) {}
    dv_kbNLHits = []; dv_kbNLQ = ''; dv_kbNLReq = ''; dv_kbNLState = ''; dv_kbNLError = '';
    if (!dv_kbNL) { dv_kbNLInputQ = ''; const q = dv_kbPanel && dv_kbPanel.querySelector('#kb-nlq'); if (q) q.value = ''; }
    dv_kbNLSeq++; clearTimeout(dv_kbNLTimer);
    dv_kbPaintNL();
    if (dv_kbPanel && !dv_kbPanel.hidden) dv_kbRender();
  }

  let dv_kbArmed = false;   // 页面刚开时浏览器可能恢复焦点，别一进来就弹键盘
  let dv_kbState = (() => { try { const v = localStorage.getItem(dv_KB_KEY); return v === 'hz' || v === 'sym' ? v : '0'; } catch (e) { return '0'; } })();
  let dv_kbPanel = null, dv_kbTarget = null, dv_kbBuf = '', dv_kbHits = [], dv_kbCur = 0, dv_kbLast = null;
  let dv_kbManual = null, dv_kbDrag = null;   // 手动拖过的位置；拖动中的起点
  let dv_kbCaret = 0;   // 回显框里上次光标停的位置：框不闪了也记得住
  /* 多行的那一格：回显框只装「光标所在的那一行」（0.1.223）。
     整块代码塞进那条框里，框会长到几十行，把键盘一路顶到屏幕外面去。
     dv_kbLine 是这一行在宿主里的 [起, 止]，写回去时只替换这一段，别动上下别的行。 */
  let dv_kbLine = null;
  let dv_kbQuiet = false;   // 自己写回宿主的那一下，别被宿主的 input 事件反过来再刷一遍
  let dv_kbCommit = null;   // 非空 = 这次面板是「改东西」用的：回车整份交出去，不插字

  const dv_KB_ELIGIBLE = el => !!el && el.matches
    && el.matches('textarea')
    && el.id !== 'kb-live' && !el.classList.contains('kb-live') && !el.readOnly && !el.disabled;

  const dv_KB_ROWS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm()'];

  /* 上下标：它们没有汉字读法（汉字键盘底稿里也没有），是修饰符号，引擎照字符认。
     所以单独做两颗展开键，不混进汉字候选。表跟自家中文 Array Forge 一字不差。 */
  const dv_KB_SUP = [
    ['⁰', '上标0'], ['¹', '上标1'], ['²', '上标2'], ['³', '上标3'], ['⁴', '上标4'],
    ['⁵', '上标5'], ['⁶', '上标6'], ['⁷', '上标7'], ['⁸', '上标8'], ['⁹', '上标9'],
    ['⁻', '负号上标'], ['⁻⁰', '上标负0'], ['⁻¹', '上标负1'], ['⁻²', '上标负2'], ['⁻³', '上标负3'],
    ['⁻⁴', '上标负4'], ['⁻⁵', '上标负5'], ['⁻⁶', '上标负6'], ['⁻⁷', '上标负7'], ['⁻⁸', '上标负8'],
    ['⁻⁹', '上标负9'], ['ᵇ', '按位（上标 b）'], ['ᵀ', '转置'], ['ˢ', '函数标量（上标 s）'], ['ᵘ', '单目（上标 u）']
  ];
  const dv_KB_SUB = [
    ['₀', '下标0'], ['₁', '下标1'], ['₂', '下标2'], ['₃', '下标3'], ['₄', '下标4'],
    ['₅', '下标5'], ['₆', '下标6'], ['₇', '下标7'], ['₈', '下标8'], ['₉', '下标9'],
    ['ₓ', '精确整数'], ['ⱼ', '复数分隔'], ['ₑ', '指数分隔'], ['ᵣ', '有理数分隔'],
    ['ₐ', '下标 a'], ['ₕ', '下标 h'], ['ₛ', '下标 s'], ['ₚ', '下标 p'],
    ['₋', '负号下标'], ['₋₀', '下标负0'], ['₋₁', '下标负1'], ['₋₂', '下标负2'], ['₋₃', '下标负3'],
    ['₋₄', '下标负4'], ['₋₅', '下标负5'], ['₋₆', '下标负6'], ['₋₇', '下标负7'], ['₋₈', '下标负8'],
    ['₋₉', '下标负9']
  ];
  let dv_kbSub = null;   // 'sup' | 'sub' | null：候选区正被上下标面板占着

  /* 光标落在第几行：返回这一行在整段文字里的 [起, 止] 和行号。 */
  function dv_kbLineSpan(v, caret) {
    const value = String(v == null ? '' : v);
    const i = Math.max(0, Math.min(Number(caret) || 0, value.length));
    const s = value.lastIndexOf('\n', i - 1) + 1;
    let e = value.indexOf('\n', i);
    if (e < 0) e = value.length;
    let n = 1;
    for (let k = 0; k < s; k++) if (value[k] === '\n') n++;
    return { s, e, n };
  }
  /* 回显框旁边挂一句「第 N 行」，让人知道自己在改整段里的哪儿。 */
  function dv_kbLineInfo() {
    const el = dv_kbPanel && dv_kbPanel.querySelector('#kb-lineinfo');
    if (!el) return;
    if (dv_kbLine) { el.hidden = false; el.textContent = '第 ' + dv_kbLine.n + ' 行'; }
    else { el.hidden = true; el.textContent = ''; }
  }

  function dv_kbBuild() {
    if (dv_kbPanel) return dv_kbPanel;
    dv_kbPanel = document.createElement('section');
    dv_kbPanel.id = 'dvkb';
    dv_kbPanel.hidden = true;
    dv_kbPanel.setAttribute('aria-label', '汉字 BPL 键盘');
    dv_kbPanel.innerHTML = '<div class="kb-head">'
      + '<textarea class="kb-live" id="kb-live" rows="1" wrap="off" spellcheck="false" inputmode="none"'
      + ' autocapitalize="off" autocomplete="off" aria-label="正在写的这一格，点一下能挪光标"></textarea>'
      + '<span class="kb-buf" id="kb-buf" aria-live="polite"></span>'
      + '<span class="kb-lineinfo" id="kb-lineinfo" hidden></span>'
      + '<span class="kb-count" id="kb-count"></span>'
      + '<button type="button" class="kb-drag" id="kb-drag" title="按住拖动键盘；双击归位" aria-label="拖动键盘位置"><span class="kb-grip">⠿</span>拖动</button>'
      + '<button type="button" class="kb-act" data-act="close">收起</button></div>'
      + '<div class="kb-nlbar" id="kb-nlbar"><span class="kb-nlbar-label">JEV</span>'
      + '<input id="kb-nlq" type="search" enterkeyhint="search" autocomplete="off" spellcheck="false"'
      + ' placeholder="说一句人话：把整条数据倒过来…">'
      + '<button type="button" class="kb-act" id="kb-nlgo">问</button></div>'
      + '<div class="kb-keys">' + dv_KB_ROWS.map(r => '<div class="kb-row">'
        + r.split('').map(k => `<button type="button" class="kb-key" data-k="${dv_kbEsc(k)}">${dv_kbEsc(k === '(' ? '（' : k === ')' ? '）' : k)}</button>`).join('')
        + '</div>').join('')
      + '<div class="kb-row act"><button type="button" class="kb-key wide" data-k=" ">空格</button>'
      + '<button type="button" class="kb-key wide" data-act="sup" aria-expanded="false">ⁿ 上标</button>'
      + '<button type="button" class="kb-key wide" data-act="sub" aria-expanded="false">₁ 下标</button>'
      + '<button type="button" class="kb-key wide" data-del="1">删除</button>'
      + '<span class="kb-tipwrap"><span class="kb-tip">字母打拼音，也能打字形英文名或英文含义；回车选第一个</span><span class="kb-jevinfo" id="kb-jevinfo" hidden></span></span>'
      + '<button type="button" class="kb-switch" id="kb-nl" aria-pressed="true" title="JEV 自然语言搜索：开">'
      + '<span class="kb-switch-dot"></span>JEV 自然语言</button></div></div>'
      + '<div class="kb-subs" id="kb-subs" hidden>'
      + '<div class="kb-subs-head"><b class="kb-subs-title"></b>'
      + '<span class="kb-subs-note">点一个就写进正在写的那格；再点同一颗键收起</span></div>'
      + '<div class="kb-subs-grid" role="listbox" aria-label="上标 / 下标符号"></div></div>'
      + '<div class="kb-res" id="kb-res" role="listbox" aria-label="候选"></div>';
    // 整块面板按下都吞掉默认行为（免得点键就把宿主输入框的焦点抢走），
    // 只有上面那条能编辑的回显框要放行，不然点它永远不聚焦。
    dv_kbPanel.addEventListener('mousedown', e => {
      const l = dv_kbLive();
      if (e.target.closest && (e.target.closest('#kb-live') || e.target.closest('#kb-keyinput') || e.target.closest('#kb-nlq') || e.target.closest('#kb-drag'))) return;   // 回显框 / key / 一句话输入框 / 拖动手柄：让它自己处理
      // 点面板别处：先记住光标，再把回显框放开 → 字母改去搜字
      if (l && document.activeElement === l) { dv_kbCaret = l.selectionStart ?? l.value.length; l.blur(); }
      dv_kbMode();
      e.preventDefault();
    });
    const live = dv_kbPanel.querySelector('#kb-live');
    live.addEventListener('input', () => { dv_kbCaret = live.selectionStart ?? live.value.length; dv_kbLiveToTarget(); dv_kbFitLive(); dv_kbMode(); });
    live.addEventListener('keyup', () => { dv_kbCaret = live.selectionStart ?? live.value.length; });
    live.addEventListener('click', () => { dv_kbCaret = live.selectionStart ?? live.value.length; dv_kbMode(); });
    live.addEventListener('select', () => { dv_kbCaret = live.selectionStart ?? live.value.length; });
    live.addEventListener('focus', () => { dv_kbMode(); });
    live.addEventListener('blur', () => { dv_kbCaret = live.selectionStart ?? live.value.length; dv_kbMode(); });
    const nlq = dv_kbPanel.querySelector('#kb-nlq');
    nlq.addEventListener('input', () => {
      dv_kbNLInputQ = nlq.value;
      dv_kbBuf = '';
      dv_kbRender();
    });
    nlq.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const q = nlq.value.trim(); if (q) { dv_kbBuf = ''; dv_kbNLReq = ''; dv_kbRunNL(q); } }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dv_kbClose(); }
    });
    const grip = dv_kbPanel.querySelector('#kb-drag');
    if (grip) {
      grip.addEventListener('pointerdown', dv_kbDragStart);
      grip.addEventListener('dblclick', e => { e.preventDefault(); e.stopPropagation(); dv_kbResetPos(); });
    }
    live.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dv_kbClose(); return; }
      if (e.key === 'Enter') {
        e.preventDefault(); e.stopPropagation();
        if (dv_kbBuf && dv_kbHits.length) { dv_kbInsert(dv_kbHits[dv_kbCur] || dv_kbHits[0]); return; }
        if (dv_kbCommit) dv_kbFireCommit();
      }
    });
    dv_kbPanel.addEventListener('click', dv_kbClick);
    document.body.appendChild(dv_kbPanel);
    dv_kbPaintNL();
    return dv_kbPanel;
  }

  const dv_kbLive = () => dv_kbPanel && dv_kbPanel.querySelector('#kb-live');
  // 现在往哪儿写字：回显框有焦点就写它，否则写宿主输入框
  const dv_kbEditor = () => { const l = dv_kbLive(); return (l && document.activeElement === l) ? l : dv_kbTarget; };

  function dv_kbFitLive() {
    const l = dv_kbLive();
    if (!l) return;
    // 最多给两行高：万一有人往框里塞了换行，也别让它把键盘顶出去（超了自己滚）。
    const n = Math.min(2, Math.max(1, String(l.value || '').split('\n').length));
    const cs = getComputedStyle(l);
    const lh = parseFloat(cs.lineHeight) || 18;
    const py = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
      + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    const h = Math.max(30, Math.ceil(n * lh + py + 1));
    const lines = Math.max(1, String(l.value || '').split('\n').length);
    l.style.height = (lines > n ? h : h) + 'px';
    l.style.overflowY = lines > n ? 'auto' : 'hidden';
  }

  function dv_kbUpdateLive() {
    const l = dv_kbLive();
    if (!l) return;
    if (dv_kbQuiet) return;   // 自己写回去的那一下，别再刷一遍
    const v = dv_kbTarget ? (dv_kbTarget.value || '') : '';
    if (dv_kbTarget && String(v).indexOf('\n') >= 0) {
      /* 多行：只跟「光标所在的那一行」。外面改了别处，这里跟着换行。 */
      const caret = Number.isFinite(dv_kbTarget.selectionStart) ? dv_kbTarget.selectionStart : 0;
      dv_kbLine = dv_kbLineSpan(v, caret);
      const text = v.slice(dv_kbLine.s, dv_kbLine.e);
      if (document.activeElement !== l && l.value !== text) l.value = text;
      l.classList.toggle('empty', !l.value);
      l.setAttribute('title', l.value);
      dv_kbLineInfo();
      dv_kbFitLive();
      return;
    }
    dv_kbLine = null;
    dv_kbLineInfo();
    if (document.activeElement !== l && l.value !== v) l.value = v;
    l.classList.toggle('empty', !l.value);
    l.setAttribute('title', l.value);
    dv_kbFitLive();
  }

  // 回显框自己被人改过 → 写回宿主输入框，光标位置带回去
  function dv_kbLiveToTarget() {
    const l = dv_kbLive();
    if (!l || !dv_kbTarget) return;
    if (dv_kbLine) {
      /* 多行：只替换「光标这一行」那一段，上下别的行一个字都不动。 */
      const whole = String(dv_kbTarget.value || '');
      const next = whole.slice(0, dv_kbLine.s) + l.value + whole.slice(dv_kbLine.e);
      dv_kbLine.e = dv_kbLine.s + l.value.length;
      if (whole === next) { l.classList.toggle('empty', !l.value); return; }
      const s2 = l.selectionStart, e2 = l.selectionEnd;
      dv_kbQuiet = true;
      dv_kbTarget.value = next;
      dv_kbTarget.dispatchEvent(new Event('input', { bubbles: true }));
      dv_kbQuiet = false;
      try { dv_kbTarget.setSelectionRange(dv_kbLine.s + (s2 ?? 0), dv_kbLine.s + (e2 ?? 0)); } catch (err) {}
      try { l.setSelectionRange(s2, e2); } catch (err) {}
      l.classList.toggle('empty', !l.value);
      dv_kbLineInfo();
      dv_kbFitLive();
      return;
    }
    if (dv_kbTarget.value === l.value) { l.classList.toggle('empty', !l.value); return; }
    const s = l.selectionStart, e = l.selectionEnd;
    dv_kbQuiet = true;
    dv_kbTarget.value = l.value;
    dv_kbTarget.dispatchEvent(new Event('input', { bubbles: true }));
    dv_kbQuiet = false;
    try { l.setSelectionRange(s, e); } catch (err) {}
    l.classList.toggle('empty', !l.value);
    dv_kbFitLive();
  }

  function dv_kbMode() {
    if (!dv_kbPanel) return;
    const l = dv_kbLive();
    const editing = !!l && document.activeElement === l;
    dv_kbPanel.classList.toggle('editing', editing);
    const tip = dv_kbPanel.querySelector('.kb-tip');
    if (tip && dv_kbSub) { tip.textContent = '上面这块是' + (dv_kbSub === 'sup' ? '上标' : '下标') + '键：点一颗就写进正在写的那格，可以连着点；再点同一颗键收起。'; return; }
    if (tip && dv_kbLine && !dv_kbCommit) { tip.textContent = '只在改第 ' + dv_kbLine.n + ' 行；想改别的行，点那一行。'; return; }
    if (tip) tip.textContent = dv_kbCommit
      ? '正在改这个键：上面那条随便改（打拼音找字、点键上的数字和括号都行），回车就写回这个键，Esc 不改。'
      : '打拼音、字形英文名或英文含义，回车插到光标那儿；点上面那条可以挪光标。';
  }

  // 手机上：键盘开关亮着的时候，压住系统自带软键盘（inputmode=none），
  // 只有把开关关掉才把原来的 inputmode 还回去。
  const dv_imMap = new Map();
  function dv_kbMute(el) {
    if (!el || !el.setAttribute) return;
    if (!dv_imMap.has(el)) dv_imMap.set(el, el.getAttribute('inputmode'));
    el.setAttribute('inputmode', 'none');
  }
  function dv_kbUnmuteAll() {
    dv_imMap.forEach((v, el) => { if (v == null) el.removeAttribute('inputmode'); else el.setAttribute('inputmode', v); });
    dv_imMap.clear();
  }

  function dv_kbClampPos(left, top) {
    if (!dv_kbPanel) return { left, top };
    const r = dv_kbPanel.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const maxLeft = Math.max(8, vw - r.width - 8);
    const maxTop = Math.max(8, vh - Math.min(r.height, vh - 16) - 8);
    return { left: Math.min(maxLeft, Math.max(8, left)), top: Math.min(maxTop, Math.max(8, top)) };
  }

  function dv_kbDragStart(e) {
    if (!dv_kbPanel || dv_kbPanel.hidden) return;
    if (e.button != null && e.button !== 0) return;
    if (e.isPrimary === false) return;
    e.stopPropagation();
    const r = dv_kbPanel.getBoundingClientRect();
    const p = { left: r.left, top: r.top };
    // 从“底部居中”切换成绝对 left/top，之后拖到哪儿就固定在哪儿
    dv_kbPanel.style.left = p.left + 'px';
    dv_kbPanel.style.top = p.top + 'px';
    dv_kbPanel.style.bottom = 'auto';
    dv_kbPanel.style.transform = 'none';
    dv_kbManual = p;
    dv_kbDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: p.left, top: p.top };
    dv_kbPanel.classList.add('dragging');
    if (e.currentTarget.setPointerCapture) e.currentTarget.setPointerCapture(e.pointerId);
  }

  function dv_kbDragMove(e) {
    if (!dv_kbDrag || e.pointerId !== dv_kbDrag.id) return;
    e.preventDefault();
    const p = dv_kbClampPos(dv_kbDrag.left + e.clientX - dv_kbDrag.x, dv_kbDrag.top + e.clientY - dv_kbDrag.y);
    dv_kbManual = p;
    dv_kbPanel.style.left = p.left + 'px';
    dv_kbPanel.style.top = p.top + 'px';
  }

  function dv_kbDragEnd(e) {
    if (!dv_kbDrag || e.pointerId !== dv_kbDrag.id) return;
    dv_kbDrag = null;
    if (dv_kbPanel) dv_kbPanel.classList.remove('dragging');
  }

  function dv_kbResetPos() {
    dv_kbManual = null; dv_kbDrag = null;
    if (dv_kbPanel) {
      dv_kbPanel.classList.remove('dragging');
      dv_kbPanel.style.transform = '';
      dv_kbPanel.style.top = '';
      dv_kbPanel.style.bottom = '';
    }
    dv_kbFit();
  }

  function dv_kbFit() {
    if (!dv_kbPanel || dv_kbPanel.hidden) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const vw = vv.width, vh = vv.height;
    dv_kbPanel.style.width = Math.min(940, vw) + 'px';
    // 上下标展开时多给点高度，符号排两排就看得全
    const tall = !!dv_kbSub;
    dv_kbPanel.style.maxHeight = Math.max(180, Math.min(vh * (tall ? 0.8 : 0.62), tall ? 560 : 520)) + 'px';
    if (dv_kbManual) {
      // 用户拖过：保持 left/top，只在视口变小时把它拉回可见范围
      const p = dv_kbClampPos(dv_kbManual.left, dv_kbManual.top);
      dv_kbManual = p;
      dv_kbPanel.style.left = p.left + 'px';
      dv_kbPanel.style.top = p.top + 'px';
      dv_kbPanel.style.bottom = 'auto';
      dv_kbPanel.style.transform = 'none';
      return;
    }
    dv_kbPanel.style.left = (vv.offsetLeft + vw / 2) + 'px';
    dv_kbPanel.style.bottom = Math.max(0, document.documentElement.clientHeight - (vv.offsetTop + vh)) + 'px';
  }

  function dv_kbWhere(el) {
    if (!el) return '';
    const label = el.id === 'in-x' ? '写进：x 的数据' : el.id === 'in-move' ? '写进：这一步'
      : el.id === 'in-spell' ? '写进：咒语' : el.id === 'fb-name' ? '写进：键的名字' : '写进：' + (el.getAttribute('aria-label') || '输入框');
    return label;
  }

  /* 一条候选：左边汉字＋符号，中间拼音·英文名·英文含义·类别，右边说明句、用在、官方文档。
     详情优先来自 kb/hanzi_index.json；JSON 没到时退回 HZDET（两者都缺才显示 HZBOOK 的短释义）。 */
  function dv_kbHit(it, i) {
    const d = dv_kbDet[it.hz] || (typeof HZDET !== 'undefined' && HZDET[it.hz]) || {};
    const hb = (typeof HZBOOK !== 'undefined' && HZBOOK[it.sym]) || {};
    const names = dv_kbUniq([d.en].concat(dv_kbArr(it.en)).concat([hb.m, hb.d].filter(Boolean).map(c => c.n)));
    const means = dv_kbUniq(dv_kbArr(it.mean).concat(dv_kbArr(d.mean)).concat([hb.m, hb.d].filter(Boolean).map(c => c.e)));
    const caps = (hb.m && hb.d)
      ? '<i class="kb-cap mono">单目</i><i class="kb-cap dyad">双目</i>'
      : '<i class="kb-cap ' + (it.role === 'd' ? 'dyad' : 'mono') + '">' + (it.role === 'd' ? '双目' : '单目') + '</i>';
    const kind = d && d.kind ? '<i class="kb-kind">' + dv_kbEsc(d.kind) + '</i>' : '';
    const jev = it.jev ? '<i class="kb-jev">JEV ' + Math.round((it.jevProb || 0) * 100) + '%</i>' : '';
    const mono = (d && d.mono) || '', dyad = (d && d.dyad) || '';
    let def;
    if (mono && dyad) def = '<b>单目</b> ' + dv_kbEsc(mono) + '　<b>双目</b> ' + dv_kbEsc(dyad);
    else def = dv_kbEsc(mono || dyad || dv_kbArr(it.gl).join(' / '));
    const use = d && d.use ? '　<span class="kb-use">用在：' + dv_kbEsc(d.use) + '</span>' : '';
    const note = d && d.note ? '　<span class="kb-note">' + dv_kbEsc(d.note) + '</span>' : '';
    const doc = d && d.doc ? '　<a class="kb-doc" href="' + dv_kbEsc(d.doc) + '" target="_blank" rel="noopener"'
      + ' title="' + dv_kbEsc(d.doc) + '">官方文档 ↗</a>' : '';
    return '<div class="kb-hit" role="option" tabindex="-1" data-i="' + i + '"' + (i === dv_kbCur ? ' data-cur="1"' : '')
      + ' title="' + dv_kbEsc(it.hz + ' ' + it.sym + ' · ' + it.py + ' · ' + (names.join(' / ')) + ' · ' + (means.join(' / '))) + '">'
      + '<span class="kb-hz">' + dv_kbEsc(it.hz) + '<i class="kb-sym">' + dv_kbEsc(it.sym) + '</i></span>'
      + '<span class="kb-meta"><span class="kb-py">' + dv_kbEsc(it.py) + '</span>'
      + (names.length ? '<span class="kb-name">' + dv_kbEsc(names.join(' / ')) + '</span>' : '')
      + (means.length ? '<span class="kb-mean">' + dv_kbEsc(means.join(' / ')) + '</span>' : '')
      + '<span class="kb-tags">' + kind + caps + jev + '</span></span>'
      + '<span class="kb-def">' + def + use + note + doc + '</span></div>';
  }

  function dv_kbRender() {
    dv_kbBuild();
    if (dv_kbTarget && !dv_kbTarget.isConnected) { dv_kbClose(); return; }
    const res = dv_kbPanel.querySelector('#kb-res'), cEl = dv_kbPanel.querySelector('#kb-count'), bEl = dv_kbPanel.querySelector('#kb-buf');
    const q = dv_kbCurQ();
    res.hidden = !!dv_kbSub;
    bEl.innerHTML = dv_kbBuf ? dv_kbEsc(dv_kbBuf) + '<span class="kb-caret"></span>' : '<span class="kb-hint">打拼音、英文名或英文含义，也可以问一句话…</span>';
    dv_kbMode();
    dv_kbUpdateLive();

    const local = dv_kbSearch(q);
    if (q !== dv_kbLast) {
      dv_kbCur = 0; dv_kbLast = q; res.scrollTop = 0;
      dv_kbNLHits = []; dv_kbNLQ = ''; dv_kbNLReq = ''; dv_kbNLState = ''; dv_kbNLError = '';
      clearTimeout(dv_kbNLTimer); dv_kbNLSeq++;
    }
    dv_kbNLKick(q, local);
    const seen = new Set();
    dv_kbHits = [];
    for (const it of dv_kbNLHits.concat(local)) {
      const k = it.hz + '·' + it.sym;
      if (seen.has(k)) continue;
      seen.add(k); dv_kbHits.push(it);
    }
    dv_kbHits = dv_kbHits.slice(0, dv_KB_MAX);
    if (dv_kbCur > dv_kbHits.length - 1) dv_kbCur = Math.max(0, dv_kbHits.length - 1);

    const nLocal = local.length, nNL = dv_kbNLHits.length;
    let status = '';
    if (q) {
      if (nNL) status = 'JEV ' + nNL;
      if (nLocal) status += (status ? ' · ' : '') + '本地 ' + nLocal;
      if (dv_kbNLState === 'loading' || dv_kbNLState === 'wait') status += (status ? ' · ' : '') + 'JEV 正在读…';
      if (dv_kbNLState === 'no-key') status += (status ? ' · ' : '') + 'JEV 要 key';
      if (dv_kbNLState === 'err') status += (status ? ' · ' : '') + 'JEV 出错';
      if (!status) status = '没找到';
    }
    cEl.textContent = status;
    const infoEl = dv_kbPanel.querySelector('#kb-jevinfo');
    if (infoEl) {
      infoEl.hidden = !(dv_kbNL && dv_kbNLInfo);
      if (dv_kbNLInfo) infoEl.textContent = dv_kbNLInfo;
    }

    const keybox = (dv_kbNL && q && dv_kbNatural(q) && !dv_kbGetKey())
      ? '<div class="kb-keybox"><span>JEV 自然语言要 OpenRouter key，只存本机：</span>'
        + '<input id="kb-keyinput" type="password" autocomplete="off" spellcheck="false" placeholder="sk-or-v1-…">'
        + '<button type="button" class="kb-act" id="kb-keysave">保存</button>'
        + '<a href="https://openrouter.ai/keys" target="_blank" rel="noopener">去哪儿拿 key</a></div>'
      : '';
    const errbox = dv_kbNLState === 'err' && dv_kbNLError
      ? '<p class="kb-nlerr">JEV 没读成：' + dv_kbEsc(dv_kbNLError) + '</p>' : '';

    if (!q) {
      res.innerHTML = '<p class="kb-empty">四种打法都认：拼音 <b>jia</b>、字形英文名 <b>plus</b>、英文含义 <b>reverse</b> / <b>rotate</b>'
        + (dv_kbNL ? '，最右 JEV 开关亮着时还能用一句人话问' : '') + '。<br>'
        + '点一行，字就写进你正在写的那格（' + dv_kbEsc(dv_kbWhere(dv_kbTarget)) + '）。现在写的是 '
        + (dv_kbState === 'sym' ? '<b>英文符号</b>' : '<b>汉字</b>') + '。</p>';
      return;
    }
    if (!dv_kbHits.length) {
      res.innerHTML = keybox + errbox
        + '<p class="kb-empty">没有读 <b>' + dv_kbEsc(q) + '</b> 的字。'
        + (dv_kbNLState === 'loading' || dv_kbNLState === 'wait' ? '本地没找到，JEV 正在读这句话…' : '少打一个字母，或换个说法试试。')
        + '</p>';
      return;
    }
    res.innerHTML = keybox + errbox + dv_kbHits.map((it, i) => dv_kbHit(it, i)).join('');
  }

  function dv_kbWrite(txt) {
    const l = dv_kbLive();
    if (l) {
      const on = document.activeElement === l;
      const len = l.value.length;
      let s = on ? (l.selectionStart ?? len) : dv_kbCaret, e = on ? (l.selectionEnd ?? s) : s;
      s = Math.max(0, Math.min(s, len)); e = Math.max(s, Math.min(e, len));
      l.setRangeText(txt, s, e, 'end');
      dv_kbCaret = l.selectionStart ?? (s + txt.length);
      l.classList.toggle('empty', !l.value);
      dv_kbLiveToTarget();
        return;
    }
    const ed = dv_kbTarget;
    if (!ed) return;
    const s = ed.selectionStart ?? ed.value.length, e = ed.selectionEnd ?? s;
    ed.setRangeText(txt, s, e, 'end');
    ed.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /* 汉字档直接写官方汉字名（转₀ 引擎 0.1.98 已经认）；符号档再查 HZMAP 换成符号。 */
  function dv_kbSymbol(it) {
    return (typeof HZMAP !== 'undefined' && HZMAP[it.hz]) || it.sym;
  }

  function dv_kbInsert(it) {
    if (!it || !dv_kbTarget) return;
    dv_kbNLInputQ = ''; const nq = dv_kbPanel && dv_kbPanel.querySelector('#kb-nlq'); if (nq) nq.value = '';
    const txt = dv_kbState === 'sym' ? dv_kbSymbol(it) : it.hz;
    dv_kbWrite(txt);
    dv_kbBuf = '';
    dv_kbRender();
    const l = dv_kbLive();
    if (l && document.activeElement !== l) dv_kbTarget.focus({ preventScroll: true });
  }

  function dv_kbClick(e) {
    const nl = e.target.closest && e.target.closest('#kb-nl');
    if (nl) { dv_kbSetNL(!dv_kbNL); return; }
    const go = e.target.closest && e.target.closest('#kb-nlgo');
    if (go) {
      const inp = dv_kbPanel && dv_kbPanel.querySelector('#kb-nlq');
      const q = inp ? inp.value.trim() : '';
      if (q) { dv_kbBuf = ''; dv_kbNLReq = ''; dv_kbRunNL(q); }
      return;
    }
    const save = e.target.closest && e.target.closest('#kb-keysave');
    if (save) {
      const inp = dv_kbPanel && dv_kbPanel.querySelector('#kb-keyinput');
      if (inp && inp.value.trim()) { dv_kbSetKey(inp.value); dv_kbNLReq = ''; dv_kbNLQ = ''; dv_kbNLState = ''; dv_kbNLError = ''; dv_kbRender(); }
      return;
    }
    const sub = e.target.closest && e.target.closest('.kb-subkey');
    if (sub) { dv_kbWrite(sub.dataset.ch); dv_kbRender(); const l = dv_kbLive(); if (l && document.activeElement !== l) dv_kbTarget.focus({ preventScroll: true }); return; }
    const expand = e.target.closest && e.target.closest('.kb-key[data-act]');
    if (expand) { dv_kbToggleSub(expand.dataset.act); return; }
    const docLink = e.target.closest && e.target.closest('.kb-doc');
    if (docLink) { e.stopPropagation(); return; }   // 真链接：浏览器自己开新页，不往格子里写字
    const hit = e.target.closest && e.target.closest('.kb-hit');
    if (hit) { dv_kbInsert(dv_kbHits[+hit.dataset.i]); return; }
    const key = e.target.closest && e.target.closest('.kb-key');
    if (key) { dv_kbPress(key.dataset.del ? '\b' : key.dataset.k); return; }
    const act = e.target.closest && e.target.closest('.kb-act');
    if (act && act.dataset.act === 'close') dv_kbClose();
  }

  function dv_kbSubList(kind) { return kind === 'sup' ? dv_KB_SUP : dv_KB_SUB; }

  function dv_kbToggleSub(kind) {
    if (!dv_kbPanel || !dv_kbTarget) return;
    dv_kbSub = (dv_kbSub === kind) ? null : kind;
    const box = dv_kbPanel.querySelector('#kb-subs'), grid = box.querySelector('.kb-subs-grid');
    const res = dv_kbPanel.querySelector('#kb-res');
    if (!dv_kbSub) {
      box.hidden = true; res.hidden = false;
      dv_kbSyncSub();
      dv_kbFit();
      dv_kbRender();
      return;
    }
    const list = dv_kbSubList(dv_kbSub);
    box.querySelector('.kb-subs-title').textContent = dv_kbSub === 'sup' ? '上标键 ⁿ' : '下标键 ₁';
    grid.innerHTML = list.map(([c, n]) => '<button type="button" class="kb-subkey" role="option" data-ch="'
      + dv_kbEsc(c) + '" title="' + dv_kbEsc(n) + '" aria-label="写 ' + dv_kbEsc(n) + '">' + dv_kbEsc(c) + '</button>').join('');
    box.hidden = false;
    res.hidden = true;
    dv_kbSyncSub();
    grid.scrollTop = 0;
    dv_kbFit();
    dv_kbMode();
  }

  function dv_kbSyncSub() {
    if (!dv_kbPanel) return;
    dv_kbPanel.classList.toggle('subs-on', !!dv_kbSub);
    dv_kbPanel.querySelectorAll('.kb-key[data-act]').forEach(b => {
      const on = b.dataset.act === dv_kbSub;
      b.classList.toggle('on', on);
      b.setAttribute('aria-expanded', on ? 'true' : 'false');
    });
    const res = dv_kbPanel.querySelector('#kb-res');
    if (res && !dv_kbSub) res.hidden = false;
  }

  function dv_kbPress(k) {
    if (!dv_kbTarget) return;
    if (dv_kbNLInputQ) { dv_kbNLInputQ = ''; const nq = dv_kbPanel && dv_kbPanel.querySelector('#kb-nlq'); if (nq) nq.value = ''; }
    if (!dv_kbTarget.isConnected) { dv_kbClose(); return; }
    if (k === '\b') {
      if (dv_kbBuf) { dv_kbBuf = dv_kbBuf.slice(0, -1); dv_kbRender(); return; }
      const l = dv_kbLive();
      if (l) {
        const on = document.activeElement === l, len = l.value.length;
        let s = on ? (l.selectionStart ?? len) : dv_kbCaret, e = on ? (l.selectionEnd ?? s) : s;
        s = Math.max(0, Math.min(s, len)); e = Math.max(s, Math.min(e, len));
        if (s === e && s > 0) l.setRangeText('', s - 1, s, 'end');
        else if (s !== e) l.setRangeText('', s, e, 'end');
        dv_kbCaret = l.selectionStart ?? s;
        l.classList.toggle('empty', !l.value);
        dv_kbLiveToTarget();
          } else {
        const ed = dv_kbTarget, s = ed.selectionStart ?? ed.value.length, e = ed.selectionEnd ?? s;
        if (s === e && s > 0) ed.setRangeText('', s - 1, s, 'end');
        else if (s !== e) ed.setRangeText('', s, e, 'end');
        dv_kbFire();
      }
      dv_kbRender();
      return;
    }
    if (/^[a-z]$/.test(k)) { dv_kbBuf += k; dv_kbRender(); return; }
    dv_kbWrite(k);
    dv_kbRender();
  }

  function dv_kbFire() { dv_kbTarget.dispatchEvent(new Event('input', { bubbles: true })); }

  // 回车把整条交出去：先收起面板，再把值给回调（改键那条路用）
  function dv_kbFireCommit() {
    const f = dv_kbCommit, l = dv_kbLive(), v = l ? l.value : (dv_kbTarget ? dv_kbTarget.value : '');
    dv_kbClose();
    if (f) f(v);
  }
  const dv_kbSetCommit = fn => { dv_kbCommit = fn; };
  const dv_kbEditing = () => !!dv_kbCommit;

  function dv_kbOpen(el) {
    if (!el) return;
    dv_kbBuild();
    dv_kbTarget = el;
    dv_kbBuf = ''; dv_kbLast = null; dv_kbSub = null;
    dv_kbNLHits = []; dv_kbNLQ = ''; dv_kbNLReq = ''; dv_kbNLState = ''; dv_kbNLError = '';
    dv_kbNLInputQ = ''; const nq0 = dv_kbPanel.querySelector('#kb-nlq'); if (nq0) nq0.value = '';
    clearTimeout(dv_kbNLTimer); dv_kbNLSeq++;
    dv_kbPanel.hidden = false;
    dv_kbPanel.classList.toggle('sym', dv_kbState === 'sym');
    const l0 = dv_kbLive();
    if (l0) {
      /* 多行的那一格只装光标这一行：整块塞进来，框会长到几十行，把键盘顶出屏幕。 */
      const v0 = String(el.value || '');
      if (v0.indexOf('\n') >= 0) {
        const caret0 = Number.isFinite(el.selectionStart) ? el.selectionStart : v0.length;
        dv_kbLine = dv_kbLineSpan(v0, caret0);
        l0.value = v0.slice(dv_kbLine.s, dv_kbLine.e);
        dv_kbCaret = Math.max(0, Math.min(caret0 - dv_kbLine.s, l0.value.length));
        try { l0.setSelectionRange(dv_kbCaret, dv_kbCaret); } catch (err) {}
      } else {
        dv_kbLine = null;
        l0.value = v0;
        dv_kbCaret = l0.value.length;
      }
      l0.classList.toggle('empty', !l0.value);
      dv_kbLineInfo();
      dv_kbFitLive();
    }
    dv_kbRender();
    dv_kbFit();
    requestAnimationFrame(dv_kbFit);
    el.addEventListener('blur', dv_kbBlur);
    el.addEventListener('input', dv_kbUpdateLive);
    el.addEventListener('click', dv_kbSyncTargetLine);
    el.addEventListener('keyup', dv_kbSyncTargetLine);
  }

  /* 键盘开着的时候，人在宿主那个多行格子里又点/又挪光标：跟着换成那一行。 */
  function dv_kbSyncTargetLine() {
    if (!dv_kbTarget) return;
    const l = dv_kbLive();
    if (!l || document.activeElement === l) return;
    const v = String(dv_kbTarget.value || '');
    if (v.indexOf('\n') < 0) return;
    const caret = Number.isFinite(dv_kbTarget.selectionStart) ? dv_kbTarget.selectionStart : 0;
    dv_kbLine = dv_kbLineSpan(v, caret);
    l.value = v.slice(dv_kbLine.s, dv_kbLine.e);
    dv_kbCaret = l.value.length;
    l.classList.toggle('empty', !l.value);
    dv_kbLineInfo();
    dv_kbFitLive();
  }

  function dv_kbBlur() {
    setTimeout(() => {
      if (!dv_kbPanel || dv_kbPanel.hidden) return;
      const a = document.activeElement;
      if (a && (a === dv_kbTarget || dv_kbPanel.contains(a))) return;
      dv_kbClose();
    }, 0);
  }

  function dv_kbClose() {
    if (!dv_kbPanel) return;
    dv_kbPanel.hidden = true;
    dv_kbCommit = null;
    const badge = dv_kbPanel.querySelector('.kb-editbadge');
    if (badge) badge.remove();
    if (dv_kbTarget) {
      dv_kbTarget.removeEventListener('blur', dv_kbBlur);
      dv_kbTarget.removeEventListener('input', dv_kbUpdateLive);
      dv_kbTarget.removeEventListener('click', dv_kbSyncTargetLine);
      dv_kbTarget.removeEventListener('keyup', dv_kbSyncTargetLine);
    }
    dv_kbTarget = null; dv_kbBuf = ''; dv_kbHits = []; dv_kbSub = null; dv_kbSyncSub();
    dv_kbLine = null; dv_kbLineInfo();
    dv_kbNLHits = []; dv_kbNLQ = ''; dv_kbNLReq = ''; dv_kbNLState = '';
    dv_kbNLInputQ = ''; const nqc = dv_kbPanel.querySelector('#kb-nlq'); if (nqc) nqc.value = '';
    clearTimeout(dv_kbNLTimer); dv_kbNLSeq++;
  }

  function dv_kbPaint() {
    document.querySelectorAll('[data-kbmode]').forEach(b => {
      const on = b.dataset.kbmode === dv_kbState;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const cyc = document.querySelector('#kbCycle');
    if (cyc) {
      const en = document.documentElement.getAttribute('data-locale') === 'en';
      const label = dv_kbState === 'hz' ? (en ? 'Hanzi' : '汉字') : dv_kbState === 'sym' ? (en ? 'Symbol' : '符号') : (en ? 'None' : '无键盘');
      const st = cyc.querySelector('.kb-state');
      if (st) st.textContent = label;
      cyc.classList.toggle('on', dv_kbState !== '0');
      const key = window.DVKB_SHORTCUT_KEY || '';
      const tip = key ? (en ? ` (shortcut ${key})` : `（快捷键 ${key}）`) : '';
      cyc.title = en
        ? `Keyboard: ${label}. Click to cycle: none → Hanzi → Symbol → none${tip}`
        : `键盘：${label}。点击循环：无键盘 → 汉字 → 符号 → 无键盘${tip}`;
      cyc.setAttribute('aria-label', en
        ? `Keyboard: ${label}. Click to cycle none, Hanzi, Symbol${key ? `. Shortcut ${key}` : ''}`
        : `键盘：当前 ${label}。点击循环切换 无键盘、汉字、符号${key ? `。快捷键 ${key}` : ''}`);
    }
    const panel = dv_kbPanel;
    if (panel) panel.classList.toggle('sym', dv_kbState === 'sym');
  }

  function dv_kbSet(state) {
    dv_kbState = state;
    try { localStorage.setItem(dv_KB_KEY, state); } catch (e) {}
    dv_kbPaint();
    if (state === '0') { dv_kbClose(); dv_kbUnmuteAll(); }
    else { if (dv_kbTarget) dv_kbMute(dv_kbTarget); if (dv_kbPanel && !dv_kbPanel.hidden) dv_kbRender(); }
  }

  const dv_kbCycle = () => dv_kbSet(dv_kbState === '0' ? 'hz' : dv_kbState === 'hz' ? 'sym' : '0');

  if (dv_kbIdx.length) dv_kbIdx.sort((a, b) => a.py0.length - b.py0.length);

  // 点（或 Tab 进）一个输入框：开关亮着就把键盘叫出来
  document.addEventListener('pointerdown', () => { dv_kbArmed = true; }, true);
  document.addEventListener('keydown', () => { dv_kbArmed = true; }, true);

  document.addEventListener('focusin', e => {
    const el = e.target;
    if (!dv_KB_ELIGIBLE(el)) return;
    if (!dv_kbArmed) return;
    dv_kbMute(el);
    if (dv_kbState === '0') return;
    if (dv_kbPanel && !dv_kbPanel.hidden && dv_kbTarget === el) return;
    dv_kbOpen(el);
  }, true);

  document.addEventListener('pointerdown', e => {
    if (dv_kbState === '0') return;
    if (dv_KB_ELIGIBLE(e.target)) dv_kbMute(e.target);
  }, true);

  document.addEventListener('mousedown', e => {
    if (!dv_kbPanel || dv_kbPanel.hidden) return;
    if (dv_kbPanel.contains(e.target) || e.target === dv_kbTarget) return;
    if (e.target.closest && e.target.closest('#b-kb')) return;
    dv_kbClose();
  }, true);

  document.addEventListener('keydown', e => {
    if (!dv_kbPanel || dv_kbPanel.hidden || !dv_kbTarget) return;
    const a = document.activeElement;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (a && (a.id === 'kb-keyinput' || a.id === 'kb-nlq')) return;   // key / 一句话输入框里正常打字，别去拼拼音
    if (a !== dv_kbTarget && !dv_kbPanel.contains(a) && a !== document.body) return;   // 在回显框里就是正常改字，别再拦字母去拼拼音
    if (/^[a-zA-Z]$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); dv_kbBuf += e.key.toLowerCase(); dv_kbRender(); return; }
    if (e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); dv_kbPress('\b'); return; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && dv_kbHits.length) {
      e.preventDefault(); e.stopPropagation();
      dv_kbCur = (dv_kbCur + (e.key === 'ArrowDown' ? 1 : -1) + dv_kbHits.length) % dv_kbHits.length;
      dv_kbRender();
      const p = dv_kbPanel.querySelector('.kb-hit[data-cur="1"]');
      if (p) p.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (e.key === 'Enter') {
      if (dv_kbBuf && dv_kbHits.length) { e.preventDefault(); e.stopPropagation(); dv_kbInsert(dv_kbHits[dv_kbCur] || dv_kbHits[0]); return; }
      if (dv_kbCommit) { e.preventDefault(); e.stopPropagation(); dv_kbFireCommit(); return; }
    }
    if (e.key === 'Escape') { dv_kbClose(); }
  }, true);

  document.addEventListener('click', e => {
    const mode = e.target.closest && e.target.closest('[data-kbmode]');
    if (mode) { dv_kbSet(mode.dataset.kbmode); return; }
    if (e.target.closest && e.target.closest('#kbCycle')) { dv_kbCycle(); return; }
    if (e.target.closest && e.target.closest('#b-kb')) dv_kbCycle();
  }, true);

  window.DVKB = { set: dv_kbSet, cycle: dv_kbCycle, mode: () => dv_kbState, paint: dv_kbPaint };

  dv_kbPaint();
  if (dv_kbState !== '0') dv_kbBuild();
  window.addEventListener('pointermove', dv_kbDragMove, { passive: false });
  window.addEventListener('pointerup', dv_kbDragEnd);
  window.addEventListener('pointercancel', dv_kbDragEnd);
  window.addEventListener('resize', dv_kbFit);
  window.addEventListener('orientationchange', dv_kbFit);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', dv_kbFit);
    window.visualViewport.addEventListener('scroll', dv_kbFit);
  }

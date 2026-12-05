#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把分享库 JSON 生成为 share.html（按 AoC 分组的分享页）。

用法：
    python3 deploy/build_share_page.py                       # 自动取最新的 aoc-share-library-*.json
    python3 deploy/build_share_page.py --json 路径 --write-back
    python3 deploy/build_share_page.py --dry-run             # 只打印分组结果，不写文件

做的事：
1. 读分享库 JSON（schema aoc.shareLibrary.v1）。
2. 每条 Experiment 找到它所属的 AoC：先用记录里的 aoc 字段；
   没有的话拿它的 expUid 去 user_levels/aoc_2025_levels/*.aoc.md 里找（关卡文件的
   front matter 有 id / no / title，正文里有 expUid）。--write-back 会把补上的 aoc 写回 JSON。
3. 生成 share.html：一篇 AoC 一个 section，标题链到这篇 AoC 的分享；下面列它分享出去的
   Experiment，每条都写清“隶属哪篇 AoC”。页内链接跟着“当前是从哪个站点打开的”自动切换，
   也可以在页面上手动指定本地 / GitHub Pages / 阿里云。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LEVELS_DIR = ROOT / "user_levels" / "aoc_2025_levels"
DEFAULT_OUT = ROOT / "share.html"

FM_RE = re.compile(r"^---\n(.*?)\n---\n", re.S)
COPY_RE = re.compile(r"[（(]\s*我的副本\s*[)）]")


def clean_title(title: str) -> str:
    return COPY_RE.sub("", str(title or "")).strip()


def short_title(title: str) -> str:
    """"AoC 2025 Day 2 · 礼品商店 · 从 Carlo 广播筛选法改进" → "AoC 2025 Day 2 · 礼品商店"。

    组里每条实验只要写清“隶属谁”，完整标题已经在 section 头上，所以这里只留前两段。
    """
    parts = [x.strip() for x in str(title or "").split(" · ") if x.strip()]
    if len(parts) <= 2:
        return str(title or "").strip()
    return " · ".join(parts[:2])


def read_levels(levels_dir: Path) -> list[dict]:
    levels = []
    if not levels_dir.is_dir():
        return levels
    for path in sorted(levels_dir.glob("*.aoc.md")):
        try:
            text = path.read_text(encoding="utf-8")
        except Exception as exc:  # noqa: BLE001
            print(f"跳过 {path.name}: {exc}", file=sys.stderr)
            continue
        m = FM_RE.match(text)
        front = m.group(1) if m else ""
        meta = {}
        for line in front.splitlines():
            hit = re.match(r'^([A-Za-z_]+):\s*"?(.*?)"?\s*$', line)
            if hit:
                meta[hit.group(1)] = hit.group(2)
        title = meta.get("title") or path.stem
        levels.append({
            "file": path.name,
            "id": meta.get("id", ""),
            "no": meta.get("no", ""),
            "title": clean_title(title),
            "raw_title": title,
            "exp_uids": set(re.findall(r'"expUid":\s*"([^"]+)"', text)),
            "text": text,
        })
    return levels


def load_aoc_map(path: Path) -> dict:
    """手工归属表：{"<实验标题 或 分享 id>": {id, title, slug, no}}。

    有些实验分享时是从旧页面导出的，记录里没有 aoc，expUid 也不在关卡文件里
    （比如单独练手的实验）。这类只能人工认一次，写在 user_levels/share-library-aoc.json，
    以后每次重新导出分享库都不会丢。
    """
    if not path.is_file():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001
        print(f"手工归属表读不动，忽略：{exc}", file=sys.stderr)
        return {}
    entries = raw.get("entries") if isinstance(raw, dict) and "entries" in raw else raw
    if not isinstance(entries, dict):
        return {}
    out = {}
    for key, value in entries.items():
        aoc = value if isinstance(value, dict) else None
        if aoc:
            out[str(key)] = aoc
    return out


def aoc_of_entry(entry: dict, levels: list[dict], aoc_map: dict | None = None) -> dict | None:
    aoc = entry.get("aoc")
    if isinstance(aoc, dict) and (aoc.get("title") or aoc.get("id")):
        return {
            "id": str(aoc.get("id") or ""),
            "title": clean_title(aoc.get("title") or aoc.get("id") or ""),
            "short": short_title(clean_title(aoc.get("title") or aoc.get("id") or "")),
            "slug": str(aoc.get("slug") or ""),
            "no": str(aoc.get("no") or ""),
        }
    doc_id = str(entry.get("docId") or "")
    uid = ""
    if doc_id.startswith("exp:"):
        uid = doc_id[4:]
    if uid:
        for lv in levels:
            if uid in lv["exp_uids"]:
                return {"id": lv["id"], "title": lv["title"], "short": short_title(lv["title"]), "slug": "", "no": lv["no"]}
    for key in (str(entry.get("title") or "").strip(), str(entry.get("id") or "")):
        hit = (aoc_map or {}).get(key)
        if hit:
            title = clean_title(hit.get("title") or hit.get("id") or "")
            return {
                "id": str(hit.get("id") or ""),
                "title": title,
                "short": short_title(title),
                "slug": str(hit.get("slug") or ""),
                "no": str(hit.get("no") or ""),
            }
    return None


def norm(text: str) -> str:
    return re.sub(r"\s+", "", clean_title(text)).lower()


def build_groups(entries: list[dict], levels: list[dict], aoc_map: dict | None = None) -> tuple[list[dict], list[dict], int]:
    groups: dict[str, dict] = {}
    level_entries: list[dict] = []
    orphans: list[dict] = []
    filled = 0
    for entry in entries:
        if entry.get("kind") != "experiment":
            level_entries.append(entry)
            continue
        aoc = aoc_of_entry(entry, levels, aoc_map)
        if not aoc:
            orphans.append(entry)
            continue
        if not entry.get("aoc"):
            entry["aoc"] = dict(aoc)
            filled += 1
        key = norm(aoc["title"]) or aoc["id"]
        group = groups.setdefault(key, {"aoc": aoc, "level": None, "experiments": []})
        group["experiments"].append(entry)

    # 关卡分享认领到对应的组：先按 docId 精确配，再按“去掉（我的副本）后的标题”配。
    for level in level_entries:
        target = None
        lid = str(level.get("docId") or "")
        ltitle = norm(level.get("title") or "")
        for group in groups.values():
            if lid and group["aoc"]["id"] and lid == group["aoc"]["id"]:
                target = group
                break
            gtitle = norm(group["aoc"]["title"])
            if ltitle and gtitle and (ltitle == gtitle or ltitle in gtitle or gtitle in ltitle):
                target = group
                break
        if target and not target["level"]:
            target["level"] = level
            continue
        key = ltitle or str(level.get("id"))
        group = groups.setdefault(key, {"aoc": {
            "id": lid,
            "title": clean_title(level.get("title") or "未命名关卡"),
            "short": short_title(clean_title(level.get("title") or "未命名关卡")),
            "slug": "",
            "no": "",
        }, "level": None, "experiments": []})
        group["level"] = level

    out = []
    for group in groups.values():
        if group["experiments"]:
            group["experiments"].sort(key=lambda x: str(x.get("updated") or x.get("created") or ""), reverse=True)
        out.append(group)
    out.sort(key=lambda g: (g["aoc"].get("no") or "99", g["aoc"]["title"]))
    return out, orphans, filled


def esc(text: str) -> str:
    return (str(text)
            .replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace('"', "&quot;"))


PAGE = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>我的分享库 · Share Library — Advent of Code 汉字 BPL</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' fill='%23f6f3ec'/%3E%3Cpath d='M6 24 L24 8' stroke='%23b4522a' stroke-width='2.4' fill='none'/%3E%3Ccircle cx='9' cy='9' r='2.2' fill='%232e7d63'/%3E%3Ccircle cx='23' cy='23' r='2.2' fill='%232e7d63'/%3E%3C/svg%3E">
<style>
  :root{
    --paper:#f6f3ec; --card:#fffdf8; --ink:#1b1a17; --muted:#78726a;
    --line:#ddd5c7; --accent:#b4522a; --green:#2e7d63;
    --mono:"SF Mono","Cascadia Mono","Menlo","Consolas",monospace;
    --sans:"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif;
  }
  *{box-sizing:border-box}
  html,body{margin:0;background:var(--paper);color:var(--ink)}
  body{font-family:var(--sans);font-size:15px;line-height:1.8;
    background-image:radial-gradient(760px 420px at 16% -10%,rgba(180,82,42,.10),transparent 62%),
                     radial-gradient(700px 380px at 94% 0%,rgba(46,125,99,.08),transparent 64%);
    background-attachment:fixed}
  a{color:var(--accent);text-decoration:none;text-underline-offset:3px}
  a:hover{text-decoration:underline}
  .wrap{max-width:860px;margin:0 auto;padding:34px 22px 90px}
  .top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:34px;
    font-family:var(--mono);font-size:12px;letter-spacing:.14em;color:var(--muted)}
  .top nav{display:flex;gap:8px;flex-wrap:wrap}
  .back{padding:7px 13px;border:1px solid var(--line);border-radius:999px;color:var(--muted);background:rgba(255,255,255,.72)}
  .back:hover{color:var(--ink);border-color:rgba(180,82,42,.5);text-decoration:none}
  .kicker{font-family:var(--mono);font-size:11px;letter-spacing:.18em;color:var(--accent);margin:0 0 10px}
  h1{font-size:clamp(30px,6.6vw,46px);line-height:1.15;letter-spacing:-.02em;margin:0 0 10px;font-weight:600}
  .lead{color:#4d4942;font-size:15.5px;margin:0 0 18px;max-width:62em}
  /* 五个站：域名 + IP 两条链接，排在这一页最前面，路过的人一眼能看到全部入口。 */
  .sites{margin:4px 0 30px}
  .sitesHead{margin:0 0 12px}
  .sitesHead .kicker{margin:0 0 8px}
  .sitesLead{font-size:12.5px;line-height:1.75;color:var(--muted);margin:0;max-width:64em}
  .sitesLead b{color:var(--ink);font-weight:600}
  .siteGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(238px,1fr));gap:10px;margin-top:12px}
  .site{display:flex;flex-direction:column;gap:6px;padding:13px 14px 12px;border:1px solid var(--line);
    border-radius:12px;background:rgba(255,253,248,.82)}
  .siteNo{font-family:var(--mono);font-size:9.5px;letter-spacing:.14em;color:var(--accent)}
  .site h3{margin:0;font-size:15px;line-height:1.4;font-weight:600;letter-spacing:.01em}
  .site p{margin:0;font-size:12.5px;line-height:1.7;color:#4f4a43}
  .siteLinks{display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;padding-top:7px}
  .siteLink{display:inline-flex;align-items:baseline;gap:5px;padding:4px 9px;border:1px solid var(--line);
    border-radius:999px;background:#fff;color:var(--accent);font:11px/1.45 var(--mono);white-space:nowrap}
  .siteLink:hover{border-color:rgba(180,82,42,.55);background:#fff6ec;text-decoration:none}
  .siteLink .kl{font:9.5px/1 var(--sans);letter-spacing:.06em;color:var(--muted)}
  .siteLink.ip{color:var(--green)}
  .siteLink.ip:hover{border-color:rgba(46,125,99,.5);background:#f2f8f4}
  .stats{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 22px}
  .stat{font-family:var(--mono);font-size:11px;color:var(--muted);padding:5px 10px;border:1px solid var(--line);
    border-radius:999px;background:rgba(255,255,255,.62)}
  .stat b{color:var(--ink);font-weight:600}
  .hostBar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 8px;padding:10px 12px;
    border:1px solid var(--line);border-radius:12px;background:rgba(255,253,248,.78)}
  .hostBar .label{font-family:var(--mono);font-size:10.5px;letter-spacing:.08em;color:var(--muted)}
  .hostPills{display:inline-flex;border:1px solid var(--line);border-radius:999px;overflow:hidden;background:#fff}
  .hostPills button{border:0;background:transparent;color:var(--muted);padding:6px 11px;font:11px/1.3 var(--mono);cursor:pointer}
  .hostPills button.on{background:var(--accent);color:#fff7ed}
  .hostBar .hint{font-size:11.5px;color:var(--muted);margin:0}
  .hostBar .hint b{color:var(--ink);font-weight:600}
  .aoc{background:rgba(255,253,248,.78);border:1px solid var(--line);border-radius:14px;padding:18px 20px 8px;margin:18px 0}
  .aocHead{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin:0 0 4px}
  .day{font-family:var(--mono);font-size:10.5px;letter-spacing:.14em;color:#fff7ed;background:var(--green);
    padding:3px 8px;border-radius:999px;flex:0 0 auto}
  .aocHead h2{margin:0;font-size:19px;line-height:1.45;font-weight:600}
  .aocHead h2 a{color:var(--ink)}
  .aocHead h2 a:hover{color:var(--accent);text-decoration:none}
  .aocMeta{font-family:var(--mono);font-size:10.5px;color:var(--muted);margin:0 0 10px}
  .aocMeta .dot{opacity:.4;padding:0 4px}
  ul.exp{margin:6px 0 12px;padding-left:20px}
  ul.exp li{margin:0 0 10px;color:#4f4a43}
  ul.exp li::marker{color:var(--accent)}
  .expName{font-weight:600;font-size:15.5px;color:var(--ink)}
  .expName:hover{color:var(--accent);text-decoration:none}
  .expMeta{font-family:var(--mono);font-size:10.5px;line-height:1.65;color:#8c8271;margin-top:2px}
  .expMeta .belong{color:var(--green)}
  .expMeta a{color:#8c8271;border-bottom:1px dotted rgba(140,130,113,.5)}
  .expMeta a:hover{color:var(--accent);text-decoration:none}
  .empty{padding:10px 0 14px;color:var(--muted);font-size:13px}
  .rule{height:1px;background:var(--line);margin:30px 0 20px}
  .foot{font-size:12px;color:var(--muted);line-height:1.8}
  .foot code{font-family:var(--mono);font-size:.92em;background:#f2ece0;border:1px solid #e7dece;border-radius:4px;padding:1px 4px;color:#3d3831}
  @media (max-width:560px){
    .wrap{padding-top:24px}
    .aoc{padding:16px 15px 4px}
    .aocHead h2{font-size:17px}
    .expMeta{font-size:10px}
    /* 手机上链接就是要手指点，胶囊加高到 34px 左右。 */
    .siteGrid{grid-template-columns:1fr}
    .siteLinks{gap:7px}
    .siteLink{padding:7px 12px;font-size:11.5px}
  }
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <div>SHARE LIBRARY · 汉字 BPL · AOC</div>
    <nav>
      <a class="back" href="progress.html">返回进展日志</a>
      <a class="back" href="index.html">打开解题页</a>
    </nav>
  </div>

  <p class="kicker">MY SHARES / 我的分享库</p>
  <h1>我的分享库</h1>

  <section class="sites" id="sites" aria-label="汉字 BPL 的五个站">
    <div class="sitesHead">
      <p class="kicker">START HERE / 汉字 BPL 的五个站</p>
      <p class="sitesLead">想先学汉字 BPL，从这五个站进去。每站给两条链接：<b>域名版</b>好记，<b>IP 版</b>现在就能打开——域名还在备案审核，暂时会打不开，等备案下来两条都能用。</p>
    </div>
    <div class="siteGrid">
      <article class="site">
        <span class="siteNo">01 · DOT FIELD</span>
        <h3>点阵花园</h3>
        <p>一行 BPL 代码画出一幅点阵图——涟漪、素数、干涉、螺旋；点开一层层拆开讲每个符号在干什么。</p>
        <div class="siteLinks">
          <a class="siteLink" href="http://dot.hanzibpl.com/" target="_blank" rel="noopener noreferrer"><span class="kl">域名</span>dot.hanzibpl.com</a>
          <a class="siteLink ip" href="http://139.196.93.152:8770/" target="_blank" rel="noopener noreferrer"><span class="kl">IP</span>139.196.93.152:8770</a>
        </div>
      </article>
      <article class="site">
        <span class="siteNo">02 · GLYPH TRAINER</span>
        <h3>汉字字形卡</h3>
        <p>像 Anki 一样一天十张卡，学会汉字 BPL 的一百个字形；一个点是单目、两个点是双目，答对往上加一格。</p>
        <div class="siteLinks">
          <a class="siteLink" href="http://anki.hanzibpl.com/" target="_blank" rel="noopener noreferrer"><span class="kl">域名</span>anki.hanzibpl.com</a>
          <a class="siteLink ip" href="http://139.196.93.152:8793/" target="_blank" rel="noopener noreferrer"><span class="kl">IP</span>139.196.93.152:8793</a>
        </div>
      </article>
      <article class="site">
        <span class="siteNo">03 · ARRAY FORGE</span>
        <h3>Array Forge · 数组熔炉</h3>
        <p>3D 解谜游戏：数组是发光的塔，字形是你的工具，写一行真的 BPL 把它填满；一百零一个符号，每个都有一关。</p>
        <div class="siteLinks">
          <a class="siteLink" href="http://3d.hanzibpl.com/" target="_blank" rel="noopener noreferrer"><span class="kl">域名</span>3d.hanzibpl.com</a>
          <a class="siteLink ip" href="http://139.196.93.152:8792/" target="_blank" rel="noopener noreferrer"><span class="kl">IP</span>139.196.93.152:8792</a>
        </div>
      </article>
      <article class="site">
        <span class="siteNo">04 · LEARNING SITE</span>
        <h3>Learning Site · 学习资料库</h3>
        <p>两百七十七篇 Markdown 资料的总目录：算术入门、G9 教材、官方文档、算子手册、学习记录、FAQ，每页顶部带代码搜索。</p>
        <div class="siteLinks">
          <a class="siteLink" href="http://learn.hanzibpl.com/" target="_blank" rel="noopener noreferrer"><span class="kl">域名</span>learn.hanzibpl.com</a>
          <a class="siteLink ip" href="http://139.196.93.152:8767/" target="_blank" rel="noopener noreferrer"><span class="kl">IP</span>139.196.93.152:8767</a>
        </div>
      </article>
      <article class="site">
        <span class="siteNo">05 · ADVENT OF CODE</span>
        <h3>Advent of Code · 汉字 BPL</h3>
        <p>我自己的 AoC 解题笔记本：题目工作台、数据面板、动画、Study 对话，用 BPL 真刀真枪解每年的题。</p>
        <div class="siteLinks">
          <a class="siteLink" href="http://hanzibpl.com/" target="_blank" rel="noopener noreferrer"><span class="kl">域名</span>hanzibpl.com</a>
          <a class="siteLink ip" href="http://139.196.93.152/" target="_blank" rel="noopener noreferrer"><span class="kl">IP</span>139.196.93.152</a>
        </div>
      </article>
    </div>
  </section>

  <p class="lead">下面是这本分享库本身：一篇 Advent of Code 是一个 section；下面挂着我在这篇里做过、并且分享出去的 Experiment 代码块。点 AoC 标题打开这篇关卡，点实验名字只打开那一格代码。</p>
  <div class="stats" id="stats"></div>

  <div class="hostBar">
    <span class="label">用哪个站点打开</span>
    <div class="hostPills" id="hostPills">
      <button type="button" data-host="auto">跟随当前</button>
      <button type="button" data-host="local">本地</button>
      <button type="button" data-host="pages">GitHub Pages</button>
      <button type="button" data-host="aliyun">阿里云</button>
    </div>
    <p class="hint">现在：<b id="hostNow">—</b>；所有链接都指向这个站点的同一个 <code>?share=</code>，内容不会复制成三份。</p>
  </div>

  <div id="groups"></div>

  <div class="rule"></div>
  <p class="foot">
    生成自 <code>__SOURCE__</code> · __GENERATED__<br>
    分享库更新后，在源码目录里用 <code>python3 deploy/build_share_page.py --write-back</code> 重跑一次即可刷新这一页；归属靠 Experiment 的 <code>aoc</code> 字段，缺了会拿 <code>expUid</code> 去关卡文件里找。
  </p>
</div>

<script>
const SHARE_DATA = __DATA__;

const HOSTS = {
  local: 'http://localhost:8792/',
  pages: 'https://embracelife.github.io/aoc-hanzi-bpl/',
  aliyun: 'http://139.196.93.152/',
};
let hostMode = 'auto';

function autoBase(){
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  u.pathname = u.pathname.replace(/[^\\/]*$/, '');
  if(!u.pathname.endsWith('/')) u.pathname += '/';
  return u.href;
}
function baseUrl(){
  if(hostMode === 'auto') return autoBase();
  return HOSTS[hostMode] || autoBase();
}
function hostLabel(){
  const base = baseUrl();
  if(/^(localhost|127\\.0\\.0\\.1)/.test(new URL(base).host)) return '本地 localhost';
  if(/github\\.io$/.test(new URL(base).host)) return 'GitHub Pages';
  if(/^139\\.196\\.93\\.152/.test(new URL(base).host)) return '阿里云';
  return new URL(base).host;
}
function shareLink(id, provider){
  const p = String(provider || 'github');
  return baseUrl() + '?share=' + encodeURIComponent(String(id || '')) + (p !== 'github' ? '&provider=' + encodeURIComponent(p) : '');
}
function esc(s){
  return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function fmtTime(iso){
  if(!iso) return '';
  const d = new Date(iso);
  if(isNaN(d.getTime())) return '';
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function dayBadge(aoc){
  const m = String(aoc.title || '').match(/Day\\s*(\\d+)/i);
  if(m) return 'DAY ' + m[1];
  return aoc.no ? 'NO.' + aoc.no : 'AOC';
}

function renderStats(){
  const g = SHARE_DATA.groups || [];
  const exps = g.reduce((n, x) => n + (x.experiments || []).length, 0);
  const orphans = (SHARE_DATA.orphans || []).length;
  const el = document.getElementById('stats');
  el.innerHTML = [
    `<span class="stat"><b>${g.length}</b> 篇 AoC</span>`,
    `<span class="stat"><b>${exps}</b> 个分享的 Experiment</span>`,
    orphans ? `<span class="stat"><b>${orphans}</b> 个还没归到 AoC</span>` : '',
    `<span class="stat">更新 <b>${esc(fmtTime(SHARE_DATA.latest) || '—')}</b></span>`,
  ].filter(Boolean).join('');
}

function expItem(entry, aocTitle){
  const provider = entry.provider || 'github';
  const when = fmtTime(entry.updated || entry.created);
  const gist = provider === 'gitee' ? ('Gitee ' + String(entry.id || '')) : ('Gist ' + String(entry.id || '').slice(0, 8));
  const belong = aocTitle ? `<span class="belong">隶属 ${esc(aocTitle)}</span><span class="dot">·</span>` : '';
  return `<li>`
    + `<a class="expName" href="${esc(shareLink(entry.id, provider))}">${esc(entry.title || entry.name || '未命名实验')}</a>`
    + `<div class="expMeta">`
    + `<span>Experiment</span><span class="dot">·</span>`
    + `<span>代码块「${esc(entry.title || '未命名')}」</span><span class="dot">·</span>`
    + belong
    + `<span>${esc(when)}</span><span class="dot">·</span>`
    + `<a href="${esc(entry.gistUrl || '#')}" target="_blank" rel="noopener noreferrer">${esc(gist)}</a>`
    + `</div></li>`;
}

function renderGroups(){
  const box = document.getElementById('groups');
  const parts = [];
  for(const group of (SHARE_DATA.groups || [])){
    const aoc = group.aoc || {};
    const level = group.level;
    const head = level
      ? `<a href="${esc(shareLink(level.id, level.provider))}">${esc(aoc.title)}</a>`
      : esc(aoc.title);
    const meta = [
      level ? '点 AoC 标题打开这篇关卡' : '这篇关卡还没分享，只有实验',
      `${(group.experiments || []).length} 个 Experiment`,
    ].join(' · ');
    parts.push(`<section class="aoc">`
      + `<div class="aocHead"><span class="day">${esc(dayBadge(aoc))}</span><h2>${head}</h2></div>`
      + `<p class="aocMeta">${esc(meta)}</p>`
      + (group.experiments && group.experiments.length
          ? `<ul class="exp">${group.experiments.map(x => expItem(x, aoc.short || aoc.title)).join('')}</ul>`
          : `<p class="empty">这一篇还没有分享的 Experiment。</p>`)
      + `</section>`);
  }
  if((SHARE_DATA.orphans || []).length){
    parts.push(`<section class="aoc">`
      + `<div class="aocHead"><span class="day">未归属</span><h2>还没归到 AoC 的实验</h2></div>`
      + `<p class="aocMeta">这些分享记录里没有 aoc 字段，也没在关卡文件里找到 expUid；补上归属后会移到对应 AoC 下面。</p>`
      + `<ul class="exp">${SHARE_DATA.orphans.map(x => expItem(x, '')).join('')}</ul>`
      + `</section>`);
  }
  if(!parts.length){
    parts.push(`<p class="empty">分享库还是空的：在解题页里分享一篇关卡或一个 Experiment，重新生成这一页即可。</p>`);
  }
  box.innerHTML = parts.join('');
  document.getElementById('hostNow').textContent = hostLabel() + '（' + baseUrl() + '）';
}

function paintHostPills(){
  document.querySelectorAll('#hostPills button').forEach(btn => {
    btn.classList.toggle('on', btn.dataset.host === hostMode);
  });
}

document.getElementById('hostPills').addEventListener('click', ev => {
  const btn = ev.target.closest('button[data-host]');
  if(!btn) return;
  hostMode = btn.dataset.host;
  paintHostPills();
  renderGroups();
});

paintHostPills();
renderStats();
renderGroups();
</script>
</body>
</html>
"""


def render(payload: dict, source_name: str) -> str:
    data = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    data = data.replace("</", "<\\/")
    generated = datetime.now().strftime("%Y-%m-%d %H:%M")
    return (PAGE
            .replace("__DATA__", data)
            .replace("__SOURCE__", esc(source_name))
            .replace("__GENERATED__", generated))


def latest_json() -> Path:
    files = sorted(ROOT.glob("user_levels/aoc-share-library-*.json"))
    if not files:
        raise SystemExit("找不到 user_levels/aoc-share-library-*.json；用 --json 指定。")
    return files[-1]


def main() -> int:
    ap = argparse.ArgumentParser(description="从分享库 JSON 生成按 AoC 分组的 share.html")
    ap.add_argument("--json", type=Path, help="分享库 JSON 路径；默认取最新一份")
    ap.add_argument("--levels", type=Path, default=LEVELS_DIR, help="关卡文件夹（用来补 aoc 归属）")
    ap.add_argument("--aoc-map", type=Path, default=ROOT / "user_levels" / "share-library-aoc.json",
                    help="手工归属表（标题或分享 id → aoc）")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT, help="输出的 html 路径")
    ap.add_argument("--write-back", action="store_true", help="把补上的 aoc 字段写回 JSON")
    ap.add_argument("--dry-run", action="store_true", help="只打印分组，不写任何文件")
    args = ap.parse_args()

    path = args.json or latest_json()
    raw = json.loads(path.read_text(encoding="utf-8"))
    entries = raw.get("entries") if isinstance(raw, dict) else raw
    if not isinstance(entries, list):
        raise SystemExit(f"{path} 不是分享库：缺少 entries 数组。")

    levels = read_levels(args.levels)
    aoc_map = load_aoc_map(args.aoc_map)
    groups, orphans, filled = build_groups(entries, levels, aoc_map)

    latest = ""
    for entry in entries:
        stamp = str(entry.get("updated") or entry.get("created") or "")
        if stamp > latest:
            latest = stamp

    payload = {
        "schema": "aoc.sharePage.v1",
        "generatedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "source": path.name,
        "latest": latest,
        "groups": groups,
        "orphans": orphans,
    }

    print(f"分享库：{path.name}，{len(entries)} 条记录")
    print(f"关卡：{len(levels)} 篇；补上归属：{filled} 条；未归属：{len(orphans)} 条")
    for group in groups:
        lv = "有共享关卡" if group["level"] else "无共享关卡"
        print(f"  · {group['aoc']['title']}（{lv}）：{len(group['experiments'])} 个实验")
        for exp in group["experiments"]:
            print(f"      - {exp.get('title')}  {exp.get('id', '')[:8]}")
    for exp in orphans:
        print(f"  ? {exp.get('title')}  {exp.get('docId', '')}")

    if args.dry_run:
        return 0

    if args.write_back and filled:
        if isinstance(raw, dict):
            raw["entries"] = entries
        else:
            raw = entries
        path.write_text(json.dumps(raw, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"已把 {filled} 条 aoc 归属写回 {path.name}")

    args.out.write_text(render(payload, path.name), encoding="utf-8")
    print(f"已生成 {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

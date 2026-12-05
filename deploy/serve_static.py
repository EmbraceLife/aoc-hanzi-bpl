#!/usr/bin/env python3
"""Advent of Code · 汉字 BPL 的静态服务（本地与阿里云通用）。

和 `python3 -m http.server` 的差别只有两点，但都关键：
  1. 统一发 Cache-Control: no-store —— 换了行情、换了页面，刷新一定拿新文件。
  2. 补 .wasm / .json / .js 的 MIME —— bpl-core.wasm 要按 application/wasm 发，
     否则部分浏览器会拒绝流式编译（页面能开，BPL 起不来）。

用法：
    python3 deploy/serve_static.py 8791 .        # 本地
    python3 deploy/serve_static.py 8793 /www/wwwroot/advent_of_code   # 云端
"""
import json
import io
import csv
import ipaddress
import time
import urllib.error
import urllib.request
import mimetypes
import os
import re
import subprocess
import sys
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

try:
    import duckdb
except Exception:
    duckdb = None

mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("font/woff2", ".woff2")

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8791
ROOT = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else os.getcwd()

# 显式存储模式：本地默认 local；云端部署时必须设置 AOC_STORAGE_MODE=cloud。
# 不靠域名、端口或 User-Agent 猜，部署方写清楚才启动。
AOC_STORAGE_MODE = os.environ.get("AOC_STORAGE_MODE", "local").strip().lower()
if AOC_STORAGE_MODE not in {"local", "cloud"}:
    raise SystemExit("AOC_STORAGE_MODE 只能是 local 或 cloud，当前是：" + repr(AOC_STORAGE_MODE))
CLOUD_MODE = AOC_STORAGE_MODE == "cloud"
SERVER_WRITE_PATHS = {"/study/save", "/aoc/study/new", "/aoc/problem/save", "/aoc/fetch", "/aoc/share-library"}

# AoC 题目库放在网页根目录之外；默认 ~/aoc_work，避免 input 被静态服务公开。
AOC_WORK_DIR = Path(os.path.expanduser(os.environ.get("AOC_WORK_DIR", str(Path(ROOT) / "problem_library"))))
AOC_DATA_TAGS = {"AoC 样例", "AoC 输入", "AoC 数据"}


def _aoc_md_fence(text):
    """选一个比正文里最长反引号串更长的 fence，避免 input 里的 ``` 提前结束。"""
    runs = [len(m.group(0)) for m in re.finditer(r"`+", text or "")]
    return "`" * max(3, (max(runs) + 1) if runs else 3)


def _aoc_front_scalar(value):
    """front matter 的值用 JSON 字符串，中文、冒号、引号都不会破坏解析。"""
    return json.dumps(str(value or ""), ensure_ascii=False)


def _aoc_front_value(raw):
    raw = raw.strip()
    if not raw:
        return ""
    try:
        value = json.loads(raw)
        return "" if value is None else str(value)
    except Exception:
        return raw.strip('"').strip("'")


def _aoc_serialize_problem(problem):
    """把一个题目对象写成人类可读、页面又能无损读回的 Markdown。"""
    year, day = int(problem["year"]), int(problem["day"])
    title = str(problem.get("title") or f"{year} Day {day}")
    statement = str(problem.get("statement") or "").strip()
    statement2 = str(problem.get("statement2") or "").strip()
    sample = str(problem.get("sample") or "")
    input_data = str(problem.get("input") or "")
    code = problem.get("code") if isinstance(problem.get("code"), list) else []
    updated = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    front = "\n".join([
        "---",
        f"year: {year}",
        f"day: {day}",
        f"url: {_aoc_front_scalar(problem.get('url'))}",
        f"title: {_aoc_front_scalar(title)}",
        f"sample_var: {_aoc_front_scalar(problem.get('sample_var') or 's')}",
        f"sample_mode: {_aoc_front_scalar(problem.get('sample_mode') or 'lines')}",
        f"input_var: {_aoc_front_scalar(problem.get('input_var') or 'd')}",
        f"input_mode: {_aoc_front_scalar(problem.get('input_mode') or 'lines')}",
        f"sample_answer: {_aoc_front_scalar(problem.get('sample_answer'))}",
        f"input_answer: {_aoc_front_scalar(problem.get('input_answer'))}",
        f"updated: {_aoc_front_scalar(updated)}",
        "---",
    ])
    sf = _aoc_md_fence(sample)
    inf = _aoc_md_fence(input_data)
    code_json = json.dumps(code, ensure_ascii=False, indent=2)
    cf = _aoc_md_fence(code_json)
    return f"""{front}

# {year} Day {day} · {title}

## 中文题面

<!-- AOC:STATEMENT -->
{statement}
<!-- /AOC:STATEMENT -->

## 第二问题面

<!-- AOC:STATEMENT2 -->
{statement2}
<!-- /AOC:STATEMENT2 -->

## 样例数据（{problem.get('sample_var') or 's'}）

<!-- AOC:SAMPLE -->
{sf}text
{sample}
{sf}
<!-- /AOC:SAMPLE -->

## 完整输入（{problem.get('input_var') or 'd'}）

<!-- AOC:INPUT -->
{inf}text
{input_data}
{inf}
<!-- /AOC:INPUT -->

## 代码（页面恢复用）

<!-- AOC:CODE -->
{cf}json
{code_json}
{cf}
<!-- /AOC:CODE -->
"""


def _aoc_extract_between(text, marker):
    start = f"<!-- AOC:{marker} -->"
    end = f"<!-- /AOC:{marker} -->"
    i = text.find(start)
    if i < 0:
        return ""
    i += len(start)
    j = text.find(end, i)
    if j < 0:
        return ""
    return text[i:j].strip("\n")


def _aoc_unfence(block):
    block = (block or "").strip("\n")
    lines = block.split("\n")
    if len(lines) >= 2 and lines[0].strip().startswith("```") and lines[-1].strip().startswith("```"):
        return "\n".join(lines[1:-1])
    return block


def _aoc_parse_problem(text):
    """读回 `_aoc_serialize_problem` 写的 Markdown；坏文件返回空题目而不是崩服务。"""
    m = re.match(r"^---\n(.*?)\n---\n", text or "", re.S)
    if not m:
        raise ValueError("缺少 front matter")
    meta = {}
    for line in m.group(1).splitlines():
        key, sep, value = line.partition(":")
        if sep:
            meta[key.strip()] = _aoc_front_value(value)
    try:
        year, day = int(meta.get("year")), int(meta.get("day"))
    except Exception:
        raise ValueError("front matter 缺少 year/day")
    if not (1 <= year <= 9999 and 1 <= day <= 999):
        raise ValueError("year/day 不合法（年份 1–9999，题号 1–999）")
    statement = _aoc_extract_between(text, "STATEMENT")
    statement2 = _aoc_extract_between(text, "STATEMENT2")
    sample = _aoc_unfence(_aoc_extract_between(text, "SAMPLE"))
    input_data = _aoc_unfence(_aoc_extract_between(text, "INPUT"))
    code_raw = _aoc_extract_between(text, "CODE")
    code_block = _aoc_unfence(code_raw)
    try:
        code = json.loads(code_block) if code_block.strip() else []
    except Exception:
        code = []
    if not isinstance(code, list):
        code = []
    title = meta.get("title") or ""
    if not title:
        tm = re.search(r"^#\s+\d{4}\s+Day\s+\d+\s*·\s*(.+)$", text, re.M)
        title = tm.group(1).strip() if tm else f"{year} Day {day}"
    return {
        "year": year,
        "day": day,
        "url": meta.get("url", ""),
        "title": title,
        "statement": statement,
        "statement2": statement2,
        "sample": sample,
        "sample_var": meta.get("sample_var") or "s",
        "sample_mode": meta.get("sample_mode") or "lines",
        "input": input_data,
        "input_var": meta.get("input_var") or "d",
        "input_mode": meta.get("input_mode") or "lines",
        "sample_answer": meta.get("sample_answer", ""),
        "input_answer": meta.get("input_answer", ""),
        "updated": meta.get("updated", ""),
        "code": code,
    }


def _aoc_problem_path(year, day):
    return AOC_WORK_DIR / f"{int(year)}" / f"{int(day):02d}.md"




# ── DeepSeek / SQL 学习页的服务端小工具 ──────────────────────────────
DEEPSEEK_MODEL = os.environ.get("DEEPSEEK_MODEL", "deepseek-flash")
try:
    DEEPSEEK_MAX_TOKENS = max(1000, min(int(os.environ.get("DEEPSEEK_MAX_TOKENS", "4096")), 8192))
except ValueError:
    DEEPSEEK_MAX_TOKENS = 4096
_CATALOG_CACHE = {"at": 0.0, "text": ""}
_KEY_CACHE = {"value": None, "checked": 0.0}


def _deepseek_key():
    """优先环境变量；macOS 再从登录钥匙串读，避免每次开终端都 export。

    钥匙串服务名固定为 bpl-series-deepseek（可用 DEEPSEEK_KEYCHAIN_SERVICE 改）。
    这里只把值留在进程内存，不打印、不写日志；空值缓存 30 秒，避免反复弹钥匙串。
    """
    key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
    if key:
        return key
    if _KEY_CACHE["value"]:
        return _KEY_CACHE["value"]
    if time.time() - _KEY_CACHE["checked"] < 30:
        return ""
    _KEY_CACHE["checked"] = time.time()
    if sys.platform == "darwin":
        service = os.environ.get("DEEPSEEK_KEYCHAIN_SERVICE", "bpl-series-deepseek")
        account = os.environ.get("USER", "")
        try:
            out = subprocess.run(
                ["security", "find-generic-password", "-a", account, "-s", service, "-w"],
                capture_output=True, text=True, timeout=6,
            )
            if out.returncode == 0:
                key = out.stdout.strip()
        except Exception:
            key = ""
    if key:
        _KEY_CACHE["value"] = key
    return key


def _deepseek_endpoint():
    base = os.environ.get("DEEPSEEK_BASE_URL", "https://api.deepseek.com").rstrip("/")
    if base.endswith("/chat/completions"):
        return base
    return base + "/chat/completions"


def _strip_code_fence(text):
    text = str(text or "").strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    return text


def _json_from_text(text):
    text = _strip_code_fence(text)
    try:
        return json.loads(text)
    except Exception:
        start, end = text.find("{"), text.rfind("}")
        if start >= 0 and end > start:
            return json.loads(text[start:end + 1])
        raise


def _sql_problem(sql):
    """返回 SQL 的问题描述；没问题返回 None。和 /api/duck/query 的口径一致。"""
    sql = str(sql or "").strip()
    if not sql:
        return "SQL 不能为空"
    clean = sql[:-1].rstrip() if sql.endswith(";") else sql
    if ";" in clean or not re.match(r"^(select|with)\b", clean, re.I):
        return "只允许一条 SELECT / WITH 查询"
    lowered = clean.lower()
    banned = ("insert ", "update ", "delete ", "drop ", "create ", "alter ",
              "attach ", "detach ", "copy ", "export ", "install ", "load ",
              "pragma ", "set ", "call ", "read_csv", "read_json", "read_parquet",
              "glob(", "httpfs", "s3://")
    for word in banned:
        if word in lowered:
            return f"SQL 里不能出现 {word.strip()}；请通过 t1/t2 这些视图读取数据"
    if re.search(r"\b(from|join)\s*'", lowered):
        return "不能直接 FROM '文件路径'；请把路径放进数据入口 t1–t4"
    if re.search(r"'[^']*\.(csv|json|parquet)'", lowered):
        return "SQL 里不能出现 CSV/JSON/Parquet 文件路径；请把路径放进数据入口 t1–t4"
    return None


def _csv_header(path):
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            return next(csv.reader(f))
    except Exception:
        return []


def _page_context():
    """每次请求都注入的“页面契约”：模型必须知道用户正在哪张页面、结果会被怎么用。"""
    return """【页面契约：SQL 学习 · 第五个主视图】
用户不是在通用 SQL 编辑器里写代码，而是在这张页面上用中文描述需求。页面流程是：
1. 用户输入自然语言问题；你根据服务端的数据地图选 1–4 个数据入口，并写一条只读 SQL。
2. 页面把数据入口展开成 t1/t2/t3/t4 视图；SQL 只能引用这些视图，不能直接读文件。
3. 页面执行 SQL，把结果渲染成表格；用户可以改 SQL 再跑、下载 CSV，或把结果送进 BPL 学习页。
4. 页面最多 4 个入口；一个入口可以是单文件、整个文件夹或通配符。文件夹入口会自动展开，适合按月/按标的分组。
5. 页面默认只展示前 200 行，但后端最多允许 20000 行；SQL 里请写 LIMIT 200（需要更多时再放大）。
6. 用户可能给“当前 SQL + 当前入口 + 上一轮结果的列/行数/样例”，用来让你在已有结果上改，而不是从零重写。
7. 你返回的 sources 必须是数据地图里真实存在的路径；SQL 必须能直接在这张页面跑通，列名尽量用数据里的原名，日期列要可读。
8. 如果现有数据回答不了，不要编造文件或列；返回空 sources/sql 和中文解释，告诉用户缺什么数据。
"""


def _catalog_context():
    """给 DeepSeek 的“数据地图”：目录、文件数量、列名、限制。

    这里刻意不列出 26,576 个合约文件名——模型只需要知道“去哪一类目录找”，
    真实文件由服务端在 _source_glob 里展开。这样提示词短、选路径也稳。
    """
    now = time.time()
    if _CATALOG_CACHE["text"] and now - _CATALOG_CACHE["at"] < 30:
        return _CATALOG_CACHE["text"]
    root = Path(ROOT) / "data_csv"
    lines = ["数据根目录：data_csv/（另有 data_json/，但不是首选）", ""]
    if not root.is_dir():
        return "data_csv/ 不存在"

    # 顶层行情文件
    price_files = sorted(p.name for p in root.glob("*.csv"))
    if price_files:
        lines.append("一、顶层行情 CSV（一行 = 一个交易日）：" + ", ".join(price_files))
        for name in price_files[:2]:
            h = _csv_header(root / name)
            if h:
                lines.append(f"    示例列（{name}）：" + ", ".join(h))
        lines.append("")

    # 期权目录
    opt = root / "options"
    if opt.is_dir():
        lines.append("二、期权数据目录：")
        agg = opt / "aggregate"
        if agg.is_dir():
            names = sorted(p.name for p in agg.glob("*.csv"))
            h = _csv_header(agg / names[0]) if names else []
            lines.append(f"  · options/aggregate/：{len(names)} 个文件，每个标的一个日汇总表。")
            lines.append("    路径示例：data_csv/options/aggregate/510300.csv")
            lines.append("    列：" + ", ".join(h))
        pano = opt / "panorama.csv"
        if pano.is_file():
            h = _csv_header(pano)
            lines.append("  · options/panorama.csv：最新一天的全部期权快照（多标的、多到期日、多行权价）。")
            lines.append("    列：" + ", ".join(h))
        chains = opt / "chains"
        if chains.is_dir():
            names = sorted(p.name for p in chains.glob('*.csv'))
            h = _csv_header(chains / names[-1]) if names else []
            lines.append(f"  · options/chains/：{len(names)} 个按交易日拆开的全合约快照，文件名是日期（如 2026-11-16.csv）。")
            lines.append("    用途：查某一天所有到期日、所有行权价的完整期权链；不是按标的拆的。")
            lines.append("    列：" + ", ".join(h))

        underlying = opt / "underlying"
        if underlying.is_dir():
            names = sorted(p.name for p in underlying.glob('*.csv'))
            h = _csv_header(underlying / names[0]) if names else []
            lines.append(f"  · options/underlying/：{len(names)} 个标的日线，文件名是标的代码（如 510300.csv）。")
            lines.append("    用途：给期权数据补标的价格（spot / close），算虚值程度和涨跌幅。")
            lines.append("    列：" + ", ".join(h))

        old_hist = opt / "history"
        if old_hist.is_dir():
            names = sorted(p.name for p in old_hist.glob('*.csv'))
            h = _csv_header(old_hist / names[0]) if names else []
            lines.append(f"  · options/history/：{len(names)} 个较早的按标的历史表（code,name,snapshot,spot,expiry,strike,date,call,put）。")
            lines.append("    用途：看单个标的跨月份的 call/put 持仓；比 history_months 更老、更扁。")
            lines.append("    列：" + ", ".join(h))

        hist_index = opt / "history_index"
        if hist_index.is_dir():
            names = sorted(p.name for p in hist_index.glob('*.csv'))
            h = _csv_header(hist_index / names[0]) if names else []
            lines.append(f"  · options/history_index/：{len(names)} 个月份文件索引。")
            lines.append("    用途：先查索引，知道某个标的/某个月份对应哪个 file、series 和 strikes，再去 history_months 取数。")
            lines.append("    列：" + ", ".join(h))

        hist = opt / "history_months"
        if hist.is_dir():
            groups = []
            for child in sorted(hist.iterdir()):
                if child.is_dir():
                    groups.append(f"{child.name}({len(list(child.glob('*.csv')))}个)")
            lines.append("  · options/history_months/<标的>/：按月到期日拆开的持仓历史。")
            lines.append("    标的分组：" + ", ".join(groups))
            lines.append("    路径示例：data_csv/options/history_months/510300（整个文件夹，约几十个文件）")
            sample = next(hist.rglob("*.csv"), None)
            if sample:
                h = _csv_header(sample)
                lines.append("    列：" + ", ".join(h))
        by_u = root / "contracts_by_underlying"
        if by_u.is_dir():
            names = sorted(p.name for p in by_u.glob("*.csv"))
            lines.append(f"  · contracts_by_underlying/：{len(names)} 个长表，一行 = 某天某张合约。")
            lines.append("    文件：" + ", ".join(names))
            if names:
                h = _csv_header(by_u / names[0])
                lines.append("    列：" + ", ".join(h))
            lines.append("    路径示例：data_csv/contracts_by_underlying/510300.csv")
        contracts = opt / "contracts"
        if contracts.is_dir():
            n = sum(1 for _ in contracts.glob("*.csv"))
            lines.append(f"  · options/contracts/：{n} 个单合约文件。注意：服务端一个入口最多展开 2000 个文件；")
            lines.append("    不要整目录选它。要查单合约，请用 contracts_by_underlying 长表并按 code 过滤。")
        lines.append("")

    lines.append("三、data_json/ 说明：")
    lines.append("  · data_json/ 是同一批数据的 JSON 镜像，页面默认优先用 data_csv/。")
    lines.append("  · 只有当 data_csv/ 没有对应表、或用户明确要 JSON 时，才选 data_json/。")
    lines.append("")
    lines.append("四、查询约束：")
    lines.append("  · 每次最多 4 个数据入口；每个入口可以是单文件、文件夹或通配符。")
    lines.append("  · 入口会在 SQL 里变成 t1/t2/t3/t4。SQL 用 SELECT 或 WITH，只读，不能 read_csv。")
    lines.append("  · 默认只返回前 200 行（LIMIT 200）；需要更多时最多 20000 行。")
    lines.append("  · 日期是 'YYYY-MM-DD' 文本；到期日是 'YYYYMMDD' 或整数。")
    text = "\n".join(lines)
    _CATALOG_CACHE.update({"at": now, "text": text})
    return text


def _local_plan(question, current_sources=None):
    """没有 DeepSeek 时的兜底：按关键词选一个安全、能直接跑的示例。"""
    q = str(question or "").lower()
    code_match = re.search(r"(510300|510050|588000|588080|159915|159919|000016|000300|000852)", q)
    code = code_match.group(1) if code_match else "510300"
    root = Path(ROOT)
    def exists(rel):
        return (root / rel).exists()

    # 明确的“最新全景 / 微笑 / 快照”
    if any(k in q for k in ("全景", "微笑", "最新", "快照", "所有合约")):
        rel = "data_csv/options/panorama.csv"
        sql = ("SELECT underlying, underlying_name, spot, snapshot, expiry, dte, cp, strike, oi, volume, close, contract_code\n"
               f"FROM t1\nWHERE underlying = '{code}'\nORDER BY expiry, cp, strike\nLIMIT 200")
        return {
            "title": f"{code} 最新期权全景",
            "sql": sql,
            "sources": [rel],
            "explanation": "读取最新一天的期权快照，按到期日、call/put 和行权价排序。",
            "mode": "local",
        }

    # 每日总持仓 / 情绪
    if any(k in q for k in ("每日", "总持仓", "情绪", "变化", "aggregate")):
        rel = f"data_csv/options/aggregate/{code}.csv"
        if exists(rel):
            sql = ("SELECT *\nFROM t1\nORDER BY date DESC\nLIMIT 400")
            return {
                "title": f"{code} 每日 call/put 总持仓",
                "sql": sql,
                "sources": [rel],
                "explanation": "读取按日汇总的 call/put 成交量与持仓量，适合先看情绪和变化。",
                "mode": "local",
            }

    # 按到期月拆开的持仓历史
    if any(k in q for k in ("月份", "到期", "横截面", "行权价", "strike", "持仓轨迹")):
        rel = f"data_csv/options/history_months/{code}"
        if exists(rel):
            sql = ("SELECT code, expiry, strike, date, call, put\nFROM t1\nORDER BY date DESC, expiry, strike\nLIMIT 400")
            return {
                "title": f"{code} 分月持仓历史",
                "sql": sql,
                "sources": [rel],
                "explanation": "读取按月到期日拆开的 call/put 持仓表；一个文件夹就覆盖很多个月份。",
                "mode": "local",
            }

    # 优先用长表；没有长表就退回分月持仓
    long_rel = f"data_csv/contracts_by_underlying/{code}.csv"
    if exists(long_rel) and any(k in q for k in ("合约", "持仓", "oi", "期权", "contract")):
        sql = ("SELECT date, code, expiry, strike, cp, oi, volume, close, spot, dte, moneyness\n"
               "FROM t1\nORDER BY date DESC, expiry, strike\nLIMIT 400")
        return {
            "title": f"{code} 合约长表",
            "sql": sql,
            "sources": [long_rel],
            "explanation": "读取按“某天某张合约”整理的长表；之后可以在 SQL 里按日期、到期日、行权价筛。",
            "mode": "local",
        }

    # 价格
    price_rel = f"data_csv/sh{code}.csv"
    if exists(price_rel) and any(k in q for k in ("价格", "日线", "指数", "行情")):
        sql = "SELECT *\nFROM t1\nORDER BY date DESC\nLIMIT 400"
        return {
            "title": f"{code} 历史价格",
            "sql": sql,
            "sources": [price_rel],
            "explanation": "读取标的的日线价格。",
            "mode": "local",
        }

    # 最终兜底：510300 长表
    fallback = "data_csv/contracts_by_underlying/510300.csv"
    sql = "SELECT *\nFROM t1\nLIMIT 200"
    return {
        "title": "510300 合约长表（示例）",
        "sql": sql,
        "sources": [fallback],
        "explanation": "先给你一张能跑通的示例；把问题写得更具体，我就能换成更合适的表和 SQL。",
        "mode": "local",
    }


def _deepseek_plan(question, current_sql, current_sources, result_meta, history):
    key = _deepseek_key()
    if not key:
        return None
    catalog = _catalog_context()
    page = _page_context()
    system = f"""你是 BPL Series 的 DuckDB 查询规划师。
你的任务：把用户的中文问题变成一条可执行的只读 SQL，并选出最少、最合适的数据入口。

{page}

可用数据地图：
{catalog}

规则：
1. 只返回 JSON，不要 Markdown，不要解释性前后缀。
2. JSON 字段：title（短标题）、sources（1 到 4 个路径字符串）、sql（一条 SELECT/WITH）、explanation（中文，说明选了哪些表、怎么算的）、warnings（可选字符串数组）。
3. sources 必须是数据地图里出现过的真实路径；可以是单个文件、文件夹（例如 data_csv/options/history_months/510300）或通配符。
4. SQL 只能引用 sources 对应的 t1/t2/t3/t4 视图；不要写 read_csv、read_json、CREATE、DROP、INSERT、UPDATE、DELETE、ATTACH、COPY、PRAGMA。
5. 不要选择 data_csv/options/contracts 整个目录（文件太多，服务端会拒绝）。
6. 默认 LIMIT 200；需要更多时也不要超过 20000。
7. 日期比较用 'YYYY-MM-DD' 字符串；到期日 expiry 是 'YYYYMMDD' 或整数，注意类型。
8. 如果问题无法用现有数据回答，返回 {{"title":"不能确定","sources":[],"sql":"","explanation":"..."}}。
"""
    user = "用户问题：\n" + str(question or "").strip()
    if current_sql:
        user += "\n\n当前 SQL（用户可能想改它）：\n" + current_sql
    if current_sources:
        user += "\n\n当前数据入口：\n" + "\n".join(str(x) for x in current_sources)
    if result_meta:
        user += "\n\n上一轮结果：" + json.dumps(result_meta, ensure_ascii=False)
    messages = [{"role": "system", "content": system}]
    for item in (history or [])[-6:]:
        if isinstance(item, dict) and item.get("role") in {"user", "assistant"}:
            messages.append({"role": item["role"], "content": str(item.get("content", ""))[:4000]})
    messages.append({"role": "user", "content": user})
    body = json.dumps({
        "model": DEEPSEEK_MODEL,
        "messages": messages,
        "temperature": 0,
        "max_tokens": DEEPSEEK_MAX_TOKENS,
        "response_format": {"type": "json_object"},
    }, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        _deepseek_endpoint(),
        data=body,
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + key,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as resp:
            raw = resp.read().decode("utf-8", "replace")
        data = json.loads(raw)
        choice = (data.get("choices") or [{}])[0]
        content = (choice.get("message") or {}).get("content") or ""
        finish = choice.get("finish_reason") or ""
        if finish == "length":
            return {"__error__": (
                f"DeepSeek 输出被 max_tokens={DEEPSEEK_MAX_TOKENS} 截断，"
                "JSON 不完整；请把问题拆小或提高 DEEPSEEK_MAX_TOKENS"
            )}
        try:
            plan = _json_from_text(content)
        except json.JSONDecodeError as e:
            return {"__error__": (
                f"DeepSeek 返回的 JSON 不完整或格式错误（finish={finish or 'unknown'}，"
                f"长度={len(content)}，{e.msg}）"
            )}
        return plan
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = e.read().decode("utf-8", "replace")[:200]
        except Exception:
            pass
        return {"__error__": f"DeepSeek HTTP {e.code}" + (f"：{detail}" if detail else "")}
    except Exception as e:
        return {"__error__": f"DeepSeek 调用失败：{type(e).__name__}"}


class NoStoreHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def log_message(self, *args):
        pass

    def _json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False, default=str).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _aoc_only_local(self):
        """AoC 输入带账号 session，只允许本机浏览器调用，云端不暴露。"""
        try:
            ip = ipaddress.ip_address(str(self.client_address[0]).split("%")[0])
        except Exception:
            return False
        return ip.is_loopback

    def _aoc_session(self):
        value = os.environ.get("AOC_SESSION", "").strip()
        if value.lower().startswith("session="):
            value = value.split("=", 1)[1].strip()
        return value


    def _handle_aoc_share_library(self, body):
        """把浏览器的分享库落到 user_levels/，并且只留最新一份。

        页面上的「下载分享库」在本机打开时会调这里：直接写进站点目录，
        同时删掉更早的 aoc-share-library-*.json。云端模式已经在 do_POST 里挡掉。
        """
        if not isinstance(body, dict):
            return self._json({"error": "请求体需要是分享库 JSON 对象。"}, 400)
        entries = body.get("entries")
        if not isinstance(entries, list) or not entries:
            return self._json({"error": "分享库 JSON 里没有 entries 数组，或条目为空。"}, 400)
        if len(entries) > 500:
            return self._json({"error": f"分享库条目太多（{len(entries)} 条），不像是备份文件。"}, 400)
        schema = str(body.get("schema") or "")
        if schema and schema != "aoc.shareLibrary.v1":
            return self._json({"error": f"不认识的分享库版本：{schema}"}, 400)
        folder = Path(ROOT) / "user_levels"
        try:
            folder.mkdir(parents=True, exist_ok=True)
            stamp = datetime.now().strftime("%Y%m%d-%H%M")
            target = folder / f"aoc-share-library-{stamp}.json"
            payload = dict(body)
            payload["schema"] = "aoc.shareLibrary.v1"
            payload["savedAt"] = datetime.now().astimezone().isoformat(timespec="seconds")
            tmp = target.with_name(target.name + ".tmp")
            tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            os.replace(tmp, target)
            removed = []
            for old in sorted(folder.glob("aoc-share-library-*.json")):
                if old.name == target.name:
                    continue
                old.unlink(missing_ok=True)
                removed.append(old.name)
        except Exception as e:
            return self._json({"error": f"写入分享库失败：{e}"}, 500)
        return self._json({
            "ok": True,
            "file": target.relative_to(Path(ROOT)).as_posix(),
            "removed": removed,
            "entries": len(entries),
        })

    def _handle_aoc_fetch(self, body):
        """页面只传 year/day；session 只从服务端环境变量读，不返回、不落盘。"""
        if not self._aoc_only_local():
            return self._json({"error": "AoC 取数只允许在本机 127.0.0.1 使用；页面不会接触 session。"}, 403)
        try:
            year = int(body.get("year") or 2025)
            day = int(body.get("day") or 0)
        except (TypeError, ValueError):
            return self._json({"error": "year/day 需要是整数"}, 400)
        if not 2015 <= year <= 2030:
            return self._json({"error": "year 超出范围（2015–2030）"}, 400)
        if not 1 <= day <= 25:
            return self._json({"error": "day 必须是 1–25"}, 400)
        session = self._aoc_session()
        if not session:
            return self._json({
                "error": "服务端没有 AOC_SESSION。请在本机启动服务前的终端里 export AOC_SESSION，然后重启服务。"
            }, 503)
        url = f"https://adventofcode.com/{year}/day/{day}/input"
        req = urllib.request.Request(
            url,
            headers={
                "Cookie": f"session={session}",
                "User-Agent": "bpl-series-aoc/1.0 (local fetch)",
                "Accept": "text/plain",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                if resp.status != 200:
                    hint = ""
                    if resp.status == 202:
                        hint = "（AoC 的 AWS WAF 拦住了命令行取数；请用浏览器下载 .txt。这不是 session 过期。）"
                    return self._json({"error": f"AoC 返回 HTTP {resp.status}{hint}"}, 502)
                text = resp.read().decode("utf-8")
        except urllib.error.HTTPError as exc:
            if exc.code == 202:
                hint = "（AoC 的 AWS WAF 拦住了命令行取数；请用浏览器打开题目输入，保存 .txt 后在本页载入。这不是 session 过期。）"
            elif exc.code in (400, 401, 403):
                hint = "（session 可能过期，或 AoC 拒绝了请求）"
            else:
                hint = ""
            return self._json({"error": f"AoC 取数失败：HTTP {exc.code}{hint}"}, 502)
        except urllib.error.URLError as exc:
            return self._json({"error": f"网络失败：{exc.reason}"}, 502)
        except Exception as exc:
            return self._json({"error": f"AoC 取数失败：{type(exc).__name__}"}, 502)
        return self._json({
            "ok": True,
            "year": year,
            "day": day,
            "text": text,
            "chars": len(text),
            "lines": text.count("\n") + (1 if text else 0),
        })

    def _handle_aoc_problem_list(self):
        """列出 ~/aoc_work 下的本地题目；只给本机页面用。"""
        if not self._aoc_only_local():
            return self._json({"error": "AoC 题目库只允许本机使用。"}, 403)
        items = []
        if AOC_WORK_DIR.is_dir():
            for p in sorted(AOC_WORK_DIR.glob("*/*.md")):
                try:
                    text = p.read_text(encoding="utf-8")
                    m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
                    if not m:
                        continue
                    meta = {}
                    for line in m.group(1).splitlines():
                        key, sep, value = line.partition(":")
                        if sep:
                            meta[key.strip()] = _aoc_front_value(value)
                    year, day = int(meta.get("year")), int(meta.get("day"))
                    if not (1 <= year <= 9999 and 1 <= day <= 999):
                        continue
                    title = meta.get("title") or f"{year} Day {day}"
                    items.append({
                        "year": year,
                        "day": day,
                        "title": title,
                        "url": meta.get("url", ""),
                        "updated": meta.get("updated", ""),
                    })
                except Exception:
                    continue
        items.sort(key=lambda x: (x["year"], x["day"]), reverse=True)
        return self._json({"ok": True, "dir": str(AOC_WORK_DIR), "count": len(items), "items": items})

    def _handle_aoc_problem_load(self, query):
        if not self._aoc_only_local():
            return self._json({"error": "AoC 题目库只允许本机使用。"}, 403)
        try:
            year = int((query.get("year") or [""])[0])
            day = int((query.get("day") or [""])[0])
        except Exception:
            return self._json({"error": "year/day 需要是整数"}, 400)
        if not (1 <= year <= 9999 and 1 <= day <= 999):
            return self._json({"error": "year/day 不合法（年份 1–9999，题号 1–999）"}, 400)
        p = _aoc_problem_path(year, day)
        if not p.is_file():
            return self._json({"error": "这道题还没有保存到本地题目库。"}, 404)
        try:
            problem = _aoc_parse_problem(p.read_text(encoding="utf-8"))
        except Exception as exc:
            return self._json({"error": f"题目文件读不出来：{exc}"}, 422)
        return self._json({"ok": True, "problem": problem})

    def _handle_aoc_problem_save(self, body):
        if not self._aoc_only_local():
            return self._json({"error": "AoC 题目库只允许本机使用。"}, 403)
        raw = body.get("problem") if isinstance(body, dict) else None
        if not isinstance(raw, dict):
            return self._json({"error": "problem 需要是对象"}, 400)
        try:
            year = int(raw.get("year"))
            day = int(raw.get("day"))
        except Exception:
            return self._json({"error": "year/day 需要是整数"}, 400)
        if not (1 <= year <= 9999 and 1 <= day <= 999):
            return self._json({"error": "year/day 不合法（年份 1–9999，题号 1–999）"}, 400)
        for key in ("sample", "input", "statement", "statement2"):
            if len(str(raw.get(key) or "")) > 4 * 1024 * 1024:
                return self._json({"error": f"{key} 超过 4MB"}, 413)
        code = raw.get("code")
        if code is not None and not isinstance(code, list):
            return self._json({"error": "code 需要是数组"}, 400)
        problem = {
            "year": year,
            "day": day,
            "url": str(raw.get("url") or ""),
            "title": str(raw.get("title") or f"{year} Day {day}"),
            "statement": str(raw.get("statement") or ""),
            "statement2": str(raw.get("statement2") or ""),
            "sample": str(raw.get("sample") or ""),
            "sample_var": str(raw.get("sample_var") or "s"),
            "sample_mode": str(raw.get("sample_mode") or "lines"),
            "input": str(raw.get("input") or ""),
            "input_var": str(raw.get("input_var") or "d"),
            "input_mode": str(raw.get("input_mode") or "lines"),
            "sample_answer": str(raw.get("sample_answer") or ""),
            "input_answer": str(raw.get("input_answer") or ""),
            "code": code or [],
        }
        p = _aoc_problem_path(year, day)
        try:
            p.parent.mkdir(parents=True, exist_ok=True)
            text = _aoc_serialize_problem(problem)
            tmp = p.with_suffix(".tmp")
            tmp.write_text(text, encoding="utf-8")
            tmp.replace(p)
        except Exception as exc:
            return self._json({"error": f"保存题目失败：{exc}"}, 500)
        return self._json({"ok": True, "file": str(p), "bytes": p.stat().st_size})

    def _safe_data_path(self, raw):
        """只允许 data_json/ 与 data_csv/ 内的路径，挡掉 ../ 和绝对路径。"""
        raw = unquote(str(raw or "")).replace("\\", "/").strip("/")
        if not raw or "/" not in raw:
            return None
        root, rel = raw.split("/", 1)
        if root not in {"data_json", "data_csv"}:
            return None
        rel = rel.replace("..", "/")
        p = (Path(ROOT) / root / rel).resolve()
        base = (Path(ROOT) / root).resolve()
        if base not in p.parents and p != base:
            return None
        return p

    def _source_glob(self, raw):
        """把一个源展开成文件列表；支持单文件、目录、通配符。

        返回 (pattern_path, files, error)。pattern_path 保留通配符，交给 DuckDB
        一次性扫描；files 只用来做安全检查和大小统计。
        """
        p = self._safe_data_path(raw)
        if p is None:
            return None, [], f"源文件路径不合法：{raw}"
        ext = ".csv" if str(raw).startswith("data_csv/") else ".json"
        if p.is_dir():
            p = p / ("*" + ext)
        if any(ch in p.name for ch in "*?["):
            files = sorted(x for x in p.parent.glob(p.name) if x.is_file())
        else:
            files = [p] if p.is_file() else []
        if not files:
            return p, [], f"源文件或文件夹不存在：{raw}"
        if len(files) > 2000:
            return p, files, f"一次最多展开 2000 个文件，当前是 {len(files)} 个；请缩小文件夹范围"
        suffix = p.suffix.lower()
        if suffix not in {".csv", ".json"}:
            return p, files, f"只支持 CSV / JSON：{raw}"
        total = sum(x.stat().st_size for x in files)
        if total > 500 * 1024 * 1024:
            return p, files, f"这个源展开后超过 500MB（{total // (1024*1024)}MB），请先缩小范围"
        return p, files, None

    def _source_summary(self, raw, files):
        return {
            "path": raw,
            "file_count": len(files),
            "bytes": sum(x.stat().st_size for x in files),
            "sample": [x.name for x in files[:8]],
        }

    def _build_views(self, conn, sources):
        """按顺序建 t1..tN 视图，返回 (summaries, error)。"""
        summaries = []
        for i, raw in enumerate(sources, 1):
            p, files, err = self._source_glob(raw)
            if err:
                return None, err
            path_sql = str(p).replace("'", "''")
            view = f"t{i}"
            if p.suffix.lower() == ".csv":
                conn.execute(
                    f"CREATE VIEW {view} AS SELECT * FROM read_csv_auto('{path_sql}', header=true, union_by_name=true)"
                )
            elif p.suffix.lower() == ".json":
                raw_view = f"_json_raw_{i}"
                conn.execute(f"CREATE VIEW {raw_view} AS SELECT * FROM read_json_auto('{path_sql}')")
                cols = conn.execute(f"DESCRIBE {raw_view}").fetchall()

                def qident(name):
                    return '"' + str(name).replace('"', '""') + '"'

                array_cols = [c for c in cols if "[]" in str(c[1])]
                series_col = next(
                    (c[0] for c in cols
                     if c[0] == "series" and "STRUCT" in str(c[1]).upper() and "[]" in str(c[1])),
                    None,
                )
                if series_col:
                    fields = conn.execute(
                        f"DESCRIBE SELECT s.* FROM (SELECT unnest({qident(series_col)}) AS s "
                        f"FROM {raw_view})"
                    ).fetchall()
                    parts = [f"r.* EXCLUDE ({qident(series_col)})"]
                    for c in fields:
                        name, typ = c[0], str(c[1])
                        if "[]" in typ:
                            alias = "date" if name == "dates" else name
                            parts.append(f"unnest(s.{qident(name)}) AS {qident(alias)}")
                        else:
                            parts.append(f"s.{qident(name)} AS {qident(name)}")
                    conn.execute(
                        f"CREATE VIEW {view} AS SELECT " + ", ".join(parts)
                        + f" FROM {raw_view} r, unnest(r.{qident(series_col)}) AS s"
                    )
                elif array_cols:
                    parts = []
                    for c in cols:
                        name, typ = c[0], str(c[1])
                        if "[]" in typ:
                            alias = "date" if name == "dates" else name
                            parts.append(f"unnest({qident(name)}) AS {qident(alias)}")
                        else:
                            parts.append(qident(name))
                    conn.execute(
                        f"CREATE VIEW {view} AS SELECT " + ", ".join(parts) + f" FROM {raw_view}"
                    )
                else:
                    conn.execute(f"CREATE VIEW {view} AS SELECT * FROM {raw_view}")
            else:
                return None, "只支持 CSV / JSON"
            summaries.append(self._source_summary(raw, files))
        return summaries, None

    def _handle_plan(self, body):
        question = str(body.get("question") or "").strip()
        if not question:
            return self._json({"error": "先在自然语言框里写一句你想查什么"}, 400)
        current_sql = str(body.get("current_sql") or "")
        current_sources = body.get("current_sources") or []
        if not isinstance(current_sources, list):
            current_sources = []
        result_meta = body.get("result") if isinstance(body.get("result"), dict) else None
        history = body.get("history") if isinstance(body.get("history"), list) else []
        configured = bool(_deepseek_key())

        local_only = bool(body.get("local_only"))
        plan = None if local_only else _deepseek_plan(question, current_sql, current_sources, result_meta, history)
        note = ""
        mode = "deepseek"
        if local_only:
            plan = _local_plan(question, current_sources)
            mode = "local"
            note = "这是本地示例计划：不调用 DeepSeek，直接按关键词选表。"
        elif plan is None:
            plan = _local_plan(question, current_sources)
            mode = "local"
            note = "DeepSeek 未配置，先用本地示例计划。设置 DEEPSEEK_API_KEY 并重启服务后，就会由 DeepSeek 选表写 SQL。"
        elif isinstance(plan, dict) and plan.get("__error__"):
            note = plan.get("__error__") + "；已退回本地示例计划。"
            plan = _local_plan(question, current_sources)
            mode = "local-fallback"

        sql = str((plan or {}).get("sql") or "").strip()
        sources = (plan or {}).get("sources") or []
        if isinstance(sources, str):
            sources = [sources]
        if not isinstance(sources, list):
            sources = []
        sources = [str(x).strip() for x in sources if str(x).strip()]
        title = str((plan or {}).get("title") or "查询计划")
        explanation = str((plan or {}).get("explanation") or "")
        warnings = (plan or {}).get("warnings") or []
        if not isinstance(warnings, list):
            warnings = [str(warnings)]

        # 计划也要过和安全接口一样的检查；模型再聪明，也不能绕过只读/路径规则。
        problem = _sql_problem(sql)
        if problem:
            note = (note + " " if note else "") + "计划里的 SQL 没通过检查：" + problem + "；已退回本地示例计划。"
            plan = _local_plan(question, current_sources)
            mode = "local-fallback"
            sql = plan["sql"]
            sources = plan["sources"]
            title = plan["title"]
            explanation = plan["explanation"]
            warnings = []
            problem = _sql_problem(sql)
            if problem:
                return self._json({"error": "连本地示例 SQL 都没通过检查：" + problem}, 400)
        if len(sources) > 4:
            sources = sources[:4]
            warnings.append("计划给了超过 4 个入口，只保留前 4 个。")
        if not sources:
            local = _local_plan(question, current_sources)
            sources = local["sources"]
            sql = local["sql"]
            title = local["title"]
            explanation = local["explanation"]
            warnings.append("计划没有给出数据入口，已退回本地示例。")

        summaries = []
        for raw in sources:
            _, files, err = self._source_glob(raw)
            if err:
                note = (note + " " if note else "") + f"入口不可用：{err}；已退回本地示例计划。"
                local = _local_plan(question, current_sources)
                sql = local["sql"]
                sources = local["sources"]
                title = local["title"]
                explanation = local["explanation"]
                mode = "local-fallback"
                warnings = []
                summaries = []
                for r2 in sources:
                    _, f2, e2 = self._source_glob(r2)
                    if not e2:
                        summaries.append(self._source_summary(r2, f2))
                break
            summaries.append(self._source_summary(raw, files))

        return self._json({
            "ok": True,
            "mode": mode,
            "configured": configured,
            "title": title,
            "sql": sql,
            "sources": sources,
            "explanation": explanation,
            "warnings": warnings,
            "note": note,
            "source_summaries": summaries,
        })

    def _aoc_study_root(self):
        return Path(ROOT) / "content" / "study"

    def _update_aoc_study_index(self, full_name, steps, item=None, folder_id=None, folder_label=None):
        """新建/保存 AoC Study 后，把 index.json 的条目和格数一起更新。

        AoC 按年份分文件夹：aoc_2025/01_day1.md、aoc_2026/01_day1.md……
        每个年份的编号都从 01 开始，互不影响。
        """
        index_path = self._aoc_study_root() / "index.json"
        try:
            data = json.loads(index_path.read_text(encoding="utf-8"))
        except Exception:
            return False
        folders = data.setdefault("folders", [])
        folder_id = str(folder_id or full_name.split("/", 1)[0] or "aoc")
        folder = next((f for f in folders if str(f.get("id")) == folder_id), None)
        if folder is None:
            label = folder_label or ("AoC " + folder_id.split("_", 1)[1] if folder_id.startswith("aoc_") else "AoC")
            folder = {"id": folder_id, "label": label, "hint": "每年一个文件夹；先选题，再从空白或已有实验开始", "items": []}
            folders.append(folder)
        entries = folder.setdefault("items", [])
        found = False
        for entry in entries:
            if entry.get("file") == full_name:
                entry["steps"] = steps
                if item:
                    for key in ("id", "no", "label", "ready"):
                        if item.get(key) is not None:
                            entry[key] = item[key]
                found = True
                break
        if not found and item:
            entry = dict(item)
            entry["file"] = full_name
            entry["steps"] = steps
            entry.setdefault("ready", True)
            entries.append(entry)
        entries.sort(key=lambda x: str(x.get("no", "")))
        folders.sort(key=lambda f: str(f.get("id", "")))
        try:
            tmp = index_path.with_name(f".{index_path.name}.{os.getpid()}.tmp")
            tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
            os.replace(tmp, index_path)
            return True
        except Exception:
            return False

    def _handle_aoc_study_new(self, body):
        """新建一篇空白 AoC Study，按年份放进 aoc_YYYY/，并写进 index.json。"""
        base = self._aoc_study_root()
        index_path = base / "index.json"
        if not index_path.is_file():
            return self._json({"error": "AoC Study index.json 不存在"}, 500)
        try:
            index = json.loads(index_path.read_text(encoding="utf-8"))
        except Exception as e:
            return self._json({"error": f"读 Study index 失败：{e}"}, 500)

        try:
            year = int(body.get("year") or 2025)
            day = int(body.get("day") or 1)
        except Exception:
            return self._json({"error": "year / day 需要是数字"}, 400)
        if not (2015 <= year <= 2100):
            return self._json({"error": "year 超出 AoC 范围"}, 400)
        if not (1 <= day <= 25):
            return self._json({"error": "day 需要在 1..25"}, 400)

        folder_id = f"aoc_{year}"
        folder_label = f"AoC {year}"
        folders = index.setdefault("folders", [])
        folder = next((f for f in folders if str(f.get("id")) == folder_id), None)
        if folder is None:
            folder = {"id": folder_id, "label": folder_label, "hint": "每年一个文件夹；先选题，再从空白或已有实验开始", "items": []}
            folders.append(folder)
        items = folder.setdefault("items", [])
        numbers = []
        for it in items:
            try:
                numbers.append(int(str(it.get("no") or "")))
            except Exception:
                pass
        next_no = max(numbers or [0]) + 1
        if next_no > 99:
            return self._json({"error": f"{folder_id} 编号已到 99，先整理旧 Study"}, 400)

        title = str(body.get("title") or f"Advent of Code {year} · Day {day}").strip()[:120]
        label = str(body.get("label") or f"{title} · 从零构建").strip()[:120]
        source = str(body.get("source") or f"https://adventofcode.com/{year}/day/{day}").strip()
        intro = str(body.get("intro") or "从空白开始：先写第一格，再一格一格往下拆。注释写在「汉字 BPL」里，符号 BPL 作无声对照。").strip()
        if not title:
            title = f"Advent of Code {year} · Day {day}"
        if not label:
            label = f"{title} · 从零构建"

        no = f"{next_no:02d}"
        slug = f"day{day}"
        full_name = f"{folder_id}/{no}_{slug}.md"
        item_id = f"{folder_id}_{no}_{slug}"
        path = base / full_name
        if path.exists():
            return self._json({"error": f"{full_name} 已经存在"}, 409)

        content = (
            "---\n"
            f"title: {json.dumps(title, ensure_ascii=False)}\n"
            f"source: {json.dumps(source, ensure_ascii=False)}\n"
            f"notebook: {json.dumps(item_id, ensure_ascii=False)}\n"
            "steps: 1\n"
            "---\n\n"
            f"# {title}\n\n"
            f"> {intro}\n\n"
            "<!-- STEP -->\n"
            "<!-- TAG: 第 1 步 -->\n"
            "### 符号 BPL\n```bpl\n\n```\n\n"
            "### 汉字 BPL\n```bpl\n\n```\n\n"
            "<!-- /STEP -->\n"
        )
        try:
            base.mkdir(parents=True, exist_ok=True)
            (base / folder_id).mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8", newline="\n")
        except Exception as e:
            return self._json({"error": f"新建 Study 失败：{e}"}, 500)

        item = {"id": item_id, "no": no, "label": label, "file": full_name, "ready": True, "steps": 1}
        if not self._update_aoc_study_index(full_name, 1, item, folder_id=folder_id, folder_label=folder_label):
            try:
                path.unlink(missing_ok=True)
            except Exception:
                pass
            return self._json({"error": "Study 已写文件，但 index.json 更新失败，已回滚"}, 500)
        item.update({"folderId": folder_id, "folderLabel": folder_label})
        return self._json({"ok": True, "item": item})


    def _handle_study_save(self, body):
        """把当前 Study 的代码写回 content/study/<file>.md。

        独立 AoC 站：所有 Study 都在 <root>/content/study；file 仍可带
        `aoc_YYYY/` 前缀。直接原子替换，不再生成 .backups，历史交给 Git。
        """
        name = str(body.get("file") or "").strip().replace("\\", "/")
        if not re.match(r"^(?:[a-z0-9_-]+/)?\d{2}_[a-z0-9_-]+\.md$", name):
            return self._json({"error": "文件名不合法；只允许 content/study/[folder/]NN_slug.md"}, 400)
        content = body.get("content")
        if not isinstance(content, str) or not content.strip():
            return self._json({"error": "content 为空"}, 400)
        if len(content.encode("utf-8")) > 4 * 1024 * 1024:
            return self._json({"error": "文件超过 4MB，拒绝写入"}, 413)
        if not content.startswith("---\n") or "<!-- STEP -->" not in content:
            return self._json({"error": "内容不像 Study MD：缺少 frontmatter 或 STEP 标记"}, 400)

        full_name = name
        folder_id = name.split("/", 1)[0] if "/" in name else ""
        # 独立站：所有 Study 都在本站根目录的 content/study 下。
        base = Path(ROOT) / "content" / "study"
        path = base / name
        if not path.is_file():
            return self._json({"error": f"找不到 content/study/{full_name}"}, 404)

        tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
        try:
            tmp.write_text(content, encoding="utf-8", newline="\n")
            os.replace(tmp, path)
        except Exception as e:
            try:
                tmp.unlink(missing_ok=True)
            except Exception:
                pass
            return self._json({"error": f"写入失败：{e}"}, 500)

        steps = content.count("<!-- STEP -->")
        if folder_id == "aoc" or folder_id.startswith("aoc_"):
            self._update_aoc_study_index(full_name, steps, folder_id=folder_id)
        return self._json({
            "ok": True,
            "file": full_name,
            "bytes": path.stat().st_size,
            "steps": steps,
        })
    def do_POST(self):
        parsed = urlparse(self.path)
        if CLOUD_MODE and parsed.path in SERVER_WRITE_PATHS:
            return self._json({"error": "云端模式只读：服务器不写文件；请用浏览器草稿和导出 MD。"}, 403)
        if parsed.path not in {"/api/duck/query", "/api/sql/plan", "/study/save", "/aoc/study/new", "/aoc/fetch", "/aoc/problem/save", "/aoc/share-library"}:
            return self._json({"error": "未知接口"}, 404)
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = 0
        if n <= 0 or n > 4 * 1024 * 1024:
            return self._json({"error": "请求体为空或过大"}, 413)
        try:
            body = json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return self._json({"error": "请求不是合法 JSON"}, 400)
        if parsed.path == "/aoc/study/new":
            return self._handle_aoc_study_new(body)
        if parsed.path == "/study/save":
            return self._handle_study_save(body)
        if parsed.path == "/aoc/problem/save":
            return self._handle_aoc_problem_save(body)
        if parsed.path == "/aoc/fetch":
            return self._handle_aoc_fetch(body)
        if parsed.path == "/aoc/share-library":
            return self._handle_aoc_share_library(body)
        if parsed.path == "/api/sql/plan":
            return self._handle_plan(body)

        if duckdb is None:
            return self._json({"error": f"DuckDB 未安装（当前解释器：{sys.executable}）。请用同一个解释器安装：{sys.executable} -m pip install duckdb"}, 503)

        sql = str(body.get("sql") or "").strip()
        sources = body.get("sources") or []
        if not isinstance(sources, list):
            return self._json({"error": "sources 需要是数组（文件、文件夹或通配符）"}, 400)
        sources = [str(x).strip() for x in sources if str(x).strip()]
        base = body.get("base") if isinstance(body.get("base"), dict) else None
        if not base and not sources:
            return self._json({"error": "至少给一个数据入口；或者勾选“接着查上一步”，让 SQL 用 r1"}, 400)
        if len(sources) > 4:
            return self._json({"error": "sources 最多 4 个入口；一个入口可以是整个文件夹"}, 400)
        problem = _sql_problem(sql)
        if problem:
            return self._json({"error": problem}, 400)

        try:
            limit = int(body.get("limit") or 5000)
        except Exception:
            limit = 5000
        limit = max(1, min(limit, 20000))

        conn = None
        started = time.time()
        try:
            conn = duckdb.connect(database=":memory:")
            conn.execute("SET threads = 4")
            base_summaries = None
            if base:
                base_sql = str(base.get("sql") or "").strip()
                base_sources = base.get("sources") or []
                if not isinstance(base_sources, list):
                    return self._json({"error": "base.sources 需要是数组"}, 400)
                base_sources = [str(x).strip() for x in base_sources if str(x).strip()]
                if len(base_sources) > 4:
                    return self._json({"error": "base.sources 最多 4 个入口"}, 400)
                base_problem = _sql_problem(base_sql)
                if base_problem:
                    return self._json({"error": "上一步 SQL 有问题：" + base_problem}, 400)
                base_summaries, err = self._build_views(conn, base_sources)
                if err:
                    return self._json({"error": err}, 400)
                # 把上一步结果冻结成 r1；限 20000 行，避免页面把整库搬来搬去。
                conn.execute(
                    "CREATE TEMP TABLE r1 AS SELECT * FROM (" + base_sql + ") AS __base LIMIT 20000"
                )
                for i in range(1, len(base_sources) + 1):
                    conn.execute(f"DROP VIEW IF EXISTS t{i}")

            summaries = []
            if sources:
                summaries, err = self._build_views(conn, sources)
                if err:
                    return self._json({"error": err}, 400)

            cur = conn.execute(sql)
            columns = [d[0] for d in (cur.description or [])]
            rows = cur.fetchmany(limit + 1)
            truncated = len(rows) > limit
            rows = rows[:limit]

            def cell(v):
                if v is None:
                    return ""
                if isinstance(v, (bytes, bytearray)):
                    return bytes(v).decode("utf-8", "replace")
                if hasattr(v, "isoformat"):
                    return v.isoformat()
                return v

            data = [[cell(v) for v in row] for row in rows]
            buf = io.StringIO()
            w = csv.writer(buf, lineterminator="\n")
            w.writerow(columns)
            w.writerows(data)
            return self._json({
                "columns": columns,
                "rows": data,
                "csv": buf.getvalue(),
                "row_count": len(data),
                "truncated": truncated,
                "limit": limit,
                "source_summaries": summaries,
                "base_source_summaries": base_summaries,
                "has_r1": bool(base),
                "elapsed_ms": int((time.time() - started) * 1000),
            })
        except Exception as e:
            return self._json({"error": str(e).strip().split("\n")[0]}, 400)
        finally:
            if conn is not None:
                conn.close()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/aoc/mode":
            return self._json({
                "mode": AOC_STORAGE_MODE,
                "serverWrites": not CLOUD_MODE,
                "problemLibrary": not CLOUD_MODE,
                "studyCatalog": not CLOUD_MODE,
            })
        if parsed.path == "/problem_library" or parsed.path.startswith("/problem_library/"):
            return self.send_error(404)
        if CLOUD_MODE and (parsed.path == "/content/study" or parsed.path.startswith("/content/study/")):
            return self.send_error(404)
        if CLOUD_MODE and parsed.path in {"/aoc/problems", "/aoc/problem"}:
            return self.send_error(404)
        if parsed.path == "/aoc/problems":
            return self._handle_aoc_problem_list()
        if parsed.path == "/aoc/problem":
            return self._handle_aoc_problem_load(parse_qs(parsed.query))
        if parsed.path == "/api/sql/status":
            configured = bool(_deepseek_key())
            return self._json({
                "configured": configured,
                "model": DEEPSEEK_MODEL if configured else "",
                "endpoint": _deepseek_endpoint() if configured else "",
                "duckdb": bool(duckdb is not None),
                "python": sys.executable,
            })
        if parsed.path == "/api/sql/catalog":
            return self._json({"text": _catalog_context()})
        if parsed.path == "/api/sql/context":
            page = _page_context()
            data_map = _catalog_context()
            return self._json({
                "page": page,
                "data_map": data_map,
                "chars": len(page) + len(data_map),
                "rough_tokens": (len(page) + len(data_map)) // 2,
            })
        if parsed.path == "/api/data/catalog":
            q = parse_qs(parsed.query)
            root = (q.get("root") or ["data_json"])[0]
            if root not in {"data_json", "data_csv"}:
                return self._json({"error": "root 只能是 data_json 或 data_csv"}, 400)
            base = Path(ROOT) / root
            if not base.is_dir():
                return self._json({"error": f"{root} 不存在"}, 404)
            files = []
            for p in base.rglob("*"):
                if not p.is_file() or p.suffix.lower() not in {".json", ".csv"}:
                    continue
                rel = p.relative_to(base).as_posix()
                files.append({"path": f"{root}/{rel}", "rel": rel, "size": p.stat().st_size})
            files.sort(key=lambda x: x["path"])
            return self._json({"root": root, "count": len(files), "files": files})

        if parsed.path == "/api/data/file":
            q = parse_qs(parsed.query)
            p = self._safe_data_path((q.get("path") or [""])[0])
            if p is None or not p.is_file():
                return self._json({"error": "文件不存在或路径不合法"}, 404)
            if p.stat().st_size > 60 * 1024 * 1024:
                return self._json({"error": "文件超过 60MB，先用命令行查看"}, 413)
            try:
                body = p.read_text(encoding="utf-8")
            except UnicodeDecodeError:
                return self._json({"error": "不是 UTF-8 文本"}, 415)
            data = body.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        return super().do_GET()


if __name__ == "__main__":
    if not os.path.isdir(ROOT):
        sys.exit("站点目录不存在：%s" % ROOT)
    ThreadingHTTPServer(("", PORT), NoStoreHandler).serve_forever()

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""start.sh 的一步：只留最新分享库，然后把 share.html 重生一遍。

用法：
    python3 deploy/sync_share_page.py            # 清理旧备份 + 重生成 share.html
    python3 deploy/sync_share_page.py --dry-run  # 只说要做什么

规则：
  - user_levels/aoc-share-library-*.json 只保留最新一份，其余删掉；
  - 有分享库就重跑 build_share_page.py（会顺便把能认出来的 aoc 归属写回 JSON）；
  - 一份都没有就什么都不做，上一版 share.html 原样留着。
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LEVELS = ROOT / "user_levels"


def main() -> int:
    ap = argparse.ArgumentParser(description="清理旧分享库备份并重生成分享页")
    ap.add_argument("--dry-run", action="store_true", help="只打印，不动文件")
    args = ap.parse_args()

    files = sorted(LEVELS.glob("aoc-share-library-*.json"))
    if not files:
        print("    没有分享库备份（user_levels/aoc-share-library-*.json），分享页保持不动。")
        return 0

    newest = files[-1]
    stale = files[:-1]
    print(f"    最新分享库：{newest.name}")
    for old in stale:
        print(f"    删除旧备份：{old.name}")
        if not args.dry_run:
            old.unlink(missing_ok=True)
    if args.dry_run:
        return 0

    cmd = [sys.executable, str(ROOT / "deploy" / "build_share_page.py"), "--json", str(newest), "--write-back"]
    done = subprocess.run(cmd, cwd=str(ROOT))
    if done.returncode != 0:
        print("    分享页生成失败，上一版 share.html 保持不变。", file=sys.stderr)
        return done.returncode
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

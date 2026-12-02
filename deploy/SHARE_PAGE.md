---
title: 分享库页面 · 生成与更新
tags:
  - aoc
  - share-library
---

# 分享库页面

`share.html` 不是手写的，是拿分享库 JSON 生成出来的。要改这一页，改 JSON 或改生成器，然后重跑一次。

## 一键流程

本机跑着 `localhost:8792` 时，整条链路只有两步：

1. 在解题页「分享库」里点「下载分享库」——JSON 直接写进 `user_levels/`，旧备份自动删掉，只留最新一份；
2. `bash start.sh`——打包前自动取最新 JSON 重写 `share.html`，再把 `share.html` 打进云端包。

所以 zip 里的分享页永远对应最近一次的分享库，不用再手动搬 JSON、记着跑生成器。

## 点「下载分享库」时发生了什么

- 页面判断当前是不是本机（`localhost` / `127.0.0.1`）。是的话，把导出的 payload `POST /aoc/share-library` 给 `deploy/serve_static.py`，由它写盘。
- 落盘文件名 `user_levels/aoc-share-library-<YYYYMMDD-HHMM>.json`，补 `schema` 与 `savedAt`，先写 `.tmp` 再 `os.replace`，避免半截文件。
- 写成功后删掉其它 `aoc-share-library-*.json`，所以目录里永远只有一份备份（时间戳最新的那份）。
- 不在本机（GitHub Pages、阿里云）时没有这个接口，按钮回落成原来的浏览器下载；云端模式下 `do_POST` 直接 403，不会写任何东西。

## `bash start.sh` 里的同步步骤

```bash
python3 deploy/sync_share_page.py   # 只留最新 JSON，再重生成 share.html
```

- 取 `user_levels/aoc-share-library-*.json` 里最新的一份，删其余，再用生成器重写 `share.html`（带 `--write-back`，把补出来的 `aoc` 归属写回 JSON）。
- 没有备份就安静跳过；失败只打印提示，不阻断启动和打包。
- 想先看会做什么：`python3 deploy/sync_share_page.py --dry-run`。

## 手工也能重跑

```bash
cd ~/Desktop/bpl_web_apps/advent_of_code
python3 deploy/build_share_page.py --write-back   # 补 aoc 归属并写回 JSON，再生成 share.html
python3 deploy/build_share_page.py --dry-run      # 只看分组结果，不动文件
```

`--json` 指定某一份备份，默认取最新的 `user_levels/aoc-share-library-*.json`。

发布和其它页面一样：把 `share.html`（连同改过的 `index.html` / `progress.html` / `i18n/*.json`）复制到
`~/Desktop/aoc-public-repo`，commit + push；云端包用 `python3 deploy/pack_cloud.py` 重打。

## 分组规则

- 一条分享记录的 `kind` 是 `experiment` 或 `level`（关卡）。
- 每条 Experiment 的 `aoc` 字段写清它属于哪篇关卡：`{id, title, slug, no}`。在页面里分享 Experiment 时会自动记下当前打开的那篇。
- 老记录没这个字段时，生成器拿它的 `expUid` 去 `user_levels/aoc_2025_levels/*.aoc.md` 正文里找；找到就补上，`--write-back` 会写回 JSON。
- 还补不上时，查手工归属表 `user_levels/share-library-aoc.json`：键是实验标题或分享 id，值是 `aoc` 对象。适合那种从旧页面导出、`expUid` 根本不在任何关卡文件里的记录，人工认一次，之后重新导出也不会丢。
- `--aoc-map` 可以换一张表。表里的归属只补不覆盖：记录自己带 `aoc` 时以记录为准。
- 三边都补不上的，落到页面底部「还没归到 AoC 的实验」。
- 关卡标题里的「（我的副本）」在页面上会被去掉，方便和实验的归属对上。

## 三条站点

页面里的链接是相对当前站点的 `index.html?share=<id>`：从本地打开就指本地（`http://localhost:8792/`，端口必要），从 GitHub Pages 打开就指 Pages，从阿里云打开就指 `http://139.196.93.152/`（主站入口，不带端口）。同一个 `?share=`，同一份 Gist / Gitee 内容。页面顶部也能手动锁定用哪个站点。

## 排错

- 点了按钮还落进「下载」文件夹：说明当前不是本机地址，或者本地服务没带写盘接口。确认 `lsof -ti tcp:8792` 有进程，且是现行 `deploy/serve_static.py` 起的。
- `share.html` 生成后分组是空的：看生成器打印的「未归属」条数，多半是 JSON 里既没有 `aoc` 也没有 `expUid`，补手工归属表。
- 页面没更新：比对 JSON 的修改时间和 `share.html` 页脚那行「生成自 … · 时间」，JSON 更新了就重跑同步。

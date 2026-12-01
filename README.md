# Advent of Code · BPL

A standalone, static Advent of Code notebook for BPL (Hanzi BPL and symbolic BPL).

Live: https://embracelife.github.io/aoc-hanzi-bpl/

This repository contains only the public site: no level content, no personal Study folders and no problem-library data. The site runs in cloud/read-only mode on GitHub Pages; your own levels and animations are stored in the browser (IndexedDB), and can be exported/imported as `.aoc.md` plus `.aoc-anim.html` files.

## What is here

- `index.html` — the whole application
- `progress.html` — build log
- `training.html` — BPL training lab (16 tanh units, sin 3x)
- `i18n/` — Chinese and English UI strings
- `engine/` — BPL WebAssembly runtime
- `kb/` — Hanzi BPL glyph data and 3D map
- `vendor/` — marked, DOMPurify, TeX-SVG, Three.js

Open `index.html?lang=en` for English, or `index.html` for Chinese.

Folder access: `Choose folder` works in Chromium-based browsers (Chrome/Edge) because GitHub Pages is HTTPS. Safari and Firefox do not implement the File System Access API; use Export/Batch export + Import there.

## Other deployment

The same public build is also served from an Aliyun static site for mainland-China users.

## Publishing rules

This repository is a **public distribution mirror**, not the private development repository.

### Two separate repositories

1. **Private development repo** — full source, personal Study MD, `problem_library/`, design notes and complete local history. Keep it local, or push it to a separate private remote.
2. **Public repo** — this repository. It contains only the public site build and has its own clean `.git`. It never receives the private repo's history.

Do not combine both into one repository with a `public` branch: branches still share the same object database, so private history can leak.

### Allowed content

`deploy/build_cloud.py` is the authoritative whitelist. To publish a new asset, add it there first, rebuild `dist/cloud`, then sync. The current public set is:

- `index.html`, `progress.html`
- `i18n/`, `engine/`, `kb/`, `vendor/`
- `content/demo/demo.aoc.md`
- `data_analysis/catalog.json`
- `iverson/arithmetic_ch1a.html`
- `deploy/serve_static.py`
- `CLOUD_DEPLOY.md`, `.nojekyll`, `README.md`
- `CNAME` only when a custom domain is configured

Never publish:

- `content/study/` — personal Study MD and index
- `problem_library/` — full AoC inputs and problem files
- `docs/`, `tools/`, `start.sh` — private design notes and local dev helpers
- the private repo's `.git/`
- absolute `/Users/...` paths, credentials, tokens, passwords, browser profiles or screenshots

### Update workflow

```bash
# 1. Rebuild the public cloud package in the AoC source directory
python3 deploy/build_cloud.py

# 2. Sync only dist/cloud; keep this README and CNAME
rsync -a --delete \
  --exclude=.git \
  --exclude=README.md \
  --exclude=CNAME \
  dist/cloud/ <PUBLIC_REPO_DIR>/

# 3. Review, commit and push
cd <PUBLIC_REPO_DIR>
git status
git diff --stat
git add -A
git commit -m "Update AoC site: <feature>"
git push origin main
```

GitHub Pages rebuilds automatically after `main` changes.

### Pre-push check

```bash
# Must print OK: no private directories tracked
git ls-files | grep -E '(^|/)(content/study|problem_library|docs|tools)/' \
  && echo 'PRIVATE FILE PRESENT' || echo 'OK'

# Inspect any local paths or secret-like strings
git grep -nE '/Users/|BEGIN .*PRIVATE KEY|api[_-]?key|secret|password' \
  -- . ':!vendor' || true
```

### History policy

- Public history starts on 2026-11-28. Every commit contains public-site files only; private history is never merged.
- Never copy the private `.git` into this repo, add the private repo as a remote and push directly, or use `git push --mirror` / `git push --all`.
- If a private file is ever pushed, deleting it in a later commit does **not** remove it from the old commit. Treat it as leaked, rotate any exposed secrets, then decide whether to rewrite history and force-push.

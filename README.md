# Advent of Code · BPL

A standalone, static Advent of Code notebook for BPL (Hanzi BPL and symbolic BPL).

Live: https://embracelife.github.io/aoc-hanzi-bpl/

This repository contains only the public site: no personal Study folders and no problem-library data. The site runs in cloud/read-only mode on GitHub Pages; your own levels and animations are stored in the browser (IndexedDB), and can be exported/imported as `.aoc.md` plus `.aoc-anim.html` files.

## What is here

- `index.html` — the whole application
- `progress.html` — build log
- `i18n/` — Chinese and English UI strings
- `engine/` — BPL WebAssembly runtime
- `kb/` — Hanzi BPL glyph data and 3D map
- `vendor/` — marked, DOMPurify, TeX-SVG, Three.js
- `content/demo/demo.aoc.md` — the public DEMO level

Open `index.html?lang=en` for English, or `index.html` for Chinese.

Folder access: `Choose folder` works in Chromium-based browsers (Chrome/Edge) because GitHub Pages is HTTPS. Safari and Firefox do not implement the File System Access API; use Export/Batch export + Import there.

## Other deployment

The same public build is also served from an Aliyun static site for mainland-China users.

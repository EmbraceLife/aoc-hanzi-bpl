---
aoc_user_doc: 1
id: "aoc-demo-2025-day1"
no: "DEMO"
title: "DEMO · AoC 2025 Day 1 · Dial"
year: 2025
day: 1
url: "https://adventofcode.com/2025/day/1"
sample_var: "s"
sample_mode: "lines"
sample_answer: "3"
input_var: "d"
input_mode: "lines"
input_answer: "3"
created: "2026-11-27T00:00:00.000Z"
updated: "2026-11-28T00:00:00.000Z"
hash: ""
---

# DEMO · AoC 2025 Day 1 · Dial

## Problem

<!-- AOC:PROBLEM -->
The dial starts at 50 and has 100 positions, 0 to 99. Each line is one turn: `L` moves left, `R` moves right, and the number says how far. Part 1 asks how many times the dial points at 0 after a turn.

This page is a public DEMO. It is read-only. Press “Copy to my levels” to get your own editable copy: change the problem, the data, the code and the summary.
<!-- /AOC:PROBLEM -->

## Part 2 Problem

<!-- AOC:PROBLEM2 -->
<!-- /AOC:PROBLEM2 -->

## Sample data (s)

<!-- AOC:SAMPLE -->
```text
L68
L30
R48
L5
R60
L55
L1
L99
R14
L82
```
<!-- /AOC:SAMPLE -->

## Full input (d)

<!-- AOC:INPUT -->
```text
L68
L30
R48
L5
R60
L55
L1
L99
R14
L82
```
<!-- /AOC:INPUT -->

## Study

<!-- AOC:STUDY -->
<!-- STEP -->
<!-- SECTION: Part A -->
<!-- TAG: Step 1 -->
<!-- LANG: bpl -->
<!-- DISPLAY -->
### Symbolic BPL
```bpl
sample←s
dirs←1↑¨sample
dist←⍎¨(1↓¨sample)
sign←¯1+2×∊dirs="R"
step←sign×dist
pos←50+ +\ step
stops←100|pos
answer←+/0=stops
answer
```

### Hanzi BPL (Chinese)
```bpl
样例是出是s
指令是出是样例
走向是出是1取遍 指令
距离是出是行遍1去遍 指令
符标 是出是负1加2乘属 走向等"R"
步长是出是符标乘距离
终点是出是50加累 步长
停点是出是100余 终点
答案 是出是加总 0等停点
答案
```

<!-- LINE_COMMENTS:bpl
{"1":"`sample` is the 10-line sample; `s` is the data row injected by the page.","2":"Take the first character of every line: L or R.","3":"Drop the first character, then turn the remaining text into numbers.","4":"Turn L/R into -1/+1. `∊` flattens the result into one clean row.","5":"Signed step length: direction × distance.","6":"Running total from 50: where the dial is after every turn.","7":"Fold the running total back into 0..99 with remainder 100.","8":"Ask every stop “are you 0?”, then add the 0/1 answers.","9":"Show the answer."}
-->

<!-- /STEP -->
<!-- /AOC:STUDY -->

## Animations

<!-- AOC:ANIMATIONS -->
[
  {
    "id": "anim-day1-dial",
    "file": "demo--anim-day1-dial.aoc-anim.html",
    "title": "0–99 转盘",
    "kind": "2d",
    "anchor": "doc",
    "hash": "0368c5c6"
  }
]
<!-- /AOC:ANIMATIONS -->

## Summary

<!-- AOC:SUMMARY -->
This is the public DEMO. Read the problem and the sample, run the symbolic BPL, then press “Copy to my levels” to make your own editable draft.
<!-- /AOC:SUMMARY -->

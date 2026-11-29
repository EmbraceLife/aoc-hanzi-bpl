# AoC 云端只读包

启动：

```bash
cd cloud
AOC_STORAGE_MODE=cloud python3 deploy/serve_static.py 8792 .
```

必须显式设置 `AOC_STORAGE_MODE=cloud`。没有这个值或值不合法时，服务器拒绝启动；
页面读不到 `/aoc/mode` 时也会按云端只读运行。

云端包不带任何 `.aoc.md`；关卡内容由用户自己管理。
`content/study/`、`content/demo/` 和 `problem_library/` 不会进入这个包；服务器在 cloud 模式下也会拒绝访问它们。

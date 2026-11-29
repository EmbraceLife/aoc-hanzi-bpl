# Advent of Code · 汉字 BPL（独立站）

这是从 `bpl_series/aoc/` 提取出来的独立站点。它不依赖 `bpl_series` 的页面、数据目录或启动脚本；首页、题目工作台、Study、数据面板、BPL 引擎和本地题目库都在本目录内。

## 启动

```bash
bash start.sh
```

默认地址：<http://localhost:8792>（避开 BPL Series 的 8791）。

```bash
PORT=8793 bash start.sh      # 换端口
NO_OPEN=1 bash start.sh      # 不自动打开浏览器
```

`start.sh` 默认 `AOC_STORAGE_MODE=local`：新建关卡、保存关卡草稿写浏览器 IndexedDB；导出时才写本目录或授权文件夹。旧 Study 写接口保留给 `content/study` 的维护脚本，页面 Study 面板不再走它。

每次运行 `start.sh` 会先重建 `dist/cloud`，再生成一个带日期和时间的包：

```text
aoc_cloud_YYYYMMDD_HHMMSS.zip
```

上传阿里云时用这一个 zip；GitHub Pages 由仓库里的页面直接发布，不需要 zip。不会再生成 `summary` 副本。

## 目录

```text
advent_of_code/
├── index.html                 # AoC 首页（原 aoc/index.html）
├── progress.html              # 进展日志：站点介绍、AoC 构建历史、credits
├── i18n/                      # 中英文界面文案：zh.json / en.json
├── vendor/                    # 固定版本 Three.js（0.152.2），只给用户 3D 动画用
├── content/study/             # 本地私有 Study MD 与 index.json（不上云）
│   ├── index.json
│   └── aoc_2025/              # 按年份分文件夹
├── content/demo/              # 云端唯一公共 DEMO
│   └── demo.aoc.md
├── data_analysis/
│   └── catalog.json           # “数据”面板目录（当前为空，不影响 AoC）
├── problem_library/           # 本地题目库（年份/两位题号.md）
├── tools/
│   ├── fetch_aoc.py           # 离线取数辅助脚本
│   └── build_bpl_3d_map.py    # 扫描 David 关卡 + 人工覆盖，生成 3D 映射
├── engine/
│   ├── basedpl_wasm.js
│   └── bpl-core.wasm          # BPL 0.1.98
├── kb/                        # 键盘、汉字索引、CSS（从 BPL Series 复制）
│   ├── bpl_3d_map.js          # 自动生成的 3D 映射
│   └── bpl_3d_overrides.json  # 人工覆盖表
├── deploy/
│   ├── serve_static.py        # 本地/云端服务；含 /study/save、/aoc/* 接口
│   └── build_cloud.py         # 白名单打云端只读包到 dist/cloud
├── docs/
│   └── aoc_persistence_design.md  # 分阶段设计与验收记录
├── README.md
└── start.sh
```

## 和 BPL Series 的关系

AoC 原来的共享资源已经复制成独立副本，不再通过 `../` 指向 BPL Series：

- `kb/`：`kb.css`、`kb.js`、`hanzi_data.js`、`hanzi_detail.js`、`hanzi_index.json`
- `engine/`：`basedpl_wasm.js`、`bpl-core.wasm`
- `deploy/`：静态服务、Study 保存和 AoC 题目接口
- `content/study/`：AoC 的 4 篇 2025 Study MD 和索引
- `problem_library/`：原来放在 `~/aoc_work/2025/*.md` 的题目 MD

页面顶栏已去掉价格全景、期权全景、情绪雷达、数据清洗、BPL Series 进展日志等外部入口，只保留 AoC 自己的“解题”和“进展日志”。`index.html` 中所有 `../kb/`、`../engine/` 引用已改成站点内相对路径。

## 3D 悬停映射怎么更新

AoC 的「按住 Option 悬停红字看 3D」不再把一张大表写死在 `index.html`，而是：

- `kb/bpl_3d_overrides.json`：人工覆盖表，人可以直接打开改。`glyphs` 管哪个符号、单目/双目、用哪个代表关卡；`labels` 可选短标题；`context` 管「总」「遍」这种要看前一个符号的副词。
- `tools/build_bpl_3d_map.py`：扫描 David 的 `content/anim_levels/*.md` 的 `id` / `title`，把新关卡的标题带进来，再和覆盖表合并，生成 `kb/bpl_3d_map.js`。
- 页面只读 `kb/bpl_3d_map.js`；生成文件不要手改。

新增关卡后：

```bash
python3 tools/build_bpl_3d_map.py --report   # 看哪些新动画还没被映射表引用
python3 tools/build_bpl_3d_map.py            # 重新生成
```

如果新关卡是全新符号，先在 `kb/bpl_3d_overrides.json` 的 `glyphs` 里加一行；如果只是矩阵/变体，通常不重复加，避免一个符号弹出很多按钮。

## 功能

页面默认执行 `•prefs ["hanzi_aliases":$t "notation":"simplified"]`：`hanzi_aliases` 让汉字写法能当 BPL 符号用，`notation` 让函数、运算符和 `$t/$f` 等字面量在结果里显示成中文（例如 `+` 显示“加”，`$t/$f` 显示“真/假”）。这个效果需要 BPL 0.1.98；0.1.96 只覆盖函数和运算符。


- 题目工作台：新建、编辑、保存题目；题目 MD 存在 `problem_library/年份/两位题号.md`
- Study：不再从 Study 库下拉选择；Study 对话始终从当前“我的关卡”的 `AOC:STUDY` 区载入。`载入实验 / ＋ 新建 Study / 全部重跑` 三个按钮放在“我的关卡”工具栏里。
- 数据：题目 sample / input 自动生成 `s` / `d` 数据格
- 代码：符号 BPL、汉字 BPL 两栏；逐行注释、结果保真显示、长行折行；折行后结果行也按真实视觉行高度对齐
- 刷新恢复：我的关卡正文存浏览器 `IndexedDB`，列表索引和“上次打开的关卡”存 `localStorage`
- 按需读取：启动只读关卡索引，不把所有关卡正文读进内存；选中哪篇才用 `aocDocGet(id)` 从 IndexedDB 读哪篇。扫描、批量导出、删除、导入这些要读别的关卡的地方用 `readUserDocAsync(...)`，用到才读。
- 动画也按需：启动不把所有 `.aoc-anim.html` 读进内存，只恢复一个总字节数；打开哪个动画才读哪个，切关卡会清掉其他关卡的动画缓存。
- BPL 运行：全部在浏览器的 WASM 里，不经过服务端；没有 Python BPL 栏，也没有 `/analysis/run`。

## Study 面板与“我的关卡”同源

页面里的 Study 对话不再是独立文件选择器。它只认当前选中的“我的关卡”：

- `载入实验`：重新打开当前关卡，按 `.aoc.md` 里的 `AOC:STUDY` 重建代码格；不会去读 `content/study` 列表。
- `＋ 新建 Study`：在当前关卡末尾加一个空白 Study 代码格，随后写回浏览器草稿。
- `全部重跑`：按顺序重跑当前 Study 的全部代码格。

本地站和 GitHub Pages 云端站走同一套逻辑：两边都没有“选择文件夹 / 选择文件”这两个 Study 下拉，Study 只跟着当前关卡走。`content/study/*.md` 仍是写作源和搜索索引源，但不再作为运行时 Study 选择列表。

## 文件夹同步（Phase 4）

“我的关卡”工具栏里有一行“文件夹”按钮，桌面 Chrome / Edge 支持直接读写一个用户授权的目录。关卡下拉每项显示 `文件名 · MD 标题 · 文件状态`；没绑定文件的显示 `浏览器草稿`。`与文件一致` 只表示“上次扫描/写入时，网页版本和该文件的内容指纹相同”，不是自动上传，也不会自动写盘；要写文件仍需点“写入文件夹 / 批量导出”。

- `选择文件夹`：弹系统目录选择框；句柄存 IndexedDB `aoc-v1/handles/folder`，刷新后一般还能用。权限失效时会提示重新授权。
- `写入文件夹`：把当前关卡写进已授权文件夹。已绑定文件名时继续写原名，改标题不会多出同 id 副本；同名文件内容不同会弹“要用网页版本覆盖这个旧文件吗”，不会静默覆盖。
- `导出 MD`：把当前关卡下载到浏览器下载目录，并下载它引用的动画；**不写授权文件夹，也不覆盖文件夹里的同名文件**。如果这篇已经绑定文件夹，下载只算另存一份，状态仍是 `网页较新，待写入`。
- `扫描文件夹`：遍历目录里的 `*.aoc.md` 和 `*.aoc-anim.html`，关卡按 `id` 合并，动画按 `docId + id` 配对。新 id 导入；同 id 且 hash 相同标 `与文件一致`；hash 不同时让你选“文件夹版本覆盖浏览器 / 浏览器保留并另存副本 / 跳过”。普通 `.md` 不当作关卡，扫描结束会报告“普通 .md 未读 N”。
- `批量导出`：优先写入已授权文件夹；没有绑定文件夹时，Chrome 会问你要不要现在选一个；不支持文件夹授权或用户取消时，逐个下载 MD；浏览器可能要求允许“多个文件下载”。
- Safari / Firefox 等不支持 `showDirectoryPicker`：状态栏会明确显示“当前浏览器不支持文件夹授权；请用‘导出/批量导出 + 导入’”，不会假装自动同步。
- 切换关卡、新建关卡、扫描后自动打开另一篇之前，以及关闭页面时，如果当前草稿没导出/没同步，会提示。

测试时注意：`showDirectoryPicker` 必须由真实用户手势触发；浏览器自动化里的 DOM `.click()` 可能报 `Must be handling a user gesture`，不算用户点击。

## 浏览器存储（Phase 5）

“我的关卡”的正文现在进 IndexedDB，localStorage 只留索引：

- 数据库 `aoc-v1` 版本 3：`docs` 存关卡正文（`keyPath: 'id'`），`anims` 存用户动画（`keyPath: 'id'`），`handles` 存文件夹句柄；`aoc:v1:index` 和 `aoc:v1:current` 仍在 localStorage。
- 旧版 `aoc:v1:doc:<id>` 会在启动时自动迁移进 IDB，成功后删除旧键；IDB 打不开时整体退回 localStorage，页面不会因此打不开。
- 单篇上限 50MB；20MB 时状态栏提示可以清理。`清理已导出草稿` 只删非当前、且内容和导出 hash 一致的浏览器草稿；文件夹/下载文件不动。
- 超过 50 万字符的 sample/input 会完整保存，但不自动生成 AoC 数据格，避免一打开就卡住页面；题目数据条会标“超大输入 · 未自动插入”。
- 逐行注释预览的 Markdown 继续用 DOMPurify 清洗，并禁止 `script/style/iframe/object/embed/form/input/textarea/button` 和 `srcdoc/formaction`；图片仍允许 data URI。

## 界面语言（Phase 6）

顶栏有 `中文 / EN` 分段按钮。英文模式覆盖全部界面：按钮、标签、占位符、悬停提示、`title` / `aria-label`、空状态、弹窗、快捷键说明、浏览器标题和公共 DEMO。公共 DEMO 的题面、sample/input、符号 BPL 代码和符号 BPL 逐行注释都是英文；汉字 BPL 一栏保留中文代码，作为供中文读者对照的版本。用户自己导入的题面、代码、注释、总结和标题不会被自动翻译。

- `aoc:locale` 记住手动选择；`?lang=en` / `?lang=zh` 只覆盖本次打开。
- 切换不刷新，正在写的总结和代码不丢；`<html lang>` 同步更新。
- 文案在 `i18n/en.json` 和 `i18n/zh.json`，两边共用同一套 key；动态状态文案用模板规则补齐。
- `progress.html` 也接了同一个语言按钮；历史条目正文保留中文。
- 英文页顶部有 English quick start。英文模式默认打开符号 BPL 栏；切换到汉字栏时才显示中文代码。
- Study 解析同时接受中文标题 `### 符号 BPL / ### 汉字 BPL` 和英文标题 `### Symbolic BPL / ### Hanzi BPL (Chinese)`，两种写法都能正确读入两栏代码。

## 用户动画（Phase 7）

用户可以让自己的 AI 生成一个自包含的 `.aoc-anim.html`，上传到当前关卡。动画正文存 IndexedDB，关卡 MD 只存引用和 hash。

- 一个动画一个文件，和关卡 MD 放在同一个文件夹：`NN-slug--<animId>.aoc-anim.html`。
- 支持 2D canvas、DOM 和 3D Three.js；3D 用站内固定 `vendor/three.min.js`，不连 CDN。
- 预览 iframe 只开 `allow-scripts allow-pointer-lock`，不开 `allow-same-origin`；CSP 禁止联网、表单和子 frame。
- 文件格式、给 AI 的固定 instruction、2D/3D 模板和图片数量建议见 [`docs/aoc_animation_guide.md`](docs/aoc_animation_guide.md)。
- 动画面板有上传、打开、下载动画、删除；删除动画会同时移除当前关卡的引用。
- 写入文件夹时先写动画、全部成功后再写 MD；扫描文件夹会同时恢复关卡和动画，缺文件显示“缺少动画文件”，不静默丢。
- 写文件夹时逐字节比对旧动画；内容没变就跳过，只有动画真的变了才重写。
- Day 1 的 `0–99 转盘` 已经是独立文件，不再内置在 `index.html`：本地在 `user_levels/aoc_2025_levels/01-...--anim-day1-dial.aoc-anim.html`，公共 DEMO 在 `content/demo/demo--anim-day1-dial.aoc-anim.html`。打开对应 MD 时按需加载。

## 部署到阿里云时

BPL 计算在浏览器 WASM 里，不依赖服务端；页面不需要 `basedpl` Python 包，也不需要安装 Python BPL 轮子。

本地模式默认保留 `/study/save`、`/aoc/problem/*` 这些 Python 写接口，用来读写 Study 和题目 MD。

云端部署不要直接把整个目录上传，先生成白名单包：

```bash
python3 deploy/build_cloud.py
# 只带页面、引擎、kb、i18n、vendor 和 content/demo/demo.aoc.md；
# content/study/ 和 problem_library/ 会被排除。
```

启动云端只读服务：

```bash
AOC_STORAGE_MODE=cloud python3 deploy/serve_static.py 8792 dist/cloud
```

云端模式下服务器拒绝 `/study/save`、`/aoc/study/new`、`/aoc/problem/save`、`/aoc/fetch`，也不暴露 `content/study`、`problem_library`；用户的新关卡只写自己的浏览器，导出 MD 才落文件。

若只用 nginx 静态托管，页面读不到 `/aoc/mode` 会按云端只读模式运行，汉字/符号 BPL 能正常计算；保存 Study、保存题目、服务端取数会关闭，这是有意的 fail-closed 行为。

数据面板的 CSV 载入也已经和 Python 解耦：CSV 会直接生成 BPL 数据格，只走客户端 `•csv`，不再往服务端同步变量表。

## 隐私

`problem_library/` 里的 AoC 完整输入只在本机使用；`serve_static.py` 会拒绝 `/problem_library/` 的静态访问。不要把 `problem_library/` 上传到公开网页目录或公开 Git 仓库。

## Study `.md` 与“我的关卡” `.aoc.md` 的区别

这两类文件不是改个后缀就能互换：

- `content/study/**/NN_slug.md` 是 Study 笔记源文件；页面不再把它当 Study 选择列表，只有搜索索引和 `tools/export_study_levels.py` 读它。
- `*.aoc.md` 是 **可移植关卡包**，本地和云端“我的关卡”都认；必须带 `aoc_user_doc: 1` 和 `AOC:PROBLEM / SAMPLE / INPUT / STUDY / SUMMARY` 分区。

把 Study 的 `01_day1.md` 直接改名成 `01_day1.aoc.md`，扫描会报“缺少分区标记”，不会加载。需要转换时，用：

```bash
python3 tools/export_study_levels.py
```

默认输出到 `user_levels/aoc_2025_levels/`。它把 `problem_library/2025/NN.md` 的题面、样例、完整输入，和 `content/study/aoc_2025/NN_dayN.md` 的步骤、总结合成合法的 `.aoc.md`。Study 仍是写作源；改完 Study 后重跑这条命令，关卡文件夹里的 `.aoc.md` 会更新；已有的 `AOC:ANIMATIONS` 引用会被保留，不会把动画弄丢。

## 两套 Git：私有开发库与公开发布库

AoC 用两个**独立仓库**，不是同一个仓库的两个分支。Git 本身只有一套机制，区别在 `.git` 目录和远端：

1. **私有开发库**：本目录的 `.git`。记录站点功能、性能、Study 对话 MD、`problem_library/`、`docs/` 等全部开发历史。默认只在本地，或推到你自己的私有远端。
2. **公开发布库**：`~/Desktop/aoc-public-repo`，对应 GitHub `EmbraceLife/aoc-hanzi-bpl`。只放 `dist/cloud` 白名单产物，服务 GitHub Pages。它有自己干净的 `.git`，不包含私有库历史。

不要把两个库合成一个仓库再开 `public` 分支：分支仍共享同一个对象库，容易把私有历史带出去。

### 公开发布只允许这些内容

以 `deploy/build_cloud.py` 的白名单为准；要新增公开资源，先改白名单、重新构建，再同步。当前允许：

- `index.html`、`progress.html`
- `i18n/`、`engine/`、`kb/`、`vendor/`
- `content/demo/demo.aoc.md`
- `data_analysis/catalog.json`
- `iverson/arithmetic_ch1a.html`
- `deploy/serve_static.py`
- `CLOUD_DEPLOY.md`、`.nojekyll`、`README.md`
- 需要自定义域名时再加 `CNAME`

不要发布：

- `content/study/`：个人 Study 对话 MD 和索引
- `problem_library/`：AoC 完整题面/输入
- `docs/`：设计记录
- `tools/`、`start.sh`：本地开发脚本
- 私有库的 `.git/`
- 任何 `/Users/...` 绝对路径、密钥、token、密码、浏览器配置、截图

### 每次发布的操作

```bash
# 1. 在 AoC 本目录重新构建云端只读包
python3 deploy/build_cloud.py

# 2. 只把 dist/cloud 同步到公开仓库副本；保留公开库自己的 README 和 CNAME
rsync -a --delete \
  --exclude=.git \
  --exclude=README.md \
  --exclude=CNAME \
  dist/cloud/ ~/Desktop/aoc-public-repo/

# 3. 检查后提交、推送
cd ~/Desktop/aoc-public-repo
git status
git diff --stat
git add -A
git commit -m "Update AoC site: 新功能说明"
git push origin main
```

GitHub Pages 会在 `main` 更新后自动重建。公开库的 `README.md` 不会被 `rsync` 覆盖，可以单独修改并提交。

### 推送前自检

```bash
# 公开库中不应出现这些私有目录；输出 OK 才推送
git ls-files | grep -E '(^|/)(content/study|problem_library|docs|tools)/' \
  && echo 'PRIVATE FILE PRESENT' || echo 'OK'

# 粗查本地路径和常见密钥字样；有输出就逐条确认
git grep -nE '/Users/|BEGIN .*PRIVATE KEY|api[_-]?key|secret|password' \
  -- . ':!vendor' || true
```

### 历史规则

- 公开库的历史从 2026-11-28 开始；当前所有提交都只含公开站点文件，没有更早的私有历史。
- 以后每次发布只在它后面追加新 commit。
- 私有库的旧 commit 不会自动跟过来；前提是**不要**把私有库的 `.git` 复制进公开库，**不要**给私有库加公开 remote 后直接 push，**不要**用 `git push --mirror` 或 `git push --all`。
- 如果私人文件已经推上去，后面再 commit 删除**不能**把它从旧 commit 里抹掉；应按“已泄露”处理，先换掉相关密钥，再决定是否重写历史并强制推送。

## 设计文档

持久化、云端隔离、导入导出、中英文切换和用户上传 2D/3D 动画的分步方案见 [`docs/aoc_persistence_design.md`](docs/aoc_persistence_design.md)。

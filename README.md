# Advent of Code · BPL

A browser-based Advent of Code notebook for **Hanzi BPL** and **symbolic BPL**. No installation is needed: open a link, write BPL, and run it.

## Use it online

| Where you are | Open this |
| --- | --- |
| Mainland China | <http://139.196.93.152:8792/> |
| Outside mainland China | <https://embracelife.github.io/aoc-hanzi-bpl/> |

Both serve the AoC notebook. GitHub Pages is updated first; the mainland mirror is there for faster access. If one link is slow or unavailable, try the other.

The interface switches between Chinese and English. Add `?lang=en` to open it in English.

## Run it locally

Download this public repository and start the included static server:

```bash
git clone https://github.com/EmbraceLife/aoc-hanzi-bpl.git
cd aoc-hanzi-bpl
python3 deploy/serve_static.py 8792 .
```

Then open <http://localhost:8792/>.

On Windows, use `python` instead of `python3` if needed.

Your levels and experiments stay in the browser. Use **Export** to save a whole level as `.aoc.md`; animations, when present, are saved beside it as `.aoc-anim.html`. A single Experiment block can also be saved on its own as `.exp.md`.

## Keyboard shortcuts

Shortcuts work when you are not typing in a code or text field. On macOS use `⌘`; on Windows and Linux use `Ctrl`. The save/export shortcuts and the line-note `⌘↵` also work while the editor or note box is focused.

| Key | Action |
| --- | --- |
| `M` | Show or hide the summary panel |
| `P` | Show or hide the problem panel |
| `D` | Show or hide the data panel |
| `V` | Show or hide the animation panel |
| `O` | Show or hide the Study panel |
| `T` | Show or hide the Study table of contents |
| `S` | Save the current level to the browser |
| `⌘S` / `Ctrl+S` | Write the current level into an authorized folder |
| `⌘⇧S` / `Ctrl+Shift+S` | Export the current level (`.aoc.md` + summary + animation) |
| `G` | Share the current level to a public Gist or Gitee repository |
| `F` | Show only the code blocks marked for display |
| `A` | Turn “run as you type” on or off for all code blocks |
| `R` | Re-run all code blocks |
| `⌘↵` / `Ctrl+Enter` | Run the current block; when a line-note panel is open, toggle between rendering and editing the note |
| `B` | Open the keyboard shortcut panel |
| `/` | Search levels |
| `⌘D` / `Ctrl+D` | Add a multi-cursor at the next matching word |
| `Esc` | Close the current panel or overlay |
| `Option` / `Alt` | Hold and hover a red BPL symbol to open its 3D animation |
| `Q` | Open the quick-start guide |

### Line notes

Hover the note marker in the gutter (`＋` when the line has no note) to open a note for that line. An empty note opens directly in edit mode; an existing note opens rendered. Press `⌘↵` (`Ctrl+Enter`) to render it, then press the same shortcut again to go back to editing. Double-clicking the rendered text also returns to edit mode. `⌘V` (`Ctrl+V`) pastes an image into the note.

### Experiments

The bottom code-block group is **Experiment**. Each block there is usually a standalone BPL idea, not necessarily tied to an Advent of Code puzzle. Every Experiment block has three extra buttons:

- **Save** opens the system save dialog once for one `xxx.exp.md` file, then remembers the file handle by the block's stable `uid` in IndexedDB. Later saves write straight back to the same file without asking you to pick it again or confirm Replace. The file contains the block's Symbol BPL code, Hanzi BPL code, and line notes; it contains no AoC year, day, problem statement, sample, input, or Study.
- **Import** opens a file picker for one `xxx.exp.md` and replaces only that Experiment block's code, line notes, and name. It does not add a new block or touch the AoC problem, data, Study, or whole-level files.
- **Share** publishes only that `xxx.exp.md`. The first share creates a public Gist or Gitee repo; later shares update the same one, keeping the link unchanged and leaving the old versions in the Gist revision / Gitee commit history. Opening the share link loads a single Experiment block; the problem, data, and Study areas stay empty.
- The **Share Library** lists Experiment shares together with whole-level shares. Every record can be renamed, opened, and copied; opening an existing Experiment share link also adds it to the library.

To load an Experiment, use the normal import button and choose an `.exp.md` file. The page creates one Experiment block and leaves the AoC problem, data, and Study sections empty. A shared Experiment can be copied into your own levels with the usual “copy” button.

## Progress log

The site's build history, version notes and design decisions are in [`progress.html`](progress.html):

<https://embracelife.github.io/aoc-hanzi-bpl/progress.html>

Read it if you want to see how the site and its BPL step-by-step explanations grew over time.

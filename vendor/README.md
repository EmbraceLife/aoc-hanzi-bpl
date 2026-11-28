# vendor

本目录是为了让 AoC 页面离线/本地也能渲染 Markdown、图片和数学公式，不依赖公网 CDN。

- `marked.min.js`：Markdown 解析，MIT License。来源 <https://github.com/markedjs/marked>。
- `purify.min.js`：DOMPurify，HTML 清洗，Apache-2.0 / MPL-2.0。来源 <https://github.com/cure53/DOMPurify>。
- `tex-svg.js`：MathJax 3 的 SVG 输出组件，Apache-2.0。来源 <https://www.mathjax.org/>。

页面在 `index.html` 里用 `defer` 引入，只有打开某一行注释并点“渲染”时才会真正解析和排版公式。

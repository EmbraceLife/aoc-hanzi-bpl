⍝ Day 1 极简：转盘 + 一个可拖的指针。
⍝ data 只有一个 pos；拖动指针会改它，render 重新画整圈。
data←["pos":25]

render←{
  p←100|ω.pos
  R←((view.width⌊view.height)÷2)-42

  angles←(2×π÷100)×ι100
  off←0-π÷2
  内←∨(R-16)×○angles+off
  外←∨(R-2)×○angles+off

  ptr←∨R×○((2×π÷100)×p)+off

  [
    ["fill":"none" "stroke":"#d8cbb6" "stroke-width":2] circle (0 0),R;
    ["stroke":"#c9bd9f"] lines 内,外;
    ["fill":"#e8b34b"] circle 0 (0-R-8) 7;
    ["stroke":"#b4522a" "stroke-width":3] lines (0,0),ptr;
    ["fill":"#b4522a"] circle ptr,10
  ]
}

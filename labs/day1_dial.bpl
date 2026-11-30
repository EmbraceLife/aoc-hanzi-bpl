⍝ Day 1 · 镜头 A：同一串步长的两个投影。
⍝ 上：转盘 0..99；下：数轴上的真实累计位置。两处指针由同一个 time 驱动。
⍝ 样例的 10 步固定写在模型里；data 只留 time，所以拖动任何形状都只会改时间。
data←["time":0]
options←["fps":30]

tick←{["time":10|0.12+ω.time]}

render←{
  time←10⌊0⌈ω.time
  start←50
  steps←¯68 ¯30 48 ¯5 60 ¯55 ¯1 ¯99 14 ¯82
  raws←start,start++\steps
  i←((≢steps)-1)⌊⌊time
  f←time-⌊time
  a←raws.[i]
  b←raws.[i+1]
  raw←a+f×b-a

  R←((view.width⌊(view.height×0.76))÷2)-34
  angles←(2×π÷100)×ι100
  off←0-π÷2

  刻度内←∨(R-18)×○angles+off
  刻度外←∨(R-2)×○angles+off
  startPt←∨R×○((2×π÷100)×start)+off
  stopAngles←((2×π÷100)×raws)+off
  stopPts←∨R×○stopAngles

  arcRaw←a+((ι30)÷29)×b-a
  arcPts←∨R×○(((2×π÷100)×arcRaw)+off)
  ptr←∨R×○(((2×π÷100)×raw)+off)

  轴Y←(view.height÷2)-38
  轴左←0-R
  轴右←R
  轴值←¯200+50×ι7
  轴X←((轴值+50)×R)÷150
  轴刻度←轴X {["stroke":"#c9bd9f" "stroke-width":1] lines (ω,轴Y-5),(ω,轴Y+5)}¨ 轴X
  轴零X←((0+50)×R)÷150
  startX←((start+50)×R)÷150
  rawX←((raw+50)×R)÷150

  [
    ["fill":"none" "stroke":"#d8cbb6" "stroke-width":2] circle (0 0),R;
    ["stroke":"#c9bd9f" "stroke-width":1] lines 刻度内,刻度外;
    ["fill":"#e8b34b"] circle 0 (0-R-8) 5;
    ["fill":"#8a7e6b"] points stopPts;
    ["stroke":"#d9b28d" "stroke-width":4] path arcPts;
    ["stroke":"#b4522a" "stroke-width":3] lines (0,0),ptr;
    ["fill":"#b4522a"] circle ptr,7;
    ["fill":"#2a9d8f"] circle startPt,7;

    ["stroke":"#d8cbb6" "stroke-width":2] lines (轴左,轴Y),(轴右,轴Y);
    轴刻度;
    ["stroke":"#e8b34b" "stroke-width":2] lines (轴零X,轴Y-7),(轴零X,轴Y+7);
    ["fill":"#b4522a"] circle (rawX,轴Y),8;
    ["fill":"#2a9d8f"] circle (startX,轴Y),6
  ]
}


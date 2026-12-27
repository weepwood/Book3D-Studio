# 渲染性能诊断（V0.7）

此页记录旧引擎。当前版本复查旧指标时使用 `/?legacy&perf=1`。默认工作台请看[翻页与装订验证](studio-binding.md)。

在 URL 添加 `?perf=1`，读取 `.canvas-host` 的 `data-perf`、`data-perf-renderer`、`data-perf-gpu-supported`。样本最多保留 300 个；正常访问不执行采样。GPU 使用 EXT_disjoint_timer_query_webgl2 异步查询，遇到 disjoint 丢弃不可靠样本，不支持则报告空值。CPU frame 为一帧 JS 更新及提交耗时；inputToSubmit 从最近一次实际 dragPage 更新到提交完成，不是鼠标到屏幕的端到端延迟；frameGap 排除超过 500ms 的闲置间隔。分位数采用 floor((n-1)*p)，少量拾取样本不适合总体推断。

本地复现：`BOOK3D_CHROMIUM_EXECUTABLE='/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' BOOK3D_HARDWARE_GPU=1 npm run test:browser -- browser-tests/geometry-performance.spec.ts`。省略 BOOK3D_HARDWARE_GPU 时使用 SwiftShader，CI 默认不变。`render-perf.json` 由测试生成。测试包括开书、16 步鼠标拖动、释放到跨页 1；不将启动或软件/硬件差异视为优化前后对照。

2026-11-25 本机候选最终硬件运行，1280×800，ANGLE Metal Renderer: Apple M4，实际 201 帧：

|指标|n|P50 ms|P95 ms|
|---|---:|---:|---:|
|帧间隔|199|16.7|16.8|
|CPU frame|201|1.5|2.7|
|CPU pick|2|0.2|0.2|
|inputToSubmit|16|0.9|1.8|
|GPU render|200|0.939|1.395|

单次场景、非稳定压力基准。此前软件渲染样本（相机规格重建修复前）GPU P95 326.15ms、frameGap P95 183.4ms，不能与 M4 直接作优化倍率对比。真实高分屏、Windows GPU、厚块持续抓取、多页面并行、完整硬件输入到屏幕延迟仍需测量。

2026-11-25 后续连续交互测试（非上一测试同场景 A/B）：Apple M4，`BOOK3D_HARDWARE_GPU=1 npm run test:browser -- browser-tests/continuity.spec.ts`，实际659帧，最后300样本的帧间隔 P95 16.8ms、CPU frame P95 1.3ms、GPU P95 1.117ms；输入至提交10样本 P95 1.3ms，拾取2样本 P95 0.3ms。诊断同时启用 collision；117个活动页截面配对累计检查、观测峰值0；不代表全三维碰撞安全。禁止推导性能提升百分比。

## 画质分档与自适应分辨率（2026-12-19）

页面默认按渲染器自动分档，`.canvas-host` 的 `data-quality` 输出 `lite` / `full`，可用 `?quality=lite|full` 强制覆盖。

- **full（硬件 GPU）**：保留 MSAA、Retina 像素比（上限 2）、2048 阴影贴图（窄视口 512）、环境 IBL、纸面着色颗粒与 48×18 活动页网格；页面/封面程序化纹理提升至 960/1024 宽并提高各向异性过滤。
- **lite（软件光栅器：SwiftShader、llvmpipe、Basic Render Driver）**：关闭 MSAA、像素比 1、关闭实时阴影与环境 IBL、跳过着色器颗粒计算、活动页网格降为 32×12。以烘焙的径向渐变背景和柔和接触阴影替代实时阴影来维持纵深感。该档位面向无硬件 GPU 的预览环境（如部分内嵌预览面板）。
- 两个档位共用同一物理链/几何与拾取逻辑；仅影响渲染成本与纹理精度，不改变翻页脚本、碰撞检测或相机数值。
- **自适应分辨率**：动画期间若连续 10 帧间隔超过 32ms，renderer pixelRatio 按 0.2 步长下调（full 下限 0.5，lite 下限 0.6），并在 `data-pixel-scale` 记录当前缩放；只降不抖动。
- **帧内合并刷新**：一次 draw 内的 `setOpening` / `setDrop` / `setReading` 通过 `beginBatch/endBatch` 合并为一次几何与 GPU 链纹理刷新；相同姿态重复 `update` 不再重传链纹理。`pageGpu` 顶点着色器每个顶点只计算一次 `ppShape`（法线与位置共用），阴影深度材质与可见材质走同一形变。
- **页面纹理**：内置页纸纤维以确定性 160px 平铺图案烘焙进页面贴图，软件档位不执行逐像素 sin 噪声仍保留纸感；翻页悬浮工具条去掉实时 `backdrop-filter` 模糊，减少 WebGL 画布上方每帧合成开销。

本机 2026-12-19 复测（1280×800，默认 12 页，`?perf=1`，非受控环境、仅单次样本）：

|场景|渲染器|帧间隔 P50/P95 ms|CPU frame P50/P95 ms|GPU render P50/P95 ms|
|---|---|---|---:|---:|
|优化前·开书|SwiftShader|50.0 / 199.9|1.2 / 310.4|38.5 / 276.8|
|优化后·开书|lite (SwiftShader)|16.7 / 16.8|0.8 / 1.3|7.8 / 27.7|
|优化前·连续翻 4 页后|SwiftShader|50.1 / 116.7|0.6 / 4.0|48.7 / 89.1|
|优化后·连续翻 4 页后|lite (SwiftShader)|16.7 / 16.7|0.4 / 0.6|9.4 / 12.4|
|优化后·开书/连翻|full (Apple M4 Metal)|16.7 / 16.8|2.2 / 4.2, 1.8 / 2.6|1.2 / 1.7, 1.3 / 1.9|

测量时本机负载较高且为单次样本，不应视为稳定基准或性能提升百分比；软件档位受益主要来自去 MSAA、去 IBL、去实时阴影/粒子噪声与画布上模糊合成。真实 Windows、低端集成 GPU、移动设备仍需实测。

# Book3D Studio

[打开工作台](https://weepwood.github.io/Book3D-Studio/) · [下载稳定版](https://github.com/weepwood/Book3D-Studio/releases/latest) · [更新日志](CHANGELOG.md) · [问题跟踪](https://github.com/weepwood/Book3D-Studio/issues)

在浏览器里编辑封面、书脊和内页，预览翻页并导出 PNG。工作台复用本地阅读器的渲染环境和封面材质，书板、书脊、书芯与活动纸页由项目尺寸共同生成。独立演示保留原书的模型与翻页方式。详见[原版阅读器](docs/original-reader.md)、[翻页与装订验证](docs/studio-binding.md)和[迭代方案](docs/studio-iteration.md)。

## 运行和验证

使用 Node.js 22，运行 `npm ci` 和 `npm run dev`。首页打开编辑器，`/press/index.html` 展示原书，`/?legacy` 用于旧引擎回归测试。生产构建使用 `npm run build`。

运行 `npm test` 执行单元测试。安装 Playwright Chromium 后，运行 `npm run test:browser -- studio-motion studio-view original-reader` 检查默认工作台、翻页操作与原书演示。运行 `npm run test:binding` 扫描装订、穿插与相机构图，`npm run test:binding:stress` 追加固定种子的长时检查。下文 V0.8 的几何诊断说明适用于旧引擎。

复查生产分包时，先构建，再执行 `BOOK3D_PREVIEW=1 npm run test:browser -- original-reader studio-view studio-motion`。需要开发服务器源码的旧引擎测试继续使用默认命令。

保持本机开发服务运行，按需选择以下检查。切换到生产预览、按键响应和长书缓存的命令见[工作台验证步骤](docs/studio-binding.md#如何复验)。

| 目标 | 命令 |
| --- | --- |
| 浏览 120 张定位帧 | 运行 `npm run inspect:binding`，打开 `test-results/studio-poses/index.html`，按 `S` 切换装订线 |
| 检查透明图的书脊和纸根 | `npm run inspect:binding -- --seams` 检查开合、翻页和整叠跳转，`npm run inspect:binding -- --pickup` 检查按住纸页时的弯曲和反翻 |
| 检查实际抓住的点 | `npm run bench:drag`。加 `-- --angles` 比较 11 种视角，或加 `-- --dense` 逐像素检查大斜角 |
| 复测抬角和松手 | `npm run bench:drag -- --hover`、`npm run bench:drag -- --release`，后者可加 `--touch` 模拟单指 |
| 测量首次加载和翻页 | `npm run bench:load`、`npm run bench:studio`、`npm run bench:held` 分别记录启动、自动翻动和手持拖动 |
| 复现开书后立即翻页 | `npm run bench:opening` 测开书、点击下一页、按右方向键，附加 `-- --stalls` 模拟慢帧 |
| 检查传给显卡的网格 | `npm run bench:buffers` 统计上传字节并回读数据。耗时测量另行执行 |

## 工作台阅读

打开书籍后可点击纸面、拖动页角或使用左右方向键。拖动中按 Esc 可以取消。书页已在运动时可重新抓取，连续跳转会先让正在翻动的纸落稳。下方页码跟随实际显示的纸面。旋转检查后回到翻页模式可恢复之前的阅读构图。开启系统的减少动态效果选项后，自动开合和翻页直接到位。

支持 2 至 40 个印刷面。每张纸有正反两面，前后各有一张环衬。可导入本地图片，未提供图像的纸面使用扉页及六组循环图文样稿。厚度可自动估算或手动指定。当前模型按装订截面和纸张弧长计算形变，尚未验证所有连续动作下的接触。PNG 可选透明背景，最长边为 4096 像素。

## v0.10.0 · 连续翻页与装订

本版整合默认阅读器、工作台与装订模型。可从 [2 至 40 页的翻页复验](docs/studio-binding.md)查看实测数据、复现步骤和验证边界。[独立试验版](https://weepwood.github.io/Book3D-Studio/preview/) 保留 v0.9.0-preview.1 及其隔离的本地存储。

## V0.8.0 · 旧引擎的三维几何诊断
- 默认几何修复受书芯支撑时的后封面局部穿透，保留装订根部与书芯厚度。
- 新增 AABB/BVH 实际变形网格检测、穿透/共面/正常支撑分类、实体包含与非邻接自碰撞诊断。
- 可选实验模式包含几何反馈、线性轨迹扫掠及独立 Worker；正常渲染不启动 Worker。
- [几何诊断、验证边界及操作说明](docs/geometry-contact.md)。
- 尚非完整非线性连续碰撞证明；真实 Windows 与移动设备性能、原版精确材质与几何仍需验证。

## V0.7.0 · 书芯、阅读与编辑体验
- 五层装订曲面、厚书联动、真实层深拾取及厚块曲面间距约束。
- 阅读与旋转模式连续过渡、活动页固定构图、短窗口布局及统一控件。
- 批量素材导入和预览、透明 PNG、自定义最长边、依赖锁定与分包构建。
- 仍为独立解析式模型；有限网格采样不是全三维碰撞证明，Windows 和真实移动硬件尚未完成实测。
- 正式 Release 需通过候选 PR、主分支构建与生产部署验收。

## V0.6.0 · 阅读体验与渲染收口
- 阅读相机、双指缩放与单页吸附，双封面骨骼、厚块扭转及完整翻动生命周期。
- 原版参数驱动的纸面边缘光照与装订折缝、双次 PCF、纹理版本预热。
- [变更记录](CHANGELOG.md) · [原版视觉证据与限制](docs/stripe-press-parity.md)。
- 当前仍为独立程序化模型，不是 1:1 原版资产或完整软体物理；真实移动设备、精确相机和书芯形态仍需校准。

## V0.4.1 · 翻页物理与细节
- 帧率无关阻尼翻页、释放速度预测、拖拽取消、悬停页边拾取与页角局部形变
- 活动页从书芯中分离，落点与静止纸面匹配，背面透印纹理合成
- 专项几何与状态测试；仍为解析式近似，非完整纸张碰撞/布料物理

## V0.4 · 逐页阅读优先
- 180° 展开，独立双面页纹理、实时曲面网格、书芯厚度转移与页码
- 左右页点击、键盘、触摸拖动跟随、松手完成或回弹；可调曲率和时长
- 原创演示内页及最多 40 张本地图片的导入、排序、删除；配置兼容旧项目
- 当前为解析式曲面，不是完整软体物理；暂未支持 PDF 和高精度页角碰撞（透印已在 V0.4.1 实现）

## V0.3
- 可折叠、拖动调整面板；数字输入、视角切换、撤销重做（40 步）
- IndexedDB 多项目与本地素材库，读取旧 localStorage 项目，JSON 仍为自包含格式
- 封面、封底、书脊分别配置图像及裁剪位置，文字编辑
- 材质更新与几何重建分离；几何尺寸变化仍重建模型
- 暂不支持跨标签页编辑冲突合并、自由图层排版与真正正交投影

## V0.2
- 五节骨骼蒙皮封面、连续权重与可调柔性；刚性模式可将柔性设为 0
- 前后分组书芯、开合联动、封面厚度、圆角、书芯内缩和方背/圆背
- 真实物体射线点击，旧版 JSON 自动填充新字段

## V0.1
- Three.js WebGL 实时渲染、环境光、阴影、旋转缩放
- 可调书籍尺寸、书脊、书页边缘、刚性封面开合
- 布面、哑光、光面，内置文字排版及自定义封面
- 点击、悬停倾斜和自由旋转模式
- JSON 导入导出、PNG 截图、本地自动保存
- 独立 TypeScript runtime，不依赖 React

## 本地开发

Node.js 22:
```sh
npm ci
npm run dev
npm test
npm run build
```

GitHub Pages：在 Settings → Pages → Build and deployment 中选择 GitHub Actions，然后运行 Deploy Pages 工作流。

## 后续路线

- 0.2：分段封面蒙皮、书芯联动、圆角及书脊结构（已实现）
- 0.3：属性工作台、撤销重做、素材存储与管理（已实现基础版本）
- 0.4：逐页阅读与曲面翻页（优先实施）
- 0.5：独立烫金、压印、粗糙度遮罩及高级材质
- 0.6：阅读相机、触摸、双封面及厚块物理、纸面渲染（本次收口）
- 后续：独立 HTML / Web Component / SDK 导出、GLB（尚未实现）
- 0.7：事件条件动作编辑器及时间轴
- 0.8：多书籍模板
- 0.9：性能与视觉回归
- 1.0：正式发布

日常 CI 仅测试和构建（含类型检查）；高风险渲染及导出改动专项验证；正式发布完整浏览器验收。

以下记录保留旧引擎的历史设计。当前默认阅读器的实现与限制见[翻页与装订验证](docs/studio-binding.md)。项目 JSON 可重新导入本工作台，暂未提供通用网页嵌入导出。

翻页专项浏览器测试：安装 Chromium（`npx playwright install chromium`）后运行 `npm run test:browser`。仅核心翻页文件变化时额外触发 Reader smoke，不影响普通文档 PR。

原版对齐专项：详见 [Stripe Press 对照与验收](docs/stripe-press-parity.md)。参考控制器的拖拽和吸附替代自主速度预测；未确认的局部悬停卷曲暂不模拟。原始默认参数与未完成的形变差异明确记录。

V0.4.2：GPU 33×2 链纹理与同步深度形变，最多六张同向活动纸张、厚度与角度顺序约束；V0.5 后已接入曲面书芯和成组抓取。

V0.5：原版整体适配（曲面书芯、活动叶连续、封面及落页时序、重新抓取、边缘成组、原版光照参数）。独立模型限制与原版差异详见对照文档。

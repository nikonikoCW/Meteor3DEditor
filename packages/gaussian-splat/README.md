# @meteor3d/gaussian-splat

独立的 Three.js 3D Gaussian Splatting 渲染库。每个模型对应一个 `SplatMesh`，每个场景共享一个 `GaussianSplatRenderer`。模型可以分别移动、隐藏和删除，所有可见高斯按相机深度统一排序。两个模型相交时，按整个模型排序会让遮挡关系出错。

## 工程边界

Core 在 rendererReady 完成后按需创建场景共享批次。PersistenceManager.loadGaussianSplat() 使用此包加载高斯 PLY、SOG 和 SOG meta.json，保留原有 Group、BID、中心偏移与 BVH 拾取。原脚本路径继续转导出这两个类。

运行时依赖如下。

```mermaid
flowchart TD
  scene[Scene Editor] --> core["@meteor3d/core"]
  app[App Editor / SDK] --> core
  core --> lib["@meteor3d/gaussian-splat"]
  core --> three["three 0.188.0"]
  lib --> three
  lib --> worker["Module Worker · PLY / SOG"]
  assets[Asset Manager] --> server[资产服务]
  worker -->|fetch| server
```

| 模块 | 职责 | 资源归属 |
| --- | --- | --- |
| Core | 创建场景、相机、渲染器，驱动帧循环，管理 BID、外层 Group、拾取和持久化 | 宿主、代理几何体和场景生命周期 |
| [SplatMesh](src/SplatMesh.js) | 模型变换、异步加载、局部包围盒、逐点访问 | 单个加载任务和解码数据 |
| [loaders](src/loaders/) | 解析 URL，在 Worker 下载、解码并转移数组所有权 | 每次请求一个 Worker，成功、失败、取消均结束 |
| [GaussianSplatRenderer](src/GaussianSplatRenderer.js) | 在 Three.js 的 onBeforeRender 中收集可见且匹配相机图层的模型 | 每个场景一个批次，借用宿主 renderer |
| [render/gpu](src/render/gpu/) | 静态数据打包、WGSL 投影和剔除、三轮 8 位基数排序、间接绘制 | StorageBuffer、间接绘制参数、材质与几何体 |
| [render/cpu](src/render/cpu/) | CPU 两轮 16 位基数排序，TSL 在顶点阶段投影 | 数据纹理、实例索引、材质与几何体 |

两个批次都提供 `geometry`、`material`、`prepare(models, camera)` 和 `dispose()`。模型列表或数据引用变化会重建静态资源，矩阵变化只更新变换和必要的排序。当前切换显隐也可能触发整批重建，大场景需要测量这一成本。

直接访问 Three.js 后端的代码集中在 [ThreeGPUAdapter.js](src/render/gpu/ThreeGPUAdapter.js)。Three.js 使用精确版本的 peer 依赖，升级时应一起验证存储属性、间接绘制、模型增删和资源释放。库不依赖 Core、Vue、Spark 或业务 API。

## 开发与构建

在仓库根目录执行，首次使用或拉取新包后先运行 `pnpm install --frozen-lockfile`。

| 命令 | 用途 |
| --- | --- |
| `pnpm dev:splat` | 打开 Vite 输出的本地地址。验证页在内存生成两个交叉的 PLY 模型，无需后端 |
| `pnpm test:splat` | 运行 Node 测试，覆盖解码、打包、排序、取消、局部边界和容量检查 |
| `pnpm build:splat` | 生成 `dist/meteor3d-gaussian-splat.js` 以及 `dist/assets/splat.worker-*.js` |

工作区直接导入源码入口 `index.js`，由 Vite 处理模块 Worker。单独部署构建产物时保留整个 `dist` 目录结构，宿主需要解析 `three/webgpu` 与 `three/tsl`。Worker 使用相对路径，远程模型和 SOG 图片需要允许跨域读取。

## 使用

```js
import { GaussianSplatRenderer, SplatMesh } from "@meteor3d/gaussian-splat";

// renderer 为宿主创建的 WebGPURenderer。一个 scene 只执行一次。
await renderer.init();
const batch = new GaussianSplatRenderer({ renderer });
scene.add(batch);

// 每个模型单独加载。宿主继续使用原有的 renderer.render(scene, camera)。
const model = new SplatMesh({ url: "/assets/example.ply", useSh: true });
await model.initialized;
scene.add(model);

// 删除模型时调用 model.dispose()，加载期间调用会使 initialized 以 AbortError 拒绝。
// 销毁场景时先释放所有模型和 batch.dispose()，最后由宿主释放 renderer。
```

构造批次时根据实际设备选路。已初始化的 WebGPU 默认用 GPU 排序，`gpuSort: false` 强制 CPU 排序。WebGPURenderer 使用 WebGL2 后端时走 CPU 路径。提前创建批次会固定为 CPU 路径。两条路径都需要 GPU 绘制。混合场景保持 `directSRGB: false`，`minPixelRadius` 仅对 GPU 路径生效。可用 `batch.brightness` 调整亮度。

## 数据和扩展

Worker 返回 `{ count, splats, sh, shTerms }`。按 [layout.js](src/data/layout.js) 读取，每个高斯占 14 个 Float32，依次为中心 xyz、线性缩放 xyz、四元数 xyzw、RGB 和透明度。球谐系数单独存储，每点 0、3、8 或 15 项，每项 RGB 三个 Float32。把 `model.data` 当作只读数据，原地修改不会触发重建。`forEachSplat` 会复用临时对象。

| 输入 | 范围 |
| --- | --- |
| PLY | 小端二进制，仅 vertex 元素，float 属性，头部在前 4096 字节内 |
| SOG | v2/v3，支持根目录含 meta.json 的 .sog 或 .zip，以及可解析相对图片地址的 meta.json。需要 Worker 支持 ImageDecoder |
| Blob 或无扩展名 URL | 显式传入 `format: "ply"` 或 `format: "sog"`，默认按 PLY 处理 |
| .splat、.spz、.ksplat、.rad | 资产服务允许上传，新包尚无相应解码器 |

增加格式时，在 `loaders/` 下实现解码器，更新格式判断和 Worker 分发，用小样本验证坐标、缩放、四元数、透明度与 SH 排列。只要输出契约不变，两套排序与材质代码就可以复用。

## Core 集成验证

编辑器使用独立 Worker。Core SDK 的 UMD 和 ES 构建使用 Vite 内联 Worker，部署站点需允许 blob: Worker。模型下载与资源集的相对路径仍由资产服务提供。

取景使用 getFocusBox() 处理异常大的离群点，不改变 getBoundingBox(false) 计算的模型中心。恢复失败的高斯对象会阻止覆盖原场景。验收清单见 [WebGPU 实施详案](../../plan/WebGPU实施详案.html#phase3A)。

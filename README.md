<div align="center">

# 🧱 PixelForge

**一条命令，把「批量去水印」和「AI 画质增强」搬进你自己的服务器。**

*Self-hosted, CPU-only image toolkit — batch watermark removal & Real-ESRGAN super resolution. No GPU, no cloud upload, no tracking.*

[![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](docker-compose.yml)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](package.json)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](image-enhancer/requirements.txt)
[![CPU only](https://img.shields.io/badge/GPU-not%20required-success)](image-enhancer/engine.py)
[![Self-hosted](https://img.shields.io/badge/100%25-self--hosted-blueviolet)](#-为什么值得一个-star)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](#-一起搞)
[![Stars](https://img.shields.io/github/stars/axiong5500/pixel-forge?style=social)](https://github.com/axiong5500/pixel-forge/stargazers)

[🚀 30 秒启动](#-30-秒跑起来) · [✨ 亮点](#-为什么值得一个-star) · [📱 界面](#-长什么样) · [🏗 架构](#-架构) · [📡 API](#-api) · [🗺 Roadmap](#-roadmap) · [🤝 贡献](#-一起搞)

</div>

---

## ⚡ 30 秒跑起来

服务器只需要 **Docker** + **Docker Compose**（[安装文档](https://docs.docker.com/engine/install/)）。

```bash
curl -fsSL https://raw.githubusercontent.com/axiong5500/pixel-forge/main/deploy.sh | bash
```

等价的手动方式，也就三行：

```bash
git clone https://github.com/axiong5500/pixel-forge.git
cd pixel-forge
docker compose up -d --build
```

脚本会自动：检查 Docker → 下载/更新仓库 → 由 `.env.example` 生成 `.env` → 构建并启动 → 打印访问地址。首次构建要装依赖和下载模型，约 5～15 分钟。

| 服务 | 地址 | 用途 |
| --- | --- | --- |
| 批量去水印 | `http://服务器IP:5173` | 智能识别水印 + 手动标注 + 批量修复 |
| AI 画质增强 | `http://服务器IP:5180` | 2× / 3× / 4× 超分放大 |

手机和服务器在同一网络时，直接用手机浏览器打开即可 —— 页面本来就是按 APP 做的，支持拍照直传。

> Windows 用户：`irm https://raw.githubusercontent.com/axiong5500/pixel-forge/main/deploy.ps1 | iex`

---

## ✨ 为什么值得一个 Star

| | |
| --- | --- |
| 🔒 **图片不出内网** | 没有第三方 API、没有账号、没有埋点。原图从手机直接进你自己的容器，处理完就返回，服务端不落盘、不留临时文件。 |
| 💻 **纯 CPU 跑 AI 超分** | Real-ESRGAN 走 OpenVINO CPU 推理 + tile 分块，家用 NAS、迷你主机、2 核小服务器都能跑，不需要显卡。 |
| 📉 **三级优雅降级** | `Real-ESRGAN → EDSR/FSRCNN → LANCZOS`。模型没下下来、断网、低配机器都不会白屏，接口照样能返回图片。 |
| 📱 **真·移动端交互** | 拍照/相册、横向缩略图条、框选/画笔/橡皮、双指缩放、蒙版透明度、原图与结果对比滑块、底部固定操作栏。不是把桌面网页缩小。 |
| 🧩 **零前端构建** | 原生 JS + Canvas，`public/` 里改一行，刷新页面就生效。没有 webpack、没有 Vite、没有 `npm run build`。 |
| 📦 **一次请求，批量返回** | 一次上传最多 20 张，服务端同步逐张处理并打成 ZIP；文件名清单走 `X-Result-Manifest` 响应头，前端用 JSZip 解压预览。没有任务队列、没有轮询、没有 Redis。 |

> **刻意做的减法**：单次上限 20 张、单张 20MB，服务端与前端双重校验。早期做过支持 1000 张的任务队列 + 进度轮询版本，发现对个人/小团队场景是纯粹的复杂度负担，于是删干净了。想要更大批量，fork 后改 `MAX_FILES` 即可，架构不会挡路。

---

## 📱 长什么样

真实 390×844 手机视口截图，走完整「上传 → 识别 → 处理 → 预览 → 下载」流程截取，不是静态 mock。

**批量去水印**

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/01-watermark-home.png" width="220" alt="去水印首页"/><br/><sub>空状态 + 标注工具箱</sub></td>
    <td align="center"><img src="docs/screenshots/02-watermark-mask.png" width="220" alt="智能识别蒙版"/><br/><sub>上传后智能识别出的红色蒙版</sub></td>
    <td align="center"><img src="docs/screenshots/03-watermark-result.png" width="220" alt="处理结果"/><br/><sub>对比滑块 + 结果卡片</sub></td>
  </tr>
</table>

**AI 画质增强**

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/04-enhancer-settings.png" width="260" alt="增强设置"/><br/><sub>引擎 / 模型 / 倍数 / 输出设置</sub></td>
    <td align="center"><img src="docs/screenshots/05-enhancer-result.png" width="260" alt="增强结果"/><br/><sub>结果卡片 + 下载全部 ZIP</sub></td>
  </tr>
</table>

> 截图里结果卡片显示 `stub`，是因为截图环境没有装 AI 模型；镜像里模型下载成功后会显示 `realesrgan` 或 `opencv`。可用 `curl http://服务器IP:5180/api/health` 确认。

---

## 🏗 架构

```mermaid
flowchart TB
  U["📱 手机 / 浏览器<br/>Canvas 标注 · 对比预览 · JSZip 解压"]

  subgraph dc["🐳 Docker Compose（一份文件，两个独立容器）"]
    direction LR
    W["watermark-remover :5173<br/>Node.js · sharp · OpenCV.js (WASM)"]
    E["image-enhancer :5180<br/>Python · OpenVINO · dnn_superres"]
  end

  R1["① Real-ESRGAN OpenVINO (CPU)"]
  R2["② EDSR / FSRCNN"]
  R3["③ LANCZOS 插值"]

  U -->|"POST /api/detect · /api/process"| W
  U -->|"POST /api/enhance"| E
  W -->|"application/zip + X-Result-Manifest"| U
  E -->|"application/zip + X-Result-Manifest"| U
  E --> R1
  R1 -.->|"模型缺失"| R2
  R2 -.->|"模型缺失"| R3
```

两个服务**完全解耦**：各自的 Dockerfile、各自的端口、各自的健康检查，可以只起其中一个，也可以分别扔到不同机器上。没有共享数据库，没有共享卷，没有隐藏的相互依赖。

---

## 🧩 两个服务

| | 批量去水印 `watermark-remover` | AI 画质增强 `image-enhancer` |
| --- | --- | --- |
| 端口 | `5173` | `5180` |
| 运行时 | Node.js 20 + WASM | Python 3.12 |
| 核心依赖 | `sharp`（编解码 / EXIF 方向）、`@techstark/opencv-js`、`jszip`、`busboy` | `Pillow`、`numpy`、`opencv-contrib-python-headless`、`openvino`、`huggingface-hub` |
| 算法 | 多尺度暗异常检测 + 形态学 + 区域约束；`cv.inpaint` Telea / NS | Real-ESRGAN（x4plus / x2plus / anime）、EDSR、FSRCNN |
| 输入 | 图片 + 共享蒙版（自动识别或手动标注） | 图片 + 引擎/模型/倍数参数 |
| 输出 | ZIP（PNG / JPG / WEBP，可调质量与命名模板） | ZIP 或单图直出（`pack=false`） |
| 限制 | 单次 20 张 / 单张 20MB | 单次 20 张 / 单张 20MB |

---

## 🔧 设计取舍

写给打算读源码或者二次开发的你：

| 决策 | 选择 | 为什么 |
| --- | --- | --- |
| 去水印推理放哪 | 服务端 WASM，不做纯浏览器版 | 早期做过全前端 OpenCV.js，手机上大图容易 OOM 且各浏览器 WASM 表现不一；放服务端还能用 `sharp` 统一处理 EXIF 旋转 |
| 超分怎么跑 | OpenVINO CPU + tile 分块（`TILE_SIZE` / `TILE_PAD` 可调） | 目标设备是 NAS 和小服务器，不假设有 GPU；分块能把峰值内存压住 |
| 模型谁提供 | 构建期预下载，不运行时联网 | 容器启动即可离线工作；`download_models.py` 失败只告警，不阻断构建 |
| 批量结果怎么传 | 单个 ZIP + base64 JSON 清单响应头 | 避免 N 个并发请求、避免服务端临时目录与清理逻辑；前端一次解压就能预览全部结果 |
| 水印自动识别 | 多尺度 sigma 融合（12/16/20/24）+ 中心区域约束 + 顶部排除 + 填充率过滤 | 用真实带水印素材回归时，单尺度会漏检（sigma 20 成功、21 就漏），且早期版本会误删图片顶部编号 |
| 修复算法 | 矩形蒙版 + Telea | 对比过轮廓蒙版与 NS：轮廓会漏 Logo，NS 会产生条纹；矩形 + Telea 在真实素材上最稳 |
| 前端工程化 | 原生 JS，不引入框架和打包器 | 两个页面都是单页工具，引入构建链只增加贡献门槛；`public/` 目录即最终产物 |

---

## 📡 API

两个服务都是极简 HTTP + `multipart/form-data`，`curl` 就能调，方便接进你自己的脚本或流水线。

| 服务 | 方法 | 路径 | 说明 |
| --- | --- | --- | --- |
| 去水印 | `GET` | `/api/health` | 健康检查 |
| 去水印 | `POST` | `/api/detect` | 上传首图，返回水印蒙版（base64 PNG data URL） |
| 去水印 | `POST` | `/api/process` | 多图 + 蒙版，返回 ZIP |
| 增强 | `GET` | `/api/health` | 健康检查，含已就绪模型列表 |
| 增强 | `GET` | `/api/models` | 可用模型清单 |
| 增强 | `POST` | `/api/enhance` | 多图增强，返回 ZIP 或单图 |

**智能识别水印区域**

```bash
curl -s http://localhost:5173/api/detect \
  -F "image=@photo.jpg" -F "strength=2" | jq -r '.mask'
```

**批量去水印**

```bash
curl -s -D headers.txt -o result.zip http://localhost:5173/api/process \
  -F "image=@photo1.jpg" -F "image=@photo2.jpg" \
  -F "mask=@mask.png" \
  -F 'payload={"mode":"smart","algorithm":"telea","format":"auto","quality":92,"suffix":"_clean"}'
```

**AI 超分（2×，输出 JPG）**

```bash
curl -s -o enhanced.zip http://localhost:5180/api/enhance \
  -F "images=@photo.jpg" \
  -F 'options={"engine":"auto","model":"auto","scale":2,"format":"jpg","quality":90}'
```

单图想直接拿图片而不是 ZIP，加 `"pack":false`：

```bash
curl -s -o big.png http://localhost:5180/api/enhance \
  -F "images=@photo.jpg" -F 'options={"pack":false,"scale":4,"format":"png"}'
```

**读结果清单**（文件名、尺寸、实际使用的引擎都在里面）

```bash
python -c "import base64,json; l=[x for x in open('headers.txt') if x.lower().startswith('x-result-manifest:')][0]; print(json.dumps(json.loads(base64.b64decode(l.split(':',1)[1])), ensure_ascii=False, indent=2))"
```

---

## ⚙️ 配置

```bash
cp .env.example .env
```

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `5173` | 去水印对外端口 |
| `ENHANCER_PORT` | `5180` | 画质增强对外端口 |
| `MAX_FILES` | `20` | 单次最多处理图片数 |
| `MAX_FILE_SIZE` | `20971520` | 单张上限（字节，20MB） |
| `MAX_SIDE` | `2200` | 去水印：超大图处理前等比缩小的边长 |
| `MAX_INPUT_SIDE` | `1600` | 增强：推理前等比缩小的边长 |
| `TILE_SIZE` / `TILE_PAD` | `256` / `10` | 超分分块大小与重叠，内存不足调小 `TILE_SIZE` |
| `ENHANCER_ENGINE` | `auto` | `auto` / `realesrgan` / `opencv` / `stub` |
| `HF_ENDPOINT` | 空 | 构建期 HuggingFace 镜像 |
| `GITHUB_RAW_BASE` | 空 | 构建期 GitHub raw 加速前缀 |
| `SKIP_REALESRGAN` | `0` | 设 `1` 跳过 Real-ESRGAN 模型，只用 OpenCV 超分（约 40MB，构建快很多） |

改完 `docker compose up -d --build`。

**国内服务器加速**：在 `.env` 里填

```dotenv
HF_ENDPOINT=https://hf-mirror.com
GITHUB_RAW_BASE=https://ghfast.top/https://raw.githubusercontent.com
```

模型下载失败**不会让构建失败**，服务会自动降级；`curl http://localhost:5180/api/health` 看 `models` 是否为空即可判断 AI 引擎有没有就绪。

**只起一个服务**

```bash
docker compose up -d --build watermark-remover
docker compose up -d --build image-enhancer
# 或独立构建
cd image-enhancer && docker build -t image-enhancer . && docker run -d -p 5180:5180 image-enhancer
```

---

## 🧪 排错与已知局限

| 现象 | 处理 |
| --- | --- |
| 构建慢 / 模型下载失败 | 设 `SKIP_REALESRGAN=1`，或配置上面两个加速变量后 `docker compose up -d --build image-enhancer` |
| 内存不足 / 容器被 kill | 调小 `MAX_INPUT_SIDE` 与 `TILE_SIZE`，或减少单次图片数 |
| 端口冲突 | 改 `.env` 的 `PORT` / `ENHANCER_PORT` 后重新 `up -d --build` |
| 想看日志 | `docker compose logs -f`、`docker compose ps` |
| 更新版本 | `git pull && docker compose up -d --build` |
| 卸载 | `docker compose down`（无数据卷，不会残留） |

如实说明边界，免得你踩坑：

- 去水印是 **OpenCV 扩散式修复**，不是生成式模型：能抹掉文字/Logo，但**无法重建蜂窝状等复杂底纹**，大面积水印会留下浅色斑块，小范围标注效果更好。
- Real-ESRGAN 对人脸与文字不总是理想，复杂退化场景效果有限；纯 CPU 超分属于计算密集任务，大图请耐心等。
- **没有内置鉴权与 HTTPS**。公网部署务必在前面挂 Nginx / Caddy 做反向代理并加访问控制，别把端口直接裸露到公网。
- 服务链路已按 compose 的环境变量在本机跑通端到端验证（识别、批量 ZIP、结果尺寸、20 张上限、健康检查、手机视口流程）；镜像本身请在装了 Docker 的机器上构建一次，`docker compose ps` 看到两个 `healthy` 即就绪。

---

## 🗺 Roadmap

想法都摊开，欢迎认领：

- [ ] GitHub Actions 自动构建镜像并推送 GHCR（省掉首次本地构建）
- [ ] 可选的 CUDA / GPU 后端
- [ ] 生成式修复（LaMa 类）改善复杂底纹
- [ ] 简易 API Key 鉴权 + 可选登录
- [ ] PWA：添加到主屏、离线可用
- [ ] 中英双语 UI
- [ ] 目录监听 / watch folder 批量模式
- [ ] 结构化日志与 Prometheus 指标

有别的想法？[开个 issue](https://github.com/axiong5500/pixel-forge/issues) 聊聊。

---

## 🤝 一起搞

PR 和 issue 都欢迎，不需要先打招呼。**适合第一次贡献的小任务**：补一个 README 翻译、给 API 加示例、优化移动端某个交互、加一个输出格式、写个测试脚本。

不用 Docker 也能本地开发：

```bash
# 去水印服务
npm ci
node server.js                 # http://localhost:5173

# 画质增强服务
cd image-enhancer
pip install -r requirements.txt
python app.py                  # http://localhost:5180
```

两个服务都是标准库级 HTTP 层（Node `http` / Python `http.server`），没有框架魔法；前端在各自的 `public/`，改完刷新即可。提交前跑一下 `node --check` / `python -m py_compile` 就行。

如果这个项目帮你省下了手动修图的时间，**点个 ⭐ 让更多人看到** —— 对个人开源项目来说，这是最实在的支持。

---

## 🙏 致谢

站在这些项目的肩膀上：[OpenCV](https://opencv.org/) · [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) · [OpenVINO](https://github.com/openvinotoolkit/openvino) · [sharp](https://github.com/lovell/sharp) · [JSZip](https://github.com/Stuk/jszip) · [EDSR / FSRCNN 预训练模型](https://github.com/Saafke) · [Real-ESRGAN OpenVINO 转换模型](https://huggingface.co/ibrhr/Real-ESRGAN-OpenVINO)。

---

<div align="center">

**PixelForge** · MIT License · 用 🍵 和 CPU 构建

</div>

# 图片工具箱：批量去水印 + AI 画质增强

两个独立的 Docker 服务，一条命令拉起，手机浏览器直接上传使用。

| 服务 | 默认端口 | 说明 | 技术栈 |
| --- | --- | --- | --- |
| `watermark-remover` | `5173` | 批量一键去水印，支持智能识别 + 手动框选/画笔标注 | Node.js + sharp + OpenCV.js |
| `image-enhancer` | `5180` | AI 超分提升画质，2×/3×/4× 放大 | Python + OpenVINO Real-ESRGAN / OpenCV dnn_superres |

两个服务共用一份 `docker-compose.yml`，也可以分别进各自目录单独构建部署。

---

## 一、回家一键部署

服务器只需装好 **Docker** 和 **Docker Compose**（[安装文档](https://docs.docker.com/engine/install/)）。

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/axiong5500/kieslect-image-tools/main/deploy.sh | bash
```

或者手动三步：

```bash
git clone https://github.com/axiong5500/kieslect-image-tools.git
cd kieslect-image-tools
./deploy.sh
```

### Windows（PowerShell）

```powershell
irm https://raw.githubusercontent.com/axiong5500/kieslect-image-tools/main/deploy.ps1 | iex
```

或者手动：

```powershell
git clone https://github.com/axiong5500/kieslect-image-tools.git
cd kieslect-image-tools
.\deploy.ps1
```

脚本会：检查 Docker → 下载/更新仓库 → 自动复制 `.env.example` 为 `.env` → `docker compose up -d --build` → 打印访问地址。

首次构建需要下载系统包、npm/pip 依赖和 AI 模型，约 5～15 分钟（取决于网络与 CPU）。完成后：

- 去水印：<http://服务器IP:5173>
- AI 画质增强：<http://服务器IP:5180>

手机与服务器在同一网络时，直接用手机浏览器打开上面地址即可（页面为 APP 端排版）。

---

## 二、目录结构

```
.
├── docker-compose.yml          # 一键编排两个服务
├── .env.example                # 配置模板（复制为 .env）
├── deploy.sh / deploy.ps1      # 一键部署脚本
├── server.js                   # 去水印服务 HTTP API
├── lib/engine.js               # 去水印图像引擎（sharp + OpenCV.js）
├── public/                     # 去水印移动端前端
├── image-enhancer/
│   ├── app.py                  # 画质增强 HTTP API
│   ├── engine.py               # Real-ESRGAN / OpenCV 超分引擎
│   ├── download_models.py      # 构建阶段预下载模型
│   ├── requirements.txt
│   ├── Dockerfile
│   └── public/                 # 画质增强移动端前端
├── Dockerfile                  # 去水印服务镜像
├── package.json
└── make_samples.py             # 生成测试图片（可选）
```

`node_modules/`、`image-enhancer/models/`、测试图片不入库，构建时自动生成或下载。

---

## 三、配置

```bash
cp .env.example .env
```

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `5173` | 去水印服务对外端口 |
| `ENHANCER_PORT` | `5180` | 画质增强服务对外端口 |
| `MAX_FILES` | `20` | 单次最多处理图片数 |
| `MAX_FILE_SIZE` | `20971520` | 单张上限（字节，20MB） |
| `MAX_SIDE` | `2200` | 去水印：超大图处理前等比缩小的边长 |
| `MAX_INPUT_SIDE` | `1600` | 画质增强：推理前等比缩小的边长 |
| `TILE_SIZE` / `TILE_PAD` | `256` / `10` | 超分分块大小与重叠，内存不足可调小 `TILE_SIZE` |
| `ENHANCER_ENGINE` | `auto` | `auto` / `realesrgan` / `opencv` |
| `HF_ENDPOINT` | 空 | 构建时用 HF 镜像下载 Real-ESRGAN 模型 |
| `SKIP_REALESRGAN` | `0` | 设为 `1` 跳过 Real-ESRGAN 模型，只用 OpenCV 超分 |
| `GITHUB_RAW_BASE` | 空 | 构建时 GitHub raw 加速前缀，用于下载 OpenCV 超分模型 |

改完执行 `docker compose up -d --build`。

### 国内网络加速

在 `.env` 中取消注释并按需填写：

```dotenv
HF_ENDPOINT=https://hf-mirror.com
# OpenCV 超分模型（EDSR/FSRCNN）走 GitHub raw，国内可填加速前缀
GITHUB_RAW_BASE=https://ghfast.top/https://raw.githubusercontent.com
```

保存后重建即可（compose 会自动把这两个值作为 build arg 传入）：

```bash
docker compose up -d --build image-enhancer
```

模型下载失败**不会导致构建失败**，服务会自动回退到 OpenCV EDSR / FSRCNN；若两个来源都失败，则退化为 LANCZOS 插值放大（接口仍可用，但不再是 AI 超分）。若完全不需要 Real-ESRGAN，设 `SKIP_REALESRGAN=1` 可显著加快构建。

构建完成后可确认模型是否真的就绪（`models` 里应出现对应引擎）：

```bash
curl http://服务器IP:5180/api/health
```

---

## 四、单独部署某个服务

```bash
# 只起去水印
docker compose up -d --build watermark-remover

# 只起画质增强
docker compose up -d --build image-enhancer

# 或进入子目录独立构建
cd image-enhancer && docker build -t image-enhancer . && docker run -d -p 5180:5180 image-enhancer
```

---

## 五、使用说明

**去水印**：上传图片 → 首图智能识别水印区域（或手动框选/画笔标注）→ 选择修复算法 Telea/NS、输出格式与质量 → 开始处理 → 预览并下载单图或 ZIP。标注默认应用到全部图片。

**AI 画质增强**：上传图片 → 选择引擎/模型、放大倍数（2×/3×/4×）、输出格式 → 开始增强 → 预览并下载。支持 2～4 倍任意缩放与原图透明通道保留。

两个服务均为**单次最多 20 张、单张 20MB**，服务端与前端双重校验。

---

## 六、API 速查

| 服务 | 接口 | 说明 |
| --- | --- | --- |
| 去水印 | `GET /api/health` | 健康检查 |
| 去水印 | `POST /api/detect` | 上传首图，返回水印蒙版 PNG |
| 去水印 | `POST /api/process` | 多图 + 蒙版，返回 ZIP |
| 画质增强 | `GET /api/health` | 健康检查 |
| 画质增强 | `GET /api/models` | 可用模型列表 |
| 画质增强 | `POST /api/enhance` | 多图增强，返回 ZIP |

批量结果文件名清单通过响应头 `X-Result-Manifest`（base64 编码的 JSON）返回，前端用 JSZip 解压预览。

健康检查示例：

```bash
curl http://localhost:5173/api/health
curl http://localhost:5180/api/health
```

---

## 七、常见问题

- **构建很慢 / 模型下载失败**：设 `SKIP_REALESRGAN=1` 只用 OpenCV 模型（仅约 40MB），或配置 `HF_ENDPOINT` 镜像。
- **内存不足 / 容器被 kill**：调小 `MAX_INPUT_SIDE` 与 `TILE_SIZE`，或限制并发图片数。
- **端口冲突**：改 `.env` 里的 `PORT` / `ENHANCER_PORT` 后重新 `up -d --build`。
- **查看日志**：`docker compose logs -f`、`docker compose ps`。
- **更新版本**：`git pull && docker compose up -d --build`。
- **停止 / 卸载**：`docker compose down`（加 `--volumes` 不会丢数据，本工程无数据卷）。

---

## 八、已知局限

- 去水印基于 OpenCV 扩散式修复，无法重建复杂底纹，大面积水印会留下浅色斑块；小范围标注效果更好。
- Real-ESRGAN 对人脸与文字不一定理想；复杂退化场景效果有限。
- 两个服务**未内置鉴权与 HTTPS**。公网部署请务必在前面挂 Nginx/Caddy 反向代理，加 HTTPS 与访问控制，不要直接裸露端口。

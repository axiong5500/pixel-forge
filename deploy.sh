#!/usr/bin/env bash
# 一键部署：检查 Docker -> 下载/更新仓库 -> 生成 .env -> 构建并启动
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/axiong5500/kieslect-image-tools.git}"
INSTALL_DIR="${INSTALL_DIR:-$HOME/kieslect-image-tools}"

echo "==> 检查 Docker"
if ! command -v docker >/dev/null 2>&1; then
  echo "未检测到 Docker，请先安装：https://docs.docker.com/engine/install/" >&2
  exit 1
fi
if docker compose version >/dev/null 2>&1; then
  DC="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  DC="docker-compose"
else
  echo "未检测到 Docker Compose 插件，请安装 docker-compose-plugin" >&2
  exit 1
fi

if [ -f docker-compose.yml ]; then
  APP_DIR="$PWD"
  echo "==> 使用当前目录：$APP_DIR"
elif [ -d "$INSTALL_DIR/.git" ]; then
  APP_DIR="$INSTALL_DIR"
  echo "==> 更新已有仓库：$APP_DIR"
  git -C "$APP_DIR" pull --ff-only
else
  APP_DIR="$INSTALL_DIR"
  echo "==> 下载项目到：$APP_DIR"
  git clone --depth 1 "$REPO_URL" "$APP_DIR"
fi

cd "$APP_DIR"
if [ ! -f .env ]; then
  cp .env.example .env
  echo "==> 已生成 .env（端口等配置可按需修改）"
fi

echo "==> 构建并启动（首次约 5-15 分钟）"
$DC up -d --build

echo "==> 服务状态"
$DC ps

HOST_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
[ -n "$HOST_IP" ] || HOST_IP="服务器IP"
PORT_VAL="$(grep -E '^PORT=' .env 2>/dev/null | cut -d= -f2)"; [ -n "$PORT_VAL" ] || PORT_VAL=5173
ENHANCER_VAL="$(grep -E '^ENHANCER_PORT=' .env 2>/dev/null | cut -d= -f2)"; [ -n "$ENHANCER_VAL" ] || ENHANCER_VAL=5180

echo ""
echo "部署完成："
echo "  批量去水印   http://${HOST_IP}:${PORT_VAL}"
echo "  AI 画质增强  http://${HOST_IP}:${ENHANCER_VAL}"
echo "  日志查看     cd '$APP_DIR' && $DC logs -f"

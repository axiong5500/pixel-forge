# 一键部署：检查 Docker -> 下载/更新仓库 -> 生成 .env -> 构建并启动
$ErrorActionPreference = "Stop"

$RepoUrl = if ($env:REPO_URL) { $env:REPO_URL } else { "https://github.com/axiong5500/kieslect-image-tools.git" }
$InstallDir = if ($env:INSTALL_DIR) { $env:INSTALL_DIR } else { Join-Path $HOME "kieslect-image-tools" }

Write-Host "==> 检查 Docker"
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "未检测到 Docker，请先安装 Docker Desktop：https://www.docker.com/products/docker-desktop/"
}
$dcArgs = @("compose")
try { & docker @dcArgs version | Out-Null } catch { throw "未检测到 Docker Compose 插件" }
function Invoke-Compose { param([string[]]$Rest) & docker @dcArgs @Rest }

if (Test-Path "docker-compose.yml") {
    $AppDir = (Get-Location).Path
    Write-Host "==> 使用当前目录：$AppDir"
} elseif (Test-Path (Join-Path $InstallDir ".git")) {
    $AppDir = $InstallDir
    Write-Host "==> 更新已有仓库：$AppDir"
    git -C $AppDir pull --ff-only
} else {
    $AppDir = $InstallDir
    Write-Host "==> 下载项目到：$AppDir"
    git clone --depth 1 $RepoUrl $AppDir
}

Set-Location $AppDir
if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "==> 已生成 .env（端口等配置可按需修改）"
}

Write-Host "==> 构建并启动（首次约 5-15 分钟）"
Invoke-Compose @("up", "-d", "--build")

Write-Host "==> 服务状态"
Invoke-Compose @("ps")

$envMap = @{}
Get-Content ".env" | ForEach-Object {
    if ($_ -match '^\s*([A-Z_]+)=(.*)$') { $envMap[$Matches[1]] = $Matches[2].Trim() }
}
$port = if ($envMap["PORT"]) { $envMap["PORT"] } else { "5173" }
$enhancerPort = if ($envMap["ENHANCER_PORT"]) { $envMap["ENHANCER_PORT"] } else { "5180" }

Write-Host ""
Write-Host "部署完成："
Write-Host "  批量去水印   http://服务器IP:$port"
Write-Host "  AI 画质增强  http://服务器IP:$enhancerPort"
Write-Host "  日志查看     cd '$AppDir'; docker compose logs -f"

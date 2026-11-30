"""构建阶段预下载超分模型；网络不可用时跳过，服务会自动回退到可用引擎。"""

from __future__ import annotations

import os
import shutil
import urllib.request
from pathlib import Path

MODEL_DIR = Path(os.getenv("MODEL_DIR") or Path(__file__).resolve().parent / "models")
MODEL_DIR.mkdir(parents=True, exist_ok=True)

# 直连 raw.githubusercontent.com：github.com/.../raw/master/ 在国内常不可达，且会多一次 302。
# 国内服务器可在构建时通过 GITHUB_RAW_BASE 指定加速前缀，例如：
#   GITHUB_RAW_BASE=https://ghfast.top/https://raw.githubusercontent.com
GITHUB_RAW_BASE = (os.getenv("GITHUB_RAW_BASE") or "https://raw.githubusercontent.com").rstrip("/")
CV_MODELS = {
    "FSRCNN_x4.pb": f"{GITHUB_RAW_BASE}/Saafke/FSRCNN_Tensorflow/master/models/FSRCNN_x4.pb",
    "edsr_x4.pb": f"{GITHUB_RAW_BASE}/Saafke/EDSR_Tensorflow/master/models/EDSR_x4.pb",
}

HF_REPO = "ibrhr/Real-ESRGAN-OpenVINO"
OV_FILES = (
    "real_esrgan_x4plus_fp32.xml",
    "real_esrgan_x4plus_fp32.bin",
    "real_esrgan_x2plus_fp32.xml",
    "real_esrgan_x2plus_fp32.bin",
    "real_esrgan_x4plus_anime_6B_fp32.xml",
    "real_esrgan_x4plus_anime_6B_fp32.bin",
)


def download_cv() -> None:
    for filename, url in CV_MODELS.items():
        target = MODEL_DIR / filename
        if target.exists() and target.stat().st_size > 1024:
            print(f"[models] 已存在 {filename}")
            continue
        try:
            print(f"[models] 下载 {filename} ...")
            req = urllib.request.Request(url, headers={"User-Agent": "kieslect-image-tools/1.0"})
            with urllib.request.urlopen(req, timeout=180) as resp, open(target, "wb") as out:
                shutil.copyfileobj(resp, out)
            print(f"[models] 完成 {filename} ({target.stat().st_size} bytes)")
        except Exception as exc:
            print(f"[models] 跳过 {filename}：{exc}")
            if target.exists():
                target.unlink(missing_ok=True)


def download_ov() -> None:
    if os.getenv("SKIP_REALESRGAN") == "1":
        print("[models] 已跳过 Real-ESRGAN OpenVINO 模型")
        return
    try:
        from huggingface_hub import hf_hub_download
    except Exception as exc:
        print(f"[models] 跳过 Real-ESRGAN 模型（缺少 huggingface_hub）：{exc}")
        return
    for filename in OV_FILES:
        target = MODEL_DIR / filename
        if target.exists() and target.stat().st_size > 1024:
            print(f"[models] 已存在 {filename}")
            continue
        try:
            print(f"[models] 下载 {filename} ...")
            downloaded = hf_hub_download(
                repo_id=HF_REPO,
                filename=f"models/{filename}",
                local_dir=str(MODEL_DIR),
            )
            src = Path(downloaded)
            if src.resolve() != target.resolve():
                shutil.copyfile(src, target)
            print(f"[models] 完成 {filename}")
        except Exception as exc:
            print(f"[models] 跳过 {filename}：{exc}")
            if target.exists():
                target.unlink(missing_ok=True)


if __name__ == "__main__":
    download_cv()
    download_ov()

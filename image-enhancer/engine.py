"""图片 AI 画质增强引擎。

默认优先使用 OpenVINO 版 Real-ESRGAN（CPU 推理），不可用时回退到
OpenCV dnn_superres（EDSR / FSRCNN）。ENHANCER_ENGINE=stub 时只做
LANCZOS 放大，供本地无模型环境验证接口链路使用。
"""

from __future__ import annotations

import io
import os
import shutil
import threading
from pathlib import Path
from typing import Any

from PIL import Image, ImageFilter, ImageOps

MODE = (os.getenv("ENHANCER_ENGINE") or "auto").strip().lower()
MODEL_DIR = Path(os.getenv("MODEL_DIR") or Path(__file__).resolve().parent / "models")
TILE_SIZE = int(os.getenv("TILE_SIZE") or 256)
TILE_PAD = int(os.getenv("TILE_PAD") or 10)
THREADS = int(os.getenv("THREADS") or 0) or None
DEVICE = os.getenv("DEVICE") or "CPU"
MAX_INPUT_SIDE = int(os.getenv("MAX_INPUT_SIDE") or 1600)
HF_REPO = "ibrhr/Real-ESRGAN-OpenVINO"

OV_MODELS = {
    "x4plus": {
        "xml": "real_esrgan_x4plus_fp32.xml",
        "bin": "real_esrgan_x4plus_fp32.bin",
        "scale": 4,
        "label": "Real-ESRGAN x4（通用照片）",
    },
    "x2plus": {
        "xml": "real_esrgan_x2plus_fp32.xml",
        "bin": "real_esrgan_x2plus_fp32.bin",
        "scale": 2,
        "label": "Real-ESRGAN x2（通用照片）",
    },
    "anime": {
        "xml": "real_esrgan_x4plus_anime_6B_fp32.xml",
        "bin": "real_esrgan_x4plus_anime_6B_fp32.bin",
        "scale": 4,
        "label": "Real-ESRGAN x4（动漫插画）",
    },
}

CV_MODELS = {
    "edsr": {"file": "edsr_x4.pb", "algo": "edsr", "scale": 4, "label": "EDSR x4（细节优先）"},
    "fsrcnn": {"file": "FSRCNN_x4.pb", "algo": "fsrcnn", "scale": 4, "label": "FSRCNN x4（速度优先）"},
}


class EnhanceError(Exception):
    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


class Enhancer:
    def __init__(self) -> None:
        self.mode = MODE
        self.lock = threading.Lock()
        self._ov: dict[str, dict[str, Any]] = {}
        self._cv: dict[str, dict[str, Any]] = {}
        self._checked_ov: set[str] = set()
        self._checked_cv: set[str] = set()
        self.available: dict[str, list[str]] = {"realesrgan": [], "opencv": []}

    # ---------- 模型准备 ----------

    def _download_ov(self, key: str) -> bool:
        info = OV_MODELS[key]
        xml_path = MODEL_DIR / info["xml"]
        bin_path = MODEL_DIR / info["bin"]
        if xml_path.exists() and bin_path.exists():
            return True
        try:
            from huggingface_hub import hf_hub_download
        except Exception:
            return False
        for name in (info["xml"], info["bin"]):
            try:
                downloaded = hf_hub_download(
                    repo_id=HF_REPO,
                    filename=f"models/{name}",
                    local_dir=str(MODEL_DIR),
                )
                target = MODEL_DIR / name
                src = Path(downloaded)
                if src.resolve() != target.resolve():
                    shutil.copyfile(src, target)
            except Exception as exc:
                print(f"[enhancer] 下载 {name} 失败：{exc}")
                return False
        return xml_path.exists() and bin_path.exists()

    def _load_ov(self, key: str) -> dict[str, Any] | None:
        if key in self._ov:
            return self._ov[key]
        if key in self._checked_ov:
            return None
        self._checked_ov.add(key)
        if self.mode == "opencv" or not self._download_ov(key):
            return None
        try:
            import openvino as ov
            from openvino import Core
        except Exception as exc:
            print(f"[enhancer] OpenVINO 不可用：{exc}")
            return None

        info = OV_MODELS[key]
        try:
            core = Core()
            props: dict[str, Any] = {"PERFORMANCE_HINT": "LATENCY"}
            if THREADS:
                for prop in ("INFERENCE_NUM_THREADS", "NUM_STREAMS"):
                    try:
                        core.set_property(DEVICE, {prop: THREADS})
                    except Exception:
                        pass
            cache_dir = MODEL_DIR / "cache"
            cache_dir.mkdir(parents=True, exist_ok=True)
            props["CACHE_DIR"] = str(cache_dir)
            core.set_property(DEVICE, props)
            model = core.read_model(str(MODEL_DIR / info["xml"]))
            compiled = core.compile_model(model, DEVICE)
            input_layer = compiled.input(0)
            output_layer = compiled.output(0)
            desc = {
                "compiled": compiled,
                "input": input_layer,
                "output": output_layer,
                "scale": int(info["scale"]),
                "label": info["label"],
                "baked": str(input_layer.get_element_type()).lower() == "u8",
            }
            self._ov[key] = desc
            self.available["realesrgan"].append(key)
            print(f"[enhancer] 已加载 {info['label']}")
            return desc
        except Exception as exc:
            print(f"[enhancer] 加载 {key} 失败：{exc}")
            return None

    def _load_cv(self, key: str) -> dict[str, Any] | None:
        if key in self._cv:
            return self._cv[key]
        if key in self._checked_cv:
            return None
        self._checked_cv.add(key)
        if self.mode == "realesrgan":
            return None
        info = CV_MODELS[key]
        path = MODEL_DIR / info["file"]
        if not path.exists():
            return None
        try:
            import cv2
            from cv2 import dnn_superres
        except Exception as exc:
            print(f"[enhancer] OpenCV 超分模块不可用：{exc}")
            return None
        try:
            sr = dnn_superres.DnnSuperResImpl_create()
            sr.readModel(str(path))
            sr.setModel(info["algo"], info["scale"])
            desc = {"sr": sr, "scale": int(info["scale"]), "label": info["label"]}
            self._cv[key] = desc
            self.available["opencv"].append(key)
            print(f"[enhancer] 已加载 {info['label']}")
            return desc
        except Exception as exc:
            print(f"[enhancer] 加载 {key} 失败：{exc}")
            return None

    def _resolve(self, engine: str, model: str) -> tuple[str, dict[str, Any] | None]:
        engine = (engine or "auto").strip().lower()
        model = (model or "auto").strip().lower()

        if engine == "stub" or self.mode == "stub":
            return "stub", None

        if model in CV_MODELS and engine in ("auto", "opencv"):
            cv = self._load_cv(model)
            if cv:
                return "opencv", cv
            if engine == "opencv":
                raise EnhanceError(f"模型 {model} 未就绪，请检查容器内的 {MODEL_DIR}")
        elif model in OV_MODELS and engine in ("auto", "realesrgan"):
            ov = self._load_ov(model)
            if ov:
                return "realesrgan", ov
            if engine == "realesrgan":
                raise EnhanceError(f"模型 {model} 未就绪，请检查网络或挂载模型目录")

        if engine == "opencv":
            for key in ("edsr", "fsrcnn"):
                cv = self._load_cv(key)
                if cv:
                    return "opencv", cv
            raise EnhanceError("OpenCV 超分模型未就绪")

        if engine in ("auto", "realesrgan"):
            preferred = ("x4plus", "x2plus", "anime") if model not in OV_MODELS else (model,)
            for key in preferred:
                ov = self._load_ov(key)
                if ov:
                    return "realesrgan", ov
        if engine in ("auto", "opencv"):
            for key in ("edsr", "fsrcnn"):
                cv = self._load_cv(key)
                if cv:
                    return "opencv", cv
        if engine in ("auto", "realesrgan", "opencv"):
            return "stub", None
        raise EnhanceError(f"不支持的引擎：{engine}")

    # ---------- 推理 ----------

    def _ov_infer(self, desc: dict[str, Any], tile: Image.Image) -> Image.Image:
        import numpy as np

        arr = np.asarray(tile, dtype=np.uint8)
        if desc["baked"]:
            inp = np.expand_dims(arr, axis=0)
        else:
            inp = arr.astype(np.float32) / 255.0
            inp = np.expand_dims(np.transpose(inp, (2, 0, 1)), axis=0)
        raw = desc["compiled"]([inp])[desc["output"]]
        out = np.asarray(raw)
        out = np.squeeze(out)
        if out.ndim == 3 and out.shape[0] in (3, 4):
            out = np.transpose(out, (1, 2, 0))
        if out.dtype != np.uint8:
            if float(np.max(out)) <= 1.0:
                out = out * 255.0
            out = np.clip(out, 0, 255).astype(np.uint8)
        return Image.fromarray(out[:, :, :3])

    def _run_ov(self, desc: dict[str, Any], image: Image.Image) -> Image.Image:
        if TILE_SIZE <= 0 or max(image.size) <= TILE_SIZE:
            return self._ov_infer(desc, image)
        import numpy as np  # noqa: F401  # 触发依赖检查，给出清晰错误

        scale = int(desc["scale"])
        width, height = image.size
        result = Image.new("RGB", (width * scale, height * scale))
        for y in range(0, height, TILE_SIZE):
            for x in range(0, width, TILE_SIZE):
                x0 = max(0, x - TILE_PAD)
                y0 = max(0, y - TILE_PAD)
                x1 = min(width, x + TILE_SIZE + TILE_PAD)
                y1 = min(height, y + TILE_SIZE + TILE_PAD)
                out_tile = self._ov_infer(desc, image.crop((x0, y0, x1, y1)))
                core_w = min(TILE_SIZE, width - x)
                core_h = min(TILE_SIZE, height - y)
                box = (
                    (x - x0) * scale,
                    (y - y0) * scale,
                    (x - x0 + core_w) * scale,
                    (y - y0 + core_h) * scale,
                )
                result.paste(out_tile.crop(box), (x * scale, y * scale))
        return result

    def _run_cv(self, desc: dict[str, Any], image: Image.Image) -> Image.Image:
        import cv2
        import numpy as np

        bgr = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR)
        out = desc["sr"].upsample(bgr)
        return Image.fromarray(cv2.cvtColor(out, cv2.COLOR_BGR2RGB))

    # ---------- 对外接口 ----------

    def enhance(self, data: bytes, options: dict[str, Any]) -> dict[str, Any]:
        engine_name, desc = self._resolve(
            str(options.get("engine") or "auto"),
            str(options.get("model") or "auto"),
        )

        with Image.open(io.BytesIO(data)) as raw:
            raw = ImageOps.exif_transpose(raw)
            original_size = raw.size
            has_alpha = raw.mode in ("RGBA", "LA") or (raw.mode == "P" and "transparency" in raw.info)
            if has_alpha:
                rgba = raw.convert("RGBA")
                alpha = rgba.getchannel("A")
                rgb = rgba.convert("RGB")
            else:
                alpha = None
                rgb = raw.convert("RGB")

        scaled = False
        if max(rgb.size) > MAX_INPUT_SIDE:
            ratio = MAX_INPUT_SIDE / max(rgb.size)
            size = (max(1, round(rgb.width * ratio)), max(1, round(rgb.height * ratio)))
            rgb = rgb.resize(size, Image.Resampling.LANCZOS)
            if alpha is not None:
                alpha = alpha.resize(size, Image.Resampling.LANCZOS)
            scaled = True

        target_scale = float(options.get("scale") or 4)
        target_scale = min(4.0, max(1.5, target_scale))
        target_size = (
            max(1, round(original_size[0] * target_scale)),
            max(1, round(original_size[1] * target_scale)),
        )

        with self.lock:
            if engine_name == "realesrgan":
                out = self._run_ov(desc, rgb)
            elif engine_name == "opencv":
                out = self._run_cv(desc, rgb)
            else:
                out = rgb.resize(target_size, Image.Resampling.LANCZOS).filter(
                    ImageFilter.UnsharpMask(radius=1.2, percent=90, threshold=3)
                )

        native_scale = int(desc["scale"]) if desc else 1
        expected = (rgb.width * native_scale, rgb.height * native_scale)
        if out.size != expected:
            out = out.resize(expected, Image.Resampling.LANCZOS)
        if out.size != target_size:
            out = out.resize(target_size, Image.Resampling.LANCZOS)

        if alpha is not None:
            alpha = alpha.resize(target_size, Image.Resampling.LANCZOS)
            out = out.convert("RGBA")
            out.putalpha(alpha)

        fmt = str(options.get("format") or "auto").strip().lower()
        quality = int(options.get("quality") or 92)
        quality = min(100, max(50, quality))
        if fmt == "auto":
            fmt = "png" if alpha is not None else "jpeg"
        buf = io.BytesIO()
        if fmt in ("jpg", "jpeg"):
            out.convert("RGB").save(buf, format="JPEG", quality=quality, optimize=True)
            ext, mime = "jpg", "image/jpeg"
        elif fmt == "webp":
            out.save(buf, format="WEBP", quality=quality, method=5)
            ext, mime = "webp", "image/webp"
        else:
            out.save(buf, format="PNG", optimize=True)
            ext, mime = "png", "image/png"

        return {
            "buffer": buf.getvalue(),
            "ext": ext,
            "mime": mime,
            "width": out.width,
            "height": out.height,
            "engine": engine_name,
            "model": (desc or {}).get("label", "LANCZOS 预览"),
            "scaled": scaled,
        }


ENGINE = Enhancer()

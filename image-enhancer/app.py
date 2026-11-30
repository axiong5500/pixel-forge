"""图片 AI 画质增强 HTTP 服务（仅依赖 Python 标准库做 Web 层）。"""

from __future__ import annotations

import base64
import io
import json
import os
import zipfile
from email import policy
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from engine import CV_MODELS, MODEL_DIR, OV_MODELS, MODE, ENGINE, EnhanceError

ROOT = Path(__file__).resolve().parent / "public"
PORT = int(os.getenv("PORT") or 5180)
MAX_FILES = int(os.getenv("MAX_FILES") or 20)
MAX_FILE_SIZE = int(os.getenv("MAX_FILE_SIZE") or 20 * 1024 * 1024)
MAX_TOTAL_SIZE = MAX_FILES * MAX_FILE_SIZE + 4 * 1024 * 1024

MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
}


def send_json(handler: BaseHTTPRequestHandler, status: int, payload: dict) -> None:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(body)


def parse_multipart(body: bytes, content_type: str) -> tuple[list[dict], dict[str, str]]:
    header = b"Content-Type: " + content_type.encode("latin-1") + b"\r\nMIME-Version: 1.0\r\n\r\n"
    message = BytesParser(policy=policy.default).parsebytes(header + body)
    files: list[dict] = []
    fields: dict[str, str] = {}
    if not message.is_multipart():
        return files, fields
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        if isinstance(name, tuple):
            name = name[-1]
        if not name:
            continue
        payload = part.get_payload(decode=True) or b""
        filename = part.get_filename()
        if filename is not None:
            files.append(
                {
                    "name": name,
                    "filename": filename,
                    "content_type": part.get_content_type(),
                    "data": payload,
                }
            )
        else:
            charset = part.get_content_charset() or "utf-8"
            fields[name] = payload.decode(charset, "ignore")
    return files, fields


def safe_name(value: str, fallback: str = "image") -> str:
    base = os.path.basename(value or fallback)
    base = os.path.splitext(base)[0]
    cleaned = "".join("_" if ch in '\\/:*?"<>|\r\n' else ch for ch in base).strip()
    return cleaned or fallback


def normalize_options(fields: dict[str, str]) -> dict:
    raw: dict = {}
    if fields.get("options"):
        try:
            parsed = json.loads(fields["options"])
            if isinstance(parsed, dict):
                raw = parsed
        except Exception as exc:
            raise EnhanceError(f"处理参数格式错误：{exc}")
    for key in ("engine", "model", "scale", "format", "quality", "suffix", "pack"):
        if key in fields and key not in raw:
            raw[key] = fields[key]
    suffix = str(raw.get("suffix") or "_画质提升")
    suffix = "".join("_" if ch in '\\/:*?"<>|\r\n' else ch for ch in suffix)[:32]
    try:
        scale = float(raw.get("scale") or 4)
    except (TypeError, ValueError):
        scale = 4.0
    try:
        quality = int(raw.get("quality") or 92)
    except (TypeError, ValueError):
        quality = 92
    return {
        "engine": str(raw.get("engine") or "auto").strip().lower(),
        "model": str(raw.get("model") or "auto").strip().lower(),
        "scale": scale,
        "format": str(raw.get("format") or "auto").strip().lower(),
        "quality": quality,
        "suffix": suffix,
        "pack": str(raw.get("pack", "1")).strip().lower() not in ("0", "false", "no"),
    }


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "ImageEnhancer/1.0"

    def log_message(self, fmt: str, *args) -> None:
        print("[enhancer] %s - %s" % (self.address_string(), fmt % args))

    def _path(self) -> str:
        return urlparse(self.path or "/").path

    def _read_body(self) -> bytes:
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0:
            return b""
        if length > MAX_TOTAL_SIZE:
            raise EnhanceError("上传内容过大，请减少图片数量或尺寸", 413)
        chunks = []
        remaining = length
        while remaining > 0:
            chunk = self.rfile.read(min(1024 * 1024, remaining))
            if not chunk:
                break
            chunks.append(chunk)
            remaining -= len(chunk)
        return b"".join(chunks)

    def do_GET(self) -> None:
        path = self._path()
        if path.startswith("/api/health"):
            send_json(
                self,
                200,
                {
                    "ok": True,
                    "service": "image-enhancer",
                    "engine": MODE,
                    "models": ENGINE.available,
                    "maxFiles": MAX_FILES,
                },
            )
            return
        if path.startswith("/api/models"):
            models = []
            for key, info in OV_MODELS.items():
                models.append({"key": key, "engine": "realesrgan", "label": info["label"], "scale": info["scale"]})
            for key, info in CV_MODELS.items():
                models.append({"key": key, "engine": "opencv", "label": info["label"], "scale": info["scale"]})
            send_json(self, 200, {"ok": True, "models": models, "ready": ENGINE.available})
            return
        self._serve_static(path)

    def do_HEAD(self) -> None:
        self._serve_static(self._path())

    def _serve_static(self, path: str) -> None:
        if path in ("/", ""):
            path = "/index.html"
        target = (ROOT / path.lstrip("/")).resolve()
        try:
            target.relative_to(ROOT.resolve())
        except ValueError:
            self.send_error(403)
            return
        if not target.is_file():
            self.send_error(404)
            return
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", MIME.get(target.suffix.lower(), "application/octet-stream"))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def do_POST(self) -> None:
        if not self._path().startswith("/api/enhance"):
            send_json(self, 404, {"ok": False, "error": "接口不存在"})
            return
        try:
            self._handle_enhance()
        except EnhanceError as exc:
            send_json(self, exc.status if hasattr(exc, "status") else 400, {"ok": False, "error": str(exc)})
        except Exception as exc:
            print("[enhancer] 处理失败：", exc)
            send_json(self, 500, {"ok": False, "error": f"处理失败：{exc}"})

    def _handle_enhance(self) -> None:
        content_type = self.headers.get("Content-Type") or ""
        if "multipart/form-data" not in content_type.lower():
            raise EnhanceError("请使用 multipart/form-data 上传图片")
        body = self._read_body()
        files, fields = parse_multipart(body, content_type)
        images = [item for item in files if item["name"] in ("images", "image")]
        if not images:
            raise EnhanceError("没有收到图片")
        if len(images) > MAX_FILES:
            raise EnhanceError(f"单次最多处理 {MAX_FILES} 张图片", 413)
        for item in images:
            if len(item["data"]) > MAX_FILE_SIZE:
                raise EnhanceError("单张图片不能超过 20MB", 413)
        options = normalize_options(fields)

        memory = io.BytesIO()
        manifest = []
        used: set[str] = set()
        single_result: tuple[bytes, str, dict] | None = None
        with zipfile.ZipFile(memory, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
            for index, item in enumerate(images):
                result = ENGINE.enhance(item["data"], options)
                name = f"{safe_name(item['filename'])}{options['suffix']}.{result['ext']}"
                candidate = name
                n = 2
                while candidate in used:
                    candidate = f"{safe_name(item['filename'])}{options['suffix']}_{n}.{result['ext']}"
                    n += 1
                name = candidate
                used.add(name)
                archive.writestr(name, result["buffer"])
                entry = {
                    "name": item["filename"],
                    "fileName": name,
                    "size": len(result["buffer"]),
                    "width": result["width"],
                    "height": result["height"],
                    "engine": result["engine"],
                    "model": result["model"],
                    "scaled": result["scaled"],
                }
                manifest.append(entry)
                if index == 0:
                    single_result = (result["buffer"], result["mime"], entry)

        if len(images) == 1 and not options["pack"] and single_result:
            data, mime, entry = single_result
            ascii_name = "".join(ch if ord(ch) < 128 else "_" for ch in entry["fileName"])
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Content-Disposition", f'inline; filename="{ascii_name}"')
            self.send_header("X-Result-Manifest", base64.b64encode(json.dumps([entry], ensure_ascii=False).encode()).decode())
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)
            return

        payload = memory.getvalue()
        self.send_response(200)
        self.send_header("Content-Type", "application/zip")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Content-Disposition", 'attachment; filename="enhanced-images.zip"')
        self.send_header("X-Result-Manifest", base64.b64encode(json.dumps(manifest, ensure_ascii=False).encode()).decode())
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)


def main() -> None:
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    server.daemon_threads = True
    print(f"图片 AI 画质增强服务已启动: http://localhost:{PORT}")
    print(f"引擎模式: {MODE}  模型目录: {MODEL_DIR}")
    server.serve_forever()


if __name__ == "__main__":
    main()

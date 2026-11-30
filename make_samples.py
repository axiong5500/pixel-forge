"""生成带半透明水印的测试图片，方便快速体验工具。"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).parent / "samples"
OUT.mkdir(exist_ok=True)

FONT_CANDIDATES = [
    "C:/Windows/Fonts/msyh.ttc",
    "C:/Windows/Fonts/arial.ttf",
    "/System/Library/Fonts/PingFang.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]


def load_font(size):
    for path in FONT_CANDIDATES:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def make_bg(w, h, seed):
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            px[x, y] = (
                int(40 + 150 * x / w + 20 * ((x + seed * 13) % 37) / 37),
                int(60 + 120 * y / h + 20 * ((y + seed * 7) % 29) / 29),
                int(110 + 90 * (1 - x / w) + 15 * ((x + y + seed) % 41) / 41),
            )
    draw = ImageDraw.Draw(img)
    for i in range(12):
        x0 = (seed * 53 + i * 97) % w
        y0 = (seed * 31 + i * 71) % h
        draw.ellipse([x0, y0, x0 + 60 + i * 3, y0 + 40 + i * 2], outline=(200, 210, 230), width=2)
    return img.convert("RGBA")


def add_watermark(img, text, seed):
    overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    font = load_font(34)
    w, h = img.size
    draw.text((w - 250, h - 70), text, font=font, fill=(255, 255, 255, 105))
    draw.rounded_rectangle([24, h - 62, 158, h - 26], radius=10, fill=(255, 255, 255, 70))
    draw.text((38, h - 56), "KIESLECT", font=load_font(20), fill=(255, 255, 255, 150))
    return Image.alpha_composite(img, overlay).convert("RGB")


for i in range(3):
    img = make_bg(900, 620, i + 1)
    out = add_watermark(img, f"@Kieslect_{i+1}", i + 1)
    out.save(OUT / f"sample_{i+1}.jpg", quality=92)

print("已生成:", ", ".join(str(p.name) for p in sorted(OUT.glob("sample_*.jpg"))))

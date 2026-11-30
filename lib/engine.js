'use strict';

const sharp = require('sharp');

// 手机照片常常达到 4000px+，OpenCV 修复耗时与内存随面积增长，统一限制到合理尺寸
const MAX_SIDE = Number(process.env.MAX_SIDE || 2200);

let cvPromise = null;

function getCv() {
  if (!cvPromise) {
    const mod = require('@techstark/opencv-js');
    cvPromise = (mod instanceof Promise ? mod : Promise.resolve(mod)).then((cv) => {
      if (!cv || !cv.Mat) throw new Error('OpenCV 引擎初始化失败');
      return cv;
    }).catch((err) => {
      cvPromise = null;
      throw err;
    });
  }
  return cvPromise;
}

async function init() {
  return getCv();
}

function asClamped(buffer) {
  return new Uint8ClampedArray(buffer.buffer, buffer.byteOffset, buffer.length);
}

/* ---------- 图像解码 / 编码 ---------- */

async function decodeImage(buf, maxSide) {
  const limit = maxSide || MAX_SIDE;
  const pipeline = sharp(buf, { failOn: 'error', limitInputPixels: 80e6 })
    .rotate() // 尊重手机照片的 EXIF 方向
    .resize(limit, limit, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha();
  const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

async function decodeMask(buf, width, height) {
  const { data, info } = await sharp(buf, { failOn: 'error' })
    .resize(width, height, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const maskData = Buffer.alloc(width * height);
  for (let i = 0; i < width * height; i++) maskData[i] = data[i * info.channels];
  return maskData;
}

const MIME_BY_FORMAT = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  webp: 'image/webp'
};

async function encodeRaw(rgbaBuffer, width, height, format, quality) {
  let pipeline = sharp(rgbaBuffer, { raw: { width, height, channels: 4 } });
  const normalized = String(format || 'auto').toLowerCase();
  if (normalized === 'png') return { buffer: await pipeline.png({ compressionLevel: 7 }).toBuffer(), mime: 'image/png', ext: 'png' };
  if (normalized === 'webp') return { buffer: await pipeline.webp({ quality }).toBuffer(), mime: 'image/webp', ext: 'webp' };
  if (normalized === 'jpeg' || normalized === 'jpg') {
    return { buffer: await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer(), mime: 'image/jpeg', ext: 'jpg' };
  }
  return { buffer: await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer(), mime: 'image/jpeg', ext: 'jpg' };
}

/* ---------- 智能识别 ---------- */

function autoDetectMask(cv, src, strength) {
  const gray = new cv.Mat();
  if (src.channels() === 4) cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  else if (src.channels() === 3) cv.cvtColor(src, gray, cv.COLOR_BGR2GRAY);
  else src.copyTo(gray);

  const ksize = Math.max(9, Math.round(Math.min(src.cols, src.rows) / 55));
  const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(ksize, ksize));
  const top = new cv.Mat();
  const black = new cv.Mat();
  const detail = new cv.Mat();
  cv.morphologyEx(gray, top, cv.MORPH_TOPHAT, kernel);
  cv.morphologyEx(gray, black, cv.MORPH_BLACKHAT, kernel);
  cv.addWeighted(top, 1, black, 1, 0, detail);

  const threshold = strength === 1 ? 34 : strength === 2 ? 23 : 14;
  const rough = new cv.Mat();
  cv.threshold(detail, rough, threshold, 255, cv.THRESH_BINARY);

  const k2 = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(3, 3));
  cv.morphologyEx(rough, rough, cv.MORPH_CLOSE, k2);
  cv.dilate(rough, rough, k2, new cv.Point(-1, -1), 1);

  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  cv.findContours(rough, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
  const filtered = cv.Mat.zeros(rough.rows, rough.cols, cv.CV_8UC1);
  const maxArea = src.cols * src.rows * 0.02;
  const pad = Math.max(3, Math.round(Math.min(src.cols, src.rows) * 0.008));
  const rects = [];

  for (let i = 0; i < contours.size(); i++) {
    const c = contours.get(i);
    const area = cv.contourArea(c);
    const r = cv.boundingRect(c);
    const aspect = r.width / Math.max(r.height, 1);
    const nearBorder =
      r.x < src.cols * 0.12 || r.y < src.rows * 0.12 ||
      r.x + r.width > src.cols * 0.88 || r.y + r.height > src.rows * 0.88;
    const textLike = aspect > 2.0 && r.width > 22 && area > 30 && r.y > src.rows * 0.25 && r.y < src.rows * 0.95;
    const smallMark = r.y > src.rows * 0.7 && nearBorder && r.height < 28 && aspect > 1.2 && r.width > 20 && area > 30;
    if (area >= 12 && area <= maxArea && r.width <= src.cols * 0.4 && r.height <= src.rows * 0.18 && (textLike || smallMark)) {
      const px = smallMark ? Math.max(pad, Math.round(r.width * 0.35)) : pad;
      const py = smallMark ? Math.max(pad, Math.round(r.height * 1.2)) : pad;
      rects.push({
        x: Math.max(0, r.x - px),
        y: Math.max(0, r.y - py),
        w: Math.min(src.cols - r.x + px, r.width + px * 2),
        h: Math.min(src.rows - r.y + py, r.height + py * 2)
      });
    }
  }

  kernel.delete(); top.delete(); black.delete(); detail.delete();
  rough.delete(); k2.delete(); contours.delete(); hierarchy.delete();

  // 多尺度暗异常：单一 sigma 对半透明水印极敏感，融合 4 个尺度消除漏检
  const sigmas = [12, 16, 20, 24];
  for (const sigma of sigmas) {
    const blur = new cv.Mat();
    cv.GaussianBlur(gray, blur, new cv.Size(0, 0), sigma, sigma);
    const diff = new cv.Mat();
    cv.subtract(blur, gray, diff);
    const darkMask = new cv.Mat();
    cv.threshold(diff, darkMask, 12, 255, cv.THRESH_BINARY);
    const k3 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9));
    cv.morphologyEx(darkMask, darkMask, cv.MORPH_CLOSE, k3);
    const darkContours = new cv.MatVector();
    const darkHierarchy = new cv.Mat();
    cv.findContours(darkMask, darkContours, darkHierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    for (let i = 0; i < darkContours.size(); i++) {
      const c = darkContours.get(i);
      const area = cv.contourArea(c);
      const r = cv.boundingRect(c);
      const fullyCentral = r.x > src.cols * 0.12 && r.y > src.rows * 0.25 &&
        r.x + r.width < src.cols * 0.88 && r.y + r.height < src.rows * 0.85;
      const notBorder = r.width < src.cols * 0.55 && r.height < src.rows * 0.4;
      let white = 0;
      for (let yy = r.y; yy < r.y + r.height; yy++) {
        for (let xx = r.x; xx < r.x + r.width; xx++) {
          if (darkMask.ucharAt(yy, xx)) white++;
        }
      }
      const fill = white / Math.max(1, r.width * r.height);
      const boxArea = r.width * r.height;
      if (area > 400 && boxArea > src.cols * src.rows * 0.01 &&
          r.width > 25 && r.height > 8 && fullyCentral && notBorder && fill > 0.3) {
        const p = Math.max(pad, 4);
        rects.push({
          x: Math.max(0, r.x - p),
          y: Math.max(0, r.y - p),
          w: Math.min(src.cols - r.x + p, r.width + p * 2),
          h: Math.min(src.rows - r.y + p, r.height + p * 2)
        });
      }
    }
    blur.delete(); diff.delete(); darkMask.delete(); k3.delete();
    darkContours.delete(); darkHierarchy.delete();
  }
  gray.delete();

  // 合并重叠区域
  for (let i = rects.length - 1; i >= 0; i--) {
    for (let j = i - 1; j >= 0; j--) {
      const a = rects[i], b = rects[j];
      if (a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y) {
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
        rects[j] = {
          x, y,
          w: Math.max(a.x + a.w, b.x + b.w) - x,
          h: Math.max(a.y + a.h, b.y + b.h) - y
        };
        rects.splice(i, 1);
        break;
      }
    }
  }
  rects.forEach((r) => cv.rectangle(filtered, new cv.Point(r.x, r.y), new cv.Point(r.x + r.w, r.y + r.h), new cv.Scalar(255, 255, 255, 0), -1));

  return { mask: filtered, rects };
}

function maskToPng(mask, width, height) {
  const out = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    // 输出不透明黑白图：任意查看器可见，前端与服务端的编解码规则一致（取 R 通道）
    const v = mask.data[i] || 0;
    out[i * 4] = v;
    out[i * 4 + 1] = v;
    out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return sharp(out, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

/* ---------- 对外接口 ---------- */

/**
 * 智能识别水印区域，返回可视化蒙版 PNG
 */
async function detectMask(imageBuffer, strength) {
  const cv = await getCv();
  const img = await decodeImage(imageBuffer);
  const src = cv.matFromImageData({
    data: asClamped(img.data),
    width: img.width,
    height: img.height
  });
  try {
    const { mask } = autoDetectMask(cv, src, Number(strength) || 2);
    const png = await maskToPng(mask, img.width, img.height);
    mask.delete();
    return { png, width: img.width, height: img.height };
  } finally {
    src.delete();
  }
}

/**
 * 单张图片处理
 * options: { mode, manualMaskBuffer, strength, algorithm, radius, format, quality }
 */
async function processImage(imageBuffer, options = {}) {
  const cv = await getCv();
  const img = await decodeImage(imageBuffer);
  const src = cv.matFromImageData({
    data: asClamped(img.data),
    width: img.width,
    height: img.height
  });

  const mode = options.mode || 'smart';
  const method = options.algorithm === 'ns' ? cv.INPAINT_NS : cv.INPAINT_TELEA;
  const radius = Math.min(20, Math.max(1, Number(options.radius) || 3));
  const quality = Math.min(100, Math.max(40, Number(options.quality) || 92));
  const owned = [];
  let manualMat = null;
  let autoMat = null;
  let maskMat = null;

  try {
    if (mode === 'manual' || mode === 'smart') {
      if (!options.manualMaskBuffer) {
        // 未标注时视为空蒙版，原样输出，避免整批失败
      } else {
        const maskData = await decodeMask(options.manualMaskBuffer, img.width, img.height);
        manualMat = new cv.Mat(img.height, img.width, cv.CV_8UC1);
        manualMat.data.set(maskData);
        owned.push(manualMat);
      }
    }

    if (mode === 'auto' || mode === 'smart') {
      autoMat = autoDetectMask(cv, src, Number(options.strength) || 2).mask;
      owned.push(autoMat);
    }

    if (mode === 'smart' && manualMat && autoMat) {
      maskMat = new cv.Mat(img.height, img.width, cv.CV_8UC1);
      cv.bitwise_or(manualMat, autoMat, maskMat);
      owned.push(maskMat);
    } else {
      maskMat = (manualMat || autoMat);
      if (!maskMat) {
        maskMat = new cv.Mat(img.height, img.width, cv.CV_8UC1);
        owned.push(maskMat);
      }
    }

    const bgr = new cv.Mat();
    const dst = new cv.Mat();
    const rgba = new cv.Mat();
    owned.push(bgr, dst, rgba);
    cv.cvtColor(src, bgr, cv.COLOR_RGBA2BGR);
    cv.inpaint(bgr, maskMat, dst, radius, method);
    cv.cvtColor(dst, rgba, cv.COLOR_BGR2RGBA);
    const raw = Buffer.from(rgba.data);

    const originalMime = String(options.originalFormat || '').toLowerCase();
    const format = options.format === 'auto'
      ? (originalMime === 'image/png' ? 'png' : originalMime === 'image/webp' ? 'webp' : 'jpeg')
      : options.format;
    const encoded = await encodeRaw(raw, img.width, img.height, format, quality);

    return {
      ...encoded,
      width: img.width,
      height: img.height,
      scaled: img.width !== options.originalWidth || img.height !== options.originalHeight
    };
  } finally {
    src.delete();
    owned.forEach((m) => m.delete());
  }
}

module.exports = { init, detectMask, processImage, MAX_SIDE };

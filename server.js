'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const Busboy = require('busboy');
const JSZip = require('jszip');
const engine = require('./lib/engine');

const ROOT = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_FILE_SIZE = Number(process.env.MAX_FILE_SIZE || 20 * 1024 * 1024);
const MAX_FILES = Number(process.env.MAX_FILES || 20);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, data) {
  if (res.headersSent) { res.destroy(new Error(data.error || '响应已开始')); return; }
  const body = Buffer.from(JSON.stringify(data));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function parseUpload(req) {
  return new Promise((resolve, reject) => {
    let bb;
    try {
      bb = Busboy({
        headers: req.headers,
        limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES * 2, fields: 12, parts: MAX_FILES * 2 + 16 }
      });
    } catch (err) { reject(Object.assign(err, { status: 400 })); return; }

    const images = [];
    const masks = [];
    const fields = {};
    let truncated = false;

    bb.on('file', (name, stream, info) => {
      const target = name === 'mask' ? masks : name === 'image' ? images : null;
      if (!target) { stream.resume(); return; }
      const parts = [];
      stream.on('data', (chunk) => parts.push(chunk));
      stream.on('limit', () => { truncated = true; });
      stream.on('end', () => target.push({
        filename: info.filename || '', mime: info.mimeType || '', buffer: Buffer.concat(parts)
      }));
    });
    bb.on('field', (name, value) => { fields[name] = value; });
    bb.on('filesLimit', () => { truncated = true; });
    bb.on('fieldsLimit', () => { truncated = true; });
    bb.on('error', (err) => reject(Object.assign(err, { status: 400 })));
    bb.on('finish', () => resolve({ images, masks, fields, truncated }));
    req.pipe(bb);
  });
}

function safeName(name, fallback) {
  return String(name || fallback || 'image').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\r\n]/g, '_').trim() || 'image';
}

async function handleDetect(req, res) {
  const { images, fields, truncated } = await parseUpload(req);
  if (truncated) throw Object.assign(new Error('上传内容超出限制'), { status: 413 });
  if (!images.length) throw Object.assign(new Error('没有收到图片'), { status: 400 });
  const strength = Math.min(3, Math.max(1, Number(fields.strength) || 2));
  const result = await engine.detectMask(images[0].buffer, strength);
  sendJson(res, 200, {
    ok: true, width: result.width, height: result.height,
    mask: 'data:image/png;base64,' + result.png.toString('base64')
  });
}

async function handleProcess(req, res) {
  const { images, masks, fields, truncated } = await parseUpload(req);
  if (truncated) throw Object.assign(new Error('单张图片不能超过 20MB'), { status: 413 });
  if (!images.length) throw Object.assign(new Error('没有收到图片'), { status: 400 });
  if (images.length > MAX_FILES) throw Object.assign(new Error(`单次最多处理 ${MAX_FILES} 张图片`), { status: 413 });

  let options = {};
  try { options = fields.payload ? JSON.parse(fields.payload) : {}; }
  catch (err) { throw Object.assign(new Error('处理参数格式错误'), { status: 400 }); }

  const suffix = typeof options.suffix === 'string' ? options.suffix.slice(0, 32) : '_去水印';
  const zip = new JSZip();
  const manifest = [];
  const used = new Set();

  for (let i = 0; i < images.length; i++) {
    const item = images[i];
    const result = await engine.processImage(item.buffer, {
      mode: options.mode || 'smart',
      manualMaskBuffer: masks[i]?.buffer || null,
      strength: Number(options.strength) || 2,
      radius: Number(options.radius) || 3,
      algorithm: options.algorithm || 'telea',
      format: options.format || 'auto',
      quality: Number(options.quality) || 92,
      originalFormat: item.mime || ''
    });
    const base = safeName(item.filename);
    let fileName = `${base}${suffix}.${result.ext}`;
    let n = 2;
    while (used.has(fileName)) fileName = `${base}${suffix}_${n++}.${result.ext}`;
    used.add(fileName);
    zip.file(fileName, result.buffer);
    manifest.push({
      name: item.filename, fileName, size: result.buffer.length,
      width: result.width, height: result.height, scaled: !!result.scaled
    });
  }

  const archive = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Length': archive.length,
    'Content-Disposition': 'attachment; filename="watermark-removed.zip"',
    'X-Result-Manifest': Buffer.from(JSON.stringify(manifest)).toString('base64'),
    'Cache-Control': 'no-store'
  });
  res.end(archive);
}

function serveStatic(res, urlPath) {
  let target = decodeURIComponent(urlPath.split('?')[0]);
  if (target === '/' || target === '') target = '/index.html';
  const filePath = path.normalize(path.join(ROOT, target));
  if (!filePath.startsWith(ROOT + path.sep) && filePath !== ROOT) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found: ' + target);
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (req.method === 'GET' && urlPath.startsWith('/api/health')) {
    sendJson(res, 200, { ok: true, service: 'watermark-remover', engine: 'ready', maxFiles: MAX_FILES });
    return;
  }
  if (req.method === 'POST' && urlPath.startsWith('/api/detect')) {
    try { await handleDetect(req, res); } catch (err) { sendJson(res, err.status || 500, { ok: false, error: err.message || '识别失败' }); }
    return;
  }
  if (req.method === 'POST' && urlPath.startsWith('/api/process')) {
    try { await handleProcess(req, res); } catch (err) { sendJson(res, err.status || 500, { ok: false, error: err.message || '处理失败' }); }
    return;
  }
  if (req.method === 'GET' || req.method === 'HEAD') { serveStatic(res, urlPath); return; }
  sendJson(res, 405, { ok: false, error: '不支持的请求方法' });
});

engine.init().then(() => {
  server.listen(PORT, HOST, () => console.log(`云端去水印服务已启动: http://localhost:${PORT}`));
}).catch((err) => { console.error('引擎初始化失败:', err); process.exit(1); });

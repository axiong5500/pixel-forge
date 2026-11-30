(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const els = {
    boot: $('boot'), engineStatus: $('engineStatus'),
    fileInput: $('fileInput'), dropZone: $('dropZone'), imageStrip: $('imageStrip'),
    stripHint: $('stripHint'), imageCount: $('imageCount'), clearAll: $('clearAll'),
    modeSelect: $('modeSelect'), strengthRange: $('strengthRange'), strengthValue: $('strengthValue'),
    algoSelect: $('algoSelect'), formatSelect: $('formatSelect'),
    qualityRange: $('qualityRange'), qualityValue: $('qualityValue'),
    suffixInput: $('suffixInput'), radiusRange: $('radiusRange'), radiusValue: $('radiusValue'),
    brushRange: $('brushRange'), maskOpacityRange: $('maskOpacityRange'),
    settingsToggle: $('settingsToggle'), settingsArrow: $('settingsArrow'), settingsBody: $('settingsBody'),
    emptyState: $('emptyState'), previewArea: $('previewArea'), canvasWrap: $('canvasWrap'),
    previewLoading: $('previewLoading'), imageCanvas: $('imageCanvas'), overlayCanvas: $('overlayCanvas'),
    activeInfo: $('activeInfo'), maskModeTag: $('maskModeTag'),
    autoMarkBtn: $('autoMarkBtn'), undoBtn: $('undoBtn'), clearMaskBtn: $('clearMaskBtn'),
    zoomInBtn: $('zoomInBtn'), zoomOutBtn: $('zoomOutBtn'), zoomLabel: $('zoomLabel'),
    processBtn: $('processBtn'), cancelBtn: $('cancelBtn'), downloadAllBtn: $('downloadAllBtn'),
    progressWrap: $('progressWrap'), progressBar: $('progressBar'), progressText: $('progressText'),
    resultSection: $('resultSection'), resultSummary: $('resultSummary'), resultGrid: $('resultGrid'),
    failedList: $('failedList'), compareBox: $('compareBox'), compareOriginal: $('compareOriginal'),
    compareClean: $('compareClean'), compareSlider: $('compareSlider'), compareRange: $('compareRange'),
    toast: $('toast')
  };

  const state = {
    images: [], activeId: null,
    tool: 'rect', brushSize: 32, maskOpacity: 48, zoom: 1, panX: 0, panY: 0,
    mode: 'smart', strength: 2, radius: 3, algorithm: 'telea',
    outputFormat: 'auto', outputQuality: 92, nameSuffix: '_去水印',
    maxFiles: 20, ready: false, processing: false,
    abortController: null, zipBlob: null
  };

  let sharedMask = null;
  let history = [];
  let dragStart = null, tempRect = null, lastPoint = null, cursorPoint = null, panOrigin = null;
  let activeImage = null;
  let toastTimer = null;

  /* ---------- 启动与事件 ---------- */

  async function init() {
    bindEvents();
    try {
      const res = await fetch('/api/health');
      if (!res.ok) throw new Error('服务不可用');
      const data = await res.json();
      if (!data.ok) throw new Error('服务未就绪');
      state.maxFiles = data.maxFiles || 1000;
      state.ready = true;
      els.engineStatus.className = 'engine-status ready';
      els.engineStatus.innerHTML = '<i></i>云端已连接';
      els.boot.style.opacity = '0';
      setTimeout(() => els.boot.remove(), 260);
    } catch (err) {
      els.engineStatus.className = 'engine-status error';
      els.engineStatus.innerHTML = '<i></i>服务未连接';
      els.boot.innerHTML = '<div class="boot-text" style="color:#ffb3b3;text-align:center;max-width:300px">无法连接云端处理服务<br/>请确认服务已启动后刷新</div>';
    }
  }

  function bindEvents() {
    els.fileInput.addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
    els.dropZone.addEventListener('click', () => els.fileInput.click());
    els.clearAll.addEventListener('click', clearAll);

    document.querySelectorAll('.tool-chip[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => setTool(btn.dataset.tool));
    });
    els.autoMarkBtn.addEventListener('click', autoMark);
    els.undoBtn.addEventListener('click', undo);
    els.clearMaskBtn.addEventListener('click', clearMask);
    els.zoomInBtn.addEventListener('click', () => setZoom(state.zoom + 0.25));
    els.zoomOutBtn.addEventListener('click', () => setZoom(state.zoom - 0.25));
    els.brushRange.addEventListener('input', (e) => { state.brushSize = Number(e.target.value); });
    els.maskOpacityRange.addEventListener('input', (e) => { state.maskOpacity = Number(e.target.value); renderOverlay(); });
    els.settingsToggle.addEventListener('click', () => {
      const collapsed = els.settingsBody.classList.toggle('collapsed');
      els.settingsArrow.classList.toggle('open', !collapsed);
    });

    els.modeSelect.addEventListener('change', (e) => { state.mode = e.target.value; updateProcessBtn(); });
    els.strengthRange.addEventListener('input', (e) => {
      state.strength = Number(e.target.value);
      els.strengthValue.textContent = ['低', '中', '高'][state.strength - 1];
    });
    els.algoSelect.addEventListener('change', (e) => { state.algorithm = e.target.value; });
    els.formatSelect.addEventListener('change', (e) => { state.outputFormat = e.target.value; });
    els.qualityRange.addEventListener('input', (e) => {
      state.outputQuality = Number(e.target.value);
      els.qualityValue.textContent = state.outputQuality + '%';
    });
    els.suffixInput.addEventListener('input', (e) => { state.nameSuffix = e.target.value; });
    els.radiusRange.addEventListener('input', (e) => {
      state.radius = Number(e.target.value);
      els.radiusValue.textContent = state.radius + ' px';
    });

    els.processBtn.addEventListener('click', () => processAll());
    els.cancelBtn.addEventListener('click', cancelWorkflow);
    els.downloadAllBtn.addEventListener('click', downloadAll);
    els.imageStrip.addEventListener('click', (e) => {
      const remove = e.target.closest('.strip-remove');
      const item = e.target.closest('.strip-item');
      if (!item) return;
      if (remove) { e.stopPropagation(); removeImage(item.dataset.id); return; }
      selectImage(item.dataset.id);
    });
    els.resultGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.result-download');
      if (btn) triggerDownload(btn.dataset.url, btn.dataset.name);
    });
    els.compareRange.addEventListener('input', (e) => updateCompare(Number(e.target.value)));

    els.overlayCanvas.addEventListener('pointerdown', onPointerDown);
    els.overlayCanvas.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    els.overlayCanvas.addEventListener('pointercancel', onPointerUp);
    els.overlayCanvas.addEventListener('pointerleave', () => { cursorPoint = null; renderOverlay(); });

    window.addEventListener('keydown', (e) => {
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === 'z') { e.preventDefault(); undo(); return; }
      if (key === 'b') setTool('brush');
      if (key === 'e') setTool('eraser');
      if (key === 'r') setTool('rect');
      if (key === '[') { state.brushSize = Math.max(8, state.brushSize - 4); els.brushRange.value = state.brushSize; }
      if (key === ']') { state.brushSize = Math.min(120, state.brushSize + 4); els.brushRange.value = state.brushSize; }
    });
    window.addEventListener('resize', () => renderPreview());
  }

  function setTool(tool) {
    state.tool = tool;
    document.querySelectorAll('.tool-chip[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
    els.overlayCanvas.style.cursor = tool === 'pan' ? 'grab' : tool === 'rect' ? 'crosshair' : 'none';
    renderOverlay();
  }

  function setZoom(zoom) {
    state.zoom = Math.min(4, Math.max(0.5, Math.round(zoom * 4) / 4));
    if (state.zoom === 1) { state.panX = 0; state.panY = 0; }
    renderPreview();
  }

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  /* ---------- 图片管理（只保留文件引用，按需解码） ---------- */

  async function addFiles(fileList) {
    if (!fileList || !fileList.length) return;
    const files = Array.from(fileList).filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type));
    if (!files.length) { toast('仅支持 JPG / PNG / WEBP', 'error'); return; }
    if (state.images.length + files.length > state.maxFiles) {
      toast(`单次最多 ${state.maxFiles} 张图片`, 'error');
      return;
    }

    for (const file of files) {
      const url = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('读取失败'));
        reader.readAsDataURL(file);
      });
      state.images.push({
        id: uid(), name: file.name, file, url,
        width: 0, height: 0, status: 'pending', outputName: '', error: ''
      });
    }
    if (!getActive()) selectImage(state.images[0].id);
    renderList();
    updateProcessBtn();
    toast(`已添加 ${files.length} 张，共 ${state.images.length} 张`);
  }

  function getActive() { return state.images.find((r) => r.id === state.activeId) || null; }

  function selectImage(id) {
    const rec = state.images.find((r) => r.id === id);
    if (!rec) return;
    state.activeId = id;
    state.zoom = 1; state.panX = 0; state.panY = 0;
    history = [];
    renderList();
    ensureActiveImage(rec);
  }

  async function ensureActiveImage(rec) {
    if (!rec || (activeImage && activeImage._recId === rec.id)) return;
    renderPreview();
    try {
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('图片加载失败'));
        im.src = rec.url;
      });
      rec.width = img.naturalWidth;
      rec.height = img.naturalHeight;
      activeImage = img;
      activeImage._recId = rec.id;
      if (!sharedMask || sharedMask.width !== rec.width || sharedMask.height !== rec.height) {
        const next = createMaskCanvas(rec.width, rec.height);
        if (sharedMask) next.getContext('2d').drawImage(sharedMask, 0, 0, rec.width, rec.height);
        sharedMask = next;
      }
      renderPreview();
    } catch (err) {
      console.error('IMAGE_LOAD_ERROR', err && err.message, err && err.stack);
      window.__imgErr = String((err && err.stack) || err);
      toast('图片解码失败：' + rec.name, 'error');
    }
  }

  function removeImage(id) {
    const idx = state.images.findIndex((r) => r.id === id);
    if (idx < 0) return;
    const rec = state.images[idx];
    state.images.splice(idx, 1);
    if (!state.images.length) { clearAll(); return; }
    if (state.activeId === id) {
      activeImage = null;
      selectImage(state.images[Math.min(idx, state.images.length - 1)].id);
    } else { renderList(); }
    updateProcessBtn();
  }

  function clearAll() {
    state.images.forEach((r) => {
      if (r.resultUrl) URL.revokeObjectURL(r.resultUrl);
    });
    state.images = [];
    state.activeId = null;
    state.zipBlob = null;
    activeImage = null;
    sharedMask = null;
    history = [];
    els.resultSection.classList.add('hidden');
    els.downloadAllBtn.classList.add('hidden');
    els.progressWrap.classList.add('hidden');
    renderList();
    renderPreview();
    updateProcessBtn();
  }

  function createMaskCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  /* ---------- 预览与标注 ---------- */

  function renderPreview() {
    const rec = getActive();
    els.emptyState.classList.toggle('hidden', !!rec);
    els.canvasWrap.classList.toggle('hidden', !rec || !rec.width);
    if (!rec) { els.activeInfo.textContent = '添加图片后可框选或涂抹水印'; return; }
    if (!rec.width) { els.activeInfo.textContent = '正在加载 ' + rec.name + '…'; return; }

    const availW = Math.max(200, els.previewArea.clientWidth - 20);
    const availH = Math.max(180, els.previewArea.clientHeight - 20);
    const fit = Math.min(availW / rec.width, availH / rec.height, 1);
    const scale = Math.max(0.05, fit * state.zoom);
    const w = Math.max(1, Math.round(rec.width * scale));
    const h = Math.max(1, Math.round(rec.height * scale));

    [els.imageCanvas, els.overlayCanvas].forEach((c) => {
      c.width = w; c.height = h;
      c.style.width = w + 'px'; c.style.height = h + 'px';
    });
    els.canvasWrap.style.transform = `translate(${state.panX}px, ${state.panY}px)`;
    els.imageCanvas.getContext('2d').drawImage(activeImage, 0, 0, w, h);
    els.zoomLabel.textContent = state.zoom === 1 ? '适应' : Math.round(state.zoom * 100) + '%';
    els.activeInfo.textContent = `${rec.name} · ${rec.width}×${rec.height}`;
    renderOverlay();
  }

  function renderOverlay() {
    const rec = getActive();
    const ctx = els.overlayCanvas.getContext('2d');
    const w = els.overlayCanvas.width;
    const h = els.overlayCanvas.height;
    ctx.clearRect(0, 0, w, h);
    if (!rec || !w) return;

    if (sharedMask) {
      const tmp = createMaskCanvas(w, h);
      const tctx = tmp.getContext('2d');
      tctx.drawImage(sharedMask, 0, 0, w, h);
      const data = tctx.getImageData(0, 0, w, h);
      const ratio = state.maskOpacity / 100;
      for (let i = 0; i < w * h; i++) {
        data.data[i * 4] = 255;
        data.data[i * 4 + 1] = 74;
        data.data[i * 4 + 2] = 74;
        data.data[i * 4 + 3] = Math.round(data.data[i * 4 + 3] * ratio);
      }
      tctx.putImageData(data, 0, 0);
      ctx.drawImage(tmp, 0, 0);
    }

    if (tempRect) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(tempRect.x, tempRect.y, tempRect.w, tempRect.h);
      ctx.setLineDash([]);
    }
    if (cursorPoint && (state.tool === 'brush' || state.tool === 'eraser')) {
      const scale = els.overlayCanvas.width / rec.width;
      ctx.beginPath();
      ctx.arc(cursorPoint.x * scale, cursorPoint.y * scale, Math.max(2, state.brushSize * scale / 2), 0, Math.PI * 2);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  function getNaturalPoint(e) {
    const rec = getActive();
    if (!rec || !rec.width) return null;
    const rect = els.overlayCanvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(rec.width, (e.clientX - rect.left) * rec.width / rect.width)),
      y: Math.max(0, Math.min(rec.height, (e.clientY - rect.top) * rec.height / rect.height))
    };
  }

  function pushHistory() {
    if (!sharedMask) return;
    history.push(sharedMask.getContext('2d').getImageData(0, 0, sharedMask.width, sharedMask.height));
    if (history.length > 20) history.shift();
  }

  function onPointerDown(e) {
    const rec = getActive();
    if (!rec || !rec.width) return;
    els.overlayCanvas.setPointerCapture(e.pointerId);
    if (state.tool === 'pan') {
      panOrigin = { x: e.clientX, y: e.clientY, panX: state.panX, panY: state.panY };
      return;
    }
    const p = getNaturalPoint(e);
    if (!p) return;
    pushHistory();
    if (state.tool === 'rect') {
      dragStart = p;
      tempRect = { x: p.x, y: p.y, w: 0, h: 0 };
    } else {
      lastPoint = p;
      paintAt(p);
    }
    renderOverlay();
  }

  function onPointerMove(e) {
    const rec = getActive();
    if (!rec) return;
    cursorPoint = getNaturalPoint(e);
    if (state.tool === 'pan' && panOrigin) {
      state.panX = panOrigin.panX + (e.clientX - panOrigin.x);
      state.panY = panOrigin.panY + (e.clientY - panOrigin.y);
      els.canvasWrap.style.transform = `translate(${state.panX}px, ${state.panY}px)`;
      return;
    }
    if (state.tool === 'rect' && dragStart && tempRect && cursorPoint) {
      tempRect = {
        x: Math.min(dragStart.x, cursorPoint.x), y: Math.min(dragStart.y, cursorPoint.y),
        w: Math.abs(cursorPoint.x - dragStart.x), h: Math.abs(cursorPoint.y - dragStart.y)
      };
      renderOverlay();
      return;
    }
    if ((state.tool === 'brush' || state.tool === 'eraser') && lastPoint && cursorPoint) {
      paintStroke(lastPoint, cursorPoint);
      lastPoint = cursorPoint;
    }
    if (state.tool === 'brush' || state.tool === 'eraser') renderOverlay();
  }

  function onPointerUp() {
    if (state.tool === 'rect' && dragStart && tempRect && sharedMask) {
      const ctx = sharedMask.getContext('2d');
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(255,255,255,1)';
      ctx.fillRect(tempRect.x, tempRect.y, Math.max(1, tempRect.w), Math.max(1, tempRect.h));
      ctx.restore();
    }
    dragStart = null; tempRect = null; lastPoint = null; panOrigin = null;
    renderOverlay();
  }

  function paintAt(p) {
    if (!sharedMask) return;
    const ctx = sharedMask.getContext('2d');
    ctx.save();
    ctx.globalCompositeOperation = state.tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.fillStyle = 'rgba(255,255,255,1)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, state.brushSize / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function paintStroke(a, b) {
    if (!sharedMask) return;
    const ctx = sharedMask.getContext('2d');
    ctx.save();
    ctx.globalCompositeOperation = state.tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = 'rgba(255,255,255,1)';
    ctx.lineWidth = state.brushSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.restore();
  }

  function undo() {
    if (!sharedMask || !history.length) { toast('没有可撤销的操作'); return; }
    const data = history.pop();
    const ctx = sharedMask.getContext('2d');
    ctx.clearRect(0, 0, sharedMask.width, sharedMask.height);
    ctx.putImageData(data, 0, 0);
    renderOverlay();
  }

  function clearMask() {
    if (!sharedMask) return;
    pushHistory();
    sharedMask.getContext('2d').clearRect(0, 0, sharedMask.width, sharedMask.height);
    renderOverlay();
    toast('已清空标注');
  }

  /* ---------- 云端任务 ---------- */

  async function autoMark() {
    const rec = getActive();
    if (!rec || !state.ready || state.processing) return;
    if (!rec.width) { toast('图片加载中，请稍候再试'); return; }
    els.previewLoading.classList.remove('hidden');
    els.previewLoading.textContent = '云端识别中…';
    try {
      const fd = new FormData();
      fd.append('image', rec.file, rec.name);
      fd.append('strength', String(state.strength));
      const res = await fetch('/api/detect', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || '识别失败');

      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('蒙版加载失败'));
        im.src = data.mask;
      });
      const tmp = createMaskCanvas(rec.width, rec.height);
      tmp.getContext('2d').drawImage(img, 0, 0, rec.width, rec.height);
      const srcData = tmp.getContext('2d').getImageData(0, 0, rec.width, rec.height);
      const whiteMask = createMaskCanvas(rec.width, rec.height);
      const wctx = whiteMask.getContext('2d');
      const out = wctx.createImageData(rec.width, rec.height);
      for (let i = 0; i < rec.width * rec.height; i++) {
        out.data[i * 4] = 255; out.data[i * 4 + 1] = 255; out.data[i * 4 + 2] = 255;
        out.data[i * 4 + 3] = srcData.data[i * 4];
      }
      wctx.putImageData(out, 0, 0);
      pushHistory();
      sharedMask.getContext('2d').drawImage(whiteMask, 0, 0);
      renderOverlay();
      toast('已智能识别，可继续微调');
    } catch (err) {
      toast('识别失败：' + err.message, 'error');
    } finally {
      els.previewLoading.classList.add('hidden');
    }
  }

  function maskToDataUrl() {
    if (!sharedMask) return null;
    const c = createMaskCanvas(sharedMask.width, sharedMask.height);
    const ctx = c.getContext('2d');
    ctx.drawImage(sharedMask, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height);
    let any = false;
    for (let i = 0; i < c.width * c.height; i++) {
      const v = data.data[i * 4 + 3];
      data.data[i * 4] = v; data.data[i * 4 + 1] = v; data.data[i * 4 + 2] = v;
      data.data[i * 4 + 3] = 255;
      if (v > 0) any = true;
    }
    if (!any) return null;
    ctx.putImageData(data, 0, 0);
    return c.toDataURL('image/png');
  }

  function decodeManifest(header) {
    if (!header) return [];
    try {
      const bytes = Uint8Array.from(atob(header), (c) => c.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (err) {
      console.error('manifest 解析失败', err);
      return [];
    }
  }

  async function processAll() {
    if (!state.ready || state.processing || !state.images.length) return;
    state.processing = true;
    state.abortController = new AbortController();
    els.processBtn.disabled = true;
    els.cancelBtn.disabled = false;
    els.progressWrap.classList.remove('hidden');
    updateProgress(8, '准备中…');

    const timer = setInterval(() => {
      const cur = parseInt(els.progressBar.style.width || '0', 10);
      if (cur < 88) els.progressBar.style.width = Math.min(88, cur + 3) + '%';
    }, 500);

    try {
      const maskDataUrl = maskToDataUrl();
      let maskBlob = new Blob([], { type: 'image/png' });
      if (maskDataUrl) maskBlob = await (await fetch(maskDataUrl)).blob();

      const fd = new FormData();
      state.images.forEach((rec) => {
        fd.append('image', rec.file, rec.name);
        fd.append('mask', maskBlob, 'mask.png');
      });
      fd.append('payload', JSON.stringify({
        mode: state.mode, strength: state.strength, radius: state.radius,
        algorithm: state.algorithm, format: state.outputFormat,
        quality: state.outputQuality, suffix: state.nameSuffix
      }));

      updateProgress(24, `上传并处理 ${state.images.length} 张图片…`);
      const res = await fetch('/api/process', { method: 'POST', body: fd, signal: state.abortController.signal });
      const manifest = decodeManifest(res.headers.get('X-Result-Manifest'));
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || '处理失败');
      }

      updateProgress(76, '生成预览…');
      state.zipBlob = await res.blob();
      const zip = await JSZip.loadAsync(state.zipBlob);
      for (let i = 0; i < manifest.length; i++) {
        const rec = state.images[i];
        const entry = zip.file(manifest[i].fileName);
        if (!rec || !entry) continue;
        const blob = await entry.async('blob');
        rec.resultBlob = blob;
        if (rec.resultUrl) URL.revokeObjectURL(rec.resultUrl);
        rec.resultUrl = URL.createObjectURL(blob);
        rec.outputName = manifest[i].fileName;
        rec.status = 'done';
        rec.error = '';
      }
      renderList();
      renderResults();
      updateProgress(100, `完成：成功 ${manifest.length} 张`);
      toast(`已处理 ${manifest.length} 张图片`);
    } catch (err) {
      if (err.name === 'AbortError') {
        updateProgress(0, '已取消');
        toast('已取消处理');
      } else {
        updateProgress(0, '处理失败');
        toast('处理失败：' + err.message, 'error');
      }
    } finally {
      clearInterval(timer);
      state.processing = false;
      state.abortController = null;
      els.cancelBtn.disabled = true;
      updateProcessBtn();
    }
  }

  function cancelWorkflow() {
    if (state.abortController) state.abortController.abort();
  }

  function updateProgress(percent, text) {
    els.progressWrap.classList.remove('hidden');
    els.progressBar.style.width = percent + '%';
    els.progressText.textContent = text;
  }

  /* ---------- 结果渲染 ---------- */

  function renderList() {
    els.imageStrip.innerHTML = '';
    els.imageStrip.classList.toggle('hidden', !state.images.length);
    els.stripHint.classList.toggle('hidden', !state.images.length);
    els.imageCount.textContent = `${state.images.length} 张图片`;

    state.images.forEach((rec, i) => {
      const item = document.createElement('div');
      item.className = 'strip-item' + (rec.id === state.activeId ? ' active' : '') + (rec.status === 'done' ? ' done' : '');
      item.dataset.id = rec.id;
      item.innerHTML = `<img src="${rec.url}" loading="lazy" alt="${escapeHtml(rec.name)}" /><span class="strip-index">${i + 1}</span><button class="strip-remove" type="button">×</button>`;
      els.imageStrip.appendChild(item);
    });
  }

  function renderResults() {
    const results = state.images.filter((r) => r.status === 'done' && r.resultUrl);
    els.resultSection.classList.toggle('hidden', !results.length);
    els.resultSummary.textContent = `${results.length} 张图片已处理` + (state.zipBlob ? ' · 可打包下载' : '');
    els.downloadAllBtn.classList.toggle('hidden', !state.zipBlob);

    els.resultGrid.innerHTML = '';
    results.forEach((rec) => {
      const item = document.createElement('div');
      item.className = 'result-item';
      item.innerHTML = `
        <img src="${rec.resultUrl}" alt="${escapeHtml(rec.name)}" />
        <div class="result-meta">
          <span class="result-name" title="${escapeHtml(rec.outputName)}">${escapeHtml(rec.outputName)}</span>
          <button class="result-download" type="button" data-url="${rec.resultUrl}" data-name="${escapeHtml(rec.outputName)}">下载</button>
        </div>`;
      els.resultGrid.appendChild(item);
    });

    if (results.length) {
      els.compareOriginal.src = results[0].url;
      els.compareClean.src = results[0].resultUrl;
      els.compareBox.classList.remove('hidden');
      updateCompare(Number(els.compareRange.value));
    } else {
      els.compareBox.classList.add('hidden');
    }
  }


  function updateCompare(value) {
    els.compareClean.style.clipPath = `inset(0 ${100 - value}% 0 0)`;
    els.compareSlider.style.left = value + '%';
  }

  function downloadAll() {
    if (!state.zipBlob) return;
    triggerDownload(URL.createObjectURL(state.zipBlob), 'watermark-removed.zip');
  }

  function triggerDownload(url, filename) {
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
  }

  function updateProcessBtn() {
    els.processBtn.disabled = state.processing || !state.ready || !state.images.length;
    els.processBtn.textContent = state.mode === 'manual' ? '按标注批量处理' : '一键批量去水印';
  }

  function toast(msg, type) {
    clearTimeout(toastTimer);
    els.toast.textContent = msg;
    els.toast.className = 'toast' + (type === 'error' ? ' error' : '');
    toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2800);
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  init();
})();
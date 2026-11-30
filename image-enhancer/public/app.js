(() => {
  const $ = (id) => document.getElementById(id);

  const state = {
    images: [],
    results: [],
    zipBlob: null,
    controller: null,
    maxFiles: 20,
    maxSize: 20 * 1024 * 1024,
    engine: 'auto',
    model: 'auto',
    scale: 4,
    format: 'auto',
    quality: 92,
    suffix: '_画质提升',
    processing: false
  };

  const fileInput = $('fileInput');
  const fileList = $('fileList');
  const resultSection = $('resultSection');
  const resultList = $('resultList');
  const processBtn = $('processBtn');
  const countText = $('countText');
  const statusEl = $('status');
  const toastEl = $('toast');

  let toastTimer = null;
  function toast(message) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2600);
  }

  function uid() {
    return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random();
  }

  function updateCount() {
    countText.textContent = state.images.length ? `已选择 ${state.images.length} 张` : '未选择图片';
    processBtn.disabled = !state.images.length || state.processing;
  }

  function renderFiles() {
    fileList.innerHTML = '';
    state.images.forEach((item) => {
      const box = document.createElement('div');
      box.className = 'file-item';
      const img = document.createElement('img');
      img.src = item.url;
      img.alt = item.file.name;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.title = '移除';
      remove.addEventListener('click', () => {
        URL.revokeObjectURL(item.url);
        state.images = state.images.filter((x) => x.id !== item.id);
        renderFiles();
      });
      box.append(img, remove);
      fileList.appendChild(box);
    });
    updateCount();
  }

  fileInput.addEventListener('change', () => {
    const incoming = Array.from(fileInput.files || []);
    fileInput.value = '';
    if (!incoming.length) return;
    if (state.images.length + incoming.length > state.maxFiles) {
      toast(`单次最多 ${state.maxFiles} 张，已跳过部分图片`);
    }
    let skipped = 0;
    for (const file of incoming) {
      if (state.images.length >= state.maxFiles) { skipped++; continue; }
      if (!file.type.startsWith('image/')) { skipped++; continue; }
      if (file.size > state.maxSize) { skipped++; continue; }
      state.images.push({ id: uid(), file, url: URL.createObjectURL(file) });
    }
    if (skipped) toast(`已跳过 ${skipped} 张不符合要求的图片`);
    renderFiles();
  });

  $('engineSelect').addEventListener('change', (e) => { state.engine = e.target.value; });
  $('modelSelect').addEventListener('change', (e) => { state.model = e.target.value; });
  $('formatSelect').addEventListener('change', (e) => { state.format = e.target.value; });
  $('suffixInput').addEventListener('input', (e) => { state.suffix = e.target.value; });
  $('qualityRange').addEventListener('input', (e) => {
    state.quality = Number(e.target.value);
    $('qualityValue').textContent = e.target.value;
  });
  $('scaleGroup').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-scale]');
    if (!btn) return;
    state.scale = Number(btn.dataset.scale);
    document.querySelectorAll('#scaleGroup button').forEach((b) => b.classList.toggle('active', b === btn));
  });

  function decodeManifest(header) {
    if (!header) return [];
    try {
      const binary = atob(header);
      const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
      return JSON.parse(new TextDecoder('utf-8').decode(bytes));
    } catch (err) {
      console.warn('manifest decode failed', err);
      return [];
    }
  }

  function renderResults() {
    resultList.innerHTML = '';
    state.results.forEach((item) => {
      const card = document.createElement('div');
      card.className = 'result-item';
      const img = document.createElement('img');
      img.src = item.url;
      img.alt = item.fileName;
      const meta = document.createElement('div');
      meta.className = 'result-meta';
      const title = document.createElement('b');
      title.textContent = item.fileName;
      const detail = document.createElement('span');
      detail.textContent = `${item.width}×${item.height} · ${item.engine}`;
      meta.append(title, detail);
      const link = document.createElement('a');
      link.href = item.url;
      link.download = item.fileName;
      link.textContent = '下载这张';
      card.append(img, meta, link);
      resultList.appendChild(card);
    });
    resultSection.hidden = state.results.length === 0;
  }

  async function processAll() {
    if (state.processing) {
      state.controller.abort();
      return;
    }
    if (!state.images.length) { toast('请先上传图片'); return; }

    state.processing = true;
    state.controller = new AbortController();
    processBtn.textContent = '取消处理';
    processBtn.classList.add('cancel');
    processBtn.disabled = false;
    statusEl.textContent = `正在增强 ${state.images.length} 张图片…`;

    state.results.forEach((item) => URL.revokeObjectURL(item.url));
    state.results = [];
    state.zipBlob = null;
    renderResults();

    const form = new FormData();
    state.images.forEach((item) => form.append('images', item.file, item.file.name));
    form.append('options', JSON.stringify({
      engine: state.engine,
      model: state.model,
      scale: state.scale,
      format: state.format,
      quality: state.quality,
      suffix: state.suffix,
      pack: true
    }));

    try {
      const response = await fetch('/api/enhance', {
        method: 'POST',
        body: form,
        signal: state.controller.signal
      });
      if (!response.ok) {
        let message = `处理失败（${response.status}）`;
        try {
          const data = await response.json();
          if (data.error) message = data.error;
        } catch (_) { /* ignore */ }
        throw new Error(message);
      }
      statusEl.textContent = '正在解包结果…';
      const manifest = decodeManifest(response.headers.get('X-Result-Manifest'));
      const zipBlob = await response.blob();
      const zip = await JSZip.loadAsync(zipBlob);
      const results = [];
      for (const entry of manifest) {
        const file = zip.file(entry.fileName);
        if (!file) continue;
        const blob = await file.async('blob');
        results.push({ ...entry, blob, url: URL.createObjectURL(blob) });
      }
      state.results = results;
      state.zipBlob = zipBlob;
      renderResults();
      statusEl.textContent = `完成，已增强 ${results.length} 张图片`;
    } catch (err) {
      if (err.name === 'AbortError') {
        statusEl.textContent = '已取消处理';
      } else {
        statusEl.textContent = '';
        toast(err.message || '处理失败');
      }
    } finally {
      state.processing = false;
      state.controller = null;
      processBtn.textContent = '开始增强';
      processBtn.classList.remove('cancel');
      updateCount();
    }
  }

  processBtn.addEventListener('click', processAll);

  $('downloadAll').addEventListener('click', () => {
    if (!state.zipBlob) return;
    const url = URL.createObjectURL(state.zipBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'enhanced-images.zip';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
})();

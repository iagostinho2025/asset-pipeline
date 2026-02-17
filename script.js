/* ============================================================
   Asset Pipeline Pro — Main Script (Modular)
   Tab System | WebP Converter | BG Remover with ONNX
   ============================================================ */

(function () {
  'use strict';

  // ===========================================================
  // SHARED UTILITIES
  // ===========================================================

  const Utils = {
    $(id) { return document.getElementById(id); },
    show(el, v) { el.hidden = !v; },
    formatSize(b) {
      if (b < 1024) return b + ' B';
      if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
      return (b / 1048576).toFixed(2) + ' MB';
    },
    isValidImage(f) { return ['image/jpeg', 'image/png'].includes(f.type); },
    toWebpName(n) { return n.replace(/\.(jpe?g|png)$/i, '.webp'); },
    toPngName(n) { return n.replace(/\.(jpe?g|png)$/i, '_nobg.png'); },
    debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; },
    loadImage(file) {
      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => resolve({ img, objectUrl: url });
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Load failed')); };
        img.src = url;
      });
    },
    canvasToBlob(canvas, type, quality) {
      return new Promise((resolve, reject) => {
        canvas.toBlob(b => b ? resolve(b) : reject(new Error('toBlob failed')), type, quality);
      });
    },
    triggerDownload(blob, name) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    },
    async downloadZip(entries, zipName) {
      if (typeof JSZip === 'undefined') { alert('JSZip não carregou.'); return; }
      const zip = new JSZip();
      entries.forEach(e => zip.file(e.name, e.blob));
      const content = await zip.generateAsync({ type: 'blob' });
      Utils.triggerDownload(content, zipName);
    },
    /** Create a status badge innerHTML */
    statusBadge(status) {
      const map = {
        waiting:    { cls: 'status-waiting',    label: 'Aguardando' },
        converting: { cls: 'status-converting', label: 'Convertendo...' },
        auto:       { cls: 'status-auto',       label: 'Auto Q...' },
        removing:   { cls: 'status-removing',   label: 'Removendo...' },
        done:       { cls: 'status-done',       label: 'Concluído' },
        error:      { cls: 'status-error',      label: 'Erro' },
      };
      return map[status] || map.waiting;
    },
    /** Update single status badge in list without full re-render */
    updateStatus(listEl, id, status) {
      const el = listEl.querySelector(`[data-id="${id}"] .file-status`);
      if (!el) return;
      const s = Utils.statusBadge(status);
      el.className = `file-status ${s.cls}`;
      el.textContent = s.label;
    },
  };

  let globalId = 0;

  // ===========================================================
  // THEME
  // ===========================================================

  const Theme = {
    init() {
      if (localStorage.getItem('ap-theme') === 'dark')
        document.documentElement.setAttribute('data-theme', 'dark');
      Utils.$('themeToggle').addEventListener('click', Theme.toggle);
    },
    toggle() {
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      if (isDark) {
        document.documentElement.removeAttribute('data-theme');
        localStorage.setItem('ap-theme', 'light');
      } else {
        document.documentElement.setAttribute('data-theme', 'dark');
        localStorage.setItem('ap-theme', 'dark');
      }
    }
  };

  // ===========================================================
  // TAB NAVIGATION
  // ===========================================================

  const Tabs = {
    current: 'webp',
    init() {
      const saved = localStorage.getItem('ap-tab');
      if (saved === 'bgremove') Tabs.switchTo('bgremove');
      document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => Tabs.switchTo(btn.dataset.tab));
      });
    },
    switchTo(tab) {
      Tabs.current = tab;
      localStorage.setItem('ap-tab', tab);
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `panel-${tab}`));
    }
  };

  // ===========================================================
  const UIManager = {
    init() {
      Theme.init();
      Tabs.init();
      this.bindTabIndicator();
      this.updateTabIndicator();
      window.addEventListener('resize', () => this.updateTabIndicator());
    },
    bindTabIndicator() {
      document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => this.updateTabIndicator());
      });
    },
    updateTabIndicator() {
      const indicator = Utils.$('tabIndicator');
      const active = document.querySelector('.tab-btn.active');
      if (!indicator || !active) return;
      indicator.style.width = `${active.offsetWidth}px`;
      indicator.style.left = `${active.offsetLeft}px`;
    }
  };

  // ===========================================================

  const WebpTool = {
    PRESETS: {
      custom:      { quality: 90, lossless: false, alpha: true },
      sprites:     { quality: 88, lossless: false, alpha: true },
      ui:          { quality: 95, lossless: true,  alpha: true },
      artwork:     { quality: 82, lossless: false, alpha: false },
      backgrounds: { quality: 78, lossless: false, alpha: false },
    },
    files: [],
    converting: false,
    dom: {},

    init() {
      const $ = Utils.$;
      this.dom = {
        dropZone: $('wDropZone'), fileInput: $('wFileInput'), folderInput: $('wFolderInput'),
        selectFiles: $('wSelectFiles'), selectFolder: $('wSelectFolder'),
        fileSection: $('wFileSection'), fileList: $('wFileList'), fileCount: $('wFileCount'),
        totalSize: $('wTotalSize'), clearAll: $('wClearAll'),
        settings: $('wSettingsSection'), presetGrid: $('wPresetGrid'),
        qualitySlider: $('wQualitySlider'), qualityVal: $('wQualityVal'),
        autoQ: $('wAutoQ'), lossless: $('wLossless'), alpha: $('wAlpha'),
        resizeOn: $('wResizeOn'), resizeFields: $('wResizeFields'),
        resW: $('wResW'), resH: $('wResH'), resLock: $('wResLock'),
        convertSection: $('wConvertSection'), convertBtn: $('wConvertBtn'),
        convertText: $('wConvertText'), progressWrap: $('wProgressWrap'),
        progressFill: $('wProgressFill'), progressText: $('wProgressText'),
        resultsSection: $('wResultsSection'), resultsList: $('wResultsList'),
        resultsCount: $('wResultsCount'), summary: $('wSummary'),
        savedLabel: $('wSavedLabel'), downloadAll: $('wDownloadAll'),
      };
      this.bindEvents();
    },

    bindEvents() {
      const d = this.dom;
      // Upload
      d.selectFiles.addEventListener('click', e => { e.stopPropagation(); d.fileInput.click(); });
      d.selectFolder.addEventListener('click', e => { e.stopPropagation(); d.folderInput.click(); });
      d.dropZone.addEventListener('click', () => d.fileInput.click());
      d.fileInput.addEventListener('change', () => { if (d.fileInput.files.length) { this.addFiles(Array.from(d.fileInput.files)); d.fileInput.value = ''; }});
      d.folderInput.addEventListener('change', () => { if (d.folderInput.files.length) { this.addFiles(Array.from(d.folderInput.files)); d.folderInput.value = ''; }});
      // Drag
      d.dropZone.addEventListener('dragover', e => { e.preventDefault(); d.dropZone.classList.add('drag-over'); });
      d.dropZone.addEventListener('dragleave', e => { e.preventDefault(); d.dropZone.classList.remove('drag-over'); });
      d.dropZone.addEventListener('drop', e => { e.preventDefault(); d.dropZone.classList.remove('drag-over'); if (e.dataTransfer.files.length) this.addFiles(Array.from(e.dataTransfer.files)); });
      // File list
      d.fileList.addEventListener('click', e => { const b = e.target.closest('.file-remove'); if (b) this.removeFile(+b.dataset.id); });
      d.clearAll.addEventListener('click', () => this.clearAll());
      // Settings
      d.qualitySlider.addEventListener('input', () => { d.qualityVal.textContent = d.qualitySlider.value; });
      d.autoQ.addEventListener('change', () => { d.qualitySlider.disabled = d.autoQ.checked || d.lossless.checked; d.qualityVal.textContent = d.autoQ.checked ? 'AUTO' : d.qualitySlider.value; });
      d.lossless.addEventListener('change', () => { d.qualitySlider.disabled = d.lossless.checked || d.autoQ.checked; if (d.lossless.checked) { d.qualityVal.textContent = '—'; d.autoQ.checked = false; } else if (!d.autoQ.checked) d.qualityVal.textContent = d.qualitySlider.value; });
      d.resizeOn.addEventListener('change', () => Utils.show(d.resizeFields, d.resizeOn.checked));
      d.resLock.addEventListener('click', () => d.resLock.classList.toggle('active'));
      const dbW = Utils.debounce(() => this.handleResize('w'), 300);
      const dbH = Utils.debounce(() => this.handleResize('h'), 300);
      d.resW.addEventListener('input', dbW);
      d.resH.addEventListener('input', dbH);
      d.presetGrid.addEventListener('click', e => { const b = e.target.closest('.preset-btn'); if (b) this.applyPreset(b.dataset.preset); });
      // Convert & Download
      d.convertBtn.addEventListener('click', () => this.startConversion());
      d.downloadAll.addEventListener('click', () => this.downloadAllZip());
    },

    addFiles(arr) {
      const existing = new Set(this.files.map(f => f.file.name + (f.relPath || '')));
      for (const file of arr) {
        if (!Utils.isValidImage(file)) continue;
        const rp = file.webkitRelativePath || '';
        if (existing.has(file.name + rp)) continue;
        this.files.push({ id: globalId++, file, relPath: rp, thumbUrl: URL.createObjectURL(file), status: 'waiting', resultBlob: null, resultUrl: null, usedQ: null });
        existing.add(file.name + rp);
      }
      this.renderList();
    },

    removeFile(id) {
      const i = this.files.findIndex(f => f.id === id);
      if (i < 0) return;
      const e = this.files[i];
      URL.revokeObjectURL(e.thumbUrl);
      if (e.resultUrl) URL.revokeObjectURL(e.resultUrl);
      this.files.splice(i, 1);
      this.renderList();
      this.renderResults();
    },

    clearAll() {
      this.files.forEach(e => { URL.revokeObjectURL(e.thumbUrl); if (e.resultUrl) URL.revokeObjectURL(e.resultUrl); });
      this.files = [];
      this.renderList();
      Utils.show(this.dom.resultsSection, false);
    },

    renderList() {
      const d = this.dom, frag = document.createDocumentFragment();
      this.files.forEach(e => {
        const item = document.createElement('div');
        item.className = 'file-item'; item.dataset.id = e.id;
        const s = Utils.statusBadge(e.status);
        const pathH = e.relPath ? `<div class="file-path" title="${e.relPath}">${e.relPath}</div>` : '';
        item.innerHTML = `<div class="file-thumb"><img src="${e.thumbUrl}" alt="" loading="lazy"></div><div class="file-info"><div class="file-name" title="${e.file.name}">${e.file.name}</div>${pathH}<div class="file-size">${Utils.formatSize(e.file.size)}</div></div><span class="file-status ${s.cls}">${s.label}</span><button class="file-remove" data-id="${e.id}" title="Remover"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>`;
        frag.appendChild(item);
      });
      d.fileList.innerHTML = ''; d.fileList.appendChild(frag);
      const has = this.files.length > 0;
      Utils.show(d.fileSection, has); Utils.show(d.settings, has); Utils.show(d.convertSection, has);
      d.fileCount.textContent = this.files.length;
      if (has) d.totalSize.textContent = `Total: ${Utils.formatSize(this.files.reduce((s, f) => s + f.file.size, 0))}`;
      d.convertBtn.disabled = !this.files.some(f => f.status === 'waiting') || this.converting;
    },

    renderResults() {
      const done = this.files.filter(f => f.status === 'done'), d = this.dom;
      Utils.show(d.resultsSection, done.length > 0);
      d.resultsCount.textContent = done.length;
      if (!done.length) return;
      let tOrig = 0, tNew = 0;
      done.forEach(e => { tOrig += e.file.size; tNew += e.resultBlob.size; });
      const saved = tOrig - tNew, avg = ((1 - tNew / tOrig) * 100).toFixed(1);
      d.summary.innerHTML = `<div class="summary-card"><div class="summary-value">${done.length}</div><div class="summary-label">Convertidos</div></div><div class="summary-card"><div class="summary-value">${Utils.formatSize(saved)}</div><div class="summary-label">Economizado</div></div><div class="summary-card"><div class="summary-value">${avg}%</div><div class="summary-label">Redução média</div></div>`;
      d.savedLabel.textContent = `Economizou ${Utils.formatSize(saved)}`;
      const frag = document.createDocumentFragment();
      done.forEach(e => {
        const orig = e.file.size, nw = e.resultBlob.size, red = ((1 - nw / orig) * 100).toFixed(1), sm = nw < orig;
        const qb = e.usedQ != null ? `<span class="result-quality-badge">Q${e.usedQ}</span>` : '';
        const it = document.createElement('div'); it.className = 'result-item';
        it.innerHTML = `<div class="result-thumb"><img src="${e.resultUrl}" alt="" loading="lazy"></div><div class="result-info"><div class="result-name">${Utils.toWebpName(e.file.name)}</div><div class="result-meta"><span>${Utils.formatSize(orig)} → ${Utils.formatSize(nw)}</span><span class="reduction-badge ${sm ? 'reduction-positive' : 'reduction-negative'}">${sm ? '↓' : '↑'} ${Math.abs(red)}%</span>${qb}</div></div><a class="btn btn-download" href="${e.resultUrl}" download="${Utils.toWebpName(e.file.name)}">Download</a>`;
        frag.appendChild(it);
      });
      d.resultsList.innerHTML = ''; d.resultsList.appendChild(frag);
    },

    applyPreset(name) {
      const p = this.PRESETS[name]; if (!p) return;
      this.dom.presetGrid.querySelectorAll('.preset-btn').forEach(b => b.classList.toggle('active', b.dataset.preset === name));
      if (name === 'custom') return;
      this.dom.qualitySlider.value = p.quality;
      this.dom.qualityVal.textContent = p.quality;
      this.dom.lossless.checked = p.lossless;
      this.dom.alpha.checked = p.alpha;
      this.dom.qualitySlider.disabled = p.lossless || this.dom.autoQ.checked;
      if (p.lossless) this.dom.qualityVal.textContent = '—';
    },

    handleResize(field) {
      if (!this.dom.resLock.classList.contains('active') || !this.files.length) return;
      const { img, objectUrl } = { img: null, objectUrl: null };
      const f = this.files[0].file, im = new Image(), u = URL.createObjectURL(f);
      im.onload = () => {
        const asp = im.naturalWidth / im.naturalHeight; URL.revokeObjectURL(u);
        if (field === 'w') { const w = +this.dom.resW.value; if (w > 0) this.dom.resH.value = Math.round(w / asp); }
        else { const h = +this.dom.resH.value; if (h > 0) this.dom.resW.value = Math.round(h * asp); }
      };
      im.src = u;
    },

    getSettings() {
      const r = this.dom.resizeOn.checked;
      return { quality: +this.dom.qualitySlider.value, lossless: this.dom.lossless.checked, keepAlpha: this.dom.alpha.checked, autoQ: this.dom.autoQ.checked, resW: r ? (+this.dom.resW.value || 0) : 0, resH: r ? (+this.dom.resH.value || 0) : 0 };
    },

    async startConversion() {
      if (this.converting) return;
      this.converting = true;
      const s = this.getSettings(), d = this.dom;
      const batch = this.files.filter(f => f.status === 'waiting'), total = batch.length;
      let done = 0;
      d.convertBtn.disabled = true;
      d.convertText.innerHTML = '<span class="spinner"></span> Convertendo...';
      Utils.show(d.progressWrap, true);
      d.progressFill.style.width = '0%';

      for (const entry of batch) {
        entry.status = s.autoQ && !s.lossless ? 'auto' : 'converting';
        Utils.updateStatus(d.fileList, entry.id, entry.status);
        try {
          const { img, objectUrl } = await Utils.loadImage(entry.file);
          try {
            const canvas = this._drawCanvas(img, s);
            let blob, q;
            if (s.lossless) { blob = await Utils.canvasToBlob(canvas, 'image/webp', 1.0); q = 100; }
            else if (s.autoQ) { const r = await this._autoQ(canvas); blob = r.blob; q = r.quality; }
            else { blob = await Utils.canvasToBlob(canvas, 'image/webp', s.quality / 100); q = s.quality; }
            entry.resultBlob = blob; entry.resultUrl = URL.createObjectURL(blob); entry.usedQ = q; entry.status = 'done';
          } finally { URL.revokeObjectURL(objectUrl); }
        } catch (err) { console.error('WebP error:', entry.file.name, err); entry.status = 'error'; }
        done++;
        d.progressFill.style.width = Math.round(done / total * 100) + '%';
        d.progressText.textContent = `Convertendo ${done} de ${total}...`;
        Utils.updateStatus(d.fileList, entry.id, entry.status);
      }
      this.converting = false;
      d.convertText.innerHTML = '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5,3 19,12 5,21"/></svg> INICIAR CONVERSÃO';
      d.progressText.textContent = `Concluído! ${done} arquivo(s).`;
      d.convertBtn.disabled = !this.files.some(f => f.status === 'waiting');
      this.renderResults();
    },

    _drawCanvas(img, s) {
      let w = img.naturalWidth, h = img.naturalHeight;
      if (s.resW || s.resH) { if (s.resW && s.resH) { w = s.resW; h = s.resH; } else if (s.resW) { h = Math.round(h * s.resW / w); w = s.resW; } else { w = Math.round(w * s.resH / h); h = s.resH; } }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      if (!s.keepAlpha) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
      ctx.drawImage(img, 0, 0, w, h);
      return c;
    },

    async _autoQ(canvas) {
      let lo = 30, hi = 92;
      let bestBlob = await Utils.canvasToBlob(canvas, 'image/webp', hi / 100), bestQ = hi;
      while (hi - lo >= 3) {
        const mid = Math.round((lo + hi) / 2);
        const midBlob = await Utils.canvasToBlob(canvas, 'image/webp', mid / 100);
        if ((bestBlob.size - midBlob.size) / bestBlob.size > 0.02) { bestBlob = midBlob; bestQ = mid; hi = mid; }
        else lo = mid + 1;
      }
      if (lo < bestQ) {
        const loBlob = await Utils.canvasToBlob(canvas, 'image/webp', lo / 100);
        if ((bestBlob.size - loBlob.size) / bestBlob.size > 0.05) { bestBlob = loBlob; bestQ = lo; }
      }
      return { blob: bestBlob, quality: bestQ };
    },

    async downloadAllZip() {
      const d = this.dom, done = this.files.filter(f => f.status === 'done');
      if (!done.length) return;
      d.downloadAll.disabled = true; d.downloadAll.textContent = 'Gerando ZIP...';
      const entries = done.map(e => {
        let name = Utils.toWebpName(e.file.name);
        if (e.relPath) { const p = e.relPath.split('/'); p[p.length - 1] = name; name = p.join('/'); }
        return { name, blob: e.resultBlob };
      });
      await Utils.downloadZip(entries, 'webp-converted.zip');
      d.downloadAll.disabled = false;
      d.downloadAll.innerHTML = '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7,10 12,15 17,10"/><line x1="12" y1="15" x2="12" y2="3"/></svg> Download All (ZIP)';
    },
  };

  // ===========================================================
  // BG REMOVER TOOL
  // ===========================================================

    const BgRemoveTool = {
    BACKEND_REMOVE_URL: 'https://backend-removebg-production.up.railway.app/remove-bg',
    preferBackend: true,
    files: [],
    processing: false,
    dom: {},

    init() {
      const $ = Utils.$;
      this.dom = {
        modelStatus: $('bgModelStatus'),
        modelTitle: $('bgModelTitle'),
        modelDesc: $('bgModelDesc'),
        loadModelBtn: $('bgLoadModelBtn'),
        modelProgress: $('bgModelProgress'),
        modelProgressFill: $('bgModelProgressFill'),
        dropZone: $('bgDropZone'),
        fileInput: $('bgFileInput'),
        selectFiles: $('bgSelectFiles'),
        fileSection: $('bgFileSection'),
        fileList: $('bgFileList'),
        fileCount: $('bgFileCount'),
        clearAll: $('bgClearAll'),
        autoSection: $('bgAutoSection'),
        processSection: $('bgProcessSection'),
        processBtn: $('bgProcessBtn'),
        processText: $('bgProcessText'),
        progressWrap: $('bgProgressWrap'),
        progressFill: $('bgProgressFill'),
        progressText: $('bgProgressText'),
        feedback: $('bgFeedback'),
        resultsSection: $('bgResultsSection'),
        resultsList: $('bgResultsList'),
        resultsCount: $('bgResultsCount'),
        downloadAll: $('bgDownloadAll'),
      };
      if (this.dom.modelTitle) this.dom.modelTitle.textContent = 'API de produção ativa';
      if (this.dom.modelDesc) this.dom.modelDesc.textContent = 'Processamento via backend em backend-removebg-production.up.railway.app';
      if (this.dom.loadModelBtn) this.dom.loadModelBtn.hidden = true;
      if (this.dom.modelProgress) Utils.show(this.dom.modelProgress, false);
      this.bindEvents();
    },

    bindEvents() {
      const d = this.dom;
      d.selectFiles.addEventListener('click', e => { e.stopPropagation(); d.fileInput.click(); });
      d.dropZone.addEventListener('click', () => d.fileInput.click());
      d.fileInput.addEventListener('change', () => {
        if (!d.fileInput.files.length) return;
        this.addFiles(Array.from(d.fileInput.files));
        d.fileInput.value = '';
      });
      d.dropZone.addEventListener('dragover', e => { e.preventDefault(); d.dropZone.classList.add('drag-over'); });
      d.dropZone.addEventListener('dragleave', e => { e.preventDefault(); d.dropZone.classList.remove('drag-over'); });
      d.dropZone.addEventListener('drop', e => {
        e.preventDefault();
        d.dropZone.classList.remove('drag-over');
        if (e.dataTransfer.files.length) this.addFiles(Array.from(e.dataTransfer.files));
      });
      d.fileList.addEventListener('click', e => {
        const b = e.target.closest('.file-remove');
        if (b) this.removeFile(+b.dataset.id);
      });
      d.clearAll.addEventListener('click', () => this.clearAll());
      d.processBtn.addEventListener('click', () => this.startProcessing());
      d.downloadAll.addEventListener('click', () => this.downloadAllZip());
    },

    addFiles(arr) {
      const existing = new Set(this.files.map(f => f.file.name));
      for (const file of arr) {
        if (!Utils.isValidImage(file)) continue;
        if (existing.has(file.name)) continue;
        this.files.push({
          id: globalId++,
          file,
          thumbUrl: URL.createObjectURL(file),
          status: 'waiting',
          resultBlob: null,
          resultUrl: null,
        });
        existing.add(file.name);
      }
      this.renderList();
    },

    removeFile(id) {
      const idx = this.files.findIndex(f => f.id === id);
      if (idx < 0) return;
      const entry = this.files[idx];
      URL.revokeObjectURL(entry.thumbUrl);
      if (entry.resultUrl) URL.revokeObjectURL(entry.resultUrl);
      this.files.splice(idx, 1);
      this.renderList();
      this.renderResults();
    },

    clearAll() {
      this.files.forEach(entry => {
        URL.revokeObjectURL(entry.thumbUrl);
        if (entry.resultUrl) URL.revokeObjectURL(entry.resultUrl);
      });
      this.files = [];
      this.renderList();
      Utils.show(this.dom.resultsSection, false);
    },

    renderList() {
      const d = this.dom;
      const frag = document.createDocumentFragment();
      this.files.forEach(entry => {
        const item = document.createElement('div');
        item.className = 'file-item';
        item.dataset.id = entry.id;
        const s = Utils.statusBadge(entry.status);
        item.innerHTML = `<div class="file-thumb"><img src="${entry.thumbUrl}" alt="" loading="lazy"></div><div class="file-info"><div class="file-name" title="${entry.file.name}">${entry.file.name}</div><div class="file-size">${Utils.formatSize(entry.file.size)}</div></div><span class="file-status ${s.cls}">${s.label}</span><button class="file-remove" data-id="${entry.id}" title="Remover"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>`;
        frag.appendChild(item);
      });
      d.fileList.innerHTML = '';
      d.fileList.appendChild(frag);
      const hasFiles = this.files.length > 0;
      Utils.show(d.fileSection, hasFiles);
      Utils.show(d.autoSection, hasFiles);
      Utils.show(d.processSection, hasFiles);
      d.fileCount.textContent = this.files.length;
      this.updateProcessBtn();
    },

    updateProcessBtn() {
      this.dom.processBtn.disabled = this.processing || !this.files.some(f => f.status === 'waiting');
    },

    setFeedback(message, type = '') {
      if (!this.dom.feedback) return;
      this.dom.feedback.textContent = message || '';
      this.dom.feedback.className = type ? `progress-text ${type}` : 'progress-text';
    },

    async startProcessing() {
      if (this.processing) return;
      const batch = this.files.filter(f => f.status === 'waiting');
      if (!batch.length) return;
      this.processing = true;
      this.updateProcessBtn();
      const d = this.dom;
      d.processText.innerHTML = '<span class="spinner"></span> Removendo...';
      Utils.show(d.progressWrap, true);
      d.progressFill.style.width = '0%';
      d.progressText.textContent = 'Processando via API de produção...';
      this.setFeedback('');

      let done = 0;
      for (const entry of batch) {
        entry.status = 'removing';
        Utils.updateStatus(d.fileList, entry.id, entry.status);
        try {
          const result = await this.processImage(entry.file);
          entry.resultBlob = result.blob;
          entry.resultUrl = result.url;
          entry.status = 'done';
        } catch (err) {
          console.error('BG remove error:', entry.file.name, err);
          entry.status = 'error';
        }
        done += 1;
        d.progressFill.style.width = `${Math.round((done / batch.length) * 100)}%`;
        d.progressText.textContent = `Processando ${done} de ${batch.length}`;
        Utils.updateStatus(d.fileList, entry.id, entry.status);
        await new Promise(resolve => requestAnimationFrame(resolve));
      }

      const errors = this.files.filter(f => f.status === 'error').length;
      this.processing = false;
      d.processText.textContent = 'REMOVER FUNDO';
      d.progressText.textContent = `Concluido: ${done}/${batch.length} arquivo(s).`;
      if (errors > 0) this.setFeedback(`${errors} arquivo(s) falharam no processamento.`, 'error');
      else this.setFeedback('Processamento concluido com sucesso.', 'success');
      this.updateProcessBtn();
      this.renderResults();
    },

    async processImage(file) {
      return this.processImageViaBackend(file);
    },

    async processImageViaBackend(file) {
      const formData = new FormData();
      formData.append('file', file);
      const response = await fetch(this.BACKEND_REMOVE_URL, {
        method: 'POST',
        body: formData,
      });
      if (!response.ok) {
        throw new Error('Erro ao remover fundo');
      }
      const blob = await response.blob();
      if (!blob || blob.size === 0) {
        throw new Error('Servidor retornou arquivo vazio');
      }
      const imageUrl = URL.createObjectURL(blob);
      return { blob, url: imageUrl };
    },


    renderResults() {
      const done = this.files.filter(f => f.status === 'done');
      const d = this.dom;
      Utils.show(d.resultsSection, done.length > 0);
      d.resultsCount.textContent = done.length;
      if (!done.length) return;
      const frag = document.createDocumentFragment();
      done.forEach(entry => {
        const outName = Utils.toPngName(entry.file.name);
        const item = document.createElement('div');
        item.className = 'result-item';
        item.innerHTML = `<div class="result-thumb checker-bg"><img src="${entry.resultUrl}" alt="" loading="lazy"></div><div class="result-info"><div class="result-name">${outName}</div><div class="result-meta"><span>${Utils.formatSize(entry.file.size)} -> ${Utils.formatSize(entry.resultBlob.size)}</span></div></div><a class="btn btn-download" href="${entry.resultUrl}" download="${outName}">Download</a>`;
        frag.appendChild(item);
      });
      d.resultsList.innerHTML = '';
      d.resultsList.appendChild(frag);
    },

    async downloadAllZip() {
      const done = this.files.filter(f => f.status === 'done');
      if (!done.length) return;
      const d = this.dom;
      d.downloadAll.disabled = true;
      d.downloadAll.textContent = 'Gerando ZIP...';
      const entries = done.map(entry => ({ name: Utils.toPngName(entry.file.name), blob: entry.resultBlob }));
      await Utils.downloadZip(entries, 'images_nobg.zip');
      d.downloadAll.disabled = false;
      d.downloadAll.innerHTML = '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7,10 12,15 17,10"/><line x1="12" y1="15" x2="12" y2="3"/></svg> Download All (ZIP)';
    },
  };
  // GLOBAL EVENT PREVENTION
  // ===========================================================

  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => e.preventDefault());

  // ===========================================================
  // INIT
  // ===========================================================

  UIManager.init();
  WebpTool.init();
  BgRemoveTool.init();

})();



(function () {
  'use strict';

  var fs = null;
  var path = null;
  var os = null;
  var cp = null;
  var nodeUrl = null;
  var cs = new CSInterface();
  var dataFile = null;
  var settingsFile = null;
  var sequencesFile = null;
  var conversionHistoryFile = null;
  var libraryDir = null;
  var processedDir = null;

  try {
    if (typeof require === 'function') {
      fs = require('fs');
      path = require('path');
      os = require('os');
      try { cp = require('child_process'); } catch (ignore) {}
      try { nodeUrl = require('url'); } catch (ignore) {}
      libraryDir = path.join(process.env.APPDATA || os.homedir(), 'AdabEdits');
      dataFile = path.join(libraryDir, 'library.json');
      settingsFile = path.join(libraryDir, 'settings.json');
      sequencesFile = path.join(libraryDir, 'sequences.json');
      conversionHistoryFile = path.join(libraryDir, 'conversion_history.json');
      processedDir = path.join(libraryDir, 'processed');
      if (!fs.existsSync(libraryDir)) fs.mkdirSync(libraryDir, { recursive: true });
      if (!fs.existsSync(processedDir)) fs.mkdirSync(processedDir, { recursive: true });
    }
  } catch (e) {
    console.error('Node storage initialization failed:', e);
  }

  var assets = [];
  var sequences = [];
  var conversionHistory = [];
  var settings = {
    customDemucsPath: '',
    adjustmentTemplatePath: '',
    tabDisplay: 'both',
    converterOutputDir: ''
  };
  var kind = 'sfx';
  var settingsOpen = false;
  var historyOpen = false;
  var audioToolsMenuOpen = false;

  // Browser-mode in-memory file/blob storage (when running outside CEP Node runtime)
  var browserFileMap = Object.create(null); // assetId -> { file, url, processedUrl }

  // Sequences UI state
  var expandedSeqIds = Object.create(null);
  var renamingSeqId = null;
  var activeDraggingSequence = null;

  // Audio Editor isolated session state
  var editing = null;
  var editorDraft = null;
  var decodedAudio = null;
  var waveformPeaks = null;
  var audioCtx = null;
  var activeWebPreview = null; // { source, gainNode, startedAt, startOffset, stopAt, mode, rafId, isReverbPreview, dryDuration, totalDuration }
  var waveDrag = null;
  var originalAudioRaf = null;

  // Stem separation state
  var stemBackend = null;
  var stemSelectedFile = '';
  var stemResults = [];
  var stemPreviewingPath = null;
  var stemRunning = false;

  // Format Converter state
  var convCaps = null;
  var convQueue = [];
  var convSelectedItemId = null;
  var convRunning = false;
  var convCancelled = false;
  var convInstalling = false;

  // Add from Timeline state
  var timelineDetectedClips = [];
  var timelineSeqName = '';
  var timelineImporting = false;

  // Global drag & native dialog guards
  var internalDragActive = false;
  var nativeDialogBusy = false;

  var $ = function (id) { return document.getElementById(id); };

  function svgIcon(name, size) {
    var s = size || 13;
    switch (name) {
      case 'plus':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
      case 'play':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5.5v13l11-6.5z"/></svg>';
      case 'pause':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>';
      case 'stop':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.2"/></svg>';
      case 'edit':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
      case 'close':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
      case 'check':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
      case 'music':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/></svg>';
      case 'film':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><polygon points="10,9 16,12 10,15" fill="currentColor" stroke="none"/></svg>';
      case 'layers':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="11" height="4" rx="1.5"/><rect x="8" y="10.5" width="13" height="4" rx="1.5"/><rect x="4" y="16" width="9" height="4" rx="1.5"/></svg>';
      case 'sliders':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 17h16M9 4v6M15 14v6"/></svg>';
      case 'external':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M10 14 20 4M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5"/></svg>';
      default:
        return '';
    }
  }

  var sheetCloseTimers = new WeakMap();

  function openSheet(el) {
    if (!el) return;
    var prev = sheetCloseTimers.get(el);
    if (prev) {
      clearTimeout(prev);
      sheetCloseTimers.delete(el);
    }
    el.classList.remove('is-closing');
    el.classList.remove('hidden');
  }

  function closeSheet(el) {
    if (!el || el.classList.contains('hidden')) return;
    var prev = sheetCloseTimers.get(el);
    if (prev) clearTimeout(prev);
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      el.classList.remove('is-closing');
      el.classList.add('hidden');
      return;
    }
    el.classList.add('is-closing');
    var timer = setTimeout(function () {
      sheetCloseTimers.delete(el);
      el.classList.remove('is-closing');
      el.classList.add('hidden');
    }, 175);
    sheetCloseTimers.set(el, timer);
  }

  function updateSegmentedLens(container, lensEl, itemSelector) {
    if (!container || !lensEl) return;
    var active = container.querySelector(itemSelector + '.active');
    if (!active || container.classList.contains('hidden')) {
      lensEl.classList.remove('is-ready');
      return;
    }
    var w = active.offsetWidth;
    var left = active.offsetLeft;
    if (w <= 0) {
      container.classList.remove('has-lens');
      lensEl.classList.remove('is-ready');
      return;
    }
    container.classList.add('has-lens');
    lensEl.style.width = w + 'px';
    lensEl.style.transform = 'translateX(' + left + 'px)';
    lensEl.classList.add('is-ready');
  }

  function updateAllSegmentedLenses() {
    requestAnimationFrame(function () {
      updateSegmentedLens($('mainTabs'), $('tabGlassLens'), '.tab');
      updateSegmentedLens($('tabDisplayOptions'), $('segGlassLens'), '.segOpt');
    });
  }

  function syncSliderFill(inputEl) {
    if (!inputEl) return;
    var min = Number(inputEl.min);
    var max = Number(inputEl.max);
    var val = Number(inputEl.value);
    if (!isFinite(min)) min = 0;
    if (!isFinite(max) || max <= min) max = 100;
    if (!isFinite(val)) val = min;
    var pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
    inputEl.style.setProperty('--slider-pct', pct.toFixed(2) + '%');
  }

  var extKind = {
    wav: 'sfx', mp3: 'sfx', m4a: 'sfx', aac: 'sfx', aif: 'sfx', aiff: 'sfx', flac: 'sfx', ogg: 'sfx',
    mp4: 'video', mov: 'video', m4v: 'video', avi: 'video', mkv: 'video', wmv: 'video', webm: 'video'
  };

  function status(msg) {
    var el = $('status');
    if (el) el.textContent = msg;
  }

  function showEditorFeedback(msg, type) {
    var box = $('editorFeedback');
    if (!box) return;
    if (!msg) {
      box.className = 'editorFeedback hidden';
      box.textContent = '';
      return;
    }
    box.className = 'editorFeedback ' + (type === 'err' ? 'err' : 'ok');
    box.textContent = msg;
  }

  function writeJsonAtomic(filePath, obj) {
    if (!fs || !filePath) return;
    var tmp = filePath + '.tmp';
    var payload = JSON.stringify(obj, null, 2);
    fs.writeFileSync(tmp, payload, 'utf8');
    try {
      fs.renameSync(tmp, filePath);
    } catch (e) {
      fs.writeFileSync(filePath, payload, 'utf8');
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (ignore) {}
    }
  }

  function save() {
    try {
      if (fs && dataFile) {
        writeJsonAtomic(dataFile, assets);
      } else if (window.localStorage) {
        var serializable = assets.filter(function (a) { return !a.browserLocal; });
        window.localStorage.setItem('adabedits_assets_v1', JSON.stringify(serializable));
      }
      return true;
    } catch (e) {
      status('Could not save library: ' + e.message);
      return false;
    }
  }

  function saveSequences() {
    try {
      if (fs && sequencesFile) {
        writeJsonAtomic(sequencesFile, sequences);
      } else if (window.localStorage) {
        window.localStorage.setItem('adabedits_sequences_v1', JSON.stringify(sequences));
      }
      return true;
    } catch (e) {
      status('Could not save sequences: ' + e.message);
      return false;
    }
  }

  function saveSettings() {
    try {
      if (fs && settingsFile) {
        writeJsonAtomic(settingsFile, settings);
      } else if (window.localStorage) {
        window.localStorage.setItem('adabedits_settings_v1', JSON.stringify(settings));
      }
    } catch (ignore) {}
  }

  function loadSettings() {
    try {
      var parsed = null;
      if (fs && settingsFile && fs.existsSync(settingsFile)) {
        parsed = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
      } else if (!fs && window.localStorage) {
        var raw = window.localStorage.getItem('adabedits_settings_v1');
        if (raw) parsed = JSON.parse(raw);
      }
      if (parsed && typeof parsed === 'object') {
        settings.customDemucsPath = parsed.customDemucsPath || '';
        settings.adjustmentTemplatePath = parsed.adjustmentTemplatePath || '';
        settings.tabDisplay = (parsed.tabDisplay === 'icons' || parsed.tabDisplay === 'names' || parsed.tabDisplay === 'both')
          ? parsed.tabDisplay
          : 'both';
        settings.converterOutputDir = parsed.converterOutputDir || '';
      }
    } catch (ignore) {}
  }

  function saveConversionHistory() {
    try {
      if (fs && conversionHistoryFile) {
        writeJsonAtomic(conversionHistoryFile, conversionHistory);
      } else if (window.localStorage) {
        window.localStorage.setItem('adabedits_conversion_history_v1', JSON.stringify(conversionHistory));
      }
      return true;
    } catch (e) {
      status('Could not save conversion history: ' + e.message);
      return false;
    }
  }

  function loadConversionHistory() {
    try {
      var parsed = null;
      if (fs && conversionHistoryFile && fs.existsSync(conversionHistoryFile)) {
        parsed = JSON.parse(fs.readFileSync(conversionHistoryFile, 'utf8'));
      } else if (!fs && window.localStorage) {
        var raw = window.localStorage.getItem('adabedits_conversion_history_v1');
        if (raw) parsed = JSON.parse(raw);
      }
      conversionHistory = Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch (ignore) {
      conversionHistory = [];
    }
  }

  function normalizeAsset(a) {
    if (!a || typeof a !== 'object') return null;
    if (!a.edits || typeof a.edits !== 'object') {
      a.edits = { inPoint: 0, outPoint: null, gainDb: 0, reverbStrength: 0 };
    } else {
      a.edits = {
        inPoint: Number(a.edits.inPoint) || 0,
        outPoint: a.edits.outPoint === null || a.edits.outPoint === undefined || a.edits.outPoint === '' ? null : Number(a.edits.outPoint),
        gainDb: Number(a.edits.gainDb) || 0,
        reverbStrength: Math.max(0, Math.min(100, Number(a.edits.reverbStrength) || 0))
      };
    }
    if (a.processedPath && fs && !fs.existsSync(a.processedPath)) {
      a.processedPath = null;
      a.processed = null;
    }
    return a;
  }

  function normalizeSequence(s) {
    if (!s || typeof s !== 'object') return null;
    var clips = Array.isArray(s.clips) ? s.clips.slice() : [];
    clips.sort(function (a, b) {
      var oa = Number(a.offsetSec) || 0;
      var ob = Number(b.offsetSec) || 0;
      if (Math.abs(oa - ob) > 0.0005) return oa - ob;
      if (!!a.hasVideo !== !!b.hasVideo) return a.hasVideo ? -1 : 1;
      return (Number(a.relVideoTrack || a.relAudioTrack || 0)) - (Number(b.relVideoTrack || b.relAudioTrack || 0));
    });
    return {
      id: String(s.id || ('seq_' + Date.now() + Math.random().toString(16).slice(2, 8))),
      name: String(s.name || 'Untitled Sequence'),
      created: Number(s.created) || Date.now(),
      totalDurationSec: Number(s.totalDurationSec) || 0,
      clips: clips
    };
  }

  function applyTabDisplayMode() {
    var tabs = $('mainTabs');
    var mode = settings.tabDisplay || 'both';
    if (tabs) {
      tabs.classList.remove('tab-mode-both', 'tab-mode-icons', 'tab-mode-names');
      tabs.classList.add('tab-mode-' + mode);
    }
    var segBtns = document.querySelectorAll('#tabDisplayOptions .segOpt');
    Array.prototype.forEach.call(segBtns, function (btn) {
      var isAct = btn.dataset.tabMode === mode;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-checked', isAct ? 'true' : 'false');
    });
    updateAllSegmentedLenses();
  }

  function load() {
    loadSettings();
    loadConversionHistory();
    applyTabDisplayMode();
    try {
      if (fs && dataFile && fs.existsSync(dataFile)) {
        var parsed = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
        if (Array.isArray(parsed)) {
          assets = parsed.map(normalizeAsset).filter(Boolean);
        }
      } else if (!fs && window.localStorage) {
        var rawAssets = window.localStorage.getItem('adabedits_assets_v1');
        if (rawAssets) {
          var parsedAssets = JSON.parse(rawAssets);
          if (Array.isArray(parsedAssets)) {
            assets = parsedAssets.map(normalizeAsset).filter(Boolean);
          }
        }
      }
    } catch (e) {
      assets = [];
      status('Library could not be read: ' + e.message);
    }

    try {
      if (fs && sequencesFile && fs.existsSync(sequencesFile)) {
        var parsedSeqs = JSON.parse(fs.readFileSync(sequencesFile, 'utf8'));
        if (Array.isArray(parsedSeqs)) {
          sequences = parsedSeqs.map(normalizeSequence).filter(Boolean);
        }
      } else if (!fs && window.localStorage) {
        var rawSeqs = window.localStorage.getItem('adabedits_sequences_v1');
        if (rawSeqs) {
          var parsedBrowserSeqs = JSON.parse(rawSeqs);
          if (Array.isArray(parsedBrowserSeqs)) {
            sequences = parsedBrowserSeqs.map(normalizeSequence).filter(Boolean);
          }
        }
      }
    } catch (ignore) {
      sequences = [];
    }

    render();
    refreshStemBackend();
    refreshConverterCapabilities();
  }

  function humanSize(n) {
    if (!n) return '';
    var u = ['B', 'KB', 'MB', 'GB'];
    var i = 0;
    while (n >= 1024 && i < 3) {
      n /= 1024;
      i++;
    }
    return n.toFixed(i ? 1 : 0) + ' ' + u[i];
  }

  function fileUrl(p, assetObj) {
    if (assetObj && browserFileMap[assetObj.id]) {
      if (assetObj.processedPath === 'browser-edited' && browserFileMap[assetObj.id].processedUrl) {
        return browserFileMap[assetObj.id].processedUrl;
      }
      if (browserFileMap[assetObj.id].url) return browserFileMap[assetObj.id].url;
    }
    if (!p) return '';
    if (/^(blob:|https?:|data:)/i.test(p)) return p;
    try {
      if (nodeUrl && typeof nodeUrl.pathToFileURL === 'function') {
        return nodeUrl.pathToFileURL(p).href;
      }
    } catch (ignore) {}
    var normalized = String(p).replace(/\\/g, '/');
    var prefix = normalized.indexOf('//') === 0 ? 'file:' : (normalized.charAt(0) === '/' ? 'file://' : 'file:///');
    return encodeURI(prefix + normalized).replace(/#/g, '%23').replace(/\?/g, '%3F');
  }

  function getAudioCtx() {
    if (!audioCtx) {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      audioCtx.resume().catch(function () {});
    }
    return audioCtx;
  }

  function effectivePath(a) {
    if (a.kind === 'sfx' && a.processedPath && fs && fs.existsSync(a.processedPath)) {
      return a.processedPath;
    }
    return a.path;
  }

  function addOne(p, forcedKind) {
    if (!fs || !path) return null;
    var ex = path.extname(p).slice(1).toLowerCase();
    var k = forcedKind || extKind[ex];
    if (!k) return null;
    if (assets.some(function (a) { return a.path.toLowerCase() === p.toLowerCase(); })) return null;
    var st = fs.statSync(p);
    assets.push({
      id: String(Date.now()) + Math.random().toString(16).slice(2, 10),
      name: path.basename(p, path.extname(p)),
      path: p,
      kind: k,
      ext: ex,
      size: st.size,
      added: Date.now(),
      edits: { inPoint: 0, outPoint: null, gainDb: 0, reverbStrength: 0 },
      processedPath: null
    });
    return k;
  }

  function addBrowserFiles(fileList) {
    if (!fileList || !fileList.length) return 0;
    var stats = { sfx: 0, video: 0 };
    for (var i = 0; i < fileList.length; i++) {
      var file = fileList[i];
      if (!file || !file.name) continue;
      var dotIdx = file.name.lastIndexOf('.');
      var ex = dotIdx >= 0 ? file.name.slice(dotIdx + 1).toLowerCase() : '';
      var k = extKind[ex];
      if (!k) continue;
      var base = dotIdx >= 0 ? file.name.slice(0, dotIdx) : file.name;
      var id = String(Date.now()) + Math.random().toString(16).slice(2, 10);
      var url = URL.createObjectURL(file);
      browserFileMap[id] = { file: file, url: url, processedUrl: null };
      assets.push({
        id: id,
        name: base,
        path: file.name,
        kind: k,
        ext: ex,
        size: file.size || 0,
        added: Date.now(),
        browserLocal: true,
        edits: { inPoint: 0, outPoint: null, gainDb: 0, reverbStrength: 0 },
        processedPath: null
      });
      if (k === 'sfx') stats.sfx++;
      else stats.video++;
    }
    var added = stats.sfx + stats.video;
    if (added > 0) {
      if (kind !== 'sfx' && kind !== 'video') {
        switchTab(stats.sfx >= stats.video ? 'sfx' : 'video');
      } else if (kind === 'sfx' && stats.sfx === 0 && stats.video > 0) {
        switchTab('video');
      } else if (kind === 'video' && stats.video === 0 && stats.sfx > 0) {
        switchTab('sfx');
      }
      render();
      status('Added ' + added + ' asset' + (added === 1 ? '' : 's'));
    } else {
      status('No supported audio or video files selected.');
    }
    return added;
  }

  function walkDirAdd(dirPath, depth, stats) {
    if (depth > 8 || stats.visited >= 5000) return;
    var entries;
    try {
      entries = fs.readdirSync(dirPath);
    } catch (ignore) {
      return;
    }
    for (var i = 0; i < entries.length; i++) {
      if (stats.visited >= 5000) break;
      var name = entries[i];
      if (!name || name.charAt(0) === '.' || name === 'node_modules') continue;
      var full = path.join(dirPath, name);
      stats.visited++;
      try {
        var st = fs.statSync(full);
        if (st.isDirectory()) {
          walkDirAdd(full, depth + 1, stats);
        } else if (st.isFile()) {
          var k = addOne(full);
          if (k === 'sfx') stats.sfx++;
          else if (k === 'video') stats.video++;
        }
      } catch (ignore) {}
    }
  }

  function switchTab(targetKind) {
    kind = targetKind;
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (x) {
      var isAct = x.dataset.kind === targetKind;
      x.classList.toggle('active', isAct);
      x.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });
    updateAllSegmentedLenses();
  }

  function addPaths(paths) {
    if (!fs || !path) return 0;
    var stats = { sfx: 0, video: 0, visited: 0 };
    paths.forEach(function (p) {
      if (!p) return;
      try {
        var st = fs.statSync(p);
        if (st.isDirectory()) {
          walkDirAdd(p, 0, stats);
        } else if (st.isFile()) {
          var k = addOne(p);
          if (k === 'sfx') stats.sfx++;
          else if (k === 'video') stats.video++;
        }
      } catch (ignore) {}
    });

    var added = stats.sfx + stats.video;
    if (added > 0) {
      // Automatically switch tabs if user added media while viewing another tab
      if (kind !== 'sfx' && kind !== 'video') {
        switchTab(stats.sfx >= stats.video ? 'sfx' : 'video');
      } else if (kind === 'sfx' && stats.sfx === 0 && stats.video > 0) {
        switchTab('video');
      } else if (kind === 'video' && stats.video === 0 && stats.sfx > 0) {
        switchTab('sfx');
      }
      save();
      render();
      status('Added ' + added + ' asset' + (added === 1 ? '' : 's'));
    } else {
      render();
      status('No new supported audio or video files found (already in library or unsupported format).');
    }
    return added;
  }

  function psSingleQuote(val) {
    return "'" + String(val || '').replace(/'/g, "''") + "'";
  }

  function buildWindowsExplorerScript(opts) {
    var title = psSingleQuote(opts.title || (opts.folder ? 'Select Folder' : 'Select Files'));
    var initDir = psSingleQuote(opts.initialDir || '');
    if (opts.folder) {
      return [
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        'Add-Type -AssemblyName System.Windows.Forms',
        '[System.Windows.Forms.Application]::EnableVisualStyles()',
        '$owner = New-Object System.Windows.Forms.Form',
        '$owner.TopMost = $true',
        '$null = $owner.Handle',
        '$dlg = New-Object System.Windows.Forms.OpenFileDialog',
        '$dlg.Title = ' + title,
        '$dlg.AddExtension = $false',
        '$dlg.CheckFileExists = $false',
        '$dlg.ValidateNames = $false',
        '$dlg.Multiselect = $false',
        '$dlg.Filter = "Folders|`n"',
        '$init = ' + initDir,
        'if ($init -and (Test-Path -LiteralPath $init)) { $dlg.InitialDirectory = $init }',
        'try {',
        '  $ofdType = $dlg.GetType()',
        '  $asm = [System.Reflection.Assembly]::GetAssembly([System.Windows.Forms.OpenFileDialog])',
        '  $iFileDialogType = $asm.GetType("System.Windows.Forms.FileDialogNative+IFileDialog")',
        '  $iFileDialog = $ofdType.GetMethod("CreateVistaDialog", "NonPublic,Public,Static,Instance").Invoke($dlg, $null)',
        '  $null = $ofdType.GetMethod("OnBeforeVistaDialog", "NonPublic,Public,Static,Instance").Invoke($dlg, $iFileDialog)',
        '  $fosEnum = $asm.GetType("System.Windows.Forms.FileDialogNative+FOS")',
        '  [uint32]$pickOpt = $fosEnum.GetField("FOS_PICKFOLDERS").GetValue($null)',
        '  $curOpt = $ofdType.GetMethod("get_Options", "NonPublic,Public,Static,Instance").Invoke($dlg, $null)',
        '  [uint32]$newOpt = $curOpt -bor $pickOpt',
        '  $null = $iFileDialogType.GetMethod("SetOptions", "NonPublic,Public,Static,Instance").Invoke($iFileDialog, $newOpt)',
        '  $evType = $asm.GetType("System.Windows.Forms.FileDialog+VistaDialogEvents")',
        '  $ev = [System.Activator]::CreateInstance($asm.FullName, $evType.FullName, $false, 0, $null, $dlg, $null, $null).Unwrap()',
        '  [uint32]$cookie = 0',
        '  $advParams = @($ev, $cookie)',
        '  $null = $iFileDialogType.GetMethod("Advise", "NonPublic,Public,Static,Instance").Invoke($iFileDialog, $advParams)',
        '  $cookie = $advParams[1]',
        '  $hr = $iFileDialogType.GetMethod("Show", "NonPublic,Public,Static,Instance").Invoke($iFileDialog, $owner.Handle)',
        '  $null = $iFileDialogType.GetMethod("Unadvise", "NonPublic,Public,Static,Instance").Invoke($iFileDialog, $cookie)',
        '  if ([int]$hr -eq 0 -and $dlg.FileName) { Write-Output $dlg.FileName }',
        '} catch {',
        '  $dlg.FileName = "Select Folder"',
        '  if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK -and $dlg.FileName) {',
        '    Write-Output ([System.IO.Path]::GetDirectoryName($dlg.FileName))',
        '  }',
        '} finally {',
        '  $dlg.Dispose()',
        '  $owner.Dispose()',
        '}'
      ].join('\n');
    }

    var filter = psSingleQuote(opts.winFilter || 'All Supported Media|*.wav;*.mp3;*.m4a;*.aac;*.aif;*.aiff;*.flac;*.ogg;*.mp4;*.mov;*.m4v;*.avi;*.mkv;*.wmv;*.webm|All Files|*.*');
    var multi = opts.multiple ? '$true' : '$false';
    return [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Windows.Forms',
      '[System.Windows.Forms.Application]::EnableVisualStyles()',
      '$owner = New-Object System.Windows.Forms.Form',
      '$owner.TopMost = $true',
      '$null = $owner.Handle',
      '$dlg = New-Object System.Windows.Forms.OpenFileDialog',
      '$dlg.AutoUpgradeEnabled = $true',
      '$dlg.Title = ' + title,
      '$dlg.Filter = ' + filter,
      '$dlg.Multiselect = ' + multi,
      '$init = ' + initDir,
      'if ($init -and (Test-Path -LiteralPath $init)) { $dlg.InitialDirectory = $init }',
      'try {',
      '  if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {',
      '    foreach ($f in $dlg.FileNames) { Write-Output $f }',
      '  }',
      '} finally {',
      '  $dlg.Dispose()',
      '  $owner.Dispose()',
      '}'
    ].join('\n');
  }

  function pickNativePaths(opts) {
    return new Promise(function (resolve) {
      if (nativeDialogBusy) {
        status('File Explorer is already open.');
        resolve([]);
        return;
      }

      if (typeof process !== 'undefined' && process.platform === 'win32' && cp && typeof cp.execFile === 'function') {
        nativeDialogBusy = true;
        var script = buildWindowsExplorerScript(opts || {});
        var encoded = Buffer.from(script, 'utf16le').toString('base64');
        cp.execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-STA', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
          { windowsHide: true, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
          function (err, stdout) {
            nativeDialogBusy = false;
            if (!err) {
              var picked = String(stdout || '')
                .split(/\r?\n/)
                .map(function (s) { return s.trim(); })
                .filter(Boolean);
              resolve(picked);
              return;
            }
            // Fallback to CEP dialog if PowerShell is blocked by system policy
            try {
              if (window.cep && window.cep.fs && typeof window.cep.fs.showOpenDialog === 'function') {
                var r = window.cep.fs.showOpenDialog(!!opts.multiple, !!opts.folder, opts.title || 'Select', opts.initialDir || '', opts.cepExts || null);
                resolve((r && r.data && r.data.length) ? r.data : []);
                return;
              }
            } catch (ignore) {}
            status('Windows Explorer dialog unavailable: ' + err.message);
            resolve([]);
          }
        );
        return;
      }

      try {
        if (window.cep && window.cep.fs && typeof window.cep.fs.showOpenDialog === 'function') {
          var res = window.cep.fs.showOpenDialog(!!opts.multiple, !!opts.folder, opts.title || 'Select', opts.initialDir || '', opts.cepExts || null);
          resolve((res && res.data && res.data.length) ? res.data : []);
          return;
        }
      } catch (e) {
        status('File picker error: ' + e.message);
        resolve([]);
        return;
      }

      if (!opts.folder) {
        var fallback = $(opts.browserInputId || 'browserFileFallback');
        if (fallback) {
          fallback.accept = opts.accept || 'audio/*,video/*';
          fallback.multiple = !!opts.multiple;
          fallback.onchange = function () {
            var list = [];
            var rawFiles = [];
            if (this.files && this.files.length) {
              for (var i = 0; i < this.files.length; i++) {
                if (this.files[i].path) list.push(this.files[i].path);
                else rawFiles.push(this.files[i]);
              }
            }
            if (!list.length && rawFiles.length && !fs) {
              if (typeof opts.onBrowserFiles === 'function') {
                opts.onBrowserFiles(rawFiles);
              } else {
                addBrowserFiles(rawFiles);
              }
            }
            resolve(list);
          };
          fallback.value = '';
          fallback.click();
          return;
        }
      }

      if (!opts.silentFallbackMessage) {
        status('File picker requires Premiere CEP or Windows Explorer runtime.');
      }
      resolve([]);
    });
  }

  function openDialog(folder) {
    var filterCfg;
    if (kind === 'sfx') {
      filterCfg = {
        title: folder ? 'Choose a folder to import media' : 'Add Sound FX Audio Files',
        winFilter: 'Supported Audio Files|*.wav;*.mp3;*.m4a;*.aac;*.aif;*.aiff;*.flac;*.ogg|All Files|*.*',
        cepExts: ['wav', 'mp3', 'm4a', 'aac', 'aif', 'aiff', 'flac', 'ogg'],
        accept: '.wav,.mp3,.m4a,.aac,.aif,.aiff,.flac,.ogg,audio/*'
      };
    } else if (kind === 'video') {
      filterCfg = {
        title: folder ? 'Choose a folder to import media' : 'Add Video Clips',
        winFilter: 'Supported Video Files|*.mp4;*.mov;*.m4v;*.avi;*.mkv;*.wmv;*.webm|All Files|*.*',
        cepExts: ['mp4', 'mov', 'm4v', 'avi', 'mkv', 'wmv', 'webm'],
        accept: '.mp4,.mov,.m4v,.avi,.mkv,.wmv,.webm,video/*'
      };
    } else {
      filterCfg = {
        title: folder ? 'Choose a folder to import media' : 'Add sound effects or video clips',
        winFilter: 'All Supported Media|*.wav;*.mp3;*.m4a;*.aac;*.aif;*.aiff;*.flac;*.ogg;*.mp4;*.mov;*.m4v;*.avi;*.mkv;*.wmv;*.webm|Sound FX|*.wav;*.mp3;*.m4a;*.aac;*.aif;*.aiff;*.flac;*.ogg|Video Clips|*.mp4;*.mov;*.m4v;*.avi;*.mkv;*.wmv;*.webm|All Files|*.*',
        cepExts: null,
        accept: 'audio/*,video/*'
      };
    }

    status(folder ? 'Opening Windows Explorer to pick a folder…' : 'Opening Windows Explorer…');
    pickNativePaths({
      multiple: !folder,
      folder: !!folder,
      title: filterCfg.title,
      winFilter: filterCfg.winFilter,
      cepExts: folder ? null : filterCfg.cepExts,
      accept: filterCfg.accept
    }).then(function (picked) {
      if (picked && picked.length) {
        addPaths(picked);
      } else {
        status('Ready · Drag media into your Premiere timeline');
      }
    });
  }

  function dragAsset(ev, filePath, label) {
    if (!ev.dataTransfer) return;
    internalDragActive = true;
    ev.dataTransfer.effectAllowed = 'copy';
    ev.dataTransfer.setData('com.adobe.cep.dnd.file.0', filePath);
    ev.dataTransfer.setData('text/plain', filePath);
    status('Dragging ' + label + ' — drop onto the Premiere timeline');
  }

  function preview(a) {
    openSheet($('preview'));
    $('previewName').textContent = a.name;
    var aud = $('audioPreview');
    var vid = $('videoPreview');
    aud.pause();
    vid.pause();
    aud.style.display = a.kind === 'sfx' ? 'block' : 'none';
    vid.style.display = a.kind === 'video' ? 'block' : 'none';
    if (a.kind === 'sfx') {
      aud.src = fileUrl(effectivePath(a), a);
      aud.load();
    } else {
      vid.src = fileUrl(a.path, a);
      vid.load();
    }
  }

  function populateStemLibrarySelect() {
    var sel = $('stemLibrarySelect');
    if (!sel) return;
    var prev = sel.value;
    sel.innerHTML = '<option value="">Choose from library or browse file…</option>';
    assets.filter(function (a) { return a.kind === 'sfx'; }).forEach(function (a) {
      var opt = document.createElement('option');
      opt.value = a.path;
      opt.textContent = a.name + '.' + a.ext;
      sel.appendChild(opt);
    });
    if (prev) sel.value = prev;
  }

  function closeAudioToolsMenu() {
    audioToolsMenuOpen = false;
    var menu = $('audioToolsMenu');
    var btn = $('audioToolsBtn');
    if (menu) closeSheet(menu);
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function openAudioToolsMenu() {
    audioToolsMenuOpen = true;
    var menu = $('audioToolsMenu');
    var btn = $('audioToolsBtn');
    if (menu) openSheet(menu);
    if (btn) btn.setAttribute('aria-expanded', 'true');
  }

  function toggleAudioToolsMenu() {
    if (audioToolsMenuOpen) closeAudioToolsMenu();
    else openAudioToolsMenu();
  }

  function openSettingsView() {
    closeAudioToolsMenu();
    historyOpen = false;
    settingsOpen = true;
    render();
  }

  function closeSettingsView() {
    settingsOpen = false;
    render();
  }

  function openHistoryView() {
    closeAudioToolsMenu();
    settingsOpen = false;
    historyOpen = true;
    render();
  }

  function closeHistoryView() {
    historyOpen = false;
    render();
  }

  function renderSettingsView() {
    var infoEl = $('settingsStorageInfo');
    if (infoEl) {
      infoEl.textContent = libraryDir
        ? ('Library folder: ' + libraryDir)
        : 'Running in browser preview mode (using localStorage for settings & sequences).';
    }
    var statsEl = $('settingsStatsRow');
    if (statsEl) {
      var sfxCount = assets.filter(function (a) { return a.kind === 'sfx'; }).length;
      var vidCount = assets.filter(function (a) { return a.kind === 'video'; }).length;
      var seqCount = sequences.length;
      statsEl.innerHTML =
        '<div class="settingsStatCard"><span class="settingsStatVal">' + sfxCount + '</span><span class="settingsStatLbl">SFX Clips</span></div>' +
        '<div class="settingsStatCard"><span class="settingsStatVal">' + vidCount + '</span><span class="settingsStatLbl">Video Clips</span></div>' +
        '<div class="settingsStatCard"><span class="settingsStatVal">' + seqCount + '</span><span class="settingsStatLbl">Sequences</span></div>';
    }
    applyTabDisplayMode();
  }

  function showSeqFeedback(msg, isErr) {
    var el = $('seqActionFeedback');
    if (!el) return;
    if (!msg) {
      el.className = 'feedbackBanner hidden';
      el.textContent = '';
      return;
    }
    el.className = 'feedbackBanner ' + (isErr ? 'is-err' : 'is-ok');
    el.textContent = msg;
  }

  function ensureNestAnchorFile() {
    if (!fs || !processedDir || !window.AdabEditsAudioDecoder) return '';
    var anchorPath = path.join(processedDir, '_adabedits_nest_drop_anchor.wav');
    try {
      if (!fs.existsSync(anchorPath)) {
        var bytes = window.AdabEditsAudioDecoder.createSilentWavBytes(0.05, 44100);
        fs.writeFileSync(anchorPath, bytes);
      }
      return anchorPath;
    } catch (e) {
      return '';
    }
  }

  function formatTrackBadge(clip) {
    if (clip.hasVideo && clip.hasAudio) {
      var vNum = (Number(clip.relVideoTrack) || 0) + 1;
      var aNum = (Number(clip.relAudioTrack) || 0) + 1;
      return 'V' + vNum + '+A' + aNum;
    }
    if (clip.hasVideo) return 'V' + ((Number(clip.relVideoTrack) || 0) + 1);
    return 'A' + ((Number(clip.relAudioTrack) || 0) + 1);
  }

  function unpackSequenceAtPlayhead(seq) {
    if (!seq) return;
    var payload = JSON.stringify(seq);
    cs.evalScript('AdabEditsHost.unpackSequence(' + JSON.stringify(payload) + ', null)', function (raw) {
      if (raw === 'NO_CEP') {
        var msg = 'Open inside Adobe Premiere Pro to unpack "' + seq.name + '" onto the active timeline.';
        showSeqFeedback(msg, true);
        status(msg);
        return;
      }
      try {
        var res = JSON.parse(raw);
        if (res && res.ok) {
          showSeqFeedback(res.message || ('Unpacked ' + seq.name), false);
          status(res.message || ('Unpacked ' + seq.name));
        } else {
          var errMsg = (res && res.error) || raw || 'Failed to unpack sequence.';
          showSeqFeedback(errMsg, true);
          status(errMsg);
        }
      } catch (e) {
        showSeqFeedback(raw || 'Unpack command sent.', false);
        status(raw || 'Unpack command sent.');
      }
    });
  }

  function renderSequences() {
    var listEl = $('sequencesList');
    if (!listEl) return;
    var q = $('search') ? $('search').value.trim().toLowerCase() : '';
    var filtered = sequences.filter(function (s) {
      if (!q) return true;
      if (s.name.toLowerCase().indexOf(q) >= 0) return true;
      return s.clips.some(function (c) {
        return String(c.fileName || c.name || '').toLowerCase().indexOf(q) >= 0;
      });
    });

    if (!filtered.length) {
      listEl.innerHTML =
        '<div class="empty">' +
          '<div class="emptyicon">' + svgIcon('layers', 17) + '</div>' +
          '<strong>No saved sequence nests yet</strong>' +
          '<span>Select clips in Premiere and click Copy selected clips to save a reusable nest that unpacks when dropped into the timeline.</span>' +
        '</div>';
      return;
    }

    listEl.innerHTML = '';
    filtered.forEach(function (seq) {
      var card = document.createElement('div');
      card.className = 'seqCard';

      var top = document.createElement('div');
      top.className = 'seqCardTop';
      top.draggable = renamingSeqId !== seq.id;
      top.title = 'Drag onto Premiere timeline to unpack nest';

      top.addEventListener('dragstart', function (ev) {
        if (renamingSeqId === seq.id || !ev.dataTransfer) {
          ev.preventDefault();
          return;
        }
        internalDragActive = true;
        activeDraggingSequence = seq;
        ev.dataTransfer.effectAllowed = 'copy';
        var anchorPath = ensureNestAnchorFile();
        if (anchorPath) {
          ev.dataTransfer.setData('com.adobe.cep.dnd.file.0', anchorPath);
          ev.dataTransfer.setData('text/plain', anchorPath);
        } else {
          ev.dataTransfer.setData('text/plain', seq.name);
        }
        status('Dragging nest "' + seq.name + '" — drop onto Premiere timeline to unpack');
      });

      var th = document.createElement('div');
      th.className = 'thumb';
      th.innerHTML =
        '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<rect x="3" y="5" width="11" height="4" rx="1.5"/>' +
          '<rect x="8" y="10.5" width="13" height="4" rx="1.5"/>' +
          '<rect x="4" y="16" width="9" height="4" rx="1.5"/>' +
        '</svg>';

      var meta = document.createElement('div');
      meta.className = 'meta';

      if (renamingSeqId === seq.id) {
        var renameRow = document.createElement('div');
        renameRow.className = 'seqRenameRow';
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'seqRenameInput';
        inp.value = seq.name;
        inp.setAttribute('aria-label', 'Sequence name');

        var saveNameBtn = document.createElement('button');
        saveNameBtn.type = 'button';
        saveNameBtn.className = 'smallbtn';
        saveNameBtn.title = 'Save name';
        saveNameBtn.setAttribute('aria-label', 'Save name');
        saveNameBtn.innerHTML = svgIcon('check', 12);

        var cancelNameBtn = document.createElement('button');
        cancelNameBtn.type = 'button';
        cancelNameBtn.className = 'smallbtn';
        cancelNameBtn.title = 'Cancel rename';
        cancelNameBtn.setAttribute('aria-label', 'Cancel rename');
        cancelNameBtn.innerHTML = svgIcon('close', 12);

        var commitRename = function () {
          var next = inp.value.trim();
          if (next) {
            seq.name = next;
            saveSequences();
            status('Renamed sequence to "' + next + '"');
          }
          renamingSeqId = null;
          renderSequences();
        };

        saveNameBtn.onclick = function (e) { e.stopPropagation(); commitRename(); };
        cancelNameBtn.onclick = function (e) { e.stopPropagation(); renamingSeqId = null; renderSequences(); };
        inp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
          if (e.key === 'Escape') { e.preventDefault(); renamingSeqId = null; renderSequences(); }
        });
        inp.addEventListener('click', function (e) { e.stopPropagation(); });

        renameRow.appendChild(inp);
        renameRow.appendChild(saveNameBtn);
        renameRow.appendChild(cancelNameBtn);
        meta.appendChild(renameRow);
        setTimeout(function () { inp.focus(); inp.select(); }, 0);
      } else {
        var nm = document.createElement('div');
        nm.className = 'name';
        nm.textContent = seq.name;
        nm.title = 'Double-click to rename';
        nm.addEventListener('dblclick', function (e) {
          e.stopPropagation();
          renamingSeqId = seq.id;
          renderSequences();
        });

        var dt = document.createElement('div');
        dt.className = 'detail';
        var namesPreview = seq.clips.slice(0, 3).map(function (c) { return c.fileName || c.name; }).join(', ');
        if (seq.clips.length > 3) namesPreview += ' +' + (seq.clips.length - 3);
        dt.textContent = seq.clips.length + ' clip' + (seq.clips.length === 1 ? '' : 's') +
          ' · ' + (Number(seq.totalDurationSec) || 0).toFixed(2) + 's' +
          (namesPreview ? (' · ' + namesPreview) : '');

        meta.appendChild(nm);
        meta.appendChild(dt);
      }

      var actions = document.createElement('div');
      actions.className = 'assetActions';

      var reviewBtn = document.createElement('button');
      reviewBtn.className = 'smallbtn' + (expandedSeqIds[seq.id] ? ' active' : '');
      reviewBtn.type = 'button';
      reviewBtn.title = expandedSeqIds[seq.id] ? 'Hide nest contents' : 'Review nest contents';
      reviewBtn.innerHTML =
        '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">' +
          '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>' +
        '</svg>';
      reviewBtn.onclick = function (e) {
        e.stopPropagation();
        expandedSeqIds[seq.id] = !expandedSeqIds[seq.id];
        renderSequences();
      };

      var renameBtn = document.createElement('button');
      renameBtn.className = 'smallbtn';
      renameBtn.type = 'button';
      renameBtn.title = 'Rename nest';
      renameBtn.setAttribute('aria-label', 'Rename nest');
      renameBtn.innerHTML = svgIcon('edit', 12);
      renameBtn.onclick = function (e) {
        e.stopPropagation();
        renamingSeqId = (renamingSeqId === seq.id) ? null : seq.id;
        renderSequences();
      };

      var unpackBtn = document.createElement('button');
      unpackBtn.className = 'smallbtn';
      unpackBtn.type = 'button';
      unpackBtn.title = 'Unpack at playhead';
      unpackBtn.setAttribute('aria-label', 'Unpack at playhead');
      unpackBtn.innerHTML = svgIcon('play', 11);
      unpackBtn.onclick = function (e) {
        e.stopPropagation();
        unpackSequenceAtPlayhead(seq);
      };

      var delBtn = document.createElement('button');
      delBtn.className = 'smallbtn';
      delBtn.type = 'button';
      delBtn.title = 'Delete nest';
      delBtn.setAttribute('aria-label', 'Delete nest');
      delBtn.innerHTML = svgIcon('close', 12);
      delBtn.onclick = function (e) {
        e.stopPropagation();
        sequences = sequences.filter(function (x) { return x.id !== seq.id; });
        delete expandedSeqIds[seq.id];
        if (renamingSeqId === seq.id) renamingSeqId = null;
        saveSequences();
        renderSequences();
        status('Removed sequence nest "' + seq.name + '"');
      };

      actions.appendChild(reviewBtn);
      actions.appendChild(renameBtn);
      actions.appendChild(unpackBtn);
      actions.appendChild(delBtn);

      top.appendChild(th);
      top.appendChild(meta);
      top.appendChild(actions);
      card.appendChild(top);

      if (expandedSeqIds[seq.id]) {
        var drawer = document.createElement('div');
        drawer.className = 'seqReviewDrawer';

        var revHead = document.createElement('div');
        revHead.className = 'seqReviewHeader';
        revHead.innerHTML = '<span>Timeline Order (' + seq.clips.length + ')</span><span>' + (Number(seq.totalDurationSec) || 0).toFixed(2) + 's span</span>';
        drawer.appendChild(revHead);

        var totalSpan = Math.max(0.05, Number(seq.totalDurationSec) || 1);
        var miniBar = document.createElement('div');
        miniBar.className = 'seqMiniTimeline';
        seq.clips.forEach(function (c) {
          var leftPct = Math.max(0, Math.min(96, ((Number(c.offsetSec) || 0) / totalSpan) * 100));
          var widthPct = Math.max(4, Math.min(100 - leftPct, ((Number(c.durationSec) || 0.2) / totalSpan) * 100));
          var blk = document.createElement('div');
          blk.className = 'seqMiniBlock' + (c.hasVideo ? ' is-video' : '');
          blk.style.left = leftPct.toFixed(1) + '%';
          blk.style.width = widthPct.toFixed(1) + '%';
          blk.title = (c.fileName || c.name) + ' @ ' + (Number(c.offsetSec) || 0).toFixed(2) + 's';
          miniBar.appendChild(blk);
        });
        drawer.appendChild(miniBar);

        seq.clips.forEach(function (c, idx) {
          var crow = document.createElement('div');
          crow.className = 'seqClipRow';

          var ord = document.createElement('span');
          ord.className = 'seqClipOrder';
          ord.textContent = (idx + 1) + '.';

          var cName = document.createElement('span');
          cName.className = 'seqClipName';
          cName.textContent = c.fileName || c.name || 'Clip';
          cName.title = c.mediaPath || c.fileName || c.name;

          var cTrack = document.createElement('span');
          cTrack.className = 'seqClipTrack';
          cTrack.textContent = formatTrackBadge(c);

          var cMeta = document.createElement('span');
          cMeta.className = 'seqClipMeta';
          cMeta.textContent = '@' + (Number(c.offsetSec) || 0).toFixed(2) + 's · ' + (Number(c.durationSec) || 0).toFixed(2) + 's';

          crow.appendChild(ord);
          crow.appendChild(cName);
          crow.appendChild(cTrack);
          crow.appendChild(cMeta);
          drawer.appendChild(crow);
        });

        card.appendChild(drawer);
      }

      listEl.appendChild(card);
    });
  }

  function captureSelectedSequence() {
    showSeqFeedback('', false);
    status('Reading selected clips from Premiere timeline…');
    cs.evalScript('AdabEditsHost.getSelectedClips()', function (raw) {
      if (raw === 'NO_CEP') {
        var msg = 'Premiere Pro CEP is not connected here. Use "Build from library…" or open inside Premiere Pro to copy selected timeline clips.';
        showSeqFeedback(msg, true);
        status(msg);
        return;
      }
      var res = null;
      try { res = JSON.parse(raw); } catch (ignore) {}
      if (!res || !res.ok) {
        var errMsg = (res && res.error) || raw || 'Could not capture selected clips.';
        showSeqFeedback(errMsg, true);
        status(errMsg);
        return;
      }
      var nextNum = sequences.length + 1;
      var newSeq = normalizeSequence({
        id: 'seq_' + Date.now() + Math.random().toString(16).slice(2, 7),
        name: 'Sequence ' + nextNum,
        created: Date.now(),
        totalDurationSec: res.totalDurationSec,
        clips: res.clips
      });
      sequences.unshift(newSeq);
      expandedSeqIds[newSeq.id] = true;
      saveSequences();
      renderSequences();
      var okMsg = 'Saved "' + newSeq.name + '" (' + newSeq.clips.length + ' clip' + (newSeq.clips.length === 1 ? '' : 's') + '). Drag onto timeline or click ▶ to unpack.';
      showSeqFeedback(okMsg, false);
      status(okMsg);
    });
  }

  function openSeqBuilderModal() {
    var modal = $('seqBuilderModal');
    var list = $('seqBuilderList');
    var nameInp = $('seqBuilderName');
    if (!modal || !list) return;
    if (nameInp) nameInp.value = 'Sequence ' + (sequences.length + 1);
    list.innerHTML = '';
    if (!assets.length) {
      list.innerHTML = '<div class="stemMeta" style="padding:10px 4px">Add SFX or Video files to your library first to compose a nest.</div>';
    } else {
      assets.forEach(function (a) {
        var row = document.createElement('label');
        row.className = 'seqBuilderCheckRow';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'stemCheck';
        cb.value = a.id;
        cb.checked = false;
        var span = document.createElement('span');
        span.className = 'seqClipName';
        span.textContent = a.name + '.' + a.ext;
        var badge = document.createElement('span');
        badge.className = 'seqClipTrack';
        badge.textContent = a.kind === 'video' ? 'V1+A1' : 'A1';
        row.appendChild(cb);
        row.appendChild(span);
        row.appendChild(badge);
        list.appendChild(row);
      });
    }
    openSheet(modal);
  }

  function closeSeqBuilderModal() {
    var modal = $('seqBuilderModal');
    if (modal) closeSheet(modal);
  }

  function saveBuiltSequenceFromModal() {
    var list = $('seqBuilderList');
    var nameInp = $('seqBuilderName');
    if (!list) return;
    var checkedIds = [];
    Array.prototype.forEach.call(list.querySelectorAll('input[type="checkbox"]:checked'), function (cb) {
      checkedIds.push(cb.value);
    });
    if (!checkedIds.length) {
      status('Select at least one asset to build a sequence nest.');
      return;
    }
    var offset = 0;
    var clips = [];
    checkedIds.forEach(function (id) {
      var a = assets.find(function (x) { return x.id === id; });
      if (!a) return;
      var estDur = (a.processed && a.processed.duration) ? Number(a.processed.duration) : 1.5;
      clips.push({
        fileName: a.name + '.' + a.ext,
        name: a.name,
        mediaPath: effectivePath(a),
        nodeId: '',
        treePath: '',
        offsetSec: offset,
        durationSec: estDur,
        inPointSec: 0,
        outPointSec: estDur,
        hasVideo: a.kind === 'video',
        hasAudio: true,
        relVideoTrack: a.kind === 'video' ? 0 : null,
        relAudioTrack: 0
      });
      offset += estDur;
    });
    var seqName = (nameInp && nameInp.value.trim()) ? nameInp.value.trim() : ('Sequence ' + (sequences.length + 1));
    var newSeq = normalizeSequence({
      id: 'seq_' + Date.now() + Math.random().toString(16).slice(2, 7),
      name: seqName,
      created: Date.now(),
      totalDurationSec: offset,
      clips: clips
    });
    sequences.unshift(newSeq);
    expandedSeqIds[newSeq.id] = true;
    saveSequences();
    closeSeqBuilderModal();
    renderSequences();
    var okMsg = 'Created "' + newSeq.name + '" (' + clips.length + ' clips in timeline order).';
    showSeqFeedback(okMsg, false);
    status(okMsg);
  }

  // ==================== ADD FROM TIMELINE ====================

  function showTimelineImportFeedback(msg, isErr) {
    var box = $('timelineImportFeedback');
    if (!box) return;
    if (!msg) {
      box.className = 'feedbackBanner hidden';
      box.textContent = '';
      return;
    }
    box.className = 'feedbackBanner ' + (isErr ? 'is-err' : 'is-ok');
    box.textContent = msg;
  }

  function updateTimelineModalControls() {
    var total = timelineDetectedClips.length;
    var validItems = timelineDetectedClips.filter(function (c) { return c.valid; });
    var checkedValid = validItems.filter(function (c) { return c.checked; });
    var sfxChecked = checkedValid.filter(function (c) { return c.destinationTab === 'sfx'; }).length;
    var vidChecked = checkedValid.filter(function (c) { return c.destinationTab === 'video'; }).length;

    var sumEl = $('timelineModalSummary');
    if (sumEl) {
      if (!total) {
        sumEl.textContent = timelineSeqName ? ('0 clips selected in "' + timelineSeqName + '"') : 'Timeline selection';
      } else {
        var parts = [];
        if (sfxChecked > 0) parts.push(sfxChecked + ' SFX');
        if (vidChecked > 0) parts.push(vidChecked + ' Video');
        sumEl.textContent = checkedValid.length + ' of ' + validItems.length + ' valid selected' +
          (parts.length ? (' (' + parts.join(' · ') + ')') : '');
      }
    }

    var addBtn = $('timelineModalAddBtn');
    if (addBtn) {
      addBtn.disabled = timelineImporting || checkedValid.length === 0;
      addBtn.textContent = timelineImporting
        ? 'Importing…'
        : ('Add Selected' + (checkedValid.length > 0 ? (' (' + checkedValid.length + ')') : ''));
    }

    var selAll = $('timelineSelectAllBtn');
    var deselAll = $('timelineDeselectAllBtn');
    var cancelBtn = $('timelineModalCancelBtn');
    var closeBtn = $('timelineModalCloseBtn');
    if (selAll) selAll.disabled = timelineImporting || validItems.length === 0;
    if (deselAll) deselAll.disabled = timelineImporting || validItems.length === 0;
    if (cancelBtn) cancelBtn.disabled = timelineImporting;
    if (closeBtn) closeBtn.disabled = timelineImporting;
  }

  function renderTimelineClipList() {
    var listEl = $('timelineClipList');
    if (!listEl) return;
    listEl.innerHTML = '';

    if (!timelineDetectedClips.length) {
      updateTimelineModalControls();
      return;
    }

    timelineDetectedClips.forEach(function (entry) {
      var row = document.createElement('label');
      row.className = 'timelineClipRow' + (entry.checked && entry.valid ? ' is-checked' : '') + (!entry.valid ? ' is-disabled' : '');
      row.setAttribute('data-tl-id', entry.id);

      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'stemCheck';
      cb.checked = !!(entry.valid && entry.checked);
      cb.disabled = timelineImporting || !entry.valid;
      cb.addEventListener('change', function () {
        entry.checked = !!this.checked;
        row.classList.toggle('is-checked', !!(entry.valid && entry.checked));
        updateTimelineModalControls();
      });

      var body = document.createElement('div');
      body.className = 'timelineClipBody';

      var head = document.createElement('div');
      head.className = 'timelineClipHead';

      var title = document.createElement('div');
      title.className = 'verifyRowTitle';
      title.textContent = entry.name || entry.fileName || 'Clip';
      title.title = entry.mediaPath || entry.sequenceName || entry.name || '';

      var tags = document.createElement('div');
      tags.className = 'timelineClipTags';

      var typeTag = document.createElement('span');
      var typeClass = 'is-ao';
      if (!entry.valid) typeClass = 'is-err';
      else if (entry.classification === 'video_with_audio') typeClass = 'is-va';
      else if (entry.classification === 'video_only') typeClass = 'is-vo';
      typeTag.className = 'timelineTypeTag ' + typeClass;
      typeTag.textContent = entry.typeLabel || '';
      tags.appendChild(typeTag);

      if (entry.valid) {
        var destTag = document.createElement('span');
        destTag.className = 'timelineDestTag';
        destTag.textContent = '→ ' + (entry.destinationLabel || (entry.destinationTab === 'sfx' ? 'SFX' : 'Video'));
        tags.appendChild(destTag);
      }

      head.appendChild(title);
      head.appendChild(tags);
      body.appendChild(head);

      var detailParts = [];
      if (entry.isSequence) {
        detailParts.push('Sequence: ' + (entry.sequenceName || entry.name));
      } else if (entry.fileName) {
        detailParts.push('Source: ' + entry.fileName);
      }
      if (entry.valid) {
        if (entry.classification === 'video_with_audio') {
          if (entry.linkedAudio && entry.linkedAudioName && entry.linkedAudioName !== entry.fileName) {
            detailParts.push('Linked audio: ' + entry.linkedAudioName);
          } else {
            detailParts.push('Includes linked audio');
          }
        } else if (entry.classification === 'video_only') {
          detailParts.push('No linked audio');
        } else {
          detailParts.push('Standalone audio');
        }
      }
      if (isFinite(Number(entry.durationSec)) && Number(entry.durationSec) > 0) {
        var rangeText = Number(entry.durationSec).toFixed(2) + 's';
        if (entry.plan && entry.plan.trimmed) {
          rangeText += ' (In ' + entry.plan.clipIn.toFixed(2) + 's – Out ' + entry.plan.clipOut.toFixed(2) + 's)';
        }
        detailParts.push(rangeText);
      }

      if (detailParts.length) {
        var detail = document.createElement('div');
        detail.className = 'timelineClipDetail';
        detail.textContent = detailParts.join(' · ');
        body.appendChild(detail);
      }

      if (entry.errorReason) {
        var reasonEl = document.createElement('div');
        reasonEl.className = 'timelineClipReason';
        reasonEl.textContent = entry.errorReason;
        body.appendChild(reasonEl);
      } else if (entry.alreadyInLibrary) {
        var dupEl = document.createElement('div');
        dupEl.className = 'timelineClipExisting';
        dupEl.textContent = 'Already in ' + entry.destinationLabel + ' library (duplicate skipped automatically)';
        body.appendChild(dupEl);
      }

      row.appendChild(cb);
      row.appendChild(body);
      listEl.appendChild(row);
    });

    updateTimelineModalControls();
  }

  function closeTimelineImportModal() {
    if (timelineImporting) return;
    var modal = $('timelineImportModal');
    if (modal) closeSheet(modal);
    showTimelineImportFeedback('', false);
    if ($('timelineImportProgressWrap')) $('timelineImportProgressWrap').classList.add('hidden');
  }

  function openTimelineImportModal() {
    var modal = $('timelineImportModal');
    var listEl = $('timelineClipList');
    if (!modal || !listEl || timelineImporting) return;

    timelineDetectedClips = [];
    timelineSeqName = '';
    showTimelineImportFeedback('', false);
    if ($('timelineImportProgressWrap')) $('timelineImportProgressWrap').classList.add('hidden');
    listEl.innerHTML = '<div class="historyEmpty">Reading selected clips from the active Premiere Pro timeline…</div>';
    updateTimelineModalControls();
    openSheet(modal);
    status('Reading selected clips from Premiere timeline…');

    if (!window.AdabEditsTimelineImport) {
      listEl.innerHTML = '<div class="historyEmpty">Timeline import module failed to load.</div>';
      showTimelineImportFeedback('Timeline import module is unavailable.', true);
      return;
    }

    window.AdabEditsTimelineImport.inspectTimelineSelection({
      cs: cs,
      assets: assets,
      caps: convCaps,
      customDemucsPath: settings.customDemucsPath,
      libraryDir: libraryDir
    }).then(function (res) {
      if (!res || !res.ok) {
        var errMsg = (res && res.error) || 'Could not inspect timeline selection.';
        timelineDetectedClips = [];
        listEl.innerHTML = '<div class="historyEmpty">' + errMsg.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</div>';
        showTimelineImportFeedback(errMsg, true);
        updateTimelineModalControls();
        status(errMsg);
        return;
      }

      timelineSeqName = res.sequenceName || 'Sequence';
      timelineDetectedClips = res.clips || [];
      renderTimelineClipList();

      var invalidCount = timelineDetectedClips.filter(function (c) { return !c.valid; }).length;
      if (invalidCount > 0) {
        showTimelineImportFeedback(
          invalidCount + ' selected item' + (invalidCount === 1 ? ' cannot' : 's cannot') + ' be imported (offline or unsupported media).',
          true
        );
      }
      status('Detected ' + timelineDetectedClips.length + ' timeline item' + (timelineDetectedClips.length === 1 ? '' : 's') + ' in "' + timelineSeqName + '"');
    }).catch(function (err) {
      var msg = err && err.message ? err.message : 'Failed to read Premiere timeline.';
      timelineDetectedClips = [];
      listEl.innerHTML = '<div class="historyEmpty">Could not inspect timeline clips.</div>';
      showTimelineImportFeedback(msg, true);
      updateTimelineModalControls();
      status(msg);
    });
  }

  function confirmTimelineImport() {
    if (timelineImporting || !window.AdabEditsTimelineImport) return;
    var checkedValid = timelineDetectedClips.filter(function (c) { return c.valid && c.checked; });
    if (!checkedValid.length) return;

    timelineImporting = true;
    showTimelineImportFeedback('', false);
    var progWrap = $('timelineImportProgressWrap');
    var progBar = $('timelineImportProgressBar');
    var progText = $('timelineImportProgressText');
    if (progWrap) progWrap.classList.remove('hidden');
    if (progBar) progBar.style.width = '5%';
    if (progText) progText.textContent = 'Preparing timeline media…';
    renderTimelineClipList();

    window.AdabEditsTimelineImport.importTimelineClips({
      items: timelineDetectedClips,
      cs: cs,
      assets: assets,
      caps: convCaps,
      customDemucsPath: settings.customDemucsPath,
      libraryDir: libraryDir,
      onProgress: function (pct, text) {
        if (progBar) progBar.style.width = Math.max(2, Math.min(100, pct || 0)) + '%';
        if (progText) progText.textContent = text || 'Importing…';
      }
    }).then(function (summary) {
      timelineImporting = false;
      var imported = (summary && summary.imported) || [];
      var sfxCount = 0;
      var vidCount = 0;
      imported.forEach(function (asset) {
        assets.push(asset);
        if (asset.kind === 'sfx') sfxCount++;
        else if (asset.kind === 'video') vidCount++;
      });

      if (imported.length > 0) {
        save();
        if (sfxCount > 0 && vidCount === 0 && kind !== 'sfx') {
          switchTab('sfx');
        } else if (vidCount > 0 && sfxCount === 0 && kind !== 'video') {
          switchTab('video');
        } else if (kind !== 'sfx' && kind !== 'video') {
          switchTab(sfxCount >= vidCount ? 'sfx' : 'video');
        }
        render();
      } else {
        renderTimelineClipList();
      }

      var msgParts = [];
      if (sfxCount > 0) msgParts.push(sfxCount + ' to SFX');
      if (vidCount > 0) msgParts.push(vidCount + ' to Video');
      var baseMsg = msgParts.length ? ('Added ' + msgParts.join(' and ')) : 'No new clips added';
      if (summary && summary.skippedDuplicates > 0) {
        baseMsg += ' (' + summary.skippedDuplicates + ' duplicate' + (summary.skippedDuplicates === 1 ? '' : 's') + ' skipped)';
      }

      var errs = (summary && summary.errors) || [];
      if (errs.length > 0) {
        var errDetails = errs.map(function (e) { return e.name + ': ' + e.error; }).join(' | ');
        showTimelineImportFeedback(baseMsg + '. Errors: ' + errDetails, true);
        updateTimelineModalControls();
        status(baseMsg + ' with ' + errs.length + ' error(s)');
      } else {
        closeTimelineImportModal();
        status(baseMsg);
      }
    }).catch(function (err) {
      timelineImporting = false;
      var msg = err && err.message ? err.message : 'Timeline import failed.';
      showTimelineImportFeedback(msg, true);
      renderTimelineClipList();
      status(msg);
    });
  }

  function render() {
    var list = $('assetList');
    var stemView = $('stemView');
    var convView = $('converterView');
    var seqView = $('sequencesView');
    var histView = $('historyView');
    var settingsView = $('settingsView');
    var toolbar = $('libraryToolbar');
    var searchRow = $('searchRow');
    var mainTabs = $('mainTabs');
    var settingsBtn = $('settingsBtn');
    var historyBtn = $('historyBtn');
    var audioToolsBtn = $('audioToolsBtn');
    var stemMenuBtn = $('menuStemSeparatorBtn');
    var convMenuBtn = $('menuFormatConverterBtn');

    populateStemLibrarySelect();
    applyTabDisplayMode();

    if (settingsBtn) settingsBtn.classList.toggle('active', settingsOpen);
    if (historyBtn) historyBtn.classList.toggle('active', historyOpen);
    if (audioToolsBtn) audioToolsBtn.classList.toggle('active', !settingsOpen && !historyOpen && (kind === 'stems' || kind === 'converter'));
    if (stemMenuBtn) stemMenuBtn.classList.toggle('is-active', !settingsOpen && !historyOpen && kind === 'stems');
    if (convMenuBtn) convMenuBtn.classList.toggle('is-active', !settingsOpen && !historyOpen && kind === 'converter');

    if (settingsOpen) {
      if (searchRow) searchRow.classList.add('hidden');
      if (mainTabs) mainTabs.classList.add('hidden');
      toolbar.classList.add('hidden');
      list.classList.add('hidden');
      stemView.classList.add('hidden');
      if (convView) convView.classList.add('hidden');
      if (seqView) seqView.classList.add('hidden');
      if (histView) histView.classList.add('hidden');
      if (settingsView) settingsView.classList.remove('hidden');
      renderSettingsView();
      return;
    }

    if (historyOpen) {
      if (searchRow) searchRow.classList.add('hidden');
      if (mainTabs) mainTabs.classList.add('hidden');
      toolbar.classList.add('hidden');
      list.classList.add('hidden');
      stemView.classList.add('hidden');
      if (convView) convView.classList.add('hidden');
      if (seqView) seqView.classList.add('hidden');
      if (settingsView) settingsView.classList.add('hidden');
      if (histView) histView.classList.remove('hidden');
      renderHistoryView();
      return;
    }

    if (searchRow) searchRow.classList.remove('hidden');
    if (mainTabs) mainTabs.classList.remove('hidden');
    if (settingsView) settingsView.classList.add('hidden');
    if (histView) histView.classList.add('hidden');

    if (kind === 'stems') {
      list.classList.add('hidden');
      toolbar.classList.add('hidden');
      if (convView) convView.classList.add('hidden');
      if (seqView) seqView.classList.add('hidden');
      stemView.classList.remove('hidden');
      return;
    }

    if (kind === 'converter') {
      list.classList.add('hidden');
      toolbar.classList.add('hidden');
      stemView.classList.add('hidden');
      if (seqView) seqView.classList.add('hidden');
      if (convView) convView.classList.remove('hidden');
      renderConverterView();
      return;
    }

    if (kind === 'sequences') {
      list.classList.add('hidden');
      toolbar.classList.add('hidden');
      stemView.classList.add('hidden');
      if (convView) convView.classList.add('hidden');
      if (seqView) seqView.classList.remove('hidden');
      renderSequences();
      return;
    }

    stemView.classList.add('hidden');
    if (convView) convView.classList.add('hidden');
    if (seqView) seqView.classList.add('hidden');
    toolbar.classList.remove('hidden');
    list.classList.remove('hidden');
    var tlBtn = $('timelineAddBtn');
    if (tlBtn) tlBtn.classList.toggle('hidden', kind !== 'sfx' && kind !== 'video');

    var q = $('search').value.toLowerCase();
    list.innerHTML = '';

    if (kind === 'adjustment') {
      $('count').textContent = 'ADJUSTMENTS';
      var tplText = settings.adjustmentTemplatePath
        ? ('Linked template: ' + settings.adjustmentTemplatePath)
        : 'No .prproj template linked yet (will reuse any Adjustment Layer already in your open project).';
      list.innerHTML =
        '<div class="adjustcard">' +
          '<strong>Adjustment layer insertion</strong>' +
          '<p>Premiere Pro&apos;s ExtendScript API cannot synthesize a brand-new Adjustment Layer from scratch. Create one once via <strong>File &gt; New &gt; Adjustment Layer</strong> in your project, or link a <code>.prproj</code> template containing an Adjustment Layer so AdabEdits can import and drop one at the playhead automatically.</p>' +
          '<div id="adjTemplateInfo" class="stemMeta" style="margin-bottom:10px"></div>' +
          '<div class="stemActions">' +
            '<button class="whiteAction" id="newAdjustment" type="button">Insert adjustment layer at playhead</button>' +
            '<button class="secondaryBtn" id="linkAdjTemplateBtn" type="button">Link .prproj template…</button>' +
          '</div>' +
          '<div id="adjFeedback" class="stemMeta" style="margin-top:9px"></div>' +
        '</div>';
      $('adjTemplateInfo').textContent = tplText;
      var b = $('newAdjustment');
      if (b) {
        b.onclick = function () {
          var arg = JSON.stringify(settings.adjustmentTemplatePath || '');
          cs.evalScript('AdabEditsHost.createAdjustmentLayer(' + arg + ')', function (r) {
            var msg = r || 'Command sent to Premiere';
            if ($('adjFeedback')) $('adjFeedback').textContent = msg;
            status(msg);
          });
        };
      }
      var linkBtn = $('linkAdjTemplateBtn');
      if (linkBtn) {
        linkBtn.onclick = function () {
          pickNativePaths({
            multiple: false,
            folder: false,
            title: 'Select a .prproj containing an Adjustment Layer',
            winFilter: 'Premiere Pro Project (*.prproj)|*.prproj|All Files|*.*',
            cepExts: ['prproj'],
            accept: '.prproj'
          }).then(function (picked) {
            if (picked && picked[0]) {
              settings.adjustmentTemplatePath = picked[0];
              saveSettings();
              render();
              status('Linked adjustment layer template: ' + picked[0]);
            }
          });
        };
      }
      return;
    }

    var allOfKind = assets.filter(function (a) { return a.kind === kind; });
    var items = allOfKind.filter(function (a) {
      return (a.name + ' ' + a.ext).toLowerCase().indexOf(q) >= 0;
    });
    $('count').textContent = items.length + ' ASSET' + (items.length === 1 ? '' : 'S');

    if (!items.length) {
      if (allOfKind.length === 0) {
        var emptyBtn = document.createElement('button');
        emptyBtn.type = 'button';
        emptyBtn.id = 'emptyImportPanel';
        emptyBtn.className = 'empty emptyInteractive';
        emptyBtn.innerHTML =
          '<div class="emptyicon">' + svgIcon('plus', 17) + '</div>' +
          '<strong>No ' + (kind === 'sfx' ? 'sound effects' : 'video clips') + ' yet</strong>' +
          '<span>Click to browse ' + (kind === 'sfx' ? 'audio files' : 'video files') + ' or drop media files anywhere here.</span>';
        emptyBtn.onclick = function () {
          openDialog(false);
        };
        list.appendChild(emptyBtn);
      } else {
        list.innerHTML =
          '<div class="empty">' +
            '<div class="emptyicon">' + svgIcon('plus', 17) + '</div>' +
            '<strong>No matching ' + (kind === 'sfx' ? 'sound effects' : 'video clips') + '</strong>' +
            '<span>Try another search term or clear your search filter.</span>' +
          '</div>';
      }
      return;
    }

    items.forEach(function (a) {
      var row = document.createElement('div');
      row.className = 'asset';
      row.draggable = true;
      row.addEventListener('dragstart', function (e) {
        dragAsset(e, effectivePath(a), a.name);
      });

      var th = document.createElement('div');
      th.className = 'thumb';
      th.innerHTML = kind === 'sfx' ? svgIcon('music', 15) : svgIcon('film', 15);

      var meta = document.createElement('div');
      meta.className = 'meta';
      var nm = document.createElement('div');
      nm.className = 'name';
      nm.textContent = a.name;

      var dt = document.createElement('div');
      dt.className = 'detail';
      var changed = a.kind === 'sfx' && a.processedPath && a.edits &&
        (Number(a.edits.gainDb) !== 0 || Number(a.edits.inPoint) > 0 || a.edits.outPoint !== null || Number(a.edits.reverbStrength) > 0);
      var reverbTag = (a.edits && Number(a.edits.reverbStrength) > 0) ? (' · Reverb ' + Math.round(Number(a.edits.reverbStrength)) + '%') : '';
      dt.textContent = a.ext.toUpperCase() + (a.size ? ' · ' + humanSize(a.size) : '') + (changed ? ' · Edited WAV' : '') + reverbTag;
      meta.appendChild(nm);
      meta.appendChild(dt);

      var actions = document.createElement('div');
      actions.className = 'assetActions';

      if (kind === 'sfx') {
        var ed = document.createElement('button');
        ed.className = 'smallbtn';
        ed.type = 'button';
        ed.title = 'Edit audio';
        ed.setAttribute('aria-label', 'Edit audio');
        ed.innerHTML = svgIcon('edit', 12);
        ed.onclick = function (e) {
          e.stopPropagation();
          openEditor(a);
        };
        actions.appendChild(ed);
      }

      if (kind === 'sfx' || kind === 'video') {
        var pb = document.createElement('button');
        pb.className = 'smallbtn';
        pb.type = 'button';
        pb.title = 'Preview';
        pb.setAttribute('aria-label', 'Preview');
        pb.innerHTML = svgIcon('play', 11);
        pb.onclick = function (e) {
          e.stopPropagation();
          preview(a);
        };
        actions.appendChild(pb);
      }

      var rm = document.createElement('button');
      rm.className = 'smallbtn';
      rm.type = 'button';
      rm.title = 'Remove from library';
      rm.setAttribute('aria-label', 'Remove from library');
      rm.innerHTML = svgIcon('close', 12);
      rm.onclick = function (e) {
        e.stopPropagation();
        assets = assets.filter(function (x) { return x.id !== a.id; });
        save();
        render();
        status('Removed from library (source file kept on disk)');
      };
      actions.appendChild(rm);

      row.appendChild(th);
      row.appendChild(meta);
      row.appendChild(actions);
      list.appendChild(row);
    });
  }

  // ==================== AUDIO EDITOR ====================

  function stopWebPreview() {
    if (!activeWebPreview) return;
    if (activeWebPreview.rafId) {
      cancelAnimationFrame(activeWebPreview.rafId);
    }
    try {
      activeWebPreview.source.onended = null;
      activeWebPreview.source.stop();
      activeWebPreview.source.disconnect();
    } catch (ignore) {}
    try {
      if (activeWebPreview.gainNode) activeWebPreview.gainNode.disconnect();
    } catch (ignore) {}
    activeWebPreview = null;
    updatePreviewButtons();
  }

  function stopOriginalAudioLoop() {
    if (originalAudioRaf) {
      cancelAnimationFrame(originalAudioRaf);
      originalAudioRaf = null;
    }
  }

  function stopAllEditorAudio() {
    stopOriginalAudioLoop();
    stopWebPreview();
    var p = $('editorAudio');
    if (p) {
      try {
        p.pause();
        p.currentTime = 0;
      } catch (ignore) {}
    }
    var readout = $('waveTimeReadout');
    if (readout) readout.textContent = '0.000s';
    updatePreviewButtons();
    if (decodedAudio) drawWaveform();
  }

  function updatePreviewButtons() {
    var origBtn = $('audioEditorPreview');
    var editBtn = $('audioEditorPreviewEdited');
    var stopBtn = $('audioEditorStop');
    var p = $('editorAudio');
    var origPlaying = (p && !p.paused && !p.ended) || (activeWebPreview && activeWebPreview.mode === 'original');
    var editPlaying = activeWebPreview && activeWebPreview.mode === 'edited';

    if (origBtn) {
      origBtn.innerHTML = svgIcon(origPlaying ? 'pause' : 'play', 11) + '<span>' + (origPlaying ? 'Pause original' : 'Preview original') + '</span>';
      origBtn.classList.toggle('is-playing', !!origPlaying);
    }
    if (editBtn) {
      editBtn.innerHTML = svgIcon(editPlaying ? 'pause' : 'play', 11) + '<span>' + (editPlaying ? 'Stop edited' : 'Preview edited') + '</span>';
      editBtn.classList.toggle('is-playing', !!editPlaying);
    }
    if (stopBtn) {
      stopBtn.innerHTML = svgIcon('stop', 10) + '<span>Stop</span>';
    }
  }

  function getCurrentPlayheadSec() {
    var p = $('editorAudio');
    if (p && !p.paused && !p.ended && isFinite(p.currentTime)) {
      return p.currentTime;
    }
    if (activeWebPreview && audioCtx) {
      var elapsed = Math.max(0, audioCtx.currentTime - activeWebPreview.startedAt);
      return Math.min(activeWebPreview.stopAt, activeWebPreview.startOffset + elapsed);
    }
    if (p && isFinite(p.currentTime) && p.currentTime > 0) {
      return p.currentTime;
    }
    return null;
  }

  function syncCanvasResolution(canvas) {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var rect = canvas.getBoundingClientRect();
    var cssW = rect.width > 40 ? rect.width : 440;
    var cssH = rect.height > 40 ? rect.height : 112;
    var targetW = Math.round(cssW * dpr);
    var targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    return dpr;
  }

  function drawWaveform() {
    var c = $('waveCanvas');
    if (!c) return;
    var ctx = c.getContext('2d');
    var dpr = syncCanvasResolution(c);
    var w = c.width;
    var h = c.height;
    ctx.clearRect(0, 0, w, h);

    if (!decodedAudio || !waveformPeaks || !waveformPeaks.min.length) {
      return;
    }

    var bins = waveformPeaks.min.length;
    var midY = h / 2;
    var dur = decodedAudio.duration || 1;
    var inn = editorDraft ? Number(editorDraft.inPoint) || 0 : 0;
    var out = editorDraft && editorDraft.outPoint !== null ? Number(editorDraft.outPoint) : dur;
    var inX = Math.max(0, Math.min(w, (inn / dur) * w));
    var outX = Math.max(inX, Math.min(w, (out / dur) * w));

    // Subtle center horizon line
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = Math.max(1, dpr * 0.6);
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();

    // Soft illuminated active selection glass tint
    if (outX > inX) {
      var activeTint = ctx.createLinearGradient(0, 0, 0, h);
      activeTint.addColorStop(0, 'rgba(186, 230, 253, 0.08)');
      activeTint.addColorStop(0.5, 'rgba(255, 255, 255, 0.03)');
      activeTint.addColorStop(1, 'rgba(186, 230, 253, 0.08)');
      ctx.fillStyle = activeTint;
      ctx.fillRect(inX, 0, outX - inX, h);
    }

    // Crisp rounded-cap Apple Logic / Voice Memos style amplitude bars
    var step = Math.max(3 * dpr, w / 160);
    var barW = Math.max(1.5 * dpr, step * 0.56);
    ctx.lineCap = 'round';
    ctx.lineWidth = barW;

    for (var bx = barW * 0.5; bx < w; bx += step) {
      var binIdx = Math.min(bins - 1, Math.floor((bx / w) * bins));
      var lo = waveformPeaks.min[binIdx];
      var hi = waveformPeaks.max[binIdx];
      var amp = Math.max(Math.abs(lo), Math.abs(hi));
      var halfBar = Math.max(1.2 * dpr, amp * (midY * 0.86));
      var y1 = midY - halfBar;
      var y2 = midY + halfBar;

      var inside = bx >= inX && bx <= outX;
      ctx.strokeStyle = inside ? 'rgba(244, 248, 255, 0.92)' : 'rgba(190, 206, 230, 0.24)';
      ctx.beginPath();
      ctx.moveTo(bx, y1);
      ctx.lineTo(bx, y2);
      ctx.stroke();
    }

    // Luminous ice-cyan reverb tail decay envelope extending from outX
    var revStr = editorDraft ? (Number(editorDraft.reverbStrength) || 0) : 0;
    if (revStr > 0 && window.AdabEditsAudioDecoder && typeof window.AdabEditsAudioDecoder.computeReverbTailSeconds === 'function') {
      var tailSec = window.AdabEditsAudioDecoder.computeReverbTailSeconds(revStr);
      var tailPx = Math.max(20 * dpr, Math.min(w - outX, (tailSec / dur) * w));
      if (tailPx > 3) {
        var grad = ctx.createLinearGradient(outX, 0, outX + tailPx, 0);
        grad.addColorStop(0, 'rgba(125, 211, 252, 0.34)');
        grad.addColorStop(0.6, 'rgba(125, 211, 252, 0.12)');
        grad.addColorStop(1, 'rgba(125, 211, 252, 0.0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(outX, h * 0.16);
        ctx.quadraticCurveTo(outX + tailPx * 0.38, h * 0.45, outX + tailPx, midY);
        ctx.quadraticCurveTo(outX + tailPx * 0.38, h * 0.55, outX, h * 0.84);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
        ctx.lineWidth = Math.max(1, dpr * 0.75);
        ctx.beginPath();
        ctx.moveTo(outX, h * 0.16);
        ctx.quadraticCurveTo(outX + tailPx * 0.38, h * 0.45, outX + tailPx, midY);
        ctx.moveTo(outX, h * 0.84);
        ctx.quadraticCurveTo(outX + tailPx * 0.38, h * 0.55, outX + tailPx, midY);
        ctx.stroke();
      }
    }

    // Crisp Liquid Glass In/Out trim markers & rounded handle caps
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
    ctx.lineCap = 'butt';
    ctx.lineWidth = Math.max(1.5 * dpr, 1.5);
    ctx.beginPath();
    ctx.moveTo(inX, 0);
    ctx.lineTo(inX, h);
    ctx.moveTo(outX, 0);
    ctx.lineTo(outX, h);
    ctx.stroke();

    var tabW = Math.max(9 * dpr, 10);
    var tabH = Math.max(6 * dpr, 7);
    var drawHandleCap = function (cx) {
      var rx = Math.min(w - tabW, Math.max(0, cx - tabW / 2));
      if (typeof ctx.roundRect === 'function') {
        ctx.beginPath();
        ctx.roundRect(rx, 0, tabW, tabH, [0, 0, 4 * dpr, 4 * dpr]);
        ctx.fill();
      } else {
        ctx.fillRect(rx, 0, tabW, tabH);
      }
    };
    drawHandleCap(inX);
    drawHandleCap(outX);

    // Active playhead cursor with subtle halo
    var playSec = getCurrentPlayheadSec();
    if (playSec !== null && dur > 0) {
      var px = Math.max(0, Math.min(w, (playSec / dur) * w));
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 85, 74, 0.36)';
      ctx.lineWidth = 4 * dpr;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();

      ctx.strokeStyle = '#ff4f45';
      ctx.lineWidth = Math.max(1.5 * dpr, 1.5);
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
      ctx.restore();
    }
  }

  function getEditorDuration() {
    if (decodedAudio && decodedAudio.duration > 0) return decodedAudio.duration;
    var p = $('editorAudio');
    if (p && isFinite(p.duration) && p.duration > 0) return p.duration;
    return 0;
  }

  function updateReverbUi(reverbStrength, cropDur) {
    var valEl = $('reverbValue');
    var infoEl = $('reverbTailInfo');
    var strength = Math.max(0, Math.min(100, Number(reverbStrength) || 0));
    var tailSec = (window.AdabEditsAudioDecoder && typeof window.AdabEditsAudioDecoder.computeReverbTailSeconds === 'function')
      ? window.AdabEditsAudioDecoder.computeReverbTailSeconds(strength)
      : (strength > 0 ? (0.4 + 4.2 * Math.pow(strength / 100, 1.15)) : 0);

    if (valEl) {
      valEl.textContent = strength > 0 ? (Math.round(strength) + '% · +' + tailSec.toFixed(2) + 's') : 'Off';
    }
    if (infoEl) {
      if (strength > 0 && cropDur > 0) {
        infoEl.classList.remove('hidden');
        infoEl.textContent = 'Cropped: ' + cropDur.toFixed(2) + 's + Reverb tail: +' + tailSec.toFixed(2) + 's → Output: ' + (cropDur + tailSec).toFixed(2) + 's';
      } else if (strength > 0) {
        infoEl.classList.remove('hidden');
        infoEl.textContent = 'Reverb tail will auto-extend +' + tailSec.toFixed(2) + 's past your Out point.';
      } else {
        infoEl.classList.add('hidden');
        infoEl.textContent = '';
      }
    }
  }

  function syncDraftFromInputs() {
    if (!editing || !editorDraft) return;
    var dur = getEditorDuration();
    var inn = Math.max(0, Number($('editIn').value) || 0);
    if (dur > 0) inn = Math.min(inn, dur);

    var outRaw = $('editOut').value;
    var out = outRaw === '' ? (dur > 0 ? dur : null) : Math.max(0, Number(outRaw) || 0);
    if (out !== null) {
      if (dur > 0) out = Math.min(out, dur);
      if (out < inn) out = inn;
    }

    var gain = Number($('editGain').value);
    if (!isFinite(gain)) gain = 0;
    gain = Math.max(-60, Math.min(12, gain));

    var revEl = $('editReverb');
    var reverbStrength = revEl ? Number(revEl.value) : 0;
    if (!isFinite(reverbStrength)) reverbStrength = 0;
    reverbStrength = Math.max(0, Math.min(100, reverbStrength));

    editorDraft = { inPoint: inn, outPoint: out, gainDb: gain, reverbStrength: reverbStrength };
    $('gainValue').textContent = gain.toFixed(1) + ' dB';
    syncSliderFill($('editGain'));
    syncSliderFill($('editReverb'));
    var cropDur = (out !== null && out > inn) ? (out - inn) : 0;
    updateReverbUi(reverbStrength, cropDur);
    if (decodedAudio) drawWaveform();
  }

  function loadWaveform(a) {
    var c = $('waveCanvas');
    if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height);
    $('waveStatus').textContent = 'Decoding waveform…';

    if (!window.AdabEditsAudioDecoder) {
      $('waveStatus').textContent = 'Audio decoder module failed to load.';
      return;
    }

    var startDecode = function (bytesOpt) {
      return window.AdabEditsAudioDecoder.decodeAudioFile({
        filePath: a.path,
        ext: a.ext,
        bytes: bytesOpt || null,
        audioContext: getAudioCtx(),
        ffmpegBin: stemBackend && stemBackend.ffmpegBin
      });
    };

    var decodePromise = (browserFileMap[a.id] && browserFileMap[a.id].file)
      ? browserFileMap[a.id].file.arrayBuffer().then(function (ab) { return startDecode(new Uint8Array(ab)); })
      : startDecode(null);

    decodePromise.then(function (decoded) {
      if (editing !== a) return;
      decodedAudio = decoded;
      waveformPeaks = window.AdabEditsAudioDecoder.computeWaveformPeaks(decoded.channels, 1200);
      var max = decoded.duration;
      $('editIn').max = max.toFixed(3);
      $('editOut').max = max.toFixed(3);
      if (editorDraft.outPoint === null || editorDraft.outPoint > max) {
        editorDraft.outPoint = max;
        $('editOut').value = max.toFixed(3);
      }
      syncDraftFromInputs();
      drawWaveform();
      $('waveStatus').textContent =
        decoded.duration.toFixed(2) + 's · ' + decoded.numberOfChannels + 'ch · ' +
        decoded.sampleRate + ' Hz (' + decoded.decoderUsed + ')';
    }).catch(function (err) {
      if (editing !== a) return;
      decodedAudio = null;
      waveformPeaks = null;
      $('waveStatus').textContent = 'Waveform decode failed: ' + err.message + ' (Original preview remains available)';
    });
  }

  function openEditor(a) {
    stopAllEditorAudio();
    editing = a;
    decodedAudio = null;
    waveformPeaks = null;

    var savedEdits = a.edits || { inPoint: 0, outPoint: null, gainDb: 0, reverbStrength: 0 };
    editorDraft = {
      inPoint: Number(savedEdits.inPoint) || 0,
      outPoint: savedEdits.outPoint === null || savedEdits.outPoint === undefined ? null : Number(savedEdits.outPoint),
      gainDb: Number(savedEdits.gainDb) || 0,
      reverbStrength: Math.max(0, Math.min(100, Number(savedEdits.reverbStrength) || 0))
    };

    openSheet($('editor'));
    $('editorTitle').textContent = a.name;
    $('editorSubtitle').textContent = a.path;
    $('editIn').value = editorDraft.inPoint.toFixed(3);
    $('editOut').value = editorDraft.outPoint === null ? '' : editorDraft.outPoint.toFixed(3);
    $('editGain').value = editorDraft.gainDb;
    $('gainValue').textContent = editorDraft.gainDb.toFixed(1) + ' dB';
    if ($('editReverb')) $('editReverb').value = editorDraft.reverbStrength;
    syncSliderFill($('editGain'));
    syncSliderFill($('editReverb'));
    var cropDur = (editorDraft.outPoint !== null && editorDraft.outPoint > editorDraft.inPoint)
      ? (editorDraft.outPoint - editorDraft.inPoint)
      : 0;
    updateReverbUi(editorDraft.reverbStrength, cropDur);
    $('waveTimeReadout').textContent = '0.000s';
    $('revertEdit').classList.toggle('hidden', !a.processedPath);
    showEditorFeedback('', '');

    // Original audio preview is wired completely independently of waveform decoding
    var p = $('editorAudio');
    p.pause();
    p.removeAttribute('data-failed');
    p.src = fileUrl(a.path, a);
    p.load();
    updatePreviewButtons();

    loadWaveform(a);
  }

  function closeEditor() {
    stopAllEditorAudio();
    closeSheet($('editor'));
    showEditorFeedback('', '');
    editing = null;
    editorDraft = null;
    decodedAudio = null;
    waveformPeaks = null;
  }

  function startOriginalLoop() {
    stopOriginalAudioLoop();
    function tick() {
      var p = $('editorAudio');
      if (!editing || !p || p.paused || p.ended) {
        originalAudioRaf = null;
        return;
      }
      $('waveTimeReadout').textContent = (p.currentTime || 0).toFixed(3) + 's';
      if (decodedAudio) drawWaveform();
      originalAudioRaf = requestAnimationFrame(tick);
    }
    originalAudioRaf = requestAnimationFrame(tick);
  }

  function startDecodedWebPlayback(mode) {
    if (!decodedAudio || !window.AdabEditsAudioDecoder) {
      showEditorFeedback('PCM audio is not decoded yet for fallback/edited playback.', 'err');
      return;
    }
    var ctx = getAudioCtx();
    if (!ctx) {
      showEditorFeedback('Web Audio API is unavailable in this CEP panel.', 'err');
      return;
    }
    stopWebPreview();

    var inSec = mode === 'edited' && editorDraft ? Math.max(0, Number(editorDraft.inPoint) || 0) : 0;
    var outSec = mode === 'edited' && editorDraft && editorDraft.outPoint !== null
      ? Math.min(decodedAudio.duration, Number(editorDraft.outPoint))
      : decodedAudio.duration;
    if (outSec <= inSec) {
      showEditorFeedback('Trim out point must be greater than the in point.', 'err');
      return;
    }

    var gainDb = mode === 'edited' && editorDraft ? (Number(editorDraft.gainDb) || 0) : 0;
    var reverbStrength = mode === 'edited' && editorDraft ? (Number(editorDraft.reverbStrength) || 0) : 0;

    var src = ctx.createBufferSource();
    var gainNode = ctx.createGain();
    var dryDur = outSec - inSec;
    var totalDur = dryDur;

    if (mode === 'edited' && reverbStrength > 0 && typeof window.AdabEditsAudioDecoder.renderEditedAudio === 'function') {
      var rendered = window.AdabEditsAudioDecoder.renderEditedAudio(decodedAudio, inSec, outSec, gainDb, reverbStrength);
      src.buffer = window.AdabEditsAudioDecoder.toAudioBuffer(ctx, rendered);
      gainNode.gain.value = 1;
      totalDur = rendered.duration;
    } else {
      src.buffer = window.AdabEditsAudioDecoder.toAudioBuffer(ctx, decodedAudio);
      gainNode.gain.value = Math.pow(10, gainDb / 20);
    }

    src.connect(gainNode);
    gainNode.connect(ctx.destination);

    var previewState = {
      source: src,
      gainNode: gainNode,
      startedAt: ctx.currentTime,
      startOffset: inSec,
      stopAt: outSec,
      dryDuration: dryDur,
      totalDuration: totalDur,
      hasReverb: mode === 'edited' && reverbStrength > 0,
      mode: mode,
      rafId: null
    };
    activeWebPreview = previewState;

    src.onended = function () {
      if (activeWebPreview === previewState) {
        stopWebPreview();
        $('waveTimeReadout').textContent = inSec.toFixed(3) + 's';
        if (decodedAudio) drawWaveform();
      }
    };

    if (previewState.hasReverb) {
      src.start(0);
    } else {
      src.start(0, inSec, dryDur);
    }
    updatePreviewButtons();

    function tickWeb() {
      if (activeWebPreview !== previewState) return;
      var elapsed = Math.max(0, ctx.currentTime - previewState.startedAt);
      if (previewState.hasReverb && elapsed > previewState.dryDuration) {
        var tailElapsed = Math.min(previewState.totalDuration - previewState.dryDuration, elapsed - previewState.dryDuration);
        $('waveTimeReadout').textContent = outSec.toFixed(3) + 's +' + tailElapsed.toFixed(2) + 's tail';
      } else {
        var cur = Math.min(outSec, inSec + elapsed);
        $('waveTimeReadout').textContent = cur.toFixed(3) + 's';
      }
      if (decodedAudio) drawWaveform();
      previewState.rafId = requestAnimationFrame(tickWeb);
    }
    previewState.rafId = requestAnimationFrame(tickWeb);
  }

  function toggleOriginalPreview() {
    if (!editing) return;
    stopWebPreview();

    var p = $('editorAudio');
    if (!p.paused && !p.ended) {
      p.pause();
      stopOriginalAudioLoop();
      updatePreviewButtons();
      return;
    }

    var expectedUrl = fileUrl(editing.path, editing);
    if (!p.src || p.src !== expectedUrl) {
      p.src = expectedUrl;
      p.load();
    }
    if (p.ended) {
      p.currentTime = 0;
    }

    try {
      var playResult = p.play();
      if (playResult && typeof playResult.then === 'function') {
        playResult.then(function () {
          updatePreviewButtons();
          startOriginalLoop();
        }).catch(function (err) {
          if (decodedAudio) {
            startDecodedWebPlayback('original');
          } else {
            showEditorFeedback('Original preview failed: ' + err.message, 'err');
            status('Original preview failed: ' + err.message);
          }
        });
      } else {
        updatePreviewButtons();
        startOriginalLoop();
      }
    } catch (err) {
      if (decodedAudio) {
        startDecodedWebPlayback('original');
      } else {
        showEditorFeedback('Original preview failed: ' + err.message, 'err');
      }
    }
  }

  function toggleEditedPreview() {
    if (!editing) return;
    var p = $('editorAudio');
    if (p && !p.paused) {
      p.pause();
      stopOriginalAudioLoop();
    }
    if (activeWebPreview && activeWebPreview.mode === 'edited') {
      stopWebPreview();
      return;
    }
    syncDraftFromInputs();
    startDecodedWebPlayback('edited');
  }

  function saveRendered() {
    if (!editing || !editorDraft) return;
    var a = editing;
    syncDraftFromInputs();

    if (!decodedAudio || !window.AdabEditsAudioDecoder) {
      var msg = 'Cannot render WAV yet: audio waveform decoding has not completed or failed.';
      showEditorFeedback(msg, 'err');
      status(msg);
      return;
    }

    var inPoint = Math.max(0, Number(editorDraft.inPoint) || 0);
    var outPoint = editorDraft.outPoint === null ? decodedAudio.duration : Number(editorDraft.outPoint);
    var gainDb = Number(editorDraft.gainDb) || 0;
    var reverbStrength = Math.max(0, Math.min(100, Number(editorDraft.reverbStrength) || 0));

    if (!isFinite(outPoint) || outPoint <= inPoint) {
      var trimMsg = 'Out point must be greater than In point.';
      showEditorFeedback(trimMsg, 'err');
      status(trimMsg);
      return;
    }

    try {
      var wavBytes = window.AdabEditsAudioDecoder.encodeWavPcm16(decodedAudio, inPoint, outPoint, gainDb, reverbStrength);
      var tailSec = window.AdabEditsAudioDecoder.computeReverbTailSeconds(reverbStrength);
      var totalOutDur = (outPoint - inPoint) + tailSec;

      if (fs && processedDir) {
        var dest = path.join(processedDir, a.id + '_edited.wav');
        var tmpDest = dest + '.tmp';
        fs.writeFileSync(tmpDest, wavBytes);
        try {
          fs.renameSync(tmpDest, dest);
        } catch (renameErr) {
          fs.writeFileSync(dest, wavBytes);
          try { if (fs.existsSync(tmpDest)) fs.unlinkSync(tmpDest); } catch (ignore) {}
        }
        a.processedPath = dest;
      } else {
        // Browser preview fallback: store rendered WAV blob URL in memory
        var wavBlob = new Blob([wavBytes], { type: 'audio/wav' });
        if (!browserFileMap[a.id]) browserFileMap[a.id] = { file: null, url: null, processedUrl: null };
        if (browserFileMap[a.id].processedUrl) {
          try { URL.revokeObjectURL(browserFileMap[a.id].processedUrl); } catch (ignoreRev) {}
        }
        browserFileMap[a.id].processedUrl = URL.createObjectURL(wavBlob);
        a.processedPath = 'browser-edited';
      }

      a.edits = { inPoint: inPoint, outPoint: outPoint, gainDb: gainDb, reverbStrength: reverbStrength };
      a.processed = {
        format: 'wav-pcm16',
        source: a.path,
        created: Date.now(),
        duration: totalOutDur,
        reverbTailSec: tailSec
      };

      if (!save()) {
        showEditorFeedback('Processed WAV written, but library.json failed to update.', 'err');
        return;
      }

      render();
      $('revertEdit').classList.remove('hidden');
      var revNote = reverbStrength > 0 ? (' incl. +' + tailSec.toFixed(2) + 's reverb tail') : '';
      var okMsg = 'Saved edited WAV (' + totalOutDur.toFixed(2) + 's' + revNote + ' · ' + gainDb.toFixed(1) + ' dB).';
      showEditorFeedback(okMsg, 'ok');
      status('Saved edited audio: ' + a.name);
    } catch (e) {
      var errMsg = 'Could not save edited audio: ' + e.message;
      showEditorFeedback(errMsg, 'err');
      status(errMsg);
    }
  }

  function revertEditedAsset() {
    if (!editing) return;
    var a = editing;
    if (a.processedPath && fs && fs.existsSync(a.processedPath)) {
      try { fs.unlinkSync(a.processedPath); } catch (ignore) {}
    }
    if (browserFileMap[a.id] && browserFileMap[a.id].processedUrl) {
      try { URL.revokeObjectURL(browserFileMap[a.id].processedUrl); } catch (ignoreRev) {}
      browserFileMap[a.id].processedUrl = null;
    }
    a.edits = { inPoint: 0, outPoint: null, gainDb: 0, reverbStrength: 0 };
    a.processedPath = null;
    a.processed = null;

    var max = getEditorDuration();
    editorDraft = { inPoint: 0, outPoint: max > 0 ? max : null, gainDb: 0, reverbStrength: 0 };
    $('editIn').value = '0.000';
    $('editOut').value = max > 0 ? max.toFixed(3) : '';
    $('editGain').value = '0';
    $('gainValue').textContent = '0.0 dB';
    if ($('editReverb')) $('editReverb').value = '0';
    syncSliderFill($('editGain'));
    syncSliderFill($('editReverb'));
    updateReverbUi(0, max);
    $('revertEdit').classList.add('hidden');

    if (decodedAudio) drawWaveform();
    save();
    render();
    showEditorFeedback('Reverted to original source file.', 'ok');
    status('Reverted ' + a.name + ' to original source');
  }

  function wavePoint(ev) {
    if (!decodedAudio || !editing || !editorDraft) return;
    var r = $('waveCanvas').getBoundingClientRect();
    if (!r.width) return;
    var x = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
    var dur = decodedAudio.duration;
    var t = x * dur;
    var curIn = Number($('editIn').value) || 0;
    var curOut = $('editOut').value === '' ? dur : Number($('editOut').value);

    if (waveDrag === 'in') {
      $('editIn').value = Math.min(t, Math.max(0, curOut - 0.01)).toFixed(3);
    } else if (waveDrag === 'out') {
      $('editOut').value = Math.max(t, Math.min(dur, curIn + 0.01)).toFixed(3);
    }
    syncDraftFromInputs();
  }

  // ==================== STEM SEPARATION ====================

  var stemInstalling = false;
  var pendingVerifyContext = null;

  function getDefaultStemEngineDir() {
    if (settings.customDemucsPath) return settings.customDemucsPath;
    if (libraryDir && path) return path.join(libraryDir, 'stem-engine');
    return '';
  }

  function getActiveStemInstallDir() {
    var dirInput = $('stemInstallDirInput');
    return dirInput && dirInput.value.trim() ? dirInput.value.trim() : getDefaultStemEngineDir();
  }

  function refreshStemBackend() {
    if (!window.AdabEditsStemSeparator) return Promise.resolve(null);
    var dirInput = $('stemInstallDirInput');
    if (dirInput && !dirInput.value) {
      dirInput.value = getDefaultStemEngineDir();
    }

    return window.AdabEditsStemSeparator.detectBackend({
      customPath: settings.customDemucsPath,
      libraryDir: libraryDir
    }).then(function (info) {
      stemBackend = info;
      var engEl = $('stemEngineStatus');
      var gpuEl = $('stemGpuStatus');
      var installerBox = $('stemInstallerBox');

      if (engEl) {
        engEl.textContent = info.available
          ? ('Ready · ' + info.source + (info.modelsDir ? ' · Models' : '') + (info.ffmpegBin ? ' · FFmpeg' : ''))
          : (info.reason || 'Engine not installed yet');
      }
      if (gpuEl) {
        gpuEl.textContent = info.gpu && info.gpu.available
          ? ('NVIDIA GPU detected: ' + info.gpu.name + ' (CUDA acceleration available)')
          : 'No NVIDIA CUDA GPU detected via nvidia-smi (will use CPU unless CUDA is available)';
      }
      if (installerBox && !stemInstalling) {
        installerBox.classList.toggle('hidden', !!info.available);
      }
      return info;
    });
  }

  function closeStemVerifyModal() {
    var modal = $('stemVerifyModal');
    if (modal) closeSheet(modal);
    pendingVerifyContext = null;
  }

  function openStemVerifyModal(installDir, modelPack, precomputed) {
    if (!window.AdabEditsStemSeparator) return;
    var targetDir = installDir || getActiveStemInstallDir();
    var pack = modelPack || ($('stemModelPack') ? $('stemModelPack').value : 'standard');
    if (!targetDir) {
      status('Choose an install directory first.');
      return;
    }

    var inspection = precomputed || window.AdabEditsStemSeparator.inspectEngineDirectory(targetDir, pack);
    pendingVerifyContext = { installDir: targetDir, modelPack: pack, inspection: inspection };

    $('stemVerifyDirLabel').textContent = targetDir;
    var listEl = $('stemVerifyList');
    listEl.innerHTML = '';

    var okCount = 0;
    var cachedCount = 0;
    var corruptCount = 0;
    var missingCount = 0;

    var statusLabels = {
      ok: 'Verified',
      cached: 'Cached archive',
      corrupt: 'Corrupt',
      missing: 'Missing'
    };

    inspection.items.forEach(function (item) {
      if (item.status === 'ok') okCount++;
      else if (item.status === 'cached') cachedCount++;
      else if (item.status === 'corrupt') corruptCount++;
      else missingCount++;

      var row = document.createElement('div');
      row.className = 'verifyRow';

      var main = document.createElement('div');
      main.className = 'verifyRowMain';

      var title = document.createElement('div');
      title.className = 'verifyRowTitle';
      title.textContent = item.label;

      var detail = document.createElement('div');
      detail.className = 'verifyRowDetail';
      detail.textContent = item.detail + (item.size ? (' · ' + humanSize(item.size)) : '');

      var badge = document.createElement('span');
      badge.className = 'verifyBadge ' + item.status;
      badge.textContent = statusLabels[item.status] || item.status;

      main.appendChild(title);
      main.appendChild(detail);
      row.appendChild(main);
      row.appendChild(badge);
      listEl.appendChild(row);
    });

    var summaryParts = [
      okCount + ' verified',
      cachedCount ? (cachedCount + ' cached archive') : '',
      corruptCount ? (corruptCount + ' corrupt/incomplete') : '',
      missingCount ? (missingCount + ' missing') : ''
    ].filter(Boolean);

    if (inspection.allValid && inspection.items.length) {
      $('stemVerifySummary').textContent = 'All ' + okCount + ' required stem tool files are already present and verified in this directory.';
      $('stemVerifyProceedBtn').textContent = 'Done';
    } else if (!inspection.hasAnyExisting) {
      $('stemVerifySummary').textContent = 'No existing stem engine files found in this directory yet. Ready for a fresh download and install.';
      $('stemVerifyProceedBtn').textContent = 'Download & Install';
    } else {
      $('stemVerifySummary').textContent = 'Existing files found (' + summaryParts.join(', ') + '). Verified files and valid cached archives will be kept; missing or corrupt files will be repaired.';
      $('stemVerifyProceedBtn').textContent = 'Verify & Install Missing';
    }

    openSheet($('stemVerifyModal'));
  }

  function runEngineInstall(targetDir, modelPack, cleanReinstall) {
    if (stemInstalling || !window.AdabEditsStemSeparator) return;
    if (!targetDir) {
      status('Choose an install directory first.');
      return;
    }

    settings.customDemucsPath = targetDir;
    saveSettings();

    stemInstalling = true;
    $('stemInstallerBox').classList.remove('hidden');
    $('stemInstallBtn').disabled = true;
    $('stemChooseDirBtn').disabled = true;
    $('stemInstallCancelBtn').classList.remove('hidden');
    $('stemInstallProgressWrap').classList.remove('hidden');
    $('stemInstallProgressBar').style.width = '2%';
    $('stemInstallProgressText').textContent = cleanReinstall ? 'Cleaning previous install and downloading…' : 'Verifying existing files & downloading missing…';

    window.AdabEditsStemSeparator.installEngine({
      installDir: targetDir,
      modelPack: modelPack || ($('stemModelPack') ? $('stemModelPack').value : 'standard'),
      cleanReinstall: !!cleanReinstall,
      onProgress: function (pct, label) {
        $('stemInstallProgressBar').style.width = pct + '%';
        $('stemInstallProgressText').textContent = label;
      }
    }).then(function (info) {
      stemInstalling = false;
      $('stemInstallBtn').disabled = false;
      $('stemChooseDirBtn').disabled = false;
      $('stemInstallCancelBtn').classList.add('hidden');
      $('stemInstallProgressBar').style.width = '100%';
      $('stemInstallProgressText').textContent = 'Verified & installed successfully to ' + targetDir;
      stemBackend = info;
      refreshStemBackend();
      status('Stem engine installed & verified in ' + targetDir);
    }).catch(function (err) {
      stemInstalling = false;
      $('stemInstallBtn').disabled = false;
      $('stemChooseDirBtn').disabled = false;
      $('stemInstallCancelBtn').classList.add('hidden');
      $('stemInstallProgressText').textContent = err.message;
      status('Engine install failed: ' + err.message);
    });
  }

  function startEngineInstall() {
    if (stemInstalling || !window.AdabEditsStemSeparator) return;
    var targetDir = getActiveStemInstallDir();
    if (!targetDir) {
      status('Choose an install directory first.');
      return;
    }
    var modelPack = $('stemModelPack') ? $('stemModelPack').value : 'standard';
    var inspection = window.AdabEditsStemSeparator.inspectEngineDirectory(targetDir, modelPack);
    if (inspection && inspection.hasAnyExisting) {
      openStemVerifyModal(targetDir, modelPack, inspection);
      return;
    }
    runEngineInstall(targetDir, modelPack, false);
  }

  function setStemFile(filePath) {
    stemSelectedFile = filePath || '';
    var info = $('stemFileInfo');
    if (info) {
      info.textContent = stemSelectedFile
        ? ('Selected: ' + stemSelectedFile)
        : 'No audio file selected.';
    }
  }

  function stopStemPreview() {
    var aud = $('stemPreviewAudio');
    if (aud) {
      aud.pause();
      aud.currentTime = 0;
    }
    stemPreviewingPath = null;
    renderStemResults();
  }

  function toggleStemPreview(stemPath) {
    var aud = $('stemPreviewAudio');
    if (!aud) return;
    if (stemPreviewingPath === stemPath && !aud.paused) {
      stopStemPreview();
      return;
    }
    stemPreviewingPath = stemPath;
    aud.src = fileUrl(stemPath);
    aud.load();
    aud.play().catch(function (err) {
      status('Stem preview failed: ' + err.message);
      stemPreviewingPath = null;
      renderStemResults();
    });
    renderStemResults();
  }

  function renderStemResults() {
    var card = $('stemResultsCard');
    var list = $('stemResultsList');
    if (!card || !list) return;

    if (!stemResults.length) {
      card.classList.add('hidden');
      list.innerHTML = '';
      return;
    }

    card.classList.remove('hidden');
    list.innerHTML = '';
    var aud = $('stemPreviewAudio');

    stemResults.forEach(function (stem, idx) {
      var row = document.createElement('div');
      row.className = 'stemItem';
      row.draggable = true;
      row.addEventListener('dragstart', function (e) {
        dragAsset(e, stem.path, stem.name);
      });

      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'stemCheck';
      cb.checked = stem.selected !== false;
      cb.onchange = function () {
        stemResults[idx].selected = cb.checked;
      };

      var meta = document.createElement('div');
      meta.className = 'meta';
      var nm = document.createElement('div');
      nm.className = 'name';
      nm.textContent = stem.label + ' · ' + stem.name;
      var dt = document.createElement('div');
      dt.className = 'detail';
      dt.textContent = 'WAV · ' + humanSize(stem.size) + ' · Drag to timeline';
      meta.appendChild(nm);
      meta.appendChild(dt);

      var playBtn = document.createElement('button');
      playBtn.className = 'smallbtn' + ((stemPreviewingPath === stem.path && aud && !aud.paused) ? ' active' : '');
      playBtn.type = 'button';
      playBtn.title = 'Preview ' + stem.label;
      playBtn.setAttribute('aria-label', 'Preview ' + stem.label);
      var isPlaying = stemPreviewingPath === stem.path && aud && !aud.paused;
      playBtn.innerHTML = svgIcon(isPlaying ? 'pause' : 'play', 11);
      playBtn.onclick = function (e) {
        e.stopPropagation();
        toggleStemPreview(stem.path);
      };

      row.appendChild(cb);
      row.appendChild(meta);
      row.appendChild(playBtn);
      list.appendChild(row);
    });
  }

  function runStemSeparation() {
    if (stemRunning) return;
    if (!stemSelectedFile) {
      status('Select an audio file first in Stem Separator.');
      $('stemFileInfo').textContent = 'Please choose an audio file from your library or click Browse…';
      return;
    }

    refreshStemBackend().then(function (backend) {
      if (!backend || !backend.available) {
        if ($('stemInstallerBox')) $('stemInstallerBox').classList.remove('hidden');
        status('Demucs engine not installed yet. Choose an install folder and click Download & Install.');
        return;
      }

      stemRunning = true;
      stopStemPreview();
      $('stemRunBtn').disabled = true;
      $('stemCancelBtn').classList.remove('hidden');
      $('stemProgressWrap').classList.remove('hidden');
      $('stemProgressBar').style.width = '4%';
      $('stemProgressText').textContent = 'Starting stem separation…';

      window.AdabEditsStemSeparator.runSeparation({
        inputPath: stemSelectedFile,
        backend: backend,
        model: $('stemModel').value,
        device: $('stemDevice').value,
        libraryDir: libraryDir,
        onProgress: function (pct, text) {
          $('stemProgressBar').style.width = pct + '%';
          $('stemProgressText').textContent = text;
        }
      }).then(function (res) {
        stemRunning = false;
        $('stemRunBtn').disabled = false;
        $('stemCancelBtn').classList.add('hidden');
        $('stemProgressBar').style.width = '100%';
        $('stemProgressText').textContent = 'Separated ' + res.stems.length + ' stems (' + res.model + ')';
        stemResults = res.stems.map(function (s) {
          s.selected = true;
          return s;
        });
        renderStemResults();
        status('Stem separation complete · Preview or save stems to library');
      }).catch(function (err) {
        stemRunning = false;
        $('stemRunBtn').disabled = false;
        $('stemCancelBtn').classList.add('hidden');
        $('stemProgressText').textContent = err.message;
        status('Stem separation failed: ' + err.message);
      });
    });
  }

  function saveSelectedStemsToLibrary() {
    var chosen = stemResults.filter(function (s) { return s.selected !== false; });
    if (!chosen.length) {
      status('Select at least one stem to save to the library.');
      return;
    }
    var added = 0;
    chosen.forEach(function (s) {
      if (addOne(s.path, 'sfx')) added += 1;
    });
    save();
    render();
    status('Saved ' + added + ' stem(s) into Sound FX library');
  }

  // ==================== FORMAT CONVERTER & CONVERSION HISTORY ====================

  function getConverterOutputDir() {
    if (settings.converterOutputDir && String(settings.converterOutputDir).trim()) {
      return String(settings.converterOutputDir).trim();
    }
    if (convCaps && convCaps.defaultOutputDir) {
      return convCaps.defaultOutputDir;
    }
    if (libraryDir && path) {
      return path.join(libraryDir, 'converted');
    }
    return '';
  }

  function showConverterFeedback(msg, isErr) {
    var box = $('convFeedback');
    if (!box) return;
    if (!msg) {
      box.className = 'feedbackBanner hidden';
      box.textContent = '';
      return;
    }
    box.className = 'feedbackBanner ' + (isErr ? 'is-err' : 'is-ok');
    box.textContent = msg;
  }

  function showHistoryDirFeedback(msg, isErr) {
    var box = $('historyDirFeedback');
    if (!box) return;
    if (!msg) {
      box.className = 'feedbackBanner hidden';
      box.textContent = '';
      return;
    }
    box.className = 'feedbackBanner ' + (isErr ? 'is-err' : 'is-ok');
    box.textContent = msg;
  }

  function formatDateTime(ts) {
    if (!ts) return '';
    try {
      var d = new Date(ts);
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) +
        ' · ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  function formatProbeSummary(probe) {
    if (!probe) return 'Reading metadata…';
    var parts = [probe.sourceFormat || (probe.sourceExt ? probe.sourceExt.toUpperCase() : 'MEDIA')];
    if (probe.mediaType === 'video') {
      if (probe.width && probe.height) parts.push(probe.width + '×' + probe.height);
      if (probe.fps) parts.push(probe.fps + ' fps');
      if (probe.videoCodec) parts.push(probe.videoCodec.toUpperCase());
    } else {
      if (probe.sampleRate) parts.push((probe.sampleRate / 1000).toFixed(1).replace(/\.0$/, '') + ' kHz');
      if (probe.channels) parts.push(probe.channels + 'ch');
      if (probe.audioCodec) parts.push(probe.audioCodec.toUpperCase());
    }
    if (probe.durationSec > 0) parts.push(probe.durationSec.toFixed(1) + 's');
    if (probe.sizeBytes > 0) parts.push(humanSize(probe.sizeBytes));
    return parts.join(' · ');
  }

  function formatTargetSummary(item) {
    if (!item || !item.settings) return '';
    var fc = window.AdabEditsFormatConverter;
    var s = item.settings;
    var parts = ['→ ' + String(s.format || '').toUpperCase()];
    if (s.videoCodec) parts.push(s.videoCodec);
    if (s.audioCodec) parts.push(s.audioCodec);
    if (fc && !fc.isLosslessAudioCodec(s.audioCodec) && s.audioBitrate) parts.push(s.audioBitrate);
    return parts.join(' · ');
  }

  function getActiveConvFormats() {
    var fc = window.AdabEditsFormatConverter;
    if (!fc) return [];
    if (convCaps && Array.isArray(convCaps.formats) && convCaps.formats.length) {
      return convCaps.formats;
    }
    return fc.FORMAT_DEFINITIONS;
  }

  function refreshConverterCapabilities() {
    if (!window.AdabEditsFormatConverter) return Promise.resolve(null);
    return window.AdabEditsFormatConverter.probeCapabilities({
      customDemucsPath: settings.customDemucsPath,
      libraryDir: libraryDir
    }).then(function (caps) {
      convCaps = caps;
      var engEl = $('convEngineStatus');
      var instSec = $('convInstallerSection');
      if (engEl) {
        if (caps.available) {
          engEl.textContent = 'Ready · ' + (caps.source || 'FFmpeg') +
            (caps.ffprobeAvailable ? ' · FFprobe' : '') +
            ' · ' + caps.formats.length + ' output formats verified';
        } else {
          engEl.textContent = caps.error || 'FFmpeg & FFprobe not detected yet';
        }
      }
      if (instSec && !convInstalling) {
        instSec.classList.toggle('hidden', !!caps.available);
      }
      updateConverterOutputLabels();
      updateConverterButtons();
      renderConverterConfigPanel();
      return caps;
    });
  }

  function updateConverterOutputLabels() {
    var dir = getConverterOutputDir();
    var outLabel = $('convActiveOutDirLabel');
    if (outLabel) outLabel.textContent = dir || 'Default AdabEdits output folder';
    var histDisp = $('historyOutputDirDisplay');
    if (histDisp) histDisp.textContent = dir || 'Default AdabEdits output folder';
  }

  function updateConverterButtons() {
    var startBtn = $('convStartBtn');
    var cancelBtn = $('convCancelBtn');
    var clearBtn = $('convClearDoneBtn');
    var hasPending = convQueue.some(function (it) {
      return it.status === 'ready' || it.status === 'failed' || it.status === 'cancelled';
    });
    var hasDone = convQueue.some(function (it) {
      return it.status === 'completed' || it.status === 'failed' || it.status === 'cancelled';
    });
    var readyEngine = !convCaps || convCaps.available;
    if (startBtn) {
      startBtn.disabled = convRunning || !hasPending || !readyEngine;
      var pendingCount = convQueue.filter(function (it) {
        return it.status === 'ready' || it.status === 'failed' || it.status === 'cancelled';
      }).length;
      startBtn.textContent = convRunning
        ? 'Converting…'
        : (pendingCount > 1 ? ('Convert ' + pendingCount + ' Files') : 'Convert');
    }
    if (cancelBtn) cancelBtn.classList.toggle('hidden', !convRunning);
    if (clearBtn) clearBtn.classList.toggle('hidden', convRunning || !hasDone);
  }

  function openExternalOrPreviewFile(targetPath, displayName, ext) {
    if (!targetPath) return;
    var cleanExt = String(ext || '').toLowerCase().replace(/^\./, '');
    if (!cleanExt && targetPath.lastIndexOf('.') >= 0) {
      cleanExt = targetPath.slice(targetPath.lastIndexOf('.') + 1).toLowerCase();
    }

    if (fs && cp) {
      if (!fs.existsSync(targetPath)) {
        var missingMsg = 'Converted file not found on disk: ' + targetPath;
        showConverterFeedback(missingMsg, true);
        showHistoryDirFeedback(missingMsg, true);
        status(missingMsg);
        return;
      }
      try {
        if (process.platform === 'win32') {
          cp.spawn('cmd.exe', ['/c', 'start', '', targetPath], { detached: true, windowsHide: true, stdio: 'ignore' }).unref();
        } else if (process.platform === 'darwin') {
          cp.spawn('open', [targetPath], { detached: true, stdio: 'ignore' }).unref();
        } else {
          cp.spawn('xdg-open', [targetPath], { detached: true, stdio: 'ignore' }).unref();
        }
        status('Opened ' + (displayName || path.basename(targetPath)));
      } catch (err) {
        status('Could not open file: ' + err.message);
      }
      return;
    }

    // Browser preview mode: verify file exists via preview API & play in floating preview card
    var streamUrl = '/api/converter/file?path=' + encodeURIComponent(targetPath);
    fetch(streamUrl, { method: 'HEAD' }).then(function (resp) {
      if (!resp.ok) throw new Error('Converted file no longer exists on host.');
      var isVid = extKind[cleanExt] === 'video' || ['mp4', 'mov', 'mkv', 'avi', 'webm', 'wmv'].indexOf(cleanExt) >= 0;
      openSheet($('preview'));
      $('previewName').textContent = displayName || targetPath;
      var aud = $('audioPreview');
      var vid = $('videoPreview');
      aud.pause();
      vid.pause();
      aud.style.display = isVid ? 'none' : 'block';
      vid.style.display = isVid ? 'block' : 'none';
      if (isVid) {
        vid.src = streamUrl;
        vid.load();
      } else {
        aud.src = streamUrl;
        aud.load();
      }
      status('Opened converted file: ' + (displayName || targetPath));
    }).catch(function (err) {
      showConverterFeedback(err.message, true);
      showHistoryDirFeedback(err.message, true);
      status(err.message);
    });
  }

  function openConfiguredOutputFolder() {
    var dir = getConverterOutputDir();
    if (!dir) {
      showHistoryDirFeedback('No output directory configured yet.', true);
      return;
    }
    if (fs && cp) {
      try {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        if (process.platform === 'win32') {
          cp.spawn('explorer.exe', [dir], { detached: true, windowsHide: true, stdio: 'ignore' }).unref();
        } else if (process.platform === 'darwin') {
          cp.spawn('open', [dir], { detached: true, stdio: 'ignore' }).unref();
        } else {
          cp.spawn('xdg-open', [dir], { detached: true, stdio: 'ignore' }).unref();
        }
        showHistoryDirFeedback('Opened output folder: ' + dir, false);
        status('Opened output folder: ' + dir);
      } catch (err) {
        showHistoryDirFeedback('Could not open folder: ' + err.message, true);
        status('Could not open folder: ' + err.message);
      }
      return;
    }

    fetch('/api/converter/check-dir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir: dir })
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (!res || !res.ok) throw new Error((res && res.error) || 'Failed to access output folder.');
      showHistoryDirFeedback('Active output folder ready: ' + res.dir, false);
      status('Output folder: ' + res.dir);
    }).catch(function (err) {
      showHistoryDirFeedback(err.message, true);
      status(err.message);
    });
  }

  function applyNewOutputDirectory(newDir) {
    var cleaned = String(newDir || '').trim();
    if (!cleaned) return;
    if (fs) {
      try {
        fs.mkdirSync(cleaned, { recursive: true });
      } catch (err) {
        showHistoryDirFeedback('Invalid output folder: ' + err.message, true);
        return;
      }
      settings.converterOutputDir = cleaned;
      saveSettings();
      updateConverterOutputLabels();
      showHistoryDirFeedback('Output directory updated. Future conversions will save here; previous files and history remain intact.', false);
      status('Converter output folder set to: ' + cleaned);
      return;
    }

    fetch('/api/converter/check-dir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir: cleaned })
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (!res || !res.ok) throw new Error((res && res.error) || 'Directory unavailable.');
      settings.converterOutputDir = res.dir;
      saveSettings();
      updateConverterOutputLabels();
      if ($('historyManualDirWrap')) $('historyManualDirWrap').classList.add('hidden');
      showHistoryDirFeedback('Output directory updated to ' + res.dir + '. Previous converted files remain intact.', false);
      status('Converter output folder set to: ' + res.dir);
    }).catch(function (err) {
      showHistoryDirFeedback(err.message, true);
    });
  }

  function changeOutputDirectory() {
    var cur = getConverterOutputDir();
    if (!fs) {
      var wrap = $('historyManualDirWrap');
      var inp = $('historyManualDirInput');
      if (wrap) {
        wrap.classList.toggle('hidden');
        if (!wrap.classList.contains('hidden') && inp) {
          inp.value = cur;
          inp.focus();
          inp.select();
        }
      }
      return;
    }

    pickNativePaths({
      multiple: false,
      folder: true,
      title: 'Choose Conversion Output Folder',
      initialDir: cur,
      silentFallbackMessage: true
    }).then(function (picked) {
      if (picked && picked[0]) {
        applyNewOutputDirectory(picked[0]);
      }
    });
  }

  function renderHistoryView() {
    updateConverterOutputLabels();
    var list = $('historyList');
    var countEl = $('historyCount');
    if (countEl) countEl.textContent = conversionHistory.length + ' file' + (conversionHistory.length === 1 ? '' : 's');
    if (!list) return;

    if (!conversionHistory.length) {
      list.innerHTML = '<div class="historyEmpty">No converted files recorded yet. Completed conversions will appear here automatically.</div>';
      return;
    }

    list.innerHTML = '';
    conversionHistory.forEach(function (entry) {
      var row = document.createElement('div');
      row.className = 'historyRow';

      var top = document.createElement('div');
      top.className = 'historyRowTop';

      var meta = document.createElement('div');
      meta.className = 'meta';

      var nm = document.createElement('div');
      nm.className = 'name';
      nm.textContent = entry.outputFileName || entry.sourceFileName || 'Converted File';
      nm.title = entry.outputPath || '';

      var dt = document.createElement('div');
      dt.className = 'detail';
      dt.textContent = [
        String(entry.format || entry.ext || '').toUpperCase(),
        humanSize(entry.outputSize),
        formatDateTime(entry.timestamp)
      ].filter(Boolean).join(' · ');

      meta.appendChild(nm);
      meta.appendChild(dt);

      var openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'secondaryBtn convOpenBtn';
      openBtn.innerHTML = svgIcon('external', 11) + '<span>Open</span>';
      openBtn.onclick = function () {
        openExternalOrPreviewFile(entry.outputPath, entry.outputFileName, entry.ext);
      };

      top.appendChild(meta);
      top.appendChild(openBtn);
      row.appendChild(top);
      list.appendChild(row);
    });
  }

  function selectConverterItem(itemId) {
    convSelectedItemId = itemId;
    renderConverterQueue();
    renderConverterConfigPanel();
  }

  function renderConverterConfigPanel() {
    var card = $('convConfigCard');
    if (!card) return;
    var fc = window.AdabEditsFormatConverter;
    var item = convQueue.find(function (it) { return it.id === convSelectedItemId; });
    if (!item || !fc) {
      card.classList.add('hidden');
      return;
    }

    card.classList.remove('hidden');
    var titleEl = $('convConfigFileTitle');
    if (titleEl) {
      titleEl.textContent = item.name + ' · ' + formatProbeSummary(item.probe);
    }

    var allFormats = getActiveConvFormats();
    var validFormats = fc.getFormatsForMediaType(allFormats, item.probe.mediaType);
    if (!validFormats.length) validFormats = allFormats;

    var currentFmtDef = validFormats.find(function (f) { return f.id === item.settings.format; }) || validFormats[0];
    if (currentFmtDef && currentFmtDef.id !== item.settings.format) {
      item.settings = fc.sanitizeSettingsForFormat(item.settings, currentFmtDef);
    }

    var fmtSel = $('convFormatSelect');
    if (fmtSel) {
      fmtSel.innerHTML = '';
      validFormats.forEach(function (f) {
        var opt = document.createElement('option');
        opt.value = f.id;
        opt.textContent = f.label + ' (.' + f.ext + ')' + (item.probe.mediaType === 'video' && f.category === 'audio' ? ' · Audio only' : '');
        fmtSel.appendChild(opt);
      });
      fmtSel.value = currentFmtDef.id;
      fmtSel.disabled = convRunning;
    }

    var aCodecSel = $('convAudioCodec');
    var aCodecWrap = $('convAudioCodecWrap');
    var hasAudioOut = currentFmtDef.category === 'audio' || item.probe.hasAudio;
    if (aCodecWrap) aCodecWrap.classList.toggle('hidden', !hasAudioOut);
    if (aCodecSel && hasAudioOut) {
      aCodecSel.innerHTML = '';
      currentFmtDef.audioCodecs.forEach(function (c) {
        var opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.label;
        aCodecSel.appendChild(opt);
      });
      aCodecSel.value = item.settings.audioCodec;
      aCodecSel.disabled = convRunning;
    }

    var videoFields = $('convVideoFields');
    var isVideoOut = currentFmtDef.category === 'video';
    if (videoFields) videoFields.classList.toggle('hidden', !isVideoOut);
    if (isVideoOut) {
      var vCodecSel = $('convVideoCodec');
      if (vCodecSel) {
        vCodecSel.innerHTML = '';
        currentFmtDef.videoCodecs.forEach(function (c) {
          var opt = document.createElement('option');
          opt.value = c.id;
          opt.textContent = c.label;
          vCodecSel.appendChild(opt);
        });
        vCodecSel.value = item.settings.videoCodec;
        vCodecSel.disabled = convRunning;
      }

      var resSel = $('convResolution');
      if (resSel) {
        resSel.innerHTML = '';
        fc.VIDEO_RESOLUTIONS.forEach(function (r) {
          var opt = document.createElement('option');
          opt.value = r.id;
          opt.textContent = r.label;
          resSel.appendChild(opt);
        });
        resSel.value = item.settings.resolution || 'source';
        resSel.disabled = convRunning;
      }

      var fpsSel = $('convFps');
      if (fpsSel) {
        fpsSel.innerHTML = '';
        fc.VIDEO_FRAME_RATES.forEach(function (r) {
          var opt = document.createElement('option');
          opt.value = r.id;
          opt.textContent = r.label;
          fpsSel.appendChild(opt);
        });
        fpsSel.value = item.settings.fps || 'source';
        fpsSel.disabled = convRunning;
      }

      var qualSel = $('convQuality');
      if (qualSel) {
        qualSel.innerHTML = '';
        fc.VIDEO_QUALITIES.forEach(function (q) {
          var opt = document.createElement('option');
          opt.value = q.id;
          opt.textContent = q.label;
          qualSel.appendChild(opt);
        });
        qualSel.value = item.settings.quality || 'balanced';
        qualSel.disabled = convRunning;
      }
    }

    var audioFields = $('convAudioFields');
    if (audioFields) audioFields.classList.toggle('hidden', !hasAudioOut);
    if (hasAudioOut) {
      var isLossless = fc.isLosslessAudioCodec(item.settings.audioCodec) || !currentFmtDef.bitrates || !currentFmtDef.bitrates.length;
      var brWrap = $('convAudioBitrateWrap');
      var brSel = $('convAudioBitrate');
      if (brWrap) brWrap.classList.toggle('hidden', isLossless);
      if (brSel && !isLossless) {
        brSel.innerHTML = '';
        currentFmtDef.bitrates.forEach(function (b) {
          var opt = document.createElement('option');
          opt.value = b;
          opt.textContent = b.replace('k', ' kbps');
          brSel.appendChild(opt);
        });
        brSel.value = item.settings.audioBitrate || currentFmtDef.defaultBitrate;
        brSel.disabled = convRunning;
      }

      var flacWrap = $('convFlacCompWrap');
      var flacSel = $('convFlacComp');
      var showFlacComp = currentFmtDef.id === 'flac' && currentFmtDef.compressionLevels;
      if (flacWrap) flacWrap.classList.toggle('hidden', !showFlacComp);
      if (flacSel && showFlacComp) {
        flacSel.innerHTML = '';
        currentFmtDef.compressionLevels.forEach(function (lvl) {
          var opt = document.createElement('option');
          opt.value = lvl;
          opt.textContent = lvl === '0' ? '0 (Fastest)' : (lvl === '8' ? '8 (Smallest)' : ('Level ' + lvl));
          flacSel.appendChild(opt);
        });
        flacSel.value = String(item.settings.compressionLevel || currentFmtDef.defaultCompression || '5');
        flacSel.disabled = convRunning;
      }

      var srSel = $('convSampleRate');
      if (srSel) {
        srSel.innerHTML = '';
        (currentFmtDef.sampleRates || ['source', '44100', '48000']).forEach(function (sr) {
          var opt = document.createElement('option');
          opt.value = sr;
          opt.textContent = sr === 'source' ? 'Source (Original)' : (sr + ' Hz');
          srSel.appendChild(opt);
        });
        srSel.value = String(item.settings.sampleRate || currentFmtDef.sampleRates[0]);
        srSel.disabled = convRunning;
      }

      var chSel = $('convChannels');
      if (chSel) {
        chSel.value = String(item.settings.channels || 'source');
        chSel.disabled = convRunning;
      }
    }
  }

  function updateConverterQueueRowProgress(item) {
    var listEl = $('convQueueList');
    if (!listEl) return;
    var row = listEl.querySelector('[data-conv-id="' + item.id + '"]');
    if (!row) return;
    var bar = row.querySelector('.convMiniBar');
    var lbl = row.querySelector('.convStatusLabel');
    var pct = row.querySelector('.convStatusPct');
    if (bar) {
      bar.style.width = Math.max(0, Math.min(100, item.progress || 0)) + '%';
    }
    if (lbl) lbl.textContent = item.statusText || 'Converting…';
    if (pct) pct.textContent = Math.round(item.progress || 0) + '%';
  }

  function renderConverterQueue() {
    var listEl = $('convQueueList');
    var countEl = $('convQueueCount');
    if (countEl) countEl.textContent = convQueue.length + ' file' + (convQueue.length === 1 ? '' : 's');
    if (!listEl) return;

    listEl.innerHTML = '';
    if (!convQueue.length) {
      var emptyBtn = document.createElement('button');
      emptyBtn.id = 'convEmptyDropBtn';
      emptyBtn.type = 'button';
      emptyBtn.className = 'empty emptyInteractive';
      emptyBtn.innerHTML =
        '<span class="emptyicon" aria-hidden="true">' + svgIcon('plus', 17) + '</span>' +
        '<strong>No files queued for conversion</strong>' +
        '<span>Click to add audio or video files, or drag and drop multiple files here.</span>';
      emptyBtn.onclick = function () { openConverterFilePicker(); };
      listEl.appendChild(emptyBtn);
      updateConverterButtons();
      renderConverterConfigPanel();
      return;
    }

    convQueue.forEach(function (item) {
      var row = document.createElement('div');
      row.className = 'convQueueItem' + (convSelectedItemId === item.id ? ' is-selected' : '');
      row.setAttribute('data-conv-id', item.id);
      row.onclick = function () {
        selectConverterItem(item.id);
      };

      var top = document.createElement('div');
      top.className = 'convQueueRowTop';

      var th = document.createElement('div');
      th.className = 'thumb';
      th.innerHTML = svgIcon(item.probe && item.probe.mediaType === 'video' ? 'film' : 'music', 15);

      var meta = document.createElement('div');
      meta.className = 'meta';

      var nm = document.createElement('div');
      nm.className = 'name';
      nm.textContent = item.name;

      var dt = document.createElement('div');
      dt.className = 'detail';
      dt.textContent = formatProbeSummary(item.probe);

      var tgt = document.createElement('div');
      tgt.className = 'convFormatTag';
      tgt.textContent = formatTargetSummary(item);

      meta.appendChild(nm);
      meta.appendChild(dt);
      meta.appendChild(tgt);

      var actions = document.createElement('div');
      actions.className = 'assetActions';

      var cfgBtn = document.createElement('button');
      cfgBtn.type = 'button';
      cfgBtn.className = 'smallbtn' + (convSelectedItemId === item.id ? ' active' : '');
      cfgBtn.title = 'Configure output settings';
      cfgBtn.setAttribute('aria-label', 'Configure output settings');
      cfgBtn.innerHTML = svgIcon('sliders', 12);
      cfgBtn.onclick = function (e) {
        e.stopPropagation();
        selectConverterItem(convSelectedItemId === item.id ? null : item.id);
      };
      actions.appendChild(cfgBtn);

      if (item.status === 'completed' && item.outputPath) {
        var openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'secondaryBtn convOpenBtn';
        openBtn.title = 'Open converted file';
        openBtn.innerHTML = svgIcon('external', 11) + '<span>Open</span>';
        openBtn.onclick = function (e) {
          e.stopPropagation();
          openExternalOrPreviewFile(item.outputPath, item.outputFileName, item.settings.format);
        };
        actions.appendChild(openBtn);
      }

      var rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'smallbtn';
      rmBtn.title = 'Remove from queue';
      rmBtn.setAttribute('aria-label', 'Remove from queue');
      rmBtn.disabled = item.status === 'converting';
      rmBtn.innerHTML = svgIcon('close', 12);
      rmBtn.onclick = function (e) {
        e.stopPropagation();
        if (item.status === 'converting') return;
        convQueue = convQueue.filter(function (x) { return x.id !== item.id; });
        if (convSelectedItemId === item.id) {
          convSelectedItemId = convQueue[0] ? convQueue[0].id : null;
        }
        renderConverterQueue();
        renderConverterConfigPanel();
      };
      actions.appendChild(rmBtn);

      top.appendChild(th);
      top.appendChild(meta);
      top.appendChild(actions);
      row.appendChild(top);

      var statusLine = document.createElement('div');
      statusLine.className = 'convStatusLine';
      var statusLbl = document.createElement('span');
      statusLbl.className = 'convStatusLabel is-' + item.status;
      statusLbl.textContent = item.status === 'completed'
        ? ('Completed · ' + (item.outputFileName || '') + (item.outputSize ? (' (' + humanSize(item.outputSize) + ')') : ''))
        : item.status === 'failed'
          ? ('Failed: ' + (item.error || 'Conversion error'))
          : item.status === 'cancelled'
            ? 'Cancelled'
            : (item.statusText || 'Ready');

      var pctEl = document.createElement('span');
      pctEl.className = 'convStatusPct tabular';
      pctEl.textContent = item.status === 'converting' || item.status === 'completed'
        ? (Math.round(item.progress || 0) + '%')
        : '';

      statusLine.appendChild(statusLbl);
      statusLine.appendChild(pctEl);
      row.appendChild(statusLine);

      if (item.status === 'converting' || item.status === 'completed' || item.status === 'failed') {
        var track = document.createElement('div');
        track.className = 'convMiniTrack';
        var bar = document.createElement('div');
        bar.className = 'convMiniBar' + (item.status === 'completed' ? ' is-done' : item.status === 'failed' ? ' is-err' : '');
        bar.style.width = Math.max(0, Math.min(100, item.progress || (item.status === 'failed' ? 100 : 0))) + '%';
        track.appendChild(bar);
        row.appendChild(track);
      }

      listEl.appendChild(row);
    });

    updateConverterButtons();
  }

  function renderConverterView() {
    updateConverterOutputLabels();
    renderConverterQueue();
    renderConverterConfigPanel();
  }

  function enqueueConverterCandidate(filePath, fileObj) {
    var fc = window.AdabEditsFormatConverter;
    if (!fc) return null;
    var name = fileObj ? fileObj.name : (path ? path.basename(filePath) : String(filePath));
    var dot = name.lastIndexOf('.');
    var ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
    if (!fc.isSupportedConverterFile(ext)) return null;

    var size = fileObj ? (fileObj.size || 0) : 0;
    if (filePath && fs && fs.existsSync(filePath)) {
      try { size = fs.statSync(filePath).size; } catch (ignore) {}
    }

    var isVid = ['mp4', 'mov', 'm4v', 'avi', 'mkv', 'wmv', 'webm', 'mpg', 'mpeg'].indexOf(ext) >= 0;
    var initialProbe = {
      sourceFormat: ext.toUpperCase(),
      sourceExt: ext,
      mediaType: isVid ? 'video' : 'audio',
      hasVideo: isVid,
      hasAudio: true,
      durationSec: 0,
      sizeBytes: size
    };

    var item = {
      id: 'conv_' + Date.now() + '_' + Math.random().toString(16).slice(2, 8),
      name: name,
      filePath: filePath || '',
      fileObj: fileObj || null,
      size: size,
      ext: ext,
      probe: initialProbe,
      settings: fc.createDefaultSettingsForProbe(initialProbe, getActiveConvFormats()),
      userCustomized: false,
      status: 'probing',
      statusText: 'Reading metadata via FFprobe…',
      progress: 0,
      error: null,
      outputPath: '',
      outputFileName: '',
      outputSize: 0
    };
    convQueue.push(item);

    fc.probeFile({
      filePath: item.filePath,
      fileObj: item.fileObj,
      caps: convCaps,
      customDemucsPath: settings.customDemucsPath,
      libraryDir: libraryDir
    }).then(function (probeRes) {
      item.probe = probeRes;
      if (!item.userCustomized) {
        item.settings = fc.createDefaultSettingsForProbe(probeRes, getActiveConvFormats());
      }
      if (item.status === 'probing') {
        item.status = 'ready';
        item.statusText = 'Ready';
      }
      renderConverterQueue();
      if (convSelectedItemId === item.id) renderConverterConfigPanel();
    }).catch(function () {
      if (item.status === 'probing') {
        item.status = 'ready';
        item.statusText = 'Ready';
      }
      renderConverterQueue();
    });

    return item;
  }

  function addConverterFiles(paths, browserFileList) {
    showConverterFeedback('', false);
    var added = [];

    if (paths && paths.length && fs) {
      paths.forEach(function (p) {
        if (!p) return;
        try {
          var st = fs.statSync(p);
          if (st.isFile()) {
            var item = enqueueConverterCandidate(p, null);
            if (item) added.push(item);
          } else if (st.isDirectory()) {
            var entries = fs.readdirSync(p);
            entries.forEach(function (entry) {
              var full = path.join(p, entry);
              try {
                if (fs.statSync(full).isFile()) {
                  var subItem = enqueueConverterCandidate(full, null);
                  if (subItem) added.push(subItem);
                }
              } catch (ignore) {}
            });
          }
        } catch (ignore) {}
      });
    } else if (browserFileList && browserFileList.length) {
      for (var i = 0; i < browserFileList.length; i++) {
        var f = browserFileList[i];
        var bItem = enqueueConverterCandidate(f.path || '', f);
        if (bItem) added.push(bItem);
      }
    }

    if (added.length) {
      convSelectedItemId = added[0].id;
      renderConverterQueue();
      renderConverterConfigPanel();
      status('Queued ' + added.length + ' file' + (added.length === 1 ? '' : 's') + ' for conversion');
    } else {
      showConverterFeedback('No supported audio or video files selected.', true);
      status('No supported media files added to converter.');
    }
    return added.length;
  }

  function openConverterFilePicker() {
    status('Selecting files for Format Converter…');
    pickNativePaths({
      multiple: true,
      folder: false,
      title: 'Select audio or video files to convert',
      winFilter: 'All Supported Media|*.wav;*.mp3;*.m4a;*.aac;*.aif;*.aiff;*.flac;*.ogg;*.opus;*.wma;*.mp4;*.mov;*.m4v;*.avi;*.mkv;*.wmv;*.webm|Audio Files|*.wav;*.mp3;*.m4a;*.aac;*.aif;*.aiff;*.flac;*.ogg;*.opus;*.wma|Video Files|*.mp4;*.mov;*.m4v;*.avi;*.mkv;*.wmv;*.webm|All Files|*.*',
      cepExts: ['wav', 'mp3', 'm4a', 'aac', 'aif', 'aiff', 'flac', 'ogg', 'opus', 'mp4', 'mov', 'm4v', 'avi', 'mkv', 'wmv', 'webm'],
      accept: 'audio/*,video/*,.wav,.mp3,.m4a,.aac,.aif,.aiff,.flac,.ogg,.opus,.mp4,.mov,.m4v,.avi,.mkv,.wmv,.webm',
      browserInputId: 'converterFileFallback',
      onBrowserFiles: function (rawFiles) {
        addConverterFiles([], rawFiles);
      }
    }).then(function (picked) {
      if (picked && picked.length) {
        addConverterFiles(picked, null);
      }
    });
  }

  function startQueueConversion() {
    if (convRunning || !window.AdabEditsFormatConverter) return;
    var targets = convQueue.filter(function (it) {
      return it.status === 'ready' || it.status === 'failed' || it.status === 'cancelled';
    });
    if (!targets.length) return;

    convRunning = true;
    convCancelled = false;
    showConverterFeedback('', false);
    updateConverterButtons();
    renderConverterConfigPanel();

    var outputDir = getConverterOutputDir();
    var formats = getActiveConvFormats();
    var completedCount = 0;
    var failedCount = 0;

    function runNext(idx) {
      if (convCancelled || idx >= targets.length) {
        convRunning = false;
        if (convCancelled) {
          for (var j = idx; j < targets.length; j++) {
            if (targets[j].status === 'converting' || targets[j].status === 'ready') {
              targets[j].status = 'cancelled';
              targets[j].statusText = 'Cancelled';
            }
          }
          showConverterFeedback('Conversion cancelled.', true);
          status('Format conversion cancelled');
        } else if (failedCount > 0 && completedCount === 0) {
          showConverterFeedback('Conversion failed for ' + failedCount + ' file(s). Check format/file details.', true);
          status('Conversion failed');
        } else if (failedCount > 0) {
          showConverterFeedback('Converted ' + completedCount + ' file(s); ' + failedCount + ' failed.', true);
          status('Converted ' + completedCount + ' file(s), ' + failedCount + ' failed');
        } else if (completedCount > 0) {
          showConverterFeedback('Successfully converted ' + completedCount + ' file' + (completedCount === 1 ? '' : 's') + ' to ' + outputDir, false);
          status('Converted ' + completedCount + ' file' + (completedCount === 1 ? '' : 's'));
        }
        renderConverterQueue();
        renderConverterConfigPanel();
        if (historyOpen) renderHistoryView();
        return;
      }

      var item = targets[idx];
      item.status = 'converting';
      item.progress = 1;
      item.error = null;
      item.statusText = 'Starting…';
      renderConverterQueue();

      window.AdabEditsFormatConverter.convertFile({
        filePath: item.filePath,
        fileObj: item.fileObj,
        fileName: item.name,
        probe: item.probe,
        settings: item.settings,
        formats: formats,
        outputDir: outputDir,
        caps: convCaps,
        customDemucsPath: settings.customDemucsPath,
        libraryDir: libraryDir,
        onProgress: function (pct, text) {
          item.progress = pct;
          item.statusText = text || ('Converting ' + pct + '%');
          updateConverterQueueRowProgress(item);
        }
      }).then(function (res) {
        item.status = 'completed';
        item.progress = 100;
        item.statusText = 'Completed';
        item.outputPath = res.outputPath;
        item.outputFileName = res.outputFileName;
        item.outputSize = res.outputSize;
        completedCount++;

        conversionHistory.unshift({
          id: 'hist_' + Date.now() + '_' + Math.random().toString(16).slice(2, 7),
          sourceFileName: item.name,
          outputFileName: res.outputFileName,
          outputPath: res.outputPath,
          format: res.format,
          ext: res.ext,
          outputSize: res.outputSize,
          timestamp: Date.now()
        });
        saveConversionHistory();
        runNext(idx + 1);
      }).catch(function (err) {
        if (convCancelled || (err && /cancelled/i.test(err.message))) {
          item.status = 'cancelled';
          item.statusText = 'Cancelled';
        } else {
          item.status = 'failed';
          item.error = err && err.message ? err.message : 'Conversion failed';
          item.statusText = 'Failed';
          failedCount++;
        }
        runNext(idx + 1);
      });
    }

    runNext(0);
  }

  // ==================== EVENT BINDING ====================

  $('waveCanvas').addEventListener('mousedown', function (ev) {
    if (!decodedAudio || !editorDraft) return;
    var r = this.getBoundingClientRect();
    var x = (ev.clientX - r.left) / r.width;
    var d = decodedAudio.duration;
    var inn = (Number($('editIn').value) || 0) / d;
    var out = ($('editOut').value === '' ? d : Number($('editOut').value)) / d;
    waveDrag = Math.abs(x - inn) <= Math.abs(x - out) ? 'in' : 'out';
    wavePoint(ev);
  });

  window.addEventListener('mousemove', function (ev) {
    if (waveDrag) wavePoint(ev);
  });

  window.addEventListener('mouseup', function () {
    waveDrag = null;
  });

  window.addEventListener('resize', function () {
    updateAllSegmentedLenses();
    if (editing && decodedAudio) drawWaveform();
  });

  $('editIn').addEventListener('input', syncDraftFromInputs);
  $('editOut').addEventListener('input', syncDraftFromInputs);
  $('editGain').addEventListener('input', syncDraftFromInputs);
  $('editIn').addEventListener('change', syncDraftFromInputs);
  $('editOut').addEventListener('change', syncDraftFromInputs);
  $('editGain').addEventListener('change', syncDraftFromInputs);

  if ($('editReverb')) {
    $('editReverb').addEventListener('input', syncDraftFromInputs);
    $('editReverb').addEventListener('change', syncDraftFromInputs);
  }
  if ($('reverbResetBtn')) {
    $('reverbResetBtn').addEventListener('click', function () {
      if (!editing || !editorDraft) return;
      if ($('editReverb')) $('editReverb').value = '0';
      syncDraftFromInputs();
    });
  }

  $('gainResetBtn').addEventListener('click', function () {
    if (!editing || !editorDraft) return;
    $('editGain').value = '0';
    syncDraftFromInputs();
  });

  $('saveEdit').addEventListener('click', saveRendered);
  $('cancelEdit').addEventListener('click', closeEditor);
  $('closeEditor').addEventListener('click', closeEditor);
  $('revertEdit').addEventListener('click', revertEditedAsset);

  $('audioEditorPreview').addEventListener('click', toggleOriginalPreview);
  $('audioEditorPreviewEdited').addEventListener('click', toggleEditedPreview);
  $('audioEditorStop').addEventListener('click', stopAllEditorAudio);

  var editorAudioEl = $('editorAudio');
  editorAudioEl.addEventListener('loadedmetadata', function () {
    if (editing && editorDraft && editorDraft.outPoint === null && isFinite(this.duration) && this.duration > 0) {
      editorDraft.outPoint = this.duration;
      $('editOut').value = this.duration.toFixed(3);
      $('editOut').max = this.duration.toFixed(3);
      $('editIn').max = this.duration.toFixed(3);
      syncDraftFromInputs();
    }
  });
  editorAudioEl.addEventListener('ended', function () {
    stopOriginalAudioLoop();
    $('waveTimeReadout').textContent = '0.000s';
    updatePreviewButtons();
    if (decodedAudio) drawWaveform();
  });
  editorAudioEl.addEventListener('pause', function () {
    stopOriginalAudioLoop();
    updatePreviewButtons();
  });
  editorAudioEl.addEventListener('error', function () {
    if (!editing) return;
    this.setAttribute('data-failed', '1');
    stopOriginalAudioLoop();
    updatePreviewButtons();
    status('Native CEP <audio> could not open this file directly; decoded playback fallback will be used if available.');
  });

  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
    b.addEventListener('click', function () {
      closeAudioToolsMenu();
      settingsOpen = false;
      historyOpen = false;
      switchTab(b.dataset.kind);
      closeSheet($('preview'));
      render();
    });
  });

  if ($('audioToolsBtn')) {
    $('audioToolsBtn').addEventListener('click', function (ev) {
      ev.stopPropagation();
      toggleAudioToolsMenu();
    });
  }

  if ($('menuStemSeparatorBtn')) {
    $('menuStemSeparatorBtn').addEventListener('click', function () {
      closeAudioToolsMenu();
      settingsOpen = false;
      historyOpen = false;
      switchTab('stems');
      closeSheet($('preview'));
      render();
      refreshStemBackend();
    });
  }

  if ($('menuFormatConverterBtn')) {
    $('menuFormatConverterBtn').addEventListener('click', function () {
      closeAudioToolsMenu();
      settingsOpen = false;
      historyOpen = false;
      switchTab('converter');
      closeSheet($('preview'));
      render();
      refreshConverterCapabilities();
    });
  }

  document.addEventListener('click', function (ev) {
    if (!audioToolsMenuOpen) return;
    var wrap = $('audioToolsWrap');
    if (wrap && !wrap.contains(ev.target)) {
      closeAudioToolsMenu();
    }
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && audioToolsMenuOpen) {
      closeAudioToolsMenu();
    } else if (ev.key === 'Escape' && $('timelineImportModal') && !$('timelineImportModal').classList.contains('hidden')) {
      closeTimelineImportModal();
    }
  });

  $('addBtn').addEventListener('click', function () { openDialog(false); });
  if ($('timelineAddBtn')) {
    $('timelineAddBtn').addEventListener('click', openTimelineImportModal);
  }
  if ($('timelineModalCloseBtn')) {
    $('timelineModalCloseBtn').addEventListener('click', closeTimelineImportModal);
  }
  if ($('timelineModalCancelBtn')) {
    $('timelineModalCancelBtn').addEventListener('click', closeTimelineImportModal);
  }
  if ($('timelineModalAddBtn')) {
    $('timelineModalAddBtn').addEventListener('click', confirmTimelineImport);
  }
  if ($('timelineSelectAllBtn')) {
    $('timelineSelectAllBtn').addEventListener('click', function () {
      if (timelineImporting) return;
      timelineDetectedClips.forEach(function (c) {
        if (c.valid) c.checked = true;
      });
      renderTimelineClipList();
    });
  }
  if ($('timelineDeselectAllBtn')) {
    $('timelineDeselectAllBtn').addEventListener('click', function () {
      if (timelineImporting) return;
      timelineDetectedClips.forEach(function (c) {
        if (c.valid) c.checked = false;
      });
      renderTimelineClipList();
    });
  }
  if ($('timelineImportModal')) {
    $('timelineImportModal').addEventListener('click', function (ev) {
      if (ev.target === this) closeTimelineImportModal();
    });
  }
  $('folderBtn').addEventListener('click', function () { openDialog(true); });
  $('refreshBtn').addEventListener('click', function () {
    load();
    status('Library refreshed');
  });
  $('search').addEventListener('input', render);

  $('closePreview').addEventListener('click', function () {
    $('audioPreview').pause();
    $('videoPreview').pause();
    closeSheet($('preview'));
  });

  if ($('historyBtn')) {
    $('historyBtn').addEventListener('click', function () {
      if (historyOpen) closeHistoryView();
      else openHistoryView();
    });
  }

  if ($('historyBackBtn')) {
    $('historyBackBtn').addEventListener('click', closeHistoryView);
  }

  if ($('changeOutputDirBtn')) {
    $('changeOutputDirBtn').addEventListener('click', changeOutputDirectory);
  }

  if ($('openOutputDirBtn')) {
    $('openOutputDirBtn').addEventListener('click', openConfiguredOutputFolder);
  }

  if ($('historyManualDirApplyBtn')) {
    $('historyManualDirApplyBtn').addEventListener('click', function () {
      var inp = $('historyManualDirInput');
      if (inp) applyNewOutputDirectory(inp.value);
    });
  }

  if ($('historyManualDirInput')) {
    $('historyManualDirInput').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        applyNewOutputDirectory(this.value);
      }
    });
  }

  if ($('convOpenHistoryShortcut')) {
    $('convOpenHistoryShortcut').addEventListener('click', openHistoryView);
  }

  if ($('convAddFilesBtn')) {
    $('convAddFilesBtn').addEventListener('click', openConverterFilePicker);
  }

  if ($('convStartBtn')) {
    $('convStartBtn').addEventListener('click', startQueueConversion);
  }

  if ($('convCancelBtn')) {
    $('convCancelBtn').addEventListener('click', function () {
      convCancelled = true;
      if (window.AdabEditsFormatConverter) window.AdabEditsFormatConverter.cancelConversion();
      status('Cancelling conversion…');
    });
  }

  if ($('convClearDoneBtn')) {
    $('convClearDoneBtn').addEventListener('click', function () {
      convQueue = convQueue.filter(function (it) {
        return it.status !== 'completed' && it.status !== 'failed' && it.status !== 'cancelled';
      });
      if (!convQueue.some(function (it) { return it.id === convSelectedItemId; })) {
        convSelectedItemId = convQueue[0] ? convQueue[0].id : null;
      }
      renderConverterQueue();
      renderConverterConfigPanel();
    });
  }

  if ($('convConfigCloseBtn')) {
    $('convConfigCloseBtn').addEventListener('click', function () {
      convSelectedItemId = null;
      renderConverterQueue();
      renderConverterConfigPanel();
    });
  }

  if ($('convInstallFfmpegBtn')) {
    $('convInstallFfmpegBtn').addEventListener('click', function () {
      if (convInstalling || !window.AdabEditsFormatConverter) return;
      convInstalling = true;
      $('convInstallFfmpegBtn').disabled = true;
      $('convInstallProgressWrap').classList.remove('hidden');
      $('convInstallProgressBar').style.width = '4%';
      $('convInstallProgressText').textContent = 'Starting FFmpeg + FFprobe download…';
      window.AdabEditsFormatConverter.installFfmpegTools({
        libraryDir: libraryDir,
        onProgress: function (pct, text) {
          $('convInstallProgressBar').style.width = pct + '%';
          $('convInstallProgressText').textContent = text;
        }
      }).then(function () {
        convInstalling = false;
        $('convInstallFfmpegBtn').disabled = false;
        refreshConverterCapabilities();
      }).catch(function (err) {
        convInstalling = false;
        $('convInstallFfmpegBtn').disabled = false;
        $('convInstallProgressText').textContent = err.message;
        showConverterFeedback(err.message, true);
      });
    });
  }

  (function bindConverterConfigControls() {
    function getSelectedConvItem() {
      return convQueue.find(function (it) { return it.id === convSelectedItemId; });
    }
    var fmtSel = $('convFormatSelect');
    if (fmtSel) {
      fmtSel.addEventListener('change', function () {
        var item = getSelectedConvItem();
        var fc = window.AdabEditsFormatConverter;
        if (!item || !fc) return;
        var fmtDef = getActiveConvFormats().find(function (f) { return f.id === this.value; }, this);
        if (!fmtDef) return;
        item.userCustomized = true;
        item.settings = fc.sanitizeSettingsForFormat(item.settings, fmtDef);
        renderConverterQueue();
        renderConverterConfigPanel();
      });
    }
    var bindSimple = function (id, key, rerenderPanel) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('change', function () {
        var item = getSelectedConvItem();
        if (!item) return;
        item.userCustomized = true;
        item.settings[key] = this.value;
        renderConverterQueue();
        if (rerenderPanel) renderConverterConfigPanel();
      });
    };
    bindSimple('convVideoCodec', 'videoCodec', false);
    bindSimple('convAudioCodec', 'audioCodec', true);
    bindSimple('convResolution', 'resolution', false);
    bindSimple('convFps', 'fps', false);
    bindSimple('convQuality', 'quality', false);
    bindSimple('convAudioBitrate', 'audioBitrate', false);
    bindSimple('convFlacComp', 'compressionLevel', false);
    bindSimple('convSampleRate', 'sampleRate', false);
    bindSimple('convChannels', 'channels', false);
  })();

  $('settingsBtn').addEventListener('click', function () {
    if (settingsOpen) closeSettingsView();
    else openSettingsView();
  });

  if ($('settingsBackBtn')) {
    $('settingsBackBtn').addEventListener('click', closeSettingsView);
  }

  Array.prototype.forEach.call(document.querySelectorAll('#tabDisplayOptions .segOpt'), function (btn) {
    btn.addEventListener('click', function () {
      var mode = btn.dataset.tabMode;
      if (mode !== 'both' && mode !== 'icons' && mode !== 'names') return;
      settings.tabDisplay = mode;
      saveSettings();
      applyTabDisplayMode();
      status('Tab bar updated: ' + (mode === 'icons' ? 'Icons only' : mode === 'names' ? 'Names only' : 'Icons & names'));
    });
  });

  if ($('seqCaptureBtn')) {
    $('seqCaptureBtn').addEventListener('click', captureSelectedSequence);
  }
  if ($('seqBuildBtn')) {
    $('seqBuildBtn').addEventListener('click', openSeqBuilderModal);
  }
  if ($('seqBuilderCloseBtn')) $('seqBuilderCloseBtn').addEventListener('click', closeSeqBuilderModal);
  if ($('seqBuilderCancelBtn')) $('seqBuilderCancelBtn').addEventListener('click', closeSeqBuilderModal);
  if ($('seqBuilderSaveBtn')) $('seqBuilderSaveBtn').addEventListener('click', saveBuiltSequenceFromModal);
  if ($('seqBuilderModal')) {
    $('seqBuilderModal').addEventListener('click', function (ev) {
      if (ev.target === this) closeSeqBuilderModal();
    });
  }

  // Global OS drag-and-drop interception (prevents Chromium/CEP from turning the panel into a media player)
  var assetListEl = $('assetList');

  function hasDraggedFiles(e) {
    if (internalDragActive || !e || !e.dataTransfer) return false;
    var dt = e.dataTransfer;
    if (dt.files && dt.files.length > 0) return true;
    if (dt.types) {
      for (var i = 0; i < dt.types.length; i++) {
        if (dt.types[i] === 'Files' || dt.types[i] === 'application/x-moz-file') return true;
      }
    }
    return false;
  }

  function extractDroppedPaths(e) {
    var out = [];
    var dt = e && e.dataTransfer;
    if (!dt) return out;
    if (dt.files && dt.files.length) {
      for (var i = 0; i < dt.files.length; i++) {
        if (dt.files[i].path) out.push(dt.files[i].path);
      }
    }
    if (!out.length && typeof dt.getData === 'function') {
      var uriList = dt.getData('text/uri-list') || '';
      uriList.split(/\r?\n/).forEach(function (line) {
        var trimmed = line.trim();
        if (!trimmed || trimmed.charAt(0) === '#') return;
        if (trimmed.indexOf('file://') === 0) {
          try {
            var localPath = decodeURIComponent(trimmed.replace(/^file:\/+/, ''));
            if (/^[A-Za-z]:/.test(localPath)) {
              localPath = localPath.replace(/\//g, '\\');
            } else if (trimmed.indexOf('file:///') === 0 && localPath.charAt(0) !== '/') {
              localPath = '/' + localPath;
            }
            out.push(localPath);
          } catch (ignore) {}
        }
      });
    }
    return out;
  }

  function setConverterDropActive(active) {
    var dz = $('convDropZone');
    var ql = $('convQueueList');
    if (dz) dz.classList.toggle('convDropActive', !!active);
    if (ql) ql.classList.toggle('convDropActive', !!active);
  }

  function handleGlobalDragOver(e) {
    if (internalDragActive) return;
    e.preventDefault();
    if (hasDraggedFiles(e)) {
      try { e.dataTransfer.dropEffect = 'copy'; } catch (ignore) {}
      if (!settingsOpen && !historyOpen && kind === 'converter') {
        setConverterDropActive(true);
      } else if (assetListEl) {
        assetListEl.classList.add('drop-active');
      }
    }
  }

  function handleGlobalDrop(e) {
    if (assetListEl) assetListEl.classList.remove('drop-active');
    setConverterDropActive(false);
    if (internalDragActive) {
      internalDragActive = false;
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    var paths = extractDroppedPaths(e);
    if (!settingsOpen && !historyOpen && kind === 'converter') {
      if (paths.length) {
        addConverterFiles(paths, null);
      } else if (!fs && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        addConverterFiles([], e.dataTransfer.files);
      }
      return;
    }

    if (paths.length) {
      addPaths(paths);
    } else if (!fs && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      addBrowserFiles(e.dataTransfer.files);
    }
  }

  window.addEventListener('dragenter', handleGlobalDragOver, true);
  window.addEventListener('dragover', handleGlobalDragOver, true);
  document.addEventListener('dragover', handleGlobalDragOver, true);
  window.addEventListener('dragleave', function (e) {
    if (!e.relatedTarget || e.relatedTarget === document.documentElement) {
      if (assetListEl) assetListEl.classList.remove('drop-active');
      setConverterDropActive(false);
    }
  }, true);
  window.addEventListener('drop', handleGlobalDrop, true);
  document.addEventListener('drop', handleGlobalDrop, true);
  window.addEventListener('dragend', function () {
    internalDragActive = false;
    if (assetListEl) assetListEl.classList.remove('drop-active');
    setConverterDropActive(false);
    if (activeDraggingSequence) {
      var droppedSeq = activeDraggingSequence;
      activeDraggingSequence = null;
      setTimeout(function () {
        var payload = JSON.stringify(droppedSeq);
        cs.evalScript('AdabEditsHost.unpackDroppedNest(' + JSON.stringify(payload) + ', "_adabedits_nest_drop_anchor.wav")', function (raw) {
          if (raw === 'NO_CEP') return;
          try {
            var res = JSON.parse(raw);
            if (res && res.ok) {
              showSeqFeedback(res.message || ('Unpacked "' + droppedSeq.name + '" on drop.'), false);
              status(res.message || ('Unpacked "' + droppedSeq.name + '"'));
            } else if (res && res.error) {
              showSeqFeedback(res.error, true);
              status(res.error);
            }
          } catch (ignore) {}
        });
      }, 180);
    }
  }, true);

  // Stem tab event bindings
  $('stemLibrarySelect').addEventListener('change', function () {
    if (this.value) setStemFile(this.value);
  });
  $('stemBrowseBtn').addEventListener('click', function () {
    pickNativePaths({
      multiple: false,
      folder: false,
      title: 'Choose audio file for stem separation',
      winFilter: 'Audio Files|*.mp3;*.wav;*.flac;*.m4a;*.aac;*.aif;*.aiff;*.ogg|All Files|*.*',
      cepExts: ['mp3', 'wav', 'flac', 'm4a', 'aac', 'aiff', 'ogg'],
      accept: 'audio/*'
    }).then(function (picked) {
      if (picked && picked[0]) {
        $('stemLibrarySelect').value = '';
        setStemFile(picked[0]);
      }
    });
  });
  $('stemInstallerToggleBtn').addEventListener('click', function () {
    $('stemInstallerBox').classList.toggle('hidden');
  });
  $('stemChooseDirBtn').addEventListener('click', function () {
    pickNativePaths({
      multiple: false,
      folder: true,
      title: 'Choose directory to install Demucs + FFmpeg + Models',
      initialDir: getActiveStemEngineDir() || getDefaultStemEngineDir()
    }).then(function (picked) {
      if (picked && picked[0]) {
        $('stemInstallDirInput').value = picked[0];
        settings.customDemucsPath = picked[0];
        saveSettings();
        refreshStemBackend();
        status('Install directory set to: ' + picked[0]);
      }
    });
  });
  $('stemInstallDirInput').addEventListener('change', function () {
    var val = this.value.trim();
    if (val) {
      settings.customDemucsPath = val;
      saveSettings();
      refreshStemBackend();
    }
  });
  $('stemInstallBtn').addEventListener('click', startEngineInstall);
  $('stemInstallCancelBtn').addEventListener('click', function () {
    if (window.AdabEditsStemSeparator) window.AdabEditsStemSeparator.cancelInstall();
    stemInstalling = false;
    $('stemInstallBtn').disabled = false;
    $('stemChooseDirBtn').disabled = false;
    $('stemInstallCancelBtn').classList.add('hidden');
    $('stemInstallProgressText').textContent = 'Installation cancelled.';
    status('Engine installation cancelled');
  });
  $('stemVerifyBtn').addEventListener('click', function () {
    openStemVerifyModal();
  });
  $('stemVerifyCloseBtn').addEventListener('click', closeStemVerifyModal);
  $('stemVerifyCancelBtn').addEventListener('click', closeStemVerifyModal);
  $('stemVerifyModal').addEventListener('click', function (ev) {
    if (ev.target === this) closeStemVerifyModal();
  });
  $('stemVerifyProceedBtn').addEventListener('click', function () {
    var ctx = pendingVerifyContext;
    closeStemVerifyModal();
    if (!ctx) return;
    if (ctx.inspection && ctx.inspection.allValid && ctx.inspection.items.length) {
      settings.customDemucsPath = ctx.installDir;
      saveSettings();
      refreshStemBackend();
      status('All stem engine files verified in ' + ctx.installDir);
      return;
    }
    runEngineInstall(ctx.installDir, ctx.modelPack, false);
  });
  $('stemVerifyCleanBtn').addEventListener('click', function () {
    var ctx = pendingVerifyContext;
    closeStemVerifyModal();
    if (!ctx) return;
    runEngineInstall(ctx.installDir, ctx.modelPack, true);
  });
  $('stemRunBtn').addEventListener('click', runStemSeparation);
  $('stemCancelBtn').addEventListener('click', function () {
    if (window.AdabEditsStemSeparator) window.AdabEditsStemSeparator.killActiveJob();
    stemRunning = false;
    $('stemRunBtn').disabled = false;
    $('stemCancelBtn').classList.add('hidden');
    $('stemProgressText').textContent = 'Cancelled.';
    status('Stem separation cancelled');
  });
  $('stemSaveSelectedBtn').addEventListener('click', saveSelectedStemsToLibrary);
  $('stemPreviewAudio').addEventListener('ended', stopStemPreview);

  // Subtle pointer-reactive specular catchlight & Liquid Glass tooltips
  (function initLiquidGlassPolish() {
    var shell = $('appShell');
    var tipEl = $('lgTooltip');
    var activeTipTarget = null;
    var pointerRaf = null;
    var lastEvent = null;

    if (shell) {
      shell.addEventListener('pointermove', function (ev) {
        lastEvent = ev;
        if (pointerRaf) return;
        pointerRaf = requestAnimationFrame(function () {
          pointerRaf = null;
          if (!lastEvent || !lastEvent.target || typeof lastEvent.target.closest !== 'function') return;
          var card = lastEvent.target.closest('.lgSurface, .asset, .seqCard, .adjustcard');
          if (!card) return;
          var r = card.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            card.style.setProperty('--mx', (((lastEvent.clientX - r.left) / r.width) * 100).toFixed(1) + '%');
            card.style.setProperty('--my', (((lastEvent.clientY - r.top) / r.height) * 100).toFixed(1) + '%');
          }
        });
      });
    }

    function hideTooltip() {
      if (activeTipTarget && activeTipTarget.dataset && activeTipTarget.dataset.lgTitle) {
        activeTipTarget.setAttribute('title', activeTipTarget.dataset.lgTitle);
        delete activeTipTarget.dataset.lgTitle;
      }
      activeTipTarget = null;
      if (tipEl) {
        tipEl.classList.remove('is-visible');
        tipEl.setAttribute('aria-hidden', 'true');
      }
    }

    function showTooltip(target) {
      if (!tipEl || !target) return;
      var text = (target.dataset && target.dataset.lgTitle) || target.getAttribute('title');
      if (!text) return;
      if (activeTipTarget && activeTipTarget !== target) hideTooltip();
      activeTipTarget = target;
      target.dataset.lgTitle = text;
      target.removeAttribute('title');
      tipEl.textContent = text;
      tipEl.setAttribute('aria-hidden', 'false');

      var rect = target.getBoundingClientRect();
      tipEl.classList.add('is-visible');
      var tipW = tipEl.offsetWidth || 120;
      var tipH = tipEl.offsetHeight || 26;
      var left = Math.max(8, Math.min(window.innerWidth - tipW - 8, rect.left + rect.width / 2 - tipW / 2));
      var top = rect.top - tipH - 7;
      if (top < 8) top = rect.bottom + 7;
      tipEl.style.left = Math.round(left) + 'px';
      tipEl.style.top = Math.round(top) + 'px';
    }

    document.addEventListener('mouseover', function (ev) {
      if (!ev.target || typeof ev.target.closest !== 'function') return;
      var btn = ev.target.closest('button[title], .tab[title]');
      if (btn) showTooltip(btn);
    });
    document.addEventListener('mouseout', function (ev) {
      if (!activeTipTarget) return;
      if (!ev.relatedTarget || !activeTipTarget.contains(ev.relatedTarget)) hideTooltip();
    });
    document.addEventListener('mousedown', hideTooltip, true);
    window.addEventListener('scroll', hideTooltip, true);
  })();

  load();
})();
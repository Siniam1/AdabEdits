(function () {
  'use strict';

  var fs = null;
  var path = null;
  var os = null;
  var cp = null;
  var nodeUrl = null;
  var cs = new CSInterface();
  var ls = window.AdabEditsLibraryStore || null;
  var dataFile = null;
  var settingsFile = null;
  var sequencesFile = null;
  var adjustmentsFile = null;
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
      adjustmentsFile = path.join(libraryDir, 'adjustments.json');
      conversionHistoryFile = path.join(libraryDir, 'conversion_history.json');
      processedDir = path.join(libraryDir, 'processed');
      if (!fs.existsSync(libraryDir)) fs.mkdirSync(libraryDir, { recursive: true });
      if (!fs.existsSync(processedDir)) fs.mkdirSync(processedDir, { recursive: true });
    }
  } catch (e) {
    console.error('Node storage initialization failed:', e);
  }

  var assets = [];
  var folders = [];
  var sequences = [];
  var adjustmentLayers = [];
  var conversionHistory = [];
  var libraryPrefs = ls ? ls.defaultPrefs() : {
    sfx: { sortMode: 'date', sortDir: 'desc', customOrder: [] },
    video: { sortMode: 'date', sortDir: 'desc', customOrder: [] }
  };
  var currentFolderByKind = { sfx: null, video: null };
  var editArrangeByKind = { sfx: false, video: false };
  var inlineFolderCreateOpen = false;
  var renamingFolderId = null;
  var pendingDeleteTarget = null;
  var sortMenuOpen = false;
  var draggingArrangeItem = null; // { key, type, id }
  var currentRenderedEntries = [];
  var probingDurationMap = Object.create(null);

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
  var logExpanded = false;

  // Browser-mode in-memory file/blob storage (when running outside CEP Node runtime)
  var browserFileMap = Object.create(null); // assetId -> { file, url, processedUrl }

  // Sequences UI state
  var expandedSeqIds = Object.create(null);
  var renamingSeqId = null;
  var activeDraggingSequence = null;

  // Adjustment Layer Manager UI state
  var expandedAdjIds = Object.create(null);
  var renamingAdjId = null;
  var activeDraggingAdjustment = null;
  var adjDetectedLayers = [];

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
      case 'arrowDown':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>';
      case 'arrowUp':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
      case 'volume':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
      case 'mute':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>';
      case 'fullscreen':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>';
      case 'importBin':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></svg>';
      case 'insertTimeline':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="9" height="4" rx="1"/><rect x="7" y="13" width="10" height="4" rx="1"/><path d="M18 3v18"/></svg>';
      case 'folderOpen':
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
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

  var extKind = (ls && ls.EXT_KIND) || {
    wav: 'sfx', mp3: 'sfx', m4a: 'sfx', aac: 'sfx', aif: 'sfx', aiff: 'sfx', flac: 'sfx', ogg: 'sfx', opus: 'sfx',
    mp4: 'video', mov: 'video', m4v: 'video', avi: 'video', mkv: 'video', wmv: 'video', webm: 'video'
  };

  function syncSectionAccent() {
    var shell = $('appShell');
    if (!shell) return;
    var section = kind;
    if (settingsOpen) section = 'settings';
    else if (historyOpen) section = 'history';
    else if (kind === 'stems' || kind === 'converter') section = 'tools';
    shell.setAttribute('data-section', section);
  }

  function setLogExpanded(expanded) {
    logExpanded = !!expanded;
    var dock = $('floatingBottomDock');
    var cap = $('logCapsule');
    var toggleBtn = $('logToggleBtn');
    var dot = $('logUnreadDot');
    if (dock) dock.classList.toggle('is-log-expanded', logExpanded);
    if (cap) cap.setAttribute('aria-expanded', logExpanded ? 'true' : 'false');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', logExpanded ? 'true' : 'false');
      toggleBtn.title = logExpanded ? 'Collapse activity log' : 'Show activity log';
    }
    if (logExpanded && dot) {
      dot.classList.add('hidden');
    }
  }

  function status(msg) {
    var text = String(msg || '');
    var el = $('status');
    if (el) {
      el.textContent = text;
      el.title = text;
    }
    var dot = $('logUnreadDot');
    if (dot && !logExpanded && text) {
      dot.classList.remove('hidden');
    }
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
      var payload = {
        version: 2,
        assets: assets,
        folders: folders,
        prefs: libraryPrefs
      };
      if (fs && dataFile) {
        writeJsonAtomic(dataFile, payload);
      } else if (window.localStorage) {
        var serializableAssets = assets.filter(function (a) { return !a.browserLocal; });
        window.localStorage.setItem('adabedits_library_v2', JSON.stringify({
          version: 2,
          assets: serializableAssets,
          folders: folders,
          prefs: libraryPrefs
        }));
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

  function saveAdjustments() {
    try {
      if (fs && adjustmentsFile) {
        writeJsonAtomic(adjustmentsFile, adjustmentLayers);
      } else if (window.localStorage) {
        window.localStorage.setItem('adabedits_adjustments_v1', JSON.stringify(adjustmentLayers));
      }
      return true;
    } catch (e) {
      status('Could not save adjustment layers: ' + e.message);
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
    a.folderId = a.folderId ? String(a.folderId) : null;
    a.durationSec = (a.durationSec !== null && a.durationSec !== undefined && isFinite(Number(a.durationSec)) && Number(a.durationSec) > 0)
      ? Number(a.durationSec)
      : null;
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
      warnings: Array.isArray(s.warnings) ? s.warnings.slice() : [],
      clips: clips
    };
  }

  function normalizeAdjustmentLayer(a) {
    if (!a || typeof a !== 'object') return null;
    return {
      id: String(a.id || ('adj_' + Date.now() + Math.random().toString(16).slice(2, 8))),
      name: String(a.name || 'Adjustment Layer'),
      durationSec: Math.max(0.05, Number(a.durationSec) || 5.0),
      created: Number(a.created) || Date.now(),
      components: Array.isArray(a.components) ? a.components : [],
      effectNames: Array.isArray(a.effectNames) ? a.effectNames.filter(Boolean) : [],
      keyframeCount: Math.max(0, Number(a.keyframeCount) || 0),
      warnings: Array.isArray(a.warnings) ? a.warnings.filter(Boolean) : []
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
      var parsed = null;
      if (fs && dataFile && fs.existsSync(dataFile)) {
        parsed = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
      } else if (!fs && window.localStorage) {
        var rawV2 = window.localStorage.getItem('adabedits_library_v2');
        if (rawV2) {
          parsed = JSON.parse(rawV2);
        } else {
          var rawAssets = window.localStorage.getItem('adabedits_assets_v1');
          if (rawAssets) parsed = JSON.parse(rawAssets);
        }
      }

      if (Array.isArray(parsed)) {
        assets = parsed.map(normalizeAsset).filter(Boolean);
        folders = [];
        libraryPrefs = ls ? ls.defaultPrefs() : {
          sfx: { sortMode: 'date', sortDir: 'desc', customOrder: [] },
          video: { sortMode: 'date', sortDir: 'desc', customOrder: [] }
        };
      } else if (parsed && typeof parsed === 'object') {
        assets = Array.isArray(parsed.assets) ? parsed.assets.map(normalizeAsset).filter(Boolean) : [];
        folders = Array.isArray(parsed.folders)
          ? parsed.folders.map(function (f) { return ls ? ls.normalizeFolder(f) : f; }).filter(Boolean)
          : [];
        libraryPrefs = ls ? ls.normalizePrefs(parsed.prefs) : (parsed.prefs || libraryPrefs);
      }
    } catch (e) {
      assets = [];
      folders = [];
      status('Library could not be read: ' + e.message);
    }

    // Validate folder references so orphaned pointers fall back to root cleanly
    var folderIdSet = Object.create(null);
    folders.forEach(function (f) { folderIdSet[f.id] = true; });
    folders.forEach(function (f) {
      if (f.parentId && !folderIdSet[f.parentId]) f.parentId = null;
    });
    assets.forEach(function (a) {
      if (a.folderId && !folderIdSet[a.folderId]) a.folderId = null;
    });
    ['sfx', 'video'].forEach(function (k) {
      if (currentFolderByKind[k] && !folderIdSet[currentFolderByKind[k]]) {
        currentFolderByKind[k] = null;
      }
    });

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

    try {
      if (fs && adjustmentsFile && fs.existsSync(adjustmentsFile)) {
        var parsedAdj = JSON.parse(fs.readFileSync(adjustmentsFile, 'utf8'));
        if (Array.isArray(parsedAdj)) {
          adjustmentLayers = parsedAdj.map(normalizeAdjustmentLayer).filter(Boolean);
        }
      } else if (!fs && window.localStorage) {
        var rawAdj = window.localStorage.getItem('adabedits_adjustments_v1');
        if (rawAdj) {
          var parsedBrowserAdj = JSON.parse(rawAdj);
          if (Array.isArray(parsedBrowserAdj)) {
            adjustmentLayers = parsedBrowserAdj.map(normalizeAdjustmentLayer).filter(Boolean);
          }
        }
      }
    } catch (ignoreAdj) {
      adjustmentLayers = [];
    }

    cleanupUnusedProcessedFiles();
    render();
    refreshStemBackend();
    refreshConverterCapabilities().then(function () {
      if (kind === 'sfx' || kind === 'video') {
        if (libraryPrefs[kind] && ls && ls.sanitizeSortMode(libraryPrefs[kind].sortMode) === 'duration') {
          ensureDurationsForKind(kind);
        }
      }
    });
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

  function formatDurShort(sec) {
    if (!isFinite(Number(sec)) || Number(sec) <= 0) return '';
    var s = Number(sec);
    if (s < 60) return s.toFixed(1) + 's';
    var mins = Math.floor(s / 60);
    var rem = Math.round(s % 60);
    if (rem === 60) { mins++; rem = 0; }
    return mins + ':' + (rem < 10 ? '0' : '') + rem;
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

  function probeAssetDuration(a) {
    if (!a || probingDurationMap[a.id]) return Promise.resolve(null);
    var existing = ls ? ls.getEffectiveDurationSec(a) : null;
    if (existing !== null) return Promise.resolve(existing);

    var target = effectivePath(a);
    if (fs && a.ext === 'wav' && ls && typeof ls.parseWavDurationFromFile === 'function') {
      var wavDur = ls.parseWavDurationFromFile(fs, target);
      if (wavDur && wavDur > 0) {
        a.durationSec = wavDur;
        return Promise.resolve(wavDur);
      }
    }

    probingDurationMap[a.id] = true;
    var finishDur = function (durVal) {
      delete probingDurationMap[a.id];
      if (durVal && isFinite(durVal) && durVal > 0) {
        a.durationSec = Number(durVal);
        save();
        if (kind === a.kind && libraryPrefs[a.kind] && ls && ls.sanitizeSortMode(libraryPrefs[a.kind].sortMode) === 'duration') {
          render();
        }
        return a.durationSec;
      }
      return null;
    };

    var fc = window.AdabEditsFormatConverter;
    if (fs && target && fc && typeof fc.probeFile === 'function' && convCaps && convCaps.ffprobeAvailable) {
      return fc.probeFile({
        filePath: target,
        caps: convCaps,
        customDemucsPath: settings.customDemucsPath,
        libraryDir: libraryDir
      }).then(function (probe) {
        return finishDur(probe && probe.durationSec);
      }).catch(function () {
        delete probingDurationMap[a.id];
        return null;
      });
    }

    // Lock-safe off-DOM media metadata probe that immediately releases element handles
    return new Promise(function (resolve) {
      var url = fileUrl(target, a);
      if (!url) {
        delete probingDurationMap[a.id];
        resolve(null);
        return;
      }
      var el = document.createElement(a.kind === 'video' ? 'video' : 'audio');
      el.preload = 'metadata';
      var done = false;
      var cleanup = function (dur) {
        if (done) return;
        done = true;
        releaseMediaElement(el);
        resolve(finishDur(dur));
      };
      var timer = setTimeout(function () { cleanup(null); }, 4000);
      el.addEventListener('loadedmetadata', function () {
        clearTimeout(timer);
        cleanup(el.duration);
      });
      el.addEventListener('error', function () {
        clearTimeout(timer);
        cleanup(null);
      });
      el.src = url;
    });
  }

  function ensureDurationsForKind(targetKind) {
    var missing = assets.filter(function (a) {
      return a.kind === targetKind && !(ls ? ls.getEffectiveDurationSec(a) : a.durationSec);
    });
    if (!missing.length) return;
    var updatedSync = false;
    var idx = 0;
    function step() {
      if (idx >= missing.length) {
        if (updatedSync) {
          save();
          if (kind === targetKind) render();
        }
        return;
      }
      var item = missing[idx++];
      if (fs && item.ext === 'wav' && ls && typeof ls.parseWavDurationFromFile === 'function') {
        var wd = ls.parseWavDurationFromFile(fs, effectivePath(item));
        if (wd && wd > 0) {
          item.durationSec = wd;
          updatedSync = true;
        }
        step();
        return;
      }
      probeAssetDuration(item).then(function () {
        setTimeout(step, 20);
      });
    }
    step();
  }

  function addOne(p, forcedKind, opts) {
    if (!fs || !path) return null;
    opts = opts || {};
    var ex = path.extname(p).slice(1).toLowerCase();
    var k = forcedKind || extKind[ex];
    if (!k) return null;
    var normTarget = ls ? ls.normPathKey(p) : p.toLowerCase();
    if (assets.some(function (a) { return (ls ? ls.normPathKey(a.path) : a.path.toLowerCase()) === normTarget; })) {
      return null;
    }
    var st = fs.statSync(p);
    var targetFolderId = opts.folderId !== undefined
      ? opts.folderId
      : (currentFolderByKind[k] || null);
    var dur = opts.durationSec || ((ex === 'wav' && ls) ? ls.parseWavDurationFromFile(fs, p) : null);
    var assetObj = {
      id: String(Date.now()) + Math.random().toString(16).slice(2, 10),
      name: path.basename(p, path.extname(p)),
      path: p,
      kind: k,
      ext: ex,
      size: st.size,
      durationSec: dur || null,
      folderId: targetFolderId || null,
      added: Date.now(),
      edits: { inPoint: 0, outPoint: null, gainDb: 0, reverbStrength: 0 },
      processedPath: null
    };
    assets.push(assetObj);
    if (ls && libraryPrefs[k] && opts.prependCustom !== false) {
      libraryPrefs[k].customOrder = ls.prependCustomTokens(
        libraryPrefs[k].customOrder,
        [ls.assetToken(assetObj.id)]
      );
    }
    return k;
  }

  function addBrowserFiles(fileList) {
    if (!fileList || !fileList.length) return 0;
    var stats = { sfx: 0, video: 0 };
    var newTokens = { sfx: [], video: [] };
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
      var assetObj = {
        id: id,
        name: base,
        path: file.name,
        kind: k,
        ext: ex,
        size: file.size || 0,
        durationSec: null,
        folderId: currentFolderByKind[k] || null,
        added: Date.now(),
        browserLocal: true,
        edits: { inPoint: 0, outPoint: null, gainDb: 0, reverbStrength: 0 },
        processedPath: null
      };
      assets.push(assetObj);
      if (ls) newTokens[k].push(ls.assetToken(id));
      probeAssetDuration(assetObj);
      if (k === 'sfx') stats.sfx++;
      else stats.video++;
    }
    if (ls) {
      ['sfx', 'video'].forEach(function (tk) {
        if (newTokens[tk].length && libraryPrefs[tk]) {
          libraryPrefs[tk].customOrder = ls.prependCustomTokens(libraryPrefs[tk].customOrder, newTokens[tk]);
        }
      });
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
      save();
      render();
      status('Added ' + added + ' asset' + (added === 1 ? '' : 's'));
    } else {
      status('No supported audio or video files selected.');
    }
    return added;
  }

  function switchTab(targetKind) {
    kind = targetKind;
    sortMenuOpen = false;
    inlineFolderCreateOpen = false;
    renamingFolderId = null;
    pendingDeleteTarget = null;
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (x) {
      var isAct = x.dataset.kind === targetKind;
      x.classList.toggle('active', isAct);
      x.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });
    updateAllSegmentedLenses();
  }

  function addPaths(paths) {
    if (!fs || !path) return 0;
    var stats = { sfx: 0, video: 0, foldersCreated: 0, skippedDuplicates: 0 };
    var existingPathsSet = Object.create(null);
    assets.forEach(function (a) {
      if (a && a.path) {
        existingPathsSet[ls ? ls.normPathKey(a.path) : a.path.toLowerCase()] = true;
      }
    });

    var newFileTokens = { sfx: [], video: [] };

    paths.forEach(function (p) {
      if (!p) return;
      try {
        var st = fs.statSync(p);
        if (st.isDirectory()) {
          if (ls && typeof ls.importFolderTreeFromDisk === 'function') {
            var planRes = ls.importFolderTreeFromDisk(fs, path, p, {
              folders: folders,
              existingPathsSet: existingPathsSet,
              targetParentByKind: {
                sfx: currentFolderByKind.sfx || null,
                video: currentFolderByKind.video || null
              },
              preferredEmptyKind: kind === 'video' ? 'video' : 'sfx'
            });
            planRes.newAssets.forEach(function (na) {
              assets.push(na);
            });
            ['sfx', 'video'].forEach(function (tk) {
              if (planRes.newRootTokens[tk] && planRes.newRootTokens[tk].length && libraryPrefs[tk]) {
                libraryPrefs[tk].customOrder = ls.prependCustomTokens(
                  libraryPrefs[tk].customOrder,
                  planRes.newRootTokens[tk]
                );
              }
            });
            stats.sfx += planRes.stats.sfx;
            stats.video += planRes.stats.video;
            stats.foldersCreated += planRes.stats.foldersCreated;
            stats.skippedDuplicates += planRes.stats.skippedDuplicates;
          }
        } else if (st.isFile()) {
          var k = addOne(p, null, { prependCustom: false });
          if (k) {
            var lastAsset = assets[assets.length - 1];
            if (lastAsset && ls) newFileTokens[k].push(ls.assetToken(lastAsset.id));
            if (k === 'sfx') stats.sfx++;
            else stats.video++;
          }
        }
      } catch (ignore) {}
    });

    if (ls) {
      ['sfx', 'video'].forEach(function (tk) {
        if (newFileTokens[tk].length && libraryPrefs[tk]) {
          libraryPrefs[tk].customOrder = ls.prependCustomTokens(libraryPrefs[tk].customOrder, newFileTokens[tk]);
        }
      });
    }

    var added = stats.sfx + stats.video;
    if (added > 0 || stats.foldersCreated > 0) {
      // Automatically switch tabs if user added media while viewing another tab
      if (added > 0) {
        if (kind !== 'sfx' && kind !== 'video') {
          switchTab(stats.sfx >= stats.video ? 'sfx' : 'video');
        } else if (kind === 'sfx' && stats.sfx === 0 && stats.video > 0) {
          switchTab('video');
        } else if (kind === 'video' && stats.video === 0 && stats.sfx > 0) {
          switchTab('sfx');
        }
      }
      save();
      if (libraryPrefs[kind] && ls && ls.sanitizeSortMode(libraryPrefs[kind].sortMode) === 'duration') {
        ensureDurationsForKind(kind);
      }
      render();
      var summaryParts = [];
      if (added > 0) summaryParts.push('Added ' + added + ' asset' + (added === 1 ? '' : 's'));
      if (stats.foldersCreated > 0) summaryParts.push(stats.foldersCreated + ' folder' + (stats.foldersCreated === 1 ? '' : 's'));
      if (stats.skippedDuplicates > 0) summaryParts.push(stats.skippedDuplicates + ' duplicate' + (stats.skippedDuplicates === 1 ? '' : 's') + ' skipped');
      status(summaryParts.join(' · '));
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

  function releaseMediaElement(el) {
    if (!el) return;
    try { el.pause(); } catch (ignore) {}
    try { el.currentTime = 0; } catch (ignore2) {}
    try {
      if (el.getAttribute('src') || el.src) {
        el.removeAttribute('src');
        el.load();
      }
    } catch (ignore3) {}
  }

  function releaseMediaHoldersForPaths(pathsToRelease) {
    var normTargets = (pathsToRelease || []).filter(Boolean).map(function (p) {
      return String(p).replace(/\\/g, '/').toLowerCase();
    });
    var els = [$('audioPreview'), $('videoPreview'), $('editorAudio'), $('stemPreviewAudio')];
    var released = false;
    els.forEach(function (el) {
      if (!el) return;
      var curSrc = '';
      try { curSrc = decodeURIComponent(String(el.currentSrc || el.src || '')).replace(/\\/g, '/').toLowerCase(); } catch (ignore) {
        curSrc = String(el.currentSrc || el.src || '').replace(/\\/g, '/').toLowerCase();
      }
      if (!curSrc) return;
      var matches = !normTargets.length || normTargets.some(function (t) {
        return curSrc.indexOf(t) >= 0;
      });
      if (matches) {
        releaseMediaElement(el);
        released = true;
      }
    });
    if (released && previewPlayerState.targetPath) {
      var normPrev = String(previewPlayerState.targetPath).replace(/\\/g, '/').toLowerCase();
      if (!normTargets.length || normTargets.some(function (t) { return normPrev.indexOf(t) >= 0 || t.indexOf(normPrev) >= 0; })) {
        previewPlayerState.token++;
        updatePreviewPlayIcons();
      }
    }
    return released;
  }

  function cleanupUnusedProcessedFiles(preservePath) {
    if (!fs || !path || !processedDir || !fs.existsSync(processedDir)) return;
    var activePaths = Object.create(null);
    assets.forEach(function (a) {
      if (a && a.processedPath) {
        activePaths[String(a.processedPath).replace(/\\/g, '/').toLowerCase()] = true;
      }
    });
    if (preservePath) {
      activePaths[String(preservePath).replace(/\\/g, '/').toLowerCase()] = true;
    }
    try {
      var entries = fs.readdirSync(processedDir);
      entries.forEach(function (name) {
        if (!name || name === '_adabedits_nest_drop_anchor.wav' || name === '_adabedits_adj_drop_anchor.wav') return;
        var full = path.join(processedDir, name);
        var normFull = full.replace(/\\/g, '/').toLowerCase();
        var isTemp = /\.tmp(\.|$)/i.test(name);
        var isOldEdited = /_edited(?:_\d+)?\.wav$/i.test(name) && !activePaths[normFull];
        if (isTemp || isOldEdited) {
          try { fs.unlinkSync(full); } catch (ignore) {}
        }
      });
    } catch (ignoreDir) {}
  }

  var previewPlayerState = {
    token: 0,
    mode: null,
    targetPath: '',
    asset: null,
    peaks: null,
    durationSec: 0,
    waveformFailed: false,
    videoSeeking: false,
    canvasPointerDown: false
  };

  function formatPlayerTime(sec) {
    if (!isFinite(Number(sec)) || Number(sec) < 0) return '0:00';
    var total = Math.floor(Number(sec));
    var m = Math.floor(total / 60);
    var s = total % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function updatePreviewPlayIcons() {
    var aud = $('audioPreview');
    var vid = $('videoPreview');
    var aBtn = $('previewAudioPlayBtn');
    var vBtn = $('previewVideoPlayBtn');
    var aMute = $('previewAudioMuteBtn');
    var vMute = $('previewVideoMuteBtn');
    var vFs = $('previewVideoFsBtn');

    if (aBtn) {
      var aPlaying = !!(aud && !aud.paused && !aud.ended);
      aBtn.innerHTML = svgIcon(aPlaying ? 'pause' : 'play', 13);
      aBtn.setAttribute('aria-label', aPlaying ? 'Pause audio' : 'Play audio');
    }
    if (vBtn) {
      var vPlaying = !!(vid && !vid.paused && !vid.ended);
      vBtn.innerHTML = svgIcon(vPlaying ? 'pause' : 'play', 13);
      vBtn.setAttribute('aria-label', vPlaying ? 'Pause video' : 'Play video');
    }
    if (aMute && aud) {
      aMute.innerHTML = svgIcon(aud.muted || aud.volume === 0 ? 'mute' : 'volume', 13);
    }
    if (vMute && vid) {
      vMute.innerHTML = svgIcon(vid.muted || vid.volume === 0 ? 'mute' : 'volume', 13);
    }
    if (vFs) {
      vFs.innerHTML = svgIcon('fullscreen', 12);
    }
  }

  function drawPreviewWaveform() {
    var c = $('previewWaveCanvas');
    if (!c) return;
    var ctx = c.getContext('2d');
    if (!ctx) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var rect = c.getBoundingClientRect ? c.getBoundingClientRect() : { width: 320, height: 54 };
    var cssW = rect.width > 40 ? rect.width : 320;
    var cssH = rect.height > 20 ? rect.height : 54;
    var targetW = Math.round(cssW * dpr);
    var targetH = Math.round(cssH * dpr);
    if (c.width !== targetW || c.height !== targetH) {
      c.width = targetW;
      c.height = targetH;
    }
    var w = c.width;
    var h = c.height;
    ctx.clearRect(0, 0, w, h);

    var peaks = previewPlayerState.peaks;
    if (!peaks || !peaks.min || !peaks.min.length) return;

    var aud = $('audioPreview');
    var dur = (aud && isFinite(aud.duration) && aud.duration > 0)
      ? aud.duration
      : (previewPlayerState.durationSec || 0);
    var cur = (aud && isFinite(aud.currentTime)) ? aud.currentTime : 0;
    var progress = dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0;
    var playX = progress * w;
    var midY = h / 2;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = Math.max(1, dpr * 0.6);
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();

    var bins = peaks.min.length;
    var step = Math.max(3 * dpr, w / 110);
    var barW = Math.max(1.5 * dpr, step * 0.56);
    ctx.lineCap = 'round';
    ctx.lineWidth = barW;

    for (var bx = barW * 0.5; bx < w; bx += step) {
      var binIdx = Math.min(bins - 1, Math.floor((bx / w) * bins));
      var amp = Math.max(Math.abs(peaks.min[binIdx]), Math.abs(peaks.max[binIdx]));
      var halfBar = Math.max(1.2 * dpr, amp * (midY * 0.86));
      ctx.strokeStyle = bx <= playX ? 'rgba(186, 230, 253, 0.96)' : 'rgba(190, 206, 230, 0.28)';
      ctx.beginPath();
      ctx.moveTo(bx, midY - halfBar);
      ctx.lineTo(bx, midY + halfBar);
      ctx.stroke();
    }

    if (dur > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.lineWidth = Math.max(1.5 * dpr, 1.5);
      ctx.beginPath();
      ctx.moveTo(playX, 0);
      ctx.lineTo(playX, h);
      ctx.stroke();
    }
  }

  function syncPreviewAudioUi() {
    var aud = $('audioPreview');
    if (!aud) return;
    var dur = isFinite(aud.duration) && aud.duration > 0 ? aud.duration : (previewPlayerState.durationSec || 0);
    var cur = isFinite(aud.currentTime) ? aud.currentTime : 0;
    var timeEl = $('previewAudioTime');
    if (timeEl) timeEl.textContent = formatPlayerTime(cur) + ' / ' + formatPlayerTime(dur);

    var seekEl = $('previewAudioSeekFallback');
    if (seekEl && dur > 0) {
      seekEl.max = String(dur);
      seekEl.value = String(Math.min(dur, cur));
      syncSliderFill(seekEl);
    }
    drawPreviewWaveform();
    updatePreviewPlayIcons();
  }

  function syncPreviewVideoUi() {
    var vid = $('videoPreview');
    if (!vid) return;
    var dur = isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
    var cur = isFinite(vid.currentTime) ? vid.currentTime : 0;
    var timeEl = $('previewVideoTime');
    if (timeEl) timeEl.textContent = formatPlayerTime(cur) + ' / ' + formatPlayerTime(dur);

    var seekEl = $('previewVideoSeek');
    if (seekEl && !previewPlayerState.videoSeeking) {
      seekEl.max = String(dur > 0 ? dur : 100);
      seekEl.value = String(dur > 0 ? Math.min(dur, cur) : 0);
      syncSliderFill(seekEl);
    }
    updatePreviewPlayIcons();
  }

  function closePreviewPlayer() {
    previewPlayerState.token++;
    previewPlayerState.mode = null;
    previewPlayerState.targetPath = '';
    previewPlayerState.asset = null;
    previewPlayerState.peaks = null;
    previewPlayerState.durationSec = 0;
    previewPlayerState.waveformFailed = false;
    previewPlayerState.videoSeeking = false;
    previewPlayerState.canvasPointerDown = false;

    try {
      var fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (fsEl && (fsEl.id === 'previewVideoStage' || fsEl.id === 'videoPreview')) {
        if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      }
    } catch (ignoreFs) {}

    releaseMediaElement($('audioPreview'));
    releaseMediaElement($('videoPreview'));
    var waveCanvas = $('previewWaveCanvas');
    if (waveCanvas) {
      var ctx = waveCanvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, waveCanvas.width, waveCanvas.height);
    }
    closeSheet($('preview'));
  }

  function openPreviewPlayer(item) {
    if (!item) return;
    if (typeof stopStemPreview === 'function') stopStemPreview();

    var token = ++previewPlayerState.token;
    var aud = $('audioPreview');
    var vid = $('videoPreview');
    releaseMediaElement(aud);
    releaseMediaElement(vid);

    var targetPath = item.edits ? effectivePath(item) : (item.path || '');
    var ext = String(item.ext || (path && targetPath ? path.extname(targetPath).slice(1) : '') || '').toLowerCase();
    var isVid = item.kind === 'video' || extKind[ext] === 'video' || ['mp4', 'mov', 'mkv', 'avi', 'webm', 'wmv'].indexOf(ext) >= 0;

    if (fs && targetPath && !/^blob:|https?:|^\/api\//i.test(targetPath) && item.processedPath !== 'browser-edited' && !fs.existsSync(targetPath)) {
      status('Media file not found on disk: ' + targetPath);
      return;
    }

    previewPlayerState.mode = isVid ? 'video' : 'sfx';
    previewPlayerState.targetPath = targetPath;
    previewPlayerState.asset = item;
    previewPlayerState.peaks = null;
    previewPlayerState.durationSec = Number(item.durationSec || (item.processed && item.processed.duration) || 0) || 0;
    previewPlayerState.waveformFailed = false;

    openSheet($('preview'));
    $('previewName').textContent = item.name || (path && targetPath ? path.basename(targetPath) : 'Preview');
    if ($('previewMetaSub')) {
      var metaParts = [];
      if (ext) metaParts.push(ext.toUpperCase());
      if (item.size) metaParts.push(humanSize(item.size));
      if (!isVid && item.processedPath) metaParts.push('Edited');
      $('previewMetaSub').textContent = metaParts.join(' · ');
    }

    var url = item.url || fileUrl(targetPath, item.id ? item : null);
    if (url && !/^blob:/i.test(url) && !/^\/api\//i.test(url)) {
      url += (url.indexOf('?') >= 0 ? '&' : '?') + 'v=' + Date.now();
    }

    var audWrap = $('previewAudioWrap');
    var vidWrap = $('previewVideoWrap');
    if (isVid) {
      if (audWrap) audWrap.classList.add('hidden');
      if (vidWrap) vidWrap.classList.remove('hidden');
      if ($('previewVideoError')) {
        $('previewVideoError').classList.add('hidden');
        $('previewVideoError').textContent = '';
      }
      if ($('previewVideoVol') && vid) {
        $('previewVideoVol').value = String(vid.volume);
        syncSliderFill($('previewVideoVol'));
      }
      if ($('previewVideoSeek')) {
        $('previewVideoSeek').value = '0';
        syncSliderFill($('previewVideoSeek'));
      }
      vid.src = url;
      vid.load();
      syncPreviewVideoUi();
      return;
    }

    if (vidWrap) vidWrap.classList.add('hidden');
    if (audWrap) audWrap.classList.remove('hidden');
    if ($('previewAudioError')) {
      $('previewAudioError').classList.add('hidden');
      $('previewAudioError').textContent = '';
    }
    if ($('previewWaveFallback')) $('previewWaveFallback').classList.add('hidden');
    if ($('previewWaveCanvas')) $('previewWaveCanvas').classList.remove('hidden');
    if ($('previewAudioStatus')) $('previewAudioStatus').textContent = 'Decoding waveform…';
    if ($('previewAudioVol') && aud) {
      $('previewAudioVol').value = String(aud.volume);
      syncSliderFill($('previewAudioVol'));
    }

    drawPreviewWaveform();
    aud.src = url;
    aud.load();
    syncPreviewAudioUi();

    if (!window.AdabEditsAudioDecoder) {
      previewPlayerState.waveformFailed = true;
      if ($('previewWaveCanvas')) $('previewWaveCanvas').classList.add('hidden');
      if ($('previewWaveFallback')) $('previewWaveFallback').classList.remove('hidden');
      if ($('previewAudioStatus')) $('previewAudioStatus').textContent = 'Seek slider ready';
      return;
    }

    var loadBytesPromise = null;
    if (item.id && browserFileMap[item.id]) {
      if (item.processedPath === 'browser-edited' && browserFileMap[item.id].processedUrl) {
        loadBytesPromise = fetch(browserFileMap[item.id].processedUrl).then(function (r) { return r.arrayBuffer(); }).then(function (ab) { return new Uint8Array(ab); });
      } else if (browserFileMap[item.id].file) {
        loadBytesPromise = browserFileMap[item.id].file.arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
      }
    } else if (/^(blob:|https?:|\/api\/)/i.test(url)) {
      loadBytesPromise = fetch(url).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.arrayBuffer();
      }).then(function (ab) { return new Uint8Array(ab); });
    }

    Promise.resolve(loadBytesPromise).then(function (bytesOpt) {
      if (previewPlayerState.token !== token) return null;
      return window.AdabEditsAudioDecoder.decodeAudioFile({
        filePath: targetPath,
        ext: ext,
        bytes: bytesOpt || null,
        audioContext: getAudioCtx(),
        ffmpegBin: (stemBackend && stemBackend.ffmpegBin) || (convCaps && convCaps.ffmpegBin)
      });
    }).then(function (decoded) {
      if (!decoded || previewPlayerState.token !== token) return;
      previewPlayerState.peaks = window.AdabEditsAudioDecoder.computeWaveformPeaks(decoded.channels, 140);
      previewPlayerState.durationSec = decoded.duration || previewPlayerState.durationSec;
      if ($('previewWaveFallback')) $('previewWaveFallback').classList.add('hidden');
      if ($('previewWaveCanvas')) $('previewWaveCanvas').classList.remove('hidden');
      if ($('previewAudioStatus')) {
        $('previewAudioStatus').textContent = decoded.duration.toFixed(2) + 's · ' + decoded.numberOfChannels + 'ch · ' + Math.round(decoded.sampleRate / 100) / 10 + ' kHz';
      }
      syncPreviewAudioUi();
    }).catch(function () {
      if (previewPlayerState.token !== token) return;
      previewPlayerState.waveformFailed = true;
      if ($('previewWaveCanvas')) $('previewWaveCanvas').classList.add('hidden');
      if ($('previewWaveFallback')) $('previewWaveFallback').classList.remove('hidden');
      if ($('previewAudioStatus')) $('previewAudioStatus').textContent = 'Seek slider ready (waveform unavailable for this codec)';
      syncPreviewAudioUi();
    });
  }

  function preview(a) {
    openPreviewPlayer(a);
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

  function ensureAnchorWavFile(fileName) {
    if (!fs || !processedDir || !window.AdabEditsAudioDecoder) return '';
    var anchorPath = path.join(processedDir, fileName);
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

  function ensureNestAnchorFile() {
    return ensureAnchorWavFile('_adabedits_nest_drop_anchor.wav');
  }

  function ensureAdjAnchorFile() {
    return ensureAnchorWavFile('_adabedits_adj_drop_anchor.wav');
  }

  function formatTrackBadge(clip) {
    var badge = '';
    if (clip.hasVideo && clip.hasAudio) {
      var vNum = (Number(clip.relVideoTrack) || 0) + 1;
      var aNum = (Number(clip.relAudioTrack) || 0) + 1;
      badge = 'V' + vNum + '+A' + aNum;
    } else if (clip.hasVideo) {
      badge = 'V' + ((Number(clip.relVideoTrack) || 0) + 1);
    } else {
      badge = 'A' + ((Number(clip.relAudioTrack) || 0) + 1);
    }
    if (clip.isAdjustmentLayer) badge += ' ADJ';
    return badge;
  }

  function summarizeClipEffects(clip) {
    var names = [];
    var kfTotal = 0;
    var collect = function (comps) {
      if (!Array.isArray(comps)) return;
      comps.forEach(function (c) {
        if (!c) return;
        if (!c.intrinsic && c.displayName) names.push(c.displayName);
        if (Array.isArray(c.properties)) {
          c.properties.forEach(function (p) {
            if (p && Array.isArray(p.keyframes)) kfTotal += p.keyframes.length;
          });
        }
      });
    };
    collect(clip.videoComponents);
    collect(clip.audioComponents);
    var parts = [];
    if (names.length) {
      parts.push(names.slice(0, 2).join(', ') + (names.length > 2 ? (' +' + (names.length - 2)) : ''));
    }
    if (kfTotal > 0) {
      parts.push(kfTotal + ' kf');
    }
    return parts.join(' · ');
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
          var fullMsg = res.message || ('Unpacked ' + seq.name);
          if (res.warnings && res.warnings.length) {
            fullMsg += ' Note: ' + res.warnings[0];
          }
          showSeqFeedback(fullMsg, false);
          status(fullMsg);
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
          var fxSum = summarizeClipEffects(c);
          cMeta.textContent = '@' + (Number(c.offsetSec) || 0).toFixed(2) + 's · ' + (Number(c.durationSec) || 0).toFixed(2) + 's' +
            (fxSum ? (' · ' + fxSum) : '');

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
        warnings: res.warnings || [],
        clips: res.clips
      });
      sequences.unshift(newSeq);
      expandedSeqIds[newSeq.id] = true;
      saveSequences();
      renderSequences();
      var okMsg = 'Saved "' + newSeq.name + '" (' + newSeq.clips.length + ' clip' + (newSeq.clips.length === 1 ? '' : 's') + '). Drag onto timeline or click ▶ to unpack.';
      if (res.warnings && res.warnings.length) {
        okMsg += ' Note: ' + res.warnings[0];
      }
      showSeqFeedback(okMsg, false);
      status(okMsg);
    });
  }

  // ==================== ADJUSTMENT LAYER MANAGER ====================

  function showAdjFeedback(msg, isErr) {
    var el = $('adjFeedback');
    if (!el) return;
    if (!msg) {
      el.className = 'feedbackBanner hidden';
      el.textContent = '';
      return;
    }
    el.className = 'feedbackBanner ' + (isErr ? 'is-err' : 'is-ok');
    el.textContent = msg;
  }

  function showAdjModalFeedback(msg, isErr) {
    var el = $('adjImportFeedback');
    if (!el) return;
    if (!msg) {
      el.className = 'feedbackBanner hidden';
      el.textContent = '';
      return;
    }
    el.className = 'feedbackBanner ' + (isErr ? 'is-err' : 'is-ok');
    el.textContent = msg;
  }

  function insertSavedAdjustmentAtPlayhead(adj) {
    if (!adj) return;
    showAdjFeedback('', false);
    var payload = JSON.stringify(adj);
    var tpl = settings.adjustmentTemplatePath || '';
    cs.evalScript(
      'AdabEditsHost.insertSavedAdjustmentLayer(' + JSON.stringify(payload) + ', ' + JSON.stringify(tpl) + ', null)',
      function (raw) {
        if (raw === 'NO_CEP') {
          var msg = 'Open inside Adobe Premiere Pro to insert "' + adj.name + '" at the playhead.';
          showAdjFeedback(msg, true);
          status(msg);
          return;
        }
        try {
          var res = JSON.parse(raw);
          if (res && res.ok) {
            showAdjFeedback(res.message || ('Inserted ' + adj.name), false);
            status(res.message || ('Inserted ' + adj.name));
          } else {
            var errMsg = (res && res.error) || raw || 'Failed to insert Adjustment Layer.';
            showAdjFeedback(errMsg, true);
            status(errMsg);
          }
        } catch (e) {
          showAdjFeedback(raw || 'Adjustment Layer command sent.', false);
          status(raw || 'Adjustment Layer command sent.');
        }
      }
    );
  }

  function closeAdjImportModal() {
    var modal = $('adjImportModal');
    if (modal) closeSheet(modal);
    showAdjModalFeedback('', false);
  }

  function renderAdjImportModalList() {
    var listEl = $('adjImportList');
    var saveBtn = $('adjModalSaveBtn');
    if (!listEl) return;
    listEl.innerHTML = '';

    var checkedCount = adjDetectedLayers.filter(function (l) { return l.checked; }).length;
    if (saveBtn) {
      saveBtn.disabled = checkedCount === 0;
      saveBtn.textContent = 'Save Selected' + (checkedCount > 0 ? (' (' + checkedCount + ')') : '');
    }

    if (!adjDetectedLayers.length) return;

    adjDetectedLayers.forEach(function (layer, idx) {
      var row = document.createElement('div');
      row.className = 'timelineClipRow' + (layer.checked ? ' is-checked' : '');

      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'stemCheck';
      cb.checked = !!layer.checked;
      cb.addEventListener('change', function () {
        layer.checked = !!this.checked;
        row.classList.toggle('is-checked', layer.checked);
        var cnt = adjDetectedLayers.filter(function (l) { return l.checked; }).length;
        if (saveBtn) {
          saveBtn.disabled = cnt === 0;
          saveBtn.textContent = 'Save Selected' + (cnt > 0 ? (' (' + cnt + ')') : '');
        }
      });

      var body = document.createElement('div');
      body.className = 'timelineClipBody';

      var head = document.createElement('div');
      head.className = 'timelineClipHead';

      var nameInp = document.createElement('input');
      nameInp.type = 'text';
      nameInp.className = 'seqRenameInput';
      nameInp.value = layer.customName || layer.clipName || ('Adjustment Layer ' + (idx + 1));
      nameInp.setAttribute('aria-label', 'Saved adjustment layer name');
      nameInp.addEventListener('input', function () {
        layer.customName = this.value;
      });

      var durTag = document.createElement('span');
      durTag.className = 'timelineDestTag tabular';
      durTag.textContent = (Number(layer.durationSec) || 5).toFixed(2) + 's · V' + ((Number(layer.trackIndex) || 0) + 1);

      head.appendChild(nameInp);
      head.appendChild(durTag);
      body.appendChild(head);

      var fxParts = [];
      if (layer.effectNames && layer.effectNames.length) {
        fxParts.push(layer.effectNames.join(', '));
      } else {
        fxParts.push('Transform / Intrinsic properties');
      }
      if (layer.keyframeCount > 0) {
        fxParts.push(layer.keyframeCount + ' keyframe' + (layer.keyframeCount === 1 ? '' : 's'));
      }
      var det = document.createElement('div');
      det.className = 'timelineClipDetail';
      det.textContent = fxParts.join(' · ');
      body.appendChild(det);

      if (layer.warnings && layer.warnings.length) {
        var warn = document.createElement('div');
        warn.className = 'timelineClipReason';
        warn.textContent = layer.warnings[0];
        body.appendChild(warn);
      }

      row.appendChild(cb);
      row.appendChild(body);
      listEl.appendChild(row);
    });
  }

  function openAdjImportModal() {
    var modal = $('adjImportModal');
    var listEl = $('adjImportList');
    if (!modal || !listEl) return;

    adjDetectedLayers = [];
    showAdjModalFeedback('', false);
    listEl.innerHTML = '<div class="historyEmpty">Reading selected Adjustment Layers from Premiere timeline…</div>';
    if ($('adjModalSaveBtn')) $('adjModalSaveBtn').disabled = true;
    openSheet(modal);
    status('Reading selected Adjustment Layers from timeline…');

    cs.evalScript('AdabEditsHost.inspectSelectedAdjustmentLayers()', function (raw) {
      if (raw === 'NO_CEP') {
        var noMsg = 'Premiere Pro CEP is not connected here. Open AdabEdits inside Adobe Premiere Pro with an Adjustment Layer selected on the timeline.';
        listEl.innerHTML = '<div class="historyEmpty">' + noMsg + '</div>';
        showAdjModalFeedback(noMsg, true);
        status(noMsg);
        return;
      }
      var res = null;
      try { res = JSON.parse(raw); } catch (ignore) {}
      if (!res || !res.ok || !Array.isArray(res.layers) || !res.layers.length) {
        var errMsg = (res && res.error) || 'No selected Adjustment Layer found on the active timeline.';
        listEl.innerHTML = '<div class="historyEmpty">' + errMsg.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</div>';
        showAdjModalFeedback(errMsg, true);
        status(errMsg);
        return;
      }

      adjDetectedLayers = res.layers.map(function (l, idx) {
        var baseName = (l.clipName && !/^adjustment layer$/i.test(l.clipName))
          ? l.clipName
          : ((l.effectNames && l.effectNames.length) ? l.effectNames[0] : ('Adjustment Preset ' + (adjustmentLayers.length + idx + 1)));
        return Object.assign({}, l, { checked: true, customName: baseName });
      });
      renderAdjImportModalList();
      status('Found ' + adjDetectedLayers.length + ' selected Adjustment Layer' + (adjDetectedLayers.length === 1 ? '' : 's'));
    });
  }

  function confirmSaveAdjImportModal() {
    var chosen = adjDetectedLayers.filter(function (l) { return l.checked; });
    if (!chosen.length) return;

    var added = 0;
    chosen.forEach(function (l) {
      var item = normalizeAdjustmentLayer({
        id: 'adj_' + Date.now() + '_' + Math.random().toString(16).slice(2, 7),
        name: (l.customName || l.clipName || 'Adjustment Preset').trim(),
        durationSec: l.durationSec,
        created: Date.now(),
        components: l.components || [],
        effectNames: l.effectNames || [],
        keyframeCount: l.keyframeCount || 0,
        warnings: l.warnings || []
      });
      if (item) {
        adjustmentLayers.unshift(item);
        expandedAdjIds[item.id] = true;
        added++;
      }
    });

    if (added > 0) {
      saveAdjustments();
      closeAdjImportModal();
      renderAdjustmentsView();
      var okMsg = 'Saved ' + added + ' Adjustment Layer preset' + (added === 1 ? '' : 's') + ' to your library.';
      showAdjFeedback(okMsg, false);
      status(okMsg);
    }
  }

  function renderAdjustmentsView() {
    var tplBar = $('adjTemplateInfo');
    var listEl = $('adjustmentsList');
    if (tplBar) {
      tplBar.innerHTML = '';
      var span = document.createElement('span');
      span.textContent = settings.adjustmentTemplatePath
        ? ('Template: ' + settings.adjustmentTemplatePath)
        : 'Uses active project Adjustment Layer or linked .prproj template.';
      tplBar.appendChild(span);
      if (settings.adjustmentTemplatePath) {
        var clr = document.createElement('button');
        clr.type = 'button';
        clr.className = 'textbtn';
        clr.textContent = 'Clear';
        clr.onclick = function () {
          settings.adjustmentTemplatePath = '';
          saveSettings();
          renderAdjustmentsView();
          status('Cleared Adjustment Layer template link.');
        };
        tplBar.appendChild(clr);
      }
    }

    if (!listEl) return;
    var q = $('search') ? $('search').value.trim().toLowerCase() : '';
    var filtered = adjustmentLayers.filter(function (a) {
      if (!q) return true;
      if (a.name.toLowerCase().indexOf(q) >= 0) return true;
      return (a.effectNames || []).some(function (n) { return n.toLowerCase().indexOf(q) >= 0; });
    });

    if (!filtered.length) {
      listEl.innerHTML =
        '<div class="empty">' +
          '<div class="emptyicon">' + svgIcon('sliders', 17) + '</div>' +
          '<strong>' + (adjustmentLayers.length ? 'No matching adjustment layers' : 'No saved adjustment layers yet') + '</strong>' +
          '<span>' + (adjustmentLayers.length
            ? 'Clear your search query to view all saved adjustment layers.'
            : 'Select an Adjustment Layer with effects on your Premiere timeline and click Import from Timeline, or use Insert blank.') + '</span>' +
        '</div>';
      return;
    }

    listEl.innerHTML = '';
    filtered.forEach(function (adj) {
      var card = document.createElement('div');
      card.className = 'seqCard';

      var top = document.createElement('div');
      top.className = 'seqCardTop';
      top.draggable = renamingAdjId !== adj.id;
      top.title = 'Drag onto Premiere timeline to insert this Adjustment Layer';

      top.addEventListener('dragstart', function (ev) {
        if (renamingAdjId === adj.id || !ev.dataTransfer) {
          ev.preventDefault();
          return;
        }
        internalDragActive = true;
        activeDraggingAdjustment = adj;
        ev.dataTransfer.effectAllowed = 'copy';
        var anchorPath = ensureAdjAnchorFile();
        if (anchorPath) {
          ev.dataTransfer.setData('com.adobe.cep.dnd.file.0', anchorPath);
          ev.dataTransfer.setData('text/plain', anchorPath);
        } else {
          ev.dataTransfer.setData('text/plain', adj.name);
        }
        status('Dragging "' + adj.name + '" — drop onto Premiere timeline');
      });

      var th = document.createElement('div');
      th.className = 'thumb adjThumb';
      th.innerHTML = svgIcon('sliders', 15);

      var meta = document.createElement('div');
      meta.className = 'meta';

      if (renamingAdjId === adj.id) {
        var rRow = document.createElement('div');
        rRow.className = 'seqRenameRow';
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'seqRenameInput';
        inp.value = adj.name;
        inp.setAttribute('aria-label', 'Adjustment layer name');

        var saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'smallbtn';
        saveBtn.innerHTML = svgIcon('check', 12);

        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'smallbtn';
        cancelBtn.innerHTML = svgIcon('close', 12);

        var commit = function () {
          var next = inp.value.trim();
          if (next) {
            adj.name = next;
            saveAdjustments();
            status('Renamed adjustment layer to "' + next + '"');
          }
          renamingAdjId = null;
          renderAdjustmentsView();
        };

        saveBtn.onclick = function (e) { e.stopPropagation(); commit(); };
        cancelBtn.onclick = function (e) { e.stopPropagation(); renamingAdjId = null; renderAdjustmentsView(); };
        inp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); commit(); }
          if (e.key === 'Escape') { e.preventDefault(); renamingAdjId = null; renderAdjustmentsView(); }
        });
        inp.addEventListener('click', function (e) { e.stopPropagation(); });

        rRow.appendChild(inp);
        rRow.appendChild(saveBtn);
        rRow.appendChild(cancelBtn);
        meta.appendChild(rRow);
        setTimeout(function () { inp.focus(); inp.select(); }, 0);
      } else {
        var nm = document.createElement('div');
        nm.className = 'name';
        nm.textContent = adj.name;
        nm.title = 'Double-click to rename';
        nm.addEventListener('dblclick', function (e) {
          e.stopPropagation();
          renamingAdjId = adj.id;
          renderAdjustmentsView();
        });

        var dt = document.createElement('div');
        dt.className = 'detail';
        var fxLabel = adj.effectNames && adj.effectNames.length
          ? adj.effectNames.slice(0, 3).join(', ') + (adj.effectNames.length > 3 ? (' +' + (adj.effectNames.length - 3)) : '')
          : 'Intrinsic Transform / Opacity';
        dt.textContent = (Number(adj.durationSec) || 5).toFixed(2) + 's · ' + fxLabel +
          (adj.keyframeCount > 0 ? (' · ' + adj.keyframeCount + ' kf') : '');

        meta.appendChild(nm);
        meta.appendChild(dt);
      }

      var actions = document.createElement('div');
      actions.className = 'assetActions';

      var infoBtn = document.createElement('button');
      infoBtn.type = 'button';
      infoBtn.className = 'smallbtn' + (expandedAdjIds[adj.id] ? ' active' : '');
      infoBtn.title = expandedAdjIds[adj.id] ? 'Hide effect details' : 'Inspect effects & properties';
      infoBtn.innerHTML =
        '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">' +
          '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>' +
        '</svg>';
      infoBtn.onclick = function (e) {
        e.stopPropagation();
        expandedAdjIds[adj.id] = !expandedAdjIds[adj.id];
        renderAdjustmentsView();
      };

      var renBtn = document.createElement('button');
      renBtn.type = 'button';
      renBtn.className = 'smallbtn';
      renBtn.title = 'Rename';
      renBtn.setAttribute('aria-label', 'Rename adjustment layer');
      renBtn.innerHTML = svgIcon('edit', 12);
      renBtn.onclick = function (e) {
        e.stopPropagation();
        renamingAdjId = (renamingAdjId === adj.id) ? null : adj.id;
        renderAdjustmentsView();
      };

      var insBtn = document.createElement('button');
      insBtn.type = 'button';
      insBtn.className = 'smallbtn';
      insBtn.title = 'Insert at playhead';
      insBtn.setAttribute('aria-label', 'Insert at playhead');
      insBtn.innerHTML = svgIcon('play', 11);
      insBtn.onclick = function (e) {
        e.stopPropagation();
        insertSavedAdjustmentAtPlayhead(adj);
      };

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'smallbtn';
      delBtn.title = 'Remove preset';
      delBtn.setAttribute('aria-label', 'Remove preset');
      delBtn.innerHTML = svgIcon('close', 12);
      delBtn.onclick = function (e) {
        e.stopPropagation();
        adjustmentLayers = adjustmentLayers.filter(function (x) { return x.id !== adj.id; });
        delete expandedAdjIds[adj.id];
        if (renamingAdjId === adj.id) renamingAdjId = null;
        saveAdjustments();
        renderAdjustmentsView();
        status('Removed Adjustment Layer preset "' + adj.name + '"');
      };

      actions.appendChild(infoBtn);
      actions.appendChild(renBtn);
      actions.appendChild(insBtn);
      actions.appendChild(delBtn);

      top.appendChild(th);
      top.appendChild(meta);
      top.appendChild(actions);
      card.appendChild(top);

      if (expandedAdjIds[adj.id]) {
        var drawer = document.createElement('div');
        drawer.className = 'seqReviewDrawer';

        var rHead = document.createElement('div');
        rHead.className = 'seqReviewHeader';
        rHead.innerHTML = '<span>Captured Effect Controls (' + (adj.components ? adj.components.length : 0) + ')</span><span>' + (Number(adj.durationSec) || 5).toFixed(2) + 's duration</span>';
        drawer.appendChild(rHead);

        (adj.components || []).forEach(function (comp) {
          var eRow = document.createElement('div');
          eRow.className = 'adjEffectRow';
          var eName = document.createElement('span');
          eName.className = 'adjEffectName';
          eName.textContent = (comp.displayName || comp.matchName || 'Effect') + (comp.intrinsic ? ' (Intrinsic)' : '');

          var kfCount = 0;
          var pCount = Array.isArray(comp.properties) ? comp.properties.length : 0;
          if (Array.isArray(comp.properties)) {
            comp.properties.forEach(function (p) {
              if (p && Array.isArray(p.keyframes)) kfCount += p.keyframes.length;
            });
          }
          var eMeta = document.createElement('span');
          eMeta.className = 'adjEffectMeta';
          eMeta.textContent = pCount + ' param' + (pCount === 1 ? '' : 's') + (kfCount > 0 ? (' · ' + kfCount + ' kf') : '');
          eRow.appendChild(eName);
          eRow.appendChild(eMeta);
          drawer.appendChild(eRow);
        });

        if (adj.warnings && adj.warnings.length) {
          var wBox = document.createElement('div');
          wBox.className = 'adjWarningBanner';
          wBox.textContent = 'Premiere ExtendScript note: ' + adj.warnings[0];
          drawer.appendChild(wBox);
        }

        card.appendChild(drawer);
      }

      listEl.appendChild(card);
    });
  }

  // ==================== LIBRARY FOLDERS, EDIT ARRANGE & SORTING ====================

  function showInlineFolderError(msg) {
    var el = $('inlineFolderError');
    if (!el) return;
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.classList.remove('hidden');
    el.textContent = msg;
  }

  function closeInlineFolderCreate() {
    inlineFolderCreateOpen = false;
    showInlineFolderError('');
    var wrap = $('inlineFolderCreate');
    if (wrap) wrap.classList.add('hidden');
  }

  function openInlineFolderCreate() {
    if (kind !== 'sfx' && kind !== 'video') return;
    sortMenuOpen = false;
    inlineFolderCreateOpen = true;
    showInlineFolderError('');
    var wrap = $('inlineFolderCreate');
    var inp = $('newFolderNameInput');
    if (wrap) wrap.classList.remove('hidden');
    if (inp) {
      inp.value = '';
      setTimeout(function () { inp.focus(); }, 0);
    }
  }

  function createFolderInActiveTab(rawName) {
    if (kind !== 'sfx' && kind !== 'video') return false;
    var parentId = currentFolderByKind[kind] || null;
    if (ls) {
      var check = ls.validateFolderName(rawName, folders, kind, parentId, null);
      if (!check.ok) {
        showInlineFolderError(check.error);
        return false;
      }
      var rec = ls.normalizeFolder({
        id: ls.makeId('fld_'),
        name: check.name,
        kind: kind,
        parentId: parentId,
        created: Date.now()
      });
      folders.push(rec);
      libraryPrefs[kind].customOrder = ls.prependCustomTokens(
        libraryPrefs[kind].customOrder,
        [ls.folderToken(rec.id)]
      );
      closeInlineFolderCreate();
      save();
      render();
      status('Created folder "' + rec.name + '"');
      return true;
    }
    return false;
  }

  function renameLibraryFolder(folderId, nextName) {
    var folder = folders.find(function (f) { return f.id === folderId; });
    if (!folder || !ls) return { ok: false };
    var check = ls.validateFolderName(nextName, folders, folder.kind, folder.parentId, folder.id);
    if (!check.ok) {
      showInlineFolderError(check.error);
      status(check.error);
      return check;
    }
    showInlineFolderError('');
    folder.name = check.name;
    save();
    status('Renamed folder to "' + check.name + '"');
    return { ok: true };
  }

  function deleteLibraryFolder(folderId, mode) {
    var folder = folders.find(function (f) { return f.id === folderId; });
    if (!folder || !ls) return;
    var targetKind = folder.kind;
    var parentId = folder.parentId || null;

    if (mode === 'keep') {
      folders.forEach(function (f) {
        if (f.parentId === folderId) f.parentId = parentId;
      });
      assets.forEach(function (a) {
        if (a.folderId === folderId) a.folderId = parentId;
      });
      folders = folders.filter(function (f) { return f.id !== folderId; });
      var rmSet = Object.create(null);
      rmSet[ls.folderToken(folderId)] = true;
      libraryPrefs[targetKind].customOrder = ls.removeCustomTokens(libraryPrefs[targetKind].customOrder, rmSet);
      if (currentFolderByKind[targetKind] === folderId) {
        currentFolderByKind[targetKind] = parentId;
      }
      status('Deleted folder "' + folder.name + '" and moved contents cleanly.');
    } else {
      var stats = ls.countFolderContents(folders, assets, folderId);
      var rmAllSet = Object.create(null);
      stats.allFolderIds.forEach(function (fid) { rmAllSet[ls.folderToken(fid)] = true; });
      var removedProcessed = [];
      assets.forEach(function (a) {
        if (a.folderId && stats.folderIdSet[a.folderId]) {
          rmAllSet[ls.assetToken(a.id)] = true;
          if (a.processedPath) removedProcessed.push(a.processedPath);
        }
      });
      if (removedProcessed.length) releaseMediaHoldersForPaths(removedProcessed);
      assets = assets.filter(function (a) {
        return !(a.folderId && stats.folderIdSet[a.folderId]);
      });
      folders = folders.filter(function (f) {
        return !stats.folderIdSet[f.id];
      });
      libraryPrefs[targetKind].customOrder = ls.removeCustomTokens(libraryPrefs[targetKind].customOrder, rmAllSet);
      if (currentFolderByKind[targetKind] && stats.folderIdSet[currentFolderByKind[targetKind]]) {
        currentFolderByKind[targetKind] = parentId;
      }
      cleanupUnusedProcessedFiles();
      status('Removed folder "' + folder.name + '" and its contents from library (disk files kept).');
    }

    pendingDeleteTarget = null;
    if (renamingFolderId === folderId) renamingFolderId = null;
    save();
    render();
  }

  function deleteLibraryAsset(assetId) {
    var asset = assets.find(function (x) { return x.id === assetId; });
    if (!asset) return;
    if (previewPlayerState.asset && previewPlayerState.asset.id === asset.id) {
      closePreviewPlayer();
    }
    if (asset.processedPath) releaseMediaHoldersForPaths([asset.processedPath]);
    if (browserFileMap[asset.id]) {
      if (browserFileMap[asset.id].url) {
        try { URL.revokeObjectURL(browserFileMap[asset.id].url); } catch (ignoreRev1) {}
      }
      if (browserFileMap[asset.id].processedUrl) {
        try { URL.revokeObjectURL(browserFileMap[asset.id].processedUrl); } catch (ignoreRev2) {}
      }
      delete browserFileMap[asset.id];
    }
    assets = assets.filter(function (x) { return x.id !== asset.id; });
    if (ls && libraryPrefs[asset.kind]) {
      var rmSet = Object.create(null);
      rmSet[ls.assetToken(asset.id)] = true;
      libraryPrefs[asset.kind].customOrder = ls.removeCustomTokens(libraryPrefs[asset.kind].customOrder, rmSet);
    }
    cleanupUnusedProcessedFiles();
    save();
    render();
    status('Removed "' + asset.name + '" from library (source file kept on disk)');
  }

  function closeDeleteConfirmModal() {
    pendingDeleteTarget = null;
    var modal = $('deleteConfirmModal');
    if (modal) closeSheet(modal);
  }

  function openDeleteConfirmModal(target) {
    if (!target) return;
    pendingDeleteTarget = target;
    var modal = $('deleteConfirmModal');
    var titleEl = $('deleteConfirmTitle');
    var subEl = $('deleteConfirmSubtitle');
    var msgEl = $('deleteConfirmMessage');
    var warnEl = $('deleteConfirmWarning');
    var moveOutBtn = $('deleteConfirmMoveOutBtn');
    var delBtn = $('deleteConfirmDeleteBtn');
    if (!modal || !msgEl || !delBtn) return;

    if (target.type === 'folder') {
      var counts = target.counts || (ls ? ls.countFolderContents(folders, assets, target.id) : { subfolders: 0, assets: 0 });
      var isEmpty = counts.subfolders === 0 && counts.assets === 0;
      if (titleEl) titleEl.textContent = 'Delete Folder';
      if (subEl) subEl.textContent = isEmpty ? 'Empty folder' : 'Folder contains items';
      msgEl.textContent = 'Are you sure you want to delete folder "' + target.name + '"?';
      if (warnEl) {
        if (isEmpty) {
          warnEl.classList.add('hidden');
          warnEl.textContent = '';
        } else {
          var contentParts = [];
          if (counts.subfolders > 0) contentParts.push(counts.subfolders + ' subfolder' + (counts.subfolders === 1 ? '' : 's'));
          if (counts.assets > 0) contentParts.push(counts.assets + ' item' + (counts.assets === 1 ? '' : 's'));
          warnEl.textContent = 'This folder contains ' + contentParts.join(' and ') + '. Choosing Delete removes the folder and its items from your library (files on disk stay untouched).';
          warnEl.classList.remove('hidden');
        }
      }
      if (moveOutBtn) {
        moveOutBtn.classList.toggle('hidden', isEmpty);
      }
      delBtn.textContent = 'Delete';
    } else {
      if (titleEl) titleEl.textContent = 'Remove File from Library';
      if (subEl) subEl.textContent = 'Removes library entry only';
      msgEl.textContent = 'Are you sure you want to remove "' + target.name + '" from your library? The original file on disk will not be deleted.';
      if (warnEl) {
        warnEl.classList.add('hidden');
        warnEl.textContent = '';
      }
      if (moveOutBtn) moveOutBtn.classList.add('hidden');
      delBtn.textContent = 'Delete';
    }

    openSheet(modal);
  }

  function clearAllDropIndicators() {
    var listEl = $('assetList');
    if (listEl) listEl.classList.remove('is-internal-dragging', 'is-drop-tail', 'drop-active');
    Array.prototype.forEach.call(document.querySelectorAll('.dragArrangeRow'), function (el) {
      el.classList.remove('is-dragging', 'is-drop-before', 'is-drop-after', 'is-drop-into');
    });
    Array.prototype.forEach.call(document.querySelectorAll('.crumbBtn, #parentFolderDropZone'), function (el) {
      el.classList.remove('is-drop-into');
    });
  }

  function moveDraggedEntryIntoFolder(dragInfo, targetFolderId) {
    if (!dragInfo || !ls || (kind !== 'sfx' && kind !== 'video')) return false;
    var destId = targetFolderId || null;
    if (dragInfo.type === 'folder') {
      if (dragInfo.id === destId) return false;
      var desc = ls.getDescendantFolderIds(folders, dragInfo.id);
      if (destId && desc.indexOf(destId) >= 0) {
        status('Cannot move a folder inside its own subfolder.');
        return false;
      }
      var f = folders.find(function (x) { return x.id === dragInfo.id; });
      if (!f || (f.parentId || null) === destId) return false;
      var check = ls.validateFolderName(f.name, folders, f.kind, destId, f.id);
      if (!check.ok) {
        status(check.error);
        return false;
      }
      f.parentId = destId;
      libraryPrefs[kind].customOrder = ls.prependCustomTokens(libraryPrefs[kind].customOrder, [dragInfo.key]);
      libraryPrefs[kind].sortMode = 'custom';
      save();
      render();
      status('Moved folder "' + f.name + '" · Sorted by Custom Order');
      return true;
    }

    var asset = assets.find(function (x) { return x.id === dragInfo.id; });
    if (!asset || (asset.folderId || null) === destId) return false;
    asset.folderId = destId;
    libraryPrefs[kind].customOrder = ls.prependCustomTokens(libraryPrefs[kind].customOrder, [dragInfo.key]);
    libraryPrefs[kind].sortMode = 'custom';
    save();
    render();
    status('Moved "' + asset.name + '" · Sorted by Custom Order');
    return true;
  }

  function applyCustomReorder(dragKey, dropKey, position, visibleEntries) {
    if (!ls || (kind !== 'sfx' && kind !== 'video')) return false;
    var pref = libraryPrefs[kind];
    if (!pref) return false;
    var prevOrderKeys = (visibleEntries || []).map(function (e) { return e.key; });
    var nextOrder = ls.reorderVisibleEntriesInCustomOrder(
      pref.customOrder,
      visibleEntries,
      dragKey,
      dropKey,
      position
    );
    var nextSorted = ls.sortItemsForView(
      visibleEntries.filter(function (e) { return e.type === 'folder'; }).map(function (e) { return e.item; }),
      visibleEntries.filter(function (e) { return e.type === 'asset'; }).map(function (e) { return e.item; }),
      { sortMode: 'custom', sortDir: pref.sortDir, customOrder: nextOrder }
    );
    var nextOrderKeys = nextSorted.map(function (e) { return e.key; });
    var changed = prevOrderKeys.length === nextOrderKeys.length && prevOrderKeys.some(function (k, idx) {
      return nextOrderKeys[idx] !== k;
    });
    if (!changed) return false;

    pref.customOrder = nextOrder;
    pref.sortMode = 'custom';
    save();
    render();
    status('Sorted by Custom Order');
    return true;
  }

  function renderBreadcrumb(targetKind) {
    var bar = $('folderBreadcrumb');
    var parentDropZone = $('parentFolderDropZone');
    if (!bar) return;
    var curId = currentFolderByKind[targetKind] || null;
    if (!curId) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      if (parentDropZone) {
        parentDropZone.classList.add('hidden');
        parentDropZone.classList.remove('is-drop-into');
      }
      return;
    }
    var trail = ls ? ls.getBreadcrumbTrail(folders, curId) : [];
    bar.classList.remove('hidden');
    bar.innerHTML = '';

    var isEdit = !!editArrangeByKind[targetKind];
    var parentFolder = trail.length > 1 ? trail[trail.length - 2] : null;
    var parentFolderId = parentFolder ? parentFolder.id : null;
    var parentLabel = parentFolder ? ('"' + parentFolder.name + '"') : (targetKind === 'sfx' ? 'SFX Root' : 'Video Root');

    if (parentDropZone) {
      if (isEdit) {
        parentDropZone.textContent = 'Drop here to move out to ' + parentLabel;
        parentDropZone.dataset.targetParentId = parentFolderId || '';
        parentDropZone.classList.remove('hidden');
      } else {
        parentDropZone.classList.add('hidden');
        parentDropZone.classList.remove('is-drop-into');
      }
    }

    var makeCrumb = function (label, folderId, isCurrent) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'crumbBtn' + (isCurrent ? ' is-current' : '');
      btn.textContent = label;
      if (!isCurrent) {
        btn.onclick = function () {
          currentFolderByKind[targetKind] = folderId;
          renamingFolderId = null;
          render();
        };
        if (isEdit) {
          btn.addEventListener('dragenter', function (e) {
            if (!draggingArrangeItem) return;
            e.preventDefault();
            e.stopPropagation();
          });
          btn.addEventListener('dragover', function (e) {
            if (!draggingArrangeItem) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            btn.classList.add('is-drop-into');
          });
          btn.addEventListener('dragleave', function (e) {
            if (e.relatedTarget && btn.contains(e.relatedTarget)) return;
            btn.classList.remove('is-drop-into');
          });
          btn.addEventListener('drop', function (e) {
            if (!draggingArrangeItem) return;
            e.preventDefault();
            e.stopPropagation();
            var info = draggingArrangeItem;
            draggingArrangeItem = null;
            internalDragActive = false;
            clearAllDropIndicators();
            moveDraggedEntryIntoFolder(info, folderId);
          });
        }
      }
      return btn;
    };

    bar.appendChild(makeCrumb(targetKind === 'sfx' ? 'SFX Root' : 'Video Root', null, false));
    trail.forEach(function (f, i) {
      var sep = document.createElement('span');
      sep.className = 'crumbSep';
      sep.textContent = '/';
      bar.appendChild(sep);
      bar.appendChild(makeCrumb(f.name, f.id, i === trail.length - 1));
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
        if (kind === asset.kind) {
          asset.folderId = currentFolderByKind[asset.kind] || null;
        }
        assets.push(asset);
        if (ls && libraryPrefs[asset.kind]) {
          libraryPrefs[asset.kind].customOrder = ls.prependCustomTokens(
            libraryPrefs[asset.kind].customOrder,
            [ls.assetToken(asset.id)]
          );
        }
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
    syncSectionAccent();
    var list = $('assetList');
    var libBox = $('libraryBox');
    var adjView = $('adjustmentView');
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

    var hideAllPrimaryViews = function () {
      if (libBox) libBox.classList.add('hidden');
      if (adjView) adjView.classList.add('hidden');
      if (stemView) stemView.classList.add('hidden');
      if (convView) convView.classList.add('hidden');
      if (seqView) seqView.classList.add('hidden');
      if (histView) histView.classList.add('hidden');
      if (settingsView) settingsView.classList.add('hidden');
    };

    if (settingsOpen) {
      if (searchRow) searchRow.classList.add('hidden');
      if (mainTabs) mainTabs.classList.add('hidden');
      toolbar.classList.add('hidden');
      hideAllPrimaryViews();
      if (settingsView) settingsView.classList.remove('hidden');
      renderSettingsView();
      return;
    }

    if (historyOpen) {
      if (searchRow) searchRow.classList.add('hidden');
      if (mainTabs) mainTabs.classList.add('hidden');
      toolbar.classList.add('hidden');
      hideAllPrimaryViews();
      if (histView) histView.classList.remove('hidden');
      renderHistoryView();
      return;
    }

    if (searchRow) searchRow.classList.remove('hidden');
    if (mainTabs) mainTabs.classList.remove('hidden');
    hideAllPrimaryViews();

    if (kind === 'stems') {
      toolbar.classList.add('hidden');
      if (stemView) stemView.classList.remove('hidden');
      return;
    }

    if (kind === 'converter') {
      toolbar.classList.add('hidden');
      if (convView) convView.classList.remove('hidden');
      renderConverterView();
      return;
    }

    if (kind === 'sequences') {
      toolbar.classList.add('hidden');
      if (seqView) seqView.classList.remove('hidden');
      renderSequences();
      return;
    }

    if (kind === 'adjustment') {
      toolbar.classList.add('hidden');
      if (adjView) adjView.classList.remove('hidden');
      renderAdjustmentsView();
      return;
    }

    // Media Library Tabs: 'sfx' | 'video'
    toolbar.classList.remove('hidden');
    if (libBox) libBox.classList.remove('hidden');
    if ($('newFolderBtn')) $('newFolderBtn').classList.remove('hidden');
    if ($('timelineAddBtn')) $('timelineAddBtn').classList.remove('hidden');
    if ($('folderBtn')) $('folderBtn').classList.remove('hidden');

    var isEdit = !!editArrangeByKind[kind];
    var pref = libraryPrefs[kind] || { sortMode: 'date', sortDir: 'desc', customOrder: [] };
    var sortMode = ls ? ls.sanitizeSortMode(pref.sortMode) : (pref.sortMode || 'date');
    var sortDir = ls ? ls.sanitizeSortDir(pref.sortDir) : (pref.sortDir || 'desc');

    if (libBox) libBox.classList.toggle('is-edit-mode', isEdit);
    if ($('editArrangeBtn')) {
      $('editArrangeBtn').classList.toggle('active', isEdit);
      $('editArrangeBtn').setAttribute('aria-pressed', isEdit ? 'true' : 'false');
    }
    if ($('doneArrangeBtn')) $('doneArrangeBtn').classList.toggle('hidden', !isEdit);
    if ($('editModeHint')) $('editModeHint').classList.toggle('hidden', !isEdit);

    var sortDirBtn = $('sortDirBtn');
    var sortDirIcon = $('sortDirIcon');
    var sortDirText = $('sortDirText');
    var activeSortLabel = $('activeSortLabel');
    if (sortMode === 'custom') {
      if (sortDirBtn) sortDirBtn.classList.add('hidden');
      if (activeSortLabel) {
        activeSortLabel.textContent = (ls && ls.SORT_LABELS.custom) || 'Custom';
        activeSortLabel.classList.remove('hidden');
      }
    } else {
      if (activeSortLabel) activeSortLabel.classList.add('hidden');
      if (sortDirBtn) {
        sortDirBtn.classList.remove('hidden');
        sortDirBtn.dataset.dir = sortDir;
        var nextTitle = 'Reverse sorting direction (' + (sortDir === 'desc' ? 'switch to ascending' : 'switch to descending') + ')';
        sortDirBtn.title = nextTitle;
        sortDirBtn.setAttribute('aria-label', nextTitle);
      }
      if (sortDirIcon) {
        sortDirIcon.innerHTML = svgIcon(sortDir === 'desc' ? 'arrowDown' : 'arrowUp', 12);
      }
      if (sortDirText) {
        sortDirText.textContent = (ls && typeof ls.getSortSummaryLabel === 'function')
          ? ls.getSortSummaryLabel(sortMode, sortDir)
          : sortMode;
      }
    }

    var sortMenu = $('sortMenu');
    var sortBtn = $('sortBtn');
    if (sortMenu) sortMenu.classList.toggle('hidden', !sortMenuOpen);
    if (sortBtn) sortBtn.setAttribute('aria-expanded', sortMenuOpen ? 'true' : 'false');
    Array.prototype.forEach.call(document.querySelectorAll('.sortOptionItem'), function (opt) {
      var activeOpt = opt.dataset.sort === sortMode;
      opt.classList.toggle('is-active', activeOpt);
      opt.setAttribute('aria-checked', activeOpt ? 'true' : 'false');
    });

    if ($('inlineFolderCreate')) {
      $('inlineFolderCreate').classList.toggle('hidden', !inlineFolderCreateOpen);
    }
    if (!inlineFolderCreateOpen) showInlineFolderError('');

    renderBreadcrumb(kind);

    var curFolderId = currentFolderByKind[kind] || null;
    var q = $('search').value.trim().toLowerCase();
    var allFoldersOfKind = folders.filter(function (f) { return f.kind === kind; });
    var allAssetsOfKind = assets.filter(function (a) { return a.kind === kind; });

    var folderNameById = Object.create(null);
    allFoldersOfKind.forEach(function (f) { folderNameById[f.id] = f.name; });

    var visibleFolders = [];
    var visibleAssets = [];
    if (q) {
      visibleFolders = allFoldersOfKind.filter(function (f) {
        return f.name.toLowerCase().indexOf(q) >= 0;
      });
      visibleAssets = allAssetsOfKind.filter(function (a) {
        return (a.name + ' ' + a.ext).toLowerCase().indexOf(q) >= 0;
      });
    } else {
      visibleFolders = allFoldersOfKind.filter(function (f) {
        return (f.parentId || null) === curFolderId;
      });
      visibleAssets = allAssetsOfKind.filter(function (a) {
        return (a.folderId || null) === curFolderId;
      });
    }

    var sortedEntries = ls
      ? ls.sortItemsForView(visibleFolders, visibleAssets, pref)
      : visibleAssets.map(function (a) { return { type: 'asset', item: a, key: 'a:' + a.id }; });
    currentRenderedEntries = sortedEntries;

    var countParts = [];
    if (visibleFolders.length > 0) countParts.push(visibleFolders.length + ' FOLDER' + (visibleFolders.length === 1 ? '' : 'S'));
    countParts.push(visibleAssets.length + ' ASSET' + (visibleAssets.length === 1 ? '' : 'S'));
    $('count').textContent = countParts.join(' · ');

    list.innerHTML = '';

    if (!sortedEntries.length) {
      if (q) {
        list.innerHTML =
          '<div class="empty">' +
            '<div class="emptyicon">' + svgIcon('plus', 17) + '</div>' +
            '<strong>No matching ' + (kind === 'sfx' ? 'sound effects' : 'video clips') + '</strong>' +
            '<span>Try another search term or clear your search filter.</span>' +
          '</div>';
        return;
      }
      if (curFolderId) {
        var emptyFolderBtn = document.createElement('button');
        emptyFolderBtn.type = 'button';
        emptyFolderBtn.className = 'empty emptyInteractive';
        emptyFolderBtn.innerHTML =
          '<div class="emptyicon">' + svgIcon('plus', 17) + '</div>' +
          '<strong>This folder is empty</strong>' +
          '<span>Click to add ' + (kind === 'sfx' ? 'audio files' : 'video clips') + ' here, drop media files, or create a subfolder.</span>';
        emptyFolderBtn.onclick = function () { openDialog(false); };
        list.appendChild(emptyFolderBtn);
        return;
      }

      var emptyBtn = document.createElement('button');
      emptyBtn.type = 'button';
      emptyBtn.id = 'emptyImportPanel';
      emptyBtn.className = 'empty emptyInteractive';
      emptyBtn.innerHTML =
        '<div class="emptyicon">' + svgIcon('plus', 17) + '</div>' +
        '<strong>No ' + (kind === 'sfx' ? 'sound effects' : 'video clips') + ' yet</strong>' +
        '<span>Click to browse ' + (kind === 'sfx' ? 'audio files' : 'video files') + ' or drop media files anywhere here.</span>';
      emptyBtn.onclick = function () { openDialog(false); };
      list.appendChild(emptyBtn);
      return;
    }

    var computeRowDropAction = function (rowEl, entry, dragInfo, clientY) {
      var rect = rowEl.getBoundingClientRect();
      var relY = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
      if (entry.type === 'folder' && relY > 0.25 && relY < 0.75) {
        if (dragInfo && dragInfo.type === 'folder' && ls) {
          var desc = ls.getDescendantFolderIds(folders, dragInfo.id);
          if (dragInfo.id === entry.item.id || desc.indexOf(entry.item.id) >= 0) {
            return { action: 'invalid', pos: 'into' };
          }
        }
        return { action: 'into', pos: 'into' };
      }
      return { action: 'reorder', pos: relY < 0.5 ? 'before' : 'after' };
    };

    var bindArrangeHandlers = function (rowEl, entry) {
      if (!isEdit) return;
      rowEl.classList.add('dragArrangeRow');
      rowEl.draggable = true;
      rowEl.addEventListener('dragstart', function (e) {
        if (renamingFolderId === entry.item.id || (e.target && e.target.closest && e.target.closest('button, input, textarea, select'))) {
          e.preventDefault();
          return;
        }
        internalDragActive = true;
        draggingArrangeItem = { key: entry.key, type: entry.type, id: entry.item.id };
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', entry.key);
          e.dataTransfer.setData('application/x-adabedits-arrange', entry.key);
        }
        setTimeout(function () {
          if (draggingArrangeItem && draggingArrangeItem.key === entry.key) {
            rowEl.classList.add('is-dragging');
            if (list) list.classList.add('is-internal-dragging');
          }
        }, 0);
      });
      rowEl.addEventListener('dragend', function () {
        draggingArrangeItem = null;
        internalDragActive = false;
        clearAllDropIndicators();
      });
      rowEl.addEventListener('dragenter', function (e) {
        if (!draggingArrangeItem || draggingArrangeItem.key === entry.key) return;
        e.preventDefault();
      });
      rowEl.addEventListener('dragover', function (e) {
        if (!draggingArrangeItem || draggingArrangeItem.key === entry.key) return;
        e.preventDefault();
        e.stopPropagation();
        if (list) list.classList.remove('is-drop-tail');
        var intent = computeRowDropAction(rowEl, entry, draggingArrangeItem, e.clientY);
        rowEl.classList.remove('is-drop-before', 'is-drop-after', 'is-drop-into');
        if (intent.action === 'invalid') {
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
          return;
        }
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        if (intent.action === 'into') {
          rowEl.classList.add('is-drop-into');
        } else if (intent.pos === 'before') {
          rowEl.classList.add('is-drop-before');
        } else {
          rowEl.classList.add('is-drop-after');
        }
      });
      rowEl.addEventListener('dragleave', function (e) {
        if (e.relatedTarget && rowEl.contains(e.relatedTarget)) return;
        rowEl.classList.remove('is-drop-before', 'is-drop-after', 'is-drop-into');
      });
      rowEl.addEventListener('drop', function (e) {
        if (!draggingArrangeItem || draggingArrangeItem.key === entry.key) return;
        e.preventDefault();
        e.stopPropagation();
        var dragInfo = draggingArrangeItem;
        draggingArrangeItem = null;
        internalDragActive = false;
        var intent = computeRowDropAction(rowEl, entry, dragInfo, e.clientY);
        clearAllDropIndicators();
        if (intent.action === 'invalid') {
          status('Cannot move a folder inside its own subfolder.');
          return;
        }
        if (entry.type === 'folder' && intent.action === 'into') {
          moveDraggedEntryIntoFolder(dragInfo, entry.item.id);
        } else {
          applyCustomReorder(dragInfo.key, entry.key, intent.pos, sortedEntries);
        }
      });
    };

    sortedEntries.forEach(function (entry) {
      if (entry.type === 'folder') {
        var f = entry.item;
        var counts = ls ? ls.countFolderContents(folders, assets, f.id) : { subfolders: 0, assets: 0 };

        var wrap = document.createElement('div');
        var fRow = document.createElement('div');
        fRow.className = 'folderCard';
        fRow.setAttribute('data-folder-id', f.id);

        if (isEdit) {
          var grip = document.createElement('span');
          grip.className = 'dragGrip';
          grip.innerHTML = '⋮⋮';
          fRow.appendChild(grip);
          bindArrangeHandlers(fRow, entry);
        }

        var fThumb = document.createElement('div');
        fThumb.className = 'thumb folderThumb';
        fThumb.innerHTML =
          '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>' +
          '</svg>';

        var fMeta = document.createElement('div');
        fMeta.className = 'meta';

        if (renamingFolderId === f.id) {
          var frRow = document.createElement('div');
          frRow.className = 'seqRenameRow';
          var fInp = document.createElement('input');
          fInp.type = 'text';
          fInp.className = 'seqRenameInput';
          fInp.value = f.name;
          fInp.setAttribute('aria-label', 'Folder name');

          var fSave = document.createElement('button');
          fSave.type = 'button';
          fSave.className = 'smallbtn';
          fSave.innerHTML = svgIcon('check', 12);

          var fCancel = document.createElement('button');
          fCancel.type = 'button';
          fCancel.className = 'smallbtn';
          fCancel.innerHTML = svgIcon('close', 12);

          var commitFolderRename = function () {
            var res = renameLibraryFolder(f.id, fInp.value);
            if (res && res.ok) {
              renamingFolderId = null;
              render();
            }
          };

          fSave.onclick = function (e) { e.stopPropagation(); commitFolderRename(); };
          fCancel.onclick = function (e) { e.stopPropagation(); renamingFolderId = null; showInlineFolderError(''); render(); };
          fInp.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); commitFolderRename(); }
            if (e.key === 'Escape') { e.preventDefault(); renamingFolderId = null; showInlineFolderError(''); render(); }
          });
          fInp.addEventListener('click', function (e) { e.stopPropagation(); });

          frRow.appendChild(fInp);
          frRow.appendChild(fSave);
          frRow.appendChild(fCancel);
          fMeta.appendChild(frRow);
          setTimeout(function () { fInp.focus(); fInp.select(); }, 0);
        } else {
          var fNm = document.createElement('div');
          fNm.className = 'name';
          fNm.textContent = f.name;

          var fDt = document.createElement('div');
          fDt.className = 'detail';
          var fParts = [];
          if (counts.subfolders > 0) fParts.push(counts.subfolders + ' folder' + (counts.subfolders === 1 ? '' : 's'));
          fParts.push(counts.assets + ' item' + (counts.assets === 1 ? '' : 's'));
          if (q && f.parentId && folderNameById[f.parentId]) {
            fParts.push('in ' + folderNameById[f.parentId]);
          }
          fDt.textContent = fParts.join(' · ');

          fMeta.appendChild(fNm);
          fMeta.appendChild(fDt);

          fRow.addEventListener('click', function () {
            currentFolderByKind[kind] = f.id;
            render();
          });
        }

        var fActions = document.createElement('div');
        fActions.className = 'assetActions';

        var fRenBtn = document.createElement('button');
        fRenBtn.type = 'button';
        fRenBtn.className = 'smallbtn';
        fRenBtn.title = 'Rename folder';
        fRenBtn.setAttribute('aria-label', 'Rename folder');
        fRenBtn.innerHTML = svgIcon('edit', 12);
        fRenBtn.onclick = function (e) {
          e.stopPropagation();
          renamingFolderId = (renamingFolderId === f.id) ? null : f.id;
          render();
        };

        var fDelBtn = document.createElement('button');
        fDelBtn.type = 'button';
        fDelBtn.className = 'smallbtn';
        fDelBtn.title = 'Delete folder';
        fDelBtn.setAttribute('aria-label', 'Delete folder');
        fDelBtn.innerHTML = svgIcon('close', 12);
        fDelBtn.onclick = function (e) {
          e.stopPropagation();
          openDeleteConfirmModal({
            type: 'folder',
            id: f.id,
            name: f.name,
            kind: f.kind,
            counts: counts
          });
        };

        fActions.appendChild(fRenBtn);
        fActions.appendChild(fDelBtn);

        fRow.appendChild(fThumb);
        fRow.appendChild(fMeta);
        fRow.appendChild(fActions);
        wrap.appendChild(fRow);

        list.appendChild(wrap);
        return;
      }

      var a = entry.item;
      var row = document.createElement('div');
      row.className = 'asset';
      row.setAttribute('data-asset-id', a.id);

      if (isEdit) {
        var aGrip = document.createElement('span');
        aGrip.className = 'dragGrip';
        aGrip.innerHTML = '⋮⋮';
        row.appendChild(aGrip);
        bindArrangeHandlers(row, entry);
      } else {
        row.draggable = true;
        row.addEventListener('dragstart', function (e) {
          dragAsset(e, effectivePath(a), a.name);
        });
      }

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
      var effDur = ls ? ls.getEffectiveDurationSec(a) : a.durationSec;
      var durText = effDur ? (' · ' + formatDurShort(effDur)) : '';
      var locText = (q && a.folderId && folderNameById[a.folderId]) ? (' · ' + folderNameById[a.folderId]) : '';
      dt.textContent = a.ext.toUpperCase() + (a.size ? ' · ' + humanSize(a.size) : '') + durText + (changed ? ' · Edited WAV' : '') + reverbTag + locText;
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
        openDeleteConfirmModal({
          type: 'asset',
          id: a.id,
          name: a.name,
          kind: a.kind
        });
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
    closePreviewPlayer();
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
    releaseMediaHoldersForPaths([a.path, a.processedPath]);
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
    releaseMediaElement($('editorAudio'));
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

    if (mode === 'edited' && typeof window.AdabEditsAudioDecoder.renderEditedAudio === 'function') {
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

    var usePreRendered = mode === 'edited' && typeof window.AdabEditsAudioDecoder.renderEditedAudio === 'function';
    var previewState = {
      source: src,
      gainNode: gainNode,
      startedAt: ctx.currentTime,
      startOffset: inSec,
      stopAt: outSec,
      dryDuration: dryDur,
      totalDuration: totalDur,
      hasReverb: mode === 'edited' && reverbStrength > 0,
      hasPreRendered: usePreRendered,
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

    if (previewState.hasPreRendered) {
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

  function isWindowsLockError(err) {
    if (!err) return false;
    var code = String(err.code || '').toUpperCase();
    return code === 'EBUSY' || code === 'EPERM' || code === 'EACCES';
  }

  function writeProcessedWavSafely(assetObj, wavBytes) {
    return new Promise(function (resolve, reject) {
      var primaryDest = path.join(processedDir, assetObj.id + '_edited.wav');
      var prevPath = assetObj.processedPath || '';
      var hadRelease = releaseMediaHoldersForPaths([primaryDest, prevPath]);

      var attempt = 0;
      var maxRetries = 4;

      function tryWriteTarget(targetPath) {
        var tmpDest = targetPath + '.tmp.' + Date.now() + '.' + Math.random().toString(16).slice(2, 6);
        try {
          fs.writeFileSync(tmpDest, wavBytes);
          try {
            if (fs.existsSync(targetPath)) {
              try { fs.unlinkSync(targetPath); } catch (unlinkErr) {
                if (isWindowsLockError(unlinkErr)) throw unlinkErr;
              }
            }
            fs.renameSync(tmpDest, targetPath);
            return targetPath;
          } catch (renameErr) {
            try { if (fs.existsSync(tmpDest)) fs.unlinkSync(tmpDest); } catch (ignoreTmp) {}
            if (isWindowsLockError(renameErr)) {
              // Retry direct write only if not locked; otherwise propagate lock error
              fs.writeFileSync(targetPath, wavBytes);
              return targetPath;
            }
            throw renameErr;
          }
        } catch (err) {
          try { if (fs.existsSync(tmpDest)) fs.unlinkSync(tmpDest); } catch (ignoreTmp2) {}
          throw err;
        }
      }

      function step() {
        try {
          var writtenPath = tryWriteTarget(primaryDest);
          // Clean up any previous alternate version if primary succeeded
          if (prevPath && prevPath !== writtenPath && fs.existsSync(prevPath)) {
            try { fs.unlinkSync(prevPath); } catch (ignoreOld) {}
          }
          cleanupUnusedProcessedFiles(writtenPath);
          resolve(writtenPath);
        } catch (err) {
          if (isWindowsLockError(err) && attempt < maxRetries) {
            attempt++;
            releaseMediaHoldersForPaths([primaryDest, prevPath]);
            setTimeout(step, 45 * attempt);
            return;
          }
          if (isWindowsLockError(err)) {
            // Primary path is locked externally (e.g. Premiere Pro media cache on timeline);
            // use a clean non-locked slot and purge older unlocked versions so no duplicates accumulate.
            for (var v = 2; v <= 20; v++) {
              var altPath = path.join(processedDir, assetObj.id + '_edited_' + v + '.wav');
              if (altPath === prevPath) continue;
              try {
                var writtenAlt = tryWriteTarget(altPath);
                if (prevPath && prevPath !== writtenAlt && fs.existsSync(prevPath)) {
                  try { fs.unlinkSync(prevPath); } catch (ignoreOld2) {}
                }
                cleanupUnusedProcessedFiles(writtenAlt);
                resolve(writtenAlt);
                return;
              } catch (altErr) {
                if (!isWindowsLockError(altErr)) {
                  reject(altErr);
                  return;
                }
              }
            }
          }
          reject(err);
        }
      }

      if (hadRelease) {
        setTimeout(step, 35);
      } else {
        step();
      }
    });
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

    var saveBtn = $('saveEdit');
    if (saveBtn) saveBtn.disabled = true;

    try {
      var wavBytes = window.AdabEditsAudioDecoder.encodeWavPcm16(decodedAudio, inPoint, outPoint, gainDb, reverbStrength);
      var tailSec = window.AdabEditsAudioDecoder.computeReverbTailSeconds(reverbStrength);
      var totalOutDur = (outPoint - inPoint) + tailSec;

      var finishSave = function (destPath) {
        if (saveBtn) saveBtn.disabled = false;
        a.processedPath = destPath;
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
        if (editing === a) {
          $('revertEdit').classList.remove('hidden');
          var revNote = reverbStrength > 0 ? (' incl. +' + tailSec.toFixed(2) + 's reverb tail') : '';
          var okMsg = 'Saved edited WAV (' + totalOutDur.toFixed(2) + 's' + revNote + ' · ' + gainDb.toFixed(1) + ' dB).';
          showEditorFeedback(okMsg, 'ok');
        }
        status('Saved edited audio: ' + a.name);
      };

      if (fs && processedDir) {
        writeProcessedWavSafely(a, wavBytes).then(finishSave).catch(function (err) {
          if (saveBtn) saveBtn.disabled = false;
          var errMsg = 'Could not save edited audio: ' + err.message;
          showEditorFeedback(errMsg, 'err');
          status(errMsg);
        });
      } else {
        // Browser preview fallback: store rendered WAV blob URL in memory
        var wavBlob = new Blob([wavBytes], { type: 'audio/wav' });
        if (!browserFileMap[a.id]) browserFileMap[a.id] = { file: null, url: null, processedUrl: null };
        if (browserFileMap[a.id].processedUrl) {
          try { URL.revokeObjectURL(browserFileMap[a.id].processedUrl); } catch (ignoreRev) {}
        }
        browserFileMap[a.id].processedUrl = URL.createObjectURL(wavBlob);
        finishSave('browser-edited');
      }
    } catch (e) {
      if (saveBtn) saveBtn.disabled = false;
      var errMsg = 'Could not save edited audio: ' + e.message;
      showEditorFeedback(errMsg, 'err');
      status(errMsg);
    }
  }

  function revertEditedAsset() {
    if (!editing) return;
    var a = editing;
    if (a.processedPath) {
      releaseMediaHoldersForPaths([a.processedPath]);
      if (fs && fs.existsSync(a.processedPath)) {
        try { fs.unlinkSync(a.processedPath); } catch (ignore) {}
      }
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
    closePreviewPlayer();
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
      var wrap = document.createElement('div');
      wrap.className = 'stemItem';
      wrap.draggable = true;
      wrap.addEventListener('dragstart', function (e) {
        if (e.target && e.target.closest && e.target.closest('button, input')) {
          e.preventDefault();
          return;
        }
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
      dt.textContent = 'WAV · ' + humanSize(stem.size) + ' · Drag to Premiere timeline';
      meta.appendChild(nm);
      meta.appendChild(dt);

      var procBar = createProcessedActionBar({
        filePath: stem.path,
        displayName: stem.name,
        ext: 'wav',
        mediaTypeHint: 'audio',
        binName: 'AdabEdits Stems',
        compact: true
      });
      meta.appendChild(procBar);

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

      wrap.appendChild(cb);
      wrap.appendChild(meta);
      wrap.appendChild(playBtn);
      list.appendChild(wrap);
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
        var srcName = path ? path.basename(stemSelectedFile) : stemSelectedFile;
        var outDir = (res.stems[0] && res.stems[0].path && path) ? path.dirname(res.stems[0].path) : '';
        conversionHistory.unshift({
          id: 'hist_' + Date.now() + '_' + Math.random().toString(16).slice(2, 7),
          entryType: 'stems',
          sourceFileName: srcName,
          outputFileName: srcName + ' (' + res.stems.length + ' stems)',
          outputPath: outDir,
          format: 'WAV Stems (' + res.model + ')',
          ext: 'wav',
          stems: res.stems.map(function (s) {
            return { name: s.name, label: s.label, path: s.path, size: s.size };
          }),
          outputSize: res.stems.reduce(function (acc, s) { return acc + (Number(s.size) || 0); }, 0),
          timestamp: Date.now()
        });
        saveConversionHistory();
        if (historyOpen) renderHistoryView();
        renderStemResults();
        status('Stem separation complete · Drag to timeline or import/insert directly');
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

  function importProcessedToPremiere(filePath, binName, displayName) {
    if (!filePath) return;
    if (fs && !fs.existsSync(filePath)) {
      var missingMsg = 'Processed file not found on disk: ' + filePath;
      showConverterFeedback(missingMsg, true);
      showHistoryDirFeedback(missingMsg, true);
      status(missingMsg);
      return;
    }
    cs.evalScript(
      'AdabEditsHost.importMediaFile(' + JSON.stringify(filePath) + ', ' + JSON.stringify(binName || 'AdabEdits Output') + ')',
      function (raw) {
        if (raw === 'NO_CEP') {
          var noMsg = 'Open inside Adobe Premiere Pro to import media directly into your project.';
          showConverterFeedback(noMsg, true);
          showHistoryDirFeedback(noMsg, true);
          status(noMsg);
          return;
        }
        try {
          var res = JSON.parse(raw);
          if (res && res.ok) {
            var okMsg = res.message || ('Imported ' + (displayName || filePath) + ' into Premiere project.');
            showConverterFeedback(okMsg, false);
            showHistoryDirFeedback(okMsg, false);
            status(okMsg);
          } else {
            var errMsg = (res && res.error) || raw || 'Failed to import file into Premiere Pro.';
            showConverterFeedback(errMsg, true);
            showHistoryDirFeedback(errMsg, true);
            status(errMsg);
          }
        } catch (e) {
          status(raw || 'Sent import command to Premiere.');
        }
      }
    );
  }

  function insertProcessedToPremiere(filePath, mediaTypeHint, binName, displayName) {
    if (!filePath) return;
    if (fs && !fs.existsSync(filePath)) {
      var missingMsg = 'Processed file not found on disk: ' + filePath;
      showConverterFeedback(missingMsg, true);
      showHistoryDirFeedback(missingMsg, true);
      status(missingMsg);
      return;
    }
    cs.evalScript(
      'AdabEditsHost.insertMediaFile(' + JSON.stringify(filePath) + ', ' + JSON.stringify(mediaTypeHint || '') + ', ' + JSON.stringify(binName || 'AdabEdits Output') + ')',
      function (raw) {
        if (raw === 'NO_CEP') {
          var noMsg = 'Open inside Adobe Premiere Pro to insert media onto the active timeline.';
          showConverterFeedback(noMsg, true);
          showHistoryDirFeedback(noMsg, true);
          status(noMsg);
          return;
        }
        try {
          var res = JSON.parse(raw);
          if (res && res.ok) {
            var okMsg = res.message || ('Inserted ' + (displayName || filePath) + ' onto Premiere timeline.');
            showConverterFeedback(okMsg, false);
            showHistoryDirFeedback(okMsg, false);
            status(okMsg);
          } else {
            var errMsg = (res && res.error) || raw || 'Failed to insert file onto timeline.';
            showConverterFeedback(errMsg, true);
            showHistoryDirFeedback(errMsg, true);
            status(errMsg);
          }
        } catch (e) {
          status(raw || 'Sent insert command to Premiere.');
        }
      }
    );
  }

  function revealProcessedFileLocation(filePath) {
    if (!filePath) return;
    if (fs && cp) {
      if (!fs.existsSync(filePath)) {
        var missingMsg = 'File not found on disk: ' + filePath;
        showConverterFeedback(missingMsg, true);
        showHistoryDirFeedback(missingMsg, true);
        status(missingMsg);
        return;
      }
      try {
        if (process.platform === 'win32') {
          cp.spawn('explorer.exe', ['/select,' + (path ? path.normalize(filePath) : filePath)], {
            detached: true,
            windowsHide: true,
            stdio: 'ignore'
          }).unref();
        } else if (process.platform === 'darwin') {
          cp.spawn('open', ['-R', filePath], { detached: true, stdio: 'ignore' }).unref();
        } else {
          var dir = path ? path.dirname(filePath) : filePath;
          cp.spawn('xdg-open', [dir], { detached: true, stdio: 'ignore' }).unref();
        }
        status('Opened file location: ' + filePath);
      } catch (err) {
        status('Could not reveal file location: ' + err.message);
      }
      return;
    }
    status('File location: ' + filePath);
  }

  function createProcessedActionBar(opts) {
    var bar = document.createElement('div');
    bar.className = 'procMediaActions';
    var filePath = opts.filePath || '';
    var displayName = opts.displayName || (path && filePath ? path.basename(filePath) : filePath);
    var ext = String(opts.ext || (path && filePath ? path.extname(filePath).slice(1) : '')).toLowerCase();
    var hint = opts.mediaTypeHint || (extKind[ext] === 'video' ? 'video' : 'audio');
    var binName = opts.binName || 'AdabEdits Output';

    if (opts.includePreview) {
      var prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'procActionBtn';
      prevBtn.title = 'Preview in player';
      prevBtn.innerHTML = svgIcon('play', 10) + '<span>Preview</span>';
      prevBtn.onclick = function (e) {
        e.stopPropagation();
        var url = !fs && filePath ? ('/api/converter/file?path=' + encodeURIComponent(filePath)) : null;
        openPreviewPlayer({
          name: displayName,
          path: filePath,
          ext: ext,
          kind: hint === 'video' ? 'video' : 'sfx',
          url: url
        });
      };
      bar.appendChild(prevBtn);
    }

    var impBtn = document.createElement('button');
    impBtn.type = 'button';
    impBtn.className = 'procActionBtn';
    impBtn.title = 'Import into Premiere Pro project bin';
    impBtn.innerHTML = svgIcon('importBin', 10) + '<span>Import</span>';
    impBtn.onclick = function (e) {
      e.stopPropagation();
      importProcessedToPremiere(filePath, binName, displayName);
    };
    bar.appendChild(impBtn);

    var insBtn = document.createElement('button');
    insBtn.type = 'button';
    insBtn.className = 'procActionBtn is-primary';
    insBtn.title = 'Insert at playhead on active Premiere Pro timeline';
    insBtn.innerHTML = svgIcon('insertTimeline', 10) + '<span>Insert</span>';
    insBtn.onclick = function (e) {
      e.stopPropagation();
      insertProcessedToPremiere(filePath, hint, binName, displayName);
    };
    bar.appendChild(insBtn);

    if (opts.includeOpenExternal) {
      var extBtn = document.createElement('button');
      extBtn.type = 'button';
      extBtn.className = 'procActionBtn';
      extBtn.title = 'Open with system default app';
      extBtn.innerHTML = svgIcon('external', 10) + '<span>Open</span>';
      extBtn.onclick = function (e) {
        e.stopPropagation();
        openExternalOrPreviewFile(filePath, displayName, ext);
      };
      bar.appendChild(extBtn);
    }

    var locBtn = document.createElement('button');
    locBtn.type = 'button';
    locBtn.className = 'procActionBtn';
    locBtn.title = 'Open folder containing file';
    locBtn.innerHTML = svgIcon('folderOpen', 10) + '<span>Folder</span>';
    locBtn.onclick = function (e) {
      e.stopPropagation();
      revealProcessedFileLocation(filePath);
    };
    bar.appendChild(locBtn);

    if (!opts.compact) {
      var dragTip = document.createElement('span');
      dragTip.className = 'procDragBadge';
      dragTip.textContent = 'Drag to timeline';
      bar.appendChild(dragTip);
    }

    return bar;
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

    // Browser preview mode: verify file exists via preview API & play in floating Liquid Glass player
    var streamUrl = '/api/converter/file?path=' + encodeURIComponent(targetPath);
    fetch(streamUrl, { method: 'HEAD' }).then(function (resp) {
      if (!resp.ok) throw new Error('Converted file no longer exists on host.');
      var isVid = extKind[cleanExt] === 'video' || ['mp4', 'mov', 'mkv', 'avi', 'webm', 'wmv'].indexOf(cleanExt) >= 0;
      openPreviewPlayer({
        name: displayName || targetPath,
        path: targetPath,
        ext: cleanExt,
        kind: isVid ? 'video' : 'sfx',
        url: streamUrl
      });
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
    if (countEl) countEl.textContent = conversionHistory.length + ' item' + (conversionHistory.length === 1 ? '' : 's');
    if (!list) return;

    if (!conversionHistory.length) {
      list.innerHTML = '<div class="historyEmpty">No converted files or separated stems recorded yet. Completed jobs will appear here automatically.</div>';
      return;
    }

    list.innerHTML = '';
    conversionHistory.forEach(function (entry) {
      var row = document.createElement('div');
      row.className = 'historyRow';

      if (entry.entryType === 'stems' && Array.isArray(entry.stems) && entry.stems.length) {
        var sTop = document.createElement('div');
        sTop.className = 'historyRowTop';
        var sMeta = document.createElement('div');
        sMeta.className = 'meta';
        var sNm = document.createElement('div');
        sNm.className = 'name';
        sNm.textContent = entry.outputFileName || entry.sourceFileName || 'Separated Stems';
        var sDt = document.createElement('div');
        sDt.className = 'detail';
        sDt.textContent = [entry.format, humanSize(entry.outputSize), formatDateTime(entry.timestamp)].filter(Boolean).join(' · ');
        sMeta.appendChild(sNm);
        sMeta.appendChild(sDt);
        sTop.appendChild(sMeta);
        if (entry.outputPath) {
          var sDirBtn = document.createElement('button');
          sDirBtn.type = 'button';
          sDirBtn.className = 'procActionBtn';
          sDirBtn.innerHTML = svgIcon('folderOpen', 10) + '<span>Folder</span>';
          sDirBtn.onclick = function () { revealProcessedFileLocation(entry.stems[0].path || entry.outputPath); };
          sTop.appendChild(sDirBtn);
        }
        row.appendChild(sTop);

        entry.stems.forEach(function (st) {
          var stemSub = document.createElement('div');
          stemSub.className = 'historyRow';
          stemSub.style.background = 'rgba(255,255,255,0.035)';
          stemSub.draggable = true;
          stemSub.addEventListener('dragstart', function (e) {
            if (e.target && e.target.closest && e.target.closest('button')) {
              e.preventDefault();
              return;
            }
            dragAsset(e, st.path, st.name);
          });
          var subTop = document.createElement('div');
          subTop.className = 'historyRowTop';
          var subMeta = document.createElement('div');
          subMeta.className = 'meta';
          var subNm = document.createElement('div');
          subNm.className = 'name';
          subNm.textContent = (st.label || 'Stem') + ' · ' + (st.name || '');
          subMeta.appendChild(subNm);
          subTop.appendChild(subMeta);
          stemSub.appendChild(subTop);
          stemSub.appendChild(createProcessedActionBar({
            filePath: st.path,
            displayName: st.name,
            ext: 'wav',
            mediaTypeHint: 'audio',
            binName: 'AdabEdits Stems',
            includePreview: true,
            includeOpenExternal: true
          }));
          row.appendChild(stemSub);
        });

        list.appendChild(row);
        return;
      }

      if (entry.outputPath) {
        row.draggable = true;
        row.addEventListener('dragstart', function (e) {
          if (e.target && e.target.closest && e.target.closest('button')) {
            e.preventDefault();
            return;
          }
          dragAsset(e, entry.outputPath, entry.outputFileName || entry.sourceFileName);
        });
      }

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

      top.appendChild(meta);
      row.appendChild(top);
      if (entry.outputPath) {
        row.appendChild(createProcessedActionBar({
          filePath: entry.outputPath,
          displayName: entry.outputFileName || entry.sourceFileName,
          ext: entry.ext || entry.format,
          binName: 'AdabEdits Converted',
          includePreview: true,
          includeOpenExternal: true
        }));
      }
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
      if (item.status === 'completed' && item.outputPath) {
        row.draggable = true;
        row.addEventListener('dragstart', function (e) {
          if (e.target && e.target.closest && e.target.closest('button, input, select')) {
            e.preventDefault();
            return;
          }
          dragAsset(e, item.outputPath, item.outputFileName || item.name);
        });
      }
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

      if (item.status === 'completed' && item.outputPath) {
        row.appendChild(createProcessedActionBar({
          filePath: item.outputPath,
          displayName: item.outputFileName || item.name,
          ext: item.settings.format,
          binName: 'AdabEdits Converted',
          includePreview: true,
          includeOpenExternal: true
        }));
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
      closePreviewPlayer();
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
      closePreviewPlayer();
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
      closePreviewPlayer();
      render();
      refreshConverterCapabilities();
    });
  }

  document.addEventListener('click', function (ev) {
    if (audioToolsMenuOpen) {
      var wrap = $('audioToolsWrap');
      if (wrap && !wrap.contains(ev.target)) closeAudioToolsMenu();
    }
    if (sortMenuOpen) {
      var sWrap = $('sortMenuWrap');
      if (sWrap && !sWrap.contains(ev.target)) {
        sortMenuOpen = false;
        render();
      }
    }
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') {
      if ($('deleteConfirmModal') && !$('deleteConfirmModal').classList.contains('hidden')) closeDeleteConfirmModal();
      else if (audioToolsMenuOpen) closeAudioToolsMenu();
      else if (sortMenuOpen) { sortMenuOpen = false; render(); }
      else if (inlineFolderCreateOpen) { closeInlineFolderCreate(); render(); }
      else if ($('adjImportModal') && !$('adjImportModal').classList.contains('hidden')) closeAdjImportModal();
      else if ($('timelineImportModal') && !$('timelineImportModal').classList.contains('hidden')) closeTimelineImportModal();
      else if ($('preview') && !$('preview').classList.contains('hidden')) closePreviewPlayer();
    }
  });

  if ($('deleteConfirmCloseBtn')) $('deleteConfirmCloseBtn').addEventListener('click', closeDeleteConfirmModal);
  if ($('deleteConfirmCancelBtn')) $('deleteConfirmCancelBtn').addEventListener('click', closeDeleteConfirmModal);
  if ($('deleteConfirmMoveOutBtn')) {
    $('deleteConfirmMoveOutBtn').addEventListener('click', function () {
      if (pendingDeleteTarget && pendingDeleteTarget.type === 'folder') {
        var fid = pendingDeleteTarget.id;
        closeDeleteConfirmModal();
        deleteLibraryFolder(fid, 'keep');
      }
    });
  }
  if ($('deleteConfirmDeleteBtn')) {
    $('deleteConfirmDeleteBtn').addEventListener('click', function () {
      var target = pendingDeleteTarget;
      closeDeleteConfirmModal();
      if (!target) return;
      if (target.type === 'folder') {
        deleteLibraryFolder(target.id, 'remove');
      } else {
        deleteLibraryAsset(target.id);
      }
    });
  }
  if ($('deleteConfirmModal')) {
    $('deleteConfirmModal').addEventListener('click', function (ev) {
      if (ev.target === this) closeDeleteConfirmModal();
    });
  }

  if ($('logToggleBtn')) {
    $('logToggleBtn').addEventListener('click', function () {
      setLogExpanded(!logExpanded);
    });
  }
  if ($('logCollapseBtn')) {
    $('logCollapseBtn').addEventListener('click', function () {
      setLogExpanded(false);
    });
  }

  if ($('newFolderBtn')) {
    $('newFolderBtn').addEventListener('click', openInlineFolderCreate);
  }
  if ($('createFolderConfirmBtn')) {
    $('createFolderConfirmBtn').addEventListener('click', function () {
      var inp = $('newFolderNameInput');
      if (inp) createFolderInActiveTab(inp.value);
    });
  }
  if ($('createFolderCancelBtn')) {
    $('createFolderCancelBtn').addEventListener('click', function () {
      closeInlineFolderCreate();
      render();
    });
  }
  if ($('newFolderNameInput')) {
    $('newFolderNameInput').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        createFolderInActiveTab(this.value);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        closeInlineFolderCreate();
        render();
      }
    });
  }

  if ($('editArrangeBtn')) {
    $('editArrangeBtn').addEventListener('click', function () {
      if (kind !== 'sfx' && kind !== 'video') return;
      editArrangeByKind[kind] = !editArrangeByKind[kind];
      sortMenuOpen = false;
      render();
    });
  }
  if ($('doneArrangeBtn')) {
    $('doneArrangeBtn').addEventListener('click', function () {
      if (kind !== 'sfx' && kind !== 'video') return;
      editArrangeByKind[kind] = false;
      render();
    });
  }

  if ($('sortBtn')) {
    $('sortBtn').addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (kind !== 'sfx' && kind !== 'video') return;
      sortMenuOpen = !sortMenuOpen;
      render();
    });
  }
  if ($('sortDirBtn')) {
    $('sortDirBtn').addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (kind !== 'sfx' && kind !== 'video') return;
      if (!libraryPrefs[kind]) {
        libraryPrefs[kind] = { sortMode: 'date', sortDir: 'desc', customOrder: [] };
      }
      var mode = ls ? ls.sanitizeSortMode(libraryPrefs[kind].sortMode) : libraryPrefs[kind].sortMode;
      if (mode === 'custom') return;
      var curDir = ls ? ls.sanitizeSortDir(libraryPrefs[kind].sortDir) : (libraryPrefs[kind].sortDir || 'desc');
      var nextDir = curDir === 'desc' ? 'asc' : 'desc';
      libraryPrefs[kind].sortDir = nextDir;
      save();
      if (mode === 'duration') {
        ensureDurationsForKind(kind);
      }
      render();
      var summary = ls ? ls.getSortSummaryLabel(mode, nextDir) : (mode + ' (' + nextDir + ')');
      status('Sorted: ' + summary);
    });
  }
  Array.prototype.forEach.call(document.querySelectorAll('.sortOptionItem'), function (optBtn) {
    optBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (kind !== 'sfx' && kind !== 'video') return;
      var rawMode = this.dataset.sort;
      if (!libraryPrefs[kind]) {
        libraryPrefs[kind] = { sortMode: 'date', sortDir: 'desc', customOrder: [] };
      }
      var nextMode = ls ? ls.sanitizeSortMode(rawMode) : rawMode;
      libraryPrefs[kind].sortMode = nextMode;
      if (nextMode !== 'custom') {
        libraryPrefs[kind].sortDir = ls ? ls.sanitizeSortDir(libraryPrefs[kind].sortDir) : (libraryPrefs[kind].sortDir || 'desc');
      }
      sortMenuOpen = false;
      save();
      if (nextMode === 'duration') {
        ensureDurationsForKind(kind);
      }
      render();
      var summary = ls ? ls.getSortSummaryLabel(nextMode, libraryPrefs[kind].sortDir) : nextMode;
      status('Sorted: ' + summary);
    });
  });

  if ($('adjImportTimelineBtn')) {
    $('adjImportTimelineBtn').addEventListener('click', openAdjImportModal);
  }
  if ($('adjModalCloseBtn')) $('adjModalCloseBtn').addEventListener('click', closeAdjImportModal);
  if ($('adjModalCancelBtn')) $('adjModalCancelBtn').addEventListener('click', closeAdjImportModal);
  if ($('adjModalSaveBtn')) $('adjModalSaveBtn').addEventListener('click', confirmSaveAdjImportModal);
  if ($('adjImportModal')) {
    $('adjImportModal').addEventListener('click', function (ev) {
      if (ev.target === this) closeAdjImportModal();
    });
  }
  if ($('newAdjustment')) {
    $('newAdjustment').addEventListener('click', function () {
      showAdjFeedback('', false);
      var arg = JSON.stringify(settings.adjustmentTemplatePath || '');
      cs.evalScript('AdabEditsHost.createAdjustmentLayer(' + arg + ')', function (r) {
        if (r === 'NO_CEP') {
          var noMsg = 'Open inside Adobe Premiere Pro to insert an Adjustment Layer at the playhead.';
          showAdjFeedback(noMsg, true);
          status(noMsg);
          return;
        }
        var msg = r || 'Command sent to Premiere';
        var isErr = /first|failed|cannot|no video/i.test(msg);
        showAdjFeedback(msg, isErr);
        status(msg);
      });
    });
  }
  if ($('linkAdjTemplateBtn')) {
    $('linkAdjTemplateBtn').addEventListener('click', function () {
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
          renderAdjustmentsView();
          var msg = 'Linked adjustment layer template: ' + picked[0];
          showAdjFeedback(msg, false);
          status(msg);
        }
      });
    });
  }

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

  $('closePreview').addEventListener('click', closePreviewPlayer);

  (function bindCustomPreviewControls() {
    var aud = $('audioPreview');
    var vid = $('videoPreview');
    var waveCanvas = $('previewWaveCanvas');
    var aPlayBtn = $('previewAudioPlayBtn');
    var aMuteBtn = $('previewAudioMuteBtn');
    var aVolSlider = $('previewAudioVol');
    var aFallbackSeek = $('previewAudioSeekFallback');
    var vPlayBtn = $('previewVideoPlayBtn');
    var vSeek = $('previewVideoSeek');
    var vMuteBtn = $('previewVideoMuteBtn');
    var vVolSlider = $('previewVideoVol');
    var vFsBtn = $('previewVideoFsBtn');
    var vStage = $('previewVideoStage');

    function seekAudioByPointer(ev) {
      if (!aud || !waveCanvas) return;
      var rect = waveCanvas.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      var dur = isFinite(aud.duration) && aud.duration > 0 ? aud.duration : (previewPlayerState.durationSec || 0);
      if (dur <= 0) return;
      var frac = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      aud.currentTime = frac * dur;
      syncPreviewAudioUi();
    }

    if (waveCanvas) {
      waveCanvas.addEventListener('pointerdown', function (ev) {
        previewPlayerState.canvasPointerDown = true;
        seekAudioByPointer(ev);
      });
      window.addEventListener('pointermove', function (ev) {
        if (previewPlayerState.canvasPointerDown) seekAudioByPointer(ev);
      });
      window.addEventListener('pointerup', function () {
        previewPlayerState.canvasPointerDown = false;
      });
    }

    if (aFallbackSeek && aud) {
      aFallbackSeek.addEventListener('input', function () {
        var dur = isFinite(aud.duration) && aud.duration > 0 ? aud.duration : (previewPlayerState.durationSec || 0);
        if (dur > 0) aud.currentTime = Math.max(0, Math.min(dur, Number(this.value) || 0));
        syncSliderFill(this);
        syncPreviewAudioUi();
      });
    }

    if (aPlayBtn && aud) {
      aPlayBtn.addEventListener('click', function () {
        if (!aud.paused && !aud.ended) {
          aud.pause();
        } else {
          if (aud.ended) aud.currentTime = 0;
          aud.play().catch(function (err) {
            if ($('previewAudioError')) {
              $('previewAudioError').textContent = 'Cannot play audio: ' + err.message;
              $('previewAudioError').classList.remove('hidden');
            }
          });
        }
        syncPreviewAudioUi();
      });
    }

    if (aMuteBtn && aud) {
      aMuteBtn.addEventListener('click', function () {
        aud.muted = !aud.muted;
        updatePreviewPlayIcons();
      });
    }

    if (aVolSlider && aud) {
      aVolSlider.addEventListener('input', function () {
        var v = Math.max(0, Math.min(1, Number(this.value) || 0));
        aud.volume = v;
        if (v > 0 && aud.muted) aud.muted = false;
        syncSliderFill(this);
        updatePreviewPlayIcons();
      });
    }

    if (aud) {
      aud.addEventListener('loadedmetadata', syncPreviewAudioUi);
      aud.addEventListener('timeupdate', syncPreviewAudioUi);
      aud.addEventListener('play', syncPreviewAudioUi);
      aud.addEventListener('pause', syncPreviewAudioUi);
      aud.addEventListener('ended', syncPreviewAudioUi);
      aud.addEventListener('volumechange', updatePreviewPlayIcons);
      aud.addEventListener('error', function () {
        if (previewPlayerState.mode !== 'sfx') return;
        if ($('previewAudioError')) {
          $('previewAudioError').textContent = 'Audio file could not be loaded or is in an unsupported format.';
          $('previewAudioError').classList.remove('hidden');
        }
        updatePreviewPlayIcons();
      });
    }

    function toggleVideoPlayback() {
      if (!vid) return;
      if (!vid.paused && !vid.ended) {
        vid.pause();
      } else {
        if (vid.ended) vid.currentTime = 0;
        vid.play().catch(function (err) {
          if ($('previewVideoError')) {
            $('previewVideoError').textContent = 'Cannot play video: ' + err.message;
            $('previewVideoError').classList.remove('hidden');
          }
        });
      }
      syncPreviewVideoUi();
    }

    if (vPlayBtn) vPlayBtn.addEventListener('click', toggleVideoPlayback);
    if (vid) vid.addEventListener('click', toggleVideoPlayback);

    if (vSeek && vid) {
      vSeek.addEventListener('pointerdown', function () { previewPlayerState.videoSeeking = true; });
      vSeek.addEventListener('pointerup', function () { previewPlayerState.videoSeeking = false; });
      vSeek.addEventListener('input', function () {
        var dur = isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
        if (dur > 0) vid.currentTime = Math.max(0, Math.min(dur, Number(this.value) || 0));
        syncSliderFill(this);
        if ($('previewVideoTime')) {
          $('previewVideoTime').textContent = formatPlayerTime(Number(this.value) || 0) + ' / ' + formatPlayerTime(dur);
        }
      });
      vSeek.addEventListener('change', function () {
        previewPlayerState.videoSeeking = false;
        syncPreviewVideoUi();
      });
    }

    if (vMuteBtn && vid) {
      vMuteBtn.addEventListener('click', function () {
        vid.muted = !vid.muted;
        updatePreviewPlayIcons();
      });
    }

    if (vVolSlider && vid) {
      vVolSlider.addEventListener('input', function () {
        var v = Math.max(0, Math.min(1, Number(this.value) || 0));
        vid.volume = v;
        if (v > 0 && vid.muted) vid.muted = false;
        syncSliderFill(this);
        updatePreviewPlayIcons();
      });
    }

    if (vFsBtn) {
      vFsBtn.addEventListener('click', function () {
        var fsActive = document.fullscreenElement || document.webkitFullscreenElement;
        if (fsActive) {
          if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
          else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
          return;
        }
        var target = vStage || vid;
        if (!target) return;
        if (target.requestFullscreen) target.requestFullscreen().catch(function () {});
        else if (target.webkitRequestFullscreen) target.webkitRequestFullscreen();
      });
    }

    if (vid) {
      vid.addEventListener('loadedmetadata', syncPreviewVideoUi);
      vid.addEventListener('timeupdate', syncPreviewVideoUi);
      vid.addEventListener('play', syncPreviewVideoUi);
      vid.addEventListener('pause', syncPreviewVideoUi);
      vid.addEventListener('ended', syncPreviewVideoUi);
      vid.addEventListener('volumechange', updatePreviewPlayIcons);
      vid.addEventListener('error', function () {
        if (previewPlayerState.mode !== 'video') return;
        if ($('previewVideoError')) {
          $('previewVideoError').textContent = 'Video preview unavailable for this codec or missing file.';
          $('previewVideoError').classList.remove('hidden');
        }
        updatePreviewPlayIcons();
      });
    }
  })();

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

  // Internal Library DnD (tail drop + parent folder drop zone) & Global OS Drag-and-Drop
  var assetListEl = $('assetList');
  var parentDropZoneEl = $('parentFolderDropZone');

  if (parentDropZoneEl) {
    parentDropZoneEl.addEventListener('dragenter', function (e) {
      if (!draggingArrangeItem || !editArrangeByKind[kind]) return;
      e.preventDefault();
      e.stopPropagation();
    });
    parentDropZoneEl.addEventListener('dragover', function (e) {
      if (!draggingArrangeItem || !editArrangeByKind[kind]) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      parentDropZoneEl.classList.add('is-drop-into');
    });
    parentDropZoneEl.addEventListener('dragleave', function (e) {
      if (e.relatedTarget && parentDropZoneEl.contains(e.relatedTarget)) return;
      parentDropZoneEl.classList.remove('is-drop-into');
    });
    parentDropZoneEl.addEventListener('drop', function (e) {
      if (!draggingArrangeItem || !editArrangeByKind[kind]) return;
      e.preventDefault();
      e.stopPropagation();
      var info = draggingArrangeItem;
      draggingArrangeItem = null;
      internalDragActive = false;
      clearAllDropIndicators();
      var targetParentId = parentDropZoneEl.dataset.targetParentId || null;
      moveDraggedEntryIntoFolder(info, targetParentId);
    });
  }

  if (assetListEl) {
    assetListEl.addEventListener('dragover', function (e) {
      if (!draggingArrangeItem || !editArrangeByKind[kind]) return;
      if (e.target && e.target.closest && e.target.closest('.dragArrangeRow')) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      assetListEl.classList.add('is-drop-tail');
    });
    assetListEl.addEventListener('dragleave', function (e) {
      if (!e.relatedTarget || !assetListEl.contains(e.relatedTarget)) {
        assetListEl.classList.remove('is-drop-tail');
      }
    });
    assetListEl.addEventListener('drop', function (e) {
      if (!draggingArrangeItem || !editArrangeByKind[kind]) return;
      if (e.target && e.target.closest && e.target.closest('.dragArrangeRow')) return;
      e.preventDefault();
      e.stopPropagation();
      var info = draggingArrangeItem;
      draggingArrangeItem = null;
      internalDragActive = false;
      clearAllDropIndicators();
      applyCustomReorder(info.key, '__end__', 'end', currentRenderedEntries);
    });
  }

  function hasDraggedFiles(e) {
    if (internalDragActive || draggingArrangeItem || !e || !e.dataTransfer) return false;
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

  function isInternalPanelDrag(e) {
    if (internalDragActive || draggingArrangeItem || activeDraggingSequence || activeDraggingAdjustment) return true;
    var types = e && e.dataTransfer && e.dataTransfer.types;
    if (types) {
      for (var i = 0; i < types.length; i++) {
        if (types[i] === 'application/x-adabedits-arrange' || types[i] === 'com.adobe.cep.dnd.file.0') {
          return true;
        }
      }
    }
    return false;
  }

  function handleGlobalDragOver(e) {
    if (isInternalPanelDrag(e)) return;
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
    if (isInternalPanelDrag(e)) {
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

  window.addEventListener('dragenter', handleGlobalDragOver, false);
  window.addEventListener('dragover', handleGlobalDragOver, false);
  window.addEventListener('dragleave', function (e) {
    if (!e.relatedTarget || e.relatedTarget === document.documentElement) {
      if (assetListEl) assetListEl.classList.remove('drop-active');
      setConverterDropActive(false);
    }
  }, false);
  window.addEventListener('drop', handleGlobalDrop, false);
  window.addEventListener('dragend', function () {
    internalDragActive = false;
    draggingArrangeItem = null;
    clearAllDropIndicators();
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
              var msg = res.message || ('Unpacked "' + droppedSeq.name + '" on drop.');
              if (res.warnings && res.warnings.length) msg += ' Note: ' + res.warnings[0];
              showSeqFeedback(msg, false);
              status(msg);
            } else if (res && res.error) {
              showSeqFeedback(res.error, true);
              status(res.error);
            }
          } catch (ignore) {}
        });
      }, 180);
    }
    if (activeDraggingAdjustment) {
      var droppedAdj = activeDraggingAdjustment;
      activeDraggingAdjustment = null;
      setTimeout(function () {
        var payloadAdj = JSON.stringify(droppedAdj);
        var tpl = settings.adjustmentTemplatePath || '';
        cs.evalScript(
          'AdabEditsHost.unpackDroppedAdjustment(' + JSON.stringify(payloadAdj) + ', ' + JSON.stringify(tpl) + ', "_adabedits_adj_drop_anchor.wav")',
          function (raw) {
            if (raw === 'NO_CEP') return;
            try {
              var res = JSON.parse(raw);
              if (res && res.ok) {
                showAdjFeedback(res.message || ('Inserted "' + droppedAdj.name + '" on drop.'), false);
                status(res.message || ('Inserted "' + droppedAdj.name + '"'));
              } else if (res && res.error) {
                showAdjFeedback(res.error, true);
                status(res.error);
              }
            } catch (ignore) {}
          }
        );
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
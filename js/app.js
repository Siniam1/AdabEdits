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
      processedDir = path.join(libraryDir, 'processed');
      if (!fs.existsSync(libraryDir)) fs.mkdirSync(libraryDir, { recursive: true });
      if (!fs.existsSync(processedDir)) fs.mkdirSync(processedDir, { recursive: true });
    }
  } catch (e) {
    console.error('Node storage initialization failed:', e);
  }

  var assets = [];
  var settings = { customDemucsPath: '', adjustmentTemplatePath: '' };
  var kind = 'sfx';

  // Audio Editor isolated session state
  var editing = null;
  var editorDraft = null;
  var decodedAudio = null;
  var waveformPeaks = null;
  var audioCtx = null;
  var activeWebPreview = null; // { source, gainNode, startedAt, startOffset, stopAt, mode, rafId }
  var waveDrag = null;
  var originalAudioRaf = null;

  // Stem separation state
  var stemBackend = null;
  var stemSelectedFile = '';
  var stemResults = [];
  var stemPreviewingPath = null;
  var stemRunning = false;

  // Global drag & native dialog guards
  var internalDragActive = false;
  var nativeDialogBusy = false;

  var $ = function (id) { return document.getElementById(id); };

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
      writeJsonAtomic(dataFile, assets);
      return true;
    } catch (e) {
      status('Could not save library: ' + e.message);
      return false;
    }
  }

  function saveSettings() {
    try {
      writeJsonAtomic(settingsFile, settings);
    } catch (ignore) {}
  }

  function loadSettings() {
    try {
      if (fs && settingsFile && fs.existsSync(settingsFile)) {
        var parsed = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          settings.customDemucsPath = parsed.customDemucsPath || '';
          settings.adjustmentTemplatePath = parsed.adjustmentTemplatePath || '';
        }
      }
    } catch (ignore) {}
  }

  function normalizeAsset(a) {
    if (!a || typeof a !== 'object') return null;
    if (!a.edits || typeof a.edits !== 'object') {
      a.edits = { inPoint: 0, outPoint: null, gainDb: 0 };
    } else {
      a.edits = {
        inPoint: Number(a.edits.inPoint) || 0,
        outPoint: a.edits.outPoint === null || a.edits.outPoint === undefined || a.edits.outPoint === '' ? null : Number(a.edits.outPoint),
        gainDb: Number(a.edits.gainDb) || 0
      };
    }
    if (a.processedPath && fs && !fs.existsSync(a.processedPath)) {
      a.processedPath = null;
      a.processed = null;
    }
    return a;
  }

  function load() {
    loadSettings();
    try {
      if (fs && dataFile && fs.existsSync(dataFile)) {
        var parsed = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
        if (Array.isArray(parsed)) {
          assets = parsed.map(normalizeAsset).filter(Boolean);
        }
      }
    } catch (e) {
      assets = [];
      status('Library could not be read: ' + e.message);
    }
    render();
    refreshStemBackend();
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

  function fileUrl(p) {
    if (!p) return '';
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
      edits: { inPoint: 0, outPoint: null, gainDb: 0 },
      processedPath: null
    });
    return k;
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
      x.classList.toggle('active', x.dataset.kind === targetKind);
    });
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
        var fallback = $('browserFileFallback');
        if (fallback) {
          fallback.accept = opts.accept || 'audio/*,video/*';
          fallback.multiple = !!opts.multiple;
          fallback.onchange = function () {
            var list = [];
            if (this.files && this.files.length) {
              for (var i = 0; i < this.files.length; i++) {
                if (this.files[i].path) list.push(this.files[i].path);
              }
            }
            resolve(list);
          };
          fallback.value = '';
          fallback.click();
          return;
        }
      }

      status('File picker requires Premiere CEP or Windows Explorer runtime.');
      resolve([]);
    });
  }

  function openDialog(folder) {
    var winFilter = kind === 'video'
      ? 'Video Clips|*.mp4;*.mov;*.m4v;*.avi;*.mkv;*.wmv;*.webm|All Supported Media|*.wav;*.mp3;*.m4a;*.aac;*.aif;*.aiff;*.flac;*.ogg;*.mp4;*.mov;*.m4v;*.avi;*.mkv;*.wmv;*.webm|Sound FX|*.wav;*.mp3;*.m4a;*.aac;*.aif;*.aiff;*.flac;*.ogg|All Files|*.*'
      : 'Sound FX & Media|*.wav;*.mp3;*.m4a;*.aac;*.aif;*.aiff;*.flac;*.ogg;*.mp4;*.mov;*.m4v;*.avi;*.mkv;*.wmv;*.webm|Sound FX|*.wav;*.mp3;*.m4a;*.aac;*.aif;*.aiff;*.flac;*.ogg|Video Clips|*.mp4;*.mov;*.m4v;*.avi;*.mkv;*.wmv;*.webm|All Files|*.*';

    status(folder ? 'Opening Windows Explorer to pick a folder…' : 'Opening Windows Explorer…');
    pickNativePaths({
      multiple: !folder,
      folder: !!folder,
      title: folder ? 'Choose a folder to import media' : 'Add sound effects or video clips',
      winFilter: winFilter,
      cepExts: null,
      accept: 'audio/*,video/*'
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
    $('preview').classList.remove('hidden');
    $('previewName').textContent = a.name;
    var aud = $('audioPreview');
    var vid = $('videoPreview');
    aud.pause();
    vid.pause();
    aud.style.display = a.kind === 'sfx' ? 'block' : 'none';
    vid.style.display = a.kind === 'video' ? 'block' : 'none';
    if (a.kind === 'sfx') {
      aud.src = fileUrl(effectivePath(a));
      aud.load();
    } else {
      vid.src = fileUrl(a.path);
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

  function render() {
    var list = $('assetList');
    var stemView = $('stemView');
    var toolbar = $('libraryToolbar');

    populateStemLibrarySelect();

    if (kind === 'stems') {
      list.classList.add('hidden');
      toolbar.classList.add('hidden');
      stemView.classList.remove('hidden');
      return;
    }

    stemView.classList.add('hidden');
    toolbar.classList.remove('hidden');
    list.classList.remove('hidden');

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

    var items = assets.filter(function (a) {
      return a.kind === kind && (a.name + ' ' + a.ext).toLowerCase().indexOf(q) >= 0;
    });
    $('count').textContent = items.length + ' ASSET' + (items.length === 1 ? '' : 'S');

    if (!items.length) {
      list.innerHTML = '<div class="empty"><div class="emptyicon">＋</div><strong>No ' + (kind === 'sfx' ? 'sound effects' : 'video clips') + ' yet</strong><span>Use + Add, + Add folder, or drag files here.</span></div>';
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
      th.textContent = kind === 'sfx' ? '♫' : '▶';

      var meta = document.createElement('div');
      meta.className = 'meta';
      var nm = document.createElement('div');
      nm.className = 'name';
      nm.textContent = a.name;

      var dt = document.createElement('div');
      dt.className = 'detail';
      var changed = a.kind === 'sfx' && a.processedPath && a.edits &&
        (Number(a.edits.gainDb) !== 0 || Number(a.edits.inPoint) > 0 || a.edits.outPoint !== null);
      dt.textContent = a.ext.toUpperCase() + (a.size ? ' · ' + humanSize(a.size) : '') + (changed ? ' · EDITED WAV' : '');
      meta.appendChild(nm);
      meta.appendChild(dt);

      var actions = document.createElement('div');
      actions.className = 'assetActions';

      if (kind === 'sfx') {
        var ed = document.createElement('button');
        ed.className = 'smallbtn';
        ed.type = 'button';
        ed.title = 'Edit audio';
        ed.textContent = '✎';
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
        pb.textContent = '▶';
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
      rm.textContent = '×';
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
    var p = $('editorAudio');
    var origPlaying = (p && !p.paused && !p.ended) || (activeWebPreview && activeWebPreview.mode === 'original');
    var editPlaying = activeWebPreview && activeWebPreview.mode === 'edited';

    if (origBtn) {
      origBtn.textContent = origPlaying ? '❚❚ Pause original' : '▶ Preview original';
      origBtn.classList.toggle('is-playing', !!origPlaying);
    }
    if (editBtn) {
      editBtn.textContent = editPlaying ? '❚❚ Stop edited' : '▶ Preview edited';
      editBtn.classList.toggle('is-playing', !!editPlaying);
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
    var cssH = rect.height > 40 ? rect.height : 110;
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
    syncCanvasResolution(c);
    var w = c.width;
    var h = c.height;
    ctx.clearRect(0, 0, w, h);

    if (!decodedAudio || !waveformPeaks || !waveformPeaks.min.length) {
      return;
    }

    var bins = waveformPeaks.min.length;
    var midY = h / 2;

    // Subtle center axis
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();

    // Waveform envelope scaled smoothly across canvas width
    ctx.strokeStyle = '#e5e5e5';
    ctx.lineWidth = Math.max(1, w / bins);
    ctx.beginPath();
    for (var x = 0; x < w; x++) {
      var binIdx = Math.min(bins - 1, Math.floor((x / w) * bins));
      var lo = waveformPeaks.min[binIdx];
      var hi = waveformPeaks.max[binIdx];
      var y1 = (1 - hi) * midY;
      var y2 = (1 - lo) * midY;
      if (y2 - y1 < 1.2) {
        y1 = midY - 0.6;
        y2 = midY + 0.6;
      }
      ctx.moveTo(x + 0.5, y1);
      ctx.lineTo(x + 0.5, y2);
    }
    ctx.stroke();

    var dur = decodedAudio.duration || 1;
    var inn = editorDraft ? Number(editorDraft.inPoint) || 0 : 0;
    var out = editorDraft && editorDraft.outPoint !== null ? Number(editorDraft.outPoint) : dur;
    var inX = Math.max(0, Math.min(w, (inn / dur) * w));
    var outX = Math.max(inX, Math.min(w, (out / dur) * w));

    // Dim trimmed-out regions
    ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
    if (inX > 0) ctx.fillRect(0, 0, inX, h);
    if (outX < w) ctx.fillRect(outX, 0, w - outX, h);

    // Crisp white In/Out markers with grip pills at top
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, Math.round(w / 320));
    ctx.beginPath();
    ctx.moveTo(inX, 0);
    ctx.lineTo(inX, h);
    ctx.moveTo(outX, 0);
    ctx.lineTo(outX, h);
    ctx.stroke();

    var tabW = Math.max(8, Math.round(w / 60));
    var tabH = Math.max(6, Math.round(h / 16));
    ctx.fillRect(Math.min(w - tabW, Math.max(0, inX - tabW / 2)), 0, tabW, tabH);
    ctx.fillRect(Math.min(w - tabW, Math.max(0, outX - tabW / 2)), 0, tabW, tabH);

    // Active playhead cursor
    var playSec = getCurrentPlayheadSec();
    if (playSec !== null && dur > 0) {
      var px = Math.max(0, Math.min(w, (playSec / dur) * w));
      ctx.strokeStyle = '#ff453a';
      ctx.lineWidth = Math.max(1.5, w / 450);
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
    }
  }

  function getEditorDuration() {
    if (decodedAudio && decodedAudio.duration > 0) return decodedAudio.duration;
    var p = $('editorAudio');
    if (p && isFinite(p.duration) && p.duration > 0) return p.duration;
    return 0;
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

    editorDraft = { inPoint: inn, outPoint: out, gainDb: gain };
    $('gainValue').textContent = gain.toFixed(1) + ' dB';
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

    window.AdabEditsAudioDecoder.decodeAudioFile({
      filePath: a.path,
      ext: a.ext,
      audioContext: getAudioCtx(),
      ffmpegBin: stemBackend && stemBackend.ffmpegBin
    }).then(function (decoded) {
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

    var savedEdits = a.edits || { inPoint: 0, outPoint: null, gainDb: 0 };
    editorDraft = {
      inPoint: Number(savedEdits.inPoint) || 0,
      outPoint: savedEdits.outPoint === null || savedEdits.outPoint === undefined ? null : Number(savedEdits.outPoint),
      gainDb: Number(savedEdits.gainDb) || 0
    };

    $('editor').classList.remove('hidden');
    $('editorTitle').textContent = a.name;
    $('editorSubtitle').textContent = a.path;
    $('editIn').value = editorDraft.inPoint.toFixed(3);
    $('editOut').value = editorDraft.outPoint === null ? '' : editorDraft.outPoint.toFixed(3);
    $('editGain').value = editorDraft.gainDb;
    $('gainValue').textContent = editorDraft.gainDb.toFixed(1) + ' dB';
    $('waveTimeReadout').textContent = '0.000s';
    $('revertEdit').classList.toggle('hidden', !a.processedPath);
    showEditorFeedback('', '');

    // Original audio preview is wired completely independently of waveform decoding
    var p = $('editorAudio');
    p.pause();
    p.removeAttribute('data-failed');
    p.src = fileUrl(a.path);
    p.load();
    updatePreviewButtons();

    loadWaveform(a);
  }

  function closeEditor() {
    stopAllEditorAudio();
    $('editor').classList.add('hidden');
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
    var audioBuf = window.AdabEditsAudioDecoder.toAudioBuffer(ctx, decodedAudio);
    var src = ctx.createBufferSource();
    src.buffer = audioBuf;
    var gainNode = ctx.createGain();
    gainNode.gain.value = Math.pow(10, gainDb / 20);
    src.connect(gainNode);
    gainNode.connect(ctx.destination);

    var dur = outSec - inSec;
    var previewState = {
      source: src,
      gainNode: gainNode,
      startedAt: ctx.currentTime,
      startOffset: inSec,
      stopAt: outSec,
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

    src.start(0, inSec, dur);
    updatePreviewButtons();

    function tickWeb() {
      if (activeWebPreview !== previewState) return;
      var cur = Math.min(outSec, inSec + Math.max(0, ctx.currentTime - previewState.startedAt));
      $('waveTimeReadout').textContent = cur.toFixed(3) + 's';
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

    var expectedUrl = fileUrl(editing.path);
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
    if (!fs || !processedDir) {
      var fsMsg = 'Cannot save WAV: Node filesystem storage is unavailable outside CEP.';
      showEditorFeedback(fsMsg, 'err');
      status(fsMsg);
      return;
    }

    var inPoint = Math.max(0, Number(editorDraft.inPoint) || 0);
    var outPoint = editorDraft.outPoint === null ? decodedAudio.duration : Number(editorDraft.outPoint);
    var gainDb = Number(editorDraft.gainDb) || 0;

    if (!isFinite(outPoint) || outPoint <= inPoint) {
      var trimMsg = 'Out point must be greater than In point.';
      showEditorFeedback(trimMsg, 'err');
      status(trimMsg);
      return;
    }

    try {
      var wavBytes = window.AdabEditsAudioDecoder.encodeWavPcm16(decodedAudio, inPoint, outPoint, gainDb);
      var dest = path.join(processedDir, a.id + '_edited.wav');
      var tmpDest = dest + '.tmp';
      fs.writeFileSync(tmpDest, wavBytes);
      try {
        fs.renameSync(tmpDest, dest);
      } catch (renameErr) {
        fs.writeFileSync(dest, wavBytes);
        try { if (fs.existsSync(tmpDest)) fs.unlinkSync(tmpDest); } catch (ignore) {}
      }

      a.edits = { inPoint: inPoint, outPoint: outPoint, gainDb: gainDb };
      a.processedPath = dest;
      a.processed = {
        format: 'wav-pcm16',
        source: a.path,
        created: Date.now(),
        duration: outPoint - inPoint
      };

      if (!save()) {
        showEditorFeedback('Processed WAV written, but library.json failed to update.', 'err');
        return;
      }

      render();
      $('revertEdit').classList.remove('hidden');
      var okMsg = 'Saved edited WAV (' + (outPoint - inPoint).toFixed(2) + 's · ' + gainDb.toFixed(1) + ' dB). Timeline drag will use the processed file.';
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
    a.edits = { inPoint: 0, outPoint: null, gainDb: 0 };
    a.processedPath = null;
    a.processed = null;

    var max = getEditorDuration();
    editorDraft = { inPoint: 0, outPoint: max > 0 ? max : null, gainDb: 0 };
    $('editIn').value = '0.000';
    $('editOut').value = max > 0 ? max.toFixed(3) : '';
    $('editGain').value = '0';
    $('gainValue').textContent = '0.0 dB';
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
    if (modal) modal.classList.add('hidden');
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

    $('stemVerifyModal').classList.remove('hidden');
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
      playBtn.className = 'smallbtn';
      playBtn.type = 'button';
      playBtn.title = 'Preview ' + stem.label;
      var isPlaying = stemPreviewingPath === stem.path && aud && !aud.paused;
      playBtn.textContent = isPlaying ? '❚❚' : '▶';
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
      status('Select an audio file first in the Stems tab.');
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
    if (editing && decodedAudio) drawWaveform();
  });

  $('editIn').addEventListener('input', syncDraftFromInputs);
  $('editOut').addEventListener('input', syncDraftFromInputs);
  $('editGain').addEventListener('input', syncDraftFromInputs);
  $('editIn').addEventListener('change', syncDraftFromInputs);
  $('editOut').addEventListener('change', syncDraftFromInputs);
  $('editGain').addEventListener('change', syncDraftFromInputs);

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
      kind = b.dataset.kind;
      document.querySelectorAll('.tab').forEach(function (x) {
        x.classList.toggle('active', x === b);
      });
      $('preview').classList.add('hidden');
      render();
      if (kind === 'stems') refreshStemBackend();
    });
  });

  $('addBtn').addEventListener('click', function () { openDialog(false); });
  $('folderBtn').addEventListener('click', function () { openDialog(true); });
  $('refreshBtn').addEventListener('click', function () {
    load();
    status('Library refreshed');
  });
  $('search').addEventListener('input', render);

  $('closePreview').addEventListener('click', function () {
    $('audioPreview').pause();
    $('videoPreview').pause();
    $('preview').classList.add('hidden');
  });

  $('settingsBtn').addEventListener('click', function () {
    status('Library folder: ' + (libraryDir || 'unavailable'));
  });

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

  function handleGlobalDragOver(e) {
    if (internalDragActive) return;
    e.preventDefault();
    if (hasDraggedFiles(e)) {
      try { e.dataTransfer.dropEffect = 'copy'; } catch (ignore) {}
      if (assetListEl) assetListEl.classList.add('drop-active');
    }
  }

  function handleGlobalDrop(e) {
    if (assetListEl) assetListEl.classList.remove('drop-active');
    if (internalDragActive) {
      internalDragActive = false;
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    var paths = extractDroppedPaths(e);
    if (paths.length) {
      addPaths(paths);
    }
  }

  window.addEventListener('dragenter', handleGlobalDragOver, true);
  window.addEventListener('dragover', handleGlobalDragOver, true);
  document.addEventListener('dragover', handleGlobalDragOver, true);
  window.addEventListener('dragleave', function (e) {
    if (!e.relatedTarget || e.relatedTarget === document.documentElement) {
      if (assetListEl) assetListEl.classList.remove('drop-active');
    }
  }, true);
  window.addEventListener('drop', handleGlobalDrop, true);
  document.addEventListener('drop', handleGlobalDrop, true);
  window.addEventListener('dragend', function () {
    internalDragActive = false;
    if (assetListEl) assetListEl.classList.remove('drop-active');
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

  load();
})();
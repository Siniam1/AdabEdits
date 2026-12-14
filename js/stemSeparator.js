(function (root) {
  'use strict';

  function getNodeModules() {
    if (typeof require !== 'function') return null;
    try {
      return {
        fs: require('fs'),
        path: require('path'),
        os: require('os'),
        cp: require('child_process'),
        http: require('http'),
        https: require('https')
      };
    } catch (e) {
      return null;
    }
  }

  function findExecutableInPath(node, names) {
    var envPath = process.env.PATH || process.env.Path || '';
    var sep = process.platform === 'win32' ? ';' : ':';
    var dirs = envPath.split(sep).filter(Boolean);
    for (var i = 0; i < dirs.length; i++) {
      for (var j = 0; j < names.length; j++) {
        var candidate = node.path.join(dirs[i], names[j]);
        try {
          if (node.fs.existsSync(candidate) && node.fs.statSync(candidate).isFile()) {
            return candidate;
          }
        } catch (ignore) {}
      }
    }
    return null;
  }

  function resolveEngineRoot(node, rootDir, label) {
    var fs = node.fs;
    var path = node.path;
    var exeName = process.platform === 'win32' ? 'demucs-cxfreeze.exe' : 'demucs-cxfreeze';
    var ffName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';

    var demucsExe = path.join(rootDir, 'ThirdPartyApps', 'demucs-cxfreeze', exeName);
    if (!fs.existsSync(demucsExe)) {
      var directExe = path.join(rootDir, exeName);
      if (!fs.existsSync(directExe)) return null;
      demucsExe = directExe;
    }

    var modelsDir = path.join(rootDir, 'Models');
    var ffmpegBin = path.join(rootDir, 'ThirdPartyApps', 'ffmpeg', 'bin', ffName);
    if (!fs.existsSync(ffmpegBin)) {
      var altFf = path.join(rootDir, 'ffmpeg', 'bin', ffName);
      ffmpegBin = fs.existsSync(altFf) ? altFf : null;
    }

    return {
      command: demucsExe,
      baseArgs: [],
      modelsDir: fs.existsSync(modelsDir) ? modelsDir : null,
      ffmpegBin: ffmpegBin,
      installDir: rootDir,
      source: label || ('Local Demucs (' + rootDir + ')')
    };
  }

  function resolveCustomTarget(node, targetPath) {
    var fs = node.fs;
    var path = node.path;
    if (!targetPath || !fs.existsSync(targetPath)) return null;

    var st = fs.statSync(targetPath);
    var dir = st.isDirectory() ? targetPath : path.dirname(targetPath);

    var r0 = resolveEngineRoot(node, dir, 'Installed Demucs engine');
    if (r0) return r0;

    var oneUp = path.resolve(dir, '..');
    var r1 = resolveEngineRoot(node, oneUp, 'Installed Demucs engine');
    if (r1) return r1;

    var twoUp = path.resolve(dir, '..', '..');
    var r2 = resolveEngineRoot(node, twoUp, 'Installed Demucs engine');
    if (r2) return r2;

    if (st.isFile()) {
      var mDir = path.join(dir, 'Models');
      return {
        command: targetPath,
        baseArgs: [],
        modelsDir: fs.existsSync(mDir) ? mDir : null,
        ffmpegBin: null,
        installDir: dir,
        source: 'Custom executable'
      };
    }

    return null;
  }

  function detectNvidiaGpu(node) {
    return new Promise(function (resolve) {
      if (!node) {
        resolve({ available: false, name: null });
        return;
      }
      var smi = process.platform === 'win32'
        ? findExecutableInPath(node, ['nvidia-smi.exe']) || 'C:\\Windows\\System32\\nvidia-smi.exe'
        : findExecutableInPath(node, ['nvidia-smi']);

      if (!smi || (process.platform === 'win32' && !node.fs.existsSync(smi))) {
        resolve({ available: false, name: null });
        return;
      }

      node.cp.execFile(smi, ['--query-gpu=name,memory.total', '--format=csv,noheader'], { timeout: 4000 }, function (err, stdout) {
        if (err || !stdout || !stdout.trim()) {
          resolve({ available: false, name: null });
          return;
        }
        var firstLine = stdout.trim().split(/\r?\n/)[0].trim();
        resolve({ available: true, name: firstLine });
      });
    });
  }

  function detectBackend(options) {
    options = options || {};
    var node = getNodeModules();
    if (!node) {
      return Promise.resolve({
        available: false,
        reason: 'Node.js runtime is disabled in CEP.',
        command: null,
        baseArgs: [],
        modelsDir: null,
        ffmpegBin: null,
        installDir: null,
        source: null,
        gpu: { available: false, name: null }
      });
    }

    var path = node.path;
    var os = node.os;
    var appData = process.env.APPDATA || os.homedir();
    var libraryDir = options.libraryDir || path.join(appData, 'AdabEdits');
    var defaultEngineDir = path.join(libraryDir, 'stem-engine');

    var found = null;
    if (options.customPath) {
      found = resolveCustomTarget(node, options.customPath);
    }
    if (!found) {
      found = resolveEngineRoot(node, defaultEngineDir, 'AdabEdits stem-engine');
    }

    if (!found) {
      var demucsCli = findExecutableInPath(node, process.platform === 'win32' ? ['demucs.exe', 'demucs.cmd'] : ['demucs']);
      if (demucsCli) {
        found = { command: demucsCli, baseArgs: [], modelsDir: null, ffmpegBin: null, installDir: null, source: 'System PATH (demucs)' };
      } else {
        var py = findExecutableInPath(node, process.platform === 'win32' ? ['python.exe', 'py.exe'] : ['python3', 'python']);
        if (py) {
          try {
            var check = node.cp.spawnSync(py, ['-m', 'demucs', '--help'], { timeout: 5000, windowsHide: true });
            if (check && check.status === 0) {
              found = { command: py, baseArgs: ['-m', 'demucs'], modelsDir: null, ffmpegBin: null, installDir: null, source: 'Python (-m demucs)' };
            }
          } catch (ignore) {}
        }
      }
    }

    var systemFfmpeg = findExecutableInPath(node, process.platform === 'win32' ? ['ffmpeg.exe'] : ['ffmpeg']);

    return detectNvidiaGpu(node).then(function (gpu) {
      if (!found) {
        return {
          available: false,
          reason: 'Demucs engine not installed in the selected folder yet. Choose an install folder below and click Download & Install.',
          command: null,
          baseArgs: [],
          modelsDir: null,
          ffmpegBin: systemFfmpeg,
          installDir: options.customPath || defaultEngineDir,
          source: null,
          gpu: gpu
        };
      }
      return {
        available: true,
        reason: null,
        command: found.command,
        baseArgs: found.baseArgs,
        modelsDir: found.modelsDir,
        ffmpegBin: found.ffmpegBin || systemFfmpeg,
        installDir: found.installDir,
        source: found.source,
        gpu: gpu
      };
    });
  }

  // ==================== FILE & ARCHIVE VERIFICATION ====================

  function readFileSlice(fs, filePath, start, len) {
    var fd = fs.openSync(filePath, 'r');
    try {
      var buf = Buffer.alloc(len);
      var bytesRead = fs.readSync(fd, buf, 0, len, start);
      return buf.subarray(0, bytesRead);
    } finally {
      fs.closeSync(fd);
    }
  }

  function verifyZipFile(fs, filePath) {
    if (!fs.existsSync(filePath)) return { ok: false, reason: 'missing', size: 0 };
    var st = fs.statSync(filePath);
    if (!st.isFile() || st.size < 22) return { ok: false, reason: 'incomplete', size: st.size };
    var head = readFileSlice(fs, filePath, 0, 4);
    if (head[0] !== 0x50 || head[1] !== 0x4B) {
      return { ok: false, reason: 'invalid zip header', size: st.size };
    }
    var tailStart = Math.max(0, st.size - 65557);
    var tail = readFileSlice(fs, filePath, tailStart, st.size - tailStart);
    var eocd = Buffer.from([0x50, 0x4B, 0x05, 0x06]);
    if (tail.indexOf(eocd) === -1) {
      return { ok: false, reason: 'truncated zip (missing EOCD)', size: st.size };
    }
    return { ok: true, reason: 'valid zip', size: st.size };
  }

  function verify7zFile(fs, filePath) {
    if (!fs.existsSync(filePath)) return { ok: false, reason: 'missing', size: 0 };
    var st = fs.statSync(filePath);
    if (!st.isFile() || st.size < 32) return { ok: false, reason: 'incomplete', size: st.size };
    var head = readFileSlice(fs, filePath, 0, 6);
    var sig = [0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C];
    for (var i = 0; i < sig.length; i++) {
      if (head[i] !== sig[i]) return { ok: false, reason: 'invalid 7z header', size: st.size };
    }
    return { ok: true, reason: 'valid 7z', size: st.size };
  }

  function verifyInstalledFile(fs, filePath, kind) {
    if (!fs.existsSync(filePath)) return { status: 'missing', size: 0, detail: 'Not found' };
    var st = fs.statSync(filePath);
    if (!st.isFile() || st.size === 0) return { status: 'corrupt', size: 0, detail: 'Empty file (0 bytes)' };

    if (kind === 'exe') {
      if (process.platform === 'win32') {
        var head = readFileSlice(fs, filePath, 0, 2);
        if (head[0] !== 0x4D || head[1] !== 0x5A || st.size < 4096) {
          return { status: 'corrupt', size: st.size, detail: 'Invalid Windows executable' };
        }
      }
      return { status: 'ok', size: st.size, detail: 'Verified executable' };
    }

    if (kind === 'weights') {
      if (st.size < 1024 * 1024) {
        return { status: 'corrupt', size: st.size, detail: 'Truncated weight file' };
      }
      var wHead = readFileSlice(fs, filePath, 0, 2);
      var isZipCkpt = wHead[0] === 0x50 && wHead[1] === 0x4B;
      var isPickleCkpt = wHead[0] === 0x80;
      if (!isZipCkpt && !isPickleCkpt) {
        return { status: 'corrupt', size: st.size, detail: 'Invalid PyTorch checkpoint header' };
      }
      if (isZipCkpt) {
        var zv = verifyZipFile(fs, filePath);
        if (!zv.ok) return { status: 'corrupt', size: st.size, detail: zv.reason };
      }
      return { status: 'ok', size: st.size, detail: 'Verified model weights' };
    }

    if (kind === 'yaml') {
      if (st.size < 10) return { status: 'corrupt', size: st.size, detail: 'Truncated YAML config' };
      var txt = fs.readFileSync(filePath, 'utf8').trim();
      if (!txt || txt.charAt(0) === '<' || txt.indexOf('models:') === -1) {
        return { status: 'corrupt', size: st.size, detail: 'Invalid model config content' };
      }
      return { status: 'ok', size: st.size, detail: 'Verified config' };
    }

    return { status: 'ok', size: st.size, detail: 'Present' };
  }

  function getInstallManifest(modelPack) {
    var isWin = process.platform === 'win32';
    var isMac = process.platform === 'darwin';
    if (!isWin && !isMac) {
      throw new Error('Automatic binary installer supports Windows and macOS.');
    }

    var files = [
      {
        label: 'htdemucs.yaml',
        kind: 'yaml',
        url: 'https://raw.githubusercontent.com/facebookresearch/demucs/main/demucs/remote/htdemucs.yaml',
        dest: 'Models/htdemucs.yaml'
      },
      {
        label: 'htdemucs weights (955717e8)',
        kind: 'weights',
        url: 'https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/955717e8-8726e21a.th',
        dest: 'Models/955717e8-8726e21a.th'
      }
    ];

    if (modelPack === 'all') {
      files.push(
        {
          label: 'htdemucs_ft.yaml',
          kind: 'yaml',
          url: 'https://raw.githubusercontent.com/facebookresearch/demucs/main/demucs/remote/htdemucs_ft.yaml',
          dest: 'Models/htdemucs_ft.yaml'
        },
        {
          label: 'htdemucs_ft weights (f7e0c4bc)',
          kind: 'weights',
          url: 'https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/f7e0c4bc-ba3fe64a.th',
          dest: 'Models/f7e0c4bc-ba3fe64a.th'
        },
        {
          label: 'htdemucs_ft weights (d12395a8)',
          kind: 'weights',
          url: 'https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/d12395a8-e57c48e6.th',
          dest: 'Models/d12395a8-e57c48e6.th'
        },
        {
          label: 'htdemucs_ft weights (92cfc3b6)',
          kind: 'weights',
          url: 'https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/92cfc3b6-ef3bcb9c.th',
          dest: 'Models/92cfc3b6-ef3bcb9c.th'
        },
        {
          label: 'htdemucs_ft weights (04573f0d)',
          kind: 'weights',
          url: 'https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/04573f0d-f3cf25b2.th',
          dest: 'Models/04573f0d-f3cf25b2.th'
        },
        {
          label: 'htdemucs_6s.yaml',
          kind: 'yaml',
          url: 'https://raw.githubusercontent.com/facebookresearch/demucs/main/demucs/remote/htdemucs_6s.yaml',
          dest: 'Models/htdemucs_6s.yaml'
        },
        {
          label: 'htdemucs_6s weights (5c90dfd2)',
          kind: 'weights',
          url: 'https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/5c90dfd2-34c22ccb.th',
          dest: 'Models/5c90dfd2-34c22ccb.th'
        }
      );
    }

    var archives = [];
    if (isWin) {
      archives.push(
        {
          label: 'Demucs CUDA/CPU runtime',
          archiveType: '7z',
          url: 'https://github.com/stemrollerapp/demucs/releases/download/release-a9a93426fb354000210451eecf667d8b8e1cf335/demucs-cxfreeze-win-cuda.7z',
          archiveRel: '_tmp/demucs-cxfreeze-win-cuda.7z',
          extractTo: 'ThirdPartyApps/demucs-cxfreeze',
          marker: 'demucs-cxfreeze.exe',
          markerKind: 'exe'
        },
        {
          label: 'FFmpeg essentials',
          archiveType: 'zip',
          url: 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
          archiveRel: '_tmp/ffmpeg-release-essentials.zip',
          extractTo: 'ThirdPartyApps/ffmpeg',
          marker: 'bin/ffmpeg.exe',
          markerKind: 'exe'
        }
      );
    } else {
      archives.push(
        {
          label: 'Demucs runtime',
          archiveType: 'zip',
          url: 'https://github.com/stemrollerapp/demucs/releases/download/release-a9a93426fb354000210451eecf667d8b8e1cf335/demucs-cxfreeze-mac.zip',
          archiveRel: '_tmp/demucs-cxfreeze-mac.zip',
          extractTo: 'ThirdPartyApps/demucs-cxfreeze',
          marker: 'demucs-cxfreeze',
          markerKind: 'exe'
        },
        {
          label: 'FFmpeg binary',
          archiveType: 'zip',
          url: 'https://evermeet.cx/ffmpeg/getrelease/zip',
          archiveRel: '_tmp/ffmpeg-mac.zip',
          extractTo: 'ThirdPartyApps/ffmpeg/bin',
          marker: 'ffmpeg',
          markerKind: 'exe'
        }
      );
    }

    return { files: files, archives: archives };
  }

  function inspectEngineDirectory(installDir, modelPack) {
    var node = getNodeModules();
    if (!node || !installDir) {
      return { hasAnyExisting: false, allValid: false, items: [] };
    }

    var fs = node.fs;
    var path = node.path;
    var items = [];
    var hasAnyExisting = false;
    var allValid = true;

    if (!fs.existsSync(installDir)) {
      return { hasAnyExisting: false, allValid: false, items: [] };
    }

    var manifest;
    try {
      manifest = getInstallManifest(modelPack || 'standard');
    } catch (e) {
      return { hasAnyExisting: false, allValid: false, items: [] };
    }

    manifest.archives.forEach(function (arch) {
      var target = path.join(installDir, arch.extractTo, arch.marker);
      var archPath = path.join(installDir, arch.archiveRel);
      var v = verifyInstalledFile(fs, target, arch.markerKind);

      if (v.status === 'ok') {
        hasAnyExisting = true;
        items.push({ label: arch.label, path: target, status: 'ok', size: v.size, detail: v.detail });
      } else {
        allValid = false;
        if (v.status === 'corrupt') {
          hasAnyExisting = true;
          items.push({ label: arch.label, path: target, status: 'corrupt', size: v.size, detail: v.detail });
        } else if (fs.existsSync(archPath)) {
          hasAnyExisting = true;
          var av = arch.archiveType === '7z' ? verify7zFile(fs, archPath) : verifyZipFile(fs, archPath);
          items.push({
            label: arch.label,
            path: archPath,
            status: av.ok ? 'cached' : 'corrupt',
            size: av.size,
            detail: av.ok ? 'Downloaded archive ready to extract' : ('Cached archive invalid: ' + av.reason)
          });
        } else {
          items.push({ label: arch.label, path: target, status: 'missing', size: 0, detail: 'Not installed yet' });
        }
      }
    });

    manifest.files.forEach(function (f) {
      var target = path.join(installDir, f.dest);
      var v = verifyInstalledFile(fs, target, f.kind);
      if (v.status !== 'missing') hasAnyExisting = true;
      if (v.status !== 'ok') allValid = false;
      items.push({ label: f.label, path: target, status: v.status, size: v.size, detail: v.detail });
    });

    return {
      hasAnyExisting: hasAnyExisting,
      allValid: allValid,
      items: items
    };
  }

  // ==================== AUTOMATIC ENGINE DOWNLOADER & INSTALLER ====================

  var installCancelled = false;
  var activeRequest = null;
  var activeInstallProc = null;

  function cancelInstall() {
    installCancelled = true;
    if (activeRequest) {
      try { activeRequest.destroy(new Error('Cancelled by user')); } catch (ignore) {}
      activeRequest = null;
    }
    if (activeInstallProc) {
      try {
        if (process.platform === 'win32' && activeInstallProc.pid) {
          var cp = require('child_process');
          cp.spawn('taskkill', ['/pid', String(activeInstallProc.pid), '/T', '/F'], { windowsHide: true });
        } else {
          activeInstallProc.kill('SIGKILL');
        }
      } catch (ignore) {}
      activeInstallProc = null;
    }
  }

  function downloadFile(node, urlStr, destPath, onBytes, redirectsLeft) {
    if (redirectsLeft === undefined) redirectsLeft = 8;
    return new Promise(function (resolve, reject) {
      if (installCancelled) {
        reject(new Error('Installation cancelled.'));
        return;
      }

      var mod = urlStr.indexOf('https:') === 0 ? node.https : node.http;
      var req = mod.get(urlStr, { headers: { 'User-Agent': 'AdabEdits/1.1.0' } }, function (res) {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error('Too many HTTP redirects for ' + urlStr));
            return;
          }
          var nextUrl = new URL(res.headers.location, urlStr).toString();
          downloadFile(node, nextUrl, destPath, onBytes, redirectsLeft - 1).then(resolve, reject);
          return;
        }

        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error('Download failed (' + res.statusCode + ') for ' + urlStr));
          return;
        }

        var total = parseInt(res.headers['content-length'] || '0', 10) || 0;
        var received = 0;
        var tmpDest = destPath + '.part';
        node.fs.mkdirSync(node.path.dirname(destPath), { recursive: true });
        var out = node.fs.createWriteStream(tmpDest);

        res.on('data', function (chunk) {
          if (installCancelled) {
            req.destroy();
            return;
          }
          received += chunk.length;
          if (onBytes) onBytes(received, total);
        });

        out.on('finish', function () {
          out.close(function () {
            if (installCancelled) {
              try { node.fs.unlinkSync(tmpDest); } catch (ignore) {}
              reject(new Error('Installation cancelled.'));
              return;
            }
            try {
              if (node.fs.existsSync(destPath)) node.fs.unlinkSync(destPath);
              node.fs.renameSync(tmpDest, destPath);
              resolve();
            } catch (e) {
              reject(e);
            }
          });
        });

        out.on('error', function (err) {
          try { node.fs.unlinkSync(tmpDest); } catch (ignore) {}
          reject(err);
        });

        res.on('error', function (err) {
          out.destroy();
          try { node.fs.unlinkSync(tmpDest); } catch (ignore) {}
          reject(err);
        });

        res.pipe(out);
      });

      activeRequest = req;
      req.on('error', function (err) {
        activeRequest = null;
        reject(installCancelled ? new Error('Installation cancelled.') : err);
      });
    });
  }

  function runCommandCapture(node, cmd, args) {
    return new Promise(function (resolve, reject) {
      if (installCancelled) {
        reject(new Error('Installation cancelled.'));
        return;
      }
      var proc = node.cp.spawn(cmd, args, { windowsHide: true });
      activeInstallProc = proc;
      var errText = '';
      var outText = '';
      proc.stdout.on('data', function (d) { outText += d.toString(); });
      proc.stderr.on('data', function (d) { errText += d.toString(); });
      proc.on('error', function (err) {
        activeInstallProc = null;
        reject(err);
      });
      proc.on('close', function (code) {
        activeInstallProc = null;
        if (installCancelled) {
          reject(new Error('Installation cancelled.'));
          return;
        }
        if (code !== 0) {
          reject(new Error('Archive extraction failed (code ' + code + '): ' + (errText || outText).slice(-350)));
          return;
        }
        resolve();
      });
    });
  }

  function extractArchive(node, archiveType, archivePath, extractDir, sevenZipExe) {
    if (archiveType === '7z') {
      if (process.platform === 'win32') {
        return runCommandCapture(node, sevenZipExe, ['x', archivePath, '-o' + extractDir, '-y']);
      }
      return runCommandCapture(node, '7z', ['x', archivePath, '-o' + extractDir, '-y']);
    }

    // .zip extraction: use native Windows tar.exe (bsdtar) with PowerShell Expand-Archive fallback!
    // Never pass .zip to 7zr.exe because 7zr is the 7z-only reduced binary.
    if (process.platform === 'win32') {
      var tarBin = node.path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
      var primaryPromise = node.fs.existsSync(tarBin)
        ? runCommandCapture(node, tarBin, ['-xf', archivePath, '-C', extractDir])
        : Promise.reject(new Error('tar.exe not found'));

      return primaryPromise.catch(function () {
        var psScript = "Expand-Archive -LiteralPath '" + archivePath.replace(/'/g, "''") + "' -DestinationPath '" + extractDir.replace(/'/g, "''") + "' -Force";
        return runCommandCapture(node, 'powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript]);
      });
    }

    return runCommandCapture(node, 'unzip', ['-o', archivePath, '-d', extractDir]);
  }

  function flattenSingleNestedDir(node, containerDir, markerRelativePath) {
    var fs = node.fs;
    var path = node.path;
    if (fs.existsSync(path.join(containerDir, markerRelativePath))) return;

    var entries = fs.readdirSync(containerDir, { withFileTypes: true });
    for (var i = 0; i < entries.length; i++) {
      if (!entries[i].isDirectory()) continue;
      var nested = path.join(containerDir, entries[i].name);
      if (fs.existsSync(path.join(nested, markerRelativePath))) {
        var children = fs.readdirSync(nested);
        for (var j = 0; j < children.length; j++) {
          var src = path.join(nested, children[j]);
          var dst = path.join(containerDir, children[j]);
          if (fs.existsSync(dst)) {
            fs.rmSync(dst, { recursive: true, force: true });
          }
          fs.renameSync(src, dst);
        }
        fs.rmSync(nested, { recursive: true, force: true });
        return;
      }
    }
  }

  function installEngine(opts) {
    var node = getNodeModules();
    if (!node) {
      return Promise.reject(new Error('Node.js runtime is required to download and install the engine.'));
    }

    var fs = node.fs;
    var path = node.path;
    var installDir = opts.installDir;
    var modelPack = opts.modelPack || 'standard';
    var cleanReinstall = !!opts.cleanReinstall;
    var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};

    if (!installDir) {
      return Promise.reject(new Error('Choose an install directory first.'));
    }

    installCancelled = false;
    var manifest;
    try {
      manifest = getInstallManifest(modelPack);
    } catch (e) {
      return Promise.reject(e);
    }

    if (cleanReinstall && fs.existsSync(installDir)) {
      ['ThirdPartyApps', 'Models', '_tmp'].forEach(function (sub) {
        var target = path.join(installDir, sub);
        if (fs.existsSync(target)) {
          fs.rmSync(target, { recursive: true, force: true });
        }
      });
    }

    fs.mkdirSync(installDir, { recursive: true });
    var tmpDir = path.join(installDir, '_tmp');
    fs.mkdirSync(tmpDir, { recursive: true });

    var needs7z = process.platform === 'win32' && manifest.archives.some(function (a) {
      return a.archiveType === '7z' && verifyInstalledFile(fs, path.join(installDir, a.extractTo, a.marker), a.markerKind).status !== 'ok';
    });

    var totalSteps = manifest.files.length + manifest.archives.length + (needs7z ? 1 : 0);
    var completedSteps = 0;

    function reportStep(label, fraction) {
      var pct = Math.min(99, Math.round(((completedSteps + (fraction || 0)) / Math.max(1, totalSteps)) * 100));
      onProgress(pct, label);
    }

    var chain = Promise.resolve();
    var sevenZipExe = path.join(tmpDir, '7zr.exe');

    if (needs7z) {
      chain = chain.then(function () {
        var zv = verifyInstalledFile(fs, sevenZipExe, 'exe');
        if (zv.status === 'ok') {
          completedSteps++;
          return;
        }
        reportStep('Downloading 7-Zip extractor (7zr.exe)…', 0);
        return downloadFile(node, 'https://www.7-zip.org/a/7zr.exe', sevenZipExe, function (rx, tot) {
          reportStep('Downloading 7zr.exe (' + Math.round(rx / 1024) + ' KB)…', tot ? rx / tot : 0.5);
        }).then(function () {
          completedSteps++;
        });
      });
    }

    manifest.files.forEach(function (item) {
      chain = chain.then(function () {
        var dest = path.join(installDir, item.dest);
        var check = !cleanReinstall ? verifyInstalledFile(fs, dest, item.kind) : { status: 'missing' };
        if (check.status === 'ok') {
          completedSteps++;
          reportStep('Verified existing: ' + item.label, 0);
          return;
        }
        if (fs.existsSync(dest)) {
          try { fs.unlinkSync(dest); } catch (ignore) {}
        }
        reportStep('Downloading ' + item.label + '…', 0);
        return downloadFile(node, item.url, dest, function (rx, tot) {
          var mb = (rx / 1048576).toFixed(1);
          var totMb = tot ? (' / ' + (tot / 1048576).toFixed(1) + ' MB') : ' MB';
          reportStep('Downloading ' + item.label + ' (' + mb + totMb + ')…', tot ? rx / tot : 0.4);
        }).then(function () {
          var postCheck = verifyInstalledFile(fs, dest, item.kind);
          if (postCheck.status !== 'ok') {
            throw new Error('Downloaded file failed verification (' + item.label + '): ' + postCheck.detail);
          }
          completedSteps++;
        });
      });
    });

    manifest.archives.forEach(function (arch) {
      chain = chain.then(function () {
        var extractDir = path.join(installDir, arch.extractTo);
        var markerPath = path.join(extractDir, arch.marker);
        var markerCheck = !cleanReinstall ? verifyInstalledFile(fs, markerPath, arch.markerKind) : { status: 'missing' };
        if (markerCheck.status === 'ok') {
          completedSteps++;
          reportStep('Verified existing: ' + arch.label, 0);
          return;
        }

        fs.mkdirSync(extractDir, { recursive: true });
        var archiveDest = path.join(installDir, arch.archiveRel);

        return Promise.resolve().then(function () {
          if (!cleanReinstall && fs.existsSync(archiveDest)) {
            var av = arch.archiveType === '7z' ? verify7zFile(fs, archiveDest) : verifyZipFile(fs, archiveDest);
            if (av.ok) {
              reportStep('Verified cached archive: ' + arch.label, 0.7);
              return;
            }
            try { fs.unlinkSync(archiveDest); } catch (ignore) {}
          }

          reportStep('Downloading ' + arch.label + '…', 0);
          return downloadFile(node, arch.url, archiveDest, function (rx, tot) {
            var mb = (rx / 1048576).toFixed(1);
            var totMb = tot ? (' / ' + (tot / 1048576).toFixed(1) + ' MB') : ' MB';
            reportStep('Downloading ' + arch.label + ' (' + mb + totMb + ')…', tot ? (rx / tot) * 0.75 : 0.4);
          }).then(function () {
            var postAv = arch.archiveType === '7z' ? verify7zFile(fs, archiveDest) : verifyZipFile(fs, archiveDest);
            if (!postAv.ok) {
              try { fs.unlinkSync(archiveDest); } catch (ignore) {}
              throw new Error('Downloaded archive is invalid (' + arch.label + '): ' + postAv.reason);
            }
          });
        }).then(function () {
          reportStep('Extracting ' + arch.label + '…', 0.8);
          return extractArchive(node, arch.archiveType, archiveDest, extractDir, sevenZipExe);
        }).then(function () {
          flattenSingleNestedDir(node, extractDir, arch.marker);
          var finalCheck = verifyInstalledFile(fs, markerPath, arch.markerKind);
          if (finalCheck.status !== 'ok') {
            throw new Error(arch.label + ' extracted but ' + arch.marker + ' failed verification (' + finalCheck.detail + ').');
          }
          try { fs.unlinkSync(archiveDest); } catch (ignore) {}
          completedSteps++;
        });
      });
    });

    return chain.then(function () {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (ignore) {}
      onProgress(100, 'All files verified and installed.');
      return detectBackend({ customPath: installDir });
    });
  }

  // ==================== DEMUCS RUNNER ====================

  var activeJob = null;

  function killActiveJob() {
    var node = getNodeModules();
    if (!activeJob || !node) return;
    var proc = activeJob;
    activeJob = null;
    try {
      if (process.platform === 'win32' && proc.pid) {
        node.cp.spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true });
      } else {
        proc.kill('SIGKILL');
      }
    } catch (ignore) {}
  }

  function sanitizeName(name) {
    return String(name || 'track')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'track';
  }

  function runSeparation(opts) {
    var node = getNodeModules();
    if (!node) {
      return Promise.reject(new Error('Node.js runtime is required for local stem separation.'));
    }
    if (activeJob) {
      return Promise.reject(new Error('A stem separation job is already running.'));
    }

    var fs = node.fs;
    var path = node.path;
    var os = node.os;
    var inputPath = opts.inputPath;
    var backend = opts.backend;
    var model = opts.model || 'htdemucs';
    var device = opts.device || 'auto';
    var includeInstrumental = opts.includeInstrumental !== false;
    var libraryDir = opts.libraryDir || path.join(process.env.APPDATA || os.homedir(), 'AdabEdits');
    var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};

    if (!inputPath || !fs.existsSync(inputPath)) {
      return Promise.reject(new Error('Source audio file could not be found on disk.'));
    }
    if (!backend || !backend.available || !backend.command) {
      return Promise.reject(new Error('Demucs engine is not installed yet.'));
    }

    var jobId = String(Date.now()) + '-' + Math.random().toString(16).slice(2, 8);
    var workDir = path.join(libraryDir, 'stems_work', jobId);
    fs.mkdirSync(workDir, { recursive: true });

    var prepPromise;
    var ext = path.extname(inputPath).slice(1).toLowerCase();
    if (!backend.ffmpegBin && (ext === 'mp3' || ext === 'aif' || ext === 'aiff') && root.AdabEditsAudioDecoder) {
      onProgress(2, 'Decoding ' + ext.toUpperCase() + ' to temporary WAV for Demucs…');
      prepPromise = root.AdabEditsAudioDecoder.decodeAudioFile({ filePath: inputPath, ext: ext })
        .then(function (decoded) {
          var wavBytes = root.AdabEditsAudioDecoder.encodeWavPcm16(decoded, 0, decoded.duration, 0);
          var tmpWav = path.join(workDir, sanitizeName(path.basename(inputPath, path.extname(inputPath))) + '.wav');
          fs.writeFileSync(tmpWav, wavBytes);
          return tmpWav;
        });
    } else {
      prepPromise = Promise.resolve(inputPath);
    }

    return prepPromise.then(function (demucsInputPath) {
      return new Promise(function (resolve, reject) {
        var memJobs = Math.max(1, Math.floor(os.freemem() / 2000000000));
        var cpuJobs = Math.max(1, (os.cpus() || []).length);
        var jobs = Math.max(1, Math.min(4, Math.min(memJobs, cpuJobs)));

        var args = backend.baseArgs.slice();
        args.push(demucsInputPath, '-n', model, '-o', workDir, '-j', String(jobs));

        if (device === 'cpu') {
          args.push('-d', 'cpu');
        } else if (device === 'cuda') {
          args.push('-d', 'cuda');
        } else if (backend.gpu && backend.gpu.available) {
          args.push('-d', 'cuda');
        }

        if (backend.modelsDir && fs.existsSync(backend.modelsDir)) {
          args.push('--repo', backend.modelsDir);
        }

        var env = Object.assign({}, process.env);
        var pathParts = [];
        if (backend.command) pathParts.push(path.dirname(backend.command));
        if (backend.ffmpegBin) pathParts.push(path.dirname(backend.ffmpegBin));
        if (env.PATH || env.Path) pathParts.push(env.PATH || env.Path);
        var sep = process.platform === 'win32' ? ';' : ':';
        env.PATH = pathParts.filter(Boolean).join(sep);

        onProgress(5, 'Running Demucs (' + model + ')…');

        var proc = node.cp.spawn(backend.command, args, {
          cwd: workDir,
          env: env,
          windowsHide: true
        });
        activeJob = proc;
        var ftIdx = model.indexOf('_ft') >= 0 ? 0 : null;
        var logTail = '';

        function handleOutput(chunk) {
          var text = chunk.toString();
          logTail = (logTail + text).slice(-3000);
          var m = text.match(/(\d{1,3})%\|/);
          if (m) {
            var pct = Math.max(0, Math.min(100, parseInt(m[1], 10)));
            if (ftIdx !== null && pct === 0) ftIdx++;
            var overall = ftIdx === null
              ? pct
              : Math.min(96, Math.round(((Math.max(0, ftIdx - 1) / 4) + (pct / 400)) * 96));
            onProgress(Math.max(5, Math.min(96, overall)), 'Separating stems (' + overall + '%)…');
          }
        }

        proc.stdout.on('data', handleOutput);
        proc.stderr.on('data', handleOutput);

        proc.on('error', function (err) {
          activeJob = null;
          reject(new Error('Failed to launch Demucs: ' + err.message));
        });

        proc.on('close', function (code, signal) {
          var wasCleared = activeJob === null;
          activeJob = null;
          if (wasCleared || signal) {
            reject(new Error('Stem separation cancelled.'));
            return;
          }
          if (code !== 0) {
            reject(new Error('Demucs exited with code ' + code + (logTail ? ': ' + logTail.trim().split(/\r?\n/).slice(-3).join(' | ') : '')));
            return;
          }

          try {
            var modelOutDir = path.join(workDir, model);
            if (!fs.existsSync(modelOutDir)) {
              throw new Error('Demucs output folder was not created.');
            }
            var subDirs = fs.readdirSync(modelOutDir, { withFileTypes: true }).filter(function (d) { return d.isDirectory(); });
            if (!subDirs.length) {
              throw new Error('Demucs finished but no separated track directory was found.');
            }
            var trackOutDir = path.join(modelOutDir, subDirs[0].name);
            var trackTitle = sanitizeName(path.basename(inputPath, path.extname(inputPath)));
            var stemsRoot = path.join(libraryDir, 'stems', trackTitle + '-' + jobId);
            fs.mkdirSync(stemsRoot, { recursive: true });

            var expectedOrder = ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'];
            var files = fs.readdirSync(trackOutDir).filter(function (f) { return /\.wav$/i.test(f); });
            if (!files.length) {
              throw new Error('Demucs finished without producing WAV stems.');
            }

            var stems = [];
            var instrumentalInputs = [];
            expectedOrder.forEach(function (stemKey) {
              var match = files.find(function (f) { return path.basename(f, '.wav').toLowerCase() === stemKey; });
              if (match) {
                var src = path.join(trackOutDir, match);
                var destName = trackTitle + ' [' + stemKey.charAt(0).toUpperCase() + stemKey.slice(1) + '].wav';
                var dest = path.join(stemsRoot, destName);
                fs.copyFileSync(src, dest);
                var st = fs.statSync(dest);
                stems.push({
                  stemType: stemKey,
                  label: stemKey.charAt(0).toUpperCase() + stemKey.slice(1),
                  name: path.basename(dest, '.wav'),
                  path: dest,
                  size: st.size
                });
                if (stemKey !== 'vocals') {
                  instrumentalInputs.push(dest);
                }
              }
            });

            if (includeInstrumental && backend.ffmpegBin && instrumentalInputs.length >= 2) {
              onProgress(97, 'Mixing instrumental stem…');
              var instDest = path.join(stemsRoot, trackTitle + ' [Instrumental].wav');
              var ffArgs = [];
              instrumentalInputs.forEach(function (p) { ffArgs.push('-i', p); });
              ffArgs.push('-filter_complex', 'amix=inputs=' + instrumentalInputs.length + ':normalize=0', '-y', instDest);
              var mixRes = node.cp.spawnSync(backend.ffmpegBin, ffArgs, { windowsHide: true, timeout: 60000 });
              if (mixRes && mixRes.status === 0 && fs.existsSync(instDest)) {
                var ist = fs.statSync(instDest);
                stems.push({
                  stemType: 'instrumental',
                  label: 'Instrumental',
                  name: path.basename(instDest, '.wav'),
                  path: instDest,
                  size: ist.size
                });
              }
            }

            try {
              fs.rmSync(workDir, { recursive: true, force: true });
            } catch (ignore) {}

            onProgress(100, 'Separation complete');
            resolve({
              stems: stems,
              stemsDir: stemsRoot,
              model: model
            });
          } catch (err) {
            reject(err);
          }
        });
      });
    });
  }

  var api = {
    detectBackend: detectBackend,
    inspectEngineDirectory: inspectEngineDirectory,
    installEngine: installEngine,
    cancelInstall: cancelInstall,
    flattenSingleNestedDir: flattenSingleNestedDir,
    verifyZipFile: verifyZipFile,
    verify7zFile: verify7zFile,
    runSeparation: runSeparation,
    killActiveJob: killActiveJob
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.AdabEditsStemSeparator = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

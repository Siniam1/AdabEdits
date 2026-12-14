(function (root) {
  'use strict';

  var AUDIO_EXTS = {
    wav: true, mp3: true, m4a: true, aac: true, aif: true, aiff: true, flac: true, ogg: true, opus: true, wma: true
  };
  var VIDEO_EXTS = {
    mp4: true, mov: true, m4v: true, avi: true, mkv: true, wmv: true, webm: true, mpg: true, mpeg: true
  };

  function getNode() {
    if (typeof require !== 'function') return null;
    try {
      return {
        fs: require('fs'),
        path: require('path'),
        os: require('os'),
        cp: require('child_process')
      };
    } catch (e) {
      return null;
    }
  }

  function normPath(p) {
    return String(p || '').replace(/\\/g, '/').toLowerCase();
  }

  function extOf(p) {
    var s = String(p || '');
    var slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
    var base = slash >= 0 ? s.slice(slash + 1) : s;
    var dot = base.lastIndexOf('.');
    return dot >= 0 ? base.slice(dot + 1).toLowerCase() : '';
  }

  function sanitizeBaseName(name) {
    return String(name || 'clip')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 96) || 'clip';
  }

  function stripKnownExt(name) {
    return String(name || '').replace(/\.(wav|mp3|m4a|aac|aif|aiff|flac|ogg|opus|wma|mp4|mov|m4v|avi|mkv|wmv|webm|mpg|mpeg)$/i, '');
  }

  function uniqueTargetPath(node, dir, baseName, ext) {
    node.fs.mkdirSync(dir, { recursive: true });
    var cleanExt = String(ext || 'mp4').replace(/^\./, '').toLowerCase();
    var safe = sanitizeBaseName(stripKnownExt(baseName));
    var cand = node.path.join(dir, safe + '.' + cleanExt);
    var idx = 1;
    while (node.fs.existsSync(cand)) {
      cand = node.path.join(dir, safe + ' (' + idx + ').' + cleanExt);
      idx++;
    }
    return cand;
  }

  function moveFileSafely(node, srcPath, destPath) {
    node.fs.mkdirSync(node.path.dirname(destPath), { recursive: true });
    try {
      node.fs.renameSync(srcPath, destPath);
    } catch (e) {
      node.fs.copyFileSync(srcPath, destPath);
      try { if (node.fs.existsSync(srcPath)) node.fs.unlinkSync(srcPath); } catch (ignore) {}
    }
  }

  function buildClipSignature(entry) {
    var kind = entry.destinationTab === 'sfx' ? 'sfx' : 'video';
    var inSec = Number(entry.inPointSec) || 0;
    var outSec = Number(entry.outPointSec) || 0;
    if (entry.isSequence) {
      return [
        kind,
        'seq:' + String(entry.nodeId || entry.sequenceName || entry.name || ''),
        inSec.toFixed(3),
        outSec.toFixed(3),
        entry.hasAudio ? 'A' : 'noA'
      ].join('|');
    }
    return [
      kind,
      normPath(entry.mediaPath),
      inSec.toFixed(3),
      outSec.toFixed(3),
      entry.hasAudio ? 'A' : 'noA',
      entry.linkedAudioPath ? normPath(entry.linkedAudioPath) : '',
      entry.linkedAudioPath ? (Number(entry.linkedAudioInPointSec) || 0).toFixed(3) : ''
    ].join('|');
  }

  function computePlanForEntry(entry, probeInfo) {
    var srcExt = extOf(entry.mediaPath);
    var sourceDur = probeInfo && probeInfo.durationSec > 0 ? probeInfo.durationSec : 0;
    var clipIn = Math.max(0, Number(entry.inPointSec) || 0);
    var clipOut = Math.max(clipIn, Number(entry.outPointSec) || 0);
    var clipDur = Math.max(0.01, Number(entry.durationSec) || (clipOut - clipIn));
    if (clipOut <= clipIn) clipOut = clipIn + clipDur;

    var trimmed = false;
    if (clipIn > 0.05) {
      trimmed = true;
    } else if (sourceDur > 0 && clipOut < sourceDur - 0.08) {
      trimmed = true;
    }

    var sameLinkedPath = !entry.linkedAudioPath || normPath(entry.linkedAudioPath) === normPath(entry.mediaPath);
    var linkedTimingMismatch = entry.linkedAudio && entry.linkedAudioPath &&
      (Math.abs((Number(entry.linkedAudioInPointSec) || 0) - clipIn) > 0.05 ||
       Math.abs((Number(entry.linkedAudioOutPointSec) || 0) - clipOut) > 0.05);

    var destKind = entry.destinationTab === 'sfx' ? 'sfx' : 'video';
    var sourceHasAudio = probeInfo ? !!probeInfo.hasAudio : true;
    var sourceHasVideo = probeInfo ? !!probeInfo.hasVideo : !!VIDEO_EXTS[srcExt];

    var unsupportedReason = entry.errorReason || '';
    var isOffline = !!entry.isOffline;
    var isUnsupported = !!entry.isUnsupported;

    if (!isOffline && !isUnsupported && !entry.isSequence) {
      if (destKind === 'sfx' && !AUDIO_EXTS[srcExt] && !VIDEO_EXTS[srcExt]) {
        isUnsupported = true;
        unsupportedReason = 'Unsupported media format (.' + (srcExt || 'unknown') + ') for SFX import.';
      } else if (destKind === 'video' && !VIDEO_EXTS[srcExt]) {
        isUnsupported = true;
        unsupportedReason = 'Unsupported video format (.' + (srcExt || 'unknown') + ').';
      } else if (destKind === 'sfx' && probeInfo && probeInfo.sourceFormat && !probeInfo.hasAudio) {
        isUnsupported = true;
        unsupportedReason = 'Source file contains no audio stream.';
      } else if (destKind === 'video' && probeInfo && probeInfo.sourceFormat && !probeInfo.hasVideo) {
        isUnsupported = true;
        unsupportedReason = 'Source file contains no video stream.';
      }
    }

    var needsAudioExtract = false;
    var needsVideoStrip = false;
    var needsMux = false;
    var canDirectRef = false;

    if (!isOffline && !isUnsupported && !entry.isSequence) {
      if (destKind === 'sfx') {
        if (!AUDIO_EXTS[srcExt] || trimmed) {
          needsAudioExtract = true;
        } else {
          canDirectRef = true;
        }
      } else {
        // Video destination
        if (entry.hasAudio && (!sameLinkedPath || linkedTimingMismatch)) {
          needsMux = true;
        } else if (!entry.hasAudio && sourceHasAudio) {
          needsVideoStrip = true;
        } else if (trimmed) {
          canDirectRef = false;
        } else if (sourceHasVideo) {
          canDirectRef = true;
        }
      }
    }

    return {
      trimmed: trimmed,
      needsAudioExtract: needsAudioExtract,
      needsVideoStrip: needsVideoStrip,
      needsMux: needsMux,
      canDirectRef: canDirectRef,
      isOffline: isOffline,
      isUnsupported: isUnsupported,
      errorReason: unsupportedReason,
      clipIn: clipIn,
      clipOut: clipOut,
      clipDur: clipDur,
      sourceDur: sourceDur
    };
  }

  function findDuplicateAsset(entry, plan, assets) {
    if (!Array.isArray(assets) || !assets.length) return null;
    var destKind = entry.destinationTab === 'sfx' ? 'sfx' : 'video';
    var sig = buildClipSignature(entry);
    var normMedia = normPath(entry.mediaPath);

    for (var i = 0; i < assets.length; i++) {
      var a = assets[i];
      if (!a || a.kind !== destKind) continue;
      if (a.timelineMeta && a.timelineMeta.clipSignature === sig) {
        return a;
      }
      if (plan.canDirectRef && normMedia && normPath(a.path) === normMedia) {
        return a;
      }
      if (a.timelineMeta && normMedia && normPath(a.timelineMeta.sourcePath) === normMedia) {
        if (!plan.trimmed && !a.timelineMeta.trimmed && !!a.timelineMeta.hasAudio === !!entry.hasAudio) {
          return a;
        }
      }
    }
    return null;
  }

  function formatTypeLabel(entry) {
    if (entry.isOffline) return 'Offline Media';
    if (entry.isUnsupported) return 'Unsupported';
    if (entry.isSequence) {
      if (entry.destinationTab === 'sfx') return 'Nested Seq (Audio)';
      return entry.hasAudio ? 'Nested Seq (V+A)' : 'Nested Seq (Video)';
    }
    if (entry.classification === 'video_with_audio') return 'Video + Linked Audio';
    if (entry.classification === 'video_only') return 'Video Only';
    return 'Audio Only';
  }

  function enrichDetectedEntries(rawClips, assets, probeMap) {
    return (rawClips || []).map(function (raw, idx) {
      var entry = Object.assign({}, raw);
      if (!entry.id) entry.id = 'tl_' + idx;
      var probeInfo = (entry.mediaPath && probeMap) ? (probeMap[normPath(entry.mediaPath)] || null) : null;
      var plan = computePlanForEntry(entry, probeInfo);

      entry.isOffline = plan.isOffline;
      entry.isUnsupported = plan.isUnsupported;
      entry.errorReason = plan.errorReason;
      entry.plan = plan;
      entry.probe = probeInfo;
      entry.clipSignature = buildClipSignature(entry);

      var dup = (!entry.isOffline && !entry.isUnsupported) ? findDuplicateAsset(entry, plan, assets) : null;
      entry.alreadyInLibrary = !!dup;
      entry.duplicateAssetName = dup ? dup.name : '';
      entry.valid = !entry.isOffline && !entry.isUnsupported;
      entry.checked = entry.valid;
      entry.typeLabel = formatTypeLabel(entry);
      entry.destinationLabel = entry.destinationTab === 'sfx' ? 'SFX' : 'Video';
      entry.displayName = sanitizeBaseName(stripKnownExt(entry.name || entry.fileName || 'Clip'));
      if (plan.trimmed && entry.displayName) {
        // Keep base clip name readable; collision resolver adds suffix only if needed
      }
      return entry;
    });
  }

  function probeUniquePaths(rawClips, options) {
    var node = getNode();
    var fc = root.AdabEditsFormatConverter;
    if (!node || !fc || typeof fc.probeFile !== 'function') {
      return Promise.resolve({});
    }
    var unique = [];
    var seen = Object.create(null);
    (rawClips || []).forEach(function (c) {
      if (!c || !c.mediaPath || c.isSequence || c.isOffline) return;
      var k = normPath(c.mediaPath);
      if (!seen[k]) {
        seen[k] = true;
        unique.push(c.mediaPath);
      }
    });

    var map = Object.create(null);
    return Promise.all(unique.map(function (p) {
      return fc.probeFile({
        filePath: p,
        caps: options.caps,
        customDemucsPath: options.customDemucsPath,
        libraryDir: options.libraryDir
      }).then(function (res) {
        map[normPath(p)] = res;
      }).catch(function () {
        map[normPath(p)] = null;
      });
    })).then(function () { return map; });
  }

  function inspectTimelineSelection(options) {
    options = options || {};
    var cs = options.cs;
    if (!cs || typeof cs.evalScript !== 'function') {
      return Promise.resolve({
        ok: false,
        error: 'Premiere Pro CEP host is unavailable.'
      });
    }

    return new Promise(function (resolve) {
      cs.evalScript('AdabEditsHost.inspectSelectedTimelineClips()', function (raw) {
        if (raw === 'NO_CEP') {
          resolve({
            ok: false,
            noCep: true,
            error: 'Premiere Pro CEP is not connected here. Open AdabEdits inside Adobe Premiere Pro to import selected timeline clips.'
          });
          return;
        }
        var parsed = null;
        try { parsed = JSON.parse(raw); } catch (ignore) {}
        if (!parsed || !parsed.ok) {
          resolve({
            ok: false,
            error: (parsed && parsed.error) || raw || 'Could not inspect selected timeline clips.'
          });
          return;
        }

        probeUniquePaths(parsed.clips, options).then(function (probeMap) {
          var enriched = enrichDetectedEntries(parsed.clips, options.assets || [], probeMap);
          resolve({
            ok: true,
            sequenceName: parsed.sequenceName || 'Sequence',
            clips: enriched
          });
        });
      });
    });
  }

  function runFfmpegSyncOrAsync(node, ffmpegBin, args) {
    return new Promise(function (resolve, reject) {
      var proc = node.cp.spawn(ffmpegBin, args, { windowsHide: true });
      var stderrTail = '';
      proc.stderr.on('data', function (chunk) {
        stderrTail = (stderrTail + chunk.toString()).slice(-2000);
      });
      proc.on('error', function (err) {
        reject(new Error('FFmpeg failed to launch: ' + err.message));
      });
      proc.on('close', function (code) {
        if (code === 0) resolve();
        else {
          var tail = stderrTail.trim().split(/\r?\n/).slice(-3).join(' | ');
          reject(new Error(tail || ('FFmpeg exited with code ' + code)));
        }
      });
    });
  }

  function resolveFfmpegBin(options) {
    if (options.caps && options.caps.ffmpegBin) return options.caps.ffmpegBin;
    var fc = root.AdabEditsFormatConverter;
    if (fc && typeof fc.findBinaries === 'function') {
      var bins = fc.findBinaries({
        customDemucsPath: options.customDemucsPath || '',
        libraryDir: options.libraryDir || ''
      });
      if (bins && bins.ffmpegBin) return bins.ffmpegBin;
    }
    return null;
  }

  function buildClipImportLabel(entry) {
    var base = sanitizeBaseName(stripKnownExt(entry.name || entry.fileName || 'Clip'));
    if (entry.plan && entry.plan.trimmed) {
      return base + ' (' + entry.plan.clipIn.toFixed(2) + 's-' + entry.plan.clipOut.toFixed(2) + 's)';
    }
    return base;
  }

  function importSingleEntry(entry, options, node, importsDir, tmpDir) {
    var plan = entry.plan || computePlanForEntry(entry, entry.probe);
    var destKind = entry.destinationTab === 'sfx' ? 'sfx' : 'video';
    var ffmpegBin = resolveFfmpegBin(options);
    var labelBase = buildClipImportLabel(entry);

    // 1. Nested Sequence Export via Premiere ExtendScript + cleanup of temp staging file
    if (entry.isSequence) {
      var cs = options.cs;
      if (!cs || typeof cs.evalScript !== 'function') {
        return Promise.reject(new Error('Premiere Pro CEP is required to export nested sequences.'));
      }
      var stagingExt = destKind === 'sfx' ? 'wav' : 'mp4';
      var stagingRaw = node.path.join(tmpDir, 'seq_' + Date.now() + '_' + Math.random().toString(16).slice(2, 6) + '.' + stagingExt);
      var callScript = 'AdabEditsHost.exportTimelineSequenceRange(' +
        JSON.stringify(entry.nodeId || '') + ',' +
        JSON.stringify(entry.sequenceName || entry.name || '') + ',' +
        JSON.stringify(plan.clipIn) + ',' +
        JSON.stringify(plan.clipOut) + ',' +
        JSON.stringify(destKind === 'video') + ',' +
        JSON.stringify(stagingRaw) + ')';

      return new Promise(function (resolve, reject) {
        cs.evalScript(callScript, function (raw) {
          var res = null;
          try { res = JSON.parse(raw); } catch (ignore) {}
          if (!res || !res.ok || !res.exportedPath || !node.fs.existsSync(res.exportedPath)) {
            try { if (node.fs.existsSync(stagingRaw)) node.fs.unlinkSync(stagingRaw); } catch (ignoreDel) {}
            reject(new Error((res && res.error) || 'Failed to export nested sequence.'));
            return;
          }

          var exportedPath = res.exportedPath;
          var actualExt = extOf(exportedPath) || stagingExt;
          var needsPostStrip = (destKind === 'video' && !entry.hasAudio) || (destKind === 'sfx' && actualExt !== 'wav');

          var finishWithFile = function (srcToMove, finalExt) {
            var finalPath = uniqueTargetPath(node, importsDir, labelBase, finalExt);
            moveFileSafely(node, srcToMove, finalPath);
            if (exportedPath !== srcToMove) {
              try { if (node.fs.existsSync(exportedPath)) node.fs.unlinkSync(exportedPath); } catch (ignoreD) {}
            }
            var st = node.fs.statSync(finalPath);
            resolve({
              id: String(Date.now()) + Math.random().toString(16).slice(2, 10),
              name: node.path.basename(finalPath, node.path.extname(finalPath)),
              path: finalPath,
              kind: destKind,
              ext: finalExt,
              size: st.size,
              added: Date.now(),
              edits: { inPoint: 0, outPoint: null, gainDb: 0, reverbStrength: 0 },
              processedPath: null,
              timelineMeta: {
                sourcePath: '',
                nodeId: entry.nodeId || '',
                isSequence: true,
                classification: entry.classification,
                hasAudio: !!entry.hasAudio,
                trimmed: true,
                inPointSec: plan.clipIn,
                outPointSec: plan.clipOut,
                clipSignature: entry.clipSignature
              }
            });
          };

          if (needsPostStrip && ffmpegBin) {
            var postExt = destKind === 'sfx' ? 'wav' : 'mp4';
            var postTmp = node.path.join(tmpDir, 'seqpost_' + Date.now() + '.' + postExt);
            var postArgs = destKind === 'sfx'
              ? ['-hide_banner', '-y', '-i', exportedPath, '-vn', '-c:a', 'pcm_s16le', postTmp]
              : ['-hide_banner', '-y', '-i', exportedPath, '-c:v', 'copy', '-an', '-movflags', '+faststart', postTmp];
            runFfmpegSyncOrAsync(node, ffmpegBin, postArgs).then(function () {
              finishWithFile(postTmp, postExt);
            }).catch(function (err) {
              try { if (node.fs.existsSync(exportedPath)) node.fs.unlinkSync(exportedPath); } catch (ignore1) {}
              try { if (node.fs.existsSync(postTmp)) node.fs.unlinkSync(postTmp); } catch (ignore2) {}
              reject(err);
            });
          } else {
            finishWithFile(exportedPath, actualExt);
          }
        });
      });
    }

    // 2. Untrimmed single-source file compatible directly with destination tab
    if (plan.canDirectRef && entry.mediaPath && node.fs.existsSync(entry.mediaPath)) {
      var srcExt = extOf(entry.mediaPath);
      var stDirect = node.fs.statSync(entry.mediaPath);
      return Promise.resolve({
        id: String(Date.now()) + Math.random().toString(16).slice(2, 10),
        name: sanitizeBaseName(stripKnownExt(entry.name || entry.fileName)),
        path: entry.mediaPath,
        kind: destKind,
        ext: srcExt,
        size: stDirect.size,
        added: Date.now(),
        edits: { inPoint: 0, outPoint: null, gainDb: 0, reverbStrength: 0 },
        processedPath: null,
        timelineMeta: {
          sourcePath: entry.mediaPath,
          nodeId: entry.nodeId || '',
          isSequence: false,
          classification: entry.classification,
          hasAudio: !!entry.hasAudio,
          trimmed: false,
          inPointSec: plan.clipIn,
          outPointSec: plan.clipOut,
          clipSignature: entry.clipSignature
        }
      });
    }

    // 3. FFmpeg stream extraction / trimming / audio+video muxing via staging temp file
    if (!ffmpegBin) {
      return Promise.reject(new Error(
        'FFmpeg is required to trim or separate audio/video streams for "' + (entry.name || entry.fileName) +
        '". Install FFmpeg via Audio Tools > Format Converter.'
      ));
    }

    if (!entry.mediaPath || !node.fs.existsSync(entry.mediaPath)) {
      return Promise.reject(new Error('Source media file is missing: ' + (entry.mediaPath || entry.name)));
    }

    var outExt = destKind === 'sfx' ? 'wav' : 'mp4';
    var tmpOut = node.path.join(tmpDir, 'tl_' + Date.now() + '_' + Math.random().toString(16).slice(2, 7) + '.' + outExt);
    var args;
    var durStr = Math.max(0.05, plan.clipDur).toFixed(3);
    var inStr = Math.max(0, plan.clipIn).toFixed(3);

    if (destKind === 'sfx') {
      args = [
        '-hide_banner', '-y',
        '-ss', inStr,
        '-t', durStr,
        '-i', entry.mediaPath,
        '-vn',
        '-c:a', 'pcm_s16le',
        tmpOut
      ];
    } else if (plan.needsMux && entry.linkedAudioPath && node.fs.existsSync(entry.linkedAudioPath)) {
      var aInStr = Math.max(0, Number(entry.linkedAudioInPointSec) || 0).toFixed(3);
      args = [
        '-hide_banner', '-y',
        '-ss', inStr, '-t', durStr, '-i', entry.mediaPath,
        '-ss', aInStr, '-t', durStr, '-i', entry.linkedAudioPath,
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k',
        '-shortest',
        '-movflags', '+faststart',
        tmpOut
      ];
    } else if (!entry.hasAudio) {
      // Video-only (strip audio stream & honor exact in/out trim)
      args = ['-hide_banner', '-y', '-ss', inStr, '-t', durStr, '-i', entry.mediaPath, '-map', '0:v:0', '-an'];
      if (!plan.trimmed && extOf(entry.mediaPath) === 'mp4') {
        args.push('-c:v', 'copy', '-movflags', '+faststart', tmpOut);
      } else {
        args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', tmpOut);
      }
    } else {
      // Trimmed video with linked audio
      args = [
        '-hide_banner', '-y',
        '-ss', inStr, '-t', durStr, '-i', entry.mediaPath,
        '-map', '0:v:0', '-map', '0:a:0?',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k',
        '-movflags', '+faststart',
        tmpOut
      ];
    }

    return runFfmpegSyncOrAsync(node, ffmpegBin, args).then(function () {
      if (!node.fs.existsSync(tmpOut) || node.fs.statSync(tmpOut).size <= 0) {
        throw new Error('Rendered timeline clip was empty.');
      }
      var finalPath = uniqueTargetPath(node, importsDir, labelBase, outExt);
      moveFileSafely(node, tmpOut, finalPath);
      var stFinal = node.fs.statSync(finalPath);
      return {
        id: String(Date.now()) + Math.random().toString(16).slice(2, 10),
        name: node.path.basename(finalPath, node.path.extname(finalPath)),
        path: finalPath,
        kind: destKind,
        ext: outExt,
        size: stFinal.size,
        added: Date.now(),
        edits: { inPoint: 0, outPoint: null, gainDb: 0, reverbStrength: 0 },
        processedPath: null,
        timelineMeta: {
          sourcePath: entry.mediaPath,
          linkedAudioPath: entry.linkedAudioPath || '',
          nodeId: entry.nodeId || '',
          isSequence: false,
          classification: entry.classification,
          hasAudio: !!entry.hasAudio,
          trimmed: !!plan.trimmed,
          inPointSec: plan.clipIn,
          outPointSec: plan.clipOut,
          clipSignature: entry.clipSignature
        }
      };
    }).catch(function (err) {
      try { if (node.fs.existsSync(tmpOut)) node.fs.unlinkSync(tmpOut); } catch (ignoreDel) {}
      throw err;
    });
  }

  function importTimelineClips(options) {
    options = options || {};
    var node = getNode();
    var selected = (options.items || []).filter(function (it) { return it && it.checked && it.valid; });
    var existingAssets = (options.assets || []).slice();
    var onProgress = typeof options.onProgress === 'function' ? options.onProgress : function () {};

    if (!selected.length) {
      return Promise.resolve({
        ok: true,
        imported: [],
        skippedDuplicates: 0,
        errors: []
      });
    }

    if (!node) {
      return Promise.reject(new Error('Timeline clip import requires the Premiere Pro CEP Node runtime.'));
    }

    var libDir = options.libraryDir || node.path.join(process.env.APPDATA || node.os.homedir(), 'AdabEdits');
    var importsDir = node.path.join(libDir, 'timeline-imports');
    var tmpDir = node.path.join(node.os.tmpdir(), 'adabedits_tl_tmp_' + Date.now());
    node.fs.mkdirSync(importsDir, { recursive: true });
    node.fs.mkdirSync(tmpDir, { recursive: true });

    var imported = [];
    var skippedDuplicates = 0;
    var errors = [];

    function cleanupTempDir() {
      try {
        if (node.fs.existsSync(tmpDir)) {
          node.fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      } catch (ignore) {}
    }

    function step(idx) {
      if (idx >= selected.length) {
        cleanupTempDir();
        return Promise.resolve({
          ok: errors.length === 0 || imported.length > 0,
          imported: imported,
          skippedDuplicates: skippedDuplicates,
          errors: errors
        });
      }

      var entry = selected[idx];
      var pct = Math.round(((idx) / selected.length) * 100);
      onProgress(pct, 'Importing ' + (idx + 1) + ' of ' + selected.length + ': ' + (entry.name || entry.fileName));

      var plan = entry.plan || computePlanForEntry(entry, entry.probe);
      if (findDuplicateAsset(entry, plan, existingAssets)) {
        skippedDuplicates++;
        return step(idx + 1);
      }

      return importSingleEntry(entry, options, node, importsDir, tmpDir).then(function (newAsset) {
        imported.push(newAsset);
        existingAssets.push(newAsset);
        return step(idx + 1);
      }).catch(function (err) {
        errors.push({
          name: entry.name || entry.fileName,
          error: err && err.message ? err.message : 'Import failed'
        });
        return step(idx + 1);
      });
    }

    return step(0).then(function (summary) {
      onProgress(100, 'Finished');
      cleanupTempDir();
      return summary;
    }).catch(function (err) {
      cleanupTempDir();
      throw err;
    });
  }

  var api = {
    buildClipSignature: buildClipSignature,
    computePlanForEntry: computePlanForEntry,
    findDuplicateAsset: findDuplicateAsset,
    formatTypeLabel: formatTypeLabel,
    enrichDetectedEntries: enrichDetectedEntries,
    inspectTimelineSelection: inspectTimelineSelection,
    importTimelineClips: importTimelineClips
  };

  root.AdabEditsTimelineImport = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

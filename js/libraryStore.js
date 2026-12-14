(function (root) {
  'use strict';

  var EXT_KIND = {
    wav: 'sfx', mp3: 'sfx', m4a: 'sfx', aac: 'sfx', aif: 'sfx', aiff: 'sfx', flac: 'sfx', ogg: 'sfx', opus: 'sfx',
    mp4: 'video', mov: 'video', m4v: 'video', avi: 'video', mkv: 'video', wmv: 'video', webm: 'video'
  };

  var SORT_LABELS = {
    custom: 'Custom',
    date: 'Date',
    duration: 'Duration',
    size: 'File Size',
    newest: 'Newest to Oldest',
    longest: 'Longest to Shortest',
    biggest: 'Biggest to Smallest'
  };

  var SORT_DIRECTION_LABELS = {
    date: { desc: 'Newest to Oldest', asc: 'Oldest to Newest' },
    duration: { desc: 'Longest to Shortest', asc: 'Shortest to Longest' },
    size: { desc: 'Biggest to Smallest', asc: 'Smallest to Biggest' },
    custom: { desc: 'Custom', asc: 'Custom' }
  };

  function normPathKey(p) {
    return String(p || '').replace(/\\/g, '/').toLowerCase();
  }

  function makeId(prefix) {
    return (prefix || 'id_') + Date.now() + '_' + Math.random().toString(16).slice(2, 8);
  }

  function folderToken(folderId) {
    return 'f:' + String(folderId);
  }

  function assetToken(assetId) {
    return 'a:' + String(assetId);
  }

  function defaultPrefs() {
    return {
      sfx: { sortMode: 'date', sortDir: 'desc', customOrder: [] },
      video: { sortMode: 'date', sortDir: 'desc', customOrder: [] }
    };
  }

  function sanitizeSortMode(mode) {
    if (mode === 'newest' || mode === 'date') return 'date';
    if (mode === 'longest' || mode === 'duration') return 'duration';
    if (mode === 'biggest' || mode === 'size') return 'size';
    if (mode === 'custom') return 'custom';
    return 'date';
  }

  function sanitizeSortDir(dir) {
    return dir === 'asc' ? 'asc' : 'desc';
  }

  function getSortSummaryLabel(mode, dir) {
    var m = sanitizeSortMode(mode);
    if (m === 'custom') return 'Custom';
    var d = sanitizeSortDir(dir);
    var map = SORT_DIRECTION_LABELS[m] || SORT_DIRECTION_LABELS.date;
    return map[d] || 'Newest to Oldest';
  }

  function normalizePrefs(rawPrefs) {
    var base = defaultPrefs();
    if (!rawPrefs || typeof rawPrefs !== 'object') return base;
    ['sfx', 'video'].forEach(function (k) {
      if (rawPrefs[k] && typeof rawPrefs[k] === 'object') {
        base[k].sortMode = sanitizeSortMode(rawPrefs[k].sortMode);
        base[k].sortDir = sanitizeSortDir(rawPrefs[k].sortDir);
        if (Array.isArray(rawPrefs[k].customOrder)) {
          var seen = Object.create(null);
          base[k].customOrder = rawPrefs[k].customOrder
            .map(function (t) { return String(t || ''); })
            .filter(function (t) {
              if (!t || seen[t]) return false;
              seen[t] = true;
              return true;
            });
        }
      }
    });
    return base;
  }

  function normalizeFolder(f) {
    if (!f || typeof f !== 'object') return null;
    var k = f.kind === 'video' ? 'video' : 'sfx';
    var nm = String(f.name || '').trim();
    if (!nm) return null;
    return {
      id: String(f.id || makeId('fld_')),
      name: nm,
      kind: k,
      parentId: f.parentId ? String(f.parentId) : null,
      created: Number(f.created) || Date.now()
    };
  }

  function validateFolderName(rawName, folders, kind, parentId, excludeFolderId) {
    var cleaned = String(rawName || '').replace(/\s+/g, ' ').trim();
    if (!cleaned) {
      return { ok: false, error: 'Folder name cannot be empty.' };
    }
    if (cleaned === '.' || cleaned === '..') {
      return { ok: false, error: 'Folder name cannot be "." or "..".' };
    }
    if (/[<>:"/\\|?*\x00-\x1f]/.test(cleaned)) {
      return { ok: false, error: 'Folder name contains invalid characters (< > : " / \\ | ? *).' };
    }
    if (cleaned.length > 80) {
      return { ok: false, error: 'Folder name must be 80 characters or fewer.' };
    }
    var lower = cleaned.toLowerCase();
    var targetParent = parentId ? String(parentId) : null;
    var dup = (folders || []).some(function (f) {
      if (!f || f.kind !== kind) return false;
      if ((f.parentId ? String(f.parentId) : null) !== targetParent) return false;
      if (excludeFolderId && f.id === excludeFolderId) return false;
      return String(f.name || '').trim().toLowerCase() === lower;
    });
    if (dup) {
      return { ok: false, error: 'A folder named "' + cleaned + '" already exists here.' };
    }
    return { ok: true, name: cleaned };
  }

  function findMatchingFolder(folders, kind, parentId, name) {
    var lower = String(name || '').trim().toLowerCase();
    var p = parentId ? String(parentId) : null;
    for (var i = 0; i < (folders || []).length; i++) {
      var f = folders[i];
      if (!f || f.kind !== kind) continue;
      if ((f.parentId ? String(f.parentId) : null) !== p) continue;
      if (String(f.name || '').trim().toLowerCase() === lower) return f;
    }
    return null;
  }

  function getBreadcrumbTrail(folders, folderId) {
    var trail = [];
    if (!folderId) return trail;
    var byId = Object.create(null);
    (folders || []).forEach(function (f) {
      if (f && f.id) byId[f.id] = f;
    });
    var visited = Object.create(null);
    var cur = byId[folderId];
    while (cur && !visited[cur.id]) {
      visited[cur.id] = true;
      trail.unshift(cur);
      cur = cur.parentId ? byId[cur.parentId] : null;
    }
    return trail;
  }

  function getDescendantFolderIds(folders, rootFolderId) {
    var out = [];
    if (!rootFolderId) return out;
    var seen = Object.create(null);
    var queue = [String(rootFolderId)];
    seen[String(rootFolderId)] = true;
    while (queue.length) {
      var curId = queue.shift();
      out.push(curId);
      (folders || []).forEach(function (f) {
        if (f && f.parentId === curId && !seen[f.id]) {
          seen[f.id] = true;
          queue.push(f.id);
        }
      });
    }
    return out;
  }

  function countFolderContents(folders, assets, folderId) {
    var ids = getDescendantFolderIds(folders, folderId);
    var idSet = Object.create(null);
    ids.forEach(function (id) { idSet[id] = true; });
    var subCount = Math.max(0, ids.length - 1);
    var assetCount = 0;
    (assets || []).forEach(function (a) {
      if (a && a.folderId && idSet[a.folderId]) assetCount++;
    });
    return { subfolders: subCount, assets: assetCount, allFolderIds: ids, folderIdSet: idSet };
  }

  function prependCustomTokens(customOrder, newTokens) {
    var existing = Array.isArray(customOrder) ? customOrder.slice() : [];
    var seen = Object.create(null);
    var head = [];
    (newTokens || []).forEach(function (t) {
      if (t && !seen[t]) {
        seen[t] = true;
        head.push(t);
      }
    });
    var tail = existing.filter(function (t) {
      if (!t || seen[t]) return false;
      seen[t] = true;
      return true;
    });
    return head.concat(tail);
  }

  function removeCustomTokens(customOrder, removeSet) {
    return (Array.isArray(customOrder) ? customOrder : []).filter(function (t) {
      return t && !removeSet[t];
    });
  }

  function getEffectiveDurationSec(asset) {
    if (!asset) return null;
    if (asset.processed && isFinite(Number(asset.processed.duration)) && Number(asset.processed.duration) > 0) {
      return Number(asset.processed.duration);
    }
    if (isFinite(Number(asset.durationSec)) && Number(asset.durationSec) > 0) {
      return Number(asset.durationSec);
    }
    return null;
  }

  function getEffectiveSizeBytes(asset) {
    if (!asset) return null;
    if (asset.size === null || asset.size === undefined || asset.size === '') return null;
    var n = Number(asset.size);
    return (isFinite(n) && n >= 0) ? n : null;
  }

  function sortItemsForView(childFolders, childAssets, pref) {
    var mode = sanitizeSortMode(pref && pref.sortMode);
    var dir = sanitizeSortDir(pref && pref.sortDir);
    var fList = (childFolders || []).slice();
    var aList = (childAssets || []).slice();

    if (mode === 'custom') {
      var orderMap = Object.create(null);
      var customOrder = (pref && Array.isArray(pref.customOrder)) ? pref.customOrder : [];
      for (var i = 0; i < customOrder.length; i++) {
        orderMap[customOrder[i]] = i;
      }

      var combined = [];
      fList.forEach(function (f) {
        combined.push({ type: 'folder', item: f, key: folderToken(f.id), created: Number(f.created) || 0 });
      });
      aList.forEach(function (a) {
        combined.push({ type: 'asset', item: a, key: assetToken(a.id), created: Number(a.added) || 0 });
      });

      combined.sort(function (x, y) {
        var ix = orderMap[x.key];
        var iy = orderMap[y.key];
        var hasX = ix !== undefined;
        var hasY = iy !== undefined;
        if (hasX && hasY) return ix - iy;
        if (hasX) return -1;
        if (hasY) return 1;
        if (y.created !== x.created) return y.created - x.created;
        return String(x.item.name || '').localeCompare(String(y.item.name || ''));
      });
      return combined;
    }

    // Standard sorts keep folders cleanly organized above assets, honoring direction on Date
    fList.sort(function (a, b) {
      if (mode === 'date') {
        var ca = Number(a.created) || 0;
        var cb = Number(b.created) || 0;
        if (cb !== ca) return dir === 'asc' ? (ca - cb) : (cb - ca);
      }
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

    aList.sort(function (a, b) {
      if (mode === 'duration') {
        var da = getEffectiveDurationSec(a);
        var db = getEffectiveDurationSec(b);
        if (da !== null && db !== null) {
          if (Math.abs(db - da) > 0.0001) return dir === 'asc' ? (da - db) : (db - da);
        } else if (da !== null || db !== null) {
          return da !== null ? -1 : 1;
        }
      } else if (mode === 'size') {
        var sa = getEffectiveSizeBytes(a);
        var sb = getEffectiveSizeBytes(b);
        if (sa !== null && sb !== null) {
          if (sb !== sa) return dir === 'asc' ? (sa - sb) : (sb - sa);
        } else if (sa !== null || sb !== null) {
          return sa !== null ? -1 : 1;
        }
      }

      var ta = Number(a.added) || 0;
      var tb = Number(b.added) || 0;
      if (tb !== ta) return (mode === 'date' && dir === 'asc') ? (ta - tb) : (tb - ta);
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

    var result = [];
    fList.forEach(function (f) { result.push({ type: 'folder', item: f, key: folderToken(f.id) }); });
    aList.forEach(function (a) { result.push({ type: 'asset', item: a, key: assetToken(a.id) }); });
    return result;
  }

  function reorderVisibleEntriesInCustomOrder(customOrder, visibleEntries, dragKey, dropKey, position) {
    var visibleKeys = visibleEntries.map(function (e) { return e.key; });
    if (visibleKeys.indexOf(dragKey) < 0) return customOrder.slice();
    var filtered = visibleKeys.filter(function (k) { return k !== dragKey; });
    if (dropKey === '__end__' || position === 'end') {
      filtered.push(dragKey);
    } else {
      var targetIdx = filtered.indexOf(dropKey);
      if (targetIdx < 0) return customOrder.slice();
      var insertIdx = position === 'after' ? (targetIdx + 1) : targetIdx;
      filtered.splice(insertIdx, 0, dragKey);
    }

    // Replace visible keys in place inside existing customOrder while preserving items from other folders
    var visSet = Object.create(null);
    visibleKeys.forEach(function (k) { visSet[k] = true; });
    visSet[dragKey] = true;

    var remaining = (Array.isArray(customOrder) ? customOrder : []).filter(function (k) {
      return k && !visSet[k];
    });
    return filtered.concat(remaining);
  }

  function parseWavDurationFromBuffer(uint8) {
    if (!uint8 || uint8.length < 44) return null;
    try {
      var view = new DataView(uint8.buffer, uint8.byteOffset, uint8.byteLength);
      var ascii = function (off, len) {
        var s = '';
        for (var i = 0; i < len; i++) s += String.fromCharCode(view.getUint8(off + i));
        return s;
      };
      if (ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WAVE') return null;

      var byteRate = 0;
      var sampleRate = 0;
      var blockAlign = 0;
      var dataSize = 0;
      var pos = 12;

      while (pos + 8 <= uint8.length) {
        var id = ascii(pos, 4);
        var size = view.getUint32(pos + 4, true);
        var body = pos + 8;
        if (id === 'fmt ' && body + 16 <= uint8.length) {
          sampleRate = view.getUint32(body + 4, true);
          byteRate = view.getUint32(body + 8, true);
          blockAlign = view.getUint16(body + 12, true);
        } else if (id === 'data') {
          dataSize = size;
          break;
        }
        var step = size + (size & 1);
        if (step <= 0 && size !== 0) break;
        pos = body + step;
      }

      if (dataSize > 0 && byteRate > 0) {
        return dataSize / byteRate;
      }
      if (dataSize > 0 && blockAlign > 0 && sampleRate > 0) {
        return (dataSize / blockAlign) / sampleRate;
      }
    } catch (ignore) {}
    return null;
  }

  function parseWavDurationFromFile(fsMod, filePath) {
    if (!fsMod || !filePath) return null;
    var fd = null;
    try {
      fd = fsMod.openSync(filePath, 'r');
      var buf = Buffer.alloc(4096);
      var bytesRead = fsMod.readSync(fd, buf, 0, 4096, 0);
      if (bytesRead < 44) return null;
      return parseWavDurationFromBuffer(new Uint8Array(buf.buffer, buf.byteOffset, bytesRead));
    } catch (ignore) {
      return null;
    } finally {
      if (fd !== null) {
        try { fsMod.closeSync(fd); } catch (ignoreClose) {}
      }
    }
  }

  function importFolderTreeFromDisk(fsMod, pathMod, rootDirPath, options) {
    options = options || {};
    var maxDepth = typeof options.maxDepth === 'number' ? options.maxDepth : 12;
    var maxEntries = typeof options.maxEntries === 'number' ? options.maxEntries : 10000;
    var targetRootParent = options.targetParentByKind || { sfx: null, video: null };
    var preferredEmptyKind = options.preferredEmptyKind === 'video' ? 'video' : 'sfx';

    var visited = 0;

    function scanNode(dirPath, depth) {
      if (depth > maxDepth || visited >= maxEntries) {
        return {
          name: pathMod.basename(dirPath),
          dirPath: dirPath,
          sfxFiles: [],
          videoFiles: [],
          subdirs: [],
          hasSfx: false,
          hasVideo: false,
          isEmptyDir: false
        };
      }
      var entries = [];
      try {
        entries = fsMod.readdirSync(dirPath);
      } catch (ignore) {
        return {
          name: pathMod.basename(dirPath),
          dirPath: dirPath,
          sfxFiles: [],
          videoFiles: [],
          subdirs: [],
          hasSfx: false,
          hasVideo: false,
          isEmptyDir: false
        };
      }

      entries.sort(function (a, b) { return a.localeCompare(b); });

      var node = {
        name: pathMod.basename(dirPath) || dirPath,
        dirPath: dirPath,
        sfxFiles: [],
        videoFiles: [],
        subdirs: [],
        hasSfx: false,
        hasVideo: false,
        hasAnyChildEntry: false,
        isEmptyDir: false
      };

      for (var i = 0; i < entries.length; i++) {
        if (visited >= maxEntries) break;
        var entryName = entries[i];
        if (!entryName || entryName.charAt(0) === '.' || entryName === 'node_modules') continue;
        var full = pathMod.join(dirPath, entryName);
        visited++;
        try {
          var st = fsMod.statSync(full);
          if (st.isDirectory()) {
            node.hasAnyChildEntry = true;
            var childNode = scanNode(full, depth + 1);
            if (childNode.hasSfx) node.hasSfx = true;
            if (childNode.hasVideo) node.hasVideo = true;
            if (childNode.hasSfx || childNode.hasVideo || childNode.isEmptyDir) {
              node.subdirs.push(childNode);
            }
          } else if (st.isFile()) {
            node.hasAnyChildEntry = true;
            var ex = pathMod.extname(entryName).slice(1).toLowerCase();
            var k = EXT_KIND[ex];
            if (k === 'sfx') {
              node.sfxFiles.push({ path: full, ext: ex, size: st.size, name: pathMod.basename(entryName, pathMod.extname(entryName)) });
              node.hasSfx = true;
            } else if (k === 'video') {
              node.videoFiles.push({ path: full, ext: ex, size: st.size, name: pathMod.basename(entryName, pathMod.extname(entryName)) });
              node.hasVideo = true;
            }
          }
        } catch (ignoreStat) {}
      }

      node.isEmptyDir = !node.hasAnyChildEntry || (!node.hasSfx && !node.hasVideo && node.subdirs.some(function (d) { return d.isEmptyDir; }));
      return node;
    }

    var tree = scanNode(rootDirPath, 0);
    var folders = Array.isArray(options.folders) ? options.folders : [];
    var existingPathsSet = options.existingPathsSet || Object.create(null);

    var createdFolders = [];
    var newRootTokens = { sfx: [], video: [] };
    var newAssets = [];
    var stats = { sfx: 0, video: 0, foldersCreated: 0, skippedDuplicates: 0 };

    function ensureFolderForKind(kind, parentId, folderName, isRootLevel) {
      var existing = findMatchingFolder(folders, kind, parentId, folderName);
      if (existing) return existing;
      var rec = normalizeFolder({
        id: makeId('fld_'),
        name: folderName,
        kind: kind,
        parentId: parentId || null,
        created: Date.now()
      });
      if (!rec) return null;
      folders.push(rec);
      createdFolders.push(rec);
      stats.foldersCreated++;
      if (isRootLevel) {
        newRootTokens[kind].push(folderToken(rec.id));
      }
      return rec;
    }

    function materializeKind(node, kind, parentId, isRootLevel, allowEmpty) {
      var directFiles = kind === 'sfx' ? node.sfxFiles : node.videoFiles;
      var hasKindHere = kind === 'sfx' ? node.hasSfx : node.hasVideo;
      if (!hasKindHere && !(allowEmpty && node.isEmptyDir)) return;

      var folderRec = ensureFolderForKind(kind, parentId, node.name, isRootLevel);
      var targetFolderId = folderRec ? folderRec.id : parentId;

      for (var i = 0; i < directFiles.length; i++) {
        var f = directFiles[i];
        var pk = normPathKey(f.path);
        if (existingPathsSet[pk]) {
          stats.skippedDuplicates++;
          continue;
        }
        existingPathsSet[pk] = true;
        var dur = f.ext === 'wav' ? parseWavDurationFromFile(fsMod, f.path) : null;
        var assetRec = {
          id: String(Date.now()) + Math.random().toString(16).slice(2, 10),
          name: f.name,
          path: f.path,
          kind: kind,
          ext: f.ext,
          size: f.size,
          durationSec: dur,
          folderId: targetFolderId || null,
          added: Date.now(),
          edits: { inPoint: 0, outPoint: null, gainDb: 0, reverbStrength: 0 },
          processedPath: null
        };
        newAssets.push(assetRec);
        if (kind === 'sfx') stats.sfx++;
        else stats.video++;
      }

      for (var d = 0; d < node.subdirs.length; d++) {
        materializeKind(node.subdirs[d], kind, targetFolderId, false, allowEmpty);
      }
    }

    var allowEmptySfx = !tree.hasSfx && !tree.hasVideo && tree.isEmptyDir && preferredEmptyKind === 'sfx';
    var allowEmptyVid = !tree.hasSfx && !tree.hasVideo && tree.isEmptyDir && preferredEmptyKind === 'video';

    if (tree.hasSfx || allowEmptySfx) {
      materializeKind(tree, 'sfx', targetRootParent.sfx || null, true, allowEmptySfx);
    }
    if (tree.hasVideo || allowEmptyVid) {
      materializeKind(tree, 'video', targetRootParent.video || null, true, allowEmptyVid);
    }

    return {
      createdFolders: createdFolders,
      newAssets: newAssets,
      newRootTokens: newRootTokens,
      stats: stats
    };
  }

  var api = {
    EXT_KIND: EXT_KIND,
    SORT_LABELS: SORT_LABELS,
    SORT_DIRECTION_LABELS: SORT_DIRECTION_LABELS,
    normPathKey: normPathKey,
    makeId: makeId,
    folderToken: folderToken,
    assetToken: assetToken,
    defaultPrefs: defaultPrefs,
    sanitizeSortMode: sanitizeSortMode,
    sanitizeSortDir: sanitizeSortDir,
    getSortSummaryLabel: getSortSummaryLabel,
    normalizePrefs: normalizePrefs,
    normalizeFolder: normalizeFolder,
    validateFolderName: validateFolderName,
    findMatchingFolder: findMatchingFolder,
    getBreadcrumbTrail: getBreadcrumbTrail,
    getDescendantFolderIds: getDescendantFolderIds,
    countFolderContents: countFolderContents,
    prependCustomTokens: prependCustomTokens,
    removeCustomTokens: removeCustomTokens,
    getEffectiveDurationSec: getEffectiveDurationSec,
    getEffectiveSizeBytes: getEffectiveSizeBytes,
    sortItemsForView: sortItemsForView,
    reorderVisibleEntriesInCustomOrder: reorderVisibleEntriesInCustomOrder,
    parseWavDurationFromBuffer: parseWavDurationFromBuffer,
    parseWavDurationFromFile: parseWavDurationFromFile,
    importFolderTreeFromDisk: importFolderTreeFromDisk
  };

  root.AdabEditsLibraryStore = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

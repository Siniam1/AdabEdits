var AdabEditsHost = AdabEditsHost || {};

AdabEditsHost._jsonEscape = function (str) {
    var s = String(str === undefined || str === null ? "" : str);
    return '"' + s
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/\r/g, "\\r")
        .replace(/\n/g, "\\n")
        .replace(/\t/g, "\\t") + '"';
};

AdabEditsHost._toJson = function (val) {
    if (val === null || val === undefined) return "null";
    var t = typeof val;
    if (t === "number") return isFinite(val) ? String(val) : "null";
    if (t === "boolean") return val ? "true" : "false";
    if (t === "string") return AdabEditsHost._jsonEscape(val);
    if (val instanceof Array) {
        var arr = [];
        for (var i = 0; i < val.length; i++) {
            arr.push(AdabEditsHost._toJson(val[i]));
        }
        return "[" + arr.join(",") + "]";
    }
    var keys = [];
    for (var k in val) {
        if (val.hasOwnProperty(k) && typeof val[k] !== "function" && val[k] !== undefined) {
            keys.push(AdabEditsHost._jsonEscape(k) + ":" + AdabEditsHost._toJson(val[k]));
        }
    }
    return "{" + keys.join(",") + "}";
};

AdabEditsHost._parseJson = function (str) {
    if (typeof JSON !== "undefined" && typeof JSON.parse === "function") {
        return JSON.parse(str);
    }
    return eval("(" + str + ")");
};

AdabEditsHost._basename = function (p) {
    if (!p) return "";
    var s = String(p).replace(/\\/g, "/");
    var idx = s.lastIndexOf("/");
    return idx >= 0 ? s.slice(idx + 1) : s;
};

AdabEditsHost._findAdjustmentLayerItem = function (rootItem) {
    if (!rootItem || !rootItem.children) return null;
    for (var i = 0; i < rootItem.children.numItems; i++) {
        var child = rootItem.children[i];
        if (!child) continue;
        if (child.type === ProjectItemType.BIN) {
            var nested = AdabEditsHost._findAdjustmentLayerItem(child);
            if (nested) return nested;
        } else if (child.name && /adjustment\s*layer/i.test(child.name)) {
            return child;
        }
    }
    return null;
};

AdabEditsHost._findOrCreateBin = function (parentBin, name) {
    for (var i = 0; i < parentBin.children.numItems; i++) {
        var c = parentBin.children[i];
        if (c && c.type === ProjectItemType.BIN && c.name === name) {
            return c;
        }
    }
    return parentBin.createBin(name);
};

AdabEditsHost._placeOnTopFreeTrack = function (seq, item, posTicks) {
    var tracks = seq.videoTracks;
    if (!tracks || tracks.numTracks < 1) {
        return "No video tracks available in the active sequence.";
    }
    var targetTrack = tracks[tracks.numTracks - 1];
    for (var t = tracks.numTracks - 1; t >= 1; t--) {
        var tr = tracks[t];
        var occupied = false;
        if (tr.clips && tr.clips.numItems > 0) {
            for (var c = 0; c < tr.clips.numItems; c++) {
                var cl = tr.clips[c];
                if (cl && Number(cl.start.ticks) <= Number(posTicks) && Number(cl.end.ticks) >= Number(posTicks)) {
                    occupied = true;
                    break;
                }
            }
        }
        if (!occupied) {
            targetTrack = tr;
            break;
        }
    }
    targetTrack.overwriteClip(item, posTicks);
    return "Inserted Adjustment Layer on " + (targetTrack.name || "video track") + " at playhead.";
};

AdabEditsHost.createAdjustmentLayer = function (templatePath) {
    try {
        var proj = app.project;
        if (!proj || !proj.rootItem) {
            return "Open a Premiere Pro project first.";
        }
        var seq = proj.activeSequence;
        if (!seq) {
            return "Open an active sequence in the timeline first.";
        }

        var item = AdabEditsHost._findAdjustmentLayerItem(proj.rootItem);
        if (!item && templatePath) {
            var f = new File(templatePath);
            if (f.exists) {
                var bin = AdabEditsHost._findOrCreateBin(proj.rootItem, "AdabEdits Adjustments");
                var ok = proj.importFiles([f.fsName], true, bin, false);
                if (ok) {
                    item = AdabEditsHost._findAdjustmentLayerItem(bin) || AdabEditsHost._findAdjustmentLayerItem(proj.rootItem);
                }
            }
        }

        if (!item) {
            return "Premiere Pro ExtendScript cannot synthesize a new Adjustment Layer from scratch (app.findMenuCommandId is After Effects-only). Create one once via File > New > Adjustment Layer or link a .prproj template in this tab, then click again to insert it at the playhead.";
        }

        var pos = seq.getPlayerPosition();
        return AdabEditsHost._placeOnTopFreeTrack(seq, item, pos.ticks);
    } catch (e) {
        return "Adjustment Layer insert failed: " + e.toString();
    }
};

AdabEditsHost._findProjectItem = function (rootItem, nodeId, mediaPath, treePath) {
    if (!rootItem || !rootItem.children) return null;
    var targetPathNorm = mediaPath ? String(mediaPath).replace(/\\/g, "/").toLowerCase() : "";
    for (var i = 0; i < rootItem.children.numItems; i++) {
        var child = rootItem.children[i];
        if (!child) continue;
        if (child.type === ProjectItemType.BIN) {
            var found = AdabEditsHost._findProjectItem(child, nodeId, mediaPath, treePath);
            if (found) return found;
        } else {
            if (nodeId && String(child.nodeId) === String(nodeId)) return child;
            if (targetPathNorm) {
                try {
                    var mp = child.getMediaPath ? String(child.getMediaPath() || "").replace(/\\/g, "/").toLowerCase() : "";
                    if (mp && mp === targetPathNorm) return child;
                } catch (ignore1) {}
            }
            if (treePath && child.treePath && String(child.treePath) === String(treePath)) {
                return child;
            }
        }
    }
    return null;
};

AdabEditsHost._collectSelectedTrackClips = function (tracks, trackType) {
    var out = [];
    if (!tracks) return out;
    for (var t = 0; t < tracks.numTracks; t++) {
        var tr = tracks[t];
        if (!tr || !tr.clips) continue;
        for (var c = 0; c < tr.clips.numItems; c++) {
            var cl = tr.clips[c];
            if (!cl) continue;
            var sel = false;
            try { sel = cl.isSelected(); } catch (ignore) {}
            if (!sel) continue;

            var pItem = null;
            try { pItem = cl.projectItem; } catch (ignore2) {}
            var mediaPath = "";
            if (pItem && typeof pItem.getMediaPath === "function") {
                try { mediaPath = pItem.getMediaPath() || ""; } catch (ignore3) {}
            }
            var fileName = AdabEditsHost._basename(mediaPath) || String(cl.name || (pItem ? pItem.name : "Clip"));
            var startSec = Number(cl.start.seconds);
            var endSec = Number(cl.end.seconds);
            var inSec = Number(cl.inPoint.seconds);
            var outSec = Number(cl.outPoint.seconds);
            var durSec = Number(cl.duration.seconds);
            if (!isFinite(durSec) || durSec <= 0) durSec = Math.max(0.01, endSec - startSec);

            out.push({
                name: String(cl.name || fileName),
                fileName: fileName,
                mediaPath: mediaPath,
                nodeId: pItem ? String(pItem.nodeId || "") : "",
                treePath: pItem ? String(pItem.treePath || "") : "",
                trackType: trackType,
                trackIndex: t,
                startSec: startSec,
                endSec: endSec,
                inPointSec: inSec,
                outPointSec: outSec,
                durationSec: durSec
            });
        }
    }
    return out;
};

AdabEditsHost.getSelectedClips = function () {
    try {
        var proj = app.project;
        if (!proj || !proj.rootItem) {
            return AdabEditsHost._toJson({ ok: false, error: "Open a Premiere Pro project first." });
        }
        var seq = proj.activeSequence;
        if (!seq) {
            return AdabEditsHost._toJson({ ok: false, error: "Open an active sequence in the timeline first." });
        }

        var vClips = AdabEditsHost._collectSelectedTrackClips(seq.videoTracks, "video");
        var aClips = AdabEditsHost._collectSelectedTrackClips(seq.audioTracks, "audio");
        var all = vClips.concat(aClips);

        if (!all.length) {
            return AdabEditsHost._toJson({ ok: false, error: "Select one or more clips on the active timeline first." });
        }

        var minStart = all[0].startSec;
        var maxEnd = all[0].endSec;
        var minVTrack = null;
        var minATrack = null;

        for (var i = 0; i < all.length; i++) {
            var item = all[i];
            if (item.startSec < minStart) minStart = item.startSec;
            if (item.endSec > maxEnd) maxEnd = item.endSec;
            if (item.trackType === "video") {
                if (minVTrack === null || item.trackIndex < minVTrack) minVTrack = item.trackIndex;
            } else {
                if (minATrack === null || item.trackIndex < minATrack) minATrack = item.trackIndex;
            }
        }
        if (minVTrack === null) minVTrack = 0;
        if (minATrack === null) minATrack = 0;

        for (var j = 0; j < all.length; j++) {
            all[j].offsetSec = Math.max(0, all[j].startSec - minStart);
            all[j].relTrackIndex = all[j].trackType === "video"
                ? (all[j].trackIndex - minVTrack)
                : (all[j].trackIndex - minATrack);
        }

        // Sort strictly by timeline placement order (offsetSec asc, then video before audio, then trackIndex asc)
        all.sort(function (a, b) {
            if (Math.abs(a.offsetSec - b.offsetSec) > 0.0005) {
                return a.offsetSec - b.offsetSec;
            }
            if (a.trackType !== b.trackType) {
                return a.trackType === "video" ? -1 : 1;
            }
            return a.trackIndex - b.trackIndex;
        });

        // Group linked video+audio pairs from the same source placed at identical start/in points for clean nest review + unpack
        var entries = [];
        var used = {};
        for (var k = 0; k < all.length; k++) {
            if (used[k]) continue;
            var cur = all[k];
            var entry = {
                fileName: cur.fileName,
                name: cur.name,
                mediaPath: cur.mediaPath,
                nodeId: cur.nodeId,
                treePath: cur.treePath,
                offsetSec: cur.offsetSec,
                durationSec: cur.durationSec,
                inPointSec: cur.inPointSec,
                outPointSec: cur.outPointSec,
                hasVideo: cur.trackType === "video",
                hasAudio: cur.trackType === "audio",
                videoTrackIndex: cur.trackType === "video" ? cur.trackIndex : null,
                audioTrackIndex: cur.trackType === "audio" ? cur.trackIndex : null,
                relVideoTrack: cur.trackType === "video" ? cur.relTrackIndex : null,
                relAudioTrack: cur.trackType === "audio" ? cur.relTrackIndex : null
            };
            used[k] = true;

            if (cur.trackType === "video") {
                for (var m = k + 1; m < all.length; m++) {
                    if (used[m]) continue;
                    var cand = all[m];
                    if (cand.trackType === "audio" &&
                        ((cur.nodeId && cand.nodeId === cur.nodeId) || (cur.mediaPath && cand.mediaPath === cur.mediaPath)) &&
                        Math.abs(cand.offsetSec - cur.offsetSec) < 0.005 &&
                        Math.abs(cand.inPointSec - cur.inPointSec) < 0.005) {
                        entry.hasAudio = true;
                        entry.audioTrackIndex = cand.trackIndex;
                        entry.relAudioTrack = cand.relTrackIndex;
                        used[m] = true;
                        break;
                    }
                }
            }
            entries.push(entry);
        }

        return AdabEditsHost._toJson({
            ok: true,
            sequenceName: seq.name || "Sequence",
            totalDurationSec: Math.max(0.01, maxEnd - minStart),
            clips: entries
        });
    } catch (e) {
        return AdabEditsHost._toJson({ ok: false, error: "Failed to read selected clips: " + e.toString() });
    }
};

AdabEditsHost._timeFromSec = function (sec) {
    var t = new Time();
    t.seconds = Math.max(0, Number(sec) || 0);
    return t;
};

AdabEditsHost._removeClipAt = function (tracks, trackIdx, startTicks, mediaPath) {
    if (!tracks || trackIdx < 0 || trackIdx >= tracks.numTracks) return;
    var tr = tracks[trackIdx];
    if (!tr || !tr.clips) return;
    var normTarget = mediaPath ? String(mediaPath).replace(/\\/g, "/").toLowerCase() : "";
    for (var i = tr.clips.numItems - 1; i >= 0; i--) {
        var cl = tr.clips[i];
        if (!cl) continue;
        if (Math.abs(Number(cl.start.ticks) - Number(startTicks)) < 2540160) {
            var match = true;
            if (normTarget && cl.projectItem && cl.projectItem.getMediaPath) {
                try {
                    var mp = String(cl.projectItem.getMediaPath() || "").replace(/\\/g, "/").toLowerCase();
                    if (mp && mp !== normTarget) match = false;
                } catch (ignore) {}
            }
            if (match) {
                try { cl.remove(false, false); } catch (ignore2) {}
            }
        }
    }
};

AdabEditsHost.unpackSequence = function (seqJsonStr, targetTicksOrNull) {
    try {
        var proj = app.project;
        if (!proj || !proj.rootItem) {
            return AdabEditsHost._toJson({ ok: false, error: "Open a Premiere Pro project first." });
        }
        var seq = proj.activeSequence;
        if (!seq) {
            return AdabEditsHost._toJson({ ok: false, error: "Open an active sequence in the timeline first." });
        }

        var data = AdabEditsHost._parseJson(seqJsonStr);
        if (!data || !data.clips || !data.clips.length) {
            return AdabEditsHost._toJson({ ok: false, error: "This sequence nest has no clips to unpack." });
        }

        var anchorSec = 0;
        if (targetTicksOrNull !== null && targetTicksOrNull !== undefined && String(targetTicksOrNull) !== "") {
            var anchorTime = new Time();
            anchorTime.ticks = String(targetTicksOrNull);
            anchorSec = Number(anchorTime.seconds) || 0;
        } else {
            var pos = seq.getPlayerPosition();
            anchorSec = Number(pos.seconds) || 0;
        }

        var placed = 0;
        var skipped = 0;
        var seqBin = null;

        for (var i = 0; i < data.clips.length; i++) {
            var clip = data.clips[i];
            if (!clip) continue;

            var item = AdabEditsHost._findProjectItem(proj.rootItem, clip.nodeId, clip.mediaPath, clip.treePath);
            if (!item && clip.mediaPath) {
                var f = new File(clip.mediaPath);
                if (f.exists) {
                    if (!seqBin) seqBin = AdabEditsHost._findOrCreateBin(proj.rootItem, "AdabEdits Sequences");
                    var ok = proj.importFiles([f.fsName], true, seqBin, false);
                    if (ok) {
                        item = AdabEditsHost._findProjectItem(seqBin, "", clip.mediaPath, "") ||
                               AdabEditsHost._findProjectItem(proj.rootItem, "", clip.mediaPath, "");
                    }
                }
            }

            if (!item) {
                skipped++;
                continue;
            }

            // Preserve original source in/out points
            var prevIn = null;
            var prevOut = null;
            try { prevIn = item.getInPoint ? item.getInPoint(4) : null; } catch (ignoreIn) {}
            try { prevOut = item.getOutPoint ? item.getOutPoint(4) : null; } catch (ignoreOut) {}

            var hasTrim = isFinite(Number(clip.inPointSec)) && isFinite(Number(clip.outPointSec)) && Number(clip.outPointSec) > Number(clip.inPointSec);
            if (hasTrim) {
                var tIn = AdabEditsHost._timeFromSec(clip.inPointSec);
                var tOut = AdabEditsHost._timeFromSec(clip.outPointSec);
                try { item.setInPoint(tIn.ticks, 4); } catch (e1) {}
                try { item.setOutPoint(tOut.ticks, 4); } catch (e2) {}
            }

            var placeTime = AdabEditsHost._timeFromSec(anchorSec + (Number(clip.offsetSec) || 0));

            if (clip.hasVideo && seq.videoTracks && seq.videoTracks.numTracks > 0) {
                var vIdx = Math.min(seq.videoTracks.numTracks - 1, Math.max(0, Number(clip.relVideoTrack) || 0));
                seq.videoTracks[vIdx].overwriteClip(item, placeTime.ticks);
                if (!clip.hasAudio && seq.audioTracks && seq.audioTracks.numTracks > 0) {
                    // If user copied video-only (unlinked audio deleted), clean up auto-linked audio clip
                    var autoAIdx = Math.min(seq.audioTracks.numTracks - 1, vIdx);
                    AdabEditsHost._removeClipAt(seq.audioTracks, autoAIdx, placeTime.ticks, clip.mediaPath);
                }
                placed++;
            } else if (clip.hasAudio && seq.audioTracks && seq.audioTracks.numTracks > 0) {
                var aIdx = Math.min(seq.audioTracks.numTracks - 1, Math.max(0, Number(clip.relAudioTrack) || 0));
                seq.audioTracks[aIdx].overwriteClip(item, placeTime.ticks);
                placed++;
            } else {
                skipped++;
            }

            try {
                if (prevIn && prevIn.ticks && Number(prevIn.ticks) >= 0) item.setInPoint(prevIn.ticks, 4);
                else if (item.clearInPoint) item.clearInPoint();
            } catch (ignoreR1) {}
            try {
                if (prevOut && prevOut.ticks && Number(prevOut.ticks) >= 0) item.setOutPoint(prevOut.ticks, 4);
                else if (item.clearOutPoint) item.clearOutPoint();
            } catch (ignoreR2) {}
        }

        return AdabEditsHost._toJson({
            ok: placed > 0,
            placed: placed,
            skipped: skipped,
            message: placed > 0
                ? ("Unpacked " + placed + " clip" + (placed === 1 ? "" : "s") + " onto timeline" + (skipped ? (" (" + skipped + " missing)") : "") + ".")
                : "Could not locate source media files for this sequence."
        });
    } catch (e) {
        return AdabEditsHost._toJson({ ok: false, error: "Unpack sequence failed: " + e.toString() });
    }
};

AdabEditsHost.unpackDroppedNest = function (seqJsonStr, anchorFileName) {
    try {
        var proj = app.project;
        if (!proj || !proj.activeSequence) {
            return AdabEditsHost._toJson({ ok: false, cancelled: true });
        }
        var seq = proj.activeSequence;
        var targetName = String(anchorFileName || "").toLowerCase();
        if (!targetName) {
            return AdabEditsHost._toJson({ ok: false, cancelled: true });
        }

        var foundTicks = null;
        var scanAndRemove = function (tracks) {
            if (!tracks) return;
            for (var t = 0; t < tracks.numTracks; t++) {
                var tr = tracks[t];
                if (!tr || !tr.clips) continue;
                for (var c = tr.clips.numItems - 1; c >= 0; c--) {
                    var cl = tr.clips[c];
                    if (!cl) continue;
                    var nm = String(cl.name || "").toLowerCase();
                    var mp = "";
                    try {
                        if (cl.projectItem && cl.projectItem.getMediaPath) {
                            mp = String(cl.projectItem.getMediaPath() || "").toLowerCase();
                        }
                    } catch (ignore) {}
                    if (nm.indexOf(targetName) >= 0 || mp.indexOf(targetName) >= 0) {
                        if (foundTicks === null) foundTicks = cl.start.ticks;
                        try { cl.remove(false, false); } catch (ignore2) {}
                    }
                }
            }
        };

        scanAndRemove(seq.audioTracks);
        scanAndRemove(seq.videoTracks);

        if (foundTicks === null) {
            return AdabEditsHost._toJson({ ok: false, cancelled: true });
        }

        return AdabEditsHost.unpackSequence(seqJsonStr, foundTicks);
    } catch (e) {
        return AdabEditsHost._toJson({ ok: false, error: "Drop unpack failed: " + e.toString() });
    }
};

AdabEditsHost._normPath = function (p) {
    return String(p || "").replace(/\\/g, "/").toLowerCase();
};

AdabEditsHost._findSequenceForProjectItem = function (proj, pItem) {
    if (!proj || !proj.sequences || !pItem) return null;
    var targetNode = pItem.nodeId ? String(pItem.nodeId) : "";
    var targetName = String(pItem.name || "");
    var i;
    for (i = 0; i < proj.sequences.numSequences; i++) {
        var s = proj.sequences[i];
        if (!s) continue;
        try {
            if (targetNode && s.projectItem && String(s.projectItem.nodeId || "") === targetNode) {
                return s;
            }
        } catch (ignore1) {}
    }
    if (targetName) {
        for (i = 0; i < proj.sequences.numSequences; i++) {
            var s2 = proj.sequences[i];
            if (s2 && String(s2.name || "") === targetName) {
                return s2;
            }
        }
    }
    return null;
};

AdabEditsHost._sequenceHasClips = function (tracks) {
    if (!tracks) return false;
    for (var t = 0; t < tracks.numTracks; t++) {
        var tr = tracks[t];
        if (tr && tr.clips && tr.clips.numItems > 0) return true;
    }
    return false;
};

AdabEditsHost._findTrackItemEntry = function (entries, targetClip) {
    if (!entries || !targetClip) return null;
    var i;
    for (i = 0; i < entries.length; i++) {
        if (entries[i].clip == targetClip) return entries[i];
    }
    var targetClipNode = "";
    try { if (targetClip.nodeId) targetClipNode = String(targetClip.nodeId); } catch (ignore0) {}
    if (targetClipNode) {
        for (i = 0; i < entries.length; i++) {
            if (entries[i].clipNodeId && entries[i].clipNodeId === targetClipNode) return entries[i];
        }
    }
    var targetType = "";
    try {
        var mt = String(targetClip.mediaType || "").toLowerCase();
        if (mt === "video" || mt === "audio") targetType = mt;
    } catch (ignore1) {}
    var tStart = "";
    var tEnd = "";
    var tIn = "";
    var tNode = "";
    try { tStart = String(targetClip.start.ticks); } catch (ignore2) {}
    try { tEnd = String(targetClip.end.ticks); } catch (ignore3) {}
    try { tIn = String(targetClip.inPoint.ticks); } catch (ignore4) {}
    try { if (targetClip.projectItem) tNode = String(targetClip.projectItem.nodeId || ""); } catch (ignore5) {}

    for (i = 0; i < entries.length; i++) {
        var e = entries[i];
        if (targetType && e.trackType !== targetType) continue;
        if (tStart && e.startTicks !== tStart) continue;
        if (tEnd && e.endTicks !== tEnd) continue;
        if (tIn && e.inTicks !== tIn) continue;
        if (tNode && e.nodeId && e.nodeId !== tNode) continue;
        return e;
    }
    return null;
};

AdabEditsHost._collectAllTrackItemsForInspect = function (proj, seq) {
    var entries = [];
    var scan = function (tracks, trackType) {
        if (!tracks) return;
        for (var t = 0; t < tracks.numTracks; t++) {
            var tr = tracks[t];
            if (!tr || !tr.clips) continue;
            for (var c = 0; c < tr.clips.numItems; c++) {
                var cl = tr.clips[c];
                if (!cl) continue;
                var sel = false;
                try { sel = !!cl.isSelected(); } catch (ignoreSel) {}

                var pItem = null;
                try { pItem = cl.projectItem; } catch (ignorePi) {}
                var mediaPath = "";
                if (pItem && typeof pItem.getMediaPath === "function") {
                    try { mediaPath = String(pItem.getMediaPath() || ""); } catch (ignoreMp) {}
                }
                var isSeq = false;
                try {
                    if (pItem && typeof pItem.isSequence === "function") isSeq = !!pItem.isSequence();
                } catch (ignoreIsSeq) {}
                if (!isSeq && pItem && !mediaPath) {
                    if (AdabEditsHost._findSequenceForProjectItem(proj, pItem)) {
                        isSeq = true;
                    }
                }
                var isOffline = false;
                try {
                    if (pItem && typeof pItem.isOffline === "function") isOffline = !!pItem.isOffline();
                } catch (ignoreOff) {}
                if (!isOffline && mediaPath && !isSeq) {
                    try {
                        var mf = new File(mediaPath);
                        if (!mf.exists) isOffline = true;
                    } catch (ignoreMf) {}
                }

                var startTicks = "";
                var endTicks = "";
                var inTicks = "";
                var outTicks = "";
                var startSec = 0;
                var endSec = 0;
                var inSec = 0;
                var outSec = 0;
                var durSec = 0;
                try {
                    startTicks = String(cl.start.ticks);
                    endTicks = String(cl.end.ticks);
                    inTicks = String(cl.inPoint.ticks);
                    outTicks = String(cl.outPoint.ticks);
                    startSec = Number(cl.start.seconds) || 0;
                    endSec = Number(cl.end.seconds) || 0;
                    inSec = Number(cl.inPoint.seconds) || 0;
                    outSec = Number(cl.outPoint.seconds) || 0;
                    durSec = Number(cl.duration.seconds) || 0;
                } catch (ignoreTime) {}
                if (!isFinite(durSec) || durSec <= 0) durSec = Math.max(0.01, endSec - startSec);
                if (!isFinite(outSec) || outSec <= inSec) outSec = inSec + durSec;

                var clipNodeId = "";
                try { if (cl.nodeId) clipNodeId = String(cl.nodeId); } catch (ignoreCn) {}
                var nodeId = pItem ? String(pItem.nodeId || "") : "";
                var treePath = pItem ? String(pItem.treePath || "") : "";
                var pItemName = pItem ? String(pItem.name || "") : "";
                var fileName = AdabEditsHost._basename(mediaPath) || pItemName || String(cl.name || "Clip");

                entries.push({
                    uid: entries.length,
                    clip: cl,
                    selected: sel,
                    trackType: trackType,
                    trackIndex: t,
                    name: String(cl.name || fileName),
                    fileName: fileName,
                    mediaPath: mediaPath,
                    nodeId: nodeId,
                    treePath: treePath,
                    clipNodeId: clipNodeId,
                    isSequence: isSeq,
                    isOffline: isOffline,
                    startTicks: startTicks,
                    endTicks: endTicks,
                    inTicks: inTicks,
                    outTicks: outTicks,
                    startSec: startSec,
                    endSec: endSec,
                    inPointSec: inSec,
                    outPointSec: outSec,
                    durationSec: durSec
                });
            }
        }
    };
    scan(seq.videoTracks, "video");
    scan(seq.audioTracks, "audio");
    return entries;
};

AdabEditsHost.inspectSelectedTimelineClips = function () {
    try {
        var proj = app.project;
        if (!proj || !proj.rootItem) {
            return AdabEditsHost._toJson({ ok: false, error: "Open a Premiere Pro project first." });
        }
        var seq = proj.activeSequence;
        if (!seq) {
            return AdabEditsHost._toJson({ ok: false, error: "Open an active sequence in the timeline first." });
        }

        var allEntries = AdabEditsHost._collectAllTrackItemsForInspect(proj, seq);
        var selectedEntries = [];
        var i, j;
        for (i = 0; i < allEntries.length; i++) {
            if (allEntries[i].selected) selectedEntries.push(allEntries[i]);
        }

        if (!selectedEntries.length) {
            return AdabEditsHost._toJson({ ok: false, error: "Select one or more clips on the active timeline first." });
        }

        // Resolve linked relationships for every track item using TrackItem.getLinkedItems()
        var linkedMap = {};
        for (i = 0; i < allEntries.length; i++) {
            var e = allEntries[i];
            linkedMap[e.uid] = [];
            try {
                if (typeof e.clip.getLinkedItems === "function") {
                    var li = e.clip.getLinkedItems();
                    if (li && li.numItems > 0) {
                        for (j = 0; j < li.numItems; j++) {
                            var match = AdabEditsHost._findTrackItemEntry(allEntries, li[j]);
                            if (match && match.uid !== e.uid) {
                                var exists = false;
                                for (var m = 0; m < linkedMap[e.uid].length; m++) {
                                    if (linkedMap[e.uid][m].uid === match.uid) { exists = true; break; }
                                }
                                if (!exists) linkedMap[e.uid].push(match);
                            }
                        }
                    }
                }
            } catch (ignoreLink) {}
        }

        // Sort selected entries in timeline order: startSec asc, video before audio, trackIndex asc
        selectedEntries.sort(function (a, b) {
            if (Math.abs(a.startSec - b.startSec) > 0.0005) return a.startSec - b.startSec;
            if (a.trackType !== b.trackType) return a.trackType === "video" ? -1 : 1;
            return a.trackIndex - b.trackIndex;
        });

        var visitedUids = {};
        var grouped = [];

        // First pass: handle selected VIDEO items and absorb all their linked AUDIO components
        // Second pass: handle remaining selected AUDIO items not absorbed by any selected video item
        for (var pass = 0; pass < 2; pass++) {
            for (i = 0; i < selectedEntries.length; i++) {
                var cur = selectedEntries[i];
                if (visitedUids[cur.uid]) continue;
                if (pass === 0 && cur.trackType !== "video") continue;
                if (pass === 1 && cur.trackType !== "audio") continue;

                visitedUids[cur.uid] = true;
                var links = linkedMap[cur.uid] || [];

                if (cur.trackType === "video") {
                    var linkedAudios = [];
                    for (j = 0; j < links.length; j++) {
                        if (links[j].trackType === "audio") {
                            linkedAudios.push(links[j]);
                            if (links[j].selected) visitedUids[links[j].uid] = true;
                        } else if (links[j].trackType === "video" && links[j].selected) {
                            visitedUids[links[j].uid] = true;
                        }
                    }

                    // Check nested sequence internals if applicable
                    var nestedHasVideo = true;
                    var nestedHasAudio = false;
                    var nestedSeqObj = null;
                    if (cur.isSequence) {
                        nestedSeqObj = AdabEditsHost._findSequenceForProjectItem(proj, cur.clip.projectItem);
                        if (nestedSeqObj) {
                            nestedHasVideo = AdabEditsHost._sequenceHasClips(nestedSeqObj.videoTracks);
                            nestedHasAudio = AdabEditsHost._sequenceHasClips(nestedSeqObj.audioTracks);
                        }
                    }

                    var primaryAudio = linkedAudios.length ? linkedAudios[0] : null;
                    var hasLinkedAudio = linkedAudios.length > 0;
                    var hasAudio = hasLinkedAudio || (cur.isSequence && nestedHasAudio);
                    var hasVideo = cur.isSequence ? (nestedHasVideo || !nestedHasAudio) : true;

                    var vOffline = cur.isOffline || (primaryAudio ? primaryAudio.isOffline : false);
                    var vUnsupported = !cur.isSequence && !cur.mediaPath;
                    var vReason = "";
                    if (vOffline) {
                        vReason = "Media file is offline or missing on disk.";
                    } else if (vUnsupported) {
                        vReason = "Clip has no source media file (synthesized, title, or graphic clip).";
                    }

                    grouped.push({
                        id: "tl_" + cur.uid,
                        name: cur.name,
                        fileName: cur.fileName,
                        mediaPath: cur.mediaPath,
                        nodeId: cur.nodeId,
                        treePath: cur.treePath,
                        isSequence: cur.isSequence,
                        sequenceName: nestedSeqObj ? String(nestedSeqObj.name || cur.name) : "",
                        isOffline: vOffline,
                        isUnsupported: vUnsupported,
                        errorReason: vReason,
                        classification: !hasVideo && hasAudio ? "audio_only" : (hasAudio ? "video_with_audio" : "video_only"),
                        destinationTab: (!hasVideo && hasAudio) ? "sfx" : "video",
                        hasVideo: hasVideo,
                        hasAudio: hasAudio,
                        linkedAudio: hasLinkedAudio,
                        linkedAudioName: primaryAudio ? primaryAudio.fileName : "",
                        linkedAudioPath: primaryAudio ? primaryAudio.mediaPath : "",
                        linkedAudioInPointSec: primaryAudio ? primaryAudio.inPointSec : cur.inPointSec,
                        linkedAudioOutPointSec: primaryAudio ? primaryAudio.outPointSec : cur.outPointSec,
                        linkedAudioCount: linkedAudios.length,
                        trackIndex: cur.trackIndex,
                        startSec: cur.startSec,
                        endSec: cur.endSec,
                        inPointSec: cur.inPointSec,
                        outPointSec: cur.outPointSec,
                        durationSec: cur.durationSec
                    });
                } else {
                    // Selected AUDIO item (standalone or dual-mono audio-only linked pair; not attached to a selected video)
                    for (j = 0; j < links.length; j++) {
                        if (links[j].trackType === "audio" && links[j].selected) {
                            visitedUids[links[j].uid] = true;
                        }
                    }

                    var nestedSeqA = null;
                    var nestedAHasVideo = false;
                    var nestedAHasAudio = true;
                    if (cur.isSequence) {
                        nestedSeqA = AdabEditsHost._findSequenceForProjectItem(proj, cur.clip.projectItem);
                        if (nestedSeqA) {
                            nestedAHasVideo = AdabEditsHost._sequenceHasClips(nestedSeqA.videoTracks);
                            nestedAHasAudio = AdabEditsHost._sequenceHasClips(nestedSeqA.audioTracks);
                        }
                    }

                    var aOffline = cur.isOffline;
                    var aUnsupported = !cur.isSequence && !cur.mediaPath;
                    var aReason = "";
                    if (aOffline) {
                        aReason = "Audio media file is offline or missing on disk.";
                    } else if (aUnsupported) {
                        aReason = "Synthesized audio clip (bars/tone or generator) has no source media file.";
                    } else if (cur.isSequence && !nestedAHasAudio && !nestedAHasVideo) {
                        aUnsupported = true;
                        aReason = "Nested sequence has no audio clips.";
                    }

                    grouped.push({
                        id: "tl_" + cur.uid,
                        name: cur.name,
                        fileName: cur.fileName,
                        mediaPath: cur.mediaPath,
                        nodeId: cur.nodeId,
                        treePath: cur.treePath,
                        isSequence: cur.isSequence,
                        sequenceName: nestedSeqA ? String(nestedSeqA.name || cur.name) : "",
                        isOffline: aOffline,
                        isUnsupported: aUnsupported,
                        errorReason: aReason,
                        classification: "audio_only",
                        destinationTab: "sfx",
                        hasVideo: false,
                        hasAudio: true,
                        linkedAudio: false,
                        linkedAudioName: "",
                        linkedAudioPath: "",
                        linkedAudioInPointSec: cur.inPointSec,
                        linkedAudioOutPointSec: cur.outPointSec,
                        linkedAudioCount: 0,
                        trackIndex: cur.trackIndex,
                        startSec: cur.startSec,
                        endSec: cur.endSec,
                        inPointSec: cur.inPointSec,
                        outPointSec: cur.outPointSec,
                        durationSec: cur.durationSec
                    });
                }
            }
        }

        // Re-sort final grouped entries strictly by timeline startSec asc, then video before audio
        grouped.sort(function (a, b) {
            if (Math.abs(a.startSec - b.startSec) > 0.0005) return a.startSec - b.startSec;
            if (a.destinationTab !== b.destinationTab) return a.destinationTab === "video" ? -1 : 1;
            return a.trackIndex - b.trackIndex;
        });

        return AdabEditsHost._toJson({
            ok: true,
            sequenceName: String(seq.name || "Sequence"),
            clips: grouped
        });
    } catch (e) {
        return AdabEditsHost._toJson({ ok: false, error: "Failed to inspect selected timeline clips: " + e.toString() });
    }
};

AdabEditsHost._findExportPreset = function (preferAudioOnly) {
    var roots = [];
    try {
        if (app.path) {
            roots.push(app.path + "/MediaIO/systempresets");
            var parentDir = new Folder(app.path).parent;
            if (parentDir) {
                roots.push(parentDir.fsName + "/MediaIO/systempresets");
                roots.push(parentDir.fsName + "/Adobe Media Encoder/MediaIO/systempresets");
            }
        }
    } catch (ignore) {}

    var allEprs = [];
    var scanFolder = function (folder, depth) {
        if (!folder || !folder.exists || depth > 4 || allEprs.length > 250) return;
        var items = folder.getFiles();
        if (!items) return;
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            if (it instanceof Folder) {
                scanFolder(it, depth + 1);
            } else if (it instanceof File && /\.epr$/i.test(it.name)) {
                allEprs.push(it);
            }
        }
    };
    for (var r = 0; r < roots.length; r++) {
        scanFolder(new Folder(roots[r]), 0);
        if (allEprs.length > 0) break;
    }
    if (!allEprs.length) return "";

    var i;
    if (preferAudioOnly) {
        for (i = 0; i < allEprs.length; i++) {
            if (/waveform|wav|48khz.*16-bit|pcm/i.test(allEprs[i].fsName)) {
                return allEprs[i].fsName;
            }
        }
    } else {
        for (i = 0; i < allEprs.length; i++) {
            if (/match\s*source.*high\s*bitrate/i.test(allEprs[i].name)) {
                return allEprs[i].fsName;
            }
        }
        for (i = 0; i < allEprs.length; i++) {
            if (/h\.?264|mp4/i.test(allEprs[i].fsName) && /high|medium|match/i.test(allEprs[i].name)) {
                return allEprs[i].fsName;
            }
        }
    }
    return allEprs[0].fsName;
};

AdabEditsHost.exportTimelineSequenceRange = function (nodeId, seqName, inSec, outSec, wantVideo, outFilePath) {
    try {
        var proj = app.project;
        if (!proj || !proj.sequences) {
            return AdabEditsHost._toJson({ ok: false, error: "Open a Premiere Pro project first." });
        }

        var targetSeq = null;
        var i;
        for (i = 0; i < proj.sequences.numSequences; i++) {
            var s = proj.sequences[i];
            if (!s) continue;
            try {
                if (nodeId && s.projectItem && String(s.projectItem.nodeId || "") === String(nodeId)) {
                    targetSeq = s;
                    break;
                }
            } catch (ignore1) {}
        }
        if (!targetSeq && seqName) {
            for (i = 0; i < proj.sequences.numSequences; i++) {
                var s2 = proj.sequences[i];
                if (s2 && String(s2.name || "") === String(seqName)) {
                    targetSeq = s2;
                    break;
                }
            }
        }
        if (!targetSeq) {
            return AdabEditsHost._toJson({ ok: false, error: "Could not locate nested sequence \"" + (seqName || nodeId) + "\" in project." });
        }

        var presetPath = AdabEditsHost._findExportPreset(!wantVideo);
        if (!presetPath) {
            return AdabEditsHost._toJson({ ok: false, error: "No Premiere Pro .epr export preset was found for rendering nested sequences." });
        }

        var outFile = new File(outFilePath);
        if (outFile.parent && !outFile.parent.exists) outFile.parent.create();

        var prevIn = null;
        var prevOut = null;
        try { prevIn = targetSeq.getInPoint(); } catch (ignoreIn) {}
        try { prevOut = targetSeq.getOutPoint(); } catch (ignoreOut) {}

        var ok = false;
        try {
            if (isFinite(Number(inSec)) && isFinite(Number(outSec)) && Number(outSec) > Number(inSec)) {
                targetSeq.setInPoint(Number(inSec));
                targetSeq.setOutPoint(Number(outSec));
                ok = targetSeq.exportAsMediaDirect(outFile.fsName, presetPath, 1);
            } else {
                ok = targetSeq.exportAsMediaDirect(outFile.fsName, presetPath, 0);
            }
        } finally {
            try {
                if (prevIn !== null && prevIn !== undefined) targetSeq.setInPoint(prevIn);
            } catch (ignoreR1) {}
            try {
                if (prevOut !== null && prevOut !== undefined) targetSeq.setOutPoint(prevOut);
            } catch (ignoreR2) {}
        }

        if (!ok || !outFile.exists || outFile.length <= 0) {
            return AdabEditsHost._toJson({ ok: false, error: "Premiere failed to export nested sequence range." });
        }

        return AdabEditsHost._toJson({
            ok: true,
            exportedPath: outFile.fsName,
            presetPath: presetPath
        });
    } catch (e) {
        return AdabEditsHost._toJson({ ok: false, error: "Nested sequence export failed: " + e.toString() });
    }
};
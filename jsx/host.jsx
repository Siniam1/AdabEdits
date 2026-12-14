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

AdabEditsHost._isArray = function (val) {
    if (!val || typeof val !== "object") return false;
    if (val instanceof Array) return true;
    try {
        if (Object.prototype.toString.call(val) === "[object Array]") return true;
    } catch (ignore) {}
    return false;
};

AdabEditsHost._toJson = function (val) {
    if (val === null || val === undefined) return "null";
    var t = typeof val;
    if (t === "number") return isFinite(val) ? String(val) : "null";
    if (t === "boolean") return val ? "true" : "false";
    if (t === "string") return AdabEditsHost._jsonEscape(val);
    if (AdabEditsHost._isArray(val)) {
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

AdabEditsHost._timeFromSec = function (sec) {
    var t = new Time();
    t.seconds = Math.max(0, Number(sec) || 0);
    return t;
};

AdabEditsHost._ticksEqual = function (a, b, toleranceTicks) {
    var tol = isFinite(Number(toleranceTicks)) ? Number(toleranceTicks) : 2540160; // ~10ms in Premiere ticks (254016000000/sec)
    return Math.abs(Number(a) - Number(b)) <= tol;
};

AdabEditsHost._isAdjustmentProjectItem = function (pItem, clipName) {
    if (!pItem && !clipName) return false;
    var pName = pItem ? String(pItem.name || "") : "";
    var cName = String(clipName || "");
    if (/adjustment\s*layer/i.test(pName) || /adjustment\s*layer/i.test(cName)) {
        return true;
    }
    if (pItem) {
        try {
            if (typeof pItem.getProjectMetadata === "function") {
                var meta = String(pItem.getProjectMetadata() || "");
                if (/adjustment\s*layer|AdjustmentLayer/i.test(meta)) return true;
            }
        } catch (ignoreMeta) {}
    }
    return false;
};

AdabEditsHost._findAdjustmentLayerItem = function (rootItem) {
    if (!rootItem || !rootItem.children) return null;
    for (var i = 0; i < rootItem.children.numItems; i++) {
        var child = rootItem.children[i];
        if (!child) continue;
        if (child.type === ProjectItemType.BIN) {
            var nested = AdabEditsHost._findAdjustmentLayerItem(child);
            if (nested) return nested;
        } else if (AdabEditsHost._isAdjustmentProjectItem(child, child.name)) {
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

// ==================== TRACK AVAILABILITY & AUTO CREATION ====================

AdabEditsHost._trackHasOverlap = function (track, startSec, endSec) {
    if (!track || !track.clips) return false;
    var s = Number(startSec) || 0;
    var e = Math.max(s + 0.002, Number(endSec) || s);
    var eps = 0.002;
    for (var c = 0; c < track.clips.numItems; c++) {
        var cl = track.clips[c];
        if (!cl) continue;
        var cs = Number(cl.start.seconds);
        var ce = Number(cl.end.seconds);
        if (cs < (e - eps) && ce > (s + eps)) {
            return true;
        }
    }
    return false;
};

AdabEditsHost._snapshotTrackLocks = function (tracks) {
    var states = [];
    if (!tracks) return states;
    for (var i = 0; i < tracks.numTracks; i++) {
        var locked = false;
        try {
            if (tracks[i] && typeof tracks[i].isLocked === "function") {
                locked = !!tracks[i].isLocked();
            }
        } catch (ignore) {}
        states.push(locked);
    }
    return states;
};

AdabEditsHost._setAllTracksLocked = function (tracks, lockVal) {
    if (!tracks) return;
    for (var i = 0; i < tracks.numTracks; i++) {
        try {
            if (tracks[i] && typeof tracks[i].setLocked === "function") {
                tracks[i].setLocked(lockVal ? 1 : 0);
            }
        } catch (ignore) {}
    }
};

AdabEditsHost._restoreTrackLocks = function (tracks, states) {
    if (!tracks || !states) return;
    for (var i = 0; i < tracks.numTracks && i < states.length; i++) {
        try {
            if (tracks[i] && typeof tracks[i].setLocked === "function") {
                tracks[i].setLocked(states[i] ? 1 : 0);
            }
        } catch (ignore) {}
    }
};

AdabEditsHost._ensureTrackCapacity = function (seq, addV, addA, warnings) {
    var vAdded = 0;
    var aAdded = 0;
    if (addV <= 0 && addA <= 0) return { vAdded: 0, aAdded: 0, ok: true };

    var beforeV = seq.videoTracks ? seq.videoTracks.numTracks : 0;
    var beforeA = seq.audioTracks ? seq.audioTracks.numTracks : 0;

    try {
        app.enableQE();
        var qeSeq = qe && qe.project ? qe.project.getActiveSequence() : null;
        if (qeSeq && typeof qeSeq.addTracks === "function") {
            // qeSeq.addTracks(numVideo, videoInsertPos, numAudio, audioTrackType, audioInsertPos)
            // audioTrackType: 0 = Mono, 1 = Standard Stereo
            qeSeq.addTracks(
                Math.max(0, addV),
                beforeV,
                Math.max(0, addA),
                1,
                beforeA
            );
        } else if (warnings) {
            warnings.push("Premiere QE track API unavailable; used highest existing tracks.");
        }
    } catch (e) {
        if (warnings) {
            warnings.push("Could not create additional tracks automatically: " + e.toString());
        }
    }

    var afterV = seq.videoTracks ? seq.videoTracks.numTracks : beforeV;
    var afterA = seq.audioTracks ? seq.audioTracks.numTracks : beforeA;
    vAdded = Math.max(0, afterV - beforeV);
    aAdded = Math.max(0, afterA - beforeA);
    return { vAdded: vAdded, aAdded: aAdded, ok: (vAdded >= addV && aAdded >= addA) };
};

AdabEditsHost._findConflictFreeBaseTracks = function (seq, windowsV, windowsA, neededV, neededA, warnings) {
    var curV = seq.videoTracks ? seq.videoTracks.numTracks : 0;
    var curA = seq.audioTracks ? seq.audioTracks.numTracks : 0;

    var baseV = 0;
    if (neededV > 0) {
        var foundV = -1;
        for (var bv = 0; bv <= curV - neededV; bv++) {
            var okV = true;
            for (var i = 0; i < windowsV.length; i++) {
                var w = windowsV[i];
                var tr = seq.videoTracks[bv + w.relTrack];
                if (!tr || AdabEditsHost._trackHasOverlap(tr, w.startSec, w.endSec)) {
                    okV = false;
                    break;
                }
            }
            if (okV) {
                foundV = bv;
                break;
            }
        }
        if (foundV >= 0) {
            baseV = foundV;
        } else {
            // Check how many contiguous tracks at the top are free for all needed clips
            var trailingFreeV = 0;
            for (var tv = curV - 1; tv >= 0 && trailingFreeV < neededV; tv--) {
                var relSlot = neededV - 1 - trailingFreeV;
                var slotBlocked = false;
                for (var vi = 0; vi < windowsV.length; vi++) {
                    if (windowsV[vi].relTrack === relSlot &&
                        AdabEditsHost._trackHasOverlap(seq.videoTracks[tv], windowsV[vi].startSec, windowsV[vi].endSec)) {
                        slotBlocked = true;
                        break;
                    }
                }
                if (slotBlocked) break;
                trailingFreeV++;
            }
            // Verify full trailing assignment cleanly; simplest safe fallback is top-free start
            var candidateBaseV = Math.max(0, curV - trailingFreeV);
            var validTrailingV = true;
            for (var vj = 0; vj < windowsV.length; vj++) {
                var tIdxV = candidateBaseV + windowsV[vj].relTrack;
                if (tIdxV < curV && AdabEditsHost._trackHasOverlap(seq.videoTracks[tIdxV], windowsV[vj].startSec, windowsV[vj].endSec)) {
                    validTrailingV = false;
                    break;
                }
            }
            baseV = validTrailingV ? candidateBaseV : curV;
        }
    }

    var baseA = 0;
    if (neededA > 0) {
        var foundA = -1;
        for (var ba = 0; ba <= curA - neededA; ba++) {
            var okA = true;
            for (var j = 0; j < windowsA.length; j++) {
                var wa = windowsA[j];
                var tra = seq.audioTracks[ba + wa.relTrack];
                if (!tra || AdabEditsHost._trackHasOverlap(tra, wa.startSec, wa.endSec)) {
                    okA = false;
                    break;
                }
            }
            if (okA) {
                foundA = ba;
                break;
            }
        }
        if (foundA >= 0) {
            baseA = foundA;
        } else {
            var trailingFreeA = 0;
            for (var ta = curA - 1; ta >= 0 && trailingFreeA < neededA; ta--) {
                var relSlotA = neededA - 1 - trailingFreeA;
                var slotBlockedA = false;
                for (var ai = 0; ai < windowsA.length; ai++) {
                    if (windowsA[ai].relTrack === relSlotA &&
                        AdabEditsHost._trackHasOverlap(seq.audioTracks[ta], windowsA[ai].startSec, windowsA[ai].endSec)) {
                        slotBlockedA = true;
                        break;
                    }
                }
                if (slotBlockedA) break;
                trailingFreeA++;
            }
            var candidateBaseA = Math.max(0, curA - trailingFreeA);
            var validTrailingA = true;
            for (var aj = 0; aj < windowsA.length; aj++) {
                var tIdxA = candidateBaseA + windowsA[aj].relTrack;
                if (tIdxA < curA && AdabEditsHost._trackHasOverlap(seq.audioTracks[tIdxA], windowsA[aj].startSec, windowsA[aj].endSec)) {
                    validTrailingA = false;
                    break;
                }
            }
            baseA = validTrailingA ? candidateBaseA : curA;
        }
    }

    var addV = neededV > 0 ? Math.max(0, (baseV + neededV) - curV) : 0;
    var addA = neededA > 0 ? Math.max(0, (baseA + neededA) - curA) : 0;
    var created = AdabEditsHost._ensureTrackCapacity(seq, addV, addA, warnings);

    return {
        baseV: baseV,
        baseA: baseA,
        createdVideoTracks: created.vAdded,
        createdAudioTracks: created.aAdded
    };
};

AdabEditsHost._placeOnTopFreeTrack = function (seq, item, posTicks, durationSec) {
    var tracks = seq.videoTracks;
    if (!tracks || tracks.numTracks < 1) {
        return { ok: false, message: "No video tracks available in the active sequence." };
    }
    var posTime = new Time();
    posTime.ticks = String(posTicks);
    var startSec = Number(posTime.seconds) || 0;
    var dur = (isFinite(Number(durationSec)) && Number(durationSec) > 0.01) ? Number(durationSec) : 5.0;
    var endSec = startSec + dur;

    // Prefer highest non-overlapping track above V1 (index >= 1), or V1 if V1 is empty at this range
    var targetIdx = -1;
    for (var t = tracks.numTracks - 1; t >= 1; t--) {
        if (!AdabEditsHost._trackHasOverlap(tracks[t], startSec, endSec)) {
            targetIdx = t;
            break;
        }
    }
    if (targetIdx < 0 && !AdabEditsHost._trackHasOverlap(tracks[0], startSec, endSec)) {
        targetIdx = 0;
    }

    var createdTrack = false;
    if (targetIdx < 0) {
        var warnings = [];
        var cap = AdabEditsHost._ensureTrackCapacity(seq, 1, 0, warnings);
        if (cap.vAdded > 0 && seq.videoTracks.numTracks > 0) {
            targetIdx = seq.videoTracks.numTracks - 1;
            createdTrack = true;
        } else {
            targetIdx = seq.videoTracks.numTracks - 1;
        }
    }

    var prevAudioLocks = AdabEditsHost._snapshotTrackLocks(seq.audioTracks);
    AdabEditsHost._setAllTracksLocked(seq.audioTracks, true);
    try {
        seq.videoTracks[targetIdx].overwriteClip(item, posTicks);
    } finally {
        AdabEditsHost._restoreTrackLocks(seq.audioTracks, prevAudioLocks);
    }

    var placedClip = AdabEditsHost._findPlacedTrackItem(seq.videoTracks[targetIdx], posTicks, item);
    return {
        ok: true,
        trackIndex: targetIdx,
        trackName: seq.videoTracks[targetIdx].name || ("V" + (targetIdx + 1)),
        createdTrack: createdTrack,
        placedClip: placedClip,
        startSec: startSec,
        message: "Inserted Adjustment Layer on " + (seq.videoTracks[targetIdx].name || ("V" + (targetIdx + 1))) +
            (createdTrack ? " (new track created)" : "") + " at playhead."
    };
};

// ==================== EFFECT CONTROLS CAPTURE & RESTORE ====================

AdabEditsHost._cloneParamValue = function (val) {
    if (val === null || val === undefined) return { supported: false, value: null };
    var t = typeof val;
    if (t === "number") {
        return isFinite(val) ? { supported: true, value: val } : { supported: false, value: null };
    }
    if (t === "boolean" || t === "string") {
        return { supported: true, value: val };
    }
    // ExtendScript array or array-like (e.g. [x, y] Position / Anchor Point)
    if (AdabEditsHost._isArray(val) || (t === "object" && typeof val.length === "number" && val.length > 0 && val.length <= 8)) {
        var out = [];
        for (var i = 0; i < val.length; i++) {
            var item = val[i];
            if (typeof item === "number" && isFinite(item)) {
                out.push(item);
            } else if (typeof item === "boolean" || typeof item === "string") {
                out.push(item);
            } else {
                return { supported: false, value: null };
            }
        }
        return { supported: true, value: out };
    }
    return { supported: false, value: null };
};

AdabEditsHost._valuesMatch = function (a, b) {
    if (a === b) return true;
    if (typeof a === "number" && typeof b === "number") {
        return Math.abs(a - b) < 1e-5;
    }
    if (AdabEditsHost._isArray(a) && AdabEditsHost._isArray(b) && a.length === b.length) {
        for (var i = 0; i < a.length; i++) {
            if (!AdabEditsHost._valuesMatch(a[i], b[i])) return false;
        }
        return true;
    }
    return false;
};

AdabEditsHost._isIntrinsicComponent = function (compMatchName, compDisplayName, trackType) {
    var m = String(compMatchName || "");
    var d = String(compDisplayName || "");
    if (trackType === "video") {
        return m === "AE.ADBE Motion" || m === "AE.ADBE Opacity" || m === "AE.ADBE Time Remapping" ||
            d === "Motion" || d === "Opacity" || d === "Time Remapping";
    }
    return m === "ADBE Volume" || m === "ADBE Channel Volume" || m === "ADBE Panner" ||
        d === "Volume" || d === "Channel Volume" || d === "Panner";
};

AdabEditsHost._captureClipComponents = function (trackItem, trackType) {
    var compsOut = [];
    var warnings = [];
    if (!trackItem || !trackItem.components) {
        return { components: compsOut, warnings: warnings };
    }

    var clipInSec = 0;
    try { clipInSec = Number(trackItem.inPoint.seconds) || 0; } catch (ignoreIn) {}

    for (var c = 0; c < trackItem.components.numItems; c++) {
        var comp = trackItem.components[c];
        if (!comp) continue;

        var cDisplay = "";
        var cMatch = "";
        try { cDisplay = String(comp.displayName || ""); } catch (eD) {}
        try { cMatch = String(comp.matchName || ""); } catch (eM) {}

        var propsOut = [];
        var unsupportedProps = 0;
        var props = comp.properties;
        if (props && props.numItems > 0) {
            for (var p = 0; p < props.numItems; p++) {
                var prop = props[p];
                if (!prop) continue;

                var pDisplay = "";
                var pMatch = "";
                try { pDisplay = String(prop.displayName || ""); } catch (ePD) {}
                try { pMatch = String(prop.matchName || ""); } catch (ePM) {}
                if (!pDisplay && !pMatch) continue;

                var isTV = false;
                try {
                    if (typeof prop.isTimeVarying === "function") isTV = !!prop.isTimeVarying();
                } catch (eTV) {}

                var keyframes = [];
                if (isTV && typeof prop.getKeys === "function") {
                    try {
                        var keys = prop.getKeys();
                        if (keys && keys.length > 0) {
                            for (var k = 0; k < keys.length; k++) {
                                var kt = keys[k];
                                if (!kt) continue;
                                var kv = null;
                                try { kv = prop.getValueAtKey(kt); } catch (eKV) {}
                                var clonedKv = AdabEditsHost._cloneParamValue(kv);
                                if (clonedKv.supported) {
                                    keyframes.push({
                                        relSec: (Number(kt.seconds) || 0) - clipInSec,
                                        value: clonedKv.value
                                    });
                                }
                            }
                        }
                    } catch (eKeys) {}
                }

                var rawVal = null;
                var gotVal = false;
                try {
                    if (typeof prop.getValue === "function") {
                        rawVal = prop.getValue();
                        gotVal = true;
                    }
                } catch (eVal) {}

                var cloned = gotVal ? AdabEditsHost._cloneParamValue(rawVal) : { supported: false, value: null };
                if (!cloned.supported && !keyframes.length) {
                    // Only flag if it's a time-varying custom curve/blob parameter
                    if (isTV) unsupportedProps++;
                    continue;
                }

                propsOut.push({
                    index: p,
                    displayName: pDisplay,
                    matchName: pMatch,
                    isTimeVarying: isTV,
                    value: cloned.supported ? cloned.value : null,
                    keyframes: keyframes
                });
            }
        }

        if (unsupportedProps > 0) {
            warnings.push((cDisplay || cMatch || "Effect") + ": " + unsupportedProps + " custom UI parameter(s) are not exposed by Premiere ExtendScript.");
        }

        compsOut.push({
            index: c,
            displayName: cDisplay,
            matchName: cMatch,
            intrinsic: AdabEditsHost._isIntrinsicComponent(cMatch, cDisplay, trackType),
            properties: propsOut
        });
    }

    return { components: compsOut, warnings: warnings };
};

AdabEditsHost._findQeTrackItem = function (qeTrack, startSec, clipName) {
    if (!qeTrack || typeof qeTrack.numItems !== "number") return null;
    var best = null;
    var bestDiff = 999999;
    for (var i = 0; i < qeTrack.numItems; i++) {
        var qi = null;
        try { qi = qeTrack.getItemAt(i); } catch (ignore) {}
        if (!qi) continue;
        try {
            if (String(qi.type || "") === "Empty") continue;
        } catch (ignoreType) {}
        var qStart = NaN;
        try {
            if (qi.start && qi.start.secs !== undefined) qStart = Number(qi.start.secs);
            else if (qi.start && qi.start.seconds !== undefined) qStart = Number(qi.start.seconds);
        } catch (ignoreStart) {}
        if (!isFinite(qStart)) continue;
        var diff = Math.abs(qStart - Number(startSec));
        if (diff < 0.05 && diff < bestDiff) {
            bestDiff = diff;
            best = qi;
        } else if (clipName && String(qi.name || "") === clipName && diff < 0.25 && !best) {
            best = qi;
        }
    }
    return best;
};

AdabEditsHost._findQeEffect = function (savedComp, trackType) {
    if (!qe || !qe.project) return null;
    var candidates = [];
    if (savedComp.displayName) candidates.push(savedComp.displayName);
    if (savedComp.matchName) {
        candidates.push(savedComp.matchName);
        var stripped = savedComp.matchName.replace(/^AE\.ADBE\s+|^ADBE\s+/i, "");
        if (stripped && stripped !== savedComp.displayName) candidates.push(stripped);
    }
    for (var i = 0; i < candidates.length; i++) {
        var name = candidates[i];
        try {
            var fx = (trackType === "video")
                ? qe.project.getVideoEffectByName(name)
                : qe.project.getAudioEffectByName(name);
            if (fx) return fx;
        } catch (ignore) {}
    }
    return null;
};

AdabEditsHost._findSavedComponentTargets = function (domTrackItem, savedComponents) {
    var matched = [];
    if (!domTrackItem || !domTrackItem.components) return matched;

    var usedDomIdx = {};
    for (var s = 0; s < savedComponents.length; s++) {
        var sc = savedComponents[s];
        var domComp = null;

        // Pass 1: exact matchName + occurrence order
        if (sc.matchName) {
            for (var c = 0; c < domTrackItem.components.numItems; c++) {
                if (usedDomIdx[c]) continue;
                var dc = domTrackItem.components[c];
                if (dc && String(dc.matchName || "") === sc.matchName) {
                    domComp = dc;
                    usedDomIdx[c] = true;
                    break;
                }
            }
        }
        // Pass 2: displayName
        if (!domComp && sc.displayName) {
            for (var c2 = 0; c2 < domTrackItem.components.numItems; c2++) {
                if (usedDomIdx[c2]) continue;
                var dc2 = domTrackItem.components[c2];
                if (dc2 && String(dc2.displayName || "") === sc.displayName) {
                    domComp = dc2;
                    usedDomIdx[c2] = true;
                    break;
                }
            }
        }
        matched.push({ saved: sc, dom: domComp });
    }
    return matched;
};

AdabEditsHost._findDomProperty = function (domComp, savedProp) {
    if (!domComp || !domComp.properties) return null;
    var props = domComp.properties;
    var i, p;
    if (savedProp.matchName) {
        for (i = 0; i < props.numItems; i++) {
            p = props[i];
            if (p && String(p.matchName || "") === savedProp.matchName) return p;
        }
    }
    if (savedProp.displayName) {
        for (i = 0; i < props.numItems; i++) {
            p = props[i];
            if (p && String(p.displayName || "") === savedProp.displayName) return p;
        }
    }
    if (isFinite(savedProp.index) && savedProp.index >= 0 && savedProp.index < props.numItems) {
        return props[savedProp.index];
    }
    return null;
};

AdabEditsHost._restoreClipComponents = function (seq, domTrackItem, trackType, trackIdx, startSec, savedComponents, warnings) {
    if (!domTrackItem || !savedComponents || !savedComponents.length) return 0;

    // Step 1: Ensure every non-intrinsic effect exists on the clip via QE DOM
    var nonIntrinsic = [];
    for (var i = 0; i < savedComponents.length; i++) {
        var sc = savedComponents[i];
        if (!sc.intrinsic) nonIntrinsic.push(sc);
    }

    if (nonIntrinsic.length > 0) {
        try {
            app.enableQE();
            var qeSeq = qe && qe.project ? qe.project.getActiveSequence() : null;
            var qeTrack = qeSeq
                ? (trackType === "video" ? qeSeq.getVideoTrackAt(trackIdx) : qeSeq.getAudioTrackAt(trackIdx))
                : null;
            var qeClip = AdabEditsHost._findQeTrackItem(qeTrack, startSec, String(domTrackItem.name || ""));

            // Count already-present effects on DOM clip so we don't double-add pre-existing ones
            var existingCounts = {};
            for (var dc = 0; dc < domTrackItem.components.numItems; dc++) {
                var dComp = domTrackItem.components[dc];
                if (!dComp) continue;
                var key = String(dComp.matchName || dComp.displayName || "");
                existingCounts[key] = (existingCounts[key] || 0) + 1;
            }

            var neededSeen = {};
            for (var ni = 0; ni < nonIntrinsic.length; ni++) {
                var fxComp = nonIntrinsic[ni];
                var fxKey = String(fxComp.matchName || fxComp.displayName || "");
                neededSeen[fxKey] = (neededSeen[fxKey] || 0) + 1;
                if ((existingCounts[fxKey] || 0) >= neededSeen[fxKey]) {
                    continue;
                }
                if (!qeClip) {
                    if (warnings) warnings.push("Could not add effect '" + (fxComp.displayName || fxKey) + "' (QE clip handle not found).");
                    continue;
                }
                var qeFx = AdabEditsHost._findQeEffect(fxComp, trackType);
                if (!qeFx) {
                    if (warnings) warnings.push("Effect not available in Premiere: '" + (fxComp.displayName || fxKey) + "'.");
                    continue;
                }
                var addedOk = false;
                try {
                    addedOk = (trackType === "video") ? qeClip.addVideoEffect(qeFx) : qeClip.addAudioEffect(qeFx);
                } catch (eAddFx) {
                    addedOk = false;
                }
                if (!addedOk && warnings) {
                    warnings.push("Failed to apply effect '" + (fxComp.displayName || fxKey) + "'.");
                }
            }
        } catch (eQe) {
            if (warnings) warnings.push("QE effect injection unavailable: " + eQe.toString());
        }
    }

    // Re-fetch DOM TrackItem cleanly after QE effect additions
    var tracks = trackType === "video" ? seq.videoTracks : seq.audioTracks;
    var refreshedItem = AdabEditsHost._findPlacedTrackItem(tracks[trackIdx], domTrackItem.start.ticks, domTrackItem.projectItem) || domTrackItem;

    var clipInSec = 0;
    try { clipInSec = Number(refreshedItem.inPoint.seconds) || 0; } catch (ignoreIn) {}

    var appliedEffectsCount = 0;
    var pairs = AdabEditsHost._findSavedComponentTargets(refreshedItem, savedComponents);

    for (var pi = 0; pi < pairs.length; pi++) {
        var pair = pairs[pi];
        if (!pair.dom || !pair.saved.properties || !pair.saved.properties.length) continue;
        if (!pair.saved.intrinsic) appliedEffectsCount++;

        // Put boolean toggles like "Uniform Scale" BEFORE dependent numeric dimensions
        var orderedProps = pair.saved.properties.slice().sort(function (a, b) {
            var aBool = typeof a.value === "boolean" ? 0 : 1;
            var bBool = typeof b.value === "boolean" ? 0 : 1;
            return aBool - bBool;
        });

        for (var k = 0; k < orderedProps.length; k++) {
            var sp = orderedProps[k];
            var dp = AdabEditsHost._findDomProperty(pair.dom, sp);
            if (!dp) continue;

            try {
                if (sp.isTimeVarying && sp.keyframes && sp.keyframes.length > 0) {
                    var kfOk = true;
                    try {
                        if (typeof dp.areKeyframesSupported === "function" && !dp.areKeyframesSupported()) {
                            kfOk = false;
                        }
                    } catch (ignoreKfs) {}

                    if (kfOk && typeof dp.setTimeVarying === "function" && typeof dp.addKey === "function") {
                        dp.setTimeVarying(true);
                        // Clear auto-created initial keys outside our set if getKeys/removeKey exist
                        try {
                            if (typeof dp.getKeys === "function" && typeof dp.removeKey === "function") {
                                var existingKeys = dp.getKeys();
                                if (existingKeys && existingKeys.length > 0) {
                                    for (var ek = existingKeys.length - 1; ek >= 0; ek--) {
                                        try { dp.removeKey(existingKeys[ek]); } catch (ignoreRk) {}
                                    }
                                }
                            }
                        } catch (ignoreClearKeys) {}

                        for (var kfIdx = 0; kfIdx < sp.keyframes.length; kfIdx++) {
                            var kf = sp.keyframes[kfIdx];
                            var kt = AdabEditsHost._timeFromSec(Math.max(0, clipInSec + (Number(kf.relSec) || 0)));
                            try {
                                dp.addKey(kt);
                                dp.setValueAtKey(kt, kf.value, true);
                            } catch (eSetKey) {}
                        }
                        continue;
                    }
                }

                if (sp.value !== null && sp.value !== undefined && typeof dp.setValue === "function") {
                    // Only write if different from current default to avoid touching read-only/button params needlessly
                    var curVal = null;
                    var hasCur = false;
                    try {
                        curVal = dp.getValue();
                        hasCur = true;
                    } catch (ignoreGet) {}

                    if (!hasCur || !AdabEditsHost._valuesMatch(curVal, sp.value)) {
                        try {
                            if (typeof dp.isTimeVarying === "function" && dp.isTimeVarying() && typeof dp.setTimeVarying === "function") {
                                dp.setTimeVarying(false);
                            }
                        } catch (ignoreResetTv) {}
                        dp.setValue(sp.value, true);
                    }
                }
            } catch (eProp) {
                // Time Remapping / action params are frequently read-only in Premiere ExtendScript
                if (sp.isTimeVarying && warnings) {
                    warnings.push("Could not restore animated parameter '" + (sp.displayName || sp.matchName) + "' on " + (pair.saved.displayName || "clip") + ".");
                }
            }
        }
    }
    return appliedEffectsCount;
};

// ==================== ADJUSTMENT LAYER API ====================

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
            return "Premiere Pro ExtendScript cannot synthesize a new Adjustment Layer from scratch. Create one once via File > New > Adjustment Layer in your project, or link a .prproj template containing an Adjustment Layer.";
        }

        var pos = seq.getPlayerPosition();
        var placement = AdabEditsHost._placeOnTopFreeTrack(seq, item, pos.ticks, 5.0);
        return placement.message;
    } catch (e) {
        return "Adjustment Layer insert failed: " + e.toString();
    }
};

AdabEditsHost.inspectSelectedAdjustmentLayers = function () {
    try {
        var proj = app.project;
        if (!proj || !proj.rootItem) {
            return AdabEditsHost._toJson({ ok: false, error: "Open a Premiere Pro project first." });
        }
        var seq = proj.activeSequence;
        if (!seq) {
            return AdabEditsHost._toJson({ ok: false, error: "Open an active sequence in the timeline first." });
        }
        var tracks = seq.videoTracks;
        if (!tracks || tracks.numTracks < 1) {
            return AdabEditsHost._toJson({ ok: false, error: "Active sequence has no video tracks." });
        }

        var results = [];
        for (var t = 0; t < tracks.numTracks; t++) {
            var tr = tracks[t];
            if (!tr || !tr.clips) continue;
            for (var c = 0; c < tr.clips.numItems; c++) {
                var cl = tr.clips[c];
                if (!cl) continue;
                var sel = false;
                try { sel = !!cl.isSelected(); } catch (ignoreSel) {}
                if (!sel) continue;

                var pItem = null;
                try { pItem = cl.projectItem; } catch (ignorePi) {}
                var mediaPath = "";
                if (pItem && typeof pItem.getMediaPath === "function") {
                    try { mediaPath = String(pItem.getMediaPath() || ""); } catch (ignoreMp) {}
                }
                var isSeq = false;
                try {
                    if (pItem && typeof pItem.isSequence === "function") isSeq = !!pItem.isSequence();
                } catch (ignoreSeq) {}
                if (mediaPath || isSeq) continue;

                var isAdj = AdabEditsHost._isAdjustmentProjectItem(pItem, cl.name);
                if (!isAdj) continue;

                var durSec = Number(cl.duration.seconds);
                if (!isFinite(durSec) || durSec <= 0) {
                    durSec = Math.max(0.1, Number(cl.end.seconds) - Number(cl.start.seconds));
                }
                var captured = AdabEditsHost._captureClipComponents(cl, "video");
                var effectNames = [];
                var keyframeCount = 0;
                for (var ci = 0; ci < captured.components.length; ci++) {
                    var comp = captured.components[ci];
                    if (!comp.intrinsic && comp.displayName) {
                        effectNames.push(comp.displayName);
                    }
                    if (comp.properties) {
                        for (var pi = 0; pi < comp.properties.length; pi++) {
                            if (comp.properties[pi].keyframes && comp.properties[pi].keyframes.length) {
                                keyframeCount += comp.properties[pi].keyframes.length;
                            }
                        }
                    }
                }

                results.push({
                    clipName: String(cl.name || (pItem ? pItem.name : "Adjustment Layer")),
                    projectItemName: pItem ? String(pItem.name || "Adjustment Layer") : "Adjustment Layer",
                    trackIndex: t,
                    startSec: Number(cl.start.seconds) || 0,
                    durationSec: durSec,
                    components: captured.components,
                    effectNames: effectNames,
                    keyframeCount: keyframeCount,
                    warnings: captured.warnings
                });
            }
        }

        if (!results.length) {
            return AdabEditsHost._toJson({
                ok: false,
                error: "No selected Adjustment Layer found on the active timeline. Select an Adjustment Layer clip in Premiere first."
            });
        }

        return AdabEditsHost._toJson({
            ok: true,
            sequenceName: String(seq.name || "Sequence"),
            layers: results
        });
    } catch (e) {
        return AdabEditsHost._toJson({ ok: false, error: "Failed to read selected Adjustment Layer: " + e.toString() });
    }
};

AdabEditsHost.insertSavedAdjustmentLayer = function (adjJsonStr, templatePath, targetTicksOrNull) {
    try {
        var proj = app.project;
        if (!proj || !proj.rootItem) {
            return AdabEditsHost._toJson({ ok: false, error: "Open a Premiere Pro project first." });
        }
        var seq = proj.activeSequence;
        if (!seq) {
            return AdabEditsHost._toJson({ ok: false, error: "Open an active sequence in the timeline first." });
        }

        var adj = adjJsonStr ? AdabEditsHost._parseJson(adjJsonStr) : {};
        var durSec = (adj && isFinite(Number(adj.durationSec)) && Number(adj.durationSec) > 0.04)
            ? Number(adj.durationSec)
            : 5.0;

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
            return AdabEditsHost._toJson({
                ok: false,
                error: "No Adjustment Layer item found in this project. Create one once via File > New > Adjustment Layer or link a .prproj template so AdabEdits can insert it here."
            });
        }

        var posTicks;
        if (targetTicksOrNull !== null && targetTicksOrNull !== undefined && String(targetTicksOrNull) !== "") {
            posTicks = String(targetTicksOrNull);
        } else {
            posTicks = seq.getPlayerPosition().ticks;
        }

        // Preserve existing source in/out on project item while setting requested duration
        var prevIn = null;
        var prevOut = null;
        try { prevIn = item.getInPoint ? item.getInPoint(4) : null; } catch (ignoreIn) {}
        try { prevOut = item.getOutPoint ? item.getOutPoint(4) : null; } catch (ignoreOut) {}
        try {
            var tZero = AdabEditsHost._timeFromSec(0);
            var tDur = AdabEditsHost._timeFromSec(durSec);
            if (item.setInPoint) item.setInPoint(tZero.ticks, 4);
            if (item.setOutPoint) item.setOutPoint(tDur.ticks, 4);
        } catch (ignoreSetInOut) {}

        var placement = AdabEditsHost._placeOnTopFreeTrack(seq, item, posTicks, durSec);

        try {
            if (prevIn && prevIn.ticks && Number(prevIn.ticks) >= 0) item.setInPoint(prevIn.ticks, 4);
            else if (item.clearInPoint) item.clearInPoint();
        } catch (ignoreR1) {}
        try {
            if (prevOut && prevOut.ticks && Number(prevOut.ticks) >= 0) item.setOutPoint(prevOut.ticks, 4);
            else if (item.clearOutPoint) item.clearOutPoint();
        } catch (ignoreR2) {}

        if (!placement.ok) {
            return AdabEditsHost._toJson({ ok: false, error: placement.message });
        }

        var warnings = [];
        var appliedCount = 0;
        if (placement.placedClip) {
            try {
                var endTarget = AdabEditsHost._timeFromSec(placement.startSec + durSec);
                placement.placedClip.end = endTarget;
            } catch (ignoreEnd) {}
            try {
                if (adj && adj.name) placement.placedClip.name = String(adj.name);
            } catch (ignoreName) {}

            if (adj && adj.components && adj.components.length) {
                appliedCount = AdabEditsHost._restoreClipComponents(
                    seq,
                    placement.placedClip,
                    "video",
                    placement.trackIndex,
                    placement.startSec,
                    adj.components,
                    warnings
                );
            }
        }

        var msg = 'Inserted "' + (adj && adj.name ? adj.name : "Adjustment Layer") + '" (' + durSec.toFixed(2) + 's) on ' +
            placement.trackName + (placement.createdTrack ? " (new track created)" : "") +
            (appliedCount > 0 ? (" with " + appliedCount + " effect(s)") : "") + ".";
        if (warnings.length > 0) {
            msg += " Note: " + warnings[0];
        }

        return AdabEditsHost._toJson({
            ok: true,
            trackName: placement.trackName,
            createdTrack: placement.createdTrack,
            appliedEffects: appliedCount,
            warnings: warnings,
            message: msg
        });
    } catch (e) {
        return AdabEditsHost._toJson({ ok: false, error: "Adjustment Layer insertion failed: " + e.toString() });
    }
};

AdabEditsHost.unpackDroppedAdjustment = function (adjJsonStr, templatePath, anchorFileName) {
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

        return AdabEditsHost.insertSavedAdjustmentLayer(adjJsonStr, templatePath, foundTicks);
    } catch (e) {
        return AdabEditsHost._toJson({ ok: false, error: "Adjustment drop failed: " + e.toString() });
    }
};

// ==================== SEQUENCE CAPTURE & NON-DESTRUCTIVE UNPACK ====================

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
            try { sel = !!cl.isSelected(); } catch (ignore) {}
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

            var clipNodeId = "";
            try { if (cl.nodeId) clipNodeId = String(cl.nodeId); } catch (ignoreCn) {}
            var fxData = AdabEditsHost._captureClipComponents(cl, trackType);
            var isAdj = trackType === "video" && !mediaPath && AdabEditsHost._isAdjustmentProjectItem(pItem, cl.name);

            out.push({
                clip: cl,
                clipNodeId: clipNodeId,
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
                durationSec: durSec,
                isAdjustmentLayer: isAdj,
                components: fxData.components,
                componentWarnings: fxData.warnings
            });
        }
    }
    return out;
};

AdabEditsHost._areTrackClipsLinked = function (aClipObj, bClipObj) {
    if (!aClipObj || !bClipObj || !aClipObj.clip) return false;
    try {
        if (typeof aClipObj.clip.getLinkedItems === "function") {
            var li = aClipObj.clip.getLinkedItems();
            if (li && li.numItems > 0) {
                for (var i = 0; i < li.numItems; i++) {
                    var item = li[i];
                    if (!item) continue;
                    if (item == bClipObj.clip) return true;
                    try {
                        if (bClipObj.clipNodeId && item.nodeId && String(item.nodeId) === bClipObj.clipNodeId) {
                            return true;
                        }
                    } catch (ignoreN) {}
                    try {
                        if (Math.abs(Number(item.start.seconds) - bClipObj.startSec) < 0.004 &&
                            Math.abs(Number(item.end.seconds) - bClipObj.endSec) < 0.004) {
                            return true;
                        }
                    } catch (ignoreT) {}
                }
            }
        }
    } catch (ignore) {}
    return false;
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

        all.sort(function (a, b) {
            if (Math.abs(a.offsetSec - b.offsetSec) > 0.0005) {
                return a.offsetSec - b.offsetSec;
            }
            if (a.trackType !== b.trackType) {
                return a.trackType === "video" ? -1 : 1;
            }
            return a.trackIndex - b.trackIndex;
        });

        var entries = [];
        var used = {};
        var allWarnings = [];
        for (var k = 0; k < all.length; k++) {
            if (used[k]) continue;
            var cur = all[k];
            if (cur.componentWarnings && cur.componentWarnings.length) {
                for (var wi = 0; wi < cur.componentWarnings.length; wi++) {
                    allWarnings.push(cur.componentWarnings[wi]);
                }
            }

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
                isAdjustmentLayer: !!cur.isAdjustmentLayer,
                videoTrackIndex: cur.trackType === "video" ? cur.trackIndex : null,
                audioTrackIndex: cur.trackType === "audio" ? cur.trackIndex : null,
                relVideoTrack: cur.trackType === "video" ? cur.relTrackIndex : null,
                relAudioTrack: cur.trackType === "audio" ? cur.relTrackIndex : null,
                audioMediaPath: cur.trackType === "audio" ? cur.mediaPath : "",
                audioNodeId: cur.trackType === "audio" ? cur.nodeId : "",
                audioInPointSec: cur.trackType === "audio" ? cur.inPointSec : null,
                audioOutPointSec: cur.trackType === "audio" ? cur.outPointSec : null,
                audioDurationSec: cur.trackType === "audio" ? cur.durationSec : null,
                videoComponents: cur.trackType === "video" ? cur.components : [],
                audioComponents: cur.trackType === "audio" ? cur.components : []
            };
            used[k] = true;

            // Pair primary linked audio with video clip while preserving differing audio source/trim/effects
            if (cur.trackType === "video") {
                for (var m = k + 1; m < all.length; m++) {
                    if (used[m]) continue;
                    var cand = all[m];
                    if (cand.trackType !== "audio") continue;

                    var linkedByPremiere = AdabEditsHost._areTrackClipsLinked(cur, cand);
                    var sameSourceAndStart = ((cur.nodeId && cand.nodeId === cur.nodeId) ||
                        (cur.mediaPath && AdabEditsHost._normPath(cand.mediaPath) === AdabEditsHost._normPath(cur.mediaPath))) &&
                        Math.abs(cand.offsetSec - cur.offsetSec) < 0.005 &&
                        Math.abs(cand.inPointSec - cur.inPointSec) < 0.005;

                    if (linkedByPremiere || sameSourceAndStart) {
                        entry.hasAudio = true;
                        entry.audioTrackIndex = cand.trackIndex;
                        entry.relAudioTrack = cand.relTrackIndex;
                        entry.audioMediaPath = cand.mediaPath;
                        entry.audioNodeId = cand.nodeId;
                        entry.audioInPointSec = cand.inPointSec;
                        entry.audioOutPointSec = cand.outPointSec;
                        entry.audioDurationSec = cand.durationSec;
                        entry.audioOffsetSec = cand.offsetSec;
                        entry.audioComponents = cand.components;
                        if (cand.componentWarnings && cand.componentWarnings.length) {
                            for (var aw = 0; aw < cand.componentWarnings.length; aw++) {
                                allWarnings.push(cand.componentWarnings[aw]);
                            }
                        }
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
            warnings: allWarnings,
            clips: entries
        });
    } catch (e) {
        return AdabEditsHost._toJson({ ok: false, error: "Failed to read selected clips: " + e.toString() });
    }
};

AdabEditsHost._removeClipAt = function (tracks, trackIdx, startTicks, mediaPath) {
    if (!tracks || trackIdx < 0 || trackIdx >= tracks.numTracks) return;
    var tr = tracks[trackIdx];
    if (!tr || !tr.clips) return;
    var normTarget = mediaPath ? String(mediaPath).replace(/\\/g, "/").toLowerCase() : "";
    for (var i = tr.clips.numItems - 1; i >= 0; i--) {
        var cl = tr.clips[i];
        if (!cl) continue;
        if (AdabEditsHost._ticksEqual(cl.start.ticks, startTicks)) {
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

AdabEditsHost._findPlacedTrackItem = function (track, startTicks, projectItem) {
    if (!track || !track.clips) return null;
    var targetNode = projectItem ? String(projectItem.nodeId || "") : "";
    for (var i = track.clips.numItems - 1; i >= 0; i--) {
        var cl = track.clips[i];
        if (!cl) continue;
        if (AdabEditsHost._ticksEqual(cl.start.ticks, startTicks)) {
            if (targetNode && cl.projectItem && String(cl.projectItem.nodeId || "") !== targetNode) {
                continue;
            }
            return cl;
        }
    }
    return null;
};

AdabEditsHost._linkTrackItemsSafely = function (seq, vClip, aClip) {
    if (!seq || !vClip || !aClip || typeof seq.linkSelection !== "function") return;
    try {
        // Clear existing selection cleanly so only the newly placed pair gets linked
        var clearTracks = function (tracks) {
            if (!tracks) return;
            for (var t = 0; t < tracks.numTracks; t++) {
                var tr = tracks[t];
                if (!tr || !tr.clips) continue;
                for (var c = 0; c < tr.clips.numItems; c++) {
                    try { tr.clips[c].setSelected(false, true); } catch (ignore) {}
                }
            }
        };
        clearTracks(seq.videoTracks);
        clearTracks(seq.audioTracks);
        vClip.setSelected(true, true);
        aClip.setSelected(true, true);
        seq.linkSelection();
        clearTracks(seq.videoTracks);
        clearTracks(seq.audioTracks);
    } catch (ignoreLink) {}
};

AdabEditsHost._resolveClipProjectItem = function (proj, seqBinRef, nodeId, mediaPath, treePath, isAdj) {
    if (isAdj) {
        return AdabEditsHost._findAdjustmentLayerItem(proj.rootItem);
    }
    var item = AdabEditsHost._findProjectItem(proj.rootItem, nodeId, mediaPath, treePath);
    if (!item && mediaPath) {
        var f = new File(mediaPath);
        if (f.exists) {
            if (!seqBinRef.bin) seqBinRef.bin = AdabEditsHost._findOrCreateBin(proj.rootItem, "AdabEdits Sequences");
            var ok = proj.importFiles([f.fsName], true, seqBinRef.bin, false);
            if (ok) {
                item = AdabEditsHost._findProjectItem(seqBinRef.bin, "", mediaPath, "") ||
                       AdabEditsHost._findProjectItem(proj.rootItem, "", mediaPath, "");
            }
        }
    }
    return item;
};

AdabEditsHost._overwriteWithTempTrim = function (track, item, placeTicks, inSec, outSec, lockOtherTracks) {
    var prevIn = null;
    var prevOut = null;
    try { prevIn = item.getInPoint ? item.getInPoint(4) : null; } catch (ignoreIn) {}
    try { prevOut = item.getOutPoint ? item.getOutPoint(4) : null; } catch (ignoreOut) {}

    var hasTrim = isFinite(Number(inSec)) && isFinite(Number(outSec)) && Number(outSec) > Number(inSec);
    if (hasTrim) {
        var tIn = AdabEditsHost._timeFromSec(inSec);
        var tOut = AdabEditsHost._timeFromSec(outSec);
        try { item.setInPoint(tIn.ticks, 4); } catch (e1) {}
        try { item.setOutPoint(tOut.ticks, 4); } catch (e2) {}
    }

    var savedLocks = lockOtherTracks ? AdabEditsHost._snapshotTrackLocks(lockOtherTracks) : null;
    if (lockOtherTracks) AdabEditsHost._setAllTracksLocked(lockOtherTracks, true);
    try {
        track.overwriteClip(item, placeTicks);
    } finally {
        if (lockOtherTracks) AdabEditsHost._restoreTrackLocks(lockOtherTracks, savedLocks);
        try {
            if (prevIn && prevIn.ticks && Number(prevIn.ticks) >= 0) item.setInPoint(prevIn.ticks, 4);
            else if (item.clearInPoint) item.clearInPoint();
        } catch (ignoreR1) {}
        try {
            if (prevOut && prevOut.ticks && Number(prevOut.ticks) >= 0) item.setOutPoint(prevOut.ticks, 4);
            else if (item.clearOutPoint) item.clearOutPoint();
        } catch (ignoreR2) {}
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

        // Compute required video & audio track counts + conflict-free placement windows
        var windowsV = [];
        var windowsA = [];
        var maxRelV = -1;
        var maxRelA = -1;
        var i;
        for (i = 0; i < data.clips.length; i++) {
            var c = data.clips[i];
            if (!c) continue;
            var startSec = anchorSec + (Number(c.offsetSec) || 0);
            var durSec = Math.max(0.02, Number(c.durationSec) || 0.2);
            if (c.hasVideo) {
                var rv = Math.max(0, Number(c.relVideoTrack) || 0);
                if (rv > maxRelV) maxRelV = rv;
                windowsV.push({ relTrack: rv, startSec: startSec, endSec: startSec + durSec });
            }
            if (c.hasAudio) {
                var aStart = anchorSec + (isFinite(Number(c.audioOffsetSec)) ? Number(c.audioOffsetSec) : (Number(c.offsetSec) || 0));
                var aDur = Math.max(0.02, Number(c.audioDurationSec) || durSec);
                var ra = Math.max(0, Number(c.relAudioTrack) || 0);
                if (ra > maxRelA) maxRelA = ra;
                windowsA.push({ relTrack: ra, startSec: aStart, endSec: aStart + aDur });
            }
        }

        var neededV = maxRelV + 1;
        var neededA = maxRelA + 1;
        var warnings = [];
        var alloc = AdabEditsHost._findConflictFreeBaseTracks(seq, windowsV, windowsA, neededV, neededA, warnings);

        var placed = 0;
        var skipped = 0;
        var restoredEffectsCount = 0;
        var seqBinRef = { bin: null };

        for (i = 0; i < data.clips.length; i++) {
            var clip = data.clips[i];
            if (!clip) continue;

            var startSec = anchorSec + (Number(clip.offsetSec) || 0);
            var placeTime = AdabEditsHost._timeFromSec(startSec);

            var vItem = AdabEditsHost._resolveClipProjectItem(
                proj, seqBinRef, clip.nodeId, clip.mediaPath, clip.treePath, !!clip.isAdjustmentLayer
            );

            var vTargetIdx = (clip.hasVideo && seq.videoTracks && seq.videoTracks.numTracks > 0)
                ? Math.min(seq.videoTracks.numTracks - 1, alloc.baseV + Math.max(0, Number(clip.relVideoTrack) || 0))
                : -1;
            var aTargetIdx = (clip.hasAudio && seq.audioTracks && seq.audioTracks.numTracks > 0)
                ? Math.min(seq.audioTracks.numTracks - 1, alloc.baseA + Math.max(0, Number(clip.relAudioTrack) || 0))
                : -1;

            var placedVideoClip = null;
            var placedAudioClip = null;

            if (clip.hasVideo && vTargetIdx >= 0) {
                if (!vItem) {
                    skipped++;
                    continue;
                }

                var audioUsesSameMediaAndTrack = clip.hasAudio &&
                    aTargetIdx === vTargetIdx &&
                    (!clip.audioMediaPath || AdabEditsHost._normPath(clip.audioMediaPath) === AdabEditsHost._normPath(clip.mediaPath)) &&
                    (clip.audioInPointSec === null || clip.audioInPointSec === undefined || Math.abs(Number(clip.audioInPointSec) - Number(clip.inPointSec)) < 0.004) &&
                    (clip.audioOffsetSec === undefined || Math.abs(Number(clip.audioOffsetSec) - Number(clip.offsetSec)) < 0.004);

                if (audioUsesSameMediaAndTrack) {
                    // Place V and A together atomically without touching any other tracks
                    AdabEditsHost._overwriteWithTempTrim(
                        seq.videoTracks[vTargetIdx],
                        vItem,
                        placeTime.ticks,
                        clip.inPointSec,
                        clip.outPointSec,
                        null
                    );
                    placedVideoClip = AdabEditsHost._findPlacedTrackItem(seq.videoTracks[vTargetIdx], placeTime.ticks, vItem);
                    placedAudioClip = AdabEditsHost._findPlacedTrackItem(seq.audioTracks[aTargetIdx], placeTime.ticks, vItem);
                } else {
                    // Lock audio tracks while placing video so Premiere never overwrites unrelated audio clips
                    AdabEditsHost._overwriteWithTempTrim(
                        seq.videoTracks[vTargetIdx],
                        vItem,
                        placeTime.ticks,
                        clip.inPointSec,
                        clip.outPointSec,
                        seq.audioTracks
                    );
                    placedVideoClip = AdabEditsHost._findPlacedTrackItem(seq.videoTracks[vTargetIdx], placeTime.ticks, vItem);

                    if (clip.hasAudio && aTargetIdx >= 0) {
                        var aItem = (clip.audioMediaPath && AdabEditsHost._normPath(clip.audioMediaPath) !== AdabEditsHost._normPath(clip.mediaPath))
                            ? AdabEditsHost._resolveClipProjectItem(proj, seqBinRef, clip.audioNodeId, clip.audioMediaPath, "", false)
                            : vItem;
                        if (aItem) {
                            var aStartSec = anchorSec + (isFinite(Number(clip.audioOffsetSec)) ? Number(clip.audioOffsetSec) : (Number(clip.offsetSec) || 0));
                            var aPlaceTime = AdabEditsHost._timeFromSec(aStartSec);
                            var aIn = (clip.audioInPointSec !== null && clip.audioInPointSec !== undefined) ? clip.audioInPointSec : clip.inPointSec;
                            var aOut = (clip.audioOutPointSec !== null && clip.audioOutPointSec !== undefined) ? clip.audioOutPointSec : clip.outPointSec;

                            AdabEditsHost._overwriteWithTempTrim(
                                seq.audioTracks[aTargetIdx],
                                aItem,
                                aPlaceTime.ticks,
                                aIn,
                                aOut,
                                seq.videoTracks
                            );
                            placedAudioClip = AdabEditsHost._findPlacedTrackItem(seq.audioTracks[aTargetIdx], aPlaceTime.ticks, aItem);

                            if (placedVideoClip && placedAudioClip) {
                                AdabEditsHost._linkTrackItemsSafely(seq, placedVideoClip, placedAudioClip);
                            }
                        }
                    }
                }

                // Adjust duration explicitly for adjustment layers or synthetic items if needed
                if (clip.isAdjustmentLayer && placedVideoClip && isFinite(Number(clip.durationSec)) && Number(clip.durationSec) > 0.04) {
                    try {
                        placedVideoClip.end = AdabEditsHost._timeFromSec(startSec + Number(clip.durationSec));
                    } catch (ignoreAdjEnd) {}
                }

                // Restore Effect Controls on video and linked audio clips
                if (placedVideoClip && clip.videoComponents && clip.videoComponents.length) {
                    restoredEffectsCount += AdabEditsHost._restoreClipComponents(
                        seq, placedVideoClip, "video", vTargetIdx, startSec, clip.videoComponents, warnings
                    );
                }
                if (placedAudioClip && clip.audioComponents && clip.audioComponents.length) {
                    var effAStart = anchorSec + (isFinite(Number(clip.audioOffsetSec)) ? Number(clip.audioOffsetSec) : (Number(clip.offsetSec) || 0));
                    restoredEffectsCount += AdabEditsHost._restoreClipComponents(
                        seq, placedAudioClip, "audio", aTargetIdx, effAStart, clip.audioComponents, warnings
                    );
                }
                placed++;
            } else if (clip.hasAudio && aTargetIdx >= 0) {
                var audioOnlyItem = vItem || AdabEditsHost._resolveClipProjectItem(
                    proj, seqBinRef, clip.audioNodeId, clip.audioMediaPath, "", false
                );
                if (!audioOnlyItem) {
                    skipped++;
                    continue;
                }
                var aoIn = (clip.audioInPointSec !== null && clip.audioInPointSec !== undefined) ? clip.audioInPointSec : clip.inPointSec;
                var aoOut = (clip.audioOutPointSec !== null && clip.audioOutPointSec !== undefined) ? clip.audioOutPointSec : clip.outPointSec;
                AdabEditsHost._overwriteWithTempTrim(
                    seq.audioTracks[aTargetIdx],
                    audioOnlyItem,
                    placeTime.ticks,
                    aoIn,
                    aoOut,
                    seq.videoTracks
                );
                placedAudioClip = AdabEditsHost._findPlacedTrackItem(seq.audioTracks[aTargetIdx], placeTime.ticks, audioOnlyItem);
                if (placedAudioClip && clip.audioComponents && clip.audioComponents.length) {
                    restoredEffectsCount += AdabEditsHost._restoreClipComponents(
                        seq, placedAudioClip, "audio", aTargetIdx, startSec, clip.audioComponents, warnings
                    );
                }
                placed++;
            } else {
                skipped++;
            }
        }

        var trackNotes = [];
        if (alloc.createdVideoTracks > 0) trackNotes.push("+" + alloc.createdVideoTracks + "V track");
        if (alloc.createdAudioTracks > 0) trackNotes.push("+" + alloc.createdAudioTracks + "A track");
        var msg = placed > 0
            ? ("Unpacked " + placed + " clip" + (placed === 1 ? "" : "s") +
                (trackNotes.length ? (" (" + trackNotes.join(", ") + " created)") : "") +
                (restoredEffectsCount > 0 ? (" · " + restoredEffectsCount + " effect(s) restored") : "") +
                (skipped ? (" · " + skipped + " missing") : "") + ".")
            : "Could not locate source media files for this sequence.";

        return AdabEditsHost._toJson({
            ok: placed > 0,
            placed: placed,
            skipped: skipped,
            createdVideoTracks: alloc.createdVideoTracks,
            createdAudioTracks: alloc.createdAudioTracks,
            restoredEffects: restoredEffectsCount,
            warnings: warnings,
            message: msg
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

// ==================== PROCESSED MEDIA IMPORT & TIMELINE INSERT ====================

AdabEditsHost._isAudioExt = function (filePath) {
    return /\.(wav|mp3|aac|m4a|aif|aiff|flac|ogg|opus|wma)$/i.test(String(filePath || ""));
};

AdabEditsHost._isTrackLocked = function (track) {
    try {
        if (track && typeof track.isLocked === "function") return !!track.isLocked();
    } catch (ignore) {}
    return false;
};

AdabEditsHost._getProjectItemDurationSec = function (item) {
    var dur = 5.0;
    try {
        if (item && typeof item.getOutPoint === "function" && typeof item.getInPoint === "function") {
            var pOut = item.getOutPoint(4);
            var pIn = item.getInPoint(4);
            var d = Number(pOut.seconds) - Number(pIn.seconds);
            if (isFinite(d) && d > 0.02) return d;
        }
    } catch (ignore) {}
    return dur;
};

AdabEditsHost.importMediaFile = function (filePath, binName) {
    try {
        var proj = app.project;
        if (!proj || !proj.rootItem) {
            return AdabEditsHost._toJson({ ok: false, error: "Open a Premiere Pro project first." });
        }
        if (!filePath) {
            return AdabEditsHost._toJson({ ok: false, error: "No file path provided." });
        }
        var f = new File(filePath);
        if (!f.exists) {
            return AdabEditsHost._toJson({ ok: false, error: "File not found on disk: " + filePath });
        }

        var existing = AdabEditsHost._findProjectItem(proj.rootItem, "", f.fsName, "");
        if (existing) {
            return AdabEditsHost._toJson({
                ok: true,
                alreadyImported: true,
                itemName: String(existing.name || AdabEditsHost._basename(f.fsName)),
                message: '"' + AdabEditsHost._basename(f.fsName) + '" is already in your Premiere Pro project.'
            });
        }

        var targetBinName = String(binName || "AdabEdits Output");
        var bin = AdabEditsHost._findOrCreateBin(proj.rootItem, targetBinName);
        var ok = proj.importFiles([f.fsName], true, bin, false);
        var imported = AdabEditsHost._findProjectItem(bin, "", f.fsName, "") ||
            AdabEditsHost._findProjectItem(proj.rootItem, "", f.fsName, "");
        if (!ok && !imported) {
            return AdabEditsHost._toJson({
                ok: false,
                error: "Premiere Pro could not import \"" + AdabEditsHost._basename(f.fsName) + "\"."
            });
        }

        return AdabEditsHost._toJson({
            ok: true,
            alreadyImported: false,
            itemName: String((imported && imported.name) || AdabEditsHost._basename(f.fsName)),
            binName: targetBinName,
            message: 'Imported "' + AdabEditsHost._basename(f.fsName) + '" to bin "' + targetBinName + '".'
        });
    } catch (e) {
        return AdabEditsHost._toJson({ ok: false, error: "Import failed: " + e.toString() });
    }
};

AdabEditsHost.insertMediaFile = function (filePath, mediaTypeHint, binName) {
    try {
        var proj = app.project;
        if (!proj || !proj.rootItem) {
            return AdabEditsHost._toJson({ ok: false, error: "Open a Premiere Pro project first." });
        }
        var seq = proj.activeSequence;
        if (!seq) {
            return AdabEditsHost._toJson({ ok: false, error: "Open an active sequence in the timeline first." });
        }
        if (!filePath) {
            return AdabEditsHost._toJson({ ok: false, error: "No file path provided." });
        }
        var f = new File(filePath);
        if (!f.exists) {
            return AdabEditsHost._toJson({ ok: false, error: "File not found on disk: " + filePath });
        }

        var item = AdabEditsHost._findProjectItem(proj.rootItem, "", f.fsName, "");
        if (!item) {
            var targetBinName = String(binName || "AdabEdits Output");
            var bin = AdabEditsHost._findOrCreateBin(proj.rootItem, targetBinName);
            proj.importFiles([f.fsName], true, bin, false);
            item = AdabEditsHost._findProjectItem(bin, "", f.fsName, "") ||
                AdabEditsHost._findProjectItem(proj.rootItem, "", f.fsName, "");
        }
        if (!item) {
            return AdabEditsHost._toJson({
                ok: false,
                error: "Premiere Pro could not import \"" + AdabEditsHost._basename(f.fsName) + "\"."
            });
        }

        var pos = seq.getPlayerPosition();
        var posTicks = String(pos.ticks);
        var startSec = Number(pos.seconds) || 0;
        var durSec = AdabEditsHost._getProjectItemDurationSec(item);
        var endSec = startSec + durSec;
        var warnings = [];
        var isAudio = mediaTypeHint === "audio" || AdabEditsHost._isAudioExt(f.fsName);

        if (isAudio) {
            if (!seq.audioTracks || seq.audioTracks.numTracks < 1) {
                AdabEditsHost._ensureTrackCapacity(seq, 0, 1, warnings);
            }
            var aIdx = -1;
            var aCount = seq.audioTracks ? seq.audioTracks.numTracks : 0;
            for (var ai = 0; ai < aCount; ai++) {
                var aTr = seq.audioTracks[ai];
                if (!AdabEditsHost._isTrackLocked(aTr) && !AdabEditsHost._trackHasOverlap(aTr, startSec, endSec)) {
                    aIdx = ai;
                    break;
                }
            }
            var createdA = false;
            if (aIdx < 0) {
                var capA = AdabEditsHost._ensureTrackCapacity(seq, 0, 1, warnings);
                if (capA.aAdded > 0 && seq.audioTracks.numTracks > 0) {
                    aIdx = seq.audioTracks.numTracks - 1;
                    createdA = true;
                } else {
                    aIdx = Math.max(0, (seq.audioTracks ? seq.audioTracks.numTracks : 1) - 1);
                }
            }

            var prevVLocks = AdabEditsHost._snapshotTrackLocks(seq.videoTracks);
            AdabEditsHost._setAllTracksLocked(seq.videoTracks, true);
            try {
                seq.audioTracks[aIdx].overwriteClip(item, posTicks);
            } finally {
                AdabEditsHost._restoreTrackLocks(seq.videoTracks, prevVLocks);
            }
            var aTrackName = seq.audioTracks[aIdx].name || ("A" + (aIdx + 1));
            return AdabEditsHost._toJson({
                ok: true,
                trackName: aTrackName,
                createdTrack: createdA,
                warnings: warnings,
                message: 'Inserted "' + AdabEditsHost._basename(f.fsName) + '" on ' + aTrackName + (createdA ? " (new track created)" : "") + " at playhead."
            });
        }

        // Video (with potential linked audio): avoid overwriting existing clips on matching V+A track pair
        var curV = seq.videoTracks ? seq.videoTracks.numTracks : 0;
        var curA = seq.audioTracks ? seq.audioTracks.numTracks : 0;
        var vIdx = -1;
        for (var vi = 0; vi < curV; vi++) {
            var vTr = seq.videoTracks[vi];
            var vBusy = AdabEditsHost._isTrackLocked(vTr) || AdabEditsHost._trackHasOverlap(vTr, startSec, endSec);
            var aBusy = (vi < curA) && (AdabEditsHost._isTrackLocked(seq.audioTracks[vi]) || AdabEditsHost._trackHasOverlap(seq.audioTracks[vi], startSec, endSec));
            if (!vBusy && !aBusy) {
                vIdx = vi;
                break;
            }
        }
        var createdTrack = false;
        if (vIdx < 0) {
            var targetNewIdx = curV;
            var needV = 1;
            var needA = Math.max(0, (targetNewIdx + 1) - curA);
            var capV = AdabEditsHost._ensureTrackCapacity(seq, needV, needA, warnings);
            createdTrack = (capV.vAdded > 0 || capV.aAdded > 0);
            vIdx = Math.max(0, (seq.videoTracks ? seq.videoTracks.numTracks : 1) - 1);
        }

        seq.videoTracks[vIdx].overwriteClip(item, posTicks);
        var vTrackName = seq.videoTracks[vIdx].name || ("V" + (vIdx + 1));
        return AdabEditsHost._toJson({
            ok: true,
            trackName: vTrackName,
            createdTrack: createdTrack,
            warnings: warnings,
            message: 'Inserted "' + AdabEditsHost._basename(f.fsName) + '" on ' + vTrackName + (createdTrack ? " (new track created)" : "") + " at playhead."
        });
    } catch (e) {
        return AdabEditsHost._toJson({ ok: false, error: "Insert to timeline failed: " + e.toString() });
    }
};
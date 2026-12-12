var AdabEditsHost = AdabEditsHost || {};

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
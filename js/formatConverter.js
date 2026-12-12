(function (root) {
  'use strict';

  var FORMAT_DEFINITIONS = [
    // Audio Formats
    {
      id: 'mp3',
      label: 'MP3',
      ext: 'mp3',
      category: 'audio',
      muxers: ['mp3'],
      audioCodecs: [
        { id: 'libmp3lame', label: 'MP3 (LAME)' },
        { id: 'mp3', label: 'MP3' }
      ],
      bitrates: ['128k', '192k', '256k', '320k'],
      defaultBitrate: '320k',
      sampleRates: ['source', '44100', '48000', '32000']
    },
    {
      id: 'wav',
      label: 'WAV',
      ext: 'wav',
      category: 'audio',
      muxers: ['wav'],
      audioCodecs: [
        { id: 'pcm_s16le', label: 'PCM 16-bit LE' },
        { id: 'pcm_s24le', label: 'PCM 24-bit LE' },
        { id: 'pcm_f32le', label: 'PCM 32-bit Float' }
      ],
      bitrates: [],
      sampleRates: ['source', '44100', '48000', '96000']
    },
    {
      id: 'flac',
      label: 'FLAC',
      ext: 'flac',
      category: 'audio',
      muxers: ['flac'],
      audioCodecs: [
        { id: 'flac', label: 'FLAC Lossless' }
      ],
      bitrates: [],
      compressionLevels: ['0', '3', '5', '8'],
      defaultCompression: '5',
      sampleRates: ['source', '44100', '48000', '96000']
    },
    {
      id: 'aac',
      label: 'AAC',
      ext: 'aac',
      category: 'audio',
      muxers: ['adts'],
      audioCodecs: [
        { id: 'aac', label: 'AAC-LC' },
        { id: 'libfdk_aac', label: 'Fraunhofer FDK AAC' }
      ],
      bitrates: ['128k', '192k', '256k', '320k'],
      defaultBitrate: '256k',
      sampleRates: ['source', '44100', '48000']
    },
    {
      id: 'm4a',
      label: 'M4A',
      ext: 'm4a',
      category: 'audio',
      muxers: ['ipod', 'mp4'],
      audioCodecs: [
        { id: 'aac', label: 'AAC-LC' },
        { id: 'alac', label: 'Apple Lossless (ALAC)' }
      ],
      bitrates: ['128k', '192k', '256k', '320k'],
      defaultBitrate: '256k',
      sampleRates: ['source', '44100', '48000']
    },
    {
      id: 'ogg',
      label: 'OGG',
      ext: 'ogg',
      category: 'audio',
      muxers: ['ogg'],
      audioCodecs: [
        { id: 'libvorbis', label: 'Vorbis' },
        { id: 'libopus', label: 'Opus in OGG' },
        { id: 'flac', label: 'FLAC in OGG' }
      ],
      bitrates: ['128k', '192k', '256k', '320k'],
      defaultBitrate: '192k',
      sampleRates: ['source', '44100', '48000']
    },
    {
      id: 'opus',
      label: 'OPUS',
      ext: 'opus',
      category: 'audio',
      muxers: ['opus', 'ogg'],
      audioCodecs: [
        { id: 'libopus', label: 'Opus' }
      ],
      bitrates: ['96k', '128k', '192k', '256k'],
      defaultBitrate: '192k',
      sampleRates: ['48000']
    },
    {
      id: 'aiff',
      label: 'AIFF',
      ext: 'aiff',
      category: 'audio',
      muxers: ['aiff'],
      audioCodecs: [
        { id: 'pcm_s16be', label: 'PCM 16-bit BE' },
        { id: 'pcm_s24be', label: 'PCM 24-bit BE' }
      ],
      bitrates: [],
      sampleRates: ['source', '44100', '48000', '96000']
    },
    // Video Formats
    {
      id: 'mp4',
      label: 'MP4',
      ext: 'mp4',
      category: 'video',
      muxers: ['mp4'],
      videoCodecs: [
        { id: 'libx264', label: 'H.264 (x264)' },
        { id: 'libx265', label: 'H.265 / HEVC' },
        { id: 'mpeg4', label: 'MPEG-4 Part 2' }
      ],
      audioCodecs: [
        { id: 'aac', label: 'AAC' },
        { id: 'libmp3lame', label: 'MP3' }
      ],
      bitrates: ['128k', '192k', '256k', '320k'],
      defaultBitrate: '192k',
      sampleRates: ['source', '44100', '48000']
    },
    {
      id: 'mov',
      label: 'MOV',
      ext: 'mov',
      category: 'video',
      muxers: ['mov'],
      videoCodecs: [
        { id: 'libx264', label: 'H.264 (x264)' },
        { id: 'prores_ks', label: 'Apple ProRes 422' },
        { id: 'prores', label: 'Apple ProRes' },
        { id: 'mpeg4', label: 'MPEG-4' }
      ],
      audioCodecs: [
        { id: 'pcm_s16le', label: 'PCM 16-bit' },
        { id: 'aac', label: 'AAC' }
      ],
      bitrates: ['128k', '192k', '256k', '320k'],
      defaultBitrate: '256k',
      sampleRates: ['source', '44100', '48000']
    },
    {
      id: 'mkv',
      label: 'MKV',
      ext: 'mkv',
      category: 'video',
      muxers: ['matroska'],
      videoCodecs: [
        { id: 'libx264', label: 'H.264 (x264)' },
        { id: 'libx265', label: 'H.265 / HEVC' },
        { id: 'libvpx-vp9', label: 'VP9' }
      ],
      audioCodecs: [
        { id: 'aac', label: 'AAC' },
        { id: 'libopus', label: 'Opus' },
        { id: 'flac', label: 'FLAC Lossless' },
        { id: 'libmp3lame', label: 'MP3' }
      ],
      bitrates: ['128k', '192k', '256k', '320k'],
      defaultBitrate: '192k',
      sampleRates: ['source', '44100', '48000']
    },
    {
      id: 'avi',
      label: 'AVI',
      ext: 'avi',
      category: 'video',
      muxers: ['avi'],
      videoCodecs: [
        { id: 'libx264', label: 'H.264 (x264)' },
        { id: 'mpeg4', label: 'MPEG-4' },
        { id: 'libxvid', label: 'Xvid' }
      ],
      audioCodecs: [
        { id: 'libmp3lame', label: 'MP3' },
        { id: 'pcm_s16le', label: 'PCM 16-bit' }
      ],
      bitrates: ['128k', '192k', '256k', '320k'],
      defaultBitrate: '192k',
      sampleRates: ['source', '44100', '48000']
    },
    {
      id: 'webm',
      label: 'WebM',
      ext: 'webm',
      category: 'video',
      muxers: ['webm'],
      videoCodecs: [
        { id: 'libvpx-vp9', label: 'VP9' },
        { id: 'libvpx', label: 'VP8' }
      ],
      audioCodecs: [
        { id: 'libopus', label: 'Opus' },
        { id: 'libvorbis', label: 'Vorbis' }
      ],
      bitrates: ['128k', '192k', '256k'],
      defaultBitrate: '192k',
      sampleRates: ['48000']
    },
    {
      id: 'wmv',
      label: 'WMV',
      ext: 'wmv',
      category: 'video',
      muxers: ['asf'],
      videoCodecs: [
        { id: 'wmv2', label: 'WMV 8' },
        { id: 'msmpeg4', label: 'MS MPEG-4 v3' }
      ],
      audioCodecs: [
        { id: 'wmav2', label: 'WMA v2' }
      ],
      bitrates: ['128k', '192k', '256k'],
      defaultBitrate: '192k',
      sampleRates: ['source', '44100', '48000']
    }
  ];

  var LOSSLESS_AUDIO_CODECS = {
    pcm_s16le: true,
    pcm_s24le: true,
    pcm_f32le: true,
    pcm_s16be: true,
    pcm_s24be: true,
    flac: true,
    alac: true
  };

  var VIDEO_RESOLUTIONS = [
    { id: 'source', label: 'Source (Original)' },
    { id: '3840x2160', label: '3840×2160 (4K UHD)' },
    { id: '1920x1080', label: '1920×1080 (1080p)' },
    { id: '1280x720', label: '1280×720 (720p)' },
    { id: '854x480', label: '854×480 (480p)' }
  ];

  var VIDEO_FRAME_RATES = [
    { id: 'source', label: 'Source' },
    { id: '23.976', label: '23.976 fps' },
    { id: '24', label: '24 fps' },
    { id: '25', label: '25 fps' },
    { id: '29.97', label: '29.97 fps' },
    { id: '30', label: '30 fps' },
    { id: '50', label: '50 fps' },
    { id: '60', label: '60 fps' }
  ];

  var VIDEO_QUALITIES = [
    { id: 'high', label: 'High Quality' },
    { id: 'balanced', label: 'Balanced' },
    { id: 'compact', label: 'Compact Size' }
  ];

  var AUDIO_EXTS = { wav: 1, mp3: 1, m4a: 1, aac: 1, aif: 1, aiff: 1, flac: 1, ogg: 1, opus: 1, wma: 1 };
  var VIDEO_EXTS = { mp4: 1, mov: 1, m4v: 1, avi: 1, mkv: 1, wmv: 1, webm: 1, mpg: 1, mpeg: 1 };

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

  function getExtensionRoots(node) {
    var roots = [];
    try {
      if (typeof __dirname === 'string' && __dirname) {
        roots.push(node.path.resolve(__dirname, '..'));
        roots.push(__dirname);
      }
    } catch (ignore) {}
    try {
      if (typeof CSInterface === 'function' && typeof SystemPath !== 'undefined') {
        var cs = new CSInterface();
        var extPath = cs.getSystemPath(SystemPath.EXTENSION);
        if (extPath) roots.push(extPath);
      }
    } catch (ignore2) {}
    return roots;
  }

  function findBinaries(options) {
    options = options || {};
    var node = getNode();
    if (!node) {
      return {
        nodeAvailable: false,
        ffmpegBin: null,
        ffprobeBin: null,
        source: 'Browser preview API'
      };
    }

    var fs = node.fs;
    var path = node.path;
    var os = node.os;
    var isWin = process.platform === 'win32';
    var isMac = process.platform === 'darwin';
    var ffName = isWin ? 'ffmpeg.exe' : 'ffmpeg';
    var fpName = isWin ? 'ffprobe.exe' : 'ffprobe';

    var appData = process.env.APPDATA || os.homedir();
    var libraryDir = options.libraryDir || path.join(appData, 'AdabEdits');
    var searchDirs = [];

    // 1. Bundled extension binaries
    var platSub = isWin ? 'win32' : (isMac ? 'darwin' : 'linux');
    getExtensionRoots(node).forEach(function (rootDir) {
      searchDirs.push({ dir: path.join(rootDir, 'bin', platSub), label: 'Bundled extension binaries' });
      searchDirs.push({ dir: path.join(rootDir, 'bin'), label: 'Bundled extension binaries' });
    });

    // 2. Installed AdabEdits FFmpeg tools or Stem Engine FFmpeg
    if (options.customDemucsPath) {
      searchDirs.push({ dir: path.join(options.customDemucsPath, 'ThirdPartyApps', 'ffmpeg', 'bin'), label: 'AdabEdits Stem Engine' });
      searchDirs.push({ dir: path.join(options.customDemucsPath, 'bin'), label: 'Custom FFmpeg folder' });
      searchDirs.push({ dir: options.customDemucsPath, label: 'Custom FFmpeg folder' });
    }
    searchDirs.push({ dir: path.join(libraryDir, 'ffmpeg', 'bin'), label: 'AdabEdits FFmpeg tools' });
    searchDirs.push({ dir: path.join(libraryDir, 'stem-engine', 'ThirdPartyApps', 'ffmpeg', 'bin'), label: 'AdabEdits Stem Engine' });

    var ffmpegBin = null;
    var ffprobeBin = null;
    var source = null;

    for (var i = 0; i < searchDirs.length; i++) {
      var candFf = path.join(searchDirs[i].dir, ffName);
      var candFp = path.join(searchDirs[i].dir, fpName);
      if (!ffmpegBin && fs.existsSync(candFf)) {
        ffmpegBin = candFf;
        source = searchDirs[i].label;
      }
      if (!ffprobeBin && fs.existsSync(candFp)) {
        ffprobeBin = candFp;
      }
      if (ffmpegBin && ffprobeBin) break;
    }

    if (!ffmpegBin) {
      var sysFf = findExecutableInPath(node, [ffName]);
      if (sysFf) {
        ffmpegBin = sysFf;
        if (!source) source = 'System PATH';
      }
    }
    if (!ffprobeBin) {
      var sysFp = findExecutableInPath(node, [fpName]);
      if (sysFp) ffprobeBin = sysFp;
    }

    // If ffmpeg was found in a custom dir and ffprobe sits beside it
    if (ffmpegBin && !ffprobeBin) {
      var besideFp = path.join(path.dirname(ffmpegBin), fpName);
      if (fs.existsSync(besideFp)) ffprobeBin = besideFp;
    }

    return {
      nodeAvailable: true,
      ffmpegBin: ffmpegBin,
      ffprobeBin: ffprobeBin,
      source: source
    };
  }

  function buildSupportedCatalog(muxersList, encodersList) {
    var muxSet = Object.create(null);
    var encSet = Object.create(null);
    (muxersList || []).forEach(function (m) { muxSet[m] = true; });
    (encodersList || []).forEach(function (e) { encSet[e] = true; });

    var hasProbed = (muxersList && muxersList.length > 0) && (encodersList && encodersList.length > 0);
    var supportedFormats = [];

    FORMAT_DEFINITIONS.forEach(function (def) {
      var chosenMuxer = def.muxers[0];
      if (hasProbed) {
        chosenMuxer = null;
        for (var m = 0; m < def.muxers.length; m++) {
          if (muxSet[def.muxers[m]]) {
            chosenMuxer = def.muxers[m];
            break;
          }
        }
        if (!chosenMuxer) return;
      }

      var audioCodecs = (def.audioCodecs || []).filter(function (c) {
        return !hasProbed || !!encSet[c.id];
      });
      if (!audioCodecs.length) return;

      var videoCodecs = [];
      if (def.category === 'video') {
        videoCodecs = (def.videoCodecs || []).filter(function (c) {
          return !hasProbed || !!encSet[c.id];
        });
        if (!videoCodecs.length) return;
      }

      supportedFormats.push({
        id: def.id,
        label: def.label,
        ext: def.ext,
        category: def.category,
        muxer: chosenMuxer,
        videoCodecs: videoCodecs,
        audioCodecs: audioCodecs,
        bitrates: def.bitrates || [],
        defaultBitrate: def.defaultBitrate || '192k',
        compressionLevels: def.compressionLevels || null,
        defaultCompression: def.defaultCompression || '5',
        sampleRates: def.sampleRates || ['source', '44100', '48000']
      });
    });

    return supportedFormats;
  }

  function probeCapabilities(options) {
    options = options || {};
    var node = getNode();
    if (!node) {
      if (typeof fetch !== 'function') {
        return Promise.resolve({
          available: false,
          ffprobeAvailable: false,
          error: 'FFmpeg converter requires Premiere CEP Node.js or preview server.',
          formats: buildSupportedCatalog([], []),
          defaultOutputDir: ''
        });
      }
      return fetch('/api/converter/capabilities')
        .then(function (r) { return r.json(); })
        .then(function (data) {
          return {
            available: !!data.available,
            ffprobeAvailable: !!data.ffprobeAvailable,
            ffmpegBin: data.ffmpegBin || 'ffmpeg',
            ffprobeBin: 'ffprobe',
            source: 'Preview host FFmpeg',
            defaultOutputDir: data.defaultOutputDir || '',
            formats: buildSupportedCatalog(data.muxers, data.encoders),
            error: data.error || null
          };
        })
        .catch(function (err) {
          return {
            available: false,
            ffprobeAvailable: false,
            error: err.message,
            formats: buildSupportedCatalog([], []),
            defaultOutputDir: ''
          };
        });
    }

    var bins = findBinaries(options);
    var appData = process.env.APPDATA || node.os.homedir();
    var defaultOutputDir = node.path.join(options.libraryDir || node.path.join(appData, 'AdabEdits'), 'converted');

    if (!bins.ffmpegBin) {
      return Promise.resolve({
        available: false,
        ffprobeAvailable: !!bins.ffprobeBin,
        ffmpegBin: null,
        ffprobeBin: bins.ffprobeBin,
        source: null,
        defaultOutputDir: defaultOutputDir,
        formats: buildSupportedCatalog([], []),
        error: 'FFmpeg & FFprobe binaries were not found yet. Install FFmpeg Tools below or place them in bin/.'
      });
    }

    return new Promise(function (resolve) {
      try {
        var muxRes = node.cp.spawnSync(bins.ffmpegBin, ['-hide_banner', '-muxers'], { encoding: 'utf8', windowsHide: true, timeout: 6000 });
        var encRes = node.cp.spawnSync(bins.ffmpegBin, ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true, timeout: 6000 });
        var muxers = [];
        String(muxRes.stdout || '').split(/\r?\n/).forEach(function (line) {
          var m = line.match(/^\s*D?E\s+([^\s=]+)/);
          if (m) muxers.push(m[1]);
        });
        var encoders = [];
        String(encRes.stdout || '').split(/\r?\n/).forEach(function (line) {
          var m = line.match(/^\s*[AVS][F\.][S\.][X\.][B\.][D\.]\s+([^\s]+)/);
          if (m) encoders.push(m[1]);
        });

        var formats = buildSupportedCatalog(muxers, encoders);
        resolve({
          available: muxRes.status === 0 && formats.length > 0,
          ffprobeAvailable: !!bins.ffprobeBin,
          ffmpegBin: bins.ffmpegBin,
          ffprobeBin: bins.ffprobeBin,
          source: bins.source,
          defaultOutputDir: defaultOutputDir,
          formats: formats,
          error: muxRes.status === 0 ? null : ('Failed to query FFmpeg capabilities (exit ' + muxRes.status + ')')
        });
      } catch (err) {
        resolve({
          available: false,
          ffprobeAvailable: !!bins.ffprobeBin,
          ffmpegBin: bins.ffmpegBin,
          ffprobeBin: bins.ffprobeBin,
          source: bins.source,
          defaultOutputDir: defaultOutputDir,
          formats: buildSupportedCatalog([], []),
          error: err.message
        });
      }
    });
  }

  function parseFps(rateStr) {
    if (!rateStr || rateStr === '0/0') return null;
    var parts = String(rateStr).split('/');
    if (parts.length === 2) {
      var n = Number(parts[0]);
      var d = Number(parts[1]);
      if (d > 0 && n > 0) return Math.round((n / d) * 100) / 100;
    }
    var v = Number(rateStr);
    return isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null;
  }

  function normalizeProbeResult(rawProbe, fileName, fallbackSize) {
    var ext = '';
    var dot = String(fileName || '').lastIndexOf('.');
    if (dot >= 0) ext = String(fileName).slice(dot + 1).toLowerCase();

    var fmt = (rawProbe && rawProbe.format) || {};
    var streams = Array.isArray(rawProbe && rawProbe.streams) ? rawProbe.streams : [];
    var vStream = null;
    var aStream = null;
    for (var i = 0; i < streams.length; i++) {
      var st = streams[i];
      if (!vStream && st.codec_type === 'video' && st.disposition && !st.disposition.attached_pic) {
        vStream = st;
      } else if (!vStream && st.codec_type === 'video' && (!st.disposition || !st.disposition.attached_pic)) {
        vStream = st;
      } else if (!aStream && st.codec_type === 'audio') {
        aStream = st;
      }
    }

    var hasVideo = !!vStream;
    var hasAudio = !!aStream;
    if (!hasVideo && !hasAudio) {
      hasVideo = !!VIDEO_EXTS[ext];
      hasAudio = true;
    }

    var durationSec = Number(fmt.duration) || Number(vStream && vStream.duration) || Number(aStream && aStream.duration) || 0;
    var sizeBytes = Number(fmt.size) || Number(fallbackSize) || 0;

    return {
      sourceFormat: (fmt.format_name ? String(fmt.format_name).split(',')[0] : ext || 'unknown').toUpperCase(),
      sourceExt: ext,
      mediaType: hasVideo ? 'video' : 'audio',
      hasVideo: hasVideo,
      hasAudio: hasAudio,
      durationSec: isFinite(durationSec) && durationSec > 0 ? durationSec : 0,
      sizeBytes: sizeBytes,
      bitRate: Number(fmt.bit_rate) || 0,
      videoCodec: vStream ? String(vStream.codec_name || '') : '',
      width: vStream ? (Number(vStream.width) || 0) : 0,
      height: vStream ? (Number(vStream.height) || 0) : 0,
      fps: vStream ? parseFps(vStream.avg_frame_rate || vStream.r_frame_rate) : null,
      audioCodec: aStream ? String(aStream.codec_name || '') : '',
      sampleRate: aStream ? (Number(aStream.sample_rate) || 0) : 0,
      channels: aStream ? (Number(aStream.channels) || 0) : 0
    };
  }

  function probeFile(options) {
    options = options || {};
    var node = getNode();
    var filePath = options.filePath || '';
    var fileObj = options.fileObj || null;
    var fileName = fileObj ? fileObj.name : (node ? node.path.basename(filePath) : String(filePath));

    if (!node) {
      if (!fileObj || typeof fetch !== 'function') {
        return Promise.resolve(normalizeProbeResult(null, fileName, fileObj ? fileObj.size : 0));
      }
      return fileObj.arrayBuffer().then(function (ab) {
        return fetch('/api/converter/probe', {
          method: 'POST',
          headers: { 'x-filename': encodeURIComponent(fileObj.name) },
          body: ab
        });
      }).then(function (r) { return r.json(); }).then(function (res) {
        var meta = normalizeProbeResult(res.probe, fileObj.name, res.size || fileObj.size);
        meta.tempPath = res.tempPath || '';
        return meta;
      }).catch(function () {
        return normalizeProbeResult(null, fileName, fileObj ? fileObj.size : 0);
      });
    }

    var bins = options.caps || findBinaries(options);
    var size = 0;
    try {
      if (filePath && node.fs.existsSync(filePath)) size = node.fs.statSync(filePath).size;
    } catch (ignore) {}

    if (!bins.ffprobeBin || !filePath || !node.fs.existsSync(filePath)) {
      return Promise.resolve(normalizeProbeResult(null, fileName, size));
    }

    return new Promise(function (resolve) {
      node.cp.execFile(
        bins.ffprobeBin,
        ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
        { encoding: 'utf8', windowsHide: true, timeout: 10000, maxBuffer: 2 * 1024 * 1024 },
        function (err, stdout) {
          if (err || !stdout) {
            resolve(normalizeProbeResult(null, fileName, size));
            return;
          }
          try {
            var parsed = JSON.parse(stdout);
            resolve(normalizeProbeResult(parsed, fileName, size));
          } catch (e) {
            resolve(normalizeProbeResult(null, fileName, size));
          }
        }
      );
    });
  }

  function getFormatsForMediaType(formats, mediaType) {
    var list = Array.isArray(formats) && formats.length ? formats : buildSupportedCatalog([], []);
    if (mediaType === 'video') {
      return list;
    }
    return list.filter(function (f) { return f.category === 'audio'; });
  }

  function createDefaultSettingsForProbe(probe, formats) {
    var available = getFormatsForMediaType(formats, probe.mediaType);
    var preferredOrder = probe.mediaType === 'video'
      ? (probe.sourceExt === 'mp4' ? ['mov', 'mp4', 'mkv'] : ['mp4', 'mov', 'mkv'])
      : (probe.sourceExt === 'mp3' ? ['wav', 'mp3', 'flac'] : ['mp3', 'wav', 'aac']);

    var fmt = available[0];
    for (var i = 0; i < preferredOrder.length; i++) {
      var match = available.find(function (f) { return f.id === preferredOrder[i]; });
      if (match) {
        fmt = match;
        break;
      }
    }
    if (!fmt) fmt = FORMAT_DEFINITIONS[0];

    var defaultVCodec = (fmt.videoCodecs && fmt.videoCodecs[0]) ? fmt.videoCodecs[0].id : '';
    var defaultACodec = (fmt.audioCodecs && fmt.audioCodecs[0]) ? fmt.audioCodecs[0].id : 'aac';

    return {
      format: fmt.id,
      videoCodec: defaultVCodec,
      audioCodec: defaultACodec,
      audioBitrate: fmt.defaultBitrate || '192k',
      sampleRate: fmt.sampleRates && fmt.sampleRates.indexOf('source') >= 0 ? 'source' : (fmt.sampleRates ? fmt.sampleRates[0] : '48000'),
      channels: 'source',
      resolution: 'source',
      fps: 'source',
      quality: 'balanced',
      compressionLevel: fmt.defaultCompression || '5'
    };
  }

  function sanitizeSettingsForFormat(settingsObj, fmtDef) {
    if (!fmtDef) return settingsObj;
    var next = Object.assign({}, settingsObj);
    next.format = fmtDef.id;
    if (fmtDef.category === 'video') {
      if (!fmtDef.videoCodecs.some(function (c) { return c.id === next.videoCodec; })) {
        next.videoCodec = fmtDef.videoCodecs[0] ? fmtDef.videoCodecs[0].id : '';
      }
    } else {
      next.videoCodec = '';
    }
    if (!fmtDef.audioCodecs.some(function (c) { return c.id === next.audioCodec; })) {
      next.audioCodec = fmtDef.audioCodecs[0] ? fmtDef.audioCodecs[0].id : '';
    }
    if (fmtDef.bitrates && fmtDef.bitrates.length) {
      if (fmtDef.bitrates.indexOf(next.audioBitrate) < 0) {
        next.audioBitrate = fmtDef.defaultBitrate || fmtDef.bitrates[0];
      }
    }
    if (fmtDef.sampleRates && fmtDef.sampleRates.length) {
      if (fmtDef.sampleRates.indexOf(String(next.sampleRate)) < 0) {
        next.sampleRate = fmtDef.sampleRates[0];
      }
    }
    return next;
  }

  function sanitizeBaseName(name) {
    return String(name || 'converted')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100) || 'converted';
  }

  function buildUniqueOutputPath(node, outputDir, sourcePath, baseName, ext) {
    var fs = node.fs;
    var path = node.path;
    fs.mkdirSync(outputDir, { recursive: true });
    var cleanExt = String(ext || 'mp3').replace(/^\./, '').toLowerCase();
    var safeBase = sanitizeBaseName(baseName);
    var srcResolved = sourcePath ? path.resolve(sourcePath).toLowerCase() : '';
    var candidate = path.join(outputDir, safeBase + '.' + cleanExt);
    var idx = 1;
    while (fs.existsSync(candidate) || (srcResolved && path.resolve(candidate).toLowerCase() === srcResolved)) {
      candidate = path.join(outputDir, safeBase + ' (' + idx + ').' + cleanExt);
      idx++;
    }
    return candidate;
  }

  function buildFfmpegArgs(inputPath, outputPath, cfg, fmtDef, probe) {
    var args = ['-hide_banner', '-y', '-i', inputPath];
    var isVideoOut = fmtDef.category === 'video';

    if (!isVideoOut) {
      args.push('-vn');
    } else {
      args.push('-map', '0:v:0');
      if (!probe || probe.hasAudio) {
        args.push('-map', '0:a:0?');
      }
      if (cfg.videoCodec) args.push('-c:v', cfg.videoCodec);

      var vfParts = [];
      if (cfg.resolution && cfg.resolution !== 'source') {
        var rp = String(cfg.resolution).split('x');
        var rw = parseInt(rp[0], 10);
        var rh = parseInt(rp[1], 10);
        if (rw > 0 && rh > 0) {
          vfParts.push('scale=w=' + rw + ':h=' + rh + ':force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2');
        }
      } else {
        vfParts.push('scale=ceil(iw/2)*2:ceil(ih/2)*2');
      }
      if (vfParts.length) args.push('-vf', vfParts.join(','));

      if (cfg.fps && cfg.fps !== 'source') {
        args.push('-r', String(cfg.fps));
      }

      if (cfg.videoCodec === 'libx264' || cfg.videoCodec === 'libx265') {
        var crfMap = { high: '18', balanced: '23', compact: '28' };
        args.push('-crf', crfMap[cfg.quality || 'balanced'] || '23', '-pix_fmt', 'yuv420p');
      } else if (cfg.videoCodec === 'libvpx-vp9' || cfg.videoCodec === 'libvpx') {
        var vpMap = { high: '24', balanced: '31', compact: '37' };
        args.push('-crf', vpMap[cfg.quality || 'balanced'] || '31', '-b:v', '0', '-pix_fmt', 'yuv420p');
        if (cfg.videoCodec === 'libvpx-vp9') {
          args.push('-deadline', 'good', '-cpu-used', '4', '-row-mt', '1');
        }
      } else if (cfg.videoCodec === 'prores_ks' || cfg.videoCodec === 'prores') {
        args.push('-profile:v', '2', '-pix_fmt', 'yuv422p10le');
      } else if (cfg.videoCodec === 'wmv2' || cfg.videoCodec === 'mpeg4' || cfg.videoCodec === 'libxvid' || cfg.videoCodec === 'msmpeg4') {
        var brMap = { high: '10M', balanced: '5M', compact: '2M' };
        args.push('-b:v', brMap[cfg.quality || 'balanced'] || '5M', '-pix_fmt', 'yuv420p');
      }

      if (fmtDef.id === 'mp4' || fmtDef.id === 'mov') {
        args.push('-movflags', '+faststart');
      }
    }

    if (!probe || probe.hasAudio || !isVideoOut) {
      if (cfg.audioCodec) args.push('-c:a', cfg.audioCodec);
      if (!LOSSLESS_AUDIO_CODECS[cfg.audioCodec] && cfg.audioBitrate) {
        args.push('-b:a', String(cfg.audioBitrate));
      }
      if (fmtDef.id === 'flac' && cfg.compressionLevel !== undefined) {
        args.push('-compression_level', String(cfg.compressionLevel));
      }
      if (cfg.sampleRate && cfg.sampleRate !== 'source') {
        args.push('-ar', String(cfg.sampleRate));
      }
      if (cfg.channels && cfg.channels !== 'source') {
        args.push('-ac', String(cfg.channels));
      }
    }

    if (fmtDef.muxer) {
      args.push('-f', fmtDef.muxer);
    }
    args.push('-progress', 'pipe:1', '-nostats', outputPath);
    return args;
  }

  var activeJob = null; // { kind: 'node'|'http', proc, jobId, cancelled }

  function cancelConversion() {
    if (!activeJob) return;
    activeJob.cancelled = true;
    if (activeJob.kind === 'node' && activeJob.proc) {
      var node = getNode();
      var proc = activeJob.proc;
      try {
        if (process.platform === 'win32' && proc.pid && node) {
          node.cp.spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true });
        } else {
          proc.kill('SIGKILL');
        }
      } catch (ignore) {}
    } else if (activeJob.kind === 'http' && activeJob.jobId && typeof fetch === 'function') {
      fetch('/api/converter/cancel?jobId=' + encodeURIComponent(activeJob.jobId), { method: 'POST' }).catch(function () {});
    }
  }

  function convertFile(options) {
    options = options || {};
    var node = getNode();
    var formats = options.formats || buildSupportedCatalog([], []);
    var fmtDef = formats.find(function (f) { return f.id === options.settings.format; }) ||
      FORMAT_DEFINITIONS.find(function (f) { return f.id === options.settings.format; });
    if (!fmtDef) {
      return Promise.reject(new Error('Unsupported target format: ' + options.settings.format));
    }

    var cleanSettings = sanitizeSettingsForFormat(options.settings, fmtDef);
    var onProgress = typeof options.onProgress === 'function' ? options.onProgress : function () {};

    if (!node) {
      if (typeof fetch !== 'function') {
        return Promise.reject(new Error('FFmpeg converter requires Premiere CEP Node.js or preview server.'));
      }
      var payloadMeta = {
        format: fmtDef.id,
        ext: fmtDef.ext,
        muxer: fmtDef.muxer,
        isVideo: fmtDef.category === 'video',
        videoCodec: cleanSettings.videoCodec,
        audioCodec: cleanSettings.audioCodec,
        audioBitrate: cleanSettings.audioBitrate,
        sampleRate: cleanSettings.sampleRate,
        channels: cleanSettings.channels,
        resolution: cleanSettings.resolution,
        fps: cleanSettings.fps,
        quality: cleanSettings.quality,
        compressionLevel: cleanSettings.compressionLevel,
        outputDir: options.outputDir || '',
        tempPath: options.probe && options.probe.tempPath ? options.probe.tempPath : '',
        durationSec: options.probe ? options.probe.durationSec : 0
      };

      var sendBody = Promise.resolve(new ArrayBuffer(0));
      if (!payloadMeta.tempPath && options.fileObj) {
        sendBody = options.fileObj.arrayBuffer();
      }

      return sendBody.then(function (ab) {
        return fetch('/api/converter/convert', {
          method: 'POST',
          headers: {
            'x-filename': encodeURIComponent(options.fileName || (options.fileObj && options.fileObj.name) || 'media'),
            'x-settings': encodeURIComponent(JSON.stringify(payloadMeta))
          },
          body: ab
        });
      }).then(function (r) { return r.json(); }).then(function (startRes) {
        if (!startRes || !startRes.ok) {
          throw new Error((startRes && startRes.error) || 'Could not start conversion.');
        }
        var state = { kind: 'http', jobId: startRes.jobId, cancelled: false };
        activeJob = state;

        return new Promise(function (resolve, reject) {
          function poll() {
            if (state.cancelled) {
              activeJob = null;
              reject(new Error('Conversion cancelled.'));
              return;
            }
            fetch('/api/converter/status?jobId=' + encodeURIComponent(startRes.jobId))
              .then(function (r) { return r.json(); })
              .then(function (st) {
                if (!st || !st.ok) {
                  activeJob = null;
                  reject(new Error((st && st.error) || 'Lost conversion job status.'));
                  return;
                }
                onProgress(st.progress || 0, st.speed ? ('Converting (' + st.speed + ')…') : 'Converting…');
                if (st.status === 'completed') {
                  activeJob = null;
                  onProgress(100, 'Completed');
                  resolve({
                    outputPath: st.outputPath,
                    outputFileName: st.outputFileName,
                    outputSize: st.outputSize,
                    format: fmtDef.id.toUpperCase(),
                    ext: fmtDef.ext
                  });
                } else if (st.status === 'cancelled') {
                  activeJob = null;
                  reject(new Error('Conversion cancelled.'));
                } else if (st.status === 'failed') {
                  activeJob = null;
                  reject(new Error(st.error || 'FFmpeg conversion failed.'));
                } else {
                  setTimeout(poll, 160);
                }
              })
              .catch(function (err) {
                activeJob = null;
                reject(err);
              });
          }
          poll();
        });
      });
    }

    var bins = options.caps || findBinaries(options);
    if (!bins.ffmpegBin) {
      return Promise.reject(new Error('FFmpeg binary not found. Install FFmpeg Tools first.'));
    }
    if (!options.filePath || !node.fs.existsSync(options.filePath)) {
      return Promise.reject(new Error('Source file not found on disk: ' + (options.filePath || '')));
    }

    var appData = process.env.APPDATA || node.os.homedir();
    var defaultDir = node.path.join(options.libraryDir || node.path.join(appData, 'AdabEdits'), 'converted');
    var outputDir = options.outputDir || defaultDir;
    var baseName = node.path.basename(options.filePath, node.path.extname(options.filePath));
    var outputPath = buildUniqueOutputPath(node, outputDir, options.filePath, baseName, fmtDef.ext);
    var args = buildFfmpegArgs(options.filePath, outputPath, cleanSettings, fmtDef, options.probe);
    var totalDur = options.probe && options.probe.durationSec > 0 ? options.probe.durationSec : 0;

    return new Promise(function (resolve, reject) {
      onProgress(1, 'Starting FFmpeg…');
      var proc = node.cp.spawn(bins.ffmpegBin, args, { windowsHide: true });
      var state = { kind: 'node', proc: proc, cancelled: false };
      activeJob = state;
      var stderrTail = '';

      proc.stdout.on('data', function (chunk) {
        var txt = chunk.toString();
        var usMatch = txt.match(/out_time_us=(\d+)/);
        var spdMatch = txt.match(/speed=\s*([^\s]+)/);
        if (usMatch && totalDur > 0) {
          var sec = parseInt(usMatch[1], 10) / 1000000;
          var pct = Math.min(99, Math.max(1, Math.round((sec / totalDur) * 100)));
          onProgress(pct, spdMatch ? ('Converting ' + pct + '% (' + spdMatch[1] + ')') : ('Converting ' + pct + '%'));
        }
      });

      proc.stderr.on('data', function (chunk) {
        var s = chunk.toString();
        stderrTail = (stderrTail + s).slice(-2500);
        if (!totalDur) {
          var dm = s.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
          if (dm) {
            totalDur = parseInt(dm[1], 10) * 3600 + parseInt(dm[2], 10) * 60 + parseFloat(dm[3]);
          }
        }
      });

      proc.on('error', function (err) {
        activeJob = null;
        try { if (node.fs.existsSync(outputPath)) node.fs.unlinkSync(outputPath); } catch (ignore) {}
        reject(new Error('Failed to launch FFmpeg: ' + err.message));
      });

      proc.on('close', function (code) {
        activeJob = null;
        if (state.cancelled) {
          try { if (node.fs.existsSync(outputPath)) node.fs.unlinkSync(outputPath); } catch (ignore) {}
          reject(new Error('Conversion cancelled.'));
          return;
        }
        if (code === 0 && node.fs.existsSync(outputPath)) {
          var st = node.fs.statSync(outputPath);
          onProgress(100, 'Completed');
          resolve({
            outputPath: outputPath,
            outputFileName: node.path.basename(outputPath),
            outputSize: st.size,
            format: fmtDef.id.toUpperCase(),
            ext: fmtDef.ext
          });
        } else {
          try { if (node.fs.existsSync(outputPath)) node.fs.unlinkSync(outputPath); } catch (ignore) {}
          var msg = stderrTail.trim().split(/\r?\n/).slice(-3).join(' | ') || ('FFmpeg exited with code ' + code);
          reject(new Error(msg));
        }
      });
    });
  }

  function installFfmpegTools(options) {
    options = options || {};
    var node = getNode();
    if (!node) {
      return Promise.reject(new Error('Automatic FFmpeg tools download is available in Adobe Premiere Pro CEP runtime.'));
    }
    var appData = process.env.APPDATA || node.os.homedir();
    var libraryDir = options.libraryDir || node.path.join(appData, 'AdabEdits');
    var installRoot = node.path.join(libraryDir, 'ffmpeg');
    var fs = node.fs;
    var path = node.path;
    var onProgress = typeof options.onProgress === 'function' ? options.onProgress : function () {};

    var https = require('https');
    var http = require('http');

    var isWin = process.platform === 'win32';
    var isMac = process.platform === 'darwin';
    if (!isWin && !isMac) {
      return Promise.reject(new Error('Install ffmpeg and ffprobe via your OS package manager on Linux.'));
    }

    fs.mkdirSync(path.join(installRoot, 'bin'), { recursive: true });
    var tmpZip = path.join(installRoot, 'ffmpeg_tools.zip');

    function downloadZip(urlStr, dest, redirects) {
      if (redirects === undefined) redirects = 8;
      return new Promise(function (resolve, reject) {
        var mod = urlStr.indexOf('https:') === 0 ? https : http;
        var req = mod.get(urlStr, { headers: { 'User-Agent': 'AdabEdits/1.1.0' } }, function (res) {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            if (redirects <= 0) { reject(new Error('Too many redirects')); return; }
            downloadZip(new URL(res.headers.location, urlStr).toString(), dest, redirects - 1).then(resolve, reject);
            return;
          }
          if (res.statusCode !== 200) {
            res.resume();
            reject(new Error('Download failed (' + res.statusCode + ')'));
            return;
          }
          var total = parseInt(res.headers['content-length'] || '0', 10) || 0;
          var rx = 0;
          var out = fs.createWriteStream(dest);
          res.on('data', function (chunk) {
            rx += chunk.length;
            var pct = total ? Math.min(75, Math.round((rx / total) * 75)) : 35;
            onProgress(pct, 'Downloading FFmpeg + FFprobe (' + (rx / 1048576).toFixed(1) + ' MB)…');
          });
          out.on('finish', function () { out.close(resolve); });
          out.on('error', reject);
          res.on('error', reject);
          res.pipe(out);
        });
        req.on('error', reject);
      });
    }

    function extractZip(zipPath, targetDir) {
      return new Promise(function (resolve, reject) {
        onProgress(80, 'Extracting FFmpeg + FFprobe…');
        if (isWin) {
          var tarBin = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
          var cmd = fs.existsSync(tarBin) ? tarBin : 'powershell.exe';
          var args = fs.existsSync(tarBin)
            ? ['-xf', zipPath, '-C', targetDir]
            : ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', "Expand-Archive -LiteralPath '" + zipPath.replace(/'/g, "''") + "' -DestinationPath '" + targetDir.replace(/'/g, "''") + "' -Force"];
          var p = node.cp.spawn(cmd, args, { windowsHide: true });
          p.on('error', reject);
          p.on('close', function (code) {
            if (code === 0) resolve();
            else reject(new Error('Extraction failed (code ' + code + ')'));
          });
        } else {
          var pu = node.cp.spawn('unzip', ['-o', zipPath, '-d', targetDir]);
          pu.on('error', reject);
          pu.on('close', function (code) {
            if (code === 0) resolve();
            else reject(new Error('unzip failed (code ' + code + ')'));
          });
        }
      });
    }

    var ffUrl = isWin
      ? 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
      : 'https://evermeet.cx/ffmpeg/getrelease/zip';

    return downloadZip(ffUrl, tmpZip)
      .then(function () { return extractZip(tmpZip, installRoot); })
      .then(function () {
        if (root.AdabEditsStemSeparator && typeof root.AdabEditsStemSeparator.flattenSingleNestedDir === 'function') {
          root.AdabEditsStemSeparator.flattenSingleNestedDir(node, installRoot, isWin ? 'bin/ffmpeg.exe' : 'ffmpeg');
        }
        try { fs.unlinkSync(tmpZip); } catch (ignore) {}
        if (isMac) {
          return downloadZip('https://evermeet.cx/ffmpeg/getrelease/ffprobe/zip', tmpZip)
            .then(function () { return extractZip(tmpZip, path.join(installRoot, 'bin')); })
            .then(function () { try { fs.unlinkSync(tmpZip); } catch (ignore) {} });
        }
      })
      .then(function () {
        onProgress(100, 'FFmpeg & FFprobe ready.');
        return probeCapabilities(options);
      });
  }

  function isLosslessAudioCodec(codecId) {
    return !!LOSSLESS_AUDIO_CODECS[codecId];
  }

  function isSupportedConverterFile(ext) {
    var e = String(ext || '').toLowerCase().replace(/^\./, '');
    return !!(AUDIO_EXTS[e] || VIDEO_EXTS[e]);
  }

  var api = {
    FORMAT_DEFINITIONS: FORMAT_DEFINITIONS,
    VIDEO_RESOLUTIONS: VIDEO_RESOLUTIONS,
    VIDEO_FRAME_RATES: VIDEO_FRAME_RATES,
    VIDEO_QUALITIES: VIDEO_QUALITIES,
    findBinaries: findBinaries,
    probeCapabilities: probeCapabilities,
    probeFile: probeFile,
    getFormatsForMediaType: getFormatsForMediaType,
    createDefaultSettingsForProbe: createDefaultSettingsForProbe,
    sanitizeSettingsForFormat: sanitizeSettingsForFormat,
    isLosslessAudioCodec: isLosslessAudioCodec,
    isSupportedConverterFile: isSupportedConverterFile,
    convertFile: convertFile,
    cancelConversion: cancelConversion,
    installFfmpegTools: installFfmpegTools
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.AdabEditsFormatConverter = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

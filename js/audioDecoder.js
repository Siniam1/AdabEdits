(function (root) {
  'use strict';

  function getMpegDecoderClass() {
    var mod = root && root['mpg123-decoder'];
    if (mod && mod.MPEGDecoder) return mod.MPEGDecoder;
    if (typeof globalThis !== 'undefined' && globalThis['mpg123-decoder'] && globalThis['mpg123-decoder'].MPEGDecoder) {
      return globalThis['mpg123-decoder'].MPEGDecoder;
    }
    return null;
  }

  function readAscii(view, offset, len) {
    var s = '';
    for (var i = 0; i < len; i++) {
      s += String.fromCharCode(view.getUint8(offset + i));
    }
    return s;
  }

  function decodeWavBytes(uint8) {
    if (!uint8 || uint8.length < 12) {
      throw new Error('WAV file is too small.');
    }
    var view = new DataView(uint8.buffer, uint8.byteOffset, uint8.byteLength);
    if (readAscii(view, 0, 4) !== 'RIFF' || readAscii(view, 8, 4) !== 'WAVE') {
      throw new Error('Not a valid RIFF/WAVE header.');
    }

    var fmt = null;
    var dataOffset = -1;
    var dataSize = 0;
    var pos = 12;

    while (pos + 8 <= uint8.length) {
      var chunkId = readAscii(view, pos, 4);
      var chunkSize = view.getUint32(pos + 4, true);
      var bodyStart = pos + 8;

      if (chunkId === 'fmt ' && bodyStart + 16 <= uint8.length) {
        var audioFormat = view.getUint16(bodyStart, true);
        var channels = view.getUint16(bodyStart + 2, true);
        var sampleRate = view.getUint32(bodyStart + 4, true);
        var blockAlign = view.getUint16(bodyStart + 12, true);
        var bitsPerSample = view.getUint16(bodyStart + 14, true);
        if (audioFormat === 0xFFFE && chunkSize >= 40 && bodyStart + 26 <= uint8.length) {
          audioFormat = view.getUint16(bodyStart + 24, true);
        }
        fmt = {
          audioFormat: audioFormat,
          channels: channels,
          sampleRate: sampleRate,
          blockAlign: blockAlign,
          bitsPerSample: bitsPerSample
        };
      } else if (chunkId === 'data') {
        dataOffset = bodyStart;
        dataSize = Math.min(chunkSize, Math.max(0, uint8.length - bodyStart));
        if (chunkSize === 0xFFFFFFFF) {
          dataSize = Math.max(0, uint8.length - bodyStart);
        }
        break;
      }

      var padded = chunkSize + (chunkSize & 1);
      if (padded <= 0 && chunkSize !== 0) break;
      pos = bodyStart + padded;
    }

    if (!fmt || dataOffset < 0 || dataSize <= 0) {
      throw new Error('WAV file missing fmt or data chunk.');
    }
    if (fmt.audioFormat !== 1 && fmt.audioFormat !== 3) {
      throw new Error('Compressed WAV format (' + fmt.audioFormat + ') requires fallback decoder.');
    }
    if (fmt.channels < 1 || fmt.sampleRate < 1) {
      throw new Error('Invalid WAV channel count or sample rate.');
    }

    var bytesPerSample = fmt.bitsPerSample / 8;
    var frameBytes = fmt.blockAlign || (fmt.channels * bytesPerSample);
    if (frameBytes <= 0) throw new Error('Invalid WAV block alignment.');

    var frames = Math.floor(dataSize / frameBytes);
    var outChannels = [];
    for (var c = 0; c < fmt.channels; c++) {
      outChannels.push(new Float32Array(frames));
    }

    for (var i = 0; i < frames; i++) {
      var framePos = dataOffset + i * frameBytes;
      for (var ch = 0; ch < fmt.channels; ch++) {
        var o = framePos + ch * bytesPerSample;
        var val = 0;
        if (fmt.audioFormat === 3) {
          if (fmt.bitsPerSample === 32) {
            val = view.getFloat32(o, true);
          } else if (fmt.bitsPerSample === 64) {
            val = view.getFloat64(o, true);
          } else {
            throw new Error('Unsupported float WAV bit depth: ' + fmt.bitsPerSample);
          }
        } else {
          if (fmt.bitsPerSample === 8) {
            val = (view.getUint8(o) - 128) / 128;
          } else if (fmt.bitsPerSample === 16) {
            val = view.getInt16(o, true) / 32768;
          } else if (fmt.bitsPerSample === 24) {
            var b0 = view.getUint8(o);
            var b1 = view.getUint8(o + 1);
            var b2 = view.getUint8(o + 2);
            var s24 = b0 | (b1 << 8) | (b2 << 16);
            if (s24 & 0x800000) s24 |= ~0xFFFFFF;
            val = s24 / 8388608;
          } else if (fmt.bitsPerSample === 32) {
            val = view.getInt32(o, true) / 2147483648;
          } else {
            throw new Error('Unsupported PCM WAV bit depth: ' + fmt.bitsPerSample);
          }
        }
        outChannels[ch][i] = isFinite(val) ? Math.max(-1, Math.min(1, val)) : 0;
      }
    }

    return {
      sampleRate: fmt.sampleRate,
      numberOfChannels: fmt.channels,
      length: frames,
      duration: frames / fmt.sampleRate,
      channels: outChannels,
      decoderUsed: 'wav-pcm'
    };
  }

  function readExtended80(view, offset) {
    var expon = view.getUint16(offset, false);
    var hiMant = view.getUint32(offset + 2, false);
    var loMant = view.getUint32(offset + 6, false);
    if (expon === 0 && hiMant === 0 && loMant === 0) return 0;
    var sign = (expon & 0x8000) ? -1 : 1;
    expon = (expon & 0x7FFF) - 16383;
    var f = hiMant * Math.pow(2, expon - 31) + loMant * Math.pow(2, expon - 63);
    return sign * f;
  }

  function decodeAiffBytes(uint8) {
    if (!uint8 || uint8.length < 12) throw new Error('AIFF file is too small.');
    var view = new DataView(uint8.buffer, uint8.byteOffset, uint8.byteLength);
    var form = readAscii(view, 0, 4);
    var kind = readAscii(view, 8, 4);
    if (form !== 'FORM' || (kind !== 'AIFF' && kind !== 'AIFC')) {
      throw new Error('Not a valid AIFF/AIFC file.');
    }

    var comm = null;
    var ssndOffset = -1;
    var ssndSize = 0;
    var pos = 12;

    while (pos + 8 <= uint8.length) {
      var chunkId = readAscii(view, pos, 4);
      var chunkSize = view.getUint32(pos + 4, false);
      var bodyStart = pos + 8;

      if (chunkId === 'COMM' && bodyStart + 18 <= uint8.length) {
        var channels = view.getUint16(bodyStart, false);
        var frames = view.getUint32(bodyStart + 2, false);
        var bits = view.getUint16(bodyStart + 6, false);
        var sr = Math.round(readExtended80(view, bodyStart + 8));
        var compType = kind === 'AIFC' && chunkSize >= 22 ? readAscii(view, bodyStart + 18, 4) : 'NONE';
        comm = { channels: channels, frames: frames, bits: bits, sampleRate: sr, compType: compType };
      } else if (chunkId === 'SSND' && bodyStart + 8 <= uint8.length) {
        var dataShift = view.getUint32(bodyStart, false);
        ssndOffset = bodyStart + 8 + dataShift;
        ssndSize = Math.max(0, Math.min(chunkSize - 8 - dataShift, uint8.length - ssndOffset));
      }

      var padded = chunkSize + (chunkSize & 1);
      if (padded <= 0 && chunkSize !== 0) break;
      pos = bodyStart + padded;
    }

    if (!comm || ssndOffset < 0) throw new Error('AIFF missing COMM or SSND chunk.');
    var littleEndian = comm.compType === 'sowt';
    var isFloat = comm.compType === 'fl32' || comm.compType === 'FL32';
    if (comm.compType !== 'NONE' && comm.compType !== 'sowt' && !isFloat) {
      throw new Error('Compressed AIFC (' + comm.compType + ') requires fallback decoder.');
    }

    var bps = comm.bits / 8;
    var frameBytes = comm.channels * bps;
    var frames = Math.min(comm.frames, Math.floor(ssndSize / frameBytes));
    var outChannels = [];
    for (var c = 0; c < comm.channels; c++) outChannels.push(new Float32Array(frames));

    for (var i = 0; i < frames; i++) {
      var fp = ssndOffset + i * frameBytes;
      for (var ch = 0; ch < comm.channels; ch++) {
        var o = fp + ch * bps;
        var v = 0;
        if (isFloat && comm.bits === 32) {
          v = view.getFloat32(o, false);
        } else if (comm.bits === 8) {
          v = view.getInt8(o) / 128;
        } else if (comm.bits === 16) {
          v = view.getInt16(o, littleEndian) / 32768;
        } else if (comm.bits === 24) {
          var s24 = littleEndian
            ? (view.getUint8(o) | (view.getUint8(o + 1) << 8) | (view.getUint8(o + 2) << 16))
            : ((view.getUint8(o) << 16) | (view.getUint8(o + 1) << 8) | view.getUint8(o + 2));
          if (s24 & 0x800000) s24 |= ~0xFFFFFF;
          v = s24 / 8388608;
        } else if (comm.bits === 32) {
          v = view.getInt32(o, littleEndian) / 2147483648;
        } else {
          throw new Error('Unsupported AIFF bit depth: ' + comm.bits);
        }
        outChannels[ch][i] = isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
      }
    }

    return {
      sampleRate: comm.sampleRate,
      numberOfChannels: comm.channels,
      length: frames,
      duration: frames / comm.sampleRate,
      channels: outChannels,
      decoderUsed: 'aiff-pcm'
    };
  }

  function decodeMp3Bytes(uint8) {
    var MPEGDecoder = getMpegDecoderClass();
    if (!MPEGDecoder) {
      return Promise.reject(new Error('Bundled WASM MP3 decoder (mpg123-decoder) is not loaded.'));
    }

    var decoder = new MPEGDecoder();
    return decoder.ready.then(function () {
      try {
        var decoded = decoder.decode(uint8);
        if (!decoded || !decoded.samplesDecoded || !decoded.channelData || !decoded.channelData.length) {
          throw new Error('MP3 stream produced zero decoded samples.');
        }
        var channels = decoded.channelData.map(function (ch) {
          return ch.subarray(0, decoded.samplesDecoded);
        });
        return {
          sampleRate: decoded.sampleRate,
          numberOfChannels: channels.length,
          length: decoded.samplesDecoded,
          duration: decoded.samplesDecoded / decoded.sampleRate,
          channels: channels,
          decoderUsed: 'mpg123-wasm'
        };
      } finally {
        try {
          decoder.free();
        } catch (ignore) {}
      }
    });
  }

  function decodeWithWebAudio(uint8, audioContext) {
    return new Promise(function (resolve, reject) {
      if (!audioContext) {
        var Ctx = root.AudioContext || root.webkitAudioContext;
        if (!Ctx) {
          reject(new Error('Web Audio API is unavailable in this runtime.'));
          return;
        }
        audioContext = new Ctx();
      }

      var copy = uint8.slice().buffer;
      var settled = false;
      var timer = setTimeout(function () {
        if (!settled) {
          settled = true;
          reject(new Error('Web Audio decoding timed out.'));
        }
      }, 15000);

      function ok(buf) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        var channels = [];
        for (var c = 0; c < buf.numberOfChannels; c++) {
          channels.push(new Float32Array(buf.getChannelData(c)));
        }
        resolve({
          sampleRate: buf.sampleRate,
          numberOfChannels: buf.numberOfChannels,
          length: buf.length,
          duration: buf.duration,
          channels: channels,
          decoderUsed: 'webaudio'
        });
      }

      function fail(err) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err || 'Web Audio decoder rejected this file.')));
      }

      try {
        var p = audioContext.decodeAudioData(copy, ok, fail);
        if (p && typeof p.then === 'function') {
          p.then(ok, fail);
        }
      } catch (err) {
        fail(err);
      }
    });
  }

  function decodeWithFfmpeg(filePath, ffmpegBin) {
    return new Promise(function (resolve, reject) {
      if (typeof require !== 'function') {
        reject(new Error('Node child_process is unavailable for ffmpeg fallback.'));
        return;
      }
      var cp;
      try {
        cp = require('child_process');
      } catch (e) {
        reject(e);
        return;
      }
      var bin = ffmpegBin || 'ffmpeg';
      var proc = cp.spawn(bin, ['-v', 'error', '-i', filePath, '-f', 'wav', '-acodec', 'pcm_f32le', 'pipe:1']);
      var chunks = [];
      var errText = '';
      proc.stdout.on('data', function (d) { chunks.push(d); });
      proc.stderr.on('data', function (d) { errText += d.toString(); });
      proc.on('error', function (err) { reject(err); });
      proc.on('close', function (code) {
        if (code !== 0 || !chunks.length) {
          reject(new Error(errText.trim() || ('ffmpeg exited with code ' + code)));
          return;
        }
        try {
          var total = 0;
          for (var i = 0; i < chunks.length; i++) total += chunks[i].length;
          var merged = new Uint8Array(total);
          var offset = 0;
          for (var j = 0; j < chunks.length; j++) {
            merged.set(chunks[j], offset);
            offset += chunks[j].length;
          }
          var decoded = decodeWavBytes(merged);
          decoded.decoderUsed = 'ffmpeg';
          resolve(decoded);
        } catch (err) {
          reject(err);
        }
      });
    });
  }

  function decodeAudioFile(options) {
    var filePath = options.filePath;
    var ext = String(options.ext || '').toLowerCase();
    var bytes = options.bytes;
    var audioContext = options.audioContext;
    var ffmpegBin = options.ffmpegBin;

    var uint8;
    if (bytes) {
      uint8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    } else if (typeof require === 'function') {
      var fs = require('fs');
      var raw = fs.readFileSync(filePath);
      uint8 = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    } else {
      return Promise.reject(new Error('Cannot read file bytes in this environment.'));
    }

    function tryFfmpegFallback(prevErr) {
      if (!filePath) return Promise.reject(prevErr);
      return decodeWithFfmpeg(filePath, ffmpegBin).catch(function () {
        throw prevErr;
      });
    }

    if (ext === 'mp3' || ext === 'mp2' || ext === 'mp1') {
      return decodeMp3Bytes(uint8)
        .catch(function (wasmErr) {
          return decodeWithWebAudio(uint8, audioContext).catch(function () {
            return tryFfmpegFallback(wasmErr);
          });
        });
    }

    if (ext === 'wav') {
      try {
        return Promise.resolve(decodeWavBytes(uint8));
      } catch (wavErr) {
        return decodeWithWebAudio(uint8, audioContext).catch(function () {
          return tryFfmpegFallback(wavErr);
        });
      }
    }

    if (ext === 'aif' || ext === 'aiff') {
      try {
        return Promise.resolve(decodeAiffBytes(uint8));
      } catch (aiffErr) {
        return decodeWithWebAudio(uint8, audioContext).catch(function () {
          return tryFfmpegFallback(aiffErr);
        });
      }
    }

    return decodeWithWebAudio(uint8, audioContext).catch(function (webErr) {
      return decodeMp3Bytes(uint8).catch(function () {
        return tryFfmpegFallback(webErr);
      });
    });
  }

  function computeWaveformPeaks(channels, bins) {
    if (!channels || !channels.length || !channels[0].length) {
      return { min: new Float32Array(0), max: new Float32Array(0) };
    }
    var length = channels[0].length;
    var count = Math.max(1, Math.min(bins || 1000, length));
    var minArr = new Float32Array(count);
    var maxArr = new Float32Array(count);
    var numCh = channels.length;

    for (var x = 0; x < count; x++) {
      var start = Math.floor((x * length) / count);
      var end = Math.max(start + 1, Math.floor(((x + 1) * length) / count));
      var lo = 1;
      var hi = -1;
      for (var i = start; i < end; i++) {
        var sum = 0;
        for (var c = 0; c < numCh; c++) {
          sum += channels[c][i] || 0;
        }
        var sample = sum / numCh;
        if (sample < lo) lo = sample;
        if (sample > hi) hi = sample;
      }
      minArr[x] = lo;
      maxArr[x] = hi;
    }

    return { min: minArr, max: maxArr };
  }

  function computeReverbTailSeconds(reverbStrength) {
    var strength = Math.max(0, Math.min(100, Number(reverbStrength) || 0));
    if (strength <= 0) return 0;
    var s = strength / 100;
    return 0.4 + 4.2 * Math.pow(s, 1.15);
  }

  function applySmoothStereoLimiter(outChannels, totalFrames, rate, threshold) {
    var chCount = outChannels.length;
    if (!chCount || totalFrames <= 0) return;
    var ceiling = threshold || 0.96;

    var maxPeak = 0;
    for (var i = 0; i < totalFrames; i++) {
      for (var c = 0; c < chCount; c++) {
        var v = Math.abs(outChannels[c][i]);
        if (v > maxPeak) maxPeak = v;
      }
    }
    if (maxPeak <= ceiling) return;

    // Lookahead envelope peak limiter (zero sample-by-sample waveshaping / white-noise distortion)
    var lookahead = Math.min(totalFrames - 1, Math.max(1, Math.round(0.005 * rate)));
    var releaseCoeff = Math.exp(-1 / Math.max(1, 0.090 * rate));
    var attackCoeff = Math.exp(-1 / Math.max(1, 0.0018 * rate));

    var desiredGain = new Float32Array(totalFrames);
    for (var idx = 0; idx < totalFrames; idx++) {
      var peak = 0;
      for (var ch = 0; ch < chCount; ch++) {
        var av = Math.abs(outChannels[ch][idx]);
        if (av > peak) peak = av;
      }
      desiredGain[idx] = peak > ceiling ? (ceiling / peak) : 1.0;
    }

    // Backward lookahead ramp so gain smoothly anticipates upcoming peaks
    var lookMin = 1.0;
    for (var b = totalFrames - 1; b >= 0; b--) {
      if (desiredGain[b] < lookMin) {
        lookMin = desiredGain[b];
      } else {
        lookMin = desiredGain[b] + (lookMin - desiredGain[b]) * attackCoeff;
      }
      var aheadIdx = Math.max(0, b - lookahead);
      if (lookMin < desiredGain[aheadIdx]) {
        desiredGain[aheadIdx] = lookMin;
      }
    }

    // Forward smooth attack/release envelope
    var env = desiredGain[0];
    for (var f = 0; f < totalFrames; f++) {
      var target = desiredGain[f];
      if (target < env) {
        env = target + (env - target) * attackCoeff;
      } else {
        env = target + (env - target) * releaseCoeff;
      }
      var g = Math.min(1.0, env, target);
      for (var c2 = 0; c2 < chCount; c2++) {
        outChannels[c2][f] *= g;
      }
    }
  }

  function renderEditedAudio(decoded, fromSec, toSec, gainDb, reverbStrength) {
    if (!decoded || !decoded.channels || !decoded.channels.length) {
      throw new Error('No decoded PCM audio available to process.');
    }
    var rate = decoded.sampleRate;
    var totalInputFrames = decoded.length;
    var start = Math.max(0, Math.min(totalInputFrames - 1, Math.floor((Number(fromSec) || 0) * rate)));
    var endRaw = (toSec === null || toSec === undefined || toSec === '')
      ? decoded.duration
      : Number(toSec);
    var end = Math.max(0, Math.min(totalInputFrames, Math.floor(endRaw * rate)));
    if (end <= start) {
      throw new Error('Trim out point must be greater than the in point.');
    }

    var dryFrames = end - start;
    var channels = decoded.numberOfChannels;
    var gain = Math.pow(10, (Number(gainDb) || 0) / 20);
    var strength = Math.max(0, Math.min(100, Number(reverbStrength) || 0));

    if (strength <= 0) {
      var directChannels = [];
      for (var c0 = 0; c0 < channels; c0++) {
        var src0 = decoded.channels[c0];
        var dst0 = new Float32Array(dryFrames);
        for (var i0 = 0; i0 < dryFrames; i0++) {
          dst0[i0] = (src0[start + i0] || 0) * gain;
        }
        directChannels.push(dst0);
      }
      applySmoothStereoLimiter(directChannels, dryFrames, rate, 0.98);
      return {
        sampleRate: rate,
        numberOfChannels: channels,
        length: dryFrames,
        duration: dryFrames / rate,
        dryDuration: dryFrames / rate,
        tailDuration: 0,
        channels: directChannels
      };
    }

    var tailSec = computeReverbTailSeconds(strength);
    var tailFrames = Math.max(1, Math.round(tailSec * rate));
    var totalFrames = dryFrames + tailFrames;
    var s = strength / 100;
    var rateScale = rate / 44100;

    // Prime-spaced delay tunings scaled to sample rate
    var baseCombs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
    var baseAllpasses = [556, 441, 341, 225];
    var stereoSpread = Math.round(29 * rateScale);

    // Warm air-absorption damping inside comb loops (prevents HF hiss buildup)
    var damp = 0.42 + 0.08 * (1 - s);
    var dampInv = 1 - damp;

    // Musical wet/dry balance keeping original clarity intact
    var wetMix = 0.12 + 0.56 * Math.pow(s, 0.85);
    var dryMix = 1.0 - 0.18 * s;

    // Pre-delay separates dry attack from reverb bloom (6ms .. 18ms)
    var preDelaySamples = Math.max(1, Math.round((0.006 + 0.012 * s) * rate));
    var preDelayBufSize = preDelaySamples + 2;

    // Gentle tank input conditioning: HPF ~95 Hz (removes sub mud), LPF ~7200 Hz (removes sibilant white-noise sheen)
    var hpAlpha = Math.exp(-2 * Math.PI * 95 / rate);
    var lpAlpha = 1 - Math.exp(-2 * Math.PI * 7200 / rate);

    // Early reflection tap delays in samples
    var erDelays = [
      Math.max(1, Math.round(0.011 * rate)),
      Math.max(1, Math.round(0.019 * rate)),
      Math.max(1, Math.round(0.029 * rate)),
      Math.max(1, Math.round(0.043 * rate))
    ];
    var erGains = [0.16, -0.13, 0.10, -0.07];
    var maxErDelay = erDelays[erDelays.length - 1] + 16;
    var erLpAlpha = 1 - Math.exp(-2 * Math.PI * 5800 / rate);

    // Subtle slow modulation on 4 combs eliminates metallic comb ringing
    var lfoRates = [0.37, 0.53, 0.41, 0.61];
    var lfoDepthSamples = 3.5 * rateScale;

    // Short 2ms micro-ramp at the crop boundary to avoid hard step click feeding the reverb tank
    var cropRampSamples = Math.min(dryFrames, Math.max(1, Math.round(0.002 * rate)));
    var tailFadeSamples = Math.min(tailFrames, Math.max(1, Math.round(0.045 * rate)));

    var outChannels = [];
    for (var ch = 0; ch < channels; ch++) {
      var src = decoded.channels[ch];
      var out = new Float32Array(totalFrames);
      var spread = (ch % 2 === 1) ? stereoSpread : 0;

      // Initialize 8 damped comb filters with matched RT60 decay and RMS-normalized input gain
      var combs = [];
      for (var k = 0; k < baseCombs.length; k++) {
        var modPad = k < 4 ? Math.ceil(lfoDepthSamples) + 4 : 0;
        var baseLen = Math.max(16, Math.round(baseCombs[k] * rateScale) + spread);
        var bufLen = baseLen + modPad + 2;
        var delaySec = baseLen / rate;
        var fb = Math.min(0.972, Math.pow(0.001, delaySec / tailSec));
        var normIn = Math.sqrt(Math.max(0.02, 1 - fb * fb)) / Math.sqrt(baseCombs.length);
        combs.push({
          buf: new Float32Array(bufLen),
          bufLen: bufLen,
          baseLen: baseLen,
          idx: 0,
          filterStore: 0,
          fb: fb,
          normIn: normIn,
          modulated: k < 4,
          lfoPhase: (k * 1.17) + (ch * 1.57),
          lfoInc: k < 4 ? (2 * Math.PI * lfoRates[k] / rate) : 0
        });
      }

      // Initialize 4 series TRUE unity-gain Schroeder allpass diffusers (|H(w)| === 1.0)
      var allpasses = [];
      for (var a = 0; a < baseAllpasses.length; a++) {
        var apLen = Math.max(12, Math.round(baseAllpasses[a] * rateScale) + spread);
        allpasses.push({
          buf: new Float32Array(apLen),
          len: apLen,
          idx: 0
        });
      }

      var preBuf = new Float32Array(preDelayBufSize);
      var preIdx = 0;
      var erBuf = new Float32Array(maxErDelay);
      var erIdx = 0;
      var hpPrevIn = 0;
      var hpPrevOut = 0;
      var lpState = 0;
      var erLpState = 0;

      for (var i = 0; i < totalFrames; i++) {
        var dry = 0;
        var tankDry = 0;
        if (i < dryFrames) {
          dry = (src[start + i] || 0) * gain;
          tankDry = dry;
          if (i >= dryFrames - cropRampSamples) {
            var rem = dryFrames - i;
            tankDry *= rem / cropRampSamples;
          }
        }

        // Input conditioning: HPF + LPF (prevents bass mud and HF sibilance noise)
        var hpOut = hpAlpha * (hpPrevOut + tankDry - hpPrevIn);
        hpPrevIn = tankDry;
        hpPrevOut = Math.abs(hpOut) < 1e-20 ? 0 : hpOut;
        lpState = lpState + lpAlpha * (hpPrevOut - lpState);
        var conditioned = Math.abs(lpState) < 1e-20 ? 0 : lpState;

        // Early reflections on conditioned signal
        erBuf[erIdx] = conditioned;
        var erOut = 0;
        for (var e = 0; e < erDelays.length; e++) {
          var tapPos = erIdx - erDelays[e] - (ch % 2) * 5;
          if (tapPos < 0) tapPos += maxErDelay;
          erOut += erBuf[tapPos] * erGains[e];
        }
        erIdx = (erIdx + 1) % maxErDelay;
        erLpState = erLpState + erLpAlpha * (erOut - erLpState);
        erOut = Math.abs(erLpState) < 1e-20 ? 0 : erLpState;

        // Pre-delay into late reverb tank
        preBuf[preIdx] = conditioned;
        var preReadPos = preIdx - preDelaySamples;
        if (preReadPos < 0) preReadPos += preDelayBufSize;
        var tankInput = preBuf[preReadPos];
        preIdx = (preIdx + 1) % preDelayBufSize;

        // 8 parallel RMS-normalized low-pass damped comb filters
        var combSum = 0;
        for (var cIdx = 0; cIdx < combs.length; cIdx++) {
          var comb = combs[cIdx];
          var bufOut;
          if (comb.modulated) {
            comb.lfoPhase += comb.lfoInc;
            if (comb.lfoPhase > 6.283185307179586) comb.lfoPhase -= 6.283185307179586;
            var delaySamps = comb.baseLen + Math.sin(comb.lfoPhase) * lfoDepthSamples;
            var readPosF = comb.idx - delaySamps;
            while (readPosF < 0) readPosF += comb.bufLen;
            var r0 = Math.floor(readPosF) % comb.bufLen;
            var r1 = (r0 + 1) % comb.bufLen;
            var frac = readPosF - Math.floor(readPosF);
            bufOut = comb.buf[r0] * (1 - frac) + comb.buf[r1] * frac;
          } else {
            var readPos = comb.idx - comb.baseLen;
            if (readPos < 0) readPos += comb.bufLen;
            bufOut = comb.buf[readPos];
          }

          comb.filterStore = bufOut * dampInv + comb.filterStore * damp;
          if (Math.abs(comb.filterStore) < 1e-20) comb.filterStore = 0;

          var nextVal = tankInput * comb.normIn + comb.filterStore * comb.fb;
          comb.buf[comb.idx] = Math.abs(nextVal) < 1e-20 ? 0 : nextVal;
          comb.idx++;
          if (comb.idx >= comb.bufLen) comb.idx = 0;
          combSum += bufOut;
        }

        // 4 series true unity-gain Schroeder allpass diffusers: H(z) = (g + z^-D)/(1 + g*z^-D), |H| == 1
        var apOut = combSum;
        for (var apIdx = 0; apIdx < allpasses.length; apIdx++) {
          var ap = allpasses[apIdx];
          var apBufOut = ap.buf[ap.idx];
          var v = apOut - 0.5 * apBufOut;
          apOut = apBufOut + 0.5 * v;
          ap.buf[ap.idx] = Math.abs(v) < 1e-20 ? 0 : v;
          ap.idx++;
          if (ap.idx >= ap.len) ap.idx = 0;
        }

        var wet = apOut * 0.55 + erOut * 0.40;
        var mixed = dry * dryMix + wet * wetMix;

        if (i >= totalFrames - tailFadeSamples) {
          var fadeRatio = (totalFrames - i) / tailFadeSamples;
          mixed *= 0.5 * (1 - Math.cos(Math.PI * fadeRatio));
        }

        out[i] = mixed;
      }

      outChannels.push(out);
    }

    applySmoothStereoLimiter(outChannels, totalFrames, rate, 0.96);

    return {
      sampleRate: rate,
      numberOfChannels: channels,
      length: totalFrames,
      duration: totalFrames / rate,
      dryDuration: dryFrames / rate,
      tailDuration: tailFrames / rate,
      channels: outChannels
    };
  }

  function encodeWavPcm16(decoded, fromSec, toSec, gainDb, reverbStrength) {
    var rendered = renderEditedAudio(decoded, fromSec, toSec, gainDb, reverbStrength);
    var rate = rendered.sampleRate;
    var frames = rendered.length;
    var channels = rendered.numberOfChannels;
    var bytesPerSample = 2;
    var dataSize = frames * channels * bytesPerSample;
    var ab = new ArrayBuffer(44 + dataSize);
    var view = new DataView(ab);

    function writeStr(offset, text) {
      for (var i = 0; i < text.length; i++) {
        view.setUint8(offset + i, text.charCodeAt(i));
      }
    }

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * channels * bytesPerSample, true);
    view.setUint16(32, channels * bytesPerSample, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    var offset = 44;
    for (var i = 0; i < frames; i++) {
      for (var c = 0; c < channels; c++) {
        var s = rendered.channels[c][i] || 0;
        if (s > 1) s = 1;
        else if (s < -1) s = -1;
        view.setInt16(offset, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
        offset += 2;
      }
    }

    return new Uint8Array(ab);
  }

  function createSilentWavBytes(durationSec, sampleRate) {
    var rate = sampleRate || 44100;
    var frames = Math.max(64, Math.round((Number(durationSec) || 0.05) * rate));
    var dataSize = frames * 2;
    var ab = new ArrayBuffer(44 + dataSize);
    var view = new DataView(ab);
    function writeStr(offset, text) {
      for (var i = 0; i < text.length; i++) {
        view.setUint8(offset + i, text.charCodeAt(i));
      }
    }
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);
    return new Uint8Array(ab);
  }

  function toAudioBuffer(audioContext, decoded) {
    if (!audioContext || !decoded) return null;
    var buf = audioContext.createBuffer(decoded.numberOfChannels, decoded.length, decoded.sampleRate);
    for (var c = 0; c < decoded.numberOfChannels; c++) {
      if (typeof buf.copyToChannel === 'function') {
        buf.copyToChannel(decoded.channels[c], c, 0);
      } else {
        buf.getChannelData(c).set(decoded.channels[c]);
      }
    }
    return buf;
  }

  var api = {
    decodeWavBytes: decodeWavBytes,
    decodeAiffBytes: decodeAiffBytes,
    decodeMp3Bytes: decodeMp3Bytes,
    decodeWithWebAudio: decodeWithWebAudio,
    decodeWithFfmpeg: decodeWithFfmpeg,
    decodeAudioFile: decodeAudioFile,
    computeWaveformPeaks: computeWaveformPeaks,
    computeReverbTailSeconds: computeReverbTailSeconds,
    renderEditedAudio: renderEditedAudio,
    encodeWavPcm16: encodeWavPcm16,
    createSilentWavBytes: createSilentWavBytes,
    toAudioBuffer: toAudioBuffer
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.AdabEditsAudioDecoder = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

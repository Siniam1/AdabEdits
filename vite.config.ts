import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {spawn, spawnSync} from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

interface PreviewConvertJob {
  id: string;
  proc: ReturnType<typeof spawn> | null;
  progress: number;
  speed: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  error: string;
  outputPath: string;
  outputFileName: string;
  outputSize: number;
  durationSec: number;
}

function previewConverterMiddleware(): Plugin {
  const jobs = new Map<string, PreviewConvertJob>();
  const uploadDir = path.join(os.tmpdir(), 'adabedits_preview_uploads');
  const defaultOutDir = path.join(os.tmpdir(), 'adabedits_preview_converted');
  fs.mkdirSync(uploadDir, {recursive: true});
  fs.mkdirSync(defaultOutDir, {recursive: true});

  function sendJson(res: any, code: number, data: unknown) {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(data));
  }

  function readBodyBuffer(req: any): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  function sanitizeBase(name: string) {
    return (
      String(name || 'converted')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 100) || 'converted'
    );
  }

  function uniqueOutputPath(outDir: string, baseName: string, ext: string, srcPath?: string) {
    fs.mkdirSync(outDir, {recursive: true});
    const cleanExt = ext.replace(/^\./, '').toLowerCase();
    const safeBase = sanitizeBase(baseName);
    let candidate = path.join(outDir, `${safeBase}.${cleanExt}`);
    let idx = 1;
    while (
      fs.existsSync(candidate) ||
      (srcPath && path.resolve(candidate).toLowerCase() === path.resolve(srcPath).toLowerCase())
    ) {
      candidate = path.join(outDir, `${safeBase} (${idx}).${cleanExt}`);
      idx++;
    }
    return candidate;
  }

  function buildArgsFromSettings(inputPath: string, outputPath: string, cfg: any) {
    const args = ['-hide_banner', '-y', '-i', inputPath];
    const isVideoOut = !!cfg.isVideo;

    if (!isVideoOut) {
      args.push('-vn');
    } else {
      if (cfg.videoCodec) args.push('-c:v', String(cfg.videoCodec));
      const vfParts: string[] = [];
      if (cfg.resolution && cfg.resolution !== 'source') {
        const parts = String(cfg.resolution).split('x');
        if (parts.length === 2) {
          const w = parseInt(parts[0], 10);
          const h = parseInt(parts[1], 10);
          if (w > 0 && h > 0) {
            vfParts.push(
              `scale=w=${w}:h=${h}:force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2`
            );
          }
        }
      } else {
        vfParts.push('scale=ceil(iw/2)*2:ceil(ih/2)*2');
      }
      if (vfParts.length) args.push('-vf', vfParts.join(','));
      if (cfg.fps && cfg.fps !== 'source') {
        args.push('-r', String(cfg.fps));
      }
      if (cfg.videoCodec === 'libx264' || cfg.videoCodec === 'libx265') {
        const crfMap: Record<string, string> = {high: '18', balanced: '23', compact: '28'};
        args.push('-crf', crfMap[String(cfg.quality || 'balanced')] || '23');
        args.push('-pix_fmt', 'yuv420p');
      } else if (cfg.videoCodec === 'libvpx-vp9' || cfg.videoCodec === 'libvpx') {
        const crfMap: Record<string, string> = {high: '24', balanced: '31', compact: '37'};
        args.push('-crf', crfMap[String(cfg.quality || 'balanced')] || '31', '-b:v', '0', '-pix_fmt', 'yuv420p');
        if (cfg.videoCodec === 'libvpx-vp9') {
          args.push('-deadline', 'good', '-cpu-used', '4', '-row-mt', '1');
        }
      } else if (cfg.videoCodec === 'prores_ks' || cfg.videoCodec === 'prores') {
        args.push('-profile:v', '2');
      } else if (cfg.videoCodec === 'wmv2' || cfg.videoCodec === 'mpeg4' || cfg.videoCodec === 'libxvid' || cfg.videoCodec === 'msmpeg4') {
        const vbMap: Record<string, string> = {high: '10M', balanced: '5M', compact: '2M'};
        args.push('-b:v', vbMap[String(cfg.quality || 'balanced')] || '5M');
      }
      if (cfg.format === 'mp4' || cfg.format === 'mov') {
        args.push('-movflags', '+faststart');
      }
    }

    if (cfg.audioCodec) {
      args.push('-c:a', String(cfg.audioCodec));
    }
    const lossless = ['pcm_s16le', 'pcm_s24le', 'pcm_f32le', 'pcm_s16be', 'pcm_s24be', 'flac', 'alac'].includes(
      String(cfg.audioCodec || '')
    );
    if (!lossless && cfg.audioBitrate) {
      args.push('-b:a', String(cfg.audioBitrate));
    }
    if (cfg.format === 'flac' && cfg.compressionLevel !== undefined) {
      args.push('-compression_level', String(cfg.compressionLevel));
    }
    if (cfg.sampleRate && cfg.sampleRate !== 'source') {
      args.push('-ar', String(cfg.sampleRate));
    }
    if (cfg.channels && cfg.channels !== 'source') {
      args.push('-ac', String(cfg.channels));
    }

    if (cfg.muxer) {
      args.push('-f', String(cfg.muxer));
    }
    args.push('-progress', 'pipe:1', '-nostats', outputPath);
    return args;
  }

  return {
    name: 'adabedits-converter-preview-api',
    configureServer(server) {
      server.middlewares.use('/api/converter', async (req: any, res: any, next: any) => {
        const urlObj = new URL(req.url || '/', 'http://localhost');
        const pathname = urlObj.pathname;

        try {
          if (pathname === '/capabilities' && req.method === 'GET') {
            const muxRes = spawnSync('ffmpeg', ['-hide_banner', '-muxers'], {encoding: 'utf8'});
            const encRes = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], {encoding: 'utf8'});
            const probeRes = spawnSync('ffprobe', ['-version'], {encoding: 'utf8'});
            if (muxRes.error) {
              return sendJson(res, 200, {
                available: false,
                error: muxRes.error.message,
                defaultOutputDir: defaultOutDir,
                muxers: [],
                encoders: []
              });
            }
            const muxers: string[] = [];
            for (const line of String(muxRes.stdout || '').split(/\r?\n/)) {
              const m = line.match(/^\s*D?E\s+([^\s=]+)/);
              if (m) muxers.push(m[1]);
            }
            const encoders: string[] = [];
            for (const line of String(encRes.stdout || '').split(/\r?\n/)) {
              const m = line.match(/^\s*[AVS][F\.][S\.][X\.][B\.][D\.]\s+([^\s]+)/);
              if (m) encoders.push(m[1]);
            }
            return sendJson(res, 200, {
              available: true,
              ffmpegBin: 'ffmpeg',
              ffprobeAvailable: !probeRes.error && probeRes.status === 0,
              defaultOutputDir: defaultOutDir,
              muxers,
              encoders
            });
          }

          if (pathname === '/probe' && req.method === 'POST') {
            const rawName = decodeURIComponent(String(req.headers['x-filename'] || 'media.bin'));
            const safeName = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${path.basename(rawName)}`;
            fs.mkdirSync(uploadDir, {recursive: true});
            const tmpPath = path.join(uploadDir, safeName);
            const buf = await readBodyBuffer(req);
            fs.writeFileSync(tmpPath, buf);
            const pr = spawnSync(
              'ffprobe',
              ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', tmpPath],
              {encoding: 'utf8'}
            );
            let parsed: any = null;
            try {
              parsed = JSON.parse(pr.stdout || '{}');
            } catch {
              parsed = {};
            }
            return sendJson(res, 200, {ok: pr.status === 0, tempPath: tmpPath, size: buf.length, probe: parsed});
          }

          if (pathname === '/convert' && req.method === 'POST') {
            const settingsHeader = String(req.headers['x-settings'] || '{}');
            const cfg = JSON.parse(decodeURIComponent(settingsHeader));
            const rawName = decodeURIComponent(String(req.headers['x-filename'] || 'media.bin'));
            let inputPath = cfg.tempPath && fs.existsSync(cfg.tempPath) ? String(cfg.tempPath) : '';
            if (!inputPath) {
              const buf = await readBodyBuffer(req);
              if (buf.length > 0) {
                fs.mkdirSync(uploadDir, {recursive: true});
                inputPath = path.join(
                  uploadDir,
                  `${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${path.basename(rawName)}`
                );
                fs.writeFileSync(inputPath, buf);
              }
            } else {
              // drain body if empty/unused
              await readBodyBuffer(req);
            }

            if (!inputPath || !fs.existsSync(inputPath)) {
              return sendJson(res, 400, {ok: false, error: 'Source file missing for conversion.'});
            }

            const outDir = cfg.outputDir ? String(cfg.outputDir) : defaultOutDir;
            const baseName = path.basename(rawName, path.extname(rawName));
            const outputPath = uniqueOutputPath(outDir, baseName, String(cfg.ext || cfg.format || 'mp3'), inputPath);
            const jobId = crypto.randomBytes(6).toString('hex');
            const totalDurationSec = Math.max(0.05, Number(cfg.durationSec) || 0);
            const ffArgs = buildArgsFromSettings(inputPath, outputPath, cfg);

            const job: PreviewConvertJob = {
              id: jobId,
              proc: null,
              progress: 1,
              speed: '',
              status: 'running',
              error: '',
              outputPath,
              outputFileName: path.basename(outputPath),
              outputSize: 0,
              durationSec: totalDurationSec
            };

            const proc = spawn('ffmpeg', ffArgs);
            job.proc = proc;
            jobs.set(jobId, job);

            let stderrTail = '';
            proc.stdout.on('data', (chunk: Buffer) => {
              const txt = chunk.toString();
              const usMatch = txt.match(/out_time_us=(\d+)/);
              const spdMatch = txt.match(/speed=\s*([^\s]+)/);
              if (spdMatch) job.speed = spdMatch[1];
              if (usMatch && job.durationSec > 0) {
                const sec = parseInt(usMatch[1], 10) / 1_000_000;
                job.progress = Math.min(99, Math.max(1, Math.round((sec / job.durationSec) * 100)));
              }
              if (/progress=end/.test(txt)) {
                job.progress = 99;
              }
            });

            proc.stderr.on('data', (chunk: Buffer) => {
              const s = chunk.toString();
              stderrTail = (stderrTail + s).slice(-2500);
              if (!cfg.durationSec) {
                const dm = s.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
                if (dm) {
                  job.durationSec =
                    parseInt(dm[1], 10) * 3600 + parseInt(dm[2], 10) * 60 + parseFloat(dm[3]);
                }
              }
            });

            proc.on('error', (err) => {
              job.proc = null;
              if (job.status !== 'cancelled') {
                job.status = 'failed';
                job.error = err.message;
              }
            });

            proc.on('close', (code) => {
              job.proc = null;
              if (job.status === 'cancelled') {
                try {
                  if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
                } catch {}
                return;
              }
              if (code === 0 && fs.existsSync(outputPath)) {
                job.status = 'completed';
                job.progress = 100;
                job.outputSize = fs.statSync(outputPath).size;
              } else {
                job.status = 'failed';
                job.error = stderrTail.trim().split(/\r?\n/).slice(-3).join(' | ') || `ffmpeg exited with code ${code}`;
                try {
                  if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
                } catch {}
              }
            });

            return sendJson(res, 200, {ok: true, jobId, outputPath, outputFileName: job.outputFileName});
          }

          if (pathname === '/status' && req.method === 'GET') {
            const jobId = String(urlObj.searchParams.get('jobId') || '');
            const job = jobs.get(jobId);
            if (!job) return sendJson(res, 404, {ok: false, error: 'Job not found'});
            return sendJson(res, 200, {
              ok: true,
              status: job.status,
              progress: job.progress,
              speed: job.speed,
              error: job.error,
              outputPath: job.outputPath,
              outputFileName: job.outputFileName,
              outputSize: job.outputSize
            });
          }

          if (pathname === '/cancel' && req.method === 'POST') {
            const jobId = String(urlObj.searchParams.get('jobId') || '');
            const job = jobs.get(jobId);
            if (job) {
              job.status = 'cancelled';
              if (job.proc) {
                try {
                  job.proc.kill('SIGKILL');
                } catch {}
              }
            }
            return sendJson(res, 200, {ok: true});
          }

          if (pathname === '/check-dir' && req.method === 'POST') {
            const raw = await readBodyBuffer(req);
            const body = JSON.parse(raw.toString() || '{}');
            const dirPath = String(body.dir || '').trim() || defaultOutDir;
            fs.mkdirSync(dirPath, {recursive: true});
            return sendJson(res, 200, {ok: true, dir: dirPath, path: dirPath});
          }

          if (pathname === '/file' && (req.method === 'GET' || req.method === 'HEAD')) {
            const filePath = String(urlObj.searchParams.get('path') || '');
            if (!filePath || !fs.existsSync(filePath)) {
              res.statusCode = 404;
              res.end('File not found');
              return;
            }
            const ext = path.extname(filePath).toLowerCase();
            const mimeMap: Record<string, string> = {
              '.mp3': 'audio/mpeg',
              '.wav': 'audio/wav',
              '.flac': 'audio/flac',
              '.aac': 'audio/aac',
              '.m4a': 'audio/mp4',
              '.ogg': 'audio/ogg',
              '.opus': 'audio/opus',
              '.aiff': 'audio/aiff',
              '.mp4': 'video/mp4',
              '.mov': 'video/quicktime',
              '.mkv': 'video/x-matroska',
              '.avi': 'video/x-msvideo',
              '.webm': 'video/webm',
              '.wmv': 'video/x-ms-wmv'
            };
            const st = fs.statSync(filePath);
            res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
            res.setHeader('Content-Length', String(st.size));
            if (req.method === 'HEAD') {
              res.statusCode = 200;
              res.end();
              return;
            }
            fs.createReadStream(filePath).pipe(res);
            return;
          }

          next();
        } catch (err: any) {
          sendJson(res, 500, {ok: false, error: err?.message || 'Internal converter API error'});
        }
      });
    }
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      previewConverterMiddleware(),
      // Copies CEP extension directories and src/assets into dist/ on build.
      {
        name: 'copy-cep-and-unbundled-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          if (!fs.existsSync(distDir)) return;
          for (const folder of ['src/assets', 'css', 'js', 'jsx', 'CSXS', 'bin']) {
            const srcPath = path.resolve(__dirname, folder);
            const destPath = path.resolve(distDir, folder);
            if (fs.existsSync(srcPath)) {
              fs.cpSync(srcPath, destPath, {recursive: true, force: true});
            }
          }
          const licSrc = path.resolve(__dirname, 'THIRD_PARTY_LICENSES.txt');
          if (fs.existsSync(licSrc)) {
            fs.copyFileSync(licSrc, path.resolve(distDir, 'THIRD_PARTY_LICENSES.txt'));
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

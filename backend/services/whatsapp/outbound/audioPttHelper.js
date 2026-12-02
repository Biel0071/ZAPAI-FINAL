'use strict';

const fs = require('fs/promises');
const fsSync = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { toMediaPayload, resolveLocalMediaDiskPath } = require('../media/payload');

const execFileAsync = promisify(execFile);

const DEFAULT_CACHE_DIR = path.join(__dirname, '..', '..', '..', 'storage', 'media', 'ptt_cache');

function resolveFfmpegBinary() {
  if (process.env.FFMPEG_PATH) {
    return process.env.FFMPEG_PATH;
  }
  try {
    const staticBin = require('ffmpeg-static');
    if (staticBin) return staticBin;
  } catch {
    // fallback to system PATH
  }
  return 'ffmpeg';
}

function isOggOpusBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 36) return false;
  if (buf.subarray(0, 4).toString('ascii') !== 'OggS') return false;
  return buf.subarray(0, Math.min(buf.length, 512)).includes(Buffer.from('OpusHead'));
}

function computeWaveformFromPcm(pcmBuffer) {
  const sampleCount = Math.floor((pcmBuffer?.length || 0) / 2);
  const seconds = Math.max(1, Math.round(sampleCount / 8000));
  const bars = 64;
  const waveform = new Uint8Array(bars);
  if (sampleCount <= 0) {
    return { waveform, seconds: 1 };
  }

  const blockSize = Math.max(1, Math.floor(sampleCount / bars));
  const rawLevels = new Array(bars).fill(0);
  for (let i = 0; i < bars; i++) {
    const startSample = i * blockSize;
    if (startSample >= sampleCount) break;
    const endSample = Math.min(sampleCount, startSample + blockSize);
    let sum = 0;
    let count = 0;
    for (let s = startSample; s < endSample; s++) {
      sum += Math.abs(pcmBuffer.readInt16LE(s * 2));
      count++;
    }
    rawLevels[i] = count > 0 ? sum / count : 0;
  }

  const peak = Math.max(...rawLevels, 0);
  const scale = peak > 0 ? 100 / peak : 0;
  for (let i = 0; i < bars; i++) {
    waveform[i] = Math.max(0, Math.min(100, Math.round(rawLevels[i] * scale)));
  }

  return { waveform, seconds };
}

function sha256(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

async function readCacheEntry(cacheDir, cacheKey) {
  const oggPath = path.join(cacheDir, `${cacheKey}.ogg`);
  const metaPath = path.join(cacheDir, `${cacheKey}.meta.json`);
  try {
    const [oggBuf, metaRaw] = await Promise.all([
      fs.readFile(oggPath),
      fs.readFile(metaPath, 'utf8'),
    ]);
    const meta = JSON.parse(metaRaw);
    return {
      payload: oggBuf,
      mimetype: 'audio/ogg; codecs=opus',
      seconds: typeof meta.seconds === 'number' ? meta.seconds : undefined,
      waveform: Array.isArray(meta.waveform) && meta.waveform.length === 64
        ? Uint8Array.from(meta.waveform)
        : undefined,
      transcoded: true,
      fromCache: true,
    };
  } catch {
    return null;
  }
}

async function preparePttAudio(audioInput, { cacheDir = DEFAULT_CACHE_DIR } = {}) {
  let buf = null;
  let cacheKey = null;

  if (Buffer.isBuffer(audioInput)) {
    buf = audioInput;
    cacheKey = sha256(buf);
  } else {
    const diskPath = resolveLocalMediaDiskPath(audioInput);
    if (diskPath) {
      try {
        const stat = fsSync.statSync(diskPath);
        cacheKey = sha256(`${diskPath}|${stat.size}|${stat.mtimeMs}`);
        const cached = await readCacheEntry(cacheDir, cacheKey);
        if (cached) return cached;
        buf = await fs.readFile(diskPath);
      } catch {
        // fall through to toMediaPayload
      }
    }

    if (!buf) {
      const rawPayload = toMediaPayload(audioInput);
      if (Buffer.isBuffer(rawPayload)) {
        buf = rawPayload;
        cacheKey = sha256(buf);
      } else {
        return {
          payload: rawPayload,
          mimetype: 'audio/ogg; codecs=opus',
          seconds: undefined,
          waveform: undefined,
          transcoded: false,
        };
      }
    }
  }

  const cached = await readCacheEntry(cacheDir, cacheKey);
  if (cached) return cached;

  await fs.mkdir(cacheDir, { recursive: true });
  const ffmpegBin = resolveFfmpegBinary();
  const tmpId = crypto.randomUUID();
  const tmpIn = path.join(cacheDir, `tmp_${tmpId}.bin`);
  const tmpOut = path.join(cacheDir, `tmp_${tmpId}.ogg`);
  const finalOggPath = path.join(cacheDir, `${cacheKey}.ogg`);
  const finalMetaPath = path.join(cacheDir, `${cacheKey}.meta.json`);

  try {
    let oggBuf;
    if (isOggOpusBuffer(buf)) {
      oggBuf = buf;
    } else {
      await fs.writeFile(tmpIn, buf);
      await execFileAsync(
        ffmpegBin,
        [
          '-y',
          '-i', tmpIn,
          '-vn',
          '-c:a', 'libopus',
          '-b:a', '32k',
          '-vbr', 'on',
          '-compression_level', '10',
          '-application', 'voip',
          '-ar', '48000',
          '-ac', '1',
          '-f', 'ogg',
          tmpOut,
        ],
        { timeout: 25000 }
      );
      oggBuf = await fs.readFile(tmpOut);
    }

    await fs.writeFile(finalOggPath, oggBuf);

    let seconds;
    let waveform;
    try {
      const { stdout: pcmBuf } = await execFileAsync(
        ffmpegBin,
        ['-y', '-i', finalOggPath, '-f', 's16le', '-ac', '1', '-ar', '8000', 'pipe:1'],
        { encoding: 'buffer', maxBuffer: 25 * 1024 * 1024, timeout: 15000 }
      );
      const computed = computeWaveformFromPcm(pcmBuf);
      seconds = computed.seconds;
      waveform = computed.waveform;
      await fs.writeFile(
        finalMetaPath,
        JSON.stringify({ seconds, waveform: Array.from(waveform) }),
        'utf8'
      );
    } catch (waveErr) {
      console.warn('[AUDIO_PTT] Waveform extraction failed, sending OGG/Opus without waveform:', waveErr?.message || waveErr);
    }

    return {
      payload: oggBuf,
      mimetype: 'audio/ogg; codecs=opus',
      seconds,
      waveform,
      transcoded: true,
      fromCache: false,
    };
  } catch (err) {
    console.warn('[AUDIO_PTT] Failed to transcode audio to OGG/Opus PTT; sending fallback payload:', err?.message || err);
    return {
      payload: buf,
      mimetype: 'audio/ogg; codecs=opus',
      seconds: undefined,
      waveform: undefined,
      transcoded: false,
    };
  } finally {
    await fs.unlink(tmpIn).catch(() => {});
    await fs.unlink(tmpOut).catch(() => {});
  }
}

module.exports = {
  resolveFfmpegBinary,
  isOggOpusBuffer,
  computeWaveformFromPcm,
  preparePttAudio,
};

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const { execFile } = require('child_process');
const aiCredentialVault = require('./aiCredentialVault');
const aiModelRouter = require('./aiModelRouter');
const { resolveFfmpegBinary } = require('./whatsapp/outbound/audioPttHelper');

const PROJECT_ROOT = path.join(__dirname, '..');
const MEDIA_ROOT = path.resolve(PROJECT_ROOT, 'storage', 'media');
const CACHE_DIR = path.join(MEDIA_ROOT, 'audio_cache');
const TEMP_DIR = path.join(MEDIA_ROOT, 'temp_audio');

const IV_LENGTH = 16;

function getEncryptionKey() {
  const rawKey = process.env.ENCRYPTION_KEY || '';
  return crypto.createHash('sha256').update(rawKey).digest();
}

function decrypt(text) {
  if (!text) return '';
  if (!text.includes(':')) {
    return text;
  }
  const currentKey = getEncryptionKey();
  try {
    const parts = text.split(':');
    const iv = Buffer.from(parts.shift(), 'hex');
    const encryptedText = Buffer.from(parts.join(':'), 'hex');
    const decipher = crypto.createDecipheriv('aes-256-cbc', currentKey, iv);
    let decrypted = decipher.update(encryptedText);
    decrypted = Buffer.concat([decrypted, decipher.final()]);
    return decrypted.toString();
  } catch (err) {
    try {
      const legacyKey = crypto.createHash('sha256').update(process.env.JWT_SECRET || 'ZAPFLOW_SECURE_SALT_KEY_2026').digest();
      const parts = text.split(':');
      const iv = Buffer.from(parts.shift(), 'hex');
      const encryptedText = Buffer.from(parts.join(':'), 'hex');
      const decipher = crypto.createDecipheriv('aes-256-cbc', legacyKey, iv);
      let decrypted = decipher.update(encryptedText);
      decrypted = Buffer.concat([decrypted, decipher.final()]);
      return decrypted.toString();
    } catch (legacyErr) {
      return text;
    }
  }
}

async function ensureDirectories() {
  await fs.mkdir(MEDIA_ROOT, { recursive: true }).catch(() => {});
  await fs.mkdir(CACHE_DIR, { recursive: true }).catch(() => {});
  await fs.mkdir(TEMP_DIR, { recursive: true }).catch(() => {});
}

async function getVoiceSettingsFromDb(companyId) {
  const resolvedCompanyId = companyId || 'default';
  try {
    const cred = await aiCredentialVault.resolveEffectiveCredential({
      companyId: resolvedCompanyId,
      providerId: 'api_platform',
    });
    if (!cred?.apiKey) return null;
    return {
      voiceProvider: 'api_platform',
      hasApiKey: true,
      voiceGender: 'female',
      voiceRule: 'always',
    };
  } catch {
    return null;
  }
}

function resolveApiPlatformVoice(customVoiceSettings = {}) {
  const explicitVoice = String(customVoiceSettings?.voiceId || '').trim();
  if (/^(pf_|pm_)/i.test(explicitVoice)) {
    return explicitVoice;
  }
  const gender = String(customVoiceSettings?.voiceGender || '').toLowerCase();
  return gender === 'male' ? 'pm_alex' : 'pf_dora';
}

async function generateVoice({ text, companyId, agentKey, customVoiceSettings }) {
  if (!text || !text.trim()) {
    throw new Error('Text to speech input cannot be empty.');
  }

  const cleanText = text.trim();
  const companyDir = companyId || 'default';
  const resolvedAgentKey = agentKey || customVoiceSettings?.agentKey || '';

  const cred = await aiCredentialVault.resolveEffectiveCredential({
    companyId: companyDir,
    agentKey: resolvedAgentKey,
    providerId: 'api_platform',
  });
  if (!cred?.apiKey) {
    const missingErr = new Error('Chave da API Platform não configurada. Insira sua API Key para ativar o envio de áudio.');
    missingErr.code = 'API_PLATFORM_KEY_REQUIRED';
    missingErr.requiresApiKey = true;
    throw missingErr;
  }

  await ensureDirectories();

  const resolvedVoice = resolveApiPlatformVoice(customVoiceSettings);

  // 1. Check Cache
  const md5 = crypto.createHash('md5').update(`${cleanText}:${resolvedVoice || 'default'}`).digest('hex');
  const cacheOggPath = path.join(CACHE_DIR, `${md5}.ogg`);

  let cacheExists = false;
  try {
    await fs.access(cacheOggPath);
    cacheExists = true;
  } catch {
    cacheExists = false;
  }

  const tenantAudioFolder = path.join(MEDIA_ROOT, companyDir, 'audios');
  await fs.mkdir(tenantAudioFolder, { recursive: true }).catch(() => {});
  const messageId = crypto.randomUUID();
  const destinationOggPath = path.join(tenantAudioFolder, `${Date.now()}-${messageId}.ogg`);

  if (cacheExists) {
    console.log(`[AUDIO_GEN] Cache hit for text hash ${md5}`);
    await fs.copyFile(cacheOggPath, destinationOggPath);
    const relativeUrl = `/media/${companyDir}/audios/${path.basename(destinationOggPath)}`;
    return {
      success: true,
      url: relativeUrl,
      filePath: destinationOggPath,
      fromCache: true,
    };
  }

  // 2. Synthesize solely via API Platform /v1/audio TTS
  const cappedText = cleanText.substring(0, 1000);
  const rootUrl = aiModelRouter.getApiPlatformRootUrl();
  let response;
  try {
    response = await axios.post(
      `${rootUrl}/v1/audio`,
      {
        type: 'tts',
        data: cappedText,
        language: 'pt',
        ...(resolvedVoice ? { voice: resolvedVoice } : {}),
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': cred.apiKey,
          Authorization: `Bearer ${cred.apiKey}`,
        },
        timeout: 30000,
      }
    );
  } catch (apiErr) {
    const status = apiErr?.response?.status;
    if (status === 401 || status === 403) {
      const authErr = new Error('Chave da API Platform inválida ou não autorizada para envio de áudio.');
      authErr.code = 'API_PLATFORM_KEY_REQUIRED';
      authErr.requiresApiKey = true;
      throw authErr;
    }
    throw new Error(`Falha ao gerar áudio na API Platform: ${apiErr?.response?.data?.error?.message || apiErr.message}`);
  }

  const audioBase64 = String(response.data?.result?.audio || response.data?.audio || '').trim();
  if (!audioBase64) {
    throw new Error('API Platform não retornou áudio para o texto informado.');
  }

  const mimeType = String(response.data?.result?.mimeType || response.data?.mimeType || 'audio/wav').toLowerCase();
  const inputExt = mimeType.includes('mpeg') || mimeType.includes('mp3')
    ? 'mp3'
    : (mimeType.includes('ogg') ? 'ogg' : 'wav');
  const tempRawPath = path.join(TEMP_DIR, `${messageId}.${inputExt}`);
  const cleanB64 = audioBase64.replace(/^data:[^;]+;base64,/i, '');
  await fs.writeFile(tempRawPath, Buffer.from(cleanB64, 'base64'));

  // 3. Convert to OGG/Opus PTT note via ffmpeg
  const ffmpegBin = resolveFfmpegBinary();
  console.log(`[AUDIO_GEN] Converting API Platform ${inputExt.toUpperCase()} to OGG/Opus with ffmpeg (${ffmpegBin})`);
  try {
    await new Promise((resolve, reject) => {
      execFile(
        ffmpegBin,
        ['-y', '-i', tempRawPath, '-c:a', 'libopus', '-application', 'voip', cacheOggPath],
        { timeout: 30000 },
        (err, _stdout, stderr) => {
          if (err) {
            console.error('[AUDIO_GEN] ffmpeg conversion failed:', err.message, stderr);
            reject(err);
          } else {
            resolve();
          }
        }
      );
    });
  } finally {
    await fs.unlink(tempRawPath).catch(() => {});
  }

  // Copy to destination
  await fs.copyFile(cacheOggPath, destinationOggPath);

  const relativeUrl = `/media/${companyDir}/audios/${path.basename(destinationOggPath)}`;
  return {
    success: true,
    url: relativeUrl,
    filePath: destinationOggPath,
    fromCache: false,
    provider: 'api_platform',
  };
}

module.exports = {
  generateVoice,
  getVoiceSettingsFromDb,
};

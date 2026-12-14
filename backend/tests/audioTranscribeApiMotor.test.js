'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const axios = require('axios');

function withMockedModules(mocks, fn) {
  const originals = new Map();
  for (const [id, mod] of Object.entries(mocks)) {
    originals.set(id, require.cache[id]);
    if (mod === null) {
      delete require.cache[id];
    } else {
      require.cache[id] = { id, filename: id, loaded: true, exports: mod };
    }
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [id, orig] of originals.entries()) {
        if (orig) require.cache[id] = orig;
        else delete require.cache[id];
      }
    });
}

test('aiController.transcribe resolves missing mediaUrl from messageId via messageRepository and calls API Platform /v1/audio', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zapai-stt-ctrl-'));
  const tmpAudio = path.join(tmpDir, '1797154186381-sample.ogg');
  fs.writeFileSync(tmpAudio, Buffer.from('OggS_REAL_AUDIO_SAMPLE'));

  let updatedCall = null;
  let sttRequest = null;
  const origPost = axios.post;

  axios.post = async (url, body, config) => {
    sttRequest = { url, body, headers: config?.headers };
    return { data: { result: { text: 'Preciso de cem sacos de cimento.' } } };
  };

  try {
    await withMockedModules(
      {
        [require.resolve('../src/data/repositories/messageRepository')]: {
          findById: async (id, companyId) => ({
            id,
            companyId,
            type: 'audio',
            mediaType: 'audio',
            mediaPath: tmpAudio,
            transcription: null,
          }),
          updateMessageAnalysis: async (id, patch, companyId) => {
            updatedCall = { id, patch, companyId };
            return { id, transcription: patch.transcription };
          },
        },
        [require.resolve('../services/aiCredentialVault')]: {
          ...require('../services/aiCredentialVault'),
          resolveEffectiveCredential: async () => ({
            apiKey: 'ap_stt_test_key',
            credentialId: 2,
            scope: 'company',
          }),
          updateCredentialHealth: async () => {},
        },
        [require.resolve('../services/ai.service')]: null,
        [require.resolve('../src/api/controllers/aiController')]: null,
      },
      async () => {
        const aiController = require('../src/api/controllers/aiController');
        let statusCode = 200;
        let jsonBody = null;
        const req = {
          authTenantId: 'default',
          headers: {},
          body: { messageId: 370670 },
          app: { locals: { store: {} } },
        };
        const res = {
          status(code) {
            statusCode = code;
            return this;
          },
          json(payload) {
            jsonBody = payload;
            return this;
          },
        };

        await aiController.transcribe(req, res);

        assert.equal(statusCode, 200);
        assert.equal(jsonBody.text, 'Preciso de cem sacos de cimento.');
        assert.equal(jsonBody.saved, true);
        assert.equal(jsonBody.provider, 'api_platform');
        assert.ok(String(sttRequest?.url || '').endsWith('/v1/audio'));
        assert.equal(sttRequest?.body?.type, 'stt');
        assert.equal(sttRequest?.headers?.['x-api-key'], 'ap_stt_test_key');
        assert.equal(updatedCall?.id, 370670);
        assert.equal(updatedCall?.patch?.transcription, 'Preciso de cem sacos de cimento.');
      }
    );
  } finally {
    axios.post = origPost;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('aiController.transcribe returns persisted transcription immediately without hitting STT engine again', async () => {
  const origPost = axios.post;
  let calledPost = false;
  axios.post = async () => {
    calledPost = true;
    return { data: { text: 'should not be called' } };
  };

  try {
    await withMockedModules(
      {
        [require.resolve('../src/data/repositories/messageRepository')]: {
          findById: async (id) => ({
            id,
            type: 'audio',
            mediaType: 'audio',
            mediaPath: '/media/default/audios/already.ogg',
            transcription: 'Já transcrito anteriormente.',
          }),
          updateMessageAnalysis: async () => null,
        },
        [require.resolve('../src/api/controllers/aiController')]: null,
      },
      async () => {
        const aiController = require('../src/api/controllers/aiController');
        let statusCode = 200;
        let jsonBody = null;
        await aiController.transcribe(
          { authTenantId: 'default', headers: {}, body: { messageId: 370671 }, app: { locals: {} } },
          {
            status(c) { statusCode = c; return this; },
            json(p) { jsonBody = p; return this; },
          }
        );

        assert.equal(statusCode, 200);
        assert.equal(calledPost, false);
        assert.equal(jsonBody.text, 'Já transcrito anteriormente.');
        assert.equal(jsonBody.cached, true);
      }
    );
  } finally {
    axios.post = origPost;
  }
});

test('transcribeAudio decodes URL-encoded file names with ?access= query and calls API Platform STT', async () => {
  const audioDir = path.resolve(__dirname, '..', '..', 'storage', 'media', 'tenant_stt_test', 'audios');
  fs.mkdirSync(audioDir, { recursive: true });
  const encodedDiskFile = path.join(audioDir, 'meu audio teste.ogg');
  fs.writeFileSync(encodedDiskFile, Buffer.from('OggS_URL_ENCODED'));

  const origPost = axios.post;
  let postedBody = null;
  axios.post = async (_url, body) => {
    postedBody = body;
    return { data: { result: { text: 'Áudio decodificado perfeitamente.' } } };
  };

  try {
    await withMockedModules(
      {
        [require.resolve('../services/aiCredentialVault')]: {
          ...require('../services/aiCredentialVault'),
          resolveEffectiveCredential: async () => ({
            apiKey: 'ap_stt_encoded_key',
            credentialId: 2,
            scope: 'company',
          }),
          updateCredentialHealth: async () => {},
        },
        [require.resolve('../services/ai.service')]: null,
      },
      async () => {
        const { transcribeAudio } = require('../services/ai.service');
        const text = await transcribeAudio({
          mediaUrl: '/media/tenant_stt_test/audios/meu%20audio%20teste.ogg?access=sig.123',
          companyId: 'tenant_stt_test',
        });
        assert.equal(text, 'Áudio decodificado perfeitamente.');
        assert.equal(postedBody.type, 'stt');
        assert.equal(postedBody.data, Buffer.from('OggS_URL_ENCODED').toString('base64'));
      }
    );
  } finally {
    axios.post = origPost;
    fs.rmSync(path.resolve(__dirname, '..', '..', 'storage', 'media', 'tenant_stt_test'), { recursive: true, force: true });
  }
});

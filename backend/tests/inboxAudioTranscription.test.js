const test = require('node:test');
const assert = require('node:assert/strict');

function replaceModule(modulePath, exports, originals) {
  const resolved = require.resolve(modulePath);
  originals.set(resolved, require.cache[resolved]);
  require.cache[resolved] = { exports };
}

function setup() {
  const originals = new Map();
  const calls = { queries: [], transcriptions: [], saved: [] };
  let storedTranscript = null;
  const localAudioPath = __filename;
  replaceModule('../src/infrastructure/config/database', {
    query: async (sql, params) => {
      calls.queries.push({ sql, params });
      if (/SELECT id, media_type, type, media_path, media_url, transcription/i.test(sql)) {
        return { rows: params[1] === 'tenant-a' ? [{ id: 17, media_type: 'audio', type: 'audio', media_path: '/media/tenant-a/audios/voice.ogg', media_url: null, transcription: storedTranscript }] : [] };
      }
      if (/UPDATE messages SET transcription/i.test(sql)) {
        calls.saved.push(params);
        storedTranscript = params[2];
        return { rows: [{ transcription: storedTranscript }] };
      }
      return { rows: [] };
    },
  }, originals);
  replaceModule('../services/enterprise/media-service', {
    normalizeMediaReference: (value) => String(value).split('?')[0],
    canAccessMedia: async (reference, companyId) => reference.includes(`/media/${companyId}/`),
    findMediaFile: async () => localAudioPath,
  }, originals);
  replaceModule('../services/ai.service', {
    transcribeAudio: async ({ mediaUrl, companyId }) => {
      calls.transcriptions.push({ mediaUrl, companyId });
      return 'A transcrição do áudio.';
    },
  }, originals);
  const controllerPath = require.resolve('../src/api/controllers/aiController');
  originals.set(controllerPath, require.cache[controllerPath]);
  delete require.cache[controllerPath];
  const controller = require(controllerPath);
  return {
    controller,
    calls,
    setStoredTranscript(value) { storedTranscript = value; },
    restore() {
      for (const [path, original] of originals) {
        if (original) require.cache[path] = original;
        else delete require.cache[path];
      }
    },
  };
}

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('transcription uses verified tenant, authorized stored audio, and persists the result', async () => {
  const harness = setup();
  try {
    const res = response();
    await harness.controller.transcribe({ authTenantId: 'tenant-a', body: { messageId: '17' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.text, 'A transcrição do áudio.');
    assert.deepEqual(harness.calls.transcriptions, [{ mediaUrl: __filename, companyId: 'tenant-a' }]);
    assert.deepEqual(harness.calls.saved[0], ['17', 'tenant-a', 'A transcrição do áudio.']);
    assert.match(harness.calls.queries[0].sql, /id::text=\$1 AND company_id=\$2/);
  } finally { harness.restore(); }
});

test('transcription rejects client-selected tenant and returns a stored transcript without another provider call', async () => {
  const harness = setup();
  try {
    const unauthorized = response();
    await harness.controller.transcribe({ headers: { 'x-company-id': 'tenant-a' }, body: { messageId: '17' } }, unauthorized);
    assert.equal(unauthorized.statusCode, 401);
    assert.equal(harness.calls.queries.length, 0);

    harness.calls.queries.length = 0;
    harness.setStoredTranscript('Já transcrito.');
    const cached = response();
    await harness.controller.transcribe({ authTenantId: 'tenant-a', body: { messageId: '17' } }, cached);
    assert.equal(cached.body.text, 'Já transcrito.');
    assert.equal(harness.calls.transcriptions.length, 0);
    assert.equal(harness.calls.saved.length, 0);
  } finally { harness.restore(); }
});

test('transcription cannot read an audio message owned by another tenant', async () => {
  const harness = setup();
  try {
    const res = response();
    await harness.controller.transcribe({ authTenantId: 'tenant-b', body: { messageId: '17' } }, res);
    assert.equal(res.statusCode, 404);
    assert.equal(harness.calls.transcriptions.length, 0);
    assert.equal(harness.calls.saved.length, 0);
  } finally { harness.restore(); }
});

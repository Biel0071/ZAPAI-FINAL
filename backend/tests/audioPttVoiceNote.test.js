'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const {
  resolveFfmpegBinary,
  isOggOpusBuffer,
  preparePttAudio,
} = require('../services/whatsapp/outbound/audioPttHelper');

async function generateSampleWavBuffer() {
  const ffmpeg = resolveFfmpegBinary();
  const { stdout } = await execFileAsync(
    ffmpeg,
    ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.2', '-f', 'wav', '-ar', '16000', '-ac', '1', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 5 * 1024 * 1024, timeout: 15000 }
  );
  return stdout;
}

test('preparePttAudio transcodes audio to OGG/Opus with duration, 64-byte waveform, and disk cache hit', async () => {
  const tmpCache = await fs.mkdtemp(path.join(os.tmpdir(), 'ptt-cache-test-'));
  try {
    const wavBuffer = await generateSampleWavBuffer();
    assert.equal(isOggOpusBuffer(wavBuffer), false);

    const first = await preparePttAudio(wavBuffer, { cacheDir: tmpCache });
    assert.equal(first.mimetype, 'audio/ogg; codecs=opus');
    assert.equal(isOggOpusBuffer(first.payload), true);
    assert.ok(first.seconds >= 1, `Expected seconds >= 1, got ${first.seconds}`);
    assert.ok(first.waveform instanceof Uint8Array);
    assert.equal(first.waveform.length, 64);
    assert.equal(first.fromCache, false);

    const second = await preparePttAudio(wavBuffer, { cacheDir: tmpCache });
    assert.equal(second.fromCache, true);
    assert.equal(second.mimetype, 'audio/ogg; codecs=opus');
    assert.equal(isOggOpusBuffer(second.payload), true);
    assert.equal(Buffer.compare(first.payload, second.payload), 0);
    assert.deepEqual(Array.from(second.waveform), Array.from(first.waveform));
  } finally {
    await fs.rm(tmpCache, { recursive: true, force: true }).catch(() => {});
  }
});

test('sendAudio and sendMediaMessage default to ptt=true with OGG/Opus voice note and respect explicit ptt=false', async () => {
  const sessionStateService = require('../services/sessionStateService');
  const prevState = sessionStateService.getWhatsappSession();
  const prevWhatsappSession = global.whatsappSession;
  sessionStateService.setWhatsappSession({ connected: true });
  global.whatsappSession = { connected: true };

  const sentPayloads = [];
  const mockSock = {
    user: { id: '5531999990000:1@s.whatsapp.net' },
    ws: { readyState: 1 },
    async onWhatsApp(jid) {
      return [{ exists: true, jid }];
    },
    async sendMessage(jid, content) {
      sentPayloads.push({ jid, content });
      return { key: { id: `msg-${sentPayloads.length}`, remoteJid: jid } };
    },
  };

  try {
    const { sendAudio, sendMediaMessage } = require('../services/whatsapp/outbound/senders');
    const wavBuffer = await generateSampleWavBuffer();

    await sendAudio(mockSock, '5531999998888', wavBuffer);
    assert.equal(sentPayloads.length, 1);
    const firstMsg = sentPayloads[0].content;
    assert.equal(firstMsg.ptt, true);
    assert.equal(firstMsg.mimetype, 'audio/ogg; codecs=opus');
    assert.equal(isOggOpusBuffer(firstMsg.audio), true);
    assert.ok(firstMsg.seconds >= 1);
    assert.ok(firstMsg.waveform instanceof Uint8Array);
    assert.equal(firstMsg.waveform.length, 64);

    await sendMediaMessage(mockSock, '5531999998888', 'audio', wavBuffer);
    assert.equal(sentPayloads.length, 2);
    assert.equal(sentPayloads[1].content.ptt, true);
    assert.equal(isOggOpusBuffer(sentPayloads[1].content.audio), true);

    const rawBuffer = Buffer.from('plain-audio-bytes');
    await sendAudio(mockSock, '5531999998888', rawBuffer, false);
    assert.equal(sentPayloads.length, 3);
    assert.equal(sentPayloads[2].content.ptt, false);
    assert.equal(sentPayloads[2].content.mimetype, 'audio/mp4');
    assert.equal(Buffer.compare(sentPayloads[2].content.audio, rawBuffer), 0);
  } finally {
    if (prevState) sessionStateService.setWhatsappSession(prevState);
    if (prevWhatsappSession === undefined) delete global.whatsappSession;
    else global.whatsappSession = prevWhatsappSession;
  }
});

test('quickRepliesController.executeQuickReplyFlow sets metadata.ptt=true on audio steps only', async () => {
  const enqueuedBatches = [];
  function stubModule(relPath, exportsObj) {
    const id = require.resolve(relPath);
    const prev = require.cache[id];
    require.cache[id] = { id, filename: id, loaded: true, exports: exportsObj };
    return () => {
      if (prev) require.cache[id] = prev;
      else delete require.cache[id];
    };
  }

  const realQuickReplyService = require('../services/quickReplyService');
  const controllerPath = require.resolve('../src/api/controllers/quickRepliesController');
  const prevController = require.cache[controllerPath];
  delete require.cache[controllerPath];

  const restores = [
    stubModule('../services/quickReplyService', {
      resolveExecutableSteps: realQuickReplyService.resolveExecutableSteps,
      async listQuickReplies() {
        return [{
          id: 'qr-audio-flow',
          companyId: 'tenant-ptt',
          title: 'Audio Teste',
          steps: [
            { type: 'audio', value: '/uploads/quick_replies/bomdia_1.mp3', delayMs: 0 },
            { type: 'text', value: 'Bom dia!', delayMs: 1000 },
          ],
        }];
      },
    }),
    stubModule('../src/api/controllers/messages/shared', {
      async resolveOutboundContext(req) {
        return {
          companyId: req.authTenantId,
          conversationId: 'conv-1',
          contactId: 1,
          targetJidOrPhone: '5531999998888',
          normalizedPhone: '5531999998888',
          targetSessionName: 'main',
        };
      },
    }),
    stubModule('../services/outboundQueueService', {
      async enqueueBatch(payloads) {
        enqueuedBatches.push(payloads);
        return payloads.map((p, idx) => ({ id: `q-${idx}`, ...p }));
      },
      findByCorrelation: () => null,
    }),
    stubModule('../services/flowTrackerService', {
      startFlow() {},
      cancelFlow() {},
      getRunningFlow: () => null,
    }),
  ];

  try {
    const dedupe = require('../services/messageDedupeService');
    dedupe.clearNamespace('quick_reply_intent');
    const controller = require('../src/api/controllers/quickRepliesController');

    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    await controller.executeQuickReplyFlow({
      authTenantId: 'tenant-ptt',
      params: { id: 'qr-audio-flow' },
      body: { phone: '5531999998888', conversationId: 'conv-1', sessionId: 'main', sendId: 'ptt-run-1' },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(enqueuedBatches.length, 1);
    const [audioPayload, textPayload] = enqueuedBatches[0];
    assert.equal(audioPayload.mediaType, 'audio');
    assert.equal(audioPayload.metadata.ptt, true);
    assert.equal(textPayload.mediaType, undefined);
    assert.equal(textPayload.metadata.ptt, undefined);
  } finally {
    restores.reverse().forEach((fn) => fn());
    if (prevController) require.cache[controllerPath] = prevController;
    else delete require.cache[controllerPath];
  }
});

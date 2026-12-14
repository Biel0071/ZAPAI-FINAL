const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function clearModule(relativePath) {
  try {
    delete require.cache[require.resolve(relativePath)];
  } catch (_) {}
}

test('listConversations excludes archived chats on default active load and keeps archived tab', async () => {
  const queries = [];
  const dbId = require.resolve('../src/infrastructure/config/database');
  require.cache[dbId] = {
    id: dbId,
    filename: dbId,
    loaded: true,
    exports: {
      query: async (sql, params) => {
        queries.push({ sql, params });
        return { rows: [] };
      },
    },
  };
  clearModule('../src/data/repositories/conversationRepository');
  const repo = require('../src/data/repositories/conversationRepository');

  await repo.listConversations('company-a', 50, { sessionId: 'main', useCache: false });
  assert.match(queries[0].sql, /COALESCE\(conv\.archived,\s*false\)\s*=\s*false/);

  await repo.listConversations('company-a', 50, { sessionId: 'main', filter: 'archived', useCache: false });
  assert.match(queries[1].sql, /\(conv\.archived = true OR conv\.status = 'archived'\)/);
});

test('persistInboundMessage unarchives 1:1 chats on new activity while leaving groups untouched', async () => {
  const stateUpdates = [];
  const convRepoId = require.resolve('../src/data/repositories/conversationRepository');
  const msgRepoId = require.resolve('../src/data/repositories/messageRepository');
  const idId = require.resolve('../services/whatsapp/shared/identifiers');

  require.cache[idId] = {
    id: idId,
    filename: idId,
    loaded: true,
    exports: { normalizePhone: (p) => String(p || '').trim() },
  };
  require.cache[convRepoId] = {
    id: convRepoId,
    filename: convRepoId,
    loaded: true,
    exports: {
      findOrCreateConversationByPhone: async () => ({
        id: 77,
        remote_jid: '5531999990000@s.whatsapp.net',
        unreadCount: 0,
      }),
      updateConversationState: async (id, fields) => {
        stateUpdates.push({ id, fields });
        return { id, ...fields };
      },
    },
  };
  require.cache[msgRepoId] = {
    id: msgRepoId,
    filename: msgRepoId,
    loaded: true,
    exports: {
      findByWhatsappMessageId: async () => null,
      create: async (payload) => ({ id: 901, ...payload }),
    },
  };

  clearModule('../services/enterprise/message-service');
  const messageService = require('../services/enterprise/message-service');

  await messageService.persistInboundMessage({
    companyId: 'tenant-1',
    phone: '5531999990000',
    sessionId: 'main',
    text: 'Oi, quero comprar',
    fromMe: false,
  });

  assert.equal(stateUpdates.length, 1);
  assert.equal(stateUpdates[0].fields.archived, false);
  assert.equal(stateUpdates[0].fields.archived_at, null);
  assert.equal(stateUpdates[0].fields.status, 'open');
});

test('messageRepository maps analysis_json.transcription and updates it per company', async () => {
  const executed = [];
  const dbId = require.resolve('../src/infrastructure/config/database');
  require.cache[dbId] = {
    id: dbId,
    filename: dbId,
    loaded: true,
    exports: {
      query: async (sql, params) => {
        executed.push({ sql, params });
        return {
          rows: [
            {
              id: 500,
              conversation_id: 10,
              content: '[audio]',
              text: '[audio]',
              from_me: false,
              media_type: 'audio',
              media_path: '/media/default/audios/a.ogg',
              analysis_json: { transcription: 'Bom dia, qual o valor?' },
            },
          ],
        };
      },
    },
  };
  clearModule('../src/data/repositories/messageRepository');
  const messageRepository = require('../src/data/repositories/messageRepository');

  const updated = await messageRepository.updateMessageAnalysis(
    500,
    { transcription: 'Bom dia, qual o valor?' },
    'tenant-x',
  );
  assert.equal(updated.transcription, 'Bom dia, qual o valor?');
  assert.equal(executed[0].params[0], 500);
  assert.equal(executed[0].params[2], 'tenant-x');
});

test('transcribeAudio calls VPS API Platform /v1/audio without doubling /v1/audio', async () => {
  const axiosId = require.resolve('axios');
  const posted = [];
  require.cache[axiosId] = {
    id: axiosId,
    filename: axiosId,
    loaded: true,
    exports: {
      post: async (url, body, config) => {
        posted.push({ url, body, config });
        return { data: { success: true, result: { text: 'Quero duas caixas de milheiro' } } };
      },
    },
  };

  const tmpAudio = path.join(os.tmpdir(), `stt-test-${Date.now()}.ogg`);
  fs.writeFileSync(tmpAudio, Buffer.from('OggS-test-audio'));

  const prevUrl = process.env.API_PLATFORM_AUDIO_URL;
  const prevKey = process.env.API_PLATFORM_KEY;
  process.env.API_PLATFORM_AUDIO_URL = 'http://209.50.241.22:3001/v1/audio';
  process.env.API_PLATFORM_KEY = 'ap_test_key';

  const vaultId = require.resolve('../services/aiCredentialVault');
  const prevVault = require.cache[vaultId];
  const realVault = require('../services/aiCredentialVault');
  require.cache[vaultId] = {
    id: vaultId,
    filename: vaultId,
    loaded: true,
    exports: {
      ...realVault,
      resolveEffectiveCredential: async () => ({
        apiKey: 'ap_test_key',
        credentialId: 2,
        scope: 'company',
      }),
      updateCredentialHealth: async () => {},
    },
  };

  try {
    clearModule('../services/ai.service');
    const { transcribeAudio } = require('../services/ai.service');
    const text = await transcribeAudio({ mediaUrl: tmpAudio, companyId: 'default' });
    assert.equal(text, 'Quero duas caixas de milheiro');
    assert.equal(posted.length, 1);
    assert.equal(posted[0].url, 'http://209.50.241.22:3001/v1/audio');
    assert.equal(posted[0].body.type, 'stt');
    assert.equal(posted[0].config.headers['x-api-key'], 'ap_test_key');
  } finally {
    if (prevVault) require.cache[vaultId] = prevVault;
    else delete require.cache[vaultId];
    fs.unlinkSync(tmpAudio);
    if (prevUrl === undefined) delete process.env.API_PLATFORM_AUDIO_URL;
    else process.env.API_PLATFORM_AUDIO_URL = prevUrl;
    if (prevKey === undefined) delete process.env.API_PLATFORM_KEY;
    else process.env.API_PLATFORM_KEY = prevKey;
    clearModule('../services/ai.service');
  }
});

test('normalizeExtractedQuickReplies deduplicates and cleans WhatsApp Web quick replies', () => {
  const { normalizeExtractedQuickReplies } = require('../services/webbridge/WebQuickReplyExtractor');
  const out = normalizeExtractedQuickReplies([
    { shortcut: '/ola', message: 'Olá, tudo bem?' },
    { shortcut: 'ola', message: 'Duplicado' },
    { shortcut: '   ', message: 'Vazio' },
    { shortcut: 'pix', body: 'Chave PIX CNPJ' },
  ]);
  assert.deepEqual(out, [
    { shortcut: 'ola', message: 'Olá, tudo bem?' },
    { shortcut: 'pix', message: 'Chave PIX CNPJ' },
  ]);
});

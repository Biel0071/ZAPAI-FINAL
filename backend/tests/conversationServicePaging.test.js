const test = require('node:test');
const assert = require('node:assert/strict');

function stubModule(relativePath, exports) {
  const id = require.resolve(relativePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

const rows = [
  { id: 'store-self', phone: '5511999990000' },
  { id: 'contact-a', phone: '5511888880001' },
  { id: 'contact-b', phone: '5511888880002' },
  { id: 'contact-c', phone: '5511888880003' },
];
const calls = [];
stubModule('../src/data/repositories/messageRepository', {});
stubModule('../src/data/store/messageStore', { getChats: () => [] });
stubModule('../services/sessionManager', {
  normalizeSessionName: value => value,
  getSession: () => ({ phone: '5511999990000' }),
  listSessions: () => [],
});
stubModule('../services/whatsapp/shared/identifiers', { normalizePhone: value => String(value || '').replace(/\D/g, '') });
stubModule('../src/messaging/inbox/ai/AIEventBridge', {});
stubModule('../src/messaging/inbox/inbox/repositories/ConversationRepository', {
  listConversations: async (companyId, limit, options) => {
    calls.push({ companyId, limit, options });
    return rows.slice(options.offset, options.offset + limit);
  },
});
stubModule('../src/messaging/inbox/inbox/services/ConversationRuntimeService', {
  decorateConversation: (_store, conversation) => conversation,
});

const { listConversations } = require('../src/messaging/inbox/inbox/services/ConversationService');

test('fills a page after excluding the store number so older conversations are not skipped', async () => {
  calls.splice(0);
  const page = await listConversations({
    companyId: 'tenant-a',
    limit: 3,
    offset: 0,
    sessionId: 'main',
    store: { databaseEnabled: true },
  });

  assert.deepEqual(page.map(conversation => conversation.id), ['contact-a', 'contact-b', 'contact-c']);
  assert.deepEqual(calls.map(call => [call.companyId, call.limit, call.options.offset]), [
    ['tenant-a', 3, 0],
    ['tenant-a', 1, 3],
  ]);
});

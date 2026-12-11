const test = require('node:test');
const assert = require('node:assert/strict');

function stubModule(relativePath, exports) {
  const id = require.resolve(relativePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

let conversation = null;
const lookups = [];
const requests = [];
stubModule('../src/data/repositories/conversationRepository', {
  async getConversationById(id, companyId) {
    lookups.push([id, companyId]);
    return conversation?.company_id === companyId ? conversation : null;
  },
});
stubModule('../src/data/repositories/messageRepository', {});
stubModule('../services/whatsappService', {});
stubModule('../services/sessionManager', { normalizeSessionName: value => value, getSession: () => null });
stubModule('../services/whatsapp/historySync', {
  historySync: { async requestOlderForChat(...args) { requests.push(args); return { success: true }; } },
});
stubModule('../src/infrastructure/config/database', { query: async () => ({ rows: [] }) });
stubModule('../src/api/controllers/messagesController', {});
stubModule('../src/data/store/messageStore', {});
stubModule('../src/messaging/inbox/inbox/services/ConversationService', {});
stubModule('../src/messaging/inbox/inbox/repositories/ConversationRepository', {});
stubModule('../src/messaging/inbox/inbox/events/InboxRealtimeService', {});
stubModule('../src/messaging/inbox/inbox/services/ConversationRuntimeService', { decorateConversation: (_store, value) => value });
stubModule('../services/orderSheetService', {});
stubModule('../services/attendantQualityDaemon', {});
const { syncConversationHistory } = require('../src/api/controllers/conversationsController');

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}
function request(companyId = 'tenant-a') {
  return { authTenantId: companyId, params: { conversationId: 'conv-1' }, app: { locals: { store: {} } } };
}

test.beforeEach(() => {
  conversation = null;
  lookups.length = 0;
  requests.length = 0;
});

test('does not request older WhatsApp history for a conversation owned by another tenant', async () => {
  conversation = { id: 'conv-1', company_id: 'tenant-b', session_id: 'main', remote_jid: '5511999999999@s.whatsapp.net' };
  const res = response();
  await syncConversationHistory(request(), res);

  assert.equal(res.statusCode, 404);
  assert.deepEqual(lookups, [['conv-1', 'tenant-a']]);
  assert.equal(requests.length, 0);
});

test('requests older history with the authenticated tenant and stored WhatsApp identity', async () => {
  conversation = { id: 'conv-1', company_id: 'tenant-a', session_id: 'wa-a', remote_jid: '5511888888888@s.whatsapp.net' };
  const res = response();
  await syncConversationHistory(request('tenant-a'), res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(lookups, [['conv-1', 'tenant-a']]);
  assert.deepEqual(requests, [['tenant-a', 'wa-a', '5511888888888@s.whatsapp.net']]);
});

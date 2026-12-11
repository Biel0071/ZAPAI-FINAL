'use strict';

const crypto = require('crypto');

const MAX_MESSAGES_PER_LOAD = 500;
const MAX_MESSAGE_LENGTH = 12000;

function invalidInput(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function requiredString(value, field, maxLength = 128) {
  const clean = String(value || '').trim();
  if (!clean || clean.length > maxLength) throw invalidInput(`${field} inválido.`);
  return clean;
}

function normalizeMessages(messages) {
  if (!Array.isArray(messages) || !messages.length || messages.length > 4) {
    throw invalidInput('Quantidade de mensagens inválida.');
  }
  return messages.map((message) => {
    if (!message || !['user', 'assistant'].includes(message.role)) throw invalidInput('Papel da mensagem inválido.');
    const text = String(message.text || '');
    if (!text.trim()) throw invalidInput('Mensagem de teste vazia.');
    if (text.length > MAX_MESSAGE_LENGTH) throw invalidInput('Mensagem excede o limite permitido.');

    const raw = message.metadata && typeof message.metadata === 'object' ? message.metadata : {};
    const metadata = {};
    for (const key of ['tokens', 'responseTimeMs', 'confidenceScore']) {
      if (Number.isFinite(Number(raw[key]))) metadata[key] = Math.max(0, Math.min(key === 'confidenceScore' ? 100 : 10000000, Math.trunc(Number(raw[key]))));
    }
    for (const key of ['model', 'ruleApplied']) {
      if (typeof raw[key] === 'string') metadata[key] = raw[key].slice(0, 500);
    }

    return {
      role: message.role,
      content: text,
      display_time: String(message.timestamp || '').slice(0, 40),
      metadata,
    };
  });
}

function createAiTestSessionService(query) {
  if (typeof query !== 'function') throw new Error('AI test session service requires a query function.');

  return {
    async createSession({ companyId, agentKey, sessionId = null, title = '', createdBy = '' }) {
      const company = requiredString(companyId, 'Empresa');
      const agent = requiredString(agentKey, 'Atendente');
      const linkedSession = sessionId ? requiredString(sessionId, 'Sessão WhatsApp') : null;
      const cleanTitle = String(title || 'Nova conversa de teste').trim().slice(0, 120) || 'Nova conversa de teste';
      const id = crypto.randomUUID();
      const result = await query(`
        INSERT INTO ai_test_sessions (id, company_id, agent_key, session_id, title, created_by)
        VALUES ($1::uuid, $2, $3, $4, $5, $6)
        RETURNING id, company_id, agent_key, session_id, title, created_at, updated_at
      `, [id, company, agent, linkedSession, cleanTitle, String(createdBy || '').slice(0, 128)]);
      return result.rows[0];
    },

    async listSessions({ companyId, agentKey, sessionId = null }) {
      const company = requiredString(companyId, 'Empresa');
      const agent = requiredString(agentKey, 'Atendente');
      const linkedSession = sessionId ? requiredString(sessionId, 'Sessão WhatsApp') : null;
      const result = await query(`
        SELECT s.id, s.agent_key, s.session_id, s.title, s.created_at, s.updated_at,
          COUNT(m.id)::int AS message_count,
          (ARRAY_AGG(m.content ORDER BY m.id DESC) FILTER (WHERE m.id IS NOT NULL))[1] AS last_message
        FROM ai_test_sessions s
        LEFT JOIN ai_test_messages m ON m.session_id = s.id AND m.company_id = s.company_id
        WHERE s.company_id = $1 AND s.agent_key = $2
          AND ($3::varchar IS NULL OR s.session_id = $3)
        GROUP BY s.id
        ORDER BY s.updated_at DESC
        LIMIT $4
      `, [company, agent, linkedSession, 50]);
      return result.rows;
    },

    async loadSession({ companyId, sessionId }) {
      const company = requiredString(companyId, 'Empresa');
      const id = requiredString(sessionId, 'ID da conversa');
      const sessionResult = await query(`
        SELECT id, agent_key, session_id, title, created_at, updated_at
        FROM ai_test_sessions WHERE id = $1::uuid AND company_id = $2
      `, [id, company]);
      const session = sessionResult.rows[0];
      if (!session) return null;

      const messagesResult = await query(`
        SELECT role, content AS text, display_time AS timestamp, metadata
        FROM ai_test_messages
        WHERE session_id = $1::uuid AND company_id = $2
        ORDER BY id DESC LIMIT $3
      `, [id, company, MAX_MESSAGES_PER_LOAD]);
      return { ...session, messages: messagesResult.rows.reverse() };
    },

    async appendMessages({ companyId, sessionId, messages }) {
      const company = requiredString(companyId, 'Empresa');
      const id = requiredString(sessionId, 'ID da conversa');
      const cleanMessages = normalizeMessages(messages);
      const result = await query(`
        WITH saved AS (
          INSERT INTO ai_test_messages (company_id, session_id, role, content, display_time, metadata)
          SELECT s.company_id, s.id, m.role, m.content, m.display_time, m.metadata
          FROM ai_test_sessions s
          CROSS JOIN LATERAL jsonb_to_recordset($3::jsonb) WITH ORDINALITY
            AS m(role text, content text, display_time text, metadata jsonb, ordinal bigint)
          WHERE s.id = $1::uuid AND s.company_id = $2
          ORDER BY m.ordinal
          RETURNING id
        ), updated AS (
          UPDATE ai_test_sessions SET updated_at = NOW()
          WHERE id = $1::uuid AND company_id = $2 AND EXISTS (SELECT 1 FROM saved)
          RETURNING id
        )
        SELECT COUNT(*)::int AS saved_count FROM saved
      `, [id, company, JSON.stringify(cleanMessages)]);
      const savedCount = Number(result.rows[0]?.saved_count || 0);
      return savedCount ? { savedCount } : null;
    },
  };
}

module.exports = { createAiTestSessionService, normalizeMessages, MAX_MESSAGES_PER_LOAD, MAX_MESSAGE_LENGTH };

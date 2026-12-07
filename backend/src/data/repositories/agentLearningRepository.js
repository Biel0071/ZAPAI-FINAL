const { query } = require('../../infrastructure/config/database');

function requireCompanyScope(companyId) {
  const clean = String(companyId || '').trim();
  if (!clean) {
    throw Object.assign(new Error('Autenticação da empresa obrigatória.'), { status: 401 });
  }
  return clean;
}

function isAllAgentsKey(agentKey) {
  const clean = String(agentKey || '').trim().toLowerCase();
  return !clean || clean === 'all' || clean === '*';
}

async function createLearningEvent({
  agentKey,
  eventType,
  customerQuestion,
  aiResponse = null,
  contactPhone = null,
  contactName = null,
  conversationId = null,
  companyId,
}) {
  const scopedCompanyId = requireCompanyScope(companyId);
  const result = await query(
    `
      INSERT INTO agent_learning_events (
        agent_key, company_id, event_type, customer_question,
        ai_response, contact_phone, contact_name, conversation_id,
        status, created_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', NOW())
      RETURNING *
    `,
    [
      agentKey || 'default',
      scopedCompanyId,
      eventType || 'unanswered',
      customerQuestion,
      aiResponse,
      contactPhone,
      contactName,
      conversationId,
    ]
  );
  return result.rows[0] || null;
}

async function createLearningEventIdempotent({
  agentKey,
  eventType = 'unanswered',
  customerQuestion,
  aiResponse = null,
  contactPhone = null,
  contactName = null,
  conversationId = null,
  companyId,
}) {
  const scopedCompanyId = requireCompanyScope(companyId);
  const cleanQuestion = String(customerQuestion || '').trim();
  if (!cleanQuestion || cleanQuestion.length < 3) {
    return { event: null, created: false };
  }
  const resolvedAgentKey = String(agentKey || 'default').trim() || 'default';
  const convStr = conversationId != null ? String(conversationId) : null;

  const existing = await query(
    `
      SELECT *
      FROM agent_learning_events
      WHERE company_id = $1
        AND agent_key = $2
        AND status = 'pending'
        AND LOWER(TRIM(customer_question)) = LOWER(TRIM($3))
        AND (
          ($4::text IS NOT NULL AND conversation_id::text = $4)
          OR created_at >= NOW() - INTERVAL '24 hours'
        )
      ORDER BY created_at DESC
      LIMIT 1
    `,
    [scopedCompanyId, resolvedAgentKey, cleanQuestion, convStr]
  );

  if (existing.rows && existing.rows[0]) {
    return { event: existing.rows[0], created: false };
  }

  const created = await createLearningEvent({
    agentKey: resolvedAgentKey,
    eventType,
    customerQuestion: cleanQuestion,
    aiResponse,
    contactPhone,
    contactName,
    conversationId,
    companyId: scopedCompanyId,
  });
  return { event: created, created: Boolean(created) };
}

async function getPendingEvents(agentKey, companyId, limit = 50) {
  const scopedCompanyId = requireCompanyScope(companyId);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  if (isAllAgentsKey(agentKey)) {
    const result = await query(
      `
        SELECT *
        FROM agent_learning_events
        WHERE company_id = $1 AND status = 'pending'
        ORDER BY created_at DESC
        LIMIT $2
      `,
      [scopedCompanyId, safeLimit]
    );
    return result.rows;
  }

  const result = await query(
    `
      SELECT *
      FROM agent_learning_events
      WHERE agent_key = $1 AND company_id = $2 AND status = 'pending'
      ORDER BY created_at DESC
      LIMIT $3
    `,
    [agentKey, scopedCompanyId, safeLimit]
  );
  return result.rows;
}

async function getEventsByStatus(agentKey, status, companyId) {
  const scopedCompanyId = requireCompanyScope(companyId);
  if (isAllAgentsKey(agentKey)) {
    const result = await query(
      `
        SELECT *
        FROM agent_learning_events
        WHERE status = $1 AND company_id = $2
        ORDER BY created_at DESC
      `,
      [status, scopedCompanyId]
    );
    return result.rows;
  }

  const result = await query(
    `
      SELECT *
      FROM agent_learning_events
      WHERE agent_key = $1 AND status = $2 AND company_id = $3
      ORDER BY created_at DESC
    `,
    [agentKey, status, scopedCompanyId]
  );
  return result.rows;
}

async function answerEvent(id, humanAnswer, companyId) {
  const scopedCompanyId = requireCompanyScope(companyId);
  const result = await query(
    `
      UPDATE agent_learning_events
      SET human_answer = $2,
          status = 'answered',
          resolved_at = NOW()
      WHERE id = $1 AND company_id = $3
      RETURNING *
    `,
    [id, humanAnswer, scopedCompanyId]
  );
  return result.rows[0] || null;
}

async function markApplied(id, appliedToField, companyId) {
  const scopedCompanyId = requireCompanyScope(companyId);
  const result = await query(
    `
      UPDATE agent_learning_events
      SET status = 'applied',
          applied_to_field = $2,
          resolved_at = NOW()
      WHERE id = $1 AND company_id = $3
      RETURNING *
    `,
    [id, appliedToField, scopedCompanyId]
  );
  return result.rows[0] || null;
}

async function ignoreEvent(id, companyId) {
  const scopedCompanyId = requireCompanyScope(companyId);
  const result = await query(
    `
      UPDATE agent_learning_events
      SET status = 'ignored',
          resolved_at = NOW()
      WHERE id = $1 AND company_id = $2
      RETURNING *
    `,
    [id, scopedCompanyId]
  );
  return result.rows[0] || null;
}

async function getEventStats(agentKey, companyId) {
  const scopedCompanyId = requireCompanyScope(companyId);
  const result = isAllAgentsKey(agentKey)
    ? await query(
        `
          SELECT status, COUNT(*) as count
          FROM agent_learning_events
          WHERE company_id = $1
          GROUP BY status
        `,
        [scopedCompanyId]
      )
    : await query(
        `
          SELECT status, COUNT(*) as count
          FROM agent_learning_events
          WHERE agent_key = $1 AND company_id = $2
          GROUP BY status
        `,
        [agentKey, scopedCompanyId]
      );
  
  const stats = {
    pending: 0,
    answered: 0,
    applied: 0,
    ignored: 0,
  };
  
  result.rows.forEach((row) => {
    if (row.status in stats) {
      stats[row.status] = parseInt(row.count, 10);
    }
  });
  
  return stats;
}

async function createEvolutionLog({
  agentKey,
  changeType,
  sourceDescription,
  fieldsChanged,
  appliedBy = 'owner',
  companyId = 'default',
}) {
  const result = await query(
    `
      INSERT INTO agent_evolution_log (
        agent_key, company_id, change_type, source_description,
        fields_changed, applied_by, created_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, NOW())
      RETURNING *
    `,
    [
      agentKey,
      companyId || 'default',
      changeType,
      sourceDescription,
      JSON.stringify(fieldsChanged),
      appliedBy,
    ]
  );
  return result.rows[0] || null;
}

async function getEvolutionHistory(agentKey, companyId = 'default', limit = 30) {
  const result = await query(
    `
      SELECT *
      FROM agent_evolution_log
      WHERE agent_key = $1 AND company_id = $2
      ORDER BY created_at DESC
      LIMIT $3
    `,
    [agentKey, companyId || 'default', limit]
  );
  return result.rows;
}

async function getRecentAppliedEvents(agentKey, companyId = 'default', limit = 12) {
  const result = await query(
    `
      SELECT id, customer_question, human_answer, applied_to_field, resolved_at
      FROM agent_learning_events
      WHERE agent_key = $1 AND company_id = $2 AND status = 'applied'
      ORDER BY resolved_at DESC NULLS LAST, id DESC
      LIMIT $3
    `,
    [agentKey, companyId || 'default', limit]
  );
  return result.rows;
}







module.exports = {
  createLearningEvent,
  createLearningEventIdempotent,
  getPendingEvents,
  getEventsByStatus,
  answerEvent,
  markApplied,
  ignoreEvent,
  getEventStats,
  createEvolutionLog,
  getEvolutionHistory,
  getRecentAppliedEvents,
};

/**
 * Evolutionary AI — Layer 4: Experience Engine (Memória de Experiência & Feedback)
 *
 * Tracks every [Customer Utterance -> Strategy -> AI Reply -> Reaction -> Human Intervention] cycle.
 * Provides few-shot guidance from successful experiences and records operator feedback.
 */

const { Pool } = require('pg');
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });

const connectionString = process.env.DATABASE_URL || 'postgresql://zapai:zapai_password@localhost:5432/zapai_crm';
const pool = new Pool({ connectionString });

class ExperienceEngine {
  constructor(dbPool = pool) {
    this.pool = dbPool;
  }

  /**
   * Asynchronously record an AI response experience event
   */
  async recordExperienceEvent({
    conversationId,
    leadId = null,
    companyId,
    customerUtterance = '',
    intentDetected = null,
    strategyApplied = null,
    playbookId = null,
    aiReply = '',
    metadata = {}
  }) {
    const cleanConversationId = String(conversationId || '').trim();
    const cleanCompanyId = String(companyId || '').trim();
    if (!cleanConversationId || !cleanCompanyId) return null;

    try {
      const res = await this.pool.query(
        `INSERT INTO ai_experience_events (
          conversation_id, lead_id, company_id, customer_utterance,
          intent_detected, strategy_applied, playbook_id, ai_reply,
          customer_replied, human_intervened, metadata, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE, FALSE, $9, NOW())
        RETURNING id`,
        [
          cleanConversationId,
          leadId ? Number(leadId) : null,
          cleanCompanyId,
          String(customerUtterance || ''),
          intentDetected || null,
          strategyApplied || null,
          playbookId ? Number(playbookId) : null,
          String(aiReply || ''),
          JSON.stringify(metadata || {})
        ]
      );
      return res.rows[0]?.id || null;
    } catch (err) {
      console.error('[ExperienceEngine] recordExperienceEvent error:', err.message);
      return null;
    }
  }

  /**
   * Register that customer replied to the AI message
   */
  async registerCustomerReaction({ conversationId, companyId, sessionId, responseTimeSeconds = 30 }) {
    const cleanConversationId = String(conversationId || '').trim();
    const cleanCompanyId = String(companyId || '').trim();
    const cleanSessionId = String(sessionId || '').trim();
    if (!cleanConversationId || !cleanCompanyId || !cleanSessionId) {
      return { ok: false, skipped: 'missing_scope' };
    }

    try {
      const result = await this.pool.query(
        `UPDATE ai_experience_events
         SET customer_replied = TRUE,
             customer_replied_seconds = $3
         WHERE id = (
           SELECT id FROM ai_experience_events
           WHERE conversation_id = $1 AND company_id = $2
             AND metadata->>'sessionId' = $4
           ORDER BY created_at DESC LIMIT 1
         ) AND company_id = $2
         RETURNING id`,
        [cleanConversationId, cleanCompanyId, Number(responseTimeSeconds) || 30, cleanSessionId]
      );
      return result.rows[0] ? { ok: true, eventId: result.rows[0].id } : { ok: false, skipped: 'experience_not_found' };
    } catch (err) {
      console.error('[ExperienceEngine] registerCustomerReaction error:', err.message);
      return { ok: false, error: 'write_failed' };
    }
  }

  /**
   * Register that a human operator intervened or corrected the AI
   */
  async registerHumanIntervention({ conversationId, companyId, sessionId, humanText = '', reason = 'operator_takeover' }) {
    const cleanConversationId = String(conversationId || '').trim();
    const cleanCompanyId = String(companyId || '').trim();
    const cleanSessionId = String(sessionId || '').trim();
    const cleanHumanText = String(humanText || '').trim();
    if (!cleanConversationId || !cleanCompanyId || !cleanSessionId) {
      return { ok: false, skipped: 'missing_scope' };
    }
    if (!cleanHumanText) return { ok: false, skipped: 'empty_correction' };

    try {
      const result = await this.pool.query(
        `UPDATE ai_experience_events
         SET human_intervened = TRUE,
             human_correction_text = $3,
             feedback_rating = 'corrected',
             feedback_category = $4,
             metadata = COALESCE(metadata, '{}'::jsonb) || $6::jsonb
         WHERE id = (
           SELECT id FROM ai_experience_events
           WHERE conversation_id = $1 AND company_id = $2
             AND metadata->>'sessionId' = $5
           ORDER BY created_at DESC LIMIT 1
         ) AND company_id = $2
         RETURNING id`,
        [
          cleanConversationId,
          cleanCompanyId,
          cleanHumanText,
          String(reason || 'operator_takeover'),
          cleanSessionId,
          JSON.stringify({ sessionId: cleanSessionId, interventionSource: String(reason || 'operator_takeover') }),
        ]
      );
      return result.rows[0]
        ? { ok: true, eventId: result.rows[0].id }
        : { ok: false, skipped: 'experience_not_found' };
    } catch (err) {
      console.error('[ExperienceEngine] registerHumanIntervention error:', err.message);
      return { ok: false, error: 'write_failed' };
    }
  }

  /**
   * Record operator direct feedback [like, dislike, correct, teach]
   */
  async recordFeedback({ eventId = null, conversationId = null, companyId, rating = 'positive', category = 'general', note = '', aiResponseText = null }) {
    if (!companyId || (!eventId && !conversationId) || !['positive', 'negative', 'corrected'].includes(rating)
      || typeof note !== 'string' || note.length > 5000 || (rating === 'corrected' && !note.trim())
      || (aiResponseText !== null && (typeof aiResponseText !== 'string' || aiResponseText.length > 30000))) {
      return { ok: false, error: 'Informe empresa, atendimento e feedback válidos.' };
    }
    try {
      if (eventId) {
        const res = await this.pool.query(
          `UPDATE ai_experience_events
           SET feedback_rating = $1,
               feedback_category = $2,
               metadata = COALESCE(metadata, '{}'::jsonb) || $3::jsonb,
               human_correction_text = CASE WHEN $1 = 'corrected' THEN $6 ELSE human_correction_text END
           WHERE id = $4 AND company_id = $5 RETURNING id`,
          [rating, String(category).slice(0, 200), JSON.stringify({ note, feedbackAt: new Date().toISOString() }), Number(eventId), String(companyId), note]
        );
        return res.rows[0] ? { ok: true, eventId: res.rows[0].id } : { ok: false, error: 'Nenhuma experiência encontrada para este atendimento.' };
      }

      if (conversationId) {
        const res = await this.pool.query(
          `UPDATE ai_experience_events
           SET feedback_rating = $1,
               feedback_category = $2,
               metadata = COALESCE(metadata, '{}'::jsonb) || $3::jsonb,
               human_correction_text = CASE WHEN $1 = 'corrected' THEN $6 ELSE human_correction_text END
           WHERE id = (
             SELECT id FROM ai_experience_events
             WHERE conversation_id = $4 AND company_id = $5 AND ($7::text IS NULL OR ai_reply = $7)
             ORDER BY created_at DESC LIMIT 1
           )
           RETURNING id`,
          [rating, String(category).slice(0, 200), JSON.stringify({ note, feedbackAt: new Date().toISOString() }), String(conversationId), String(companyId), note, aiResponseText]
        );
        return res.rows[0] ? { ok: true, eventId: res.rows[0].id } : { ok: false, error: 'Nenhuma experiência encontrada para este atendimento.' };
      }
    } catch (err) {
      console.error('[ExperienceEngine] recordFeedback error:', err.message);
      return { ok: false, error: err.message };
    }
  }

  /**
   * Find past experiences where the customer responded or deal advanced
   */
  async findSimilarExperiences({ companyId, agentKey, sessionId, message = '', intent = '', limit = 2 }) {
    const cleanCompany = String(companyId || '').trim();
    const cleanAgentKey = String(agentKey || '').trim();
    const cleanSessionId = String(sessionId || '').trim();
    if (!cleanCompany || !cleanAgentKey || !cleanSessionId) return [];

    try {
      // A customer reply is engagement, not proof that the answer was correct.
      const res = await this.pool.query(
        `SELECT customer_utterance,
                CASE WHEN feedback_rating = 'corrected' THEN human_correction_text ELSE ai_reply END AS ai_reply,
                strategy_applied, feedback_rating
         FROM ai_experience_events
         WHERE company_id = $1
           AND metadata->>'agentKey' = $2
           AND metadata->>'sessionId' = $3
           AND COALESCE(metadata->>'provenance', '') <> 'manual_attendance'
           AND (feedback_rating = 'positive'
             OR (feedback_rating = 'corrected' AND NULLIF(BTRIM(human_correction_text), '') IS NOT NULL)
             OR funnel_outcome IN ('won', 'closed_won', 'converted', 'payment_confirmed', 'completed'))
           AND length(CASE WHEN feedback_rating = 'corrected' THEN COALESCE(human_correction_text, '') ELSE COALESCE(ai_reply, '') END) > 20
         ORDER BY id DESC
           LIMIT $4`,
        [cleanCompany, cleanAgentKey, cleanSessionId, Number(limit) || 2]
      );

      return res.rows;
    } catch (err) {
      console.error('[ExperienceEngine] findSimilarExperiences error:', err.message);
      return [];
    }
  }

  /**
   * Compiles Layer 4 prompt section
   */
  compileExperiencePrompt(experiences = []) {
    if (!experiences || experiences.length === 0) {
      return '';
    }

    let prompt = `### [CAMADA 4: EVIDÊNCIAS VALIDADAS (Aprendizado Prático)]\n`;
    experiences.forEach((exp, idx) => {
      prompt += `Exemplo ${idx + 1}:\n`;
      prompt += `  Cliente: "${exp.customer_utterance}"\n`;
      prompt += `  Resposta Eficaz: "${exp.ai_reply}"\n`;
    });
    prompt += '\n';
    return prompt;
  }
}

module.exports = new ExperienceEngine();
module.exports.ExperienceEngine = ExperienceEngine;

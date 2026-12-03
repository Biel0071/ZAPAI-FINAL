/**
 * Evolutionary AI — Cross-Conversation Memory & Anti-Robotic WhatsApp Tone Engine
 * 
 * Injects cross-conversation golden lessons learned from past human attendances
 * into every new LLM interaction, ensuring that EVERY conversation is better than the previous one,
 * while strictly enforcing a natural, conversational WhatsApp Brazilian Portuguese tone (zero robotic clichés).
 */

const { pool } = require('../../infrastructure/config/database');

class CrossConversationMemory {
  constructor(dbPool = pool) {
    this.pool = dbPool;
  }

  /**
   * Recalls validated experiences from the same company, agent, and WhatsApp session.
   */
  async recallCrossConversationExamples({ companyId, agentKey, sessionId, message = '', intent = null, limit = 2 }) {
    const cleanCompany = String(companyId || '').trim();
    const cleanAgentKey = String(agentKey || '').trim();
    const cleanSessionId = String(sessionId || '').trim();
    if (!cleanCompany || !cleanAgentKey || !cleanSessionId) return [];
    const cleanMsg = String(message || '').toLowerCase();

    try {
      // 1. Identify key topics from keywords in the customer utterance
      const keywords = [];
      if (cleanMsg.includes('frete') || cleanMsg.includes('entrega') || cleanMsg.includes('onde') || cleanMsg.includes('cidade') || cleanMsg.includes('bairro') || cleanMsg.includes('cep')) {
        keywords.push('frete_e_localizacao');
      }
      if (cleanMsg.includes('pagar') || cleanMsg.includes('pix') || cleanMsg.includes('cartao') || cleanMsg.includes('cartão') || cleanMsg.includes('desconto') || cleanMsg.includes('parcela') || cleanMsg.includes('link')) {
        keywords.push('pagamento_e_desconto');
      }
      if (cleanMsg.includes('medida') || cleanMsg.includes('tamanho') || cleanMsg.includes('trio') || cleanMsg.includes('fogao') || cleanMsg.includes('fogão') || cleanMsg.includes('churrasqueira') || cleanMsg.includes('dimens')) {
        keywords.push('catalogo_e_dimensoes');
      }
      if (cleanMsg.includes('rastreio') || cleanMsg.includes('quando chega') || cleanMsg.includes('prazo') || cleanMsg.includes('jadlog') || cleanMsg.includes('app') || cleanMsg.includes('comprovante')) {
        keywords.push('rastreio_e_ativacao');
      }

      let res;
      if (keywords.length > 0) {
        res = await this.pool.query(
          `SELECT customer_utterance,
                  CASE WHEN feedback_rating = 'corrected' THEN human_correction_text ELSE ai_reply END AS ai_reply,
                  intent_detected, metadata
           FROM ai_experience_events
           WHERE company_id = $1
             AND metadata->>'agentKey' = $2
             AND metadata->>'sessionId' = $3
             AND COALESCE(metadata->>'provenance', '') <> 'manual_attendance'
             AND (intent_detected = ANY($4::varchar[]) OR intent_detected = $5)
             AND (feedback_rating = 'positive'
               OR (feedback_rating = 'corrected' AND NULLIF(BTRIM(human_correction_text), '') IS NOT NULL)
               OR funnel_outcome IN ('won', 'closed_won', 'converted', 'payment_confirmed', 'completed'))
             AND length(CASE WHEN feedback_rating = 'corrected' THEN COALESCE(human_correction_text, '') ELSE COALESCE(ai_reply, '') END) > 5
           ORDER BY id DESC
           LIMIT $6`,
          [cleanCompany, cleanAgentKey, cleanSessionId, keywords, intent || 'general', Number(limit) || 2]
        );
      } else {
        res = await this.pool.query(
          `SELECT customer_utterance,
                  CASE WHEN feedback_rating = 'corrected' THEN human_correction_text ELSE ai_reply END AS ai_reply,
                  intent_detected, metadata
           FROM ai_experience_events
           WHERE company_id = $1
             AND metadata->>'agentKey' = $2
             AND metadata->>'sessionId' = $3
             AND COALESCE(metadata->>'provenance', '') <> 'manual_attendance'
             AND (feedback_rating = 'positive'
               OR (feedback_rating = 'corrected' AND NULLIF(BTRIM(human_correction_text), '') IS NOT NULL)
               OR funnel_outcome IN ('won', 'closed_won', 'converted', 'payment_confirmed', 'completed'))
             AND length(CASE WHEN feedback_rating = 'corrected' THEN COALESCE(human_correction_text, '') ELSE COALESCE(ai_reply, '') END) > 5
           ORDER BY id DESC
           LIMIT $4`,
          [cleanCompany, cleanAgentKey, cleanSessionId, Number(limit) || 2]
        );
      }

      return res.rows || [];
    } catch (err) {
      console.warn('[CrossConversationMemory] recall error:', err.message);
      return [];
    }
  }

  /**
   * Compiles the cross-conversation evolutionary learning section with strict anti-robotic rules
   */
  compileCrossConversationPrompt(examples = []) {
    let prompt = `### [APRENDIZADO EVOLUTIVO CRUZADO DE OUTRAS CONVERSAS & DIRETRIZ ANTI-ROBÔ]\n`;
    prompt += `Responda com clareza, naturalidade e empatia, usando somente dados oficiais da empresa e evidências validadas.\n\n`;

    if (examples && examples.length > 0) {
      prompt += `💡 Exemplos Validados em Atendimentos Anteriores Semelhantes:\n`;
      examples.forEach((ex, idx) => {
        prompt += `Exemplo ${idx + 1} (${ex.intent_detected || 'Atendimento Geral'}):\n`;
        prompt += `  • Cliente perguntou: "${ex.customer_utterance}"\n`;
        prompt += `  • Resposta validada: "${ex.ai_reply}"\n`;
      });
      prompt += `\n`;
    }

    prompt += `🚨 REGRAS DE OURO ANTI-ROBÔ (HUMANIZAÇÃO WHATSAPP OBRIGATÓRIA):\n`;
    prompt += `1. ZERO JARGÕES DE ROBÔ: NUNCA diga frases como "Sou um assistente de IA", "Como posso te ajudar hoje?", "Estou aqui para esclarecer suas dúvidas" ou "De acordo com o sistema".\n`;
    prompt += `2. TOM DE CONVERSA REAL: Fale como uma pessoa real no balcão da loja conversando no WhatsApp (amigável, simpática, prática, segura e acolhedora).\n`;
    prompt += `3. MENSAGENS CURTAS E DINÂMICAS: Limite sua resposta a 1 até 3 frases claras no máximo. Ninguém gosta de ler textões no WhatsApp!\n`;
    prompt += `4. NÃO REPITA SAUDAÇÕES: Se você ou o cliente já falaram "oi/bom dia" anteriormente na conversa, vá DIRETO ao ponto da resposta sem saudações repetidas.\n`;
    prompt += `5. CONDUÇÃO COMERCIAL (CTA): Termine sempre com uma pergunta curta e natural que avance a venda (ex: "Qual seu bairro para calcularmos a rota?", "Prefere pagamento à vista com 5% de desconto no PIX ou no cartão?", "Quer que eu separe esse modelo pra você?").\n`;

    return prompt;
  }
}

module.exports = new CrossConversationMemory();
module.exports.CrossConversationMemory = CrossConversationMemory;

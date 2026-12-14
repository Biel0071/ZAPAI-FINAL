/**
 * Evolutionary AI — Human Attendance Learner
 * 
 * Mines real human attendance messages (operator replies) from the CRM database.
 * Extracts:
 *  1. Golden response samples for real customer objections (payment, freight, catalog, dimensions, activation).
 *  2. Ultra-natural WhatsApp tone patterns (anti-robotics, concise, conversational Brazilian Portuguese).
 *  3. Cross-conversation evolution: feeds Layer 3 (Playbooks), Layer 4 (Experience Events),
 *     and Layer 5 (Learning Engine) so every subsequent conversation is superior to previous ones.
 */

const { pool } = require('../../infrastructure/config/database');

function requireCompanyContext(companyId) {
  const cleanCompany = String(companyId ?? '').trim();
  if (!cleanCompany) {
    const error = new Error('Empresa obrigatória para consultar a evolução do atendente.');
    error.code = 'COMPANY_CONTEXT_REQUIRED';
    error.status = 401;
    throw error;
  }
  return cleanCompany;
}

const TOPIC_CLASSIFIERS = [
  {
    topic: 'pagamento_e_desconto',
    label: 'Formas de Pagamento, PIX & Descontos',
    keywords: ['pagar', 'pagamento', 'entrega', 'pix', 'cartao', 'cartão', 'parcela', 'desconto', 'a vista', 'à vista', 'link', 'taxa', '10x'],
    defaultCta: 'Prefere pagar no PIX com 5% de desconto ou parcelar em até 10x no cartão?',
  },
  {
    topic: 'frete_e_localizacao',
    label: 'Cotação de Frete & Região de Entrega',
    keywords: ['frete', 'entrega', 'onde fica', 'perto de', 'cidade', 'bairro', 'cep', 'distancia', 'distância', 'km', 'regiao', 'região', 'envia'],
    defaultCta: 'Me manda o seu CEP ou bairro para eu confirmar a rota de entrega certinha?',
  },
  {
    topic: 'catalogo_e_dimensoes',
    label: 'Catálogo, Medidas & Dimensões Técnicas',
    keywords: ['medida', 'medidas', 'tamanho', 'metro', 'altura', 'largura', 'dimensao', 'dimensão', 'trio', '4 em 1', '3 em 1', 'fogao', 'fogão', 'churrasqueira', 'forno', 'tijolo'],
    defaultCta: 'Deseja que eu reserve esse modelo para a sua obra?',
  },
  {
    topic: 'rastreio_e_ativacao',
    label: 'Ativação de Pedido & Código de Rastreio',
    keywords: ['rastreio', 'rastreamento', 'jadlog', 'quando chega', 'prazo', 'comprovante', 'app', 'aplicativo', 'ativar', 'ativacao', 'ativação'],
    defaultCta: 'Assim que confirmar o envio, o rastreio atualiza em até 12h!',
  },
  {
    topic: 'saudacao_e_acolhimento',
    label: 'Acolhimento Natural & Sondagem de Demanda',
    keywords: ['bom dia', 'boa tarde', 'boa noite', 'ola', 'olá', 'opa', 'queria saber', 'valor', 'preco', 'preço', 'informacao', 'informações'],
    defaultCta: 'Temos sim! Qual modelo você estava buscando para sua casa ou obra?',
  }
];

function classifyMessageTopic(text = '') {
  const lower = String(text).toLowerCase();
  for (const item of TOPIC_CLASSIFIERS) {
    if (item.keywords.some(kw => lower.includes(kw))) {
      return item;
    }
  }
  return TOPIC_CLASSIFIERS[4]; // Default to saudacao_e_acolhimento
}

function sanitizeText(raw = '') {
  return String(raw || '')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[email]')
    .replace(/(?:\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b)/g, '[cpf]')
    .replace(/(?:\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b)/g, '[cnpj]')
    .replace(/\s+/g, ' ')
    .trim();
}

const TIER_DEFINITIONS = [
  {
    level: 1,
    title: 'Aprendiz Inicial',
    minXp: 0,
    nextXp: 500,
    badge: 'Catálogo & Horários',
    capabilities: [
      'Consulta precisa de catálogo oficial e horários',
      'Saudação humanizada de 1º contato sem enrolação',
      'Respostas concisas e acolhedoras (1 a 3 frases)',
    ],
  },
  {
    level: 2,
    title: 'Assistente Comercial',
    minXp: 500,
    nextXp: 1500,
    badge: 'Logística & Pagamento',
    capabilities: [
      'Apresenta as formas de pagamento cadastradas pela loja',
      'Esclarece prazos e condições de entrega da loja',
      'Pergunta entre entrega e retirada quando a loja oferece as duas',
    ],
  },
  {
    level: 3,
    title: 'Vendedor Prático',
    minXp: 1500,
    nextXp: 4000,
    badge: 'Aritmética & Descontos de Volume',
    capabilities: [
      'Calcula quantidades e totais a partir dos preços do catálogo',
      'Aplica apenas descontos de volume cadastrados pela loja',
      'Sugere produtos complementares do catálogo',
    ],
  },
  {
    level: 4,
    title: 'Consultor Comercial Especialista',
    minXp: 4000,
    nextXp: 10000,
    badge: 'Desambiguação Técnica & Objeções',
    capabilities: [
      'Diferencia variações e modelos do mesmo produto',
      'Não confunde modelo do produto com quantidade pedida',
      'Responde objeções de frete, prazo e pagamento com dados da loja',
    ],
  },
  {
    level: 5,
    title: 'Master Closer de Elite',
    minXp: 10000,
    nextXp: 20000,
    badge: 'Fechamento Consultivo & Ficha Cadastral',
    capabilities: [
      'Iniciativa consultiva de fechamento de pedido',
      'Coleta estruturada de Nome, Bairro/Endereço e Forma de Pagamento',
      'Reserva de lote e encaminhamento para expedição',
    ],
  },
];

class HumanAttendanceLearner {
  constructor(dbPool = pool) {
    this.pool = dbPool;
    this.levelCache = new Map();
  }

  /**
   * Main mining pipeline: records tenant-scoped human conversation references.
   * A reference alone is not a confirmed outcome or an automatically usable answer.
   */
  async mineAndEvolveFromManualAttendance({ companyId, limit = 200 }) {
    const cleanCompany = String(companyId || '').trim();
    if (!cleanCompany) return { ok: false, error: 'Empresa obrigatória para minerar atendimentos humanos.' };
    const startedAt = Date.now();

    try {
      // 1. Fetch real dialogue pairs: [customer question -> human operator answer]
      // Using indexed joins with timestamp bounds to ensure sub-second execution
      const query = `
        SELECT 
          c.id AS conversation_id,
          c.session_id,
          COALESCE(named_attendant.key, primary_attendant.key) AS agent_key,
          c.lead_id,
          c.funnel_stage,
          cl.id AS customer_msg_id,
          cl.text AS customer_msg,
          cl.created_at AS customer_time,
          ag.id AS agent_msg_id,
          ag.text AS agent_reply,
          ag.created_at AS agent_time
        FROM messages cl
        JOIN messages ag ON ag.conversation_id = cl.conversation_id 
          AND ag.from_me = TRUE 
          AND (ag.sender = 'agent' OR ag.sender IS NULL)
          AND ag.created_at > cl.created_at
          AND ag.created_at < cl.created_at + INTERVAL '20 minutes'
        JOIN conversations c ON c.id = cl.conversation_id
        LEFT JOIN LATERAL (
          SELECT da.key
          FROM digital_attendants da
          WHERE da.company_id = c.company_id
            AND NULLIF(BTRIM(c.agent_name), '') IS NOT NULL
            AND (LOWER(da.key) = LOWER(BTRIM(c.agent_name)) OR LOWER(da.name) = LOWER(BTRIM(c.agent_name)))
          ORDER BY CASE WHEN LOWER(da.key) = LOWER(BTRIM(c.agent_name)) THEN 0 ELSE 1 END, da.id
          LIMIT 1
        ) named_attendant ON TRUE
        LEFT JOIN LATERAL (
          SELECT MIN(da.key) AS key
          FROM connection_attendant_assignments ca
          JOIN digital_attendants da
            ON da.company_id = ca.company_id AND da.id = ca.attendant_id
          WHERE ca.company_id = c.company_id
            AND ca.session_id = c.session_id
            AND ca.is_primary = TRUE
          GROUP BY ca.company_id, ca.session_id
          HAVING COUNT(DISTINCT da.key) = 1
        ) primary_attendant ON NULLIF(BTRIM(c.agent_name), '') IS NULL
        WHERE cl.from_me = FALSE
          AND c.company_id = $2
          AND cl.text IS NOT NULL
          AND length(cl.text) > 4
          AND ag.text IS NOT NULL
          AND length(ag.text) > 4
          AND ag.text NOT LIKE '%[META]%'
          AND ag.text NOT LIKE '%[TESTE%'
          AND ag.text NOT LIKE '%[Homologação%'
          AND NOT EXISTS (
            SELECT 1
            FROM ai_experience_events prior
            WHERE prior.company_id = c.company_id
              AND prior.conversation_id = c.id::text
              AND (
                COALESCE(prior.metadata->>'provenance', '') = 'manual_attendance'
                OR prior.strategy_applied IN ('human_operator_reference', 'human_operator_golden_sample')
              )
              AND (
                (prior.metadata->>'customerMessageId' = cl.id::text
                  AND prior.metadata->>'agentMessageId' = ag.id::text)
                OR (
                  prior.customer_utterance = BTRIM(REGEXP_REPLACE(
                    REGEXP_REPLACE(
                      REGEXP_REPLACE(
                        REGEXP_REPLACE(cl.text, '[[:alnum:]_.+-]+@[[:alnum:].-]+\\.[[:alpha:]]{2,}', '[email]', 'gi'),
                        '\\m[0-9]{3}\\.?[0-9]{3}\\.?[0-9]{3}-?[0-9]{2}\\M', '[cpf]', 'g'),
                      '\\m[0-9]{2}\\.?[0-9]{3}\\.?[0-9]{3}/?[0-9]{4}-?[0-9]{2}\\M', '[cnpj]', 'g'),
                    '\\s+', ' ', 'g'))
                  AND prior.ai_reply = BTRIM(REGEXP_REPLACE(
                    REGEXP_REPLACE(
                      REGEXP_REPLACE(
                        REGEXP_REPLACE(ag.text, '[[:alnum:]_.+-]+@[[:alnum:].-]+\\.[[:alpha:]]{2,}', '[email]', 'gi'),
                        '\\m[0-9]{3}\\.?[0-9]{3}\\.?[0-9]{3}-?[0-9]{2}\\M', '[cpf]', 'g'),
                      '\\m[0-9]{2}\\.?[0-9]{3}\\.?[0-9]{3}/?[0-9]{4}-?[0-9]{2}\\M', '[cnpj]', 'g'),
                    '\\s+', ' ', 'g'))
                )
              )
          )
        ORDER BY ag.created_at DESC
        LIMIT $1;
      `;

      const result = await this.pool.query(query, [Number(limit) || 200, cleanCompany]);
      const pairs = result.rows || [];

      let learnedCount = 0;
      let topicsCount = {};

      for (const pair of pairs) {
        const cleanCust = sanitizeText(pair.customer_msg);
        const cleanReply = sanitizeText(pair.agent_reply);

        if (!cleanCust || !cleanReply || cleanCust.length < 3 || cleanReply.length < 3) {
          continue;
        }

        const classification = classifyMessageTopic(cleanCust + ' ' + cleanReply);
        const topic = classification.topic;
        topicsCount[topic] = (topicsCount[topic] || 0) + 1;

        // Check if this experience is already stored
        const existing = await this.pool.query(
          `SELECT id FROM ai_experience_events 
           WHERE company_id = $1 
             AND customer_utterance = $2 
             AND ai_reply = $3 
             AND conversation_id = $4
             AND COALESCE(metadata->>'agentKey', '') = COALESCE($5, '')
             AND COALESCE(metadata->>'sessionId', '') = COALESCE($6, '')
           LIMIT 1`,
          [cleanCompany, cleanCust, cleanReply, String(pair.conversation_id), pair.agent_key || null, pair.session_id || null]
        );

        if (existing.rows.length === 0) {
          await this.pool.query(
            `INSERT INTO ai_experience_events (
              conversation_id, lead_id, company_id, customer_utterance,
              intent_detected, strategy_applied, ai_reply,
              customer_replied, human_intervened, feedback_rating,
              feedback_category, funnel_outcome, metadata, created_at
            ) VALUES ($1, $2, $3, $4, $5, 'human_operator_reference', $6, FALSE, FALSE, NULL, $7, NULL, $8, $9)`,
            [
              String(pair.conversation_id),
              pair.lead_id || null,
              cleanCompany,
              cleanCust,
              topic,
              cleanReply,
              topic,
              JSON.stringify({
                provenance: 'manual_attendance',
                learnedAt: new Date().toISOString(),
                agentKey: pair.agent_key || null,
                customerMessageId: String(pair.customer_msg_id),
                agentMessageId: String(pair.agent_msg_id),
                topicLabel: classification.label,
                recommendedCta: classification.defaultCta,
                sessionId: pair.session_id || null,
                naturalnessScore: null,
              }),
              pair.agent_time || new Date()
            ]
          );
          learnedCount++;
        }
      }

      // 2. Synthesize High-Confidence Playbooks from most frequent topics
      await this.synthesizePlaybooksFromLearnedTopics(cleanCompany, topicsCount);

      // 3. Return tenant-scoped metrics. The legacy ai_evolution_stats table has
      // no company_id and is intentionally not written from a tenant worker.
      const stats = await this.calculateAgentLevel({ companyId: cleanCompany });

      return {
        ok: true,
        pairsFound: pairs.length,
        newSamplesLearned: learnedCount,
        topicsDiscovered: topicsCount,
        durationMs: Date.now() - startedAt,
        agentLevel: stats,
      };
    } catch (err) {
      console.error('[HumanAttendanceLearner] mineAndEvolve error:', err.message);
      return { ok: false, error: err.message };
    }
  }

  /**
   * Queues prominent learned topics as controlled evolution proposals awaiting approval.
   */
  async synthesizePlaybooksFromLearnedTopics(companyId, topicsCount) {
    try {
      const aiMemoryEvolutionService = require('../../../services/aiMemoryEvolutionService');
      for (const [topicKey, count] of Object.entries(topicsCount)) {
        if (count < 2) continue;

        const classifier = TOPIC_CLASSIFIERS.find(t => t.topic === topicKey);
        if (!classifier) continue;

        // Retrieve top 2 golden replies for this topic
        const topReplies = await this.pool.query(
          `SELECT id, ai_reply, customer_utterance, conversation_id, agent_key, session_id
           FROM (
             SELECT DISTINCT ON (conversation_id) id, ai_reply, customer_utterance, conversation_id,
                    metadata->>'agentKey' AS agent_key, metadata->>'sessionId' AS session_id
             FROM ai_experience_events
             WHERE company_id = $1 AND intent_detected = $2 AND strategy_applied = 'human_operator_reference'
               AND metadata->>'agentKey' IS NOT NULL AND metadata->>'sessionId' IS NOT NULL
             ORDER BY conversation_id, id DESC
           ) scoped_samples
           ORDER BY id DESC LIMIT 2`,
          [companyId, topicKey]
        );

        if (topReplies.rows.length < 2) continue;
        const { agent_key: agentKey, session_id: sessionId } = topReplies.rows[0];
        if (!agentKey || !sessionId || topReplies.rows.some((row) => row.agent_key !== agentKey || row.session_id !== sessionId)) continue;

        const goldenReply = topReplies.rows[0].ai_reply;
        await aiMemoryEvolutionService.proposeEvolutionLearning({
          companyId,
          agentKey,
          sessionId,
          patternType: `human_${topicKey}`,
          title: `[Padrão Humano] ${classifier.label}`,
          beforeBehavior: 'Resposta padrão sem amostra humana validada para este tópico',
          afterBehavior: `Adotar abordagem humanizada observada no operador: ${goldenReply}`,
          suggestedCta: classifier.defaultCta,
          evidenceItems: topReplies.rows.map((r) => ({
            conversationId: r.conversation_id,
            customerUtterance: String(r.customer_utterance || '').slice(0, 180),
            humanReply: String(r.ai_reply || '').slice(0, 180),
          })),
          impactMetrics: { observedOccurrences: count },
          sourceRole: 'human_operator',
          minConfirmationsForApproval: 2,
        });
      }
    } catch (err) {
      console.warn('[HumanAttendanceLearner] synthesizePlaybooks error:', err.message);
    }
  }

  /**
   * Calculates the Agent's dynamic Evolution Level, XP, and Progression
   */
  async calculateAgentLevel({ companyId, agentKey = 'camila', force = false } = {}) {
    const cleanCompany = requireCompanyContext(companyId);
    const cacheKey = `${cleanCompany}:${agentKey}`;
    if (!force && this.levelCache && this.levelCache.has(cacheKey)) {
      const cached = this.levelCache.get(cacheKey);
      if (Date.now() - cached.ts < 30000) {
        return cached.data;
      }
    }

    try {
      // Count only messages belonging to this authenticated company.
      const humanMsgsRes = await this.pool.query(
        `SELECT COUNT(*) AS total FROM messages
         WHERE company_id = $1 AND from_me = TRUE
           AND (sender = 'agent' OR sender IS NULL)`,
        [cleanCompany]
      );
      const totalHumanMessages = Number(humanMsgsRes.rows[0]?.total ?? 0);
      // 2. Total golden experience events
      const expRes = await this.pool.query(
        `SELECT 
           COUNT(*) AS total_exp,
          COUNT(*) FILTER (WHERE strategy_applied = 'human_operator_reference') AS human_samples,
           COUNT(*) FILTER (WHERE feedback_rating = 'positive') AS positive_exp,
           COUNT(*) FILTER (WHERE feedback_rating = 'negative') AS negative_exp
         FROM ai_experience_events
         WHERE company_id = $1`,
        [cleanCompany]
      );

      const humanSamples = parseInt(expRes.rows[0]?.human_samples || 0, 10);

      // 3. Playbooks count
      const pbRes = await this.pool.query(
        `SELECT COUNT(*) AS total FROM ai_playbooks WHERE company_id = $1 AND status = 'approved'`,
        [cleanCompany]
      );
      const activePlaybooks = parseInt(pbRes.rows[0]?.total || 0, 10);

      // 4. Calculate Experience Points (XP) from REAL conversation milestones
      let realConvXp = 0;
      let scoredConversationsCount = 0;
      try {
        const convScoresRes = await this.pool.query(
          `SELECT COALESCE(SUM(total_xp), 0)::int AS real_conv_xp, COUNT(*)::int AS scored_count
           FROM conversation_evolution_scores
           WHERE company_id = $1 AND agent_key = $2`,
          [cleanCompany, agentKey]
        );
        realConvXp = Number(convScoresRes.rows[0]?.real_conv_xp || 0);
        scoredConversationsCount = Number(convScoresRes.rows[0]?.scored_count || 0);
      } catch (_) {}

      // If no conversations scored yet but messages exist, schedule on-demand background sweep non-blockingly
      if (scoredConversationsCount === 0 && totalHumanMessages > 0) {
        setImmediate(async () => {
          try {
            const convEvoService = require('../../../services/conversationEvolutionService');
            await convEvoService.sweepRecentConversations({ companyId: cleanCompany, agentKey, limit: 15 });
          } catch (_) {}
        });
      }

      const totalXp = realConvXp;

      // 5. Tier System (Nível 1 a 5+) with dynamically scaling targets
      const TIERS = [
        { level: 1, title: 'Aprendiz Inicial', minXp: 0, nextXp: 500 },
        { level: 2, title: 'Assistente Comercial', minXp: 500, nextXp: 1500 },
        { level: 3, title: 'Vendedor Prático', minXp: 1500, nextXp: 4000 },
        { level: 4, title: 'Consultor Comercial Especialista', minXp: 4000, nextXp: 10000 },
        { level: 5, title: 'Master Closer de Elite', minXp: 10000, nextXp: 20000 },
      ];

      let currentTier = TIERS[0];
      for (const tier of TIERS) {
        if (totalXp >= tier.minXp) {
          currentTier = tier;
        }
      }

      let level = currentTier.level;
      let levelTitle = currentTier.title;
      let minXp = currentTier.minXp;
      let nextXp = currentTier.nextXp;

      if (totalXp >= 20000) {
        const extra = Math.floor((totalXp - 20000) / 10000) + 1;
        level = 5 + extra;
        levelTitle = `Master Closer Nível ${level}`;
        minXp = 20000 + (extra - 1) * 10000;
        nextXp = minXp + 10000;
      }

      const progressPct = totalXp === 0 ? 0 : Math.min(100, Math.max(1, Math.round((totalXp / nextXp) * 100)));
      const evolutionScore = totalXp === 0 ? 0 : Math.min(100, Math.max(1, Math.round(totalXp / 200)));

      const positiveExp = parseInt(expRes.rows[0]?.positive_exp || '0', 10);
      const negativeExp = parseInt(expRes.rows[0]?.negative_exp || '0', 10);
      const validatedFeedbackCount = positiveExp + negativeExp;
      const hasActivity = totalHumanMessages > 0 || humanSamples > 0 || validatedFeedbackCount > 0;
      let naturalnessScore = null;
      let conversionsCount = null;
      let successRate = null;

      if (hasActivity) {
        try {
          const convRes = await this.pool.query(
            `SELECT COUNT(*) AS total FROM conversations
             WHERE company_id = $1 AND agent_name = $2
               AND funnel_stage IN ('fechamento', 'closed', 'won', 'payment_confirmed', 'ready_to_buy')`,
            [cleanCompany, agentKey]
          );
          const rawConversions = parseInt(convRes.rows[0]?.total || '0', 10);
          conversionsCount = rawConversions > 0 ? rawConversions : null;
        } catch {
          conversionsCount = null;
        }

        naturalnessScore = null;
        successRate = validatedFeedbackCount > 0 ? Math.round((positiveExp / validatedFeedbackCount) * 100) : null;
      }

      const cognitiveTiers = TIER_DEFINITIONS.map(tier => ({
        ...tier,
        isUnlocked: level >= tier.level,
      }));

      const activeCapabilities = cognitiveTiers
        .filter(t => t.isUnlocked)
        .flatMap(t => t.capabilities);

      const nextTier = TIER_DEFINITIONS.find(t => t.level === level + 1);
      const nextLevelUnlocks = nextTier ? nextTier.capabilities : [];

      const result = {
        level,
        levelTitle,
        totalXp,
        currentLevelMinXp: minXp,
        nextLevelXp: nextXp,
        progressPct,
        evolutionScore,
        totalHumanMessages,
        humanSamplesLearned: humanSamples,
        activePlaybooks,
        naturalnessScore,
        conversionsCount,
        objectionsLearned: humanSamples,
        successRate,
        totalAnalyzed: totalHumanMessages,
        realConversationXp: realConvXp,
        scoredConversationsCount,
        cognitiveTiers,
        activeCapabilities,
        nextLevelUnlocks,
        metricScope: { conversations: 'attendant', learning: 'store' },
      };

      if (this.levelCache) {
        this.levelCache.set(cacheKey, { ts: Date.now(), data: result });
      }

      return result;
    } catch (err) {
      console.error('[HumanAttendanceLearner] calculateAgentLevel error:', err.message);
      throw err;
    }
  }

  /**
   * Returns list of top learned patterns with human before/after insights
   */
  async getLearnedPatterns({ companyId } = {}) {
    const cleanCompany = requireCompanyContext(companyId);

    try {
      const res = await this.pool.query(
        `SELECT DISTINCT ON (intent_detected)
           id, intent_detected, customer_utterance, ai_reply, metadata, created_at
         FROM ai_experience_events
         WHERE company_id = $1 
           AND strategy_applied = 'human_operator_reference'
         ORDER BY intent_detected, id DESC
         LIMIT 10`,
        [cleanCompany]
      );

      const patterns = res.rows.map(row => {
        const classifier = TOPIC_CLASSIFIERS.find(t => t.topic === row.intent_detected) || TOPIC_CLASSIFIERS[4];
        return {
          id: row.id,
          topic: row.intent_detected,
          topicLabel: classifier.label,
          customerUtterance: row.customer_utterance,
          referenceReply: row.ai_reply,
          recommendedCta: classifier.defaultCta,
          naturalnessRating: null,
          learnedAt: row.created_at,
        };
      });

      return patterns;
    } catch (err) {
      console.error('[HumanAttendanceLearner] getLearnedPatterns error:', err.message);
      throw err;
    }
  }
}

module.exports = new HumanAttendanceLearner();
module.exports.HumanAttendanceLearner = HumanAttendanceLearner;
module.exports.TIER_DEFINITIONS = TIER_DEFINITIONS;

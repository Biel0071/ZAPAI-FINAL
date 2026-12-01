const fs = require('fs/promises');
const path = require('path');
const { query } = require('../src/infrastructure/config/database');

const logsFilePath = path.join(__dirname, '..', '..', 'data', 'json_db', 'ai_logs.json');

function requireCompany(companyId) {
  const company = String(companyId || '').trim();
  if (!company) throw Object.assign(new Error('Verified company is required for AI logs.'), { status: 401 });
  return company;
}

function scopedLogs(logs, companyId, sessionId, agentKey = null) {
  const normAgent = agentKey && String(agentKey).toLowerCase() !== 'all' ? String(agentKey).trim().toLowerCase() : null;
  return (Array.isArray(logs) ? logs : []).filter(log =>
    String(log.companyId || '') === companyId &&
    (!sessionId || sessionId === 'all' || String(log.sessionId || '') === String(sessionId)) &&
    (!normAgent || String(log.agentKey || '').trim().toLowerCase() === normAgent)
  );
}

function logScope(companyId, sessionId, agentKey = null) {
  const params = [companyId];
  let sql = 'FROM ai_logs a JOIN conversations c ON c.id::text = a.conversation_id AND c.session_id = a.session_id WHERE c.company_id = $1';
  if (sessionId && sessionId !== 'all') {
    params.push(sessionId);
    sql += ` AND a.session_id = $${params.length}`;
  }
  if (agentKey && String(agentKey).trim() && String(agentKey).trim().toLowerCase() !== 'all') {
    params.push(String(agentKey).trim());
    sql += ` AND LOWER(COALESCE(a.agent_key, '')) = LOWER($${params.length})`;
  }
  return { sql, params };
}

function parseDateBoundary(raw, isEnd = false) {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(str)
    ? `${str}T${isEnd ? '23:59:59.999' : '00:00:00.000'}`
    : str;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

function resolveDateRange({ datePreset = 'today', startDate = null, endDate = null } = {}) {
  const rawPreset = String(datePreset || '').trim().toLowerCase();
  const hasCustomDates = Boolean(startDate || endDate);
  let preset = ['today', '7d', '30d', 'all', 'custom'].includes(rawPreset)
    ? rawPreset
    : (hasCustomDates ? 'custom' : 'today');

  if (hasCustomDates && !['today', '7d', '30d', 'all'].includes(rawPreset)) {
    preset = 'custom';
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let start = null;
  let end = null;

  if (preset === 'today') {
    start = startOfToday;
    end = null;
  } else if (preset === '7d') {
    start = new Date(now.getTime() - 7 * 86_400_000);
    end = null;
  } else if (preset === '30d') {
    start = new Date(now.getTime() - 30 * 86_400_000);
    end = null;
  } else if (preset === 'all') {
    start = null;
    end = null;
  } else if (preset === 'custom') {
    start = parseDateBoundary(startDate, false);
    end = parseDateBoundary(endDate, true);
    if (start && end && start.getTime() > end.getTime()) {
      const tmp = start;
      start = end;
      end = tmp;
    }
  }

  return {
    datePreset: preset,
    start,
    end,
    startDate: start ? start.toISOString() : null,
    endDate: end ? end.toISOString() : null,
  };
}

function formatProviderLabel(provider) {
  const p = String(provider || '').trim().toLowerCase();
  if (!p) return null;
  if (['zai', 'vps_engine', 'vps', 'api_platform', 'vps_hybrid_brain', 'vps_fallback', 'vps_fast_path'].includes(p)) {
    return 'Provedor ZAI / API Platform';
  }
  if (p === 'ollama') return 'Ollama Local';
  if (p === 'openai') return 'OpenAI';
  if (p === 'groq') return 'Groq';
  if (p === 'gemini' || p === 'google') return 'Google Gemini';
  if (p === 'claude' || p === 'anthropic') return 'Anthropic Claude';
  if (p === 'deepseek') return 'DeepSeek';
  if (p === 'openrouter') return 'OpenRouter';
  return p.toUpperCase();
}

async function ensureLogsFile() {
  try {
    await fs.access(logsFilePath);
  } catch {
    await fs.mkdir(path.dirname(logsFilePath), { recursive: true }).catch(() => {});
    await fs.writeFile(logsFilePath, '[]', 'utf8');
  }
}

async function saveLogEntry(entry, store) {
  const companyId = requireCompany(entry.companyId);
  let canonicalConversation = null;
  if (store?.databaseEnabled !== false && entry.sessionId) {
    try {
      canonicalConversation = (await query(`
        SELECT c.id, c.session_id FROM conversations c
        LEFT JOIN leads l ON l.id = c.lead_id AND l.company_id = c.company_id
        WHERE c.company_id = $1 AND c.session_id = $3
          AND (c.id::text = $2 OR l.phone = $2 OR c.remote_jid = $2)
        ORDER BY c.updated_at DESC LIMIT 1
      `, [companyId, String(entry.conversationId || ''), entry.sessionId])).rows[0] || null;
    } catch (error) {
      console.warn('[aiLogService] Conversation ownership could not be confirmed:', error.message);
    }
  }
  const logEntry = {
    id: entry.id || Date.now() + Math.random().toString(36).substr(2, 5),
    companyId,
    timestamp: entry.timestamp || new Date().toISOString(),
    conversationId: canonicalConversation ? String(canonicalConversation.id) : String(entry.conversationId || ''),
    contactName: entry.contactName || '',
    messageSent: entry.messageSent || '',
    messageReceived: entry.messageReceived || '',
    provider: entry.provider || 'zai',
    model: entry.model || '',
    promptTokens: Number(entry.promptTokens) || 0,
    completionTokens: Number(entry.completionTokens) || 0,
    totalTokens: Number(entry.totalTokens) || 0,
    sessionId: entry.sessionId || null,
    agentKey: entry.agentKey || null,
    routingMode: entry.routingMode || null,
    credentialScope: entry.credentialScope || null,
    latencyMs: entry.latencyMs != null ? Math.round(Number(entry.latencyMs) || 0) : null,
    estimatedCostUsd: entry.estimatedCostUsd != null ? Number(entry.estimatedCostUsd) : 0,
    effectiveConfig: entry.effectiveConfig || {},
  };

  // 1. Save to in-memory store
  if (store) {
    if (!Array.isArray(store.aiLogs)) {
      store.aiLogs = [];
    }
    store.aiLogs.unshift(logEntry);
    if (store.aiLogs.length > 200) {
      store.aiLogs = store.aiLogs.slice(0, 200);
    }
  }

  // 2. Save to data/ai_logs.json
  try {
    await ensureLogsFile();
    let currentLogs = [];
    try {
      const content = await fs.readFile(logsFilePath, 'utf8');
      currentLogs = JSON.parse(content || '[]');
    } catch {
      currentLogs = [];
    }
    currentLogs.unshift(logEntry);
    // Keep last 500 logs in JSON
    if (currentLogs.length > 500) {
      currentLogs = currentLogs.slice(0, 500);
    }
    await fs.writeFile(logsFilePath, JSON.stringify(currentLogs, null, 2), 'utf8');
  } catch (err) {
    console.error('[aiLogService] Failed to save to JSON file:', err.message);
  }

  // 3. Save to database if enabled
  // Schema has no company column: only canonical conversation ids are persisted
  // to SQL. Unowned historical phone-only records are excluded by the read JOIN.
  if (canonicalConversation) {
    try {
      await query(
        `INSERT INTO ai_logs (
          conversation_id, contact_name, message_sent, message_received, provider, model,
          prompt_tokens, completion_tokens, total_tokens, timestamp, session_id,
          company_id, agent_key, routing_mode, credential_scope, latency_ms, estimated_cost_usd, effective_config
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb)`,
        [
          logEntry.conversationId,
          logEntry.contactName,
          logEntry.messageSent,
          logEntry.messageReceived,
          logEntry.provider,
          logEntry.model,
          logEntry.promptTokens,
          logEntry.completionTokens,
          logEntry.totalTokens,
          logEntry.timestamp,
          logEntry.sessionId,
          logEntry.companyId,
          logEntry.agentKey,
          logEntry.routingMode,
          logEntry.credentialScope,
          logEntry.latencyMs,
          logEntry.estimatedCostUsd,
          JSON.stringify(logEntry.effectiveConfig || {}),
        ]
      );
    } catch (err) {
      console.warn('[aiLogService] Failed to insert into Postgres ai_logs:', err.message);
    }
  }
}

async function getLogs(store, sessionId, verifiedCompanyId) {
  const companyId = requireCompany(verifiedCompanyId);
  // If DB is enabled, load from DB
  if (store?.databaseEnabled !== false) {
    try {
      const scope = logScope(companyId, sessionId);
      const res = await query(`SELECT a.id, a.timestamp, a.conversation_id AS "conversationId", a.contact_name AS "contactName",
        a.message_sent AS "messageSent", a.message_received AS "messageReceived", a.provider, a.model,
        a.prompt_tokens AS "promptTokens", a.completion_tokens AS "completionTokens", a.total_tokens AS "totalTokens"
        ${scope.sql} ORDER BY a.timestamp DESC LIMIT 100`, scope.params);
      return res.rows;
    } catch (err) {
      console.warn('[aiLogService] Failed to query database logs, falling back to JSON:', err.message);
    }
  }

  // Fallback to JSON
  try {
    await ensureLogsFile();
    const content = await fs.readFile(logsFilePath, 'utf8');
    const parsed = JSON.parse(content || '[]');
    let logs = scopedLogs(parsed, companyId, sessionId);
    if (sessionId && sessionId !== 'all') {
      logs = logs.filter(log => log.sessionId === sessionId);
    }
    return logs.slice(0, 100);
  } catch {
    let logs = scopedLogs(store?.aiLogs, companyId, sessionId);
    if (sessionId && sessionId !== 'all') {
      logs = logs.filter(log => log.sessionId === sessionId);
    }
    return logs;
  }
}

async function getMetrics(store, sessionId, verifiedCompanyId, options = {}) {
  const companyId = requireCompany(verifiedCompanyId);
  const { datePreset, start, end, startDate, endDate } = resolveDateRange(options || {});
  const agentKey = options?.agentKey && String(options.agentKey).toLowerCase() !== 'all'
    ? String(options.agentKey).trim()
    : null;
  const hasExplicitFilter = Boolean(
    options && (
      (options.datePreset && String(options.datePreset).toLowerCase() !== 'today') ||
      options.startDate ||
      options.endDate ||
      agentKey
    )
  );

  let tokensToday = 0;
  let tokensTotal = 0;
  let tokens30d = 0;
  let promptTokensToday = 0;
  let completionTokensToday = 0;
  let messagesToday = 0;
  let repliesInPeriod = 0;
  let tokensInPeriod = 0;
  let promptTokensInPeriod = 0;
  let completionTokensInPeriod = 0;
  let estimatedCostToday = null;
  let avgLatencyMs = null;
  let memoryFacts = 0;
  let providerLabel = null;
  let tokensPerConversation = {};

  if (store?.databaseEnabled !== false) {
    try {
      // 1. Get tokens consumed today + cumulative from ai_logs
      const scope = logScope(companyId, sessionId, agentKey);
      const todayRes = await query(`SELECT COALESCE(SUM(a.total_tokens), 0) AS total,
        COALESCE(SUM(a.prompt_tokens), 0) AS prompt, COALESCE(SUM(a.completion_tokens), 0) AS completion,
        COALESCE(SUM(a.estimated_cost_usd), 0) AS total_cost,
        AVG(a.latency_ms) FILTER (WHERE a.latency_ms IS NOT NULL) AS avg_latency,
        COUNT(*) AS count ${scope.sql} AND a.timestamp >= CURRENT_DATE`, scope.params);
      if (todayRes.rows.length > 0) {
        const row = todayRes.rows[0];
        tokensToday = Number(row.total);
        promptTokensToday = Number(row.prompt);
        completionTokensToday = Number(row.completion);
        messagesToday = Number(row.count);
        estimatedCostToday = row.total_cost != null ? Number(Number(row.total_cost).toFixed(6)) : null;
        avgLatencyMs = row.avg_latency != null ? Math.round(Number(row.avg_latency)) : null;
      }

      try {
        const totalRes = await query(
          `SELECT COALESCE(SUM(a.total_tokens), 0) AS tokens_total,
                  COALESCE(SUM(a.total_tokens) FILTER (WHERE a.timestamp >= NOW() - INTERVAL '30 days'), 0) AS tokens_30d
           ${scope.sql}`,
          scope.params
        );
        if (totalRes.rows.length > 0) {
          tokensTotal = Number(totalRes.rows[0].tokens_total || 0);
          tokens30d = Number(totalRes.rows[0].tokens_30d || 0);
        }
      } catch {
        /* ignore cumulative aggregation fallback */
      }

      // If ai_logs has 0 tokens today, check today's AI messages in the messages table
      if (tokensToday === 0 || messagesToday === 0) {
        try {
          const aiMsgRes = await query(
            `SELECT
               COUNT(*)::int AS count,
               COALESCE(SUM(LENGTH(COALESCE(text, content, ''))), 0)::int AS total_chars
             FROM messages
             WHERE (LOWER(COALESCE(sender, '')) IN ('ai', 'bot', 'assistant') OR message_origin = 'ai')
               AND (COALESCE(created_at, timestamp) AT TIME ZONE 'UTC') >= DATE_TRUNC('day', NOW())
               AND ($1::text IS NULL OR company_id = $1)
               AND ($2::text IS NULL OR session_id = $2)`,
            [companyId, sessionId && sessionId !== 'all' ? sessionId : null]
          );
          if (aiMsgRes?.rows?.[0]) {
            const aiMsgCount = Number(aiMsgRes.rows[0].count || 0);
            const totalChars = Number(aiMsgRes.rows[0].total_chars || 0);
            if (aiMsgCount > 0) {
              const estimatedCompletion = Math.ceil(totalChars / 4);
              const estimatedPrompt = aiMsgCount * 1250;
              completionTokensToday = Math.max(completionTokensToday, estimatedCompletion);
              promptTokensToday = Math.max(promptTokensToday, estimatedPrompt);
              tokensToday = promptTokensToday + completionTokensToday;
              messagesToday = Math.max(messagesToday, aiMsgCount);
            }
          }
        } catch (msgErr) {
          console.warn('[aiLogService] Failed to query today messages for token estimation:', msgErr.message);
        }
      }

      // 1b. Period-scoped aggregation (respects datePreset / startDate / endDate / agentKey)
      if (!hasExplicitFilter) {
        repliesInPeriod = messagesToday;
        tokensInPeriod = tokensToday;
        promptTokensInPeriod = promptTokensToday;
        completionTokensInPeriod = completionTokensToday;
      } else {
        const periodParams = [...scope.params];
        let periodWhere = '';
        if (start) {
          periodParams.push(start.toISOString());
          periodWhere += ` AND a.timestamp >= $${periodParams.length}`;
        }
        if (end) {
          periodParams.push(end.toISOString());
          periodWhere += ` AND a.timestamp <= $${periodParams.length}`;
        }

        const periodRes = await query(
          `SELECT COALESCE(SUM(a.total_tokens), 0) AS total,
                  COALESCE(SUM(a.prompt_tokens), 0) AS prompt,
                  COALESCE(SUM(a.completion_tokens), 0) AS completion,
                  COUNT(*)::int AS count
           ${scope.sql}${periodWhere}`,
          periodParams
        );
        if (periodRes.rows.length > 0) {
          tokensInPeriod = Number(periodRes.rows[0].total || 0);
          promptTokensInPeriod = Number(periodRes.rows[0].prompt || 0);
          completionTokensInPeriod = Number(periodRes.rows[0].completion || 0);
          repliesInPeriod = Number(periodRes.rows[0].count || 0);
        }

        if (repliesInPeriod === 0 || tokensInPeriod === 0) {
          try {
            const msgParams = [companyId, sessionId && sessionId !== 'all' ? sessionId : null];
            let msgWhere = '';
            if (start) {
              msgParams.push(start.toISOString());
              msgWhere += ` AND COALESCE(created_at, timestamp) >= $${msgParams.length}`;
            }
            if (end) {
              msgParams.push(end.toISOString());
              msgWhere += ` AND COALESCE(created_at, timestamp) <= $${msgParams.length}`;
            }
            const aiMsgPeriodRes = await query(
              `SELECT
                 COUNT(*)::int AS count,
                 COALESCE(SUM(LENGTH(COALESCE(text, content, ''))), 0)::int AS total_chars
               FROM messages
               WHERE (LOWER(COALESCE(sender, '')) IN ('ai', 'bot', 'assistant') OR message_origin = 'ai')
                 AND ($1::text IS NULL OR company_id = $1)
                 AND ($2::text IS NULL OR session_id = $2)${msgWhere}`,
              msgParams
            );
            if (aiMsgPeriodRes?.rows?.[0]) {
              const aiMsgCount = Number(aiMsgPeriodRes.rows[0].count || 0);
              const totalChars = Number(aiMsgPeriodRes.rows[0].total_chars || 0);
              if (aiMsgCount > 0) {
                const estComp = Math.ceil(totalChars / 4);
                const estPrompt = aiMsgCount * 1250;
                completionTokensInPeriod = Math.max(completionTokensInPeriod, estComp);
                promptTokensInPeriod = Math.max(promptTokensInPeriod, estPrompt);
                tokensInPeriod = promptTokensInPeriod + completionTokensInPeriod;
                repliesInPeriod = Math.max(repliesInPeriod, aiMsgCount);
              }
            }
          } catch (msgPeriodErr) {
            console.warn('[aiLogService] Failed to query period messages for token estimation:', msgPeriodErr.message);
          }
        }
      }

      try {
        const provRes = await query(
          `SELECT a.provider ${scope.sql} ORDER BY a.timestamp DESC LIMIT 1`,
          scope.params
        );
        if (provRes?.rows?.[0]?.provider) {
          providerLabel = formatProviderLabel(provRes.rows[0].provider);
        }
      } catch { /* ignore */ }

      // 2. Query actual count of operational memory facts from agent_memory_nodes
      try {
        const memRes = await query(
          `SELECT COUNT(*)::int AS count FROM agent_memory_nodes WHERE ($1::text IS NULL OR company_id = $1)`,
          [companyId]
        );
        if (memRes?.rows?.[0]) {
          memoryFacts = Number(memRes.rows[0].count || 0);
        }
      } catch (memErr) {
        /* ignore */
      }

      // Fallback to conversation_memories if agent_memory_nodes has 0 facts or failed
      if (memoryFacts === 0) {
        try {
          const fallbackRes = await query(
            `SELECT COUNT(*)::int AS count FROM conversation_memories WHERE ($1::text IS NULL OR company_id = $1)`,
            [companyId]
          );
          if (fallbackRes?.rows?.[0]) {
            memoryFacts = Number(fallbackRes.rows[0].count || 0);
          }
        } catch { /* ignore */ }
      }

      // 3. Get tokens per conversation (last 30 days)
      const convRes = await query(`SELECT a.conversation_id, COALESCE(SUM(a.total_tokens), 0) AS total
        ${scope.sql} AND a.timestamp >= NOW() - INTERVAL '30 days' GROUP BY a.conversation_id`, scope.params);
      convRes.rows.forEach((row) => {
        tokensPerConversation[row.conversation_id] = Number(row.total);
      });

      return {
        tokensToday,
        tokens30d,
        tokensTotal,
        promptTokensToday,
        completionTokensToday,
        messagesToday,
        aiResponsesToday: messagesToday,
        repliesInPeriod,
        tokensInPeriod,
        promptTokensInPeriod,
        completionTokensInPeriod,
        datePreset,
        startDate,
        endDate,
        providerLabel,
        estimatedCostToday,
        memoryFacts,
        aiMemories: memoryFacts,
        avgLatencyMs,
        socketLatencyMs: null,
        model: null,
        provider: null,
        tokensPerConversation,
      };
    } catch (err) {
      console.warn('[aiLogService] Failed to query database metrics, falling back to JSON:', err.message);
      tokensToday = 0;
      promptTokensToday = 0;
      completionTokensToday = 0;
      messagesToday = 0;
      repliesInPeriod = 0;
      tokensInPeriod = 0;
      promptTokensInPeriod = 0;
      completionTokensInPeriod = 0;
      tokensPerConversation = {};
    }
  }

  // Fallback to reading JSON logs and scanning
  try {
    await ensureLogsFile();
    const content = await fs.readFile(logsFilePath, 'utf8');
    const logs = scopedLogs(JSON.parse(content || '[]'), companyId, sessionId, agentKey);
    const todayStr = new Date().toISOString().split('T')[0];

    logs.forEach((log) => {
      if (sessionId && sessionId !== 'all' && log.sessionId !== sessionId) {
        return;
      }
      const logTokens = Number(log.totalTokens) || 0;
      tokensTotal += logTokens;
      const logTime = new Date(log.timestamp).getTime();
      const logDate = String(log.timestamp || '').split('T')[0];
      if (!Number.isNaN(logTime) && logTime >= Date.now() - 30 * 86_400_000) {
        tokens30d += logTokens;
      }
      if (logDate === todayStr) {
        tokensToday += logTokens;
        promptTokensToday += Number(log.promptTokens) || 0;
        completionTokensToday += Number(log.completionTokens) || 0;
        messagesToday += 1;
      }
      if (!Number.isNaN(logTime)) {
        const inStart = !start || logTime >= start.getTime();
        const inEnd = !end || logTime <= end.getTime();
        if (inStart && inEnd) {
          tokensInPeriod += Number(log.totalTokens) || 0;
          promptTokensInPeriod += Number(log.promptTokens) || 0;
          completionTokensInPeriod += Number(log.completionTokens) || 0;
          repliesInPeriod += 1;
          if (!providerLabel && log.provider) {
            providerLabel = formatProviderLabel(log.provider);
          }
        }
      }
      if (log.conversationId && logTime >= Date.now() - 30 * 24 * 60 * 60 * 1000) {
        tokensPerConversation[log.conversationId] = (tokensPerConversation[log.conversationId] || 0) + (Number(log.totalTokens) || 0);
      }
    });
  } catch (err) {
    console.error('[aiLogService] Fallback metrics computation failed:', err.message);
  }

  return {
    tokensToday,
    tokens30d,
    tokensTotal,
    promptTokensToday,
    completionTokensToday,
    messagesToday,
    repliesInPeriod,
    tokensInPeriod,
    promptTokensInPeriod,
    completionTokensInPeriod,
    datePreset,
    startDate,
    endDate,
    providerLabel,
    tokensPerConversation,
    aiResponsesToday: messagesToday,
    estimatedCostToday: null,
    memoryFacts: memoryFacts || null,
    aiMemories: memoryFacts || 0,
    avgLatencyMs: null,
    socketLatencyMs: null,
    model: null,
    provider: null,
  };
}

module.exports = {
  saveLogEntry,
  getLogs,
  getMetrics,
  resolveDateRange,
  formatProviderLabel,
};

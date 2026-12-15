'use strict';

const axios = require('axios');
const { query } = require('../src/infrastructure/config/database');
const credentialVault = require('./aiCredentialVault');
const layaDecisionService = require('./layaDecisionService');
const zaiUsageService = require('./zaiUsageService');

const HEALTH_CACHE = new Map();
const OLLAMA_DISCOVERY_CACHE = { timestamp: 0, models: [], warmModels: [], online: false, error: null, latencyMs: null };
const OLLAMA_TTL_MS = 15 * 1000;
const QUOTA_COOLDOWN_MS = 15 * 60 * 1000;
const TRANSIENT_COOLDOWN_MS = 2 * 60 * 1000;

const ROUTING_MODES = Object.freeze(['AUTO', 'FAST', 'QUALITY', 'LOCAL', 'SPECIFIC']);

const MODEL_PRICING_AND_LIMITS = Object.freeze({
  'nvidia/nemotron-3.5-super-vl-120b-a12b': { category: 'platform', contextWindow: 131072, maxOutputTokens: 8192, supportsTemperature: true, inputPer1M: 0, outputPer1M: 0, qualityScore: 95, speedScore: 94 },
  'qwen2.5:3b': { category: 'local', contextWindow: 32768, maxOutputTokens: 4096, supportsTemperature: true, inputPer1M: 0, outputPer1M: 0, qualityScore: 84, speedScore: 86 },
  'qwen2.5:1.5b': { category: 'local', contextWindow: 32768, maxOutputTokens: 4096, supportsTemperature: true, inputPer1M: 0, outputPer1M: 0, qualityScore: 76, speedScore: 95 },
  'granite3.1-moe:3b': { category: 'local', contextWindow: 131072, maxOutputTokens: 4096, supportsTemperature: true, inputPer1M: 0, outputPer1M: 0, qualityScore: 82, speedScore: 89 },
  'qwen2.5-coder:3b': { category: 'local', contextWindow: 32768, maxOutputTokens: 4096, supportsTemperature: true, inputPer1M: 0, outputPer1M: 0, qualityScore: 83, speedScore: 85 },
  'qwen2.5-coder:1.5b': { category: 'local', contextWindow: 32768, maxOutputTokens: 4096, supportsTemperature: true, inputPer1M: 0, outputPer1M: 0, qualityScore: 73, speedScore: 90 },
  'deepseek-r1:1.5b': { category: 'local', contextWindow: 32768, maxOutputTokens: 4096, supportsTemperature: true, inputPer1M: 0, outputPer1M: 0, qualityScore: 76, speedScore: 84 },
  'qwen3.5:0.8b': { category: 'local', contextWindow: 32768, maxOutputTokens: 2048, supportsTemperature: true, inputPer1M: 0, outputPer1M: 0, qualityScore: 70, speedScore: 92 },
  'qwen2.5:0.5b': { category: 'local', contextWindow: 32768, maxOutputTokens: 2048, supportsTemperature: true, inputPer1M: 0, outputPer1M: 0, qualityScore: 60, speedScore: 98 },
  'kimi-k2': { category: 'paid', contextWindow: 131072, maxOutputTokens: 8192, supportsTemperature: true, inputPer1M: 0.6, outputPer1M: 2.5, qualityScore: 96, speedScore: 86 },
  'kimi-k2-thinking': { category: 'paid', contextWindow: 131072, maxOutputTokens: 16384, supportsTemperature: true, inputPer1M: 0.6, outputPer1M: 2.5, qualityScore: 97, speedScore: 78 },
  'laya-system1': { category: 'decision', contextWindow: 4096, maxOutputTokens: 0, supportsTemperature: false, inputPer1M: 0, outputPer1M: 0, qualityScore: 0, speedScore: 99 },
  'jev-cloud': { category: 'decision', contextWindow: 8192, maxOutputTokens: 0, supportsTemperature: false, inputPer1M: 0, outputPer1M: 0, qualityScore: 0, speedScore: 99 },
  'llama-3.3-70b-versatile': { category: 'free_tier', contextWindow: 131072, maxOutputTokens: 8192, supportsTemperature: true, inputPer1M: 0.59, outputPer1M: 0.79, qualityScore: 91, speedScore: 97 },
  'llama-3.1-8b-instant': { category: 'free_tier', contextWindow: 131072, maxOutputTokens: 8192, supportsTemperature: true, inputPer1M: 0.05, outputPer1M: 0.08, qualityScore: 79, speedScore: 99 },
  'gpt-4o-mini': { category: 'paid', contextWindow: 128000, maxOutputTokens: 16384, supportsTemperature: true, inputPer1M: 0.15, outputPer1M: 0.60, qualityScore: 89, speedScore: 90 },
  'gpt-4o': { category: 'paid', contextWindow: 128000, maxOutputTokens: 16384, supportsTemperature: true, inputPer1M: 2.50, outputPer1M: 10.00, qualityScore: 96, speedScore: 82 },
  'gpt-4.1-mini': { category: 'paid', contextWindow: 128000, maxOutputTokens: 16384, supportsTemperature: true, inputPer1M: 0.40, outputPer1M: 1.60, qualityScore: 92, speedScore: 89 },
  'gemini-2.5-flash': { category: 'free_tier', contextWindow: 1048576, maxOutputTokens: 8192, supportsTemperature: true, inputPer1M: 0.15, outputPer1M: 0.60, qualityScore: 90, speedScore: 92 },
  'gemini-2.5-pro': { category: 'paid', contextWindow: 1048576, maxOutputTokens: 8192, supportsTemperature: true, inputPer1M: 1.25, outputPer1M: 5.00, qualityScore: 96, speedScore: 80 },
  'claude-3-5-sonnet-20241022': { category: 'paid', contextWindow: 200000, maxOutputTokens: 8192, supportsTemperature: true, inputPer1M: 3.00, outputPer1M: 15.00, qualityScore: 97, speedScore: 84 },
  'claude-3-5-haiku-20241022': { category: 'paid', contextWindow: 200000, maxOutputTokens: 8192, supportsTemperature: true, inputPer1M: 0.80, outputPer1M: 4.00, qualityScore: 86, speedScore: 94 },
  'deepseek-chat': { category: 'paid', contextWindow: 65536, maxOutputTokens: 8192, supportsTemperature: true, inputPer1M: 0.27, outputPer1M: 1.10, qualityScore: 90, speedScore: 85 },
  'meta-llama/llama-3.3-70b-instruct:free': { category: 'free_tier', contextWindow: 131072, maxOutputTokens: 4096, supportsTemperature: true, inputPer1M: 0, outputPer1M: 0, qualityScore: 88, speedScore: 82 },
  '@cf/meta/llama-3.1-8b-instruct': { category: 'free_tier', contextWindow: 8192, maxOutputTokens: 2048, supportsTemperature: true, inputPer1M: 0, outputPer1M: 0, qualityScore: 76, speedScore: 88 },
  // Laya (decisão): custo é por token de entrada em créditos do provedor; não estimado aqui.
  'multilingual': { category: 'decision', contextWindow: 1024, maxOutputTokens: 0, supportsTemperature: false, inputPer1M: 0, outputPer1M: 0, qualityScore: 0, speedScore: 99 },
  'english': { category: 'decision', contextWindow: 512, maxOutputTokens: 0, supportsTemperature: false, inputPer1M: 0, outputPer1M: 0, qualityScore: 0, speedScore: 99 },
  'typed-decisions': { category: 'decision', contextWindow: 1024, maxOutputTokens: 0, supportsTemperature: false, inputPer1M: 0, outputPer1M: 0, qualityScore: 0, speedScore: 99 },
});

const MODEL_PARAMETER_PROFILES = Object.freeze({
  'qwen2.5-coder': {
    family: 'qwen2.5-coder',
    defaultTemp: 0.2,
    minTemp: 0.0,
    maxTemp: 0.6,
    topP: 0.85,
    minMaxTokens: 256,
    maxTokensCap: 4096,
    stripThinking: false,
    suppressThinkingHint: false,
    routingPolicy: 'quality',
  },
  'qwen2.5': {
    family: 'qwen2.5',
    defaultTemp: 0.35,
    minTemp: 0.0,
    maxTemp: 0.85,
    topP: 0.9,
    minMaxTokens: 160,
    maxTokensCap: 384,
    stripThinking: false,
    suppressThinkingHint: false,
    routingPolicy: 'balanced',
  },
  qwen3: {
    family: 'qwen3',
    defaultTemp: 0.35,
    minTemp: 0.0,
    maxTemp: 0.8,
    topP: 0.9,
    // Hybrid thinking models (e.g. qwen3.5:0.8b) consume token budget on reasoning unless given headroom
    minMaxTokens: 512,
    maxTokensCap: 4096,
    stripThinking: true,
    suppressThinkingHint: true,
    routingPolicy: 'balanced',
  },
  'deepseek-r1': {
    family: 'deepseek-r1',
    defaultTemp: 0.6,
    minTemp: 0.5,
    maxTemp: 0.7,
    topP: 0.95,
    // DeepSeek-R1 emits <think>...</think> first; below ~640 tokens final answer gets truncated to empty
    minMaxTokens: 640,
    maxTokensCap: 4096,
    stripThinking: true,
    suppressThinkingHint: true,
    routingPolicy: 'quality',
  },
  'qwen2.5-1.5b': {
    family: 'qwen2.5-1.5b',
    defaultTemp: 0.35,
    minTemp: 0.0,
    maxTemp: 0.8,
    topP: 0.9,
    minMaxTokens: 96,
    maxTokensCap: 150,
    stripThinking: false,
    suppressThinkingHint: false,
    routingPolicy: 'fast',
  },
  'qwen2.5-light': {
    family: 'qwen2.5-light',
    defaultTemp: 0.3,
    minTemp: 0.0,
    maxTemp: 0.75,
    topP: 0.9,
    minMaxTokens: 64,
    maxTokensCap: 96,
    stripThinking: false,
    suppressThinkingHint: false,
    routingPolicy: 'fast',
  },
  'granite-moe': {
    family: 'granite-moe',
    defaultTemp: 0.35,
    minTemp: 0.0,
    maxTemp: 0.8,
    topP: 0.9,
    minMaxTokens: 96,
    maxTokensCap: 165,
    stripThinking: false,
    suppressThinkingHint: false,
    routingPolicy: 'fast',
  },
  kimi: {
    family: 'kimi',
    defaultTemp: 0.6,
    minTemp: 0.0,
    maxTemp: 1.0,
    topP: 0.95,
    minMaxTokens: 512,
    maxTokensCap: 8192,
    stripThinking: true,
    suppressThinkingHint: false,
    routingPolicy: 'quality',
  },
  'heavy-cloud': {
    family: 'heavy-cloud',
    defaultTemp: 0.4,
    minTemp: 0.0,
    maxTemp: 1.2,
    topP: 0.95,
    minMaxTokens: 256,
    maxTokensCap: 8192,
    stripThinking: true,
    suppressThinkingHint: false,
    routingPolicy: 'quality',
  },
  'nvidia-nemotron': {
    family: 'nvidia-nemotron',
    defaultTemp: 0.35,
    minTemp: 0.0,
    maxTemp: 1.0,
    topP: 0.9,
    minMaxTokens: 2048,
    maxTokensCap: 4096,
    stripThinking: true,
    suppressThinkingHint: true,
    disableThinkingKwargs: true,
    routingPolicy: 'quality',
  },
});

function resolveModelParameterProfile(modelId = '', taskType = '') {
  const lower = String(modelId || '').trim().toLowerCase();
  const normalizedTask = String(taskType || '').trim().toLowerCase();
  let base = MODEL_PARAMETER_PROFILES['qwen2.5'];

  if (/^nvidia\/|nemotron/i.test(lower)) {
    base = MODEL_PARAMETER_PROFILES['nvidia-nemotron'];
  } else if (/^kimi|moonshot/.test(lower)) {
    base = MODEL_PARAMETER_PROFILES.kimi;
  } else if (/qwen2\.5-coder|deepseek-coder|codellama/.test(lower)) {
    base = MODEL_PARAMETER_PROFILES['qwen2.5-coder'];
  } else if (/qwen3(?:\.\d+)?/.test(lower)) {
    base = MODEL_PARAMETER_PROFILES.qwen3;
  } else if (/deepseek-r1/.test(lower)) {
    base = MODEL_PARAMETER_PROFILES['deepseek-r1'];
  } else if (/^qwen2\.5:1\.5b/i.test(lower)) {
    base = MODEL_PARAMETER_PROFILES['qwen2.5-1.5b'];
  } else if (/^qwen2\.5:0\.5b/i.test(lower)) {
    base = MODEL_PARAMETER_PROFILES['qwen2.5-light'];
  } else if (/granite/.test(lower)) {
    base = MODEL_PARAMETER_PROFILES['granite-moe'];
  } else if (/(?:claude|gpt-4|gemini-2\.5|70b|72b|:32b|:14b)/.test(lower)) {
    base = MODEL_PARAMETER_PROFILES['heavy-cloud'];
  }

  if (normalizedTask === 'coding' && base.family === 'qwen2.5') {
    return { ...base, defaultTemp: 0.2, maxTemp: 0.5, topP: 0.85, maxTokensCap: 4096, routingPolicy: 'quality' };
  }
  if (base.family === 'qwen2.5' && /^qwen2\.5.*:(?:7|14|32|72)b/.test(lower)) {
    return { ...base, maxTokensCap: 4096 };
  }
  return { ...base };
}

function sanitizeModelReply(rawText = '', profile = {}) {
  let text = String(rawText || '');
  if (!text) return '';
  if (profile?.stripThinking !== false || /<think>/i.test(text)) {
    const stripped = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (stripped) {
      text = stripped;
    } else if (/^\s*<think>/i.test(text)) {
      // Unclosed <think> without visible output means reasoning consumed all tokens
      const afterLastTag = text.replace(/<\/?think>/gi, '').trim();
      text = '';
      if (!afterLastTag) return '';
    }
  }
  text = text.replace(/<\/?think>/gi, '').trim();
  // Never surface internal API Platform gateway routing placeholders as customer-facing replies
  if (/^Identifiquei uma tarefa de (?:alta complexidade|código\/desenvolvimento)/i.test(text)) {
    return '';
  }
  return text;
}

const PROVIDER_DEFINITIONS = Object.freeze([
  {
    id: 'zai',
    name: 'API Platform (Chat, Transcrição e Áudio)',
    kind: 'platform',
    requiresClientKey: true,
    supportsLocal: false,
    defaultModel: 'auto',
    models: [
      'auto',
      'qwen2.5:3b',
      'granite3.1-moe:3b',
      'qwen2.5-coder:3b',
      'qwen2.5-coder:1.5b',
      'deepseek-r1:1.5b',
      'qwen3.5:0.8b',
      'qwen2.5:0.5b',
    ],
  },
  {
    id: 'ollama',
    name: 'Ollama Local Runtime',
    kind: 'local',
    requiresClientKey: false,
    supportsLocal: true,
    defaultModel: 'qwen2.5:3b',
    models: [], // Populated live from /api/tags
  },
  {
    id: 'groq',
    name: 'Groq Cloud LPU',
    kind: 'cloud',
    requiresClientKey: true,
    supportsLocal: false,
    defaultModel: 'llama-3.3-70b-versatile',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
  },
  {
    id: 'openai',
    name: 'OpenAI Platform',
    kind: 'cloud',
    requiresClientKey: true,
    supportsLocal: false,
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
  },
  {
    id: 'gemini',
    name: 'Google Gemini API',
    kind: 'cloud',
    requiresClientKey: true,
    supportsLocal: false,
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  },
  {
    id: 'claude',
    name: 'Anthropic Claude',
    kind: 'cloud',
    requiresClientKey: true,
    supportsLocal: false,
    defaultModel: 'claude-3-5-sonnet-20241022',
    models: ['claude-3-5-sonnet-20241022', 'claude-3-5-haiku-20241022'],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek AI',
    kind: 'cloud',
    requiresClientKey: true,
    supportsLocal: false,
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat'],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter Gateway',
    kind: 'cloud',
    requiresClientKey: true,
    supportsLocal: false,
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    models: ['meta-llama/llama-3.3-70b-instruct:free'],
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare Workers AI',
    kind: 'cloud',
    requiresClientKey: true,
    supportsLocal: false,
    defaultModel: '@cf/meta/llama-3.1-8b-instruct',
    models: ['@cf/meta/llama-3.1-8b-instruct'],
  },
  {
    // Provedor de DECISÃO (triagem fast lane). Não gera texto: nunca entra na cadeia de chat.
    id: 'laya',
    name: 'Laya Fast Lane (Decisão/Triagem)',
    kind: 'decision',
    requiresClientKey: true,
    supportsLocal: false,
    defaultModel: 'multilingual',
    models: ['multilingual', 'english', 'typed-decisions'],
  },
]);

const API_PLATFORM_MODELS_CACHE = {
  timestamp: 0,
  models: [],
  decisionModels: [],
  providerAccountsByName: {},
  online: false,
  error: null,
  latencyMs: null,
};
const API_PLATFORM_MODELS_TTL_MS = 30 * 1000;

function getApiPlatformRootUrl() {
  const candidates = [
    process.env.API_PLATFORM_URL,
    process.env.API_PLATFORM_AUDIO_URL,
    process.env.VPS_AI_BASE_URL,
  ];
  for (const raw of candidates) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    // Never redirect API Platform calls to direct Ollama local loopback
    if (/^(?:https?:\/\/)?(?:127\.0\.0\.1|localhost):11434/i.test(clean)) continue;
    return clean.replace(/\/v1\/audio\/?$/i, '').replace(/\/v1\/?$/i, '').replace(/\/+$/, '');
  }
  return 'http://209.50.241.22:3001';
}

function getZaiBaseUrl() {
  return `${getApiPlatformRootUrl()}/v1`;
}

async function discoverApiPlatformModels(apiKey, { force = false } = {}) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    return { models: [], online: false, error: 'Chave da API Platform não configurada.', latencyMs: null };
  }
  const now = Date.now();
  if (!force && now - API_PLATFORM_MODELS_CACHE.timestamp < API_PLATFORM_MODELS_TTL_MS && API_PLATFORM_MODELS_CACHE.models.length > 0) {
    return { ...API_PLATFORM_MODELS_CACHE };
  }
  const rootUrl = getApiPlatformRootUrl();
  const startedAt = Date.now();
  const authHeaders = { 'x-api-key': cleanKey, Authorization: `Bearer ${cleanKey}` };
  try {
    const [res, accountsRes] = await Promise.all([
      axios.get(`${rootUrl}/v1/models`, { headers: authHeaders, timeout: 5000 }),
      axios.get(`${rootUrl}/v1/accounts`, { headers: authHeaders, timeout: 5000 }).catch(() => ({ data: { accounts: [] } })),
    ]);
    const rawList = Array.isArray(res.data?.data) ? res.data.data : [];
    const decisionModels = [];
    const models = rawList
      .map((m) => String(m?.id || '').trim())
      .filter((id) => {
        if (!id || id.includes('minilm') || id.includes('embed')) return false;
        if (id === 'laya-system1' || id === 'jev-cloud') {
          decisionModels.push(id);
          return false;
        }
        return true;
      });
    const rawAccounts = Array.isArray(accountsRes?.data?.accounts) ? accountsRes.data.accounts : [];
    const providerAccountsByName = {};
    for (const acc of rawAccounts) {
      if (!acc || acc.enabled === false || !acc.id || !acc.providerName) continue;
      const pName = String(acc.providerName).trim().toLowerCase();
      if (!providerAccountsByName[pName]) {
        providerAccountsByName[pName] = String(acc.id).trim();
      }
    }
    API_PLATFORM_MODELS_CACHE.timestamp = now;
    API_PLATFORM_MODELS_CACHE.models = models;
    API_PLATFORM_MODELS_CACHE.decisionModels = decisionModels;
    API_PLATFORM_MODELS_CACHE.providerAccountsByName = providerAccountsByName;
    API_PLATFORM_MODELS_CACHE.online = true;
    API_PLATFORM_MODELS_CACHE.error = null;
    API_PLATFORM_MODELS_CACHE.latencyMs = Date.now() - startedAt;
  } catch (err) {
    API_PLATFORM_MODELS_CACHE.timestamp = now;
    API_PLATFORM_MODELS_CACHE.models = [];
    API_PLATFORM_MODELS_CACHE.decisionModels = [];
    API_PLATFORM_MODELS_CACHE.providerAccountsByName = {};
    API_PLATFORM_MODELS_CACHE.online = false;
    API_PLATFORM_MODELS_CACHE.error = err?.response?.data?.error?.message || err.message;
    API_PLATFORM_MODELS_CACHE.latencyMs = Date.now() - startedAt;
  }
  return { ...API_PLATFORM_MODELS_CACHE };
}

async function runApiPlatformTriage({ apiKey, text, preferProvider = 'laya', timeoutMs = 1200 } = {}) {
  const cleanKey = String(apiKey || '').trim();
  const cleanText = String(text || '').trim();
  if (!cleanKey || !cleanText) return null;
  const rootUrl = getApiPlatformRootUrl();
  const startedAt = Date.now();
  try {
    const res = await axios.post(
      `${rootUrl}/v1/decide`,
      {
        prompt: cleanText.slice(0, 600),
        provider: preferProvider,
      },
      {
        headers: {
          'x-api-key': cleanKey,
          Authorization: `Bearer ${cleanKey}`,
          'Content-Type': 'application/json',
        },
        timeout: timeoutMs,
      }
    );
    const result = res.data?.result || {};
    if (!result.decision && !result.selectedModel) return null;
    return {
      provider: res.data?.provider || preferProvider,
      model: res.data?.model || 'laya-system1',
      decision: String(result.decision || 'standard'),
      selectedModel: result.selectedModel || null,
      confidence: typeof result.confidence === 'number' ? result.confidence : null,
      reason: result.reason || null,
      strategy: result.strategy || 'single',
      latencyMs: Date.now() - startedAt,
      engine: result.metadata?.engine || 'LAYA-System1-Local',
    };
  } catch {
    return null;
  }
}

function getOllamaRootUrl() {
  const configured = String(process.env.OLLAMA_BASE_URL || process.env.VPS_AI_BASE_URL || process.env.API_PLATFORM_URL || 'http://127.0.0.1:11434/v1').trim();
  return configured.replace(/\/v1\/?$/i, '').replace(/\/+$/, '');
}

function resolveBaseUrl(providerId) {
  const p = credentialVault.normalizeProviderId(providerId);
  if (p === 'gemini') return 'https://generativelanguage.googleapis.com/v1beta/openai';
  if (p === 'groq') return 'https://api.groq.com/openai/v1';
  if (p === 'deepseek') return 'https://api.deepseek.com/v1';
  if (p === 'openrouter') return 'https://openrouter.ai/api/v1';
  if (p === 'claude') return 'https://api.anthropic.com/v1';
  if (p === 'laya') return layaDecisionService.getBaseUrl();
  if (p === 'cloudflare') {
    const acc = String(process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
    return acc
      ? `https://api.cloudflare.com/client/v4/accounts/${acc}/ai/v1`
      : (process.env.CLOUDFLARE_AI_BASE_URL || '');
  }
  if (p === 'zai') return getZaiBaseUrl();
  if (p === 'ollama') {
    return String(process.env.OLLAMA_BASE_URL || process.env.VPS_AI_BASE_URL || 'http://127.0.0.1:11434/v1').replace(/\/+$/, '');
  }
  return 'https://api.openai.com/v1';
}

function normalizeRoutingMode(mode) {
  const upper = String(mode || 'AUTO').trim().toUpperCase();
  if (ROUTING_MODES.includes(upper)) return upper;
  if (upper === 'PROVIDER_ESPECIFICO' || upper === 'MANUAL') return 'SPECIFIC';
  return 'AUTO';
}

function getModelMeta(modelId, providerId = '') {
  const known = MODEL_PRICING_AND_LIMITS[String(modelId || '').trim()];
  if (known) return known;
  const isLocal = providerId === 'ollama' || providerId === 'zai';
  return {
    category: isLocal ? 'local' : 'paid',
    contextWindow: 32768,
    maxOutputTokens: 4096,
    supportsTemperature: true,
    inputPer1M: isLocal ? 0 : 0.5,
    outputPer1M: isLocal ? 0 : 1.5,
    qualityScore: 72,
    speedScore: 80,
  };
}

function estimateCostUsd(modelId, promptTokens = 0, completionTokens = 0, providerId = '') {
  const meta = getModelMeta(modelId, providerId);
  const inputCost = (Math.max(0, Number(promptTokens) || 0) / 1_000_000) * (meta.inputPer1M || 0);
  const outputCost = (Math.max(0, Number(completionTokens) || 0) / 1_000_000) * (meta.outputPer1M || 0);
  return Number((inputCost + outputCost).toFixed(6));
}

function getHealthKey(companyId = 'default', providerId, modelId = '') {
  return `${String(companyId || 'default')}:${credentialVault.normalizeProviderId(providerId)}:${String(modelId || '')}`;
}

function recordProviderHealth(companyId, providerId, modelId, { ok, latencyMs = null, error = null, statusCode = null }) {
  const key = getHealthKey(companyId, providerId, modelId);
  const lowerErr = String(error || '').toLowerCase();
  let status = ok ? 'available' : 'unavailable';
  let blockedUntil = 0;

  if (!ok) {
    if (statusCode === 401 || statusCode === 403 || /invalid api key|incorrect api key|unauthorized/.test(lowerErr)) {
      status = 'unauthorized';
      blockedUntil = Date.now() + QUOTA_COOLDOWN_MS;
    } else if (statusCode === 402 || statusCode === 429 || /quota|insufficient|credit|billing/.test(lowerErr)) {
      status = 'quota_exceeded';
      blockedUntil = Date.now() + QUOTA_COOLDOWN_MS;
    } else {
      status = 'degraded';
      blockedUntil = Date.now() + TRANSIENT_COOLDOWN_MS;
    }
  }

  HEALTH_CACHE.set(key, {
    status,
    latencyMs: latencyMs != null ? Math.round(latencyMs) : null,
    error: ok ? null : String(error || '').slice(0, 300),
    blockedUntil,
    lastTestedAt: new Date().toISOString(),
  });
}

function getRecordedHealth(companyId, providerId, modelId = '') {
  const exact = HEALTH_CACHE.get(getHealthKey(companyId, providerId, modelId));
  const generic = HEALTH_CACHE.get(getHealthKey(companyId, providerId, ''));
  const entry = exact || generic || null;
  if (!entry) {
    return { status: 'unknown', blocked: false, latencyMs: null, lastTestedAt: null, error: null };
  }
  const blocked = entry.blockedUntil > Date.now();
  return {
    status: blocked ? entry.status : (entry.status === 'available' ? 'available' : 'unknown'),
    blocked,
    latencyMs: entry.latencyMs,
    lastTestedAt: entry.lastTestedAt,
    error: entry.error,
  };
}

async function discoverOllamaModels({ force = false } = {}) {
  const now = Date.now();
  if (!force && now - OLLAMA_DISCOVERY_CACHE.timestamp < OLLAMA_TTL_MS) {
    return { ...OLLAMA_DISCOVERY_CACHE };
  }

  const rootUrl = getOllamaRootUrl();
  const startedAt = Date.now();
  try {
    const [res, psRes] = await Promise.all([
      axios.get(`${rootUrl}/api/tags`, { timeout: 3500 }),
      axios.get(`${rootUrl}/api/ps`, { timeout: 2000 }).catch(() => ({ data: { models: [] } })),
    ]);
    const rawModels = Array.isArray(res.data?.models) ? res.data.models : [];
    const models = rawModels
      .map((m) => String(m.name || m.model || '').trim())
      .filter((name) => name && !name.includes('minilm') && !name.includes('embed'));
    const rawWarm = Array.isArray(psRes.data?.models) ? psRes.data.models : [];
    const warmModels = rawWarm
      .map((m) => String(m.name || m.model || '').trim())
      .filter((name) => name && !name.includes('minilm') && !name.includes('embed'));
    OLLAMA_DISCOVERY_CACHE.timestamp = now;
    OLLAMA_DISCOVERY_CACHE.models = models;
    OLLAMA_DISCOVERY_CACHE.warmModels = warmModels;
    OLLAMA_DISCOVERY_CACHE.online = true;
    OLLAMA_DISCOVERY_CACHE.error = null;
    OLLAMA_DISCOVERY_CACHE.latencyMs = Date.now() - startedAt;
    recordProviderHealth('__master__', 'ollama', '', { ok: true, latencyMs: OLLAMA_DISCOVERY_CACHE.latencyMs });
    recordProviderHealth('__master__', 'zai', '', { ok: true, latencyMs: OLLAMA_DISCOVERY_CACHE.latencyMs });
  } catch (err) {
    OLLAMA_DISCOVERY_CACHE.timestamp = now;
    OLLAMA_DISCOVERY_CACHE.models = [];
    OLLAMA_DISCOVERY_CACHE.warmModels = [];
    OLLAMA_DISCOVERY_CACHE.online = false;
    OLLAMA_DISCOVERY_CACHE.error = err.message;
    OLLAMA_DISCOVERY_CACHE.latencyMs = Date.now() - startedAt;
    recordProviderHealth('__master__', 'ollama', '', { ok: false, error: err.message });
  }
  return { ...OLLAMA_DISCOVERY_CACHE };
}

async function getRouterPolicy(companyId = 'default') {
  const normCompany = String(companyId || 'default').trim() || 'default';
  try {
    const res = await query(`SELECT * FROM ai_router_policies WHERE company_id = $1 LIMIT 1`, [normCompany]);
    if (res.rows[0]) {
      return {
        companyId: res.rows[0].company_id,
        defaultMode: normalizeRoutingMode(res.rows[0].default_mode),
        fallbackEnabled: res.rows[0].fallback_enabled !== false,
        zaiEnabled: res.rows[0].zai_enabled !== false,
        dailyZaiLimit: Number(res.rows[0].daily_zai_limit || 200),
        preferredProviders: Array.isArray(res.rows[0].preferred_providers) ? res.rows[0].preferred_providers : ['zai', 'groq', 'openai', 'gemini', 'openrouter'],
        updatedBy: res.rows[0].updated_by || null,
        updatedAt: res.rows[0].updated_at || null,
      };
    }
  } catch {
    // table unavailable during bootstrap tests
  }
  return {
    companyId: normCompany,
    defaultMode: 'AUTO',
    fallbackEnabled: true,
    zaiEnabled: true,
    dailyZaiLimit: Number(process.env.ZAI_FREE_DAILY_LIMIT || 200),
    preferredProviders: ['zai', 'groq', 'openai', 'gemini', 'openrouter'],
    updatedBy: null,
    updatedAt: null,
  };
}

async function upsertRouterPolicy(companyId = 'default', patch = {}, actor = {}) {
  const normCompany = String(companyId || 'default').trim() || 'default';
  const current = await getRouterPolicy(normCompany);
  const nextMode = normalizeRoutingMode(patch.defaultMode || current.defaultMode);
  const fallbackEnabled = patch.fallbackEnabled !== undefined ? Boolean(patch.fallbackEnabled) : current.fallbackEnabled;
  const zaiEnabled = patch.zaiEnabled !== undefined ? Boolean(patch.zaiEnabled) : current.zaiEnabled;
  const dailyZaiLimit = patch.dailyZaiLimit !== undefined ? Math.max(0, Number(patch.dailyZaiLimit) || 0) : current.dailyZaiLimit;
  const preferredProviders = Array.isArray(patch.preferredProviders)
    ? patch.preferredProviders.map(credentialVault.normalizeProviderId).filter(Boolean)
    : current.preferredProviders;
  const actorName = String(actor?.username || actor?.name || 'system');

  const res = await query(
    `INSERT INTO ai_router_policies (
      company_id, default_mode, fallback_enabled, zai_enabled, daily_zai_limit, preferred_providers, updated_by, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, NOW())
    ON CONFLICT (company_id) DO UPDATE SET
      default_mode = EXCLUDED.default_mode,
      fallback_enabled = EXCLUDED.fallback_enabled,
      zai_enabled = EXCLUDED.zai_enabled,
      daily_zai_limit = EXCLUDED.daily_zai_limit,
      preferred_providers = EXCLUDED.preferred_providers,
      updated_by = EXCLUDED.updated_by,
      updated_at = NOW()
    RETURNING *`,
    [normCompany, nextMode, fallbackEnabled, zaiEnabled, dailyZaiLimit, JSON.stringify(preferredProviders), actorName]
  );

  return {
    companyId: res.rows[0].company_id,
    defaultMode: res.rows[0].default_mode,
    fallbackEnabled: res.rows[0].fallback_enabled,
    zaiEnabled: res.rows[0].zai_enabled,
    dailyZaiLimit: res.rows[0].daily_zai_limit,
    preferredProviders: res.rows[0].preferred_providers,
    updatedBy: res.rows[0].updated_by,
    updatedAt: res.rows[0].updated_at,
  };
}

async function getProviderCatalog({ companyId = 'default', agentKey = '', includeMaster = false, forceDiscovery = false } = {}) {
  const [policy, credentials] = await Promise.all([
    getRouterPolicy(companyId),
    credentialVault.listMaskedCredentials({ companyId, includeMaster }),
  ]);

  const zaiCred = await credentialVault.resolveEffectiveCredential({
    companyId,
    agentKey,
    providerId: 'zai',
  });
  const platformDiscovery = await discoverApiPlatformModels(zaiCred?.apiKey || '', { force: forceDiscovery });

  const providers = [];

  for (const def of PROVIDER_DEFINITIONS) {
    if (def.kind === 'decision') continue;
    const providerCred = def.id === 'zai'
      ? zaiCred
      : await credentialVault.resolveEffectiveCredential({
          companyId,
          agentKey,
          providerId: def.id,
        });

    const isApiPlatform = def.id === 'zai';
    const rawModels = isApiPlatform
      ? [...new Set(['auto', ...def.models, ...(platformDiscovery.models || [])])]
      : def.models;

    const hasConfiguredCredential = isApiPlatform
      ? Boolean(policy.zaiEnabled && providerCred?.apiKey)
      : false;

    const models = rawModels.map((modelId) => {
      const meta = getModelMeta(modelId, def.id);
      const health = getRecordedHealth(companyId, def.id, modelId);
      const masterHealth = getRecordedHealth('__master__', def.id, modelId);
      const resolvedHealth = health.status !== 'unknown' ? health : masterHealth;

      const available = isApiPlatform
        ? Boolean(hasConfiguredCredential && !resolvedHealth.blocked)
        : false;

      return {
        id: modelId,
        providerId: def.id,
        category: meta.category,
        available,
        active: available && (providerCred?.defaultModel === modelId || def.defaultModel === modelId),
        isDefault: def.defaultModel === modelId,
        requiresKey: true,
        localInstalled: false,
        contextWindow: meta.contextWindow,
        maxOutputTokens: meta.maxOutputTokens,
        supportsTemperature: meta.supportsTemperature,
        inputCostPer1M: meta.inputPer1M,
        outputCostPer1M: meta.outputPer1M,
        qualityScore: meta.qualityScore,
        speedScore: meta.speedScore,
        healthStatus: available ? (resolvedHealth.status === 'unknown' ? 'available' : resolvedHealth.status) : (resolvedHealth.blocked ? resolvedHealth.status : 'unavailable'),
        latencyMs: resolvedHealth.latencyMs || (isApiPlatform ? platformDiscovery.latencyMs : null),
        lastTestedAt: resolvedHealth.lastTestedAt,
        lastError: resolvedHealth.error,
      };
    });

    const activeAvailable = models.some((m) => m.available);
    const maskedMatch = credentials.find((c) => (c.provider_id === def.id || (def.id === 'zai' && c.provider_id === 'api_platform')) && c.enabled);

    providers.push({
      id: def.id,
      name: def.name,
      kind: def.kind,
      requiresClientKey: true,
      hasCredential: hasConfiguredCredential,
      credentialScope: providerCred?.scope || null,
      credentialHint: maskedMatch?.key_hint || providerCred?.keyHint || null,
      defaultModel: providerCred?.defaultModel || def.defaultModel,
      healthStatus: activeAvailable ? 'healthy' : (hasConfiguredCredential ? 'degraded' : 'unconfigured'),
      latencyMs: isApiPlatform ? (platformDiscovery.latencyMs || maskedMatch?.last_latency_ms || null) : (maskedMatch?.last_latency_ms || null),
      lastTestedAt: maskedMatch?.last_tested_at || null,
      models,
    });
  }

  return {
    companyId,
    routingModes: ROUTING_MODES,
    policy,
    ollama: {
      online: platformDiscovery.online,
      installedCount: platformDiscovery.models.length,
      installedModels: platformDiscovery.models,
      warmModels: [],
      latencyMs: platformDiscovery.latencyMs,
      error: platformDiscovery.error,
    },
    providers,
    credentials,
  };
}

function resolveApiPlatformUpstreamProvider(modelId = '') {
  const lower = String(modelId || '').trim().toLowerCase();
  if (!lower || lower === 'auto') return undefined;
  if (/^nvidia\//.test(lower)) {
    return 'nvidia';
  }
  if (/^(?:qwen2\.5|qwen3|granite|deepseek-r1|deepseek-coder|llama3|mistral|phi|gemma)/.test(lower)) {
    return 'ollama';
  }
  return undefined;
}

function pickOptimalApiPlatformModel({
  routingMode = 'AUTO',
  availableModels = [],
  triage = null,
  defaultModel = 'auto',
  isSimpleFastTurn = false,
  targetMaxLatencyMs = 0,
} = {}) {
  const pool = Array.isArray(availableModels) && availableModels.length > 0
    ? availableModels
    : ['qwen2.5:1.5b', 'granite3.1-moe:3b', 'qwen2.5:0.5b', 'qwen2.5:3b', 'qwen2.5-coder:3b', 'qwen2.5-coder:1.5b', 'deepseek-r1:1.5b', 'qwen3.5:0.8b'];

  const firstPresent = (candidates) => candidates.find((id) => pool.includes(id)) || null;
  const decision = String(triage?.decision || '').toLowerCase();
  const layaSuggestion = String(triage?.selectedModel || '').trim();
  const mode = normalizeRoutingMode(routingMode);

  if (decision === 'coding') {
    const coderPick = mode === 'FAST'
      ? firstPresent(['qwen2.5-coder:1.5b', 'qwen2.5-coder:3b', 'granite3.1-moe:3b'])
      : firstPresent(['kimi-k2', 'qwen2.5-coder:3b', 'qwen2.5-coder:1.5b', 'qwen2.5:3b']);
    if (coderPick) return coderPick;
  }

  if (decision === 'workflow' && mode === 'QUALITY') {
    const heavyPick = pool.find((id) => /^(?:kimi|claude|gpt-4|gemini-2\.5|nvidia\/nemotron-3\.5-super)|:(?:14|32|70|72)b/i.test(id))
      || firstPresent(['qwen2.5:3b', 'granite3.1-moe:3b', 'deepseek-r1:1.5b']);
    if (heavyPick) return heavyPick;
  }

  if (mode === 'FAST' || (mode === 'AUTO' && (isSimpleFastTurn || (targetMaxLatencyMs > 0 && targetMaxLatencyMs <= 30000)))) {
    return firstPresent(['nvidia/nemotron-3.5-super-vl-120b-a12b', 'qwen2.5:1.5b', 'granite3.1-moe:3b', 'qwen2.5:0.5b', 'qwen2.5:3b']) || defaultModel || 'auto';
  }

  if (mode === 'QUALITY') {
    const heavy = pool.find((id) => /^(?:kimi|claude|gpt-4|gemini-2\.5|nvidia\/nemotron-3\.5-super)|:(?:14|32|70|72)b/i.test(id));
    if (heavy) return heavy;
    if (layaSuggestion && pool.includes(layaSuggestion)) return layaSuggestion;
    return firstPresent(['qwen2.5:3b', 'granite3.1-moe:3b', 'qwen2.5:1.5b', 'deepseek-r1:1.5b']) || defaultModel || 'auto';
  }

  // Default AUTO: prefer cloud NVIDIA Nemotron Super when available, else granite3.1-moe:3b / qwen2.5:1.5b / qwen2.5:0.5b
  return firstPresent(['nvidia/nemotron-3.5-super-vl-120b-a12b', 'granite3.1-moe:3b', 'qwen2.5:1.5b', 'qwen2.5:3b', 'qwen2.5:0.5b']) || defaultModel || 'auto';
}

async function selectExecutionCandidates({
  companyId = 'default',
  agentKey = '',
  routingMode = 'AUTO',
  providerId = '',
  modelId = '',
  triage = null,
  availableModels = null,
  isSimpleFastTurn = false,
  targetMaxLatencyMs = 0,
} = {}) {
  // Sole motor: API Platform ('zai' / 'api_platform'). Strict API key required; zero local fallback.
  const policy = await getRouterPolicy(companyId);
  if (policy && policy.zaiEnabled === false) {
    return [];
  }

  const cred = await credentialVault.resolveEffectiveCredential({
    companyId,
    agentKey,
    providerId: 'zai',
  });

  if (!cred?.apiKey) {
    return [];
  }

  const mode = normalizeRoutingMode(routingMode);
  const requestedModel = String(modelId || '').trim();
  const pinnedModel = String(process.env.API_PLATFORM_CHAT_MODEL || '').trim();

  const discovery = await discoverApiPlatformModels(cred.apiKey).catch(() => ({ models: [], providerAccountsByName: {} }));
  const discoveredModels = Array.isArray(availableModels) ? availableModels : (discovery.models || []);

  let finalModel;
  if (pinnedModel) {
    finalModel = pinnedModel;
  } else if (mode === 'SPECIFIC' && requestedModel && requestedModel !== 'auto') {
    finalModel = requestedModel;
  } else if (requestedModel && requestedModel !== 'auto' && requestedModel !== 'jev-cloud' && requestedModel !== 'laya-system1') {
    finalModel = requestedModel;
  } else {
    const baseDefault = cred.defaultModel && cred.defaultModel !== 'auto' ? cred.defaultModel : '';
    finalModel = pickOptimalApiPlatformModel({
      routingMode: mode,
      availableModels: discoveredModels,
      triage,
      defaultModel: baseDefault || 'granite3.1-moe:3b',
      isSimpleFastTurn,
      targetMaxLatencyMs,
    });
  }

  const buildCandidate = (targetModelId, isPrimaryRequest = true) => {
    const upstreamProvider = resolveApiPlatformUpstreamProvider(targetModelId);
    const providerAccountId = upstreamProvider
      ? (discovery.providerAccountsByName?.[upstreamProvider] || null)
      : null;
    const meta = getModelMeta(targetModelId, 'zai');
    return {
      providerId: 'zai',
      modelId: targetModelId,
      providerAccountId,
      apiKey: cred.apiKey,
      credentialId: cred.credentialId || null,
      credentialScope: cred.scope || 'company',
      baseUrl: getZaiBaseUrl(),
      category: meta.category || 'platform',
      qualityScore: meta.qualityScore || 85,
      speedScore: meta.speedScore || 90,
      latencyMs: isPrimaryRequest ? 120 : 80,
      isPrimaryRequest,
    };
  };

  const candidates = [buildCandidate(finalModel, true)];
  if (mode === 'AUTO' && (!requestedModel || requestedModel === 'auto')) {
    const seen = new Set([finalModel]);
    const failoverChain = ['qwen2.5:1.5b', 'qwen2.5:0.5b'];
    for (const candidateModel of failoverChain) {
      if (!seen.has(candidateModel) && discoveredModels.includes(candidateModel)) {
        candidates.push(buildCandidate(candidateModel, false));
        seen.add(candidateModel);
        if (finalModel !== 'nvidia/nemotron-3.5-super-vl-120b-a12b') break;
      }
    }
  }
  return candidates;
}

function parseApiPlatformCompletionPayload(rawData) {
  if (rawData && typeof rawData === 'object' && !Buffer.isBuffer(rawData)) {
    const content = String(
      rawData?.choices?.[0]?.message?.content
      || rawData?.choices?.[0]?.delta?.content
      || rawData?.choices?.[0]?.text
      || ''
    );
    return {
      parsed: rawData,
      content,
      usage: rawData?.usage || {},
      gateway: rawData?._gateway || null,
    };
  }

  const rawText = Buffer.isBuffer(rawData) ? rawData.toString('utf8') : String(rawData || '');
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { parsed: null, content: '', usage: {}, gateway: null };
  }

  if (!trimmed.startsWith('data:')) {
    try {
      const jsonObj = JSON.parse(trimmed);
      return parseApiPlatformCompletionPayload(jsonObj);
    } catch (_) {
      // Fall through to SSE frame parsing
    }
  }

  let content = '';
  let usage = {};
  let gateway = null;
  let lastParsed = null;

  const lines = trimmed.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) continue;
    const dataPart = line.slice(5).trim();
    if (!dataPart || dataPart === '[DONE]') continue;
    try {
      const frame = JSON.parse(dataPart);
      lastParsed = frame;
      if (frame._gateway && typeof frame._gateway === 'object') {
        gateway = frame._gateway;
      }
      if (frame.usage && typeof frame.usage === 'object' && Object.keys(frame.usage).length > 0) {
        usage = { ...usage, ...frame.usage };
      }
      const deltaPiece = frame?.choices?.[0]?.delta?.content;
      const msgPiece = frame?.choices?.[0]?.message?.content;
      if (typeof deltaPiece === 'string' && deltaPiece.length > 0) {
        content += deltaPiece;
      } else if (!content && typeof msgPiece === 'string' && msgPiece.length > 0) {
        content = msgPiece;
      }
    } catch (_) {
      // Ignore malformed SSE keep-alive/partial frames
    }
  }

  return { parsed: lastParsed, content, usage, gateway };
}

async function callSingleCandidate(candidate, { systemPrompt, messages, temperature, maxTokens, timeoutMs = 45000, taskType = '', abortSignal = null }) {
  const startedHr = process.hrtime.bigint();
  const modelMeta = getModelMeta(candidate.modelId, candidate.providerId);
  const profile = resolveModelParameterProfile(candidate.modelId, taskType);
  const warnings = [];

  const requestedMax = Number(maxTokens) || profile.minMaxTokens || 600;
  const boundedMin = Math.max(requestedMax, profile.minMaxTokens || 32);
  let safeMaxTokens = Math.max(32, Math.min(boundedMin, Math.min(modelMeta.maxOutputTokens || 4096, profile.maxTokensCap || 4096)));
  if (Number(maxTokens) > (modelMeta.maxOutputTokens || 4096)) {
    warnings.push(`max_tokens ajustado para limite do modelo ${candidate.modelId}: ${safeMaxTokens}`);
  }

  let safeTemp = Number.isFinite(Number(temperature)) ? Number(temperature) : profile.defaultTemp;
  if (!modelMeta.supportsTemperature) {
    warnings.push(`O modelo ${candidate.modelId} não suporta controle de temperatura; parâmetro omitido.`);
  } else if (safeTemp < profile.minTemp || safeTemp > profile.maxTemp) {
    safeTemp = Math.min(profile.maxTemp, Math.max(profile.minTemp, safeTemp));
  }
  const safeTopP = profile.topP ?? 0.9;

  if (candidate.providerId === 'claude') {
    const nonSystem = (messages || []).filter((m) => m.role === 'user' || m.role === 'assistant');
    const res = await axios.post(
      `${candidate.baseUrl}/messages`,
      {
        model: candidate.modelId,
        max_tokens: safeMaxTokens,
        ...(modelMeta.supportsTemperature ? { temperature: safeTemp } : {}),
        system: systemPrompt,
        messages: nonSystem,
      },
      {
        headers: {
          'x-api-key': candidate.apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        timeout: timeoutMs,
      }
    );
    const reply = String(res.data?.content?.[0]?.text || '').trim();
    const promptTokens = Number(res.data?.usage?.input_tokens || 0);
    const completionTokens = Number(res.data?.usage?.output_tokens || 0);
    const totalTokens = promptTokens + completionTokens;
    return {
      reply,
      promptTokens,
      completionTokens,
      totalTokens,
      latencyMs: Math.max(1, Number((process.hrtime.bigint() - startedHr) / 1000000n)),
      warnings,
      effectiveTemperature: modelMeta.supportsTemperature ? safeTemp : null,
      effectiveMaxTokens: safeMaxTokens,
    };
  }

  if (!candidate.baseUrl) {
    throw new Error(`Endpoint não configurado para o provedor ${candidate.providerId}`);
  }

  const noThinkSuffix = profile.disableThinkingKwargs
    ? '\nResponda de forma direta ao cliente sem exibir raciocínio interno ou tags <think>.\n/no_think'
    : (profile.suppressThinkingHint ? '\nResponda de forma direta ao cliente sem exibir raciocínio interno ou tags <think>.' : '');
  const effectiveSystemContent = noThinkSuffix
    ? `${String(systemPrompt || '').trim()}${noThinkSuffix}`.trim()
    : systemPrompt;

  const chatMessages = messages?.[0]?.role === 'system'
    ? (noThinkSuffix
        ? [{ ...messages[0], content: `${String(messages[0].content || '').trim()}${noThinkSuffix}` }, ...messages.slice(1)]
        : messages)
    : [{ role: 'system', content: effectiveSystemContent }, ...(messages || [])];

  if (candidate.providerId === 'ollama') {
    const rootUrl = getOllamaRootUrl();
    try {
      const nativeRes = await axios.post(
        `${rootUrl}/api/chat`,
        {
          model: candidate.modelId,
          messages: chatMessages,
          stream: false,
          think: false,
          keep_alive: '30m',
          options: {
            num_thread: Math.max(1, Math.min(3, Number(process.env.OLLAMA_NUM_THREADS || 3) || 3)),
            num_ctx: 2048,
            num_predict: safeMaxTokens,
            ...(modelMeta.supportsTemperature ? { temperature: safeTemp } : {}),
          },
        },
        {
          headers: {
            'Content-Type': 'application/json',
            ...(candidate.apiKey ? { Authorization: `Bearer ${candidate.apiKey}`, 'x-api-key': candidate.apiKey } : {}),
          },
          timeout: timeoutMs,
          ...(abortSignal ? { signal: abortSignal } : {}),
        }
      );
      const reply = String(nativeRes.data?.message?.content || nativeRes.data?.response || '').trim();
      const promptTokens = Number(nativeRes.data?.prompt_eval_count || 0);
      const completionTokens = Number(nativeRes.data?.eval_count || 0);
      const totalTokens = promptTokens + completionTokens;
      return {
        reply,
        promptTokens,
        completionTokens,
        totalTokens,
        latencyMs: Math.max(1, Number((process.hrtime.bigint() - startedHr) / 1000000n)),
        warnings,
        effectiveTemperature: modelMeta.supportsTemperature ? safeTemp : null,
        effectiveMaxTokens: safeMaxTokens,
      };
    } catch (nativeErr) {
      const st = nativeErr?.response?.status;
      if (st !== 404 && st !== 405) {
        throw nativeErr;
      }
      // If OLLAMA_BASE_URL points to an OpenAI-compatible gateway without /api/chat, fall back to /chat/completions
    }
  }

  const headers = { 'Content-Type': 'application/json' };
  if (candidate.apiKey) {
    headers.Authorization = `Bearer ${candidate.apiKey}`;
    if (candidate.providerId === 'zai') {
      headers['x-api-key'] = candidate.apiKey;
    }
  }

  const upstreamProvider = candidate.providerId === 'zai'
    ? resolveApiPlatformUpstreamProvider(candidate.modelId)
    : undefined;

  const payload = {
    model: candidate.modelId,
    stream: false,
    ...(upstreamProvider ? { provider: upstreamProvider } : {}),
    ...(upstreamProvider && candidate.providerAccountId ? { providerAccountId: candidate.providerAccountId } : {}),
    messages: chatMessages,
    ...(modelMeta.supportsTemperature ? { temperature: safeTemp } : {}),
    top_p: safeTopP,
    max_tokens: safeMaxTokens,
    ...(profile.disableThinkingKwargs ? { chat_template_kwargs: { enable_thinking: false } } : {}),
  };

  const res = await axios.post(
    `${candidate.baseUrl}/chat/completions`,
    payload,
    { headers, timeout: timeoutMs, ...(abortSignal ? { signal: abortSignal } : {}) }
  );

  const decoded = parseApiPlatformCompletionPayload(res.data);
  const rawReply = decoded.content;
  const reply = sanitizeModelReply(rawReply, profile);
  const rawUsage = decoded.usage || {};
  const promptTokens = Number(rawUsage.prompt_tokens ?? rawUsage.prompt ?? 0);
  const completionTokens = Number(rawUsage.completion_tokens ?? rawUsage.completion ?? 0);
  const totalTokens = Number(rawUsage.total_tokens ?? rawUsage.total ?? (promptTokens + completionTokens));
  const gw = decoded.gateway || null;

  return {
    reply,
    promptTokens,
    completionTokens,
    totalTokens,
    latencyMs: Math.max(1, Number((process.hrtime.bigint() - startedHr) / 1000000n)),
    warnings,
    effectiveTemperature: modelMeta.supportsTemperature ? safeTemp : null,
    effectiveTopP: safeTopP,
    effectiveMaxTokens: safeMaxTokens,
    profileFamily: profile.family,
    routingPolicy: profile.routingPolicy,
    gatewayMeta: gw ? {
      executionId: gw.executionId || null,
      mode: gw.mode || null,
      provider: gw.provider || null,
      cache: gw.cache || null,
    } : null,
  };
}

async function executeChatCompletion({
  companyId = 'default',
  agentKey = '',
  userId = 'default',
  role = 'user',
  routingMode = 'AUTO',
  providerId = '',
  modelId = '',
  systemPrompt = '',
  messages = [],
  temperature = 0.7,
  maxTokens = 600,
  timeoutMs = 45000,
  totalBudgetMs = 0,
  dryRun = false,
  isSimpleFastTurn = false,
  targetMaxLatencyMs = 0,
  abortSignal = null,
} = {}) {
  const mode = normalizeRoutingMode(routingMode);
  const requestedModel = String(modelId || '').trim();
  const shouldTriage = !dryRun && !process.env.API_PLATFORM_CHAT_MODEL && mode !== 'SPECIFIC' && (!requestedModel || requestedModel === 'auto');

  if (abortSignal?.aborted) {
    return {
      ok: false,
      aborted: true,
      errorCode: 'REQUEST_ABORTED',
      requiresApiKey: false,
      providerId: 'api_platform',
      error: 'Requisição cancelada por nova mensagem.',
      routingMode: mode,
      attempts: [],
    };
  }

  let layaDecision = null;
  if (shouldTriage) {
    const credForTriage = await credentialVault.resolveEffectiveCredential({ companyId, agentKey, providerId: 'zai' }).catch(() => null);
    if (credForTriage?.apiKey) {
      const lastUserMsg = [...(messages || [])].reverse().find((m) => m && m.role === 'user');
      const triagePrompt = String(lastUserMsg?.content || '').trim();
      if (triagePrompt) {
        layaDecision = await runApiPlatformTriage({
          apiKey: credForTriage.apiKey,
          text: triagePrompt,
          preferProvider: 'laya',
          timeoutMs: 1200,
        });
      }
    }
  }

  const candidates = await selectExecutionCandidates({
    companyId,
    agentKey,
    routingMode: mode,
    providerId,
    modelId,
    triage: layaDecision,
    isSimpleFastTurn,
    targetMaxLatencyMs,
  });

  if (candidates.length === 0) {
    const credCheck = await credentialVault.resolveEffectiveCredential({
      companyId,
      agentKey,
      providerId: 'zai',
    });
    if (!credCheck?.apiKey) {
      return {
        ok: false,
        errorCode: 'API_PLATFORM_KEY_REQUIRED',
        requiresApiKey: true,
        providerId: 'api_platform',
        error: 'Chave da API Platform não configurada. Insira sua API Key para ativar o motor de IA (mensagens, transcrição e envio de áudio).',
        routingMode: mode,
        attempts: [],
      };
    }
    return {
      ok: false,
      errorCode: 'API_PLATFORM_UNAVAILABLE',
      requiresApiKey: false,
      providerId: 'api_platform',
      error: 'Motor API Platform desabilitado ou sem modelo disponível.',
      routingMode: mode,
      attempts: [],
    };
  }

  const attempts = [];
  const deadLocalOrigins = new Set();
  const failedProviderAuthOrQuota = new Set();
  const routerStartedAt = Date.now();
  const effectiveBudgetMs = Number(totalBudgetMs) > 0 ? Number(totalBudgetMs) : 0;

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const remainingBudgetMs = effectiveBudgetMs > 0
      ? effectiveBudgetMs - (Date.now() - routerStartedAt)
      : timeoutMs;
    if (effectiveBudgetMs > 0 && remainingBudgetMs <= 500) {
      attempts.push({
        providerId: candidate.providerId,
        modelId: candidate.modelId,
        ok: false,
        error: 'Orçamento de tempo excedido na API Platform.',
      });
      break;
    }

    if (!candidate.apiKey) {
      return {
        ok: false,
        errorCode: 'API_PLATFORM_KEY_REQUIRED',
        requiresApiKey: true,
        providerId: 'api_platform',
        error: 'Chave da API Platform ausente. Insira sua API Key para ativar o motor de IA.',
        routingMode: mode,
        attempts,
      };
    }

    if (candidate.providerId === 'zai' && !dryRun) {
      const quotaRes = await zaiUsageService.consumeUsage({ companyId, userId, role }).catch(() => ({ ok: true }));
      if (quotaRes && quotaRes.ok === false) {
        attempts.push({ providerId: candidate.providerId, modelId: candidate.modelId, ok: false, error: quotaRes.error });
        continue;
      }
    }

    const rawPerCandidateTimeout = effectiveBudgetMs > 0
      ? Math.max(2500, Math.min(timeoutMs, remainingBudgetMs))
      : timeoutMs;
    const primaryCapMs = /^nvidia\//i.test(candidate.modelId) ? 24000 : 26000;
    const perCandidateTimeout = (i === 0 && candidates.length > 1)
      ? Math.min(rawPerCandidateTimeout, primaryCapMs, effectiveBudgetMs > 0 ? Math.floor(effectiveBudgetMs * 0.60) : primaryCapMs)
      : rawPerCandidateTimeout;

    if (abortSignal?.aborted) {
      return {
        ok: false,
        aborted: true,
        errorCode: 'REQUEST_ABORTED',
        requiresApiKey: false,
        providerId: 'api_platform',
        error: 'Requisição cancelada por nova mensagem.',
        routingMode: mode,
        attempts,
      };
    }

    try {
      let res = await callSingleCandidate(candidate, {
        systemPrompt,
        messages,
        temperature,
        maxTokens,
        timeoutMs: perCandidateTimeout,
        taskType: layaDecision?.decision || '',
        abortSignal,
      });
      const lastUserText = String([...(messages || [])].reverse().find((m) => m && m.role === 'user')?.content || '').trim();
      const isGenericL2CacheGreeting =
        (res.gatewayMeta?.cache === 'L2' || (res.gatewayMeta?.mode === 'FAST' && Number(res.totalTokens || 0) <= 45) || Number(res.completionTokens || 0) <= 32) &&
        /^(?:ol[aá]|oi|bom\s+dia|boa\s+tarde|boa\s+noite)[\s!.,]*(?:bem-?vindo[^.!?]*[.!?]\s*)?como posso ajudar/i.test(String(res.reply || '').trim()) &&
        (lastUserText.length > 25 || /\?|\d/.test(lastUserText));

      const retryRemainingMs = effectiveBudgetMs > 0
        ? effectiveBudgetMs - (Date.now() - routerStartedAt)
        : timeoutMs;
      const shouldRetrySameCandidate = isGenericL2CacheGreeting || (!res.reply && i === candidates.length - 1);
      if (!abortSignal?.aborted && shouldRetrySameCandidate && retryRemainingMs > 5000) {
        const retryProfile = resolveModelParameterProfile(candidate.modelId, layaDecision?.decision || '');
        const bumpedTemp = isGenericL2CacheGreeting
          ? Number(Math.min(retryProfile.maxTemp ?? 1.0, Math.max(retryProfile.minTemp ?? 0, (res.effectiveTemperature ?? 0.35) + 0.01)).toFixed(2))
          : Math.max(0.4, Number(temperature) || 0.4);
        res = await callSingleCandidate(candidate, {
          systemPrompt,
          messages,
          temperature: bumpedTemp,
          maxTokens: Math.max(retryProfile.minMaxTokens || 64, Number(maxTokens) || 64),
          timeoutMs: effectiveBudgetMs > 0 ? Math.max(2500, Math.min(timeoutMs, retryRemainingMs)) : timeoutMs,
          taskType: layaDecision?.decision || '',
          abortSignal,
        });
      }
      if (!res.reply) {
        const emptyErr = new Error('Resposta vazia retornada pelo modelo');
        emptyErr.isEmptyReply = true;
        throw emptyErr;
      }

      let promptTokens = res.promptTokens;
      let completionTokens = res.completionTokens;
      let totalTokens = res.totalTokens;
      const isEstimatedTokens = totalTokens === 0;
      if (totalTokens === 0) {
        promptTokens = Math.ceil((String(systemPrompt).length + JSON.stringify(messages).length) / 4);
        completionTokens = Math.ceil(res.reply.length / 4);
        totalTokens = promptTokens + completionTokens;
      }

      const estimatedCostUsd = estimateCostUsd(candidate.modelId, promptTokens, completionTokens, candidate.providerId);
      recordProviderHealth(companyId, candidate.providerId, candidate.modelId, { ok: true, latencyMs: res.latencyMs });
      if (candidate.credentialId) {
        await credentialVault.updateCredentialHealth(candidate.credentialId, {
          healthStatus: 'healthy',
          latencyMs: res.latencyMs,
          markUsed: true,
        });
      }

      const completedAttempts = [...attempts, { providerId: 'api_platform', modelId: candidate.modelId, ok: true, latencyMs: res.latencyMs }];
      const modelsUsed = Array.from(new Set([
        ...((layaDecision && (layaDecision.provider || layaDecision.decision || layaDecision.used)) ? [layaDecision.provider || 'laya'] : []),
        ...completedAttempts.map((a) => a.modelId).filter(Boolean),
      ]));

      return {
        ok: true,
        reply: res.reply,
        providerId: 'api_platform',
        modelId: candidate.modelId,
        modelsUsed,
        routingMode: mode,
        credentialScope: candidate.credentialScope,
        latencyMs: res.latencyMs,
        promptTokens,
        completionTokens,
        totalTokens,
        isEstimatedTokens,
        estimatedCostUsd,
        fallbackActivated: !candidate.isPrimaryRequest,
        parameterWarnings: res.warnings,
        effectiveTemperature: res.effectiveTemperature,
        effectiveTopP: res.effectiveTopP,
        effectiveMaxTokens: res.effectiveMaxTokens,
        profileFamily: res.profileFamily,
        routingPolicy: res.routingPolicy,
        layaDecision,
        gatewayMeta: res.gatewayMeta,
        attempts: completedAttempts,
      };
    } catch (err) {
      const errCode = String(err?.code || '').toUpperCase();
      if (abortSignal?.aborted || errCode === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') {
        return {
          ok: false,
          aborted: true,
          errorCode: 'REQUEST_ABORTED',
          requiresApiKey: false,
          providerId: 'api_platform',
          error: 'Requisição cancelada por nova mensagem.',
          routingMode: mode,
          attempts: [...attempts, { providerId: 'api_platform', modelId: candidate.modelId, ok: false, error: 'aborted' }],
        };
      }
      const statusCode = err?.response?.status || null;
      const errMsg = err?.response?.data?.error?.message || err?.response?.data?.message || err?.message || 'Erro na API Platform';
      if (statusCode === 401 || statusCode === 402 || statusCode === 403 || statusCode === 429) {
        failedProviderAuthOrQuota.add(candidate.providerId);
      }
      recordProviderHealth(companyId, candidate.providerId, candidate.modelId, {
        ok: false,
        error: errMsg,
        statusCode,
      });
      if (candidate.credentialId) {
        await credentialVault.updateCredentialHealth(candidate.credentialId, {
          healthStatus: statusCode === 401 || statusCode === 403
            ? 'unauthorized'
            : (statusCode === 429 || statusCode === 402 ? 'quota_exceeded' : 'degraded'),
          error: errMsg,
        });
      }
      attempts.push({
        providerId: 'api_platform',
        modelId: candidate.modelId,
        ok: false,
        statusCode,
        error: errMsg,
      });
    }
  }

  const lastAttempt = attempts[attempts.length - 1] || {};
  const isAuthFailure = lastAttempt.statusCode === 401 || lastAttempt.statusCode === 403;
  return {
    ok: false,
    errorCode: isAuthFailure ? 'API_PLATFORM_KEY_REQUIRED' : 'API_PLATFORM_ERROR',
    requiresApiKey: isAuthFailure,
    providerId: 'api_platform',
    error: isAuthFailure
      ? 'Chave da API Platform inválida ou não autorizada. Verifique sua API Key.'
      : (lastAttempt.error || 'Motor API Platform indisponível no momento.'),
    routingMode: mode,
    attempts,
  };
}

async function probeProvider({ providerId, modelId = '', apiKey = '', scope = 'company', companyId = 'default', agentKey = '', credentialId = null, actor = {} }) {
  const normProvider = credentialVault.normalizeProviderId(providerId);
  let resolvedKey = String(apiKey || '').trim();
  let targetCredId = credentialId;

  if (!resolvedKey || resolvedKey.includes('••••') || resolvedKey.includes('*****')) {
    const resolved = await credentialVault.resolveEffectiveCredential({ companyId, agentKey, providerId: normProvider });
    resolvedKey = resolved?.apiKey || '';
    targetCredId = targetCredId || resolved?.credentialId || null;
  }

  if (normProvider === 'zai') {
    await discoverApiPlatformModels(resolvedKey, { force: true });
  } else if (normProvider === 'ollama') {
    await discoverOllamaModels({ force: true });
  }

  const def = PROVIDER_DEFINITIONS.find((p) => p.id === normProvider);
  const chosenModel = String(modelId || '').trim() || (def?.id === 'ollama' ? (OLLAMA_DISCOVERY_CACHE.models[0] || 'qwen2.5:3b') : def?.defaultModel) || 'auto';

  if (normProvider !== 'ollama' && !resolvedKey) {
    return {
      ok: false,
      providerId: normProvider,
      modelId: chosenModel,
      healthStatus: 'unconfigured',
      requiresApiKey: true,
      errorCode: 'API_PLATFORM_KEY_REQUIRED',
      error: 'API key ausente para teste de conexão.',
    };
  }

  try {
    const res = def?.kind === 'decision'
      ? await layaDecisionService.probe({
        apiKey: resolvedKey,
        model: chosenModel,
        baseUrl: resolveBaseUrl(normProvider),
      })
      : await callSingleCandidate(
        {
          providerId: normProvider,
          modelId: chosenModel,
          apiKey: resolvedKey,
          baseUrl: resolveBaseUrl(normProvider),
        },
        {
          systemPrompt: 'Responda apenas OK.',
          messages: [{ role: 'user', content: 'OK' }],
          temperature: 0,
          maxTokens: 16,
          timeoutMs: 15000,
        }
      );

    recordProviderHealth(scope === 'master' ? '__master__' : companyId, normProvider, chosenModel, {
      ok: true,
      latencyMs: res.latencyMs,
    });
    if (targetCredId) {
      await credentialVault.updateCredentialHealth(targetCredId, {
        healthStatus: 'healthy',
        latencyMs: res.latencyMs,
      });
    }
    await credentialVault.recordAuditEvent({
      companyId: scope === 'master' ? '__master__' : companyId,
      scope,
      agentKey: agentKey || null,
      providerId: normProvider,
      action: 'tested',
      actor,
      detail: { modelId: chosenModel, ok: true, latencyMs: res.latencyMs },
    });

    return {
      ok: true,
      providerId: normProvider,
      modelId: chosenModel,
      healthStatus: 'healthy',
      latencyMs: res.latencyMs,
      response: res.reply,
    };
  } catch (err) {
    const statusCode = err?.response?.status || null;
    const errMsg = err?.response?.data?.error?.message || err?.response?.data?.message || err?.message || 'Falha de conexão';
    const healthStatus = statusCode === 401 || statusCode === 403
      ? 'unauthorized'
      : statusCode === 402 || statusCode === 429
        ? 'quota_exceeded'
        : 'degraded';

    recordProviderHealth(scope === 'master' ? '__master__' : companyId, normProvider, chosenModel, {
      ok: false,
      statusCode,
      error: errMsg,
    });
    if (targetCredId) {
      await credentialVault.updateCredentialHealth(targetCredId, {
        healthStatus,
        error: errMsg,
      });
    }
    await credentialVault.recordAuditEvent({
      companyId: scope === 'master' ? '__master__' : companyId,
      scope,
      agentKey: agentKey || null,
      providerId: normProvider,
      action: 'tested_failed',
      actor,
      detail: { modelId: chosenModel, ok: false, statusCode, error: errMsg.slice(0, 200) },
    });

    return {
      ok: false,
      providerId: normProvider,
      modelId: chosenModel,
      healthStatus,
      statusCode,
      error: errMsg,
    };
  }
}

module.exports = {
  ROUTING_MODES,
  PROVIDER_DEFINITIONS,
  MODEL_PRICING_AND_LIMITS,
  MODEL_PARAMETER_PROFILES,
  normalizeRoutingMode,
  getApiPlatformRootUrl,
  resolveBaseUrl,
  getModelMeta,
  resolveModelParameterProfile,
  sanitizeModelReply,
  discoverApiPlatformModels,
  runApiPlatformTriage,
  resolveApiPlatformUpstreamProvider,
  pickOptimalApiPlatformModel,
  estimateCostUsd,
  discoverOllamaModels,
  getRouterPolicy,
  upsertRouterPolicy,
  getProviderCatalog,
  selectExecutionCandidates,
  parseApiPlatformCompletionPayload,
  executeChatCompletion,
  probeProvider,
};

const { businessHours } = require('../src/infrastructure/config/businessHours');
const systemSettingsRepository = require('../src/data/repositories/systemSettingsRepository');

const DEFAULT_MEMORY_SETTINGS = {
  enabled: true,
  rememberLastOrder: true,
  rememberPreferences: true,
};

const DEFAULT_ADVANCED_AI_SETTINGS = {
  temperature: 0.6,
  maxTokens: 600,
  responseDelaySeconds: 1,
  autoFollowUp: true,
};

const DEFAULT_QUEUE_SETTINGS = {
  batchSize: 20,
  delaySeconds: 10,
  reactivationMessage: 'Oi! Estou retomando seu atendimento. Posso seguir com seu pedido?',
};

const TENANT_MEMORY_SETTINGS_PREFIX = 'ai_memory_settings:';
const TENANT_BUSINESS_HOURS_PREFIX = 'ai_business_hours:';
const TENANT_ABSENCE_MESSAGE_PREFIX = 'ai_absence_message:';
const TENANT_ADVANCED_AI_PREFIX = 'ai_advanced_settings:';
const MEMORY_SETTING_KEYS = ['enabled', 'rememberLastOrder', 'rememberPreferences'];

function parseSettingObject(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function normalizeMemorySettings(value) {
  const source = parseSettingObject(value);
  return Object.fromEntries(MEMORY_SETTING_KEYS.map((key) => [
    key,
    typeof source[key] === 'boolean' ? source[key] : DEFAULT_MEMORY_SETTINGS[key],
  ]));
}

function requireTenantSettingsKey(prefix, companyId, label) {
  const normalizedCompanyId = String(companyId || '').trim();
  if (!normalizedCompanyId) throw new Error(`Company scope is required for ${label}.`);
  return `${prefix}${encodeURIComponent(normalizedCompanyId)}`;
}

function tenantMemorySettingsKey(companyId) {
  return requireTenantSettingsKey(TENANT_MEMORY_SETTINGS_PREFIX, companyId, 'memory settings');
}

function normalizeBusinessHoursSettings(value) {
  const source = parseSettingObject(value);
  const openTime = String(source.openTime || source.open || businessHours.open || '07:00').trim() || '07:00';
  const closeTime = String(source.closeTime || source.close || businessHours.close || '20:00').trim() || '20:00';
  const timezone = String(source.timezone || businessHours.timezone || 'America/Sao_Paulo').trim() || 'America/Sao_Paulo';
  const autoReplyOutsideHours = typeof source.autoReplyOutsideHours === 'boolean'
    ? source.autoReplyOutsideHours
    : businessHours.autoReplyOutsideHours !== false;
  return { autoReplyOutsideHours, closeTime, openTime, timezone };
}

function normalizeAbsenceMessageSettings(value) {
  const source = parseSettingObject(value);
  const rawMessage = typeof source.message === 'string'
    ? source.message
    : typeof source.absenceMessage === 'string'
      ? source.absenceMessage
      : businessHours.absenceMessage;
  const message = String(rawMessage || '').trim() || businessHours.absenceMessage;
  const enabled = typeof source.enabled === 'boolean' ? source.enabled : true;
  return { enabled, message };
}

function normalizeAdvancedAISettings(value) {
  const source = parseSettingObject(value);
  const rawTemp = Number(source.temperature);
  const rawMax = Number(source.maxTokens);
  const rawDelay = Number(source.responseDelaySeconds);
  return {
    temperature: Number.isFinite(rawTemp) ? Math.min(2, Math.max(0, rawTemp)) : DEFAULT_ADVANCED_AI_SETTINGS.temperature,
    maxTokens: Number.isFinite(rawMax) ? Math.min(8192, Math.max(64, Math.round(rawMax))) : DEFAULT_ADVANCED_AI_SETTINGS.maxTokens,
    responseDelaySeconds: Number.isFinite(rawDelay) ? Math.min(60, Math.max(0, rawDelay)) : DEFAULT_ADVANCED_AI_SETTINGS.responseDelaySeconds,
    autoFollowUp: typeof source.autoFollowUp === 'boolean' ? source.autoFollowUp : DEFAULT_ADVANCED_AI_SETTINGS.autoFollowUp,
  };
}

async function getTenantBusinessHoursSettings(companyId) {
  const key = requireTenantSettingsKey(TENANT_BUSINESS_HOURS_PREFIX, companyId, 'business hours settings');
  const scoped = await systemSettingsRepository.getSetting(key);
  if (scoped) return normalizeBusinessHoursSettings(scoped.value);
  const legacy = await systemSettingsRepository.getSetting('ai_config');
  const legacyConfig = parseSettingObject(legacy?.value);
  const migrated = normalizeBusinessHoursSettings(legacyConfig.businessHours);
  await systemSettingsRepository.setSetting(key, JSON.stringify(migrated));
  return migrated;
}

async function saveTenantBusinessHoursSettings(companyId, payload = {}) {
  const key = requireTenantSettingsKey(TENANT_BUSINESS_HOURS_PREFIX, companyId, 'business hours settings');
  const current = await getTenantBusinessHoursSettings(companyId);
  const input = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const normalized = normalizeBusinessHoursSettings({
    openTime: input.openTime !== undefined ? input.openTime : current.openTime,
    closeTime: input.closeTime !== undefined ? input.closeTime : current.closeTime,
    timezone: input.timezone !== undefined ? input.timezone : current.timezone,
    autoReplyOutsideHours: input.autoReplyOutsideHours !== undefined ? input.autoReplyOutsideHours : current.autoReplyOutsideHours,
  });
  await systemSettingsRepository.setSetting(key, JSON.stringify(normalized));
  return normalized;
}

async function getTenantAbsenceMessageSettings(companyId) {
  const key = requireTenantSettingsKey(TENANT_ABSENCE_MESSAGE_PREFIX, companyId, 'absence message settings');
  const scoped = await systemSettingsRepository.getSetting(key);
  if (scoped) return normalizeAbsenceMessageSettings(scoped.value);
  const legacy = await systemSettingsRepository.getSetting('ai_config');
  const legacyConfig = parseSettingObject(legacy?.value);
  const migrated = normalizeAbsenceMessageSettings(legacyConfig.businessHours);
  await systemSettingsRepository.setSetting(key, JSON.stringify(migrated));
  return migrated;
}

async function saveTenantAbsenceMessageSettings(companyId, payload = {}) {
  const key = requireTenantSettingsKey(TENANT_ABSENCE_MESSAGE_PREFIX, companyId, 'absence message settings');
  const current = await getTenantAbsenceMessageSettings(companyId);
  const input = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const normalized = normalizeAbsenceMessageSettings({
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : current.enabled,
    message: input.message !== undefined ? input.message : current.message,
  });
  await systemSettingsRepository.setSetting(key, JSON.stringify(normalized));
  return normalized;
}

async function getTenantAdvancedAISettings(companyId) {
  const key = requireTenantSettingsKey(TENANT_ADVANCED_AI_PREFIX, companyId, 'advanced AI settings');
  const scoped = await systemSettingsRepository.getSetting(key);
  if (scoped) return normalizeAdvancedAISettings(scoped.value);
  const legacy = await systemSettingsRepository.getSetting('ai_config');
  const legacyConfig = parseSettingObject(legacy?.value);
  const migrated = normalizeAdvancedAISettings(legacyConfig.advancedAISettings);
  await systemSettingsRepository.setSetting(key, JSON.stringify(migrated));
  return migrated;
}

async function saveTenantAdvancedAISettings(companyId, payload = {}) {
  const key = requireTenantSettingsKey(TENANT_ADVANCED_AI_PREFIX, companyId, 'advanced AI settings');
  const current = await getTenantAdvancedAISettings(companyId);
  const input = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const normalized = normalizeAdvancedAISettings({
    temperature: input.temperature !== undefined ? input.temperature : current.temperature,
    maxTokens: input.maxTokens !== undefined ? input.maxTokens : current.maxTokens,
    responseDelaySeconds: input.responseDelaySeconds !== undefined ? input.responseDelaySeconds : current.responseDelaySeconds,
    autoFollowUp: input.autoFollowUp !== undefined ? Boolean(input.autoFollowUp) : current.autoFollowUp,
  });
  await systemSettingsRepository.setSetting(key, JSON.stringify(normalized));
  return normalized;
}

async function getTenantMemorySettings(companyId) {
  const key = tenantMemorySettingsKey(companyId);
  const scoped = await systemSettingsRepository.getSetting(key);
  if (scoped) return normalizeMemorySettings(scoped.value);

  // One-time additive migration: copy only the old preference values, never shared memory data.
  const legacy = await systemSettingsRepository.getSetting('ai_config');
  const legacyConfig = parseSettingObject(legacy?.value);
  const migrated = normalizeMemorySettings(legacyConfig.memorySettings);
  await systemSettingsRepository.setSetting(key, JSON.stringify(migrated));
  return migrated;
}

async function saveTenantMemorySettings(companyId, payload = {}) {
  const key = tenantMemorySettingsKey(companyId);
  const current = await getTenantMemorySettings(companyId);
  const input = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const next = { ...current };
  for (const settingKey of MEMORY_SETTING_KEYS) {
    if (typeof input[settingKey] === 'boolean') next[settingKey] = input[settingKey];
  }
  const normalized = normalizeMemorySettings(next);
  await systemSettingsRepository.setSetting(key, JSON.stringify(normalized));
  return normalized;
}

function ensureStoreConfig(store) {
  if (!store.aiConfig || typeof store.aiConfig !== 'object') {
    store.aiConfig = {};
  }

  if (!store.aiConfig.memorySettings) {
    store.aiConfig.memorySettings = { ...DEFAULT_MEMORY_SETTINGS };
  }

  if (!store.aiConfig.advancedAISettings) {
    store.aiConfig.advancedAISettings = { ...DEFAULT_ADVANCED_AI_SETTINGS };
  }

  if (!store.aiConfig.queueSettings) {
    store.aiConfig.queueSettings = { ...DEFAULT_QUEUE_SETTINGS };
  }

  return store.aiConfig;
}

function getBusinessHoursSettings() {
  return {
    autoReplyOutsideHours: businessHours.autoReplyOutsideHours !== false,
    closeTime: businessHours.close,
    openTime: businessHours.open,
    timezone: businessHours.timezone,
  };
}

function saveBusinessHoursSettings(store, payload = {}) {
  businessHours.open = String(payload.openTime || businessHours.open);
  businessHours.close = String(payload.closeTime || businessHours.close);
  businessHours.timezone = String(payload.timezone || businessHours.timezone);
  businessHours.autoReplyOutsideHours = payload.autoReplyOutsideHours !== undefined ? Boolean(payload.autoReplyOutsideHours) : businessHours.autoReplyOutsideHours;

  if (store) {
    const config = ensureStoreConfig(store);
    config.businessHours = {
      open: businessHours.open,
      close: businessHours.close,
      timezone: businessHours.timezone,
      autoReplyOutsideHours: businessHours.autoReplyOutsideHours,
      absenceMessage: businessHours.absenceMessage,
    };
  }

  return getBusinessHoursSettings();
}

function getAbsenceMessageSettings() {
  return {
    enabled: true,
    message: businessHours.absenceMessage,
  };
}

function saveAbsenceMessageSettings(store, payload = {}) {
  businessHours.absenceMessage = String(payload.message || businessHours.absenceMessage);

  if (store) {
    const config = ensureStoreConfig(store);
    config.businessHours = {
      open: businessHours.open,
      close: businessHours.close,
      timezone: businessHours.timezone,
      absenceMessage: businessHours.absenceMessage,
    };
  }

  return getAbsenceMessageSettings();
}

function getMemorySettings(store) {
  const config = ensureStoreConfig(store);
  return {
    ...DEFAULT_MEMORY_SETTINGS,
    ...config.memorySettings,
  };
}

function saveMemorySettings(store, payload = {}) {
  const config = ensureStoreConfig(store);
  config.memorySettings = {
    ...getMemorySettings(store),
    ...payload,
  };

  return config.memorySettings;
}

function getAdvancedAISettings(store) {
  const config = ensureStoreConfig(store);
  return {
    ...DEFAULT_ADVANCED_AI_SETTINGS,
    ...config.advancedAISettings,
  };
}

function saveAdvancedAISettings(store, payload = {}) {
  const config = ensureStoreConfig(store);
  config.advancedAISettings = {
    ...getAdvancedAISettings(store),
    ...payload,
  };

  return config.advancedAISettings;
}

function getQueueSettings(store) {
  const config = ensureStoreConfig(store);
  return {
    ...DEFAULT_QUEUE_SETTINGS,
    ...config.queueSettings,
    customersWaiting: 0,
    messagesSentToday: 0,
  };
}

function saveQueueSettings(store, payload = {}) {
  const config = ensureStoreConfig(store);
  config.queueSettings = {
    ...getQueueSettings(store),
    ...payload,
  };

  return config.queueSettings;
}

function processQueue(store, payload = {}) {
  const queueSettings = saveQueueSettings(store, payload);
  const batchSize = Number(queueSettings.batchSize) || 0;
  const customersWaiting = Array.isArray(store.conversations) ? store.conversations.length : 0;
  const messagesSent = Math.max(0, Math.min(batchSize, customersWaiting));

  return {
    messagesSent,
    success: true,
  };
}

function improveAIResponse(payload = {}) {
  const customerQuestion = String(payload.customerQuestion || '').trim();
  const aiResponse = String(payload.aiResponse || '').trim();
  const status = String(payload.status || '').trim().toLowerCase();

  if (!customerQuestion || !aiResponse) {
    throw new Error('customerQuestion and aiResponse are required.');
  }

  const actionHint =
    status === 'lost'
      ? 'retome com prova social, pergunta objetiva e próximo passo claro'
      : 'confirme necessidade, reforce valor e conduza para fechamento';

  return {
    improvedResponse: `${aiResponse}\n\nAjuste sugerido: ${actionHint}.`,
    suggestion: `Reescreva em até 3 frases, mantenha tom consultivo e termine com pergunta de avanço para: "${customerQuestion}".`,
  };
}

module.exports = {
  getAbsenceMessageSettings,
  getAdvancedAISettings,
  getBusinessHoursSettings,
  getMemorySettings,
  getTenantAbsenceMessageSettings,
  getTenantAdvancedAISettings,
  getTenantBusinessHoursSettings,
  getTenantMemorySettings,
  getQueueSettings,
  improveAIResponse,
  processQueue,
  saveAbsenceMessageSettings,
  saveAdvancedAISettings,
  saveBusinessHoursSettings,
  saveMemorySettings,
  saveTenantAbsenceMessageSettings,
  saveTenantAdvancedAISettings,
  saveTenantBusinessHoursSettings,
  saveTenantMemorySettings,
  saveQueueSettings,
};

const { getPhoneAliases, normalizePhone } = require('./whatsapp/shared/identifiers');

const STOP_KEYWORDS = new Set(['STOP', 'PARAR', 'CANCELAR', 'CANCELE', 'SAIR', 'REMOVER', 'DESCADASTRAR']);
const START_KEYWORDS = new Set(['START', 'INICIAR', 'VOLTAR A RECEBER', 'RETOMAR MENSAGENS']);

function classifyConsentKeyword(value) {
  const message = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
  if (!message) return null;
  if (STOP_KEYWORDS.has(message) || /^NAO QUERO(?: MAIS)? RECEBER(?: MENSAGENS)?$/.test(message)) return 'opted_out';
  if (START_KEYWORDS.has(message)) return 'opted_in';
  return null;
}

function createMessagingConsentService(dependencies = {}) {
  const runQuery = dependencies.query || ((...args) => require('../src/infrastructure/config/database').query(...args));
  const normalize = dependencies.normalizePhone || normalizePhone;
  const aliasesFor = dependencies.getPhoneAliases || getPhoneAliases;

  function phoneAliases(phone) {
    const normalized = normalize(String(phone || ''));
    if (!normalized) return [];
    const aliases = aliasesFor(String(phone || ''));
    return [...new Set([normalized, ...(Array.isArray(aliases) ? aliases : [])].filter(Boolean))];
  }

  async function checkCampaignConsent(companyId, phone) {
    const consent = await getConsent(companyId, phone);
    return consent.status === 'opted_in'
      ? { allowed: true, reason: 'consented' }
      : { allowed: false, reason: consent.status === 'opted_out' ? 'opted_out' : 'consent_required' };
  }

  async function getConsent(companyId, phone) {
    const tenant = String(companyId || '').trim();
    const aliases = phoneAliases(phone);
    if (!tenant || !aliases.length) return { status: 'unknown', source: null, updatedAt: null };
    const result = await runQuery(
      `SELECT consent_status, source, updated_at
       FROM contact_messaging_consents
       WHERE company_id = $1 AND phone = ANY($2::text[])
       ORDER BY CASE WHEN consent_status = 'opted_out' THEN 0 ELSE 1 END, updated_at DESC
       LIMIT 1`,
      [tenant, aliases],
    );
    const row = result.rows[0];
    return { status: row?.consent_status || 'unknown', source: row?.source || null, updatedAt: row?.updated_at || null };
  }

  async function saveConsent({ companyId, phone, status, source, evidence = null, updatedBy = null }) {
    const tenant = String(companyId || '').trim();
    const aliases = phoneAliases(phone);
    if (!tenant || !aliases.length) throw new Error('Empresa e telefone válido são obrigatórios para registrar consentimento.');
    if (!['opted_in', 'opted_out'].includes(status)) throw new Error('Estado de consentimento inválido.');
    const consentSource = String(source || '').trim().slice(0, 120);
    if (!consentSource) throw new Error('A origem do consentimento é obrigatória.');
    const consentEvidence = evidence ? String(evidence).trim().slice(0, 500) : null;
    if (status === 'opted_in' && (!consentEvidence || consentEvidence.length < 10)) {
      throw new Error('A evidência da autorização é obrigatória para habilitar campanhas.');
    }
    await runQuery(
      `INSERT INTO contact_messaging_consents
         (company_id, phone, consent_status, source, evidence, updated_by, created_at, updated_at)
       SELECT $1, alias, $3, $4, $5, $6, NOW(), NOW()
       FROM UNNEST($2::text[]) AS phone_alias(phone)
       ON CONFLICT (company_id, phone) DO UPDATE SET
         consent_status = EXCLUDED.consent_status,
         source = EXCLUDED.source,
         evidence = EXCLUDED.evidence,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()`,
      [tenant, aliases, status, consentSource, consentEvidence, updatedBy],
    );
    return { companyId: tenant, phone: aliases[0], status, source: consentSource };
  }

  async function recordInboundMessage({ companyId, phone, text, messageId = null }) {
    const status = classifyConsentKeyword(text);
    if (!status) return null;
    return saveConsent({
      companyId,
      phone,
      status,
      source: 'whatsapp_keyword',
      evidence: `keyword:${String(text || '').trim().slice(0, 100)}${messageId ? `;message:${String(messageId).slice(0, 100)}` : ''}`,
    });
  }

  return { checkCampaignConsent, getConsent, recordInboundMessage, saveConsent };
}

const service = createMessagingConsentService();
module.exports = { ...service, classifyConsentKeyword, createMessagingConsentService };

/**
 * Admin Users Router
 * Provides /api/admin/users endpoints with standardized envelope.
 * Delegates to userRepository (same as adminMaster.js but accessible at /admin/users).
 * Complements the existing /admin/master/users routes — does not replace them.
 */

const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const userRepository = require('../../data/repositories/userRepository');
const { query } = require('../../infrastructure/config/database');
const { errorLog } = require('../../../services/logger');

function requireMasterAdmin(req, res, next) {
  if (String(req.auth?.role || '').trim().toLowerCase() !== 'master_admin') {
    return res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Acesso restrito ao master admin.' } });
  }
  return next();
}

router.use(requireMasterAdmin);

function safeEnvelope(data) {
  const arr = Array.isArray(data) ? data : [];
  return { ok: true, data: arr, total: arr.length };
}

/**
 * GET /api/admin/users — list users
 */
router.get('/users', async (req, res) => {
  try {
    const users = await userRepository.listUsers({ tenantId: null, includeDeleted: false });
    return res.status(200).json(safeEnvelope(users));
  } catch (error) {
    errorLog(error, { scope: 'admin_users', action: 'list' });
    // Never 500 on empty/unavailable — return empty state
    return res.status(200).json({ ok: true, data: [], total: 0 });
  }
});

/**
 * GET /api/admin/users/:id — get user by ID
 */
router.get('/users/:id', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId)) {
      return res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'ID inválido.' } });
    }
    const user = await userRepository.getUserById(userId);
    if (!user) {
      return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Usuário não encontrado.' } });
    }
    return res.status(200).json({ ok: true, data: user });
  } catch (error) {
    errorLog(error, { scope: 'admin_users', action: 'get' });
    return res.status(500).json({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'Erro ao buscar usuário.' } });
  }
});

/**
 * POST /api/admin/users — create user
 */
router.post('/users', async (req, res) => {
  try {
    const { username, email, password, role, tenantId, permissions } = req.body || {};

    if (!username || !password || !tenantId) {
      return res.status(400).json({
        ok: false,
        error: { code: 'MISSING_FIELDS', message: 'Campos obrigatórios: username, password, tenantId' },
      });
    }
    const cleanRole = String(role || 'user').trim().toLowerCase();
    if (!['user', 'operator', 'agent', 'admin'].includes(cleanRole)) {
      return res.status(400).json({ ok: false, error: { code: 'INVALID_ROLE', message: 'Perfil inválido.' } });
    }
    if (typeof permissions !== 'undefined' && (!permissions || typeof permissions !== 'object' || Array.isArray(permissions)
      || Object.keys(permissions).length > 50 || Object.values(permissions).some(value => typeof value !== 'boolean'))) {
      return res.status(400).json({ ok: false, error: { code: 'INVALID_PERMISSIONS', message: 'Permissões inválidas.' } });
    }

    if (String(password).length < 12 || String(password).length > 256) {
      return res.status(400).json({ ok: false, error: { code: 'WEAK_PASSWORD', message: 'A senha deve ter entre 12 e 256 caracteres.' } });
    }
    const bcrypt = require('bcryptjs');
    const passwordHash = await bcrypt.hash(password, 12);

    const user = await userRepository.createUser({
      username,
      email: email || null,
      passwordHash,
      role: cleanRole,
      permissions: permissions || {},
      tenantId: String(tenantId).trim().slice(0, 100),
    });

    return res.status(201).json({ ok: true, data: user });
  } catch (error) {
    errorLog(error, { scope: 'admin_users', action: 'create' });
    return res.status(500).json({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'Erro ao criar usuário.' } });
  }
});

/**
 * PATCH /api/admin/users/:id — update user
 */
router.patch('/users/:id', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId)) {
      return res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'ID inválido.' } });
    }

    const updates = {};
    const body = req.body || {};
    if (body.email !== undefined) updates.email = String(body.email).trim() || null;
    if (body.role !== undefined) {
      const role = String(body.role).trim().toLowerCase();
      if (!['user', 'operator', 'agent', 'admin'].includes(role)) {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_ROLE', message: 'Perfil inválido.' } });
      }
      updates.role = role;
    }
    if (body.blocked !== undefined) updates.blocked = Boolean(body.blocked);
    if (body.plan !== undefined) updates.plan = String(body.plan).trim();
    if (body.permissions !== undefined) {
      if (!body.permissions || typeof body.permissions !== 'object' || Array.isArray(body.permissions)
        || Object.keys(body.permissions).length > 50
        || Object.values(body.permissions).some((value) => typeof value !== 'boolean')) {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_PERMISSIONS', message: 'Permissões devem ser até 50 flags booleanas.' } });
      }
      updates.permissions = body.permissions;
    }
    if (body.password !== undefined) {
      if (String(body.password).length < 12 || String(body.password).length > 256) {
        return res.status(400).json({ ok: false, error: { code: 'WEAK_PASSWORD', message: 'A senha deve ter entre 12 e 256 caracteres.' } });
      }
      const bcrypt = require('bcryptjs');
      updates.passwordHash = await bcrypt.hash(body.password, 12);
    }

    const updated = await userRepository.updateUser(userId, updates);
    if (!updated) {
      return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Usuário não encontrado.' } });
    }
    return res.status(200).json({ ok: true, data: updated });
  } catch (error) {
    errorLog(error, { scope: 'admin_users', action: 'update' });
    return res.status(500).json({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'Erro ao atualizar usuário.' } });
  }
});

/**
 * DELETE /api/admin/users/:id — soft delete user
 */
router.delete('/users/:id', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId)) {
      return res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'ID inválido.' } });
    }

    const user = await userRepository.getUserById(userId);
    if (!user) {
      return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Usuário não encontrado.' } });
    }
    if (user.role === 'master_admin') {
      return res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Não é possível excluir master_admin.' } });
    }

    const deleted = await userRepository.softDeleteUser(userId);
    return res.status(200).json({ ok: true, data: deleted });
  } catch (error) {
    errorLog(error, { scope: 'admin_users', action: 'delete' });
    return res.status(500).json({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'Erro ao excluir usuário.' } });
  }
});

/**
 * POST /api/admin/users/:id/invite — send invite
 */
router.post('/users/:id/invite', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (!Number.isSafeInteger(userId) || userId <= 0) return res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'ID inválido.' } });
    const user = await userRepository.getUserById(userId);
    if (!user) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Usuário não encontrado.' } });
    if (user.role === 'master_admin') return res.status(409).json({ ok: false, error: { code: 'INVITE_NOT_ALLOWED', message: 'Não é possível gerar convite de acesso para master admin.' } });
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await query(`UPDATE admin_user_invites SET revoked_at=NOW() WHERE user_id=$1 AND used_at IS NULL AND revoked_at IS NULL`, [userId]);
    const invite = await query(
      `INSERT INTO admin_user_invites (user_id,tenant_id,token_hash,created_by,expires_at)
       VALUES ($1,$2,$3,$4,NOW()+INTERVAL '24 hours')
       RETURNING id,expires_at`,
      [userId, user.tenant_id, tokenHash, String(req.auth?.username || req.auth?.sub || 'master_admin').slice(0, 128)],
    );
    return res.status(201).json({ ok: true, data: { userId, token, expiresAt: invite.rows[0]?.expires_at, oneTime: true } });
  } catch (error) {
    return res.status(500).json({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'Erro ao enviar convite.' } });
  }
});

/**
 * PATCH /api/admin/users/:id/role — change user role
 */
router.patch('/users/:id/role', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const { role } = req.body || {};

    const cleanRole = String(role || '').trim().toLowerCase();
    if (!['user', 'operator', 'agent', 'admin'].includes(cleanRole)) {
      return res.status(400).json({ ok: false, error: { code: 'INVALID_ROLE', message: 'Perfil inválido.' } });
    }

    const updated = await userRepository.updateUser(userId, { role: cleanRole });
    if (!updated) {
      return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Usuário não encontrado.' } });
    }
    return res.status(200).json({ ok: true, data: updated });
  } catch (error) {
    errorLog(error, { scope: 'admin_users', action: 'role_change' });
    return res.status(500).json({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'Erro ao alterar role.' } });
  }
});

router.get('/usage/ai', async (req, res) => {
  try {
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 30));
    const tenantId = req.query.tenantId ? String(req.query.tenantId).trim().slice(0, 100) : null;
    const result = await query(
      `SELECT a.company_id AS "tenantId", a.user_id AS "userId", a.provider, a.model,
              a.function_name AS "functionName", a.algorithm_name AS "algorithmName",
              SUM(a.prompt_tokens)::bigint AS "promptTokens",
              SUM(a.completion_tokens)::bigint AS "completionTokens",
              SUM(a.total_tokens)::bigint AS "totalTokens", COUNT(*)::int AS "requestCount",
              CASE WHEN p.input_usd_per_million IS NULL OR p.output_usd_per_million IS NULL THEN NULL
                   ELSE ROUND((SUM(a.prompt_tokens)*p.input_usd_per_million + SUM(a.completion_tokens)*p.output_usd_per_million)/1000000, 6) END AS "costUsd"
         FROM ai_logs a
         LEFT JOIN ai_model_pricing p ON lower(p.provider)=lower(a.provider) AND p.model=a.model
        WHERE a.company_id IS NOT NULL AND a.timestamp >= NOW() - ($1::int * INTERVAL '1 day')
          AND ($2::varchar IS NULL OR a.company_id=$2)
        GROUP BY a.company_id,a.user_id,a.provider,a.model,a.function_name,a.algorithm_name,p.input_usd_per_million,p.output_usd_per_million
        ORDER BY SUM(a.total_tokens) DESC LIMIT 1000`,
      [days, tenantId],
    );
    return res.json({ ok: true, days, data: result.rows });
  } catch (error) {
    errorLog(error, { scope: 'admin_users', action: 'ai_usage' });
    return res.status(500).json({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'Erro ao carregar consumo de IA.' } });
  }
});

router.get('/usage/ai/pricing', async (_req, res) => {
  try {
    const result = await query(`SELECT provider,model,input_usd_per_million AS "inputUsdPerMillion",output_usd_per_million AS "outputUsdPerMillion",updated_at AS "updatedAt" FROM ai_model_pricing ORDER BY provider,model`);
    return res.json({ ok: true, data: result.rows });
  } catch (error) {
    errorLog(error, { scope: 'admin_users', action: 'ai_pricing_list' });
    return res.status(500).json({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'Erro ao carregar preços dos modelos.' } });
  }
});

router.put('/usage/ai/pricing', async (req, res) => {
  try {
    const provider = String(req.body?.provider || '').trim().slice(0, 80);
    const model = String(req.body?.model || '').trim().slice(0, 160);
    const inputPrice = Number(req.body?.inputUsdPerMillion);
    const outputPrice = Number(req.body?.outputUsdPerMillion);
    if (!provider || !model || !Number.isFinite(inputPrice) || !Number.isFinite(outputPrice) || inputPrice < 0 || outputPrice < 0 || inputPrice > 100000 || outputPrice > 100000) {
      return res.status(400).json({ ok: false, error: { code: 'INVALID_PRICING', message: 'Informe provedor, modelo e preços válidos por milhão de tokens.' } });
    }
    const result = await query(
      `INSERT INTO ai_model_pricing(provider,model,input_usd_per_million,output_usd_per_million,updated_by)
       VALUES($1,$2,$3,$4,$5) ON CONFLICT(provider,model) DO UPDATE SET input_usd_per_million=EXCLUDED.input_usd_per_million,output_usd_per_million=EXCLUDED.output_usd_per_million,updated_by=EXCLUDED.updated_by,updated_at=NOW()
       RETURNING provider,model,input_usd_per_million AS "inputUsdPerMillion",output_usd_per_million AS "outputUsdPerMillion",updated_at AS "updatedAt"`,
      [provider, model, inputPrice, outputPrice, String(req.auth?.username || req.auth?.sub || 'master_admin').slice(0, 128)],
    );
    return res.json({ ok: true, data: result.rows[0] });
  } catch (error) {
    errorLog(error, { scope: 'admin_users', action: 'ai_pricing_update' });
    return res.status(500).json({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'Erro ao salvar preço do modelo.' } });
  }
});

module.exports = router;

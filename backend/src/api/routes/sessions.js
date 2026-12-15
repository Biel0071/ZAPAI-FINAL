const express = require('express');
const router = express.Router();
const sessionsController = require('../controllers/sessionsController');

const ADMIN_ROLES = new Set(['admin', 'master', 'master_admin', 'owner', 'superadmin', 'super_admin']);
function requireAdmin(req, res, next) {
  if (!req.authTenantId) return res.status(401).json({ error: 'Autenticação da empresa obrigatória.' });
  const role = String(req.auth?.role || '').trim().toLowerCase();
  if (!ADMIN_ROLES.has(role)) {
    return res.status(403).json({ error: 'Acesso administrativo obrigatório.' });
  }
  return next();
}

// Single-session endpoints (all target the 'main' session)
router.post('/session/start', sessionsController.start);
router.post('/session/create', sessionsController.create);
router.post('/session/logout', sessionsController.logout);
router.post('/session/restart', sessionsController.restart);
router.post('/session/disconnect-system', sessionsController.disconnectSystem);
router.post('/session/connect-system', sessionsController.connectSystem);
router.post('/sessions/start', sessionsController.start);
router.post('/sessions/create', sessionsController.create);
router.get('/sessions', sessionsController.list);
router.patch('/sessions/:id/name', sessionsController.rename);
router.get('/connections', sessionsController.list);
router.get('/connections/overview', sessionsController.getConnectionsOverview);
router.patch('/connections/:id/ai-active', sessionsController.setConnectionAIActive);
router.post('/connections/:id/catchup-unanswered', requireAdmin, sessionsController.catchupUnanswered);
router.put('/connections/:id/store', requireAdmin, sessionsController.setConnectionStore);
router.post('/connections/:id/apply-template', requireAdmin, sessionsController.applyTemplateToConnection);
router.put('/connections/:id/owner', requireAdmin, sessionsController.setConnectionOwner);
router.post('/sessions/:id/attendant', requireAdmin, sessionsController.assignAttendant);
router.post('/connections/:id/attendant', requireAdmin, sessionsController.assignAttendant);
router.delete('/sessions/:id/attendant', requireAdmin, (req, res) => { req.body = { agentKey: null }; sessionsController.assignAttendant(req, res); });
router.delete('/connections/:id/attendant', requireAdmin, (req, res) => { req.body = { agentKey: null }; sessionsController.assignAttendant(req, res); });
router.get('/sessions/status', sessionsController.getStatus);
router.get('/session/status', sessionsController.getStatus);
router.get('/sessions/:id/status', sessionsController.getStatus);
router.get('/sessions/:id/check-number/:phone', sessionsController.checkNumber);
router.get('/sessions/:id/health', sessionsController.getHealth);
router.get('/session/:sessionId/health', sessionsController.getHealth);
router.get('/sessions/qr', sessionsController.getQr);
router.get('/sessions/:id/qr', sessionsController.getQr);
router.post('/sessions/logout', sessionsController.logout);
router.post('/sessions/restart', sessionsController.restart);
router.post('/sessions/:id/reconnect', sessionsController.reconnect);
router.post('/session/:sessionId/reconnect', sessionsController.reconnect);
router.post('/sessions/:id/reset-error', sessionsController.resetError);
router.post('/session/:sessionId/reset-error', sessionsController.resetError);
router.post('/sessions/disconnect-system', sessionsController.disconnectSystem);
router.post('/sessions/connect-system', sessionsController.connectSystem);
router.post('/session/:sessionId/disconnect-system', sessionsController.disconnectSystem);
router.post('/session/:sessionId/connect-system', sessionsController.connectSystem);
router.delete('/session/:sessionId', sessionsController.remove);
router.delete('/sessions/:id', sessionsController.remove);
router.delete('/session/:sessionId/purge', sessionsController.purge);
router.delete('/sessions/:id/purge', sessionsController.purge);
router.post('/sessions/reconcile', sessionsController.reconcile);
router.post('/sessions/recover', sessionsController.recover);

module.exports = router;

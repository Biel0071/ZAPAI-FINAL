const express = require('express');

const aiMemoryEvolutionService = require('../../../services/aiMemoryEvolutionService');

const router = express.Router();

function requireTenant(req, res) {
  const companyId = req.authTenantId;
  if (!companyId) {
    res.status(401).json({ success: false, error: 'Autenticação obrigatória.' });
    return null;
  }
  return companyId;
}

function requireCompanyAdmin(req, res, next) {
  const companyId = String(req.authTenantId || '').trim();
  if (!companyId) return res.status(401).json({ success: false, error: 'Autenticação da empresa obrigatória.' });

  const role = String(req.auth?.role || '').trim().toLowerCase();
  const companyAdmin = role === 'admin';
  const scopedMaster = ['master', 'master_admin'].includes(role)
    && String(req.adminCompanyContext || '').trim() === companyId;
  if (!companyAdmin && !scopedMaster) {
    return res.status(403).json({ success: false, error: 'Acesso administrativo da empresa obrigatório.' });
  }
  return next();
}

// The old endpoints read process-global state and cannot guarantee tenant isolation.
// No frontend callers remain; retire them rather than exposing shared data.
router.use('/ai/intelligence', requireCompanyAdmin, (_req, res) => res.status(410).json({
  success: false,
  error: 'Este endpoint foi descontinuado. Utilize /ai/memory-evolution.',
}));

router.use('/ai/memory-evolution', requireCompanyAdmin);

// Reorganized Memory & Controlled Evolution Enterprise API
router.get('/ai/memory-evolution/overview', async (req, res) => {
  const companyId = requireTenant(req, res);
  if (!companyId) return;
  try {
    const data = await aiMemoryEvolutionService.getOverview({
      companyId,
      agentKey: req.query.agentKey || null,
      sessionId: req.query.sessionId || null,
      period: req.query.period || '30d',
      start: req.query.start || null,
      end: req.query.end || null,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    console.error('[aiMemoryEvolution] overview failed:', error?.message || error);
    return res.status(503).json({ success: false, error: 'Não foi possível consultar a evolução agora.' });
  }
});

router.get('/ai/memory-evolution/memories', async (req, res) => {
  const companyId = requireTenant(req, res);
  if (!companyId) return;
  try {
    const data = await aiMemoryEvolutionService.listMemories({
      companyId,
      agentKey: req.query.agentKey || null,
      sessionId: req.query.sessionId || null,
      category: req.query.category || null,
      memoryLayer: req.query.memoryLayer || null,
      includeArchived: String(req.query.includeArchived || '').toLowerCase() === 'true',
      search: req.query.search || '',
      status: req.query.status || 'all',
      scope: req.query.scope || 'all',
      limit: Number(req.query.limit) || 80,
      offset: Number(req.query.offset) || 0,
    });
    return res.status(200).json({ success: true, categories: aiMemoryEvolutionService.MEMORY_CATEGORY_LABELS, ...data });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/ai/memory-evolution/memories/:id/archive', async (req, res) => {
  const companyId = requireTenant(req, res);
  if (!companyId) return;
  try {
    const archived = req.body?.archived !== false;
    const memory = await aiMemoryEvolutionService.archiveMemory({
      companyId,
      id: req.params.id,
      archived,
      actor: req.auth || {},
    });
    if (!memory) return res.status(404).json({ success: false, error: 'Memória não encontrada nesta empresa.' });
    return res.status(200).json({ success: true, memory });
  } catch (error) {
    return res.status(error.status || 400).json({ success: false, error: error.message });
  }
});

router.post('/ai/memory-evolution/workers/run', async (req, res) => {
  const companyId = requireTenant(req, res);
  if (!companyId) return;
  try {
    const { runTenantIntelligenceCycle } = require('../../infrastructure/workers/intelligencePipelineWorkers');
    const result = await runTenantIntelligenceCycle({ companyId });
    return res.status(200).json({ success: Boolean(result?.ok), ...result });
  } catch (error) {
    return res.status(500).json({ success: false, error: error?.message || 'Falha ao executar ciclo de inteligência.' });
  }
});

router.post('/ai/memory-evolution/memories', async (req, res) => {
  const companyId = requireTenant(req, res);
  if (!companyId) return;
  try {
    const input = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const memory = await aiMemoryEvolutionService.createMemory({
      agentKey: input.agentKey,
      sessionId: input.sessionId,
      memoryScope: input.memoryScope,
      category: input.category,
      title: input.title,
      content: input.content,
      confidence: input.confidence,
      companyId,
      actor: req.auth || {},
    });
    return res.status(201).json({ success: true, memory });
  } catch (error) {
    return res.status(error.status || 400).json({ success: false, error: error.message });
  }
});

router.patch('/ai/memory-evolution/memories/:id', async (req, res) => {
  const companyId = requireTenant(req, res);
  if (!companyId) return;
  try {
    const input = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const memory = await aiMemoryEvolutionService.updateMemory({
      ...input,
      companyId,
      id: req.params.id,
      actor: req.auth || {},
    });
    if (!memory) return res.status(404).json({ success: false, error: 'Memória não encontrada nesta empresa.' });
    return res.status(200).json({ success: true, memory });
  } catch (error) {
    return res.status(error.status || 400).json({ success: false, error: error.message });
  }
});

router.delete('/ai/memory-evolution/memories/:id', async (req, res) => {
  const companyId = requireTenant(req, res);
  if (!companyId) return;
  try {
    const removed = await aiMemoryEvolutionService.deleteMemory({ companyId, id: req.params.id });
    if (!removed) return res.status(404).json({ success: false, error: 'Memória não encontrada nesta empresa.' });
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('[aiMemoryEvolution] memory deletion failed:', error?.message || error);
    return res.status(503).json({ success: false, error: 'Não foi possível remover a memória agora.' });
  }
});

router.get('/ai/memory-evolution/cognitive', async (req, res) => {
  const companyId = requireTenant(req, res);
  if (!companyId) return;
  try {
    const data = await aiMemoryEvolutionService.listEvolutionPipeline({
      companyId,
      agentKey: req.query.agentKey || null,
      sessionId: req.query.sessionId || null,
      limit: Number(req.query.limit) || 60,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    console.error('[aiMemoryEvolution] cognitive pipeline failed:', error?.message || error);
    return res.status(503).json({ success: false, error: 'Não foi possível consultar o histórico de evolução agora.' });
  }
});

router.post('/ai/memory-evolution/proposals/:id/approve', async (req, res) => {
  const companyId = requireTenant(req, res);
  if (!companyId) return;
  try {
    const proposal = await aiMemoryEvolutionService.approveProposal({ companyId, proposalId: req.params.id, actor: req.auth || {} });
    return res.status(200).json({ success: true, proposal });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message });
  }
});

router.post('/ai/memory-evolution/proposals/:id/reject', async (req, res) => {
  const companyId = requireTenant(req, res);
  if (!companyId) return;
  try {
    const proposal = await aiMemoryEvolutionService.rejectProposal({ companyId, proposalId: req.params.id, actor: req.auth || {} });
    if (!proposal) return res.status(404).json({ success: false, error: 'Proposta não encontrada nesta empresa.' });
    return res.status(200).json({ success: true, proposal });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message });
  }
});

router.post('/ai/memory-evolution/proposals/:id/rollback', async (req, res) => {
  const companyId = requireTenant(req, res);
  if (!companyId) return;
  try {
    const proposal = await aiMemoryEvolutionService.rollbackProposal({ companyId, proposalId: req.params.id, actor: req.auth || {} });
    return res.status(200).json({ success: true, proposal });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message });
  }
});

router.get('/ai/memory-evolution/results', async (req, res) => {
  const companyId = requireTenant(req, res);
  if (!companyId) return;
  try {
    const data = await aiMemoryEvolutionService.getResultsAndConversations({
      companyId,
      agentKey: req.query.agentKey || null,
      sessionId: req.query.sessionId || null,
      period: req.query.period || '30d',
      start: req.query.start || null,
      end: req.query.end || null,
      search: req.query.search || '',
      limit: Number(req.query.limit) || 40,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/ai/memory-evolution/conversations/:conversationId/explain', async (req, res) => {
  const companyId = requireTenant(req, res);
  if (!companyId) return;
  try {
    const explanation = await aiMemoryEvolutionService.explainConversation({
      companyId,
      conversationId: req.params.conversationId,
    });
    if (!explanation) return res.status(404).json({ success: false, error: 'Conversa não encontrada nesta empresa.' });
    return res.status(200).json({ success: true, ...explanation });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;

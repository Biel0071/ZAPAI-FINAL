'use strict';

const express = require('express');
const router = express.Router();
const universalAgentFactory = require('../../../services/universalAgentFactory');

// GET /api/agent-factory/matrix
router.get('/matrix', (req, res) => {
  try {
    const matrix = universalAgentFactory.getCapabilitiesMatrix();
    return res.json({ success: true, capabilities: matrix });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/agent-factory/templates
router.get('/templates', (req, res) => {
  try {
    const templates = universalAgentFactory.listTemplates();
    return res.json({ success: true, templates });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/agent-factory/interpret
router.post('/interpret', (req, res) => {
  try {
    const { description } = req.body;
    if (!description) {
      return res.status(400).json({ success: false, error: 'Descrição é obrigatória.' });
    }
    const interpreted = universalAgentFactory.interpretDescription(description);
    return res.json(interpreted);
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/agent-factory/execute-tool
router.post('/execute-tool', async (req, res) => {
  try {
    const companyId = req.companyId || req.query.companyId || 'default';
    const { toolName, params, clientPhone, clientName } = req.body;
    if (!toolName) {
      return res.status(400).json({ success: false, error: 'toolName é obrigatório.' });
    }
    const result = await universalAgentFactory.executeAgentTool({
      toolName,
      params,
      companyId,
      clientPhone,
      clientName
    });
    return res.json({ success: true, result });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/agent-factory/seed-demo-agents
router.post('/seed-demo-agents', async (req, res) => {
  try {
    const companyId = req.companyId || req.query.companyId || 'default';
    const agents = await universalAgentFactory.seedCertifiedDemoAgents(companyId);
    return res.json({ success: true, seededCount: agents.length, agents });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;

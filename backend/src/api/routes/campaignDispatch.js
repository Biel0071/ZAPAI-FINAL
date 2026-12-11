/**
 * Campaign Dispatch API Routes
 *
 * POST /api/campaigns/:id/start   — Start campaign dispatch
 * POST /api/campaigns/:id/pause   — Pause running campaign
 * POST /api/campaigns/:id/resume  — Resume paused campaign
 * POST /api/campaigns/:id/cancel  — Cancel campaign
 * GET  /api/campaigns/:id/status  — Get campaign dispatch status
 * GET  /api/campaigns/active       — List all active campaigns
 */

const express = require('express');
const router = express.Router();
const { requireFeaturePermission } = require('../middleware/jwtAuth');
router.use(requireFeaturePermission('campaigns'));
const multer = require('multer');
const upload = multer({ dest: 'uploads/' });
const campaignDispatchEngine = require('../../../services/campaignDispatchEngine');
const contextService = require('../../../services/contextService');

router.use((req, res, next) => {
  if (!req.authTenantId) return res.status(401).json({ success: false, error: 'Authentication required' });
  next();
});

function safeJson(res, data, status = 200) {
  try {
    return res.status(status).json(data);
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Response serialization failed' });
  }
}

// Start campaign dispatch (supports mode: 'safe' | 'balanced' | 'fast')
router.post('/campaigns/:id/start', async (req, res) => {
  try {
    const companyId = req.authTenantId;
    const io = req.app?.locals?.io || global.io;
    const { mode } = req.body || {};

    if (mode) {
      const campaignRepository = require('../../data/repositories/campaignRepository');
      const campaign = await campaignRepository.getCampaignById(req.params.id, companyId);
      if (campaign) {
        let updatedSettings = { ...(campaign.settings || {}) };
        if (mode === 'safe') {
          updatedSettings = {
            ...updatedSettings,
            intervalSeconds: 115,
            randomDelayMin: 85000,
            randomDelayMax: 140000,
            typingDelaySeconds: 9,
            typingDelayMinSeconds: 6,
            typingDelayMaxSeconds: 12,
            pauseEvery: 7,
            pauseEveryMin: 6,
            pauseEveryMax: 8,
            pauseSeconds: 180,
            pauseMinSeconds: 150,
            pauseMaxSeconds: 240,
            cadenceMode: 'safe',
          };
        } else if (mode === 'balanced') {
          updatedSettings = {
            ...updatedSettings,
            intervalSeconds: 45,
            randomDelayMin: 35000,
            randomDelayMax: 60000,
            typingDelaySeconds: 5,
            typingDelayMinSeconds: 4,
            typingDelayMaxSeconds: 8,
            pauseEvery: 15,
            pauseSeconds: 60,
            pauseMinSeconds: 45,
            pauseMaxSeconds: 90,
            cadenceMode: 'balanced',
          };
        } else if (mode === 'fast') {
          updatedSettings = {
            ...updatedSettings,
            intervalSeconds: 15,
            randomDelayMin: 10000,
            randomDelayMax: 20000,
            typingDelaySeconds: 3,
            typingDelayMinSeconds: 2,
            typingDelayMaxSeconds: 4,
            pauseEvery: 30,
            pauseSeconds: 30,
            pauseMinSeconds: 20,
            pauseMaxSeconds: 40,
            cadenceMode: 'fast',
          };
        }
        await campaignRepository.updateCampaign(req.params.id, { settings: updatedSettings }, companyId);
      }
    }

    const result = await campaignDispatchEngine.startCampaign(req.params.id, companyId, io);
    return safeJson(res, { success: true, data: result });
  } catch (error) {
    const status = error?.message?.includes('not found') ? 404 : 400;
    return safeJson(res, { success: false, error: error?.message || 'Start failed' }, status);
  }
});

// Pause campaign
router.post('/campaigns/:id/pause', (req, res) => {
  try {
    const result = campaignDispatchEngine.pauseCampaign(req.params.id, req.authTenantId);
    if (!result) {
      return safeJson(res, { success: false, error: 'Campaign not active' }, 404);
    }
    return safeJson(res, { success: true, data: result });
  } catch (error) {
    return safeJson(res, { success: false, error: error?.message || 'Pause failed' }, 500);
  }
});

// Resume campaign
router.post('/campaigns/:id/resume', (req, res) => {
  try {
    const io = req.app?.locals?.io || global.io;
    const result = campaignDispatchEngine.resumeCampaign(req.params.id, io, req.authTenantId);
    if (!result) {
      return safeJson(res, { success: false, error: 'Campaign not paused' }, 404);
    }
    return safeJson(res, { success: true, data: result });
  } catch (error) {
    return safeJson(res, { success: false, error: error?.message || 'Resume failed' }, 500);
  }
});

// Cancel campaign
router.post('/campaigns/:id/cancel', (req, res) => {
  try {
    const result = campaignDispatchEngine.cancelCampaign(req.params.id, req.authTenantId);
    if (!result) {
      return safeJson(res, { success: false, error: 'Campaign not active' }, 404);
    }
    return safeJson(res, { success: true, data: result });
  } catch (error) {
    return safeJson(res, { success: false, error: error?.message || 'Cancel failed' }, 500);
  }
});

// Get WhatsApp chip maturation stats & daily progression goal
router.get('/campaigns/maturation', async (req, res) => {
  try {
    const campaignMaturationService = require('../../../services/campaignMaturationService');
    const companyId = req.authTenantId;
    const sessionId = req.query.sessionId || req.query.session || null;
    const stats = await campaignMaturationService.getChipMaturationStats(companyId, sessionId);
    return safeJson(res, { success: true, data: stats });
  } catch (error) {
    return safeJson(res, { success: false, error: error?.message || 'Failed to fetch maturation stats' }, 500);
  }
});

// Get campaign dispatch status
router.get('/campaigns/:id/status', (req, res, next) => {
  try {
    const result = campaignDispatchEngine.getStatus(req.params.id, req.authTenantId);
    if (!result) {
      return next();
    }
    return safeJson(res, { success: true, data: result });
  } catch (error) {
    return safeJson(res, { success: false, error: error?.message || 'Status failed' }, 500);
  }
});

// Generate Campaign by AI Prompt
router.post('/campaigns/generate-ai', async (req, res) => {
  try {
    const aiCampaignGenerator = require('../../../services/aiCampaignGenerator');
    const companyId = req.authTenantId;
    const { prompt, temperature } = req.body || {};
    const result = await aiCampaignGenerator.generateCampaignFromPrompt({ prompt, companyId, targetTemperature: temperature });
    return safeJson(res, result);
  } catch (error) {
    return safeJson(res, { success: false, error: error?.message || 'AI Generation failed' }, 400);
  }
});

// Preview Audience and Estimation
router.post('/campaigns/preview-audience', async (req, res) => {
  try {
    const aiCampaignGenerator = require('../../../services/aiCampaignGenerator');
    const companyId = req.authTenantId;
    const filters = req.body || {};
    const result = await aiCampaignGenerator.estimateAudience({ companyId, filters });
    return safeJson(res, result);
  } catch (error) {
    return safeJson(res, { success: false, error: error?.message || 'Audience estimation failed' }, 400);
  }
});

// Parse Context File
router.post('/campaigns/parse-context', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'Nenhum arquivo enviado.' });
    }
    const text = await contextService.extractTextFromFile(req.file.path, req.file.mimetype);
    // Optional: cleanup the file
    const fs = require('fs');
    fs.unlink(req.file.path, (err) => { if (err) console.error('Erro ao deletar arquivo de contexto', err) });
    
    return res.json({ success: true, text });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message || 'Erro ao processar arquivo' });
  }
});

// Real post-dispatch AI analysis (response rate, quality, timing, per-lead status)
router.get('/campaigns/:id/analysis', async (req, res) => {
  try {
    const campaignAnalysisService = require('../../../services/campaignAnalysisService');
    const companyId = req.authTenantId;
    const result = await campaignAnalysisService.analyzeCampaign(req.params.id, companyId);
    return safeJson(res, { success: true, data: result });
  } catch (error) {
    const status = error?.statusCode || (error?.message?.includes('not found') ? 404 : 500);
    return safeJson(res, { success: false, error: error?.message || 'Analysis failed' }, status);
  }
});

// List all active campaigns
router.get('/campaigns/active', (req, res) => {
  try {
    return safeJson(res, { success: true, data: campaignDispatchEngine.listActive(req.authTenantId) });
  } catch (error) {
    return safeJson(res, { success: false, error: error?.message || 'List failed' }, 500);
  }
});

module.exports = router;

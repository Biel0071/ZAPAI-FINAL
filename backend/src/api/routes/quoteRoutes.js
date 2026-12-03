'use strict';

const express = require('express');
const router = express.Router();
const quoteController = require('../controllers/quoteController');

router.post('/', (req, res) => quoteController.createQuote(req, res));
router.get('/', (req, res) => quoteController.listQuotes(req, res));

// ── Orçamentista Inteligente (Natural Language & Conversion) ─────────────────
const quoteEngine = require('../../../services/quoteEngine');

router.post('/natural', async (req, res) => {
  try {
    const companyId = req.companyId || req.query.companyId || 'default';
    const { naturalText, clientPhone, clientName, explicitItems, storeId } = req.body;
    const result = await quoteEngine.buildQuote({
      companyId,
      naturalText,
      clientPhone,
      clientName,
      explicitItems,
      storeId
    });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:id/convert-to-order', async (req, res) => {
  try {
    const companyId = req.companyId || req.query.companyId || 'default';
    const result = await quoteEngine.convertQuoteToOrder({
      companyId,
      quoteId: req.params.id,
      notes: req.body.notes
    });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/:id', (req, res) => quoteController.getQuote(req, res));
router.post('/:id/send', (req, res) => quoteController.sendQuote(req, res));
router.post('/:id/accept', (req, res) => quoteController.acceptQuote(req, res));
router.post('/:id/reject', (req, res) => quoteController.rejectQuote(req, res));

module.exports = router;

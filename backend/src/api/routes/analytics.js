const express = require('express');
const router = express.Router();
const { requireFeaturePermission } = require('../middleware/jwtAuth');
router.use(requireFeaturePermission('reports'));
const analyticsController = require('../controllers/analyticsController');

router.get('/api/dashboard', analyticsController.getDashboard);
router.get('/api/analytics', analyticsController.getSummary);
router.get('/api/metrics', analyticsController.getMetrics);
router.get('/metrics', analyticsController.getMetrics);

module.exports = router;

const express = require('express');
const router = express.Router();
const productsController = require('../controllers/productsController');
const { fastCacheMiddleware } = require('../middleware/fastCache');
const multer = require('multer');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

router.get('/products', fastCacheMiddleware(5000), productsController.getProducts);
router.get('/products/:id', fastCacheMiddleware(5000), productsController.getProductById);
router.post('/products', productsController.createProduct);
router.put('/products/:id', productsController.updateProduct);
router.delete('/products/:id', productsController.deleteProduct);
router.post('/products/upload-image', upload.single('image'), productsController.uploadProductImage);

router.get('/catalog/products', fastCacheMiddleware(5000), productsController.getProducts);
router.get('/catalog/products/:id', fastCacheMiddleware(5000), productsController.getProductById);
router.post('/catalog/products', productsController.createProduct);
router.put('/catalog/products/:id', productsController.updateProduct);
router.delete('/catalog/products/:id', productsController.deleteProduct);
router.post('/catalog/products/upload-image', upload.single('image'), productsController.uploadProductImage);

router.post('/catalog/sync', productsController.syncWhatsAppCatalog);
router.post('/products/sync', productsController.syncWhatsAppCatalog);

// ── Universal Product Brain Endpoints ──────────────────────────────────────────
const productBrain = require('../../../services/productBrain');

router.post('/products/semantic-search', async (req, res) => {
  try {
    const companyId = req.companyId || req.query.companyId || 'default';
    const { queryText, category, limit } = req.body;
    const result = await productBrain.searchProducts({ companyId, queryText, category, limit });
    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/products/:id/technical-specs', async (req, res) => {
  try {
    const companyId = req.companyId || req.query.companyId || 'default';
    const specs = await productBrain.getProductTechnicalDetails({ companyId, productId: req.params.id });
    if (!specs) return res.status(404).json({ success: false, error: 'Produto não encontrado' });
    return res.json({ success: true, specs });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/products/:id/complementary', async (req, res) => {
  try {
    const companyId = req.companyId || req.query.companyId || 'default';
    const items = await productBrain.getComplementaryProducts({ companyId, productId: req.params.id });
    return res.json({ success: true, complementary: items });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/products/:id/whatsapp-card', async (req, res) => {
  try {
    const companyId = req.companyId || req.query.companyId || 'default';
    const card = await productBrain.formatWhatsAppProductMessage({ companyId, productId: req.params.id });
    return res.json({ success: true, ...card });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;

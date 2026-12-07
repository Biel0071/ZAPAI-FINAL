const conversationsRouter = require('./conversations');
const messagesRouter = require('./messages');
const sessionsRouter = require('./sessions');
const systemRouter = require('./system');
const metricsRouter = require('./metrics');
const contactsRouter = require('./contacts');
const analyticsRouter = require('./analytics');
const automationRouter = require('./automation');
const leadsRouter = require('./leads');
const quickRepliesRouter = require('./quickReplies');
const integrationsRouter = require('./integrations');
const aiRouter = require('./ai');
const aiIntelligenceRouter = require('./aiIntelligence');
const aiConfigRouter = require('./aiConfig');
const authRouter = require('./auth');
const mediaRouter = require('./media');
const adminMasterRouter = require('./adminMaster');
const nodeRouter = require('./nodeMaster');
const clusterRouter = require('./cluster');
const campaignDispatchRouter = require('./campaignDispatch');
const productsRouter = require('./products');
const commerceRouter = require('./commerceRoutes');
const orchestratorRouter = require('./orchestratorRoutes');
const storesRouter = require('./stores');
const webBridgeRouter = require('./webBridgeRoutes');
const quoteRouter = require('./quoteRoutes');
const companyManagementRouter = require('./companyManagement');
const agentFactoryRouter = require('./agentFactoryRoutes');

// ── NEW: Frontend-compatibility routers ──────────────────────────────────────
const logsRouter = require('./logs');
const whatsappRouter = require('./whatsapp');
const adminUsersRouter = require('./adminUsers');
const testsRouter = require('./tests');

function registerRoutes(app, options = {}) {
  const requireJwtAuth = options.requireJwtAuth;
  const writeHeavyRateLimiter = options.writeHeavyRateLimiter;
  const authRateLimiter = options.authRateLimiter;
  const enableAdminMasterRoutes = options.enableAdminMasterRoutes !== false;
  const enableNodeRegistrationServer = options.enableNodeRegistrationServer !== false;

  // Brute-force protection: applied before the auth router so /auth/login
  // and /api/auth/login are rate-limited even when called unauthenticated.
  if (authRateLimiter) {
    app.use('/auth', authRateLimiter);
    app.use('/api/auth', authRateLimiter);
  }
  app.use('/', authRouter);
  app.use('/api', authRouter);

  // Web Bridge QR Code & Status accessible for device pairing
  const orchestratorController = require('../controllers/orchestratorController');
  const webBridgeController = require('../controllers/webBridgeController');
  const productsController = require('../controllers/productsController');
  app.get('/api/orchestrator/bridge/view/:sessionId?', (req, res) => orchestratorController.renderBridgeView(req, res));
  app.get('/orchestrator/bridge/view/:sessionId?', (req, res) => orchestratorController.renderBridgeView(req, res));
  app.get('/api/orchestrator/bridge/qr/:sessionId?', (req, res) => orchestratorController.getBridgeQR(req, res));
  app.get('/api/orchestrator/bridge/status/:sessionId?', (req, res) => orchestratorController.getBridgeStatus(req, res));
  app.get('/api/webbridge/qr', (req, res) => webBridgeController.getQR(req, res));
  app.get('/webbridge/qr', (req, res) => webBridgeController.getQR(req, res));
  app.get('/api/webbridge/status', (req, res) => webBridgeController.getStatus(req, res));
  app.get('/webbridge/status', (req, res) => webBridgeController.getStatus(req, res));
  app.post('/api/webbridge/sync-catalog', (req, res) => webBridgeController.syncCatalog(req, res));
  app.post('/webbridge/sync-catalog', (req, res) => webBridgeController.syncCatalog(req, res));
  app.post('/api/webbridge/sync', (req, res) => webBridgeController.syncCatalog(req, res));
  app.post('/webbridge/sync', (req, res) => webBridgeController.syncCatalog(req, res));
  app.post('/api/webbridge/test-connection', (req, res) => webBridgeController.testConnection(req, res));
  app.post('/webbridge/test-connection', (req, res) => webBridgeController.testConnection(req, res));
  app.post('/api/webbridge/disconnect', (req, res) => webBridgeController.disconnect(req, res));
  app.post('/webbridge/disconnect', (req, res) => webBridgeController.disconnect(req, res));

  // Catálogo comercial público e sincronização automática
  app.get('/api/products', (req, res) => productsController.getProducts(req, res));
  app.get('/products', (req, res) => productsController.getProducts(req, res));
  app.get('/api/catalog/products', (req, res) => productsController.getProducts(req, res));
  app.get('/catalog/products', (req, res) => productsController.getProducts(req, res));
  app.get('/api/catalog/products/:id', (req, res) => productsController.getProductById(req, res));
  app.get('/catalog/products/:id', (req, res) => productsController.getProductById(req, res));
  app.post('/api/catalog/sync', (req, res) => productsController.syncWhatsAppCatalog(req, res));
  app.post('/catalog/sync', (req, res) => productsController.syncWhatsAppCatalog(req, res));
  app.post('/api/products/sync', (req, res) => productsController.syncWhatsAppCatalog(req, res));

  app.use(requireJwtAuth);
  app.use(require('../middleware/companyStatus').companyStatus);
  app.use(require('../middleware/adminCompanyContext').adminCompanyContext);
  app.use(require('../middleware/companyEntitlements').companyEntitlements);
  app.use('/api', companyManagementRouter);
  app.use('/api/api', companyManagementRouter);
  app.use('/', companyManagementRouter);
  app.use('/', require('./agentPromptTemplates'));
  app.use('/api', require('./agentPromptTemplates'));
  app.use('/api/ai/history', require('../../ai/evolutionary/historyRoutes').createHistoryRouter());

  // System routes (protected by requireJwtAuth)
  app.use('/system', systemRouter);
  app.use('/api/system', systemRouter);
  if (enableAdminMasterRoutes) {
    app.use('/api/admin', adminMasterRouter);
    app.use('/api', adminMasterRouter);
  }
  app.use('/metrics', metricsRouter);

  if (writeHeavyRateLimiter) {
    app.use('/send-message', writeHeavyRateLimiter);
    app.use('/api/send-message', writeHeavyRateLimiter);
    app.use('/send-media', writeHeavyRateLimiter);
    app.use('/api/send-media', writeHeavyRateLimiter);
    app.use('/api/integrations', writeHeavyRateLimiter);
  }

  app.use('/', messagesRouter);
  app.use('/api', messagesRouter);
  app.use('/', conversationsRouter);
  app.use('/api', conversationsRouter);
  app.use('/', sessionsRouter);
  app.use('/api', sessionsRouter);

  app.use('/', leadsRouter);
  app.use('/stores', storesRouter);
  app.use('/api/stores', storesRouter);
  app.use('/', contactsRouter);
  app.use('/api', contactsRouter);         // ← contacts under /api prefix
  app.use('/', analyticsRouter);
  app.use('/api', analyticsRouter);        // ← analytics under /api prefix
  // Campaign dispatch engine (registered before automationRouter so /campaigns/maturation and /campaigns/active are not shadowed by /campaigns/:id)
  app.use('/api', campaignDispatchRouter);
  app.use('/', automationRouter);
  app.use('/', quickRepliesRouter);
  app.use('/', integrationsRouter);
  app.use('/', aiRouter);
  app.use('/api', aiRouter);
  app.use('/', aiIntelligenceRouter);
  app.use('/api', aiIntelligenceRouter);
  app.use('/', aiConfigRouter);
  app.use('/api', aiConfigRouter);
  app.use('/', mediaRouter);
  app.use('/api', mediaRouter);
  if (enableNodeRegistrationServer) {
    app.use('/api', nodeRouter);
    app.use('/api/cluster', clusterRouter);
  }

  // ── NEW: Frontend-compatibility endpoints ────────────────────────────────

  // /api/logs — system log read/export/clear
  app.use('/api', logsRouter);

  // /api/whatsapp/sessions — aliases for sessionsController
  app.use('/api/whatsapp', whatsappRouter);

  // /api/admin/users — user CRUD with standardized envelope
  app.use('/api/admin', adminUsersRouter);

  // /api/tests — in-system test engine endpoints
  app.use('/api', testsRouter);

  // /api/products — gestão real de produtos e estoque
  app.use('/api', productsRouter);
  app.use('/', productsRouter);

  // /api/commerce — WhatsApp Native Commerce (Catálogo Oficial, Produtos Nativos, Carrinho & Pedidos)
  app.use('/api/commerce', commerceRouter);
  app.use('/commerce', commerceRouter);

  // /api/orchestrator — Unified WhatsApp Orchestrator
  app.use('/api/orchestrator', orchestratorRouter);
  app.use('/orchestrator', orchestratorRouter);

  // /api/operations — operações e filas em tempo real
  const operationsRouter = require('./operations');
  app.use('/api', operationsRouter);

  // /zai & /api/zai — ZAI Communication Engine API
  const zaiRouter = require('./zaiRoutes');
  app.use('/zai', zaiRouter);
  app.use('/api/zai', zaiRouter);

  // /api/webbridge — WebBridge Commerce & Companion Browser Session
  app.use('/api/webbridge', webBridgeRouter);
  app.use('/webbridge', webBridgeRouter);

  // /api/quotes — Commercial Quotes & Budgets Engine
  app.use('/api/quotes', quoteRouter);
  app.use('/quotes', quoteRouter);

  // /api/agent-factory — Universal Agent Factory & Capability Matrix
  app.use('/api/agent-factory', agentFactoryRouter);
  app.use('/agent-factory', agentFactoryRouter);
}

module.exports = {
  registerRoutes,
};

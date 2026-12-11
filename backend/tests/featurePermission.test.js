const test = require('node:test');
const assert = require('node:assert/strict');
const { requireFeaturePermission } = require('../src/api/middleware/jwtAuth');

function runMiddleware(middleware, auth = {}) {
  const req = { auth };
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let continued = false;
  middleware(req, response, () => { continued = true; });
  return { response, continued };
}

test('module permission denies an explicitly disabled feature', () => {
  const { response, continued } = runMiddleware(requireFeaturePermission('campaigns'), {
    role: 'user', permissions: { restricted: true, campaigns: false },
  });
  assert.equal(response.statusCode, 403);
  assert.equal(continued, false);
});

test('restricted users need an explicit grant and master admins bypass module flags', () => {
  const middleware = requireFeaturePermission('ai');
  assert.equal(runMiddleware(middleware, { role: 'operator', permissions: { restricted: true } }).response.statusCode, 403);
  assert.equal(runMiddleware(middleware, { role: 'operator', permissions: { restricted: true, ai: true } }).continued, true);
  assert.equal(runMiddleware(middleware, { role: 'master_admin', permissions: { ai: false } }).continued, true);
});

test('legacy tokens without module permissions retain compatibility', () => {
  assert.equal(runMiddleware(requireFeaturePermission('inbox'), { role: 'user' }).continued, true);
});

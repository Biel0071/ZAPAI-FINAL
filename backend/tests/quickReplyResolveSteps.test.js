const test = require('node:test');
const assert = require('node:assert/strict');

const {
  isExecutableStep,
  resolveExecutableSteps,
} = require('../services/quickReplyService');

test('resolveExecutableSteps prefers valid materialized items when steps hold legacy references', () => {
  const flow = {
    id: 'script-cimento',
    title: 'SCRIPT CIMENTO',
    steps: [
      { id: 'ref-bomdia', timer: 1 },
      { id: 'ref-cimento', timer: 10 },
    ],
    items: [
      { type: 'audio', value: '/uploads/quick_replies/script_cimento_step1_1.mp3', delay: 1000 },
      { type: 'text', value: 'Promocao de cimento!', delay: 10000 },
      { type: 'image', value: '/uploads/quick_replies/script_cimento_step2_1.png', delay: 10000 },
    ],
  };

  const resolved = resolveExecutableSteps(flow, [flow]);
  assert.equal(resolved.length, 3);
  assert.equal(resolved[0].type, 'audio');
  assert.equal(resolved[1].value, 'Promocao de cimento!');
  assert.equal(resolved[2].type, 'image');
});

test('resolveExecutableSteps expands reference steps from allFlows when items are empty and maps timer to delayMs on first entry', () => {
  const refBomDia = {
    id: 'ref-bomdia',
    title: 'BOMDIA',
    items: [{ type: 'audio', value: '/uploads/quick_replies/bomdia.mp3', delay: 5000, delaySeconds: 5 }],
    steps: [],
  };
  const refTexto = {
    id: 'ref-texto',
    title: 'CIMENTO',
    items: [
      { type: 'text', value: 'Linha 1', delay: 999 },
      { type: 'image', value: '/uploads/quick_replies/img.png', delay: 3000 },
    ],
    steps: [],
  };
  const flow = {
    id: 'script-cimento',
    title: 'SCRIPT CIMENTO',
    items: [],
    steps: [
      { id: 'ref-bomdia', timer: 1 },
      { id: 'ref-texto', timer: 15 },
      { id: 'script-cimento', timer: 99 }, // self-ref ignored
    ],
  };

  const resolved = resolveExecutableSteps(flow, [flow, refBomDia, refTexto]);
  assert.equal(resolved.length, 3);
  assert.equal(resolved[0].type, 'audio');
  assert.equal(resolved[0].delayMs, 1000);
  assert.equal(resolved[0].delay, undefined);
  assert.equal(resolved[0].delaySeconds, undefined);
  assert.equal(resolved[1].type, 'text');
  assert.equal(resolved[1].delayMs, 15000);
  assert.equal(resolved[1].delay, undefined);
  assert.equal(resolved[2].type, 'image');
  assert.equal(resolved[2].delay, 3000);
});

test('resolveExecutableSteps returns valid flow.steps and ignores invalid bodySteps', () => {
  const flow = {
    id: 'valid-flow',
    steps: [
      { type: 'text', value: 'Etapa 1 valida', delayMs: 0 },
      { type: 'image', value: '/uploads/a.png', delayMs: 2000 },
    ],
    items: [{ type: 'text', value: 'Fallback item' }],
  };

  const fromValidSteps = resolveExecutableSteps(flow, [flow], undefined);
  assert.deepEqual(fromValidSteps, flow.steps);

  const ignoredBodySteps = resolveExecutableSteps(flow, [flow], [{ id: 'broken-ref', timer: 5 }]);
  assert.deepEqual(ignoredBodySteps, flow.steps);

  const validBodySteps = [{ type: 'text', value: 'Customizada', delayMs: 500 }];
  assert.deepEqual(resolveExecutableSteps(flow, [flow], validBodySteps), validBodySteps);
});

test('isExecutableStep rejects legacy reference objects and empty values', () => {
  assert.equal(isExecutableStep({ id: 'abc', timer: 10 }), false);
  assert.equal(isExecutableStep({ type: 'text', value: '   ' }), false);
  assert.equal(isExecutableStep({ type: 'unknown', value: 'abc' }), false);
  assert.equal(isExecutableStep({ type: 'text', value: 'Oi' }), true);
  assert.equal(isExecutableStep({ type: 'image', mediaUrl: '/uploads/x.png' }), true);
});

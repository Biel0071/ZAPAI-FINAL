const { getNextFunnelStage, normalizeFunnelStage } = require('../../salesFunnel');

class FunnelStage {
  async execute(context) {
    const start = performance.now();
    try {
      const currentStage = normalizeFunnelStage(context.conversation?.funnel_stage || 'new_lead');
      context.previousFunnelStage = currentStage;
      context.funnelStage = getNextFunnelStage(
        currentStage,
        context.analysis,
        context.message,
        { direction: 'inbound' }
      );
    } catch (err) {
      console.error('[CRM:FunnelStage] Falha na extracao de funil', err);
    }
    context.metrics.record('funnel_time', performance.now() - start);
  }
}

module.exports = new FunnelStage();

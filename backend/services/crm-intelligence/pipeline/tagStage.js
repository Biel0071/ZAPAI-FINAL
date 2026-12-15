const { mergeCanonicalLeadTags } = require('../../salesFunnel');
const aiIntelligenceService = require('../../aiIntelligenceService');

class TagStage {
  async execute(context) {
    const start = performance.now();
    try {
      const memoryContext = 
        aiIntelligenceService.getOpenAIContextForContact(context.store, context.conversationId) ||
        aiIntelligenceService.getOpenAIContextForContact(context.store, context.contact?.phone);
        
      const memoryTags = Array.isArray(memoryContext?.tags) ? memoryContext.tags : [];
      const convTags = Array.isArray(context.conversation?.tags) ? context.conversation.tags : [];
      
      context.tags = mergeCanonicalLeadTags([...convTags, ...memoryTags], {
        funnelStage: context.funnelStage || context.conversation?.funnel_stage || 'new_lead',
        temperature: context.analysis?.lead_temperature || context.conversation?.lead_temperature || null,
      });
      
      context.summary = memoryContext?.summary || context.conversation?.summary;
      
    } catch (err) {
      console.error('[CRM:TagStage] Falha na construcao de tags', err);
    }
    context.metrics.record('tag_time', performance.now() - start);
  }
}

module.exports = new TagStage();

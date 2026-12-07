const cron = require('node-cron');
const { query } = require('../src/infrastructure/config/database');
const agentEvolutionService = require('./agentEvolutionService');
const aiAgentService = require('../src/ai/agents/services/aiAgentService');
const intelligencePipelineWorkers = require('../src/infrastructure/workers/intelligencePipelineWorkers');

function getEvolutionCompanyIds(rows) {
  return [...new Set((Array.isArray(rows) ? rows : [])
    .map((row) => String(row?.company_id || '').trim())
    .filter(Boolean))];
}

/**
 * Executa uma rodada completa de aprendizado e mineração evolutiva em background
 */
async function runEvolutionRound() {
  try {
    console.log('[AI EVOLUTION] Iniciando ciclo de aprendizado contínuo e mineração da Camada 5...');

    // Pega todos os tenants / empresas ativas das conversas
    const companiesRes = await query(`
      SELECT DISTINCT company_id 
      FROM conversations 
      WHERE company_id IS NOT NULL
    `);

    const companies = getEvolutionCompanyIds(companiesRes.rows);
    if (companies.length === 0) {
      console.log('[AI EVOLUTION] Varredura ignorada: nenhuma empresa possui conversas elegíveis.');
      return { ok: true, skipped: 'no_companies', companies: 0, totalMined: 0, totalGaps: 0 };
    }

    let totalGaps = 0;
    let totalMined = 0;

    for (const companyId of companies) {
      // 1. Ciclo durável da Central de Inteligência (aprendizado incremental, consolidação em 7 camadas, mineração, avaliação e canário/rollback)
      try {
        const cycleRes = await intelligencePipelineWorkers.runTenantIntelligenceCycle({ companyId });
        const mined = Number(cycleRes?.steps?.discovery?.processedCount || 0);
        if (cycleRes.ok && mined > 0) {
          totalMined += mined;
          console.log(`[AI EVOLUTION] +${mined} padrões/correções minerados para tenant ${companyId}`);
        }
      } catch (mineErr) {
        console.warn(`[AI EVOLUTION] Falha na mineração para ${companyId}:`, mineErr.message);
      }

      // 2. Lista os agentes ativos para varredura de gaps e dúvidas sem resposta
      let agents = [];
      try {
        agents = await aiAgentService.listAgents(companyId);
      } catch (agentListErr) {
        agents = [];
      }

      const activeAgents = (agents || []).filter(a => a && a.active !== false);

      const agentMemoryGraphService = require('./agentMemoryGraphService');

      for (const agent of activeAgents) {
        try {
          // Mantém o grafo de memória do atendente aquecido e atualizado
          await agentMemoryGraphService.bootstrapAgentMemoryGraph({
            agentKey: agent.key,
            agentName: agent.name || agent.key,
            companyId,
          }).catch(() => {});

          const count = await agentEvolutionService.detectUnansweredQuestions(agent.key, companyId);
          if (count > 0) {
            totalGaps += count;
            console.log(`[AI EVOLUTION] +${count} gaps encontrados para o agente ${agent.key} (Tenant: ${companyId})`);
          }
        } catch (agentErr) {
          console.warn(`[AI EVOLUTION] Erro na varredura do agente ${agent.key}:`, agentErr.message);
        }
      }
    }

    console.log(`[AI EVOLUTION] Ciclo concluído. Padrões minerados: ${totalMined} | Dúvidas sem resposta: ${totalGaps}`);
    return { ok: true, companies: companies.length, totalMined, totalGaps };
  } catch (error) {
    console.error('[AI EVOLUTION] Falha geral no ciclo de evolução:', error.message);
    return { ok: false, reason: 'evolution_round_failed' };
  }
}

/**
 * Inicia o worker de evolução contínua da IA (roda a cada 15 minutos e logo após o startup)
 */
function startEvolutionScan() {
  console.log('[AI EVOLUTION] Agente de Aprendizado Contínuo inicializado (Varredura ativa a cada 15 minutos)');

  // Disparo inicial 15 segundos após startup para aquecer o cérebro
  setTimeout(() => {
    runEvolutionRound().catch(e => console.error('[AI EVOLUTION] Erro no aquecimento inicial:', e.message));
  }, 15000);

  // Roda a cada 15 minutos
  return cron.schedule(
    '*/15 * * * *',
    async () => {
      await runEvolutionRound();
    },
    {
      scheduled: true,
      timezone: 'America/Sao_Paulo',
    }
  );
}

module.exports = {
  getEvolutionCompanyIds,
  startEvolutionScan,
  runEvolutionRound,
};

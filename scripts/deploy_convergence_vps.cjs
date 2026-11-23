const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

console.log('=== INICIANDO DEPLOY DE CONVERGÊNCIA PARA A VPS (209.50.241.22) ===');

try {
  console.log('1. Enviando migração 060 e runner...');
  execSync('scp -o StrictHostKeyChecking=no -o ConnectTimeout=30 backend/migrations/060_products_store_scoping_and_catalogs.js root@209.50.241.22:/opt/zapai/backend/migrations/060_products_store_scoping_and_catalogs.js', { stdio: 'inherit' });
  execSync('scp -o StrictHostKeyChecking=no -o ConnectTimeout=30 backend/run_vps_migration_060.js root@209.50.241.22:/opt/zapai/backend/run_vps_migration_060.js', { stdio: 'inherit' });

  console.log('2. Executando migração 060 na VPS PostgreSQL...');
  execSync('ssh -o StrictHostKeyChecking=no -o ConnectTimeout=30 root@209.50.241.22 "cd /opt/zapai/backend && node run_vps_migration_060.js"', { stdio: 'inherit' });

  console.log('3. Atualizando serviços de inteligência e catálogo na VPS...');
  execSync('scp -o StrictHostKeyChecking=no -o ConnectTimeout=30 backend/services/ai.service.js root@209.50.241.22:/opt/zapai/backend/services/ai.service.js', { stdio: 'inherit' });
  execSync('scp -o StrictHostKeyChecking=no -o ConnectTimeout=30 backend/services/aiLocalBrainService.js root@209.50.241.22:/opt/zapai/backend/services/aiLocalBrainService.js', { stdio: 'inherit' });
  execSync('scp -o StrictHostKeyChecking=no -o ConnectTimeout=30 backend/services/productBrain.js root@209.50.241.22:/opt/zapai/backend/services/productBrain.js', { stdio: 'inherit' });
  execSync('scp -o StrictHostKeyChecking=no -o ConnectTimeout=30 backend/services/quoteEngine.js root@209.50.241.22:/opt/zapai/backend/services/quoteEngine.js', { stdio: 'inherit' });
  execSync('scp -o StrictHostKeyChecking=no -o ConnectTimeout=30 backend/services/aiModelRouter.js root@209.50.241.22:/opt/zapai/backend/services/aiModelRouter.js', { stdio: 'inherit' });
  execSync('scp -o StrictHostKeyChecking=no -o ConnectTimeout=30 backend/src/ai/agents/services/aiAgentService.js root@209.50.241.22:/opt/zapai/backend/src/ai/agents/services/aiAgentService.js', { stdio: 'inherit' });
  execSync('scp -o StrictHostKeyChecking=no -o ConnectTimeout=30 backend/src/api/routes/stores.js root@209.50.241.22:/opt/zapai/backend/src/api/routes/stores.js', { stdio: 'inherit' });
  execSync('scp -o StrictHostKeyChecking=no -o ConnectTimeout=30 backend/src/data/repositories/productRepository.js root@209.50.241.22:/opt/zapai/backend/src/data/repositories/productRepository.js', { stdio: 'inherit' });

  console.log('4. Empacotando e enviando frontend compilado para /www/zapai/...');
  execSync('tar -czf frontend_convergence.tar.gz -C frontend-official/dist .', { stdio: 'inherit' });
  execSync('scp -o StrictHostKeyChecking=no -o ConnectTimeout=30 frontend_convergence.tar.gz root@209.50.241.22:/tmp/frontend_convergence.tar.gz', { stdio: 'inherit' });
  execSync('ssh -o StrictHostKeyChecking=no -o ConnectTimeout=30 root@209.50.241.22 "tar -xzf /tmp/frontend_convergence.tar.gz -C /www/zapai/ && rm -f /tmp/frontend_convergence.tar.gz"', { stdio: 'inherit' });
  if (fs.existsSync('frontend_convergence.tar.gz')) {
    fs.unlinkSync('frontend_convergence.tar.gz');
  }

  console.log('5. Reiniciando zapflow-api PM2 na VPS...');
  execSync('ssh -o StrictHostKeyChecking=no -o ConnectTimeout=30 root@209.50.241.22 "pm2 restart zapflow-api"', { stdio: 'inherit' });

  console.log('6. Verificando status PM2 na VPS...');
  execSync('ssh -o StrictHostKeyChecking=no -o ConnectTimeout=30 root@209.50.241.22 "pm2 status zapflow-api"', { stdio: 'inherit' });

  console.log('=== DEPLOY DE CONVERGÊNCIA CONCLUÍDO COM SUCESSO! ===');
} catch (err) {
  console.error('Falha no deploy VPS:', err.message);
  process.exit(1);
}

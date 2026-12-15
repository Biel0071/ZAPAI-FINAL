# ZAI — Conversation Intelligence Certification Report

**Projeto:** ZAI CRM Enterprise (Plataforma Multi-Loja de Atendimento Inteligente via WhatsApp)  
**Motor Oficial de IA:** API Platform (`AUTO` / `FAST` / `QUALITY` / `LOCAL` / `SPECIFIC`) — sem chamadas paralelas nem bypasses locais  
**Data da Certificação:** 2026-12-15  

---

## 1. Diagnóstico Inicial & Resposta Direta (WhatsApp Real vs Chat ao Vivo)

> **Pergunta:** *"O erro acontece também quando você conversa com o atendente pelo WhatsApp real ou, até agora, só conseguiu reproduzi-lo no Chat ao Vivo (Camila)?"*

**Resposta Técnica Baseada em Auditoria:**  
Os defeitos estruturais ocorriam em **AMBOS os canais** — no **WhatsApp real** (`processAI`) e no **Chat ao Vivo / Camila** (`testAIConnection`) — porque os dois caminhos compartilham exatamente os mesmos quatro módulos de decisão:

1. **Perda de contexto e reinício de carrinho (`backend/services/catalogPricingEngine.js`):** o catálogo não persistia um estado operacional estruturado entre turnos; expressões parciais (`"Quero mil tijolos"`, `"1000"`, `"Pode ser do 12, quero 1000 mais os cimentos"`) dependiam apenas de varredura textual no histórico e podiam perder itens anteriores ou multiplicar milheiro como unidade simples sem descrição explícita.
2. **Falsa escalação humana em mensagens curtas e dúvidas de entrega (`backend/services/leadAnalyzer.js` e `backend/services/aiAntiRepetitionService.js`):**
   - `isNonsenseOrOutOfContext` rejeitava tokens curtos (`<= 2` chars, ex.: `"G"`).
   - `NON_PRODUCT_TOPICS` não cobria pronomes demonstrativos e termos de dúvida de entrega (`"esse"`, `"como"`, `"funciona"`), gerando falsos `unknown_catalog_item` para frases como `"quero esse"` e `"entrega, como funciona"`.
   - `evaluateCandidateReply` acionava circuit breaker humano (`needsHuman = true`) por loops cosméticos de fraseologia em vez de higienizar/recuperar a resposta quando não havia pedido explícito por humano.
3. **Vazamento e fallback cruzado entre lojas (`backend/services/ai.service.js`):** tanto `testAIConnection` quanto `processAI` possuíam fallback `SELECT * FROM ai_stores WHERE company_id=$1 ORDER BY created_at ASC LIMIT 1` (mesmo quando havia múltiplas lojas sem vínculo explícito) e `responseCache` em `processAI` não isolava a chave pelo `storeId`.
4. **Restrição adicional exclusiva do WhatsApp real (corrigida anteriormente em `ba2b850e`):** o runtime do Baileys ainda sofria com `[AI SERVICE] No store or aiConfig available` ao receber mensagens antes de injetar `store.aiConfig`, além de auto-pausa ao reconectar e duplicação pré-envio por JID `@lid`.

---

## 2. Correções Implementadas (ZAI Master Fix)

### 2.1 Memória Operacional Persistente em PostgreSQL (`backend/services/conversationMemoryEngine.js`)
- Persistência completa por conversa/loja/sandbox em `ai_conversation_memory` (`ON CONFLICT (company_id, session_id, contact_id) DO UPDATE`), armazenando em `metrics.operationalState`:
  - `customer`, `storeId`, `storeName`, `agentKey`, `agentName`
  - `cartItems` (itens confirmados, quantidades, `unitPriceCents`, `lineTotalCents`, `multiplierBase`)
  - `totals` (`productsSubtotalCents`, `discountCents`, `freightCents`, `orderTotalCents`)
  - `delivery` (`mode`, `city`, `neighborhood`, `cep`, `address`)
  - `payment` (`method`, `installments`)
  - `pendingQuestions`, `lastTargetItemName`, `rollingSummary`, `lastIntent`, `decisions`, `updatedAt`
- Sobrevive a reinicializações do servidor (verificado limpando `operationalStateCache` e `responseCache` entre turnos).
- Funções adicionadas: `loadOperationalConversationState`, `saveOperationalConversationState`, `resetOperationalConversationState`, `listResumableConversationsForSandbox` e `clearOperationalStateCache`.

### 2.2 Isolamento Multi-Loja Estrito (`backend/services/ai.service.js` & `backend/services/catalogPricingEngine.js`)
- Criado helper compartilhado `resolveIsolatedStoreContext({ companyId, explicitStoreId, sessionId, agent, agentKey })` usado tanto em `testAIConnection` (Chat ao Vivo) quanto em `processAI` (WhatsApp real).
- Quando a empresa possui `> 1` loja cadastrada e não há vínculo explícito para o turno, o sistema **não** realiza auto-bind arbitrário para a primeira loja (`ORDER BY created_at ASC LIMIT 1` removido).
- `catalogPricingEngine.mergeCatalogSources` aplica `strictStoreIsolation`, descartando produtos/textos de outras lojas/agentes quando `store.id` diverge.
- `responseCache` em `processAI` agora inclui `resolvedStore?.id` na chave MD5.

### 2.3 Interpretador NLU Incremental & Motor Comercial em Centavos (`backend/services/catalogPricingEngine.js`)
- Todos os valores monetários internos e totais utilizam **centavos inteiros** (`toCents`, `fromCents`, `formatCentsBrl`, `computeLineTotalCents`).
- Suporte a operações incrementais (`addition`, `replacement`, `removal`, `confirmation`, `correction`, `selection`, `question`):
  - Preserva itens anteriores ao adicionar novos ou resolver variantes (`"Pode ser do 12, quero 1000 mais os cimentos"`).
  - Resolve expressões numéricas isoladas e por extenso (`"1000"`, `"mil"`, `"meio milheiro"`, `"pacote com N"`, `"centena"`) usando `priorState.pendingQuestions` ou `lastTargetItemName`.
  - Mantém o SKU já selecionado no carrinho quando o cliente repete a família genérica (`"Quero mil tijolos"` mantém `TIJOLO 12 FUROS` e preserva `CIMENTO`).
  - Se houver item com preço ausente (`price <= 0`), sinaliza `requiresPriceValidation = true` e `quoteDefinitive = false`, orientando a validação em vez de inventar valor.

### 2.4 Política de Escalação Humana (`backend/services/leadAnalyzer.js` & `backend/services/aiAntiRepetitionService.js`)
- Mensagens curtas (`"1000"`, `"sim"`, `"pode ser"`, `"quero esse"`, `"quanto fica?"`, `"G"`) e perguntas informacionais (`"entrega, como funciona"`) não disparam escalação humana nem fila de aprendizado falsa.
- `allowLoopRecovery: true` em runtime permite higienizar repetições mantendo o diálogo ativo; escalação humana (`needsHuman: true` / `circuitBreakerTriggered: true`) ocorre somente mediante pedido explícito por humano, item inexistente no catálogo, conflito/ausência crítica ou indisponibilidade do motor.

### 2.5 API Platform & Chat ao Vivo com Modo de Inspeção do Raciocínio Operacional
- Backend (`backend/src/api/controllers/aiController.js` e `backend/src/api/routes/ai.js`):
  - Encaminhamento de `storeId` em `POST /api/ai/test`.
  - Novos endpoints de sandbox (sem envio aos clientes reais do WhatsApp):
    - `GET /api/ai/test/sessions` — lista simulações salvas e conversas da loja disponíveis para retomada.
    - `POST /api/ai/test/sessions/reset` — reinicia simulação e limpa o estado operacional isolado no PostgreSQL.
    - `POST /api/ai/test/sessions/load` — recarrega uma simulação ou clona uma conversa existente para o sandbox isolado.
- Frontend (`frontend-official/src/core/services/apiService.ts` e `frontend-official/src/pages/Attendants/AttendantsPage.tsx`):
  - Botões **"Reiniciar simulação"** (`data-testid="sandbox-reset-conversation"`) e **"Continuar conversa existente"** (`data-testid="sandbox-continue-conversation"`).
  - Barra de estado operacional ativo (`data-testid="sandbox-operational-state-bar"`).
  - Painel clicável por mensagem **Modo de Inspeção do Raciocínio Operacional** (`data-testid="sandbox-reasoning-inspector"`) exibindo os 6 blocos exigidos:
    1. O que o cliente escreveu.
    2. O que a Camila entendeu (operação, intenção, produtos e quantidades).
    3. Contexto anterior recuperado (loja, carrinho anterior, resumo operacional).
    4. Informação adicionada ou alterada (itens adicionados/alterados/mantidos/removidos e estado atualizado).
    5. Ferramenta chamada e telemetria real da API Platform (modelo, tokens, latência).
    6. Validação que autorizou ou impediu a resposta (regras aplicadas e motivo de escalação, se houver).

---

## 3. Evidências de Testes Automatizados & Build

| Verificação | Ambiente | Comando Executado | Resultado Observado |
|---|---|---|---|
| **Certificação + Regressão Backend (7 suítes)** | Local + PostgreSQL | `node --test backend/tests/zaiMultiStoreIntelligenceCertification.test.js backend/tests/catalogPricingEngine.test.js backend/tests/multiTurnContextRetention.test.js backend/tests/aiRepetitionCircuitBreaker.test.js backend/tests/apiPlatformOnlyEngine.test.js backend/tests/learningQueueAndCircuitBreaker.test.js backend/tests/burstAndStorePersonality.test.js` | **57/57 aprovados (0 falhas)** |
| **Typecheck Frontend** | Local (`frontend-official`) | `npx tsc --noEmit` | **0 erros (exit code 0)** |
| **Vitest Frontend (2 suítes)** | Local (`frontend-official`) | `npx vitest run src/test/zaiLiveChatReasoningInspector.test.tsx src/test/attendantsCleanAndEvolution.test.tsx` | **18/18 aprovados (0 falhas)** |
| **Build de Produção Frontend** | Local (`frontend-official`) | `npm run build` | **Built in 1m 12s (exit code 0)** |
| **Certificação Backend PostgreSQL na VPS** | VPS (`root@209.50.241.22`) | `cd /opt/zapai/backend && node --test tests/zaiMultiStoreIntelligenceCertification.test.js` | **2/2 subtestes aprovados (0 falhas)** — isolamento Loja Alfa (R$ 21,90) vs Loja Beta (R$ 34,50), persistência pós-restart, concorrência simultânea e política de escalação |
| **Health Check Pós-Deploy VPS** | VPS (`127.0.0.1:4025`) | `curl -sS http://127.0.0.1:4025/api/health` | **HTTP 200** (`whatsapp.status: connected`, `name: main`, `aiEngine: healthy`) |

---

## 4. Teste E2E Real (Sem Mocks) Contra API Platform na VPS (`POST /api/ai/test`)

Executado em 2026-12-15 diretamente na VPS contra `http://127.0.0.1:4025/api/ai/test` com a loja real **`Depósito Vista Alegre` (`store_vista_alegre`)**, catálogo PostgreSQL de produção e provedor oficial **API Platform (`nvidia/nemotron-3.5-super-vl-120b-a12b`)**:

| Turno | Mensagem do Cliente | Resumo da Resposta Real | Carrinho Persistido | Subtotal (Centavos) | `needsHuman` | Modelo / Tokens / Latência | Validação Operacional |
|---|---|---|---|---:|---|---|---|
| **1** | `"Quero 100 cimentos e 10 tijolos"` | Cotou `100 Cimento Liz CP4` (`R$ 2.190,00`) e listou opções `12/9/8 furos` para os tijolos | `100x CIMENTO LIZ - CP4` | `219000` (`R$ 2.190,00`) | `false` | `nvidia/nemotron-3.5-super-vl-120b-a12b` · `1877` tokens · `5985ms` | `Resposta Validada e Autorizada` |
| **2** | `"Pode ser do 12, quero 1000 mais os cimentos"` | Confirmou `1000 Tijolo 12 furos (R$ 900,00) + 100 Cimento Liz CP4 (R$ 2.190,00)`, Subtotal `R$ 3.090,00`, Frete `R$ 238,47`, Total `R$ 3.328,47` | `100x CIMENTO LIZ - CP4`, `1000x TIJOLO 12 FUROS` | `309000` (`R$ 3.090,00`) | `false` | `nvidia/nemotron-3.5-super-vl-120b-a12b` · `1773` tokens · `5725ms` | `Resposta Validada e Autorizada` |
| **3** | `"Quero mil tijolos"` | Manteve `TIJOLO 12 FUROS` (`R$ 900,00`) e preservou `100x CIMENTO` no carrinho operacional sem reiniciar estado | `100x CIMENTO LIZ - CP4`, `1000x TIJOLO 12 FUROS` | `309000` (`R$ 3.090,00`) | `false` | `nvidia/nemotron-3.5-super-vl-120b-a12b` · `2089` tokens · `8857ms` | `Resposta Validada e Autorizada` |
| **4** | `"1000"` | Interpretou confirmação curta sem escalar e preservando os dois itens no carrinho | `100x CIMENTO LIZ - CP4`, `1000x TIJOLO 12 FUROS` | `309000` (`R$ 3.090,00`) | `false` | `nvidia/nemotron-3.5-super-vl-120b-a12b` · `2314` tokens · `7664ms` | `Resposta Validada e Autorizada` |
| **5** | `"entrega, como funciona"` | Explicou política de entrega/frete/nota fiscal e manteve o carrinho intacto sem falsa escalação | `100x CIMENTO LIZ - CP4`, `1000x TIJOLO 12 FUROS` | `309000` (`R$ 3.090,00`) | `false` | `nvidia/nemotron-3.5-super-vl-120b-a12b` · `2274` tokens · `8177ms` | `Resposta Validada e Autorizada` |

Ao final do E2E, a chave temporária do sandbox foi limpa via `POST /api/ai/test/sessions/reset` (`resetOk: true`).

---

## 5. Arquivos Principais Alterados / Criados

- `backend/services/catalogPricingEngine.js`
- `backend/services/conversationMemoryEngine.js`
- `backend/services/leadAnalyzer.js`
- `backend/services/aiAntiRepetitionService.js`
- `backend/services/aiModelRouter.js`
- `backend/services/ai.service.js`
- `backend/src/api/controllers/aiController.js`
- `backend/src/api/routes/ai.js`
- `frontend-official/src/core/services/apiService.ts`
- `frontend-official/src/pages/Attendants/AttendantsPage.tsx`
- `backend/tests/zaiMultiStoreIntelligenceCertification.test.js`
- `backend/tests/aiRepetitionCircuitBreaker.test.js`
- `frontend-official/src/test/zaiLiveChatReasoningInspector.test.tsx`

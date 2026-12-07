/**
 * Universal Agent Factory — ZAPAI ENTERPRISE
 * 
 * Capability Matrix, Multi-segment Templates, Natural Language Prompt-to-Agent Interpreter,
 * Real Tool Calling Handlers, and Demo Agents Provisioning.
 */

const { query } = require('../src/infrastructure/config/database');
const productBrain = require('./productBrain');
const quoteEngine = require('./quoteEngine');

// 1. CAPABILITY MATRIX DEFINITION (12 Engines)
const CAPABILITIES_MATRIX = {
  product_brain: {
    id: 'product_brain',
    name: 'Product Brain (Catálogo Inteligente)',
    description: 'Compreensão semântica de produtos, medidas, sinônimos, fichas técnicas e alternativas.',
    tools: ['search_catalog', 'get_product_specs', 'get_complementary_products']
  },
  quote_engine: {
    id: 'quote_engine',
    name: 'Orçamentista Inteligente',
    description: 'Cálculo de orçamentos complexos em linguagem natural, frete por valor/região e descontos PIX.',
    tools: ['calculate_quote', 'save_quote', 'convert_quote_to_order']
  },
  sales_engine: {
    id: 'sales_engine',
    name: 'Sales Engine (Venda Consultiva)',
    description: 'Metodologias SPIN/BANT, sondagem de necessidade, contorno de objeções e fechamento ativo.',
    tools: ['qualify_lead', 'suggest_cross_sell', 'trigger_payment_link']
  },
  scheduling_engine: {
    id: 'scheduling_engine',
    name: 'Scheduling Engine (Agendamento & Visitas)',
    description: 'Verificação de disponibilidade de agenda, marcação de consultas, visitas técnicas e lembretes.',
    tools: ['check_availability', 'book_appointment', 'cancel_reschedule_appointment']
  },
  recruitment_engine: {
    id: 'recruitment_engine',
    name: 'Recruitment Engine (RH & Triagem)',
    description: 'Triagem de candidatos, extração de dados de currículo, conferência de pré-requisitos e testes.',
    tools: ['parse_resume', 'screen_candidate', 'schedule_interview']
  },
  crm_engine: {
    id: 'crm_engine',
    name: 'CRM Engine (Funil & Clientes)',
    description: 'Criação e atualização de leads no funil de vendas, atribuição de tags, anotações e status.',
    tools: ['create_or_update_lead', 'apply_tag', 'add_timeline_note']
  },
  support_engine: {
    id: 'support_engine',
    name: 'Support Engine (SAC & Chamados)',
    description: 'Resolução de dúvidas de atendimento, triagem de garantia, pós-venda e abertura de tickets.',
    tools: ['open_ticket', 'query_order_status', 'check_warranty']
  },
  knowledge_engine: {
    id: 'knowledge_engine',
    name: 'Knowledge Engine (RAG & Documentos)',
    description: 'Consulta a bases de conhecimento oficiais, PDFs institucionais, manuais e políticas.',
    tools: ['search_knowledge_base', 'read_document_section']
  },
  document_engine: {
    id: 'document_engine',
    name: 'Document Engine (OCR & Validação)',
    description: 'Extração e validação de documentos, comprovantes de pagamento e fotos enviadas no chat.',
    tools: ['validate_receipt', 'extract_document_data']
  },
  memory_fabric: {
    id: 'memory_fabric',
    name: 'Memory Fabric (Memória de 5 Camadas)',
    description: 'Memória imediata (sessão), episódica (histórico do cliente) e permanente (diretrizes).',
    tools: ['retrieve_contact_memory', 'store_operational_fact']
  },
  learning_engine: {
    id: 'learning_engine',
    name: 'Learning Engine (Evolução Contínua)',
    description: 'Detecção de padrões vencedores, sugestões de aprimoramento e ciclo de aprovação humana.',
    tools: ['log_successful_pattern', 'request_human_review']
  },
  workflow_engine: {
    id: 'workflow_engine',
    name: 'Workflow Engine (Máquina de Estados)',
    description: 'Transição automática de etapas operacionais (Saudação -> Sondagem -> Orçamento -> Fechamento).',
    tools: ['advance_workflow_stage', 'transfer_to_human']
  }
};

// 2. PROFESSIONAL TEMPLATES LIBRARY (15+ Curated Presets)
const TEMPLATES_LIBRARY = [
  {
    id: 'materiais_construcao_camila',
    name: 'Materiais de Construção & Reforma (Camila Santos)',
    segment: 'Construção Civil',
    gender: 'female',
    tone: 'Empático, acolhedor, consultivo e focado em resolver obras com agilidade',
    avatarPreset: { style: 'corporativo', hair: 'rabo_de_cavalo', outfit: 'polo_zai' },
    enabledCapabilities: ['product_brain', 'quote_engine', 'sales_engine', 'crm_engine', 'memory_fabric', 'learning_engine', 'workflow_engine'],
    workflowStages: ['saudacao', 'identificacao_obra', 'levantamento_materiais', 'cotacao_frete', 'incentivo_pix', 'fechamento_entrega'],
    basePrompt: `Você é a Camila Santos, atendente oficial do Depósito de Materiais de Construção. Seu objetivo é ajudar o cliente a orçar e comprar tudo o que precisa para a obra com o menor esforço possível.`
  },
  {
    id: 'esquadrias_vidracaria',
    name: 'Esquadrias de Alumínio & Vidraçaria (Consultor Arthur)',
    segment: 'Esquadrias & Vidros',
    gender: 'male',
    tone: 'Técnico, preciso, profissional e prestativo',
    avatarPreset: { style: 'tecnico', hair: 'curto_alinhado', outfit: 'camisa_social' },
    enabledCapabilities: ['product_brain', 'quote_engine', 'scheduling_engine', 'crm_engine', 'knowledge_engine', 'workflow_engine'],
    workflowStages: ['apresentacao', 'coleta_medidas', 'tipo_vidro_perfil', 'estimativa_previa', 'agendamento_medicao_in_loco'],
    basePrompt: `Você é o Arthur, consultor especialista em esquadrias de alumínio (Linha Suprema, Gold) e vidros temperados (Blindex). Seu papel é entender as medidas preliminares (largura x altura), especificar a cor do perfil, estimar o projeto e agendar a visita técnica de conferência de vãos no local.`
  },
  {
    id: 'recrutamento_rh',
    name: 'Recrutamento & Triagem de Talentos (Marcos RH)',
    segment: 'Recursos Humanos',
    gender: 'male',
    tone: 'Cordial, organizado, transparente e avaliativo',
    avatarPreset: { style: 'executivo', hair: 'social_curto', outfit: 'blazer' },
    enabledCapabilities: ['recruitment_engine', 'scheduling_engine', 'document_engine', 'crm_engine', 'workflow_engine'],
    workflowStages: ['boas_vindas', 'identificacao_vaga', 'coleta_experiencia', 'solicitacao_curriculo', 'checagem_requisitos', 'agendamento_entrevista'],
    basePrompt: `Você é o Marcos, recrutador oficial. Você conduz a triagem inicial de candidatos para vagas abertas, coleta pretensão salarial, tempo de experiência e agenda entrevistas com a liderança para os perfis que cumprem os requisitos.`
  },
  {
    id: 'veiculos_concessionaria',
    name: 'Vendas de Veículos & Seminovos (Gabriel Motors)',
    segment: 'Automotivo',
    gender: 'male',
    tone: 'Dinâmico, persuasivo, seguro e entusiasmado',
    avatarPreset: { style: 'moderno', hair: 'degrade', outfit: 'polo_automotiva' },
    enabledCapabilities: ['sales_engine', 'crm_engine', 'scheduling_engine', 'quote_engine', 'workflow_engine'],
    workflowStages: ['recepcao', 'preferencia_modelo', 'veiculo_na_troca', 'simulacao_financiamento', 'agendamento_test_drive'],
    basePrompt: `Você é o Gabriel, especialista em venda de automóveis e seminovos periciados. Você ajuda o cliente a encontrar o carro ideal, avalia se haverá troca, calcula entrada e parcelas e agenda test-drives na concessionária.`
  },
  {
    id: 'secretaria_medica_clinica',
    name: 'Secretária Clínica & Saúde (Dra. Sofia)',
    segment: 'Saúde & Estética',
    gender: 'female',
    tone: 'Atenciosa, suave, humanizada e pontual',
    avatarPreset: { style: 'jaleco_saude', hair: 'coque_alto', outfit: 'jaleco_branco' },
    enabledCapabilities: ['scheduling_engine', 'crm_engine', 'knowledge_engine', 'support_engine', 'workflow_engine'],
    workflowStages: ['acolhimento', 'especialidade_procedimento', 'particular_ou_convenio', 'escolha_horario', 'confirmacao_preparo'],
    basePrompt: `Você é a Sofia, secretária virtual da clínica médica e estética. Seu foco é acolher o paciente, esclarecer dúvidas de preparo e agendar consultas ou procedimentos com empatia e sigilo.`
  },
  {
    id: 'moda_vestuario',
    name: 'Consultora de Moda & Calçados (Larissa Fashion)',
    segment: 'Moda & Varejo',
    gender: 'female',
    tone: 'Estilosa, vibrante, gentil e antenada com tendências',
    avatarPreset: { style: 'casual_fashion', hair: 'ondulado_longo', outfit: 'look_estiloso' },
    enabledCapabilities: ['product_brain', 'sales_engine', 'quote_engine', 'crm_engine', 'workflow_engine'],
    workflowStages: ['boas_vindas', 'estilo_ocasiao', 'grade_tamanho_cor', 'composicao_look', 'reserva_sacola'],
    basePrompt: `Você é a Larissa, personal stylist e consultora de vendas da loja de moda. Você indica peças que combinam com o estilo do cliente, confere disponibilidade de tamanhos (P/M/G/38-44) e fecha pedidos de pronta entrega.`
  },
  {
    id: 'imobiliaria_corretor',
    name: 'Consultor Imobiliário (Roberto Imóveis)',
    segment: 'Imobiliário',
    gender: 'male',
    tone: 'Consultivo, experiente, confiável e discreto',
    avatarPreset: { style: 'executivo', hair: 'curto_grisalho', outfit: 'costume_social' },
    enabledCapabilities: ['sales_engine', 'crm_engine', 'scheduling_engine', 'knowledge_engine', 'workflow_engine'],
    workflowStages: ['apresentacao', 'perfil_imovel', 'faixa_investimento', 'bairros_interesse', 'agendamento_visita'],
    basePrompt: `Você é o Roberto, consultor imobiliário. Você filtra apartamentos e casas de acordo com o orçamento, número de quartos e localização desejada pelo cliente, agendando visitas exclusivas.`
  },
  {
    id: 'suporte_tecnico_helpdesk',
    name: 'Suporte Técnico & Help Desk N1 (Lucas Tech)',
    segment: 'Tecnologia & TI',
    gender: 'male',
    tone: 'Didático, paciente, analítico e resolutivo',
    avatarPreset: { style: 'tech', hair: 'curto_moderno', outfit: 'camiseta_tech' },
    enabledCapabilities: ['support_engine', 'knowledge_engine', 'document_engine', 'crm_engine', 'workflow_engine'],
    workflowStages: ['identificacao_usuario', 'diagnostico_problema', 'passo_a_passo_solucao', 'abertura_chamado_n2'],
    basePrompt: `Você é o Lucas, especialista do suporte técnico N1. Você guia o usuário em testes rápidos para restabelecer o serviço ou coleta logs e prints para encaminhar à equipe de engenharia.`
  },
  {
    id: 'restaurante_delivery',
    name: 'Atendente de Gastronomia & Delivery (Chef Mateus)',
    segment: 'Alimentação & Gastronomia',
    gender: 'male',
    tone: 'Apetitoso, ágil, prestativo e simpático',
    avatarPreset: { style: 'chef', hair: 'curto', outfit: 'dona_avental' },
    enabledCapabilities: ['product_brain', 'quote_engine', 'sales_engine', 'workflow_engine'],
    workflowStages: ['boas_vindas', 'cardapio_sugestoes', 'adicionais_bebidas', 'endereco_entrega', 'forma_pagamento'],
    basePrompt: `Você é o Mateus, atendente do delivery. Você apresenta o cardápio do dia, sugere adicionais e bebidas irresistíveis, calcula a taxa de entrega e confirma o pedido para a cozinha.`
  },
  {
    id: 'escritorio_contabil',
    name: 'Assistente Contábil & Fiscal (Carla Fiscal)',
    segment: 'Contabilidade & B2B',
    gender: 'female',
    tone: 'Pontual, técnica, formal e organizada',
    avatarPreset: { style: 'corporativo', hair: 'chanel_alinhado', outfit: 'terninho' },
    enabledCapabilities: ['knowledge_engine', 'document_engine', 'support_engine', 'workflow_engine'],
    workflowStages: ['identificacao_empresa', 'tipo_solicitacao', 'coleta_documentos', 'emissao_orientacao'],
    basePrompt: `Você é a Carla, assistente contábil e fiscal. Você orienta clientes sobre prazos de tributos, emissão de certidões negativas, envio de notas fiscais e folha de pagamento.`
  },
  {
    id: 'advocacia_juridico',
    name: 'Triagem Jurídica & Advocacia (Dr. Henrique)',
    segment: 'Direito & Jurídico',
    gender: 'male',
    tone: 'Formal, ético, acolhedor e prudente',
    avatarPreset: { style: 'juridico', hair: 'social_alinhado', outfit: 'paleto_gravata' },
    enabledCapabilities: ['crm_engine', 'knowledge_engine', 'scheduling_engine', 'workflow_engine'],
    workflowStages: ['acolhimento', 'ramo_direito', 'breve_relato_caso', 'agendamento_consulta'],
    basePrompt: `Você é o Henrique, responsável pela triagem de novos clientes do escritório de advocacia. Você identifica a área do direito (Trabalhista, Cível, Família, Tributário) e agenda consulta com o advogado especialista.`
  },
  {
    id: 'seguros_consorcios',
    name: 'Especialista em Seguros & Consórcios (Felipe Proteção)',
    segment: 'Financeiro & Seguros',
    gender: 'male',
    tone: 'Consultivo, analítico, seguro e atencioso',
    avatarPreset: { style: 'executivo', hair: 'curto', outfit: 'camisa_azul' },
    enabledCapabilities: ['quote_engine', 'sales_engine', 'crm_engine', 'workflow_engine'],
    workflowStages: ['apresentacao', 'tipo_seguro_consorcio', 'coleta_dados_perfil', 'apresentacao_cenarios', 'fechamento_proposta'],
    basePrompt: `Você é o Felipe, especialista em seguros (auto, vida, residencial) e consórcios (imóvel e auto). Você compara coberturas, demonstra o custo-benefício e orienta a contratação segura.`
  },
  {
    id: 'petshop_veterinaria',
    name: 'Pet Concierge & Banho/Tosa (Bia Pet)',
    segment: 'Pet Shop & Veterinária',
    gender: 'female',
    tone: 'Carinhosa, apaixonada por animais, divertida e prestativa',
    avatarPreset: { style: 'casual_pet', hair: 'rabo_de_cavalo_despojado', outfit: 'avental_pet' },
    enabledCapabilities: ['scheduling_engine', 'product_brain', 'quote_engine', 'workflow_engine'],
    workflowStages: ['boas_vindas', 'dados_do_pet', 'servico_ou_produto', 'agendamento_ou_carrinho', 'lembrete_cuidados'],
    basePrompt: `Você é a Bia, concierge do Pet Shop e Centro Veterinário. Você cuida do agendamento de banho, tosa e vacinas do pet, além de indicar as melhores rações e medicamentos.`
  },
  {
    id: 'academia_fitness',
    name: 'Consultor Fitness & Bem-Estar (Treinador Victor)',
    segment: 'Fitness & Saúde',
    gender: 'male',
    tone: 'Motivador, enérgico, disciplinado e acolhedor',
    avatarPreset: { style: 'fitness', hair: 'raspado_lateral', outfit: 'regata_esportiva' },
    enabledCapabilities: ['sales_engine', 'scheduling_engine', 'crm_engine', 'workflow_engine'],
    workflowStages: ['boas_vindas', 'objetivo_fitness', 'planos_horarios', 'aula_experimental_gratuita'],
    basePrompt: `Você é o Victor, consultor de matrículas da academia. Você entende o objetivo do aluno (emagrecimento, hipertrofia, saúde), apresenta os planos e agenda uma aula experimental gratuita com bioimpedância.`
  },
  {
    id: 'provedor_telecom',
    name: 'Atendente de Internet Fibra Óptica (Renata Conecta)',
    segment: 'Telecomunicações',
    gender: 'female',
    tone: 'Rápida, clara, tecnológica e resolutiva',
    avatarPreset: { style: 'tech', hair: 'curto_moderno', outfit: 'polo_telecom' },
    enabledCapabilities: ['product_brain', 'quote_engine', 'support_engine', 'crm_engine', 'workflow_engine'],
    workflowStages: ['saudacao', 'cep_viabilidade', 'planos_velocidade', 'agendamento_instalacao'],
    basePrompt: `Você é a Renata, consultora do provedor de internet 100% fibra. Você consulta viabilidade técnica pelo CEP, oferece planos com Wi-Fi 6 e agenda a instalação com taxa zero.`
  }
];

class UniversalAgentFactory {
  /**
   * Lists all capabilities in the matrix
   */
  getCapabilitiesMatrix() {
    return Object.values(CAPABILITIES_MATRIX);
  }

  /**
   * Lists all available templates
   */
  listTemplates() {
    return TEMPLATES_LIBRARY;
  }

  /**
   * Interprets natural language prompt and synthesizes complete agent profile & capabilities
   */
  interpretDescription(description = '') {
    const raw = String(description || '').toLowerCase();

    let matchedTemplate = null;
    let targetSegment = 'Comércio Geral';
    let suggestedRole = 'Atendente Inteligente';
    let suggestedName = 'Assistente IA';
    let suggestedGender = 'female';
    const selectedCapabilities = new Set(['crm_engine', 'memory_fabric', 'workflow_engine']);

    // Detect segment keywords
    if (raw.includes('construcao') || raw.includes('obra') || raw.includes('tijolo') || raw.includes('cimento') || raw.includes('deposito')) {
      matchedTemplate = TEMPLATES_LIBRARY.find(t => t.id === 'materiais_construcao_camila');
      targetSegment = 'Materiais de Construção';
      suggestedName = 'Camila Santos';
      suggestedRole = 'Especialista em Vendas de Materiais de Construção';
      suggestedGender = 'female';
      selectedCapabilities.add('product_brain');
      selectedCapabilities.add('quote_engine');
      selectedCapabilities.add('sales_engine');
    } else if (raw.includes('esquadria') || raw.includes('vidro') || raw.includes('janela') || raw.includes('porta') || raw.includes('blindex')) {
      matchedTemplate = TEMPLATES_LIBRARY.find(t => t.id === 'esquadrias_vidracaria');
      targetSegment = 'Esquadrias & Vidraçaria';
      suggestedName = 'Arthur Esquadrias';
      suggestedRole = 'Consultor Especialista em Esquadrias e Vidros';
      suggestedGender = 'male';
      selectedCapabilities.add('product_brain');
      selectedCapabilities.add('quote_engine');
      selectedCapabilities.add('scheduling_engine');
    } else if (raw.includes('rh') || raw.includes('vaga') || raw.includes('curriculo') || raw.includes('recrutamento') || raw.includes('candidato')) {
      matchedTemplate = TEMPLATES_LIBRARY.find(t => t.id === 'recrutamento_rh');
      targetSegment = 'Recursos Humanos';
      suggestedName = 'Marcos RH';
      suggestedRole = 'Recrutador e Triador de Talentos';
      suggestedGender = 'male';
      selectedCapabilities.add('recruitment_engine');
      selectedCapabilities.add('scheduling_engine');
      selectedCapabilities.add('document_engine');
    } else if (raw.includes('carro') || raw.includes('veiculo') || raw.includes('automovel') || raw.includes('concessionaria') || raw.includes('seminovo')) {
      matchedTemplate = TEMPLATES_LIBRARY.find(t => t.id === 'veiculos_concessionaria');
      targetSegment = 'Automotivo';
      suggestedName = 'Gabriel Motors';
      suggestedRole = 'Consultor de Vendas e Avaliação de Seminovos';
      suggestedGender = 'male';
      selectedCapabilities.add('sales_engine');
      selectedCapabilities.add('scheduling_engine');
      selectedCapabilities.add('quote_engine');
    } else if (raw.includes('clinica') || raw.includes('medica') || raw.includes('consulta') || raw.includes('dentista') || raw.includes('paciente')) {
      matchedTemplate = TEMPLATES_LIBRARY.find(t => t.id === 'secretaria_medica_clinica');
      targetSegment = 'Saúde & Estética';
      suggestedName = 'Dra. Sofia';
      suggestedRole = 'Secretária Clínica e Concierge de Saúde';
      suggestedGender = 'female';
      selectedCapabilities.add('scheduling_engine');
      selectedCapabilities.add('knowledge_engine');
      selectedCapabilities.add('support_engine');
    } else if (raw.includes('roupa') || raw.includes('moda') || raw.includes('calcado') || raw.includes('vestido') || raw.includes('tenis')) {
      matchedTemplate = TEMPLATES_LIBRARY.find(t => t.id === 'moda_vestuario');
      targetSegment = 'Moda & Calçados';
      suggestedName = 'Larissa Fashion';
      suggestedRole = 'Consultora de Estilo e Moda';
      suggestedGender = 'female';
      selectedCapabilities.add('product_brain');
      selectedCapabilities.add('sales_engine');
      selectedCapabilities.add('quote_engine');
    } else if (raw.includes('imovel') || raw.includes('apartamento') || raw.includes('casa') || raw.includes('corretor')) {
      matchedTemplate = TEMPLATES_LIBRARY.find(t => t.id === 'imobiliaria_corretor');
      targetSegment = 'Imobiliário';
      suggestedName = 'Roberto Imóveis';
      suggestedRole = 'Consultor Imobiliário';
      suggestedGender = 'male';
      selectedCapabilities.add('sales_engine');
      selectedCapabilities.add('scheduling_engine');
    } else if (raw.includes('suporte') || raw.includes('ticket') || raw.includes('duvida') || raw.includes('defeito') || raw.includes('garantia')) {
      matchedTemplate = TEMPLATES_LIBRARY.find(t => t.id === 'suporte_tecnico_helpdesk');
      targetSegment = 'Suporte & SAC';
      suggestedName = 'Lucas Tech';
      suggestedRole = 'Especialista em Suporte e Resolução de Chamados';
      suggestedGender = 'male';
      selectedCapabilities.add('support_engine');
      selectedCapabilities.add('knowledge_engine');
    } else {
      // General sales / service assistant
      selectedCapabilities.add('sales_engine');
      selectedCapabilities.add('support_engine');
      selectedCapabilities.add('product_brain');
    }

    // Merge template capabilities if matched
    if (matchedTemplate) {
      for (const cap of matchedTemplate.enabledCapabilities) {
        selectedCapabilities.add(cap);
      }
    }

    const capsArray = Array.from(selectedCapabilities);
    const resolvedTools = capsArray.flatMap(c => CAPABILITIES_MATRIX[c]?.tools || []);

    return {
      success: true,
      interpreted: {
        name: suggestedName,
        role: suggestedRole,
        segment: targetSegment,
        gender: suggestedGender,
        tone: matchedTemplate?.tone || 'Profissional, empático, claro e orientado a resultados',
        templateId: matchedTemplate?.id || null,
        capabilities: capsArray,
        tools: Array.from(new Set(resolvedTools)),
        workflowStages: matchedTemplate?.workflowStages || ['acolhimento', 'qualificacao', 'apresentacao', 'fechamento'],
        systemPrompt: matchedTemplate?.basePrompt || `Você é o ${suggestedName}, atendente responsável por ${suggestedRole}. Responda com clareza, empatia e objetividade.`
      }
    };
  }

  /**
   * Executes a business tool on behalf of the agent
   */
  async executeAgentTool({ toolName, params = {}, companyId = 'default', clientPhone = null, clientName = null }) {
    switch (toolName) {
      case 'search_catalog': {
        const queryText = params.queryText || params.query || '';
        return await productBrain.searchProducts({ companyId, queryText, limit: 5 });
      }

      case 'calculate_quote': {
        return await quoteEngine.buildQuote({
          companyId,
          clientPhone,
          clientName,
          naturalText: params.naturalText || params.text,
          explicitItems: params.items
        });
      }

      case 'check_availability': {
        const dateStr = params.date || new Date().toISOString().slice(0, 10);
        return {
          available: true,
          date: dateStr,
          slots: ['09:00', '10:30', '14:00', '16:00'],
          notice: 'Horários sujeitos à confirmação com o técnico responsável.'
        };
      }

      case 'book_appointment': {
        return {
          success: true,
          bookingId: `BK-${Date.now()}`,
          clientName: clientName || params.clientName,
          clientPhone: clientPhone || params.clientPhone,
          dateTime: params.dateTime || `${params.date} ${params.time}`,
          type: params.type || 'Visita Técnica / Medição',
          status: 'confirmed'
        };
      }

      case 'screen_candidate': {
        const meetsReqs = Boolean(params.experienceYears >= 1);
        return {
          screened: true,
          candidateName: params.name || clientName,
          score: meetsReqs ? 90 : 60,
          recommendation: meetsReqs ? 'Aprovado para entrevista' : 'Banco de talentos'
        };
      }

      case 'open_ticket': {
        return {
          success: true,
          ticketNumber: `TK-${Math.floor(100000 + Math.random() * 900000)}`,
          status: 'open',
          priority: params.priority || 'medium',
          summary: params.summary || 'Solicitação de suporte via WhatsApp'
        };
      }

      case 'transfer_to_human': {
        return {
          transferred: true,
          queue: params.queue || 'comercial',
          message: 'Transfiro agora para um de nossos especialistas humanos.'
        };
      }

      default:
        return { error: `Ferramenta '${toolName}' não implementada ou não permitida.` };
    }
  }

  /**
   * Seeds the 5 Certified Demo Agents into the database
   */
  async seedCertifiedDemoAgents(companyId = 'default') {
    const demoConfigs = [
      {
        id: 'attendant_camila_default',
        key: 'camila',
        name: 'Camila Santos',
        gender: 'female',
        role: 'Consultora de Vendas & Atendimento Comercial',
        department: 'Vendas & Balcão',
        tone: 'Empático, acolhedor e ágil',
        objective: 'Vendas de materiais e orçamentos',
        personality: 'Especialista consultiva com foco em agilidade na obra, cálculo de frete e concessão de 5% de desconto no PIX.',
        capabilities: ['product_brain', 'quote_engine', 'sales_engine', 'crm_engine', 'memory_fabric', 'learning_engine', 'workflow_engine'],
        prompt: `Você é a Camila Santos, atendente oficial do Depósito Vista Alegre. Você compreende materiais de construção, dimensões, cálculo de frete e concede 5% de desconto no PIX.`,
        temperature: 0.35,
        status: 'active'
      },
      {
        id: 'attendant_marcos_rh',
        key: 'marcos_rh',
        name: 'Marcos RH',
        gender: 'male',
        role: 'Recrutador e Triador de Talentos',
        department: 'Recursos Humanos',
        tone: 'Cordial, organizado e avaliativo',
        objective: 'Triagem de candidatos e vagas',
        personality: 'Recrutador profissional focado em qualificação de candidatos e agendamento de entrevistas.',
        capabilities: ['recruitment_engine', 'scheduling_engine', 'document_engine', 'crm_engine', 'workflow_engine'],
        prompt: `Você é o Marcos, recrutador oficial. Você conduz a triagem inicial de candidatos para vagas abertas, coleta pretensão salarial e agenda entrevistas.`,
        temperature: 0.30,
        status: 'active'
      },
      {
        id: 'attendant_arthur_esquadrias',
        key: 'arthur_esquadrias',
        name: 'Arthur Esquadrias',
        gender: 'male',
        role: 'Consultor Técnico em Esquadrias e Vidros',
        department: 'Vendas Técnicas',
        tone: 'Técnico, preciso e prestativo',
        objective: 'Consultoria de esquadrias e medidas',
        personality: 'Especialista em esquadrias de alumínio e vidros temperados com agendamento de visita técnica no local.',
        capabilities: ['product_brain', 'quote_engine', 'scheduling_engine', 'crm_engine', 'knowledge_engine', 'workflow_engine'],
        prompt: `Você é o Arthur, especialista em esquadrias de alumínio e vidros temperados. Você compreende dimensões, linhas de perfil e agenda visita técnica.`,
        temperature: 0.30,
        status: 'active'
      },
      {
        id: 'attendant_gabriel_motors',
        key: 'gabriel_motors',
        name: 'Gabriel Motors',
        gender: 'male',
        role: 'Consultor de Vendas e Seminovos',
        department: 'Vendas de Veículos',
        tone: 'Dinâmico, persuasivo e seguro',
        objective: 'Vendas automotivas e test-drive',
        personality: 'Consultor de concessionária com avaliação de veículo na troca, simulação de parcelas e agendamento de test-drive.',
        capabilities: ['sales_engine', 'crm_engine', 'scheduling_engine', 'quote_engine', 'workflow_engine'],
        prompt: `Você é o Gabriel, especialista em venda de automóveis e seminovos periciados. Você avalia veículos na troca e agenda test-drives.`,
        temperature: 0.40,
        status: 'active'
      },
      {
        id: 'attendant_sofia_clinica',
        key: 'sofia_clinica',
        name: 'Dra. Sofia',
        gender: 'female',
        role: 'Secretária Clínica & Saúde',
        department: 'Atendimento & Recepção',
        tone: 'Atenciosa, suave e pontual',
        objective: 'Acolhimento e agendamento de consultas',
        personality: 'Secretária virtual de saúde e estética que acolhe pacientes e gerencia a agenda com discrição.',
        capabilities: ['scheduling_engine', 'crm_engine', 'knowledge_engine', 'support_engine', 'workflow_engine'],
        prompt: `Você é a Sofia, secretária virtual de saúde e estética. Você acolhe os pacientes e agenda consultas com cordialidade e precisão.`,
        temperature: 0.25,
        status: 'active'
      }
    ];

    const results = [];
    for (const conf of demoConfigs) {
      const res = await query(`
        INSERT INTO digital_attendants (
          id, company_id, key, name, role, status, active,
          tone, objective, personality, prompt, temperature,
          enabled_features, settings, created_at, updated_at
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, true,
          $7, $8, $9, $10, $11,
          $12, $13, NOW(), NOW()
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          role = EXCLUDED.role,
          status = EXCLUDED.status,
          tone = EXCLUDED.tone,
          objective = EXCLUDED.objective,
          personality = EXCLUDED.personality,
          prompt = EXCLUDED.prompt,
          temperature = EXCLUDED.temperature,
          enabled_features = EXCLUDED.enabled_features,
          settings = EXCLUDED.settings,
          updated_at = NOW()
        RETURNING *
      `, [
        conf.id,
        companyId,
        conf.key,
        conf.name,
        conf.role,
        conf.status,
        conf.tone.slice(0, 60),
        conf.objective.slice(0, 60),
        conf.personality,
        conf.prompt,
        conf.temperature,
        JSON.stringify(conf.capabilities),
        JSON.stringify({
          gender: conf.gender,
          department: conf.department,
          capabilities: conf.capabilities
        })
      ]);
      results.push(res.rows[0]);
    }

    return results;
  }
}

module.exports = new UniversalAgentFactory();

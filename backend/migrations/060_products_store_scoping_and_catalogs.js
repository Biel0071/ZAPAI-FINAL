'use strict';

module.exports = {
  version: '060_products_store_scoping_and_catalogs',
  description: 'Add store_id column and index to products, update store catalog summaries, and seed filial-isolated catalogs',
  async up(client) {
    // 1. Add store_id column and index to products table
    await client.query(`
      ALTER TABLE products
        ADD COLUMN IF NOT EXISTS store_id VARCHAR(64);

      CREATE INDEX IF NOT EXISTS idx_products_company_store
        ON products (company_id, store_id);
    `);

    // 2. Assign existing default products to Arte Concreto / Depósito Vista Alegre
    await client.query(`
      UPDATE products
      SET store_id = 'store_vista_alegre'
      WHERE company_id = 'default' AND (store_id IS NULL OR store_id = '');
    `);

    // 3. Update ai_stores with official names, catalog summaries, policies and business hours
    const storeUpdates = [
      {
        id: 'store_vista_alegre',
        name: 'Arte Concreto Fábrica & Loja',
        segment: 'Materiais de Construção & Reforma',
        catalog_summary: `Cimento CP-II 50kg, Churrasqueira Trio Pré-Moldada (Churrasqueira + Fogão + Forno), Tijolo 8 Furos (9x19x19 cm), Tijolo 9 Furos (9x19x29 cm), Tijolo Estrutural 12 Furos (11.5x19x29 cm), Argamassa Colante AC II 20kg, Caixa d'Água 1.000 Litros com Tampa, Caixa d'Água 500 Litros com Tampa, Areia Média Lavada (Caminhão 5m³), Pedra Brita 1 (Caminhão 5m³).`,
        policies: 'Desconto de 5% no PIX à vista ou até 12x no cartão. Frete grátis em compras acima de R$ 500,00 na região. Entrega rápida com frota própria.',
        business_hours: 'Seg a Sex: 07:30 às 18:00 | Sábado: 07:30 às 13:00',
        knowledge: 'Especialistas em alvenaria estrutural, pré-moldados e materiais básicos. Cálculo de materiais por metro quadrado e suporte na obra.'
      },
      {
        id: 'store-6e0be730',
        name: 'Filial 01 - Esquadrias & Vidros',
        segment: 'Esquadrias, Vidros e Portas',
        catalog_summary: 'Janela de Alumínio Branco 2 Folhas com Vidro (100x120cm), Porta Balcão de Alumínio com Fechadura (210x80cm), Box Blindex Vidro Temperado 8mm Incolor (190x100cm), Vitrô Basculante Alumínio (60x60cm).',
        policies: '5% de desconto no PIX à vista ou em até 10x sem juros no cartão. Medição técnica no local sob agendamento. Garantia de 1 ano.',
        business_hours: 'Seg a Sex: 08:00 às 18:00 | Sábado: 08:00 às 12:00',
        knowledge: 'Especialistas em esquadrias de alumínio sob medida e vidros temperados Blindex.'
      },
      {
        id: 'store-69ed91b7',
        name: 'Filial 02 - Tintas & Acabamentos',
        segment: 'Tintas, Texturas e Vernizes',
        catalog_summary: 'Tinta Acrílica Fosca Premium 18L Branco Neve, Selador Acrílico Pigmentado 18L, Textura Relevo Grafiato Rústico 25kg, Rolo de Lã Anti-Gota 23cm com Garfo.',
        policies: '5% de desconto no PIX. Parcelamento em até 6x no cartão. Sistema tintométrico com preparo na hora de milhares de cores.',
        business_hours: 'Seg a Sex: 08:00 às 18:00 | Sábado: 08:00 às 13:00',
        knowledge: 'Consultoria de cores, rendimento por demão e preparação correta de superfícies internas e externas.'
      },
      {
        id: 'store-78c31a2c',
        name: 'Filial 03 - Hidráulica & Elétrica',
        segment: 'Tubulações, Fiação e Conexões',
        catalog_summary: 'Tubo PVC Esgoto 100mm Barra 6m Tigre, Tubo Soldável Água Fria 25mm Barra 6m, Cabo Flexível 2,5mm² Rolo 100m Antichama 750V, Disjuntor Bipolar DIN 32A Steck.',
        policies: '5% de desconto no PIX. Frete grátis em compras acima de R$ 300,00 na região. Produtos certificados ABNT e INMETRO.',
        business_hours: 'Seg a Sex: 07:30 às 18:00 | Sábado: 08:00 às 13:00',
        knowledge: 'Dimensionamento de fiação, quadros de distribuição e projetos hidráulicos residenciais.'
      },
      {
        id: 'store-b565b061',
        name: 'Filial 04 - Ferramentas & Máquinas',
        segment: 'Ferramentas Elétricas e Manuais',
        catalog_summary: 'Furadeira e Parafusadeira de Impacto 1/2" Bateria 20V, Serra Mármore 4.3/8" 1450W, Betoneira 400 Litros com Motor Monofásico 2CV, Nível a Laser Autonivelante 15m com Tripé.',
        policies: '12 meses de garantia de fábrica. 5% de desconto no PIX. Assistência técnica autorizada.',
        business_hours: 'Seg a Sex: 08:00 às 18:00 | Sábado: 08:00 às 13:00',
        knowledge: 'Ferramentas elétricas profissionais e equipamentos de pequeno e médio porte para obras.'
      },
      {
        id: 'store-bcf79f47',
        name: 'Filial 05 - Estruturas & Pré-moldados',
        segment: 'Vigas, Mourões e Pré-moldados',
        catalog_summary: 'Viga Balaústre Concreto Pré-moldado 2,5m, Mourão de Concreto Reto para Cerca 2,20m, Cobogó Veneziana Concreto 40x40cm, Pingadeira de Muro Concreto 100x19cm.',
        policies: '5% de desconto no PIX. Entrega com caminhão munck sob agendamento.',
        business_hours: 'Seg a Sex: 07:30 às 17:30 | Sábado: 08:00 às 12:00',
        knowledge: 'Estruturas de concreto armado de alta resistência para cercamento, suporte e muros.'
      }
    ];

    for (const s of storeUpdates) {
      await client.query(`
        UPDATE ai_stores
        SET name = $1, segment = $2, catalog_summary = $3, policies = $4, business_hours = $5, knowledge = $6
        WHERE company_id = 'default' AND id = $7;
      `, [s.name, s.segment, s.catalog_summary, s.policies, s.business_hours, s.knowledge, s.id]);
    }

    // 4. Seed store-specific real products (Matriz Arte Concreto + 5 Filiais)
    const filialProducts = [
      // Matriz - Arte Concreto Fábrica & Loja (Camila)
      { id: 'prod_cim_cpii', store_id: 'store_vista_alegre', code: 'CIM-CPII-50', name: 'Cimento CP II 50kg (Todas as marcas líderes)', description: 'Cimento Portland composto CP II-E-32 para uso geral, alvenaria, concreto armado e pisos. Saco 50kg.', price: 33.90, category: 'Cimento & Argamassa', stock: 450 },
      { id: 'prod_churr_trio', store_id: 'store_vista_alegre', code: 'CHURR-TRIO', name: 'Churrasqueira Trio Pré-Moldada (Churrasqueira + Fogão + Forno)', description: 'Conjunto trio colonial pré-moldado completo com churrasqueira média, fogão a lenha de ferro fundido e forno com porta de vidro temperado.', price: 2450.00, category: 'Churrasqueiras', stock: 8 },
      { id: 'prod_tij_8f', store_id: 'store_vista_alegre', code: 'TIJ-8F', name: 'Tijolo 8 Furos (9x19x19 cm)', description: 'Tijolo cerâmico 8 furos tradicional para fechamento e vedação de alvenaria. Medidas 9x19x19cm.', price: 1.45, category: 'Tijolos & Alvenaria', stock: 5000 },
      { id: 'prod_tij_9f', store_id: 'store_vista_alegre', code: 'TIJ-9F', name: 'Tijolo 9 Furos (9x19x29 cm)', description: 'Tijolo cerâmico 9 furos de alto rendimento. Medidas 9x19x29cm para elevação rápida de paredes.', price: 2.20, category: 'Tijolos & Alvenaria', stock: 3500 },
      { id: 'prod_tij_12f', store_id: 'store_vista_alegre', code: 'TIJ-12F', name: 'Tijolo Estrutural 12 Furos (11.5x19x29 cm)', description: 'Bloco estrutural cerâmico de alta resistência à compressão para alvenaria portante. Medidas 11.5x19x29cm.', price: 3.10, category: 'Tijolos & Alvenaria', stock: 2800 },
      { id: 'prod_arg_acii', store_id: 'store_vista_alegre', code: 'ARG-ACII-20', name: 'Argamassa Colante AC II 20kg', description: 'Argamassa colante industrializada para assentamento de pisos e revestimentos cerâmicos em áreas internas e externas. Saco 20kg.', price: 24.90, category: 'Cimento & Argamassa', stock: 220 },
      { id: 'prod_cxa_1000l', store_id: 'store_vista_alegre', code: 'CXA-1000L', name: "Caixa d'Água 1.000 Litros com Tampa", description: "Reservatório cilíndrico Fortlev 1.000 litros em polietileno com tampa de rosca de 1/4 de volta.", price: 380.00, category: "Caixas d'Água", stock: 15 },
      { id: 'prod_cxa_500l', store_id: 'store_vista_alegre', code: 'CXA-500L', name: "Caixa d'Água 500 Litros com Tampa", description: "Reservatório Fortlev 500 litros em polietileno virgem com proteção UV e tampa vedada.", price: 220.00, category: "Caixas d'Água", stock: 25 },
      { id: 'prod_areia_med', store_id: 'store_vista_alegre', code: 'ARE-MED-5M3', name: 'Areia Média Lavada (Caminhão 5m³)', description: 'Caminhão basculante com 5 metros cúbicos de areia média lavada e peneirada para concreto e assentamento.', price: 450.00, category: 'Agregados', stock: 30 },
      { id: 'prod_brita_1', store_id: 'store_vista_alegre', code: 'BRI-1-5M3', name: 'Pedra Brita 1 (Caminhão 5m³)', description: 'Caminhão com 5 metros cúbicos de pedra britada número 1 (granulometria 9,5 a 19mm) para vigas e lajes.', price: 520.00, category: 'Agregados', stock: 25 },

      // Filial 01 - Esquadrias & Vidros
      { id: 'prod_jan_alum_100x120', store_id: 'store-6e0be730', code: 'ESQ-JAN-100', name: 'Janela de Alumínio Branco 2 Folhas com Vidro (100x120cm)', description: 'Janela de correr linha suprema com pintura eletrostática branca e vidro liso 4mm instalado.', price: 380.00, category: 'Esquadrias', stock: 18 },
      { id: 'prod_porta_alum_210x80', store_id: 'store-6e0be730', code: 'ESQ-POR-210', name: 'Porta Balcão de Alumínio com Fechadura (210x80cm)', description: 'Porta de giro em alumínio reforçado com fechadura tetra e dobradiças em inox.', price: 650.00, category: 'Esquadrias', stock: 12 },
      { id: 'prod_box_blindex_8mm', store_id: 'store-6e0be730', code: 'VID-BOX-8MM', name: 'Box Blindex Vidro Temperado 8mm Incolor (190x100cm)', description: 'Kit box frontal padrão em vidro temperado 8mm incolor com perfis de alumínio brilhante.', price: 520.00, category: 'Vidros', stock: 20 },
      { id: 'prod_vitro_basc_60x60', store_id: 'store-6e0be730', code: 'ESQ-VIT-60', name: 'Vitrô Basculante Alumínio (60x60cm)', description: 'Vitrô basculante para banheiro e lavanderia com vidro miniboreal 4mm.', price: 160.00, category: 'Esquadrias', stock: 25 },

      // Filial 02 - Tintas & Acabamentos
      { id: 'prod_tinta_acril_18l', store_id: 'store-69ed91b7', code: 'TIN-ACR-18L', name: 'Tinta Acrílica Fosca Premium 18L Branco Neve', description: 'Tinta lavável de alta cobertura e rendimento até 500m² por demão, para ambientes internos e externos.', price: 289.00, category: 'Tintas', stock: 45 },
      { id: 'prod_selador_acril_18l', store_id: 'store-69ed91b7', code: 'TIN-SEL-18L', name: 'Selador Acrílico Pigmentado 18L', description: 'Uniformiza a absorção de paredes de alvenaria e reboco novo, aumentando a economia de tinta.', price: 129.00, category: 'Preparação', stock: 30 },
      { id: 'prod_grafiato_25kg', store_id: 'store-69ed91b7', code: 'TEX-GRA-25KG', name: 'Textura Relevo Grafiato Rústico 25kg', description: 'Textura acrílica hidrorrepelente com efeito riscado rústico, protege contra chuva e mofo.', price: 68.00, category: 'Texturas', stock: 60 },
      { id: 'prod_rolo_antigota', store_id: 'store-69ed91b7', code: 'ACE-ROL-23', name: 'Rolo de Lã Anti-Gota 23cm com Garfo', description: 'Rolo de microfibra anti-respingo ideal para tintas acrílicas e látex em superfícies lisas.', price: 28.50, category: 'Acessórios de Pintura', stock: 80 },

      // Filial 03 - Hidráulica & Elétrica
      { id: 'prod_tubo_esgoto_100', store_id: 'store-78c31a2c', code: 'HID-TUB-100', name: 'Tubo PVC Esgoto 100mm Barra 6m Tigre', description: 'Tubo para condução de efluentes residenciais e comerciais, norma NBR 5688.', price: 72.00, category: 'Tubulações', stock: 50 },
      { id: 'prod_tubo_agua_25', store_id: 'store-78c31a2c', code: 'HID-TUB-25', name: 'Tubo Soldável Água Fria 25mm Barra 6m', description: 'Tubo de PVC rígido marrom para instalações prediais de água fria sob pressão.', price: 26.50, category: 'Tubulações', stock: 70 },
      { id: 'prod_cabo_flex_25', store_id: 'store-78c31a2c', code: 'ELE-CAB-25', name: 'Cabo Flexível 2,5mm² Rolo 100m Antichama 750V', description: 'Condutor de cobre 100% puro isolado em PVC antichama para tomadas e iluminação.', price: 165.00, category: 'Elétrica', stock: 35 },
      { id: 'prod_disjuntor_32a', store_id: 'store-78c31a2c', code: 'ELE-DIS-32A', name: 'Disjuntor Bipolar DIN 32A Steck', description: 'Disjuntor termomagnético curva C para proteção de circuitos de chuveiro e ar condicionado.', price: 48.00, category: 'Elétrica', stock: 40 },

      // Filial 04 - Ferramentas & Máquinas
      { id: 'prod_furadeira_bat_20v', store_id: 'store-b565b061', code: 'FER-FUR-20V', name: 'Furadeira e Parafusadeira de Impacto 1/2" Bateria 20V', description: 'Motor sem escovas (brushless) com 2 baterias de lítio 2.0Ah, carregador bivolt e maleta de transporte.', price: 499.00, category: 'Ferramentas Elétricas', stock: 15 },
      { id: 'prod_serra_marmore_1450w', store_id: 'store-b565b061', code: 'FER-SER-1450', name: 'Serra Mármore 4.3/8" 1450W 12000 RPM', description: 'Corte preciso em pisos cerâmicos, porcelanatos, pedras e concreto com guia de profundidade.', price: 320.00, category: 'Ferramentas Elétricas', stock: 22 },
      { id: 'prod_betoneira_400l', store_id: 'store-b565b061', code: 'MAQ-BET-400', name: 'Betoneira 400 Litros com Motor Monofásico 2CV', description: 'Tambor com fundo reforçado, cremalheira de ferro fundido e rodas de alta resistência.', price: 3850.00, category: 'Máquinas', stock: 5 },
      { id: 'prod_nivel_laser_15m', store_id: 'store-b565b061', code: 'FER-NIV-15M', name: 'Nível a Laser Autonivelante 15m com Tripé', description: 'Projeta linhas cruzadas verde de alta visibilidade com nivelamento automático em segundos.', price: 290.00, category: 'Medição', stock: 14 },

      // Filial 05 - Estruturas & Pré-moldados
      { id: 'prod_viga_balaustre_25m', store_id: 'store-bcf79f47', code: 'EST-VIG-25', name: 'Viga Balaústre Concreto Pré-moldado 2,5m', description: 'Viga estrutural pré-moldada de concreto armado com ferragem 5/16 para sustentação e acabamento.', price: 85.00, category: 'Pré-moldados', stock: 40 },
      { id: 'prod_mourao_conc_22m', store_id: 'store-bcf79f47', code: 'EST-MOU-22', name: 'Mourão de Concreto Reto para Cerca 2,20m', description: 'Mourão de concreto vibrado com furos passantes para arame farpado ou tela alambrado.', price: 42.00, category: 'Pré-moldados', stock: 120 },
      { id: 'prod_cobogo_venez_40x40', store_id: 'store-bcf79f47', code: 'EST-COB-40', name: 'Cobogó Veneziana Concreto 40x40cm', description: 'Elemento vazado de concreto que permite ventilação natural com bloqueio de chuva.', price: 18.00, category: 'Elementos Vazados', stock: 150 },
      { id: 'prod_pingadeira_muro', store_id: 'store-bcf79f47', code: 'EST-PIN-100', name: 'Pingadeira de Muro Concreto 100x19cm', description: 'Protege muros contra infiltração e manchas de chuva com canaletas inferiores para escoamento.', price: 22.00, category: 'Acabamento Externo', stock: 90 },
    ];

    for (const p of filialProducts) {
      await client.query(`
        INSERT INTO products (
          id, company_id, store_id, code, name, description, price, category, stock, condition, shipping, created_at, updated_at
        ) VALUES (
          $1, 'default', $2, $3, $4, $5, $6, $7, $8, 'Novo', 'Pronta Entrega na Filial', NOW(), NOW()
        )
        ON CONFLICT (id) DO UPDATE
        SET store_id = EXCLUDED.store_id,
            price = EXCLUDED.price,
            stock = EXCLUDED.stock,
            updated_at = NOW();
      `, [p.id, p.store_id, p.code, p.name, p.description, p.price, p.category, p.stock]);
    }
  },

  async down(client) {
    await client.query(`
      DROP INDEX IF EXISTS idx_products_company_store;
      ALTER TABLE products DROP COLUMN IF EXISTS store_id;
    `);
  }
};

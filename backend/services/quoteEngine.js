/**
 * Orçamentista Inteligente (Quote Engine) — ZAPAI ENTERPRISE
 * 
 * Natural language quote parsing, product resolution, multi-item calculation,
 * shipping qualification, PIX incentives, and persistence in PostgreSQL.
 */

const { query } = require('../src/infrastructure/config/database');
const productBrain = require('./productBrain');

class QuoteEngine {
  /**
   * Generates a sequential, professional quote number
   */
  generateQuoteNumber() {
    const d = new Date();
    const dateStr = d.toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `ORC-${dateStr}-${rand}`;
  }

  /**
   * Parses natural language user text into structured item candidates
   * E.g. "Quero 2 mil tijolos de 8 furos, 20 sacos de cimento e 1 caixa d'água 1000l"
   */
  parseNaturalLanguageItems(text = '') {
    const normalized = productBrain.normalizeText(text);

    // Split by commas, " e ", " mais ", semicolons, newlines
    const rawSegments = normalized
      .split(/(?:,|\be\b|\bmais\b|\n|;)/)
      .map(s => s.trim())
      .filter(s => s.length > 2);

    const extracted = [];
    const wordNumbers = {
      'um': 1, 'uma': 1, 'dois': 2, 'duas': 2, 'tres': 3, 'quatro': 4,
      'cinco': 5, 'seis': 6, 'sete': 7, 'oito': 8, 'nove': 9, 'dez': 10
    };

    for (let seg of rawSegments) {
      // Strip conversational leading words
      seg = seg.replace(/^(quero|preciso|cotar|fazer|orcamento|cotação|cotacao|ver|preco|quanto custa|gostaria de|\s+)+/gi, '').trim();

      let quantity = 1;
      let unit = 'un';

      // 1. Check leading "X mil" / "X milheiros"
      const milMatch = seg.match(/^(\d+(?:[.,]\d+)?)\s*(?:mil|milheiros?)\b/i);
      if (milMatch) {
        quantity = parseFloat(milMatch[1].replace(',', '.'));
        unit = 'milheiro';
        seg = seg.replace(/^(\d+(?:[.,]\d+)?)\s*(?:mil|milheiros?)\b/i, '').trim();
      } else {
        // 2. Check leading digits + optional unit
        const leadingNum = seg.match(/^(\d+(?:[.,]\d+)?)\s*(sacos?|peças?|pecas?|unidades?|un|metros?|m2|caminhoes?|caminhao|caixas?|fardos?)?\b/i);
        if (leadingNum) {
          quantity = parseFloat(leadingNum[1].replace(',', '.'));
          if (leadingNum[2]) {
            const u = leadingNum[2].toLowerCase();
            unit = u.startsWith('saco') ? 'saco' :
                   u.startsWith('caminh') ? 'caminhão' :
                   u.startsWith('metro') || u === 'm2' ? 'm²' :
                   u.startsWith('fardo') ? 'fardo' :
                   u.startsWith('caixa') ? 'caixa' : 'un';
          }
          seg = seg.replace(/^(\d+(?:[.,]\d+)?)\s*(sacos?|peças?|pecas?|unidades?|un|metros?|m2|caminhoes?|caminhao|caixas?|fardos?)?\b/i, '').trim();
        } else {
          // 3. Check leading word number (e.g. "uma caixa dagua", "dois sacos de cimento")
          const leadingWord = seg.match(/^(um|uma|dois|duas|tres|quatro|cinco|dez)\s*(sacos?|peças?|pecas?|unidades?|un|caixas?|fardos?)?\b/i);
          if (leadingWord) {
            quantity = wordNumbers[leadingWord[1].toLowerCase()] || 1;
            if (leadingWord[2]) {
              const u = leadingWord[2].toLowerCase();
              unit = u.startsWith('saco') ? 'saco' :
                     u.startsWith('caixa') ? 'caixa' : 'un';
            }
            seg = seg.replace(/^(um|uma|dois|duas|tres|quatro|cinco|dez)\s*(sacos?|peças?|pecas?|unidades?|un|caixas?|fardos?)?\b/i, '').trim();
          }
        }
      }

      // Clean leading prepositions like "de ", "da ", "do "
      let productQuery = seg.replace(/^(de|da|do|para)\s+/i, '').trim();

      if (productQuery.length >= 2) {
        extracted.push({
          rawSegment: seg,
          quantity,
          unit,
          productQuery
        });
      }
    }

    return extracted;
  }

  /**
   * Creates a structured quote by parsing user text or explicit items
   */
  async buildQuote({ companyId = 'default', clientPhone, clientName, naturalText = null, explicitItems = null, storeId = 'store-default-01', storeName = null }) {
    let itemCandidates = [];

    if (naturalText) {
      itemCandidates = this.parseNaturalLanguageItems(naturalText);
    } else if (Array.isArray(explicitItems)) {
      itemCandidates = explicitItems;
    }

    const resolvedItems = [];
    let subtotal = 0;
    const missingItems = [];

    for (const cand of itemCandidates) {
      const qText = cand.productQuery || cand.name || '';
      const searchRes = await productBrain.searchProducts({ companyId, storeId, queryText: qText, limit: 1 });

      if (searchRes.products.length > 0) {
        const prod = searchRes.products[0];
        const unitPrice = Number(prod.price || 0);
        const qty = Number(cand.quantity || 1);
        const itemTotal = Number((unitPrice * qty).toFixed(2));
        subtotal += itemTotal;

        resolvedItems.push({
          productId: prod.id,
          code: prod.code,
          name: prod.name,
          unit: cand.unit || 'un',
          quantity: qty,
          unitPrice,
          total: itemTotal,
          stock: prod.stock,
          images: prod.images || []
        });
      } else {
        missingItems.push(cand);
        // Log catalog gap
        await productBrain.recordCatalogGap({ companyId, term: qText, clientPhone });
      }
    }

    // Shipping rules: Orders >= R$ 500 get free shipping
    const freeShippingThreshold = 500;
    const isFreeShipping = subtotal >= freeShippingThreshold;
    const shippingAmount = isFreeShipping ? 0 : 45.00; // Standard flat freight estimate if < 500

    // Payment incentives: 5% PIX discount
    const pixDiscountPct = 0.05;
    const pixDiscountAmount = Number((subtotal * pixDiscountPct).toFixed(2));
    const totalAmount = Number((subtotal + shippingAmount).toFixed(2));
    const totalPixAmount = Number((subtotal - pixDiscountAmount + shippingAmount).toFixed(2));

    const quoteNumber = this.generateQuoteNumber();
    const validUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    // Persist quote in PostgreSQL
    const insertRes = await query(`
      INSERT INTO quotes (
        id, company_id, quote_number, client_phone, client_name,
        items, subtotal, discount_type, discount_value, discount_amount,
        shipping_amount, total_amount, currency, status, valid_until,
        created_at, updated_at
      )
      VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, 'percentage', 5, $8,
        $9, $10, 'BRL', 'draft', $11,
        NOW(), NOW()
      )
      RETURNING *
    `, [
      `quote_${Date.now()}_${Math.floor(Math.random()*1000)}`,
      companyId,
      quoteNumber,
      clientPhone || 'Cliente WhatsApp',
      clientName || 'Cliente',
      JSON.stringify(resolvedItems),
      subtotal,
      pixDiscountAmount,
      shippingAmount,
      totalAmount,
      validUntil
    ]);

    const persistedQuote = insertRes.rows[0];

    // Format human-readable message for WhatsApp
    const message = this.formatQuoteWhatsAppMessage({
      quoteNumber,
      clientName,
      items: resolvedItems,
      subtotal,
      shippingAmount,
      isFreeShipping,
      pixDiscountAmount,
      totalAmount,
      totalPixAmount,
      missingItems,
      storeName
    });

    return {
      success: true,
      quote: persistedQuote,
      quoteNumber,
      resolvedItems,
      missingItems,
      subtotal,
      shippingAmount,
      isFreeShipping,
      pixDiscountAmount,
      totalAmount,
      totalPixAmount,
      formattedMessage: message
    };
  }

  /**
   * Formats a professional WhatsApp text message for the quote
   */
  formatQuoteWhatsAppMessage({ quoteNumber, clientName, items, subtotal, shippingAmount, isFreeShipping, pixDiscountAmount, totalAmount, totalPixAmount, missingItems = [], storeName = null }) {
    const sName = String(storeName || 'Arte Concreto Fábrica & Loja').toUpperCase();
    let msg = `📋 *ORÇAMENTO OFICIAL — ${sName}*\n`;
    msg += `🔢 Número: \`#${quoteNumber}\`\n`;
    if (clientName && clientName !== 'Cliente') msg += `👤 Cliente: *${clientName}*\n`;
    msg += `\n*PRODUTOS COTADOS:*\n`;

    items.forEach((it, idx) => {
      const unitFmt = it.unitPrice.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      const totalFmt = it.total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      msg += `${idx + 1}. *${it.name}*\n   ↳ ${it.quantity} ${it.unit} x ${unitFmt} = *${totalFmt}*\n`;
    });

    if (missingItems.length > 0) {
      msg += `\n⚠️ _Itens a confirmar disponibilidade com o setor de compras:_\n`;
      missingItems.forEach(m => {
        msg += `• "${m.productQuery}" (${m.quantity} ${m.unit})\n`;
      });
    }

    const subFmt = subtotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const totFmt = totalAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const pixFmt = totalPixAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const discFmt = pixDiscountAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

    msg += `\n─────────────────────────\n`;
    msg += `💰 *Subtotal:* ${subFmt}\n`;
    msg += `🚚 *Frete:* ${isFreeShipping ? '🎁 *GRÁTIS* (Pedido acima de R$ 500)' : `R$ ${shippingAmount.toFixed(2)} (Sob consulta de rota)`}\n`;
    msg += `💳 *Total a Prazo (até 10x s/ juros):* *${totFmt}*\n`;
    msg += `⚡ *TOTAL NO PIX (5% OFF):* *${pixFmt}* (Economia de ${discFmt}!)\n`;
    msg += `─────────────────────────\n`;
    msg += `_Orçamento válido por 7 dias com nota fiscal e garantia total._\n`;
    msg += `_Posso gerar seu link de pagamento ou agendar a entrega?_`;

    return msg;
  }

  /**
   * Converts a quote into a confirmed order
   */
  async convertQuoteToOrder({ companyId = 'default', quoteId }) {
    const qRes = await query('SELECT * FROM quotes WHERE id = $1 AND company_id = $2', [quoteId, companyId]);
    if (qRes.rowCount === 0) throw new Error('Orçamento não encontrado.');

    const q = qRes.rows[0];
    const orderId = `ORD-${Date.now()}`;

    await query(`
      UPDATE quotes
      SET status = 'accepted', order_id = $1, updated_at = NOW()
      WHERE id = $2
    `, [orderId, quoteId]);

    return {
      success: true,
      orderId,
      quoteNumber: q.quote_number,
      totalAmount: q.total_amount,
      status: 'accepted'
    };
  }
}

module.exports = new QuoteEngine();

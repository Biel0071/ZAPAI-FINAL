'use strict';

const { DDD_METADATA, normalizePhoneDdd, parseNotesGeo } = require('./brazilDddMetadata');
const {
  STATE_BY_REGION,
  inferStateFromCepDigits,
  isValidBrazilianCityCandidate,
  findKnownCityInText,
  lookupCityOffline,
  lookupCepOffline,
} = require('./brazilCepAndCityCoords');

const PRECISION_RANK = {
  none: 0,
  ddd: 1,
  city: 2,
  cep: 3,
  street: 4,
};

const inMemoryCepCache = new Map();

function getPrecisionRank(precision) {
  return PRECISION_RANK[String(precision || 'none').toLowerCase()] || 0;
}

function stripMessageMeta(rawText) {
  let text = String(rawText || '');
  if (!text) return '';
  text = text.replace(/\n?\[META\][\s\S]*$/gi, '');
  text = text.replace(/https?:\/\/\S+/gi, ' ');
  text = text.replace(/\b\d{10,}[-_][a-z0-9._-]+\.(?:png|jpe?g|webp|pdf|ogg|opus|mp3|mp4)\b/gi, ' ');
  return text.trim();
}

function normalizeValidCep(rawCep) {
  const digits = String(rawCep || '').replace(/\D/g, '');
  if (digits.length !== 8) return null;
  if (/^(\d)\1{7}$/.test(digits)) return null;
  const state = inferStateFromCepDigits(digits);
  if (!state) return null;
  return digits;
}

function formatCep(digits) {
  const clean = normalizeValidCep(digits);
  if (!clean) return null;
  return `${clean.slice(0, 5)}-${clean.slice(5)}`;
}

function applyDeterministicSpread(lat, lng, seed, precision) {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) return { lat: null, lng: null };
  if (precision === 'street') {
    return { lat: Number(numLat.toFixed(6)), lng: Number(numLng.toFixed(6)) };
  }
  const strSeed = String(seed || '0');
  let hash = 2166136261;
  for (let i = 0; i < strSeed.length; i += 1) {
    hash ^= strSeed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const angle = ((hash >>> 0) % 360) * (Math.PI / 180);
  const radius = precision === 'cep' ? 0.0045 : 0.0075;
  const factor = ((((hash >>> 8) & 0xff) / 255) * 0.7) + 0.3;
  return {
    lat: Number((numLat + Math.sin(angle) * radius * factor).toFixed(6)),
    lng: Number((numLng + Math.cos(angle) * radius * factor).toFixed(6)),
  };
}

function extractAddressSignalsFromText(rawText) {
  const text = stripMessageMeta(rawText);
  if (!text) {
    return { cep: null, street: null, neighborhood: null, city: null, state: null };
  }

  let cep = null;
  const explicitCepMatch = text.match(/\bcep\s*(?::|n[º°o\.]*|e|é)?\s*(\d{5})\s*[-.\s]?\s*(\d{3})\b/i);
  if (explicitCepMatch) {
    cep = normalizeValidCep(`${explicitCepMatch[1]}${explicitCepMatch[2]}`);
  }
  if (!cep) {
    const dashedCepMatch = text.match(/\b(\d{5})-(\d{3})\b/);
    if (dashedCepMatch) {
      cep = normalizeValidCep(`${dashedCepMatch[1]}${dashedCepMatch[2]}`);
    }
  }
  if (!cep && /\b(?:entrega|entregar|frete|moro|endereco|endereço|rua|av\.?|avenida|bairro|cidade|enviar)\b/i.test(text)) {
    const bareCepMatch = text.match(/\b(\d{8})\b/);
    if (bareCepMatch) {
      cep = normalizeValidCep(bareCepMatch[1]);
    }
  }

  let street = null;
  const streetMatch = text.match(/\b((?:Rua|R\.|Avenida|Av\.|Alameda|Travessa|Estrada|Rodovia|Pra[çc]a|Viela|Loteamento|Condom[ií]nio)\s+[^\n,;|]{3,80}(?:\s*(?:,|n[º°o\.]*|num(?:ero)?)\s*\d{1,6})?)/i);
  if (streetMatch) {
    street = streetMatch[1].replace(/\s+/g, ' ').trim().slice(0, 200);
  }

  let neighborhood = null;
  const neighborhoodMatch = text.match(/\bBairro\s*(?::|-)?\s*([A-Za-zÀ-ÿ0-9\s'-]{2,45})/i);
  if (neighborhoodMatch) {
    const cand = neighborhoodMatch[1].split(/[\n,;.-]/)[0].trim();
    if (cand.length >= 2 && cand.length <= 45) {
      neighborhood = cand;
    }
  }

  let city = null;
  let state = null;
  const cityUfRegex = /\b([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s'-]{2,32})\s*(?:[-/])\s*(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/gi;
  let match;
  while ((match = cityUfRegex.exec(text)) !== null) {
    const candCity = match[1].replace(/^(?:em|de|para|na|no)\s+/i, '').trim();
    const candUf = match[2].toUpperCase();
    const known = lookupCityOffline(candCity, candUf);
    if (known) {
      city = known.city;
      state = known.stateCode;
      break;
    }
    if (!city && isValidBrazilianCityCandidate(candCity)) {
      city = candCity;
      state = candUf;
    }
  }

  if (!city) {
    const knownFromText = findKnownCityInText(text, state);
    if (knownFromText) {
      city = knownFromText.city;
      state = knownFromText.stateCode;
    }
  }

  if (!city) {
    const explicitCityMatch = text.match(/\b(?:cidade|munic[ií]pio)\s*(?::|é|e)\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s'-]{2,32})/i);
    if (explicitCityMatch) {
      const candCity = explicitCityMatch[1].split(/[\n,;]/)[0].trim();
      const known = lookupCityOffline(candCity, state);
      if (known) {
        city = known.city;
        state = state || known.stateCode;
      } else if (isValidBrazilianCityCandidate(candCity)) {
        city = candCity;
      }
    }
  }

  return { cep, street, neighborhood, city, state };
}

function hasAddressSignalFast(rawText) {
  const text = stripMessageMeta(rawText);
  if (!text) return false;
  return /\b\d{5}-?\d{3}\b|\b(?:cep|rua|avenida|av\.|alameda|travessa|bairro|cidade|endere[çc]o)\b/i.test(text);
}

async function fetchJsonWithTimeout(url, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function readCacheFromDb(cacheKey, dbQuery) {
  if (!dbQuery) return null;
  try {
    const res = await dbQuery(
      `SELECT cache_key, cep, street, neighborhood, city, state, lat, lng, precision, source
       FROM geo_location_cache WHERE cache_key = $1 LIMIT 1`,
      [cacheKey]
    );
    return res?.rows?.[0] || null;
  } catch (_) {
    return null;
  }
}

async function writeCacheToDb(entry, dbQuery) {
  if (!dbQuery || !entry?.cacheKey) return;
  try {
    await dbQuery(
      `INSERT INTO geo_location_cache (cache_key, cep, street, neighborhood, city, state, lat, lng, precision, source, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
       ON CONFLICT (cache_key) DO UPDATE SET
         cep = COALESCE(EXCLUDED.cep, geo_location_cache.cep),
         street = COALESCE(EXCLUDED.street, geo_location_cache.street),
         neighborhood = COALESCE(EXCLUDED.neighborhood, geo_location_cache.neighborhood),
         city = COALESCE(EXCLUDED.city, geo_location_cache.city),
         state = COALESCE(EXCLUDED.state, geo_location_cache.state),
         lat = COALESCE(EXCLUDED.lat, geo_location_cache.lat),
         lng = COALESCE(EXCLUDED.lng, geo_location_cache.lng),
         precision = COALESCE(EXCLUDED.precision, geo_location_cache.precision),
         source = COALESCE(EXCLUDED.source, geo_location_cache.source),
         updated_at = NOW()`,
      [
        entry.cacheKey,
        entry.cep || null,
        entry.street || null,
        entry.neighborhood || null,
        entry.city || null,
        entry.stateCode || entry.state || null,
        entry.lat ?? null,
        entry.lng ?? null,
        entry.precision || 'cep',
        entry.source || 'cache',
      ]
    );
  } catch (_) {
    // Non-fatal if table absent in isolated tests
  }
}

async function lookupCepWithCache(rawCep, { allowNetwork = true, dbQuery = null } = {}) {
  const digits = normalizeValidCep(rawCep);
  if (!digits) return null;

  const cacheKey = `cep:${digits}`;
  if (inMemoryCepCache.has(cacheKey)) {
    return inMemoryCepCache.get(cacheKey);
  }

  const dbHit = await readCacheFromDb(cacheKey, dbQuery);
  if (dbHit && Number.isFinite(Number(dbHit.lat)) && Number.isFinite(Number(dbHit.lng))) {
    const normalized = {
      cacheKey,
      cep: formatCep(digits),
      street: dbHit.street || null,
      neighborhood: dbHit.neighborhood || null,
      city: dbHit.city || null,
      stateCode: dbHit.state || inferStateFromCepDigits(digits),
      stateName: STATE_BY_REGION[dbHit.state]?.stateName || null,
      region: STATE_BY_REGION[dbHit.state]?.region || null,
      lat: Number(dbHit.lat),
      lng: Number(dbHit.lng),
      precision: dbHit.precision || 'cep',
      source: dbHit.source || 'geo_cache',
      hasExactCoords: dbHit.precision === 'street',
    };
    inMemoryCepCache.set(cacheKey, normalized);
    return normalized;
  }

  let resolved = null;
  if (allowNetwork) {
    const brasilApi = await fetchJsonWithTimeout(`https://brasilapi.com.br/api/cep/v2/${digits}`, 2500);
    if (brasilApi && brasilApi.city && brasilApi.state) {
      const coordLat = Number(brasilApi.location?.coordinates?.latitude);
      const coordLng = Number(brasilApi.location?.coordinates?.longitude);
      const hasCoords = Number.isFinite(coordLat) && Number.isFinite(coordLng) && coordLat !== 0 && coordLng !== 0;
      const offlineCity = lookupCityOffline(brasilApi.city, brasilApi.state);
      const stateMeta = STATE_BY_REGION[String(brasilApi.state).toUpperCase()];
      const lat = hasCoords ? coordLat : (offlineCity?.lat ?? stateMeta?.lat ?? null);
      const lng = hasCoords ? coordLng : (offlineCity?.lng ?? stateMeta?.lng ?? null);
      if (lat !== null && lng !== null) {
        resolved = {
          cacheKey,
          cep: formatCep(digits),
          street: brasilApi.street || null,
          neighborhood: brasilApi.neighborhood || null,
          city: brasilApi.city,
          stateCode: String(brasilApi.state).toUpperCase(),
          stateName: stateMeta?.stateName || brasilApi.state,
          region: stateMeta?.region || null,
          lat,
          lng,
          precision: hasCoords && brasilApi.street ? 'street' : 'cep',
          source: hasCoords ? 'brasilapi_coords' : 'brasilapi_city',
          hasExactCoords: Boolean(hasCoords && brasilApi.street),
        };
      }
    }

    if (!resolved) {
      const viaCep = await fetchJsonWithTimeout(`https://viacep.com.br/ws/${digits}/json/`, 2500);
      if (viaCep && !viaCep.erro && viaCep.localidade && viaCep.uf) {
        const offlineCity = lookupCityOffline(viaCep.localidade, viaCep.uf);
        const stateMeta = STATE_BY_REGION[String(viaCep.uf).toUpperCase()];
        const lat = offlineCity?.lat ?? stateMeta?.lat ?? null;
        const lng = offlineCity?.lng ?? stateMeta?.lng ?? null;
        if (lat !== null && lng !== null) {
          resolved = {
            cacheKey,
            cep: formatCep(digits),
            street: viaCep.logradouro || null,
            neighborhood: viaCep.bairro || null,
            city: viaCep.localidade,
            stateCode: String(viaCep.uf).toUpperCase(),
            stateName: stateMeta?.stateName || viaCep.uf,
            region: stateMeta?.region || null,
            lat,
            lng,
            precision: 'cep',
            source: 'viacep',
            hasExactCoords: false,
          };
        }
      }
    }
  }

  if (!resolved) {
    const offlineCep = lookupCepOffline(digits);
    if (offlineCep) {
      resolved = {
        cacheKey,
        cep: formatCep(digits),
        street: null,
        neighborhood: null,
        city: offlineCep.city || null,
        stateCode: offlineCep.stateCode,
        stateName: offlineCep.stateName,
        region: offlineCep.region,
        lat: offlineCep.lat,
        lng: offlineCep.lng,
        precision: 'cep',
        source: offlineCep.source,
        hasExactCoords: false,
      };
    }
  }

  if (resolved) {
    inMemoryCepCache.set(cacheKey, resolved);
    await writeCacheToDb(resolved, dbQuery);
  }

  return resolved;
}

function formatAddressLabel({ street, neighborhood, city, stateCode, cep, ddd, stateName }) {
  const parts = [];
  if (street) parts.push(street);
  if (neighborhood) parts.push(neighborhood);
  if (city && stateCode) parts.push(`${city} - ${stateCode}`);
  else if (city) parts.push(city);
  else if (stateName) parts.push(`${stateName}${ddd ? ` (DDD ${ddd})` : ''}`);
  if (cep) parts.push(`CEP ${cep}`);
  return parts.filter(Boolean).join(', ') || 'Brasil';
}

async function resolveCustomerGeo({
  conversationId = null,
  phone = null,
  notes = null,
  sheet = null,
  order = null,
  messagesText = null,
  allowNetwork = true,
  dbQuery = null,
} = {}) {
  const ddd = normalizePhoneDdd(phone);
  const dddMeta = ddd ? DDD_METADATA[ddd] : null;
  const notesGeo = parseNotesGeo(notes);

  let best = dddMeta
    ? {
        lat: dddMeta.lat,
        lng: dddMeta.lng,
        precision: 'ddd',
        city: dddMeta.cityName || null,
        stateCode: dddMeta.stateCode,
        stateName: dddMeta.stateName,
        region: dddMeta.region,
        cep: null,
        neighborhood: null,
        street: null,
        source: 'ddd_phone',
        ddd,
      }
    : {
        lat: null,
        lng: null,
        precision: 'none',
        city: null,
        stateCode: null,
        stateName: null,
        region: null,
        cep: null,
        neighborhood: null,
        street: null,
        source: 'unmapped',
        ddd: null,
      };

  const textSignals = extractAddressSignalsFromText(
    [order?.customer_notes, order?.delivery_address, sheet?.delivery_address, notesGeo.address, messagesText].filter(Boolean).join('\n')
  );

  const sheetCep = normalizeValidCep(sheet?.delivery_cep || sheet?.cep || sheet?.sheet_data?.delivery_cep);
  const orderCep = normalizeValidCep(order?.delivery_cep || order?.cep);
  const candidateCep = orderCep || sheetCep || textSignals.cep;

  const candidateStreet =
    (order?.delivery_address && String(order.delivery_address).trim()) ||
    (sheet?.delivery_address && String(sheet.delivery_address).trim()) ||
    (notesGeo.address && String(notesGeo.address).trim()) ||
    textSignals.street ||
    null;

  const candidateNeighborhood =
    (sheet?.delivery_neighborhood && String(sheet.delivery_neighborhood).trim()) ||
    textSignals.neighborhood ||
    null;

  const rawCityCandidates = [
    order?.delivery_city,
    sheet?.delivery_city,
    sheet?.sheet_data?.delivery_city,
    textSignals.city,
  ];
  let validCityHit = null;
  // Pass 1: Prefer verified Brazilian cities from lookupCityOffline across all structured + extracted signals
  for (const rawCity of rawCityCandidates) {
    if (!rawCity) continue;
    const hit = lookupCityOffline(rawCity, dddMeta?.stateCode || null) || lookupCityOffline(rawCity, null);
    if (hit) {
      validCityHit = hit;
      break;
    }
  }
  // Pass 2: Scan address & notes for a known Brazilian municipality (fixes e.g. "fazenda do Benito nova Lima Minas Gerais")
  if (!validCityHit) {
    validCityHit = findKnownCityInText(
      [candidateStreet, sheet?.delivery_city, notesGeo.address, messagesText].filter(Boolean).join('\n'),
      dddMeta?.stateCode || textSignals.state || null
    );
  }
  // Pass 3: Accept explicit structured city candidate only if it passes strict Brazilian city validation
  if (!validCityHit) {
    for (const rawCity of rawCityCandidates) {
      if (!rawCity || !isValidBrazilianCityCandidate(rawCity)) continue;
      const ufMatch = String(rawCity).match(/\b(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/i);
      const uf = ufMatch ? ufMatch[1].toUpperCase() : (textSignals.state || dddMeta?.stateCode || null);
      if (uf && STATE_BY_REGION[uf]) {
        validCityHit = {
          city: String(rawCity).replace(/\s*[-/,]\s*[A-Za-z]{2}\s*$/i, '').trim(),
          stateCode: uf,
          stateName: STATE_BY_REGION[uf].stateName,
          region: STATE_BY_REGION[uf].region,
          lat: STATE_BY_REGION[uf].lat,
          lng: STATE_BY_REGION[uf].lng,
        };
        break;
      }
    }
  }

  if (notesGeo.hasExactCoords) {
    best = {
      lat: notesGeo.lat,
      lng: notesGeo.lng,
      precision: 'street',
      city: validCityHit?.city || best.city,
      stateCode: validCityHit?.stateCode || best.stateCode,
      stateName: validCityHit?.stateName || best.stateName,
      region: validCityHit?.region || best.region,
      cep: formatCep(candidateCep) || null,
      neighborhood: candidateNeighborhood,
      street: candidateStreet || notesGeo.address || null,
      source: 'notes_coords',
      ddd,
    };
  } else if (candidateCep) {
    const cepHit = await lookupCepWithCache(candidateCep, { allowNetwork, dbQuery });
    if (cepHit) {
      const finalStreet = candidateStreet || cepHit.street || null;
      const finalPrecision = cepHit.hasExactCoords && finalStreet
        ? 'street'
        : finalStreet
          ? 'street'
          : 'cep';
      const spread = applyDeterministicSpread(
        cepHit.lat,
        cepHit.lng,
        conversationId || candidateCep,
        cepHit.hasExactCoords ? 'street' : 'cep'
      );
      best = {
        lat: spread.lat,
        lng: spread.lng,
        precision: finalPrecision,
        city: cepHit.city || validCityHit?.city || best.city,
        stateCode: cepHit.stateCode || validCityHit?.stateCode || best.stateCode,
        stateName: cepHit.stateName || validCityHit?.stateName || best.stateName,
        region: cepHit.region || validCityHit?.region || best.region,
        cep: cepHit.cep || formatCep(candidateCep),
        neighborhood: candidateNeighborhood || cepHit.neighborhood || null,
        street: finalStreet,
        source: cepHit.source || 'cep_lookup',
        ddd,
      };
    }
  } else if (validCityHit) {
    const finalPrecision = candidateStreet ? 'street' : 'city';
    const spread = applyDeterministicSpread(
      validCityHit.lat,
      validCityHit.lng,
      conversationId || validCityHit.city,
      'city'
    );
    best = {
      lat: spread.lat,
      lng: spread.lng,
      precision: finalPrecision,
      city: validCityHit.city,
      stateCode: validCityHit.stateCode,
      stateName: validCityHit.stateName,
      region: validCityHit.region,
      cep: null,
      neighborhood: candidateNeighborhood,
      street: candidateStreet,
      source: 'city_lookup',
      ddd,
    };
  } else if (candidateStreet && dddMeta) {
    const spread = applyDeterministicSpread(dddMeta.lat, dddMeta.lng, conversationId || candidateStreet, 'city');
    best = {
      ...best,
      lat: spread.lat,
      lng: spread.lng,
      precision: 'street',
      neighborhood: candidateNeighborhood,
      street: candidateStreet,
      source: 'street_text_ddd',
    };
  }

  best.addressLabel = formatAddressLabel(best);
  return best;
}

async function resolveAndPersistConversationGeo(conversationId, companyId = 'default', options = {}) {
  if (!conversationId) return null;
  let dbQuery = options.dbQuery;
  if (!dbQuery) {
    dbQuery = require('../../src/infrastructure/config/database').query;
  }

  const companyClause = companyId === 'default'
    ? `(c.company_id = $2 OR c.company_id IS NULL)`
    : `c.company_id = $2`;

  try {
    const convRes = await dbQuery(
      `SELECT
         c.id, c.company_id, c.notes, c.remote_jid, c.geo_precision, c.geo_lat, c.geo_lng,
         c.geo_city, c.geo_state, c.geo_cep, c.geo_street, c.geo_source,
         COALESCE(NULLIF(lid_map.phone, ''), NULLIF(l.phone, ''), c.remote_jid) AS resolved_phone
       FROM conversations c
       LEFT JOIN leads l ON l.id = c.lead_id
       LEFT JOIN whatsapp_lid_mappings lid_map ON lid_map.lid = regexp_replace(COALESCE(c.remote_jid, l.phone, ''), '@.*$', '')
       WHERE c.id = $1 AND ${companyClause}
       LIMIT 1`,
      [Number(conversationId) || conversationId, String(companyId || 'default')]
    );

    const row = convRes?.rows?.[0];
    if (!row) return null;

    let sheet = options.sheet || null;
    if (!sheet) {
      try {
        const sRes = await dbQuery(
          `SELECT delivery_address, delivery_neighborhood, delivery_city, delivery_cep, sheet_data
           FROM conversation_sheets
           WHERE conversation_id = $1
           ORDER BY updated_at DESC NULLS LAST, id DESC LIMIT 1`,
          [row.id]
        );
        sheet = sRes?.rows?.[0] || null;
      } catch (_) {}
    }

    let order = options.order || null;
    if (!order) {
      try {
        const oRes = await dbQuery(
          `SELECT customer_notes, order_title
           FROM customer_orders
           WHERE conversation_id = $1
           ORDER BY updated_at DESC NULLS LAST, id DESC LIMIT 1`,
          [row.id]
        );
        order = oRes?.rows?.[0] || null;
      } catch (_) {}
    }

    const resolved = await resolveCustomerGeo({
      conversationId: row.id,
      phone: options.phone || row.resolved_phone,
      notes: row.notes,
      sheet,
      order,
      messagesText: options.messagesText || null,
      allowNetwork: options.allowNetwork !== false,
      dbQuery,
    });

    const currentRank = getPrecisionRank(row.geo_precision);
    const nextRank = getPrecisionRank(resolved.precision);
    const shouldUpdate =
      options.force === true ||
      nextRank > currentRank ||
      (nextRank === currentRank && nextRank >= PRECISION_RANK.city && (!row.geo_cep && resolved.cep || !row.geo_street && resolved.street));

    if (!shouldUpdate || nextRank === 0) {
      return { updated: false, geo: resolved };
    }

    await dbQuery(
      `UPDATE conversations
       SET geo_lat = $2,
           geo_lng = $3,
           geo_precision = $4,
           geo_city = $5,
           geo_state = $6,
           geo_cep = $7,
           geo_neighborhood = $8,
           geo_street = $9,
           geo_source = $10,
           geo_updated_at = NOW()
       WHERE id = $1`,
      [
        row.id,
        resolved.lat,
        resolved.lng,
        resolved.precision,
        resolved.city,
        resolved.stateCode,
        resolved.cep,
        resolved.neighborhood,
        resolved.street,
        resolved.source,
      ]
    );

    return { updated: true, geo: resolved };
  } catch (err) {
    return { updated: false, error: err?.message };
  }
}

async function maybeUpgradeFromInboundMessage({ conversationId, companyId = 'default', text, phone = null } = {}) {
  if (!conversationId || !hasAddressSignalFast(text)) return null;
  return resolveAndPersistConversationGeo(conversationId, companyId, {
    phone,
    messagesText: stripMessageMeta(text),
    allowNetwork: true,
  });
}

async function backfillAllConversationsGeo({
  companyId = 'default',
  sessionId = null,
  allowNetwork = true,
  dbQuery = null,
} = {}) {
  const queryFn = dbQuery || require('../../src/infrastructure/config/database').query;
  const cleanCompanyId = String(companyId || 'default').trim() || 'default';
  const params = [cleanCompanyId];
  const companyClause = cleanCompanyId === 'default'
    ? `(c.company_id = $1 OR c.company_id IS NULL)`
    : `c.company_id = $1`;

  let sessionFilter = '';
  if (sessionId && String(sessionId).toLowerCase() !== 'all') {
    params.push(String(sessionId).trim());
    if (['main', 'default'].includes(String(sessionId).trim().toLowerCase())) {
      sessionFilter = ` AND (c.session_id = $${params.length} OR c.session_id IS NULL OR c.session_id = '')`;
    } else {
      sessionFilter = ` AND c.session_id = $${params.length}`;
    }
  }

  const convRes = await queryFn(
    `SELECT
       c.id,
       c.company_id,
       c.session_id,
       c.notes,
       c.remote_jid,
       c.geo_precision,
       COALESCE(NULLIF(lid_map.phone, ''), NULLIF(l.phone, ''), c.remote_jid) AS resolved_phone
     FROM conversations c
     LEFT JOIN leads l ON l.id = c.lead_id
     LEFT JOIN whatsapp_lid_mappings lid_map
       ON lid_map.lid = regexp_replace(COALESCE(c.remote_jid, l.phone, ''), '@.*$', '')
     WHERE ${companyClause}${sessionFilter}
     ORDER BY c.id ASC`,
    params
  );

  const conversations = convRes?.rows || [];
  const sheetsByConv = new Map();
  try {
    const sheetsRes = await queryFn(
      `SELECT DISTINCT ON (conversation_id)
         conversation_id, delivery_address, delivery_neighborhood, delivery_city, delivery_cep, sheet_data
       FROM conversation_sheets
       ORDER BY conversation_id, updated_at DESC NULLS LAST, id DESC`
    );
    for (const s of sheetsRes?.rows || []) {
      if (s.conversation_id) sheetsByConv.set(Number(s.conversation_id), s);
    }
  } catch (_) {}

  const ordersByConv = new Map();
  try {
    const ordersRes = await queryFn(
      `SELECT DISTINCT ON (conversation_id)
         conversation_id, customer_notes, order_title
       FROM customer_orders
       ORDER BY conversation_id, updated_at DESC NULLS LAST, id DESC`
    );
    for (const o of ordersRes?.rows || []) {
      if (o.conversation_id) ordersByConv.set(Number(o.conversation_id), o);
    }
  } catch (_) {}

  const msgsByConv = new Map();
  try {
    const msgRes = await queryFn(
      `SELECT m.conversation_id, m.content
       FROM messages m
       INNER JOIN conversations c ON c.id = m.conversation_id
       WHERE ${companyClause}${sessionFilter}
         AND m.direction IN ('in', 'incoming', 'inbound')
         AND m.content IS NOT NULL
         AND (
           m.content ~* '\\d{5}-?\\d{3}'
           OR m.content ~* '\\m(cep|rua|avenida|av\\.|bairro|endere[cç]o|cidade)\\M'
         )
       ORDER BY m.conversation_id, COALESCE(m.timestamp, m.created_at) DESC, m.id DESC`,
      params
    );
    for (const m of msgRes?.rows || []) {
      const cid = Number(m.conversation_id);
      const list = msgsByConv.get(cid) || [];
      if (list.length < 15) {
        list.push(stripMessageMeta(m.content));
        msgsByConv.set(cid, list);
      }
    }
  } catch (_) {}

  const byPrecision = { street: 0, cep: 0, city: 0, ddd: 0, unmapped: 0 };
  let upgradedCount = 0;

  for (const row of conversations) {
    const cid = Number(row.id);
    const messagesText = (msgsByConv.get(cid) || []).join('\n');
    const resolved = await resolveCustomerGeo({
      conversationId: cid,
      phone: row.resolved_phone,
      notes: row.notes,
      sheet: sheetsByConv.get(cid) || null,
      order: ordersByConv.get(cid) || null,
      messagesText,
      allowNetwork,
      dbQuery: queryFn,
    });

    if (resolved.precision === 'street') byPrecision.street += 1;
    else if (resolved.precision === 'cep') byPrecision.cep += 1;
    else if (resolved.precision === 'city') byPrecision.city += 1;
    else if (resolved.precision === 'ddd') byPrecision.ddd += 1;
    else byPrecision.unmapped += 1;

    if (resolved.precision !== 'none' && resolved.lat != null && resolved.lng != null) {
      await queryFn(
        `UPDATE conversations
         SET geo_lat = $2,
             geo_lng = $3,
             geo_precision = $4,
             geo_city = $5,
             geo_state = $6,
             geo_cep = $7,
             geo_neighborhood = $8,
             geo_street = $9,
             geo_source = $10,
             geo_updated_at = NOW()
         WHERE id = $1`,
        [
          cid,
          resolved.lat,
          resolved.lng,
          resolved.precision,
          resolved.city,
          resolved.stateCode,
          resolved.cep,
          resolved.neighborhood,
          resolved.street,
          resolved.source,
        ]
      );
      if (getPrecisionRank(resolved.precision) > PRECISION_RANK.ddd) {
        upgradedCount += 1;
      }
    }
  }

  return {
    ok: true,
    totalProcessed: conversations.length,
    upgradedCount,
    byPrecision,
  };
}

module.exports = {
  PRECISION_RANK,
  stripMessageMeta,
  normalizeValidCep,
  formatCep,
  hasAddressSignalFast,
  extractAddressSignalsFromText,
  lookupCepWithCache,
  resolveCustomerGeo,
  resolveAndPersistConversationGeo,
  maybeUpgradeFromInboundMessage,
  backfillAllConversationsGeo,
};

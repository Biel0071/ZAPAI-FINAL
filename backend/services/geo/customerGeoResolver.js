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
  ip: 2,
  city: 3,
  neighborhood: 4,
  cep: 5,
  street: 6,
  gps: 7,
};

const METRO_CITIES_BY_DDD = Object.freeze({
  '31': ['Belo Horizonte', 'Ribeirão das Neves', 'Contagem', 'Betim', 'Santa Luzia', 'Vespasiano', 'Nova Lima'],
  '11': ['São Paulo', 'Guarulhos', 'São Bernardo do Campo', 'Santo André', 'Osasco'],
  '21': ['Rio de Janeiro', 'Duque de Caxias', 'São Gonçalo', 'Nova Iguaçu', 'Niterói'],
});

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

function preserveGeoText(rawText) {
  return String(rawText || '')
    .replace(/\n?\[META\][\s\S]*$/gi, '')
    .replace(/\b\d{10,}[-_][a-z0-9._-]+\.(?:png|jpe?g|webp|pdf|ogg|opus|mp3|mp4)\b/gi, ' ')
    .trim();
}

function isValidLatLngPair(lat, lng) {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    nLat >= -90 && nLat <= 90 &&
    nLng >= -180 && nLng <= 180 &&
    (Math.abs(nLat) > 0.001 || Math.abs(nLng) > 0.001)
  );
}

function extractGpsAndMapsSignals(rawText = '') {
  const text = String(rawText || '');
  if (!text) {
    return { hasCoords: false, lat: null, lng: null, source: null, shortUrl: null, placeQuery: null };
  }

  // 1. WhatsApp locationMessage formatted tag: [LOCALIZAÇÃO WHATSAPP] ... (-19.8234, -44.1234)
  const waLocMatch = text.match(/\[LOCALIZA[CÇ][AÃ]O\s+WHATSAPP\][^\n]*?\(\s*(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})\s*\)/i);
  if (waLocMatch && isValidLatLngPair(waLocMatch[1], waLocMatch[2])) {
    return {
      hasCoords: true,
      lat: Number(Number(waLocMatch[1]).toFixed(6)),
      lng: Number(Number(waLocMatch[2]).toFixed(6)),
      source: 'whatsapp_location',
      shortUrl: null,
      placeQuery: null,
    };
  }

  // 2. Google Maps URLs containing explicit decimal coordinates
  const mapsUrls = text.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  let shortUrl = null;
  let placeQuery = null;

  for (const url of mapsUrls) {
    if (!/(?:google\.[^/\s]+\/maps|maps\.google\.|maps\.app\.goo\.gl|goo\.gl\/maps|waze\.com)/i.test(url)) continue;

    const decoded = (() => {
      try { return decodeURIComponent(url); } catch (_) { return url; }
    })();

    const coordPatterns = [
      /@(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/,
      /[?&](?:q|query|ll|center)=(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/i,
      /\/(?:search|place|dir\/[^/]*)\/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/i,
      /!3d(-?\d{1,2}\.\d{3,})!4d(-?\d{1,3}\.\d{3,})/i,
    ];
    for (const pat of coordPatterns) {
      const m = decoded.match(pat);
      if (m && isValidLatLngPair(m[1], m[2])) {
        return {
          hasCoords: true,
          lat: Number(Number(m[1]).toFixed(6)),
          lng: Number(Number(m[2]).toFixed(6)),
          source: 'google_maps_gps',
          shortUrl: null,
          placeQuery: null,
        };
      }
    }

    if (/maps\.app\.goo\.gl|goo\.gl\/maps/i.test(url) && !shortUrl) {
      shortUrl = url;
    }

    const qMatch = decoded.match(/[?&](?:q|query)=([^&]+)/i);
    if (qMatch && qMatch[1] && !/^-?\d{1,2}\.\d+/.test(qMatch[1])) {
      placeQuery = qMatch[1].replace(/\+/g, ' ').trim();
    }
  }

  return { hasCoords: false, lat: null, lng: null, source: null, shortUrl, placeQuery };
}

async function resolveShortMapsUrl(shortUrl, timeoutMs = 2500) {
  if (!shortUrl || !/^https?:\/\//i.test(shortUrl)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(shortUrl, { method: 'GET', redirect: 'follow', signal: controller.signal });
    const finalUrl = res?.url || '';
    if (!finalUrl || finalUrl === shortUrl) return null;
    return extractGpsAndMapsSignals(finalUrl);
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function reverseGeocodeCoordsWithCache(lat, lng, { allowNetwork = true, dbQuery = null } = {}) {
  if (!isValidLatLngPair(lat, lng)) return null;
  const cacheKey = `rev:${Number(lat).toFixed(4)},${Number(lng).toFixed(4)}`;
  const cached = await readCacheFromDb(cacheKey, dbQuery);
  if (cached && cached.city) return cached;
  if (!allowNetwork) return null;

  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${Number(lat).toFixed(6)}&lon=${Number(lng).toFixed(6)}&addressdetails=1`;
  const data = await fetchJsonWithTimeout(url, 3000, { 'User-Agent': 'ZAPAI-CRM-GeoResolver/1.0' });
  const addr = data?.address;
  if (!addr) return null;

  const city = String(addr.city || addr.town || addr.municipality || addr.village || '').trim() || null;
  const stateCode = String(addr['ISO3166-2-lvl4'] || '').replace(/^BR-/i, '').trim().toUpperCase() || null;
  const stateMeta = stateCode && STATE_BY_REGION[stateCode] ? STATE_BY_REGION[stateCode] : null;
  const result = {
    lat: Number(lat),
    lng: Number(lng),
    city,
    stateCode: stateMeta ? stateCode : null,
    stateName: stateMeta ? stateMeta.stateName : (addr.state || null),
    region: stateMeta ? stateMeta.region : null,
    neighborhood: String(addr.suburb || addr.neighbourhood || addr.quarter || '').trim() || null,
    street: String(addr.road || '').trim() || null,
    cep: normalizeValidCep(addr.postcode),
    source: 'nominatim_reverse',
  };

  if (result.city) {
    await writeCacheToDb({ cacheKey, ...result }, dbQuery);
  }
  return result;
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
  if (precision === 'gps' || precision === 'street') {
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
  const hasMultilineSheetOrAddressCue =
    /\b(?:entrega|entregar|frete|moro|endereco|endereço|rua|r\.|av\.?|avenida|alameda|travessa|estrada|rodovia|bairro|cidade|enviar|refer[eê]ncia|nome\s+completo|cpf)\b/i.test(text) ||
    text.split(/\r?\n/).filter((l) => l.trim().length > 0).length >= 2;
  if (!cep && hasMultilineSheetOrAddressCue) {
    const spacedOrBareCep = text.match(/(?:^|[\s,;:])(\d{5})\s*(\d{3})(?=$|[\s,;.)])/);
    if (spacedOrBareCep) {
      cep = normalizeValidCep(`${spacedOrBareCep[1]}${spacedOrBareCep[2]}`);
    }
  }

  let street = null;
  let streetNumber = null;
  const streetMatch = text.match(/\b((?:Rua|R\.|R:|Avenida|Av\.|Av|Alameda|Al\.|Travessa|Tv\.|Estrada|Est\.|Rodovia|Rod\.|Pra[çc]a|P[çc]\.|Beco|Viela|Loteamento|Condom[ií]nio|Cond\.|Fazenda|S[ií]tio|Ch[áa]cara)\s+[^\n;|]{3,90})/i);
  if (streetMatch) {
    let rawStreet = streetMatch[1].replace(/\bcep\b.*$/i, '').replace(/\s+/g, ' ').trim();
    // Keep street + number concise without swallowing trailing CPF/phone/city tails
    const segs = rawStreet.split(/\s*,\s*/);
    if (segs.length >= 2 && /^\d{1,6}[A-Za-z]?$/.test(segs[1].replace(/^(?:n[º°o\.]*|num(?:ero)?)\s*/i, '').trim())) {
      streetNumber = segs[1].replace(/\D/g, '') || null;
      rawStreet = `${segs[0]}, ${segs[1]}`;
    } else {
      rawStreet = segs[0];
      const numMatch = rawStreet.match(/\b(?:n[º°o\.]*|num(?:ero)?)\s*(\d{1,6})\b|\s(\d{1,5})\s*$/i);
      if (numMatch) {
        streetNumber = numMatch[1] || numMatch[2] || null;
      }
    }
    street = rawStreet.slice(0, 200).trim();
  }

  let neighborhood = null;
  const neighborhoodMatch = text.match(/\bBairro\s*(?::|-)?\s*([A-Za-zÀ-ÿ0-9\s'-]{2,45})/i);
  if (neighborhoodMatch) {
    const cand = neighborhoodMatch[1].split(/[\n,;.-]/)[0].trim();
    if (cand.length >= 2 && cand.length <= 45) {
      neighborhood = cand;
    }
  }
  if (!neighborhood && streetMatch) {
    const afterStreet = streetMatch[1].slice(street ? street.length : 0);
    const commaParts = afterStreet.split(/\s*[,–-]\s*/).map((s) => s.trim()).filter(Boolean);
    const candNeigh = commaParts.find(
      (p) => p.length >= 3 && p.length <= 40 && !/^\d+$/.test(p) && !/^(?:brasil|mg|sp|rj|ba|es|pr|sc|rs|go|df|ce|pe)$/i.test(p) && !lookupCityOffline(p, null)
    );
    if (candNeigh) neighborhood = candNeigh;
  }

  let ip = null;
  const ipMatch = text.match(/\b(?:ip|client_ip|endereco_ip|ip_address)\s*[:=]?\s*((?:\d{1,3}\.){3}\d{1,3})\b/i);
  if (ipMatch) {
    ip = ipMatch[1].trim();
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

  return { cep, street, streetNumber, neighborhood, city, state, ip };
}

function hasAddressSignalFast(rawText) {
  const raw = String(rawText || '');
  if (/\[LOCALIZA[CÇ][AÃ]O\s+WHATSAPP\]|maps\.google\.|google\.[^/\s]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps/i.test(raw)) {
    return true;
  }
  const text = stripMessageMeta(raw);
  if (!text) return false;
  return /\b\d{5}\s*-?\s*\d{3}\b|\b(?:cep|rua|r\.|avenida|av\.|av\s+|alameda|al\.|travessa|tv\.|rodovia|rod\.|estrada|condom[ií]nio|loteamento|bairro|cidade|endere[çc]o|ponto\s+de\s+refer[eê]ncia)\b/i.test(text);
}

async function fetchJsonWithTimeout(url, timeoutMs = 2500, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', ...headers },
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

function isPublicIpv4(rawIp) {
  const parts = String(rawIp || '').trim().split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  if (nums[0] === 0 || nums[0] === 10 || nums[0] === 127) return false;
  if (nums[0] === 192 && nums[1] === 168) return false;
  if (nums[0] === 169 && nums[1] === 254) return false;
  if (nums[0] === 172 && nums[1] >= 16 && nums[1] <= 31) return false;
  return true;
}

async function lookupIpWithCache(rawIp, { allowNetwork = true, dbQuery = null } = {}) {
  const cleanIp = String(rawIp || '').trim();
  if (!isPublicIpv4(cleanIp)) return null;

  const cacheKey = `ip:${cleanIp}`;
  if (inMemoryCepCache.has(cacheKey)) {
    return inMemoryCepCache.get(cacheKey);
  }

  const dbHit = await readCacheFromDb(cacheKey, dbQuery);
  if (dbHit && Number.isFinite(Number(dbHit.lat)) && Number.isFinite(Number(dbHit.lng))) {
    const normalized = {
      cacheKey,
      city: dbHit.city || null,
      stateCode: dbHit.state || null,
      stateName: STATE_BY_REGION[dbHit.state]?.stateName || null,
      region: STATE_BY_REGION[dbHit.state]?.region || null,
      lat: Number(dbHit.lat),
      lng: Number(dbHit.lng),
      precision: 'ip',
      source: dbHit.source || 'ip_cache',
    };
    inMemoryCepCache.set(cacheKey, normalized);
    return normalized;
  }

  if (!allowNetwork) return null;

  const ipData = await fetchJsonWithTimeout(`https://ipwho.is/${encodeURIComponent(cleanIp)}`, 2000);
  if (!ipData || ipData.success === false || String(ipData.country_code || '').toUpperCase() !== 'BR') {
    return null;
  }
  const lat = Number(ipData.latitude);
  const lng = Number(ipData.longitude);
  const uf = String(ipData.region_code || '').toUpperCase();
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !STATE_BY_REGION[uf]) {
    return null;
  }

  const stateMeta = STATE_BY_REGION[uf];
  const resolved = {
    cacheKey,
    city: ipData.city || null,
    stateCode: uf,
    stateName: stateMeta.stateName,
    region: stateMeta.region,
    lat,
    lng,
    precision: 'ip',
    source: 'ipwhois',
  };
  inMemoryCepCache.set(cacheKey, resolved);
  await writeCacheToDb(resolved, dbQuery);
  return resolved;
}

function normalizeSimpleGeoText(val = '') {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanStreetForSearch(street = '') {
  let clean = String(street || '')
    .replace(/\s*(?:,|n[º°o\.]*|num(?:ero)?)\s*\d{1,6}[a-z]?\b.*$/i, '')
    .replace(/\s+\d{1,5}\s*$/i, '')
    .replace(/\b(?:km\s*\d+|casa\s*\w*|ap(?:to)?\.?\s*\d+|bloco\s*\w+)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const withoutPrefix = clean
    .replace(/^(?:Rua|R\.|R:|Avenida|Av\.|Av|Alameda|Al\.|Travessa|Tv\.|Estrada|Est\.|Rodovia|Rod\.|Pra[çc]a|P[çc]\.)\s+/i, '')
    .trim();
  return withoutPrefix.length >= 3 ? withoutPrefix : clean;
}

async function lookupStreetWithCache({
  street = '',
  streetNumber = null,
  neighborhood = null,
  city = null,
  stateCode = null,
  dddMeta = null,
  allowNetwork = true,
  dbQuery = null,
} = {}) {
  const streetCore = cleanStreetForSearch(street);
  if (!streetCore || streetCore.length < 3) return null;

  const targetUf = String(stateCode || dddMeta?.stateCode || '').toUpperCase();
  if (!targetUf || !STATE_BY_REGION[targetUf]) return null;

  const candCities = [];
  if (city) candCities.push(String(city).trim());
  if (dddMeta?.cityName && !candCities.some((c) => normalizeSimpleGeoText(c) === normalizeSimpleGeoText(dddMeta.cityName))) {
    candCities.push(dddMeta.cityName);
  }
  for (const metroCity of (METRO_CITIES_BY_DDD[dddMeta?.ddd] || []).slice(0, 3)) {
    if (!candCities.some((c) => normalizeSimpleGeoText(c) === normalizeSimpleGeoText(metroCity))) {
      candCities.push(metroCity);
    }
  }
  const searchCities = candCities.slice(0, 3);
  if (searchCities.length === 0) return null;

  const cacheKey = `street:${targetUf}:${normalizeSimpleGeoText(searchCities[0])}:${normalizeSimpleGeoText(streetCore)}:${streetNumber || ''}`;
  if (inMemoryCepCache.has(cacheKey)) {
    return inMemoryCepCache.get(cacheKey);
  }

  const dbHit = await readCacheFromDb(cacheKey, dbQuery);
  if (dbHit && Number.isFinite(Number(dbHit.lat)) && Number.isFinite(Number(dbHit.lng))) {
    const stateMeta = STATE_BY_REGION[dbHit.state || targetUf];
    const normalized = {
      cacheKey,
      cep: dbHit.cep || null,
      street: dbHit.street || street,
      neighborhood: dbHit.neighborhood || neighborhood || null,
      city: dbHit.city || searchCities[0],
      stateCode: dbHit.state || targetUf,
      stateName: stateMeta?.stateName || targetUf,
      region: stateMeta?.region || null,
      lat: Number(dbHit.lat),
      lng: Number(dbHit.lng),
      precision: 'street',
      source: dbHit.source || 'street_cache',
      hasExactCoords: true,
    };
    inMemoryCepCache.set(cacheKey, normalized);
    return normalized;
  }

  if (!allowNetwork) return null;

  let discoveredCep = null;
  let viaCepEntry = null;
  let matchedCity = city || null;

  // 1. ViaCEP reverse lookup: discover official CEP + neighborhood + city from Street name
  for (const candCity of searchCities) {
    const viaUrl = `https://viacep.com.br/ws/${encodeURIComponent(targetUf)}/${encodeURIComponent(candCity)}/${encodeURIComponent(streetCore)}/json/`;
    const list = await fetchJsonWithTimeout(viaUrl, 2500);
    if (Array.isArray(list) && list.length > 0) {
      const normNeigh = normalizeSimpleGeoText(neighborhood || '');
      viaCepEntry =
        (normNeigh && list.find((e) => normalizeSimpleGeoText(e?.bairro || '').includes(normNeigh))) ||
        list.find((e) => normalizeValidCep(e?.cep));
      if (viaCepEntry) {
        discoveredCep = normalizeValidCep(viaCepEntry.cep);
        matchedCity = viaCepEntry.localidade || candCity;
        break;
      }
    }
  }

  let cepHit = null;
  if (discoveredCep) {
    cepHit = await lookupCepWithCache(discoveredCep, { allowNetwork: true, dbQuery });
  }

  let lat = cepHit?.hasExactCoords ? cepHit.lat : null;
  let lng = cepHit?.hasExactCoords ? cepHit.lng : null;
  let hasExactCoords = Boolean(cepHit?.hasExactCoords);
  let source = cepHit?.source || (viaCepEntry ? 'viacep_street_to_cep' : null);

  // 2. If CEP coordinates aren't street-exact yet, resolve street coordinates via Nominatim OSM
  if (!hasExactCoords && (matchedCity || city)) {
    const queryStr = [street, neighborhood || viaCepEntry?.bairro, matchedCity || city, targetUf, 'Brasil']
      .filter(Boolean)
      .join(', ');
    const nomUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=br&q=${encodeURIComponent(queryStr)}`;
    const nomRes = await fetchJsonWithTimeout(nomUrl, 2500, { 'User-Agent': 'ZapFlowCRM-Geo/1.0' });
    if (Array.isArray(nomRes) && nomRes[0]) {
      const nLat = Number(nomRes[0].lat);
      const nLng = Number(nomRes[0].lon);
      if (Number.isFinite(nLat) && Number.isFinite(nLng)) {
        lat = nLat;
        lng = nLng;
        hasExactCoords = true;
        source = discoveredCep ? 'viacep_street_nominatim' : 'nominatim_street';
      }
    }
  }

  if (lat === null || lng === null) {
    if (cepHit && cepHit.lat != null && cepHit.lng != null) {
      lat = cepHit.lat;
      lng = cepHit.lng;
    } else {
      return null;
    }
  }

  const finalUf = cepHit?.stateCode || (viaCepEntry?.uf ? String(viaCepEntry.uf).toUpperCase() : targetUf);
  const stateMeta = STATE_BY_REGION[finalUf] || STATE_BY_REGION[targetUf];
  const resolved = {
    cacheKey,
    cep: cepHit?.cep || formatCep(discoveredCep) || null,
    street: viaCepEntry?.logradouro ? (streetNumber ? `${viaCepEntry.logradouro}, ${streetNumber}` : street) : street,
    neighborhood: neighborhood || cepHit?.neighborhood || viaCepEntry?.bairro || null,
    city: cepHit?.city || viaCepEntry?.localidade || matchedCity || city || searchCities[0],
    stateCode: finalUf,
    stateName: stateMeta?.stateName || finalUf,
    region: stateMeta?.region || null,
    lat,
    lng,
    precision: 'street',
    source: source || 'street_lookup',
    hasExactCoords,
  };

  inMemoryCepCache.set(cacheKey, resolved);
  await writeCacheToDb(resolved, dbQuery);
  return resolved;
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
  ip = null,
  allowNetwork = true,
  dbQuery = null,
} = {}) {
  const ddd = normalizePhoneDdd(phone);
  const dddMeta = ddd ? { ...DDD_METADATA[ddd], ddd } : null;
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

  const rawCombinedForGps = [order?.customer_notes, order?.delivery_address, sheet?.delivery_address, notes, messagesText].filter(Boolean).join('\n');
  let gpsSignals = extractGpsAndMapsSignals(rawCombinedForGps);
  if (!gpsSignals.hasCoords && gpsSignals.shortUrl && allowNetwork) {
    const expanded = await resolveShortMapsUrl(gpsSignals.shortUrl, 2500);
    if (expanded) gpsSignals = expanded;
  }

  const textSignals = extractAddressSignalsFromText(
    [order?.customer_notes, order?.delivery_address, sheet?.delivery_address, notesGeo.address, messagesText, gpsSignals.placeQuery].filter(Boolean).join('\n')
  );

  const sheetCep = normalizeValidCep(sheet?.delivery_cep || sheet?.cep || sheet?.sheet_data?.delivery_cep);
  const orderCep = normalizeValidCep(order?.delivery_cep || order?.cep);
  const candidateCep = orderCep || sheetCep || textSignals.cep;

  const candidateStreet =
    (order?.delivery_address && String(order.delivery_address).trim()) ||
    (sheet?.delivery_address && String(sheet.delivery_address).trim()) ||
    (notesGeo.address && String(notesGeo.address).trim()) ||
    textSignals.street ||
    gpsSignals.placeQuery ||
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

  const candidateIp = ip || textSignals.ip || notesGeo.ip || null;

  if (gpsSignals.hasCoords) {
    const rev = await reverseGeocodeCoordsWithCache(gpsSignals.lat, gpsSignals.lng, { allowNetwork, dbQuery });
    best = {
      lat: gpsSignals.lat,
      lng: gpsSignals.lng,
      precision: 'gps',
      city: rev?.city || validCityHit?.city || best.city,
      stateCode: rev?.stateCode || validCityHit?.stateCode || best.stateCode,
      stateName: rev?.stateName || validCityHit?.stateName || best.stateName,
      region: rev?.region || validCityHit?.region || best.region,
      cep: formatCep(rev?.cep || candidateCep) || null,
      neighborhood: rev?.neighborhood || candidateNeighborhood,
      street: candidateStreet || rev?.street || null,
      source: gpsSignals.source || 'google_maps_gps',
      ddd,
    };
  } else if (notesGeo.hasExactCoords) {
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
      let enrichedLat = cepHit.lat;
      let enrichedLng = cepHit.lng;
      let enrichedExact = cepHit.hasExactCoords;
      let enrichedSource = cepHit.source || 'cep_lookup';

      if (finalStreet && !enrichedExact && allowNetwork) {
        const streetCoords = await lookupStreetWithCache({
          street: finalStreet,
          streetNumber: textSignals.streetNumber,
          neighborhood: candidateNeighborhood || cepHit.neighborhood,
          city: cepHit.city || validCityHit?.city,
          stateCode: cepHit.stateCode || validCityHit?.stateCode,
          dddMeta,
          allowNetwork,
          dbQuery,
        });
        if (streetCoords?.hasExactCoords && streetCoords.lat != null && streetCoords.lng != null) {
          enrichedLat = streetCoords.lat;
          enrichedLng = streetCoords.lng;
          enrichedExact = true;
          enrichedSource = streetCoords.source || enrichedSource;
        }
      }

      const finalPrecision = finalStreet ? 'street' : 'cep';
      const spread = applyDeterministicSpread(
        enrichedLat,
        enrichedLng,
        conversationId || candidateCep,
        enrichedExact ? 'street' : 'cep'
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
        source: enrichedSource,
        ddd,
      };
    }
  } else if (candidateStreet) {
    // Customer sent street name without CEP: resolve official CEP + exact street coordinates when possible
    const streetHit = await lookupStreetWithCache({
      street: candidateStreet,
      streetNumber: textSignals.streetNumber,
      neighborhood: candidateNeighborhood,
      city: validCityHit?.city || null,
      stateCode: validCityHit?.stateCode || textSignals.state || dddMeta?.stateCode || null,
      dddMeta,
      allowNetwork,
      dbQuery,
    });
    if (streetHit && streetHit.lat != null && streetHit.lng != null) {
      const spread = applyDeterministicSpread(
        streetHit.lat,
        streetHit.lng,
        conversationId || candidateStreet,
        streetHit.hasExactCoords ? 'street' : 'city'
      );
      best = {
        lat: spread.lat,
        lng: spread.lng,
        precision: 'street',
        city: streetHit.city || validCityHit?.city || best.city,
        stateCode: streetHit.stateCode || validCityHit?.stateCode || best.stateCode,
        stateName: streetHit.stateName || validCityHit?.stateName || best.stateName,
        region: streetHit.region || validCityHit?.region || best.region,
        cep: streetHit.cep || null,
        neighborhood: candidateNeighborhood || streetHit.neighborhood || null,
        street: streetHit.street || candidateStreet,
        source: streetHit.source || 'street_lookup',
        ddd,
      };
    } else if (validCityHit) {
      const spread = applyDeterministicSpread(validCityHit.lat, validCityHit.lng, conversationId || validCityHit.city, 'city');
      best = {
        lat: spread.lat,
        lng: spread.lng,
        precision: 'street',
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
    } else if (dddMeta) {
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
  } else if (validCityHit) {
    const finalPrecision = candidateNeighborhood ? 'neighborhood' : 'city';
    const spread = applyDeterministicSpread(
      validCityHit.lat,
      validCityHit.lng,
      conversationId || candidateNeighborhood || validCityHit.city,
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
      street: null,
      source: candidateNeighborhood ? 'neighborhood_city_lookup' : 'city_lookup',
      ddd,
    };
  } else if (candidateIp) {
    const ipHit = await lookupIpWithCache(candidateIp, { allowNetwork, dbQuery });
    if (ipHit && ipHit.lat != null && ipHit.lng != null) {
      const spread = applyDeterministicSpread(ipHit.lat, ipHit.lng, conversationId || candidateIp, 'city');
      best = {
        lat: spread.lat,
        lng: spread.lng,
        precision: 'ip',
        city: ipHit.city || best.city,
        stateCode: ipHit.stateCode || best.stateCode,
        stateName: ipHit.stateName || best.stateName,
        region: ipHit.region || best.region,
        cep: null,
        neighborhood: null,
        street: null,
        source: ipHit.source || 'ip_lookup',
        ddd,
      };
    }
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

async function maybeUpgradeFromInboundMessage({ conversationId, companyId = 'default', text, phone = null, ip = null } = {}) {
  if (!conversationId || (!hasAddressSignalFast(text) && !ip)) return null;
  let combinedMessages = preserveGeoText(text);
  try {
    const { query: dbQuery } = require('../../src/infrastructure/config/database');
    const recentRes = await dbQuery(
      `SELECT content FROM messages
       WHERE conversation_id = $1 AND content IS NOT NULL
       ORDER BY COALESCE(timestamp, created_at) DESC, id DESC
       LIMIT 10`,
      [Number(conversationId) || conversationId]
    );
    const prevTexts = (recentRes?.rows || []).map((r) => preserveGeoText(r.content)).filter(Boolean);
    if (prevTexts.length > 0) {
      combinedMessages = [combinedMessages, ...prevTexts].filter(Boolean).join('\n');
    }
  } catch (_) {}
  return resolveAndPersistConversationGeo(conversationId, companyId, {
    phone,
    ip,
    messagesText: combinedMessages,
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
         AND m.content IS NOT NULL
         AND (
           COALESCE(m.from_me, false) = false
           OR m.content ~* '(dados para entrega|ficha|cep|\\m(rua|avenida|av\\.|rodovia|estrada)\\M)'
         )
         AND (
           m.content ~* '\\d{5}\\s*-?\\s*\\d{3}'
           OR m.content ~* '\\m(cep|rua|avenida|av\\.|alameda|travessa|rodovia|estrada|bairro|endere[cç]o|cidade|refer[eê]ncia)\\M'
           OR m.content ~* '(maps\\.google\\.|google\\.[^/\\s]+/maps|maps\\.app\\.goo\\.gl|goo\\.gl/maps|LOCALIZA[CÇ][AÃ]O\\s+WHATSAPP)'
         )
       ORDER BY m.conversation_id, COALESCE(m.timestamp, m.created_at) DESC, m.id DESC`,
      params
    );
    for (const m of msgRes?.rows || []) {
      const cid = Number(m.conversation_id);
      const list = msgsByConv.get(cid) || [];
      if (list.length < 15) {
        list.push(preserveGeoText(m.content));
        msgsByConv.set(cid, list);
      }
    }
  } catch (_) {}

  const byPrecision = { gps: 0, street: 0, cep: 0, neighborhood: 0, city: 0, ip: 0, ddd: 0, unmapped: 0 };
  let upgradedCount = 0;

  const processRow = async (row) => {
    const cid = Number(row.id);
    const messagesText = (msgsByConv.get(cid) || []).join('\n');
    const hasRichText = Boolean(messagesText || sheetsByConv.get(cid) || ordersByConv.get(cid) || row.notes);
    const resolved = await resolveCustomerGeo({
      conversationId: cid,
      phone: row.resolved_phone,
      notes: row.notes,
      sheet: sheetsByConv.get(cid) || null,
      order: ordersByConv.get(cid) || null,
      messagesText,
      allowNetwork: allowNetwork && hasRichText,
      dbQuery: queryFn,
    });

    if (resolved.precision === 'gps') byPrecision.gps += 1;
    else if (resolved.precision === 'street') byPrecision.street += 1;
    else if (resolved.precision === 'cep') byPrecision.cep += 1;
    else if (resolved.precision === 'neighborhood') byPrecision.neighborhood += 1;
    else if (resolved.precision === 'city') byPrecision.city += 1;
    else if (resolved.precision === 'ip') byPrecision.ip += 1;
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
  };

  const batchSize = allowNetwork ? 8 : 50;
  for (let idx = 0; idx < conversations.length; idx += batchSize) {
    await Promise.all(conversations.slice(idx, idx + batchSize).map((row) => processRow(row)));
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
  preserveGeoText,
  extractGpsAndMapsSignals,
  resolveShortMapsUrl,
  reverseGeocodeCoordsWithCache,
  normalizeValidCep,
  formatCep,
  hasAddressSignalFast,
  extractAddressSignalsFromText,
  lookupCepWithCache,
  lookupStreetWithCache,
  lookupIpWithCache,
  resolveCustomerGeo,
  resolveAndPersistConversationGeo,
  maybeUpgradeFromInboundMessage,
  backfillAllConversationsGeo,
};

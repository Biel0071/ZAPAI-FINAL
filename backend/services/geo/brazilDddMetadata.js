'use strict';

const DDD_METADATA = {
  '11': { stateCode: 'SP', stateName: 'São Paulo', cityName: 'São Paulo', region: 'Sudeste', lat: -23.55, lng: -46.63 },
  '12': { stateCode: 'SP', stateName: 'São Paulo', cityName: 'São José dos Campos', region: 'Sudeste', lat: -23.18, lng: -45.88 },
  '13': { stateCode: 'SP', stateName: 'São Paulo', cityName: 'Santos', region: 'Sudeste', lat: -23.96, lng: -46.33 },
  '14': { stateCode: 'SP', stateName: 'São Paulo', cityName: 'Bauru', region: 'Sudeste', lat: -22.31, lng: -49.06 },
  '15': { stateCode: 'SP', stateName: 'São Paulo', cityName: 'Sorocaba', region: 'Sudeste', lat: -23.5, lng: -47.46 },
  '16': { stateCode: 'SP', stateName: 'São Paulo', cityName: 'Ribeirão Preto', region: 'Sudeste', lat: -21.17, lng: -47.81 },
  '17': { stateCode: 'SP', stateName: 'São Paulo', cityName: 'São José do Rio Preto', region: 'Sudeste', lat: -20.81, lng: -49.38 },
  '18': { stateCode: 'SP', stateName: 'São Paulo', cityName: 'Presidente Prudente', region: 'Sudeste', lat: -22.12, lng: -51.39 },
  '19': { stateCode: 'SP', stateName: 'São Paulo', cityName: 'Campinas', region: 'Sudeste', lat: -22.9, lng: -47.06 },
  '21': { stateCode: 'RJ', stateName: 'Rio de Janeiro', cityName: 'Rio de Janeiro', region: 'Sudeste', lat: -22.91, lng: -43.17 },
  '22': { stateCode: 'RJ', stateName: 'Rio de Janeiro', cityName: 'Campos dos Goytacazes', region: 'Sudeste', lat: -21.76, lng: -41.32 },
  '24': { stateCode: 'RJ', stateName: 'Rio de Janeiro', cityName: 'Volta Redonda', region: 'Sudeste', lat: -22.52, lng: -44.1 },
  '27': { stateCode: 'ES', stateName: 'Espírito Santo', cityName: 'Vitória', region: 'Sudeste', lat: -20.32, lng: -40.34 },
  '28': { stateCode: 'ES', stateName: 'Espírito Santo', cityName: 'Cachoeiro de Itapemirim', region: 'Sudeste', lat: -20.85, lng: -41.11 },
  '31': { stateCode: 'MG', stateName: 'Minas Gerais', cityName: 'Belo Horizonte', region: 'Sudeste', lat: -19.92, lng: -43.94 },
  '32': { stateCode: 'MG', stateName: 'Minas Gerais', cityName: 'Juiz de Fora', region: 'Sudeste', lat: -21.76, lng: -43.35 },
  '33': { stateCode: 'MG', stateName: 'Minas Gerais', cityName: 'Governador Valadares', region: 'Sudeste', lat: -18.85, lng: -41.95 },
  '34': { stateCode: 'MG', stateName: 'Minas Gerais', cityName: 'Uberlândia', region: 'Sudeste', lat: -18.91, lng: -48.27 },
  '35': { stateCode: 'MG', stateName: 'Minas Gerais', cityName: 'Poços de Caldas', region: 'Sudeste', lat: -21.79, lng: -46.56 },
  '37': { stateCode: 'MG', stateName: 'Minas Gerais', cityName: 'Divinópolis', region: 'Sudeste', lat: -20.14, lng: -44.88 },
  '38': { stateCode: 'MG', stateName: 'Minas Gerais', cityName: 'Montes Claros', region: 'Sudeste', lat: -16.73, lng: -43.86 },
  '41': { stateCode: 'PR', stateName: 'Paraná', cityName: 'Curitiba', region: 'Sul', lat: -25.43, lng: -49.27 },
  '42': { stateCode: 'PR', stateName: 'Paraná', cityName: 'Ponta Grossa', region: 'Sul', lat: -25.1, lng: -50.16 },
  '43': { stateCode: 'PR', stateName: 'Paraná', cityName: 'Londrina', region: 'Sul', lat: -23.3, lng: -51.17 },
  '44': { stateCode: 'PR', stateName: 'Paraná', cityName: 'Maringá', region: 'Sul', lat: -23.42, lng: -51.93 },
  '45': { stateCode: 'PR', stateName: 'Paraná', cityName: 'Cascavel', region: 'Sul', lat: -24.95, lng: -53.46 },
  '46': { stateCode: 'PR', stateName: 'Paraná', cityName: 'Pato Branco', region: 'Sul', lat: -26.23, lng: -52.67 },
  '47': { stateCode: 'SC', stateName: 'Santa Catarina', cityName: 'Joinville', region: 'Sul', lat: -26.3, lng: -48.85 },
  '48': { stateCode: 'SC', stateName: 'Santa Catarina', cityName: 'Florianópolis', region: 'Sul', lat: -27.59, lng: -48.55 },
  '49': { stateCode: 'SC', stateName: 'Santa Catarina', cityName: 'Chapecó', region: 'Sul', lat: -27.1, lng: -52.61 },
  '51': { stateCode: 'RS', stateName: 'Rio Grande do Sul', cityName: 'Porto Alegre', region: 'Sul', lat: -30.03, lng: -51.23 },
  '53': { stateCode: 'RS', stateName: 'Rio Grande do Sul', cityName: 'Pelotas', region: 'Sul', lat: -31.77, lng: -52.34 },
  '54': { stateCode: 'RS', stateName: 'Rio Grande do Sul', cityName: 'Caxias do Sul', region: 'Sul', lat: -29.17, lng: -51.18 },
  '55': { stateCode: 'RS', stateName: 'Rio Grande do Sul', cityName: 'Santa Maria', region: 'Sul', lat: -29.69, lng: -53.8 },
  '61': { stateCode: 'DF', stateName: 'Distrito Federal', cityName: 'Brasília', region: 'Centro-Oeste', lat: -15.79, lng: -47.88 },
  '62': { stateCode: 'GO', stateName: 'Goiás', cityName: 'Goiânia', region: 'Centro-Oeste', lat: -16.68, lng: -49.25 },
  '63': { stateCode: 'TO', stateName: 'Tocantins', cityName: 'Palmas', region: 'Norte', lat: -10.18, lng: -48.33 },
  '64': { stateCode: 'GO', stateName: 'Goiás', cityName: 'Rio Verde', region: 'Centro-Oeste', lat: -17.79, lng: -50.92 },
  '65': { stateCode: 'MT', stateName: 'Mato Grosso', cityName: 'Cuiabá', region: 'Centro-Oeste', lat: -15.6, lng: -56.1 },
  '66': { stateCode: 'MT', stateName: 'Mato Grosso', cityName: 'Rondonópolis', region: 'Centro-Oeste', lat: -16.47, lng: -54.64 },
  '67': { stateCode: 'MS', stateName: 'Mato Grosso do Sul', cityName: 'Campo Grande', region: 'Centro-Oeste', lat: -20.47, lng: -54.62 },
  '68': { stateCode: 'AC', stateName: 'Acre', cityName: 'Rio Branco', region: 'Norte', lat: -9.97, lng: -67.81 },
  '69': { stateCode: 'RO', stateName: 'Rondônia', cityName: 'Porto Velho', region: 'Norte', lat: -8.76, lng: -63.9 },
  '71': { stateCode: 'BA', stateName: 'Bahia', cityName: 'Salvador', region: 'Nordeste', lat: -12.97, lng: -38.5 },
  '73': { stateCode: 'BA', stateName: 'Bahia', cityName: 'Ilhéus', region: 'Nordeste', lat: -14.79, lng: -39.04 },
  '74': { stateCode: 'BA', stateName: 'Bahia', cityName: 'Juazeiro', region: 'Nordeste', lat: -9.42, lng: -40.5 },
  '75': { stateCode: 'BA', stateName: 'Bahia', cityName: 'Feira de Santana', region: 'Nordeste', lat: -12.26, lng: -38.96 },
  '77': { stateCode: 'BA', stateName: 'Bahia', cityName: 'Vitória da Conquista', region: 'Nordeste', lat: -14.86, lng: -40.84 },
  '79': { stateCode: 'SE', stateName: 'Sergipe', cityName: 'Aracaju', region: 'Nordeste', lat: -10.91, lng: -37.07 },
  '81': { stateCode: 'PE', stateName: 'Pernambuco', cityName: 'Recife', region: 'Nordeste', lat: -8.05, lng: -34.88 },
  '82': { stateCode: 'AL', stateName: 'Alagoas', cityName: 'Maceió', region: 'Nordeste', lat: -9.65, lng: -35.71 },
  '83': { stateCode: 'PB', stateName: 'Paraíba', cityName: 'João Pessoa', region: 'Nordeste', lat: -7.12, lng: -34.86 },
  '84': { stateCode: 'RN', stateName: 'Rio Grande do Norte', cityName: 'Natal', region: 'Nordeste', lat: -5.79, lng: -35.21 },
  '85': { stateCode: 'CE', stateName: 'Ceará', cityName: 'Fortaleza', region: 'Nordeste', lat: -3.73, lng: -38.52 },
  '86': { stateCode: 'PI', stateName: 'Piauí', cityName: 'Teresina', region: 'Nordeste', lat: -5.09, lng: -42.8 },
  '87': { stateCode: 'PE', stateName: 'Pernambuco', cityName: 'Caruaru', region: 'Nordeste', lat: -8.28, lng: -35.97 },
  '88': { stateCode: 'CE', stateName: 'Ceará', cityName: 'Juazeiro do Norte', region: 'Nordeste', lat: -7.21, lng: -39.31 },
  '89': { stateCode: 'PI', stateName: 'Piauí', cityName: 'Picos', region: 'Nordeste', lat: -7.08, lng: -41.47 },
  '91': { stateCode: 'PA', stateName: 'Pará', cityName: 'Belém', region: 'Norte', lat: -1.45, lng: -48.49 },
  '92': { stateCode: 'AM', stateName: 'Amazonas', cityName: 'Manaus', region: 'Norte', lat: -3.1, lng: -60.02 },
  '93': { stateCode: 'PA', stateName: 'Pará', cityName: 'Santarém', region: 'Norte', lat: -2.44, lng: -54.71 },
  '94': { stateCode: 'PA', stateName: 'Pará', cityName: 'Marabá', region: 'Norte', lat: -5.37, lng: -49.12 },
  '95': { stateCode: 'RR', stateName: 'Roraima', cityName: 'Boa Vista', region: 'Norte', lat: 2.82, lng: -60.67 },
  '96': { stateCode: 'AP', stateName: 'Amapá', cityName: 'Macapá', region: 'Norte', lat: 0.03, lng: -51.05 },
  '97': { stateCode: 'AM', stateName: 'Amazonas', cityName: 'Tefé', region: 'Norte', lat: -3.35, lng: -64.71 },
  '98': { stateCode: 'MA', stateName: 'Maranhão', cityName: 'São Luís', region: 'Nordeste', lat: -2.53, lng: -44.3 },
  '99': { stateCode: 'MA', stateName: 'Maranhão', cityName: 'Imperatriz', region: 'Nordeste', lat: -5.53, lng: -47.49 },
};

const REGION_COORDINATES = {
  Norte: { lat: -3.9, lng: -61.5 },
  Nordeste: { lat: -9.6, lng: -38.5 },
  Sudeste: { lat: -21.2, lng: -44.5 },
  Sul: { lat: -27.6, lng: -51.0 },
  'Centro-Oeste': { lat: -15.6, lng: -54.3 },
};

function normalizePhoneDdd(phone) {
  const raw = String(phone || '').trim().toLowerCase();
  if (!raw || raw.includes('@lid') || raw.includes('@g.us') || raw.includes('@broadcast') || raw.includes('@newsletter')) {
    return null;
  }
  const cleanBeforeDevice = raw.split('@')[0].split(':')[0];
  const digits = cleanBeforeDevice.replace(/\D/g, '');
  if (!digits) return null;

  let local = '';
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    local = digits.slice(2);
  } else if (!digits.startsWith('55') && (digits.length === 10 || digits.length === 11)) {
    local = digits;
  } else {
    return null;
  }

  const ddd = local.slice(0, 2);
  return DDD_METADATA[ddd] ? ddd : null;
}

function parseNotesGeo(notes) {
  const text = String(notes || '');
  let lat = null;
  let lng = null;
  let hasExactCoords = false;
  let address = '';

  if (text) {
    const coordsMatch = text.match(/Coordenadas:\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i);
    if (coordsMatch) {
      const parsedLat = parseFloat(coordsMatch[1]);
      const parsedLng = parseFloat(coordsMatch[2]);
      if (Number.isFinite(parsedLat) && Number.isFinite(parsedLng) && Math.abs(parsedLat) <= 90 && Math.abs(parsedLng) <= 180) {
        lat = parsedLat;
        lng = parsedLng;
        hasExactCoords = true;
      }
    }

    const addressMatch = text.match(/Endere[çc]o de Entrega:\s*(.+)/i);
    if (addressMatch) {
      address = addressMatch[1].trim();
    }
  }

  return { lat, lng, hasExactCoords, address };
}

function isLeadClosed(conv = {}) {
  const stage = String(conv.funnel_stage || conv.funnelStage || '').toLowerCase();
  const tags = (Array.isArray(conv.tags) ? conv.tags : []).map((t) => String(t || '').toLowerCase());
  return (
    ['closed', 'fechado', 'venda', 'ganho', 'won'].includes(stage) ||
    tags.some((t) => t.includes('venda') || t.includes('fechado') || t.includes('fechamento') || t.includes('ganho') || t.includes('convertido'))
  );
}

function isLeadInDecision(conv = {}) {
  if (isLeadClosed(conv)) return false;
  const stage = String(conv.funnel_stage || conv.funnelStage || '').toLowerCase();
  const tags = (Array.isArray(conv.tags) ? conv.tags : []).map((t) => String(t || '').toLowerCase());
  return (
    ['hot', 'negotiation', 'negociacao', 'decisao', 'quente', 'lead_quente', 'proposta'].includes(stage) ||
    tags.some((t) => t.includes('negoc') || t.includes('quente') || t.includes('decis') || t.includes('proposta') || t.includes('orcamento'))
  );
}

function classifyLeadTemperature(conv = {}) {
  const recorded = String(conv.lead_temperature || conv.leadTemperature || '').toLowerCase();
  const stage = String(conv.funnel_stage || conv.funnelStage || '').toLowerCase();
  const tags = (Array.isArray(conv.tags) ? conv.tags : []).map((t) => String(t || '').toLowerCase());
  const values = [recorded, stage, ...tags];

  if (
    values.some((v) => ['hot', 'quente', 'closed', 'fechado', 'negotiation', 'negociacao', 'decisao', 'proposta'].includes(v)) ||
    tags.some((t) => t.includes('quente') || t.includes('venda') || t.includes('fech') || t.includes('negoc'))
  ) {
    return 'hot';
  }
  if (
    values.some((v) => ['warm', 'morno', 'qualificacao', 'atendimento', 'engaged', 'lead_qualificado'].includes(v)) ||
    tags.some((t) => t.includes('morno') || t.includes('orc') || t.includes('prosp'))
  ) {
    return 'warm';
  }
  return 'cold';
}

module.exports = {
  DDD_METADATA,
  REGION_COORDINATES,
  normalizePhoneDdd,
  parseNotesGeo,
  isLeadClosed,
  isLeadInDecision,
  classifyLeadTemperature,
};

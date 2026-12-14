'use strict';

const { DDD_METADATA } = require('./brazilDddMetadata');

const STATE_BY_REGION = {};
for (const entry of Object.values(DDD_METADATA)) {
  if (entry?.stateCode && !STATE_BY_REGION[entry.stateCode]) {
    STATE_BY_REGION[entry.stateCode] = {
      stateCode: entry.stateCode,
      stateName: entry.stateName,
      region: entry.region,
      lat: entry.lat,
      lng: entry.lng,
    };
  }
}

const BRAZIL_CITY_COORDS = [
  // Minas Gerais
  { city: 'Belo Horizonte', state: 'MG', lat: -19.9167, lng: -43.9345 },
  { city: 'Nova Lima', state: 'MG', lat: -19.9856, lng: -43.8469 },
  { city: 'Contagem', state: 'MG', lat: -19.9319, lng: -44.0539 },
  { city: 'Betim', state: 'MG', lat: -19.9678, lng: -44.1983 },
  { city: 'Ribeirão das Neves', state: 'MG', lat: -19.7669, lng: -44.0869 },
  { city: 'Santa Luzia', state: 'MG', lat: -19.7697, lng: -43.8514 },
  { city: 'Sabará', state: 'MG', lat: -19.8861, lng: -43.8069 },
  { city: 'Ibirité', state: 'MG', lat: -20.0219, lng: -44.0589 },
  { city: 'Vespasiano', state: 'MG', lat: -19.6919, lng: -43.9233 },
  { city: 'Lagoa Santa', state: 'MG', lat: -19.6272, lng: -43.8897 },
  { city: 'Pedro Leopoldo', state: 'MG', lat: -19.6181, lng: -44.0431 },
  { city: 'Esmeraldas', state: 'MG', lat: -19.7625, lng: -44.3139 },
  { city: 'Brumadinho', state: 'MG', lat: -20.1436, lng: -44.1997 },
  { city: 'Ouro Preto', state: 'MG', lat: -20.3856, lng: -43.5036 },
  { city: 'Mariana', state: 'MG', lat: -20.3778, lng: -43.4161 },
  { city: 'Itabirito', state: 'MG', lat: -20.2533, lng: -43.8014 },
  { city: 'Congonhas', state: 'MG', lat: -20.4997, lng: -43.8578 },
  { city: 'Conselheiro Lafaiete', state: 'MG', lat: -20.6597, lng: -43.7856 },
  { city: 'Barbacena', state: 'MG', lat: -21.2258, lng: -43.7736 },
  { city: 'São João del-Rei', state: 'MG', lat: -21.1356, lng: -44.2617 },
  { city: 'Juiz de Fora', state: 'MG', lat: -21.7642, lng: -43.3503 },
  { city: 'Muriaé', state: 'MG', lat: -21.1306, lng: -42.3664 },
  { city: 'Ubá', state: 'MG', lat: -21.12, lng: -42.9428 },
  { city: 'Viçosa', state: 'MG', lat: -20.7544, lng: -42.8819 },
  { city: 'Sete Lagoas', state: 'MG', lat: -19.4658, lng: -44.2467 },
  { city: 'Divinópolis', state: 'MG', lat: -20.1389, lng: -44.8839 },
  { city: 'Itaúna', state: 'MG', lat: -20.0753, lng: -44.5764 },
  { city: 'Pará de Minas', state: 'MG', lat: -19.8603, lng: -44.6083 },
  { city: 'Nova Serrana', state: 'MG', lat: -19.8761, lng: -44.9839 },
  { city: 'Formiga', state: 'MG', lat: -20.4644, lng: -45.4264 },
  { city: 'Uberlândia', state: 'MG', lat: -18.9186, lng: -48.2772 },
  { city: 'Uberaba', state: 'MG', lat: -19.7483, lng: -47.9319 },
  { city: 'Araguari', state: 'MG', lat: -18.6472, lng: -48.1869 },
  { city: 'Patos de Minas', state: 'MG', lat: -18.5789, lng: -46.5181 },
  { city: 'Montes Claros', state: 'MG', lat: -16.7347, lng: -43.8619 },
  { city: 'Ipatinga', state: 'MG', lat: -19.4683, lng: -42.5367 },
  { city: 'Coronel Fabriciano', state: 'MG', lat: -19.5186, lng: -42.6289 },
  { city: 'Timóteo', state: 'MG', lat: -19.5825, lng: -42.6439 },
  { city: 'Governador Valadares', state: 'MG', lat: -18.8511, lng: -41.9494 },
  { city: 'Teófilo Otoni', state: 'MG', lat: -17.8575, lng: -41.5053 },
  { city: 'Poços de Caldas', state: 'MG', lat: -21.7878, lng: -46.5614 },
  { city: 'Pouso Alegre', state: 'MG', lat: -22.23, lng: -45.9364 },
  { city: 'Varginha', state: 'MG', lat: -21.5514, lng: -45.4303 },
  { city: 'Passos', state: 'MG', lat: -20.7189, lng: -46.6097 },
  { city: 'Lavras', state: 'MG', lat: -21.2453, lng: -45.0 },
  { city: 'Itajubá', state: 'MG', lat: -22.4256, lng: -45.4528 },
  // São Paulo
  { city: 'São Paulo', state: 'SP', lat: -23.5505, lng: -46.6333 },
  { city: 'Guarulhos', state: 'SP', lat: -23.4538, lng: -46.5333 },
  { city: 'Campinas', state: 'SP', lat: -22.9099, lng: -47.0626 },
  { city: 'São Bernardo do Campo', state: 'SP', lat: -23.6914, lng: -46.5646 },
  { city: 'Santo André', state: 'SP', lat: -23.6737, lng: -46.5432 },
  { city: 'Osasco', state: 'SP', lat: -23.5325, lng: -46.7917 },
  { city: 'São José dos Campos', state: 'SP', lat: -23.2237, lng: -45.9009 },
  { city: 'Ribeirão Preto', state: 'SP', lat: -21.1704, lng: -47.8103 },
  { city: 'Sorocaba', state: 'SP', lat: -23.5015, lng: -47.4526 },
  { city: 'Mauá', state: 'SP', lat: -23.6678, lng: -46.4614 },
  { city: 'São José do Rio Preto', state: 'SP', lat: -20.8113, lng: -49.3758 },
  { city: 'Mogi das Cruzes', state: 'SP', lat: -23.5228, lng: -46.1883 },
  { city: 'Santos', state: 'SP', lat: -23.9608, lng: -46.3336 },
  { city: 'Diadema', state: 'SP', lat: -23.6861, lng: -46.6208 },
  { city: 'Jundiaí', state: 'SP', lat: -23.1857, lng: -46.8978 },
  { city: 'Piracicaba', state: 'SP', lat: -22.7338, lng: -47.6476 },
  { city: 'Carapicuíba', state: 'SP', lat: -23.5225, lng: -46.8358 },
  { city: 'Bauru', state: 'SP', lat: -22.3145, lng: -49.0587 },
  { city: 'Itaquaquecetuba', state: 'SP', lat: -23.4864, lng: -46.3489 },
  { city: 'São Vicente', state: 'SP', lat: -23.9631, lng: -46.3919 },
  { city: 'Franca', state: 'SP', lat: -20.5386, lng: -47.4008 },
  { city: 'Praia Grande', state: 'SP', lat: -24.0058, lng: -46.4028 },
  { city: 'Guarujá', state: 'SP', lat: -23.9936, lng: -46.2564 },
  { city: 'Taubaté', state: 'SP', lat: -23.0264, lng: -45.5553 },
  { city: 'Limeira', state: 'SP', lat: -22.5647, lng: -47.4017 },
  { city: 'Suzano', state: 'SP', lat: -23.5425, lng: -46.3108 },
  { city: 'Taboão da Serra', state: 'SP', lat: -23.6097, lng: -46.7528 },
  { city: 'Sumaré', state: 'SP', lat: -22.8219, lng: -47.2669 },
  { city: 'Barueri', state: 'SP', lat: -23.5111, lng: -46.8764 },
  { city: 'Embu das Artes', state: 'SP', lat: -23.6489, lng: -46.8522 },
  { city: 'Cotia', state: 'SP', lat: -23.6039, lng: -46.9189 },
  { city: 'Indaiatuba', state: 'SP', lat: -23.0903, lng: -47.2181 },
  { city: 'Americana', state: 'SP', lat: -22.7392, lng: -47.3314 },
  { city: 'Araraquara', state: 'SP', lat: -21.7944, lng: -48.1756 },
  { city: 'Marília', state: 'SP', lat: -22.2139, lng: -49.9458 },
  { city: 'Presidente Prudente', state: 'SP', lat: -22.1256, lng: -51.3889 },
  { city: 'Araçatuba', state: 'SP', lat: -21.2089, lng: -50.4328 },
  { city: 'Itu', state: 'SP', lat: -23.2642, lng: -47.2992 },
  { city: 'Jacareí', state: 'SP', lat: -23.3053, lng: -45.9658 },
  { city: 'Hortolândia', state: 'SP', lat: -22.8583, lng: -47.22 },
  { city: 'São Carlos', state: 'SP', lat: -22.0175, lng: -47.8908 },
  { city: 'Rio Claro', state: 'SP', lat: -22.4114, lng: -47.5614 },
  // Rio de Janeiro
  { city: 'Rio de Janeiro', state: 'RJ', lat: -22.9068, lng: -43.1729 },
  { city: 'São Gonçalo', state: 'RJ', lat: -22.8269, lng: -43.0539 },
  { city: 'Duque de Caxias', state: 'RJ', lat: -22.7856, lng: -43.3117 },
  { city: 'Nova Iguaçu', state: 'RJ', lat: -22.7592, lng: -43.4511 },
  { city: 'Niterói', state: 'RJ', lat: -22.8833, lng: -43.1036 },
  { city: 'Belford Roxo', state: 'RJ', lat: -22.7642, lng: -43.3997 },
  { city: 'Campos dos Goytacazes', state: 'RJ', lat: -21.7523, lng: -41.3304 },
  { city: 'São João de Meriti', state: 'RJ', lat: -22.8058, lng: -43.3722 },
  { city: 'Petrópolis', state: 'RJ', lat: -22.505, lng: -43.1786 },
  { city: 'Volta Redonda', state: 'RJ', lat: -22.5231, lng: -44.1042 },
  { city: 'Magé', state: 'RJ', lat: -22.6528, lng: -43.0406 },
  { city: 'Itaboraí', state: 'RJ', lat: -22.7444, lng: -42.8594 },
  { city: 'Macaé', state: 'RJ', lat: -22.3708, lng: -41.7869 },
  { city: 'Mesquita', state: 'RJ', lat: -22.7825, lng: -43.4289 },
  { city: 'Nova Friburgo', state: 'RJ', lat: -22.2819, lng: -42.5311 },
  { city: 'Barra Mansa', state: 'RJ', lat: -22.5442, lng: -44.1714 },
  { city: 'Cabo Frio', state: 'RJ', lat: -22.8789, lng: -42.0186 },
  { city: 'Angra dos Reis', state: 'RJ', lat: -23.0067, lng: -44.3181 },
  { city: 'Teresópolis', state: 'RJ', lat: -22.4122, lng: -42.9656 },
  { city: 'Maricá', state: 'RJ', lat: -22.9194, lng: -42.8186 },
  // Espírito Santo
  { city: 'Vitória', state: 'ES', lat: -20.3155, lng: -40.3128 },
  { city: 'Vila Velha', state: 'ES', lat: -20.3297, lng: -40.2925 },
  { city: 'Serra', state: 'ES', lat: -20.1211, lng: -40.3078 },
  { city: 'Cariacica', state: 'ES', lat: -20.2639, lng: -40.4167 },
  { city: 'Cachoeiro de Itapemirim', state: 'ES', lat: -20.8489, lng: -41.1128 },
  { city: 'Linhares', state: 'ES', lat: -19.3911, lng: -40.0722 },
  { city: 'Colatina', state: 'ES', lat: -19.5389, lng: -40.6306 },
  // Bahia & Nordeste
  { city: 'Salvador', state: 'BA', lat: -12.9714, lng: -38.5014 },
  { city: 'Feira de Santana', state: 'BA', lat: -12.2664, lng: -38.9663 },
  { city: 'Vitória da Conquista', state: 'BA', lat: -14.8661, lng: -40.8394 },
  { city: 'Camaçari', state: 'BA', lat: -12.6997, lng: -38.3239 },
  { city: 'Juazeiro', state: 'BA', lat: -9.4167, lng: -40.5033 },
  { city: 'Itabuna', state: 'BA', lat: -14.7856, lng: -39.2803 },
  { city: 'Lauro de Freitas', state: 'BA', lat: -12.8944, lng: -38.3272 },
  { city: 'Ilhéus', state: 'BA', lat: -14.7889, lng: -39.0494 },
  { city: 'Jequié', state: 'BA', lat: -13.8575, lng: -40.0836 },
  { city: 'Teixeira de Freitas', state: 'BA', lat: -17.535, lng: -39.7419 },
  { city: 'Barreiras', state: 'BA', lat: -12.1528, lng: -44.99 },
  { city: 'Alagoinhas', state: 'BA', lat: -12.1356, lng: -38.4192 },
  { city: 'Porto Seguro', state: 'BA', lat: -16.4497, lng: -39.0647 },
  { city: 'Aracaju', state: 'SE', lat: -10.9472, lng: -37.0731 },
  { city: 'Maceió', state: 'AL', lat: -9.6658, lng: -35.7353 },
  { city: 'Arapiraca', state: 'AL', lat: -9.7525, lng: -36.6611 },
  { city: 'Recife', state: 'PE', lat: -8.0476, lng: -34.877 },
  { city: 'Jaboatão dos Guararapes', state: 'PE', lat: -8.1128, lng: -35.0147 },
  { city: 'Olinda', state: 'PE', lat: -8.0089, lng: -34.8553 },
  { city: 'Caruaru', state: 'PE', lat: -8.2833, lng: -35.9761 },
  { city: 'Petrolina', state: 'PE', lat: -9.3891, lng: -40.5027 },
  { city: 'Paulista', state: 'PE', lat: -7.9408, lng: -34.8731 },
  { city: 'João Pessoa', state: 'PB', lat: -7.1195, lng: -34.845 },
  { city: 'Campina Grande', state: 'PB', lat: -7.2306, lng: -35.8811 },
  { city: 'Natal', state: 'RN', lat: -5.7945, lng: -35.211 },
  { city: 'Mossoró', state: 'RN', lat: -5.1875, lng: -37.3442 },
  { city: 'Parnamirim', state: 'RN', lat: -5.9156, lng: -35.2628 },
  { city: 'Fortaleza', state: 'CE', lat: -3.7319, lng: -38.5267 },
  { city: 'Caucaia', state: 'CE', lat: -3.7361, lng: -38.6531 },
  { city: 'Juazeiro do Norte', state: 'CE', lat: -7.2131, lng: -39.3153 },
  { city: 'Sobral', state: 'CE', lat: -3.6883, lng: -40.3497 },
  { city: 'Teresina', state: 'PI', lat: -5.0892, lng: -42.8016 },
  { city: 'Parnaíba', state: 'PI', lat: -2.9056, lng: -41.7767 },
  { city: 'São Luís', state: 'MA', lat: -2.5307, lng: -44.3068 },
  { city: 'Imperatriz', state: 'MA', lat: -5.5264, lng: -47.4917 },
  // Sul
  { city: 'Curitiba', state: 'PR', lat: -25.4284, lng: -49.2733 },
  { city: 'Londrina', state: 'PR', lat: -23.3045, lng: -51.1696 },
  { city: 'Maringá', state: 'PR', lat: -23.4205, lng: -51.9333 },
  { city: 'Ponta Grossa', state: 'PR', lat: -25.0916, lng: -50.1668 },
  { city: 'Cascavel', state: 'PR', lat: -24.9555, lng: -53.4552 },
  { city: 'São José dos Pinhais', state: 'PR', lat: -25.5313, lng: -49.2063 },
  { city: 'Foz do Iguaçu', state: 'PR', lat: -25.5163, lng: -54.5854 },
  { city: 'Colombo', state: 'PR', lat: -25.2917, lng: -49.2242 },
  { city: 'Guarapuava', state: 'PR', lat: -25.3908, lng: -51.4622 },
  { city: 'Paranaguá', state: 'PR', lat: -25.5205, lng: -48.5095 },
  { city: 'Joinville', state: 'SC', lat: -26.3044, lng: -48.8487 },
  { city: 'Florianópolis', state: 'SC', lat: -27.5954, lng: -48.548 },
  { city: 'Blumenau', state: 'SC', lat: -26.9194, lng: -49.0661 },
  { city: 'São José', state: 'SC', lat: -27.6147, lng: -48.6278 },
  { city: 'Chapecó', state: 'SC', lat: -27.1004, lng: -52.6152 },
  { city: 'Itajaí', state: 'SC', lat: -26.9078, lng: -48.6619 },
  { city: 'Criciúma', state: 'SC', lat: -28.6775, lng: -49.3697 },
  { city: 'Jaraguá do Sul', state: 'SC', lat: -26.4861, lng: -49.0667 },
  { city: 'Balneário Camboriú', state: 'SC', lat: -26.9906, lng: -48.6352 },
  { city: 'Lages', state: 'SC', lat: -27.8161, lng: -50.3261 },
  { city: 'Porto Alegre', state: 'RS', lat: -30.0346, lng: -51.2177 },
  { city: 'Caxias do Sul', state: 'RS', lat: -29.1678, lng: -51.1794 },
  { city: 'Canoas', state: 'RS', lat: -29.9178, lng: -51.1836 },
  { city: 'Pelotas', state: 'RS', lat: -31.7654, lng: -52.3376 },
  { city: 'Santa Maria', state: 'RS', lat: -29.6842, lng: -53.8069 },
  { city: 'Gravataí', state: 'RS', lat: -29.9444, lng: -50.9919 },
  { city: 'Novo Hamburgo', state: 'RS', lat: -29.6783, lng: -51.1308 },
  { city: 'São Leopoldo', state: 'RS', lat: -29.7603, lng: -51.1472 },
  { city: 'Passo Fundo', state: 'RS', lat: -28.2628, lng: -52.4067 },
  { city: 'Rio Grande', state: 'RS', lat: -32.035, lng: -52.0986 },
  // Centro-Oeste
  { city: 'Brasília', state: 'DF', lat: -15.7939, lng: -47.8828 },
  { city: 'Goiânia', state: 'GO', lat: -16.6869, lng: -49.2648 },
  { city: 'Aparecida de Goiânia', state: 'GO', lat: -16.8233, lng: -49.2439 },
  { city: 'Anápolis', state: 'GO', lat: -16.3281, lng: -48.953 },
  { city: 'Rio Verde', state: 'GO', lat: -17.7922, lng: -50.9192 },
  { city: 'Luziânia', state: 'GO', lat: -16.2525, lng: -47.95 },
  { city: 'Cuiabá', state: 'MT', lat: -15.6014, lng: -56.0979 },
  { city: 'Várzea Grande', state: 'MT', lat: -15.6467, lng: -56.1325 },
  { city: 'Rondonópolis', state: 'MT', lat: -16.4708, lng: -54.6356 },
  { city: 'Sinop', state: 'MT', lat: -11.8642, lng: -55.5025 },
  { city: 'Campo Grande', state: 'MS', lat: -20.4697, lng: -54.6201 },
  { city: 'Dourados', state: 'MS', lat: -22.2211, lng: -54.8056 },
  { city: 'Três Lagoas', state: 'MS', lat: -20.7511, lng: -51.6783 },
  { city: 'Corumbá', state: 'MS', lat: -19.0092, lng: -57.6533 },
  { city: 'Ponta Porã', state: 'MS', lat: -22.5361, lng: -55.7256 },
  // Norte
  { city: 'Palmas', state: 'TO', lat: -10.1844, lng: -48.3336 },
  { city: 'Araguaína', state: 'TO', lat: -7.1911, lng: -48.2072 },
  { city: 'Manaus', state: 'AM', lat: -3.119, lng: -60.0217 },
  { city: 'Belém', state: 'PA', lat: -1.4558, lng: -48.4902 },
  { city: 'Ananindeua', state: 'PA', lat: -1.3656, lng: -48.3722 },
  { city: 'Santarém', state: 'PA', lat: -2.4431, lng: -54.7083 },
  { city: 'Marabá', state: 'PA', lat: -5.3686, lng: -49.1178 },
  { city: 'Parauapebas', state: 'PA', lat: -6.0678, lng: -49.9039 },
  { city: 'Porto Velho', state: 'RO', lat: -8.7619, lng: -63.9039 },
  { city: 'Ji-Paraná', state: 'RO', lat: -10.8853, lng: -61.9517 },
  { city: 'Rio Branco', state: 'AC', lat: -9.974, lng: -67.8098 },
  { city: 'Boa Vista', state: 'RR', lat: 2.8195, lng: -60.6714 },
  { city: 'Macapá', state: 'AP', lat: 0.0349, lng: -51.0694 },
];

// Fast offline 2-digit / 3-digit Brazilian CEP prefix table (Correios DNE ranges)
const CEP_PREFIX_TO_LOCATION = [
  { min: '010', max: '059', city: 'São Paulo', state: 'SP' },
  { min: '060', max: '064', city: 'Osasco', state: 'SP' },
  { min: '064', max: '064', city: 'Barueri', state: 'SP' },
  { min: '067', max: '067', city: 'Cotia', state: 'SP' },
  { min: '068', max: '068', city: 'Embu das Artes', state: 'SP' },
  { min: '070', max: '073', city: 'Guarulhos', state: 'SP' },
  { min: '080', max: '084', city: 'São Paulo', state: 'SP' },
  { min: '085', max: '086', city: 'Suzano', state: 'SP' },
  { min: '087', max: '088', city: 'Mogi das Cruzes', state: 'SP' },
  { min: '090', max: '092', city: 'Santo André', state: 'SP' },
  { min: '093', max: '093', city: 'Mauá', state: 'SP' },
  { min: '096', max: '098', city: 'São Bernardo do Campo', state: 'SP' },
  { min: '099', max: '099', city: 'Diadema', state: 'SP' },
  { min: '110', max: '110', city: 'Santos', state: 'SP' },
  { min: '122', max: '122', city: 'São José dos Campos', state: 'SP' },
  { min: '130', max: '131', city: 'Campinas', state: 'SP' },
  { min: '132', max: '132', city: 'Jundiaí', state: 'SP' },
  { min: '134', max: '134', city: 'Piracicaba', state: 'SP' },
  { min: '140', max: '141', city: 'Ribeirão Preto', state: 'SP' },
  { min: '150', max: '150', city: 'São José do Rio Preto', state: 'SP' },
  { min: '170', max: '170', city: 'Bauru', state: 'SP' },
  { min: '180', max: '181', city: 'Sorocaba', state: 'SP' },
  { min: '200', max: '239', city: 'Rio de Janeiro', state: 'RJ' },
  { min: '240', max: '243', city: 'Niterói', state: 'RJ' },
  { min: '244', max: '247', city: 'São Gonçalo', state: 'RJ' },
  { min: '250', max: '252', city: 'Duque de Caxias', state: 'RJ' },
  { min: '256', max: '257', city: 'Petrópolis', state: 'RJ' },
  { min: '260', max: '263', city: 'Nova Iguaçu', state: 'RJ' },
  { min: '272', max: '272', city: 'Volta Redonda', state: 'RJ' },
  { min: '280', max: '281', city: 'Campos dos Goytacazes', state: 'RJ' },
  { min: '290', max: '290', city: 'Vitória', state: 'ES' },
  { min: '291', max: '291', city: 'Vila Velha', state: 'ES' },
  { min: '300', max: '319', city: 'Belo Horizonte', state: 'MG' },
  { min: '320', max: '323', city: 'Contagem', state: 'MG' },
  { min: '325', max: '326', city: 'Betim', state: 'MG' },
  { min: '330', max: '331', city: 'Santa Luzia', state: 'MG' },
  { min: '332', max: '332', city: 'Vespasiano', state: 'MG' },
  { min: '338', max: '339', city: 'Ribeirão das Neves', state: 'MG' },
  { min: '340', max: '340', city: 'Nova Lima', state: 'MG' },
  { min: '345', max: '345', city: 'Sabará', state: 'MG' },
  { min: '350', max: '350', city: 'Governador Valadares', state: 'MG' },
  { min: '351', max: '351', city: 'Ipatinga', state: 'MG' },
  { min: '355', max: '355', city: 'Divinópolis', state: 'MG' },
  { min: '357', max: '357', city: 'Sete Lagoas', state: 'MG' },
  { min: '360', max: '360', city: 'Juiz de Fora', state: 'MG' },
  { min: '362', max: '362', city: 'Barbacena', state: 'MG' },
  { min: '380', max: '380', city: 'Uberaba', state: 'MG' },
  { min: '384', max: '384', city: 'Uberlândia', state: 'MG' },
  { min: '394', max: '394', city: 'Montes Claros', state: 'MG' },
  { min: '400', max: '425', city: 'Salvador', state: 'BA' },
  { min: '440', max: '440', city: 'Feira de Santana', state: 'BA' },
  { min: '450', max: '450', city: 'Vitória da Conquista', state: 'BA' },
  { min: '490', max: '490', city: 'Aracaju', state: 'SE' },
  { min: '500', max: '529', city: 'Recife', state: 'PE' },
  { min: '570', max: '570', city: 'Maceió', state: 'AL' },
  { min: '580', max: '580', city: 'João Pessoa', state: 'PB' },
  { min: '590', max: '591', city: 'Natal', state: 'RN' },
  { min: '600', max: '615', city: 'Fortaleza', state: 'CE' },
  { min: '640', max: '640', city: 'Teresina', state: 'PI' },
  { min: '650', max: '650', city: 'São Luís', state: 'MA' },
  { min: '660', max: '669', city: 'Belém', state: 'PA' },
  { min: '689', max: '689', city: 'Macapá', state: 'AP' },
  { min: '690', max: '690', city: 'Manaus', state: 'AM' },
  { min: '693', max: '693', city: 'Boa Vista', state: 'RR' },
  { min: '699', max: '699', city: 'Rio Branco', state: 'AC' },
  { min: '700', max: '736', city: 'Brasília', state: 'DF' },
  { min: '740', max: '748', city: 'Goiânia', state: 'GO' },
  { min: '770', max: '772', city: 'Palmas', state: 'TO' },
  { min: '780', max: '780', city: 'Cuiabá', state: 'MT' },
  { min: '790', max: '791', city: 'Campo Grande', state: 'MS' },
  { min: '798', max: '798', city: 'Dourados', state: 'MS' },
  { min: '799', max: '799', city: 'Ponta Porã', state: 'MS' },
  { min: '800', max: '829', city: 'Curitiba', state: 'PR' },
  { min: '860', max: '860', city: 'Londrina', state: 'PR' },
  { min: '870', max: '870', city: 'Maringá', state: 'PR' },
  { min: '880', max: '880', city: 'Florianópolis', state: 'SC' },
  { min: '892', max: '892', city: 'Joinville', state: 'SC' },
  { min: '900', max: '919', city: 'Porto Alegre', state: 'RS' },
  { min: '950', max: '950', city: 'Caxias do Sul', state: 'RS' },
];

// Fallback 1-digit / 2-digit CEP ranges to Brazilian state
function inferStateFromCepDigits(cepDigits) {
  const digits = String(cepDigits || '').replace(/\D/g, '');
  if (digits.length !== 8) return null;
  const p2 = Number(digits.slice(0, 2));
  if (p2 >= 1 && p2 <= 19) return 'SP';
  if (p2 >= 20 && p2 <= 28) return 'RJ';
  if (p2 === 29) return 'ES';
  if (p2 >= 30 && p2 <= 39) return 'MG';
  if (p2 >= 40 && p2 <= 48) return 'BA';
  if (p2 === 49) return 'SE';
  if (p2 >= 50 && p2 <= 56) return 'PE';
  if (p2 === 57) return 'AL';
  if (p2 === 58) return 'PB';
  if (p2 === 59) return 'RN';
  if (p2 >= 60 && p2 <= 63) return 'CE';
  if (p2 === 64) return 'PI';
  if (p2 === 65) return 'MA';
  if (p2 >= 66 && p2 <= 68) return 'PA';
  if (digits.startsWith('689')) return 'AP';
  if (p2 === 69) {
    const p3 = Number(digits.slice(0, 3));
    if (p3 >= 690 && p3 <= 692) return 'AM';
    if (p3 === 693) return 'RR';
    if (p3 >= 694 && p3 <= 698) return 'AM';
    return 'AC';
  }
  if (p2 >= 70 && p2 <= 73) return 'DF';
  if (p2 >= 74 && p2 <= 76) return 'GO';
  if (p2 === 77) return 'TO';
  if (p2 === 78) return Number(digits.slice(0, 3)) >= 789 ? 'RO' : 'MT';
  if (p2 === 79) return 'MS';
  if (p2 >= 80 && p2 <= 87) return 'PR';
  if (p2 >= 88 && p2 <= 89) return 'SC';
  if (p2 >= 90 && p2 <= 99) return 'RS';
  return null;
}

function normalizeCityKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CITY_MAP_BY_KEY = new Map();
const CITY_MAP_BY_KEY_AND_STATE = new Map();
for (const item of BRAZIL_CITY_COORDS) {
  const key = normalizeCityKey(item.city);
  const full = {
    city: item.city,
    stateCode: item.state,
    stateName: STATE_BY_REGION[item.state]?.stateName || item.state,
    region: STATE_BY_REGION[item.state]?.region || null,
    lat: item.lat,
    lng: item.lng,
  };
  if (!CITY_MAP_BY_KEY.has(key)) CITY_MAP_BY_KEY.set(key, full);
  CITY_MAP_BY_KEY_AND_STATE.set(`${key}::${item.state}`, full);
}

const CITY_NOISE_PATTERNS = [
  /\b(?:gratis|frete|entrega|informac(?:ao|oes|o)|saber|valor|valores|valorize|preco|quanto|orcamento|cotacao|churrasqueira|cimento|tijolo|betoneira|pix|cartao|parcela|boleto|garantia|catalogo|horario|obrigad[oa]|bom dia|boa tarde|boa noite|ola|oi|tudo bem|favor|queria|quero|gostaria|preciso|pode|manda|me dar|me passar|sobre|aqui|perto|longe|retirada|loja|balcao|endereco|numero|bairro|cep|rua|avenida|alameda|contato|vcs|voce|voces|respei|respeito|sonhando|gourmet|area|lazer|espaco|transformar|oportunidade|promocao|oferta|ofertas|chama|zap|whatsapp|atendimento|com|uma|uns|umas|para|pra|pelo|pela|meu|minha|seu|sua|seus|suas|nosso|nossa|esta|este|essa|isso|isto)\b/i,
];

function isValidBrazilianCityCandidate(raw) {
  const clean = String(raw || '')
    .replace(/\s*[-/,]\s*[A-Za-z]{2}\s*$/i, '')
    .trim();
  if (!clean || clean.length < 3 || clean.length > 35) return false;
  if (/\d/.test(clean)) return false;
  const words = clean.split(/\s+/);
  if (words.length > 4) return false;
  if (words.some((w) => w.length === 1 && !/^(e)$/i.test(w))) return false;
  if (words.length >= 2 && clean === clean.toUpperCase()) return false;
  const normalized = normalizeCityKey(clean);
  if (!normalized || normalized.length < 3) return false;
  for (const rx of CITY_NOISE_PATTERNS) {
    if (rx.test(normalized)) return false;
  }
  return true;
}

const SORTED_KNOWN_CITIES = [...BRAZIL_CITY_COORDS]
  .map((item) => {
    const key = normalizeCityKey(item.city);
    return {
      ...item,
      key,
      rx: new RegExp(`(?:^|\\s)${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|\\s)`),
    };
  })
  .sort((a, b) => b.key.length - a.key.length);

const STATE_NAME_HINTS = [
  { rx: /\bminas gerais\b/i, uf: 'MG' },
  { rx: /\bsao paulo\b/i, uf: 'SP' },
  { rx: /\brio de janeiro\b/i, uf: 'RJ' },
  { rx: /\bespirito santo\b/i, uf: 'ES' },
  { rx: /\bbahia\b/i, uf: 'BA' },
  { rx: /\bmato grosso do sul\b/i, uf: 'MS' },
  { rx: /\bmato grosso\b/i, uf: 'MT' },
  { rx: /\bparana\b/i, uf: 'PR' },
  { rx: /\bsanta catarina\b/i, uf: 'SC' },
  { rx: /\brio grande do sul\b/i, uf: 'RS' },
  { rx: /\bgoias\b/i, uf: 'GO' },
  { rx: /\bpernambuco\b/i, uf: 'PE' },
  { rx: /\bceara\b/i, uf: 'CE' },
];

function findKnownCityInText(rawText, stateCodeHint = null, skipStateHint = false) {
  const cleaned = String(rawText || '')
    // Avoid street names like "Travessa Uberlandia" / "Av. Belo Horizonte" masquerading as the city
    .replace(/\b(?:rua|r\.|avenida|av\.|travessa|alameda|rodovia|estrada|praca)\s+[A-Za-zÀ-ÿ0-9.'-]+(?:\s+[A-Za-zÀ-ÿ0-9.'-]+){0,2}/gi, ' ')
    .trim();
  const normalized = normalizeCityKey(cleaned);
  if (!normalized || normalized.length < 4) return null;

  let inferredUf = stateCodeHint ? String(stateCodeHint).trim().toUpperCase() : null;
  if (!inferredUf && !skipStateHint) {
    for (const hint of STATE_NAME_HINTS) {
      if (hint.rx.test(normalized)) {
        inferredUf = hint.uf;
        break;
      }
    }
  }

  for (const item of SORTED_KNOWN_CITIES) {
    if (inferredUf && item.state !== inferredUf) continue;
    if (item.rx.test(normalized)) {
      return CITY_MAP_BY_KEY_AND_STATE.get(`${item.key}::${item.state}`) || CITY_MAP_BY_KEY.get(item.key);
    }
  }

  if (inferredUf && !skipStateHint) {
    return findKnownCityInText(cleaned, null, true);
  }
  return null;
}

function lookupCityOffline(cityName, stateCodeHint = null) {
  const clean = String(cityName || '')
    .replace(/\s*[-/,]\s*[A-Za-z]{2}\s*$/i, '')
    .trim();
  if (!isValidBrazilianCityCandidate(clean)) return null;
  const key = normalizeCityKey(clean);
  const uf = stateCodeHint ? String(stateCodeHint).trim().toUpperCase() : null;
  if (uf && CITY_MAP_BY_KEY_AND_STATE.has(`${key}::${uf}`)) {
    return CITY_MAP_BY_KEY_AND_STATE.get(`${key}::${uf}`);
  }
  if (CITY_MAP_BY_KEY.has(key)) {
    const match = CITY_MAP_BY_KEY.get(key);
    if (!uf || match.stateCode === uf) return match;
  }
  return null;
}

function lookupCepOffline(cepRaw) {
  const digits = String(cepRaw || '').replace(/\D/g, '');
  if (digits.length !== 8 || /^(\d)\1{7}$/.test(digits)) return null;
  const stateCode = inferStateFromCepDigits(digits);
  if (!stateCode) return null;

  const p3 = digits.slice(0, 3);
  for (const range of CEP_PREFIX_TO_LOCATION) {
    if (p3 >= range.min && p3 <= range.max) {
      const cityHit = lookupCityOffline(range.city, range.state);
      if (cityHit) {
        return {
          cep: digits,
          city: cityHit.city,
          stateCode: cityHit.stateCode,
          stateName: cityHit.stateName,
          region: cityHit.region,
          lat: cityHit.lat,
          lng: cityHit.lng,
          precision: 'cep',
          source: 'cep_prefix_offline',
        };
      }
    }
  }

  const stateFallback = STATE_BY_REGION[stateCode];
  if (!stateFallback) return null;
  return {
    cep: digits,
    city: null,
    stateCode: stateFallback.stateCode,
    stateName: stateFallback.stateName,
    region: stateFallback.region,
    lat: stateFallback.lat,
    lng: stateFallback.lng,
    precision: 'cep',
    source: 'cep_state_offline',
  };
}

module.exports = {
  STATE_BY_REGION,
  BRAZIL_CITY_COORDS,
  normalizeCityKey,
  isValidBrazilianCityCandidate,
  findKnownCityInText,
  inferStateFromCepDigits,
  lookupCityOffline,
  lookupCepOffline,
};

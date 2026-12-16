// Brazilian 5 macro-regions coordinates & accent colors for dark B&W interactive map cutouts

export const BRAZIL_REGION_COLORS: Record<string, string> = {
  Sudeste: "#10b981",
  Sul: "#3b82f6",
  Nordeste: "#f97316",
  "Centro-Oeste": "#a855f7",
  Norte: "#06b6d4",
};

export const BRAZIL_STATE_TO_REGION: Record<string, string> = {
  AC: "Norte", AM: "Norte", AP: "Norte", PA: "Norte", RO: "Norte", RR: "Norte", TO: "Norte",
  AL: "Nordeste", BA: "Nordeste", CE: "Nordeste", MA: "Nordeste", PB: "Nordeste", PE: "Nordeste", PI: "Nordeste", RN: "Nordeste", SE: "Nordeste",
  DF: "Centro-Oeste", GO: "Centro-Oeste", MS: "Centro-Oeste", MT: "Centro-Oeste",
  ES: "Sudeste", MG: "Sudeste", RJ: "Sudeste", SP: "Sudeste",
  PR: "Sul", RS: "Sul", SC: "Sul",
};

export const BRAZIL_REGION_POLYGONS: Record<string, [number, number][]> = {
  Norte: [
    [5.27, -60.2], [4.5, -51.5], [1.2, -49.9], [-1.2, -46.1], [-5.2, -47.4],
    [-9.8, -48.3], [-13.1, -46.4], [-13.0, -50.5], [-9.9, -51.0], [-9.6, -54.8],
    [-8.9, -58.2], [-10.8, -60.5], [-13.4, -61.8], [-11.8, -65.4], [-9.8, -66.8],
    [-10.9, -69.5], [-9.4, -70.6], [-7.5, -73.9], [-4.2, -70.0], [1.2, -66.8],
    [2.3, -63.4], [5.27, -60.2],
  ],
  Nordeste: [
    [-1.1, -46.0], [-2.5, -44.2], [-2.9, -40.8], [-3.8, -38.4], [-5.2, -35.4],
    [-7.1, -34.8], [-9.6, -35.7], [-11.0, -37.0], [-13.0, -38.5], [-16.4, -39.0],
    [-18.3, -39.7], [-17.5, -40.9], [-15.1, -42.7], [-14.2, -44.4], [-13.2, -46.3],
    [-10.1, -45.9], [-7.4, -47.4], [-5.2, -47.4], [-1.1, -46.0],
  ],
  "Centro-Oeste": [
    [-7.4, -58.1], [-9.6, -54.8], [-9.9, -51.0], [-13.0, -50.5], [-13.1, -46.4],
    [-15.1, -46.2], [-18.3, -47.5], [-20.1, -51.0], [-22.4, -52.8], [-24.0, -54.2],
    [-22.2, -55.8], [-20.2, -57.9], [-17.8, -57.6], [-16.2, -59.8], [-13.4, -60.2],
    [-10.8, -60.5], [-7.4, -58.1],
  ],
  Sudeste: [
    [-14.2, -44.4], [-15.1, -42.7], [-17.5, -40.9], [-18.3, -39.7], [-21.3, -41.0],
    [-22.9, -42.0], [-23.1, -44.7], [-25.2, -48.0], [-24.5, -49.2], [-22.6, -53.1],
    [-20.1, -51.0], [-18.3, -47.5], [-15.1, -46.2], [-14.2, -44.4],
  ],
  Sul: [
    [-22.6, -53.1], [-24.5, -49.2], [-25.2, -48.0], [-27.6, -48.5], [-29.3, -49.7],
    [-32.1, -52.0], [-33.7, -53.4], [-31.8, -54.6], [-30.2, -57.6], [-27.2, -54.0],
    [-25.6, -54.6], [-24.0, -54.2], [-22.6, -53.1],
  ],
};

export function getRegionColor(regionName?: string | null): string {
  if (!regionName) return "#10b981";
  return BRAZIL_REGION_COLORS[regionName] || "#10b981";
}

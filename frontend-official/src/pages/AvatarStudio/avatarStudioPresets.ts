import type { AgentAvatarConfig, AnimationState } from "@/components/avatar-engine/AvatarDefinition";
import { SKIN_PALETTES, HAIR_PALETTES } from "@/components/avatar-engine/avatarLook";
import type { Movement3D } from "@/components/avatar-engine/avatar3d/animationStateMachine";
import {
  SLOT_HAIR_ITEMS,
  SLOT_FACE_ITEMS,
  SLOT_UPPER_BODY_ITEMS,
  SLOT_LOWER_BODY_ITEMS,
  SLOT_FOOTWEAR_ITEMS,
  SLOT_ACCESSORY_ITEMS,
  SLOT_UNIFORM_ITEMS,
  findCatalogItem,
  type SlotCatalogItem,
} from "@/components/avatar-engine/avatar3d/slotCatalog";

export type StudioPresetId = "camila" | "joao";

export interface StudioPresetMeta {
  id: StudioPresetId;
  name: string;
  role: string;
  tagline: string;
  defaultConfig: AgentAvatarConfig;
}

export const STUDIO_STORAGE_KEY = "zai_avatar_studio_presets_v1";

export const PRESET_CAMILA_DEFAULT: AgentAvatarConfig = {
  agentId: "camila",
  renderStyle: "3d_enterprise",
  body: "female",
  base: "female",
  skin: "peach",
  hair: "hair_01",
  hairColor: "dark_brown",
  face: "face_01",
  facialHair: "none",
  upperBody: "upper_polo",
  outfit: "upper_polo",
  clothing: "upper_polo",
  lowerBody: "lower_chinos",
  pants: "lower_chinos",
  footwear: "shoe_sneaker",
  shoes: "shoe_sneaker",
  accessories: ["headset_pro"],
  accessory: "headset_pro",
  headset: "tech",
  glasses: "none",
  badge: false,
  workObject: "none",
  uniform: "uniform_zai_emerald",
  style: "style_vendas",
  poseId: "pose_executive",
  animationState: "IDLE",
  movement3D: "idle",
  branding: {
    storeName: "ZAI Store",
    primaryColor: "#10b981",
    secondaryColor: "#0f172a",
    accentColor: "#10b981",
    logo: "ZAI",
  },
};

export const PRESET_JOAO_DEFAULT: AgentAvatarConfig = {
  agentId: "joao",
  renderStyle: "3d_enterprise",
  body: "male",
  base: "male",
  skin: "tan",
  hair: "hair_05",
  hairColor: "black",
  face: "face_02",
  facialHair: "none",
  upperBody: "upper_blazer",
  outfit: "upper_blazer",
  clothing: "upper_blazer",
  lowerBody: "lower_slacks",
  pants: "lower_slacks",
  footwear: "shoe_sneaker",
  shoes: "shoe_sneaker",
  accessories: ["wrist_smartwatch"],
  accessory: "wrist_smartwatch",
  headset: "none",
  glasses: "none",
  badge: false,
  workObject: "none",
  uniform: "uniform_zai_emerald",
  style: "style_corporativo",
  poseId: "pose_executive",
  animationState: "IDLE",
  movement3D: "idle",
  branding: {
    storeName: "ZAI Store",
    primaryColor: "#10b981",
    secondaryColor: "#0f172a",
    accentColor: "#10b981",
    logo: "ZAI",
  },
};

export const STUDIO_PRESETS: Record<StudioPresetId, StudioPresetMeta> = {
  camila: {
    id: "camila",
    name: "Camila",
    role: "Vendas",
    tagline: "Consultora comercial com visual moderno e acolhedor",
    defaultConfig: PRESET_CAMILA_DEFAULT,
  },
  joao: {
    id: "joao",
    name: "João",
    role: "Corporativo",
    tagline: "Especialista corporativo com estilo executivo",
    defaultConfig: PRESET_JOAO_DEFAULT,
  },
};

export type StudioAnimOption = {
  id: string;
  label: string;
  movement3D: Movement3D;
  operationalState: AnimationState;
};

export const STUDIO_ANIMATION_OPTIONS: StudioAnimOption[] = [
  { id: "idle", label: "Idle", movement3D: "idle", operationalState: "IDLE" },
  { id: "walk", label: "Caminhada", movement3D: "walk", operationalState: "WALKING" },
  { id: "run", label: "Corrida", movement3D: "run", operationalState: "WALKING" },
  { id: "wave", label: "Aceno", movement3D: "wave", operationalState: "IDLE" },
  { id: "typing", label: "Digitação", movement3D: "idle", operationalState: "TYPING" },
  { id: "talking", label: "Fala", movement3D: "idle", operationalState: "TALKING" },
  { id: "thinking", label: "Pensando", movement3D: "idle", operationalState: "THINKING" },
  { id: "attending", label: "Atendendo", movement3D: "pose", operationalState: "TALKING" },
  { id: "celebrating", label: "Comemorando", movement3D: "idle", operationalState: "SUCCESS" },
  { id: "alert", label: "Alerta", movement3D: "idle", operationalState: "ALERT" },
  { id: "offline", label: "Offline", movement3D: "idle", operationalState: "OFFLINE" },
];

export type StudioCategoryId =
  | "hair"
  | "face"
  | "upper"
  | "lower"
  | "footwear"
  | "accessories"
  | "uniform";

export interface StudioCategorySpec {
  id: StudioCategoryId;
  label: string;
  focus: "hair" | "face" | "outfit" | "lower_body" | "footwear" | "accessories" | "uniform";
  items: SlotCatalogItem[];
}

export const STUDIO_CATEGORIES: StudioCategorySpec[] = [
  { id: "hair", label: "Cabelo", focus: "hair", items: SLOT_HAIR_ITEMS },
  { id: "face", label: "Rosto", focus: "face", items: SLOT_FACE_ITEMS },
  { id: "upper", label: "Roupa", focus: "outfit", items: SLOT_UPPER_BODY_ITEMS },
  { id: "lower", label: "Calça", focus: "lower_body", items: SLOT_LOWER_BODY_ITEMS },
  { id: "footwear", label: "Calçados", focus: "footwear", items: SLOT_FOOTWEAR_ITEMS },
  { id: "accessories", label: "Acessórios", focus: "accessories", items: SLOT_ACCESSORY_ITEMS },
  { id: "uniform", label: "Estilo ZAI", focus: "uniform", items: SLOT_UNIFORM_ITEMS },
];

export interface StudioPersistedStore {
  activePresetId: StudioPresetId;
  presets: Record<StudioPresetId, AgentAvatarConfig>;
}

function cloneDefaultStore(): StudioPersistedStore {
  return {
    activePresetId: "camila",
    presets: {
      camila: { ...PRESET_CAMILA_DEFAULT },
      joao: { ...PRESET_JOAO_DEFAULT },
    },
  };
}

export function loadStudioStore(): StudioPersistedStore {
  const defaults = cloneDefaultStore();
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(STUDIO_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<StudioPersistedStore>;
    const activePresetId: StudioPresetId = parsed?.activePresetId === "joao" ? "joao" : "camila";
    const camila = parsed?.presets?.camila?.body
      ? { ...PRESET_CAMILA_DEFAULT, ...parsed.presets.camila }
      : { ...PRESET_CAMILA_DEFAULT };
    const joao = parsed?.presets?.joao?.body
      ? { ...PRESET_JOAO_DEFAULT, ...parsed.presets.joao }
      : { ...PRESET_JOAO_DEFAULT };
    return { activePresetId, presets: { camila, joao } };
  } catch {
    return defaults;
  }
}

export function saveStudioStore(store: StudioPersistedStore): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(STUDIO_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export function applyItemToAvatar(prev: AgentAvatarConfig, item: SlotCatalogItem): AgentAvatarConfig {
  const next: AgentAvatarConfig = { ...prev };
  if (item.category === "hair") {
    next.hair = item.id;
  } else if (item.category === "face") {
    next.face = item.id;
  } else if (item.category === "upper_body") {
    next.upperBody = item.id;
    next.outfit = item.id;
    next.clothing = item.id;
  } else if (item.category === "lower_body") {
    next.lowerBody = item.id;
    next.pants = item.id;
  } else if (item.category === "footwear") {
    next.footwear = item.id;
    next.shoes = item.id;
  } else if (item.category === "uniform") {
    next.uniform = item.id;
    const accent = item.palette?.primary || "#10b981";
    next.branding = {
      storeName: prev.branding?.storeName || "ZAI Store",
      primaryColor: accent,
      secondaryColor: item.palette?.secondary || "#0f172a",
      accentColor: accent,
      logo: prev.branding?.logo || "ZAI",
    };
  } else if (item.category === "accessories") {
    const cur = new Set(Array.isArray(prev.accessories) ? prev.accessories : []);
    if (cur.has(item.id)) {
      cur.delete(item.id);
    } else {
      cur.add(item.id);
    }
    const list = Array.from(cur);
    next.accessories = list;
    next.accessory = list[0] || "acc_01";
  }
  return next;
}

export function isItemSelectedInAvatar(avatar: AgentAvatarConfig, item: SlotCatalogItem): boolean {
  if (item.category === "hair") return avatar.hair === item.id;
  if (item.category === "face") return avatar.face === item.id;
  if (item.category === "upper_body") return (avatar.upperBody || avatar.outfit) === item.id;
  if (item.category === "lower_body") return (avatar.lowerBody || avatar.pants) === item.id;
  if (item.category === "footwear") return (avatar.footwear || avatar.shoes) === item.id;
  if (item.category === "uniform") return avatar.uniform === item.id;
  if (item.category === "accessories") {
    return Array.isArray(avatar.accessories) && avatar.accessories.includes(item.id);
  }
  return false;
}

export function getSelectedLabelForCategory(avatar: AgentAvatarConfig, category: StudioCategoryId): string {
  if (category === "hair") return findCatalogItem(avatar.hair)?.name || "Padrão";
  if (category === "face") return findCatalogItem(avatar.face)?.name || "Sorriso Amigável";
  if (category === "upper") return findCatalogItem(avatar.upperBody || avatar.outfit)?.name || "Polo ZAI";
  if (category === "lower") return findCatalogItem(avatar.lowerBody || avatar.pants)?.name || "Calça Chino";
  if (category === "footwear") return findCatalogItem(avatar.footwear || avatar.shoes)?.name || "Tênis ZAI";
  if (category === "uniform") return findCatalogItem(avatar.uniform)?.name || "ZAI Esmeralda";
  const accList = Array.isArray(avatar.accessories) ? avatar.accessories : [];
  if (accList.length === 0) return "Nenhum";
  if (accList.length === 1) return findCatalogItem(accList[0])?.name || "1 item";
  return `${accList.length} ativos`;
}

export interface AvatarDetailsSummary {
  appearance: string;
  hair: string;
  face: string;
  wardrobe: string;
  accessories: string[];
  animation: string;
  styleName: string;
}

export function resolveAvatarDetailsSummary(avatar: AgentAvatarConfig, animLabel: string): AvatarDetailsSummary {
  const skinLabel = (avatar.skin && SKIN_PALETTES[avatar.skin]?.label) || "Natural";
  const hairColorLabel = (avatar.hairColor && HAIR_PALETTES[avatar.hairColor]?.label) || "Castanho";
  const hair = findCatalogItem(avatar.hair)?.name || "Rabo de Cavalo Executivo";
  const face = findCatalogItem(avatar.face)?.name || "Sorriso Amigável";
  const upper = findCatalogItem(avatar.upperBody || avatar.outfit)?.name || "Polo Corporativa ZAI";
  const lower = findCatalogItem(avatar.lowerBody || avatar.pants)?.name || "Calça Chino";
  const shoes = findCatalogItem(avatar.footwear || avatar.shoes)?.name || "Tênis ZAI";
  const accList = (Array.isArray(avatar.accessories) ? avatar.accessories : [])
    .filter((id) => id && id !== "acc_01" && id !== "none")
    .map((id) => findCatalogItem(id)?.name || id);
  const styleName = findCatalogItem(avatar.uniform)?.name || "Paleta ZAI Esmeralda";

  return {
    appearance: `Pele ${skinLabel} · Tom ${hairColorLabel}`,
    hair,
    face,
    wardrobe: `${upper} · ${lower} · ${shoes}`,
    accessories: accList,
    animation: animLabel,
    styleName,
  };
}

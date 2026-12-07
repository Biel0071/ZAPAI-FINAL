import React, { useEffect, useMemo, useState } from "react";
import { Check, RotateCcw, Save, Sparkles, Camera, Play, Layers } from "lucide-react";
import type { AgentAvatarConfig, AnimationState } from "@/components/avatar-engine/AvatarDefinition";
import { ZaiAvatarStage } from "@/components/avatar-engine/avatar3d/ZaiAvatarStage";
import { AvatarItemPreview } from "@/components/avatar-engine/AvatarItemPreview";
import { AgentAvatarPortrait } from "@/components/avatar-engine/AgentAvatarPortrait";
import {
  SLOT_HAIR_ITEMS,
  SLOT_FACE_ITEMS,
  SLOT_UPPER_BODY_ITEMS,
  SLOT_LOWER_BODY_ITEMS,
  SLOT_FOOTWEAR_ITEMS,
  SLOT_ACCESSORY_ITEMS,
  SLOT_UNIFORM_ITEMS,
  type SlotCatalogItem,
} from "@/components/avatar-engine/avatar3d/slotCatalog";
import type { Movement3D } from "@/components/avatar-engine/avatar3d/animationStateMachine";
import { cn } from "@/core/lib/utils";

const STORAGE_KEY = "zai_avatar_compare_state_v1";

const PRESET_CAMILA: AgentAvatarConfig = {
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

const PRESET_JOAO: AgentAvatarConfig = {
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

type AnimOption = {
  id: string;
  label: string;
  movement3D: Movement3D;
  operationalState: AnimationState;
};

const ANIMATION_OPTIONS: AnimOption[] = [
  { id: "idle", label: "Idle", movement3D: "idle", operationalState: "IDLE" },
  { id: "walk", label: "Caminhada", movement3D: "walk", operationalState: "WALKING" },
  { id: "run", label: "Corrida", movement3D: "run", operationalState: "WALKING" },
  { id: "wave", label: "Aceno", movement3D: "wave", operationalState: "IDLE" },
  { id: "typing", label: "DigitaÃ§Ã£o", movement3D: "idle", operationalState: "TYPING" },
  { id: "talking", label: "Fala", movement3D: "idle", operationalState: "TALKING" },
  { id: "thinking", label: "Pensando", movement3D: "idle", operationalState: "THINKING" },
  { id: "attending", label: "Atendendo", movement3D: "pose", operationalState: "TALKING" },
  { id: "celebrating", label: "Comemorando", movement3D: "idle", operationalState: "SUCCESS" },
  { id: "alert", label: "Alerta", movement3D: "idle", operationalState: "ALERT" },
  { id: "offline", label: "Offline", movement3D: "idle", operationalState: "OFFLINE" },
];

type CategoryTab = "hair" | "face" | "upper" | "lower" | "footwear" | "accessories" | "uniform";

const CATEGORY_TABS: Array<{ id: CategoryTab; label: string; items: SlotCatalogItem[]; focus: "hair" | "face" | "outfit" | "lower_body" | "footwear" | "accessories" | "uniform" }> = [
  { id: "hair", label: "Cabelo", items: SLOT_HAIR_ITEMS, focus: "hair" },
  { id: "face", label: "Rosto", items: SLOT_FACE_ITEMS, focus: "face" },
  { id: "upper", label: "Roupa", items: SLOT_UPPER_BODY_ITEMS, focus: "outfit" },
  { id: "lower", label: "CalÃ§a / Saia", items: SLOT_LOWER_BODY_ITEMS, focus: "lower_body" },
  { id: "footwear", label: "CalÃ§ados", items: SLOT_FOOTWEAR_ITEMS, focus: "footwear" },
  { id: "accessories", label: "AcessÃ³rios", items: SLOT_ACCESSORY_ITEMS, focus: "accessories" },
  { id: "uniform", label: "Estilo ZAI", items: SLOT_UNIFORM_ITEMS, focus: "uniform" },
];

function loadInitialAvatar(): { presetKey: "camila" | "joao"; config: AgentAvatarConfig } {
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { presetKey?: "camila" | "joao"; config?: AgentAvatarConfig };
        if (parsed?.config?.body) {
          return {
            presetKey: parsed.presetKey === "joao" ? "joao" : "camila",
            config: parsed.config,
          };
        }
      }
    } catch {
      // Ignore corrupt storage
    }
  }
  return { presetKey: "camila", config: PRESET_CAMILA };
}

export default function AvatarEngineCompareView() {
  const initial = useMemo(() => loadInitialAvatar(), []);
  const [presetKey, setPresetKey] = useState<"camila" | "joao">(initial.presetKey);
  const [avatar, setAvatar] = useState<AgentAvatarConfig>(initial.config);
  const [activeTab, setActiveTab] = useState<CategoryTab>("hair");
  const [rotationY, setRotationY] = useState<number>(0);
  const [cameraPreset, setCameraPreset] = useState<"full" | "portrait">("full");
  const [spin360, setSpin360] = useState<boolean>(false);
  const [activeAnimId, setActiveAnimId] = useState<string>("idle");
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const activeAnim = useMemo(
    () => ANIMATION_OPTIONS.find((a) => a.id === activeAnimId) || ANIMATION_OPTIONS[0],
    [activeAnimId],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ presetKey, config: avatar }));
    } catch {
      // Ignore quota errors
    }
  }, [presetKey, avatar]);

  const handleSelectPreset = (key: "camila" | "joao") => {
    setPresetKey(key);
    setAvatar(key === "joao" ? { ...PRESET_JOAO } : { ...PRESET_CAMILA });
    setSaveNotice(`Preset ${key === "joao" ? "JoÃ£o" : "Camila"} carregado.`);
  };

  const handleReset = () => {
    const base = presetKey === "joao" ? PRESET_JOAO : PRESET_CAMILA;
    setAvatar({ ...base });
    setRotationY(0);
    setCameraPreset("full");
    setSpin360(false);
    setActiveAnimId("idle");
    setSaveNotice("ConfiguraÃ§Ã£o restaurada.");
  };

  const handleSave = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ presetKey, config: avatar }));
      setSaveNotice("ConfiguraÃ§Ã£o salva e persistida localmente.");
    } catch {
      setSaveNotice("NÃ£o foi possÃ­vel gravar no navegador.");
    }
  };

  const handleSelectCatalogItem = (item: SlotCatalogItem) => {
    setAvatar((prev) => {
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
        const cur = new Set(prev.accessories || []);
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
    });
  };

  const isItemSelected = (item: SlotCatalogItem): boolean => {
    if (item.category === "hair") return avatar.hair === item.id;
    if (item.category === "face") return avatar.face === item.id;
    if (item.category === "upper_body") return (avatar.upperBody || avatar.outfit) === item.id;
    if (item.category === "lower_body") return (avatar.lowerBody || avatar.pants) === item.id;
    if (item.category === "footwear") return (avatar.footwear || avatar.shoes) === item.id;
    if (item.category === "uniform") return avatar.uniform === item.id;
    if (item.category === "accessories") return (avatar.accessories || []).includes(item.id);
    return false;
  };

  const currentCategory = CATEGORY_TABS.find((c) => c.id === activeTab) || CATEGORY_TABS[0];

  return (
    <div className="min-h-screen bg-[#070b12] text-slate-100 p-4 sm:p-6 overflow-x-hidden">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              ZAI AVATAR ENGINE â€” VIRTUAL WORLD EDITION
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Comparativo Visual 3D &amp; CatÃ¡logo Modular
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Base original Modern Habbo 3D / Toy-Like (Camila &amp; JoÃ£o) comparada lado a lado com Procedural (v1) e Quaternius [Reprovado].
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="preset-camila"
              onClick={() => handleSelectPreset("camila")}
              className={cn(
                "px-3.5 py-2 rounded-xl text-xs font-bold border transition",
                presetKey === "camila"
                  ? "bg-emerald-500 text-slate-950 border-emerald-400"
                  : "bg-slate-900 text-slate-300 border-white/10 hover:border-emerald-500/40",
              )}
            >
              Camila (Vendas)
            </button>
            <button
              type="button"
              data-testid="preset-joao"
              onClick={() => handleSelectPreset("joao")}
              className={cn(
                "px-3.5 py-2 rounded-xl text-xs font-bold border transition",
                presetKey === "joao"
                  ? "bg-emerald-500 text-slate-950 border-emerald-400"
                  : "bg-slate-900 text-slate-300 border-white/10 hover:border-emerald-500/40",
              )}
            >
              JoÃ£o (Corporativo)
            </button>
            <button
              type="button"
              data-testid="btn-save-compare"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-600/30 transition"
            >
              <Save className="w-3.5 h-3.5" />
              Salvar
            </button>
            <button
              type="button"
              data-testid="btn-reset-compare"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-900 text-slate-300 border border-white/10 hover:border-white/25 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar
            </button>
          </div>
        </header>

        {saveNotice && (
          <div className="px-4 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
            {saveNotice}
          </div>
        )}

        {/* 3-Column Live Engine Comparison */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Procedural */}
          <div className="rounded-2xl bg-[#0c121d] border border-white/10 p-4 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-200">1. Procedural (v1)</h2>
                <p className="text-xs text-slate-400">Fallback geomÃ©trico Three.js</p>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-white/10">
                LEGADO V1
              </span>
            </div>
            <div className="relative h-[300px] sm:h-[340px] rounded-xl overflow-hidden bg-slate-950/90 border border-white/5">
              <ZaiAvatarStage
                avatar={avatar}
                engineOverride="procedural"
                rotationY={rotationY}
                cameraPreset={cameraPreset}
                movement3D={spin360 ? "spin360" : activeAnim.movement3D}
                operationalState={activeAnim.operationalState}
                spinContinuous={spin360}
              />
            </div>
          </div>

          {/* Quaternius AAA (Rejected baseline) */}
          <div className="rounded-2xl bg-[#0c121d] border border-rose-500/30 p-4 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-200">2. Quaternius Realista</h2>
                <p className="text-xs text-rose-300/80">Anatomia realista Â· CabeÃ§a ~13%</p>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30">
                REPROVADO
              </span>
            </div>
            <div className="relative h-[300px] sm:h-[340px] rounded-xl overflow-hidden bg-slate-950/90 border border-white/5">
              <ZaiAvatarStage
                avatar={avatar}
                engineOverride="glb_aaa"
                rotationY={rotationY}
                cameraPreset={cameraPreset}
                movement3D={spin360 ? "spin360" : activeAnim.movement3D}
                operationalState={activeAnim.operationalState}
                spinContinuous={spin360}
              />
            </div>
          </div>

          {/* New ZAI Virtual World Edition */}
          <div className="rounded-2xl bg-[#0c161c] border-2 border-emerald-500/60 shadow-[0_0_30px_rgba(16,185,129,0.12)] p-4 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-extrabold text-white">3. ZAI Virtual World Edition</h2>
                <p className="text-xs text-emerald-300">Modern Habbo 3D Â· 28 ossos Â· ~29% cabeÃ§a</p>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                NOVO OFICIAL
              </span>
            </div>
            <div
              data-testid="vw-primary-stage"
              className="relative h-[300px] sm:h-[340px] rounded-xl overflow-hidden bg-slate-950/90 border border-emerald-500/25"
            >
              <ZaiAvatarStage
                avatar={avatar}
                engineOverride="virtual_world"
                rotationY={rotationY}
                cameraPreset={cameraPreset}
                movement3D={spin360 ? "spin360" : activeAnim.movement3D}
                operationalState={activeAnim.operationalState}
                spinContinuous={spin360}
              />
            </div>
          </div>
        </section>

        {/* Camera + Animations + Unified Portrait Row */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 rounded-2xl bg-[#0c121d] border border-white/10 p-4 space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
              <Camera className="w-4 h-4 text-emerald-400" />
              Ã‚ngulos de CÃ¢mera
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                { label: "Frente", deg: 0, preset: "full" as const },
                { label: "Perfil", deg: 90, preset: "full" as const },
                { label: "Costas", deg: 180, preset: "full" as const },
                { label: "Close", deg: 0, preset: "portrait" as const },
              ].map((ang) => {
                const active = !spin360 && cameraPreset === ang.preset && (ang.preset === "portrait" || rotationY === ang.deg);
                return (
                  <button
                    key={ang.label}
                    type="button"
                    onClick={() => {
                      setSpin360(false);
                      setRotationY(ang.deg);
                      setCameraPreset(ang.preset);
                    }}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-semibold border transition",
                      active
                        ? "bg-emerald-500 text-slate-950 border-emerald-400"
                        : "bg-slate-900 text-slate-300 border-white/10 hover:border-emerald-500/40",
                    )}
                  >
                    {ang.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setSpin360((v) => !v)}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-semibold border transition",
                  spin360
                    ? "bg-emerald-500 text-slate-950 border-emerald-400"
                    : "bg-slate-900 text-slate-300 border-white/10 hover:border-emerald-500/40",
                )}
              >
                360Â°
              </button>
            </div>

            <div className="pt-2 border-t border-white/10 flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl overflow-hidden border border-emerald-500/40 bg-slate-950 shrink-0">
                <AgentAvatarPortrait
                  avatarConfig={avatar}
                  name={presetKey === "joao" ? "JoÃ£o" : "Camila"}
                  state={activeAnim.operationalState}
                  className="w-full h-full"
                />
              </div>
              <div>
                <div className="text-xs font-bold text-white">Retrato Unificado (Cards / Inbox)</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Mesmo modelo 3D Virtual World aplicado nos cards de atendentes e painel.
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 rounded-2xl bg-[#0c121d] border border-white/10 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
              <Play className="w-4 h-4 text-emerald-400" />
              11 AnimaÃ§Ãµes Sem DeformaÃ§Ã£o (ZAI_VW_Rig)
            </div>
            <div className="flex flex-wrap gap-2">
              {ANIMATION_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`anim-btn-${opt.id}`}
                  onClick={() => {
                    setSpin360(false);
                    setActiveAnimId(opt.id);
                  }}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-semibold border transition",
                    activeAnimId === opt.id
                      ? "bg-emerald-500/20 text-emerald-300 border-emerald-400"
                      : "bg-slate-900 text-slate-300 border-white/10 hover:border-white/25",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Modular Catalog Selector with Real 256x256 Orthographic 3D Thumbnails */}
        <section className="rounded-2xl bg-[#0c121d] border border-white/10 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
              <Layers className="w-4 h-4 text-emerald-400" />
              CustomizaÃ§Ã£o Modular com Miniaturas 3D OrtogrÃ¡ficas (256Ã—256)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-bold border transition",
                    activeTab === tab.id
                      ? "bg-emerald-500 text-slate-950 border-emerald-400"
                      : "bg-slate-900 text-slate-300 border-white/10 hover:border-emerald-500/35",
                  )}
                >
                  {tab.label} ({tab.items.length})
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {currentCategory.items.map((item) => {
              const selected = isItemSelected(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`catalog-item-${item.id}`}
                  onClick={() => handleSelectCatalogItem(item)}
                  className={cn(
                    "group relative rounded-xl p-2.5 border text-left transition flex flex-col items-center gap-2",
                    selected
                      ? "border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/50"
                      : "border-white/10 bg-slate-900/70 hover:border-emerald-500/40",
                  )}
                >
                  {selected && (
                    <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center z-10">
                      <Check className="w-3 h-3 stroke-[3]" />
                    </span>
                  )}
                  <AvatarItemPreview
                    itemId={item.id}
                    spriteRef={item.spriteRef}
                    gender={avatar.body || "female"}
                    focus={currentCategory.focus}
                    title={item.name}
                    accentColor={item.thumbnailSpec.accentColor}
                    hairColor={avatar.hairColor}
                    skinTone={avatar.skin}
                    baseAvatar={avatar}
                    selected={selected}
                    size="md"
                    className="w-20 h-20 rounded-xl"
                  />
                  <span className="text-xs font-semibold text-slate-200 text-center line-clamp-1">
                    {item.name}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}


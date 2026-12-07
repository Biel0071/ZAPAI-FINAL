import React, { useMemo, useRef, useState } from "react";
import { Check, Info, Play, RotateCw, Save, SlidersHorizontal, Sparkles } from "lucide-react";
import { ZaiAvatarStage } from "@/components/avatar-engine/avatar3d/ZaiAvatarStage";
import type { SlotCatalogItem } from "@/components/avatar-engine/avatar3d/slotCatalog";
import { AvatarCustomizationPanel } from "./AvatarCustomizationPanel";
import { AvatarDetailsPanel } from "./AvatarDetailsPanel";
import {
  STUDIO_ANIMATION_OPTIONS,
  STUDIO_PRESETS,
  applyItemToAvatar,
  loadStudioStore,
  saveStudioStore,
  type StudioPersistedStore,
  type StudioPresetId,
} from "./avatarStudioPresets";
import { cn } from "@/core/lib/utils";

type StudioDrawerMode = "none" | "customize" | "details";

export default function AvatarStudioPage() {
  const [store, setStore] = useState<StudioPersistedStore>(() => loadStudioStore());
  const [drawerMode, setDrawerMode] = useState<StudioDrawerMode>("none");
  const [showAnimations, setShowAnimations] = useState<boolean>(false);
  const [activeAnimId, setActiveAnimId] = useState<string>("idle");
  const [cameraPreset, setCameraPreset] = useState<"full" | "portrait">("full");
  const [savedToast, setSavedToast] = useState<boolean>(false);

  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);

  const activePreset = STUDIO_PRESETS[store.activePresetId];
  const avatar = store.presets[store.activePresetId];

  const activeAnim = useMemo(
    () => STUDIO_ANIMATION_OPTIONS.find((a) => a.id === activeAnimId) || STUDIO_ANIMATION_OPTIONS[0],
    [activeAnimId],
  );

  const handleSelectPreset = (presetId: StudioPresetId) => {
    setStore((prev) => {
      const next: StudioPersistedStore = { ...prev, activePresetId: presetId };
      saveStudioStore(next);
      return next;
    });
    setCameraPreset("full");
    setActiveAnimId("idle");
  };

  const handleSelectItem = (item: SlotCatalogItem) => {
    setStore((prev) => {
      const pid = prev.activePresetId;
      const updatedAvatar = applyItemToAvatar(prev.presets[pid], item);
      return {
        ...prev,
        presets: {
          ...prev.presets,
          [pid]: updatedAvatar,
        },
      };
    });
    setSavedToast(false);
  };

  const handleSaveChanges = () => {
    const ok = saveStudioStore(store);
    if (ok) {
      setSavedToast(true);
      window.setTimeout(() => setSavedToast(false), 2600);
    }
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerStartRef.current) return;
    const dx = Math.abs(e.clientX - pointerStartRef.current.x);
    const dy = Math.abs(e.clientY - pointerStartRef.current.y);
    pointerStartRef.current = null;
    // Open Details only on genuine click/tap (< 5px movement), never during 360° orbit drags
    if (dx < 5 && dy < 5) {
      setDrawerMode((cur) => (cur === "details" ? "none" : "details"));
    }
  };

  const toggleDetails = () => {
    setDrawerMode((cur) => {
      const next = cur === "details" ? "none" : "details";
      if (next === "none") setCameraPreset("full");
      return next;
    });
  };

  const toggleCustomize = () => {
    setCameraPreset("full");
    setDrawerMode((cur) => (cur === "customize" ? "none" : "customize"));
  };

  return (
    <div className="min-h-screen bg-[#070b12] text-slate-100 flex flex-col overflow-x-hidden">
      {/* Minimal Clean Top Header */}
      <header className="w-full max-w-7xl mx-auto px-4 sm:px-8 pt-5 pb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-white">ZAI Avatar Studio</h1>
          </div>
        </div>

        {/* Ready Characters Switcher + Discreet Details & Animations Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Personagens prontos"
            className="inline-flex items-center p-1 rounded-2xl bg-[#0d1420] border border-white/10"
          >
            {(["camila", "joao"] as StudioPresetId[]).map((pid) => {
              const meta = STUDIO_PRESETS[pid];
              const isActive = store.activePresetId === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  data-testid={`studio-preset-${pid}`}
                  onClick={() => handleSelectPreset(pid)}
                  className={cn(
                    "px-3.5 py-1.5 rounded-xl text-xs font-semibold transition",
                    isActive
                      ? "bg-emerald-500 text-slate-950 shadow-sm"
                      : "text-slate-300 hover:text-white",
                  )}
                >
                  {meta.name} — {meta.role}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="btn-open-details"
            onClick={toggleDetails}
            className={cn(
              "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition",
              drawerMode === "details"
                ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                : "bg-[#0d1420] text-slate-300 border-white/10 hover:border-white/25 hover:text-white",
            )}
          >
            <Info className="w-3.5 h-3.5" />
            Detalhes
          </button>

          <button
            type="button"
            data-testid="btn-toggle-animations"
            onClick={() => setShowAnimations((v) => !v)}
            className={cn(
              "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition",
              showAnimations
                ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                : "bg-[#0d1420] text-slate-300 border-white/10 hover:border-white/25 hover:text-white",
            )}
          >
            <Play className="w-3.5 h-3.5" />
            Animações
          </button>
        </div>
      </header>

      {/* Main Content: ~65% Hero 3D Avatar Area + Optional On-Demand Side/Bottom Panel */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-8 py-4 flex flex-col lg:flex-row items-stretch justify-center gap-6">
        {/* Hero 3D Stage Column */}
        <section className="flex-1 flex flex-col items-center justify-between gap-4">
          <div
            data-testid="studio-hero-stage"
            onPointerDown={handleStagePointerDown}
            onPointerUp={handleStagePointerUp}
            className="relative w-full h-[60vh] min-h-[430px] lg:h-[66vh] lg:min-h-[540px] rounded-3xl overflow-hidden border border-white/10 bg-[radial-gradient(ellipse_at_50%_42%,rgba(16,185,129,0.12),rgba(11,17,27,0.96)_68%)] shadow-[0_30px_90px_rgba(0,0,0,0.55)]"
          >
            <ZaiAvatarStage
              avatar={avatar}
              engineOverride="virtual_world"
              cameraPreset={cameraPreset}
              movement3D={activeAnim.movement3D}
              operationalState={activeAnim.operationalState}
              enableCameraControls
            />

            {/* Subtle 360° hint pill */}
            <div className="pointer-events-none absolute top-4 left-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/35 backdrop-blur-md border border-white/10 text-[11px] font-medium text-slate-300">
              <RotateCw className="w-3 h-3 text-emerald-400" />
              Arraste para girar 360°
            </div>

            {savedToast && (
              <div
                data-testid="studio-saved-toast"
                className="pointer-events-none absolute top-4 right-4 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-500/50 text-emerald-200 text-xs font-semibold backdrop-blur-md"
              >
                <Check className="w-3.5 h-3.5" />
                Alterações salvas
              </div>
            )}
          </div>

          {/* Secondary Animations Drawer (only visible when requested) */}
          {showAnimations && (
            <div
              data-testid="animations-drawer"
              className="w-full rounded-2xl bg-[#0c121c]/95 border border-white/10 px-4 py-3.5 flex flex-wrap items-center gap-2"
            >
              <span className="text-xs font-semibold text-slate-400 mr-1">Animações:</span>
              {STUDIO_ANIMATION_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`studio-anim-${opt.id}`}
                  onClick={() => setActiveAnimId(opt.id)}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-semibold border transition",
                    activeAnimId === opt.id
                      ? "bg-emerald-500 text-slate-950 border-emerald-400"
                      : "bg-slate-900/80 text-slate-300 border-white/10 hover:border-emerald-500/35 hover:text-white",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {/* Clean Bottom Bar: Character Name + Primary & Secondary CTA */}
          <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-4 pt-1 pb-4">
            <button
              type="button"
              onClick={toggleDetails}
              className="text-center sm:text-left group cursor-pointer"
            >
              <div data-testid="studio-character-name" className="text-xl sm:text-2xl font-extrabold text-white group-hover:text-emerald-300 transition">
                {activePreset.name}
              </div>
              <div className="text-xs sm:text-sm text-slate-400">
                {activePreset.role} · Toque no avatar para detalhes
              </div>
            </button>

            <div className="flex flex-wrap items-center justify-center gap-3 w-full sm:w-auto">
              <button
                type="button"
                data-testid="btn-customize-avatar"
                onClick={toggleCustomize}
                className={cn(
                  "flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl text-sm font-bold transition shadow-lg",
                  drawerMode === "customize"
                    ? "bg-emerald-400 text-slate-950 shadow-emerald-500/20"
                    : "bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-emerald-500/20",
                )}
              >
                <SlidersHorizontal className="w-4 h-4" />
                Personalizar avatar
              </button>

              <button
                type="button"
                data-testid="btn-save-avatar"
                onClick={handleSaveChanges}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl text-sm font-semibold bg-[#0e1624] hover:bg-[#142033] text-slate-100 border border-white/15 hover:border-emerald-500/40 transition"
              >
                <Save className="w-4 h-4 text-emerald-400" />
                Salvar alterações
              </button>
            </div>
          </div>
        </section>

        {/* On-Demand Right / Bottom Panel (Customization OR Details) */}
        {drawerMode === "customize" && (
          <AvatarCustomizationPanel
            avatar={avatar}
            onSelectItem={handleSelectItem}
            onClose={() => setDrawerMode("none")}
          />
        )}

        {drawerMode === "details" && (
          <AvatarDetailsPanel
            presetId={store.activePresetId}
            avatar={avatar}
            animLabel={activeAnim.label}
            cameraPreset={cameraPreset}
            onToggleCameraPreset={() =>
              setCameraPreset((cur) => (cur === "portrait" ? "full" : "portrait"))
            }
            onOpenCustomize={() => {
              setCameraPreset("full");
              setDrawerMode("customize");
            }}
            onClose={() => {
              setCameraPreset("full");
              setDrawerMode("none");
            }}
          />
        )}
      </main>
    </div>
  );
}

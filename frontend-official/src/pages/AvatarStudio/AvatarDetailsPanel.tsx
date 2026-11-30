import React from "react";
import { X, ZoomIn, ZoomOut, SlidersHorizontal, Sparkles } from "lucide-react";
import type { AgentAvatarConfig } from "@/components/avatar-engine/AvatarDefinition";
import { AgentAvatarPortrait } from "@/components/avatar-engine/AgentAvatarPortrait";
import {
  STUDIO_PRESETS,
  resolveAvatarDetailsSummary,
  type StudioPresetId,
} from "./avatarStudioPresets";
import { cn } from "@/core/lib/utils";

interface AvatarDetailsPanelProps {
  presetId: StudioPresetId;
  avatar: AgentAvatarConfig;
  animLabel: string;
  cameraPreset: "full" | "portrait";
  onToggleCameraPreset: () => void;
  onOpenCustomize: () => void;
  onClose: () => void;
}

export const AvatarDetailsPanel: React.FC<AvatarDetailsPanelProps> = ({
  presetId,
  avatar,
  animLabel,
  cameraPreset,
  onToggleCameraPreset,
  onOpenCustomize,
  onClose,
}) => {
  const preset = STUDIO_PRESETS[presetId];
  const summary = resolveAvatarDetailsSummary(avatar, animLabel);

  return (
    <aside
      data-testid="avatar-details-panel"
      className="w-full lg:w-[400px] shrink-0 rounded-3xl bg-[#0c121c]/95 border border-white/10 p-5 sm:p-6 flex flex-col gap-5 shadow-2xl backdrop-blur-md"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <div className="w-14 h-14 rounded-2xl overflow-hidden border border-emerald-500/40 bg-slate-950 shrink-0">
            <AgentAvatarPortrait
              avatarConfig={avatar}
              name={preset.name}
              state={avatar.animationState}
              className="w-full h-full"
            />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-white leading-tight">{preset.name}</h2>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                {preset.role}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">{preset.tagline}</p>
          </div>
        </div>
        <button
          type="button"
          data-testid="btn-close-details"
          onClick={onClose}
          aria-label="Voltar para visualização simples"
          className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Simple vs Close-up Toggle */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="btn-toggle-detail-zoom"
          onClick={onToggleCameraPreset}
          className={cn(
            "flex-1 inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold border transition",
            cameraPreset === "portrait"
              ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
              : "bg-slate-900/80 text-slate-200 border-white/10 hover:border-emerald-500/35",
          )}
        >
          {cameraPreset === "portrait" ? (
            <>
              <ZoomOut className="w-3.5 h-3.5" />
              Visualização simples
            </>
          ) : (
            <>
              <ZoomIn className="w-3.5 h-3.5" />
              Ampliar rosto e detalhes
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onOpenCustomize}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Personalizar
        </button>
      </div>

      {/* Human-friendly Specification Rows */}
      <div className="space-y-2.5 text-sm">
        <DetailRow label="Aparência atual" value={summary.appearance} />
        <DetailRow label="Cabelo selecionado" value={summary.hair} />
        <DetailRow label="Rosto" value={summary.face} />
        <DetailRow label="Vestimenta" value={summary.wardrobe} />
        <DetailRow
          label="Acessórios"
          value={summary.accessories.length > 0 ? summary.accessories.join(", ") : "Nenhum acessório ativo"}
        />
        <DetailRow label="Estilo" value={summary.styleName} />
        <div className="rounded-2xl bg-slate-900/70 border border-white/5 px-4 py-3 flex items-center justify-between">
          <span className="text-xs font-medium text-slate-400">Animação atual</span>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
            <Sparkles className="w-3.5 h-3.5" />
            {summary.animation}
          </span>
        </div>
      </div>
    </aside>
  );
};

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-slate-900/70 border border-white/5 px-4 py-3 flex flex-col gap-0.5">
      <span className="text-[11px] font-medium text-slate-400">{label}</span>
      <span className="text-xs sm:text-sm font-semibold text-slate-100 leading-snug">{value}</span>
    </div>
  );
}

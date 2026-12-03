import React, { useState } from "react";
import { ArrowLeft, Check, ChevronRight, X } from "lucide-react";
import type { AgentAvatarConfig } from "@/components/avatar-engine/AvatarDefinition";
import { AvatarItemPreview } from "@/components/avatar-engine/AvatarItemPreview";
import type { SlotCatalogItem } from "@/components/avatar-engine/avatar3d/slotCatalog";
import {
  STUDIO_CATEGORIES,
  getSelectedLabelForCategory,
  isItemSelectedInAvatar,
  type StudioCategoryId,
} from "./avatarStudioPresets";
import { cn } from "@/core/lib/utils";

interface AvatarCustomizationPanelProps {
  avatar: AgentAvatarConfig;
  onSelectItem: (item: SlotCatalogItem) => void;
  onClose: () => void;
}

export const AvatarCustomizationPanel: React.FC<AvatarCustomizationPanelProps> = ({
  avatar,
  onSelectItem,
  onClose,
}) => {
  // Always starts with all categories closed so the user opens only what they want to edit.
  const [activeCategoryId, setActiveCategoryId] = useState<StudioCategoryId | null>(null);

  const activeCategory = STUDIO_CATEGORIES.find((c) => c.id === activeCategoryId) || null;

  return (
    <aside
      data-testid="customization-panel"
      className="w-full lg:w-[420px] shrink-0 rounded-3xl bg-[#0c121c]/95 border border-white/10 p-5 sm:p-6 flex flex-col gap-4 shadow-2xl backdrop-blur-md"
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
        {activeCategory ? (
          <button
            type="button"
            data-testid="btn-back-categories"
            onClick={() => setActiveCategoryId(null)}
            className="inline-flex items-center gap-2 text-sm font-bold text-white hover:text-emerald-300 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{activeCategory.label}</span>
          </button>
        ) : (
          <div>
            <h2 className="text-base font-bold text-white">Personalizar avatar</h2>
            <p className="text-xs text-slate-400">Escolha uma categoria para editar</p>
          </div>
        )}

        <button
          type="button"
          data-testid="btn-close-customization"
          onClick={onClose}
          aria-label="Fechar personalização"
          className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Either clean collapsed Category List OR Single Category Item Gallery */}
      {!activeCategory ? (
        <div data-testid="category-list" className="flex flex-col gap-2">
          {STUDIO_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              data-testid={`studio-cat-${cat.id}`}
              onClick={() => setActiveCategoryId(cat.id)}
              className="w-full rounded-2xl bg-slate-900/75 hover:bg-slate-900 border border-white/10 hover:border-emerald-500/40 px-4 py-3.5 flex items-center justify-between gap-3 text-left transition group"
            >
              <div>
                <div className="text-sm font-semibold text-white group-hover:text-emerald-300 transition">
                  {cat.label}
                </div>
                <div className="text-xs text-slate-400 mt-0.5 line-clamp-1">
                  {getSelectedLabelForCategory(avatar, cat.id)}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-white/5 text-slate-400">
                  {cat.items.length}
                </span>
                <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-emerald-400 transition" />
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div
          data-testid="category-items-grid"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-3 max-h-[56vh] overflow-y-auto pr-1"
        >
          {activeCategory.items.map((item) => {
            const selected = isItemSelectedInAvatar(avatar, item);
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`studio-item-${item.id}`}
                onClick={() => onSelectItem(item)}
                className={cn(
                  "relative rounded-2xl p-3 border text-center transition flex flex-col items-center gap-2.5",
                  selected
                    ? "border-emerald-500 bg-emerald-500/12 ring-1 ring-emerald-500/50"
                    : "border-white/10 bg-slate-900/70 hover:border-emerald-500/40 hover:bg-slate-900",
                )}
              >
                {selected && (
                  <span className="absolute top-2.5 right-2.5 w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center z-10 shadow">
                    <Check className="w-3 h-3 stroke-[3]" />
                  </span>
                )}
                <AvatarItemPreview
                  itemId={item.id}
                  spriteRef={item.spriteRef}
                  gender={avatar.body || "female"}
                  focus={activeCategory.focus}
                  title={item.name}
                  accentColor={item.thumbnailSpec.accentColor}
                  hairColor={avatar.hairColor}
                  skinTone={avatar.skin}
                  baseAvatar={avatar}
                  selected={selected}
                  size="md"
                  className="w-20 h-20 rounded-xl"
                />
                <span className="text-xs font-semibold text-slate-100 leading-tight line-clamp-2">
                  {item.name}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </aside>
  );
};

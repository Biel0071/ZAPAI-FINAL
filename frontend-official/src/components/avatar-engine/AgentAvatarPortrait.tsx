import React, { useEffect, useState } from "react";
import { cn } from "@/core/lib/utils";
import { ZaiAvatarRenderer } from "./ZaiAvatarRenderer";
import type { AgentAvatarConfig, AnimationState } from "./AvatarDefinition";
import { getAvatar3DSnapshotVersion } from "./avatar3d/look3d";
import { renderAvatarPortraitGLBAsync } from "./avatar3d/glb/thumbnailRendererGLB";

interface AgentAvatarPortraitProps {
  avatarConfig?: Partial<AgentAvatarConfig> | null;
  name: string;
  state?: AnimationState;
  className?: string;
}

/** Uses the current Studio snapshot so every attendant surface shows the same portrait. */
export function AgentAvatarPortrait({
  avatarConfig,
  name,
  state = "WAITING",
  className,
}: AgentAvatarPortraitProps) {
  const avatar = avatarConfig || {};
  const snapshotVersion = getAvatar3DSnapshotVersion(avatar);
  const hasCurrentSnapshot = Boolean(
    avatar.snapshotDataUrl && avatar.snapshotVersion === snapshotVersion,
  );
  const hasSavedAppearance = hasAvatarAppearance(avatarConfig);
  const [generatedPortrait, setGeneratedPortrait] = useState<{
    version: string;
    dataUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!avatarConfig || !hasSavedAppearance || hasCurrentSnapshot) {
      setGeneratedPortrait(null);
      return;
    }

    let current = true;
    void renderAvatarPortraitGLBAsync(avatarConfig).then((dataUrl) => {
      if (current) {
        setGeneratedPortrait(dataUrl ? { version: snapshotVersion, dataUrl } : null);
      }
    });
    return () => {
      current = false;
    };
  }, [avatarConfig, hasCurrentSnapshot, hasSavedAppearance, snapshotVersion]);

  const hasResolvedGLBPortrait = hasCurrentSnapshot || generatedPortrait?.version === snapshotVersion;
  const renderedAvatar =
    !hasCurrentSnapshot && generatedPortrait?.version === snapshotVersion
      ? {
          ...avatar,
          snapshotDataUrl: generatedPortrait.dataUrl,
          snapshotVersion,
        }
      : avatar;

  return (
    <div
      data-attendant-avatar-portrait="true"
      data-avatar-fallback={hasResolvedGLBPortrait ? "false" : "true"}
      role="img"
      aria-label={`Retrato 3D de ${name}`}
      title={hasResolvedGLBPortrait ? `Retrato 3D oficial de ${name}` : `${name} (fallback visual — salve no Studio para capturar retrato 3D)`}
      className={cn("relative flex shrink-0 items-center justify-center overflow-hidden", className)}
    >
      <ZaiAvatarRenderer
        avatar={renderedAvatar}
        state={state}
        size="sm"
        cropFocus="portrait"
        showAura={false}
        showBrandingLayer={false}
      />
    </div>
  );
}

function hasAvatarAppearance(avatar?: Partial<AgentAvatarConfig> | null): boolean {
  if (!avatar) return false;
  const fields: Array<keyof AgentAvatarConfig> = [
    "body", "base", "skin", "hair", "hairColor", "face", "eyes", "eyebrows", "mouth",
    "facialHair", "glasses", "headset", "clothing", "outfit", "upperBody", "lowerBody",
    "pants", "footwear", "shoes", "style", "uniform", "workObject", "accessories", "branding", "slots",
  ];
  return fields.some((field) => {
    const value = avatar[field];
    if (typeof value === "string") return value.trim().length > 0;
    if (Array.isArray(value)) return value.length > 0;
    if (value && typeof value === "object") return Object.keys(value).length > 0;
    return false;
  });
}

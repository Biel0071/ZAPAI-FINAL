import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentAvatarPortrait } from "../AgentAvatarPortrait";
import type { AgentAvatarConfig } from "../AvatarDefinition";
import { getAvatar3DSnapshotVersion } from "../avatar3d/look3d";
import { renderAvatarPortraitGLBAsync } from "../avatar3d/glb/thumbnailRendererGLB";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock("../avatar3d/glb/thumbnailRendererGLB", () => ({
  renderAvatarPortraitGLBAsync: vi.fn(),
}));

const renderPortrait = vi.mocked(renderAvatarPortraitGLBAsync);

async function mountPortrait(avatarConfig: Partial<AgentAvatarConfig> | null | undefined) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  await act(async () => {
    root.render(<AgentAvatarPortrait avatarConfig={avatarConfig} name="Ana" />);
    await Promise.resolve();
    await Promise.resolve();
  });
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
    },
  };
}

describe("AgentAvatarPortrait", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem("zai_avatar_engine", "glb");
  });

  it("renders a fresh GLB portrait from the saved appearance when its snapshot is missing", async () => {
    const avatar = { agentId: "ana", hair: "hair_07", skin: "dark" } as AgentAvatarConfig;
    const portrait = "data:image/png;base64,cmV0cmF0bw==";
    renderPortrait.mockResolvedValue(portrait);

    const mounted = await mountPortrait(avatar);
    try {
      expect(mounted.container.querySelector('[data-avatar-snapshot="true"]')?.getAttribute("src"))
        .toBe(portrait);
      expect(renderPortrait).toHaveBeenCalledWith(avatar);
    } finally {
      await mounted.unmount();
    }
  });

  it("keeps the explicit unavailable state when no saved appearance exists", async () => {
    const mounted = await mountPortrait({});
    try {
      expect(mounted.container.querySelector('[data-avatar-portrait-pending="true"]')).not.toBeNull();
      expect(renderPortrait).not.toHaveBeenCalled();
    } finally {
      await mounted.unmount();
    }
  });

  it("does not replace a current Studio snapshot with a background render", async () => {
    const avatar = { agentId: "ana", hair: "hair_07" } as AgentAvatarConfig;
    const savedAvatar = {
      ...avatar,
      snapshotDataUrl: "data:image/png;base64,c2F2ZWQ=",
      snapshotVersion: getAvatar3DSnapshotVersion(avatar),
    };
    const mounted = await mountPortrait(savedAvatar);
    try {
      expect(mounted.container.querySelector('[data-avatar-snapshot="true"]')?.getAttribute("src"))
        .toBe("data:image/png;base64,c2F2ZWQ=");
      expect(renderPortrait).not.toHaveBeenCalled();
    } finally {
      await mounted.unmount();
    }
  });
});

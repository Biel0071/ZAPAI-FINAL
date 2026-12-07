import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BONE_RETARGET_MAP, normalizeBoneName } from "../avatar3d/glb/avatarGLBCompositor";
import {
  getActiveAvatarEngine,
  normalizeAvatarEngineKind,
  setAvatarEnginePreference,
} from "../avatar3d/avatarEngineFlag";
import { AgentAvatarPortrait } from "../AgentAvatarPortrait";
import type { AgentAvatarConfig } from "../AvatarDefinition";
import { renderAvatarPortraitGLBAsync } from "../avatar3d/glb/thumbnailRendererGLB";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock("../avatar3d/glb/thumbnailRendererGLB", () => ({
  renderAvatarPortraitGLBAsync: vi.fn(),
}));

const renderPortrait = vi.mocked(renderAvatarPortraitGLBAsync);

describe("Avatar GLB Retarget Adapter, Feature Flag & Explicit Fallback", () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container?.remove();
    container = null;
  });

  it("maps KayKit, Quaternius UBC, Mixamo, and VRM bones via BONE_RETARGET_MAP & normalizeBoneName", () => {
    expect(BONE_RETARGET_MAP.pelvis).toBe("hips");
    expect(BONE_RETARGET_MAP.spine_01).toBe("spine");
    expect(BONE_RETARGET_MAP.spine_02).toBe("chest");
    expect(BONE_RETARGET_MAP.neck_01).toBe("neck");
    expect(BONE_RETARGET_MAP.clavicle_l).toBe("shoulder.l");
    expect(BONE_RETARGET_MAP.thigh_l).toBe("upperleg.l");

    expect(normalizeBoneName("pelvis")).toBe("hips");
    expect(normalizeBoneName("mixamorig:Hips")).toBe("hips");
    expect(normalizeBoneName("mixamorig:LeftArm")).toBe("upperarm.l");
    expect(normalizeBoneName("J_Bip_C_Hips")).toBe("hips");
    expect(normalizeBoneName("J_Bip_C_Head")).toBe("head");
    expect(normalizeBoneName("Head")).toBe("head");
  });

  it("keeps 'virtual_world' as default and resolves 'glb' / 'glb_aaa' rollback via URL param or localStorage", () => {
    expect(normalizeAvatarEngineKind("virtual_world")).toBe("virtual_world");
    expect(normalizeAvatarEngineKind("glb")).toBe("glb");
    expect(normalizeAvatarEngineKind("glb_aaa")).toBe("glb_aaa");
    expect(normalizeAvatarEngineKind("GLB_AAA")).toBe("glb_aaa");
    expect(normalizeAvatarEngineKind("aaa")).toBe("glb_aaa");
    expect(normalizeAvatarEngineKind("unknown")).toBeNull();

    expect(getActiveAvatarEngine()).toBe("virtual_world");

    setAvatarEnginePreference("glb_aaa");
    expect(getActiveAvatarEngine()).toBe("glb_aaa");

    setAvatarEnginePreference("glb");
    expect(getActiveAvatarEngine()).toBe("glb");

    setAvatarEnginePreference(null);
    expect(getActiveAvatarEngine()).toBe("virtual_world");

    window.history.replaceState({}, "", "/attendants?avatarEngine=glb_aaa");
    expect(getActiveAvatarEngine()).toBe("glb_aaa");
  });

  it("marks data-avatar-fallback='false' when GLB portrait resolves and 'true' on explicit fallback", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    // Case 1: GLB snapshot resolves cleanly -> data-avatar-fallback="false"
    const avatar: AgentAvatarConfig = { agentId: "camila", hair: "hair_03", skin: "light" } as AgentAvatarConfig;
    renderPortrait.mockResolvedValueOnce("data:image/png;base64,YWFh");

    await act(async () => {
      root!.render(React.createElement(AgentAvatarPortrait, { avatarConfig: avatar, name: "Camila" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    const resolvedNode = container.querySelector("[data-avatar-fallback]");
    expect(resolvedNode?.getAttribute("data-avatar-fallback")).toBe("false");

    // Case 2: No saved appearance / explicit fallback -> data-avatar-fallback="true"
    await act(async () => {
      root!.render(React.createElement(AgentAvatarPortrait, { avatarConfig: {}, name: "Camila" }));
      await Promise.resolve();
    });

    const fallbackNode = container.querySelector("[data-avatar-fallback]");
    expect(fallbackNode?.getAttribute("data-avatar-fallback")).toBe("true");
  });
});

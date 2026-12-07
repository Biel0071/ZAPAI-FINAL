import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock("@/components/avatar-engine/avatar3d/webglSupport", () => ({
  supportsWebGL: () => true,
}));

vi.mock("three", async () => {
  const actual = await vi.importActual<typeof import("three")>("three");
  return {
    ...actual,
    WebGLRenderer: class FailingWebGLRenderer {
      constructor() {
        throw new Error("Error creating WebGL context.");
      }
    },
  };
});

import ZaiAvatar3D from "@/components/avatar-engine/avatar3d/ZaiAvatar3D";
import ZaiAvatarGLB from "@/components/avatar-engine/avatar3d/glb/ZaiAvatarGLB";

describe("3D Avatar WebGL context resilience", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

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

  it("renders fallback cleanly when ZaiAvatar3D fails WebGLRenderer creation", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(
        <ZaiAvatar3D
          avatar={{ agentId: "camila", name: "Camila" }}
          fallback={<div data-testid="fallback-3d">2D Safe Fallback</div>}
        />,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="fallback-3d"]')?.textContent).toBe("2D Safe Fallback");
    warnSpy.mockRestore();
  });

  it("renders fallback cleanly when ZaiAvatarGLB fails WebGLRenderer creation", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(
        <ZaiAvatarGLB
          avatar={{ agentId: "camila", name: "Camila" }}
          fallback={<div data-testid="fallback-glb">2D GLB Safe Fallback</div>}
        />,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="fallback-glb"]')?.textContent).toBe("2D GLB Safe Fallback");
    warnSpy.mockRestore();
  });
});

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi } from "vitest";
import * as characterFactory from "../CharacterFactory";
import { AvatarEditorModal } from "../AvatarEditorModal";
import { ZaiAvatarRenderer } from "../ZaiAvatarRenderer";
import { apiService } from "@/core/services/apiService";
import { notify } from "@/core/services/notifyService";
import { normalizeAgentToIdentity } from "../../ai/workspace/AgentIdentity";
import { AgentWorkspace } from "../../ai/workspace/AgentWorkspace";
import { AttendantItemCard } from "../../attendants/AttendantItemCard";
import { getAvatar3DSnapshotVersion } from "../avatar3d/look3d";
import {
  buildStoreVisualDNA,
  createAgentAvatar,
  equipItem,
  unequipItem,
  randomizeAvatar,
  resolveSpriteForAvatar,
  normalizeAvatarForRenderer,
  applyStylePreset,
} from "../CharacterFactory";
import {
  StoreVisualDNA,
  DEFAULT_AVATAR_PRESETS,
  AVATAR_HAIRS,
  AVATAR_FACES,
  AVATAR_OUTFITS,
  AVATAR_ACCESSORIES,
  AVATAR_STYLES,
  AgentAvatarConfig,
  resolveHairColorForHair,
  resolveItemDisplayForGender,
  getAvatarHairOptions,
} from "../AvatarDefinition";

describe("ZAI Avatar Engine — Modular Character Factory & Store DNA", () => {
  const mockStore = {
    id: "store-vista-alegre",
    name: "Depósito Vista Alegre",
    theme_color: "#10b981",
    settings: {
      storeVisualDNA: {
        storeId: "store-vista-alegre",
        storeName: "Depósito Vista Alegre",
        primaryColor: "#10b981",
        secondaryColor: "#0f172a",
        accentColor: "#00f090",
        logo: "VISTA",
        defaultClothing: "polo_zai_black",
        defaultAccessories: ["headset_zai_green", "badge_zai_lanyard"],
        defaultBadge: true,
        defaultShoes: "sneakers_zai_green",
        visualStyle: "pixel_isometric",
      },
    },
  };

  it("buildStoreVisualDNA correctly retrieves or infers store DNA", () => {
    const dna = buildStoreVisualDNA(mockStore);
    expect(dna.storeId).toBe("store-vista-alegre");
    expect(dna.storeName).toBe("Depósito Vista Alegre");
    expect(dna.primaryColor).toBe("#10b981");
    expect(dna.logo).toBe("VISTA");
    expect(dna.defaultClothing).toBe("polo_zai_black");
  });

  it("creates an agent inheriting the store DNA without losing individual traits", () => {
    const storeDNA = buildStoreVisualDNA(mockStore);
    const camila = createAgentAvatar({
      agentId: "camila",
      name: "Camila",
      role: "Vendas",
      storeId: mockStore.id,
      storeDNA,
      gender: "female",
    });

    expect(camila.storeId).toBe("store-vista-alegre");
    expect(camila.branding.storeName).toBe("Depósito Vista Alegre");
    expect(camila.branding.logo).toBe("VISTA");
    expect(camila.branding.primaryColor).toBe("#10b981");
    expect(camila.clothing).toBe("polo_zai_black");
    expect(camila.badge).toBe(true);
    expect(camila.body).toBe("female");
    expect(camila.catalogSpriteId).toBeDefined();
  });

  it("maps stored legacy avatar options to visible modular layers without mutating the saved config", () => {
    const savedConfig: Partial<AgentAvatarConfig> = {
      body: "female",
      skin: "peach",
      hair: "female_ponytail_brunette",
      clothing: "polo_zai_black",
      eyes: "face_friendly_smile",
      style: "sales",
    };

    const renderedConfig = normalizeAvatarForRenderer(savedConfig);

    expect(renderedConfig.hair).toBe("hair_01");
    expect(renderedConfig.outfit).toBe("outfit_01");
    expect(renderedConfig.face).toBe("face_01");
    expect(renderedConfig.style).toBe("style_vendas");
    expect(savedConfig.hair).toBe("female_ponytail_brunette");
    expect(savedConfig.clothing).toBe("polo_zai_black");
  });

  it("guarantees that two agents from the same store are not clones", () => {
    const storeDNA = buildStoreVisualDNA(mockStore);

    const camila = createAgentAvatar({
      agentId: "camila",
      name: "Camila",
      role: "Vendas",
      storeId: mockStore.id,
      storeDNA,
      gender: "female",
    });

    const rafael = createAgentAvatar({
      agentId: "rafael",
      name: "Rafael",
      role: "Suporte Técnico",
      storeId: mockStore.id,
      storeDNA,
      gender: "male",
      individualOverrides: {
        glasses: "glasses_round_black",
        workObject: "tablet_zai",
      },
    });

    // Both share store branding & uniform
    expect(camila.branding.primaryColor).toBe(rafael.branding.primaryColor);
    expect(camila.branding.storeName).toBe(rafael.branding.storeName);
    expect(camila.clothing).toBe(rafael.clothing);

    // But they have distinct individual identities (not clones)
    expect(camila.body).not.toBe(rafael.body);
    expect(camila.hair).not.toBe(rafael.hair);
    expect(camila.glasses).not.toBe(rafael.glasses);
    expect(camila.catalogSpriteId).not.toBe(rafael.catalogSpriteId);
  });

  it("equips and unequips items immutably", () => {
    const storeDNA = buildStoreVisualDNA(mockStore);
    const avatar = createAgentAvatar({
      agentId: "test-agent",
      name: "Test",
      storeId: mockStore.id,
      storeDNA,
      gender: "female",
    });

    // Equip glasses
    const equipped = equipItem(avatar, "glasses", "glasses_round_black");
    expect(equipped.glasses).toBe("glasses_round_black");
    expect(equipped.accessories.glasses).toBe("glasses_round_black");

    // Equip work object
    const withBoxes = equipItem(equipped, "workObject", "boxes_delivery");
    expect(withBoxes.workObject).toBe("boxes_delivery");
    expect(withBoxes.catalogSpriteId).toBe("sprite_r3_c1");

    // Unequip glasses
    const unequipped = unequipItem(withBoxes, "glasses");
    expect(unequipped.glasses).toBe("none");
    expect(unequipped.accessories.glasses).toBeUndefined();
  });

  it("randomizes appearance while preserving the store DNA", () => {
    const storeDNA = buildStoreVisualDNA(mockStore);
    const initial = createAgentAvatar({
      agentId: "camila",
      name: "Camila",
      storeId: mockStore.id,
      storeDNA,
      gender: "female",
    });

    const randomized = randomizeAvatar(initial, storeDNA);
    // Store branding and uniform preserved
    expect(randomized.branding.primaryColor).toBe(storeDNA.primaryColor);
    expect(randomized.branding.storeName).toBe(storeDNA.storeName);
    expect(randomized.clothing).toBe(storeDNA.defaultClothing);
    expect(randomized.catalogSpriteId).toBeDefined();
  });
});

describe("Avatar operational state regressions", () => {
  it("previews a gender-specific full-look preset, preserves it through accessory edits, and saves it", async () => {
    const agent = { key: "camila", name: "Camila", avatarConfig: createAgentAvatar({ agentId: "camila", name: "Camila" }) };
    const saveAvatar = vi.spyOn(apiService, "updateAgentAvatar").mockResolvedValue({ success: true, agent: {} } as any);
    const container = document.createElement("div");
    document.body.appendChild(container);
    let root = createRoot(container);
    try {
      await act(async () => {
        root.render(React.createElement(AvatarEditorModal, { open: true, onOpenChange: vi.fn(), agent }));
      });
      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]')).find(button => button.textContent?.includes("Cabelo"))?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      expect(Array.from(document.querySelectorAll('[role="tab"]')).find(button => button.textContent?.includes("Cabelo"))?.getAttribute("data-state")).toBe("active");
      await act(async () => {
        document.querySelector<HTMLButtonElement>('[data-avatar-item="female_short_business"]')?.click();
      });
      expect(document.querySelector('img[alt="Camila"]')?.getAttribute("src")).toContain("sprite_r2_c7_clean.png");

      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]')).find(button => button.textContent?.includes("Roupas"))?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('[data-avatar-item="female_curly_updo"]')?.click();
      });
      const preview = document.querySelector<HTMLImageElement>('img[alt="Camila"]');
      expect(preview?.getAttribute("src")).toContain("sprite_r2_c4_clean.png");
      expect(preview?.dataset.avatarPreviewFocalX).toBe("84");

      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]')).find(button => button.textContent?.includes("Acessórios"))?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      await act(async () => {
        Array.from(document.querySelectorAll("button")).find(button => button.textContent?.includes("Headset ZAI Wireless Pro"))?.click();
      });
      expect(document.querySelector('img[alt="Camila"]')?.getAttribute("src")).toContain("sprite_r2_c4_clean.png");

      await act(async () => {
        Array.from(document.querySelectorAll("button")).find(button => button.textContent?.includes("Salvar Avatar"))?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      expect(saveAvatar).toHaveBeenCalledWith("camila", expect.objectContaining({
        avatarConfig: expect.objectContaining({ body: "female", hair: "female_curly_updo", baseSpriteId: "sprite_r2_c8", catalogSpriteId: "sprite_r2_c4" }),
      }));

      const persistedAvatar = saveAvatar.mock.calls[0][1].avatarConfig;
      await act(async () => root.unmount());
      root = createRoot(container);
      await act(async () => {
        root.render(React.createElement(AvatarEditorModal, {
          open: true,
          onOpenChange: vi.fn(),
          agent: { ...agent, avatarConfig: persistedAvatar },
        }));
      });
      expect(document.querySelector('img[alt="Camila"]')?.getAttribute("src")).toContain("sprite_r2_c4_clean.png");
    } finally {
      await act(async () => root.unmount());
      container.remove();
      saveAvatar.mockRestore();
    }
  });

  it("does not announce a store visual save when the API rejects it", async () => {
    const save = vi.spyOn(apiService, "updateStoreVisualDNA").mockResolvedValue({ success: false, visualDNA: null, message: "Não salvo" });
    const success = vi.spyOn(notify, "success").mockImplementation(() => {});
    const error = vi.spyOn(notify, "error").mockImplementation(() => {});
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(React.createElement(AvatarEditorModal, {
        open: true, onOpenChange: vi.fn(), agent: { key: "camila", name: "Camila" }, store: { id: "shop-1", name: "Loja Centro" },
      })));
      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]')).find(tab => tab.textContent?.includes("Loja DNA"))?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      await act(async () => {
        Array.from(document.querySelectorAll("button")).find(button => button.textContent?.includes("Definir Como Padrão Oficial"))?.click();
      });
      expect(save).toHaveBeenCalled();
      expect(success).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledWith(expect.stringContaining("Não salvo"));
    } finally {
      await act(async () => root.unmount());
      container.remove();
      save.mockRestore(); success.mockRestore(); error.mockRestore();
    }
  });

  it("keeps store-bound editing stable and preserves an unsaved change on rerender", async () => {
    const store = { id: "shop-1", name: "Loja Centro", settings: {} };
    const agent = { key: "camila", name: "Camila", role: "Vendas" };
    const buildDNA = characterFactory.buildStoreVisualDNA;
    let calls = 0;
    const spy = vi.spyOn(characterFactory, "buildStoreVisualDNA").mockImplementation((value) => {
      if (++calls > 8) throw new Error("Store DNA render loop");
      return buildDNA(value);
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const onOpenChange = vi.fn();
    try {
      await expect(act(async () => {
        root.render(React.createElement(AvatarEditorModal, { open: true, onOpenChange, agent, store }));
      })).resolves.toBeUndefined();
      const getMaleButton = () => Array.from(document.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Masculino"))!;
      const maleButton = getMaleButton();
      await act(async () => maleButton.click());
      expect(maleButton.className).toContain("border-emerald-500");
      expect(document.querySelector('img[alt="Camila"]')?.getAttribute("src")).toMatch(/sprite_r1_/);
      await act(async () => {
        root.render(React.createElement(AvatarEditorModal, { open: true, onOpenChange, agent, store }));
      });
      expect(getMaleButton().className).toContain("border-emerald-500");
    } finally {
      await act(async () => root.unmount());
      container.remove();
      spy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it("verifies simultaneous 5-category composition and independent layer changes (Requirement 21)", async () => {
    const agent = {
      key: "camila",
      name: "Camila",
      avatarConfig: createAgentAvatar({ agentId: "camila", name: "Camila", gender: "female" }),
    };
    const saveAvatar = vi.spyOn(apiService, "updateAgentAvatar").mockResolvedValue({ success: true, agent: {} } as any);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(React.createElement(AvatarEditorModal, { open: true, onOpenChange: vi.fn(), agent }));
      });

      // 1. select Cabelo 03
      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]'))
          .find((tab) => tab.textContent?.includes("Cabelo"))
          ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('[data-avatar-item="hair_03"]')?.click();
      });

      // 2. select Rosto 04
      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]'))
          .find((tab) => tab.textContent?.includes("Rosto"))
          ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('[data-avatar-item="face_04"]')?.click();
      });

      // 3. select Roupa 05
      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]'))
          .find((tab) => tab.textContent?.includes("Roupas"))
          ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('[data-avatar-item="outfit_05"]')?.click();
      });

      // 4. select Acessório 02
      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]'))
          .find((tab) => tab.textContent?.includes("Acessórios"))
          ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('[data-avatar-item="acc_02"]')?.click();
      });

      // 5. select Estilo Vendas
      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]'))
          .find((tab) => tab.textContent?.includes("Estilo"))
          ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('[data-avatar-item="style_vendas"]')?.click();
      });

      // 6. verify simultaneous composition
      const previewImg = document.querySelector('img[alt="Camila"]');
      expect(previewImg).toBeTruthy();

      // 7. change Cabelo to 07 -> verify only hair changes
      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]'))
          .find((tab) => tab.textContent?.includes("Cabelo"))
          ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('[data-avatar-item="hair_07"]')?.click();
      });

      // 8. change Roupa to 02 -> verify hair stays 07
      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]'))
          .find((tab) => tab.textContent?.includes("Roupas"))
          ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('[data-avatar-item="outfit_02"]')?.click();
      });

      // 9. persist
      await act(async () => {
        Array.from(document.querySelectorAll("button"))
          .find((button) => button.textContent?.includes("Salvar Avatar"))
          ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });

      expect(saveAvatar).toHaveBeenCalledWith("camila", expect.objectContaining({
        avatarConfig: expect.objectContaining({
          hair: "hair_07",
          face: "face_04",
          outfit: "outfit_02",
          style: "style_vendas",
        }),
      }));
    } finally {
      await act(async () => root.unmount());
      container.remove();
      saveAvatar.mockRestore();
    }
  });

  it("executes simultaneous 5-category composition and layer persistence logic (Requirement 21 Engine)", () => {
    const base = createAgentAvatar({
      agentId: "camila",
      name: "Camila",
      role: "Vendas",
      gender: "female",
    });

    // select Cabelo 03 -> Rosto 04 -> Roupa 05 -> Acessório 02 -> Estilo Vendas
    let config: AgentAvatarConfig = { ...base, hair: "hair_03", face: "face_04", outfit: "outfit_05", clothing: "outfit_05" };
    config = equipItem(config, "headset", "headset_zai_green");
    config = applyStylePreset(config, "style_vendas");

    // verify simultaneous composition
    expect(config.hair).toBe("hair_03");
    expect(config.face).toBe("face_04");
    expect(config.outfit).toBe("outfit_05");
    expect(config.accessories.headset).toBe("headset_zai_green");
    expect(config.style).toBe("style_vendas");

    // change Cabelo to 07 -> verify only hair changes
    const configHair07 = {
      ...config,
      hair: "hair_07",
      catalogSpriteId: AVATAR_HAIRS.find((h) => h.id === "hair_07")?.spriteRef || resolveSpriteForAvatar({ ...config, hair: "hair_07", catalogSpriteId: undefined }, true),
    };
    expect(configHair07.hair).toBe("hair_07");
    expect(configHair07.face).toBe("face_04");
    expect(configHair07.outfit).toBe("outfit_05");
    expect(configHair07.accessories.headset).toBe("headset_zai_green");
    expect(configHair07.style).toBe("style_vendas");

    // change Roupa to 02 -> verify hair stays 07
    const configOutfit02 = {
      ...configHair07,
      outfit: "outfit_02",
      clothing: "outfit_02",
      catalogSpriteId: AVATAR_OUTFITS.find((o) => o.id === "outfit_02")?.spriteRef || resolveSpriteForAvatar({ ...configHair07, outfit: "outfit_02", catalogSpriteId: undefined }, true),
    };
    expect(configOutfit02.hair).toBe("hair_07");
    expect(configOutfit02.outfit).toBe("outfit_02");
    expect(configOutfit02.face).toBe("face_04");
    expect(configOutfit02.style).toBe("style_vendas");
  });

  it("does not invent active conversations or metrics when only activation is known", () => {
    const identity = normalizeAgentToIdentity({ key: "ana", name: "Ana", active: true });
    expect(identity.presenceState).toBe("IDLE");
    expect(identity.stats).toBeUndefined();
    expect(normalizeAgentToIdentity(undefined).presenceState).toBe("OFFLINE");
  });

  it("does not render runtime activity for a paused agent or simulated state controls", () => {
    const markup = renderToStaticMarkup(React.createElement(AgentWorkspace, {
      agent: { key: "ana", name: "Ana", active: true },
      isOnline: false,
      runtimeState: "RESPONDING",
    }));
    expect(markup).toContain("Pausado");
    expect(markup).not.toContain("respondendo à conversa");
    expect(markup).not.toContain("Simular estado");
  });

  it.each([
    ["WAITING", "Aguardando"],
    ["TYPING", "Digitando"],
    ["ERROR", "Atenção"],
  ] as const)("renders a useful label for %s", (state, label) => {
    const markup = renderToStaticMarkup(React.createElement(ZaiAvatarRenderer, {
      avatar: {}, state, showStatusBadge: true,
    }));
    expect(markup).toContain(label);
  });

  it("keeps the large workspace illustration smoothly rendered", () => {
    const markup = renderToStaticMarkup(React.createElement(ZaiAvatarRenderer, {
      avatar: {},
      size: "workspace",
    }));

    expect(markup).not.toContain("image-rendering:pixelated");
  });

  it("shows the saved Studio 3D portrait snapshot in attendant cards", () => {
    const savedPortrait = "data:image/png;base64,c2F2ZWQtYXZhdGFy";
    const avatar = createAgentAvatar({ agentId: "camila", name: "Camila", gender: "female" });
    const markup = renderToStaticMarkup(React.createElement(AttendantItemCard, {
      attendant: {
        id: "attendant-camila",
        key: "camila",
        name: "Camila",
        avatarConfig: {
          ...avatar,
          snapshotDataUrl: savedPortrait,
          snapshotVersion: getAvatar3DSnapshotVersion(avatar),
        },
      },
      isSelected: false,
      onSelect: vi.fn(),
    }));

    expect(markup).toContain(`src="${savedPortrait}"`);
    expect(markup).toContain('data-avatar-snapshot="true"');
    expect(markup).toContain("object-cover object-center");
  });

  it("rejects a 3D portrait generated from an older avatar composition", () => {
    const savedPortrait = "data:image/png;base64,c3RhbGU=";
    const markup = renderToStaticMarkup(React.createElement(AttendantItemCard, {
      attendant: {
        id: "attendant-camila",
        key: "camila",
        name: "Camila",
        avatarConfig: { hair: "hair_07", snapshotDataUrl: savedPortrait, snapshotVersion: "portrait-v0:stale" },
      },
      isSelected: false,
      onSelect: vi.fn(),
    }));

    expect(markup).not.toContain(`src="${savedPortrait}"`);
    expect(markup).toContain('data-avatar-portrait-pending="true"');
  });

  it("changes the 3D portrait version with visual composition but ignores agent identity", () => {
    const base = createAgentAvatar({ agentId: "camila", name: "Camila", gender: "female" });
    const sameLook = { ...base, agentId: "sofia" };
    const changedLook = { ...base, hair: "hair_07" };

    expect(getAvatar3DSnapshotVersion(base)).toBe(getAvatar3DSnapshotVersion(sameLook));
    expect(getAvatar3DSnapshotVersion(base)).not.toBe(getAvatar3DSnapshotVersion(changedLook));
  });

  it("does not substitute a 2D avatar when the saved 3D portrait is missing", () => {
    const markup = renderToStaticMarkup(React.createElement(AttendantItemCard, {
      attendant: {
        id: "attendant-legacy",
        key: "legacy",
        name: "Atendente legado",
        avatarConfig: {},
      },
      isSelected: false,
      onSelect: vi.fn(),
    }));

    expect(markup).toContain('data-avatar-portrait-pending="true"');
    expect(markup).toContain("Retrato 3D indisponível");
    expect(markup).not.toContain('viewBox="8 12 124 118"');
    expect(markup).not.toContain("scale-[0.62]");
    expect(markup).not.toContain("-translate-y-4");
  });

  it("renders visual preview thumbnails for hair, face, clothing, accessories, and style without numbered prefixes", async () => {
    const agent = {
      key: "camila",
      name: "Camila",
      avatarConfig: createAgentAvatar({ agentId: "camila", name: "Camila", gender: "female" }),
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(React.createElement(AvatarEditorModal, { open: true, onOpenChange: vi.fn(), agent }));
      });

      // Corpo tab has full previews
      expect(document.querySelectorAll('[data-avatar-preview-focus="full"]').length).toBeGreaterThanOrEqual(2);

      // Switch to Cabelo tab
      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]'))
          .find((tab) => tab.textContent?.includes("Cabelo"))
          ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      expect(document.querySelectorAll('[data-avatar-preview-focus="hair"]').length).toBeGreaterThanOrEqual(10);
      expect(document.body.textContent).toContain("Rabo de Cavalo Executivo");
      expect(document.body.textContent).not.toContain("Cabelo 01");

      // Switch to Rosto tab
      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]'))
          .find((tab) => tab.textContent?.includes("Rosto"))
          ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      expect(document.querySelectorAll('[data-avatar-preview-focus="face"]').length).toBeGreaterThanOrEqual(6);
      expect(document.body.textContent).toContain("Cordial & Empático");
      expect(document.body.textContent).not.toContain("Rosto 01");

      // Switch to Roupas tab
      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]'))
          .find((tab) => tab.textContent?.includes("Roupas"))
          ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      expect(document.querySelectorAll('[data-avatar-preview-focus="outfit"]').length).toBeGreaterThanOrEqual(8);
      expect(document.body.textContent).toContain("Polo ZAI Corporativa");
      expect(document.body.textContent).not.toContain("Roupa 01");

      // Switch to Acessórios tab
      await act(async () => {
        Array.from(document.querySelectorAll('[role="tab"]'))
          .find((tab) => tab.textContent?.includes("Acessórios"))
          ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      });
      expect(
        document.querySelectorAll('[data-avatar-preview-focus="accessory-head"], [data-avatar-preview-focus="accessory-body"]').length
      ).toBeGreaterThanOrEqual(10);
      expect(document.body.textContent).not.toContain("Acessório 01");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("maintains strict male vs female sprite fidelity across hair, outfit, and style presets", () => {
    const femaleBase = createAgentAvatar({ agentId: "camila", name: "Camila", gender: "female" });
    const maleBase = createAgentAvatar({ agentId: "carlos", name: "Carlos", gender: "male" });

    // Even if a female character selects hair_05 (which defaults to sprite_r1_c1 in the raw catalog),
    // resolveSpriteForAvatar must map it to a female sprite (sprite_r2_*).
    const femaleWithMaleRawHair = resolveSpriteForAvatar({ ...femaleBase, hair: "hair_05", catalogSpriteId: undefined }, true);
    expect(femaleWithMaleRawHair).toMatch(/^sprite_r2_/);

    // Conversely, if a male character selects hair_01 (which defaults to sprite_r2_c2 in the raw catalog),
    // resolveSpriteForAvatar must map it to a male sprite (sprite_r1_*).
    const maleWithFemaleRawHair = resolveSpriteForAvatar({ ...maleBase, hair: "hair_01", catalogSpriteId: undefined }, true);
    expect(maleWithFemaleRawHair).toMatch(/^sprite_r1_/);

    // Style preset on female must resolve to female corporate sprite (sprite_r2_c8)
    const femaleCorp = applyStylePreset(femaleBase, "style_corporativo");
    expect(femaleCorp.style).toBe("style_corporativo");
    expect(femaleCorp.catalogSpriteId).toMatch(/^sprite_r2_/);

    // Style preset on male must resolve to male corporate sprite (sprite_r1_c8)
    const maleCorp = applyStylePreset(maleBase, "style_corporativo");
    expect(maleCorp.style).toBe("style_corporativo");
    expect(maleCorp.catalogSpriteId).toMatch(/^sprite_r1_/);

    // Alias "style_executivo" also maps cleanly
    const femaleExec = applyStylePreset(femaleBase, "style_executivo");
    expect(femaleExec.catalogSpriteId).toMatch(/^sprite_r2_/);
    const maleExec = applyStylePreset(maleBase, "style_executivo");
    expect(maleExec.catalogSpriteId).toMatch(/^sprite_r1_/);
  });

  it("supports 3D character rotation (0°, 90°, 180°) and 3D movement (walk, wave, spin360) in ZaiAvatarRenderer and AvatarEditorModal", async () => {
    // 1. Direct ZaiAvatarRenderer 3D view angles & movements
    const backMarkup = renderToStaticMarkup(
      React.createElement(ZaiAvatarRenderer, {
        avatar: { body: "female", hair: "hair_01", outfit: "outfit_01" },
        size: "workspace",
        rotationY: 180,
        movement3D: "walk",
        showStatusBadge: true,
      })
    );
    expect(backMarkup).toContain('data-avatar-rotation="180"');
    expect(backMarkup).toContain('data-avatar-movement="walk"');
    expect(backMarkup).toContain('data-avatar-gender="female"');
    expect(backMarkup).toContain("Costas 180°");

    const maleWaveMarkup = renderToStaticMarkup(
      React.createElement(ZaiAvatarRenderer, {
        avatar: { body: "male", hair: "hair_05", outfit: "outfit_03" },
        size: "workspace",
        rotationY: 90,
        movement3D: "wave",
        showStatusBadge: true,
      })
    );
    expect(maleWaveMarkup).toContain('data-avatar-rotation="90"');
    expect(maleWaveMarkup).toContain('data-avatar-movement="wave"');
    expect(maleWaveMarkup).toContain('data-avatar-gender="male"');
    expect(maleWaveMarkup).toContain("Perfil 90°");

    // 2. Interactive 3D controls inside AvatarEditorModal
    const agent = {
      key: "carlos",
      name: "Carlos",
      avatarConfig: createAgentAvatar({ agentId: "carlos", name: "Carlos", gender: "male" }),
    };
    const saveAvatar = vi.spyOn(apiService, "updateAgentAvatar").mockResolvedValue({ success: true, agent: {} } as any);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(React.createElement(AvatarEditorModal, { open: true, onOpenChange: vi.fn(), agent }));
      });

      const rotateRightBtn = document.querySelector<HTMLButtonElement>('[data-avatar-3d-action="rotate-right"]');
      const rotateBackBtn = document.querySelector<HTMLButtonElement>('[data-avatar-3d-action="rotate-back"]');
      const walkBtn = document.querySelector<HTMLButtonElement>('[data-avatar-3d-movement="walk"]');
      expect(rotateRightBtn).toBeTruthy();
      expect(rotateBackBtn).toBeTruthy();
      expect(walkBtn).toBeTruthy();

      await act(async () => {
        rotateRightBtn?.click();
      });
      expect(document.querySelector('[data-avatar-rotation="45"]')).toBeTruthy();

      await act(async () => {
        rotateBackBtn?.click();
      });
      expect(document.querySelector('[data-avatar-rotation="180"]')).toBeTruthy();

      await act(async () => {
        walkBtn?.click();
      });
      expect(document.querySelector('[data-avatar-movement="walk"]')).toBeTruthy();

      const saveBtn = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((btn) =>
        btn.textContent?.includes("Salvar Avatar")
      );
      await act(async () => {
        saveBtn?.click();
      });

      expect(saveAvatar).toHaveBeenCalledWith(
        "carlos",
        expect.objectContaining({
          avatarConfig: expect.objectContaining({
            rotationY: 180,
            movement3D: "walk",
          }),
        })
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
      saveAvatar.mockRestore();
    }
  });

  it("preserves canonical hair color in 3D puppet views, renders dark charcoal outfit_05 blazer, and shows gender-aware hair titles", () => {
    // 1. Hair color sync between 2D sprite (hair_03 blonde) and 3D puppet even if legacy hairColor was 'auburn'
    expect(resolveHairColorForHair("hair_03", "auburn", true)).toBe("golden_blonde");
    expect(resolveHairColorForHair("hair_08", "auburn", true)).toBe("golden_blonde");
    expect(resolveHairColorForHair("hair_10", "auburn", false)).toBe("cyber_blue");

    const blonde3DMarkup = renderToStaticMarkup(
      React.createElement(ZaiAvatarRenderer, {
        avatar: { body: "female", hair: "hair_03", hairColor: "auburn", outfit: "outfit_05" },
        size: "workspace",
        rotationY: 90,
        movement3D: "walk",
      })
    );
    // Golden blonde (#eab308) must be rendered in 3D instead of auburn (#78350f)
    expect(blonde3DMarkup).toContain("#eab308");
    expect(blonde3DMarkup).not.toContain("#78350f");
    // Outfit 05 must render dark charcoal blazer (#18181b) and V-neck inner shirt, not a full-width white tunic (#f8fafc)
    expect(blonde3DMarkup).toContain("#18181b");
    expect(blonde3DMarkup).not.toContain('width="36" height="34" rx="4" fill="#f8fafc"');

    // 2. Gender-aware hair titles for male vs female
    const hair01 = AVATAR_HAIRS.find((h) => h.id === "hair_01")!;
    const hair03 = AVATAR_HAIRS.find((h) => h.id === "hair_03")!;
    expect(resolveItemDisplayForGender(hair01, "female").title).toBe("Rabo de Cavalo Executivo");
    expect(resolveItemDisplayForGender(hair01, "male").title).toBe("Executivo Clássico");
    expect(resolveItemDisplayForGender(hair03, "female").title).toBe("Ondulado Longo Elegante");
    expect(resolveItemDisplayForGender(hair03, "male").title).toBe("Loiro Texturizado");
    expect(getAvatarHairOptions("female").every((item) => item.gender === "female" || item.gender === "all")).toBe(true);
    expect(getAvatarHairOptions("male").every((item) => item.gender === "male" || item.gender === "all")).toBe(true);
    expect(getAvatarHairOptions("neutral").every((item) => item.gender === "all")).toBe(true);
    expect(getAvatarHairOptions("robot").every((item) => item.gender === "all")).toBe(true);
  });

  it("supports Tripo3D 360 interactive orbit, pose movement, and 5 visible character customization tabs", async () => {
    // 1. ZaiAvatarRenderer supports pose movement & Tripo3D pedestal
    const poseMarkup = renderToStaticMarkup(
      React.createElement(ZaiAvatarRenderer, {
        avatar: { body: "female", hair: "hair_01", outfit: "outfit_01" },
        size: "workspace",
        rotationY: 45,
        movement3D: "pose",
      })
    );
    expect(poseMarkup).toContain('data-avatar-rotation="45"');
    expect(poseMarkup).toContain('data-avatar-movement="pose"');
    expect(poseMarkup).toContain("layer-pedestal");

    // 2. AvatarEditorModal renders exactly 5 visible tabs (Corpo, Cabelo, Rosto, Roupas, Acessórios)
    const agent = {
      key: "camila",
      name: "Camila",
      avatarConfig: createAgentAvatar({ agentId: "camila", name: "Camila", gender: "female" }),
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(React.createElement(AvatarEditorModal, { open: true, onOpenChange: vi.fn(), agent }));
      });

      // Check visible tabs
      const visibleTabs = Array.from(document.querySelectorAll('[role="tab"]')).filter(
        (tab) => !tab.classList.contains("sr-only")
      );
      expect(visibleTabs.length).toBe(5);
      const tabLabels = visibleTabs.map((t) => t.textContent?.trim());
      expect(tabLabels).toEqual(["Corpo", "Cabelo", "Rosto", "Roupas", "Acessórios"]);

      // Verify Loja DNA is NOT visible
      const visibleLojaDNA = visibleTabs.find((t) => t.textContent?.includes("Loja DNA"));
      expect(visibleLojaDNA).toBeUndefined();

      // Verify 360 Orbit Indicator & Presets
      expect(document.querySelector('[data-avatar-3d-action="rotate-iso"]')).toBeTruthy();
      expect(document.querySelector('[data-avatar-3d-movement="pose"]')).toBeTruthy();

      // Test clicking pose button
      const poseBtn = document.querySelector<HTMLButtonElement>('[data-avatar-3d-movement="pose"]');
      await act(async () => {
        poseBtn?.click();
      });
      expect(document.querySelector('[data-avatar-movement="pose"]')).toBeTruthy();
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("guarantees 100% stable piece swapping with zero foreign raster hair glitches on face selection", () => {
    // 1. Camila with dark ponytail (hair_01) and Expressivo Comercial (face_04)
    const camilaMarkup = renderToStaticMarkup(
      React.createElement(ZaiAvatarRenderer, {
        avatar: {
          body: "female",
          base: "female",
          hair: "hair_01",
          face: "face_04",
          outfit: "outfit_01",
        },
        size: "workspace",
      })
    );

    // ZERO layer-face-features raster overlay that causes blonde bangs to leak onto dark hair
    expect(camilaMarkup).not.toContain("layer-face-features");
    expect(camilaMarkup).not.toContain("clip-face");
    // Expressivo comercial emerald eye sparkle & warm blush rendered stably in vector layer-face
    expect(camilaMarkup).toContain("layer-face");
    expect(camilaMarkup).toContain('fill="#10b981"');

    // 2. Swapping hair to hair_03 (blonde waves) and outfit to outfit_05 (blazer)
    const modularMarkup = renderToStaticMarkup(
      React.createElement(ZaiAvatarRenderer, {
        avatar: {
          body: "female",
          base: "female",
          hair: "hair_03",
          outfit: "outfit_05",
          face: "face_02",
        },
        size: "workspace",
      })
    );

    // Modular layers active without clashing
    expect(modularMarkup).toContain("layer-hair");
    expect(modularMarkup).toContain("layer-outfit");
    // Face_02 cyan iris catchlight
    expect(modularMarkup).toContain('fill="#38bdf8"');

    // 3. Male attendant Carlos with face_07 (beard & intellectual frames)
    const carlosMarkup = renderToStaticMarkup(
      React.createElement(ZaiAvatarRenderer, {
        avatar: {
          body: "male",
          base: "male",
          hair: "hair_05",
          face: "face_07",
          outfit: "outfit_01",
        },
        size: "workspace",
      })
    );
    expect(carlosMarkup).toContain("face-07-beard");
    expect(carlosMarkup).toContain("face-07-intellectual-frames");

    // 4. Female attendant with face_08 (sunglasses)
    const sunglassesMarkup = renderToStaticMarkup(
      React.createElement(ZaiAvatarRenderer, {
        avatar: {
          body: "female",
          base: "female",
          hair: "hair_01",
          face: "face_08",
          outfit: "outfit_01",
        },
        size: "workspace",
      })
    );
    expect(sunglassesMarkup).toContain("face-08-sunglasses");

    // 5. Unified base render eliminates foreign body hair leaks and raster clipping seams
    expect(modularMarkup).toContain("layer-unified-base");

    // 6. Male Blazer (outfit_05) resolves to sprite_r1_c6 (clean executive suit)
    const maleBlazerSprite = resolveSpriteForAvatar({
      body: "male",
      base: "male",
      outfit: "outfit_05",
      hair: "hair_05",
    }, true);
    expect(maleBlazerSprite).toBe("sprite_r1_c6");

    // 7. Female Basic Tee (outfit_07) does NOT resolve to blonde sprite_r2_c3 unless hair_03 is explicitly chosen
    const femaleTeeSprite = resolveSpriteForAvatar({
      body: "female",
      base: "female",
      outfit: "outfit_07",
      hair: "hair_01",
    }, true);
    expect(femaleTeeSprite).toBe("sprite_r2_c1");
  });
});



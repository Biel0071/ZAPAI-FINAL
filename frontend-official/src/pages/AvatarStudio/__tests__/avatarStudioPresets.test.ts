import { beforeEach, describe, expect, it } from "vitest";
import { findCatalogItem } from "@/components/avatar-engine/avatar3d/slotCatalog";
import {
  STUDIO_ANIMATION_OPTIONS,
  STUDIO_CATEGORIES,
  STUDIO_STORAGE_KEY,
  applyItemToAvatar,
  isItemSelectedInAvatar,
  loadStudioStore,
  resolveAvatarDetailsSummary,
  saveStudioStore,
} from "../avatarStudioPresets";

describe("ZAI Avatar Studio — Presets, Modular Editing & Independent Persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("loads Camila (Vendas) and João (Corporativo) ready out of the box", () => {
    const store = loadStudioStore();
    expect(store.activePresetId).toBe("camila");
    expect(store.presets.camila.body).toBe("female");
    expect(store.presets.camila.hair).toBe("hair_01");
    expect(store.presets.camila.upperBody).toBe("upper_polo");
    expect(store.presets.joao.body).toBe("male");
    expect(store.presets.joao.hair).toBe("hair_05");
    expect(store.presets.joao.upperBody).toBe("upper_blazer");
  });

  it("exposes all 11 animations (starting on Idle) and all 7 customization categories", () => {
    expect(STUDIO_ANIMATION_OPTIONS).toHaveLength(11);
    expect(STUDIO_ANIMATION_OPTIONS[0].id).toBe("idle");
    expect(STUDIO_CATEGORIES.map((c) => c.id)).toEqual([
      "hair",
      "face",
      "upper",
      "lower",
      "footwear",
      "accessories",
      "uniform",
    ]);
    expect(STUDIO_CATEGORIES[0].items).toHaveLength(18);
  });

  it("updates and persists Camila and João customizations independently across reloads", () => {
    let store = loadStudioStore();

    const chanelHair = findCatalogItem("hair_02")!;
    const hoodie = findCatalogItem("upper_hoodie")!;
    const glasses = findCatalogItem("eyewear_executive")!;

    let camila = applyItemToAvatar(store.presets.camila, chanelHair);
    camila = applyItemToAvatar(camila, hoodie);

    let joao = applyItemToAvatar(store.presets.joao, glasses);

    store = { activePresetId: "joao", presets: { camila, joao } };
    expect(saveStudioStore(store)).toBe(true);
    expect(window.localStorage.getItem(STUDIO_STORAGE_KEY)).toBeTruthy();

    const reloaded = loadStudioStore();
    expect(reloaded.activePresetId).toBe("joao");
    expect(reloaded.presets.camila.hair).toBe("hair_02");
    expect(reloaded.presets.camila.upperBody).toBe("upper_hoodie");
    expect(isItemSelectedInAvatar(reloaded.presets.camila, chanelHair)).toBe(true);
    expect(reloaded.presets.joao.hair).toBe("hair_05");
    expect(reloaded.presets.joao.accessories).toContain("eyewear_executive");
  });

  it("builds human-friendly Portuguese summary labels without raw IDs", () => {
    const store = loadStudioStore();
    const summary = resolveAvatarDetailsSummary(store.presets.camila, "Idle");
    expect(summary.hair).toBe("Rabo de Cavalo Executivo");
    expect(summary.wardrobe).toContain("Polo ZAI Corporativa");
    expect(summary.accessories).toContain("Headset Pro Wireless");
    expect(summary.animation).toBe("Idle");
  });
});

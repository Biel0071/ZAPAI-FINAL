/**
 * Feature flag & safe runtime rollback switch between ZAI Virtual World ("virtual_world"),
 * legacy KayKit/Quaternius GLB ("glb" / "glb_aaa"), and preserved procedural engine ("procedural").
 *
 * Resolution priority:
 *  1. Query parameter `?avatarEngine=virtual_world|procedural|glb|glb_aaa`
 *  2. localStorage `"zai_avatar_engine"`
 *  3. Vite env `VITE_AVATAR_ENGINE`
 *  4. Default: `"virtual_world"`
 */

export type AvatarEngineKind = "virtual_world" | "glb" | "glb_aaa" | "procedural";

const STORAGE_KEY = "zai_avatar_engine";

export function normalizeAvatarEngineKind(raw?: string | null): AvatarEngineKind | null {
  if (!raw) return null;
  const val = raw.trim().toLowerCase();
  if (val === "virtual_world" || val === "vw" || val === "habbo" || val === "v4") return "virtual_world";
  if (val === "procedural" || val === "v1" || val === "legacy") return "procedural";
  if (val === "glb_aaa" || val === "aaa" || val === "v3") return "glb_aaa";
  if (val === "glb" || val === "v2" || val === "modular") return "glb";
  return null;
}

export function isGLBAvatarEngine(engine: AvatarEngineKind): boolean {
  return engine === "virtual_world" || engine === "glb" || engine === "glb_aaa";
}

export function getActiveAvatarEngine(): AvatarEngineKind {
  if (typeof window !== "undefined") {
    try {
      const qs = new URLSearchParams(window.location.search).get("avatarEngine");
      const fromQuery = normalizeAvatarEngineKind(qs);
      if (fromQuery) return fromQuery;
    } catch {
      // Ignore invalid location access
    }
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      const fromStorage = normalizeAvatarEngineKind(stored);
      if (fromStorage) return fromStorage;
    } catch {
      // Ignore blocked storage
    }
  }

  try {
    const envVal = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env?.VITE_AVATAR_ENGINE;
    const fromEnv = normalizeAvatarEngineKind(envVal);
    if (fromEnv) return fromEnv;
  } catch {
    // Ignore non-Vite test runtime
  }

  return "virtual_world";
}

export function setAvatarEnginePreference(engine: AvatarEngineKind | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!engine) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, engine);
    }
  } catch {
    // Ignore storage write errors
  }
}

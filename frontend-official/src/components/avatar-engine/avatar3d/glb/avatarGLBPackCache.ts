/**
 * ZAI Avatar Engine 2.0 — Singleton Async Loader & Cache for the 4 modular GLB packs.
 * Concurrent consumers (Stage + Thumbnail previews) share one single HTTP load batch.
 */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type GLBPackVariant = "virtual_world" | "glb" | "glb_aaa";

export interface AvatarGLBPacks {
  rigTemplate: THREE.Object3D;
  animations: Record<string, THREE.AnimationClip>;
  catalogNodes: Record<string, THREE.Object3D>;
  boneInverses: Record<string, THREE.Matrix4>;
  packVariant?: GLBPackVariant;
  usedFallback?: boolean;
}

const PACK_BASE_VW = "/models/zai-avatar-vw";
const PACK_BASE_STANDARD = "/models/zai-avatar";
const PACK_BASE_AAA = "/models/zai-avatar-aaa";

function buildPackUrls(base: string) {
  return {
    rig: `${base}/rig_and_anims.glb`,
    bodies: `${base}/bodies_and_heads.glb`,
    wardrobe: `${base}/wardrobe_modular.glb`,
    hairAcc: `${base}/hair_and_accessories.glb`,
  } as const;
}

const cachedPacksByKind: Partial<Record<GLBPackVariant, AvatarGLBPacks>> = {};
const loadingPromiseByKind: Partial<Record<GLBPackVariant, Promise<AvatarGLBPacks>>> = {};

function indexSceneNodes(
  scene: THREE.Object3D,
  catalogNodes: Record<string, THREE.Object3D>,
  boneInverses: Record<string, THREE.Matrix4>,
): void {
  scene.traverse((obj) => {
    if (obj.name && obj.name !== "Scene" && obj.name !== "Rig" && obj.name !== "Rig_Anchor") {
      // Only register top-level part nodes (direct children of Scene or Rig parent, not primitive sub-meshes *_1, *_2)
      const isDirectPart =
        obj.parent === scene || obj.parent?.name === "Rig" || obj.parent?.name === "Scene";
      if (isDirectPart && !catalogNodes[obj.name]) {
        catalogNodes[obj.name] = obj;
      }
    }
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const sk = (obj as THREE.SkinnedMesh).skeleton;
      if (sk) {
        sk.bones.forEach((b, i) => {
          if (b.name && !boneInverses[b.name] && sk.boneInverses[i]) {
            boneInverses[b.name] = sk.boneInverses[i].clone();
          }
        });
      }
    }
  });
}

function loadGLB(loader: GLTFLoader, url: string) {
  return new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
    loader.load(
      url,
      (gltf) => resolve({ scene: gltf.scene, animations: gltf.animations || [] }),
      undefined,
      (err) => reject(err instanceof Error ? err : new Error(`Failed loading ${url}`)),
    );
  });
}

async function loadPackBatch(loader: GLTFLoader, urls: ReturnType<typeof buildPackUrls>, packVariant: GLBPackVariant, usedFallback: boolean): Promise<AvatarGLBPacks> {
  const [rigGltf, bodiesGltf, wardrobeGltf, hairAccGltf] = await Promise.all([
    loadGLB(loader, urls.rig),
    loadGLB(loader, urls.bodies),
    loadGLB(loader, urls.wardrobe),
    loadGLB(loader, urls.hairAcc),
  ]);

  const catalogNodes: Record<string, THREE.Object3D> = {};
  const boneInverses: Record<string, THREE.Matrix4> = {};

  indexSceneNodes(bodiesGltf.scene, catalogNodes, boneInverses);
  indexSceneNodes(wardrobeGltf.scene, catalogNodes, boneInverses);
  indexSceneNodes(hairAccGltf.scene, catalogNodes, boneInverses);
  indexSceneNodes(rigGltf.scene, {}, boneInverses);

  const anchor = rigGltf.scene.getObjectByName("Rig_Anchor");
  if (anchor) anchor.visible = false;

  const animations: Record<string, THREE.AnimationClip> = {};
  for (const clip of rigGltf.animations) {
    animations[clip.name] = clip;
  }

  return {
    rigTemplate: rigGltf.scene,
    animations,
    catalogNodes,
    boneInverses,
    packVariant,
    usedFallback,
  };
}

export async function preloadAvatarGLBPacks(engineKind: GLBPackVariant = "virtual_world"): Promise<AvatarGLBPacks> {
  const cached = cachedPacksByKind[engineKind];
  if (cached) return cached;
  const inflight = loadingPromiseByKind[engineKind];
  if (inflight) return inflight;

  const loader = new GLTFLoader();
  const promise = (async () => {
    if (engineKind === "virtual_world") {
      try {
        const vwPacks = await loadPackBatch(loader, buildPackUrls(PACK_BASE_VW), "virtual_world", false);
        cachedPacksByKind.virtual_world = vwPacks;
        return vwPacks;
      } catch {
        const fallbackPacks = await loadPackBatch(loader, buildPackUrls(PACK_BASE_STANDARD), "glb", true);
        cachedPacksByKind.glb = fallbackPacks;
        cachedPacksByKind.virtual_world = fallbackPacks;
        return fallbackPacks;
      }
    }
    if (engineKind === "glb_aaa") {
      try {
        const aaaPacks = await loadPackBatch(loader, buildPackUrls(PACK_BASE_AAA), "glb_aaa", false);
        cachedPacksByKind.glb_aaa = aaaPacks;
        return aaaPacks;
      } catch {
        const fallbackPacks = await loadPackBatch(loader, buildPackUrls(PACK_BASE_STANDARD), "glb", true);
        cachedPacksByKind.glb = fallbackPacks;
        cachedPacksByKind.glb_aaa = fallbackPacks;
        return fallbackPacks;
      }
    }
    const standardPacks = await loadPackBatch(loader, buildPackUrls(PACK_BASE_STANDARD), "glb", false);
    cachedPacksByKind.glb = standardPacks;
    return standardPacks;
  })();

  loadingPromiseByKind[engineKind] = promise;
  try {
    return await promise;
  } catch (err) {
    delete loadingPromiseByKind[engineKind];
    throw err;
  }
}

export function getLoadedAvatarGLBPacksSync(engineKind: GLBPackVariant = "virtual_world"): AvatarGLBPacks | null {
  return cachedPacksByKind[engineKind] || cachedPacksByKind.glb || null;
}

export function setAvatarGLBPacksForTests(packs: AvatarGLBPacks | null): void {
  delete cachedPacksByKind.virtual_world;
  delete cachedPacksByKind.glb;
  delete cachedPacksByKind.glb_aaa;
  delete loadingPromiseByKind.virtual_world;
  delete loadingPromiseByKind.glb;
  delete loadingPromiseByKind.glb_aaa;
  if (packs) {
    cachedPacksByKind.virtual_world = packs;
    cachedPacksByKind.glb = packs;
    cachedPacksByKind.glb_aaa = packs;
  }
}

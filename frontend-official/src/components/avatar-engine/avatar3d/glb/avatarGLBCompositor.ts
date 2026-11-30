/**
 * ZAI Avatar Engine 2.0 — Modular Three.js GLB Compositor + AnimationMixer Controller.
 * Attaches independent skinned slot meshes to ONE persistent cloned Rig skeleton.
 * Swapping Hair, Face/Morphs, Upper, Lower, Footwear, or any Accessory sub-slot
 * ONLY swaps that exact slot mount without rebuilding the skeleton or disturbing other slots!
 */

import * as THREE from "three";
import { clone as cloneSkinnedScene } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { AvatarGLBPacks } from "./avatarGLBPackCache";
import type { GLBCompositionPlan, GLBMorphWeights } from "./avatarGLBMapping";

export type GLBSlotKey =
  | "head"
  | "hair"
  | "facialHair"
  | "upper"
  | "limbs"
  | "peaceHand"
  | "lower"
  | "bareLegs"
  | "shoe"
  | "acc_eyewear"
  | "acc_headwear"
  | "acc_headset"
  | "acc_badge"
  | "acc_wrist"
  | "acc_prop"
  | "acc_back";

/** Canonical bone retarget map across KayKit, Quaternius UBC, Mixamo, Epic Skeleton, and VRM rigs. */
export const BONE_RETARGET_MAP: Record<string, string> = {
  root: "root",
  hips: "hips",
  pelvis: "hips",
  j_bip_c_hips: "hips",
  spine: "spine",
  spine_01: "spine",
  j_bip_c_spine: "spine",
  chest: "chest",
  spine1: "chest",
  spine2: "chest",
  spine_02: "chest",
  upperchest: "chest",
  j_bip_c_chest: "chest",
  j_bip_c_upperchest: "chest",
  neck: "neck",
  neck_01: "neck",
  j_bip_c_neck: "neck",
  head: "head",
  j_bip_c_head: "head",
  "shoulder.l": "shoulder.l",
  leftshoulder: "shoulder.l",
  clavicle_l: "shoulder.l",
  "shoulder_l": "shoulder.l",
  j_bip_l_shoulder: "shoulder.l",
  "upperarm.l": "upperarm.l",
  leftarm: "upperarm.l",
  upperarm_l: "upperarm.l",
  j_bip_l_upperarm: "upperarm.l",
  "lowerarm.l": "lowerarm.l",
  leftforearm: "lowerarm.l",
  lowerarm_l: "lowerarm.l",
  j_bip_l_lowerarm: "lowerarm.l",
  "hand.l": "hand.l",
  lefthand: "hand.l",
  hand_l: "hand.l",
  j_bip_l_hand: "hand.l",
  "shoulder.r": "shoulder.r",
  rightshoulder: "shoulder.r",
  clavicle_r: "shoulder.r",
  shoulder_r: "shoulder.r",
  j_bip_r_shoulder: "shoulder.r",
  "upperarm.r": "upperarm.r",
  rightarm: "upperarm.r",
  upperarm_r: "upperarm.r",
  j_bip_r_upperarm: "upperarm.r",
  "lowerarm.r": "lowerarm.r",
  rightforearm: "lowerarm.r",
  lowerarm_r: "lowerarm.r",
  j_bip_r_lowerarm: "lowerarm.r",
  "hand.r": "hand.r",
  righthand: "hand.r",
  hand_r: "hand.r",
  j_bip_r_hand: "hand.r",
  "upperleg.l": "upperleg.l",
  leftupleg: "upperleg.l",
  thigh_l: "upperleg.l",
  upperleg_l: "upperleg.l",
  j_bip_l_upperleg: "upperleg.l",
  "lowerleg.l": "lowerleg.l",
  leftleg: "lowerleg.l",
  calf_l: "lowerleg.l",
  lowerleg_l: "lowerleg.l",
  j_bip_l_lowerleg: "lowerleg.l",
  "foot.l": "foot.l",
  leftfoot: "foot.l",
  foot_l: "foot.l",
  j_bip_l_foot: "foot.l",
  "toes.l": "toes.l",
  lefttoebase: "toes.l",
  ball_l: "toes.l",
  j_bip_l_toebase: "toes.l",
  "upperleg.r": "upperleg.r",
  rightupleg: "upperleg.r",
  thigh_r: "upperleg.r",
  upperleg_r: "upperleg.r",
  j_bip_r_upperleg: "upperleg.r",
  "lowerleg.r": "lowerleg.r",
  rightleg: "lowerleg.r",
  calf_r: "lowerleg.r",
  lowerleg_r: "lowerleg.r",
  j_bip_r_lowerleg: "lowerleg.r",
  "foot.r": "foot.r",
  rightfoot: "foot.r",
  foot_r: "foot.r",
  j_bip_r_foot: "foot.r",
  "toes.r": "toes.r",
  righttoebase: "toes.r",
  ball_r: "toes.r",
  j_bip_r_toebase: "toes.r",
};

export const MORPH_RETARGET_ALIASES: Record<string, string[]> = {
  expr_blink: ["eyeBlinkLeft", "eyeBlinkRight", "Blink"],
  expr_wink: ["eyeBlinkLeft"],
  expr_smile: ["mouthSmileLeft", "mouthSmileRight", "Joy"],
  expr_open_smile: ["mouthSmileLeft", "mouthSmileRight", "jawOpen"],
  expr_talk_a: ["jawOpen", "aa", "A"],
  expr_talk_o: ["mouthFunnel", "oh", "O"],
};

export function normalizeBoneName(rawName: string): string {
  const stripped = String(rawName || "")
    .replace(/^mixamorig:/i, "")
    .trim()
    .toLowerCase();
  return BONE_RETARGET_MAP[stripped] || stripped;
}

interface MountedSlotState {
  nodeName: string | null;
  object: THREE.Object3D | null;
}

function disposeSlotObject(obj: THREE.Object3D | null): void {
  if (!obj) return;
  obj.parent?.remove(obj);
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        // Dispose cloned per-slot material instances (geometries stay shared cleanly across pack cache)
        m.dispose();
      }
    }
  });
}

function resolveBoneByRetarget(
  bonesByName: Record<string, THREE.Bone>,
  boneName: string,
): THREE.Bone | undefined {
  return bonesByName[boneName] || bonesByName[normalizeBoneName(boneName)];
}

function resolveInverseByRetarget(
  boneInverses: Record<string, THREE.Matrix4>,
  boneName: string,
): THREE.Matrix4 | undefined {
  return boneInverses[boneName] || boneInverses[normalizeBoneName(boneName)];
}

function rebindAndStyleSubtree(
  node: THREE.Object3D,
  bonesByName: Record<string, THREE.Bone>,
  boneInverses: Record<string, THREE.Matrix4>,
  plan: GLBCompositionPlan,
): THREE.SkinnedMesh[] {
  const morphMeshes: THREE.SkinnedMesh[] = [];
  node.traverse((child) => {
    const sm = child as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh && sm.skeleton) {
      const oldSkel = sm.skeleton;
      const newBones = oldSkel.bones.map((b) => resolveBoneByRetarget(bonesByName, b.name) || b);
      const newInverses = oldSkel.bones.map((b, i) =>
        resolveInverseByRetarget(boneInverses, b.name)?.clone()
        || oldSkel.boneInverses[i]?.clone()
        || new THREE.Matrix4(),
      );
      sm.bind(new THREE.Skeleton(newBones, newInverses), new THREE.Matrix4());
      sm.frustumCulled = false;
      sm.castShadow = true;
      sm.receiveShadow = true;

      if (sm.morphTargetDictionary && sm.morphTargetInfluences) {
        morphMeshes.push(sm);
      }
    }

    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && mesh.material) {
      const srcMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const clonedMats = srcMats.map((m) => m.clone());
      mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
    }
  });

  applyMaterialPaletteToSubtree(node, plan);
  return morphMeshes;
}

export function applyMaterialPaletteToSubtree(node: THREE.Object3D, plan: GLBCompositionPlan): void {
  const { palette } = plan;
  node.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const rawMat of mats) {
      const mat = rawMat as THREE.MeshStandardMaterial;
      const name = mat.name || "";
      if (!mat.color) continue;

      if (name.includes("Mat_Skin")) {
        mat.color.set(palette.skinHex);
      } else if (name.includes("Mat_Blush")) {
        mat.color.set(palette.blushHex);
      } else if (name.includes("Mat_Lip")) {
        mat.color.set(palette.lipHex);
      } else if (name.includes("Mat_Iris")) {
        mat.color.set(palette.irisHex);
      } else if (name.includes("Mat_Hair_Main")) {
        mat.color.set(palette.hairHex);
      } else if (name.includes("Mat_Hair_Accent")) {
        mat.color.set(palette.hairAccentHex);
      } else if (name.includes("Mat_FacialHair")) {
        mat.color.set(palette.facialHairHex);
      } else if (name.includes("Mat_Garment_Primary")) {
        mat.color.set(palette.primaryHex);
      } else if (name.includes("Mat_Garment_Secondary")) {
        mat.color.set(palette.secondaryHex);
      } else if (name.includes("Mat_Garment_Accent") || name.includes("Mat_Acc_Brand")) {
        mat.color.set(palette.accentHex);
      } else if (name.includes("Mat_Garment_Inner")) {
        mat.color.set(palette.innerHex);
      }
      mat.needsUpdate = true;
    }
  });
}

export interface ComposedGLBCharacter {
  root: THREE.Group;
  rigRoot: THREE.Object3D;
  bonesByName: Record<string, THREE.Bone>;
  slots: Record<GLBSlotKey, MountedSlotState>;
  mixer: THREE.AnimationMixer;
  currentPlan: GLBCompositionPlan;
  applyPlan: (nextPlan: GLBCompositionPlan) => void;
  updateAnimation: (deltaSec: number, elapsedSec: number) => void;
  getAttachedSlotNodeNames: () => Record<GLBSlotKey, string | null>;
  dispose: () => void;
}

const ALL_SLOT_KEYS: GLBSlotKey[] = [
  "head",
  "hair",
  "facialHair",
  "upper",
  "limbs",
  "peaceHand",
  "lower",
  "bareLegs",
  "shoe",
  "acc_eyewear",
  "acc_headwear",
  "acc_headset",
  "acc_badge",
  "acc_wrist",
  "acc_prop",
  "acc_back",
];

function extractSlotNodeMap(plan: GLBCompositionPlan): Record<GLBSlotKey, string | null> {
  return {
    head: plan.headNode,
    hair: plan.hairNode,
    facialHair: plan.facialHairNode,
    upper: plan.upperNode,
    limbs: plan.limbsNode,
    peaceHand: null,
    lower: plan.lowerNode,
    bareLegs: plan.bareLegsNode,
    shoe: plan.shoeNode,
    acc_eyewear: plan.accessories.eyewear,
    acc_headwear: plan.accessories.headwear,
    acc_headset: plan.accessories.headset,
    acc_badge: plan.accessories.badge,
    acc_wrist: plan.accessories.wrist,
    acc_prop: plan.accessories.prop,
    acc_back: plan.accessories.back,
  };
}

export function composeGLBAvatarCharacter(
  packs: AvatarGLBPacks,
  initialPlan: GLBCompositionPlan,
): ComposedGLBCharacter {
  const root = new THREE.Group();
  root.name = "zai-avatar-glb-root";

  const rigClone = cloneSkinnedScene(packs.rigTemplate);
  rigClone.name = "zai-avatar-glb-rig";
  root.add(rigClone);

  const anchor = rigClone.getObjectByName("Rig_Anchor");
  if (anchor) anchor.visible = false;

  const bonesByName: Record<string, THREE.Bone> = {};
  rigClone.traverse((o) => {
    if ((o as THREE.Bone).isBone) {
      const bone = o as THREE.Bone;
      bonesByName[bone.name] = bone;
      const canonical = normalizeBoneName(bone.name);
      if (canonical && !bonesByName[canonical]) {
        bonesByName[canonical] = bone;
      }
    }
  });

  const rigParent = bonesByName.root?.parent || rigClone;
  const mixer = new THREE.AnimationMixer(rigClone);

  const slots = {} as Record<GLBSlotKey, MountedSlotState>;
  for (const key of ALL_SLOT_KEYS) {
    slots[key] = { nodeName: null, object: null };
  }

  let headMorphMeshes: THREE.SkinnedMesh[] = [];
  let activeAction: THREE.AnimationAction | null = null;
  let activeClipName = "";
  let blinkClock = 0;

  const swapSingleSlot = (slotKey: GLBSlotKey, nextNodeName: string | null, plan: GLBCompositionPlan) => {
    const slotState = slots[slotKey];
    if (slotState.nodeName === nextNodeName && slotState.object) {
      applyMaterialPaletteToSubtree(slotState.object, plan);
      return;
    }

    if (slotState.object) {
      disposeSlotObject(slotState.object);
      slotState.object = null;
      slotState.nodeName = null;
    }

    if (!nextNodeName) return;

    const src = packs.catalogNodes[nextNodeName];
    if (!src) return;

    const clonedPart = src.clone(true);
    clonedPart.name = `slot:${slotKey}:${nextNodeName}`;
    const morphs = rebindAndStyleSubtree(clonedPart, bonesByName, packs.boneInverses, plan);
    rigParent.add(clonedPart);

    slotState.nodeName = nextNodeName;
    slotState.object = clonedPart;

    if (slotKey === "head") {
      headMorphMeshes = morphs;
    }
  };

  const applyClipTransition = (clipName: string) => {
    if (clipName === activeClipName && activeAction) return;
    const clip = packs.animations[clipName] || packs.animations.Idle;
    if (!clip) return;

    const nextAction = mixer.clipAction(clip);
    nextAction.reset();
    nextAction.setLoop(THREE.LoopRepeat, Infinity);
    nextAction.play();

    if (activeAction && activeAction !== nextAction) {
      activeAction.crossFadeTo(nextAction, 0.22, true);
    }

    activeAction = nextAction;
    activeClipName = clipName;
  };

  let currentPlan = initialPlan;

  const applyPlan = (nextPlan: GLBCompositionPlan) => {
    currentPlan = nextPlan;
    const targetMap = extractSlotNodeMap(nextPlan);
    for (const key of ALL_SLOT_KEYS) {
      swapSingleSlot(key, targetMap[key], nextPlan);
    }

    // Hide normal right hand visual sub-meshes ONLY if peaceHand is swapped in cleanly
    // (Hands/Arms currently bake both hands into one mesh, so peaceHand overlaps slightly cleanly or future split; ensure visible)
    applyClipTransition(nextPlan.clipName);
  };

  const applyMorphTargets = (elapsedSec: number) => {
    const m: GLBMorphWeights = { ...currentPlan.morphWeights };

    // Natural eye blink every ~3.4s when eyes aren't sleeping or winking
    if (!currentPlan.isSleeping && m.expr_wink < 0.5) {
      const cycle = blinkClock % 3.6;
      if (cycle > 3.44) {
        const p = Math.sin(((cycle - 3.44) / 0.16) * Math.PI);
        m.expr_blink = Math.max(m.expr_blink, Math.max(0, p));
      }
    }

    // Natural conversational lip sync when attending/speaking
    if (currentPlan.isSpeaking) {
      const waveA = Math.max(0, Math.sin(elapsedSec * 12.5)) * 0.72;
      const waveO = Math.max(0, Math.sin(elapsedSec * 8.3 + 1.4)) * 0.55;
      m.expr_talk_a = waveA;
      m.expr_talk_o = waveO;
    }

    for (const sm of headMorphMeshes) {
      const dict = sm.morphTargetDictionary;
      const inf = sm.morphTargetInfluences;
      if (!dict || !inf) continue;
      for (const [k, v] of Object.entries(m)) {
        const directIdx = dict[k];
        if (directIdx !== undefined) {
          inf[directIdx] = v;
        } else {
          for (const alias of MORPH_RETARGET_ALIASES[k] || []) {
            const aliasIdx = dict[alias];
            if (aliasIdx !== undefined) inf[aliasIdx] = v;
          }
        }
      }
    }
  };

  // Initialize character immediately
  applyPlan(initialPlan);
  mixer.update(0.02);
  applyMorphTargets(0);

  const updateAnimation = (deltaSec: number, elapsedSec: number) => {
    const dt = Math.min(Math.max(deltaSec, 0), 0.1);
    blinkClock += dt;
    mixer.update(dt);
    applyMorphTargets(elapsedSec);
  };

  const getAttachedSlotNodeNames = (): Record<GLBSlotKey, string | null> => {
    const out = {} as Record<GLBSlotKey, string | null>;
    for (const k of ALL_SLOT_KEYS) {
      out[k] = slots[k].nodeName;
    }
    return out;
  };

  const dispose = () => {
    mixer.stopAllAction();
    for (const k of ALL_SLOT_KEYS) {
      disposeSlotObject(slots[k].object);
      slots[k].object = null;
      slots[k].nodeName = null;
    }
    root.removeFromParent();
  };

  return {
    root,
    rigRoot: rigClone,
    bonesByName,
    slots,
    mixer,
    currentPlan,
    applyPlan,
    updateAnimation,
    getAttachedSlotNodeNames,
    dispose,
  };
}

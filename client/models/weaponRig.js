/**
 * Epoch City — Simulated Invisible Arm Kinematics & Multi-Part 3D Weapon Rig (`client/models/weaponRig.js`).
 *
 * Implements:
 *   1. `VirtualArmSolver`: Mathematically solves Left & Right invisible Shoulder -> Elbow -> Wrist
 *      2-bone IK chains so weapons arc organically around the cone torso with ZERO visible arm meshes
 *      and strictly enforced radial clearance (> 0.42m from cone center axis, never clipping torso or head).
 *   2. Museum-grade procedural multi-part 3D weapon models for all 5 archetypes:
 *        - `katana` (+ matching hip-mounted `saya` scabbard)
 *        - `sniper_rifle`
 *        - `halberd`
 *        - `assault_rifle`
 *        - `twin_daggers` (dual matched primary + offhand cyber-daggers)
 *   3. Real combat VFX sub-rigs: 3D glowing slash ribbons, muzzle flash, electromagnetic tracer beam,
 *      and metallic parry spark burst.
 */

import * as THREE from 'three';
import { SIM_CONFIG } from '../../shared/spec.js';

/**
 * Shared dimensional constants between `weaponRig.js` and `characterAssembler.js`
 * ensuring zero self-clipping and zero peer-clipping within `SIM_CONFIG.AGENT_COLLISION_RADIUS`.
 */
export const CHARACTER_DIMENSIONS = {
  CONE_BASE_Y: 0.04,
  CONE_HEIGHT: 1.14,
  CONE_BOTTOM_RADIUS: 0.36,
  CONE_TOP_RADIUS: 0.06,
  HEAD_CENTER_Y: 1.46,
  HEAD_RADIUS: 0.26,
  MIN_WEAPON_CLEARANCE_RADIUS: 0.44, // Strictly > 0.42m outside cone radius!
  MAX_GRIP_RADIUS: 0.62,             // Safely inside AGENT_COLLISION_RADIUS (0.65m)
  SHOULDER_Y: 1.08,
  SHOULDER_X: 0.34,
  SHOULDER_Z: 0.04,
  UPPER_ARM_LEN: 0.36,
  FOREARM_LEN: 0.36,
};

export const COMBAT_ANIM_STATES = [
  'idle',
  'move',
  'prepared',
  'guard',
  'clash_windup',
  'clash_strike',
  'clash_parry',
  'hit_recoil',
  'retreat',
];

function makeBox(w, h, d, mat, x = 0, y = 0, z = 0, name = '') {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  if (name) m.name = name;
  return m;
}

function makeCyl(rt, rb, h, segs, mat, x = 0, y = 0, z = 0, name = '') {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  if (name) m.name = name;
  return m;
}

/**
 * Compute safe cone radius at height `y` (including stylized coat hem margin).
 */
export function getConeRadiusAtY(y) {
  const t = THREE.MathUtils.clamp(
    (y - CHARACTER_DIMENSIONS.CONE_BASE_Y) / CHARACTER_DIMENSIONS.CONE_HEIGHT,
    0,
    1,
  );
  return THREE.MathUtils.lerp(CHARACTER_DIMENSIONS.CONE_BOTTOM_RADIUS, CHARACTER_DIMENSIONS.CONE_TOP_RADIUS, t);
}

/**
 * Enforce strict radial clearance outside the cone body (`rXZ >= minRadius`) AND head sphere,
 * while clamping inside anatomical reach of the virtual shoulder.
 */
function enforceBodyClearance(point, shoulder, minRadius = CHARACTER_DIMENSIONS.MIN_WEAPON_CLEARANCE_RADIUS) {
  const p = point.clone();
  const maxReach = CHARACTER_DIMENSIONS.UPPER_ARM_LEN + CHARACTER_DIMENSIONS.FOREARM_LEN - 0.01;

  // 1. Keep target within reach sphere of virtual shoulder
  const fromShoulder = p.clone().sub(shoulder);
  const dist = fromShoulder.length();
  if (dist > maxReach) {
    fromShoulder.multiplyScalar(maxReach / dist);
    p.copy(shoulder).add(fromShoulder);
  } else if (dist < 0.14) {
    fromShoulder.set(Math.sign(shoulder.x || 1), -0.3, 0.8).normalize().multiplyScalar(0.18);
    p.copy(shoulder).add(fromShoulder);
  }

  // 2. Enforce horizontal clearance outside cone torso (> 0.42m strictly)
  const rXZ = Math.hypot(p.x, p.z);
  if (rXZ < minRadius) {
    if (rXZ < 1e-4) {
      p.x = Math.sign(shoulder.x || 1) * minRadius * 0.72;
      p.z = minRadius * 0.72;
    } else {
      const scale = minRadius / rXZ;
      p.x *= scale;
      p.z *= scale;
    }
  }

  // 3. Enforce clearance outside sphere head
  const headCenter = new THREE.Vector3(0, CHARACTER_DIMENSIONS.HEAD_CENTER_Y, 0);
  const fromHead = p.clone().sub(headCenter);
  const minHeadClear = CHARACTER_DIMENSIONS.HEAD_RADIUS + 0.19;
  if (fromHead.length() < minHeadClear) {
    fromHead.normalize().multiplyScalar(minHeadClear);
    p.copy(headCenter).add(fromHead);
    // Re-verify radial XZ clearance
    const r2 = Math.hypot(p.x, p.z);
    if (r2 < minRadius) {
      const s = minRadius / Math.max(1e-4, r2);
      p.x *= s;
      p.z *= s;
    }
  }

  // 4. Keep grip comfortably inside agent collision radius so adjacent peers never clip hilts
  const finalR = Math.hypot(p.x, p.z);
  if (finalR > CHARACTER_DIMENSIONS.MAX_GRIP_RADIUS) {
    const s = CHARACTER_DIMENSIONS.MAX_GRIP_RADIUS / finalR;
    p.x *= s;
    p.z *= s;
  }

  return p;
}

/**
 * Analytic 2-Bone Inverse Kinematics Solver for an invisible virtual arm (Shoulder -> Elbow -> Wrist).
 */
export function solveTwoBoneArm(shoulder, wristTarget, poleHint, L1 = CHARACTER_DIMENSIONS.UPPER_ARM_LEN, L2 = CHARACTER_DIMENSIONS.FOREARM_LEN) {
  const wrist = enforceBodyClearance(wristTarget, shoulder);
  const toWrist = wrist.clone().sub(shoulder);
  let d = toWrist.length();
  const minD = Math.abs(L1 - L2) + 0.04;
  const maxD = L1 + L2 - 0.004;

  const dir = d > 1e-5 ? toWrist.clone().divideScalar(d) : new THREE.Vector3(0, -1, 0);
  if (d > maxD) {
    d = maxD;
    wrist.copy(shoulder).addScaledVector(dir, d);
    // Guarantee clearance was preserved after reach clamp
    const r = Math.hypot(wrist.x, wrist.z);
    if (r < CHARACTER_DIMENSIONS.MIN_WEAPON_CLEARANCE_RADIUS) {
      const s = CHARACTER_DIMENSIONS.MIN_WEAPON_CLEARANCE_RADIUS / Math.max(1e-4, r);
      wrist.x *= s;
      wrist.z *= s;
    }
  } else if (d < minD) {
    d = minD;
  }

  // Law of cosines for shoulder angle
  const cosAngle = THREE.MathUtils.clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const angle = Math.acos(cosAngle);

  // Build orthogonal bend axis using outward pole hint
  const bendDir = poleHint.clone().addScaledVector(dir, -poleHint.dot(dir));
  if (bendDir.lengthSq() < 1e-5) {
    bendDir.set(Math.sign(shoulder.x || 1), -0.4, -0.6).normalize();
  } else {
    bendDir.normalize();
  }

  const elbow = shoulder
    .clone()
    .addScaledVector(dir, Math.cos(angle) * L1)
    .addScaledVector(bendDir, Math.sin(angle) * L1);

  return {
    shoulder: shoulder.clone(),
    elbow,
    wrist,
    forearmDir: wrist.clone().sub(elbow).normalize(),
  };
}

/**
 * Simulated Invisible Arm Kinematics Solver (`VirtualArmSolver`).
 * Produces anatomically grounded Left & Right virtual hand positions, elbows, weapon transforms,
 * body lean/twist, and combat VFX intensities for every weapon & animation state.
 */
export class VirtualArmSolver {
  constructor() {
    this.leftShoulder = new THREE.Vector3(
      -CHARACTER_DIMENSIONS.SHOULDER_X,
      CHARACTER_DIMENSIONS.SHOULDER_Y,
      CHARACTER_DIMENSIONS.SHOULDER_Z,
    );
    this.rightShoulder = new THREE.Vector3(
      CHARACTER_DIMENSIONS.SHOULDER_X,
      CHARACTER_DIMENSIONS.SHOULDER_Y,
      CHARACTER_DIMENSIONS.SHOULDER_Z,
    );
  }

  /**
   * Compute virtual Left/Right Shoulder->Elbow->Wrist chains and final weapon 3D transforms.
   *
   * @param {string} state - One of `COMBAT_ANIM_STATES`
   * @param {number} phase - Continuous animation phase (seconds for looping states, [0..1] for clash phases)
   * @param {string} weaponType - 'katana' | 'sniper_rifle' | 'halberd' | 'assault_rifle' | 'twin_daggers'
   */
  computeVirtualHands(state = 'idle', phase = 0, weaponType = 'katana') {
    const p = Number.isFinite(phase) ? phase : 0;
    const cyc = Math.sin(p * 3.0);
    const cyc2 = Math.cos(p * 3.0);
    const t01 = THREE.MathUtils.clamp(p % 1 === 0 && p > 0 ? 1 : p - Math.floor(p), 0, 1);
    const easeOut = 1 - Math.pow(1 - t01, 3);
    const swingBell = Math.sin(t01 * Math.PI);

    const isFirearm = weaponType === 'sniper_rifle' || weaponType === 'assault_rifle';
    const isDual = weaponType === 'twin_daggers';
    const isPolearm = weaponType === 'halberd';

    // Default target hand positions & Euler rotations (in character local space, +Z is forward!)
    const rTarget = new THREE.Vector3(0.46, 0.86, 0.2);
    const lTarget = new THREE.Vector3(-0.46, 0.86, 0.2);
    const weaponEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    const offhandEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    const bodyTilt = { pitch: 0, yaw: 0, roll: 0, bobY: 0 };
    const fxState = {
      slashIntensity: 0,
      slashSweep: 0,
      muzzleIntensity: 0,
      tracerIntensity: 0,
      parrySparkIntensity: 0,
      parryContactPos: new THREE.Vector3(0.05, 1.05, 0.62),
      guardRingIntensity: 0,
      preparedAuraIntensity: 0,
      retreatOpacity: 1.0,
    };

    if (isFirearm) {
      // Firearms: right virtual hand grips stock/trigger, left virtual hand supports foregrip along barrel
      const isSniper = weaponType === 'sniper_rifle';
      switch (state) {
        case 'idle':
          rTarget.set(0.44, 0.88 + cyc * 0.02, 0.22);
          lTarget.set(-0.22, 0.92 + cyc * 0.015, 0.48);
          weaponEuler.set(0.14 + cyc * 0.02, -0.25, -0.06);
          bodyTilt.bobY = cyc * 0.02;
          break;
        case 'move':
          rTarget.set(0.45, 0.84 + Math.abs(Math.sin(p * 6)) * 0.05, 0.24);
          lTarget.set(-0.24, 0.88 + Math.abs(Math.sin(p * 6)) * 0.05, 0.46);
          weaponEuler.set(0.24, -0.32 + Math.sin(p * 6) * 0.06, -0.08);
          bodyTilt.pitch = 0.12;
          bodyTilt.bobY = Math.abs(Math.sin(p * 6)) * 0.07;
          break;
        case 'prepared':
          rTarget.set(0.38, 1.02, 0.34);
          lTarget.set(-0.14, 1.04, 0.56);
          weaponEuler.set(-0.04, -0.05, 0);
          bodyTilt.pitch = 0.06;
          bodyTilt.yaw = -0.14;
          fxState.preparedAuraIntensity = 0.85;
          break;
        case 'guard':
          rTarget.set(0.38, 0.94, 0.34);
          lTarget.set(-0.12, 0.98, 0.56);
          weaponEuler.set(-0.02, -0.02, 0.04);
          bodyTilt.pitch = 0.08;
          bodyTilt.bobY = -0.05;
          fxState.guardRingIntensity = 1.0;
          break;
        case 'clash_windup':
          // Shoulder-level crisp scope lock / aim steady
          rTarget.set(0.36, 1.04, 0.34);
          lTarget.set(-0.1, 1.06, 0.56);
          weaponEuler.set(-0.02, 0.0, 0);
          bodyTilt.yaw = -0.18 * easeOut;
          bodyTilt.pitch = 0.05;
          break;
        case 'clash_strike': {
          // Sharp crisp recoil kick + muzzle flash & electromagnetic tracer!
          const kick = Math.exp(-t01 * 5.0) * (isSniper ? 0.14 : 0.07);
          const pitchKick = Math.exp(-t01 * 6.0) * (isSniper ? -0.28 : -0.12);
          rTarget.set(0.38, 1.04 + kick * 0.35, 0.34 - kick * 0.45);
          lTarget.set(-0.1, 1.06 + kick * 0.5, 0.56 - kick * 0.35);
          weaponEuler.set(pitchKick, 0.0, 0);
          bodyTilt.pitch = -0.12 * Math.exp(-t01 * 5.0);
          bodyTilt.yaw = -0.15;
          fxState.muzzleIntensity = t01 < 0.35 ? 1.0 - t01 / 0.35 : 0;
          fxState.tracerIntensity = t01 < 0.55 ? 1.0 - t01 / 0.55 : 0;
          break;
        }
        case 'clash_parry':
          // Cross-body rifle block deflecting incoming clash
          rTarget.set(0.42, 0.96, 0.34);
          lTarget.set(-0.28, 1.08, 0.44);
          weaponEuler.set(0.18, -1.05, 0.42);
          bodyTilt.yaw = -0.25;
          fxState.parrySparkIntensity = swingBell;
          fxState.parryContactPos.set(0.05, 1.04, 0.56);
          break;
        case 'hit_recoil':
          rTarget.set(0.5, 0.86, 0.14);
          lTarget.set(-0.42, 0.96, 0.28);
          weaponEuler.set(-0.32 * swingBell, -0.45, -0.35 * swingBell);
          bodyTilt.pitch = -0.26 * swingBell;
          bodyTilt.roll = 0.12 * swingBell;
          break;
        case 'retreat':
          rTarget.set(0.46, 0.88, 0.16);
          lTarget.set(-0.28, 0.9, 0.42);
          weaponEuler.set(0.3, -0.4, -0.1);
          bodyTilt.pitch = -0.14;
          fxState.retreatOpacity = THREE.MathUtils.lerp(1.0, 0.22, easeOut);
          break;
        default:
          break;
      }
    } else if (isDual) {
      // Twin Cyber-Daggers: BOTH Right & Left virtual arms move dynamically in tandem!
      switch (state) {
        case 'idle':
          rTarget.set(0.46, 0.82 + cyc * 0.025, 0.2);
          lTarget.set(-0.46, 0.82 - cyc * 0.025, 0.2);
          weaponEuler.set(0.2 + cyc * 0.05, -0.25, -0.3);
          offhandEuler.set(0.2 - cyc * 0.05, 0.25, 0.3);
          bodyTilt.bobY = cyc * 0.025;
          break;
        case 'move':
          rTarget.set(0.48, 0.78 + Math.sin(p * 7) * 0.06, 0.12 + Math.cos(p * 7) * 0.1);
          lTarget.set(-0.48, 0.78 - Math.sin(p * 7) * 0.06, 0.12 - Math.cos(p * 7) * 0.1);
          weaponEuler.set(0.55, -0.35, -0.38);
          offhandEuler.set(0.55, 0.35, 0.38);
          bodyTilt.pitch = 0.18;
          bodyTilt.bobY = Math.abs(Math.sin(p * 7)) * 0.08;
          break;
        case 'prepared':
          rTarget.set(0.44, 0.96, 0.36);
          lTarget.set(-0.44, 0.92, 0.38);
          weaponEuler.set(-0.18, -0.22, -0.45);
          offhandEuler.set(-0.12, 0.22, 0.45);
          bodyTilt.pitch = 0.12;
          fxState.preparedAuraIntensity = 0.9;
          break;
        case 'guard':
          // Crossed X-guard in front of torso (clear of cone!)
          rTarget.set(0.32, 0.98, 0.44);
          lTarget.set(-0.32, 0.98, 0.44);
          weaponEuler.set(-0.25, -0.7, -0.68);
          offhandEuler.set(-0.25, 0.7, 0.68);
          bodyTilt.pitch = 0.08;
          bodyTilt.bobY = -0.05;
          fxState.guardRingIntensity = 1.0;
          break;
        case 'clash_windup':
          // Both daggers coil wide and back like predator fangs
          rTarget.set(0.54, 0.98, -0.08 - easeOut * 0.12);
          lTarget.set(-0.54, 0.98, -0.08 - easeOut * 0.12);
          weaponEuler.set(-0.45, -0.75, -0.5);
          offhandEuler.set(-0.45, 0.75, 0.5);
          bodyTilt.pitch = 0.16 * easeOut;
          break;
        case 'clash_strike': {
          // Rapid twin scissor X-slash arc across front (slight vertical stagger so blades cross cleanly!)
          const arc = THREE.MathUtils.lerp(-0.9, 0.95, easeOut);
          const rx = THREE.MathUtils.lerp(0.5, -0.06, easeOut);
          const rz = 0.22 + Math.sin(t01 * Math.PI) * 0.34 + easeOut * 0.28;
          rTarget.set(rx, 1.02 - easeOut * 0.16, rz);
          lTarget.set(-rx, 0.94 + easeOut * 0.08, rz);
          weaponEuler.set(0.32 + arc * 0.48, -0.55 + arc * 0.85, -0.82);
          offhandEuler.set(0.32 + arc * 0.48, 0.55 - arc * 0.85, 0.82);
          bodyTilt.pitch = 0.2 * swingBell;
          fxState.slashIntensity = swingBell;
          fxState.slashSweep = arc;
          break;
        }
        case 'clash_parry':
          rTarget.set(0.28, 1.02, 0.48);
          lTarget.set(-0.28, 1.02, 0.48);
          weaponEuler.set(-0.22, -0.82, -0.78);
          offhandEuler.set(-0.22, 0.82, 0.78);
          bodyTilt.pitch = -0.08 * swingBell;
          fxState.parrySparkIntensity = swingBell;
          fxState.parryContactPos.set(0, 1.06, 0.58);
          break;
        case 'hit_recoil':
          rTarget.set(0.54, 0.9, 0.08);
          lTarget.set(-0.54, 0.9, 0.08);
          weaponEuler.set(-0.5 * swingBell, -0.5, -0.4);
          offhandEuler.set(-0.5 * swingBell, 0.5, 0.4);
          bodyTilt.pitch = -0.28 * swingBell;
          break;
        case 'retreat':
          rTarget.set(0.48, 0.86, 0.14);
          lTarget.set(-0.48, 0.86, 0.14);
          weaponEuler.set(0.4, -0.4, -0.2);
          offhandEuler.set(0.4, 0.4, 0.2);
          bodyTilt.pitch = -0.12;
          fxState.retreatOpacity = THREE.MathUtils.lerp(1.0, 0.22, easeOut);
          break;
        default:
          break;
      }
    } else {
      // Melee Primary Weapons: `katana` & `halberd`
      switch (state) {
        case 'idle':
          rTarget.set(0.47, 0.84 + cyc * 0.025, 0.18);
          lTarget.set(-0.46, 0.82 + cyc2 * 0.02, 0.16);
          weaponEuler.set(isPolearm ? 0.12 : 0.32, isPolearm ? -0.15 : -0.2, isPolearm ? -0.12 : -0.16);
          bodyTilt.bobY = cyc * 0.025;
          break;
        case 'move':
          rTarget.set(0.49, 0.82 + Math.abs(Math.sin(p * 6.5)) * 0.06, 0.14 + Math.cos(p * 6.5) * 0.08);
          lTarget.set(-0.47, 0.82 + Math.abs(Math.cos(p * 6.5)) * 0.05, 0.18);
          weaponEuler.set(isPolearm ? 0.38 : 0.62, -0.28, -0.22);
          bodyTilt.pitch = 0.14;
          bodyTilt.bobY = Math.abs(Math.sin(p * 6.5)) * 0.075;
          break;
        case 'prepared':
          // 战备警戒架势: katana Chudan/Jodan guard, halberd angled forward intercept stance
          rTarget.set(0.4, 1.0, 0.36);
          lTarget.set(-0.24, 0.94, 0.44);
          weaponEuler.set(isPolearm ? 0.58 : -0.32, isPolearm ? -0.22 : -0.35, isPolearm ? -0.18 : -0.24);
          bodyTilt.pitch = 0.09;
          bodyTilt.yaw = -0.22;
          fxState.preparedAuraIntensity = 0.9;
          break;
        case 'guard':
          // 守御阵地姿态: firm rooted defensive barrier stance + ground block ring!
          rTarget.set(0.36, 0.96, 0.42);
          lTarget.set(-0.3, 0.96, 0.42);
          weaponEuler.set(0.08, -0.95, isPolearm ? 0.35 : 0.48);
          bodyTilt.pitch = 0.06;
          bodyTilt.bobY = -0.06;
          fxState.guardRingIntensity = 1.0;
          break;
        case 'clash_windup':
          // Deep weighty coil back via virtual shoulder & elbow!
          // For long polearms, angle the butt outward-forward so the heavy shaft never clips the cone!
          rTarget.set(0.52, 1.12 + easeOut * 0.12, isPolearm ? 0.14 : -0.06 - easeOut * 0.16);
          lTarget.set(-0.34, 0.96, 0.34);
          weaponEuler.set(
            isPolearm ? -0.62 * easeOut - 0.12 : -0.95 * easeOut - 0.15,
            isPolearm ? 0.25 * easeOut : -0.65 * easeOut,
            isPolearm ? 0.18 * easeOut : -0.45 * easeOut,
          );
          bodyTilt.yaw = -0.42 * easeOut;
          bodyTilt.pitch = -0.08 * easeOut;
          break;
        case 'clash_strike': {
          // Full sweeping 3D slash arc (katana) or wide heavy cleave/lunge (halberd) around front of cone!
          // Right hand sweeps organically from right-high (+0.48, 1.12, 0.16) through front (+0.22, 0.96, 0.52)
          // to left-low (-0.12, 0.82, 0.50), paired with torso yaw twist (-0.42 -> +0.48 rad) for a full 140° cleave!
          const sweepAngle = THREE.MathUtils.lerp(1.18, -0.24, easeOut);
          const orbitR = 0.53;
          rTarget.set(
            Math.sin(sweepAngle) * orbitR,
            1.12 - easeOut * 0.3 + swingBell * 0.06,
            Math.cos(sweepAngle) * orbitR,
          );
          lTarget.set(-0.46, 0.88, 0.18);
          weaponEuler.set(
            THREE.MathUtils.lerp(isPolearm ? -0.58 : -0.85, 1.05, easeOut),
            THREE.MathUtils.lerp(isPolearm ? 0.18 : -0.95, 1.1, easeOut),
            isPolearm ? THREE.MathUtils.lerp(0.18, -0.85, easeOut) : -1.15,
          );
          bodyTilt.yaw = THREE.MathUtils.lerp(-0.42, 0.48, easeOut);
          bodyTilt.pitch = 0.18 * swingBell;
          fxState.slashIntensity = swingBell;
          fxState.slashSweep = sweepAngle;
          break;
        }
        case 'clash_parry':
          // Cross-weapon block deflecting strike well in front of torso & head with metallic spark burst!
          rTarget.set(0.36, isPolearm ? 0.94 : 1.02, isPolearm ? 0.48 : 0.44);
          lTarget.set(-0.26, 1.0, 0.44);
          weaponEuler.set(isPolearm ? 0.28 : -0.12, isPolearm ? -0.68 : -1.08, isPolearm ? 0.38 : 0.62);
          bodyTilt.yaw = -0.28;
          bodyTilt.pitch = -0.08 * swingBell;
          fxState.parrySparkIntensity = swingBell;
          fxState.parryContactPos.set(0.06, 1.08, 0.58);
          break;
        case 'hit_recoil':
          rTarget.set(0.54, 0.92, 0.08);
          lTarget.set(-0.5, 0.94, 0.12);
          weaponEuler.set(-0.42 * swingBell, -0.5, -0.35 * swingBell);
          bodyTilt.pitch = -0.28 * swingBell;
          bodyTilt.roll = 0.14 * swingBell;
          break;
        case 'retreat':
          rTarget.set(0.48, 0.86, 0.14);
          lTarget.set(-0.46, 0.86, 0.14);
          weaponEuler.set(0.45, -0.35, -0.18);
          bodyTilt.pitch = -0.12;
          fxState.retreatOpacity = THREE.MathUtils.lerp(1.0, 0.22, easeOut);
          break;
        default:
          break;
      }
    }

    // Solve both invisible virtual arms cleanly via 2-bone IK
    const rightArm = solveTwoBoneArm(
      this.rightShoulder,
      rTarget,
      new THREE.Vector3(0.85, -0.35, -0.55),
    );
    const leftArm = solveTwoBoneArm(
      this.leftShoulder,
      lTarget,
      new THREE.Vector3(-0.85, -0.35, -0.55),
    );

    const weaponQuat = new THREE.Quaternion().setFromEuler(weaponEuler);
    const offhandQuat = new THREE.Quaternion().setFromEuler(offhandEuler);

    return {
      leftShoulder: leftArm.shoulder,
      leftElbow: leftArm.elbow,
      leftWrist: leftArm.wrist,
      leftGripQuat: offhandQuat,

      rightShoulder: rightArm.shoulder,
      rightElbow: rightArm.elbow,
      rightWrist: rightArm.wrist,
      rightGripQuat: weaponQuat,

      weaponPos: rightArm.wrist.clone(),
      weaponQuat,
      offhandPos: leftArm.wrist.clone(),
      offhandQuat,
      bodyTilt,
      fxState,
    };
  }
}

/**
 * Helper to create a curved 3D glowing melee Slash Ribbon VFX mesh.
 */
function createSlashRibbonVFX(accentColor, innerR = 0.55, outerR = 1.25, arcSpan = Math.PI * 0.78) {
  const geo = new THREE.RingGeometry(innerR, outerR, 24, 1, -arcSpan * 0.5, arcSpan);
  const mat = new THREE.MeshBasicMaterial({
    color: accentColor,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI * 0.5;
  mesh.name = 'vfx_slash_ribbon';
  mesh.visible = false;
  return { mesh, mat };
}

/**
 * Helper to create firearm Muzzle Flash + Electromagnetic Tracer Beam VFX.
 */
function createFirearmVFX(accentColor, muzzleZ) {
  const group = new THREE.Group();
  group.name = 'vfx_firearm';
  group.position.set(0, 0.06, muzzleZ);

  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xfff3b0,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flashCore = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 6), flashMat);
  flashCore.rotation.x = Math.PI * 0.5;
  flashCore.position.z = 0.16;
  flashCore.name = 'vfx_muzzle_flash';
  group.add(flashCore);

  const flashCross = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), flashMat);
  flashCross.scale.set(1.4, 1.4, 0.5);
  flashCross.position.z = 0.06;
  group.add(flashCross);

  const tracerMat = new THREE.MeshBasicMaterial({
    color: accentColor,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tracerLen = 6.5;
  const tracer = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.028, tracerLen, 6), tracerMat);
  tracer.rotation.x = Math.PI * 0.5;
  tracer.position.z = tracerLen * 0.5 + 0.1;
  tracer.name = 'vfx_tracer_beam';
  group.add(tracer);

  group.visible = false;
  return { group, flashMat, tracerMat, tracer, baseTracerLen: tracerLen };
}

/**
 * Create a metallic Parry Spark Burst VFX rig for `clash_parry` collisions.
 */
export function createParrySparkRig(accentColor = 0xfef08a) {
  const group = new THREE.Group();
  group.name = 'vfx_parry_sparks';

  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xfff7cc,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringMat = new THREE.MeshBasicMaterial({
    color: accentColor,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // 8 radiant metallic spark spikes
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.28, 4), sparkMat);
    spike.position.set(Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0);
    spike.rotation.z = a - Math.PI * 0.5;
    group.add(spike);
  }
  const shockRing = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.22, 18), ringMat);
  group.add(shockRing);

  group.visible = false;
  return { group, sparkMat, ringMat, shockRing };
}

/**
 * Create the matching hip-mounted Katana `saya` scabbard (used by `scarf_katana` outfit).
 */
export function createKatanaScabbard(accentColor = 0x38bdf8) {
  const group = new THREE.Group();
  group.name = 'weapon_katana_saya';

  const lacquerMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.25, metalness: 0.35 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4a44c, roughness: 0.3, metalness: 0.85 });
  const cordMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.3,
    roughness: 0.6,
  });

  // Gently curved segmented lacquered sheath
  for (let i = 0; i < 5; i++) {
    const seg = makeBox(0.044, 0.062, 0.19, lacquerMat, 0, i * i * 0.004, -i * 0.18, `saya_seg_${i}`);
    seg.rotation.x = i * 0.025;
    group.add(seg);
  }
  // Mouth collar (koiguchi), cord wrap (sageo), and end cap (kojiri)
  group.add(makeBox(0.052, 0.07, 0.05, goldMat, 0, 0.0, 0.09, 'saya_koiguchi'));
  group.add(makeBox(0.056, 0.072, 0.14, cordMat, 0, 0.004, -0.16, 'saya_sageo'));
  group.add(makeBox(0.048, 0.064, 0.06, goldMat, 0, 0.072, -0.88, 'saya_kojiri'));

  return group;
}

/**
 * Build a single cyber-dagger mesh (used symmetrically for both Right & Left hands in `twin_daggers`).
 */
function buildSingleCyberDagger(accentColor, sideSign = 1) {
  const g = new THREE.Group();
  g.name = sideSign > 0 ? 'weapon_dagger_right' : 'weapon_dagger_left';

  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.82 });
  const bladeSteel = new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.18, metalness: 0.92 });
  const energyMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 1.15,
    roughness: 0.2,
  });

  // Finger-ring pommel guard at grip base (-Z)
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 8, 16), darkMetal);
  ring.rotation.y = Math.PI * 0.5;
  ring.position.set(0, 0, -0.14);
  ring.name = 'dagger_finger_ring';
  g.add(ring);

  // Ergonomic ribbed grip
  g.add(makeCyl(0.022, 0.024, 0.18, 8, darkMetal, 0, 0, -0.02, 'dagger_grip'));
  g.children[g.children.length - 1].rotation.x = Math.PI * 0.5;

  // Swept asymmetric cyber crossguard
  const guard = makeBox(0.036, 0.13, 0.045, darkMetal, 0, 0.015, 0.08, 'dagger_guard');
  guard.rotation.x = -0.25;
  g.add(guard);

  // Multi-segment bevelled cyber blade pointing along +Z
  g.add(makeBox(0.014, 0.068, 0.22, bladeSteel, 0, 0.008, 0.21, 'dagger_blade_base'));
  const tip = makeBox(0.012, 0.048, 0.18, bladeSteel, 0, 0.018, 0.39, 'dagger_blade_tip');
  tip.rotation.x = -0.14;
  g.add(tip);

  // Dorsal serrated spine teeth
  for (let i = 0; i < 3; i++) {
    g.add(makeBox(0.018, 0.024, 0.032, darkMetal, 0, 0.048, 0.15 + i * 0.07, `dagger_serration_${i}`));
  }
  // Glowing cyber energy fuller strip along blade
  const fuller = makeBox(0.018, 0.018, 0.3, energyMat, 0, 0.012, 0.27, 'dagger_energy_edge');
  fuller.castShadow = false;
  g.add(fuller);

  return g;
}

/**
 * MUSEUM-GRADE MULTI-PART 3D WEAPON BUILDER
 * Builds all 5 weapons from `AGENT_ARCHETYPES` with high sub-part craftsmanship & combat VFX.
 */
export function createWeaponModel(weaponType, accentColor = 0x38bdf8) {
  const primaryMesh = new THREE.Group();
  primaryMesh.name = `weapon_${weaponType}`;
  primaryMesh.userData.weaponType = weaponType;

  let offhandMesh = null;
  let slashVFX = null;
  let offhandSlashVFX = null;
  let firearmVFX = null;

  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.38, metalness: 0.82 });
  const gunmetal = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.78 });
  const brightSteel = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.16, metalness: 0.94 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd4a44c, roughness: 0.28, metalness: 0.88 });
  const gripWrap = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.82, metalness: 0.1 });
  const energyGlow = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 1.1,
    roughness: 0.2,
  });

  switch (weaponType) {
    case 'katana': {
      // Grip centered at origin (0,0,0), blade extends cleanly along +Y (vertical upright when Euler=0)
      // Pommel (kashira) & wrapped tsuka hilt with diamond ito cord bands
      primaryMesh.add(makeCyl(0.026, 0.024, 0.045, 10, brass, 0, -0.22, 0, 'katana_kashira'));
      primaryMesh.add(makeCyl(0.022, 0.022, 0.28, 10, gripWrap, 0, -0.06, 0, 'katana_tsuka'));
      for (let i = 0; i < 6; i++) {
        const ring = makeBox(0.048, 0.018, 0.052, energyGlow, 0, -0.17 + i * 0.044, 0, `katana_ito_${i}`);
        ring.rotation.y = Math.PI * 0.25;
        primaryMesh.add(ring);
      }
      // Ornate oval tsuba handguard + habaki blade collar
      const tsuba = makeCyl(0.072, 0.072, 0.018, 16, brass, 0, 0.095, 0, 'katana_tsuba');
      tsuba.scale.set(0.85, 1, 1.15);
      primaryMesh.add(tsuba);
      primaryMesh.add(makeBox(0.028, 0.045, 0.042, brass, 0, 0.125, 0, 'katana_habaki'));

      // Gently curved 7-segment forged steel blade with glowing hamon energy edge
      const segs = 7;
      const segLen = 0.145;
      for (let i = 0; i < segs; i++) {
        const frac = i / (segs - 1);
        const y = 0.19 + i * segLen;
        const curveZ = -Math.pow(frac, 1.85) * 0.09; // Authentic subtle backward sori curvature
        const taperW = THREE.MathUtils.lerp(0.036, 0.016, frac);
        const pitch = -frac * 0.12;

        const spine = makeBox(0.01, segLen + 0.008, taperW * 0.55, darkSteel, 0, y, curveZ - taperW * 0.2, `katana_spine_${i}`);
        spine.rotation.x = pitch;
        primaryMesh.add(spine);

        const edge = makeBox(0.007, segLen + 0.008, taperW * 0.55, brightSteel, 0, y, curveZ + taperW * 0.2, `katana_edge_${i}`);
        edge.rotation.x = pitch;
        primaryMesh.add(edge);

        const hamon = makeBox(0.012, segLen + 0.006, 0.007, energyGlow, 0, y, curveZ + taperW * 0.05, `katana_hamon_${i}`);
        hamon.rotation.x = pitch;
        hamon.castShadow = false;
        primaryMesh.add(hamon);
      }

      slashVFX = createSlashRibbonVFX(accentColor, 0.45, 1.22, Math.PI * 0.82);
      break;
    }

    case 'sniper_rifle': {
      // Rifle points forward along +Z, pistol grip centered at origin (0, 0, 0)
      // Ergonomic tactical stock + rubber buttpad + adjustable cheek rest
      primaryMesh.add(makeBox(0.052, 0.11, 0.34, darkSteel, 0, 0.03, -0.22, 'sniper_stock'));
      primaryMesh.add(makeBox(0.056, 0.14, 0.035, gripWrap, 0, 0.025, -0.4, 'sniper_buttpad'));
      primaryMesh.add(makeBox(0.044, 0.045, 0.16, gripWrap, 0, 0.105, -0.24, 'sniper_cheekrest'));
      // Pistol grip
      const pg = makeBox(0.042, 0.14, 0.055, gripWrap, 0, -0.05, -0.02, 'sniper_grip');
      pg.rotation.x = 0.25;
      primaryMesh.add(pg);

      // Milled upper/lower receiver + bolt handle + glowing electromagnetic coil rail
      primaryMesh.add(makeBox(0.064, 0.11, 0.42, gunmetal, 0, 0.055, 0.12, 'sniper_receiver'));
      primaryMesh.add(makeCyl(0.014, 0.014, 0.09, 8, brightSteel, 0.055, 0.065, 0.08, 'sniper_bolt'));
      primaryMesh.children[primaryMesh.children.length - 1].rotation.z = Math.PI * 0.5;
      primaryMesh.add(makeBox(0.072, 0.02, 0.32, energyGlow, 0, 0.055, 0.14, 'sniper_coil_strip'));

      // Detachable precision box magazine
      const mag = makeBox(0.046, 0.16, 0.11, darkSteel, 0, -0.065, 0.16, 'sniper_magazine');
      mag.rotation.x = -0.1;
      primaryMesh.add(mag);

      // Ventilated barrel shroud handguard
      primaryMesh.add(makeBox(0.058, 0.082, 0.38, darkSteel, 0, 0.062, 0.5, 'sniper_handguard'));

      // Multi-lens high-power optic scope on elevated twin mounts
      primaryMesh.add(makeBox(0.032, 0.045, 0.03, darkSteel, 0, 0.13, 0.04, 'scope_mount_rear'));
      primaryMesh.add(makeBox(0.032, 0.045, 0.03, darkSteel, 0, 0.13, 0.24, 'scope_mount_front'));
      const scopeTube = makeCyl(0.028, 0.028, 0.36, 12, darkSteel, 0, 0.175, 0.14, 'scope_tube');
      scopeTube.rotation.x = Math.PI * 0.5;
      primaryMesh.add(scopeTube);
      const objBell = makeCyl(0.042, 0.03, 0.09, 12, gunmetal, 0, 0.175, 0.35, 'scope_objective');
      objBell.rotation.x = Math.PI * 0.5;
      primaryMesh.add(objBell);
      const lens = makeCyl(0.034, 0.034, 0.012, 12, energyGlow, 0, 0.175, 0.398, 'scope_reticle_lens');
      lens.rotation.x = Math.PI * 0.5;
      lens.castShadow = false;
      primaryMesh.add(lens);
      primaryMesh.add(makeCyl(0.016, 0.016, 0.03, 8, brass, 0, 0.21, 0.14, 'scope_turret'));

      // Twin folding tactical bipod legs
      for (const sx of [-1, 1]) {
        const leg = makeCyl(0.01, 0.01, 0.26, 6, darkSteel, sx * 0.055, -0.05, 0.62, `sniper_bipod_${sx > 0 ? 'r' : 'l'}`);
        leg.rotation.z = sx * 0.32;
        leg.rotation.x = 0.28;
        primaryMesh.add(leg);
      }

      // Long fluted precision barrel + ribbed cylindrical suppressor
      const barrel = makeCyl(0.016, 0.019, 0.54, 10, brightSteel, 0, 0.068, 0.92, 'sniper_barrel');
      barrel.rotation.x = Math.PI * 0.5;
      primaryMesh.add(barrel);
      const supp = makeCyl(0.028, 0.028, 0.24, 12, darkSteel, 0, 0.068, 1.24, 'sniper_suppressor');
      supp.rotation.x = Math.PI * 0.5;
      primaryMesh.add(supp);

      firearmVFX = createFirearmVFX(accentColor, 1.38);
      primaryMesh.add(firearmVFX.group);
      break;
    }

    case 'halberd': {
      // Long polearm along Y axis; main hand holds around Y=0, butt extends to -0.58, spear tip reaches +1.22
      primaryMesh.add(makeCyl(0.022, 0.024, 1.48, 10, darkSteel, 0, 0.18, 0, 'halberd_shaft'));
      // Twin textured grip wraps + brass collars
      primaryMesh.add(makeCyl(0.028, 0.028, 0.24, 10, gripWrap, 0, 0.0, 0, 'halberd_grip_upper'));
      primaryMesh.add(makeCyl(0.028, 0.028, 0.22, 10, gripWrap, 0, -0.34, 0, 'halberd_grip_lower'));
      primaryMesh.add(makeCyl(0.032, 0.032, 0.04, 10, brass, 0, 0.14, 0, 'halberd_collar_1'));
      primaryMesh.add(makeCyl(0.032, 0.032, 0.04, 10, brass, 0, 0.62, 0, 'halberd_collar_2'));

      // Heavy faceted counterweight pommel at bottom
      const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), brass);
      pommel.scale.set(0.85, 1.45, 0.85);
      pommel.position.set(0, -0.6, 0);
      pommel.name = 'halberd_pommel';
      primaryMesh.add(pommel);

      // Pure Energy ring core cradle at weapon head
      const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.018, 8, 18), energyGlow);
      coreRing.rotation.y = Math.PI * 0.5;
      coreRing.position.set(0, 0.78, 0.02);
      coreRing.name = 'halberd_energy_ring';
      primaryMesh.add(coreRing);

      // Wide curved crescent axe blade (+Z front edge)
      const axeBody = makeBox(0.02, 0.34, 0.24, gunmetal, 0, 0.78, 0.14, 'halberd_axe_body');
      primaryMesh.add(axeBody);
      const axeUpper = makeBox(0.014, 0.14, 0.26, brightSteel, 0, 0.94, 0.17, 'halberd_axe_upper_edge');
      axeUpper.rotation.x = -0.35;
      primaryMesh.add(axeUpper);
      const axeLower = makeBox(0.014, 0.14, 0.26, brightSteel, 0, 0.62, 0.17, 'halberd_axe_lower_edge');
      axeLower.rotation.x = 0.35;
      primaryMesh.add(axeLower);
      const axeGlow = makeBox(0.024, 0.3, 0.028, energyGlow, 0, 0.78, 0.27, 'halberd_axe_glow_edge');
      axeGlow.castShadow = false;
      primaryMesh.add(axeGlow);

      // Rear armor-piercing war-pick beak (-Z side)
      const beak = makeBox(0.02, 0.06, 0.22, brightSteel, 0, 0.8, -0.14, 'halberd_rear_beak');
      beak.rotation.x = 0.24;
      primaryMesh.add(beak);

      // Tall diamond-profile spear tip crowning the shaft
      const spear = new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.36, 4), brightSteel);
      spear.position.set(0, 1.12, 0);
      spear.name = 'halberd_spear_tip';
      primaryMesh.add(spear);

      slashVFX = createSlashRibbonVFX(accentColor, 0.62, 1.48, Math.PI * 0.88);
      break;
    }

    case 'assault_rifle': {
      // Compact tactical rifle pointing along +Z, grip at origin
      // Folding skeleton stock
      primaryMesh.add(makeBox(0.042, 0.032, 0.26, darkSteel, 0, 0.068, -0.18, 'ar_stock_top'));
      primaryMesh.add(makeBox(0.036, 0.024, 0.24, darkSteel, 0, 0.005, -0.17, 'ar_stock_bot'));
      primaryMesh.add(makeBox(0.048, 0.11, 0.032, gripWrap, 0, 0.032, -0.31, 'ar_buttpad'));
      // Pistol grip
      const grip = makeBox(0.04, 0.13, 0.052, gripWrap, 0, -0.05, -0.02, 'ar_grip');
      grip.rotation.x = 0.26;
      primaryMesh.add(grip);

      // Sculpted upper & lower receiver + top rail
      primaryMesh.add(makeBox(0.062, 0.1, 0.34, gunmetal, 0, 0.055, 0.1, 'ar_receiver'));
      primaryMesh.add(makeBox(0.042, 0.022, 0.44, darkSteel, 0, 0.112, 0.22, 'ar_top_rail'));
      primaryMesh.add(makeBox(0.068, 0.02, 0.18, energyGlow, 0, 0.058, 0.14, 'ar_receiver_glow'));

      // Boxed holographic red-dot reflex sight
      primaryMesh.add(makeBox(0.052, 0.058, 0.095, darkSteel, 0, 0.15, 0.12, 'ar_holo_hood'));
      const dot = makeBox(0.028, 0.028, 0.015, energyGlow, 0, 0.152, 0.14, 'ar_holo_reticle');
      dot.castShadow = false;
      primaryMesh.add(dot);

      // Curved banana magazine (2 angled segments)
      const mag1 = makeBox(0.04, 0.12, 0.074, darkSteel, 0, -0.04, 0.18, 'ar_mag_top');
      mag1.rotation.x = -0.12;
      primaryMesh.add(mag1);
      const mag2 = makeBox(0.038, 0.12, 0.072, darkSteel, 0, -0.14, 0.21, 'ar_mag_bot');
      mag2.rotation.x = -0.32;
      primaryMesh.add(mag2);

      // Vented barrel shroud handguard + angled foregrip
      primaryMesh.add(makeBox(0.056, 0.076, 0.28, darkSteel, 0, 0.062, 0.4, 'ar_handguard'));
      const fg = makeBox(0.036, 0.095, 0.048, gripWrap, 0, -0.015, 0.42, 'ar_foregrip');
      fg.rotation.x = -0.3;
      primaryMesh.add(fg);

      // Barrel + slotted muzzle compensator
      const barrel = makeCyl(0.016, 0.018, 0.26, 10, brightSteel, 0, 0.064, 0.64, 'ar_barrel');
      barrel.rotation.x = Math.PI * 0.5;
      primaryMesh.add(barrel);
      const comp = makeCyl(0.024, 0.022, 0.085, 8, darkSteel, 0, 0.064, 0.78, 'ar_compensator');
      comp.rotation.x = Math.PI * 0.5;
      primaryMesh.add(comp);

      firearmVFX = createFirearmVFX(accentColor, 0.84);
      primaryMesh.add(firearmVFX.group);
      break;
    }

    case 'twin_daggers': {
      primaryMesh.add(buildSingleCyberDagger(accentColor, 1));
      offhandMesh = new THREE.Group();
      offhandMesh.name = 'weapon_twin_daggers_offhand';
      offhandMesh.add(buildSingleCyberDagger(accentColor, -1));

      slashVFX = createSlashRibbonVFX(accentColor, 0.32, 0.85, Math.PI * 0.72);
      offhandSlashVFX = createSlashRibbonVFX(accentColor, 0.32, 0.85, Math.PI * 0.72);
      break;
    }

    default: {
      primaryMesh.add(makeBox(0.06, 0.65, 0.06, brightSteel, 0, 0.25, 0, 'weapon_fallback'));
      slashVFX = createSlashRibbonVFX(accentColor, 0.4, 1.0, Math.PI * 0.7);
      break;
    }
  }

  let meshPartCount = 0;
  primaryMesh.traverse((o) => {
    if (o.isMesh) meshPartCount++;
  });
  if (offhandMesh) {
    offhandMesh.traverse((o) => {
      if (o.isMesh) meshPartCount++;
    });
  }

  return {
    weaponType,
    primaryMesh,
    offhandMesh,
    slashVFX,
    offhandSlashVFX,
    firearmVFX,
    meshPartCount,
  };
}

/**
 * Deterministic circular engagement formation positions around a target (1v1, 2v1, 4v1, etc.)
 * honoring `SIM_CONFIG.AGENT_COLLISION_RADIUS` so attackers never clip into each other or the target.
 */
export function computeEngagementFormation(targetPos, attackerCount, ringRadius = 1.95) {
  const minSafeRadius = Math.max(
    ringRadius,
    SIM_CONFIG.AGENT_COLLISION_RADIUS * 2.15,
    attackerCount > 1
      ? (SIM_CONFIG.AGENT_COLLISION_RADIUS * 2.15) / (2 * Math.sin(Math.PI / attackerCount))
      : 0,
  );
  const positions = [];
  for (let i = 0; i < attackerCount; i++) {
    const angle = (i * Math.PI * 2) / Math.max(1, attackerCount);
    const x = targetPos.x + Math.cos(angle) * minSafeRadius;
    const z = targetPos.z + Math.sin(angle) * minSafeRadius;
    const yawToTarget = Math.atan2(targetPos.x - x, targetPos.z - z);
    positions.push({ x, y: targetPos.y || 0, z, yaw: yawToTarget, radius: minSafeRadius });
  }
  return positions;
}

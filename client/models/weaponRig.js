/**
 * Epoch City — Simulated Invisible Arm Kinematics, Zero-Alloc 2-Bone IK, Weapon Envelope Guard
 * & Multi-Part 3D Weapon + Pooled Combat VFX Rig (`client/models/weaponRig.js`).
 *
 * Implements:
 *   1. Zero-allocation `VirtualArmSolver` & `solveTwoBoneArmInto`: Mathematically solves Left & Right
 *      invisible Shoulder -> Elbow -> Wrist 2-bone IK chains so weapons arc organically around the cone
 *      torso with ZERO visible arm meshes, ZERO per-frame heap allocations, and strictly enforced radial
 *      clearance (> 0.42m from cone center axis, never clipping torso or head).
 *   2. Real-time **Weapon Envelope Guard**: verifies weapon extremities (pommel, shaft, axe head, rifle
 *      butt/scope/barrel, dagger tip) against cone frustum & head sphere and deflects safely outward.
 *   3. Museum-grade procedural multi-part 3D weapon models for all 5 archetypes:
 *        - `katana` (+ matching hip-mounted `saya` scabbard)
 *        - `sniper_rifle`
 *        - `halberd`
 *        - `assault_rifle`
 *        - `twin_daggers` (dual matched primary + offhand cyber-daggers)
 *   4. Pooled 3D combat VFX sub-rigs: tilted dual-layer slash ribbons, pierce thrust cone, ground-slam
 *      shockwave ring + debris shards, sniper scope glint flare, firearm muzzle flash + tracer beam,
 *      metallic parry spark burst, stagger break shard burst, guard energy shield wall, recover wave,
 *      and deploy landing ring.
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

// ===========================================================================
// MODULE-LEVEL PRE-ALLOCATED SCRATCH BUFFERS (ZERO PER-FRAME GC ALLOCATIONS!)
// ===========================================================================
const _headCenter = new THREE.Vector3(0, CHARACTER_DIMENSIONS.HEAD_CENTER_Y, 0);
const _poleRight = new THREE.Vector3(0.85, -0.35, -0.55);
const _poleLeft = new THREE.Vector3(-0.85, -0.35, -0.55);
const _vFromShoulder = new THREE.Vector3();
const _vFromHead = new THREE.Vector3();
const _vToWrist = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vBendDir = new THREE.Vector3();
const _vRTarget = new THREE.Vector3();
const _vLTarget = new THREE.Vector3();
const _eWeapon = new THREE.Euler(0, 0, 0, 'YXZ');
const _eOffhand = new THREE.Euler(0, 0, 0, 'YXZ');
const _vSample = new THREE.Vector3();
const _vAxis = new THREE.Vector3();
const _qFix = new THREE.Quaternion();

// Weapon local-space envelope control points audited against cone & head sphere
const WEAPON_ENVELOPE_POINTS = {
  katana: [
    [0, -0.22, 0],
    [0, 0.12, 0],
    [0, 0.55, -0.02],
    [0, 0.90, -0.06],
    [0, 1.15, -0.09],
  ],
  halberd: [
    [0, -0.60, 0],
    [0, -0.34, 0],
    [0, 0.18, 0],
    [0, 0.62, 0.14],
    [0, 0.78, 0.27],
    [0, 0.80, -0.14],
    [0, 1.18, 0],
  ],
  sniper_rifle: [
    [0, 0.025, -0.40],
    [0, 0.105, -0.24],
    [0, -0.065, 0.16],
    [0, 0.21, 0.14],
    [0, 0.062, 0.50],
    [0, 0.068, 1.24],
  ],
  assault_rifle: [
    [0, 0.032, -0.31],
    [0, -0.14, 0.21],
    [0, 0.152, 0.12],
    [0, 0.062, 0.40],
    [0, 0.064, 0.78],
  ],
  twin_daggers: [
    [0, 0, -0.14],
    [0, 0.015, 0.08],
    [0, 0.008, 0.21],
    [0, 0.018, 0.39],
  ],
};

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
 * Zero-allocation body clearance clamp writing directly into `out`.
 */
export function enforceBodyClearanceInto(
  out,
  point,
  shoulder,
  minRadius = CHARACTER_DIMENSIONS.MIN_WEAPON_CLEARANCE_RADIUS,
) {
  out.copy(point);
  const maxReach = CHARACTER_DIMENSIONS.UPPER_ARM_LEN + CHARACTER_DIMENSIONS.FOREARM_LEN - 0.01;

  // 1. Keep target within reach sphere of virtual shoulder
  _vFromShoulder.copy(out).sub(shoulder);
  const dist = _vFromShoulder.length();
  if (dist > maxReach) {
    _vFromShoulder.multiplyScalar(maxReach / dist);
    out.copy(shoulder).add(_vFromShoulder);
  } else if (dist < 0.14) {
    _vFromShoulder.set(Math.sign(shoulder.x || 1), -0.3, 0.8).normalize().multiplyScalar(0.18);
    out.copy(shoulder).add(_vFromShoulder);
  }

  // 2. Enforce horizontal clearance outside cone torso (> 0.42m strictly)
  const rXZ = Math.hypot(out.x, out.z);
  if (rXZ < minRadius) {
    if (rXZ < 1e-4) {
      out.x = Math.sign(shoulder.x || 1) * minRadius * 0.72;
      out.z = minRadius * 0.72;
    } else {
      const scale = minRadius / rXZ;
      out.x *= scale;
      out.z *= scale;
    }
  }

  // 3. Enforce clearance outside sphere head
  _vFromHead.copy(out).sub(_headCenter);
  const minHeadClear = CHARACTER_DIMENSIONS.HEAD_RADIUS + 0.19;
  const hLen = _vFromHead.length();
  if (hLen < minHeadClear) {
    if (hLen < 1e-4) _vFromHead.set(Math.sign(shoulder.x || 1), 0, 1);
    _vFromHead.normalize().multiplyScalar(minHeadClear);
    out.copy(_headCenter).add(_vFromHead);
    const r2 = Math.hypot(out.x, out.z);
    if (r2 < minRadius) {
      const s = minRadius / Math.max(1e-4, r2);
      out.x *= s;
      out.z *= s;
    }
  }

  // 4. Keep grip comfortably inside agent collision radius so adjacent peers never clip hilts
  const finalR = Math.hypot(out.x, out.z);
  if (finalR > CHARACTER_DIMENSIONS.MAX_GRIP_RADIUS) {
    const s = CHARACTER_DIMENSIONS.MAX_GRIP_RADIUS / finalR;
    out.x *= s;
    out.z *= s;
  }

  return out;
}

/**
 * Zero-allocation Analytic 2-Bone Inverse Kinematics Solver writing directly into `outArm`.
 */
export function solveTwoBoneArmInto(
  outArm,
  shoulder,
  wristTarget,
  poleHint,
  L1 = CHARACTER_DIMENSIONS.UPPER_ARM_LEN,
  L2 = CHARACTER_DIMENSIONS.FOREARM_LEN,
) {
  outArm.shoulder.copy(shoulder);
  enforceBodyClearanceInto(outArm.wrist, wristTarget, shoulder);

  _vToWrist.copy(outArm.wrist).sub(shoulder);
  let d = _vToWrist.length();
  const minD = Math.abs(L1 - L2) + 0.04;
  const maxD = L1 + L2 - 0.004;

  if (d > 1e-5) {
    _vDir.copy(_vToWrist).divideScalar(d);
  } else {
    _vDir.set(0, -1, 0);
  }

  if (d > maxD) {
    d = maxD;
    outArm.wrist.copy(shoulder).addScaledVector(_vDir, d);
    const r = Math.hypot(outArm.wrist.x, outArm.wrist.z);
    if (r < CHARACTER_DIMENSIONS.MIN_WEAPON_CLEARANCE_RADIUS) {
      const s = CHARACTER_DIMENSIONS.MIN_WEAPON_CLEARANCE_RADIUS / Math.max(1e-4, r);
      outArm.wrist.x *= s;
      outArm.wrist.z *= s;
      // Re-measure d after radial push so 2-bone lengths remain exact!
      _vToWrist.copy(outArm.wrist).sub(shoulder);
      d = _vToWrist.length();
      if (d > maxD) {
        _vDir.copy(_vToWrist).divideScalar(d);
        d = maxD;
        outArm.wrist.copy(shoulder).addScaledVector(_vDir, d);
      } else if (d > 1e-5) {
        _vDir.copy(_vToWrist).divideScalar(d);
      }
    }
  } else if (d < minD) {
    d = minD;
  }

  const cosAngle = THREE.MathUtils.clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const angle = Math.acos(cosAngle);

  _vBendDir.copy(poleHint).addScaledVector(_vDir, -poleHint.dot(_vDir));
  if (_vBendDir.lengthSq() < 1e-5) {
    _vBendDir.set(Math.sign(shoulder.x || 1), -0.4, -0.6).normalize();
  } else {
    _vBendDir.normalize();
  }

  outArm.elbow
    .copy(shoulder)
    .addScaledVector(_vDir, Math.cos(angle) * L1)
    .addScaledVector(_vBendDir, Math.sin(angle) * L1);

  outArm.forearmDir.copy(outArm.wrist).sub(outArm.elbow).normalize();
  return outArm;
}

/**
 * Backwards-compatible allocating wrapper for external callers & tests.
 */
export function solveTwoBoneArm(
  shoulder,
  wristTarget,
  poleHint,
  L1 = CHARACTER_DIMENSIONS.UPPER_ARM_LEN,
  L2 = CHARACTER_DIMENSIONS.FOREARM_LEN,
) {
  const outArm = {
    shoulder: new THREE.Vector3(),
    elbow: new THREE.Vector3(),
    wrist: new THREE.Vector3(),
    forearmDir: new THREE.Vector3(),
  };
  return solveTwoBoneArmInto(outArm, shoulder, wristTarget, poleHint, L1, L2);
}

/**
 * Real-time **Weapon Envelope Guard** (ZERO allocations!):
 * Checks weapon extremities & midpoints against the cone frustum and sphere head.
 * If any additive spring / recoil / wide cleave pushes a pommel, stock, or blade inward,
 * smoothly rotates `weaponQuat` outward around a safe pivot axis until 100% clear!
 */
export function applyWeaponEnvelopeGuard(weaponPos, weaponQuat, weaponType) {
  const pts = WEAPON_ENVELOPE_POINTS[weaponType];
  if (!pts) return false;

  const coneMinY = CHARACTER_DIMENSIONS.CONE_BASE_Y + 0.02;
  const coneMaxY = CHARACTER_DIMENSIONS.CONE_BASE_Y + CHARACTER_DIMENSIONS.CONE_HEIGHT;
  const minHeadDist = CHARACTER_DIMENSIONS.HEAD_RADIUS + 0.035;
  const sideSign = weaponPos.x >= 0 ? 1 : -1;

  let adjusted = false;
  for (let iter = 0; iter < 5; iter++) {
    let worstPen = 0;
    let worstPtIdx = -1;
    let hitHead = false;

    for (let i = 0; i < pts.length; i++) {
      const lp = pts[i];
      _vSample.set(lp[0], lp[1], lp[2]).applyQuaternion(weaponQuat).add(weaponPos);

      // Check cone volume
      if (_vSample.y >= coneMinY && _vSample.y <= coneMaxY) {
        const safeR = getConeRadiusAtY(_vSample.y) + 0.028;
        const curR = Math.hypot(_vSample.x, _vSample.z);
        const pen = safeR - curR;
        if (pen > worstPen) {
          worstPen = pen;
          worstPtIdx = i;
          hitHead = false;
        }
      }

      // Check head sphere volume
      const hd = _vSample.distanceTo(_headCenter);
      const hPen = minHeadDist - hd;
      if (hPen > worstPen) {
        worstPen = hPen;
        worstPtIdx = i;
        hitHead = true;
      }
    }

    if (worstPen <= 0 || worstPtIdx < 0) break;

    adjusted = true;
    const lp = pts[worstPtIdx];
    // Compute local vector from grip to offending point in bodyPivot space
    _vSample.set(lp[0], lp[1], lp[2]).applyQuaternion(weaponQuat);
    const segLen = Math.max(0.15, _vSample.length());
    // Outward push direction away from body axis (or away from head center)
    if (hitHead) {
      _vFromHead.copy(weaponPos).add(_vSample).sub(_headCenter);
      if (_vFromHead.lengthSq() < 1e-4) _vFromHead.set(sideSign, 0.2, 0.5);
      _vFromHead.normalize();
    } else {
      const px = weaponPos.x + _vSample.x;
      const pz = weaponPos.z + _vSample.z;
      const r = Math.hypot(px, pz);
      if (r < 1e-3) {
        _vFromHead.set(sideSign * 0.85, 0.15, 0.5).normalize();
      } else {
        _vFromHead.set(px / r, 0.12, pz / r).normalize();
      }
    }

    // Rotation axis = cross(armVector, outwardPush)
    _vAxis.crossVectors(_vSample, _vFromHead);
    if (_vAxis.lengthSq() < 1e-5) {
      _vAxis.set(0, 1, 0);
    } else {
      _vAxis.normalize();
    }
    const rotAngle = Math.min(0.45, (worstPen / segLen) * 1.45 + 0.06);
    _qFix.setFromAxisAngle(_vAxis, rotAngle);
    weaponQuat.premultiply(_qFix).normalize();
  }

  return adjusted;
}

/**
 * Create a reusable zero-allocation kinematics buffer for `VirtualArmSolver`.
 */
export function createKinematicsBuffer() {
  return {
    leftArm: {
      shoulder: new THREE.Vector3(),
      elbow: new THREE.Vector3(),
      wrist: new THREE.Vector3(),
      forearmDir: new THREE.Vector3(),
    },
    rightArm: {
      shoulder: new THREE.Vector3(),
      elbow: new THREE.Vector3(),
      wrist: new THREE.Vector3(),
      forearmDir: new THREE.Vector3(),
    },
    leftShoulder: new THREE.Vector3(),
    leftElbow: new THREE.Vector3(),
    leftWrist: new THREE.Vector3(),
    leftGripQuat: new THREE.Quaternion(),

    rightShoulder: new THREE.Vector3(),
    rightElbow: new THREE.Vector3(),
    rightWrist: new THREE.Vector3(),
    rightGripQuat: new THREE.Quaternion(),

    weaponPos: new THREE.Vector3(),
    weaponQuat: new THREE.Quaternion(),
    offhandPos: new THREE.Vector3(),
    offhandQuat: new THREE.Quaternion(),

    bodyTilt: { pitch: 0, yaw: 0, roll: 0, bobY: 0, stretchY: 1.0, hopY: 0 },
    headTilt: { pitch: 0, yaw: 0, roll: 0 },
    fxState: {
      slashIntensity: 0,
      slashSweep: 0,
      slashRoll: 0,
      slashPitch: 0,
      slashScale: 1,
      offhandSlashIntensity: 0,
      offhandSlashSweep: 0,
      thrustIntensity: 0,
      thrustScale: 1,
      slamIntensity: 0,
      slamRadius: 1.2,
      muzzleIntensity: 0,
      tracerIntensity: 0,
      tracerThickness: 1,
      scopeGlintIntensity: 0,
      parrySparkIntensity: 0,
      parryContactPos: new THREE.Vector3(0.05, 1.05, 0.62),
      guardRingIntensity: 0,
      guardShieldIntensity: 0,
      preparedAuraIntensity: 0,
      staggerBurstIntensity: 0,
      retreatOpacity: 1.0,
      retreatMode: 0,
      recoverWaveIntensity: 0,
      deployRingIntensity: 0,
      lowAmmoGlow: 0,
      hitFlash: 0,
    },
  };
}

/**
 * Simulated Invisible Arm Kinematics Solver (`VirtualArmSolver`).
 * Produces anatomically grounded Left & Right virtual hand positions, elbows, weapon transforms,
 * body lean/twist/squash, and combat VFX intensities with ZERO per-frame allocations!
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
    this._kin = createKinematicsBuffer();
  }

  /**
   * Solve full 2-bone virtual arm IK + real-time Weapon Envelope Guard from a 4-layer `pose` struct.
   * Writes directly into `out` (zero heap allocations!).
   */
  solveFromPose(pose, weaponType = 'katana', out = this._kin) {
    // Convert cylindrical polar (theta, radius, y) -> cartesian local coordinates (+Z forward, +X right)
    const rRad = THREE.MathUtils.clamp(pose.rR, CHARACTER_DIMENSIONS.MIN_WEAPON_CLEARANCE_RADIUS, CHARACTER_DIMENSIONS.MAX_GRIP_RADIUS);
    const lRad = THREE.MathUtils.clamp(pose.lR, CHARACTER_DIMENSIONS.MIN_WEAPON_CLEARANCE_RADIUS, CHARACTER_DIMENSIONS.MAX_GRIP_RADIUS);

    _vRTarget.set(Math.sin(pose.rTh) * rRad, pose.rY, Math.cos(pose.rTh) * rRad);
    _vLTarget.set(Math.sin(pose.lTh) * lRad, pose.lY, Math.cos(pose.lTh) * lRad);

    solveTwoBoneArmInto(out.rightArm, this.rightShoulder, _vRTarget, _poleRight);
    solveTwoBoneArmInto(out.leftArm, this.leftShoulder, _vLTarget, _poleLeft);

    out.leftShoulder.copy(out.leftArm.shoulder);
    out.leftElbow.copy(out.leftArm.elbow);
    out.leftWrist.copy(out.leftArm.wrist);

    out.rightShoulder.copy(out.rightArm.shoulder);
    out.rightElbow.copy(out.rightArm.elbow);
    out.rightWrist.copy(out.rightArm.wrist);

    _eWeapon.set(pose.rRx, pose.rRy, pose.rRz, 'YXZ');
    _eOffhand.set(pose.lRx, pose.lRy, pose.lRz, 'YXZ');

    out.weaponPos.copy(out.rightArm.wrist);
    out.weaponQuat.setFromEuler(_eWeapon);
    out.offhandPos.copy(out.leftArm.wrist);
    out.offhandQuat.setFromEuler(_eOffhand);

    // Real-time Weapon Envelope Guard prevents ANY sub-mesh from clipping cone or head!
    applyWeaponEnvelopeGuard(out.weaponPos, out.weaponQuat, weaponType);
    if (weaponType === 'twin_daggers') {
      applyWeaponEnvelopeGuard(out.offhandPos, out.offhandQuat, 'twin_daggers');
    }

    out.rightGripQuat.copy(out.weaponQuat);
    out.leftGripQuat.copy(out.offhandQuat);

    const bt = out.bodyTilt;
    bt.pitch = pose.bPitch;
    bt.yaw = pose.bYaw;
    bt.roll = pose.bRoll;
    bt.bobY = pose.bBobY;
    bt.stretchY = pose.bStretchY;
    bt.hopY = pose.bHopY;

    const ht = out.headTilt;
    ht.pitch = pose.hPitch;
    ht.yaw = pose.hYaw;
    ht.roll = pose.hRoll;

    const fx = out.fxState;
    fx.slashIntensity = pose.slashIntensity;
    fx.slashSweep = pose.slashSweep;
    fx.slashRoll = pose.slashRoll;
    fx.slashPitch = pose.slashPitch;
    fx.slashScale = pose.slashScale;
    fx.offhandSlashIntensity = pose.offhandSlashIntensity;
    fx.offhandSlashSweep = pose.offhandSlashSweep;
    fx.thrustIntensity = pose.thrustIntensity;
    fx.thrustScale = pose.thrustScale;
    fx.slamIntensity = pose.slamIntensity;
    fx.slamRadius = pose.slamRadius;
    fx.muzzleIntensity = pose.muzzleIntensity;
    fx.tracerIntensity = pose.tracerIntensity;
    fx.tracerThickness = pose.tracerThickness;
    fx.scopeGlintIntensity = pose.scopeGlintIntensity;
    fx.parrySparkIntensity = pose.parrySparkIntensity;
    fx.parryContactPos.set(pose.parryContactX, pose.parryContactY, pose.parryContactZ);
    fx.guardRingIntensity = pose.guardRingIntensity;
    fx.guardShieldIntensity = pose.guardShieldIntensity;
    fx.preparedAuraIntensity = pose.preparedAuraIntensity;
    fx.staggerBurstIntensity = pose.staggerBurstIntensity;
    fx.retreatOpacity = pose.retreatOpacity;
    fx.retreatMode = pose.retreatMode;
    fx.recoverWaveIntensity = pose.recoverWaveIntensity;
    fx.deployRingIntensity = pose.deployRingIntensity;
    fx.lowAmmoGlow = pose.lowAmmoGlow;
    fx.hitFlash = pose.hitFlash;

    return out;
  }

  /**
   * Backwards-compatible legacy API: compute virtual hands directly from state name + phase.
   * Now completely zero-allocation & protected by `applyWeaponEnvelopeGuard`!
   */
  computeVirtualHands(state = 'idle', phase = 0, weaponType = 'katana', out = this._kin) {
    const p = Number.isFinite(phase) ? phase : 0;
    const cyc = Math.sin(p * 3.0);
    const cyc2 = Math.cos(p * 3.0);
    const t01 = THREE.MathUtils.clamp(p % 1 === 0 && p > 0 ? 1 : p - Math.floor(p), 0, 1);
    const easeOut = 1 - Math.pow(1 - t01, 3);
    const swingBell = Math.sin(t01 * Math.PI);

    const isFirearm = weaponType === 'sniper_rifle' || weaponType === 'assault_rifle';
    const isDual = weaponType === 'twin_daggers';
    const isPolearm = weaponType === 'halberd';

    _vRTarget.set(0.46, 0.86, 0.2);
    _vLTarget.set(-0.46, 0.86, 0.2);
    _eWeapon.set(0, 0, 0, 'YXZ');
    _eOffhand.set(0, 0, 0, 'YXZ');

    const bt = out.bodyTilt;
    bt.pitch = 0; bt.yaw = 0; bt.roll = 0; bt.bobY = 0; bt.stretchY = 1.0; bt.hopY = 0;
    out.headTilt.pitch = 0; out.headTilt.yaw = 0; out.headTilt.roll = 0;

    const fx = out.fxState;
    fx.slashIntensity = 0; fx.slashSweep = 0; fx.slashRoll = 0; fx.slashPitch = 0; fx.slashScale = 1;
    fx.offhandSlashIntensity = 0; fx.offhandSlashSweep = 0;
    fx.thrustIntensity = 0; fx.thrustScale = 1;
    fx.slamIntensity = 0; fx.slamRadius = 1.2;
    fx.muzzleIntensity = 0; fx.tracerIntensity = 0; fx.tracerThickness = 1;
    fx.scopeGlintIntensity = 0;
    fx.parrySparkIntensity = 0; fx.parryContactPos.set(0.05, 1.05, 0.62);
    fx.guardRingIntensity = 0; fx.guardShieldIntensity = 0;
    fx.preparedAuraIntensity = 0; fx.staggerBurstIntensity = 0;
    fx.retreatOpacity = 1.0; fx.retreatMode = 0;
    fx.recoverWaveIntensity = 0; fx.deployRingIntensity = 0;
    fx.lowAmmoGlow = 0; fx.hitFlash = 0;

    if (isFirearm) {
      const isSniper = weaponType === 'sniper_rifle';
      switch (state) {
        case 'idle':
          _vRTarget.set(0.44, 0.88 + cyc * 0.02, 0.22);
          _vLTarget.set(-0.22, 0.92 + cyc * 0.015, 0.48);
          _eWeapon.set(0.14 + cyc * 0.02, -0.25, -0.06);
          bt.bobY = cyc * 0.02;
          break;
        case 'move':
          _vRTarget.set(0.45, 0.84 + Math.abs(Math.sin(p * 6)) * 0.05, 0.24);
          _vLTarget.set(-0.24, 0.88 + Math.abs(Math.sin(p * 6)) * 0.05, 0.46);
          _eWeapon.set(0.24, -0.32 + Math.sin(p * 6) * 0.06, -0.08);
          bt.pitch = 0.12;
          bt.bobY = Math.abs(Math.sin(p * 6)) * 0.07;
          break;
        case 'prepared':
          _vRTarget.set(0.38, 1.02, 0.34);
          _vLTarget.set(-0.14, 1.04, 0.56);
          _eWeapon.set(-0.04, -0.05, 0);
          bt.pitch = 0.06; bt.yaw = -0.14;
          fx.preparedAuraIntensity = 0.85;
          break;
        case 'guard':
          _vRTarget.set(0.38, 0.94, 0.34);
          _vLTarget.set(-0.12, 0.98, 0.56);
          _eWeapon.set(-0.02, -0.02, 0.04);
          bt.pitch = 0.08; bt.bobY = -0.05; bt.stretchY = 0.93;
          fx.guardRingIntensity = 1.0; fx.guardShieldIntensity = 0.85;
          break;
        case 'clash_windup':
          _vRTarget.set(0.36, 1.04, 0.34);
          _vLTarget.set(-0.1, 1.06, 0.56);
          _eWeapon.set(-0.02, 0.0, 0);
          bt.yaw = -0.18 * easeOut; bt.pitch = 0.05;
          if (isSniper) fx.scopeGlintIntensity = swingBell;
          break;
        case 'clash_strike': {
          const kick = Math.exp(-t01 * 5.0) * (isSniper ? 0.14 : 0.07);
          const pitchKick = Math.exp(-t01 * 6.0) * (isSniper ? -0.28 : -0.12);
          _vRTarget.set(0.38, 1.04 + kick * 0.35, 0.34 - kick * 0.45);
          _vLTarget.set(-0.1, 1.06 + kick * 0.5, 0.56 - kick * 0.35);
          _eWeapon.set(pitchKick, 0.0, 0);
          bt.pitch = -0.12 * Math.exp(-t01 * 5.0); bt.yaw = -0.15;
          fx.muzzleIntensity = t01 < 0.35 ? 1.0 - t01 / 0.35 : 0;
          fx.tracerIntensity = t01 < 0.55 ? 1.0 - t01 / 0.55 : 0;
          break;
        }
        case 'clash_parry':
          _vRTarget.set(0.42, 0.96, 0.34);
          _vLTarget.set(-0.28, 1.08, 0.44);
          _eWeapon.set(0.18, -1.05, 0.42);
          bt.yaw = -0.25;
          fx.parrySparkIntensity = swingBell;
          fx.parryContactPos.set(0.05, 1.04, 0.56);
          break;
        case 'hit_recoil':
          _vRTarget.set(0.5, 0.86, 0.14);
          _vLTarget.set(-0.42, 0.96, 0.28);
          _eWeapon.set(-0.32 * swingBell, -0.45, -0.35 * swingBell);
          bt.pitch = -0.26 * swingBell; bt.roll = 0.12 * swingBell;
          break;
        case 'retreat':
          _vRTarget.set(0.46, 0.88, 0.16);
          _vLTarget.set(-0.28, 0.9, 0.42);
          _eWeapon.set(0.3, -0.4, -0.1);
          bt.pitch = -0.14;
          fx.retreatOpacity = THREE.MathUtils.lerp(1.0, 0.22, easeOut);
          fx.retreatMode = 1;
          break;
        default: break;
      }
    } else if (isDual) {
      switch (state) {
        case 'idle':
          _vRTarget.set(0.46, 0.82 + cyc * 0.025, 0.2);
          _vLTarget.set(-0.46, 0.82 - cyc * 0.025, 0.2);
          _eWeapon.set(0.2 + cyc * 0.05, -0.25, -0.3);
          _eOffhand.set(0.2 - cyc * 0.05, 0.25, 0.3);
          bt.bobY = cyc * 0.025;
          break;
        case 'move':
          _vRTarget.set(0.48, 0.78 + Math.sin(p * 7) * 0.06, 0.12 + Math.cos(p * 7) * 0.1);
          _vLTarget.set(-0.48, 0.78 - Math.sin(p * 7) * 0.06, 0.12 - Math.cos(p * 7) * 0.1);
          _eWeapon.set(0.55, -0.35, -0.38);
          _eOffhand.set(0.55, 0.35, 0.38);
          bt.pitch = 0.18; bt.bobY = Math.abs(Math.sin(p * 7)) * 0.08;
          break;
        case 'prepared':
          _vRTarget.set(0.44, 0.96, 0.36);
          _vLTarget.set(-0.44, 0.92, 0.38);
          _eWeapon.set(-0.18, -0.22, -0.45);
          _eOffhand.set(-0.12, 0.22, 0.45);
          bt.pitch = 0.12; fx.preparedAuraIntensity = 0.9;
          break;
        case 'guard':
          _vRTarget.set(0.32, 0.98, 0.44);
          _vLTarget.set(-0.32, 0.98, 0.44);
          _eWeapon.set(-0.25, -0.7, -0.68);
          _eOffhand.set(-0.25, 0.7, 0.68);
          bt.pitch = 0.08; bt.bobY = -0.05; bt.stretchY = 0.93;
          fx.guardRingIntensity = 1.0; fx.guardShieldIntensity = 0.85;
          break;
        case 'clash_windup':
          _vRTarget.set(0.54, 0.98, -0.08 - easeOut * 0.12);
          _vLTarget.set(-0.54, 0.98, -0.08 - easeOut * 0.12);
          _eWeapon.set(-0.45, -0.75, -0.5);
          _eOffhand.set(-0.45, 0.75, 0.5);
          bt.pitch = 0.16 * easeOut;
          break;
        case 'clash_strike': {
          const arc = THREE.MathUtils.lerp(-0.9, 0.95, easeOut);
          const rx = THREE.MathUtils.lerp(0.5, -0.06, easeOut);
          const rz = 0.22 + Math.sin(t01 * Math.PI) * 0.34 + easeOut * 0.28;
          _vRTarget.set(rx, 1.02 - easeOut * 0.16, rz);
          _vLTarget.set(-rx, 0.94 + easeOut * 0.08, rz);
          _eWeapon.set(0.32 + arc * 0.48, -0.55 + arc * 0.85, -0.82);
          _eOffhand.set(0.32 + arc * 0.48, 0.55 - arc * 0.85, 0.82);
          bt.pitch = 0.2 * swingBell;
          fx.slashIntensity = swingBell; fx.slashSweep = arc;
          fx.offhandSlashIntensity = swingBell; fx.offhandSlashSweep = -arc;
          break;
        }
        case 'clash_parry':
          _vRTarget.set(0.28, 1.02, 0.48);
          _vLTarget.set(-0.28, 1.02, 0.48);
          _eWeapon.set(-0.22, -0.82, -0.78);
          _eOffhand.set(-0.22, 0.82, 0.78);
          bt.pitch = -0.08 * swingBell;
          fx.parrySparkIntensity = swingBell;
          fx.parryContactPos.set(0, 1.06, 0.58);
          break;
        case 'hit_recoil':
          _vRTarget.set(0.54, 0.9, 0.08);
          _vLTarget.set(-0.54, 0.9, 0.08);
          _eWeapon.set(-0.5 * swingBell, -0.5, -0.4);
          _eOffhand.set(-0.5 * swingBell, 0.5, 0.4);
          bt.pitch = -0.28 * swingBell;
          break;
        case 'retreat':
          _vRTarget.set(0.48, 0.86, 0.14);
          _vLTarget.set(-0.48, 0.86, 0.14);
          _eWeapon.set(0.4, -0.4, -0.2);
          _eOffhand.set(0.4, 0.4, 0.2);
          bt.pitch = -0.12;
          fx.retreatOpacity = THREE.MathUtils.lerp(1.0, 0.22, easeOut);
          fx.retreatMode = 1;
          break;
        default: break;
      }
    } else {
      switch (state) {
        case 'idle':
          _vRTarget.set(0.47, 0.84 + cyc * 0.025, 0.18);
          _vLTarget.set(-0.46, 0.82 + cyc2 * 0.02, 0.16);
          _eWeapon.set(isPolearm ? 0.12 : 0.32, isPolearm ? -0.15 : -0.2, isPolearm ? -0.12 : -0.16);
          bt.bobY = cyc * 0.025;
          break;
        case 'move':
          _vRTarget.set(0.49, 0.82 + Math.abs(Math.sin(p * 6.5)) * 0.06, 0.14 + Math.cos(p * 6.5) * 0.08);
          _vLTarget.set(-0.47, 0.82 + Math.abs(Math.cos(p * 6.5)) * 0.05, 0.18);
          _eWeapon.set(isPolearm ? 0.38 : 0.62, -0.28, -0.22);
          bt.pitch = 0.14; bt.bobY = Math.abs(Math.sin(p * 6.5)) * 0.075;
          break;
        case 'prepared':
          _vRTarget.set(0.4, 1.0, 0.36);
          _vLTarget.set(-0.24, 0.94, 0.44);
          _eWeapon.set(isPolearm ? 0.58 : -0.32, isPolearm ? -0.22 : -0.35, isPolearm ? -0.18 : -0.24);
          bt.pitch = 0.09; bt.yaw = -0.22;
          fx.preparedAuraIntensity = 0.9;
          break;
        case 'guard':
          _vRTarget.set(0.36, 0.96, 0.42);
          _vLTarget.set(-0.3, 0.96, 0.42);
          _eWeapon.set(0.08, -0.95, isPolearm ? 0.35 : 0.48);
          bt.pitch = 0.06; bt.bobY = -0.06; bt.stretchY = 0.93;
          fx.guardRingIntensity = 1.0; fx.guardShieldIntensity = 0.85;
          break;
        case 'clash_windup':
          _vRTarget.set(0.52, 1.12 + easeOut * 0.12, isPolearm ? 0.14 : -0.06 - easeOut * 0.16);
          _vLTarget.set(-0.34, 0.96, 0.34);
          _eWeapon.set(
            isPolearm ? -0.62 * easeOut - 0.12 : -0.95 * easeOut - 0.15,
            isPolearm ? 0.25 * easeOut : -0.65 * easeOut,
            isPolearm ? 0.18 * easeOut : -0.45 * easeOut,
          );
          bt.yaw = -0.42 * easeOut; bt.pitch = -0.08 * easeOut;
          break;
        case 'clash_strike': {
          const sweepAngle = THREE.MathUtils.lerp(1.18, -0.24, easeOut);
          const orbitR = 0.53;
          _vRTarget.set(
            Math.sin(sweepAngle) * orbitR,
            1.12 - easeOut * 0.3 + swingBell * 0.06,
            Math.cos(sweepAngle) * orbitR,
          );
          _vLTarget.set(-0.46, 0.88, 0.18);
          _eWeapon.set(
            THREE.MathUtils.lerp(isPolearm ? -0.58 : -0.85, 1.05, easeOut),
            THREE.MathUtils.lerp(isPolearm ? 0.18 : -0.95, 1.1, easeOut),
            isPolearm ? THREE.MathUtils.lerp(0.18, -0.85, easeOut) : -1.15,
          );
          bt.yaw = THREE.MathUtils.lerp(-0.42, 0.48, easeOut);
          bt.pitch = 0.18 * swingBell;
          fx.slashIntensity = swingBell; fx.slashSweep = sweepAngle;
          break;
        }
        case 'clash_parry':
          _vRTarget.set(0.36, isPolearm ? 0.94 : 1.02, isPolearm ? 0.48 : 0.44);
          _vLTarget.set(-0.26, 1.0, 0.44);
          _eWeapon.set(isPolearm ? 0.28 : -0.12, isPolearm ? -0.68 : -1.08, isPolearm ? 0.38 : 0.62);
          bt.yaw = -0.28; bt.pitch = -0.08 * swingBell;
          fx.parrySparkIntensity = swingBell;
          fx.parryContactPos.set(0.06, 1.08, 0.58);
          break;
        case 'hit_recoil':
          _vRTarget.set(0.54, 0.92, 0.08);
          _vLTarget.set(-0.5, 0.94, 0.12);
          _eWeapon.set(-0.42 * swingBell, -0.5, -0.35 * swingBell);
          bt.pitch = -0.28 * swingBell; bt.roll = 0.14 * swingBell;
          break;
        case 'retreat':
          _vRTarget.set(0.48, 0.86, 0.14);
          _vLTarget.set(-0.46, 0.86, 0.14);
          _eWeapon.set(0.45, -0.35, -0.18);
          bt.pitch = -0.12;
          fx.retreatOpacity = THREE.MathUtils.lerp(1.0, 0.22, easeOut);
          fx.retreatMode = 1;
          break;
        default: break;
      }
    }

    solveTwoBoneArmInto(out.rightArm, this.rightShoulder, _vRTarget, _poleRight);
    solveTwoBoneArmInto(out.leftArm, this.leftShoulder, _vLTarget, _poleLeft);

    out.leftShoulder.copy(out.leftArm.shoulder);
    out.leftElbow.copy(out.leftArm.elbow);
    out.leftWrist.copy(out.leftArm.wrist);
    out.rightShoulder.copy(out.rightArm.shoulder);
    out.rightElbow.copy(out.rightArm.elbow);
    out.rightWrist.copy(out.rightArm.wrist);

    out.weaponPos.copy(out.rightArm.wrist);
    out.weaponQuat.setFromEuler(_eWeapon);
    out.offhandPos.copy(out.leftArm.wrist);
    out.offhandQuat.setFromEuler(_eOffhand);

    applyWeaponEnvelopeGuard(out.weaponPos, out.weaponQuat, weaponType);
    if (isDual) {
      applyWeaponEnvelopeGuard(out.offhandPos, out.offhandQuat, 'twin_daggers');
    }

    out.rightGripQuat.copy(out.weaponQuat);
    out.leftGripQuat.copy(out.offhandQuat);
    return out;
  }
}

// ===========================================================================
// POOLED 3D COMBAT VFX FACTORIES (ALL MESHES PREFIXED `vfx_`, ZERO RUNTIME ALLOC!)
// ===========================================================================

/**
 * Tilted dual-layer 3D glowing melee Slash Ribbon VFX (`pivot` supports arbitrary plane roll/pitch!).
 */
function createSlashRibbonVFX(accentColor, innerR = 0.55, outerR = 1.25, arcSpan = Math.PI * 0.86) {
  const pivot = new THREE.Group();
  pivot.name = 'vfx_slash_pivot';

  const geo = new THREE.RingGeometry(innerR, outerR, 26, 1, -arcSpan * 0.5, arcSpan);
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
  pivot.add(mesh);

  // Hot white leading edge core strip for crisp RTS distance contrast!
  const coreInner = THREE.MathUtils.lerp(innerR, outerR, 0.72);
  const coreGeo = new THREE.RingGeometry(coreInner, outerR * 1.02, 24, 1, -arcSpan * 0.44, arcSpan * 0.88);
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xfff8e6,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.rotation.x = -Math.PI * 0.5;
  coreMesh.position.y = 0.008;
  coreMesh.name = 'vfx_slash_core';
  pivot.add(coreMesh);

  pivot.visible = false;
  return { pivot, mesh, mat, coreMesh, coreMat };
}

/**
 * Pierce Thrust Cone + twin helical wind rings VFX (`vfx_thrust_cone`).
 */
export function createThrustConeVFX(accentColor = 0x38bdf8) {
  const group = new THREE.Group();
  group.name = 'vfx_thrust_group';
  group.position.set(0.18, 0.96, 0.75);

  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const outerMat = new THREE.MeshBasicMaterial({
    color: accentColor,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.35, 10, 1, true), outerMat);
  cone.rotation.x = Math.PI * 0.5;
  cone.position.z = 0.52;
  cone.name = 'vfx_thrust_cone';
  group.add(cone);

  const lance = new THREE.Mesh(new THREE.ConeGeometry(0.055, 1.55, 8), coreMat);
  lance.rotation.x = Math.PI * 0.5;
  lance.position.z = 0.62;
  lance.name = 'vfx_thrust_lance';
  group.add(lance);

  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.018, 6, 16), outerMat);
  ring1.position.z = 0.25;
  ring1.name = 'vfx_thrust_ring_1';
  group.add(ring1);

  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.014, 6, 16), coreMat);
  ring2.position.z = 0.68;
  ring2.name = 'vfx_thrust_ring_2';
  group.add(ring2);

  group.visible = false;
  return { group, coreMat, outerMat, ring1, ring2 };
}

/**
 * Heavy Ground-Slam Shockwave Ring + leaping debris shards (`vfx_ground_slam`).
 */
export function createGroundSlamVFX(accentColor = 0x10b981) {
  const group = new THREE.Group();
  group.name = 'vfx_ground_slam';
  group.position.set(0, 0.055, 0.55);

  const ringMat = new THREE.MeshBasicMaterial({
    color: accentColor,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xfff3c4,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const outerHex = new THREE.Mesh(new THREE.RingGeometry(0.76, 1.0, 6), ringMat);
  outerHex.rotation.x = -Math.PI * 0.5;
  outerHex.name = 'vfx_slam_hex';
  group.add(outerHex);

  const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 18), coreMat);
  innerRing.rotation.x = -Math.PI * 0.5;
  innerRing.position.y = 0.004;
  innerRing.name = 'vfx_slam_core';
  group.add(innerRing);

  const shards = [];
  const shardGeo = new THREE.OctahedronGeometry(0.065, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.2;
    const s = new THREE.Mesh(shardGeo, coreMat);
    s.name = `vfx_slam_shard_${i}`;
    group.add(s);
    shards.push({ mesh: s, angle: a });
  }

  group.visible = false;
  return { group, ringMat, coreMat, shards };
}

/**
 * Sniper Scope Glint 4-point star flare (`vfx_scope_glint`).
 */
function createScopeGlintVFX(accentColor) {
  const group = new THREE.Group();
  group.name = 'vfx_scope_glint';
  group.position.set(0, 0.175, 0.42);

  const mat = new THREE.MeshBasicMaterial({
    color: 0xfff8d6,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const haloMat = new THREE.MeshBasicMaterial({
    color: accentColor,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.025, 0.02), mat);
  hBar.name = 'vfx_glint_h';
  const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.36, 0.02), mat);
  vBar.name = 'vfx_glint_v';
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), haloMat);
  core.name = 'vfx_glint_core';
  group.add(hBar, vBar, core);

  group.visible = false;
  return { group, mat, haloMat };
}

/**
 * Stagger-Break 6-shard radial burst matching ClashOverlay's 6 shattered balance shards (`vfx_stagger_burst`).
 */
export function createStaggerBurstVFX() {
  const group = new THREE.Group();
  group.name = 'vfx_stagger_burst';
  group.position.set(0, 1.05, 0);

  const mat = new THREE.MeshBasicMaterial({
    color: 0xfde68a,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const shards = [];
  const geo = new THREE.OctahedronGeometry(0.085, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(0.6, 1.5, 0.45);
    m.name = `vfx_stagger_shard_${i}`;
    group.add(m);
    shards.push({ mesh: m, angle: a });
  }

  group.visible = false;
  return { group, mat, shards };
}

/**
 * Directional Tactical Guard Energy Shield Wall (`vfx_guard_shield`).
 */
export function createGuardShieldVFX(accentColor = 0x38bdf8) {
  const group = new THREE.Group();
  group.name = 'vfx_guard_shield';

  const wallMat = new THREE.MeshBasicMaterial({
    color: accentColor,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const rimMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Curved shield arc strictly in front (+Z) at r = 0.62m
  const arcGeo = new THREE.CylinderGeometry(0.62, 0.66, 0.66, 14, 1, true, -0.76, 1.52);
  const arcMesh = new THREE.Mesh(arcGeo, wallMat);
  arcMesh.position.y = 0.80;
  arcMesh.name = 'vfx_guard_wall';
  group.add(arcMesh);

  const topRim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.015, 6, 18, 1.52), rimMat);
  topRim.rotation.x = Math.PI * 0.5;
  topRim.rotation.z = Math.PI * 0.5 - 0.76;
  topRim.position.y = 1.13;
  topRim.name = 'vfx_guard_top_rim';
  group.add(topRim);

  group.visible = false;
  return { group, wallMat, rimMat };
}

/**
 * Expanding Balance-Recovery / Deploy Landing Ring (`vfx_pulse_ring`).
 */
export function createPulseRingVFX(colorHex = 0x38bdf8, name = 'vfx_pulse_ring') {
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const mesh = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.72, 24), mat);
  mesh.rotation.x = -Math.PI * 0.5;
  mesh.position.y = 0.06;
  mesh.name = name;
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
  flashCross.name = 'vfx_muzzle_star';
  group.add(flashCross);

  const tracerMat = new THREE.MeshBasicMaterial({
    color: accentColor,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tracerLen = 6.5;
  const tracer = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, tracerLen, 6), tracerMat);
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

  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.30, 4), sparkMat);
    spike.position.set(Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0);
    spike.rotation.z = a - Math.PI * 0.5;
    spike.name = `vfx_parry_spike_${i}`;
    group.add(spike);
  }
  const shockRing = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.24, 18), ringMat);
  shockRing.name = 'vfx_parry_ring';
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

  for (let i = 0; i < 5; i++) {
    const seg = makeBox(0.044, 0.062, 0.19, lacquerMat, 0, i * i * 0.004, -i * 0.18, `saya_seg_${i}`);
    seg.rotation.x = i * 0.025;
    group.add(seg);
  }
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

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 8, 16), darkMetal);
  ring.rotation.y = Math.PI * 0.5;
  ring.position.set(0, 0, -0.14);
  ring.name = 'dagger_finger_ring';
  g.add(ring);

  g.add(makeCyl(0.022, 0.024, 0.18, 8, darkMetal, 0, 0, -0.02, 'dagger_grip'));
  g.children[g.children.length - 1].rotation.x = Math.PI * 0.5;

  const guard = makeBox(0.036, 0.13, 0.045, darkMetal, 0, 0.015, 0.08, 'dagger_guard');
  guard.rotation.x = -0.25;
  g.add(guard);

  g.add(makeBox(0.014, 0.068, 0.22, bladeSteel, 0, 0.008, 0.21, 'dagger_blade_base'));
  const tip = makeBox(0.012, 0.048, 0.18, bladeSteel, 0, 0.018, 0.39, 'dagger_blade_tip');
  tip.rotation.x = -0.14;
  g.add(tip);

  for (let i = 0; i < 3; i++) {
    g.add(makeBox(0.018, 0.024, 0.032, darkMetal, 0, 0.048, 0.15 + i * 0.07, `dagger_serration_${i}`));
  }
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
  let scopeGlintVFX = null;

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
      primaryMesh.add(makeCyl(0.026, 0.024, 0.045, 10, brass, 0, -0.22, 0, 'katana_kashira'));
      primaryMesh.add(makeCyl(0.022, 0.022, 0.28, 10, gripWrap, 0, -0.06, 0, 'katana_tsuka'));
      for (let i = 0; i < 6; i++) {
        const ring = makeBox(0.048, 0.018, 0.052, energyGlow, 0, -0.17 + i * 0.044, 0, `katana_ito_${i}`);
        ring.rotation.y = Math.PI * 0.25;
        primaryMesh.add(ring);
      }
      const tsuba = makeCyl(0.072, 0.072, 0.018, 16, brass, 0, 0.095, 0, 'katana_tsuba');
      tsuba.scale.set(0.85, 1, 1.15);
      primaryMesh.add(tsuba);
      primaryMesh.add(makeBox(0.028, 0.045, 0.042, brass, 0, 0.125, 0, 'katana_habaki'));

      const segs = 7;
      const segLen = 0.145;
      for (let i = 0; i < segs; i++) {
        const frac = i / (segs - 1);
        const y = 0.19 + i * segLen;
        const curveZ = -Math.pow(frac, 1.85) * 0.09;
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

      slashVFX = createSlashRibbonVFX(accentColor, 0.45, 1.24, Math.PI * 0.86);
      break;
    }

    case 'sniper_rifle': {
      primaryMesh.add(makeBox(0.052, 0.11, 0.34, darkSteel, 0, 0.03, -0.22, 'sniper_stock'));
      primaryMesh.add(makeBox(0.056, 0.14, 0.035, gripWrap, 0, 0.025, -0.4, 'sniper_buttpad'));
      primaryMesh.add(makeBox(0.044, 0.045, 0.16, gripWrap, 0, 0.105, -0.24, 'sniper_cheekrest'));
      const pg = makeBox(0.042, 0.14, 0.055, gripWrap, 0, -0.05, -0.02, 'sniper_grip');
      pg.rotation.x = 0.25;
      primaryMesh.add(pg);

      primaryMesh.add(makeBox(0.064, 0.11, 0.42, gunmetal, 0, 0.055, 0.12, 'sniper_receiver'));
      primaryMesh.add(makeCyl(0.014, 0.014, 0.09, 8, brightSteel, 0.055, 0.065, 0.08, 'sniper_bolt'));
      primaryMesh.children[primaryMesh.children.length - 1].rotation.z = Math.PI * 0.5;
      primaryMesh.add(makeBox(0.072, 0.02, 0.32, energyGlow, 0, 0.055, 0.14, 'sniper_coil_strip'));

      const mag = makeBox(0.046, 0.16, 0.11, darkSteel, 0, -0.065, 0.16, 'sniper_magazine');
      mag.rotation.x = -0.1;
      primaryMesh.add(mag);

      primaryMesh.add(makeBox(0.058, 0.082, 0.38, darkSteel, 0, 0.062, 0.5, 'sniper_handguard'));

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

      for (const sx of [-1, 1]) {
        const leg = makeCyl(0.01, 0.01, 0.26, 6, darkSteel, sx * 0.055, -0.05, 0.62, `sniper_bipod_${sx > 0 ? 'r' : 'l'}`);
        leg.rotation.z = sx * 0.32;
        leg.rotation.x = 0.28;
        primaryMesh.add(leg);
      }

      const barrel = makeCyl(0.016, 0.019, 0.54, 10, brightSteel, 0, 0.068, 0.92, 'sniper_barrel');
      barrel.rotation.x = Math.PI * 0.5;
      primaryMesh.add(barrel);
      const supp = makeCyl(0.028, 0.028, 0.24, 12, darkSteel, 0, 0.068, 1.24, 'sniper_suppressor');
      supp.rotation.x = Math.PI * 0.5;
      primaryMesh.add(supp);

      firearmVFX = createFirearmVFX(accentColor, 1.38);
      primaryMesh.add(firearmVFX.group);
      scopeGlintVFX = createScopeGlintVFX(accentColor);
      primaryMesh.add(scopeGlintVFX.group);
      break;
    }

    case 'halberd': {
      primaryMesh.add(makeCyl(0.022, 0.024, 1.48, 10, darkSteel, 0, 0.18, 0, 'halberd_shaft'));
      primaryMesh.add(makeCyl(0.028, 0.028, 0.24, 10, gripWrap, 0, 0.0, 0, 'halberd_grip_upper'));
      primaryMesh.add(makeCyl(0.028, 0.028, 0.22, 10, gripWrap, 0, -0.34, 0, 'halberd_grip_lower'));
      primaryMesh.add(makeCyl(0.032, 0.032, 0.04, 10, brass, 0, 0.14, 0, 'halberd_collar_1'));
      primaryMesh.add(makeCyl(0.032, 0.032, 0.04, 10, brass, 0, 0.62, 0, 'halberd_collar_2'));

      const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), brass);
      pommel.scale.set(0.85, 1.45, 0.85);
      pommel.position.set(0, -0.6, 0);
      pommel.name = 'halberd_pommel';
      primaryMesh.add(pommel);

      const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.018, 8, 18), energyGlow);
      coreRing.rotation.y = Math.PI * 0.5;
      coreRing.position.set(0, 0.78, 0.02);
      coreRing.name = 'halberd_energy_ring';
      primaryMesh.add(coreRing);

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

      const beak = makeBox(0.02, 0.06, 0.22, brightSteel, 0, 0.8, -0.14, 'halberd_rear_beak');
      beak.rotation.x = 0.24;
      primaryMesh.add(beak);

      const spear = new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.36, 4), brightSteel);
      spear.position.set(0, 1.12, 0);
      spear.name = 'halberd_spear_tip';
      primaryMesh.add(spear);

      slashVFX = createSlashRibbonVFX(accentColor, 0.62, 1.50, Math.PI * 0.90);
      break;
    }

    case 'assault_rifle': {
      primaryMesh.add(makeBox(0.042, 0.032, 0.26, darkSteel, 0, 0.068, -0.18, 'ar_stock_top'));
      primaryMesh.add(makeBox(0.036, 0.024, 0.24, darkSteel, 0, 0.005, -0.17, 'ar_stock_bot'));
      primaryMesh.add(makeBox(0.048, 0.11, 0.032, gripWrap, 0, 0.032, -0.31, 'ar_buttpad'));
      const grip = makeBox(0.04, 0.13, 0.052, gripWrap, 0, -0.05, -0.02, 'ar_grip');
      grip.rotation.x = 0.26;
      primaryMesh.add(grip);

      primaryMesh.add(makeBox(0.062, 0.1, 0.34, gunmetal, 0, 0.055, 0.1, 'ar_receiver'));
      primaryMesh.add(makeBox(0.042, 0.022, 0.44, darkSteel, 0, 0.112, 0.22, 'ar_top_rail'));
      primaryMesh.add(makeBox(0.068, 0.02, 0.18, energyGlow, 0, 0.058, 0.14, 'ar_receiver_glow'));

      primaryMesh.add(makeBox(0.052, 0.058, 0.095, darkSteel, 0, 0.15, 0.12, 'ar_holo_hood'));
      const dot = makeBox(0.028, 0.028, 0.015, energyGlow, 0, 0.152, 0.14, 'ar_holo_reticle');
      dot.castShadow = false;
      primaryMesh.add(dot);

      const mag1 = makeBox(0.04, 0.12, 0.074, darkSteel, 0, -0.04, 0.18, 'ar_mag_top');
      mag1.rotation.x = -0.12;
      primaryMesh.add(mag1);
      const mag2 = makeBox(0.038, 0.12, 0.072, darkSteel, 0, -0.14, 0.21, 'ar_mag_bot');
      mag2.rotation.x = -0.32;
      primaryMesh.add(mag2);

      primaryMesh.add(makeBox(0.056, 0.076, 0.28, darkSteel, 0, 0.062, 0.4, 'ar_handguard'));
      const fg = makeBox(0.036, 0.095, 0.048, gripWrap, 0, -0.015, 0.42, 'ar_foregrip');
      fg.rotation.x = -0.3;
      primaryMesh.add(fg);

      const barrel = makeCyl(0.016, 0.018, 0.26, 10, brightSteel, 0, 0.064, 0.64, 'ar_barrel');
      barrel.rotation.x = Math.PI * 0.5;
      primaryMesh.add(barrel);
      const comp = makeCyl(0.024, 0.022, 0.085, 8, darkSteel, 0, 0.064, 0.78, 'ar_compensator');
      comp.rotation.x = Math.PI * 0.5;
      primaryMesh.add(comp);

      firearmVFX = createFirearmVFX(accentColor, 0.84);
      primaryMesh.add(firearmVFX.group);
      // Include a subtle slash arc for `c_sp` Die 3 blunt stock smash!
      slashVFX = createSlashRibbonVFX(accentColor, 0.42, 1.04, Math.PI * 0.72);
      break;
    }

    case 'twin_daggers': {
      primaryMesh.add(buildSingleCyberDagger(accentColor, 1));
      offhandMesh = new THREE.Group();
      offhandMesh.name = 'weapon_twin_daggers_offhand';
      offhandMesh.add(buildSingleCyberDagger(accentColor, -1));

      slashVFX = createSlashRibbonVFX(accentColor, 0.34, 0.90, Math.PI * 0.78);
      offhandSlashVFX = createSlashRibbonVFX(accentColor, 0.34, 0.90, Math.PI * 0.78);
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
    if (o.isMesh && !o.name.startsWith('vfx_')) meshPartCount++;
  });
  if (offhandMesh) {
    offhandMesh.traverse((o) => {
      if (o.isMesh && !o.name.startsWith('vfx_')) meshPartCount++;
    });
  }

  return {
    weaponType,
    primaryMesh,
    offhandMesh,
    slashVFX,
    offhandSlashVFX,
    firearmVFX,
    scopeGlintVFX,
    glowMat: energyGlow,
    baseGlowColorHex: accentColor,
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

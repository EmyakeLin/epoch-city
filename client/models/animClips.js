/**
 * Epoch City — Declarative Procedural Combat Clip Library (`client/models/animClips.js`).
 *
 * Pure ES Module (zero external assets, zero DOM dependencies, zero per-frame allocations).
 * Contains:
 *   1. Non-linear easing functions (`EASING`) tailored for snappy fighting-game 5-beat cadence
 *      (Anticipation -> Active -> Hitstop -> Follow-Through -> Recovery).
 *   2. Cylindrical polar hand-track keyframe sampler (`sampleClip`) that orbits virtual wrists
 *      organically around the cone axis (theta, r, y) so wide 150°-220° cleaves never pass
 *      through the cone interior.
 *   3. Complete 5-Archetype × 25-Skill per-die choreography matrix (all 66 dice clips) grounded
 *      strictly in `server/worldSim.js` `buildKernelKits()`.
 *   4. Paired clash clips (win / lose / tie × odd / even round alternation + ranged deflect) for all 5 weapons.
 *   5. Universal tactical state clips (`prepared`, `guard`, `intercept`, `stagger_break`, `staggered`,
 *      `recover`, `retreat_planned`, `retreat_ko`, `deploy`, `reload_snap`, `pickup`).
 */

export const EASING = Object.freeze({
  linear: (t) => t,
  quadIn: (t) => t * t,
  quadOut: (t) => 1 - (1 - t) * (1 - t),
  quadInOut: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) * 0.5),
  cubicIn: (t) => t * t * t,
  cubicOut: (t) => 1 - Math.pow(1 - t, 3),
  quintOut: (t) => 1 - Math.pow(1 - t, 5),
  snap: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  backIn: (t) => {
    const c1 = 1.45;
    const c3 = c1 + 1;
    return c3 * t * t * t - c1 * t * t;
  },
  backOut: (t) => {
    const c1 = 1.35;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
});

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Compact keyframe builder for clean readable clip authoring.
 * `rh` / `lh`: [theta(rad), radius(m), y(m)]
 * `rr` / `lr`: [rx, ry, rz] YXZ weapon Euler angles
 * `b`:  [pitch, yaw, roll, bobY, stretchY, hopY]
 * `h`:  optional [headPitch, headYaw, headRoll]
 */
function kf(t, ease, rh, rr, lh, lr, b, h = null) {
  return {
    t,
    ease: ease || 'cubicOut',
    rTh: rh[0], rR: rh[1], rY: rh[2],
    rRx: rr[0], rRy: rr[1], rRz: rr[2],
    lTh: lh[0], lR: lh[1], lY: lh[2],
    lRx: lr[0], lRy: lr[1], lRz: lr[2],
    bPitch: b[0], bYaw: b[1], bRoll: b[2], bBobY: b[3], bStretchY: b[4], bHopY: b[5] || 0,
    hPitch: h ? h[0] : -b[0] * 0.45,
    hYaw: h ? h[1] : -b[1] * 0.55,
    hRoll: h ? h[2] : -b[2] * 0.45,
  };
}

/**
 * Create a reusable zero-allocation pose object populated by `sampleClip` & `AnimController`.
 */
export function createEmptyPose() {
  return {
    rTh: 0.92, rR: 0.50, rY: 0.86,
    rRx: 0.25, rRy: -0.20, rRz: -0.14,
    lTh: -0.92, lR: 0.50, lY: 0.84,
    lRx: 0.20, lRy: 0.20, lRz: 0.14,
    bPitch: 0, bYaw: 0, bRoll: 0, bBobY: 0, bStretchY: 1, bHopY: 0,
    hPitch: 0, hYaw: 0, hRoll: 0,
    // VFX channels driven directly by clip + controller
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
    parryContactX: 0.05,
    parryContactY: 1.04,
    parryContactZ: 0.58,
    guardRingIntensity: 0,
    guardShieldIntensity: 0,
    preparedAuraIntensity: 0,
    staggerBurstIntensity: 0,
    retreatOpacity: 1,
    retreatMode: 0, // 0=none, 1=planned, 2=ko
    recoverWaveIntensity: 0,
    deployRingIntensity: 0,
    lowAmmoGlow: 0,
    hitFlash: 0,
    expression: 'idle',
  };
}

export function copyPose(dst, src) {
  dst.rTh = src.rTh; dst.rR = src.rR; dst.rY = src.rY;
  dst.rRx = src.rRx; dst.rRy = src.rRy; dst.rRz = src.rRz;
  dst.lTh = src.lTh; dst.lR = src.lR; dst.lY = src.lY;
  dst.lRx = src.lRx; dst.lRy = src.lRy; dst.lRz = src.lRz;
  dst.bPitch = src.bPitch; dst.bYaw = src.bYaw; dst.bRoll = src.bRoll;
  dst.bBobY = src.bBobY; dst.bStretchY = src.bStretchY; dst.bHopY = src.bHopY;
  dst.hPitch = src.hPitch; dst.hYaw = src.hYaw; dst.hRoll = src.hRoll;
  dst.slashIntensity = src.slashIntensity;
  dst.slashSweep = src.slashSweep;
  dst.slashRoll = src.slashRoll;
  dst.slashPitch = src.slashPitch;
  dst.slashScale = src.slashScale;
  dst.offhandSlashIntensity = src.offhandSlashIntensity;
  dst.offhandSlashSweep = src.offhandSlashSweep;
  dst.thrustIntensity = src.thrustIntensity;
  dst.thrustScale = src.thrustScale;
  dst.slamIntensity = src.slamIntensity;
  dst.slamRadius = src.slamRadius;
  dst.muzzleIntensity = src.muzzleIntensity;
  dst.tracerIntensity = src.tracerIntensity;
  dst.tracerThickness = src.tracerThickness;
  dst.scopeGlintIntensity = src.scopeGlintIntensity;
  dst.parrySparkIntensity = src.parrySparkIntensity;
  dst.parryContactX = src.parryContactX;
  dst.parryContactY = src.parryContactY;
  dst.parryContactZ = src.parryContactZ;
  dst.guardRingIntensity = src.guardRingIntensity;
  dst.guardShieldIntensity = src.guardShieldIntensity;
  dst.preparedAuraIntensity = src.preparedAuraIntensity;
  dst.staggerBurstIntensity = src.staggerBurstIntensity;
  dst.retreatOpacity = src.retreatOpacity;
  dst.retreatMode = src.retreatMode;
  dst.recoverWaveIntensity = src.recoverWaveIntensity;
  dst.deployRingIntensity = src.deployRingIntensity;
  dst.lowAmmoGlow = src.lowAmmoGlow;
  dst.hitFlash = src.hitFlash;
  dst.expression = src.expression;
  return dst;
}

export function blendPose(dst, a, b, w) {
  const t = clamp01(w);
  dst.rTh = lerp(a.rTh, b.rTh, t);
  dst.rR = lerp(a.rR, b.rR, t);
  dst.rY = lerp(a.rY, b.rY, t);
  dst.rRx = lerp(a.rRx, b.rRx, t);
  dst.rRy = lerp(a.rRy, b.rRy, t);
  dst.rRz = lerp(a.rRz, b.rRz, t);
  dst.lTh = lerp(a.lTh, b.lTh, t);
  dst.lR = lerp(a.lR, b.lR, t);
  dst.lY = lerp(a.lY, b.lY, t);
  dst.lRx = lerp(a.lRx, b.lRx, t);
  dst.lRy = lerp(a.lRy, b.lRy, t);
  dst.lRz = lerp(a.lRz, b.lRz, t);
  dst.bPitch = lerp(a.bPitch, b.bPitch, t);
  dst.bYaw = lerp(a.bYaw, b.bYaw, t);
  dst.bRoll = lerp(a.bRoll, b.bRoll, t);
  dst.bBobY = lerp(a.bBobY, b.bBobY, t);
  dst.bStretchY = lerp(a.bStretchY, b.bStretchY, t);
  dst.bHopY = lerp(a.bHopY, b.bHopY, t);
  dst.hPitch = lerp(a.hPitch, b.hPitch, t);
  dst.hYaw = lerp(a.hYaw, b.hYaw, t);
  dst.hRoll = lerp(a.hRoll, b.hRoll, t);
  dst.slashIntensity = lerp(a.slashIntensity, b.slashIntensity, t);
  dst.slashSweep = lerp(a.slashSweep, b.slashSweep, t);
  dst.slashRoll = b.slashIntensity > 0.01 ? b.slashRoll : a.slashRoll;
  dst.slashPitch = b.slashIntensity > 0.01 ? b.slashPitch : a.slashPitch;
  dst.slashScale = lerp(a.slashScale, b.slashScale, t);
  dst.offhandSlashIntensity = lerp(a.offhandSlashIntensity, b.offhandSlashIntensity, t);
  dst.offhandSlashSweep = lerp(a.offhandSlashSweep, b.offhandSlashSweep, t);
  dst.thrustIntensity = lerp(a.thrustIntensity, b.thrustIntensity, t);
  dst.thrustScale = lerp(a.thrustScale, b.thrustScale, t);
  dst.slamIntensity = lerp(a.slamIntensity, b.slamIntensity, t);
  dst.slamRadius = lerp(a.slamRadius, b.slamRadius, t);
  dst.muzzleIntensity = lerp(a.muzzleIntensity, b.muzzleIntensity, t);
  dst.tracerIntensity = lerp(a.tracerIntensity, b.tracerIntensity, t);
  dst.tracerThickness = lerp(a.tracerThickness, b.tracerThickness, t);
  dst.scopeGlintIntensity = lerp(a.scopeGlintIntensity, b.scopeGlintIntensity, t);
  dst.parrySparkIntensity = lerp(a.parrySparkIntensity, b.parrySparkIntensity, t);
  dst.guardRingIntensity = lerp(a.guardRingIntensity, b.guardRingIntensity, t);
  dst.guardShieldIntensity = lerp(a.guardShieldIntensity, b.guardShieldIntensity, t);
  dst.preparedAuraIntensity = lerp(a.preparedAuraIntensity, b.preparedAuraIntensity, t);
  dst.staggerBurstIntensity = lerp(a.staggerBurstIntensity, b.staggerBurstIntensity, t);
  dst.retreatOpacity = lerp(a.retreatOpacity, b.retreatOpacity, t);
  dst.retreatMode = t >= 0.5 ? b.retreatMode : a.retreatMode;
  dst.recoverWaveIntensity = lerp(a.recoverWaveIntensity, b.recoverWaveIntensity, t);
  dst.deployRingIntensity = lerp(a.deployRingIntensity, b.deployRingIntensity, t);
  dst.expression = t >= 0.35 ? b.expression : a.expression;
  return dst;
}

/**
 * Zero-allocation keyframe clip evaluator writing directly into `outPose`.
 */
export function sampleClip(clip, normT, outPose) {
  const t = clamp01(normT);
  const keys = clip.keys;
  const lastIdx = keys.length - 1;

  let k0 = keys[0];
  let k1 = keys[lastIdx];
  let segT = 0;

  if (t <= k0.t) {
    k1 = k0;
    segT = 0;
  } else if (t >= k1.t) {
    k0 = k1;
    segT = 1;
  } else {
    for (let i = 0; i < lastIdx; i++) {
      const a = keys[i];
      const b = keys[i + 1];
      if (t >= a.t && t <= b.t) {
        k0 = a;
        k1 = b;
        const span = Math.max(1e-5, b.t - a.t);
        const raw = (t - a.t) / span;
        const easeFn = EASING[b.ease] || EASING.cubicOut;
        segT = easeFn(raw);
        break;
      }
    }
  }

  outPose.rTh = lerp(k0.rTh, k1.rTh, segT);
  outPose.rR = lerp(k0.rR, k1.rR, segT);
  outPose.rY = lerp(k0.rY, k1.rY, segT);
  outPose.rRx = lerp(k0.rRx, k1.rRx, segT);
  outPose.rRy = lerp(k0.rRy, k1.rRy, segT);
  outPose.rRz = lerp(k0.rRz, k1.rRz, segT);

  outPose.lTh = lerp(k0.lTh, k1.lTh, segT);
  outPose.lR = lerp(k0.lR, k1.lR, segT);
  outPose.lY = lerp(k0.lY, k1.lY, segT);
  outPose.lRx = lerp(k0.lRx, k1.lRx, segT);
  outPose.lRy = lerp(k0.lRy, k1.lRy, segT);
  outPose.lRz = lerp(k0.lRz, k1.lRz, segT);

  outPose.bPitch = lerp(k0.bPitch, k1.bPitch, segT);
  outPose.bYaw = lerp(k0.bYaw, k1.bYaw, segT);
  outPose.bRoll = lerp(k0.bRoll, k1.bRoll, segT);
  outPose.bBobY = lerp(k0.bBobY, k1.bBobY, segT);
  outPose.bStretchY = lerp(k0.bStretchY, k1.bStretchY, segT);
  outPose.bHopY = lerp(k0.bHopY, k1.bHopY, segT);

  outPose.hPitch = lerp(k0.hPitch, k1.hPitch, segT);
  outPose.hYaw = lerp(k0.hYaw, k1.hYaw, segT);
  outPose.hRoll = lerp(k0.hRoll, k1.hRoll, segT);

  // Reset transient VFX channels then evaluate clip VFX envelopes
  outPose.slashIntensity = 0;
  outPose.slashSweep = 0;
  outPose.slashRoll = 0;
  outPose.slashPitch = 0;
  outPose.slashScale = 1;
  outPose.offhandSlashIntensity = 0;
  outPose.offhandSlashSweep = 0;
  outPose.thrustIntensity = 0;
  outPose.thrustScale = 1;
  outPose.slamIntensity = 0;
  outPose.slamRadius = 1.2;
  outPose.muzzleIntensity = 0;
  outPose.tracerIntensity = 0;
  outPose.tracerThickness = 1;
  outPose.scopeGlintIntensity = 0;
  outPose.parrySparkIntensity = 0;
  outPose.guardRingIntensity = 0;
  outPose.guardShieldIntensity = 0;
  outPose.preparedAuraIntensity = 0;
  outPose.staggerBurstIntensity = 0;
  outPose.retreatOpacity = 1;
  outPose.retreatMode = 0;
  outPose.recoverWaveIntensity = 0;
  outPose.deployRingIntensity = 0;
  outPose.expression = clip.expression || 'battle';

  const vfx = clip.vfx;
  if (vfx) {
    if (vfx.slash) {
      const s = vfx.slash;
      if (t >= s.start && t <= s.end) {
        const u = (t - s.start) / Math.max(1e-4, s.end - s.start);
        outPose.slashIntensity = Math.sin(u * Math.PI) * (s.strength ?? 1.0);
        outPose.slashSweep = lerp(s.fromSweep ?? 1.1, s.toSweep ?? -0.4, u);
        outPose.slashRoll = s.roll ?? 0;
        outPose.slashPitch = s.pitch ?? 0;
        outPose.slashScale = s.scale ?? 1.0;
      }
    }
    if (vfx.offhandSlash) {
      const s = vfx.offhandSlash;
      if (t >= s.start && t <= s.end) {
        const u = (t - s.start) / Math.max(1e-4, s.end - s.start);
        outPose.offhandSlashIntensity = Math.sin(u * Math.PI) * (s.strength ?? 1.0);
        outPose.offhandSlashSweep = lerp(s.fromSweep ?? -1.1, s.toSweep ?? 0.4, u);
      }
    }
    if (vfx.thrust) {
      const th = vfx.thrust;
      if (t >= th.start && t <= th.end) {
        const u = (t - th.start) / Math.max(1e-4, th.end - th.start);
        outPose.thrustIntensity = Math.sin(u * Math.PI) * (th.strength ?? 1.0);
        outPose.thrustScale = th.scale ?? 1.0;
      }
    }
    if (vfx.slam) {
      const sl = vfx.slam;
      if (t >= sl.start && t <= sl.end) {
        const u = (t - sl.start) / Math.max(1e-4, sl.end - sl.start);
        outPose.slamIntensity = (1 - u) * (sl.strength ?? 1.0);
        outPose.slamRadius = lerp(0.45, sl.radius ?? 1.45, EASING.cubicOut(u));
      }
    }
    if (vfx.firearm) {
      const fm = vfx.firearm;
      const fireT = fm.fireT ?? clip.impactNormT ?? 0.38;
      if (t >= fireT) {
        const dtFire = t - fireT;
        const burstCount = fm.bursts || 1;
        if (burstCount > 1) {
          const span = fm.burstSpan || 0.32;
          if (dtFire <= span) {
            const sub = (dtFire / span) * burstCount;
            const frac = sub - Math.floor(sub);
            outPose.muzzleIntensity = frac < 0.55 ? (1 - frac / 0.55) * (fm.strength ?? 1.0) : 0;
            outPose.tracerIntensity = frac < 0.78 ? (1 - frac / 0.78) * (fm.strength ?? 1.0) : 0;
          }
        } else {
          const mDur = fm.muzzleDur ?? 0.22;
          const tDur = fm.tracerDur ?? 0.38;
          outPose.muzzleIntensity = dtFire < mDur ? (1 - dtFire / mDur) * (fm.strength ?? 1.0) : 0;
          outPose.tracerIntensity = dtFire < tDur ? (1 - dtFire / tDur) * (fm.strength ?? 1.0) : 0;
        }
        outPose.tracerThickness = fm.thickness ?? 1.0;
      }
    }
    if (vfx.scopeGlint) {
      const sg = vfx.scopeGlint;
      if (t >= sg.start && t <= sg.end) {
        const u = (t - sg.start) / Math.max(1e-4, sg.end - sg.start);
        outPose.scopeGlintIntensity = Math.sin(u * Math.PI) * (sg.strength ?? 1.0);
      }
    }
    if (vfx.parry) {
      const pr = vfx.parry;
      if (t >= pr.start && t <= pr.end) {
        const u = (t - pr.start) / Math.max(1e-4, pr.end - pr.start);
        outPose.parrySparkIntensity = Math.sin(u * Math.PI) * (pr.strength ?? 1.0);
        outPose.parryContactX = pr.x ?? 0.06;
        outPose.parryContactY = pr.y ?? 1.04;
        outPose.parryContactZ = pr.z ?? 0.58;
      }
    }
    if (vfx.staggerBurst && t >= vfx.staggerBurst.start && t <= vfx.staggerBurst.end) {
      const u = (t - vfx.staggerBurst.start) / Math.max(1e-4, vfx.staggerBurst.end - vfx.staggerBurst.start);
      outPose.staggerBurstIntensity = 1 - u;
    }
    if (vfx.recoverWave && t >= vfx.recoverWave.start && t <= vfx.recoverWave.end) {
      const u = (t - vfx.recoverWave.start) / Math.max(1e-4, vfx.recoverWave.end - vfx.recoverWave.start);
      outPose.recoverWaveIntensity = 1 - u;
    }
    if (vfx.deployRing && t >= vfx.deployRing.start && t <= vfx.deployRing.end) {
      const u = (t - vfx.deployRing.start) / Math.max(1e-4, vfx.deployRing.end - vfx.deployRing.start);
      outPose.deployRingIntensity = 1 - u;
    }
    if (vfx.guardShield) {
      outPose.guardShieldIntensity = vfx.guardShield;
      outPose.guardRingIntensity = vfx.guardShield;
    }
    if (vfx.preparedAura) {
      outPose.preparedAuraIntensity = vfx.preparedAura;
    }
    if (vfx.retreatMode) {
      outPose.retreatMode = vfx.retreatMode;
      outPose.retreatOpacity = lerp(1.0, 0.16, EASING.cubicOut(t));
    }
  }

  return outPose;
}

// ===========================================================================
// SHARED WEAPON READY ANCHORS (strictly r >= 0.45m, 100% clear of cone & head)
// ===========================================================================
const K_READY_R = [0.88, 0.51, 0.98];
const K_READY_RR = [-0.28, -0.25, -0.24];
const K_READY_L = [-0.88, 0.48, 0.90];
const K_READY_LR = [0.0, 0.0, 0.0];

const S_READY_R = [0.80, 0.50, 1.03];
const S_READY_RR = [-0.03, -0.04, 0.0];
const S_READY_L = [-0.30, 0.54, 1.04];
const S_READY_LR = [0.0, 0.0, 0.0];

const H_READY_R = [1.02, 0.53, 0.96];
const H_READY_RR = [0.42, -0.18, -0.22];
const H_READY_L = [-0.82, 0.49, 0.92];
const H_READY_LR = [0.0, 0.0, 0.0];

const C_READY_R = [0.84, 0.50, 0.99];
const C_READY_RR = [0.02, -0.06, 0.0];
const C_READY_L = [-0.32, 0.53, 1.01];
const C_READY_LR = [0.0, 0.0, 0.0];

const T_READY_R = [0.95, 0.51, 0.92];
const T_READY_RR = [-0.14, -0.22, -0.38];
const T_READY_L = [-0.95, 0.51, 0.90];
const T_READY_LR = [-0.12, 0.22, 0.38];

// ===========================================================================
// 1. COMPLETE 5 ARCHETYPES × 25 SKILLS (66 PER-DIE CLIPS)
// ===========================================================================
// Each skill maps to an array of clips ordered by dieIndex (0..N-1).

export const SKILL_MOVE_CLIPS = {
  // -------------------------------------------------------------------------
  // ARCHETYPE 1: 白刃·零 (`katana_duelist` — 精密太刀)
  // -------------------------------------------------------------------------
  // k_b1: 居合斩 (2 dice: slash, slash)
  k_b1: [
    {
      id: 'k_b1_d1', weaponType: 'katana', dmgType: 'slash', baseDurationSec: 0.44, impactNormT: 0.42,
      hitstopMs: 44, lungeMeters: 0.38, expression: 'battle',
      keys: [
        // Tuck near left-front hip saya (strictly clear of cone), deep compressed crouch
        kf(0.00, 'linear', [-0.24, 0.49, 0.78], [1.38, -1.25, 0.16], [-0.95, 0.48, 0.76], [0, 0, 0], [0.22, -0.52, -0.08, -0.08, 0.87, 0]),
        kf(0.24, 'quadOut', [-0.18, 0.50, 0.80], [1.42, -1.18, 0.12], [-0.98, 0.48, 0.78], [0, 0, 0], [0.25, -0.58, -0.10, -0.10, 0.85, 0]),
        // Explosive horizontal-upward Iai draw across +Z to right-high!
        kf(0.42, 'quintOut', [1.28, 0.56, 1.08], [1.05, 1.32, -0.45], [-1.35, 0.50, 0.86], [0, 0, 0], [0.16, 0.56, 0.12, 0.04, 1.11, 0.05]),
        kf(0.72, 'backOut', [1.42, 0.54, 1.12], [0.88, 1.48, -0.52], [-1.20, 0.49, 0.88], [0, 0, 0], [0.08, 0.62, 0.08, 0.0, 0.96, 0]),
        kf(1.00, 'cubicOut', K_READY_R, K_READY_RR, K_READY_L, K_READY_LR, [0.06, -0.12, 0, 0, 1.0, 0]),
      ],
      vfx: { slash: { start: 0.30, end: 0.74, fromSweep: -0.95, toSweep: 1.25, roll: -0.24, pitch: 0.06, scale: 1.15, strength: 1.0 } },
    },
    {
      id: 'k_b1_d2', weaponType: 'katana', dmgType: 'slash', baseDurationSec: 0.42, impactNormT: 0.40,
      hitstopMs: 42, lungeMeters: 0.24, expression: 'battle',
      keys: [
        // Reverse diagonal follow-through from right-high to front-left low
        kf(0.00, 'linear', [1.34, 0.54, 1.14], [-0.52, 0.82, -0.68], [-1.05, 0.48, 0.88], [0, 0, 0], [-0.04, 0.42, 0.08, 0.02, 1.04, 0]),
        kf(0.22, 'quadOut', [1.42, 0.55, 1.18], [-0.68, 0.94, -0.74], [-1.10, 0.49, 0.90], [0, 0, 0], [-0.08, 0.48, 0.10, 0.03, 1.06, 0]),
        kf(0.40, 'quintOut', [-0.20, 0.53, 0.82], [1.28, -1.05, 0.38], [-1.25, 0.49, 0.80], [0, 0, 0], [0.18, -0.44, -0.10, -0.05, 0.92, 0]),
        kf(0.72, 'backOut', [-0.30, 0.51, 0.78], [1.36, -1.16, 0.42], [-1.15, 0.48, 0.82], [0, 0, 0], [0.12, -0.48, -0.06, -0.03, 0.97, 0]),
        kf(1.00, 'cubicOut', K_READY_R, K_READY_RR, K_READY_L, K_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { slash: { start: 0.28, end: 0.72, fromSweep: 1.15, toSweep: -0.95, roll: 0.52, pitch: -0.08, scale: 1.05, strength: 0.95 } },
    },
  ],

  // k_b2: 二连突 (2 dice: pierce, slash)
  k_b2: [
    {
      id: 'k_b2_d1', weaponType: 'katana', dmgType: 'pierce', baseDurationSec: 0.42, impactNormT: 0.40,
      hitstopMs: 46, lungeMeters: 0.46, expression: 'battle',
      keys: [
        // Coil blade flat along right flank
        kf(0.00, 'linear', [1.42, 0.51, 0.92], [1.50, 0.08, -0.08], [-0.72, 0.49, 0.92], [0, 0, 0], [0.10, -0.42, -0.05, -0.06, 0.90, 0]),
        kf(0.22, 'backIn', [1.52, 0.52, 0.90], [1.54, 0.10, -0.06], [-0.62, 0.50, 0.94], [0, 0, 0], [0.14, -0.48, -0.06, -0.08, 0.88, 0]),
        // Razor-straight pierce thrust forward!
        kf(0.40, 'snap', [0.56, 0.59, 0.98], [1.56, -0.06, -0.04], [-1.22, 0.50, 0.86], [0, 0, 0], [0.26, 0.34, 0.06, 0.02, 1.13, 0.04]),
        kf(0.72, 'cubicOut', [0.64, 0.56, 0.96], [1.52, -0.04, -0.05], [-1.10, 0.49, 0.86], [0, 0, 0], [0.16, 0.24, 0.04, 0, 0.98, 0]),
        kf(1.00, 'cubicOut', K_READY_R, K_READY_RR, K_READY_L, K_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { thrust: { start: 0.30, end: 0.72, scale: 1.15, strength: 1.0 } },
    },
    {
      id: 'k_b2_d2', weaponType: 'katana', dmgType: 'slash', baseDurationSec: 0.42, impactNormT: 0.40,
      hitstopMs: 44, lungeMeters: 0.20, expression: 'battle',
      keys: [
        // Upward rising diagonal draw-cut from right-low to front-high
        kf(0.00, 'linear', [1.05, 0.52, 0.76], [1.46, 0.65, -0.42], [-0.92, 0.48, 0.84], [0, 0, 0], [0.18, 0.30, 0.08, -0.06, 0.91, 0]),
        kf(0.20, 'quadOut', [1.18, 0.53, 0.74], [1.52, 0.78, -0.48], [-0.95, 0.48, 0.82], [0, 0, 0], [0.20, 0.36, 0.10, -0.07, 0.89, 0]),
        kf(0.40, 'quintOut', [0.18, 0.55, 1.18], [-0.55, -0.42, 0.55], [-1.22, 0.50, 0.92], [0, 0, 0], [-0.08, -0.34, -0.08, 0.06, 1.09, 0.06]),
        kf(0.72, 'backOut', [0.08, 0.53, 1.20], [-0.66, -0.52, 0.60], [-1.10, 0.49, 0.92], [0, 0, 0], [-0.04, -0.38, -0.04, 0.02, 0.98, 0]),
        kf(1.00, 'cubicOut', K_READY_R, K_READY_RR, K_READY_L, K_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { slash: { start: 0.28, end: 0.72, fromSweep: 0.95, toSweep: -0.95, roll: -0.68, pitch: 0.18, scale: 1.08, strength: 1.0 } },
    },
  ],

  // k_sp: 疾风四闪 (4 dice: slash, slash, slash, slash — high-speed 4-angle flurry + leap slam!)
  k_sp: [
    {
      id: 'k_sp_d1', weaponType: 'katana', dmgType: 'slash', baseDurationSec: 0.36, impactNormT: 0.38,
      hitstopMs: 34, lungeMeters: 0.28, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [1.38, 0.53, 1.14], [-0.62, 0.75, -0.62], [-0.95, 0.48, 0.88], [0, 0, 0], [0.06, -0.44, -0.08, -0.04, 0.93, 0]),
        kf(0.38, 'snap', [-0.18, 0.54, 0.82], [1.28, -1.02, 0.42], [-1.22, 0.49, 0.82], [0, 0, 0], [0.18, 0.46, 0.10, 0.02, 1.06, 0]),
        kf(1.00, 'cubicOut', [-0.26, 0.52, 0.80], [1.34, -1.12, 0.46], [-1.15, 0.49, 0.84], [0, 0, 0], [0.12, 0.40, 0.06, 0, 0.98, 0]),
      ],
      vfx: { slash: { start: 0.24, end: 0.72, fromSweep: 1.18, toSweep: -0.92, roll: 0.56, pitch: -0.05, scale: 1.12, strength: 0.95 } },
    },
    {
      id: 'k_sp_d2', weaponType: 'katana', dmgType: 'slash', baseDurationSec: 0.36, impactNormT: 0.38,
      hitstopMs: 34, lungeMeters: 0.26, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [-0.24, 0.51, 0.78], [1.36, -1.14, 0.38], [-1.12, 0.48, 0.82], [0, 0, 0], [0.16, 0.44, 0.08, -0.05, 0.92, 0]),
        kf(0.38, 'snap', [1.32, 0.55, 1.14], [-0.48, 1.05, -0.62], [-1.28, 0.49, 0.90], [0, 0, 0], [0.04, -0.48, -0.10, 0.04, 1.07, 0.04]),
        kf(1.00, 'cubicOut', [1.38, 0.53, 1.16], [-0.56, 1.12, -0.66], [-1.18, 0.49, 0.90], [0, 0, 0], [0.02, -0.42, -0.06, 0, 0.98, 0]),
      ],
      vfx: { slash: { start: 0.24, end: 0.72, fromSweep: -1.05, toSweep: 1.15, roll: -0.54, pitch: 0.08, scale: 1.12, strength: 0.95 } },
    },
    {
      id: 'k_sp_d3', weaponType: 'katana', dmgType: 'slash', baseDurationSec: 0.38, impactNormT: 0.40,
      hitstopMs: 38, lungeMeters: 0.32, expression: 'battle',
      keys: [
        // Low horizontal cyclone sweep
        kf(0.00, 'linear', [1.46, 0.53, 0.88], [1.36, 1.08, -0.30], [-0.95, 0.48, 0.82], [0, 0, 0], [0.20, -0.58, -0.12, -0.08, 0.88, 0]),
        kf(0.40, 'snap', [-0.22, 0.55, 0.88], [1.42, -1.18, 0.22], [-1.32, 0.50, 0.84], [0, 0, 0], [0.22, 0.62, 0.14, -0.04, 1.06, 0]),
        kf(1.00, 'cubicOut', [-0.28, 0.52, 0.90], [1.35, -1.22, 0.28], [-1.20, 0.49, 0.86], [0, 0, 0], [0.14, 0.52, 0.08, 0, 0.96, 0]),
      ],
      vfx: { slash: { start: 0.26, end: 0.74, fromSweep: 1.35, toSweep: -1.25, roll: 0.06, pitch: 0.0, scale: 1.24, strength: 1.0 } },
    },
    {
      id: 'k_sp_d4', weaponType: 'katana', dmgType: 'slash', baseDurationSec: 0.46, impactNormT: 0.44,
      hitstopMs: 60, lungeMeters: 0.46, expression: 'battle',
      keys: [
        // Hop overhead vertical finisher cleave!
        kf(0.00, 'linear', [1.08, 0.51, 1.22], [-0.72, 0.12, -0.45], [-0.75, 0.49, 1.12], [0, 0, 0], [-0.14, -0.22, -0.05, 0.04, 1.12, 0.16]),
        kf(0.24, 'quadOut', [0.95, 0.52, 1.26], [-0.88, 0.08, -0.35], [-0.70, 0.50, 1.16], [0, 0, 0], [-0.18, -0.18, -0.04, 0.08, 1.14, 0.24]),
        kf(0.44, 'quintOut', [0.46, 0.57, 0.78], [1.46, -0.18, -0.16], [-1.15, 0.49, 0.80], [0, 0, 0], [0.28, 0.26, 0.06, -0.09, 0.85, 0.0]),
        kf(0.75, 'backOut', [0.44, 0.54, 0.76], [1.52, -0.22, -0.18], [-1.05, 0.48, 0.82], [0, 0, 0], [0.18, 0.20, 0.04, -0.04, 0.96, 0]),
        kf(1.00, 'cubicOut', K_READY_R, K_READY_RR, K_READY_L, K_READY_LR, [0.06, -0.12, 0, 0, 1.0, 0]),
      ],
      vfx: {
        slash: { start: 0.32, end: 0.76, fromSweep: 1.15, toSweep: -0.85, roll: 1.28, pitch: 0.05, scale: 1.28, strength: 1.1 },
        slam: { start: 0.42, end: 0.82, radius: 1.05, strength: 0.75 },
      },
    },
  ],

  // k_tc: 断钢架势 (3 dice: slash, slash, pierce — heavy steel-breaker stance)
  k_tc: [
    {
      id: 'k_tc_d1', weaponType: 'katana', dmgType: 'slash', baseDurationSec: 0.46, impactNormT: 0.44,
      hitstopMs: 54, lungeMeters: 0.36, expression: 'prepared',
      keys: [
        // High Hasso/Jodan poised stance
        kf(0.00, 'linear', [1.18, 0.52, 1.22], [-0.82, 0.36, -0.58], [-0.55, 0.50, 1.06], [0, 0, 0], [-0.10, -0.46, -0.06, -0.04, 0.89, 0]),
        kf(0.26, 'quadOut', [1.26, 0.53, 1.26], [-0.94, 0.42, -0.62], [-0.50, 0.50, 1.10], [0, 0, 0], [-0.14, -0.52, -0.08, -0.07, 0.86, 0]),
        kf(0.44, 'quintOut', [-0.16, 0.56, 0.78], [1.36, -0.96, 0.34], [-1.22, 0.50, 0.82], [0, 0, 0], [0.24, 0.50, 0.12, -0.06, 1.08, 0]),
        kf(0.76, 'backOut', [-0.24, 0.53, 0.76], [1.44, -1.08, 0.38], [-1.14, 0.49, 0.84], [0, 0, 0], [0.16, 0.46, 0.08, -0.02, 0.96, 0]),
        kf(1.00, 'cubicOut', K_READY_R, K_READY_RR, K_READY_L, K_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: {
        slash: { start: 0.32, end: 0.76, fromSweep: 1.25, toSweep: -0.95, roll: 0.74, pitch: -0.06, scale: 1.26, strength: 1.1 },
        preparedAura: 0.5,
      },
    },
    {
      id: 'k_tc_d2', weaponType: 'katana', dmgType: 'slash', baseDurationSec: 0.42, impactNormT: 0.40,
      hitstopMs: 50, lungeMeters: 0.30, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [-0.22, 0.52, 0.82], [1.38, -1.16, 0.25], [-1.12, 0.49, 0.84], [0, 0, 0], [0.16, 0.44, 0.08, -0.06, 0.90, 0]),
        kf(0.40, 'quintOut', [1.36, 0.56, 0.98], [1.22, 1.28, -0.32], [-1.32, 0.50, 0.88], [0, 0, 0], [0.14, -0.54, -0.12, 0.02, 1.09, 0]),
        kf(0.74, 'backOut', [1.44, 0.54, 1.02], [1.14, 1.38, -0.38], [-1.22, 0.49, 0.88], [0, 0, 0], [0.08, -0.48, -0.08, 0, 0.97, 0]),
        kf(1.00, 'cubicOut', K_READY_R, K_READY_RR, K_READY_L, K_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { slash: { start: 0.28, end: 0.74, fromSweep: -1.15, toSweep: 1.28, roll: -0.18, pitch: 0.04, scale: 1.22, strength: 1.05 } },
    },
    {
      id: 'k_tc_d3', weaponType: 'katana', dmgType: 'pierce', baseDurationSec: 0.48, impactNormT: 0.44,
      hitstopMs: 66, lungeMeters: 0.54, expression: 'battle',
      keys: [
        // Deep steel-piercing thrust!
        kf(0.00, 'linear', [1.48, 0.52, 0.88], [1.54, 0.14, -0.08], [-0.66, 0.49, 0.90], [0, 0, 0], [0.14, -0.52, -0.08, -0.10, 0.85, 0]),
        kf(0.28, 'backIn', [1.56, 0.53, 0.86], [1.56, 0.16, -0.06], [-0.58, 0.50, 0.92], [0, 0, 0], [0.18, -0.58, -0.10, -0.12, 0.84, 0]),
        kf(0.44, 'snap', [0.52, 0.60, 0.96], [1.56, -0.08, -0.04], [-1.32, 0.51, 0.84], [0, 0, 0], [0.30, 0.42, 0.08, 0.03, 1.15, 0.05]),
        kf(0.76, 'cubicOut', [0.60, 0.57, 0.95], [1.52, -0.05, -0.05], [-1.18, 0.50, 0.86], [0, 0, 0], [0.18, 0.28, 0.04, 0, 0.97, 0]),
        kf(1.00, 'cubicOut', K_READY_R, K_READY_RR, K_READY_L, K_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { thrust: { start: 0.34, end: 0.78, scale: 1.48, strength: 1.2 } },
    },
  ],

  // k_fn: 明镜一闪 (3 dice: slash, slash, slash — ultimate mirror flash + grand moon cleave!)
  k_fn: [
    {
      id: 'k_fn_d1', weaponType: 'katana', dmgType: 'slash', baseDurationSec: 0.50, impactNormT: 0.44,
      hitstopMs: 60, lungeMeters: 0.58, expression: 'prepared',
      keys: [
        // Still-water crouch at saya, coiled to the absolute limit
        kf(0.00, 'linear', [-0.24, 0.49, 0.74], [1.44, -1.28, 0.14], [-0.92, 0.48, 0.74], [0, 0, 0], [0.28, -0.60, -0.10, -0.13, 0.83, 0]),
        kf(0.30, 'quadIn', [-0.20, 0.50, 0.74], [1.46, -1.24, 0.12], [-0.96, 0.48, 0.74], [0, 0, 0], [0.30, -0.64, -0.12, -0.14, 0.82, 0]),
        // Blinding flash cut!
        kf(0.44, 'snap', [1.42, 0.59, 1.04], [1.24, 1.44, -0.35], [-1.42, 0.51, 0.88], [0, 0, 0], [0.20, 0.66, 0.16, 0.06, 1.16, 0.08]),
        kf(0.76, 'backOut', [1.48, 0.56, 1.08], [1.10, 1.52, -0.42], [-1.28, 0.50, 0.88], [0, 0, 0], [0.10, 0.62, 0.10, 0, 0.96, 0]),
        kf(1.00, 'cubicOut', K_READY_R, K_READY_RR, K_READY_L, K_READY_LR, [0.06, -0.12, 0, 0, 1.0, 0]),
      ],
      vfx: {
        slash: { start: 0.34, end: 0.80, fromSweep: -1.20, toSweep: 1.45, roll: -0.12, pitch: 0.02, scale: 1.45, strength: 1.25 },
        preparedAura: 0.85,
      },
    },
    {
      id: 'k_fn_d2', weaponType: 'katana', dmgType: 'slash', baseDurationSec: 0.44, impactNormT: 0.40,
      hitstopMs: 56, lungeMeters: 0.36, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [1.42, 0.55, 1.18], [-0.70, 0.96, -0.72], [-1.18, 0.49, 0.92], [0, 0, 0], [-0.08, 0.54, 0.12, 0.06, 1.08, 0.10]),
        kf(0.40, 'snap', [-0.24, 0.56, 0.80], [1.34, -1.12, 0.44], [-1.32, 0.50, 0.82], [0, 0, 0], [0.22, -0.56, -0.14, -0.05, 0.90, 0]),
        kf(0.76, 'backOut', [-0.30, 0.53, 0.78], [1.40, -1.20, 0.48], [-1.18, 0.49, 0.84], [0, 0, 0], [0.14, -0.50, -0.08, 0, 0.96, 0]),
        kf(1.00, 'cubicOut', K_READY_R, K_READY_RR, K_READY_L, K_READY_LR, [0.06, -0.12, 0, 0, 1.0, 0]),
      ],
      vfx: { slash: { start: 0.28, end: 0.76, fromSweep: 1.30, toSweep: -1.15, roll: 0.68, pitch: -0.08, scale: 1.42, strength: 1.2 } },
    },
    {
      id: 'k_fn_d3', weaponType: 'katana', dmgType: 'slash', baseDurationSec: 0.56, impactNormT: 0.44,
      hitstopMs: 82, lungeMeters: 0.60, expression: 'battle',
      keys: [
        // Soaring 0.36m full-moon overhead severing cut + serene zanshin settle
        kf(0.00, 'linear', [1.22, 0.52, 1.24], [-0.88, 0.25, -0.56], [-0.62, 0.50, 1.12], [0, 0, 0], [-0.18, -0.42, -0.10, 0.05, 1.14, 0.22]),
        kf(0.24, 'quadOut', [1.14, 0.53, 1.28], [-1.02, 0.20, -0.48], [-0.56, 0.50, 1.16], [0, 0, 0], [-0.22, -0.38, -0.08, 0.08, 1.16, 0.36]),
        kf(0.44, 'snap', [-0.18, 0.58, 0.74], [1.44, -1.04, 0.36], [-1.35, 0.51, 0.78], [0, 0, 0], [0.30, 0.56, 0.14, -0.12, 0.83, 0.0]),
        // Chiburi dramatic follow-through pause
        kf(0.76, 'backOut', [1.15, 0.53, 0.86], [1.34, 0.85, -0.48], [-1.05, 0.48, 0.84], [0, 0, 0], [0.06, 0.22, 0.04, -0.02, 0.97, 0]),
        kf(1.00, 'cubicOut', K_READY_R, K_READY_RR, K_READY_L, K_READY_LR, [0.04, -0.10, 0, 0, 1.0, 0]),
      ],
      vfx: {
        slash: { start: 0.32, end: 0.82, fromSweep: 1.45, toSweep: -1.35, roll: 1.02, pitch: 0.06, scale: 1.56, strength: 1.3 },
        slam: { start: 0.44, end: 0.88, radius: 1.55, strength: 0.95 },
      },
    },
  ],

  // -------------------------------------------------------------------------
  // ARCHETYPE 2: 长夜·鸮 (`sniper_owl` — 电磁狙击枪)
  // -------------------------------------------------------------------------
  // s_b1: 精准点射 (1 die: pierce)
  s_b1: [
    {
      id: 's_b1_d1', weaponType: 'sniper_rifle', dmgType: 'pierce', baseDurationSec: 0.50, impactNormT: 0.38,
      hitstopMs: 48, lungeMeters: -0.14, expression: 'prepared', boltCycle: true,
      keys: [
        // Calm scope lock
        kf(0.00, 'linear', [0.80, 0.50, 1.04], [-0.02, -0.02, 0], [-0.26, 0.55, 1.06], [0, 0, 0], [0.05, -0.22, 0, -0.03, 0.96, 0]),
        kf(0.32, 'quadOut', [0.78, 0.50, 1.05], [-0.01, 0.0, 0], [-0.24, 0.56, 1.06], [0, 0, 0], [0.06, -0.24, 0, -0.04, 0.95, 0]),
        // Crisp sniper recoil kick
        kf(0.42, 'snap', [0.92, 0.48, 1.10], [-0.28, 0.0, 0], [-0.30, 0.52, 1.13], [0, 0, 0], [-0.14, -0.20, 0.04, 0.02, 1.04, 0]),
        // Tactile bolt-action pull & push
        kf(0.66, 'quadInOut', [0.98, 0.52, 1.12], [-0.08, -0.12, 0.14], [-0.28, 0.54, 1.05], [0, 0, 0], [0.02, -0.24, -0.03, -0.01, 0.98, 0]),
        kf(0.84, 'cubicOut', [0.84, 0.50, 1.05], [-0.03, -0.04, 0.04], [-0.26, 0.55, 1.05], [0, 0, 0], [0.04, -0.20, 0, 0, 1.0, 0]),
        kf(1.00, 'cubicOut', S_READY_R, S_READY_RR, S_READY_L, S_READY_LR, [0.04, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: {
        scopeGlint: { start: 0.06, end: 0.36, strength: 0.95 },
        firearm: { fireT: 0.38, muzzleDur: 0.20, tracerDur: 0.38, thickness: 1.15, strength: 1.0 },
      },
    },
  ],

  // s_b2: 双发速射 (2 dice: pierce, pierce)
  s_b2: [
    {
      id: 's_b2_d1', weaponType: 'sniper_rifle', dmgType: 'pierce', baseDurationSec: 0.38, impactNormT: 0.36,
      hitstopMs: 38, lungeMeters: -0.10, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.82, 0.50, 1.02], [0.02, -0.04, 0], [-0.28, 0.54, 1.04], [0, 0, 0], [0.06, -0.18, 0, -0.02, 0.97, 0]),
        kf(0.36, 'snap', [0.90, 0.48, 1.08], [-0.22, 0.0, 0], [-0.30, 0.52, 1.10], [0, 0, 0], [-0.10, -0.16, 0.03, 0.02, 1.03, 0]),
        kf(1.00, 'cubicOut', [0.80, 0.50, 1.03], [-0.04, -0.02, 0], [-0.26, 0.55, 1.05], [0, 0, 0], [0.05, -0.20, 0, -0.02, 0.98, 0]),
      ],
      vfx: { firearm: { fireT: 0.36, muzzleDur: 0.18, tracerDur: 0.34, thickness: 1.0, strength: 0.95 } },
    },
    {
      id: 's_b2_d2', weaponType: 'sniper_rifle', dmgType: 'pierce', baseDurationSec: 0.44, impactNormT: 0.36,
      hitstopMs: 45, lungeMeters: -0.15, expression: 'battle', boltCycle: true,
      keys: [
        kf(0.00, 'linear', [0.80, 0.50, 1.03], [-0.04, -0.02, 0], [-0.26, 0.55, 1.05], [0, 0, 0], [0.06, -0.22, 0, -0.03, 0.96, 0]),
        kf(0.36, 'snap', [0.94, 0.48, 1.11], [-0.28, 0.02, 0], [-0.30, 0.52, 1.13], [0, 0, 0], [-0.14, -0.18, 0.04, 0.02, 1.04, 0]),
        kf(0.68, 'quadInOut', [0.98, 0.52, 1.12], [-0.08, -0.14, 0.16], [-0.28, 0.54, 1.05], [0, 0, 0], [0.02, -0.22, -0.02, 0, 0.98, 0]),
        kf(1.00, 'cubicOut', S_READY_R, S_READY_RR, S_READY_L, S_READY_LR, [0.04, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { firearm: { fireT: 0.36, muzzleDur: 0.22, tracerDur: 0.38, thickness: 1.15, strength: 1.05 } },
    },
  ],

  // s_sp: 穿甲狙杀 (2 dice: pierce, pierce — crouched bipod armor-piercer!)
  s_sp: [
    {
      id: 's_sp_d1', weaponType: 'sniper_rifle', dmgType: 'pierce', baseDurationSec: 0.52, impactNormT: 0.42,
      hitstopMs: 62, lungeMeters: -0.24, expression: 'prepared',
      keys: [
        // Low crouched bipod brace
        kf(0.00, 'linear', [0.82, 0.50, 0.94], [-0.02, 0.0, 0], [-0.24, 0.56, 0.96], [0, 0, 0], [0.14, -0.26, 0, -0.11, 0.89, 0]),
        kf(0.34, 'quadOut', [0.80, 0.50, 0.92], [-0.01, 0.0, 0], [-0.22, 0.56, 0.94], [0, 0, 0], [0.16, -0.28, 0, -0.12, 0.87, 0]),
        // Heavy armor-piercing kickback!
        kf(0.46, 'snap', [0.98, 0.48, 1.04], [-0.34, 0.0, 0], [-0.30, 0.51, 1.08], [0, 0, 0], [-0.20, -0.22, 0.06, -0.02, 1.06, 0]),
        kf(0.78, 'backOut', [0.86, 0.50, 0.98], [-0.06, -0.04, 0], [-0.26, 0.54, 1.00], [0, 0, 0], [0.06, -0.24, 0, -0.06, 0.95, 0]),
        kf(1.00, 'cubicOut', S_READY_R, S_READY_RR, S_READY_L, S_READY_LR, [0.05, -0.16, 0, 0, 1.0, 0]),
      ],
      vfx: {
        scopeGlint: { start: 0.04, end: 0.40, strength: 1.25 },
        firearm: { fireT: 0.42, muzzleDur: 0.24, tracerDur: 0.46, thickness: 1.95, strength: 1.2 },
      },
    },
    {
      id: 's_sp_d2', weaponType: 'sniper_rifle', dmgType: 'pierce', baseDurationSec: 0.44, impactNormT: 0.38,
      hitstopMs: 48, lungeMeters: -0.16, expression: 'battle', boltCycle: true,
      keys: [
        kf(0.00, 'linear', [0.82, 0.50, 1.00], [-0.02, 0.0, 0], [-0.24, 0.55, 1.02], [0, 0, 0], [0.08, -0.24, 0, -0.06, 0.94, 0]),
        kf(0.40, 'snap', [0.95, 0.48, 1.09], [-0.28, 0.02, 0], [-0.30, 0.52, 1.12], [0, 0, 0], [-0.14, -0.20, 0.04, 0.02, 1.04, 0]),
        kf(0.72, 'quadInOut', [0.98, 0.52, 1.10], [-0.08, -0.12, 0.14], [-0.28, 0.54, 1.04], [0, 0, 0], [0.02, -0.22, -0.02, 0, 0.98, 0]),
        kf(1.00, 'cubicOut', S_READY_R, S_READY_RR, S_READY_L, S_READY_LR, [0.04, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { firearm: { fireT: 0.38, muzzleDur: 0.22, tracerDur: 0.40, thickness: 1.5, strength: 1.1 } },
    },
  ],

  // s_tc: 高空压制 (3 dice: pierce, pierce, pierce — left/right/center fan suppression)
  s_tc: [
    {
      id: 's_tc_d1', weaponType: 'sniper_rifle', dmgType: 'pierce', baseDurationSec: 0.40, impactNormT: 0.36,
      hitstopMs: 42, lungeMeters: -0.14, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.86, 0.50, 1.04], [-0.02, 0.12, 0], [-0.20, 0.55, 1.06], [0, 0, 0], [0.06, -0.30, -0.04, -0.03, 0.96, 0]),
        kf(0.36, 'snap', [0.94, 0.48, 1.10], [-0.24, 0.12, 0], [-0.24, 0.52, 1.12], [0, 0, 0], [-0.10, -0.28, 0.02, 0.01, 1.03, 0]),
        kf(1.00, 'cubicOut', [0.80, 0.50, 1.04], [-0.02, -0.06, 0], [-0.28, 0.55, 1.06], [0, 0, 0], [0.06, -0.14, 0, -0.02, 0.98, 0]),
      ],
      vfx: { firearm: { fireT: 0.36, muzzleDur: 0.20, tracerDur: 0.42, thickness: 1.35, strength: 1.05 } },
    },
    {
      id: 's_tc_d2', weaponType: 'sniper_rifle', dmgType: 'pierce', baseDurationSec: 0.40, impactNormT: 0.36,
      hitstopMs: 42, lungeMeters: -0.14, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.76, 0.50, 1.04], [-0.02, -0.10, 0], [-0.32, 0.55, 1.06], [0, 0, 0], [0.06, -0.10, 0.04, -0.03, 0.96, 0]),
        kf(0.36, 'snap', [0.86, 0.48, 1.10], [-0.24, -0.10, 0], [-0.36, 0.52, 1.12], [0, 0, 0], [-0.10, -0.08, 0.06, 0.01, 1.03, 0]),
        kf(1.00, 'cubicOut', [0.80, 0.50, 1.04], [-0.02, 0.0, 0], [-0.26, 0.55, 1.06], [0, 0, 0], [0.06, -0.22, 0, -0.03, 0.96, 0]),
      ],
      vfx: { firearm: { fireT: 0.36, muzzleDur: 0.20, tracerDur: 0.42, thickness: 1.35, strength: 1.05 } },
    },
    {
      id: 's_tc_d3', weaponType: 'sniper_rifle', dmgType: 'pierce', baseDurationSec: 0.46, impactNormT: 0.40,
      hitstopMs: 58, lungeMeters: -0.22, expression: 'prepared', boltCycle: true,
      keys: [
        kf(0.00, 'linear', [0.80, 0.50, 1.02], [-0.02, 0.0, 0], [-0.24, 0.56, 1.04], [0, 0, 0], [0.08, -0.24, 0, -0.06, 0.93, 0]),
        kf(0.40, 'snap', [0.96, 0.48, 1.12], [-0.32, 0.0, 0], [-0.30, 0.51, 1.15], [0, 0, 0], [-0.18, -0.20, 0.05, 0.02, 1.05, 0]),
        kf(0.72, 'quadInOut', [0.98, 0.52, 1.11], [-0.08, -0.14, 0.14], [-0.28, 0.54, 1.05], [0, 0, 0], [0.02, -0.22, 0, 0, 0.98, 0]),
        kf(1.00, 'cubicOut', S_READY_R, S_READY_RR, S_READY_L, S_READY_LR, [0.04, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: {
        scopeGlint: { start: 0.06, end: 0.38, strength: 1.1 },
        firearm: { fireT: 0.40, muzzleDur: 0.24, tracerDur: 0.46, thickness: 1.75, strength: 1.2 },
      },
    },
  ],

  // s_fn: 贯楼一击 (2 dice: pierce, pierce — railgun charge & massive slide-recoil!)
  s_fn: [
    {
      id: 's_fn_d1', weaponType: 'sniper_rifle', dmgType: 'pierce', baseDurationSec: 0.56, impactNormT: 0.44,
      hitstopMs: 80, lungeMeters: -0.36, expression: 'prepared',
      keys: [
        // Deep railgun overcharge crouch
        kf(0.00, 'linear', [0.84, 0.50, 0.90], [0.04, -0.06, 0.08], [-0.22, 0.56, 0.92], [0, 0, 0], [0.18, -0.30, -0.04, -0.14, 0.85, 0]),
        kf(0.36, 'quadIn', [0.80, 0.50, 0.90], [-0.01, 0.0, 0.0], [-0.20, 0.56, 0.92], [0, 0, 0], [0.20, -0.32, 0, -0.15, 0.84, 0]),
        // Thunderous railgun discharge + dramatic backward slide!
        kf(0.48, 'snap', [1.06, 0.48, 1.08], [-0.42, 0.0, 0], [-0.34, 0.50, 1.14], [0, 0, 0], [-0.28, -0.24, 0.08, 0.03, 1.09, 0]),
        kf(0.80, 'backOut', [0.90, 0.50, 1.00], [-0.10, -0.04, 0], [-0.28, 0.54, 1.02], [0, 0, 0], [0.02, -0.24, 0.02, -0.04, 0.95, 0]),
        kf(1.00, 'cubicOut', S_READY_R, S_READY_RR, S_READY_L, S_READY_LR, [0.05, -0.18, 0, 0, 1.0, 0]),
      ],
      vfx: {
        scopeGlint: { start: 0.04, end: 0.42, strength: 1.5 },
        firearm: { fireT: 0.44, muzzleDur: 0.28, tracerDur: 0.54, thickness: 3.1, strength: 1.35 },
        slam: { start: 0.44, end: 0.82, radius: 1.15, strength: 0.7 },
      },
    },
    {
      id: 's_fn_d2', weaponType: 'sniper_rifle', dmgType: 'pierce', baseDurationSec: 0.48, impactNormT: 0.40,
      hitstopMs: 65, lungeMeters: -0.24, expression: 'battle', boltCycle: true,
      keys: [
        // Plant heel against recoil slide and fire follow-up piercing lance
        kf(0.00, 'linear', [0.84, 0.50, 0.96], [-0.04, 0.0, 0], [-0.24, 0.56, 0.98], [0, 0, 0], [0.12, -0.26, 0, -0.08, 0.91, 0]),
        kf(0.42, 'snap', [1.00, 0.48, 1.10], [-0.36, 0.0, 0], [-0.32, 0.51, 1.14], [0, 0, 0], [-0.22, -0.20, 0.06, 0.02, 1.06, 0]),
        kf(0.74, 'quadInOut', [0.98, 0.52, 1.12], [-0.08, -0.14, 0.16], [-0.28, 0.54, 1.05], [0, 0, 0], [0.02, -0.22, 0, 0, 0.98, 0]),
        kf(1.00, 'cubicOut', S_READY_R, S_READY_RR, S_READY_L, S_READY_LR, [0.04, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { firearm: { fireT: 0.40, muzzleDur: 0.26, tracerDur: 0.48, thickness: 2.4, strength: 1.25 } },
    },
  ],

  // -------------------------------------------------------------------------
  // ARCHETYPE 3: 铁幕·岳 (`halberd_bastion` — 重型战戟)
  // NOTE: Keep shaft/pommel (-0.60m) cleanly orbiting outside cone via lateral offset!
  // -------------------------------------------------------------------------
  // h_b1: 横扫立威 (2 dice: blunt, slash)
  h_b1: [
    {
      id: 'h_b1_d1', weaponType: 'halberd', dmgType: 'blunt', baseDurationSec: 0.48, impactNormT: 0.44,
      hitstopMs: 52, lungeMeters: 0.34, expression: 'battle',
      keys: [
        // Wide right-side windup (butt angled outward-forward, never inward)
        kf(0.00, 'linear', [1.34, 0.54, 0.98], [-0.32, 0.38, -0.34], [-0.62, 0.50, 0.94], [0, 0, 0], [-0.06, -0.46, -0.06, -0.05, 0.92, 0]),
        kf(0.24, 'quadOut', [1.44, 0.55, 1.00], [-0.40, 0.46, -0.38], [-0.54, 0.50, 0.96], [0, 0, 0], [-0.08, -0.52, -0.08, -0.07, 0.90, 0]),
        // Heavy sweeping cleave across front!
        kf(0.44, 'quintOut', [0.36, 0.56, 0.90], [0.92, -0.64, -0.68], [-1.18, 0.50, 0.88], [0, 0, 0], [0.18, 0.52, 0.10, -0.04, 1.05, 0]),
        kf(0.76, 'backOut', [0.24, 0.54, 0.88], [0.98, -0.74, -0.72], [-1.12, 0.49, 0.88], [0, 0, 0], [0.12, 0.56, 0.06, -0.02, 0.97, 0]),
        kf(1.00, 'cubicOut', H_READY_R, H_READY_RR, H_READY_L, H_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { slash: { start: 0.32, end: 0.78, fromSweep: 1.25, toSweep: -0.95, roll: 0.14, pitch: 0.0, scale: 1.22, strength: 1.05 } },
    },
    {
      id: 'h_b1_d2', weaponType: 'halberd', dmgType: 'slash', baseDurationSec: 0.44, impactNormT: 0.40,
      hitstopMs: 46, lungeMeters: 0.24, expression: 'battle',
      keys: [
        // Reverse crescent axe slash left-low -> right-high
        kf(0.00, 'linear', [0.30, 0.54, 0.86], [0.88, -0.68, -0.64], [-1.10, 0.49, 0.88], [0, 0, 0], [0.14, 0.44, 0.08, -0.05, 0.92, 0]),
        kf(0.40, 'quintOut', [1.32, 0.56, 1.10], [-0.46, 0.52, -0.44], [-1.20, 0.50, 0.94], [0, 0, 0], [-0.04, -0.44, -0.08, 0.04, 1.06, 0]),
        kf(0.74, 'backOut', [1.38, 0.54, 1.12], [-0.52, 0.58, -0.46], [-1.10, 0.49, 0.94], [0, 0, 0], [-0.02, -0.48, -0.05, 0, 0.98, 0]),
        kf(1.00, 'cubicOut', H_READY_R, H_READY_RR, H_READY_L, H_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { slash: { start: 0.28, end: 0.74, fromSweep: -0.95, toSweep: 1.18, roll: -0.42, pitch: 0.08, scale: 1.15, strength: 1.0 } },
    },
  ],

  // h_b2: 重戟震地 (2 dice: blunt, blunt — overhead ground slam + secondary tremor smash!)
  h_b2: [
    {
      id: 'h_b2_d1', weaponType: 'halberd', dmgType: 'blunt', baseDurationSec: 0.50, impactNormT: 0.44,
      hitstopMs: 60, lungeMeters: 0.36, expression: 'battle',
      keys: [
        // Hoist halberd high along right flank (shaft angled outward so butt clears cone completely!)
        kf(0.00, 'linear', [1.18, 0.54, 1.18], [-0.55, 0.22, -0.34], [-0.68, 0.50, 1.04], [0, 0, 0], [-0.14, -0.24, -0.05, 0.04, 1.08, 0.06]),
        kf(0.24, 'quadOut', [1.14, 0.55, 1.24], [-0.68, 0.24, -0.30], [-0.62, 0.50, 1.08], [0, 0, 0], [-0.18, -0.22, -0.04, 0.06, 1.10, 0.12]),
        // Thunderous vertical ground slam!
        kf(0.44, 'snap', [0.84, 0.57, 0.76], [1.18, 0.12, -0.22], [-1.05, 0.50, 0.80], [0, 0, 0], [0.28, 0.20, 0.05, -0.12, 0.83, 0.0]),
        kf(0.76, 'backOut', [0.86, 0.55, 0.78], [1.12, 0.10, -0.22], [-0.98, 0.49, 0.82], [0, 0, 0], [0.18, 0.14, 0.03, -0.06, 0.94, 0]),
        kf(1.00, 'cubicOut', H_READY_R, H_READY_RR, H_READY_L, H_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: {
        slash: { start: 0.32, end: 0.70, fromSweep: 1.05, toSweep: -0.55, roll: 1.32, pitch: 0.05, scale: 1.20, strength: 0.95 },
        slam: { start: 0.44, end: 0.88, radius: 1.45, strength: 1.15 },
      },
    },
    {
      id: 'h_b2_d2', weaponType: 'halberd', dmgType: 'blunt', baseDurationSec: 0.46, impactNormT: 0.42,
      hitstopMs: 52, lungeMeters: 0.26, expression: 'battle',
      keys: [
        // Rebound lift & second crushing quake strike
        kf(0.00, 'linear', [0.96, 0.54, 1.12], [-0.36, 0.24, -0.28], [-0.82, 0.49, 0.96], [0, 0, 0], [-0.08, -0.18, -0.04, 0.02, 1.05, 0]),
        kf(0.42, 'snap', [0.76, 0.56, 0.78], [1.14, 0.06, -0.26], [-1.08, 0.50, 0.82], [0, 0, 0], [0.24, 0.24, 0.06, -0.10, 0.85, 0]),
        kf(0.76, 'backOut', [0.80, 0.54, 0.82], [1.02, 0.04, -0.24], [-0.98, 0.49, 0.84], [0, 0, 0], [0.14, 0.16, 0.03, -0.04, 0.96, 0]),
        kf(1.00, 'cubicOut', H_READY_R, H_READY_RR, H_READY_L, H_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { slam: { start: 0.42, end: 0.86, radius: 1.35, strength: 1.05 } },
    },
  ],

  // h_sp: 铁壁反冲 (3 dice: blunt, blunt, slash — iron-wall shield ram + slam + moon cleave!)
  h_sp: [
    {
      id: 'h_sp_d1', weaponType: 'halberd', dmgType: 'blunt', baseDurationSec: 0.46, impactNormT: 0.42,
      hitstopMs: 56, lungeMeters: 0.48, expression: 'battle',
      keys: [
        // Brace halberd horizontally in front like a battering ram
        kf(0.00, 'linear', [0.72, 0.53, 0.94], [0.22, -0.58, 0.34], [-0.56, 0.52, 0.96], [0, 0, 0], [0.14, -0.26, -0.04, -0.09, 0.88, 0]),
        kf(0.42, 'snap', [0.56, 0.58, 0.98], [0.28, -0.72, 0.42], [-0.46, 0.56, 1.00], [0, 0, 0], [0.28, 0.14, 0.04, -0.04, 1.06, 0.04]),
        kf(0.76, 'backOut', [0.60, 0.55, 0.96], [0.24, -0.66, 0.38], [-0.52, 0.53, 0.98], [0, 0, 0], [0.18, 0.10, 0.02, -0.02, 0.96, 0]),
        kf(1.00, 'cubicOut', H_READY_R, H_READY_RR, H_READY_L, H_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: {
        guardShield: 0.95,
        slam: { start: 0.40, end: 0.80, radius: 1.25, strength: 0.95 },
      },
    },
    {
      id: 'h_sp_d2', weaponType: 'halberd', dmgType: 'blunt', baseDurationSec: 0.42, impactNormT: 0.40,
      hitstopMs: 48, lungeMeters: 0.24, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [1.14, 0.54, 1.16], [-0.48, 0.24, -0.32], [-0.72, 0.50, 1.02], [0, 0, 0], [-0.10, -0.22, -0.04, 0.02, 1.06, 0]),
        kf(0.40, 'snap', [0.80, 0.56, 0.78], [1.14, 0.10, -0.24], [-1.04, 0.50, 0.82], [0, 0, 0], [0.24, 0.18, 0.05, -0.10, 0.86, 0]),
        kf(1.00, 'cubicOut', H_READY_R, H_READY_RR, H_READY_L, H_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { slam: { start: 0.40, end: 0.84, radius: 1.30, strength: 1.0 } },
    },
    {
      id: 'h_sp_d3', weaponType: 'halberd', dmgType: 'slash', baseDurationSec: 0.48, impactNormT: 0.42,
      hitstopMs: 62, lungeMeters: 0.38, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [1.44, 0.55, 1.06], [-0.46, 0.48, -0.44], [-0.62, 0.50, 0.96], [0, 0, 0], [-0.08, -0.52, -0.08, -0.04, 0.91, 0]),
        kf(0.42, 'quintOut', [0.28, 0.57, 0.88], [0.96, -0.74, -0.74], [-1.24, 0.50, 0.86], [0, 0, 0], [0.22, 0.58, 0.12, -0.04, 1.08, 0]),
        kf(0.76, 'backOut', [0.20, 0.55, 0.86], [1.02, -0.80, -0.78], [-1.14, 0.49, 0.88], [0, 0, 0], [0.14, 0.56, 0.08, 0, 0.96, 0]),
        kf(1.00, 'cubicOut', H_READY_R, H_READY_RR, H_READY_L, H_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { slash: { start: 0.30, end: 0.78, fromSweep: 1.38, toSweep: -1.08, roll: 0.24, pitch: 0.02, scale: 1.38, strength: 1.15 } },
    },
  ],

  // h_tc: 固守连环 (3 dice: blunt, blunt, slash + BURST on last die!)
  h_tc: [
    {
      id: 'h_tc_d1', weaponType: 'halberd', dmgType: 'blunt', baseDurationSec: 0.42, impactNormT: 0.40,
      hitstopMs: 48, lungeMeters: 0.28, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [1.38, 0.54, 0.94], [-0.26, 0.40, -0.34], [-0.68, 0.50, 0.92], [0, 0, 0], [0.04, -0.46, -0.06, -0.06, 0.91, 0]),
        kf(0.40, 'quintOut', [0.34, 0.56, 0.88], [0.90, -0.66, -0.68], [-1.18, 0.50, 0.88], [0, 0, 0], [0.18, 0.48, 0.08, -0.04, 1.04, 0]),
        kf(1.00, 'cubicOut', [0.28, 0.54, 0.88], [0.94, -0.70, -0.70], [-1.10, 0.49, 0.88], [0, 0, 0], [0.12, 0.44, 0.05, -0.02, 0.97, 0]),
      ],
      vfx: { slash: { start: 0.28, end: 0.74, fromSweep: 1.20, toSweep: -0.88, roll: 0.12, pitch: 0.0, scale: 1.20, strength: 1.0 } },
    },
    {
      id: 'h_tc_d2', weaponType: 'halberd', dmgType: 'blunt', baseDurationSec: 0.42, impactNormT: 0.40,
      hitstopMs: 50, lungeMeters: 0.28, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.30, 0.54, 0.88], [0.90, -0.70, -0.66], [-1.12, 0.49, 0.88], [0, 0, 0], [0.14, 0.46, 0.08, -0.06, 0.91, 0]),
        kf(0.40, 'quintOut', [1.38, 0.56, 1.06], [-0.42, 0.50, -0.40], [-1.22, 0.50, 0.94], [0, 0, 0], [-0.04, -0.48, -0.10, 0.02, 1.06, 0]),
        kf(1.00, 'cubicOut', [1.32, 0.55, 1.12], [-0.48, 0.44, -0.38], [-1.12, 0.49, 0.96], [0, 0, 0], [-0.06, -0.42, -0.06, 0, 0.98, 0]),
      ],
      vfx: {
        slash: { start: 0.28, end: 0.74, fromSweep: -0.95, toSweep: 1.22, roll: -0.26, pitch: 0.06, scale: 1.24, strength: 1.05 },
        slam: { start: 0.40, end: 0.78, radius: 1.2, strength: 0.85 },
      },
    },
    {
      id: 'h_tc_d3', weaponType: 'halberd', dmgType: 'slash', baseDurationSec: 0.52, impactNormT: 0.44,
      hitstopMs: 78, lungeMeters: 0.48, expression: 'battle',
      keys: [
        // Grand tremor-burst detonation cleave!
        kf(0.00, 'linear', [1.26, 0.54, 1.22], [-0.66, 0.30, -0.36], [-0.64, 0.50, 1.08], [0, 0, 0], [-0.16, -0.44, -0.08, 0.04, 1.11, 0.14]),
        kf(0.24, 'quadOut', [1.22, 0.55, 1.26], [-0.74, 0.28, -0.34], [-0.58, 0.50, 1.12], [0, 0, 0], [-0.20, -0.48, -0.08, 0.06, 1.13, 0.20]),
        kf(0.44, 'snap', [0.34, 0.58, 0.80], [1.08, -0.62, -0.68], [-1.26, 0.50, 0.82], [0, 0, 0], [0.28, 0.56, 0.12, -0.12, 0.84, 0.0]),
        kf(0.78, 'backOut', [0.26, 0.55, 0.82], [1.10, -0.68, -0.70], [-1.14, 0.49, 0.84], [0, 0, 0], [0.16, 0.50, 0.06, -0.04, 0.95, 0]),
        kf(1.00, 'cubicOut', H_READY_R, H_READY_RR, H_READY_L, H_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: {
        slash: { start: 0.32, end: 0.80, fromSweep: 1.42, toSweep: -1.22, roll: 0.64, pitch: 0.04, scale: 1.48, strength: 1.25 },
        slam: { start: 0.44, end: 0.94, radius: 1.95, strength: 1.35 },
      },
    },
  ],

  // h_fn: 崩山裂阵 (2 dice: blunt [FIRST BURST!], blunt — soaring seismic leap smash + 220° cleaver!)
  h_fn: [
    {
      id: 'h_fn_d1', weaponType: 'halberd', dmgType: 'blunt', baseDurationSec: 0.58, impactNormT: 0.46,
      hitstopMs: 85, lungeMeters: 0.56, expression: 'battle',
      keys: [
        // Deep squat -> mighty 0.42m airborne halberd hoist!
        kf(0.00, 'linear', [1.24, 0.54, 1.06], [-0.42, 0.28, -0.34], [-0.72, 0.50, 0.96], [0, 0, 0], [0.18, -0.28, -0.06, -0.12, 0.82, 0.0]),
        kf(0.24, 'quadOut', [1.16, 0.55, 1.28], [-0.78, 0.24, -0.32], [-0.62, 0.50, 1.14], [0, 0, 0], [-0.22, -0.24, -0.04, 0.06, 1.16, 0.42]),
        // Earth-shattering seismic drop slam!
        kf(0.46, 'snap', [0.80, 0.58, 0.72], [1.22, 0.08, -0.22], [-1.14, 0.50, 0.76], [0, 0, 0], [0.34, 0.22, 0.06, -0.15, 0.81, 0.0]),
        kf(0.78, 'backOut', [0.84, 0.56, 0.76], [1.14, 0.06, -0.24], [-1.04, 0.49, 0.80], [0, 0, 0], [0.22, 0.16, 0.04, -0.07, 0.93, 0]),
        kf(1.00, 'cubicOut', H_READY_R, H_READY_RR, H_READY_L, H_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: {
        slash: { start: 0.34, end: 0.74, fromSweep: 1.20, toSweep: -0.75, roll: 1.38, pitch: 0.06, scale: 1.42, strength: 1.2 },
        slam: { start: 0.46, end: 0.96, radius: 2.25, strength: 1.45 },
      },
    },
    {
      id: 'h_fn_d2', weaponType: 'halberd', dmgType: 'blunt', baseDurationSec: 0.50, impactNormT: 0.42,
      hitstopMs: 68, lungeMeters: 0.36, expression: 'battle',
      keys: [
        // Rebound sweeping earth-breaker cleave
        kf(0.00, 'linear', [1.46, 0.55, 0.92], [-0.28, 0.48, -0.40], [-0.66, 0.50, 0.92], [0, 0, 0], [0.08, -0.56, -0.10, -0.08, 0.88, 0]),
        kf(0.42, 'snap', [0.22, 0.58, 0.96], [0.96, -0.82, -0.78], [-1.32, 0.51, 0.88], [0, 0, 0], [0.22, 0.64, 0.14, 0.02, 1.10, 0.06]),
        kf(0.78, 'backOut', [0.16, 0.55, 0.94], [1.02, -0.88, -0.80], [-1.18, 0.49, 0.88], [0, 0, 0], [0.12, 0.58, 0.08, 0, 0.96, 0]),
        kf(1.00, 'cubicOut', H_READY_R, H_READY_RR, H_READY_L, H_READY_LR, [0.06, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: {
        slash: { start: 0.30, end: 0.82, fromSweep: 1.48, toSweep: -1.32, roll: 0.18, pitch: 0.0, scale: 1.54, strength: 1.3 },
        slam: { start: 0.42, end: 0.86, radius: 1.75, strength: 1.1 },
      },
    },
  ],

  // -------------------------------------------------------------------------
  // ARCHETYPE 4: 火花·凛 (`carbine_raider` — 突击步枪)
  // -------------------------------------------------------------------------
  // c_b1: 三发点射 (2 dice: pierce, pierce — crisp 3-round bursts!)
  c_b1: [
    {
      id: 'c_b1_d1', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.40, impactNormT: 0.34,
      hitstopMs: 36, lungeMeters: -0.08, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.84, 0.50, 1.00], [0.0, -0.02, 0], [-0.30, 0.54, 1.02], [0, 0, 0], [0.10, -0.16, 0, -0.02, 0.98, 0]),
        kf(0.36, 'snap', [0.90, 0.49, 1.04], [-0.12, 0.01, 0], [-0.32, 0.52, 1.06], [0, 0, 0], [0.02, -0.14, 0.03, 0.01, 1.02, 0]),
        kf(0.54, 'quadOut', [0.86, 0.50, 1.01], [-0.08, -0.02, 0], [-0.30, 0.53, 1.04], [0, 0, 0], [0.06, -0.16, 0.02, 0, 1.00, 0]),
        kf(0.72, 'snap', [0.92, 0.49, 1.05], [-0.14, 0.02, 0], [-0.32, 0.52, 1.07], [0, 0, 0], [0.00, -0.13, 0.04, 0.01, 1.02, 0]),
        kf(1.00, 'cubicOut', C_READY_R, C_READY_RR, C_READY_L, C_READY_LR, [0.08, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { firearm: { fireT: 0.34, bursts: 3, burstSpan: 0.44, thickness: 0.95, strength: 0.95 } },
    },
    {
      id: 'c_b1_d2', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.40, impactNormT: 0.34,
      hitstopMs: 36, lungeMeters: -0.08, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.84, 0.50, 0.96], [0.0, -0.02, 0], [-0.30, 0.54, 0.98], [0, 0, 0], [0.12, -0.18, -0.02, -0.06, 0.94, 0]),
        kf(0.36, 'snap', [0.90, 0.49, 1.00], [-0.13, 0.02, 0], [-0.32, 0.52, 1.02], [0, 0, 0], [0.04, -0.16, 0.02, -0.04, 0.98, 0]),
        kf(0.68, 'snap', [0.92, 0.49, 1.01], [-0.15, -0.01, 0], [-0.32, 0.52, 1.03], [0, 0, 0], [0.02, -0.15, 0.03, -0.03, 0.99, 0]),
        kf(1.00, 'cubicOut', C_READY_R, C_READY_RR, C_READY_L, C_READY_LR, [0.08, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { firearm: { fireT: 0.34, bursts: 3, burstSpan: 0.44, thickness: 1.0, strength: 1.0 } },
    },
  ],

  // c_b2: 压制连射 (3 dice: pierce, pierce, pierce — progressively lower braced autofire!)
  c_b2: [
    {
      id: 'c_b2_d1', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.36, impactNormT: 0.32,
      hitstopMs: 32, lungeMeters: -0.08, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.84, 0.50, 1.02], [-0.02, 0.04, 0], [-0.28, 0.54, 1.04], [0, 0, 0], [0.10, -0.18, -0.03, -0.02, 0.98, 0]),
        kf(0.36, 'snap', [0.90, 0.49, 1.06], [-0.14, -0.04, 0], [-0.34, 0.52, 1.08], [0, 0, 0], [0.02, -0.14, 0.03, 0.01, 1.02, 0]),
        kf(1.00, 'cubicOut', [0.84, 0.50, 0.98], [-0.02, 0.0, 0], [-0.30, 0.54, 1.00], [0, 0, 0], [0.10, -0.16, 0, -0.04, 0.96, 0]),
      ],
      vfx: { firearm: { fireT: 0.32, bursts: 2, burstSpan: 0.42, thickness: 1.05, strength: 1.0 } },
    },
    {
      id: 'c_b2_d2', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.36, impactNormT: 0.32,
      hitstopMs: 32, lungeMeters: -0.10, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.82, 0.50, 0.96], [-0.02, -0.05, 0], [-0.32, 0.54, 0.98], [0, 0, 0], [0.12, -0.12, 0.04, -0.05, 0.95, 0]),
        kf(0.36, 'snap', [0.90, 0.49, 1.01], [-0.15, 0.05, 0], [-0.28, 0.52, 1.03], [0, 0, 0], [0.04, -0.18, -0.02, -0.03, 0.99, 0]),
        kf(1.00, 'cubicOut', [0.84, 0.50, 0.94], [-0.02, 0.0, 0], [-0.30, 0.54, 0.96], [0, 0, 0], [0.14, -0.18, 0, -0.07, 0.93, 0]),
      ],
      vfx: { firearm: { fireT: 0.32, bursts: 2, burstSpan: 0.42, thickness: 1.15, strength: 1.05 } },
    },
    {
      id: 'c_b2_d3', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.42, impactNormT: 0.34,
      hitstopMs: 44, lungeMeters: -0.14, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.84, 0.50, 0.92], [-0.02, 0.0, 0], [-0.30, 0.55, 0.94], [0, 0, 0], [0.16, -0.20, 0, -0.09, 0.90, 0]),
        kf(0.36, 'snap', [0.94, 0.49, 0.99], [-0.18, 0.02, 0], [-0.34, 0.52, 1.02], [0, 0, 0], [0.04, -0.16, 0.04, -0.05, 0.98, 0]),
        kf(0.66, 'snap', [0.96, 0.49, 1.00], [-0.20, -0.02, 0], [-0.34, 0.52, 1.03], [0, 0, 0], [0.02, -0.16, 0.05, -0.04, 0.99, 0]),
        kf(1.00, 'cubicOut', C_READY_R, C_READY_RR, C_READY_L, C_READY_LR, [0.08, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { firearm: { fireT: 0.34, bursts: 3, burstSpan: 0.46, thickness: 1.35, strength: 1.15 } },
    },
  ],

  // c_sp: 近距倾泻 (3 dice: pierce, pierce, BLUNT — charge spray + GUN-BUTT STOCK SMASH FINISHER!)
  c_sp: [
    {
      id: 'c_sp_d1', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.38, impactNormT: 0.34,
      hitstopMs: 38, lungeMeters: 0.20, expression: 'battle',
      keys: [
        // Aggressive hip-fire rush forward
        kf(0.00, 'linear', [0.92, 0.51, 0.88], [0.06, -0.06, -0.08], [-0.24, 0.53, 0.90], [0, 0, 0], [0.20, -0.18, -0.04, -0.05, 0.94, 0]),
        kf(0.36, 'snap', [0.96, 0.50, 0.94], [-0.10, 0.02, -0.06], [-0.28, 0.52, 0.96], [0, 0, 0], [0.14, -0.12, 0.04, 0.02, 1.04, 0.03]),
        kf(1.00, 'cubicOut', [0.88, 0.50, 0.92], [0.02, -0.04, -0.04], [-0.26, 0.53, 0.94], [0, 0, 0], [0.16, -0.16, 0, -0.03, 0.97, 0]),
      ],
      vfx: { firearm: { fireT: 0.34, bursts: 2, burstSpan: 0.40, thickness: 1.3, strength: 1.1 } },
    },
    {
      id: 'c_sp_d2', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.38, impactNormT: 0.34,
      hitstopMs: 38, lungeMeters: 0.16, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.88, 0.50, 0.94], [0.0, -0.04, 0], [-0.26, 0.54, 0.96], [0, 0, 0], [0.16, -0.18, 0, -0.04, 0.95, 0]),
        kf(0.36, 'snap', [0.94, 0.49, 1.00], [-0.14, 0.02, 0], [-0.30, 0.52, 1.02], [0, 0, 0], [0.08, -0.14, 0.04, 0.01, 1.03, 0]),
        kf(1.00, 'cubicOut', [1.10, 0.52, 0.98], [0.12, 0.38, -0.16], [-0.52, 0.50, 0.94], [0, 0, 0], [0.08, -0.36, -0.06, -0.04, 0.92, 0]),
      ],
      vfx: { firearm: { fireT: 0.34, bursts: 2, burstSpan: 0.40, thickness: 1.35, strength: 1.15 } },
    },
    {
      id: 'c_sp_d3', weaponType: 'assault_rifle', dmgType: 'blunt', baseDurationSec: 0.48, impactNormT: 0.42,
      hitstopMs: 62, lungeMeters: 0.44, expression: 'battle',
      keys: [
        // Close-quarters GUN-BUTT / CARBINE CROSS-SMASH (blunt die!) — tangential arc stays 100% clear of cone!
        kf(0.00, 'linear', [1.18, 0.54, 1.02], [0.18, 0.62, -0.22], [-0.56, 0.50, 0.94], [0, 0, 0], [0.08, -0.46, -0.08, -0.07, 0.89, 0]),
        kf(0.22, 'quadOut', [1.26, 0.55, 1.04], [0.22, 0.72, -0.26], [-0.50, 0.50, 0.96], [0, 0, 0], [0.10, -0.52, -0.10, -0.09, 0.87, 0]),
        kf(0.42, 'snap', [0.28, 0.57, 0.92], [0.26, -0.96, 0.34], [-0.96, 0.51, 0.88], [0, 0, 0], [0.26, 0.54, 0.14, -0.03, 1.09, 0.04]),
        kf(0.76, 'backOut', [0.22, 0.55, 0.90], [0.28, -1.04, 0.38], [-0.92, 0.50, 0.88], [0, 0, 0], [0.16, 0.50, 0.08, -0.02, 0.96, 0]),
        kf(1.00, 'cubicOut', C_READY_R, C_READY_RR, C_READY_L, C_READY_LR, [0.08, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: {
        slash: { start: 0.30, end: 0.72, fromSweep: 1.15, toSweep: -0.95, roll: 0.16, pitch: 0.0, scale: 0.98, strength: 1.0 },
        slam: { start: 0.42, end: 0.84, radius: 1.25, strength: 1.05 },
      },
    },
  ],

  // c_tc: 战术穿插 (3 dice: pierce, pierce, pierce — lateral CQB strafe right -> left -> center!)
  c_tc: [
    {
      id: 'c_tc_d1', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.40, impactNormT: 0.36,
      hitstopMs: 40, lungeMeters: -0.06, strafeMeters: 0.34, expression: 'prepared',
      keys: [
        // Bank right + snap-fire
        kf(0.00, 'linear', [0.88, 0.50, 0.98], [-0.02, -0.06, -0.10], [-0.26, 0.54, 1.00], [0, 0, 0], [0.14, -0.22, -0.18, -0.06, 0.94, 0]),
        kf(0.36, 'snap', [0.94, 0.49, 1.04], [-0.14, -0.04, -0.12], [-0.30, 0.52, 1.06], [0, 0, 0], [0.06, -0.18, -0.14, 0.0, 1.03, 0]),
        kf(1.00, 'cubicOut', [0.84, 0.50, 0.98], [-0.02, 0.0, 0], [-0.30, 0.54, 1.00], [0, 0, 0], [0.10, -0.14, 0, -0.02, 0.98, 0]),
      ],
      vfx: { firearm: { fireT: 0.36, bursts: 2, burstSpan: 0.40, thickness: 1.25, strength: 1.1 } },
    },
    {
      id: 'c_tc_d2', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.40, impactNormT: 0.36,
      hitstopMs: 42, lungeMeters: -0.06, strafeMeters: -0.38, expression: 'battle',
      keys: [
        // Bank left + counter-strafe shot
        kf(0.00, 'linear', [0.78, 0.50, 0.98], [-0.02, 0.04, 0.10], [-0.36, 0.54, 1.00], [0, 0, 0], [0.14, -0.08, 0.18, -0.06, 0.94, 0]),
        kf(0.36, 'snap', [0.86, 0.49, 1.04], [-0.15, 0.04, 0.12], [-0.38, 0.52, 1.06], [0, 0, 0], [0.06, -0.08, 0.14, 0.0, 1.03, 0]),
        kf(1.00, 'cubicOut', [0.84, 0.50, 0.96], [-0.02, 0.0, 0], [-0.30, 0.54, 0.98], [0, 0, 0], [0.12, -0.16, 0, -0.04, 0.95, 0]),
      ],
      vfx: { firearm: { fireT: 0.36, bursts: 2, burstSpan: 0.40, thickness: 1.35, strength: 1.15 } },
    },
    {
      id: 'c_tc_d3', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.44, impactNormT: 0.38,
      hitstopMs: 54, lungeMeters: -0.16, strafeMeters: 0.0, expression: 'battle',
      keys: [
        // Hard stop center stance charged finisher volley
        kf(0.00, 'linear', [0.84, 0.50, 0.94], [-0.02, 0.0, 0], [-0.28, 0.55, 0.96], [0, 0, 0], [0.14, -0.20, 0, -0.09, 0.90, 0]),
        kf(0.38, 'snap', [0.96, 0.49, 1.04], [-0.22, 0.0, 0], [-0.34, 0.51, 1.08], [0, 0, 0], [-0.06, -0.16, 0.04, -0.02, 1.04, 0]),
        kf(1.00, 'cubicOut', C_READY_R, C_READY_RR, C_READY_L, C_READY_LR, [0.08, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: { firearm: { fireT: 0.38, bursts: 3, burstSpan: 0.42, thickness: 1.55, strength: 1.25 } },
    },
  ],

  // c_fn: 全弹暴走 (4 dice: pierce × 4 — escalating full-auto rampage mag dump!)
  c_fn: [
    {
      id: 'c_fn_d1', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.38, impactNormT: 0.32,
      hitstopMs: 36, lungeMeters: -0.10, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.88, 0.50, 0.98], [-0.02, 0.14, -0.04], [-0.24, 0.54, 1.00], [0, 0, 0], [0.12, -0.26, -0.06, -0.05, 0.93, 0]),
        kf(0.36, 'snap', [0.94, 0.49, 1.04], [-0.16, -0.06, 0.02], [-0.34, 0.52, 1.06], [0, 0, 0], [0.02, -0.12, 0.04, 0.0, 1.02, 0]),
        kf(1.00, 'cubicOut', [0.84, 0.50, 0.98], [-0.06, -0.10, 0], [-0.34, 0.54, 1.00], [0, 0, 0], [0.08, -0.10, 0.04, -0.04, 0.95, 0]),
      ],
      vfx: { firearm: { fireT: 0.32, bursts: 3, burstSpan: 0.50, thickness: 1.3, strength: 1.1 } },
    },
    {
      id: 'c_fn_d2', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.36, impactNormT: 0.30,
      hitstopMs: 38, lungeMeters: -0.12, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.80, 0.50, 0.96], [-0.04, -0.14, 0.04], [-0.36, 0.54, 0.98], [0, 0, 0], [0.10, -0.06, 0.06, -0.06, 0.92, 0]),
        kf(0.34, 'snap', [0.92, 0.49, 1.04], [-0.18, 0.12, -0.04], [-0.24, 0.52, 1.06], [0, 0, 0], [0.00, -0.24, -0.06, 0.0, 1.03, 0]),
        kf(1.00, 'cubicOut', [0.88, 0.50, 0.96], [-0.08, 0.10, 0], [-0.26, 0.54, 0.98], [0, 0, 0], [0.08, -0.22, -0.04, -0.05, 0.94, 0]),
      ],
      vfx: { firearm: { fireT: 0.30, bursts: 3, burstSpan: 0.52, thickness: 1.5, strength: 1.2 } },
    },
    {
      id: 'c_fn_d3', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.36, impactNormT: 0.30,
      hitstopMs: 42, lungeMeters: -0.14, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.88, 0.50, 0.94], [-0.06, 0.12, -0.06], [-0.24, 0.54, 0.96], [0, 0, 0], [0.10, -0.24, -0.08, -0.07, 0.90, 0]),
        kf(0.34, 'snap', [0.96, 0.49, 1.04], [-0.22, -0.12, 0.06], [-0.36, 0.51, 1.06], [0, 0, 0], [-0.04, -0.08, 0.08, 0.01, 1.04, 0]),
        kf(1.00, 'cubicOut', [0.86, 0.50, 0.94], [-0.08, 0.0, 0], [-0.30, 0.54, 0.96], [0, 0, 0], [0.10, -0.18, 0, -0.08, 0.89, 0]),
      ],
      vfx: { firearm: { fireT: 0.30, bursts: 4, burstSpan: 0.55, thickness: 1.7, strength: 1.25 } },
    },
    {
      id: 'c_fn_d4', weaponType: 'assault_rifle', dmgType: 'pierce', baseDurationSec: 0.52, impactNormT: 0.36,
      hitstopMs: 74, lungeMeters: -0.28, expression: 'battle',
      keys: [
        // Overheated mag-dump finale + stylish cool-off flick!
        kf(0.00, 'linear', [0.84, 0.50, 0.92], [-0.04, 0.0, 0], [-0.28, 0.55, 0.94], [0, 0, 0], [0.14, -0.20, 0, -0.10, 0.87, 0]),
        kf(0.36, 'snap', [1.02, 0.48, 1.08], [-0.34, 0.0, 0], [-0.34, 0.51, 1.12], [0, 0, 0], [-0.20, -0.16, 0.07, 0.03, 1.08, 0]),
        kf(0.70, 'backOut', [1.10, 0.52, 0.96], [0.22, -0.34, -0.24], [-0.46, 0.51, 0.92], [0, 0, 0], [0.02, -0.24, -0.06, -0.02, 0.96, 0]),
        kf(1.00, 'cubicOut', C_READY_R, C_READY_RR, C_READY_L, C_READY_LR, [0.08, -0.14, 0, 0, 1.0, 0]),
      ],
      vfx: {
        firearm: { fireT: 0.36, bursts: 3, burstSpan: 0.36, thickness: 2.35, strength: 1.4 },
        slam: { start: 0.36, end: 0.80, radius: 1.35, strength: 0.85 },
      },
    },
  ],

  // -------------------------------------------------------------------------
  // ARCHETYPE 5: 影梭·狐 (`twinblade_phantom` — 双刃匕首)
  // Both Right & Left virtual arms move independently in twin choreography!
  // -------------------------------------------------------------------------
  // t_b1: 交错割裂 (2 dice: slash, pierce — scissor X-cut + offhand lunge stab!)
  t_b1: [
    {
      id: 't_b1_d1', weaponType: 'twin_daggers', dmgType: 'slash', baseDurationSec: 0.40, impactNormT: 0.38,
      hitstopMs: 38, lungeMeters: 0.32, expression: 'battle',
      keys: [
        // Wide predator spread
        kf(0.00, 'linear', [1.46, 0.53, 1.00], [-0.36, -0.68, -0.52], [-1.46, 0.53, 0.96], [-0.36, 0.68, 0.52], [0.16, 0, 0, -0.06, 0.90, 0]),
        // Twin staggered X-scissor cross in front (R high, L low so blades never touch each other!)
        kf(0.38, 'snap', [-0.14, 0.54, 1.02], [0.42, 0.68, -0.82], [0.14, 0.54, 0.86], [0.42, -0.68, 0.82], [0.24, 0.04, 0, 0.03, 1.08, 0.04]),
        kf(0.72, 'backOut', [-0.22, 0.52, 1.00], [0.48, 0.76, -0.86], [0.22, 0.52, 0.84], [0.48, -0.76, 0.86], [0.16, 0.02, 0, 0, 0.97, 0]),
        kf(1.00, 'cubicOut', T_READY_R, T_READY_RR, T_READY_L, T_READY_LR, [0.10, 0, 0, 0, 1.0, 0]),
      ],
      vfx: {
        slash: { start: 0.26, end: 0.72, fromSweep: 1.15, toSweep: -0.95, roll: 0.48, pitch: 0.0, scale: 1.12, strength: 1.0 },
        offhandSlash: { start: 0.26, end: 0.72, fromSweep: -1.15, toSweep: 0.95, strength: 0.95 },
      },
    },
    {
      id: 't_b1_d2', weaponType: 'twin_daggers', dmgType: 'pierce', baseDurationSec: 0.40, impactNormT: 0.38,
      hitstopMs: 42, lungeMeters: 0.38, expression: 'battle',
      keys: [
        // Offhand left-blade viper thrust while right arm counter-balances wide back!
        kf(0.00, 'linear', [1.44, 0.52, 0.88], [0.30, -0.45, -0.35], [-1.42, 0.52, 0.90], [0.06, 0.14, 0.12], [0.14, 0.42, 0.06, -0.06, 0.90, 0]),
        kf(0.38, 'snap', [1.62, 0.53, 0.84], [0.55, -0.65, -0.40], [-0.42, 0.58, 0.96], [0.02, -0.08, 0.06], [0.26, -0.46, -0.08, 0.02, 1.12, 0.03]),
        kf(0.74, 'cubicOut', [1.46, 0.52, 0.86], [0.42, -0.52, -0.36], [-0.52, 0.55, 0.94], [0.04, -0.02, 0.08], [0.16, -0.32, -0.04, 0, 0.98, 0]),
        kf(1.00, 'cubicOut', T_READY_R, T_READY_RR, T_READY_L, T_READY_LR, [0.10, 0, 0, 0, 1.0, 0]),
      ],
      vfx: { thrust: { start: 0.28, end: 0.70, scale: 1.12, strength: 1.0 } },
    },
  ],

  // t_b2: 影步三刃 (3 dice: slash, slash, pierce — R swipe -> L swipe -> twin-fang stab!)
  t_b2: [
    {
      id: 't_b2_d1', weaponType: 'twin_daggers', dmgType: 'slash', baseDurationSec: 0.34, impactNormT: 0.36,
      hitstopMs: 32, lungeMeters: 0.26, strafeMeters: 0.22, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [1.50, 0.53, 1.02], [-0.32, -0.64, -0.50], [-1.18, 0.50, 0.84], [0.26, 0.32, 0.35], [0.16, -0.38, -0.14, -0.05, 0.93, 0]),
        kf(0.36, 'snap', [-0.12, 0.55, 0.90], [0.36, 0.72, -0.78], [-1.36, 0.51, 0.86], [0.35, 0.48, 0.42], [0.22, 0.44, 0.08, 0.02, 1.06, 0]),
        kf(1.00, 'cubicOut', [0.10, 0.52, 0.88], [0.28, 0.52, -0.62], [-1.48, 0.53, 1.02], [-0.32, 0.64, 0.50], [0.16, 0.34, 0.10, -0.04, 0.94, 0]),
      ],
      vfx: { slash: { start: 0.24, end: 0.70, fromSweep: 1.12, toSweep: -0.92, roll: 0.34, pitch: 0.0, scale: 1.08, strength: 0.95 } },
    },
    {
      id: 't_b2_d2', weaponType: 'twin_daggers', dmgType: 'slash', baseDurationSec: 0.34, impactNormT: 0.36,
      hitstopMs: 32, lungeMeters: 0.26, strafeMeters: -0.24, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [1.20, 0.50, 0.84], [0.26, -0.32, -0.35], [-1.50, 0.53, 1.02], [-0.32, 0.64, 0.50], [0.16, 0.38, 0.14, -0.05, 0.93, 0]),
        kf(0.36, 'snap', [1.38, 0.51, 0.86], [0.35, -0.48, -0.42], [0.12, 0.55, 0.90], [0.36, -0.72, 0.78], [0.22, -0.44, -0.08, 0.02, 1.06, 0]),
        kf(1.00, 'cubicOut', [1.35, 0.52, 0.88], [0.06, -0.14, -0.18], [-1.35, 0.52, 0.88], [0.06, 0.14, 0.18], [0.18, 0, 0, -0.07, 0.90, 0]),
      ],
      vfx: { offhandSlash: { start: 0.24, end: 0.70, fromSweep: -1.12, toSweep: 0.92, strength: 0.95 } },
    },
    {
      id: 't_b2_d3', weaponType: 'twin_daggers', dmgType: 'pierce', baseDurationSec: 0.42, impactNormT: 0.38,
      hitstopMs: 50, lungeMeters: 0.46, expression: 'battle',
      keys: [
        // Twin parallel forward fang pierce!
        kf(0.00, 'linear', [1.46, 0.52, 0.86], [0.06, -0.12, -0.12], [-1.46, 0.52, 0.86], [0.06, 0.12, 0.12], [0.22, 0, 0, -0.09, 0.87, 0]),
        kf(0.38, 'snap', [0.46, 0.58, 0.96], [0.02, 0.08, -0.08], [-0.46, 0.58, 0.96], [0.02, -0.08, 0.08], [0.30, 0, 0, 0.04, 1.14, 0.05]),
        kf(0.74, 'backOut', [0.54, 0.55, 0.94], [0.06, 0.04, -0.12], [-0.54, 0.55, 0.94], [0.06, -0.04, 0.12], [0.18, 0, 0, 0, 0.97, 0]),
        kf(1.00, 'cubicOut', T_READY_R, T_READY_RR, T_READY_L, T_READY_LR, [0.10, 0, 0, 0, 1.0, 0]),
      ],
      vfx: { thrust: { start: 0.28, end: 0.74, scale: 1.32, strength: 1.15 } },
    },
  ],

  // t_sp: 背刺连环 (3 dice: pierce, slash, pierce — low ambush stab + cyclone + double-fang hop-back!)
  t_sp: [
    {
      id: 't_sp_d1', weaponType: 'twin_daggers', dmgType: 'pierce', baseDurationSec: 0.40, impactNormT: 0.38,
      hitstopMs: 44, lungeMeters: 0.48, strafeMeters: 0.26, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [1.42, 0.52, 0.78], [0.08, -0.14, -0.14], [-1.36, 0.51, 0.82], [0.35, 0.42, 0.36], [0.28, -0.44, -0.14, -0.12, 0.86, 0]),
        kf(0.38, 'snap', [0.42, 0.59, 0.96], [-0.10, 0.08, -0.08], [-1.52, 0.52, 0.84], [0.48, 0.56, 0.44], [0.28, 0.42, 0.10, 0.02, 1.12, 0.04]),
        kf(1.00, 'cubicOut', [0.60, 0.54, 0.92], [0.04, 0.0, -0.18], [-1.30, 0.51, 0.88], [0.28, 0.36, 0.36], [0.16, 0.24, 0.04, -0.02, 0.96, 0]),
      ],
      vfx: { thrust: { start: 0.28, end: 0.70, scale: 1.25, strength: 1.1 } },
    },
    {
      id: 't_sp_d2', weaponType: 'twin_daggers', dmgType: 'slash', baseDurationSec: 0.38, impactNormT: 0.40,
      hitstopMs: 40, lungeMeters: 0.22, expression: 'battle',
      keys: [
        // Cyclone double-flare wide slash
        kf(0.00, 'linear', [0.22, 0.53, 0.94], [0.24, 0.68, -0.70], [-0.22, 0.53, 0.86], [0.24, -0.68, 0.70], [0.18, -0.52, -0.10, -0.06, 0.90, 0]),
        kf(0.40, 'quintOut', [1.54, 0.56, 0.98], [-0.14, -0.82, -0.64], [-1.54, 0.56, 0.92], [-0.14, 0.82, 0.64], [0.12, 0.62, 0.12, 0.04, 1.08, 0.08]),
        kf(1.00, 'cubicOut', [1.44, 0.53, 0.94], [-0.24, -0.64, -0.52], [-1.44, 0.53, 0.90], [-0.24, 0.64, 0.52], [0.14, 0.28, 0.04, -0.02, 0.96, 0]),
      ],
      vfx: {
        slash: { start: 0.26, end: 0.74, fromSweep: -1.25, toSweep: 1.35, roll: 0.08, pitch: 0.0, scale: 1.28, strength: 1.1 },
        offhandSlash: { start: 0.26, end: 0.74, fromSweep: 1.25, toSweep: -1.35, strength: 1.05 },
      },
    },
    {
      id: 't_sp_d3', weaponType: 'twin_daggers', dmgType: 'pierce', baseDurationSec: 0.48, impactNormT: 0.40,
      hitstopMs: 60, lungeMeters: 0.38, expression: 'battle',
      keys: [
        // Crossed fang puncture + acrobatic spring-back hop!
        kf(0.00, 'linear', [1.48, 0.53, 0.92], [0.04, -0.24, -0.22], [-1.48, 0.53, 0.90], [0.04, 0.24, 0.22], [0.20, 0, 0, -0.08, 0.88, 0]),
        kf(0.40, 'snap', [0.34, 0.59, 0.98], [0.06, 0.24, -0.34], [-0.34, 0.59, 0.92], [0.06, -0.24, 0.34], [0.30, 0, 0, 0.03, 1.13, 0.04]),
        // Springy back-flip hop reset
        kf(0.74, 'backOut', [1.24, 0.52, 1.04], [-0.30, -0.44, -0.48], [-1.24, 0.52, 1.02], [-0.30, 0.44, 0.48], [-0.10, 0, 0, 0.04, 1.04, 0.16]),
        kf(1.00, 'cubicOut', T_READY_R, T_READY_RR, T_READY_L, T_READY_LR, [0.10, 0, 0, 0, 1.0, 0]),
      ],
      vfx: {
        thrust: { start: 0.30, end: 0.72, scale: 1.42, strength: 1.2 },
        slash: { start: 0.34, end: 0.72, fromSweep: 0.85, toSweep: -0.85, roll: 0.65, pitch: 0.0, scale: 1.08, strength: 0.9 },
      },
    },
  ],

  // t_tc: 幽影绞杀 (3 dice: slash, pierce, slash — inward garrote scissor -> hop-stab -> 200° outward rend!)
  t_tc: [
    {
      id: 't_tc_d1', weaponType: 'twin_daggers', dmgType: 'slash', baseDurationSec: 0.40, impactNormT: 0.38,
      hitstopMs: 46, lungeMeters: 0.34, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [1.56, 0.54, 1.04], [-0.42, -0.74, -0.58], [-1.56, 0.54, 0.96], [-0.42, 0.74, 0.58], [0.14, 0, 0, -0.06, 0.90, 0]),
        kf(0.38, 'snap', [-0.18, 0.55, 1.02], [0.46, 0.78, -0.86], [0.18, 0.55, 0.86], [0.46, -0.78, 0.86], [0.24, 0, 0, 0.02, 1.09, 0.04]),
        kf(1.00, 'cubicOut', [-0.20, 0.53, 0.98], [0.42, 0.74, -0.82], [0.20, 0.53, 0.86], [0.42, -0.74, 0.82], [0.16, 0, 0, -0.04, 0.94, 0]),
      ],
      vfx: {
        slash: { start: 0.26, end: 0.74, fromSweep: 1.32, toSweep: -1.05, roll: 0.42, pitch: 0.0, scale: 1.24, strength: 1.1 },
        offhandSlash: { start: 0.26, end: 0.74, fromSweep: -1.32, toSweep: 1.05, strength: 1.05 },
      },
    },
    {
      id: 't_tc_d2', weaponType: 'twin_daggers', dmgType: 'pierce', baseDurationSec: 0.42, impactNormT: 0.40,
      hitstopMs: 50, lungeMeters: 0.38, expression: 'battle',
      keys: [
        // Airborne diving twin-pierce
        kf(0.00, 'linear', [1.24, 0.52, 1.14], [-0.20, -0.22, -0.28], [-1.24, 0.52, 1.14], [-0.20, 0.22, 0.28], [-0.10, 0, 0, 0.06, 1.10, 0.24]),
        kf(0.40, 'snap', [0.44, 0.58, 0.86], [0.32, 0.10, -0.14], [-0.44, 0.58, 0.86], [0.32, -0.10, 0.14], [0.28, 0, 0, -0.08, 0.88, 0.0]),
        kf(1.00, 'cubicOut', [0.18, 0.54, 0.90], [0.30, 0.62, -0.70], [-0.18, 0.54, 0.84], [0.30, -0.62, 0.70], [0.20, 0, 0, -0.08, 0.88, 0]),
      ],
      vfx: { thrust: { start: 0.28, end: 0.72, scale: 1.38, strength: 1.15 } },
    },
    {
      id: 't_tc_d3', weaponType: 'twin_daggers', dmgType: 'slash', baseDurationSec: 0.48, impactNormT: 0.42,
      hitstopMs: 64, lungeMeters: 0.44, expression: 'battle',
      keys: [
        // Explosive outward space-rending double tear!
        kf(0.00, 'linear', [-0.16, 0.53, 0.96], [0.44, 0.74, -0.82], [0.16, 0.53, 0.86], [0.44, -0.74, 0.82], [0.24, 0, 0, -0.10, 0.85, 0]),
        kf(0.42, 'snap', [1.62, 0.57, 1.06], [-0.36, -0.96, -0.68], [-1.62, 0.57, 1.02], [-0.36, 0.96, 0.68], [-0.08, 0, 0, 0.06, 1.14, 0.08]),
        kf(0.76, 'backOut', [1.56, 0.55, 1.08], [-0.42, -1.02, -0.72], [-1.56, 0.55, 1.04], [-0.42, 1.02, 0.72], [-0.04, 0, 0, 0.02, 0.97, 0]),
        kf(1.00, 'cubicOut', T_READY_R, T_READY_RR, T_READY_L, T_READY_LR, [0.10, 0, 0, 0, 1.0, 0]),
      ],
      vfx: {
        slash: { start: 0.30, end: 0.80, fromSweep: -1.35, toSweep: 1.48, roll: -0.14, pitch: 0.04, scale: 1.46, strength: 1.25 },
        offhandSlash: { start: 0.30, end: 0.80, fromSweep: 1.35, toSweep: -1.48, strength: 1.2 },
      },
    },
  ],

  // t_fn: 千刃绝影 (4 dice: slash, pierce, slash [360° aerial cyclone!], pierce [dive cross-execution!])
  t_fn: [
    {
      id: 't_fn_d1', weaponType: 'twin_daggers', dmgType: 'slash', baseDurationSec: 0.38, impactNormT: 0.36,
      hitstopMs: 42, lungeMeters: 0.42, strafeMeters: -0.28, expression: 'prepared',
      keys: [
        kf(0.00, 'linear', [1.52, 0.54, 1.06], [-0.40, -0.72, -0.56], [-1.36, 0.52, 0.92], [-0.28, 0.56, 0.48], [0.20, -0.44, 0.14, -0.08, 0.88, 0.06]),
        kf(0.36, 'snap', [-0.18, 0.56, 0.90], [0.44, 0.78, -0.84], [-1.54, 0.53, 0.96], [0.36, 0.62, 0.52], [0.24, 0.52, -0.10, 0.02, 1.10, 0.0]),
        kf(1.00, 'cubicOut', [0.12, 0.53, 0.90], [0.34, 0.58, -0.68], [-1.42, 0.52, 0.94], [0.12, 0.32, 0.32], [0.16, 0.34, -0.04, -0.04, 0.95, 0]),
      ],
      vfx: {
        slash: { start: 0.24, end: 0.74, fromSweep: 1.28, toSweep: -1.12, roll: 0.62, pitch: 0.0, scale: 1.34, strength: 1.15 },
        preparedAura: 0.75,
      },
    },
    {
      id: 't_fn_d2', weaponType: 'twin_daggers', dmgType: 'pierce', baseDurationSec: 0.38, impactNormT: 0.36,
      hitstopMs: 46, lungeMeters: 0.42, strafeMeters: 0.30, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [1.46, 0.52, 0.88], [0.06, -0.14, -0.14], [-1.46, 0.52, 0.88], [0.06, 0.14, 0.14], [0.22, 0.38, -0.14, -0.08, 0.89, 0]),
        kf(0.36, 'snap', [0.42, 0.59, 0.98], [0.02, 0.10, -0.10], [-0.46, 0.58, 0.90], [0.04, -0.08, 0.10], [0.28, -0.34, 0.10, 0.04, 1.13, 0.06]),
        kf(1.00, 'cubicOut', [0.88, 0.53, 0.98], [-0.10, -0.24, -0.34], [-0.88, 0.53, 0.96], [-0.10, 0.24, 0.34], [0.12, 0, 0, -0.04, 0.94, 0]),
      ],
      vfx: { thrust: { start: 0.26, end: 0.72, scale: 1.40, strength: 1.2 } },
    },
    {
      id: 't_fn_d3', weaponType: 'twin_daggers', dmgType: 'slash', baseDurationSec: 0.44, impactNormT: 0.40,
      hitstopMs: 54, lungeMeters: 0.36, expression: 'battle',
      keys: [
        // Soaring 0.38m aerial 360° phantom whirl!
        kf(0.00, 'linear', [1.56, 0.55, 1.02], [-0.22, -0.82, -0.68], [-1.56, 0.55, 0.96], [-0.22, 0.82, 0.68], [0.10, -0.85, -0.12, 0.04, 1.12, 0.24]),
        kf(0.40, 'quintOut', [1.58, 0.57, 1.06], [-0.16, -0.92, -0.74], [-1.58, 0.57, 1.00], [-0.16, 0.92, 0.74], [0.14, 1.15, 0.14, 0.08, 1.15, 0.38]),
        kf(1.00, 'cubicOut', [1.48, 0.54, 1.04], [-0.26, -0.68, -0.58], [-1.48, 0.54, 1.00], [-0.26, 0.68, 0.58], [0.08, 0.10, 0, 0.04, 1.08, 0.22]),
      ],
      vfx: {
        slash: { start: 0.18, end: 0.82, fromSweep: -1.55, toSweep: 1.55, roll: 0.10, pitch: 0.05, scale: 1.52, strength: 1.3 },
        offhandSlash: { start: 0.18, end: 0.82, fromSweep: 1.55, toSweep: -1.55, strength: 1.25 },
      },
    },
    {
      id: 't_fn_d4', weaponType: 'twin_daggers', dmgType: 'pierce', baseDurationSec: 0.54, impactNormT: 0.42,
      hitstopMs: 82, lungeMeters: 0.60, expression: 'battle',
      keys: [
        // Diving landing X-execution impale + dramatic low pose hold!
        kf(0.00, 'linear', [1.46, 0.54, 1.14], [-0.24, -0.34, -0.36], [-1.46, 0.54, 1.14], [-0.24, 0.34, 0.36], [-0.14, 0, 0, 0.06, 1.14, 0.30]),
        kf(0.42, 'snap', [0.24, 0.60, 0.90], [0.24, 0.26, -0.44], [-0.24, 0.60, 0.82], [0.24, -0.26, 0.44], [0.34, 0, 0, -0.14, 0.83, 0.0]),
        kf(0.76, 'backOut', [1.42, 0.54, 0.94], [-0.30, -0.70, -0.62], [-1.42, 0.54, 0.90], [-0.30, 0.70, 0.62], [0.06, 0, 0, -0.04, 0.95, 0]),
        kf(1.00, 'cubicOut', T_READY_R, T_READY_RR, T_READY_L, T_READY_LR, [0.10, 0, 0, 0, 1.0, 0]),
      ],
      vfx: {
        thrust: { start: 0.30, end: 0.78, scale: 1.62, strength: 1.35 },
        slash: { start: 0.34, end: 0.78, fromSweep: 1.35, toSweep: -1.35, roll: 0.55, pitch: 0.0, scale: 1.48, strength: 1.2 },
        slam: { start: 0.42, end: 0.88, radius: 1.65, strength: 1.1 },
      },
    },
  ],
};

// ===========================================================================
// 2. PAIRED CLASH CHOREOGRAPHY CLIPS (WIN / LOSE / TIE × ODD / EVEN × 5 WEAPONS)
// ===========================================================================

function buildMeleeClashSet(weaponType, readyR, readyRR, readyL, readyLR, isPolearm = false) {
  const winOdd = {
    id: `clash_win_odd_${weaponType}`, weaponType, baseDurationSec: 0.46, impactNormT: 0.45,
    hitstopMs: 54, lungeMeters: 0.36, expression: 'battle',
    keys: [
      // CLASH_ROLL + CLASH_PROJECT anticipation coil (0..0.44)
      kf(0.00, 'linear', [1.32, 0.53, 1.14], isPolearm ? [-0.52, 0.32, -0.34] : [-0.82, 0.45, -0.54], [-0.72, 0.49, 0.96], [0, 0, 0], [-0.06, -0.44, -0.06, -0.06, 0.89, 0]),
      kf(0.32, 'quadOut', [1.40, 0.54, 1.18], isPolearm ? [-0.62, 0.36, -0.36] : [-0.94, 0.52, -0.58], [-0.64, 0.50, 0.98], [0, 0, 0], [-0.10, -0.50, -0.08, -0.09, 0.86, 0]),
      // CLASH_IMPACT dominant high-press collision!
      kf(0.45, 'snap', isPolearm ? [0.56, 0.57, 0.96] : [0.34, 0.57, 0.98], isPolearm ? [0.78, -0.44, -0.52] : [0.85, -0.62, -0.78], [-1.08, 0.50, 0.88], [0, 0, 0], [0.22, 0.42, 0.10, 0.02, 1.09, 0]),
      // CLASH_SHATTER winner presses forward dominating the blade!
      kf(0.76, 'backOut', isPolearm ? [0.38, 0.56, 0.90] : [0.10, 0.55, 0.88], isPolearm ? [0.96, -0.62, -0.64] : [1.18, -0.92, -0.92], [-1.18, 0.49, 0.86], [0, 0, 0], [0.20, 0.50, 0.08, -0.02, 1.02, 0]),
      kf(1.00, 'cubicOut', readyR, readyRR, readyL, readyLR, [0.06, -0.14, 0, 0, 1.0, 0]),
    ],
    vfx: {
      slash: { start: 0.38, end: 0.78, fromSweep: 1.2, toSweep: -0.65, roll: 0.48, pitch: 0.0, scale: 1.18, strength: 1.05 },
      parry: { start: 0.42, end: 0.72, x: 0.06, y: 1.04, z: 0.58, strength: 1.15 },
    },
  };

  const winEven = {
    id: `clash_win_even_${weaponType}`, weaponType, baseDurationSec: 0.46, impactNormT: 0.45,
    hitstopMs: 54, lungeMeters: 0.36, expression: 'battle',
    keys: [
      // Low upward press-lift clash!
      kf(0.00, 'linear', isPolearm ? [0.42, 0.54, 0.86] : [-0.18, 0.51, 0.80], isPolearm ? [0.84, -0.64, -0.60] : [1.34, -1.06, 0.32], [-1.04, 0.49, 0.86], [0, 0, 0], [0.16, 0.42, 0.08, -0.08, 0.88, 0]),
      kf(0.32, 'quadOut', isPolearm ? [0.36, 0.54, 0.84] : [-0.24, 0.51, 0.78], isPolearm ? [0.88, -0.68, -0.64] : [1.40, -1.14, 0.36], [-1.08, 0.49, 0.84], [0, 0, 0], [0.18, 0.48, 0.10, -0.10, 0.86, 0]),
      kf(0.45, 'snap', [1.18, 0.57, 1.10], isPolearm ? [-0.36, 0.44, -0.40] : [-0.42, 0.92, -0.58], [-1.22, 0.50, 0.92], [0, 0, 0], [0.06, -0.44, -0.10, 0.05, 1.10, 0.04]),
      kf(0.76, 'backOut', [1.30, 0.55, 1.14], isPolearm ? [-0.46, 0.52, -0.44] : [-0.52, 1.06, -0.64], [-1.14, 0.49, 0.92], [0, 0, 0], [0.04, -0.48, -0.06, 0.02, 1.02, 0]),
      kf(1.00, 'cubicOut', readyR, readyRR, readyL, readyLR, [0.06, -0.14, 0, 0, 1.0, 0]),
    ],
    vfx: {
      slash: { start: 0.38, end: 0.78, fromSweep: -0.95, toSweep: 1.18, roll: -0.52, pitch: 0.08, scale: 1.16, strength: 1.05 },
      parry: { start: 0.42, end: 0.72, x: 0.06, y: 1.08, z: 0.58, strength: 1.15 },
    },
  };

  const lose = {
    id: `clash_lose_${weaponType}`, weaponType, baseDurationSec: 0.48, impactNormT: 0.45,
    hitstopMs: 54, lungeMeters: -0.30, expression: 'battle',
    keys: [
      kf(0.00, 'linear', [1.24, 0.53, 1.08], isPolearm ? [-0.42, 0.28, -0.30] : [-0.72, 0.38, -0.46], [-0.76, 0.49, 0.94], [0, 0, 0], [-0.04, -0.36, -0.05, -0.05, 0.91, 0]),
      kf(0.32, 'quadOut', [1.30, 0.54, 1.10], isPolearm ? [-0.48, 0.32, -0.32] : [-0.80, 0.44, -0.50], [-0.70, 0.49, 0.96], [0, 0, 0], [-0.06, -0.42, -0.06, -0.07, 0.89, 0]),
      // Impact: defensive cross-guard catches the blow
      kf(0.45, 'snap', isPolearm ? [0.64, 0.56, 0.96] : [0.58, 0.55, 1.02], isPolearm ? [0.28, -0.68, 0.38] : [-0.10, -1.04, 0.62], [-0.54, 0.51, 1.00], [0, 0, 0], [-0.10, -0.28, 0.06, -0.04, 0.92, 0]),
      // CLASH_SHATTER: blade knocked wide open, staggered back!
      kf(0.74, 'cubicOut', [1.44, 0.55, 0.96], isPolearm ? [-0.28, 0.56, -0.42] : [-0.48, 0.64, -0.54], [-1.22, 0.51, 0.94], [0, 0, 0], [-0.26, -0.46, 0.16, -0.08, 0.90, 0]),
      kf(1.00, 'cubicOut', readyR, readyRR, readyL, readyLR, [0.04, -0.14, 0, 0, 1.0, 0]),
    ],
    vfx: { parry: { start: 0.42, end: 0.76, x: 0.05, y: 1.05, z: 0.56, strength: 1.2 } },
  };

  const tie = {
    id: `clash_tie_${weaponType}`, weaponType, baseDurationSec: 0.48, impactNormT: 0.45,
    hitstopMs: 60, lungeMeters: -0.22, expression: 'battle',
    keys: [
      kf(0.00, 'linear', [1.28, 0.53, 1.10], isPolearm ? [-0.46, 0.30, -0.32] : [-0.76, 0.42, -0.48], [-0.74, 0.49, 0.94], [0, 0, 0], [-0.04, -0.40, -0.05, -0.06, 0.90, 0]),
      kf(0.32, 'quadOut', [1.34, 0.54, 1.14], isPolearm ? [-0.54, 0.34, -0.34] : [-0.86, 0.48, -0.52], [-0.68, 0.50, 0.96], [0, 0, 0], [-0.08, -0.46, -0.06, -0.08, 0.88, 0]),
      // Locked dead-even steel-on-steel dead center!
      kf(0.45, 'snap', isPolearm ? [0.62, 0.57, 0.98] : [0.54, 0.56, 1.02], isPolearm ? [0.36, -0.62, 0.34] : [-0.06, -0.96, 0.52], [-0.56, 0.52, 1.00], [0, 0, 0], [0.12, -0.18, 0.02, -0.05, 0.93, 0]),
      // Symmetrical elastic rebound back to coiled stance
      kf(0.76, 'backOut', [1.14, 0.54, 1.04], isPolearm ? [-0.22, 0.16, -0.26] : [-0.36, -0.18, -0.28], [-0.94, 0.50, 0.94], [0, 0, 0], [-0.14, -0.26, 0.08, -0.02, 0.98, 0]),
      kf(1.00, 'cubicOut', readyR, readyRR, readyL, readyLR, [0.06, -0.14, 0, 0, 1.0, 0]),
    ],
    vfx: { parry: { start: 0.42, end: 0.80, x: 0.04, y: 1.06, z: 0.58, strength: 1.35 } },
  };

  return { winOdd, winEven, lose, tie };
}

function buildFirearmClashSet(weaponType, readyR, readyRR, readyL, readyLR, isSniper = false) {
  const kickPitch = isSniper ? -0.30 : -0.16;
  const win = {
    id: `clash_win_${weaponType}`, weaponType, baseDurationSec: 0.46, impactNormT: 0.44,
    hitstopMs: 48, lungeMeters: isSniper ? -0.14 : -0.08, expression: 'battle',
    keys: [
      kf(0.00, 'linear', readyR, readyRR, readyL, readyLR, [0.06, -0.20, 0, -0.04, 0.95, 0]),
      kf(0.36, 'quadOut', [0.78, 0.50, 1.05], [-0.01, 0.0, 0], [-0.24, 0.56, 1.06], [0, 0, 0], [0.08, -0.24, 0, -0.06, 0.93, 0]),
      kf(0.46, 'snap', [0.94, 0.48, 1.11], [kickPitch, 0.0, 0], [-0.30, 0.52, 1.13], [0, 0, 0], [-0.14, -0.18, 0.04, 0.02, 1.04, 0]),
      kf(0.78, 'backOut', [0.84, 0.50, 1.04], [-0.04, -0.02, 0], [-0.26, 0.55, 1.05], [0, 0, 0], [0.04, -0.20, 0, -0.02, 0.98, 0]),
      kf(1.00, 'cubicOut', readyR, readyRR, readyL, readyLR, [0.06, -0.14, 0, 0, 1.0, 0]),
    ],
    vfx: {
      scopeGlint: isSniper ? { start: 0.08, end: 0.42, strength: 1.0 } : null,
      firearm: { fireT: 0.44, muzzleDur: 0.22, tracerDur: 0.38, thickness: isSniper ? 1.4 : 1.1, strength: 1.1 },
      parry: { start: 0.44, end: 0.72, x: 0.04, y: 1.04, z: 0.60, strength: 0.9 },
    },
  };

  const lose = {
    id: `clash_lose_${weaponType}`, weaponType, baseDurationSec: 0.48, impactNormT: 0.44,
    hitstopMs: 50, lungeMeters: -0.26, expression: 'battle',
    keys: [
      kf(0.00, 'linear', readyR, readyRR, readyL, readyLR, [0.06, -0.18, 0, -0.03, 0.96, 0]),
      kf(0.36, 'quadOut', [0.82, 0.50, 1.03], [0.0, -0.04, 0], [-0.26, 0.55, 1.04], [0, 0, 0], [0.06, -0.20, 0, -0.04, 0.95, 0]),
      // Cross-body rifle deflect & knocked backward!
      kf(0.46, 'snap', [0.88, 0.53, 0.96], [0.16, -0.84, 0.36], [-0.56, 0.52, 1.06], [0, 0, 0], [-0.14, -0.28, 0.08, -0.05, 0.92, 0]),
      kf(0.76, 'cubicOut', [1.14, 0.54, 0.90], [-0.24, -0.58, -0.24], [-0.88, 0.52, 0.98], [0, 0, 0], [-0.26, -0.34, 0.14, -0.06, 0.91, 0]),
      kf(1.00, 'cubicOut', readyR, readyRR, readyL, readyLR, [0.06, -0.14, 0, 0, 1.0, 0]),
    ],
    vfx: { parry: { start: 0.44, end: 0.76, x: 0.06, y: 1.02, z: 0.56, strength: 1.15 } },
  };

  const tie = {
    id: `clash_tie_${weaponType}`, weaponType, baseDurationSec: 0.48, impactNormT: 0.44,
    hitstopMs: 54, lungeMeters: -0.18, expression: 'battle',
    keys: [
      kf(0.00, 'linear', readyR, readyRR, readyL, readyLR, [0.06, -0.18, 0, -0.04, 0.95, 0]),
      kf(0.36, 'quadOut', [0.80, 0.50, 1.04], [-0.01, 0.0, 0], [-0.24, 0.56, 1.06], [0, 0, 0], [0.08, -0.22, 0, -0.05, 0.94, 0]),
      kf(0.46, 'snap', [0.94, 0.49, 1.10], [kickPitch * 0.9, -0.14, 0.08], [-0.32, 0.52, 1.12], [0, 0, 0], [-0.16, -0.22, 0.05, 0.01, 1.03, 0]),
      kf(0.78, 'backOut', [0.86, 0.50, 1.02], [0.04, -0.10, 0], [-0.28, 0.54, 1.04], [0, 0, 0], [-0.04, -0.18, 0.02, -0.02, 0.97, 0]),
      kf(1.00, 'cubicOut', readyR, readyRR, readyL, readyLR, [0.06, -0.14, 0, 0, 1.0, 0]),
    ],
    vfx: {
      firearm: { fireT: 0.44, muzzleDur: 0.20, tracerDur: 0.34, thickness: 1.15, strength: 1.0 },
      parry: { start: 0.44, end: 0.78, x: 0.04, y: 1.04, z: 0.58, strength: 1.25 },
    },
  };

  return { winOdd: win, winEven: win, lose, tie };
}

function buildDualClashSet() {
  const winOdd = {
    id: 'clash_win_odd_twin_daggers', weaponType: 'twin_daggers', baseDurationSec: 0.44, impactNormT: 0.44,
    hitstopMs: 48, lungeMeters: 0.36, expression: 'battle',
    keys: [
      kf(0.00, 'linear', [1.46, 0.53, 0.98], [-0.40, -0.72, -0.52], [-1.46, 0.53, 0.94], [-0.40, 0.72, 0.52], [0.16, 0, 0, -0.07, 0.89, 0]),
      kf(0.32, 'quadOut', [1.54, 0.54, 1.00], [-0.46, -0.78, -0.56], [-1.54, 0.54, 0.96], [-0.46, 0.78, 0.56], [0.18, 0, 0, -0.09, 0.87, 0]),
      kf(0.44, 'snap', [-0.10, 0.55, 1.02], [0.36, 0.70, -0.82], [0.10, 0.55, 0.88], [0.36, -0.70, 0.82], [0.24, 0.06, 0, 0.03, 1.09, 0.04]),
      kf(0.76, 'backOut', [-0.18, 0.53, 1.00], [0.42, 0.78, -0.86], [0.18, 0.53, 0.86], [0.42, -0.78, 0.86], [0.16, 0.04, 0, 0, 0.97, 0]),
      kf(1.00, 'cubicOut', T_READY_R, T_READY_RR, T_READY_L, T_READY_LR, [0.10, 0, 0, 0, 1.0, 0]),
    ],
    vfx: {
      slash: { start: 0.36, end: 0.76, fromSweep: 1.15, toSweep: -0.9, roll: 0.45, pitch: 0.0, scale: 1.15, strength: 1.05 },
      offhandSlash: { start: 0.36, end: 0.76, fromSweep: -1.15, toSweep: 0.9, strength: 1.0 },
      parry: { start: 0.42, end: 0.72, x: 0, y: 1.02, z: 0.58, strength: 1.15 },
    },
  };
  const winEven = {
    id: 'clash_win_even_twin_daggers', weaponType: 'twin_daggers', baseDurationSec: 0.44, impactNormT: 0.44,
    hitstopMs: 48, lungeMeters: 0.36, expression: 'battle',
    keys: [
      kf(0.00, 'linear', [0.18, 0.53, 0.92], [0.32, 0.66, -0.74], [-0.18, 0.53, 0.84], [0.32, -0.66, 0.74], [0.20, 0, 0, -0.08, 0.88, 0]),
      kf(0.32, 'quadOut', [0.14, 0.53, 0.90], [0.38, 0.72, -0.78], [-0.14, 0.53, 0.82], [0.38, -0.72, 0.78], [0.22, 0, 0, -0.10, 0.86, 0]),
      kf(0.44, 'snap', [1.52, 0.56, 1.04], [-0.30, -0.84, -0.64], [-1.52, 0.56, 0.98], [-0.30, 0.84, 0.64], [-0.04, 0, 0, 0.05, 1.10, 0.06]),
      kf(0.76, 'backOut', [1.46, 0.54, 1.06], [-0.36, -0.88, -0.68], [-1.46, 0.54, 1.00], [-0.36, 0.88, 0.68], [0.02, 0, 0, 0.02, 0.98, 0]),
      kf(1.00, 'cubicOut', T_READY_R, T_READY_RR, T_READY_L, T_READY_LR, [0.10, 0, 0, 0, 1.0, 0]),
    ],
    vfx: {
      slash: { start: 0.36, end: 0.76, fromSweep: -1.1, toSweep: 1.25, roll: -0.35, pitch: 0.05, scale: 1.18, strength: 1.05 },
      offhandSlash: { start: 0.36, end: 0.76, fromSweep: 1.1, toSweep: -1.25, strength: 1.0 },
      parry: { start: 0.42, end: 0.72, x: 0, y: 1.04, z: 0.58, strength: 1.15 },
    },
  };
  const lose = {
    id: 'clash_lose_twin_daggers', weaponType: 'twin_daggers', baseDurationSec: 0.46, impactNormT: 0.44,
    hitstopMs: 48, lungeMeters: -0.30, expression: 'battle',
    keys: [
      kf(0.00, 'linear', [1.34, 0.52, 0.96], [-0.32, -0.58, -0.46], [-1.34, 0.52, 0.94], [-0.32, 0.58, 0.46], [0.14, 0, 0, -0.05, 0.92, 0]),
      kf(0.32, 'quadOut', [1.40, 0.53, 0.98], [-0.36, -0.64, -0.50], [-1.40, 0.53, 0.96], [-0.36, 0.64, 0.50], [0.16, 0, 0, -0.06, 0.90, 0]),
      // Crossed X-guard block -> flung open!
      kf(0.44, 'snap', [0.54, 0.55, 1.02], [-0.22, -0.82, -0.78], [-0.54, 0.55, 1.00], [-0.22, 0.82, 0.78], [-0.10, 0, 0, -0.05, 0.91, 0]),
      kf(0.76, 'cubicOut', [1.56, 0.55, 0.92], [-0.48, -0.52, -0.42], [-1.56, 0.55, 0.90], [-0.48, 0.52, 0.42], [-0.26, -0.18, 0.14, -0.07, 0.90, 0]),
      kf(1.00, 'cubicOut', T_READY_R, T_READY_RR, T_READY_L, T_READY_LR, [0.10, 0, 0, 0, 1.0, 0]),
    ],
    vfx: { parry: { start: 0.42, end: 0.76, x: 0, y: 1.04, z: 0.58, strength: 1.2 } },
  };
  const tie = {
    id: 'clash_tie_twin_daggers', weaponType: 'twin_daggers', baseDurationSec: 0.46, impactNormT: 0.44,
    hitstopMs: 54, lungeMeters: -0.22, expression: 'battle',
    keys: [
      kf(0.00, 'linear', [1.40, 0.53, 0.98], [-0.36, -0.64, -0.48], [-1.40, 0.53, 0.96], [-0.36, 0.64, 0.48], [0.14, 0, 0, -0.06, 0.90, 0]),
      kf(0.32, 'quadOut', [1.46, 0.53, 1.00], [-0.40, -0.70, -0.52], [-1.46, 0.53, 0.98], [-0.40, 0.70, 0.52], [0.16, 0, 0, -0.07, 0.89, 0]),
      kf(0.44, 'snap', [0.50, 0.56, 1.02], [-0.20, -0.84, -0.78], [-0.50, 0.56, 1.00], [-0.20, 0.84, 0.78], [0.08, 0, 0, -0.04, 0.93, 0]),
      kf(0.76, 'backOut', [1.26, 0.53, 0.98], [-0.26, -0.46, -0.44], [-1.26, 0.53, 0.96], [-0.26, 0.46, 0.44], [-0.12, 0, 0, 0.02, 1.02, 0.08]),
      kf(1.00, 'cubicOut', T_READY_R, T_READY_RR, T_READY_L, T_READY_LR, [0.10, 0, 0, 0, 1.0, 0]),
    ],
    vfx: { parry: { start: 0.42, end: 0.80, x: 0, y: 1.05, z: 0.58, strength: 1.3 } },
  };
  return { winOdd, winEven, lose, tie };
}

export const CLASH_CLIPS = {
  katana: buildMeleeClashSet('katana', K_READY_R, K_READY_RR, K_READY_L, K_READY_LR, false),
  halberd: buildMeleeClashSet('halberd', H_READY_R, H_READY_RR, H_READY_L, H_READY_LR, true),
  sniper_rifle: buildFirearmClashSet('sniper_rifle', S_READY_R, S_READY_RR, S_READY_L, S_READY_LR, true),
  assault_rifle: buildFirearmClashSet('assault_rifle', C_READY_R, C_READY_RR, C_READY_L, C_READY_LR, false),
  twin_daggers: buildDualClashSet(),
};

// ===========================================================================
// 3. UNIVERSAL TACTICAL EVENT CLIPS (Per Weapon Ready Anchors)
// ===========================================================================
function getReadyTuple(weaponType) {
  switch (weaponType) {
    case 'sniper_rifle': return [S_READY_R, S_READY_RR, S_READY_L, S_READY_LR];
    case 'halberd': return [H_READY_R, H_READY_RR, H_READY_L, H_READY_LR];
    case 'assault_rifle': return [C_READY_R, C_READY_RR, C_READY_L, C_READY_LR];
    case 'twin_daggers': return [T_READY_R, T_READY_RR, T_READY_L, T_READY_LR];
    case 'katana':
    default: return [K_READY_R, K_READY_RR, K_READY_L, K_READY_LR];
  }
}

export function buildTacticalClipsForWeapon(weaponType) {
  const [rR, rRR, lR, lLR] = getReadyTuple(weaponType);
  const isFirearm = weaponType === 'sniper_rifle' || weaponType === 'assault_rifle';
  const isPolearm = weaponType === 'halberd';
  const isDual = weaponType === 'twin_daggers';

  return {
    prepared_burst: {
      id: `prepared_burst_${weaponType}`, weaponType, baseDurationSec: 0.36, impactNormT: 0.45,
      hitstopMs: 0, lungeMeters: 0.06, expression: 'prepared',
      keys: [
        kf(0.00, 'linear', rR, rRR, lR, lLR, [0.12, -0.12, 0, -0.07, 0.90, 0]),
        kf(0.45, 'backOut', [rR[0] - 0.10, Math.min(0.56, rR[1] + 0.03), rR[2] + 0.08], [rRR[0] - 0.18, rRR[1], rRR[2]], [lR[0] + 0.08, lR[1], lR[2] + 0.06], lLR, [0.06, -0.22, 0, 0.03, 1.06, 0]),
        kf(1.00, 'cubicOut', rR, rRR, lR, lLR, [0.08, -0.18, 0, 0, 1.0, 0]),
      ],
      vfx: { preparedAura: 1.0 },
    },

    guard_plant: {
      id: `guard_plant_${weaponType}`, weaponType, baseDurationSec: 0.34, impactNormT: 0.48,
      hitstopMs: 0, lungeMeters: 0.04, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [rR[0], rR[1], rR[2] + 0.08], rRR, lR, lLR, [-0.04, -0.10, 0, 0.04, 1.04, 0.06]),
        kf(0.48, 'snap',
          isFirearm ? [0.76, 0.50, 0.94] : isDual ? [0.56, 0.54, 0.98] : [0.68, 0.54, 0.95],
          isFirearm ? [-0.02, -0.02, 0.04] : isDual ? [-0.25, -0.72, -0.68] : [0.12, -0.82, isPolearm ? 0.34 : 0.46],
          isFirearm ? [-0.24, 0.55, 0.96] : isDual ? [-0.56, 0.54, 0.98] : [-0.58, 0.51, 0.96],
          isDual ? [-0.25, 0.72, 0.68] : lLR,
          [0.08, -0.14, 0, -0.09, 0.87, 0]),
        kf(1.00, 'backOut',
          isFirearm ? [0.78, 0.50, 0.95] : isDual ? [0.58, 0.54, 0.98] : [0.70, 0.54, 0.96],
          isFirearm ? [-0.02, -0.02, 0.04] : isDual ? [-0.25, -0.70, -0.68] : [0.10, -0.80, isPolearm ? 0.34 : 0.44],
          isFirearm ? [-0.24, 0.55, 0.97] : isDual ? [-0.58, 0.54, 0.98] : [-0.60, 0.51, 0.96],
          isDual ? [-0.25, 0.70, 0.68] : lLR,
          [0.06, -0.12, 0, -0.06, 0.93, 0]),
      ],
      vfx: { guardShield: 1.0, slam: { start: 0.46, end: 0.85, radius: 1.05, strength: 0.7 } },
    },

    intercept: {
      id: `intercept_${weaponType}`, weaponType, baseDurationSec: 0.36, impactNormT: 0.35,
      hitstopMs: 42, lungeMeters: 0.28, expression: 'battle',
      keys: [
        kf(0.00, 'linear', [0.74, 0.53, 0.96], isFirearm ? [0.06, -0.42, 0.22] : [0.10, -0.78, 0.42], [-0.56, 0.52, 0.98], isDual ? [-0.22, 0.76, 0.70] : [0, 0, 0], [0.08, -0.20, 0, -0.06, 0.91, 0]),
        kf(0.35, 'snap', [0.58, 0.57, 1.02], isFirearm ? [0.14, -0.82, 0.36] : [0.06, -0.96, 0.50], [-0.48, 0.55, 1.02], isDual ? [-0.24, 0.84, 0.78] : [0, 0, 0], [0.14, -0.26, 0.06, -0.03, 1.05, 0]),
        kf(1.00, 'backOut', [0.72, 0.54, 0.96], isFirearm ? [-0.02, -0.04, 0.04] : [0.10, -0.80, 0.42], [-0.58, 0.52, 0.96], isDual ? [-0.25, 0.70, 0.68] : [0, 0, 0], [0.06, -0.14, 0, -0.05, 0.94, 0]),
      ],
      vfx: {
        guardShield: 1.25,
        parry: { start: 0.32, end: 0.78, x: 0.04, y: 1.02, z: 0.60, strength: 1.25 },
      },
    },

    stagger_break: {
      id: `stagger_break_${weaponType}`, weaponType, baseDurationSec: 0.52, impactNormT: 0.22,
      hitstopMs: 85, lungeMeters: -0.36, expression: 'shocked',
      keys: [
        // Violent knock-back shock
        kf(0.00, 'linear', rR, rRR, lR, lLR, [-0.14, 0, 0.06, 0, 0.96, 0]),
        kf(0.24, 'snap', [1.46, 0.55, 0.94], isFirearm ? [-0.36, -0.44, -0.28] : [-0.46, 0.52, -0.44], [-1.42, 0.53, 0.94], isDual ? [-0.46, 0.52, 0.44] : [0, 0, 0], [-0.36, -0.24, 0.20, -0.02, 1.06, 0]),
        // Collapse forward into deep dazed slump
        kf(0.66, 'cubicOut', [1.34, 0.50, 0.68], isFirearm ? [0.46, -0.34, -0.18] : [0.58, -0.24, -0.30], [-1.30, 0.49, 0.68], isDual ? [0.58, 0.24, 0.30] : [0, 0, 0], [0.24, 0.12, -0.14, -0.15, 0.85, 0]),
        kf(1.00, 'quadOut', [1.28, 0.49, 0.72], isFirearm ? [0.40, -0.32, -0.14] : [0.48, -0.22, -0.24], [-1.26, 0.48, 0.72], isDual ? [0.48, 0.22, 0.24] : [0, 0, 0], [0.16, 0.06, -0.10, -0.11, 0.90, 0]),
      ],
      vfx: { staggerBurst: { start: 0.08, end: 0.85 } },
    },

    recover: {
      id: `recover_${weaponType}`, weaponType, baseDurationSec: 0.44, impactNormT: 0.44,
      hitstopMs: 0, lungeMeters: 0.06, expression: 'prepared',
      keys: [
        // Compress from slump -> explosive snap upright shaking off stagger!
        kf(0.00, 'linear', [1.28, 0.49, 0.72], isFirearm ? [0.40, -0.32, -0.14] : [0.48, -0.22, -0.24], [-1.26, 0.48, 0.72], isDual ? [0.48, 0.22, 0.24] : [0, 0, 0], [0.22, 0, -0.06, -0.13, 0.84, 0]),
        kf(0.44, 'snap', [1.36, 0.55, 1.06], isFirearm ? [-0.14, -0.18, -0.12] : [-0.36, 0.36, -0.38], [-1.32, 0.53, 1.02], isDual ? [-0.36, 0.36, 0.38] : [0, 0, 0], [-0.08, 0, 0, 0.06, 1.11, 0.08]),
        kf(1.00, 'backOut', rR, rRR, lR, lLR, [0.06, -0.12, 0, 0, 1.0, 0]),
      ],
      vfx: { recoverWave: { start: 0.38, end: 0.95 }, preparedAura: 0.65 },
    },

    retreat_planned: {
      id: `retreat_planned_${weaponType}`, weaponType, baseDurationSec: 0.70, impactNormT: 0.25,
      hitstopMs: 0, lungeMeters: -0.40, expression: 'prepared',
      keys: [
        // Nimble tactical back-hop maintaining battle awareness while hologram-phasing out!
        kf(0.00, 'linear', rR, rRR, lR, lLR, [0.12, -0.10, 0, -0.06, 0.90, 0.0]),
        kf(0.32, 'quadOut', [1.08, 0.52, 1.00], isFirearm ? [0.18, -0.28, -0.08] : [-0.18, -0.32, -0.26], [-0.98, 0.50, 0.98], isDual ? [-0.18, 0.32, 0.26] : [0, 0, 0], [-0.10, -0.16, 0, 0.04, 1.06, 0.20]),
        kf(0.68, 'cubicOut', [1.04, 0.51, 0.92], isFirearm ? [0.24, -0.36, -0.10] : [0.26, -0.32, -0.20], [-0.94, 0.49, 0.90], isDual ? [0.26, 0.32, 0.20] : [0, 0, 0], [-0.08, -0.14, 0, -0.03, 0.94, 0.0]),
        kf(1.00, 'cubicOut', [1.04, 0.51, 0.90], isFirearm ? [0.28, -0.38, -0.10] : [0.34, -0.34, -0.20], [-0.94, 0.49, 0.88], isDual ? [0.34, 0.34, 0.20] : [0, 0, 0], [-0.10, -0.12, 0, 0, 1.0, 0]),
      ],
      vfx: { retreatMode: 1 },
    },

    retreat_ko: {
      id: `retreat_ko_${weaponType}`, weaponType, baseDurationSec: 0.74, impactNormT: 0.20,
      hitstopMs: 55, lungeMeters: -0.34, expression: 'shocked',
      keys: [
        // Defeat hit-back -> kneel collapse & glitch phase-out
        kf(0.00, 'linear', rR, rRR, lR, lLR, [-0.18, 0, 0.08, 0, 0.98, 0]),
        kf(0.26, 'snap', [1.46, 0.54, 0.92], isFirearm ? [-0.34, -0.44, -0.26] : [-0.42, 0.48, -0.40], [-1.42, 0.52, 0.92], isDual ? [-0.42, 0.48, 0.40] : [0, 0, 0], [-0.34, -0.36, 0.22, -0.02, 1.04, 0]),
        kf(0.68, 'cubicOut', [1.34, 0.49, 0.62], isFirearm ? [0.54, -0.38, -0.16] : [0.62, -0.26, -0.28], [-1.30, 0.48, 0.62], isDual ? [0.62, 0.26, 0.28] : [0, 0, 0], [0.46, 0.42, 0.26, -0.20, 0.85, 0]),
        kf(1.00, 'linear', [1.32, 0.49, 0.60], isFirearm ? [0.58, -0.40, -0.16] : [0.66, -0.26, -0.28], [-1.28, 0.48, 0.60], isDual ? [0.66, 0.26, 0.28] : [0, 0, 0], [0.54, 0.46, 0.30, -0.22, 0.84, 0]),
      ],
      vfx: { retreatMode: 2, staggerBurst: { start: 0.06, end: 0.50 } },
    },

    deploy: {
      id: `deploy_${weaponType}`, weaponType, baseDurationSec: 0.46, impactNormT: 0.42,
      hitstopMs: 0, lungeMeters: 0.0, expression: 'prepared',
      keys: [
        // Drop-in from +1.45m -> cushioned landing compression -> crisp weapon flourish!
        kf(0.00, 'linear', [1.26, 0.52, 1.04], rRR, [-1.18, 0.50, 1.02], lLR, [0.16, 0, 0, 0, 1.12, 1.45]),
        kf(0.38, 'quadIn', [1.20, 0.52, 0.96], rRR, [-1.12, 0.50, 0.96], lLR, [0.22, 0, 0, 0, 1.06, 0.04]),
        kf(0.50, 'snap', [1.14, 0.53, 0.84], rRR, [-1.06, 0.50, 0.84], lLR, [0.24, -0.10, 0, -0.12, 0.82, 0.0]),
        kf(0.76, 'backOut', [rR[0], rR[1], rR[2] + 0.04], rRR, lR, lLR, [-0.04, -0.14, 0, 0.03, 1.06, 0]),
        kf(1.00, 'cubicOut', rR, rRR, lR, lLR, [0.04, -0.10, 0, 0, 1.0, 0]),
      ],
      vfx: { deployRing: { start: 0.38, end: 0.94 } },
    },

    reload_snap: {
      id: `reload_snap_${weaponType}`, weaponType, baseDurationSec: 0.38, impactNormT: 0.50,
      hitstopMs: 0, lungeMeters: 0.0, expression: 'prepared',
      keys: [
        kf(0.00, 'linear', rR, rRR, lR, lLR, [0.06, -0.14, 0, 0, 1.0, 0]),
        kf(0.36, 'quadOut', [0.86, 0.50, 0.96], [0.16, -0.26, 0.28], [-0.46, 0.51, 0.88], [0, 0, 0], [0.12, -0.22, -0.05, -0.04, 0.95, 0]),
        kf(0.56, 'snap', [0.84, 0.50, 1.04], [-0.08, -0.14, 0.12], [-0.30, 0.54, 1.02], [0, 0, 0], [0.02, -0.18, 0.03, 0.02, 1.04, 0]),
        kf(1.00, 'cubicOut', rR, rRR, lR, lLR, [0.04, -0.12, 0, 0, 1.0, 0]),
      ],
      vfx: {},
    },

    pickup: {
      id: `pickup_${weaponType}`, weaponType, baseDurationSec: 0.28, impactNormT: 0.45,
      hitstopMs: 0, lungeMeters: 0.0, expression: 'idle',
      keys: [
        kf(0.00, 'linear', rR, rRR, lR, lLR, [0.04, 0, 0, 0, 1.0, 0]),
        kf(0.45, 'quadOut', [rR[0] + 0.06, rR[1], rR[2] - 0.08], rRR, [lR[0] - 0.06, lR[1], lR[2] - 0.12], lLR, [0.22, 0, 0, -0.07, 0.92, 0]),
        kf(1.00, 'backOut', rR, rRR, lR, lLR, [0.02, 0, 0, 0, 1.0, 0]),
      ],
      vfx: { recoverWave: { start: 0.40, end: 0.95 } },
    },
  };
}

export const TACTICAL_CLIPS_BY_WEAPON = {
  katana: buildTacticalClipsForWeapon('katana'),
  sniper_rifle: buildTacticalClipsForWeapon('sniper_rifle'),
  halberd: buildTacticalClipsForWeapon('halberd'),
  assault_rifle: buildTacticalClipsForWeapon('assault_rifle'),
  twin_daggers: buildTacticalClipsForWeapon('twin_daggers'),
};

// Map Chinese skill names as graceful fallback if skillId is absent
const SKILL_NAME_TO_ID = {
  '居合斩': 'k_b1', '二连突': 'k_b2', '疾风四闪': 'k_sp', '断钢架势': 'k_tc', '明镜一闪': 'k_fn',
  '精准点射': 's_b1', '双发速射': 's_b2', '穿甲狙杀': 's_sp', '高空压制': 's_tc', '贯楼一击': 's_fn',
  '横扫立威': 'h_b1', '重戟震地': 'h_b2', '铁壁反冲': 'h_sp', '固守连环': 'h_tc', '崩山裂阵': 'h_fn',
  '三发点射': 'c_b1', '压制连射': 'c_b2', '近距倾泻': 'c_sp', '战术穿插': 'c_tc', '全弹暴走': 'c_fn',
  '交错割裂': 't_b1', '影步三刃': 't_b2', '背刺连环': 't_sp', '幽影绞杀': 't_tc', '千刃绝影': 't_fn',
};

const DEFAULT_SKILL_BY_WEAPON = {
  katana: 'k_b1',
  sniper_rifle: 's_b1',
  halberd: 'h_b1',
  assault_rifle: 'c_b1',
  twin_daggers: 't_b1',
};

/**
 * Resolve the exact per-die `AnimClip` for any skill hit.
 * Automatically promotes the final surviving die of a clash-shortened skill to its finisher clip!
 */
export function resolveSkillDieClip(weaponType, skillId, skillName = null, dieIndex = 0, diceTotal = null) {
  const resolvedId = (skillId && SKILL_MOVE_CLIPS[skillId])
    ? skillId
    : (skillName && SKILL_NAME_TO_ID[skillName]) || DEFAULT_SKILL_BY_WEAPON[weaponType] || 'k_b1';
  const clips = SKILL_MOVE_CLIPS[resolvedId];
  if (!clips || clips.length === 0) return SKILL_MOVE_CLIPS.k_b1[0];

  const idx = Math.max(0, Number(dieIndex) || 0);
  // If clash shattered earlier dice and this is the LAST surviving hit, play the skill's grand finisher clip!
  if (typeof diceTotal === 'number' && diceTotal > 0 && idx === diceTotal - 1 && diceTotal < clips.length) {
    return clips[clips.length - 1];
  }
  return clips[Math.min(idx, clips.length - 1)];
}

/**
 * Resolve the exact paired clash clip for a weapon, outcome ('win'|'lose'|'tie'), and round parity.
 */
export function resolveClashClip(weaponType, outcome = 'tie', clashCount = 1) {
  const set = CLASH_CLIPS[weaponType] || CLASH_CLIPS.katana;
  if (outcome === 'win') {
    return (clashCount % 2 === 1) ? set.winOdd : set.winEven;
  }
  if (outcome === 'lose') return set.lose;
  return set.tie;
}

/**
 * Resolve a universal tactical clip for a weapon.
 */
export function resolveTacticalClip(weaponType, clipKey) {
  const set = TACTICAL_CLIPS_BY_WEAPON[weaponType] || TACTICAL_CLIPS_BY_WEAPON.katana;
  return set[clipKey] || null;
}

/**
 * Return flat list of all 25 skill IDs (used by automated verification sweep!).
 */
export const ALL_SKILL_IDS = Object.freeze(Object.keys(SKILL_MOVE_CLIPS));

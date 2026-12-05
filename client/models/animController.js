/**
 * Epoch City — 4-Layer Procedural Character Animation Controller (`client/models/animController.js`).
 *
 * Pure ES Module (zero external assets, zero DOM dependencies, ZERO per-frame allocations in hot loops).
 *
 * Implements the 4-Layer Procedural Animation Stack:
 *   Layer 1: Locomotion & Micro-Life (velocity/accel lean, turn banking, brake settle,
 *            staircase climb vs elevator glide, low-balance limp, 5 weapon-specific idle micro-behaviors)
 *   Layer 2: Keyframe Clip & Move Graph (66 per-die skill clips + paired clash + tactical clips,
 *            smooth pose cross-fade, exact BeatSync normT mapping)
 *   Layer 3: Additive Spring Impulse & Hitstop (per-character Hitstop freeze + micro-jitter,
 *            directional local-space 2nd-order spring hit-recoil, cloth whip & headgear inertia springs)
 *   Layer 4: Paired Clash Beat-Sync Integration (`syncClashBeat`, `triggerHitReaction`, `triggerTacticalClip`)
 */

import {
  createEmptyPose,
  copyPose,
  blendPose,
  sampleClip,
  resolveSkillDieClip,
  resolveClashClip,
  resolveTacticalClip,
} from './animClips.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Step an inline 2nd-order damped harmonic oscillator: x'' + 2*zeta*w*x' + w^2*(x - target) = 0.
 * Written as pure scalar math to guarantee ZERO allocations.
 */
function stepSpring(spring, target, omega, zeta, dt) {
  const safeDt = dt > 0.05 ? 0.05 : dt;
  const f = -omega * omega * (spring.x - target) - 2 * zeta * omega * spring.v;
  spring.v += f * safeDt;
  spring.x += spring.v * safeDt;
  // Clamp extreme spikes under lag
  if (spring.x > 1.8) spring.x = 1.8;
  else if (spring.x < -1.8) spring.x = -1.8;
  return spring.x;
}

function makeSpring(x = 0) {
  return { x, v: 0 };
}

// Weapon-specific base stance defaults in cylindrical polar coordinates (theta, r, y)
function evalLayer1BasePose(out, weaponType, baseState, elapsed, motion, balanceRatio, microT) {
  const isFirearm = weaponType === 'sniper_rifle' || weaponType === 'assault_rifle';
  const isSniper = weaponType === 'sniper_rifle';
  const isDual = weaponType === 'twin_daggers';
  const isPolearm = weaponType === 'halberd';

  const breathFreq = isSniper ? 2.1 : weaponType === 'assault_rifle' ? 3.5 : isPolearm ? 2.2 : 2.9;
  const breath = Math.sin(elapsed * breathFreq);
  const breath2 = Math.cos(elapsed * breathFreq);

  // Reset transient VFX channels
  out.slashIntensity = 0;
  out.slashSweep = 0;
  out.slashRoll = 0;
  out.slashPitch = 0;
  out.slashScale = 1;
  out.offhandSlashIntensity = 0;
  out.offhandSlashSweep = 0;
  out.thrustIntensity = 0;
  out.thrustScale = 1;
  out.slamIntensity = 0;
  out.slamRadius = 1.2;
  out.muzzleIntensity = 0;
  out.tracerIntensity = 0;
  out.tracerThickness = 1;
  out.scopeGlintIntensity = 0;
  out.parrySparkIntensity = 0;
  out.guardRingIntensity = 0;
  out.guardShieldIntensity = 0;
  out.preparedAuraIntensity = 0;
  out.staggerBurstIntensity = 0;
  out.retreatOpacity = 1;
  out.retreatMode = 0;
  out.recoverWaveIntensity = 0;
  out.deployRingIntensity = 0;
  out.bHopY = 0;
  out.bStretchY = 1.0;
  out.bPitch = 0;
  out.bYaw = 0;
  out.bRoll = 0;
  out.bBobY = 0;
  out.hPitch = 0;
  out.hYaw = 0;
  out.hRoll = 0;
  out.expression = 'idle';

  // --- STAGGERED CONTINUOUS SWAY / DROOP LOOP ---
  if (baseState === 'staggered') {
    const sway = Math.sin(elapsed * 2.5);
    const sway2 = Math.sin(elapsed * 5.0);
    out.bPitch = 0.17 + sway2 * 0.03;
    out.bYaw = sway * 0.14;
    out.bRoll = sway * 0.18;
    out.bBobY = -0.10 + Math.abs(sway2) * 0.015;
    out.bStretchY = 0.91 + sway2 * 0.02;
    out.hPitch = 0.14;
    out.hYaw = -sway * 0.12;
    out.hRoll = sway * 0.16;
    out.rTh = 1.28 + sway * 0.08; out.rR = 0.49; out.rY = 0.72 + sway2 * 0.02;
    out.lTh = -1.26 + sway * 0.08; out.lR = 0.48; out.lY = 0.72 - sway2 * 0.02;
    out.rRx = isFirearm ? 0.42 : 0.50; out.rRy = -0.26; out.rRz = -0.22;
    out.lRx = isDual ? 0.50 : 0.10; out.lRy = isDual ? 0.26 : 0.0; out.lRz = isDual ? 0.22 : 0.0;
    out.expression = 'shocked';
    return;
  }

  // --- GUARD DEFENSIVE STANCE ---
  if (baseState === 'guard') {
    const scan = Math.sin(elapsed * 1.4) * 0.26;
    out.bPitch = 0.07;
    out.bYaw = -0.12;
    out.bBobY = -0.06 + breath * 0.012;
    out.bStretchY = 0.93 + breath * 0.012;
    out.hYaw = scan;
    out.guardRingIntensity = 1.0;
    out.guardShieldIntensity = 0.85;
    out.expression = 'battle';
    if (isFirearm) {
      out.rTh = 0.78; out.rR = 0.50; out.rY = 0.95 + breath * 0.01;
      out.lTh = -0.24; out.lR = 0.55; out.lY = 0.97 + breath * 0.01;
      out.rRx = -0.02; out.rRy = -0.02 + scan * 0.35; out.rRz = 0.04;
      out.lRx = 0; out.lRy = 0; out.lRz = 0;
    } else if (isDual) {
      out.rTh = 0.58; out.rR = 0.54; out.rY = 0.98 + breath * 0.012;
      out.lTh = -0.58; out.lR = 0.54; out.lY = 0.98 + breath * 0.012;
      out.rRx = -0.25; out.rRy = -0.70; out.rRz = -0.68;
      out.lRx = -0.25; out.lRy = 0.70; out.lRz = 0.68;
    } else {
      out.rTh = 0.70; out.rR = 0.54; out.rY = 0.96 + breath * 0.012;
      out.lTh = -0.60; out.lR = 0.51; out.lY = 0.96 + breath * 0.012;
      out.rRx = 0.10; out.rRy = -0.82; out.rRz = isPolearm ? 0.34 : 0.44;
      out.lRx = 0; out.lRy = 0; out.lRz = 0;
    }
    return;
  }

  // --- PREPARED / COMBAT READY ALERT STANCE ---
  if (baseState === 'prepared' || baseState === 'combat_ready') {
    const isPreparedCard = baseState === 'prepared';
    const alertPulse = Math.sin(elapsed * 4.4);
    out.bPitch = isDual ? 0.13 : 0.08;
    out.bYaw = isDual ? 0.0 : -0.18;
    out.bBobY = -0.02 + alertPulse * 0.016;
    out.bStretchY = 0.98 + alertPulse * 0.015;
    out.hYaw = -out.bYaw * 0.7;
    out.preparedAuraIntensity = isPreparedCard ? 0.92 : 0.0;
    out.expression = isPreparedCard ? 'prepared' : 'battle';
    if (isFirearm) {
      out.rTh = 0.80; out.rR = 0.50; out.rY = 1.03 + alertPulse * 0.01;
      out.lTh = -0.26; out.lR = 0.55; out.lY = 1.05 + alertPulse * 0.01;
      out.rRx = -0.03; out.rRy = -0.04; out.rRz = 0;
      out.lRx = 0; out.lRy = 0; out.lRz = 0;
    } else if (isDual) {
      out.rTh = 0.88; out.rR = 0.52; out.rY = 0.95 + alertPulse * 0.018;
      out.lTh = -0.88; out.lR = 0.52; out.lY = 0.91 - alertPulse * 0.018;
      out.rRx = -0.18; out.rRy = -0.22; out.rRz = -0.45;
      out.lRx = -0.12; out.lRy = 0.22; out.lRz = 0.45;
    } else {
      out.rTh = isPolearm ? 1.00 : 0.84; out.rR = 0.52; out.rY = 0.99 + alertPulse * 0.015;
      out.lTh = -0.78; out.lR = 0.49; out.lY = 0.93 + alertPulse * 0.012;
      out.rRx = isPolearm ? 0.50 : -0.32; out.rRy = isPolearm ? -0.18 : -0.32; out.rRz = isPolearm ? -0.18 : -0.24;
      out.lRx = 0; out.lRy = 0; out.lRz = 0;
    }
    return;
  }

  // --- LOCOMOTION (MOVE / STAIRS / ELEVATOR) ---
  if (baseState === 'move') {
    const speed = motion.speedXZ;
    const vy = motion.vy;
    const inBuilding = motion.inBuilding;
    const isElevator = inBuilding && Math.abs(vy) > 4.2;
    const isStairs = inBuilding && !isElevator && Math.abs(vy) > 0.75;

    if (isElevator) {
      // Smooth poised elevator ride (no running bounce!)
      out.bPitch = 0.03;
      out.bBobY = breath * 0.012;
      out.bStretchY = 1.0 - clamp(vy * 0.004, -0.05, 0.05);
      out.rTh = isFirearm ? 0.84 : 1.04; out.rR = 0.50; out.rY = 0.92;
      out.lTh = isFirearm ? -0.34 : -1.02; out.lR = 0.50; out.lY = 0.92;
      out.rRx = isFirearm ? 0.14 : (isPolearm ? 0.10 : 0.24);
      out.rRy = isFirearm ? -0.24 : -0.18;
      out.rRz = isDual ? -0.28 : -0.14;
      out.lRx = isDual ? 0.24 : 0; out.lRy = isDual ? 0.22 : 0; out.lRz = isDual ? 0.28 : 0;
      return;
    }

    const lowBal = balanceRatio < 0.35;
    const strideFreq = (isStairs ? 8.2 : (5.2 + Math.min(speed, 9) * 0.52)) * (lowBal ? 0.78 : 1.0);
    const phi = elapsed * strideFreq;
    const sinP = Math.sin(phi);
    const absSin = Math.abs(sinP);
    const cosP = Math.cos(phi);

    // Forward lean scales with velocity + acceleration; banking rolls into turns
    const lean = isStairs
      ? (vy > 0 ? 0.20 : -0.05)
      : clamp(0.08 + speed * 0.025 + motion.accelFwd * 0.012, 0.06, 0.27);
    const bank = clamp(-motion.yawVel * 0.08, -0.22, 0.22);
    const limpRoll = lowBal ? sinP * 0.10 : 0;

    out.bPitch = lean;
    out.bRoll = bank + limpRoll;
    out.bYaw = sinP * 0.07;
    out.bBobY = absSin * (isStairs ? 0.06 : 0.082);
    out.bStretchY = 1.0 + (absSin - 0.5) * 0.08;
    out.hYaw = clamp(motion.yawVel * 0.06, -0.25, 0.25);
    out.hPitch = -lean * 0.5;
    out.hRoll = -bank * 0.55;

    if (isFirearm) {
      out.rTh = 0.90; out.rR = 0.50; out.rY = 0.86 + absSin * 0.045;
      out.lTh = -0.44; out.lR = 0.52; out.lY = 0.90 + absSin * 0.045;
      out.rRx = 0.22; out.rRy = -0.32 + sinP * 0.06; out.rRz = -0.06;
      out.lRx = 0; out.lRy = 0; out.lRz = 0;
    } else if (isDual) {
      out.rTh = 1.24 + cosP * 0.16; out.rR = 0.52; out.rY = 0.80 + sinP * 0.05;
      out.lTh = -1.24 + cosP * 0.16; out.lR = 0.52; out.lY = 0.80 - sinP * 0.05;
      out.rRx = 0.55; out.rRy = -0.35; out.rRz = -0.38;
      out.lRx = 0.55; out.lRy = 0.35; out.lRz = 0.38;
    } else {
      out.rTh = 1.18 + cosP * 0.14; out.rR = 0.52; out.rY = 0.84 + absSin * 0.05;
      out.lTh = -1.10 - cosP * 0.10; out.lR = 0.50; out.lY = 0.84 + Math.abs(cosP) * 0.04;
      out.rRx = isPolearm ? 0.36 : 0.58; out.rRy = -0.26; out.rRz = -0.22;
      out.lRx = 0; out.lRy = 0; out.lRz = 0;
    }
    return;
  }

  // --- IDLE + 5 WEAPON-SPECIFIC MICRO-LIFE BEHAVIORS ---
  // microT ∈ [0, 1] runs once every ~5s for ~1.1s then rests at 0
  const mBell = microT > 0 && microT < 1 ? Math.sin(microT * Math.PI) : 0;

  out.bBobY = breath * 0.022;
  out.bStretchY = 1.0 + breath * 0.018;

  if (isFirearm) {
    if (isSniper) {
      // Long-night Owl: calm slow breath + periodic scope horizon sweep
      const sweep = mBell * Math.sin(microT * Math.PI * 2) * 0.24;
      out.rTh = 0.88; out.rR = 0.50; out.rY = 0.90 + breath * 0.015 + mBell * 0.08;
      out.lTh = -0.40; out.lR = 0.53; out.lY = 0.94 + breath * 0.012 + mBell * 0.08;
      out.rRx = 0.12 - mBell * 0.14; out.rRy = -0.24 + sweep; out.rRz = -0.05;
      out.hYaw = sweep * 0.95;
      out.bYaw = sweep * 0.35;
      out.scopeGlintIntensity = mBell * 0.35;
    } else {
      // Spark Rin: crisp tactical corner-check quick two-step scan
      const scan = mBell * Math.sin(microT * Math.PI * 2) * 0.32;
      out.rTh = 0.90; out.rR = 0.50; out.rY = 0.88 + breath * 0.018;
      out.lTh = -0.42; out.lR = 0.52; out.lY = 0.92 + breath * 0.015;
      out.rRx = 0.16 - mBell * 0.08; out.rRy = -0.24 + scan * 0.7; out.rRz = -0.06;
      out.hYaw = scan;
      out.hPitch = -mBell * 0.05;
    }
    out.lRx = 0; out.lRy = 0; out.lRz = 0;
  } else if (isDual) {
    // Shadow Fox: playful right-hand 360° finger dagger spin + jaunty head/tophat tilt!
    const spinAngle = microT > 0 && microT < 1 ? (microT * Math.PI * 2) : 0;
    out.rTh = 1.12; out.rR = 0.51; out.rY = 0.84 + breath * 0.022 + mBell * 0.06;
    out.lTh = -1.12; out.lR = 0.51; out.lY = 0.84 - breath * 0.022;
    out.rRx = 0.22 + spinAngle; out.rRy = -0.24; out.rRz = -0.32;
    out.lRx = 0.22 - breath * 0.05; out.lRy = 0.24; out.lRz = 0.32;
    out.hRoll = mBell * 0.14;
    out.hYaw = mBell * 0.12;
  } else if (isPolearm) {
    // Iron Curtain Yue: dignified vertical halberd shaft-thump settle!
    const lift = microT > 0 && microT < 0.55 ? Math.sin((microT / 0.55) * Math.PI) : 0;
    const thump = microT >= 0.55 && microT < 0.85 ? Math.sin(((microT - 0.55) / 0.30) * Math.PI) : 0;
    out.rTh = 1.14; out.rR = 0.52; out.rY = 0.86 + breath * 0.016 + lift * 0.10 - thump * 0.04;
    out.lTh = -1.14; out.lR = 0.50; out.lY = 0.84 + breath2 * 0.014;
    out.rRx = 0.12 - lift * 0.06; out.rRy = -0.16; out.rRz = -0.14;
    out.lRx = 0; out.lRy = 0; out.lRz = 0;
    out.bStretchY = 1.0 + breath * 0.012 - thump * 0.045;
    out.bBobY = breath * 0.018 - thump * 0.03;
  } else {
    // White Blade Zero (Katana): subtle thumb-tsuba blade check micro-flourish!
    out.rTh = 1.12 - mBell * 0.18; out.rR = 0.51; out.rY = 0.86 + breath * 0.02 + mBell * 0.08;
    out.lTh = -1.10 + mBell * 0.24; out.lR = 0.49; out.lY = 0.84 + breath2 * 0.016 + mBell * 0.06;
    out.rRx = 0.30 - mBell * 0.28; out.rRy = -0.20 - mBell * 0.16; out.rRz = -0.18 - mBell * 0.10;
    out.lRx = 0; out.lRy = 0; out.lRz = 0;
    out.hYaw = mBell * 0.14;
    out.hPitch = mBell * 0.08;
  }
}

export class CharacterAnimController {
  constructor(weaponType = 'katana', options = {}) {
    this.weaponType = weaponType;
    this.isFirearm = weaponType === 'sniper_rifle' || weaponType === 'assault_rifle';

    // Base stance state (Layer 1)
    this.baseState = 'idle'; // 'idle'|'move'|'prepared'|'guard'|'combat_ready'|'staggered'
    this.elapsed = (options.seedOffset || 0) * 1.73;

    // Periodic idle micro-life timer (4.2s - 6.8s)
    this._microInterval = weaponType === 'twin_daggers' ? 4.4 : weaponType === 'assault_rifle' ? 4.8 : weaponType === 'katana' ? 5.3 : 6.2;
    this._microTimer = 1.8 + ((options.seedOffset || 0) % 3) * 0.9;
    this._microActiveT = 0;

    // Layer 1 motion telemetry (written directly by WorldRenderer without allocations)
    this.motion = {
      speedXZ: 0,
      vy: 0,
      accelFwd: 0,
      yawVel: 0,
      inBuilding: false,
      prevSpeedXZ: 0,
    };
    this.balanceRatio = 1.0;
    this.ammoRatio = 1.0;
    this.lowAmmo = false;

    // Layer 2 active clip state
    this.activeClip = null;
    this.activePriority = 0;
    this.clipNormT = 0;
    this.clipDurationSec = 0.44;
    this.clipBeatSynced = false; // true while ClashOverlay drives clipNormT
    this.clipHoldAtEnd = false;
    this.clipExpressionOverride = null;
    this.clipImpactFired = false;

    // Cross-fade state
    this._blendTimer = 0;
    this._blendDuration = 0;

    // Layer 3 Hitstop & additive springs
    this.hitstopRemainSec = 0;
    this.hitFlash = 0;
    this.jitterX = 0;
    this.jitterZ = 0;

    this._sRecoilPitch = makeSpring(0);
    this._sRecoilRoll = makeSpring(0);
    this._sRecoilYaw = makeSpring(0);
    this._sRecoilStretch = makeSpring(0);
    this._sWeaponKick = makeSpring(0);
    this._sClothX = makeSpring(0);
    this._sClothZ = makeSpring(0);
    this._sHatPitch = makeSpring(0);
    this._sHatRoll = makeSpring(0);

    // Pre-allocated scratch pose structs (ZERO per-frame heap allocations!)
    this._basePose = createEmptyPose();
    this._clipPose = createEmptyPose();
    this._blendFromPose = createEmptyPose();
    this._outPose = createEmptyPose();

    // Last rendered pose snapshot for smooth cross-fade capture
    this._hasInitialized = false;
  }

  /**
   * Feed per-frame locomotion kinematics from WorldRenderer (scalar args, zero alloc).
   */
  setMotionTelemetry(speedXZ, vy, accelFwd, yawVel, inBuilding = false, balanceRatio = 1.0, ammoRatio = 1.0) {
    // Detect hard stop for juicy brake counter-sway spring!
    if (this.motion.prevSpeedXZ > 2.2 && speedXZ < 0.4 && !inBuilding) {
      this._sRecoilPitch.v += 2.2;
      this._sRecoilStretch.v -= 1.4;
      this._sClothX.v -= 4.5;
      this._sHatPitch.v += 2.6;
    }
    this.motion.prevSpeedXZ = this.motion.speedXZ;
    this.motion.speedXZ = speedXZ;
    this.motion.vy = vy;
    this.motion.accelFwd = accelFwd;
    this.motion.yawVel = yawVel;
    this.motion.inBuilding = inBuilding;
    this.balanceRatio = clamp(balanceRatio, 0, 1);
    this.ammoRatio = clamp(ammoRatio, 0, 1);
    this.lowAmmo = this.isFirearm && ammoRatio <= 0.2;
  }

  setBaseState(nextBase) {
    if (this.baseState !== nextBase) {
      if (this._hasInitialized && !this.activeClip) {
        copyPose(this._blendFromPose, this._outPose);
        this._blendDuration = 0.11;
        this._blendTimer = 0.11;
      }
      this.baseState = nextBase;
    }
  }

  /**
   * Start playing a keyframe clip with priority arbitration and smooth pose cross-fade.
   */
  playClip(clip, opts = {}) {
    if (!clip) return false;
    const priority = opts.priority ?? 2;
    if (this.activeClip && priority < this.activePriority) {
      return false;
    }
    if (this._hasInitialized) {
      copyPose(this._blendFromPose, this._outPose);
      this._blendDuration = opts.blendInSec ?? clip.blendInSec ?? 0.065;
      this._blendTimer = this._blendDuration;
    }
    this.activeClip = clip;
    this.activePriority = priority;
    this.clipNormT = clamp(opts.startNormT ?? 0, 0, 1);
    this.clipDurationSec = Math.max(0.08, opts.durationSec ?? clip.baseDurationSec ?? 0.44);
    this.clipBeatSynced = Boolean(opts.beatSynced);
    this.clipHoldAtEnd = Boolean(opts.holdAtEnd);
    this.clipExpressionOverride = opts.expression || null;
    this.clipImpactFired = false;
    return true;
  }

  playSkillHit(skillId, skillName, dieIndex = 0, diceTotal = null, opts = {}) {
    const clip = resolveSkillDieClip(this.weaponType, skillId, skillName, dieIndex, diceTotal);
    this.playClip(clip, { priority: 2, ...opts });
    return clip;
  }

  playClash(outcome = 'tie', clashCount = 1, opts = {}) {
    const clip = resolveClashClip(this.weaponType, outcome, clashCount);
    this.playClip(clip, { priority: 2, ...opts });
    return clip;
  }

  playTactical(clipKey, opts = {}) {
    const clip = resolveTacticalClip(this.weaponType, clipKey);
    if (!clip) return null;
    const priority =
      clipKey === 'retreat_ko' || clipKey === 'retreat_planned' || clipKey === 'deploy' ? 5
        : clipKey === 'stagger_break' || clipKey === 'recover' ? 4
          : 1;
    this.playClip(clip, {
      priority,
      holdAtEnd: clipKey === 'retreat_ko' || clipKey === 'retreat_planned',
      ...opts,
    });
    return clip;
  }

  clearBeatSync() {
    if (this.clipBeatSynced) {
      this.clipBeatSynced = false;
    }
  }

  clearActiveClip(blendOutSec = 0.12) {
    if (this.activeClip) {
      if (this._hasInitialized) {
        copyPose(this._blendFromPose, this._outPose);
        this._blendDuration = blendOutSec;
        this._blendTimer = blendOutSec;
      }
      this.activeClip = null;
      this.activePriority = 0;
      this.clipBeatSynced = false;
      this.clipHoldAtEnd = false;
      this.clipExpressionOverride = null;
    }
  }

  /**
   * Lockstep normT directly from ClashOverlay's active beat progress!
   */
  scrubBeatNormT(normT) {
    if (this.activeClip && this.clipBeatSynced) {
      this.clipNormT = clamp(normT, 0, 1);
    }
  }

  /**
   * Trigger per-character Hitstop freeze (35–85ms) + cloth/hat whip impulse.
   */
  triggerHitstop(ms = 45, whipStrength = 1.0) {
    const sec = clamp(ms, 0, 110) / 1000;
    if (sec > this.hitstopRemainSec) {
      this.hitstopRemainSec = sec;
    }
    this._sClothX.v += 5.5 * whipStrength;
    this._sClothZ.v += 4.2 * whipStrength;
    this._sHatPitch.v -= 2.2 * whipStrength;
  }

  /**
   * Inject directional local-space impact recoil into Layer 3 2nd-order springs!
   * `localFwd`: dot(hitDirWorld, defenderForward)  (-1 = hit from front, +1 = backstab!)
   * `localRight`: dot(hitDirWorld, defenderRight)  (+1 = struck from left pushing right)
   */
  triggerDirectionalHitRecoil(localFwd = -1, localRight = 0, dmgType = 'slash', power = 1.0, hitstopMs = 45) {
    const p = clamp(power, 0.4, 1.8);
    const isBlunt = dmgType === 'blunt';
    const isPierce = dmgType === 'pierce';

    // Front hits pitch backward (-pitch), backstabs hunch forward (+pitch)
    this._sRecoilPitch.v += localFwd * (isPierce ? 7.2 : 6.2) * p;
    // Lateral strikes roll and twist along blade momentum
    this._sRecoilRoll.v += (-localRight * 6.4 + (Math.abs(localRight) < 0.2 ? 2.4 : 0)) * p;
    this._sRecoilYaw.v += localRight * (dmgType === 'slash' ? 8.2 : 4.5) * p;
    // Blunt impacts heavily squash torso vertically
    this._sRecoilStretch.v -= (isBlunt ? 3.8 : 2.1) * p;
    this._sWeaponKick.v += 4.2 * p;
    this._sClothX.v += 7.0 * p;
    this._sClothZ.v += localRight * 8.0 * p;
    this._sHatPitch.v += localFwd * 4.5 * p;
    this._sHatRoll.v -= localRight * 4.0 * p;

    this.hitFlash = 1.0;
    if (hitstopMs > 0) this.triggerHitstop(hitstopMs, p);
  }

  /**
   * Step all 4 layers and return the pre-allocated `_outPose` (ZERO heap allocations!).
   */
  update(dt = 0.016, explicitClipNormT = null, lodLevel = 0) {
    const safeDt = Math.min(0.08, Math.max(0, dt));
    this.elapsed += safeDt;

    // 1. Decay hitFlash
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - safeDt * 4.5);
    }

    // 2. Hitstop freeze clock (freezes clip progression while preserving crisp micro-jitter!)
    let animDt = safeDt;
    if (this.hitstopRemainSec > 0 && explicitClipNormT === null) {
      this.hitstopRemainSec = Math.max(0, this.hitstopRemainSec - safeDt);
      animDt = safeDt * 0.06; // Near-frozen tension during contact frame
      const jAmp = 0.026 * (this.hitstopRemainSec / 0.075);
      this.jitterX = Math.sin(this.elapsed * 145) * jAmp;
      this.jitterZ = Math.cos(this.elapsed * 131) * jAmp;
    } else {
      this.jitterX = 0;
      this.jitterZ = 0;
    }

    // 3. Step periodic idle micro-life behavior (skipped at distant LOD >= 1)
    if (this.baseState === 'idle' && !this.activeClip && lodLevel === 0) {
      if (this._microActiveT > 0) {
        this._microActiveT += safeDt * 0.9;
        if (this._microActiveT >= 1.0) {
          this._microActiveT = 0;
          this._microTimer = this._microInterval;
        }
      } else {
        this._microTimer -= safeDt;
        if (this._microTimer <= 0) {
          this._microActiveT = 0.001;
        }
      }
    } else {
      this._microActiveT = 0;
    }

    // 4. Evaluate Layer 1 base pose
    evalLayer1BasePose(
      this._basePose,
      this.weaponType,
      this.baseState,
      this.elapsed,
      this.motion,
      this.balanceRatio,
      this._microActiveT,
    );

    // 5. Evaluate Layer 2 active clip (if any)
    if (this.activeClip) {
      if (typeof explicitClipNormT === 'number' && Number.isFinite(explicitClipNormT)) {
        this.clipNormT = clamp(explicitClipNormT, 0, 1);
      } else if (!this.clipBeatSynced) {
        this.clipNormT += animDt / this.clipDurationSec;
        // Fire autonomous impact cloth whip once crossing impactNormT
        if (!this.clipImpactFired && this.clipNormT >= (this.activeClip.impactNormT ?? 0.4)) {
          this.clipImpactFired = true;
          this._sClothX.v += 5.2;
          this._sHatPitch.v -= 1.8;
        }
        if (this.clipNormT >= 1.0) {
          if (this.clipHoldAtEnd) {
            this.clipNormT = 0.999;
          } else {
            // Smoothly blend out to Layer 1 base pose
            sampleClip(this.activeClip, 1.0, this._blendFromPose);
            this._blendDuration = this.activeClip.blendOutSec ?? 0.11;
            this._blendTimer = this._blendDuration;
            this.activeClip = null;
            this.activePriority = 0;
            this.clipExpressionOverride = null;
          }
        }
      }
    }

    if (this.activeClip) {
      sampleClip(this.activeClip, this.clipNormT, this._clipPose);
      if (this.clipExpressionOverride) {
        this._clipPose.expression = this.clipExpressionOverride;
      }
      copyPose(this._outPose, this._clipPose);
    } else {
      copyPose(this._outPose, this._basePose);
    }

    // Apply cross-fade blend window if transitioning between clips / states
    if (this._blendTimer > 0 && this._blendDuration > 1e-4 && explicitClipNormT === null) {
      this._blendTimer = Math.max(0, this._blendTimer - safeDt);
      const w = 1 - this._blendTimer / this._blendDuration;
      blendPose(this._outPose, this._blendFromPose, this._outPose, w);
    }

    // 6. Step Layer 3 additive springs & apply on top of pose (skip springs on explicit deterministic sampling)
    if (explicitClipNormT === null && safeDt > 0) {
      const rPitch = stepSpring(this._sRecoilPitch, 0, 22, 0.56, safeDt);
      const rRoll = stepSpring(this._sRecoilRoll, 0, 20, 0.58, safeDt);
      const rYaw = stepSpring(this._sRecoilYaw, 0, 22, 0.58, safeDt);
      const rStretch = stepSpring(this._sRecoilStretch, 0, 24, 0.55, safeDt);
      const wKick = stepSpring(this._sWeaponKick, 0, 26, 0.62, safeDt);

      this._outPose.bPitch = clamp(this._outPose.bPitch + rPitch, -0.58, 0.65);
      this._outPose.bRoll = clamp(this._outPose.bRoll + rRoll, -0.45, 0.45);
      this._outPose.bYaw = clamp(this._outPose.bYaw + rYaw, -1.25, 1.25);
      this._outPose.bStretchY = clamp(this._outPose.bStretchY + rStretch, 0.80, 1.18);
      this._outPose.rRx -= wKick * 0.22;

      // Secondary cloth & headgear springs (full detail for LOD 0, simplified for distant LOD)
      const clothTargetX = clamp(this.motion.speedXZ * 0.08 + Math.max(0, this._outPose.bPitch) * 0.65, -0.25, 0.65);
      const clothTargetZ = clamp(-this.motion.yawVel * 0.09 - this._outPose.bYaw * 0.35, -0.55, 0.55);
      if (lodLevel === 0) {
        stepSpring(this._sClothX, clothTargetX, 14, 0.42, safeDt);
        stepSpring(this._sClothZ, clothTargetZ, 13, 0.44, safeDt);
        stepSpring(this._sHatPitch, -this._outPose.bPitch * 0.16, 18, 0.48, safeDt);
        stepSpring(this._sHatRoll, -this._outPose.bRoll * 0.18, 17, 0.48, safeDt);
      } else {
        this._sClothX.x = lerp(this._sClothX.x, clothTargetX, 0.25);
        this._sClothZ.x = lerp(this._sClothZ.x, clothTargetZ, 0.25);
        this._sHatPitch.x = 0;
        this._sHatRoll.x = 0;
      }
    }

    // Low-ammo pulsing indicator for firearm receivers/coils
    this._outPose.lowAmmoGlow = this.lowAmmo ? (0.5 + 0.5 * Math.sin(this.elapsed * 7.5)) : 0;
    this._outPose.hitFlash = this.hitFlash;

    this._hasInitialized = true;
    return this._outPose;
  }

  getClothSpringX() {
    return this._sClothX.x;
  }

  getClothSpringZ() {
    return this._sClothZ.x;
  }

  getHatSpringPitch() {
    return clamp(this._sHatPitch.x, -0.14, 0.14);
  }

  getHatSpringRoll() {
    return clamp(this._sHatRoll.x, -0.14, 0.14);
  }
}

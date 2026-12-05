/**
 * Epoch City — Iconic Sphere-Head + Cone-Body Character Assembler (`client/models/characterAssembler.js`).
 *
 * Faithful implementation of the signature character silhouette:
 *   - Smooth Sphere Head (`SphereGeometry`) + Sleek Stylized Cone Body (`ConeGeometry`)
 *   - STRICTLY ZERO visible arm meshes! Weapons float organically driven by `VirtualArmSolver`
 *   - Expressive Round Eyes (`round`) & Dot Eyes (`dot`) with dynamic expression switching:
 *       'idle' | 'battle' | 'prepared' | 'shocked'
 *   - Modular Personality Headgear (`tophat`, `beret`, `cap`, `goggles`, `none`)
 *   - Modular Cone Outfits & Accessories (`scarf_katana`, `cloak_cape`, `shoulder_mantle`, `ammo_strap`, `hood_ribbon`)
 *   - Full real-gameplay combat animation state machine:
 *       'idle' | 'move' | 'prepared' | 'guard' | 'clash_windup' | 'clash_strike' | 'clash_parry' | 'hit_recoil' | 'retreat'
 */

import * as THREE from 'three';
import { AGENT_ARCHETYPES, SIM_CONFIG } from '../../shared/spec.js';
import {
  CHARACTER_DIMENSIONS,
  COMBAT_ANIM_STATES,
  VirtualArmSolver,
  createWeaponModel,
  createKatanaScabbard,
  createParrySparkRig,
  getConeRadiusAtY,
} from './weaponRig.js';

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
 * Modular Expressive Eye Rig mounted flush on the front (+Z) of the Sphere Head.
 * Supports `round` (glossy dark orbs + white specular catchlights) and `dot` (minimalist glossy dots),
 * with dynamic expression switching: 'idle' | 'battle' | 'prepared' | 'shocked'.
 */
export function createEyeRig(eyeStyle = 'round', accentColor = 0x38bdf8) {
  const group = new THREE.Group();
  group.name = `eyes_${eyeStyle}`;
  group.userData.eyeStyle = eyeStyle;

  const r = CHARACTER_DIMENSIONS.HEAD_RADIUS;
  const eyeObsidianMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f19,
    roughness: 0.08,
    metalness: 0.15,
  });
  const catchlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const glintMat = new THREE.MeshBasicMaterial({ color: accentColor });
  const browMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.2,
  });
  const shockWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const shockXMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });

  const normalEyesGroup = new THREE.Group();
  normalEyesGroup.name = 'eyes_normal_group';
  const shockedEyesGroup = new THREE.Group();
  shockedEyesGroup.name = 'eyes_shocked_group';
  shockedEyesGroup.visible = false;

  const browGroup = new THREE.Group();
  browGroup.name = 'eyes_brow_group';
  browGroup.visible = false;

  const eyeUnits = [];
  const brows = [];
  const glintDots = [];

  for (const sx of [-1, 1]) {
    // Position flush on sphere surface at azimuth ±22°, elevation +4°
    const yaw = sx * 0.36;
    const ex = Math.sin(yaw) * (r * 0.96);
    const ez = Math.cos(yaw) * (r * 0.96);
    const ey = 0.015;

    // Normal expressive eye unit
    const unit = new THREE.Group();
    unit.position.set(ex, ey, ez);
    unit.rotation.y = yaw;

    if (eyeStyle === 'round') {
      // Glossy dark round orb flattened gently onto the sphere head
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 12), eyeObsidianMat);
      orb.scale.set(0.95, 1.08, 0.48);
      orb.name = sx < 0 ? 'eye_round_l' : 'eye_round_r';
      unit.add(orb);

      // Dual crisp white specular catchlights!
      const catch1 = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), catchlightMat);
      catch1.position.set(-0.016, 0.019, 0.023);
      catch1.name = 'eye_catchlight_primary';
      unit.add(catch1);

      const catch2 = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), catchlightMat);
      catch2.position.set(0.015, -0.016, 0.024);
      catch2.name = 'eye_catchlight_secondary';
      unit.add(catch2);

      // Subtle tactical alert iris glint (shown in 'prepared')
      const glint = new THREE.Mesh(new THREE.RingGeometry(0.028, 0.038, 16), glintMat);
      glint.position.set(0, 0, 0.026);
      glint.visible = false;
      glint.name = 'eye_prepared_glint';
      unit.add(glint);
      glintDots.push(glint);
    } else {
      // Crisp minimalist Dot Eye ('dot')
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.031, 14, 10), eyeObsidianMat);
      dot.scale.set(0.92, 1.28, 0.45);
      dot.name = sx < 0 ? 'eye_dot_l' : 'eye_dot_r';
      unit.add(dot);

      const catchDot = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), catchlightMat);
      catchDot.position.set(-0.008, 0.012, 0.014);
      unit.add(catchDot);

      const glint = new THREE.Mesh(new THREE.CircleGeometry(0.014, 10), glintMat);
      glint.position.set(0, -0.004, 0.017);
      glint.visible = false;
      unit.add(glint);
      glintDots.push(glint);
    }

    normalEyesGroup.add(unit);
    eyeUnits.push(unit);

    // Expressive angled brow plate for 'battle' & 'prepared'
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.02, 0.016), browMat);
    brow.position.set(ex * 1.03, ey + 0.068, ez * 1.03);
    brow.rotation.y = yaw;
    brow.name = sx < 0 ? 'brow_l' : 'brow_r';
    browGroup.add(brow);
    brows.push({ mesh: brow, side: sx });

    // Stunned / Shocked eye ('shocked'): bright stunned white disc + crisp dark 'X' bars!
    const shockUnit = new THREE.Group();
    shockUnit.position.set(ex, ey, ez);
    shockUnit.rotation.y = yaw;

    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.056, 16), shockWhiteMat);
    disc.position.z = 0.018;
    shockUnit.add(disc);

    const bar1 = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.016, 0.01), shockXMat);
    bar1.position.z = 0.023;
    bar1.rotation.z = Math.PI * 0.25;
    const bar2 = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.016, 0.01), shockXMat);
    bar2.position.z = 0.023;
    bar2.rotation.z = -Math.PI * 0.25;
    shockUnit.add(bar1, bar2);

    shockedEyesGroup.add(shockUnit);
  }

  group.add(normalEyesGroup, browGroup, shockedEyesGroup);

  let currentExpression = 'idle';
  function setExpression(expr = 'idle') {
    currentExpression = expr;
    if (expr === 'shocked') {
      normalEyesGroup.visible = false;
      browGroup.visible = false;
      shockedEyesGroup.visible = true;
      return;
    }

    normalEyesGroup.visible = true;
    shockedEyesGroup.visible = false;

    if (expr === 'battle') {
      browGroup.visible = true;
      for (const u of eyeUnits) u.scale.set(1.04, 0.82, 1);
      for (const b of brows) b.mesh.rotation.z = b.side * 0.34; // Fierce V-angled battle brows
      for (const g of glintDots) g.visible = false;
    } else if (expr === 'prepared') {
      browGroup.visible = true;
      for (const u of eyeUnits) u.scale.set(1.02, 0.92, 1);
      for (const b of brows) b.mesh.rotation.z = b.side * 0.18; // Alert focused glint
      for (const g of glintDots) g.visible = true;
    } else {
      // 'idle'
      browGroup.visible = false;
      for (const u of eyeUnits) u.scale.set(1, 1, 1);
      for (const g of glintDots) g.visible = false;
    }
  }

  setExpression('idle');
  return {
    group,
    eyeStyle,
    setExpression,
    getExpression: () => currentExpression,
  };
}

/**
 * Modular Personality Headgear / Hat Factory.
 * Supports: 'tophat' | 'beret' | 'cap' | 'goggles' | 'none'.
 */
export function createHatAccessory(hatType = 'none', trimColor = 0x38bdf8, factionColor = 0x00d4ff) {
  const group = new THREE.Group();
  group.name = `hat_${hatType}`;
  group.userData.hatType = hatType;
  const r = CHARACTER_DIMENSIONS.HEAD_RADIUS;

  if (!hatType || hatType === 'none') {
    return group;
  }

  const darkFabric = new THREE.MeshStandardMaterial({ color: 0x161c2c, roughness: 0.72, metalness: 0.12 });
  const trimGlow = new THREE.MeshStandardMaterial({
    color: trimColor,
    emissive: trimColor,
    emissiveIntensity: 0.75,
    roughness: 0.25,
  });
  const badgeMat = new THREE.MeshStandardMaterial({
    color: factionColor,
    emissive: factionColor,
    emissiveIntensity: 0.85,
    roughness: 0.25,
  });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a44c, roughness: 0.3, metalness: 0.85 });

  switch (hatType) {
    case 'tophat': {
      // Sleek tall gentleman top hat perched crisply atop the sphere head
      group.position.set(0, r * 0.84, -0.01);
      group.rotation.x = -0.08;
      group.add(makeCyl(0.32, 0.33, 0.03, 24, darkFabric, 0, 0.01, 0, 'tophat_brim'));
      group.add(makeCyl(0.21, 0.185, 0.32, 22, darkFabric, 0, 0.17, 0, 'tophat_crown'));
      group.add(makeCyl(0.198, 0.194, 0.055, 22, trimGlow, 0, 0.058, 0, 'tophat_ribbon'));
      group.add(makeBox(0.055, 0.065, 0.02, brassMat, 0.11, 0.06, 0.175, 'tophat_buckle'));
      break;
    }

    case 'beret': {
      // Tilted tactical beret with sculpted crown & glowing bastion badge
      group.position.set(0.02, r * 0.82, 0.0);
      group.rotation.z = -0.24;
      group.rotation.x = -0.08;
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 14), darkFabric);
      crown.scale.set(1.08, 0.44, 1.06);
      crown.position.set(0.03, 0.05, -0.01);
      crown.castShadow = true;
      crown.name = 'beret_crown';
      group.add(crown);
      group.add(makeCyl(0.22, 0.23, 0.045, 20, darkFabric, 0, -0.01, 0, 'beret_band'));
      const badge = makeBox(0.065, 0.065, 0.02, badgeMat, -0.1, 0.04, 0.22, 'beret_badge');
      badge.rotation.z = Math.PI * 0.25;
      group.add(badge);
      break;
    }

    case 'cap': {
      // Street tactical visor cap with forward bill and glowing seam pin
      group.position.set(0, r * 0.62, 0);
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(r * 1.03, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
        darkFabric,
      );
      dome.position.y = -0.1;
      dome.castShadow = true;
      dome.name = 'cap_dome';
      group.add(dome);
      // Curved forward visor bill (+Z)
      const visor = makeBox(0.32, 0.024, 0.22, darkFabric, 0, 0.02, 0.26, 'cap_visor');
      visor.rotation.x = 0.12;
      group.add(visor);
      group.add(makeBox(0.28, 0.018, 0.02, trimGlow, 0, 0.045, 0.24, 'cap_trim_arc'));
      group.add(makeCyl(0.022, 0.022, 0.022, 10, trimGlow, 0.22, 0.05, 0.04, 'cap_side_pin'));
      break;
    }

    case 'goggles': {
      // Forehead tactical sniper goggles strapped around sphere head with glowing dual optic lenses!
      const band = new THREE.Mesh(new THREE.TorusGeometry(r * 1.01, 0.022, 8, 28), darkFabric);
      band.rotation.x = Math.PI * 0.5;
      band.position.set(0, 0.13, 0);
      band.name = 'goggles_strap';
      group.add(band);

      // Bridge piece + twin metallic optic housings + glowing lenses
      group.add(makeBox(0.09, 0.028, 0.03, brassMat, 0, 0.145, r * 0.94, 'goggles_bridge'));
      for (const sx of [-1, 1]) {
        const yaw = sx * 0.36;
        const gx = Math.sin(yaw) * (r * 0.97);
        const gz = Math.cos(yaw) * (r * 0.97);
        const frame = makeCyl(0.062, 0.062, 0.048, 14, brassMat, gx, 0.145, gz, `goggle_frame_${sx > 0 ? 'r' : 'l'}`);
        frame.rotation.x = Math.PI * 0.5;
        frame.rotation.z = -yaw;
        group.add(frame);

        const lens = makeCyl(0.048, 0.048, 0.052, 14, trimGlow, gx, 0.145, gz, `goggle_lens_${sx > 0 ? 'r' : 'l'}`);
        lens.rotation.x = Math.PI * 0.5;
        lens.rotation.z = -yaw;
        lens.castShadow = false;
        group.add(lens);
      }
      break;
    }

    default:
      break;
  }

  return group;
}

/**
 * Modular Cone Body Outfit & Personality Accessory Factory.
 * Strictly zero arms! Every accessory hugs the cone body or trails cleanly behind it.
 * Supports: 'scarf_katana' | 'cloak_cape' | 'shoulder_mantle' | 'ammo_strap' | 'hood_ribbon'.
 */
export function createBodyAccessory(accessoryType, coneColor, trimColor, factionColor) {
  const group = new THREE.Group();
  group.name = `accessory_${accessoryType}`;
  group.userData.accessoryType = accessoryType;
  const animatedParts = [];

  const accentMat = new THREE.MeshStandardMaterial({
    color: trimColor,
    roughness: 0.55,
    metalness: 0.15,
  });
  const accentGlowMat = new THREE.MeshStandardMaterial({
    color: trimColor,
    emissive: trimColor,
    emissiveIntensity: 0.72,
    roughness: 0.25,
  });
  const clothDarkMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(coneColor).multiplyScalar(0.72),
    roughness: 0.82,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const armorMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.36,
    metalness: 0.75,
  });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a44c, roughness: 0.3, metalness: 0.85 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x2c1e16, roughness: 0.75, metalness: 0.12 });
  const factionMat = new THREE.MeshStandardMaterial({
    color: factionColor,
    emissive: factionColor,
    emissiveIntensity: 0.75,
    roughness: 0.25,
  });

  switch (accessoryType) {
    case 'scarf_katana': {
      // Layered wrapped neck scarf hugging the cone collar
      const wrap1 = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.044, 10, 22), accentMat);
      wrap1.rotation.x = Math.PI * 0.5;
      wrap1.position.set(0, 1.15, 0);
      wrap1.name = 'scarf_wrap_upper';
      group.add(wrap1);

      const wrap2 = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 10, 22), accentMat);
      wrap2.rotation.x = Math.PI * 0.5 + 0.12;
      wrap2.position.set(0, 1.09, 0.01);
      wrap2.name = 'scarf_wrap_lower';
      group.add(wrap2);

      // Two articulated wind-animated scarf tails trailing behind (-Z)
      for (const [idx, ox, len] of [[0, -0.06, 0.56], [1, 0.07, 0.44]]) {
        const tailPivot = new THREE.Group();
        tailPivot.position.set(ox, 1.11, -0.14);
        tailPivot.name = `scarf_tail_pivot_${idx}`;
        const tail = makeBox(0.095, len, 0.022, accentMat, 0, -len * 0.5, -0.05, `scarf_tail_${idx}`);
        tail.rotation.x = 0.28;
        tailPivot.add(tail);
        const tailTip = makeBox(0.095, 0.06, 0.024, accentGlowMat, 0, -len + 0.03, -0.12, `scarf_tip_${idx}`);
        tailPivot.add(tailTip);
        group.add(tailPivot);
        animatedParts.push({ pivot: tailPivot, baseRotX: 0.25, amp: 0.18, speed: 3.4 + idx * 0.7, phase: idx * 1.3 });
      }

      // Matching hip-mounted Katana `saya` scabbard strapped to left waist of cone
      const saya = createKatanaScabbard(trimColor);
      saya.position.set(-0.26, 0.54, 0.08);
      saya.rotation.set(0.32, 0.18, -0.14);
      group.add(saya);
      break;
    }

    case 'cloak_cape': {
      // Draped sniper cloak/cape wrapping rear arc of the cone + brass throat clasp!
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.032, 8, 20), clothDarkMat);
      collar.rotation.x = Math.PI * 0.5;
      collar.position.set(0, 1.15, 0);
      group.add(collar);

      // Brass clasp medallion at front throat
      group.add(makeCyl(0.038, 0.038, 0.022, 10, brassMat, 0, 1.14, 0.145, 'cape_brass_clasp'));

      // Multi-panel animated flowing cape hanging smoothly behind the cone
      const capePivot = new THREE.Group();
      capePivot.position.set(0, 1.14, -0.11);
      capePivot.name = 'cloak_cape_pivot';

      const capeGeo = new THREE.CylinderGeometry(0.15, 0.44, 0.96, 18, 1, true, Math.PI * 0.62, Math.PI * 0.76);
      const capeMesh = new THREE.Mesh(capeGeo, clothDarkMat);
      capeMesh.position.set(0, -0.49, 0.04);
      capeMesh.castShadow = true;
      capeMesh.name = 'cloak_cape_drape';
      capePivot.add(capeMesh);

      const capeTrimGeo = new THREE.CylinderGeometry(0.425, 0.445, 0.06, 18, 1, true, Math.PI * 0.62, Math.PI * 0.76);
      const capeTrim = new THREE.Mesh(capeTrimGeo, accentGlowMat);
      capeTrim.position.set(0, -0.94, 0.04);
      capePivot.add(capeTrim);

      group.add(capePivot);
      animatedParts.push({ pivot: capePivot, baseRotX: 0.08, amp: 0.09, speed: 2.6, phase: 0.2 });
      break;
    }

    case 'shoulder_mantle': {
      // Armored asymmetric collar/mantle hugging the upper cone (ZERO arm meshes!)
      const mantleGeo = new THREE.CylinderGeometry(0.12, 0.28, 0.34, 18, 1, false);
      const mantle = new THREE.Mesh(mantleGeo, armorMat);
      mantle.position.set(0, 1.0, 0);
      mantle.castShadow = true;
      mantle.name = 'mantle_collar_armor';
      group.add(mantle);

      // Asymmetric layered bastion crest plate on upper-left ridge of cone
      const crestPlate = makeBox(0.24, 0.12, 0.28, armorMat, -0.14, 1.06, 0.02, 'mantle_asymmetric_plate');
      crestPlate.rotation.z = 0.38;
      group.add(crestPlate);
      const emblem = makeBox(0.08, 0.08, 0.03, factionMat, 0, 0.96, 0.22, 'mantle_bastion_emblem');
      emblem.rotation.z = Math.PI * 0.25;
      group.add(emblem);

      // Reinforced chest trim bars
      group.add(makeCyl(0.285, 0.295, 0.045, 18, accentGlowMat, 0, 0.83, 0, 'mantle_lower_trim'));
      break;
    }

    case 'ammo_strap': {
      // Diagonal tactical bandolier hugging the exact cone taper with miniature cartridge pouches!
      const steps = 7;
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        const y = THREE.MathUtils.lerp(1.06, 0.38, t);
        const rad = getConeRadiusAtY(y) + 0.02;
        const angle = THREE.MathUtils.lerp(-0.62, 0.78, t);
        const px = Math.sin(angle) * rad;
        const pz = Math.cos(angle) * rad;

        const strapSeg = makeBox(0.085, 0.11, 0.026, leatherMat, px, y, pz, `bandolier_seg_${i}`);
        strapSeg.rotation.y = angle;
        strapSeg.rotation.z = -0.35;
        group.add(strapSeg);

        // Miniature brass cartridge pouch on alternating links
        if (i > 0 && i < steps - 1) {
          const pouch = makeBox(0.052, 0.078, 0.045, i % 2 === 0 ? brassMat : accentMat, px * 1.06, y, pz * 1.06, `ammo_pouch_${i}`);
          pouch.rotation.y = angle;
          pouch.rotation.z = -0.35;
          group.add(pouch);
        }
      }
      // Side tactical waist utility canister
      group.add(makeCyl(0.045, 0.045, 0.14, 10, accentGlowMat, 0.28, 0.42, 0.08, 'ammo_belt_canister'));
      break;
    }

    case 'hood_ribbon': {
      // High dramatic pleated collar framing the sphere head + twin wind-animated luminous ribbons!
      const highCollarGeo = new THREE.CylinderGeometry(0.22, 0.15, 0.24, 16, 1, true, Math.PI * 0.35, Math.PI * 1.3);
      const highCollar = new THREE.Mesh(highCollarGeo, clothDarkMat);
      highCollar.position.set(0, 1.24, -0.02);
      highCollar.name = 'hood_dramatic_collar';
      group.add(highCollar);

      const collarRim = new THREE.Mesh(
        new THREE.TorusGeometry(0.215, 0.016, 8, 20, Math.PI * 1.3),
        accentGlowMat,
      );
      collarRim.rotation.x = Math.PI * 0.5;
      collarRim.rotation.z = Math.PI * 0.85;
      collarRim.position.set(0, 1.35, -0.02);
      group.add(collarRim);

      // Twin long luminous ribbons fluttering gracefully behind the cone
      for (const [idx, sx] of [[0, -1], [1, 1]]) {
        const ribPivot = new THREE.Group();
        ribPivot.position.set(sx * 0.1, 1.13, -0.14);
        ribPivot.name = `hood_ribbon_pivot_${idx}`;
        const rib = makeBox(0.055, 0.72, 0.014, accentGlowMat, 0, -0.36, -0.05, `hood_ribbon_${idx}`);
        rib.rotation.x = 0.22;
        rib.rotation.z = sx * 0.12;
        ribPivot.add(rib);
        group.add(ribPivot);
        animatedParts.push({ pivot: ribPivot, baseRotX: 0.2, amp: 0.22, speed: 3.8 + idx * 0.6, phase: idx * 1.8 });
      }
      break;
    }

    default:
      break;
  }

  return { group, animatedParts };
}

/**
 * Complete Articulated Character Rig (Sphere Head + Cone Body + Eyes + Accessories + Virtual Arms + Weapon).
 */
export class CharacterRig {
  constructor(archetype, factionColorHex = 0x00d4ff, options = {}) {
    this.archetype = archetype;
    this.id = options.agentId || archetype.id;
    this.weaponType = archetype.weaponType;
    this.eyeStyle = archetype.eyeStyle || 'round';
    this.factionColorHex = factionColorHex;
    this.trimColorHex = archetype.outfit?.trimColor ?? factionColorHex;
    this.coneColorHex = archetype.outfit?.coneColor ?? 0x1e293b;

    this.state = 'idle';
    this.statePhase = 0;
    this._elapsed = 0;
    this._lastKinematics = null;

    this.solver = new VirtualArmSolver();

    // Root container positioned in world space at agent's (x, y, z) & yaw
    this.root = new THREE.Group();
    this.root.name = `character_${archetype.id}`;
    this.root.userData.archetypeId = archetype.id;
    this.root.userData.weaponType = this.weaponType;

    // Animated body pivot (for lean, pitch, yaw twist, bob without tilting ground rings)
    this.bodyPivot = new THREE.Group();
    this.bodyPivot.name = 'character_body_pivot';
    this.root.add(this.bodyPivot);

    // Track fadeable materials for smooth 'retreat' phase-out
    this._fadeMaterials = [];

    this._buildBody();
    this._buildHeadAndEyes();
    this._buildAccessories();
    this._buildWeaponsAndVFX();
    this._buildGroundTacticalRings();

    // Apply initial idle pose immediately
    this.setState('idle');
    this.update(0);
  }

  _registerFadeMat(mat) {
    this._fadeMaterials.push({ mat, baseOpacity: mat.opacity, baseTransparent: mat.transparent });
    return mat;
  }

  _buildBody() {
    const D = CHARACTER_DIMENSIONS;

    // Primary sleek Cone body (`ConeGeometry` — ZERO arm geometry!)
    const coneMat = this._registerFadeMat(
      new THREE.MeshStandardMaterial({
        color: this.coneColorHex,
        roughness: 0.62,
        metalness: 0.14,
      }),
    );
    this.coneMesh = new THREE.Mesh(new THREE.ConeGeometry(D.CONE_BOTTOM_RADIUS, D.CONE_HEIGHT, 32), coneMat);
    this.coneMesh.position.set(0, D.CONE_BASE_Y + D.CONE_HEIGHT * 0.5, 0);
    this.coneMesh.castShadow = true;
    this.coneMesh.receiveShadow = true;
    this.coneMesh.name = 'body_cone';
    this.coneMesh.userData.part = 'cone_body';
    this.bodyPivot.add(this.coneMesh);

    // Stylized layered coat hem band + luminous accent edge at bottom of cone
    const coatBandMat = this._registerFadeMat(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(this.coneColorHex).multiplyScalar(1.28),
        roughness: 0.55,
        metalness: 0.18,
      }),
    );
    const hemBand = makeCyl(D.CONE_BOTTOM_RADIUS * 0.85, D.CONE_BOTTOM_RADIUS * 1.02, 0.19, 32, coatBandMat, 0, D.CONE_BASE_Y + 0.095, 0, 'coat_hem_band');
    this.bodyPivot.add(hemBand);

    this.trimGlowMat = this._registerFadeMat(
      new THREE.MeshStandardMaterial({
        color: this.trimColorHex,
        emissive: this.trimColorHex,
        emissiveIntensity: 0.65,
        roughness: 0.25,
      }),
    );
    const hemTrim = new THREE.Mesh(new THREE.TorusGeometry(D.CONE_BOTTOM_RADIUS * 1.01, 0.016, 8, 32), this.trimGlowMat);
    hemTrim.rotation.x = Math.PI * 0.5;
    hemTrim.position.set(0, D.CONE_BASE_Y + 0.02, 0);
    hemTrim.name = 'coat_hem_trim';
    this.bodyPivot.add(hemTrim);

    // Tailored waist belt + faction buckle accent
    const waistY = D.CONE_BASE_Y + D.CONE_HEIGHT * 0.44;
    const waistR = getConeRadiusAtY(waistY) + 0.012;
    const beltMat = this._registerFadeMat(
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5, metalness: 0.45 }),
    );
    this.bodyPivot.add(makeCyl(waistR * 0.96, waistR * 1.03, 0.075, 24, beltMat, 0, waistY, 0, 'waist_belt'));

    this.factionAccentMat = this._registerFadeMat(
      new THREE.MeshStandardMaterial({
        color: this.factionColorHex,
        emissive: this.factionColorHex,
        emissiveIntensity: 0.8,
        roughness: 0.25,
      }),
    );
    this.bodyPivot.add(makeBox(0.08, 0.06, 0.03, this.factionAccentMat, 0, waistY, waistR + 0.008, 'waist_faction_buckle'));

    // Sleek neck collar ring framing the transition from Cone to Sphere Head
    const collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.022, 8, 20), this.factionAccentMat);
    collarRing.rotation.x = Math.PI * 0.5;
    collarRing.position.set(0, D.CONE_BASE_Y + D.CONE_HEIGHT - 0.04, 0);
    collarRing.name = 'neck_collar_trim';
    this.bodyPivot.add(collarRing);
  }

  _buildHeadAndEyes() {
    const D = CHARACTER_DIMENSIONS;
    this.headGroup = new THREE.Group();
    this.headGroup.name = 'head_group';
    this.headGroup.position.set(0, D.HEAD_CENTER_Y, 0);

    // Smooth, clean Sphere Head (`SphereGeometry`)
    const headMat = this._registerFadeMat(
      new THREE.MeshStandardMaterial({
        color: 0xf4f1ea,
        roughness: 0.34,
        metalness: 0.06,
      }),
    );
    this.headMesh = new THREE.Mesh(new THREE.SphereGeometry(D.HEAD_RADIUS, 32, 24), headMat);
    this.headMesh.castShadow = true;
    this.headMesh.receiveShadow = true;
    this.headMesh.name = 'head_sphere';
    this.headMesh.userData.part = 'sphere_head';
    this.headGroup.add(this.headMesh);

    // Expressive Round / Dot Eyes
    this.eyeRig = createEyeRig(this.eyeStyle, this.trimColorHex);
    this.headGroup.add(this.eyeRig.group);

    // Modular Headgear / Hat
    const hatType = this.archetype.outfit?.hat || 'none';
    this.hatGroup = createHatAccessory(hatType, this.trimColorHex, this.factionColorHex);
    this.headGroup.add(this.hatGroup);

    this.bodyPivot.add(this.headGroup);
  }

  _buildAccessories() {
    const accType = this.archetype.outfit?.accessory || 'none';
    this.accessory = createBodyAccessory(accType, this.coneColorHex, this.trimColorHex, this.factionColorHex);
    this.bodyPivot.add(this.accessory.group);
  }

  _buildWeaponsAndVFX() {
    this.weaponBundle = createWeaponModel(this.weaponType, this.trimColorHex);

    // Primary weapon mount (positioned directly by VirtualArmSolver's rightWrist!)
    this.weaponMount = new THREE.Group();
    this.weaponMount.name = 'weapon_primary_mount';
    this.weaponMount.add(this.weaponBundle.primaryMesh);
    this.bodyPivot.add(this.weaponMount);

    // Offhand weapon mount for dual weapons (`twin_daggers` driven by leftWrist!)
    this.offhandMount = null;
    if (this.weaponBundle.offhandMesh) {
      this.offhandMount = new THREE.Group();
      this.offhandMount.name = 'weapon_offhand_mount';
      this.offhandMount.add(this.weaponBundle.offhandMesh);
      this.bodyPivot.add(this.offhandMount);
    }

    // Glowing 3D Slash Ribbon(s) mounted cleanly around the combat arc plane
    if (this.weaponBundle.slashVFX) {
      this.slashVFX = this.weaponBundle.slashVFX;
      this.slashVFX.mesh.position.set(0, 0.96, 0.16);
      this.bodyPivot.add(this.slashVFX.mesh);
    }
    if (this.weaponBundle.offhandSlashVFX) {
      this.offhandSlashVFX = this.weaponBundle.offhandSlashVFX;
      this.offhandSlashVFX.mesh.position.set(0, 0.94, 0.16);
      this.bodyPivot.add(this.offhandSlashVFX.mesh);
    }

    // Metallic Parry Spark Burst at weapon clash contact point
    this.parrySparkRig = createParrySparkRig(this.trimColorHex);
    this.bodyPivot.add(this.parrySparkRig.group);
  }

  _buildGroundTacticalRings() {
    // 1. Always-on Faction Base Ring under cone base
    this.baseRingMat = new THREE.MeshBasicMaterial({
      color: this.factionColorHex,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    this.baseRing = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.48, 28), this.baseRingMat);
    this.baseRing.rotation.x = -Math.PI * 0.5;
    this.baseRing.position.y = 0.025;
    this.baseRing.name = 'faction_base_ring';
    this.root.add(this.baseRing);

    // 2. Guard Block-Ring (Arknights-style defensive position stance ring!)
    this.guardRingGroup = new THREE.Group();
    this.guardRingGroup.name = 'guard_block_ring';
    this.guardRingGroup.position.y = 0.04;
    this.guardRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outerGuard = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.65, 6), this.guardRingMat);
    outerGuard.rotation.x = -Math.PI * 0.5;
    this.guardRingGroup.add(outerGuard);
    // Forward defensive shield chevron bar
    const shieldArc = new THREE.Mesh(
      new THREE.RingGeometry(0.58, 0.74, 16, 1, -Math.PI * 0.35, Math.PI * 0.7),
      this.guardRingMat,
    );
    shieldArc.rotation.x = -Math.PI * 0.5;
    shieldArc.rotation.z = -Math.PI * 0.5;
    this.guardRingGroup.add(shieldArc);
    this.guardRingGroup.visible = false;
    this.root.add(this.guardRingGroup);

    // 3. Prepared Readiness Aura Ring (战备警戒架势)
    this.preparedRingMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.preparedRing = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.56, 24), this.preparedRingMat);
    this.preparedRing.rotation.x = -Math.PI * 0.5;
    this.preparedRing.position.y = 0.035;
    this.preparedRing.name = 'prepared_aura_ring';
    this.preparedRing.visible = false;
    this.root.add(this.preparedRing);

    // 4. Retreat Phase-Out Hologram Ring
    this.retreatRingMat = new THREE.MeshBasicMaterial({
      color: this.factionColorHex,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.retreatRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.018, 8, 24), this.retreatRingMat);
    this.retreatRing.rotation.x = Math.PI * 0.5;
    this.retreatRing.position.y = 0.2;
    this.retreatRing.name = 'retreat_phase_ring';
    this.retreatRing.visible = false;
    this.root.add(this.retreatRing);
  }

  /**
   * Switch character facial expression explicitly ('idle' | 'battle' | 'prepared' | 'shocked').
   */
  setExpression(expr) {
    this.eyeRig.setExpression(expr);
  }

  /**
   * Update faction color dynamically (e.g., player slot reassignment or team indicator).
   */
  setFactionColor(colorHex) {
    this.factionColorHex = colorHex;
    this.factionAccentMat.color.setHex(colorHex);
    this.factionAccentMat.emissive.setHex(colorHex);
    this.baseRingMat.color.setHex(colorHex);
    this.retreatRingMat.color.setHex(colorHex);
  }

  /**
   * Set active combat/locomotion animation state.
   */
  setState(animState, opts = {}) {
    const next = COMBAT_ANIM_STATES.includes(animState) ? animState : 'idle';
    if (next !== this.state || opts.resetPhase) {
      this.state = next;
      this.statePhase = opts.phase ?? 0;
    } else if (typeof opts.phase === 'number') {
      this.statePhase = opts.phase;
    }

    // Sync default expression cleanly with combat state (can be overridden by `opts.expression`)
    if (opts.expression) {
      this.setExpression(opts.expression);
    } else if (next === 'hit_recoil') {
      this.setExpression('shocked');
    } else if (next === 'prepared') {
      this.setExpression('prepared');
    } else if (next === 'guard' || next === 'clash_windup' || next === 'clash_strike' || next === 'clash_parry') {
      this.setExpression('battle');
    } else {
      this.setExpression('idle');
    }
  }

  /**
   * Aim and length-fit the firearm tracer beam to strike a specific world target position.
   */
  triggerTracerTo(worldTargetPos) {
    const fvfx = this.weaponBundle.firearmVFX;
    if (!fvfx || !worldTargetPos) return;
    const dist = this.root.position.distanceTo(worldTargetPos);
    const len = THREE.MathUtils.clamp(dist, 1.5, 36.0);
    fvfx.tracer.scale.set(1, len / fvfx.baseTracerLen, 1);
    fvfx.tracer.position.z = len * 0.5 + 0.1;
  }

  /**
   * Step virtual arm kinematics, weapon arcs, VFX, cloth physics, and tactical ground indicators.
   */
  update(dt = 0.016, explicitPhase = null) {
    this._elapsed += dt;
    if (typeof explicitPhase === 'number' && Number.isFinite(explicitPhase)) {
      this.statePhase = explicitPhase;
    } else {
      // One-shot clash/recoil/retreat phases progress cleanly once and hold at peak/follow-through
      // instead of snapping awkwardly back to frame 0!
      const isOneShot =
        this.state === 'clash_strike' ||
        this.state === 'clash_parry' ||
        this.state === 'clash_windup' ||
        this.state === 'hit_recoil' ||
        this.state === 'retreat';
      const speed =
        this.state === 'clash_strike' || this.state === 'clash_parry'
          ? 2.8
          : this.state === 'clash_windup' || this.state === 'hit_recoil'
            ? 2.4
            : this.state === 'retreat'
              ? 1.5
              : 1.0;
      this.statePhase += dt * speed;
      if (isOneShot && this.statePhase > 0.999) {
        this.statePhase = 0.999;
      }
    }

    // 1. Solve simulated invisible Left & Right arms + weapon transforms
    const kin = this.solver.computeVirtualHands(this.state, this.statePhase, this.weaponType);
    this._lastKinematics = kin;

    // 2. Apply torso pitch/yaw/roll/bob & weapon transforms with smooth pose damping during live play
    const useSmooth = explicitPhase === null && dt > 0 && this._hasPoseInit;
    const blend = useSmooth ? 1 - Math.exp(-dt * 24) : 1;
    this._hasPoseInit = true;

    this.bodyPivot.position.y += (kin.bodyTilt.bobY - this.bodyPivot.position.y) * blend;
    this.bodyPivot.rotation.x += (kin.bodyTilt.pitch - this.bodyPivot.rotation.x) * blend;
    this.bodyPivot.rotation.y += (kin.bodyTilt.yaw - this.bodyPivot.rotation.y) * blend;
    this.bodyPivot.rotation.z += (kin.bodyTilt.roll - this.bodyPivot.rotation.z) * blend;

    // Subtle expressive head counter-stabilization so eyes stay engaged with opponent!
    this.headGroup.rotation.set(
      -this.bodyPivot.rotation.x * 0.45,
      -this.bodyPivot.rotation.y * 0.55,
      -this.bodyPivot.rotation.z * 0.5,
    );

    // 3. Apply virtual wrist transforms to primary (and optional offhand) weapon mounts
    if (blend >= 0.999) {
      this.weaponMount.position.copy(kin.weaponPos);
      this.weaponMount.quaternion.copy(kin.weaponQuat);
      if (this.offhandMount) {
        this.offhandMount.position.copy(kin.offhandPos);
        this.offhandMount.quaternion.copy(kin.offhandQuat);
      }
    } else {
      this.weaponMount.position.lerp(kin.weaponPos, blend);
      this.weaponMount.quaternion.slerp(kin.weaponQuat, blend);
      if (this.offhandMount) {
        this.offhandMount.position.lerp(kin.offhandPos, blend);
        this.offhandMount.quaternion.slerp(kin.offhandQuat, blend);
      }
    }

    // 4. Drive melee Slash Ribbon VFX
    const fx = kin.fxState;
    if (this.slashVFX) {
      const active = fx.slashIntensity > 0.02;
      this.slashVFX.mesh.visible = active;
      this.slashVFX.mat.opacity = fx.slashIntensity * 0.85;
      this.slashVFX.mesh.rotation.z = fx.slashSweep * 0.7;
    }
    if (this.offhandSlashVFX) {
      const active = fx.slashIntensity > 0.02;
      this.offhandSlashVFX.mesh.visible = active;
      this.offhandSlashVFX.mat.opacity = fx.slashIntensity * 0.8;
      this.offhandSlashVFX.mesh.rotation.z = -fx.slashSweep * 0.7;
    }

    // 5. Drive firearm Muzzle Flash & Electromagnetic Tracer Beam
    const fvfx = this.weaponBundle.firearmVFX;
    if (fvfx) {
      const active = fx.muzzleIntensity > 0.02 || fx.tracerIntensity > 0.02;
      fvfx.group.visible = active;
      fvfx.flashMat.opacity = fx.muzzleIntensity;
      fvfx.tracerMat.opacity = fx.tracerIntensity * 0.92;
      if (active) {
        const s = 0.75 + fx.muzzleIntensity * 0.65;
        fvfx.group.scale.set(s, s, 1);
      }
    }

    // 6. Drive metallic Parry Spark Burst at contact point
    if (this.parrySparkRig) {
      const active = fx.parrySparkIntensity > 0.02;
      this.parrySparkRig.group.visible = active;
      if (active) {
        this.parrySparkRig.group.position.copy(fx.parryContactPos);
        this.parrySparkRig.sparkMat.opacity = fx.parrySparkIntensity;
        this.parrySparkRig.ringMat.opacity = fx.parrySparkIntensity * 0.85;
        const s = 0.65 + (1 - fx.parrySparkIntensity) * 0.85;
        this.parrySparkRig.group.scale.setScalar(s);
        this.parrySparkRig.group.rotation.z = this._elapsed * 9.0;
      }
    }

    // 7. Drive Guard Block-Ring & Prepared Aura Ring
    this.guardRingGroup.visible = fx.guardRingIntensity > 0.02;
    this.guardRingMat.opacity = fx.guardRingIntensity * (0.68 + Math.sin(this._elapsed * 4.0) * 0.15);

    this.preparedRing.visible = fx.preparedAuraIntensity > 0.02;
    this.preparedRingMat.opacity = fx.preparedAuraIntensity * (0.65 + Math.sin(this._elapsed * 5.0) * 0.2);
    if (this.preparedRing.visible) {
      this.preparedRing.rotation.z = this._elapsed * 1.8;
    }

    // 8. Drive Retreat tactical withdrawal holographic phase-out effect
    const retreatAlpha = fx.retreatOpacity;
    const isRetreating = this.state === 'retreat';
    this.retreatRing.visible = isRetreating;
    if (isRetreating) {
      this.retreatRingMat.opacity = 0.85;
      this.retreatRing.position.y = 0.15 + ((this.statePhase * 1.4) % 1.45);
    }
    for (const entry of this._fadeMaterials) {
      if (isRetreating) {
        entry.mat.transparent = true;
        entry.mat.opacity = entry.baseOpacity * retreatAlpha;
      } else {
        entry.mat.transparent = entry.baseTransparent;
        entry.mat.opacity = entry.baseOpacity;
      }
    }

    // 9. Gentle cloth/scarf/cape/ribbon wind & motion animation
    const moveBoost = this.state === 'move' ? 2.2 : this.state === 'clash_strike' ? 2.6 : 1.0;
    for (const ap of this.accessory.animatedParts) {
      ap.pivot.rotation.x =
        ap.baseRotX +
        (this.state === 'move' ? 0.24 : 0) +
        Math.sin(this._elapsed * ap.speed * moveBoost + ap.phase) * ap.amp;
    }

    return kin;
  }

  getLastKinematics() {
    return this._lastKinematics;
  }

  /**
   * Inspect strict weapon-to-cone clearance and mesh inventory (used for verification & debugging).
   */
  getClearanceReport() {
    const kin = this._lastKinematics || this.update(0);
    const primaryRadialDist = Math.hypot(kin.weaponPos.x, kin.weaponPos.z);
    const offhandRadialDist = this.offhandMount ? Math.hypot(kin.offhandPos.x, kin.offhandPos.z) : null;
    const coneRadiusAtWeaponY = getConeRadiusAtY(kin.weaponPos.y);
    const headCenter = new THREE.Vector3(0, CHARACTER_DIMENSIONS.HEAD_CENTER_Y, 0);
    const distToHead = kin.weaponPos.distanceTo(headCenter);

    return {
      state: this.state,
      weaponType: this.weaponType,
      primaryRadialDist,
      offhandRadialDist,
      coneRadiusAtWeaponY,
      distToHead,
      clearsConeStrict: primaryRadialDist > 0.42 && (offhandRadialDist === null || offhandRadialDist > 0.42),
      clearsHeadStrict: distToHead > CHARACTER_DIMENSIONS.HEAD_RADIUS + 0.15,
      withinCollisionRadius: primaryRadialDist <= SIM_CONFIG.AGENT_COLLISION_RADIUS,
    };
  }
}

/**
 * Factory assembling a complete CharacterRig from an archetype object or archetype ID in `AGENT_ARCHETYPES`.
 */
export function createCharacterModel(archetypeOrId, factionColorHex = 0x00d4ff, options = {}) {
  const archetype =
    typeof archetypeOrId === 'string'
      ? AGENT_ARCHETYPES.find((a) => a.id === archetypeOrId)
      : archetypeOrId;

  if (!archetype) {
    throw new Error(`Unknown character archetype: ${String(archetypeOrId)}`);
  }

  return new CharacterRig(archetype, factionColorHex, options);
}

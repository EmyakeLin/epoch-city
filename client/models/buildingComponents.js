/**
 * Epoch City — Modular Building Component Library & Recipe Assembler (`client/models/buildingComponents.js`).
 *
 * ZERO hardcoded building meshes: every building in `CITY_MAP_BLUEPRINT.buildings` is dynamically
 * assembled purely from reusable architectural component factories:
 *   - createStairwellModule
 *   - createElevatorModule
 *   - createFloorSlabModule (with true geometric core cutouts)
 *   - createFacadeWallModule (with day/night window illumination & cutaway tagging)
 *   - createRoomModule (all 9 MODULE_TYPES room interiors)
 *   - createRoofModule (with sniper parapet option & faction beacon)
 *   - ModularBuildingInstance / assembleBuildingFromRecipe
 */

import * as THREE from 'three';
import {
  SIM_CONFIG,
  MODULE_TYPES,
  getFloorY,
  getCoreLocalOffset,
  getRoomWorldCenter,
} from '../../shared/spec.js';
import {
  createProceduralTextureSet,
  createSharedBuildingMaterials,
  getZoneArchitecturalStyle,
  getFactionColorHex,
  createSignTexture,
} from './sharedMaterials.js';

export const CORE_FOOTPRINT = 2.8;
export const BUILDING_FLOOR_SURFACE_OFFSET = 0.06;
const SLAB_THICKNESS = 0.24;
const WALL_THICKNESS = 0.18;

/**
 * Helper to create a positioned BoxGeometry mesh concisely.
 */
function makeBox(w, h, d, mat, x = 0, y = 0, z = 0, name = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (name) mesh.name = name;
  return mesh;
}

/**
 * Helper to create a positioned CylinderGeometry mesh concisely.
 */
function makeCyl(rTop, rBot, h, segs, mat, x = 0, y = 0, z = 0, name = '') {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (name) mesh.name = name;
  return mesh;
}

/**
 * 1. INDEPENDENT MODULAR COMPONENT: Switchback Stairwell Core
 * Builds stepped switchback flights, mid-flight landings, steel handrails, enclosure walls,
 * and interior safety lights spanning `floorCount` floors (local Y = 0 at floor 0 surface).
 */
export function createStairwellModule(floorCount, style = {}) {
  const fh = SIM_CONFIG.FLOOR_HEIGHT;
  const size = CORE_FOOTPRINT;
  const half = size * 0.5;
  const baseOffsetY = style.slabTopOffset ?? BUILDING_FLOOR_SURFACE_OFFSET;
  const totalHeight = Math.max(1, floorCount) * fh;
  const group = new THREE.Group();
  group.name = 'module_stairwell';
  group.userData.moduleType = MODULE_TYPES.STAIRWELL;

  const concreteMat = new THREE.MeshStandardMaterial({
    color: style.slabColor ?? 0xdad7cf,
    roughness: 0.82,
    metalness: 0.06,
  });
  const treadMat = new THREE.MeshStandardMaterial({
    color: 0x8492a6,
    roughness: 0.68,
    metalness: 0.22,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: style.frameColor ?? 0x4a5a6e,
    roughness: 0.40,
    metalness: 0.46,
  });
  const safetyLightMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.65,
    roughness: 0.25,
  });

  const nightMaterials = [
    { mat: safetyLightMat, dayEmissive: 0.35, nightEmissive: 1.5 },
  ];

  // Corner steel structural posts running the entire shaft height above floor-0 slab
  const postOffset = half - 0.12;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      group.add(
        makeBox(0.14, totalHeight, 0.14, steelMat, sx * postOffset, baseOffsetY + totalHeight * 0.5, sz * postOffset, 'stair_post'),
      );
    }
  }

  // Semi-open architectural enclosure back wall (leaving interior doorway clear)
  const backWall = makeBox(size, totalHeight, 0.1, concreteMat, 0, baseOffsetY + totalHeight * 0.5, -half + 0.05, 'stair_back_wall');
  group.add(backWall);

  // Side transparent-ish safety rails/slats per floor so cutaway view reveals the stairs clearly
  const flightsCount = Math.max(1, floorCount - 1);
  const stepsPerHalfFlight = 6;
  const halfRise = fh * 0.5;
  const runLength = Math.max(1.0, size - 1.62); // cleanly spans strictly between front & mid landings (0 overlap!)
  const stepRise = halfRise / stepsPerHalfFlight;
  const stepRun = runLength / stepsPerHalfFlight;
  const flightWidth = (size - 0.42) * 0.5;

  for (let f = 0; f < floorCount; f++) {
    const baseY = f * fh + baseOffsetY;

    // Floor entry landing strip on +Z side:
    // On f===0 sit as a crisp 16mm threshold plate ON TOP of the solid ground slab (zero coplanar overlap!);
    // On upper floors sit flush inside the open slab cutout.
    if (f === 0) {
      group.add(makeBox(size - 0.2, 0.016, 0.72, treadMat, 0, baseY + 0.008, half - 0.42, 'stair_landing_f0'));
    } else {
      group.add(makeBox(size - 0.2, 0.14, 0.72, concreteMat, 0, baseY - 0.07, half - 0.42, `stair_landing_f${f}`));
    }

    // Interior warm safety wall light strip on back wall
    const lightStrip = makeBox(0.85, 0.1, 0.06, safetyLightMat, 0, baseY + fh * 0.68, -half + 0.13, `stair_light_f${f}`);
    lightStrip.castShadow = false;
    group.add(lightStrip);

    // Side waist-high enclosure guard rail on each floor
    group.add(makeBox(0.08, 0.95, size - 0.24, steelMat, -half + 0.06, baseY + 0.48, 0, `stair_wall_l_f${f}`));
    group.add(makeBox(0.08, 0.95, size - 0.24, steelMat, half - 0.06, baseY + 0.48, 0, `stair_wall_r_f${f}`));

    if (f < flightsCount) {
      // Mid-flight switchback landing on -Z side
      const midY = baseY + halfRise;
      group.add(makeBox(size - 0.2, 0.14, 0.72, concreteMat, 0, midY - 0.07, -half + 0.44, `stair_mid_landing_f${f}`));

      // Lower half-flight: rises from +Z toward -Z on the left (-X) lane strictly between landings
      const leftLaneX = -flightWidth * 0.5 - 0.06;
      const startZ1 = runLength * 0.5;
      for (let s = 0; s < stepsPerHalfFlight; s++) {
        const sy = baseY + (s + 0.5) * stepRise;
        const sz = startZ1 - (s + 0.5) * stepRun;
        group.add(makeBox(flightWidth, stepRise, stepRun, treadMat, leftLaneX, sy, sz, `stair_step_a_${f}_${s}`));
      }

      // Upper half-flight: switches back from -Z toward +Z on the right (+X) lane strictly between landings
      const rightLaneX = flightWidth * 0.5 + 0.06;
      const startZ2 = -runLength * 0.5;
      for (let s = 0; s < stepsPerHalfFlight; s++) {
        const sy = midY + (s + 0.5) * stepRise;
        const sz = startZ2 + (s + 0.5) * stepRun;
        group.add(makeBox(flightWidth, stepRise, stepRun, treadMat, rightLaneX, sy, sz, `stair_step_b_${f}_${s}`));
      }

      // Central sloped steel handrails for lower & upper flights
      const slopeLen = Math.hypot(runLength, halfRise);
      const slopePitch = Math.atan2(halfRise, runLength);

      const railLower = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, slopeLen), steelMat);
      railLower.position.set(-0.06, baseY + halfRise * 0.5 + 0.82, 0);
      railLower.rotation.x = slopePitch;
      railLower.name = `stair_handrail_a_${f}`;
      group.add(railLower);

      const railUpper = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, slopeLen), steelMat);
      railUpper.position.set(0.06, midY + halfRise * 0.5 + 0.82, 0);
      railUpper.rotation.x = -slopePitch;
      railUpper.name = `stair_handrail_b_${f}`;
      group.add(railUpper);

      // Vertical balusters connecting flights to handrails
      for (const bz of [-0.65, 0, 0.65]) {
        const t = (half - 0.78 - bz) / runLength;
        const clampedT = Math.max(0.1, Math.min(0.9, t));
        group.add(makeCyl(0.02, 0.02, 0.82, 6, steelMat, -0.06, baseY + clampedT * halfRise + 0.41, bz, 'baluster'));
        group.add(makeCyl(0.02, 0.02, 0.82, 6, steelMat, 0.06, midY + (1 - clampedT) * halfRise + 0.41, bz, 'baluster'));
      }
    }
  }

  // Rotate stairwell portal to face toward the building interior when corner is provided
  if (style.corner === 'sw' || style.corner === 'se') {
    group.rotation.y = Math.PI;
  }

  return {
    group,
    nightMaterials,
    meta: {
      moduleType: MODULE_TYPES.STAIRWELL,
      floorCount,
      footprint: size,
      totalHeight,
    },
  };
}

/**
 * 2. INDEPENDENT MODULAR COMPONENT: Vertical Glass & Steel Elevator Core
 * Includes guide rails, tinted glass shaft, illuminated landing doors per floor, and animated cab.
 */
export function createElevatorModule(floorCount, style = {}) {
  const fh = SIM_CONFIG.FLOOR_HEIGHT;
  const size = CORE_FOOTPRINT;
  const half = size * 0.5;
  const baseOffsetY = style.slabTopOffset ?? BUILDING_FLOOR_SURFACE_OFFSET;
  const totalHeight = Math.max(1, floorCount) * fh;
  const group = new THREE.Group();
  group.name = 'module_elevator';
  group.userData.moduleType = MODULE_TYPES.ELEVATOR;

  const railMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.32,
    metalness: 0.54,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: style.frameColor ?? 0x4a5a6e,
    roughness: 0.42,
    metalness: 0.48,
  });
  const shaftGlassMat = new THREE.MeshStandardMaterial({
    color: style.glassColor ?? 0x9bd0fc,
    roughness: 0.14,
    metalness: 0.22,
    transparent: true,
    opacity: 0.30,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    color: 0x9aa8b8,
    roughness: 0.34,
    metalness: 0.46,
  });
  const doorGlowMat = new THREE.MeshStandardMaterial({
    color: style.accentNeon ?? 0x38bdf8,
    emissive: style.accentNeon ?? 0x38bdf8,
    emissiveIntensity: 0.75,
    roughness: 0.22,
  });
  const cabGlowMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: style.accentNeon ?? 0x38bdf8,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });

  const nightMaterials = [
    { mat: doorGlowMat, dayEmissive: 0.4, nightEmissive: 1.6 },
    { mat: cabGlowMat, dayEmissive: 0.55, nightEmissive: 1.8 },
  ];

  // 4 full-height structural shaft corner columns
  const cOff = half - 0.11;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      group.add(makeBox(0.14, totalHeight, 0.14, frameMat, sx * cOff, baseOffsetY + totalHeight * 0.5, sz * cOff, 'elev_column'));
    }
  }

  // Twin vertical precision steel guide rails + rear counterweight track
  group.add(makeBox(0.08, totalHeight, 0.1, railMat, -half + 0.22, baseOffsetY + totalHeight * 0.5, 0, 'elev_rail_l'));
  group.add(makeBox(0.08, totalHeight, 0.1, railMat, half - 0.22, baseOffsetY + totalHeight * 0.5, 0, 'elev_rail_r'));
  group.add(makeBox(0.24, totalHeight, 0.06, railMat, 0, baseOffsetY + totalHeight * 0.5, -half + 0.18, 'elev_counterweight_track'));

  // Tinted glass shaft walls on 3 sides (back, left, right)
  const glassBack = makeBox(size - 0.26, totalHeight, 0.05, shaftGlassMat, 0, baseOffsetY + totalHeight * 0.5, -half + 0.08, 'elev_glass_back');
  const glassLeft = makeBox(0.05, totalHeight, size - 0.26, shaftGlassMat, -half + 0.08, baseOffsetY + totalHeight * 0.5, 0, 'elev_glass_l');
  const glassRight = makeBox(0.05, totalHeight, size - 0.26, shaftGlassMat, half - 0.08, baseOffsetY + totalHeight * 0.5, 0, 'elev_glass_r');
  glassBack.castShadow = false;
  glassLeft.castShadow = false;
  glassRight.castShadow = false;
  group.add(glassBack, glassLeft, glassRight);

  // Illuminated landing doors & floor indicator bar at every floor (+Z front face)
  const doorLights = [];
  for (let f = 0; f < floorCount; f++) {
    const fy = f * fh + baseOffsetY;
    // Transom & perimeter door frame
    group.add(makeBox(size - 0.18, 0.18, 0.14, frameMat, 0, fy + 2.48, half - 0.08, `elev_header_f${f}`));
    // Twin sliding metallic doors (semi-recessed)
    group.add(makeBox(0.84, 2.34, 0.07, doorMat, -0.44, fy + 1.18, half - 0.09, `elev_door_l_f${f}`));
    group.add(makeBox(0.84, 2.34, 0.07, doorMat, 0.44, fy + 1.18, half - 0.09, `elev_door_r_f${f}`));
    // Glowing floor indicator bar above landing doors
    const indicator = makeBox(1.1, 0.1, 0.07, doorGlowMat, 0, fy + 2.66, half - 0.04, `elev_indicator_f${f}`);
    indicator.castShadow = false;
    group.add(indicator);
    doorLights.push(indicator);
    // Side call button strip
    group.add(makeBox(0.1, 0.36, 0.06, doorGlowMat, half - 0.28, fy + 1.25, half - 0.04, `elev_call_f${f}`));
  }

  // Animated glowing elevator cab
  const cab = new THREE.Group();
  cab.name = 'elev_cab';
  const cabW = size - 0.62;
  const cabD = size - 0.62;
  const cabH = 2.45;
  cab.add(makeBox(cabW, 0.14, cabD, frameMat, 0, 0.07, 0, 'elev_cab_floor'));
  cab.add(makeBox(cabW, 0.16, cabD, frameMat, 0, cabH - 0.08, 0, 'elev_cab_roof'));
  cab.add(makeBox(cabW - 0.16, 0.08, cabD - 0.16, cabGlowMat, 0, cabH - 0.2, 0, 'elev_cab_ceiling_light'));
  cab.add(makeBox(cabW - 0.08, cabH - 0.3, 0.06, shaftGlassMat, 0, cabH * 0.5, -cabD * 0.5 + 0.04, 'elev_cab_back'));
  // Glowing vertical accent corner bars inside the cab so movement is unmistakable
  for (const sx of [-1, 1]) {
    const bar = makeBox(0.06, cabH - 0.36, 0.06, cabGlowMat, sx * (cabW * 0.5 - 0.08), cabH * 0.5, cabD * 0.5 - 0.08, 'elev_cab_accent');
    bar.castShadow = false;
    cab.add(bar);
  }
  cab.position.set(0, baseOffsetY + 0.05, 0);
  group.add(cab);

  // Rooftop elevator hoist motor housing (sits cleanly atop roof deck at baseOffsetY + totalHeight + 0.24)
  group.add(makeBox(size * 0.72, 0.55, size * 0.72, frameMat, 0, baseOffsetY + totalHeight + 0.24 + 0.275, 0, 'elev_motor_cap'));

  if (style.corner === 'sw' || style.corner === 'se') {
    group.rotation.y = Math.PI;
  }

  return {
    group,
    cab,
    doorLights,
    floorCount,
    nightMaterials,
    meta: {
      moduleType: MODULE_TYPES.ELEVATOR,
      floorCount,
      footprint: size,
      totalHeight,
    },
  };
}

/**
 * 3. INDEPENDENT MODULAR COMPONENT: Structural Floor Slab with REAL Core Cutouts
 * Partitions the rectangular floor footprint around every `{ x, z, w, d }` cutout rect so
 * stairwells and elevator shafts pass straight through real open holes!
 */
export function createFloorSlabModule(width, depth, coreCutouts = [], style = {}) {
  const group = new THREE.Group();
  group.name = 'module_floor_slab';

  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const fh = SIM_CONFIG.FLOOR_HEIGHT;
  const topY = style.slabTopOffset ?? BUILDING_FLOOR_SURFACE_OFFSET;
  const slabThickness = style.slabThickness ?? SLAB_THICKNESS;

  const slabMat = new THREE.MeshStandardMaterial({
    color: style.slabColor ?? 0xdad7cf,
    map: style.floorTexture || null,
    roughness: 0.76,
    metalness: 0.08,
  });
  const beamMat = new THREE.MeshStandardMaterial({
    color: style.frameColor ?? 0x4a5a6e,
    roughness: 0.46,
    metalness: 0.42,
  });

  // Normalize cutouts to [minX, maxX, minZ, maxZ] clamped within slab bounds
  const rects = (coreCutouts || []).map((c) => {
    const cw = (c.w ?? CORE_FOOTPRINT) * 0.5;
    const cd = (c.d ?? CORE_FOOTPRINT) * 0.5;
    return {
      minX: Math.max(-halfW, c.x - cw),
      maxX: Math.min(halfW, c.x + cw),
      minZ: Math.max(-halfD, c.z - cd),
      maxZ: Math.min(halfD, c.z + cd),
    };
  });

  // Exact 2D rectilinear subdivision around cutouts
  const xCoords = new Set([-halfW, halfW]);
  const zCoords = new Set([-halfD, halfD]);
  for (const r of rects) {
    xCoords.add(r.minX);
    xCoords.add(r.maxX);
    zCoords.add(r.minZ);
    zCoords.add(r.maxZ);
  }
  const xs = [...xCoords].sort((a, b) => a - b);
  const zs = [...zCoords].sort((a, b) => a - b);

  let solidCells = 0;
  let cutoutCells = 0;
  for (let ix = 0; ix < xs.length - 1; ix++) {
    const x0 = xs[ix];
    const x1 = xs[ix + 1];
    const cw = x1 - x0;
    if (cw < 0.04) continue;
    const cx = (x0 + x1) * 0.5;

    for (let iz = 0; iz < zs.length - 1; iz++) {
      const z0 = zs[iz];
      const z1 = zs[iz + 1];
      const cd = z1 - z0;
      if (cd < 0.04) continue;
      const cz = (z0 + z1) * 0.5;

      const insideCutout = rects.some(
        (r) => cx > r.minX + 0.01 && cx < r.maxX - 0.01 && cz > r.minZ + 0.01 && cz < r.maxZ - 0.01,
      );
      if (insideCutout) {
        cutoutCells++;
        continue;
      }

      // Top walking surface rests cleanly at local Y = topY (e.g. world 0.310 on floor 0!)
      const piece = makeBox(cw, slabThickness, cd, slabMat, cx, topY - slabThickness * 0.5, cz, `slab_cell_${ix}_${iz}`);
      piece.userData.isBuildingFloorSlab = true;
      group.add(piece);
      solidCells++;
    }
  }

  // Structural perimeter fascia beams mounted flush OUTSIDE the slab edge (zero coplanar overlap with slab or corners!)
  const beamH = Math.min(0.22, slabThickness);
  const beamT = 0.12;
  const beamTopY = topY - 0.012; // 12mm architectural reveal below slab walking surface
  const beamCy = beamTopY - beamH * 0.5;
  group.add(makeBox(width, beamH, beamT, beamMat, 0, beamCy, -halfD - beamT * 0.5, 'beam_north'));
  group.add(makeBox(width, beamH, beamT, beamMat, 0, beamCy, halfD + beamT * 0.5, 'beam_south'));
  group.add(makeBox(beamT, beamH, depth, beamMat, -halfW - beamT * 0.5, beamCy, 0, 'beam_west'));
  group.add(makeBox(beamT, beamH, depth, beamMat, halfW + beamT * 0.5, beamCy, 0, 'beam_east'));

  // 4 Structural corner columns rising cleanly from topY up to underside of upper slab
  const colSize = 0.34;
  const colH = fh - SLAB_THICKNESS;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      group.add(
        makeBox(
          colSize,
          colH,
          colSize,
          beamMat,
          sx * (halfW - colSize * 0.5),
          topY + colH * 0.5,
          sz * (halfD - colSize * 0.5),
          'slab_corner_col',
        ),
      );
    }
  }

  // Cutout safety curb borders around stairwell/elevator openings (strictly non-overlapping at corners!)
  for (const r of rects) {
    const rw = r.maxX - r.minX;
    const rd = r.maxZ - r.minZ;
    const rx = (r.minX + r.maxX) * 0.5;
    const rz = (r.minZ + r.maxZ) * 0.5;
    group.add(makeBox(rw, 0.04, 0.08, beamMat, rx, topY + 0.02, r.minZ - 0.04, 'cutout_trim_n'));
    group.add(makeBox(rw, 0.04, 0.08, beamMat, rx, topY + 0.02, r.maxZ + 0.04, 'cutout_trim_s'));
    group.add(makeBox(0.08, 0.04, rd, beamMat, r.minX - 0.04, topY + 0.02, rz, 'cutout_trim_w'));
    group.add(makeBox(0.08, 0.04, rd, beamMat, r.maxX + 0.04, topY + 0.02, rz, 'cutout_trim_e'));
  }

  return {
    group,
    meta: {
      width,
      depth,
      cutoutCount: rects.length,
      solidCells,
      cutoutCells,
    },
  };
}

/**
 * 4. INDEPENDENT MODULAR COMPONENT: Facade Curtain Wall Module
 * Supports entrance ground portals, sniper deck embrasures, industrial/blackmarket motifs,
 * clean cutaway hiding by side, and smooth day/night window illumination.
 */
export function createFacadeWallModule(side, width, height, floorType = 'standard', style = {}) {
  const group = new THREE.Group();
  group.name = `module_facade_${side}_${floorType}`;
  group.userData.facadeSide = side;
  group.userData.floorType = floorType;

  const spandrelMat = new THREE.MeshStandardMaterial({
    color: style.wallColor ?? 0xd0d9e3,
    map: style.concreteTexture || null,
    roughness: 0.74,
    metalness: 0.10,
  });
  const mullionMat = new THREE.MeshStandardMaterial({
    color: style.frameColor ?? 0x4a5a6e,
    roughness: 0.42,
    metalness: 0.44,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    color: style.glassColor ?? 0x9bd0fc,
    emissive: style.windowGlowColor ?? 0xffe8a3,
    emissiveIntensity: 0.05,
    roughness: 0.14,
    metalness: 0.22,
    transparent: true,
    opacity: 0.52,
  });
  const trimNeonMat = new THREE.MeshStandardMaterial({
    color: style.accentNeon ?? 0x38bdf8,
    emissive: style.accentNeon ?? 0x38bdf8,
    emissiveIntensity: 0.35,
    roughness: 0.22,
  });

  const nightMaterials = [
    { mat: windowMat, dayEmissive: 0.04, nightEmissive: 0.88, dayOpacity: 0.44, nightOpacity: 0.78 },
    { mat: trimNeonMat, dayEmissive: 0.22, nightEmissive: 1.45 },
  ];
  const windowMeshes = [];

  // Build in local XY plane (width along X, height along Y [0..height], thin along Z)
  const isEntrance = floorType === 'entrance';
  const isSniper = floorType === MODULE_TYPES.ROOM_SNIPER_DECK || floorType === 'sniper';
  const isBlackMarket = floorType === MODULE_TYPES.ROOM_BLACKMARKET || style.facadeStyle === 'clandestine';
  const isWorkshop = floorType === MODULE_TYPES.ROOM_WORKSHOP || style.facadeStyle === 'industrial';

  const topSpandrelH = isSniper ? 0.55 : 0.65;
  const botSpandrelH = isEntrance ? 0.0 : isSniper ? 1.15 : 0.85;

  // Top lintel spandrel beam
  group.add(makeBox(width, topSpandrelH, WALL_THICKNESS, spandrelMat, 0, height - topSpandrelH * 0.5, 0, 'facade_top_spandrel'));

  if (isEntrance) {
    // Wide framed glass entrance portal in center + side showcase windows
    const doorW = Math.min(3.4, width * 0.32);
    const doorH = 2.85;
    const sideW = Math.max(0.8, (width - doorW) * 0.5);

    // Side concrete piers + storefront glass
    for (const sx of [-1, 1]) {
      const cx = sx * (doorW * 0.5 + sideW * 0.5);
      group.add(makeBox(sideW, 0.72, WALL_THICKNESS, spandrelMat, cx, 0.36, 0, 'entrance_base'));
      const winH = height - topSpandrelH - 0.72;
      const pane = makeBox(sideW - 0.24, winH, 0.06, windowMat, cx, 0.72 + winH * 0.5, 0, 'entrance_window');
      pane.castShadow = false;
      group.add(pane);
      windowMeshes.push(pane);
    }

    // Entrance portal header frame + cantilevered glowing canopy awning
    group.add(makeBox(doorW + 0.3, 0.24, WALL_THICKNESS + 0.14, mullionMat, 0, doorH + 0.12, 0.06, 'entrance_header'));
    group.add(makeBox(0.16, doorH, WALL_THICKNESS + 0.06, mullionMat, -doorW * 0.5, doorH * 0.5, 0, 'entrance_jamb_l'));
    group.add(makeBox(0.16, doorH, WALL_THICKNESS + 0.06, mullionMat, doorW * 0.5, doorH * 0.5, 0, 'entrance_jamb_r'));
    group.add(makeBox(doorW + 0.9, 0.14, 1.35, mullionMat, 0, doorH + 0.34, 0.72, 'entrance_canopy'));
    const canopyGlow = makeBox(doorW + 0.7, 0.08, 0.08, trimNeonMat, 0, doorH + 0.34, 1.4, 'entrance_canopy_glow');
    canopyGlow.castShadow = false;
    group.add(canopyGlow);
  } else if (isSniper) {
    // Armored breastwork parapet + wide open tactical firing embrasure slot (no obstructing glass!)
    group.add(makeBox(width, botSpandrelH, WALL_THICKNESS + 0.08, spandrelMat, 0, botSpandrelH * 0.5, 0, 'sniper_breastwork'));
    const embH = height - topSpandrelH - botSpandrelH;
    // Armored vertical blast shutters dividing wide panoramic sniper embrasures
    const bays = Math.max(2, Math.round(width / 3.8));
    for (let i = 0; i <= bays; i++) {
      const px = -width * 0.5 + (i / bays) * width;
      group.add(makeBox(0.28, embH, WALL_THICKNESS + 0.06, mullionMat, px, botSpandrelH + embH * 0.5, 0, `sniper_pier_${i}`));
    }
    // Subtle angled top visor overhang + luminous vantage strip
    group.add(makeBox(width, 0.1, 0.42, mullionMat, 0, height - topSpandrelH, 0.18, 'sniper_visor'));
    const strip = makeBox(width - 0.6, 0.06, 0.06, trimNeonMat, 0, botSpandrelH + 0.03, WALL_THICKNESS * 0.5 + 0.05, 'sniper_vantage_strip');
    strip.castShadow = false;
    group.add(strip);
  } else {
    // Standard / Workshop / Black Market modular curtain wall with mullions & glazing
    group.add(makeBox(width, botSpandrelH, WALL_THICKNESS, spandrelMat, 0, botSpandrelH * 0.5, 0, 'facade_bot_spandrel'));
    const glassH = height - topSpandrelH - botSpandrelH;
    const glassY = botSpandrelH + glassH * 0.5;

    const bays = Math.max(2, Math.round(width / 2.6));
    const bayW = width / bays;

    // Continuous recessed glass strip behind structural mullions
    const pane = makeBox(width - 0.3, glassH - 0.08, 0.05, windowMat, 0, glassY, -0.02, 'facade_glass');
    pane.castShadow = false;
    group.add(pane);
    windowMeshes.push(pane);

    // Vertical mullions
    for (let i = 0; i <= bays; i++) {
      const mx = -width * 0.5 + i * bayW;
      const mW = i === 0 || i === bays ? 0.2 : 0.11;
      group.add(makeBox(mW, glassH, WALL_THICKNESS * 0.9, mullionMat, mx, glassY, 0.02, `mullion_${i}`));
    }

    // Horizontal transom bar
    group.add(makeBox(width, 0.09, WALL_THICKNESS * 0.85, mullionMat, 0, glassY + (isWorkshop ? 0.25 : 0.0), 0.02, 'transom'));

    // Black Market clandestine louver slats or neon trim band
    if (isBlackMarket) {
      for (let s = 0; s < 3; s++) {
        group.add(makeBox(width - 0.4, 0.07, 0.1, mullionMat, 0, botSpandrelH + 0.45 + s * 0.55, 0.09, `bm_louver_${s}`));
      }
      const neonBar = makeBox(width - 0.8, 0.07, 0.07, trimNeonMat, 0, height - topSpandrelH - 0.06, 0.12, 'bm_neon_bar');
      neonBar.castShadow = false;
      group.add(neonBar);
    } else if (isWorkshop) {
      // Industrial exterior cross-brace frame accents
      const stripe = makeBox(width - 0.5, 0.08, 0.06, trimNeonMat, 0, botSpandrelH - 0.12, WALL_THICKNESS * 0.5 + 0.03, 'ws_trim');
      stripe.castShadow = false;
      group.add(stripe);
    }
  }

  // Rotate to match cardinal side facing outward from building center
  switch (side) {
    case 'north':
      group.rotation.y = Math.PI;
      break;
    case 'east':
      group.rotation.y = Math.PI * 0.5;
      break;
    case 'west':
      group.rotation.y = -Math.PI * 0.5;
      break;
    case 'south':
    default:
      group.rotation.y = 0;
      break;
  }

  return {
    group,
    windowMeshes,
    nightMaterials,
    side,
  };
}

/**
 * 5. INDEPENDENT MODULAR COMPONENT: Interior Room Module Factory
 * Builds distinct, richly detailed interior furnishings for EVERY `MODULE_TYPES` room enum,
 * while keeping the room's central agent standing pad clean and unobstructed!
 */
export function createRoomModule(roomType, width, depth, height, sharedMats = createSharedBuildingMaterials()) {
  const group = new THREE.Group();
  group.name = `module_${roomType}`;
  group.userData.moduleType = roomType;

  const rw = Math.max(2.6, width);
  const rd = Math.max(2.2, depth);
  const hw = rw * 0.5;
  const hd = rd * 0.5;
  const mats = sharedMats;

  let controlPillar = null;
  let ownerMaterials = [];
  const emissiveMeshes = [];

  // Subtle floor zone carpet/inlay marking each room's function clearly in cutaway view
  // Rests strictly above floor slab top (y = 0..0.016) so zero Z-fighting with slab!
  const addFloorZonePad = (colorHex, scaleX = 0.84, scaleZ = 0.8) => {
    const padMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.80,
      metalness: 0.06,
    });
    const pad = makeBox(rw * scaleX, 0.016, rd * scaleZ, padMat, 0, 0.008, 0, 'room_floor_pad');
    pad.castShadow = false;
    group.add(pad);
  };

  switch (roomType) {
    case MODULE_TYPES.ROOM_LOBBY: {
      addFloorZonePad(0x9aa8b8);
      // Reception desk (L-shaped along rear-left edge)
      group.add(makeBox(1.8, 1.02, 0.62, mats.whiteEnamel, -hw + 1.15, 0.51, -hd + 0.65, 'lobby_desk_main'));
      group.add(makeBox(1.88, 0.08, 0.72, mats.darkSteel, -hw + 1.15, 1.05, -hd + 0.65, 'lobby_desk_top'));
      const monitor = makeBox(0.56, 0.34, 0.05, mats.glowCyan, -hw + 1.15, 1.28, -hd + 0.62, 'lobby_terminal');
      group.add(monitor);
      emissiveMeshes.push(monitor);

      // Twin security turnstile gates flanking approach
      for (const sx of [-0.55, 0.55]) {
        group.add(makeBox(0.18, 0.92, 0.86, mats.brushedMetal, sx, 0.46, hd - 0.65, 'security_gate_body'));
        const led = makeBox(0.14, 0.06, 0.4, mats.glowGreen, sx, 0.95, hd - 0.65, 'security_gate_led');
        group.add(led);
        emissiveMeshes.push(led);
      }

      // Illuminated vertical building directory board on right edge
      group.add(makeBox(0.14, 2.1, 1.15, mats.darkSteel, hw - 0.35, 1.05, -0.2, 'directory_frame'));
      const dirScreen = makeBox(0.06, 1.6, 0.92, mats.glowCyan, hw - 0.42, 1.18, -0.2, 'directory_screen');
      group.add(dirScreen);
      emissiveMeshes.push(dirScreen);

      // Architectural indoor planters at corners
      for (const px of [-hw + 0.45, hw - 0.45]) {
        group.add(makeBox(0.55, 0.52, 0.55, mats.concrete, px, 0.26, hd - 0.55, 'lobby_planter'));
        group.add(makeCyl(0.22, 0.14, 0.58, 7, mats.foliage, px, 0.78, hd - 0.55, 'lobby_foliage'));
      }
      break;
    }

    case MODULE_TYPES.ROOM_OFFICE: {
      addFloorZonePad(0xa5b4c4);
      // Tactical desk/cover partitions arranged around left & right flanks (center clear!)
      for (const sx of [-1, 1]) {
        const dx = sx * (hw - 0.95);
        group.add(makeBox(1.35, 0.76, 0.65, mats.wood, dx, 0.38, -hd + 0.72, 'office_desk'));
        group.add(makeBox(1.4, 1.15, 0.1, mats.darkSteel, dx, 0.58, -hd + 0.38, 'office_cover_partition'));
        const scr = makeBox(0.48, 0.3, 0.04, mats.glowCyan, dx, 0.98, -hd + 0.62, 'office_monitor');
        group.add(scr);
        emissiveMeshes.push(scr);
      }
      // Low tactical filing cabinet cover on opposite edge
      group.add(makeBox(1.2, 0.92, 0.52, mats.darkSteel, -hw + 1.0, 0.46, hd - 0.55, 'office_cabinet'));
      // Structural office pillar
      group.add(makeBox(0.42, height - 0.24, 0.42, mats.concrete, hw - 0.55, (height - 0.24) * 0.5, hd - 0.55, 'office_pillar'));
      break;
    }

    case MODULE_TYPES.ROOM_SHOP: {
      addFloorZonePad(0x89a8c9);
      // Glass-top glowing display counter along back edge
      group.add(makeBox(2.2, 0.88, 0.68, mats.whiteEnamel, -0.35, 0.44, -hd + 0.68, 'shop_counter_base'));
      group.add(makeBox(2.14, 0.28, 0.62, mats.glassClear, -0.35, 1.02, -hd + 0.68, 'shop_counter_glass'));
      const strip = makeBox(2.05, 0.05, 0.52, mats.glowCyan, -0.35, 0.91, -hd + 0.68, 'shop_counter_glow');
      group.add(strip);
      emissiveMeshes.push(strip);

      // Illuminated merchandise shelving along left wall
      group.add(makeBox(0.48, 2.2, 2.0, mats.darkSteel, -hw + 0.42, 1.1, 0.1, 'shop_shelf_frame'));
      for (let s = 0; s < 3; s++) {
        const sy = 0.52 + s * 0.62;
        group.add(makeBox(0.42, 0.05, 1.88, mats.brushedMetal, -hw + 0.42, sy, 0.1, `shop_shelf_${s}`));
        const itemMat = s === 0 ? mats.glowAmber : s === 1 ? mats.glowCyan : mats.glowMagenta;
        const box = makeBox(0.24, 0.24, 0.34, itemMat, -hw + 0.44, sy + 0.16, -0.45 + s * 0.42, `shop_merch_${s}`);
        group.add(box);
        emissiveMeshes.push(box);
      }

      // Card/Gear kiosk terminal on right side
      group.add(makeBox(0.62, 1.95, 0.52, mats.darkSteel, hw - 0.62, 0.98, 0.2, 'shop_kiosk_body'));
      const kioskScreen = makeBox(0.46, 0.72, 0.06, mats.glowAmber, hw - 0.62, 1.32, 0.48, 'shop_kiosk_screen');
      group.add(kioskScreen);
      emissiveMeshes.push(kioskScreen);
      break;
    }

    case MODULE_TYPES.ROOM_WORKSHOP: {
      addFloorZonePad(0xa89b8e);
      // Heavy industrial CNC / forge workbench along rear edge
      group.add(makeBox(2.1, 0.92, 0.82, mats.industrialSteel, -0.3, 0.46, -hd + 0.72, 'workshop_bench'));
      group.add(makeBox(0.72, 0.65, 0.55, mats.darkSteel, -0.85, 1.24, -hd + 0.7, 'workshop_cnc_hood'));
      const forgeCore = makeBox(0.44, 0.24, 0.32, mats.glowAmber, -0.85, 1.05, -hd + 0.76, 'workshop_forge_glow');
      group.add(forgeCore);
      emissiveMeshes.push(forgeCore);

      // Standing weapon rack along left side
      group.add(makeBox(0.32, 2.05, 1.7, mats.darkSteel, -hw + 0.38, 1.02, 0.2, 'weapon_rack_frame'));
      for (let i = 0; i < 4; i++) {
        group.add(makeBox(0.06, 1.35, 0.09, mats.brushedMetal, -hw + 0.48, 0.98, -0.42 + i * 0.28, `rack_weapon_${i}`));
      }

      // Stacked military ammo crates on right edge
      group.add(makeBox(0.84, 0.46, 0.54, mats.oliveCrate, hw - 0.72, 0.23, hd - 0.65, 'ws_crate_1'));
      group.add(makeBox(0.76, 0.42, 0.48, mats.oliveCrate, hw - 0.74, 0.67, hd - 0.65, 'ws_crate_2'));
      group.add(makeBox(0.82, 0.08, 0.08, mats.brass, hw - 0.72, 0.42, hd - 0.37, 'ws_crate_latch'));

      // Overhead industrial conduits + hanging warm factory lamps
      group.add(makeCyl(0.07, 0.07, rw - 0.6, 8, mats.industrialSteel, 0, height - 0.52, -0.5, 'ws_conduit_1'));
      group.children[group.children.length - 1].rotation.z = Math.PI * 0.5;
      group.add(makeCyl(0.05, 0.05, rw - 0.6, 8, mats.brass, 0, height - 0.68, 0.4, 'ws_conduit_2'));
      group.children[group.children.length - 1].rotation.z = Math.PI * 0.5;
      for (const lx of [-0.9, 0.9]) {
        group.add(makeCyl(0.18, 0.32, 0.24, 8, mats.darkSteel, lx, height - 0.85, 0, 'ws_lamp_hood'));
        const bulb = makeCyl(0.14, 0.14, 0.1, 8, mats.glowAmber, lx, height - 0.98, 0, 'ws_lamp_bulb');
        group.add(bulb);
        emissiveMeshes.push(bulb);
      }
      break;
    }

    case MODULE_TYPES.ROOM_BLACKMARKET: {
      addFloorZonePad(0x6b5882);
      // Clandestine neon stall along back wall with angled awning
      group.add(makeBox(2.2, 0.96, 0.68, mats.darkSteel, -0.25, 0.48, -hd + 0.68, 'bm_stall_counter'));
      const awning = makeBox(2.35, 0.1, 0.96, mats.curtainDark, -0.25, 2.28, -hd + 0.82, 'bm_stall_awning');
      awning.rotation.x = 0.28;
      group.add(awning);
      const neonSign = makeBox(1.85, 0.14, 0.08, mats.glowMagenta, -0.25, 2.48, -hd + 0.45, 'bm_neon_sign');
      group.add(neonSign);
      emissiveMeshes.push(neonSign);

      // Glowing Pure Energy containment canisters on metal cradles (left side)
      for (let i = 0; i < 3; i++) {
        const cz = -0.65 + i * 0.65;
        group.add(makeCyl(0.24, 0.28, 0.22, 10, mats.darkSteel, -hw + 0.56, 0.11, cz, `bm_cradle_${i}`));
        const canister = makeCyl(0.16, 0.16, 1.05, 10, i === 1 ? mats.glowCyan : mats.glowMagenta, -hw + 0.56, 0.74, cz, `bm_canister_${i}`);
        group.add(canister);
        emissiveMeshes.push(canister);
        group.add(makeCyl(0.22, 0.22, 0.14, 10, mats.darkSteel, -hw + 0.56, 1.3, cz, `bm_cap_${i}`));
      }

      // Curtained VIP alcove partition on right edge
      group.add(makeBox(0.08, 2.45, 1.85, mats.curtainDark, hw - 0.52, 1.22, 0.15, 'bm_vip_curtain'));
      group.add(makeBox(0.95, 0.48, 0.56, mats.darkWood, hw - 0.95, 0.24, hd - 0.62, 'bm_vip_divan'));
      break;
    }

    case MODULE_TYPES.ROOM_TRAINING: {
      addFloorZonePad(0x7c9ec2);
      // Bordered sparring ring mat sitting cleanly above room_floor_pad (top 0.016 -> mat top 0.040, trim outside mat)
      const matW = Math.min(2.6, rw * 0.56);
      const matD = Math.min(2.2, rd * 0.54);
      group.add(makeBox(matW, 0.024, matD, mats.matCanvas, 0, 0.028, 0.15, 'training_mat'));
      group.add(makeBox(matW + 0.14, 0.032, 0.08, mats.glowAmber, 0, 0.032, 0.15 - matD * 0.5 - 0.045, 'mat_trim_n'));
      group.add(makeBox(matW + 0.14, 0.032, 0.08, mats.glowAmber, 0, 0.032, 0.15 + matD * 0.5 + 0.045, 'mat_trim_s'));

      // Tactical target dummies along back edge
      for (const tx of [-1.05, 0, 1.05]) {
        if (Math.abs(tx) > hw - 0.45) continue;
        group.add(makeCyl(0.26, 0.3, 0.14, 10, mats.darkSteel, tx, 0.07, -hd + 0.55, 'dummy_base'));
        group.add(makeCyl(0.06, 0.06, 0.85, 8, mats.brushedMetal, tx, 0.55, -hd + 0.55, 'dummy_pole'));
        group.add(makeBox(0.46, 0.62, 0.22, mats.whiteEnamel, tx, 1.15, -hd + 0.55, 'dummy_torso'));
        const bullseye = makeCyl(0.12, 0.12, 0.24, 10, mats.glowRed, tx, 1.18, -hd + 0.55, 'dummy_bullseye');
        bullseye.rotation.x = Math.PI * 0.5;
        group.add(bullseye);
        emissiveMeshes.push(bullseye);
      }

      // Holographic strategy console on right side
      group.add(makeBox(0.75, 0.92, 0.95, mats.darkSteel, hw - 0.65, 0.46, 0.15, 'holo_table'));
      const holoProj = makeCyl(0.26, 0.08, 0.48, 8, mats.glowCyan, hw - 0.65, 1.18, 0.15, 'holo_strategy_proj');
      group.add(holoProj);
      emissiveMeshes.push(holoProj);

      // Angled practice weapon stand on left side
      group.add(makeBox(0.36, 1.2, 1.25, mats.darkWood, -hw + 0.45, 0.6, 0.2, 'training_weapon_stand'));
      break;
    }

    case MODULE_TYPES.ROOM_CLINIC: {
      addFloorZonePad(0xdbeafe);
      // Twin futuristic medical recovery pods along left & right edges
      for (const sx of [-1, 1]) {
        const mx = sx * (hw - 0.82);
        group.add(makeBox(1.05, 0.58, 1.85, mats.whiteEnamel, mx, 0.29, -0.1, 'clinic_pod_base'));
        const canopy = makeBox(0.95, 0.46, 1.65, mats.glassClear, mx, 0.82, -0.1, 'clinic_pod_canopy');
        canopy.castShadow = false;
        group.add(canopy);
        const vitals = makeBox(0.38, 0.46, 0.06, mats.glowTeal, mx, 1.38, -hd + 0.55, 'clinic_monitor');
        group.add(vitals);
        emissiveMeshes.push(vitals);
      }

      // Wall med-cabinet with glowing teal medical cross at rear center
      group.add(makeBox(1.25, 1.2, 0.35, mats.whiteEnamel, 0, 1.4, -hd + 0.32, 'clinic_med_cabinet'));
      const crossH = makeBox(0.46, 0.14, 0.06, mats.glowTeal, 0, 1.48, -hd + 0.51, 'clinic_cross_h');
      const crossV = makeBox(0.14, 0.46, 0.06, mats.glowTeal, 0, 1.48, -hd + 0.51, 'clinic_cross_v');
      group.add(crossH, crossV);
      emissiveMeshes.push(crossH, crossV);

      // Sterile teal overhead light bar
      const overheadBar = makeBox(rw * 0.62, 0.08, 0.28, mats.glowTeal, 0, height - 0.42, 0, 'clinic_overhead_light');
      overheadBar.castShadow = false;
      group.add(overheadBar);
      emissiveMeshes.push(overheadBar);
      break;
    }

    case MODULE_TYPES.ROOM_SNIPER_DECK: {
      addFloorZonePad(0x8c97a8);
      // Reinforced concrete & sandbag parapet firing cover along front/perimeter edge
      const coverZ = hd - 0.55;
      group.add(makeBox(rw * 0.78, 0.82, 0.46, mats.concrete, 0, 0.41 + 0.016, coverZ, 'sniper_concrete_parapet'));
      for (let i = -2; i <= 2; i++) {
        const bx = i * 0.52;
        if (Math.abs(bx) > hw - 0.45) continue;
        group.add(makeBox(0.46, 0.24, 0.34, mats.sandbag, bx, 0.94 + 0.016, coverZ, `sniper_sandbag_${i}`));
      }

      // Elevated wooden/steel sniper vantage duckboard behind parapet (rests cleanly above room_floor_pad)
      group.add(makeBox(rw * 0.65, 0.10, 1.35, mats.industrialSteel, 0, 0.066, coverZ - 0.95, 'sniper_platform'));

      // Spotting scope on tripod
      const scopeX = hw - 0.78;
      const scopeZ = coverZ - 0.65;
      for (let leg = 0; leg < 3; leg++) {
        const a = (leg * Math.PI * 2) / 3;
        const tripodLeg = makeCyl(0.025, 0.025, 1.15, 6, mats.darkSteel, scopeX + Math.cos(a) * 0.16, 0.56 + 0.016, scopeZ + Math.sin(a) * 0.16, `tripod_leg_${leg}`);
        tripodLeg.rotation.z = -Math.cos(a) * 0.25;
        tripodLeg.rotation.x = Math.sin(a) * 0.25;
        group.add(tripodLeg);
      }
      const scopeTube = makeCyl(0.08, 0.06, 0.56, 10, mats.brass, scopeX, 1.18, scopeZ, 'spotting_scope');
      scopeTube.rotation.x = Math.PI * 0.5;
      group.add(scopeTube);
      const lens = makeCyl(0.07, 0.07, 0.04, 10, mats.glowAmber, scopeX, 1.18, scopeZ + 0.29, 'spotting_scope_lens');
      lens.rotation.x = Math.PI * 0.5;
      group.add(lens);
      emissiveMeshes.push(lens);

      // Amber vantage sightline light strips along floor (clear of sniper_platform)
      const stripL = makeBox(0.1, 0.02, rd * 0.65, mats.glowAmber, -hw + 0.35, 0.026, 0, 'sniper_vantage_l');
      const stripR = makeBox(0.1, 0.02, rd * 0.65, mats.glowAmber, hw - 0.35, 0.026, 0, 'sniper_vantage_r');
      group.add(stripL, stripR);
      emissiveMeshes.push(stripL, stripR);
      break;
    }

    case MODULE_TYPES.ROOM_CONTROL: {
      addFloorZonePad(0x6c809c);
      // Dynamic owner-colored materials (cloned per control room so setOwner only changes THIS building!)
      const ownerGlowMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        emissive: 0x94a3b8,
        emissiveIntensity: 1.0,
        roughness: 0.2,
        metalness: 0.2,
      });
      const ownerHaloMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        emissive: 0x94a3b8,
        emissiveIntensity: 0.85,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        side: THREE.DoubleSide,
      });
      ownerMaterials = [ownerGlowMat, ownerHaloMat];

      // Octagonal capture dais & perimeter ring (strictly outside dais base radius, above floor pad)
      group.add(makeCyl(1.14, 1.26, 0.14, 8, mats.darkSteel, 0, 0.086, -0.35, 'control_dais'));
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.30, 1.48, 24), ownerHaloMat);
      ring.rotation.x = -Math.PI * 0.5;
      ring.position.set(0, 0.024, -0.35);
      ring.name = 'control_capture_ring';
      group.add(ring);

      // Ownership capture terminal pedestal
      group.add(makeCyl(0.42, 0.54, 0.96, 8, mats.darkSteel, 0, 0.56, -0.35, 'control_console_base'));
      group.add(makeCyl(0.48, 0.44, 0.12, 8, ownerGlowMat, 0, 1.06, -0.35, 'control_console_ring'));

      // Levitating holographic faction crystal pillar (animated in update(dt)!)
      controlPillar = new THREE.Group();
      controlPillar.name = 'control_holo_pillar';
      controlPillar.position.set(0, 1.78, -0.35);

      const coreCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), ownerGlowMat);
      coreCrystal.scale.set(0.85, 1.55, 0.85);
      coreCrystal.name = 'control_crystal';
      controlPillar.add(coreCrystal);

      const orbitRing = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.035, 8, 24), ownerGlowMat);
      orbitRing.rotation.x = Math.PI * 0.38;
      orbitRing.name = 'control_orbit_ring';
      controlPillar.add(orbitRing);

      group.add(controlPillar);
      emissiveMeshes.push(coreCrystal, orbitRing);

      // Side server racks backing the control room
      for (const sx of [-1, 1]) {
        group.add(makeBox(0.46, 1.9, 0.65, mats.darkSteel, sx * (hw - 0.52), 0.95, -hd + 0.62, 'control_server'));
        group.add(makeBox(0.32, 0.08, 0.06, ownerGlowMat, sx * (hw - 0.52), 1.62, -hd + 0.96, 'control_server_led'));
      }
      break;
    }

    default: {
      addFloorZonePad(0x475569);
      group.add(makeBox(1.2, 0.8, 0.6, mats.darkSteel, 0, 0.4, -hd + 0.6, 'generic_prop'));
      break;
    }
  }

  return {
    group,
    roomType,
    controlPillar,
    ownerMaterials,
    emissiveMeshes,
    meta: { width: rw, depth: rd, height },
  };
}

/**
 * 6. INDEPENDENT MODULAR COMPONENT: Rooftop Module
 * Parapet walls, rooftop HVAC/water tank/comms mast, optional sniper top cover,
 * and dynamic faction ownership beacon flag + floating halo!
 */
export function createRoofModule(width, depth, hasSniperTop = false, ownerColor = 0x94a3b8, style = {}) {
  const group = new THREE.Group();
  group.name = 'module_roof';

  const hw = width * 0.5;
  const hd = depth * 0.5;

  const roofDeckMat = new THREE.MeshStandardMaterial({
    color: style.slabColor ?? 0xdad7cf,
    roughness: 0.84,
    metalness: 0.06,
  });
  const parapetMat = new THREE.MeshStandardMaterial({
    color: style.wallColor ?? 0xd0d9e3,
    roughness: 0.76,
    metalness: 0.10,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: style.frameColor ?? 0x4a5a6e,
    roughness: 0.42,
    metalness: 0.46,
  });
  const sandbagMat = new THREE.MeshStandardMaterial({
    color: 0xc2b293,
    roughness: 0.90,
  });
  const aviationRedMat = new THREE.MeshStandardMaterial({
    color: 0xff3b5c,
    emissive: 0xff1e42,
    emissiveIntensity: 1.2,
    roughness: 0.2,
  });

  // Dynamic owner-colored materials (isolated per building instance)
  const flagMat = new THREE.MeshStandardMaterial({
    color: ownerColor,
    emissive: ownerColor,
    emissiveIntensity: 0.42,
    roughness: 0.35,
    side: THREE.DoubleSide,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: ownerColor,
    emissive: ownerColor,
    emissiveIntensity: 1.1,
    roughness: 0.2,
  });
  const haloMat = new THREE.MeshStandardMaterial({
    color: ownerColor,
    emissive: ownerColor,
    emissiveIntensity: 0.95,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
  });

  // Main watertight roof deck (local y = 0..0.24)
  group.add(makeBox(width, 0.24, depth, roofDeckMat, 0, 0.12, 0, 'roof_deck'));

  // Perimeter parapet walls seated cleanly ON TOP of roof deck (y = 0.24..0.24+pH), zero corner overlap!
  const pH = hasSniperTop ? 1.1 : 0.78;
  const pT = 0.26;
  const pCy = 0.24 + pH * 0.5;
  group.add(makeBox(width, pH, pT, parapetMat, 0, pCy, -hd + pT * 0.5, 'parapet_n'));
  group.add(makeBox(width, pH, pT, parapetMat, 0, pCy, hd - pT * 0.5, 'parapet_s'));
  group.add(makeBox(pT, pH, Math.max(0.2, depth - 2 * pT), parapetMat, -hw + pT * 0.5, pCy, 0, 'parapet_w'));
  group.add(makeBox(pT, pH, Math.max(0.2, depth - 2 * pT), parapetMat, hw - pT * 0.5, pCy, 0, 'parapet_e'));

  // Glowing faction perimeter crown trim (strictly disjoint at corners!)
  const trimCy = 0.24 + pH + 0.04;
  group.add(makeBox(width + 0.16, 0.08, 0.08, beaconMat, 0, trimCy, -hd - 0.04, 'roof_trim_n'));
  group.add(makeBox(width + 0.16, 0.08, 0.08, beaconMat, 0, trimCy, hd + 0.04, 'roof_trim_s'));
  group.add(makeBox(0.08, 0.08, depth, beaconMat, -hw - 0.04, trimCy, 0, 'roof_trim_w'));
  group.add(makeBox(0.08, 0.08, depth, beaconMat, hw + 0.04, trimCy, 0, 'roof_trim_e'));

  // Rooftop HVAC chiller units (seated cleanly atop roof_deck y=0.24)
  const hvacX = -hw + 2.6;
  const hvacZ = -hd + 2.2;
  group.add(makeBox(2.2, 0.95, 1.45, steelMat, hvacX, 0.24 + 0.475, hvacZ, 'roof_hvac_1'));
  group.add(makeCyl(0.45, 0.45, 0.12, 12, parapetMat, hvacX - 0.45, 0.24 + 0.95 + 0.06, hvacZ, 'hvac_fan_1'));
  group.add(makeCyl(0.45, 0.45, 0.12, 12, parapetMat, hvacX + 0.45, 0.24 + 0.95 + 0.06, hvacZ, 'hvac_fan_2'));

  // Pressurized cylindrical water tank on steel stilts
  const tankX = hw - 2.3;
  const tankZ = -hd + 2.2;
  for (const sx of [-0.5, 0.5]) {
    for (const sz of [-0.5, 0.5]) {
      group.add(makeBox(0.12, 0.9, 0.12, steelMat, tankX + sx, 0.24 + 0.45, tankZ + sz, 'tank_leg'));
    }
  }
  group.add(makeCyl(0.88, 0.88, 1.55, 14, parapetMat, tankX, 0.24 + 0.9 + 0.775, tankZ, 'roof_water_tank'));
  group.add(makeCyl(0.08, 0.92, 0.48, 14, steelMat, tankX, 0.24 + 0.9 + 1.55 + 0.24, tankZ, 'roof_water_tank_cap'));

  // Communications antenna mast with blinking red aviation light
  const mastX = hw - 1.6;
  const mastZ = hd - 1.8;
  group.add(makeCyl(0.06, 0.14, 4.4, 8, steelMat, mastX, 0.24 + 2.2, mastZ, 'roof_comms_mast'));
  group.add(makeBox(1.2, 0.06, 0.06, steelMat, mastX, 3.6, mastZ, 'comms_crossbar_1'));
  group.add(makeBox(0.06, 0.06, 0.9, steelMat, mastX, 4.05, mastZ, 'comms_crossbar_2'));
  const aviationLight = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), aviationRedMat);
  aviationLight.position.set(mastX, 4.72, mastZ);
  aviationLight.name = 'roof_aviation_light';
  group.add(aviationLight);

  // Sniper top rooftop sandbag nest & elevated spotter pad
  if (hasSniperTop) {
    group.add(makeBox(3.4, 0.18, 1.8, steelMat, 0, 0.24 + 0.09, hd - 2.1, 'roof_sniper_pad'));
    for (let i = -2; i <= 2; i++) {
      group.add(makeBox(0.56, 0.28, 0.36, sandbagMat, i * 0.62, 0.24 + pH + 0.14, hd - 0.3, `roof_sandbag_${i}`));
    }
  }

  // Central Faction Ownership Beacon Flag + Floating Glowing Halo
  const beaconGroup = new THREE.Group();
  beaconGroup.name = 'roof_faction_beacon';
  beaconGroup.position.set(0, 0.24, 0);
  beaconGroup.add(makeCyl(0.52, 0.68, 0.42, 8, steelMat, 0, 0.21, 0, 'beacon_pedestal'));
  beaconGroup.add(makeCyl(0.07, 0.09, 3.8, 10, steelMat, 0, 2.1, 0, 'beacon_pole'));

  const flagMesh = makeBox(1.85, 0.92, 0.06, flagMat, 0.95, 3.42, 0, 'beacon_flag');
  beaconGroup.add(flagMesh);

  const beaconOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), beaconMat);
  beaconOrb.position.set(0, 4.2, 0);
  beaconOrb.name = 'beacon_orb';
  beaconGroup.add(beaconOrb);

  const haloMesh = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.08, 10, 32), haloMat);
  haloMesh.rotation.x = Math.PI * 0.5;
  haloMesh.position.set(0, 4.2, 0);
  haloMesh.name = 'beacon_halo';
  beaconGroup.add(haloMesh);

  group.add(beaconGroup);

  return {
    group,
    beaconMat,
    flagMat,
    haloMat,
    haloMesh,
    beaconOrb,
    aviationRedMat,
    ownerMaterials: [flagMat, beaconMat, haloMat],
  };
}

/**
 * 7. DYNAMICALLY ASSEMBLED MODULAR BUILDING INSTANCE
 * Driven strictly by a recipe from `CITY_MAP_BLUEPRINT.buildings`.
 */
export class ModularBuildingInstance {
  constructor(recipe, textures, sharedMats) {
    this.recipe = recipe;
    this.id = recipe.id;
    this.name = recipe.name;
    this.zone = recipe.zone;
    this.owner = recipe.initialOwner || null;
    this.nightIntensity = 0;
    this.cutawayEnabled = false;
    this.focusFloor = null;
    this._elapsed = 0;

    this.style = {
      ...getZoneArchitecturalStyle(recipe.zone),
      floorTexture: textures?.interiorFloor || null,
      concreteTexture: textures?.concrete || null,
      slabTopOffset: BUILDING_FLOOR_SURFACE_OFFSET,
    };

    this.group = new THREE.Group();
    this.group.name = `building_${recipe.id}`;
    this.group.position.set(recipe.x, 0, recipe.z);
    this.group.userData.buildingId = recipe.id;
    this.group.userData.zone = recipe.zone;

    this.floorGroups = [];
    this.facadePanelsByFloor = [];
    this.roomInstances = [];
    this.stairwells = [];
    this.elevators = [];
    this.controlPillars = [];
    this.ownerMaterials = [];
    this.nightMaterials = [];
    this.roof = null;

    this.componentStats = {
      floors: 0,
      floorSlabs: 0,
      facadeWalls: 0,
      rooms: 0,
      roomsByType: {},
      stairwells: 0,
      elevators: 0,
      roofs: 0,
    };

    this._assemble(textures, sharedMats);
    this.setOwner(this.owner);
    this.setNightIntensity(0);
  }

  _assemble(textures, sharedMats) {
    const r = this.recipe;
    const fh = SIM_CONFIG.FLOOR_HEIGHT;
    const floorCount = r.floors.length;
    const hw = r.width * 0.5;
    const hd = r.depth * 0.5;

    // Ground floor slab itself extends cleanly from y=0.000 up to y=0.310 (6cm architectural step-up
    // strictly inside building footprint `r.width x r.depth`, eliminating any oversized plinth Z-fighting!).
    const topOff = BUILDING_FLOOR_SURFACE_OFFSET;

    // Precompute core cutouts strictly from `recipe.cores` via `getCoreLocalOffset`
    const coreEntries = (r.cores || []).map((coreDef) => {
      const off = getCoreLocalOffset(r, coreDef.corner);
      return {
        type: coreDef.type,
        corner: coreDef.corner,
        x: off.x,
        z: off.z,
        w: CORE_FOOTPRINT,
        d: CORE_FOOTPRINT,
      };
    });

    // Assemble vertical core modules (stairwells & elevators)
    for (const core of coreEntries) {
      const coreStyle = { ...this.style, corner: core.corner };
      if (core.type === MODULE_TYPES.STAIRWELL) {
        const sw = createStairwellModule(floorCount, coreStyle);
        sw.group.position.set(core.x, getFloorY(0), core.z);
        this.group.add(sw.group);
        this.stairwells.push({ ...sw, core });
        this.nightMaterials.push(...sw.nightMaterials);
        this.componentStats.stairwells++;
      } else if (core.type === MODULE_TYPES.ELEVATOR) {
        const el = createElevatorModule(floorCount, coreStyle);
        el.group.position.set(core.x, getFloorY(0), core.z);
        this.group.add(el.group);
        this.elevators.push({
          ...el,
          core,
          phaseOffset: (this.elevators.length + r.x * 0.07 + r.z * 0.05) % 10,
        });
        this.nightMaterials.push(...el.nightMaterials);
        this.componentStats.elevators++;
      }
    }

    // Exterior faction accent corner LED strips spanning full height
    const ownerAccentMat = new THREE.MeshStandardMaterial({
      color: getFactionColorHex(this.owner),
      emissive: getFactionColorHex(this.owner),
      emissiveIntensity: 0.65,
      roughness: 0.25,
    });
    this.ownerMaterials.push(ownerAccentMat);
    const totalH = floorCount * fh;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const strip = makeBox(
          0.12,
          totalH,
          0.12,
          ownerAccentMat,
          sx * (hw + 0.04),
          getFloorY(0) + totalH * 0.5,
          sz * (hd + 0.04),
          'building_owner_strip',
        );
        strip.castShadow = false;
        this.group.add(strip);
      }
    }

    // Building name signage board mounted cleanly above entrance portal
    const signTex = createSignTexture(
      r.name,
      '#0f172a',
      '#f8fafc',
      `#${(this.style.accentNeon ?? 0x38bdf8).toString(16).padStart(6, '0')}`,
    );
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.35,
      roughness: 0.3,
    });
    this.nightMaterials.push({ mat: signMat, dayEmissive: 0.22, nightEmissive: 1.15 });
    const signW = Math.min(5.2, r.width * 0.42);
    const signBoard = makeBox(signW, 1.05, 0.14, signMat, 0, getFloorY(0) + fh - 0.52, 0, 'building_name_sign');
    switch (r.entranceSide) {
      case 'north':
        signBoard.position.set(0, getFloorY(0) + fh - 0.52, -hd - 0.14);
        signBoard.rotation.y = Math.PI;
        break;
      case 'east':
        signBoard.position.set(hw + 0.14, getFloorY(0) + fh - 0.52, 0);
        signBoard.rotation.y = Math.PI * 0.5;
        break;
      case 'west':
        signBoard.position.set(-hw - 0.14, getFloorY(0) + fh - 0.52, 0);
        signBoard.rotation.y = -Math.PI * 0.5;
        break;
      case 'south':
      default:
        signBoard.position.set(0, getFloorY(0) + fh - 0.52, hd + 0.14);
        break;
    }
    this.group.add(signBoard);

    // Assemble each floor from FloorSlabModule + 4 FacadeWallModules + N RoomModules
    for (let f = 0; f < floorCount; f++) {
      const floorRecipe = r.floors[f];
      const floorGroup = new THREE.Group();
      floorGroup.name = `floor_${f}`;
      floorGroup.position.set(0, getFloorY(f), 0);
      floorGroup.userData.floorIndex = f;

      // Floor slab: ground floor 0 rises strictly inside building footprint from y=0.000 to y=0.310
      // (6cm step above sidewalk/plazas, zero coplanar clipping!); upper floors carry real core cutouts!
      const slabCutouts = f === 0 ? [] : coreEntries;
      const slabStyle = f === 0
        ? { ...this.style, slabTopOffset: topOff, slabThickness: SIM_CONFIG.SIDEWALK_Y + topOff }
        : { ...this.style, slabTopOffset: topOff, slabThickness: SLAB_THICKNESS };
      const slab = createFloorSlabModule(r.width, r.depth, slabCutouts, slabStyle);
      floorGroup.add(slab.group);
      this.componentStats.floorSlabs++;

      // Determine dominant facade archetype for this floor
      const roomsOnFloor = floorRecipe.rooms || [];
      const hasSniperOnFloor = roomsOnFloor.includes(MODULE_TYPES.ROOM_SNIPER_DECK);
      const hasBMOnFloor = roomsOnFloor.includes(MODULE_TYPES.ROOM_BLACKMARKET);
      const hasWSOnFloor = roomsOnFloor.includes(MODULE_TYPES.ROOM_WORKSHOP);
      const baseFloorFacadeType = hasSniperOnFloor
        ? MODULE_TYPES.ROOM_SNIPER_DECK
        : hasBMOnFloor
          ? MODULE_TYPES.ROOM_BLACKMARKET
          : hasWSOnFloor
            ? MODULE_TYPES.ROOM_WORKSHOP
            : 'standard';

      // Assemble 4 modular exterior facade walls (east/west trimmed cleanly so corners never Z-fight)
      const facadesThisFloor = [];
      const sideSpecs = [
        { side: 'north', w: r.width, px: 0, pz: -hd },
        { side: 'south', w: r.width, px: 0, pz: hd },
        { side: 'west', w: Math.max(1.0, r.depth - WALL_THICKNESS - 0.04), px: -hw, pz: 0 },
        { side: 'east', w: Math.max(1.0, r.depth - WALL_THICKNESS - 0.04), px: hw, pz: 0 },
      ];
      for (const s of sideSpecs) {
        const wallType = f === 0 && s.side === r.entranceSide ? 'entrance' : baseFloorFacadeType;
        const facade = createFacadeWallModule(s.side, s.w, fh, wallType, this.style);
        facade.group.position.set(s.px, topOff, s.pz);
        floorGroup.add(facade.group);
        facadesThisFloor.push(facade);
        this.nightMaterials.push(...facade.nightMaterials);
        this.componentStats.facadeWalls++;
      }
      this.facadePanelsByFloor.push(facadesThisFloor);

      // Assemble room interior modules aligned cleanly to `getRoomWorldCenter` atop slab surface (y = topOff)
      for (let ri = 0; ri < roomsOnFloor.length; ri++) {
        const roomType = roomsOnFloor[ri];
        const worldCenter = getRoomWorldCenter(r, f, ri);
        const localX = worldCenter.x - r.x;
        const localZ = worldCenter.z - r.z;

        // Compute safe room box dimensions that never clip exterior walls or corner core shafts
        let maxRoomW = roomsOnFloor.length === 1 ? r.width - 2.6 : r.width * 0.4;
        let maxRoomD = r.depth * 0.44;
        for (const c of coreEntries) {
          const dx = Math.abs(localX - c.x);
          const dz = Math.abs(localZ - c.z);
          // If core lies close along Z or X, tighten room footprint cleanly so zero furniture clips a core shaft
          if (dx < maxRoomW * 0.5 + c.w * 0.5 && dz < maxRoomD * 0.5 + c.d * 0.5) {
            const safeD = (dz - c.d * 0.5 - 0.14) * 2;
            const safeW = (dx - c.w * 0.5 - 0.14) * 2;
            if (safeD >= 2.2) {
              maxRoomD = Math.min(maxRoomD, safeD);
            } else if (safeW >= 2.6) {
              maxRoomW = Math.min(maxRoomW, safeW);
            }
          }
        }
        maxRoomW = Math.max(2.6, Math.min(maxRoomW, (hw - Math.abs(localX) - 0.4) * 2));
        maxRoomD = Math.max(2.2, Math.min(maxRoomD, (hd - Math.abs(localZ) - 0.4) * 2));

        const roomMod = createRoomModule(roomType, maxRoomW, maxRoomD, fh, sharedMats);
        roomMod.group.position.set(localX, topOff, localZ);
        floorGroup.add(roomMod.group);

        this.roomInstances.push({
          floorIndex: f,
          roomIndex: ri,
          roomType,
          localX,
          localZ,
          module: roomMod,
        });
        if (roomMod.controlPillar) {
          this.controlPillars.push({
            pillar: roomMod.controlPillar,
            baseY: roomMod.controlPillar.position.y,
            phase: f * 1.1 + ri * 0.7,
          });
        }
        if (roomMod.ownerMaterials?.length) {
          this.ownerMaterials.push(...roomMod.ownerMaterials);
        }

        this.componentStats.rooms++;
        this.componentStats.roomsByType[roomType] = (this.componentStats.roomsByType[roomType] || 0) + 1;
      }

      this.group.add(floorGroup);
      this.floorGroups.push(floorGroup);
      this.componentStats.floors++;
    }

    // Assemble RoofModule atop the highest floor
    const topRooms = r.floors[floorCount - 1]?.rooms || [];
    const hasSniperTop = topRooms.includes(MODULE_TYPES.ROOM_SNIPER_DECK);
    this.roof = createRoofModule(r.width, r.depth, hasSniperTop, getFactionColorHex(this.owner), this.style);
    this.roof.group.position.set(0, getFloorY(floorCount) + topOff, 0);
    this.group.add(this.roof.group);
    this.ownerMaterials.push(...this.roof.ownerMaterials);
    this.componentStats.roofs++;
  }

  /**
   * Dynamically swap building ownership visuals (rooftop beacon, flag, halo,
   * exterior accent strips, and every `room_control` holographic pillar).
   */
  setOwner(factionId) {
    this.owner = factionId || null;
    const colorHex = getFactionColorHex(this.owner);
    for (const mat of this.ownerMaterials) {
      if (mat.color) mat.color.setHex(colorHex);
      if (mat.emissive) mat.emissive.setHex(colorHex);
    }
    return colorHex;
  }

  /**
   * Hide camera-facing modular facade walls (and optionally upper floors / roof above `focusFloor`)
   * so every interior room, stairwell, and elevator is crystal clear!
   */
  setCutaway(enabled, focusFloor = null, cameraWorldPos = null) {
    this.cutawayEnabled = Boolean(enabled);
    this.focusFloor = typeof focusFloor === 'number' ? focusFloor : null;

    if (!this.cutawayEnabled) {
      for (let f = 0; f < this.floorGroups.length; f++) {
        this.floorGroups[f].visible = true;
        for (const panel of this.facadePanelsByFloor[f]) {
          panel.group.visible = true;
        }
      }
      if (this.roof) this.roof.group.visible = true;
      return { hiddenSides: [], visibleFloors: this.floorGroups.length };
    }

    // Determine which exterior sides face the camera
    const hiddenSides = new Set();
    if (cameraWorldPos) {
      const dx = cameraWorldPos.x - this.recipe.x;
      const dz = cameraWorldPos.z - this.recipe.z;
      if (dz >= -2) hiddenSides.add('south');
      if (dz <= 2) hiddenSides.add('north');
      if (dx >= -2) hiddenSides.add('east');
      if (dx <= 2) hiddenSides.add('west');
      // Always keep at least 2 back walls standing so the architectural silhouette reads cleanly
      if (hiddenSides.size > 2) {
        hiddenSides.clear();
        hiddenSides.add(dz >= 0 ? 'south' : 'north');
        hiddenSides.add(dx >= 0 ? 'east' : 'west');
      }
    } else {
      hiddenSides.add('south');
      hiddenSides.add('east');
    }

    let visibleFloors = 0;
    for (let f = 0; f < this.floorGroups.length; f++) {
      const floorVisible = this.focusFloor === null || f <= this.focusFloor;
      this.floorGroups[f].visible = floorVisible;
      if (floorVisible) visibleFloors++;
      for (const panel of this.facadePanelsByFloor[f]) {
        panel.group.visible = floorVisible && !hiddenSides.has(panel.side);
      }
    }
    if (this.roof) {
      this.roof.group.visible = false;
    }
    return { hiddenSides: [...hiddenSides], visibleFloors };
  }

  /**
   * Smoothly scale emissive windows, neon signage, and stairwell/elevator lighting across Day/Night.
   */
  setNightIntensity(night01) {
    const n = Math.max(0, Math.min(1, Number(night01) || 0));
    this.nightIntensity = n;
    for (const entry of this.nightMaterials) {
      if (entry.mat && 'emissiveIntensity' in entry.mat) {
        entry.mat.emissiveIntensity = THREE.MathUtils.lerp(entry.dayEmissive, entry.nightEmissive, n);
      }
      if (entry.dayOpacity !== undefined && entry.nightOpacity !== undefined) {
        entry.mat.opacity = THREE.MathUtils.lerp(entry.dayOpacity, entry.nightOpacity, n);
      }
    }
    if (this.roof?.beaconMat) {
      this.roof.beaconMat.emissiveIntensity = THREE.MathUtils.lerp(0.65, 1.85, n);
    }
  }

  /**
   * Animate elevator cabs traveling between floors, rotating control room holographic pillars,
   * and pulsing rooftop ownership beacon + aviation warning blinker.
   */
  update(dt = 0.016) {
    this._elapsed += dt;
    const fh = SIM_CONFIG.FLOOR_HEIGHT;

    // Smooth periodic elevator cab travel across floors with brief dwell at ends
    for (const el of this.elevators) {
      const maxFloor = Math.max(1, el.floorCount - 1);
      const cycleDuration = Math.max(4.5, maxFloor * 2.2);
      const raw = ((this._elapsed + el.phaseOffset) % cycleDuration) / cycleDuration;
      // Smooth ping-pong triangle with ease-in-out dwell
      const tri = raw < 0.5 ? raw * 2 : (1 - raw) * 2;
      const eased = tri * tri * (3 - 2 * tri);
      el.cab.position.y = BUILDING_FLOOR_SURFACE_OFFSET + 0.05 + eased * maxFloor * fh;
    }

    // Rotate & gently levitate holographic ownership pillars inside `room_control`
    for (const cp of this.controlPillars) {
      cp.pillar.rotation.y = this._elapsed * 1.4 + cp.phase;
      cp.pillar.position.y = cp.baseY + Math.sin(this._elapsed * 2.4 + cp.phase) * 0.1;
    }

    // Rooftop beacon pulse & aviation light blink
    if (this.roof) {
      if (this.roof.beaconOrb) {
        this.roof.beaconOrb.rotation.y = this._elapsed * 1.2;
      }
      if (this.roof.haloMesh) {
        const s = 1.0 + Math.sin(this._elapsed * 2.2) * 0.07;
        this.roof.haloMesh.scale.set(s, s, 1);
      }
      if (this.roof.aviationRedMat) {
        const blink = Math.sin(this._elapsed * 4.5) > 0.25 ? 1.8 : 0.15;
        this.roof.aviationRedMat.emissiveIntensity = blink;
      }
    }
  }

  getFloorAnchorWorld(floorIndex) {
    return {
      x: this.recipe.x,
      y: getFloorY(floorIndex),
      z: this.recipe.z,
    };
  }

  getRoomAnchorWorld(floorIndex, roomIdx = 0) {
    const entry = this.roomInstances.find((r) => r.floorIndex === floorIndex && r.roomIndex === roomIdx);
    if (!entry) return getRoomWorldCenter(this.recipe, floorIndex, roomIdx);
    return {
      x: this.recipe.x + entry.localX,
      y: this.floorGroups[floorIndex].position.y,
      z: this.recipe.z + entry.localZ,
    };
  }

  getCoreAnchorWorld(coreType, floorIndex = 0) {
    const match =
      this.stairwells.find((s) => s.core.type === coreType) ||
      this.elevators.find((e) => e.core.type === coreType);
    if (!match) {
      return { x: this.recipe.x, y: getFloorY(floorIndex), z: this.recipe.z };
    }
    return {
      x: this.recipe.x + match.group.position.x,
      y: match.group.position.y + floorIndex * SIM_CONFIG.FLOOR_HEIGHT,
      z: this.recipe.z + match.group.position.z,
    };
  }
}

/**
 * Factory function assembling any building strictly from a `CITY_MAP_BLUEPRINT.buildings[i]` recipe.
 */
export function assembleBuildingFromRecipe(
  recipe,
  textures = createProceduralTextureSet(),
  sharedMats = createSharedBuildingMaterials(textures),
) {
  return new ModularBuildingInstance(recipe, textures, sharedMats);
}

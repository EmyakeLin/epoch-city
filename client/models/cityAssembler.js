/**
 * Epoch City — Modular City Assembler & Dropped Resource Pickups (`client/models/cityAssembler.js`).
 *
 * Dynamically assembles the entire compact urban map strictly from `CITY_MAP_BLUEPRINT`:
 *   - District-themed ground plazas (Downtown, Workshop Street, Black Market, Suburbs)
 *   - Multi-lane asphalt roads, crosswalks, raised sidewalks, and day/night streetlights
 *   - District landmarks: Workshop Street overhead gantries & forge signage, Black Market
 *     clandestine neon archway & hanging lantern/sign clusters, Suburb cover barricades & planters
 *   - All 12 modular buildings via `assembleBuildingFromRecipe`
 *   - Modular 3D Dropped Resource Pickups (`pure_energy` crystal cluster & military `ammo` crate)
 */

import * as THREE from 'three';
import {
  SIM_CONFIG,
  CITY_MAP_BLUEPRINT,
  DISTRICT_ZONES,
  MODULE_TYPES,
} from '../../shared/spec.js';
import {
  createProceduralTextureSet,
  createSharedBuildingMaterials,
  createSignTexture,
} from './sharedMaterials.js';
import { assembleBuildingFromRecipe } from './buildingComponents.js';

function makeBox(w, h, d, mat, x = 0, y = 0, z = 0, name = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (name) mesh.name = name;
  return mesh;
}

function makeCyl(rt, rb, h, segs, mat, x = 0, y = 0, z = 0, name = '') {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (name) mesh.name = name;
  return mesh;
}

/**
 * Check if a world (x, z) point overlaps any building footprint (+ margin).
 */
function overlapsBuilding(x, z, buildings, margin = 1.6) {
  for (const b of buildings) {
    if (
      Math.abs(x - b.x) < b.width * 0.5 + margin &&
      Math.abs(z - b.z) < b.depth * 0.5 + margin
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Check if a world (x, z) point falls inside any road carriageway (+ margin).
 */
function overlapsRoad(x, z, roads, margin = 0.5) {
  for (const r of roads) {
    const minX = Math.min(r.x1, r.x2);
    const maxX = Math.max(r.x1, r.x2);
    const minZ = Math.min(r.z1, r.z2);
    const maxZ = Math.max(r.z1, r.z2);
    const hw = r.width * 0.5 + margin;
    const isHorizontal = Math.abs(r.x2 - r.x1) >= Math.abs(r.z2 - r.z1);
    if (isHorizontal) {
      if (x >= minX - hw && x <= maxX + hw && Math.abs(z - r.z1) <= hw) return true;
    } else {
      if (z >= minZ - hw && z <= maxZ + hw && Math.abs(x - r.x1) <= hw) return true;
    }
  }
  return false;
}

/**
 * Modular Streetlight component that smoothly illuminates at dusk/night.
 */
function createStreetlight(x, z, faceYaw, poleMat, bulbMat, haloMat) {
  const g = new THREE.Group();
  g.name = 'street_lamp';
  g.position.set(x, SIM_CONFIG.SIDEWALK_Y, z);
  g.rotation.y = faceYaw;

  g.add(makeCyl(0.14, 0.2, 0.45, 8, poleMat, 0, 0.22, 0, 'lamp_base'));
  g.add(makeCyl(0.06, 0.1, 4.6, 8, poleMat, 0, 2.55, 0, 'lamp_pole'));
  g.add(makeBox(0.08, 0.08, 1.25, poleMat, 0, 4.82, 0.55, 'lamp_arm'));
  g.add(makeBox(0.32, 0.1, 0.56, poleMat, 0, 4.78, 1.1, 'lamp_head'));

  const bulb = makeBox(0.24, 0.06, 0.44, bulbMat, 0, 4.71, 1.1, 'lamp_bulb');
  bulb.castShadow = false;
  g.add(bulb);

  // Ground pool glow disc visible at night (lightweight alternative to dozens of PointLights)
  const pool = new THREE.Mesh(new THREE.CircleGeometry(2.6, 16), haloMat);
  pool.rotation.x = -Math.PI * 0.5;
  pool.position.set(0, 0.03, 1.15);
  pool.name = 'lamp_ground_pool';
  g.add(pool);

  return g;
}

/**
 * Workshop Street District Feature: Heavy Industrial Overhead Gantry with Forging Signage.
 */
function createWorkshopGantry(x, z, spanWidth, rotationY, sharedMats, nightMaterials) {
  const g = new THREE.Group();
  g.name = 'workshop_gantry';
  g.position.set(x, SIM_CONFIG.SIDEWALK_Y, z);
  g.rotation.y = rotationY;

  const half = spanWidth * 0.5;
  const height = 5.8;

  // Twin steel truss towers on sidewalk edges
  for (const sx of [-1, 1]) {
    g.add(makeBox(0.55, height, 0.55, sharedMats.industrialSteel, sx * half, height * 0.5, 0, 'gantry_tower'));
    g.add(makeBox(0.85, 0.4, 0.85, sharedMats.darkSteel, sx * half, 0.2, 0, 'gantry_foot'));
  }
  // Overhead steel cross-girder bridge
  g.add(makeBox(spanWidth + 0.8, 0.48, 0.65, sharedMats.industrialSteel, 0, height - 0.15, 0, 'gantry_beam'));
  g.add(makeBox(spanWidth, 0.18, 0.45, sharedMats.darkSteel, 0, height + 0.24, 0, 'gantry_top_rail'));

  // Glowing industrial banner signage
  const signTex = createSignTexture('工坊街 · 军械锻造与弹药', '#1c1917', '#fef3c7', '#f59e0b');
  const signMat = new THREE.MeshStandardMaterial({
    map: signTex,
    emissiveMap: signTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.4,
    roughness: 0.35,
  });
  nightMaterials.push({ mat: signMat, dayEmissive: 0.28, nightEmissive: 1.35 });

  const board = makeBox(Math.min(6.4, spanWidth * 0.72), 1.32, 0.18, signMat, 0, height - 0.1, 0.38, 'gantry_sign_front');
  const boardBack = makeBox(Math.min(6.4, spanWidth * 0.72), 1.32, 0.18, signMat, 0, height - 0.1, -0.38, 'gantry_sign_back');
  boardBack.rotation.y = Math.PI;
  g.add(board, boardBack);

  // Amber industrial warning beacons atop towers
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.5,
    roughness: 0.25,
  });
  nightMaterials.push({ mat: amberMat, dayEmissive: 0.3, nightEmissive: 1.8 });
  for (const sx of [-1, 1]) {
    g.add(makeCyl(0.18, 0.22, 0.34, 8, amberMat, sx * half, height + 0.35, 0, 'gantry_beacon'));
  }

  return g;
}

/**
 * Black Market District Feature: Clandestine Neon Archway + Hanging Lantern/Sign Clusters.
 */
function createBlackMarketArchway(x, z, spanWidth, rotationY, sharedMats, nightMaterials) {
  const g = new THREE.Group();
  g.name = 'blackmarket_archway';
  g.position.set(x, SIM_CONFIG.SIDEWALK_Y, z);
  g.rotation.y = rotationY;

  const half = spanWidth * 0.5;
  const height = 5.6;

  const neonPinkMat = new THREE.MeshStandardMaterial({
    color: 0xf0abfc,
    emissive: 0xd946ef,
    emissiveIntensity: 0.65,
    roughness: 0.2,
  });
  const neonCyanMat = new THREE.MeshStandardMaterial({
    color: 0x67e8f9,
    emissive: 0x06b6d4,
    emissiveIntensity: 0.65,
    roughness: 0.2,
  });
  nightMaterials.push({ mat: neonPinkMat, dayEmissive: 0.35, nightEmissive: 1.9 });
  nightMaterials.push({ mat: neonCyanMat, dayEmissive: 0.35, nightEmissive: 1.9 });

  // Dark lacquered gate pillars with neon strip inlays
  for (const sx of [-1, 1]) {
    g.add(makeBox(0.48, height, 0.48, sharedMats.darkSteel, sx * half, height * 0.5, 0, 'bm_pillar'));
    const strip = makeBox(0.1, height - 0.8, 0.1, neonPinkMat, sx * (half - 0.26), height * 0.5, 0.22, 'bm_pillar_neon');
    strip.castShadow = false;
    g.add(strip);
  }
  // Curved-look stepped neo-arch crossbeams
  g.add(makeBox(spanWidth + 1.2, 0.36, 0.54, sharedMats.darkSteel, 0, height - 0.2, 0, 'bm_arch_lower'));
  g.add(makeBox(spanWidth + 1.8, 0.28, 0.72, sharedMats.darkSteel, 0, height + 0.42, 0, 'bm_arch_upper'));

  // Main clandestine neon sign board
  const signTex = createSignTexture('暗影黑市 · 纯能与密约', '#180c24', '#fae8ff', '#d946ef');
  const signMat = new THREE.MeshStandardMaterial({
    map: signTex,
    emissiveMap: signTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.45,
    roughness: 0.28,
  });
  nightMaterials.push({ mat: signMat, dayEmissive: 0.3, nightEmissive: 1.5 });
  g.add(makeBox(Math.min(5.8, spanWidth * 0.68), 1.24, 0.16, signMat, 0, height + 0.08, 0.36, 'bm_sign_front'));
  const backSign = makeBox(Math.min(5.8, spanWidth * 0.68), 1.24, 0.16, signMat, 0, height + 0.08, -0.36, 'bm_sign_back');
  backSign.rotation.y = Math.PI;
  g.add(backSign);

  // Hanging glowing cyberpunk lantern cluster beneath crossbeam
  const lanternOffsets = [-half + 1.1, -1.6, 1.6, half - 1.1];
  lanternOffsets.forEach((lx, idx) => {
    const lMat = idx % 2 === 0 ? neonPinkMat : neonCyanMat;
    g.add(makeCyl(0.02, 0.02, 0.55, 6, sharedMats.darkSteel, lx, height - 0.65, 0, 'lantern_cord'));
    const lantern = makeCyl(0.22, 0.18, 0.48, 8, lMat, lx, height - 1.05, 0, `bm_lantern_${idx}`);
    lantern.castShadow = false;
    g.add(lantern);
  });

  return g;
}

/**
 * Low suburb cover props: concrete Jersey barricades, planters with stylized trees, supply bollards.
 */
function createSuburbCoverProp(kind, x, z, rotY, sharedMats) {
  const g = new THREE.Group();
  g.position.set(x, SIM_CONFIG.SIDEWALK_Y, z);
  g.rotation.y = rotY;
  g.name = `suburb_prop_${kind}`;

  if (kind === 'barricade') {
    g.add(makeBox(2.2, 0.32, 0.66, sharedMats.concrete, 0, 0.16, 0, 'jersey_base'));
    g.add(makeBox(2.16, 0.66, 0.34, sharedMats.concrete, 0, 0.62, 0, 'jersey_wall'));
    g.add(makeBox(2.18, 0.12, 0.36, sharedMats.glowAmber, 0, 0.88, 0, 'jersey_stripe'));
  } else if (kind === 'planter') {
    g.add(makeBox(1.5, 0.58, 1.5, sharedMats.concrete, 0, 0.29, 0, 'planter_box'));
    g.add(makeCyl(0.12, 0.16, 1.2, 8, sharedMats.darkWood, 0, 1.05, 0, 'tree_trunk'));
    const crown1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 0), sharedMats.foliage);
    crown1.position.set(0, 1.95, 0);
    crown1.castShadow = true;
    g.add(crown1);
  } else {
    // Low tactical crate cluster
    g.add(makeBox(1.15, 0.65, 0.72, sharedMats.oliveCrate, -0.25, 0.325, 0, 'cover_crate_1'));
    g.add(makeBox(0.72, 0.55, 0.72, sharedMats.industrialSteel, 0.62, 0.275, 0.1, 'cover_crate_2'));
  }
  return g;
}

/**
 * MODULAR 3D DROPPED RESOURCE PICKUP MODELS:
 *   - 'pure_energy': Glowing crystalline Pure Energy shard cluster (with 50% salvage aura ring!)
 *   - 'ammo': Detailed military Ammo Crate with latches, stenciled bands & visible brass rounds!
 */
export function createDroppedResourceModel(resourceType, amount = 10) {
  const group = new THREE.Group();
  group.name = `pickup_${resourceType}`;
  group.userData.resourceType = resourceType;
  group.userData.amount = amount;

  const isPureEnergy = resourceType === 'pure_energy';
  const animatedParts = [];
  let elapsed = 0;

  if (isPureEnergy) {
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.35,
      roughness: 0.12,
      metalness: 0.25,
      transparent: true,
      opacity: 0.9,
    });
    const coreVioletMat = new THREE.MeshStandardMaterial({
      color: 0xe879f9,
      emissive: 0xa855f7,
      emissiveIntensity: 1.45,
      roughness: 0.14,
      metalness: 0.2,
    });
    const auraRingMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.0,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });

    // Ground 50% salvageable aura ring
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 24), auraRingMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.y = 0.04;
    ring.name = 'pure_energy_salvage_ring';
    group.add(ring);

    // Floating crystalline shard cluster
    const cluster = new THREE.Group();
    cluster.name = 'pure_energy_cluster';
    cluster.position.y = 0.56;

    const mainShard = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), crystalMat);
    mainShard.scale.set(0.75, 1.75, 0.75);
    mainShard.name = 'energy_shard_main';
    cluster.add(mainShard);

    // 4 angled flanking shards
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI * 2) / 4 + 0.4;
      const shard = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        i % 2 === 0 ? coreVioletMat : crystalMat,
      );
      shard.scale.set(0.65, 1.45, 0.65);
      shard.position.set(Math.cos(a) * 0.22, -0.08, Math.sin(a) * 0.22);
      shard.rotation.z = -Math.cos(a) * 0.35;
      shard.rotation.x = Math.sin(a) * 0.35;
      shard.name = `energy_shard_${i}`;
      cluster.add(shard);
    }

    // Orbiting energy halo
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.022, 8, 24), coreVioletMat);
    halo.rotation.x = Math.PI * 0.35;
    halo.name = 'energy_orbit_halo';
    cluster.add(halo);

    group.add(cluster);
    animatedParts.push({ cluster, halo, ring });
  } else {
    // Detailed military Ammo Crate ('ammo')
    const oliveMat = new THREE.MeshStandardMaterial({
      color: 0x4b5e3c,
      roughness: 0.65,
      metalness: 0.28,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x262c28,
      roughness: 0.45,
      metalness: 0.75,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.28,
      metalness: 0.88,
    });
    const amberGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xd97706,
      emissiveIntensity: 0.95,
      roughness: 0.25,
    });
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.85,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    });

    const ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.58, 24), ringMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.y = 0.04;
    ring.name = 'ammo_pickup_ring';
    group.add(ring);

    const crate = new THREE.Group();
    crate.name = 'ammo_crate_body';
    crate.position.y = 0.06;

    // Reinforced main body & beveled lid
    crate.add(makeBox(0.76, 0.36, 0.46, oliveMat, 0, 0.18, 0, 'ammo_box_main'));
    crate.add(makeBox(0.8, 0.09, 0.5, darkMetalMat, 0, 0.38, 0, 'ammo_box_lid'));
    // Corner protective bumpers & carry handles
    for (const sx of [-0.37, 0.37]) {
      crate.add(makeBox(0.06, 0.4, 0.48, darkMetalMat, sx, 0.2, 0, 'ammo_bumper'));
      crate.add(makeBox(0.05, 0.05, 0.22, brassMat, sx * 1.08, 0.28, 0, 'ammo_handle'));
    }
    // Twin front brass clasps + amber stencil stripe
    for (const lx of [-0.18, 0.18]) {
      crate.add(makeBox(0.07, 0.14, 0.05, brassMat, lx, 0.32, 0.24, 'ammo_latch'));
    }
    const stencil = makeBox(0.44, 0.08, 0.03, amberGlowMat, 0, 0.18, 0.235, 'ammo_stencil_stripe');
    stencil.castShadow = false;
    crate.add(stencil);

    // Visible row of brass cartridges nestled in top carrier tray
    for (let i = -2; i <= 2; i++) {
      crate.add(makeCyl(0.025, 0.028, 0.14, 8, brassMat, i * 0.09, 0.48, 0, `ammo_shell_${i}`));
    }

    group.add(crate);
    animatedParts.push({ crate, ring, amberGlowMat });
  }

  return {
    group,
    resourceType,
    amount,
    update(dt = 0.016) {
      elapsed += dt;
      if (isPureEnergy) {
        const { cluster, halo, ring } = animatedParts[0];
        cluster.rotation.y = elapsed * 1.65;
        cluster.position.y = 0.56 + Math.sin(elapsed * 2.8) * 0.09;
        halo.rotation.z = elapsed * 2.4;
        const s = 1.0 + Math.sin(elapsed * 3.0) * 0.08;
        ring.scale.set(s, s, 1);
      } else {
        const { crate, ring, amberGlowMat } = animatedParts[0];
        crate.position.y = 0.06 + Math.sin(elapsed * 2.2) * 0.03;
        crate.rotation.y = Math.sin(elapsed * 0.9) * 0.18;
        amberGlowMat.emissiveIntensity = 0.75 + Math.sin(elapsed * 3.5) * 0.3;
        const s = 1.0 + Math.sin(elapsed * 2.5) * 0.06;
        ring.scale.set(s, s, 1);
      }
    },
  };
}

/**
 * Assemble the complete compact urban city strictly from `CITY_MAP_BLUEPRINT`.
 */
export function assembleCityFromBlueprint(blueprint = CITY_MAP_BLUEPRINT) {
  const textures = createProceduralTextureSet();
  const sharedMats = createSharedBuildingMaterials(textures);

  const root = new THREE.Group();
  root.name = 'epoch_city_root';

  const nightMaterials = [];
  const buildings = [];
  const buildingsById = new Map();

  const bounds = blueprint.bounds;
  const totalW = bounds.maxX - bounds.minX;
  const totalD = bounds.maxZ - bounds.minZ;
  const centerX = (bounds.minX + bounds.maxX) * 0.5;
  const centerZ = (bounds.minZ + bounds.maxZ) * 0.5;

  // 1. Base terrain & urban sidewalk slab
  const baseGroundMat = new THREE.MeshStandardMaterial({
    color: 0x3b444f,
    map: textures.sidewalk,
    roughness: 0.92,
    metalness: 0.04,
  });
  const baseTerrain = makeBox(totalW + 24, 0.25, totalD + 24, baseGroundMat, centerX, SIM_CONFIG.SIDEWALK_Y * 0.5, centerZ, 'city_sidewalk_base');
  baseTerrain.castShadow = false;
  root.add(baseTerrain);

  // 2. District zone ground plaza pads (distinct color/texture identity per district!)
  const zoneVisuals = {
    [DISTRICT_ZONES.DOWNTOWN]: { color: 0x455061, border: 0x38bdf8 },
    [DISTRICT_ZONES.WORKSHOP_STREET]: { color: 0x4c443c, border: 0xf59e0b },
    [DISTRICT_ZONES.BLACK_MARKET]: { color: 0x2a2238, border: 0xd946ef },
    [DISTRICT_ZONES.SUBURB]: { color: 0x56645a, border: 0x64748b },
  };
  const zoneGroup = new THREE.Group();
  zoneGroup.name = 'district_zones';
  for (const z of blueprint.zones) {
    const zv = zoneVisuals[z.type] || zoneVisuals[DISTRICT_ZONES.DOWNTOWN];
    const zMat = new THREE.MeshStandardMaterial({
      color: zv.color,
      map: z.type === DISTRICT_ZONES.WORKSHOP_STREET ? textures.industrialMetal : textures.sidewalk,
      roughness: 0.88,
      metalness: 0.08,
    });
    const pad = makeBox(z.w, 0.04, z.d, zMat, z.x, SIM_CONFIG.SIDEWALK_Y + 0.01, z.z, `zone_pad_${z.id}`);
    pad.castShadow = false;
    zoneGroup.add(pad);

    // Subtle glowing corner zone markers
    const bMat = new THREE.MeshStandardMaterial({
      color: zv.border,
      emissive: zv.border,
      emissiveIntensity: 0.35,
      roughness: 0.3,
    });
    nightMaterials.push({ mat: bMat, dayEmissive: 0.18, nightEmissive: 1.05 });
    const trim = makeBox(z.w, 0.03, 0.18, bMat, z.x, SIM_CONFIG.SIDEWALK_Y + 0.035, z.z - z.d * 0.5, `zone_trim_n_${z.id}`);
    const trimS = makeBox(z.w, 0.03, 0.18, bMat, z.x, SIM_CONFIG.SIDEWALK_Y + 0.035, z.z + z.d * 0.5, `zone_trim_s_${z.id}`);
    trim.castShadow = false;
    trimS.castShadow = false;
    zoneGroup.add(trim, trimS);
  }
  root.add(zoneGroup);

  // 3. Multi-lane asphalt roads, dashed lane markings, curbs & crosswalks
  const roadGroup = new THREE.Group();
  roadGroup.name = 'city_roads';
  const asphaltMat = new THREE.MeshStandardMaterial({
    color: 0x262b33,
    map: textures.asphalt,
    roughness: 0.9,
    metalness: 0.05,
  });
  const laneMarkMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.7,
  });
  const avenueMarkMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.65,
  });

  for (const r of blueprint.roads) {
    const isH = Math.abs(r.x2 - r.x1) >= Math.abs(r.z2 - r.z1);
    const len = Math.hypot(r.x2 - r.x1, r.z2 - r.z1);
    const cx = (r.x1 + r.x2) * 0.5;
    const cz = (r.z1 + r.z2) * 0.5;
    const rw = isH ? len : r.width;
    const rd = isH ? r.width : len;

    // Slight recess/overlay asphalt surface flush at sidewalk edge
    const surface = makeBox(rw, 0.06, rd, asphaltMat, cx, SIM_CONFIG.SIDEWALK_Y + 0.02, cz, `road_${r.id}`);
    surface.castShadow = false;
    roadGroup.add(surface);

    // Center lane dashes
    const dashStep = 5.5;
    const dashCount = Math.floor(len / dashStep);
    const markMat = r.kind === 'avenue' ? avenueMarkMat : laneMarkMat;
    for (let i = 0; i < dashCount; i++) {
      const t = -len * 0.5 + (i + 0.5) * dashStep;
      const dx = isH ? cx + t : cx;
      const dz = isH ? cz : cz + t;
      // Leave major intersections crisp
      if (Math.abs(dx) < 5.2 && Math.abs(dz) < 5.2) continue;
      const dash = makeBox(
        isH ? 2.4 : 0.18,
        0.02,
        isH ? 0.18 : 2.4,
        markMat,
        dx,
        SIM_CONFIG.SIDEWALK_Y + 0.06,
        dz,
        `dash_${r.id}_${i}`,
      );
      dash.castShadow = false;
      roadGroup.add(dash);
    }
  }

  // Zebra crosswalk stripes around central downtown intersection (0, 0)
  for (let i = -3; i <= 3; i++) {
    const offset = i * 1.15;
    for (const s of [-6.2, 6.2]) {
      const cw1 = makeBox(1.8, 0.02, 0.55, laneMarkMat, s, SIM_CONFIG.SIDEWALK_Y + 0.062, offset, 'crosswalk_ew');
      const cw2 = makeBox(0.55, 0.02, 1.8, laneMarkMat, offset, SIM_CONFIG.SIDEWALK_Y + 0.062, s, 'crosswalk_ns');
      cw1.castShadow = false;
      cw2.castShadow = false;
      roadGroup.add(cw1, cw2);
    }
  }
  root.add(roadGroup);

  // 4. Streetlights along avenues & streets (dynamically glow at night!)
  const lampGroup = new THREE.Group();
  lampGroup.name = 'city_streetlights';
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    emissive: 0xffd27d,
    emissiveIntensity: 0.1,
    roughness: 0.2,
  });
  const lampHaloMat = new THREE.MeshStandardMaterial({
    color: 0xffd27d,
    emissive: 0xffb74d,
    emissiveIntensity: 0.8,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  nightMaterials.push({ mat: lampBulbMat, dayEmissive: 0.08, nightEmissive: 2.2 });
  nightMaterials.push({ mat: lampHaloMat, dayEmissive: 0.0, nightEmissive: 1.0, dayOpacity: 0.0, nightOpacity: 0.34 });

  let lampCount = 0;
  for (const r of blueprint.roads) {
    const isH = Math.abs(r.x2 - r.x1) >= Math.abs(r.z2 - r.z1);
    const start = isH ? Math.min(r.x1, r.x2) : Math.min(r.z1, r.z2);
    const end = isH ? Math.max(r.x1, r.x2) : Math.max(r.z1, r.z2);
    const step = r.kind === 'avenue' ? 22 : 24;
    const edgeOff = r.width * 0.5 + 1.05;

    for (let p = start + 8; p <= end - 8; p += step) {
      for (const side of [-1, 1]) {
        const lx = isH ? p : r.x1 + side * edgeOff;
        const lz = isH ? r.z1 + side * edgeOff : p;
        if (overlapsBuilding(lx, lz, blueprint.buildings, 1.3)) continue;
        if (overlapsRoad(lx, lz, blueprint.roads, 0.2)) continue;
        const yaw = isH ? (side > 0 ? Math.PI : 0) : (side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
        lampGroup.add(createStreetlight(lx, lz, yaw, sharedMats.darkSteel, lampBulbMat, lampHaloMat));
        lampCount++;
      }
    }
  }
  root.add(lampGroup);

  // 5. District Landmarks & Environmental Storytelling Props
  const propsGroup = new THREE.Group();
  propsGroup.name = 'district_landmarks_and_props';

  // Workshop Street overhead gantries spanning r_ew_south near (-50, 32) and r_ns_west near (-44, 24)
  propsGroup.add(createWorkshopGantry(-52, 32, 8.6, Math.PI * 0.5, sharedMats, nightMaterials));
  propsGroup.add(createWorkshopGantry(-44, 18, 8.6, 0, sharedMats, nightMaterials));

  // Black Market clandestine neon archway & lantern clusters spanning r_ew_north near (50, -32) & r_ns_east near (44, -20)
  propsGroup.add(createBlackMarketArchway(52, -32, 8.6, Math.PI * 0.5, sharedMats, nightMaterials));
  propsGroup.add(createBlackMarketArchway(44, -16, 8.6, 0, sharedMats, nightMaterials));

  // Downtown plaza planters & signage totems at corners near central intersection
  const downtownDecorCoords = [
    [-7.5, -7.5],
    [7.5, -7.5],
    [-7.5, 7.5],
    [7.5, 7.5],
  ];
  for (const [px, pz] of downtownDecorCoords) {
    if (!overlapsBuilding(px, pz, blueprint.buildings, 1.0) && !overlapsRoad(px, pz, blueprint.roads, 0.4)) {
      propsGroup.add(createSuburbCoverProp('planter', px, pz, 0, sharedMats));
    }
  }

  // Suburb low tactical cover props (barricades, planters, supply crate clusters)
  const suburbPropSpecs = [
    { kind: 'barricade', x: -56, z: -8, rotY: 0.1 },
    { kind: 'barricade', x: -56, z: -26, rotY: Math.PI * 0.5 },
    { kind: 'crates', x: -74, z: -8, rotY: 0.4 },
    { kind: 'planter', x: -74, z: -28, rotY: 0 },
    { kind: 'barricade', x: 56, z: 8, rotY: -0.1 },
    { kind: 'barricade', x: 56, z: 26, rotY: Math.PI * 0.5 },
    { kind: 'crates', x: 74, z: 8, rotY: -0.3 },
    { kind: 'planter', x: 74, z: 28, rotY: 0 },
    { kind: 'barricade', x: -12, z: -42, rotY: 0 },
    { kind: 'barricade', x: 12, z: 42, rotY: 0 },
    { kind: 'planter', x: -34, z: -42, rotY: 0 },
    { kind: 'planter', x: 34, z: 42, rotY: 0 },
    { kind: 'crates', x: -66, z: 24, rotY: 0.25 },
    { kind: 'crates', x: 66, z: -24, rotY: -0.25 },
  ];
  for (const sp of suburbPropSpecs) {
    if (!overlapsBuilding(sp.x, sp.z, blueprint.buildings, 1.2) && !overlapsRoad(sp.x, sp.z, blueprint.roads, 0.5)) {
      propsGroup.add(createSuburbCoverProp(sp.kind, sp.x, sp.z, sp.rotY, sharedMats));
    }
  }

  // Highlight pylons beside Shops & Training buildings so tactical facilities read instantly from camera
  for (const b of blueprint.buildings) {
    const allRooms = b.floors.flatMap((fl) => fl.rooms || []);
    const isTraining = allRooms.includes(MODULE_TYPES.ROOM_TRAINING);
    const isShop = allRooms.includes(MODULE_TYPES.ROOM_SHOP);
    if (!isTraining && !isShop) continue;

    const label = isTraining ? '训练场 · 战术培养' : '补给商店 · 装备卡牌';
    const accent = isTraining ? '#22c55e' : '#38bdf8';
    const pTex = createSignTexture(label, '#0f172a', '#f8fafc', accent);
    const pMat = new THREE.MeshStandardMaterial({
      map: pTex,
      emissiveMap: pTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.35,
      roughness: 0.3,
    });
    nightMaterials.push({ mat: pMat, dayEmissive: 0.25, nightEmissive: 1.3 });

    // Place small freestanding pylon beside building corner clear of roads
    const px = b.x + (b.entranceSide === 'east' ? b.width * 0.5 + 1.6 : b.entranceSide === 'west' ? -b.width * 0.5 - 1.6 : b.width * 0.5 + 1.2);
    const pz = b.z + (b.entranceSide === 'south' ? b.depth * 0.5 + 1.4 : b.entranceSide === 'north' ? -b.depth * 0.5 - 1.4 : 0);
    if (!overlapsRoad(px, pz, blueprint.roads, 0.4) && !overlapsBuilding(px, pz, blueprint.buildings, 0.6)) {
      const pylon = new THREE.Group();
      pylon.name = `facility_pylon_${b.id}`;
      pylon.position.set(px, SIM_CONFIG.SIDEWALK_Y, pz);
      pylon.add(makeBox(0.35, 3.2, 0.35, sharedMats.darkSteel, 0, 1.6, 0, 'pylon_post'));
      pylon.add(makeBox(2.4, 0.72, 0.14, pMat, 0, 2.75, 0, 'pylon_sign'));
      propsGroup.add(pylon);
    }
  }
  root.add(propsGroup);

  // 6. Dynamically assemble ALL buildings strictly via `assembleBuildingFromRecipe`!
  const buildingsGroup = new THREE.Group();
  buildingsGroup.name = 'modular_buildings';
  for (const recipe of blueprint.buildings) {
    const instance = assembleBuildingFromRecipe(recipe, textures, sharedMats);
    buildingsGroup.add(instance.group);
    buildings.push(instance);
    buildingsById.set(recipe.id, instance);
  }
  root.add(buildingsGroup);

  // Aggregate modular component telemetry
  const totalStats = {
    buildings: buildings.length,
    floors: 0,
    floorSlabs: 0,
    facadeWalls: 0,
    rooms: 0,
    stairwells: 0,
    elevators: 0,
    roofs: 0,
    streetlights: lampCount,
    roomsByType: {},
  };
  for (const b of buildings) {
    totalStats.floors += b.componentStats.floors;
    totalStats.floorSlabs += b.componentStats.floorSlabs;
    totalStats.facadeWalls += b.componentStats.facadeWalls;
    totalStats.rooms += b.componentStats.rooms;
    totalStats.stairwells += b.componentStats.stairwells;
    totalStats.elevators += b.componentStats.elevators;
    totalStats.roofs += b.componentStats.roofs;
    for (const [rt, count] of Object.entries(b.componentStats.roomsByType)) {
      totalStats.roomsByType[rt] = (totalStats.roomsByType[rt] || 0) + count;
    }
  }

  return {
    root,
    buildings,
    buildingsById,
    textures,
    sharedMats,
    stats: totalStats,

    setBuildingOwner(buildingId, factionId) {
      const b = buildingsById.get(buildingId);
      return b ? b.setOwner(factionId) : null;
    },

    setCutaway(enabled, focusFloor = null, cameraWorldPos = null, buildingIds = null) {
      for (const b of buildings) {
        if (buildingIds && !buildingIds.includes(b.id)) {
          b.setCutaway(false);
        } else {
          b.setCutaway(enabled, focusFloor, cameraWorldPos);
        }
      }
    },

    setNightIntensity(night01) {
      const n = Math.max(0, Math.min(1, Number(night01) || 0));
      for (const entry of nightMaterials) {
        if (entry.mat && 'emissiveIntensity' in entry.mat) {
          entry.mat.emissiveIntensity = THREE.MathUtils.lerp(entry.dayEmissive, entry.nightEmissive, n);
        }
        if (entry.dayOpacity !== undefined && entry.nightOpacity !== undefined) {
          entry.mat.opacity = THREE.MathUtils.lerp(entry.dayOpacity, entry.nightOpacity, n);
        }
      }
      for (const b of buildings) {
        b.setNightIntensity(n);
      }
    },

    update(dt = 0.016) {
      for (const b of buildings) {
        b.update(dt);
      }
    },
  };
}

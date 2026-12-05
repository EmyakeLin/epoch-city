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

export const GROUND_LAYERS = Object.freeze({
  SIDEWALK_BASE_TOP: 0.250,
  ZONE_PAD_TOP: 0.254,
  ZONE_TRIM_TOP: 0.258,
  ROAD_TOP: 0.264,
  LANE_DASH_TOP: 0.270,
  CROSSWALK_TOP: 0.272,
  OUTDOOR_SOLID_MAX: 0.274,
  LAMP_POOL_Y: 0.276,
  GROUND_WALK_Y: 0.278,
  BUILDING_GROUND_FLOOR_TOP: 0.310,
});

export const GROUND_WALK_Y = GROUND_LAYERS.GROUND_WALK_Y;

function makeBox(w, h, d, mat, x = 0, y = 0, z = 0, name = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (name) mesh.name = name;
  return mesh;
}

/**
 * Create a horizontal ground box with world-space planar top UVs so subdivided
 * zone plaza pads and split road segments tile seamlessly with zero stretching.
 */
function makeTiledGroundBox(w, h, d, mat, x, y, z, tileSize = 8, name = '') {
  const geom = new THREE.BoxGeometry(w, h, d);
  const pos = geom.attributes.position;
  const norm = geom.attributes.normal;
  const uv = geom.attributes.uv;
  if (pos && norm && uv) {
    for (let i = 0; i < pos.count; i++) {
      const ny = norm.getY(i);
      if (Math.abs(ny) > 0.5) {
        const wx = pos.getX(i) + x;
        const wz = pos.getZ(i) + z;
        uv.setXY(i, wx / tileSize, wz / tileSize);
      }
    }
    uv.needsUpdate = true;
  }
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  if (name) mesh.name = name;
  return mesh;
}

function rectsOverlap(a, b, eps = 1e-4) {
  return (
    Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > eps &&
    Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) > eps
  );
}

function expandRect(r, pad) {
  return {
    minX: r.minX - pad,
    maxX: r.maxX + pad,
    minZ: r.minZ - pad,
    maxZ: r.maxZ + pad,
  };
}

/**
 * Exact 2D axis-aligned rectangle subtraction (`rect \ cut`), returning 0..4 disjoint pieces.
 */
function subtractRect(rect, cut, eps = 1e-4) {
  const ox0 = Math.max(rect.minX, cut.minX);
  const ox1 = Math.min(rect.maxX, cut.maxX);
  const oz0 = Math.max(rect.minZ, cut.minZ);
  const oz1 = Math.min(rect.maxZ, cut.maxZ);
  if (ox1 - ox0 <= eps || oz1 - oz0 <= eps) {
    return [rect];
  }
  const out = [];
  if (oz0 - rect.minZ > eps) {
    out.push({ minX: rect.minX, maxX: rect.maxX, minZ: rect.minZ, maxZ: oz0 });
  }
  if (rect.maxZ - oz1 > eps) {
    out.push({ minX: rect.minX, maxX: rect.maxX, minZ: oz1, maxZ: rect.maxZ });
  }
  if (ox0 - rect.minX > eps) {
    out.push({ minX: rect.minX, maxX: ox0, minZ: oz0, maxZ: oz1 });
  }
  if (rect.maxX - ox1 > eps) {
    out.push({ minX: ox1, maxX: rect.maxX, minZ: oz0, maxZ: oz1 });
  }
  return out;
}

function subtractRectList(rects, cuts, minSize = 0.08) {
  let current = rects;
  for (const cut of cuts) {
    const next = [];
    for (const r of current) {
      for (const piece of subtractRect(r, cut)) {
        if (piece.maxX - piece.minX >= minSize && piece.maxZ - piece.minZ >= minSize) {
          next.push(piece);
        }
      }
    }
    current = next;
    if (current.length === 0) break;
  }
  return current;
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

  // Ground pool glow disc strictly at world y = 0.276 (local 0.026 above SIDEWALK_Y = 0.250)
  const pool = new THREE.Mesh(new THREE.CircleGeometry(2.4, 16), haloMat);
  pool.rotation.x = -Math.PI * 0.5;
  pool.position.set(0, GROUND_LAYERS.LAMP_POOL_Y - SIM_CONFIG.SIDEWALK_Y, 1.15);
  pool.name = 'lamp_ground_pool';
  pool.userData.isLightDecal = true;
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
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });

    // Ground 50% salvageable aura ring
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 24), auraRingMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.y = 0.016;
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
      color: 0x6f8558,
      roughness: 0.65,
      metalness: 0.22,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      roughness: 0.44,
      metalness: 0.48,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.30,
      metalness: 0.56,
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
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });

    const ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.58, 24), ringMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.y = 0.016;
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

  // 1. Base terrain & sunlit warm-stone urban sidewalk slab (strict top y = 0.250)
  const baseGroundTex = textures.sidewalk.clone();
  baseGroundTex.repeat.set(1, 1);
  baseGroundTex.needsUpdate = true;
  const baseGroundMat = new THREE.MeshStandardMaterial({
    color: 0xc5bfb3,
    map: baseGroundTex,
    roughness: 0.88,
    metalness: 0.04,
  });
  const baseTerrain = makeTiledGroundBox(
    totalW + 24,
    GROUND_LAYERS.SIDEWALK_BASE_TOP,
    totalD + 24,
    baseGroundMat,
    centerX,
    GROUND_LAYERS.SIDEWALK_BASE_TOP * 0.5,
    centerZ,
    10,
    'city_sidewalk_base',
  );
  baseTerrain.userData.groundLayer = 'sidewalk_base';
  root.add(baseTerrain);

  // Precompute road & building exclusion rectangles so ZERO ground layers ever overlap coplanarly!
  const ewRoadDefs = [];
  const nsRoadDefs = [];
  const allRoadRects = [];
  for (const r of blueprint.roads) {
    const isH = Math.abs(r.x2 - r.x1) >= Math.abs(r.z2 - r.z1);
    const minX = isH ? Math.min(r.x1, r.x2) : r.x1 - r.width * 0.5;
    const maxX = isH ? Math.max(r.x1, r.x2) : r.x1 + r.width * 0.5;
    const minZ = isH ? r.z1 - r.width * 0.5 : Math.min(r.z1, r.z2);
    const maxZ = isH ? r.z1 + r.width * 0.5 : Math.max(r.z1, r.z2);
    const rect = { minX, maxX, minZ, maxZ };
    allRoadRects.push(rect);
    if (isH) ewRoadDefs.push({ road: r, rect });
    else nsRoadDefs.push({ road: r, rect });
  }
  const ewRoadRects = ewRoadDefs.map((d) => d.rect);
  const roadCutRects = allRoadRects.map((r) => expandRect(r, 0.02));
  const buildingCutRects = blueprint.buildings.map((b) => ({
    minX: b.x - b.width * 0.5 - 0.16,
    maxX: b.x + b.width * 0.5 + 0.16,
    minZ: b.z - b.depth * 0.5 - 0.16,
    maxZ: b.z + b.depth * 0.5 + 0.16,
  }));

  // 2. District zone ground plaza pads (strictly non-overlapping, subtracted from roads & buildings, y_top = 0.254!)
  const zoneVisuals = {
    [DISTRICT_ZONES.DOWNTOWN]: { color: 0xb8b2a6, border: 0x1463f3 },
    [DISTRICT_ZONES.WORKSHOP_STREET]: { color: 0xc5b6a0, border: 0xf0a202 },
    [DISTRICT_ZONES.BLACK_MARKET]: { color: 0x8e86a4, border: 0xd946ef },
    [DISTRICT_ZONES.SUBURB]: { color: 0xbac4b4, border: 0x00a372 },
  };
  const zoneGroup = new THREE.Group();
  zoneGroup.name = 'district_zones';
  const placedZoneRects = [];
  const placedTrimRects = [];
  const zonePadThickness = GROUND_LAYERS.ZONE_PAD_TOP - GROUND_LAYERS.SIDEWALK_BASE_TOP; // 0.004m
  const zoneTrimThickness = GROUND_LAYERS.ZONE_TRIM_TOP - GROUND_LAYERS.ZONE_PAD_TOP; // 0.004m

  const plazaSidewalkTex = textures.sidewalk.clone();
  plazaSidewalkTex.repeat.set(1, 1);
  plazaSidewalkTex.needsUpdate = true;
  const plazaWorkshopTex = textures.industrialMetal.clone();
  plazaWorkshopTex.repeat.set(1, 1);
  plazaWorkshopTex.needsUpdate = true;

  for (const z of blueprint.zones) {
    const zv = zoneVisuals[z.type] || zoneVisuals[DISTRICT_ZONES.DOWNTOWN];
    const zMat = new THREE.MeshStandardMaterial({
      color: zv.color,
      map: z.type === DISTRICT_ZONES.WORKSHOP_STREET ? plazaWorkshopTex : plazaSidewalkTex,
      roughness: 0.84,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -0.5,
      polygonOffsetUnits: -0.5,
    });
    const rawZoneRect = {
      minX: z.x - z.w * 0.5,
      maxX: z.x + z.w * 0.5,
      minZ: z.z - z.d * 0.5,
      maxZ: z.z + z.d * 0.5,
    };

    // Subtract previously placed zones, all roads, and all building footprints -> 0 coplanar overlap!
    const zonePieces = subtractRectList(
      [rawZoneRect],
      [...placedZoneRects, ...roadCutRects, ...buildingCutRects],
      0.15,
    );
    zonePieces.forEach((p, idx) => {
      const pw = p.maxX - p.minX;
      const pd = p.maxZ - p.minZ;
      const px = (p.minX + p.maxX) * 0.5;
      const pz = (p.minZ + p.maxZ) * 0.5;
      const pad = makeTiledGroundBox(
        pw,
        zonePadThickness,
        pd,
        zMat,
        px,
        GROUND_LAYERS.ZONE_PAD_TOP - zonePadThickness * 0.5,
        pz,
        8,
        `zone_pad_${z.id}_${idx}`,
      );
      pad.userData.groundLayer = 'zone_pad';
      zoneGroup.add(pad);
    });

    // Subtle luminous district perimeter trim strips strictly outside roads, buildings & other zones (y_top = 0.258)
    const bMat = new THREE.MeshStandardMaterial({
      color: zv.border,
      emissive: zv.border,
      emissiveIntensity: 0.26,
      roughness: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    nightMaterials.push({ mat: bMat, dayEmissive: 0.16, nightEmissive: 1.05 });

    const trimW = 0.20;
    const rawTrimRects = [
      { minX: rawZoneRect.minX, maxX: rawZoneRect.maxX, minZ: rawZoneRect.minZ, maxZ: rawZoneRect.minZ + trimW },
      { minX: rawZoneRect.minX, maxX: rawZoneRect.maxX, minZ: rawZoneRect.maxZ - trimW, maxZ: rawZoneRect.maxZ },
      { minX: rawZoneRect.minX, maxX: rawZoneRect.minX + trimW, minZ: rawZoneRect.minZ + trimW, maxZ: rawZoneRect.maxZ - trimW },
      { minX: rawZoneRect.maxX - trimW, maxX: rawZoneRect.maxX, minZ: rawZoneRect.minZ + trimW, maxZ: rawZoneRect.maxZ - trimW },
    ];
    const trimCuts = [
      ...placedZoneRects,
      ...placedTrimRects,
      ...allRoadRects.map((r) => expandRect(r, 0.12)),
      ...buildingCutRects.map((r) => expandRect(r, 0.08)),
    ];
    const trimPieces = subtractRectList(rawTrimRects, trimCuts, 0.25);
    trimPieces.forEach((tp, idx) => {
      const tw = tp.maxX - tp.minX;
      const td = tp.maxZ - tp.minZ;
      const tx = (tp.minX + tp.maxX) * 0.5;
      const tz = (tp.minZ + tp.maxZ) * 0.5;
      const trim = makeBox(
        tw,
        zoneTrimThickness,
        td,
        bMat,
        tx,
        GROUND_LAYERS.ZONE_TRIM_TOP - zoneTrimThickness * 0.5,
        tz,
        `zone_trim_${z.id}_${idx}`,
      );
      trim.castShadow = false;
      trim.userData.groundLayer = 'zone_trim';
      zoneGroup.add(trim);
      placedTrimRects.push(tp);
    });

    placedZoneRects.push(rawZoneRect);
  }
  root.add(zoneGroup);

  // 3. Multi-lane asphalt roads, dashed lane markings & crosswalks (0 intersection coplanar overlap!)
  const roadGroup = new THREE.Group();
  roadGroup.name = 'city_roads';
  const roadAsphaltTex = textures.asphalt.clone();
  roadAsphaltTex.repeat.set(1, 1);
  roadAsphaltTex.needsUpdate = true;
  const asphaltMat = new THREE.MeshStandardMaterial({
    color: 0x748296,
    map: roadAsphaltTex,
    roughness: 0.88,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const laneMarkMat = new THREE.MeshStandardMaterial({
    color: 0xf5f2eb,
    roughness: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const avenueMarkMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.60,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const roadThickness = 0.020;
  const roadCenterY = GROUND_LAYERS.ROAD_TOP - roadThickness * 0.5; // 0.254 -> top = 0.264

  // 3a. Place ALL East-West roads continuously at y_top = 0.264
  const placedRoadRects = [];
  for (const { road: r, rect } of ewRoadDefs) {
    const pieces = subtractRectList([rect], placedRoadRects, 0.08);
    pieces.forEach((p, idx) => {
      const pw = p.maxX - p.minX;
      const pd = p.maxZ - p.minZ;
      const px = (p.minX + p.maxX) * 0.5;
      const pz = (p.minZ + p.maxZ) * 0.5;
      const surface = makeTiledGroundBox(
        pw,
        roadThickness,
        pd,
        asphaltMat,
        px,
        roadCenterY,
        pz,
        7,
        idx === 0 ? `road_${r.id}` : `road_${r.id}_seg_${idx}`,
      );
      surface.userData.groundLayer = 'road';
      roadGroup.add(surface);
      placedRoadRects.push(p);
    });
  }

  // 3b. Split ALL North-South roads cleanly around every EW road so intersections are SINGLE-LAYER (0 Z-fighting!)
  for (const { road: r, rect } of nsRoadDefs) {
    const pieces = subtractRectList([rect], [...ewRoadRects, ...placedRoadRects], 0.08);
    pieces.forEach((p, idx) => {
      const pw = p.maxX - p.minX;
      const pd = p.maxZ - p.minZ;
      const px = (p.minX + p.maxX) * 0.5;
      const pz = (p.minZ + p.maxZ) * 0.5;
      const surface = makeTiledGroundBox(
        pw,
        roadThickness,
        pd,
        asphaltMat,
        px,
        roadCenterY,
        pz,
        7,
        `road_${r.id}_seg_${idx}`,
      );
      surface.userData.groundLayer = 'road';
      roadGroup.add(surface);
      placedRoadRects.push(p);
    });
  }

  // 3c. Zebra crosswalk stripes around central downtown intersection (0, 0) at y_top = 0.272 (+8mm above road!)
  const crosswalkThickness = GROUND_LAYERS.CROSSWALK_TOP - GROUND_LAYERS.ROAD_TOP; // 0.008m
  const crosswalkCenterY = GROUND_LAYERS.CROSSWALK_TOP - crosswalkThickness * 0.5;
  const crosswalkRects = [];
  for (let i = -3; i <= 3; i++) {
    const offset = i * 1.25;
    for (const s of [-7.4, 7.4]) {
      const cw1 = makeBox(1.8, crosswalkThickness, 0.55, laneMarkMat, s, crosswalkCenterY, offset, 'crosswalk_ew');
      const cw2 = makeBox(0.55, crosswalkThickness, 1.8, laneMarkMat, offset, crosswalkCenterY, s, 'crosswalk_ns');
      cw1.castShadow = false;
      cw2.castShadow = false;
      cw1.userData.groundLayer = 'crosswalk';
      cw2.userData.groundLayer = 'crosswalk';
      roadGroup.add(cw1, cw2);
      crosswalkRects.push(
        { minX: s - 0.9, maxX: s + 0.9, minZ: offset - 0.275, maxZ: offset + 0.275 },
        { minX: offset - 0.275, maxX: offset + 0.275, minZ: s - 0.9, maxZ: s + 0.9 },
      );
    }
  }
  const crosswalkGuardRects = crosswalkRects.map((c) => expandRect(c, 0.35));

  // 3d. Center lane dashes at y_top = 0.270 (+6mm above road), strictly skipping ALL intersections & crosswalks!
  const dashThickness = GROUND_LAYERS.LANE_DASH_TOP - GROUND_LAYERS.ROAD_TOP; // 0.006m
  const dashCenterY = GROUND_LAYERS.LANE_DASH_TOP - dashThickness * 0.5;
  const placedDashRects = [];
  for (const r of blueprint.roads) {
    const isH = Math.abs(r.x2 - r.x1) >= Math.abs(r.z2 - r.z1);
    const len = Math.hypot(r.x2 - r.x1, r.z2 - r.z1);
    const cx = (r.x1 + r.x2) * 0.5;
    const cz = (r.z1 + r.z2) * 0.5;
    const dashStep = 5.5;
    const dashCount = Math.floor(len / dashStep);
    const markMat = r.kind === 'avenue' ? avenueMarkMat : laneMarkMat;
    const perpGuardRects = (isH ? nsRoadDefs : ewRoadDefs).map((d) => expandRect(d.rect, 0.9));

    for (let i = 0; i < dashCount; i++) {
      const t = -len * 0.5 + (i + 0.5) * dashStep;
      const dx = isH ? cx + t : cx;
      const dz = isH ? cz : cz + t;
      const dw = isH ? 2.4 : 0.18;
      const dd = isH ? 0.18 : 2.4;
      const dashRect = {
        minX: dx - dw * 0.5,
        maxX: dx + dw * 0.5,
        minZ: dz - dd * 0.5,
        maxZ: dz + dd * 0.5,
      };
      if (perpGuardRects.some((g) => rectsOverlap(dashRect, g))) continue;
      if (crosswalkGuardRects.some((g) => rectsOverlap(dashRect, g))) continue;
      if (placedDashRects.some((g) => rectsOverlap(dashRect, g))) continue;

      const dash = makeBox(dw, dashThickness, dd, markMat, dx, dashCenterY, dz, `dash_${r.id}_${i}`);
      dash.castShadow = false;
      dash.userData.groundLayer = 'lane_dash';
      roadGroup.add(dash);
      placedDashRects.push(dashRect);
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
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  nightMaterials.push({ mat: lampBulbMat, dayEmissive: 0.08, nightEmissive: 2.2 });
  nightMaterials.push({ mat: lampHaloMat, dayEmissive: 0.0, nightEmissive: 1.0, dayOpacity: 0.0, nightOpacity: 0.34 });

  let lampCount = 0;
  const placedLampPools = [];
  for (const r of blueprint.roads) {
    const isH = Math.abs(r.x2 - r.x1) >= Math.abs(r.z2 - r.z1);
    const start = isH ? Math.min(r.x1, r.x2) : Math.min(r.z1, r.z2);
    const end = isH ? Math.max(r.x1, r.x2) : Math.max(r.z1, r.z2);
    const step = r.kind === 'avenue' ? 32 : 36;
    const edgeOff = r.width * 0.5 + 1.05;

    for (let p = start + 8; p <= end - 8; p += step) {
      for (const side of [-1, 1]) {
        const lx = isH ? p : r.x1 + side * edgeOff;
        const lz = isH ? r.z1 + side * edgeOff : p;
        if (overlapsBuilding(lx, lz, blueprint.buildings, 1.3)) continue;
        if (overlapsRoad(lx, lz, blueprint.roads, 0.2)) continue;
        const yaw = isH ? (side > 0 ? Math.PI : 0) : (side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
        // Ensure light pool disc centers stay clear of each other (> 5.0m) so decals never overlap
        const poolX = lx + Math.sin(yaw) * 1.15;
        const poolZ = lz + Math.cos(yaw) * 1.15;
        if (placedLampPools.some((pt) => Math.hypot(pt.x - poolX, pt.z - poolZ) < 5.0)) continue;
        placedLampPools.push({ x: poolX, z: poolZ });
        lampGroup.add(createStreetlight(lx, lz, yaw, sharedMats.darkSteel, lampBulbMat, lampHaloMat));
        lampCount++;
      }
    }
  }
  root.add(lampGroup);

  // 5. District Landmarks & Environmental Storytelling Props
  const propsGroup = new THREE.Group();
  propsGroup.name = 'district_landmarks_and_props';

  // Workshop Street overhead gantries spanning r_ew_south near (-102, 58) and r_ns_west near (-68, 30)
  propsGroup.add(createWorkshopGantry(-102, 58, 10.2, Math.PI * 0.5, sharedMats, nightMaterials));
  propsGroup.add(createWorkshopGantry(-68, 30, 10.2, 0, sharedMats, nightMaterials));

  // Black Market clandestine neon archway & lantern clusters spanning r_ew_north near (102, -58) & r_ns_east near (68, -30)
  propsGroup.add(createBlackMarketArchway(102, -58, 10.2, Math.PI * 0.5, sharedMats, nightMaterials));
  propsGroup.add(createBlackMarketArchway(68, -30, 10.2, 0, sharedMats, nightMaterials));

  // Downtown plaza planters & signage totems at corners near central intersection
  const downtownDecorCoords = [
    [-9.5, -9.5],
    [9.5, -9.5],
    [-9.5, 9.5],
    [9.5, 9.5],
  ];
  for (const [px, pz] of downtownDecorCoords) {
    if (!overlapsBuilding(px, pz, blueprint.buildings, 1.0) && !overlapsRoad(px, pz, blueprint.roads, 0.4)) {
      propsGroup.add(createSuburbCoverProp('planter', px, pz, 0, sharedMats));
    }
  }

  // Suburb & arterial low tactical cover props (barricades, planters, supply crate clusters)
  const suburbPropSpecs = [
    { kind: 'barricade', x: -84, z: -16, rotY: 0.1 },
    { kind: 'barricade', x: -84, z: -42, rotY: Math.PI * 0.5 },
    { kind: 'crates', x: -134, z: -16, rotY: 0.4 },
    { kind: 'planter', x: -134, z: -44, rotY: 0 },
    { kind: 'barricade', x: 84, z: 16, rotY: -0.1 },
    { kind: 'barricade', x: 84, z: 42, rotY: Math.PI * 0.5 },
    { kind: 'crates', x: 134, z: 16, rotY: -0.3 },
    { kind: 'planter', x: 134, z: 44, rotY: 0 },
    { kind: 'barricade', x: -16, z: -76, rotY: 0 },
    { kind: 'barricade', x: 16, z: 76, rotY: 0 },
    { kind: 'planter', x: -54, z: -74, rotY: 0 },
    { kind: 'planter', x: 54, z: 74, rotY: 0 },
    { kind: 'crates', x: -128, z: 36, rotY: 0.25 },
    { kind: 'crates', x: 128, z: -36, rotY: -0.25 },
    { kind: 'barricade', x: -158, z: -14, rotY: 0.15 },
    { kind: 'barricade', x: 158, z: 14, rotY: -0.15 },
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

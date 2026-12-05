/**
 * Epoch City — Automated Ground Clipping, Z-Fighting, Elevation & Brightness Audit
 * (`tests/ground_clipping_audit.mjs`).
 *
 * Strictly verifies:
 *   1. ZERO coplanar Z-fighting across ALL horizontal ground/road/plaza/marking/floor-slab/room-pad/roof meshes
 *      (any two horizontally overlapping surfaces MUST satisfy |topY_a - topY_b| >= 0.002m).
 *   2. Maximum outdoor solid walkable ground elevation <= 0.274m, strictly below outdoor agent standing
 *      height (0.278m), shadow disc (0.284m), selection ring (0.290m), ClashOverlay 3D foot ring (0.294m),
 *      and radial cursor (0.296m).
 *   3. Every building's ground floor slab sits strictly at y_top = 0.310m inside its own footprint.
 *   4. All `sharedMaterials` procedural base textures have RGB mean >= 140 and metalness <= 0.62.
 *   5. `WorldRenderer` configures `THREE.PMREMGenerator` -> `scene.environment` with dynamic day/dusk/night
 *      `environmentIntensity`, `toneMappingExposure = 1.18`, RTS ground-grab panning, viewpoint modes,
 *      double-click cutaway, and pointer forwarding channel.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import { CITY_MAP_BLUEPRINT, SIM_CONFIG, getFloorY } from '../shared/spec.js';
import {
  assembleCityFromBlueprint,
  createProceduralTextureSet,
  createSharedBuildingMaterials,
  createDayNightSystem,
  GROUND_WALK_Y,
  GROUND_LAYERS,
  BUILDING_FLOOR_SURFACE_OFFSET,
} from '../client/models/index.js';
import {
  WorldRenderer,
  createProceduralEnvironmentScene,
  resolveElevatedWorldPos,
  AGENT_LAYER_OFFSETS,
  VIEWPOINT_PRESETS,
} from '../client/proto-a/worldRenderer.js';
import { FOOT_WORLD_RADII, OUTDOOR_AGENT_GROUND_Y } from '../client/proto-a/clashOverlay.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

function collectHorizontalSurfaces(root) {
  root.updateMatrixWorld(true);
  const surfaces = [];
  const box = new THREE.Box3();
  const size = new THREE.Vector3();

  root.traverse((obj) => {
    if (!obj.isMesh || !obj.visible || !obj.geometry) return;
    box.setFromObject(obj);
    if (box.isEmpty()) return;
    box.getSize(size);

    const name = obj.name || '(unnamed)';
    const isHorizontalFlat =
      obj.userData?.groundLayer ||
      obj.userData?.isBuildingFloorSlab ||
      obj.userData?.isLightDecal ||
      (size.y <= 0.45 && size.x >= 0.15 && size.z >= 0.15);

    if (!isHorizontalFlat) return;

    surfaces.push({
      name,
      minX: box.min.x,
      maxX: box.max.x,
      minZ: box.min.z,
      maxZ: box.max.z,
      bottomY: box.min.y,
      topY: box.max.y,
      height: size.y,
      isLightDecal: Boolean(obj.userData?.isLightDecal || name === 'lamp_ground_pool'),
      groundLayer: obj.userData?.groundLayer || null,
      isBuildingFloorSlab: Boolean(obj.userData?.isBuildingFloorSlab),
    });
  });

  return surfaces;
}

function meanTextureBrightness(tex) {
  const data = tex?.image?.data;
  assert.ok(data && data.length >= 4, 'Procedural DataTexture must have RGBA pixel buffer');
  let sum = 0;
  let pixels = 0;
  for (let i = 0; i < data.length; i += 4) {
    sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
    pixels++;
  }
  return sum / Math.max(1, pixels);
}

console.log('=== Epoch City Ground Clipping, Elevation & Brightness Audit ===\n');

const city = assembleCityFromBlueprint(CITY_MAP_BLUEPRINT);
const surfaces = collectHorizontalSurfaces(city.root);

// ---------------------------------------------------------------------------
// AUDIT 1: Strict Zero Coplanar Z-Fighting Across ALL Horizontal Surfaces
// ---------------------------------------------------------------------------
{
  const OVERLAP_EPS = 0.01; // 1cm horizontal overlap threshold
  const MIN_Y_SEP = 0.002;  // 2mm minimum top-surface separation
  const violations = [];

  for (let i = 0; i < surfaces.length; i++) {
    const a = surfaces[i];
    for (let j = i + 1; j < surfaces.length; j++) {
      const b = surfaces[j];
      const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
      if (ox <= OVERLAP_EPS) continue;
      const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
      if (oz <= OVERLAP_EPS) continue;

      const dy = Math.abs(a.topY - b.topY);
      if (dy < MIN_Y_SEP - 1e-6) {
        violations.push(
          `COPLANAR (${dy.toFixed(4)}m): ${a.name} [top=${a.topY.toFixed(4)}] vs ${b.name} [top=${b.topY.toFixed(4)}] overlap=(${ox.toFixed(2)}m x ${oz.toFixed(2)}m)`,
        );
      }
    }
  }

  assert.equal(
    violations.length,
    0,
    `Detected ${violations.length} coplanar Z-fighting surface pairs! First 10:\n  ${violations.slice(0, 10).join('\n  ')}`,
  );
  console.log(`[PASS] Audit 1: Audited ${surfaces.length} horizontal city/road/plaza/slab/pad/roof meshes — 0 coplanar Z-fighting pairs (all overlaps >= 2mm separated).`);
}

// ---------------------------------------------------------------------------
// AUDIT 2: Strict Monotonic Outdoor Elevation & Zero Foot Clipping
// ---------------------------------------------------------------------------
{
  const outdoorSolidSurfaces = surfaces.filter(
    (s) => s.groundLayer && !s.isLightDecal,
  );
  assert.ok(outdoorSolidSurfaces.length > 50, 'Expected full set of outdoor ground, zone, road, dash, and crosswalk meshes');

  let maxOutdoorSolidY = -Infinity;
  let maxSurfaceName = '';
  for (const s of outdoorSolidSurfaces) {
    if (s.topY > maxOutdoorSolidY) {
      maxOutdoorSolidY = s.topY;
      maxSurfaceName = s.name;
    }
  }

  assert.ok(
    maxOutdoorSolidY <= 0.274 + 1e-6,
    `Outdoor walkable max surface ${maxSurfaceName} is ${maxOutdoorSolidY.toFixed(4)}m > 0.274m`,
  );

  // Verify lamp ground pools at 0.276m (strictly above solid outdoor ground, below agent feet 0.278m)
  const lampPools = surfaces.filter((s) => s.isLightDecal);
  assert.ok(lampPools.length > 20, 'Expected streetlight ground pools');
  for (const lp of lampPools) {
    assert.ok(
      Math.abs(lp.topY - 0.276) < 1e-4,
      `Streetlight pool ${lp.name} topY=${lp.topY.toFixed(4)} expected 0.276`,
    );
  }

  // Verify outdoor agent, shadow disc, selection ring, ClashOverlay foot ring & radial cursor strict ordering
  const agentOutdoorY = GROUND_WALK_Y;
  const shadowDiscY = agentOutdoorY + AGENT_LAYER_OFFSETS.SHADOW_DISC_LOCAL_Y;
  const selectionRingY = agentOutdoorY + AGENT_LAYER_OFFSETS.SELECTION_RING_LOCAL_Y;
  const clashFootRingY = agentOutdoorY + FOOT_WORLD_RADII.floorY;
  const radialCursorY = AGENT_LAYER_OFFSETS.RADIAL_CURSOR_Y;

  assert.ok(Math.abs(agentOutdoorY - 0.278) < 1e-6, `GROUND_WALK_Y expected 0.278, got ${agentOutdoorY}`);
  assert.ok(Math.abs(OUTDOOR_AGENT_GROUND_Y - 0.278) < 1e-6, `ClashOverlay OUTDOOR_AGENT_GROUND_Y expected 0.278`);
  assert.ok(agentOutdoorY > maxOutdoorSolidY + 0.004 - 1e-6, 'Outdoor agent feet must clear max solid ground by >= 4mm');
  assert.ok(shadowDiscY - agentOutdoorY >= 0.0059, 'Shadow disc must sit at y_local >= 0.006');
  assert.ok(selectionRingY - shadowDiscY >= 0.0059, 'Selection ring must clear shadow disc by >= 6mm');
  assert.ok(Math.abs(clashFootRingY - 0.294) < 1e-6, `Clash foot ring expected 0.294, got ${clashFootRingY}`);
  assert.ok(clashFootRingY - selectionRingY >= 0.0039, 'Clash foot ring must clear selection ring by >= 4mm');
  assert.ok(radialCursorY >= 0.296 - 1e-6 && radialCursorY > clashFootRingY, 'Radial cursor must sit at 0.296m above foot rings');

  // Verify elevated world position helper for outdoor & indoor agents
  const outdoorResolved = resolveElevatedWorldPos(0, SIM_CONFIG.SIDEWALK_Y, 0);
  assert.ok(Math.abs(outdoorResolved.y - 0.278) < 1e-6, `Outdoor resolveElevatedWorldPos expected 0.278, got ${outdoorResolved.y}`);

  const b0 = CITY_MAP_BLUEPRINT.buildings[0];
  const indoorF0 = resolveElevatedWorldPos(b0.x, getFloorY(0), b0.z, { buildingId: b0.id, floorIndex: 0 });
  assert.ok(Math.abs(indoorF0.y - 0.310) < 1e-6, `Indoor floor 0 expected 0.310, got ${indoorF0.y}`);
  const indoorF2 = resolveElevatedWorldPos(b0.x, getFloorY(2), b0.z, { buildingId: b0.id, floorIndex: 2 });
  assert.ok(Math.abs(indoorF2.y - (getFloorY(2) + BUILDING_FLOOR_SURFACE_OFFSET)) < 1e-6, 'Indoor floor 2 elevation mismatch');

  // Verify every building's ground floor slab sits strictly at y_top = 0.310 inside its own footprint
  let groundSlabsVerified = 0;
  for (const b of city.buildings) {
    const f0 = b.floorGroups[0];
    const r = b.recipe;
    const minX = r.x - r.width * 0.5 - 1e-3;
    const maxX = r.x + r.width * 0.5 + 1e-3;
    const minZ = r.z - r.depth * 0.5 - 1e-3;
    const maxZ = r.z + r.depth * 0.5 + 1e-3;
    const box = new THREE.Box3();
    f0.traverse((obj) => {
      if (obj.isMesh && obj.userData?.isBuildingFloorSlab) {
        box.setFromObject(obj);
        assert.ok(Math.abs(box.max.y - 0.310) < 1e-4, `${b.id} f0 slab top=${box.max.y.toFixed(4)} expected 0.310`);
        assert.ok(
          box.min.x >= minX && box.max.x <= maxX && box.min.z >= minZ && box.max.z <= maxZ,
          `${b.id} f0 slab exceeds building footprint!`,
        );
        groundSlabsVerified++;
      }
    });
  }
  assert.ok(groundSlabsVerified >= 12, `Expected >= 12 ground floor slabs verified, got ${groundSlabsVerified}`);

  console.log(
    `[PASS] Audit 2: Strict elevation verified — max outdoor solid=${maxOutdoorSolidY.toFixed(3)}m (${maxSurfaceName}) <= 0.274m < lampPool=0.276m < agent=${agentOutdoorY.toFixed(3)}m < shadow=${shadowDiscY.toFixed(3)}m < sel=${selectionRingY.toFixed(3)}m < footRing=${clashFootRingY.toFixed(3)}m < radial=${radialCursorY.toFixed(3)}m; ${groundSlabsVerified} ground slabs @ 0.310m.`,
  );
}

// ---------------------------------------------------------------------------
// AUDIT 3: Material & Texture Brightness + Day/Night Lighting + PMREM IBL
// ---------------------------------------------------------------------------
{
  const textures = createProceduralTextureSet();
  const meanReport = [];
  for (const [name, tex] of Object.entries(textures)) {
    const mean = meanTextureBrightness(tex);
    assert.ok(
      mean >= 140,
      `Procedural texture "${name}" average brightness ${mean.toFixed(1)} < 140 (causes double-darkening!)`,
    );
    meanReport.push(`${name}:${mean.toFixed(1)}`);
  }

  const sharedMats = createSharedBuildingMaterials(textures);
  for (const [name, mat] of Object.entries(sharedMats)) {
    if (!mat || !mat.isMaterial) continue;
    if (typeof mat.metalness === 'number') {
      assert.ok(
        mat.metalness <= 0.62,
        `Shared material "${name}" metalness ${mat.metalness} exceeds safe bright-PBR cap 0.62`,
      );
    }
  }

  // Verify procedural PMREM environment scene builds cleanly with zero external assets
  const envScene = createProceduralEnvironmentScene();
  let envMeshes = 0;
  envScene.traverse((o) => { if (o.isMesh) envMeshes++; });
  assert.ok(envMeshes >= 5, `Procedural IBL envScene should contain sky dome + reflector panels, got ${envMeshes}`);

  // Verify WorldRenderer source wires THREE.PMREMGenerator -> scene.environment & dynamic environmentIntensity
  const wrSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'client', 'proto-a', 'worldRenderer.js'), 'utf8');
  assert.ok(wrSrc.includes('PMREMGenerator'), 'WorldRenderer must instantiate THREE.PMREMGenerator');
  assert.ok(wrSrc.includes('this.scene.environment ='), 'WorldRenderer must assign scene.environment');
  assert.ok(wrSrc.includes('this.scene.environmentIntensity'), 'WorldRenderer must dynamically tune scene.environmentIntensity');
  assert.ok(wrSrc.includes('1.18'), 'WorldRenderer must default toneMappingExposure to 1.18');

  // Verify DayNightSystem bright daytime sun & hemisphere intensities
  const scene = new THREE.Scene();
  const dn = createDayNightSystem(scene, { initialTimeOfDay: 0.5 });
  assert.ok(dn.sunLight.intensity >= 2.8, `Noon sun intensity ${dn.sunLight.intensity} should be >= 2.8`);
  assert.ok(dn.hemiLight.intensity >= 1.2, `Noon hemi intensity ${dn.hemiLight.intensity} should be >= 1.2`);

  console.log(`[PASS] Audit 3: Texture luminance verified (${meanReport.join(', ')}; all >= 140), IBL PMREMGenerator + scene.environment wired, noon sun=${dn.sunLight.intensity.toFixed(2)}, hemi=${dn.hemiLight.intensity.toFixed(2)}.`);
}

// ---------------------------------------------------------------------------
// AUDIT 4: Modern RTS Controls & HUD Pointer Forwarding API Surface
// ---------------------------------------------------------------------------
{
  const proto = WorldRenderer.prototype;
  const requiredMethods = [
    'handlePointerDown',
    'handlePointerMove',
    'handlePointerUp',
    'handlePointerCancel',
    'handleWheel',
    'handleDoubleClick',
    'handleContextMenu',
    'setViewpointMode',
    'getViewpointMode',
    'pickAgentAtScreen',
    'setOnAgentClick',
    'setMoveMarker',
    'setMoveMarkers',
    'clearMoveMarker',
    'getCursorStyle',
  ];
  for (const m of requiredMethods) {
    assert.equal(typeof proto[m], 'function', `WorldRenderer missing required RTS/HUD method: ${m}`);
  }
  assert.deepEqual(Object.keys(VIEWPOINT_PRESETS).sort(), ['cutaway', 'district', 'overview']);
  assert.equal(VIEWPOINT_PRESETS.overview.dist, 58);
  assert.equal(VIEWPOINT_PRESETS.overview.pitchDeg, 56);
  assert.equal(VIEWPOINT_PRESETS.district.dist, 30);
  assert.equal(VIEWPOINT_PRESETS.district.pitchDeg, 40);

  console.log(`[PASS] Audit 4: All ${requiredMethods.length} RTS camera/pointer/viewpoint/move-guide APIs verified.`);
}

console.log('\nALL GROUND CLIPPING, ELEVATION, BRIGHTNESS & RTS CONTROL AUDITS PASSED!');

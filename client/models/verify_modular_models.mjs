/**
 * Epoch City — Automated Verification Suite for Modular 3D Models (`client/models/verify_modular_models.mjs`).
 *
 * Verifies:
 *   1. Zero `.html` files & zero imports/references to forbidden legacy folder `neon-district`
 *   2. All 12 buildings in `CITY_MAP_BLUEPRINT` assemble strictly from modular components with exact
 *      anchor alignment (`getFloorY`, `getRoomWorldCenter`, `getCoreWorldPos`), real floor cutouts,
 *      dynamic ownership color swap, cutaway toggle, and day/night intensity response
 *   3. Full city assembly + Dropped Resource Pickups (`pure_energy` & `ammo`)
 *   4. Continuous 24h Day/Night cycle across `0.0, 0.25, 0.5, 0.75, 0.95` with finite lighting/colors
 *   5. All 5 character archetypes assemble with Sphere head + Cone body + Round/Dot eyes + accessories +
 *      ZERO visible arm meshes + valid 2-bone virtual arm kinematics + detailed multi-part weapons
 *   6. All 9 combat animation states + strict self-clearance (> 0.42m outside cone) +
 *      1v1, 2v1, and 4v1 circular engagement formation peer-clearance checks (zero clipping!)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import {
  SIM_CONFIG,
  CITY_MAP_BLUEPRINT,
  MODULE_TYPES,
  AGENT_ARCHETYPES,
  FACTION_PRESETS,
  getFloorY,
  getRoomWorldCenter,
  getCoreWorldPos,
} from '../../shared/spec.js';

import {
  assembleBuildingFromRecipe,
  createStairwellModule,
  createElevatorModule,
  createFloorSlabModule,
  createFacadeWallModule,
  createRoomModule,
  createRoofModule,
  assembleCityFromBlueprint,
  createDroppedResourceModel,
  createDayNightSystem,
  createCharacterModel,
  createWeaponModel,
  VirtualArmSolver,
  COMBAT_ANIM_STATES,
  CHARACTER_DIMENSIONS,
  getConeRadiusAtY,
  computeEngagementFormation,
  getFactionColorHex,
  SKILL_MOVE_CLIPS,
  CLASH_CLIPS,
  TACTICAL_CLIPS_BY_WEAPON,
  ALL_SKILL_IDS,
} from './index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function assertFiniteVec3(v, label) {
  assert.ok(
    Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z),
    `Expected finite Vector3 for ${label}, got (${v.x}, ${v.y}, ${v.z})`,
  );
}

console.log('=== Epoch City Modular 3D Models Verification ===\n');

// ---------------------------------------------------------------------------
// TEST 1: Zero `.html` files & zero references to `neon-district`
// ---------------------------------------------------------------------------
{
  const modelFiles = walkFiles(__dirname);
  const htmlFiles = modelFiles.filter((f) => f.toLowerCase().endsWith('.html'));
  assert.equal(htmlFiles.length, 0, `Found forbidden .html files in client/models: ${htmlFiles.join(', ')}`);

  const forbiddenToken = 'neon-' + 'district';
  for (const f of modelFiles) {
    if (path.basename(f) === 'verify_modular_models.mjs') continue;
    const text = fs.readFileSync(f, 'utf8');
    assert.ok(
      !text.toLowerCase().includes(forbiddenToken),
      `Forbidden legacy reference found in ${f}`,
    );
  }
  console.log(`[PASS] Test 1: Zero .html files & zero legacy references across ${modelFiles.length} model files.`);
}

// ---------------------------------------------------------------------------
// TEST 2: Standalone Component Factories + All 9 Room Types
// ---------------------------------------------------------------------------
{
  const sw = createStairwellModule(4, { corner: 'nw' });
  assert.ok(sw.group.children.length > 20, 'Stairwell should contain flights, landings, rails, lights');

  const el = createElevatorModule(5, { corner: 'ne' });
  assert.ok(el.cab && el.doorLights.length === 5, 'Elevator should have cab and 5 floor door lights');

  const slab = createFloorSlabModule(16, 14, [{ x: -5.8, z: -4.8, w: 2.8, d: 2.8 }, { x: 5.8, z: -4.8, w: 2.8, d: 2.8 }]);
  assert.equal(slab.meta.cutoutCount, 2, 'Slab should register 2 core cutouts');
  assert.ok(slab.meta.cutoutCells >= 2, 'Slab must omit real geometric cells at core cutouts');
  assert.ok(slab.meta.solidCells >= 4, 'Slab must emit solid partitioned concrete sub-slabs');

  const facade = createFacadeWallModule('south', 16, SIM_CONFIG.FLOOR_HEIGHT, 'entrance');
  assert.equal(facade.group.userData.facadeSide, 'south');
  assert.ok(facade.windowMeshes.length >= 2);

  const roof = createRoofModule(16, 14, true, 0x00d4ff);
  assert.ok(roof.beaconMat && roof.flagMat && roof.haloMesh);

  const allRoomTypes = [
    MODULE_TYPES.ROOM_LOBBY,
    MODULE_TYPES.ROOM_OFFICE,
    MODULE_TYPES.ROOM_SHOP,
    MODULE_TYPES.ROOM_WORKSHOP,
    MODULE_TYPES.ROOM_BLACKMARKET,
    MODULE_TYPES.ROOM_TRAINING,
    MODULE_TYPES.ROOM_CLINIC,
    MODULE_TYPES.ROOM_SNIPER_DECK,
    MODULE_TYPES.ROOM_CONTROL,
  ];
  for (const rt of allRoomTypes) {
    const rm = createRoomModule(rt, 5.2, 4.6, SIM_CONFIG.FLOOR_HEIGHT);
    assert.ok(rm.group.children.length >= 4, `Room module ${rt} should contain rich interior furnishings`);
    if (rt === MODULE_TYPES.ROOM_CONTROL) {
      assert.ok(rm.controlPillar, 'room_control must include dynamic holographic controlPillar');
      assert.ok(rm.ownerMaterials.length >= 2, 'room_control must expose ownerMaterials');
    }
  }
  console.log(`[PASS] Test 2: All standalone factories & all ${allRoomTypes.length} MODULE_TYPES room components verified.`);
}

// ---------------------------------------------------------------------------
// TEST 3: Full City & All 12 Modular Buildings Assembly, Anchors, Owner, Cutaway, Day/Night
// ---------------------------------------------------------------------------
{
  const city = assembleCityFromBlueprint(CITY_MAP_BLUEPRINT);
  assert.equal(city.buildings.length, CITY_MAP_BLUEPRINT.buildings.length, 'Must assemble all buildings from CITY_MAP_BLUEPRINT');
  assert.ok(CITY_MAP_BLUEPRINT.buildings.length >= 24, `Expected >= 24 buildings in 440x340m city, got ${CITY_MAP_BLUEPRINT.buildings.length}`);

  for (const recipe of CITY_MAP_BLUEPRINT.buildings) {
    const b = city.buildingsById.get(recipe.id);
    assert.ok(b, `Missing assembled building ${recipe.id}`);
    assert.equal(b.floorGroups.length, recipe.floors.length, `Floor count mismatch on ${recipe.id}`);

    // Verify exact anchor alignment with shared/spec.js functions
    for (let f = 0; f < recipe.floors.length; f++) {
      const expectedY = getFloorY(f);
      const actualFloor = b.getFloorAnchorWorld(f);
      assert.ok(Math.abs(actualFloor.y - expectedY) < 1e-6, `Floor Y mismatch on ${recipe.id} f=${f}`);

      for (let ri = 0; ri < recipe.floors[f].rooms.length; ri++) {
        const expectedRoom = getRoomWorldCenter(recipe, f, ri);
        const actualRoom = b.getRoomAnchorWorld(f, ri);
        assert.ok(
          Math.abs(actualRoom.x - expectedRoom.x) < 1e-5 &&
            Math.abs(actualRoom.y - expectedRoom.y) < 1e-5 &&
            Math.abs(actualRoom.z - expectedRoom.z) < 1e-5,
          `Room anchor mismatch on ${recipe.id} f=${f} r=${ri}`,
        );
      }
    }

    for (const c of recipe.cores) {
      const expectedCore = getCoreWorldPos(recipe, c.type, 0);
      const actualCore = b.getCoreAnchorWorld(c.type, 0);
      assert.ok(
        Math.abs(actualCore.x - expectedCore.x) < 1e-5 &&
          Math.abs(actualCore.y - expectedCore.y) < 1e-5 &&
          Math.abs(actualCore.z - expectedCore.z) < 1e-5,
        `Core anchor mismatch on ${recipe.id} core=${c.type}`,
      );
    }

    // Ownership swap test
    const newOwnerHex = b.setOwner('f3');
    assert.equal(newOwnerHex, getFactionColorHex('f3'));
    assert.equal(b.roof.flagMat.color.getHex(), getFactionColorHex('f3'));
    assert.equal(b.roof.beaconMat.emissive.getHex(), getFactionColorHex('f3'));
    b.setOwner(recipe.initialOwner);

    // Cutaway toggle test
    const cutInfo = b.setCutaway(true, 1, new THREE.Vector3(recipe.x + 20, 18, recipe.z + 20));
    assert.ok(cutInfo.hiddenSides.includes('south') && cutInfo.hiddenSides.includes('east'));
    assert.equal(b.roof.group.visible, false);
    assert.equal(b.floorGroups[0].visible, true);
    if (b.floorGroups.length > 2) {
      assert.equal(b.floorGroups[b.floorGroups.length - 1].visible, false);
    }
    b.setCutaway(false);
    assert.equal(b.roof.group.visible, true);
    assert.equal(b.floorGroups.every((fg) => fg.visible), true);

    // Day/Night intensity response test
    b.setNightIntensity(0.0);
    const dayEmissive = b.facadePanelsByFloor[0][0].nightMaterials[0].mat.emissiveIntensity;
    b.setNightIntensity(1.0);
    const nightEmissive = b.facadePanelsByFloor[0][0].nightMaterials[0].mat.emissiveIntensity;
    assert.ok(nightEmissive > dayEmissive * 5, `Window emissive should brighten markedly at night on ${recipe.id}`);

    // Elevator & control pillar update test
    const elevBefore = b.elevators[0]?.cab.position.y ?? null;
    b.update(1.2);
    if (elevBefore !== null) {
      assert.notEqual(b.elevators[0].cab.position.y, elevBefore, `Elevator cab must animate on ${recipe.id}`);
    }
  }

  // Dropped Resource Pickups test
  const pureDrop = createDroppedResourceModel('pure_energy', 45);
  const ammoDrop = createDroppedResourceModel('ammo', 12);
  pureDrop.update(0.5);
  ammoDrop.update(0.5);
  assert.ok(pureDrop.group.children.length >= 2 && ammoDrop.group.children.length >= 2);

  console.log(
    `[PASS] Test 3: All ${city.stats.buildings} buildings (${city.stats.floors} floors, ${city.stats.rooms} rooms, ${city.stats.stairwells} stairwells, ${city.stats.elevators} elevators, ${city.stats.streetlights} streetlights) + pickups verified.`,
  );
}

// ---------------------------------------------------------------------------
// TEST 4: Day/Night Cycle Sweep Across 0.0, 0.25, 0.5, 0.75, 0.95
// ---------------------------------------------------------------------------
{
  const scene = new THREE.Scene();
  const dn = createDayNightSystem(scene, { initialTimeOfDay: 0.0 });
  const sampleTimes = [0.0, 0.25, 0.5, 0.75, 0.95];
  const samples = {};

  for (const t of sampleTimes) {
    const st = dn.setTimeOfDay(t);
    samples[t] = st;
    for (const [k, v] of Object.entries(st)) {
      if (typeof v === 'number') {
        assert.ok(Number.isFinite(v), `Non-finite day/night value ${k} at t=${t}`);
      }
    }
    assertFiniteVec3(dn.sunLight.position, `sunLight.position@${t}`);
    assertFiniteVec3(dn.moonLight.position, `moonLight.position@${t}`);
    assert.ok(st.nightFactor >= 0 && st.nightFactor <= 1);
  }

  assert.ok(samples[0.5].nightFactor < 0.05, 'Noon must have nightFactor near 0');
  assert.ok(samples[0.5].sunIntensity > 1.8, 'Noon sun intensity must be bright');
  assert.ok(samples[0.0].nightFactor > 0.95, 'Midnight must have nightFactor near 1');
  assert.ok(samples[0.95].nightFactor > 0.85, 'Late night (0.95) must have high nightFactor');
  assert.ok(samples[0.0].moonIntensity > 0.5, 'Midnight moon directional light must be active');
  assert.ok(samples[0.25].sunIntensity > 0.5 && samples[0.75].sunIntensity > 0.5, 'Sunrise & sunset must emit warm sun light');

  console.log(
    `[PASS] Test 4: Day/Night cycle verified (noon nightFactor=${samples[0.5].nightFactor.toFixed(2)}, midnight nightFactor=${samples[0.0].nightFactor.toFixed(2)}, dusk sunInt=${samples[0.75].sunIntensity.toFixed(2)}).`,
  );
}

// ---------------------------------------------------------------------------
// TEST 5: All 5 Character Archetypes — Sphere Head + Cone Body + Eyes + Accessories +
//         0 Visible Arm Meshes + Virtual Arm Kinematics + Detailed Weapons
// ---------------------------------------------------------------------------
{
  assert.equal(AGENT_ARCHETYPES.length, 5, 'Expected 5 character archetypes');
  const armNamePattern = /(^|_)(arm|forearm|upperarm|hand|wrist|elbow|sleeve|bicep)(_|$)/i;
  const solver = new VirtualArmSolver();
  const weaponPartSummary = [];

  for (let idx = 0; idx < AGENT_ARCHETYPES.length; idx++) {
    const arch = AGENT_ARCHETYPES[idx];
    const factionHex = FACTION_PRESETS[idx % FACTION_PRESETS.length].colorHex;
    const rig = createCharacterModel(arch, factionHex);

    // 1. Verify Sphere Head + Cone Body + ZERO visible arm meshes!
    let foundSphereHead = false;
    let foundConeBody = false;
    let totalMeshes = 0;
    const forbiddenArmMeshes = [];

    rig.root.traverse((obj) => {
      if (obj.isMesh) {
        totalMeshes++;
        if (obj.name === 'head_sphere' && obj.geometry?.type === 'SphereGeometry') {
          foundSphereHead = true;
        }
        if (obj.name === 'body_cone' && obj.geometry?.type === 'ConeGeometry') {
          foundConeBody = true;
        }
        if (armNamePattern.test(obj.name)) {
          forbiddenArmMeshes.push(obj.name);
        }
      }
    });

    assert.ok(foundSphereHead, `${arch.id} missing SphereGeometry head_sphere`);
    assert.ok(foundConeBody, `${arch.id} missing ConeGeometry body_cone`);
    assert.equal(
      forbiddenArmMeshes.length,
      0,
      `${arch.id} MUST have ZERO visible arm meshes, found: ${forbiddenArmMeshes.join(', ')}`,
    );

    // 2. Verify detailed multi-part weapon mesh count
    assert.ok(
      rig.weaponBundle.meshPartCount >= 12,
      `${arch.id} weapon (${arch.weaponType}) should be finely multi-part (>=12 meshes), got ${rig.weaponBundle.meshPartCount}`,
    );
    if (arch.weaponType === 'twin_daggers') {
      assert.ok(rig.offhandMount && rig.weaponBundle.offhandMesh, 'twin_daggers must mount BOTH right & left daggers');
    }
    weaponPartSummary.push(`${arch.weaponType}:${rig.weaponBundle.meshPartCount}parts`);

    // 3. Verify all 4 eye expressions toggle cleanly
    for (const expr of ['idle', 'battle', 'prepared', 'shocked']) {
      rig.setExpression(expr);
      assert.equal(rig.eyeRig.getExpression(), expr);
    }

    // 4. Verify ALL 9 combat animation states + VirtualArmSolver exact 2-bone lengths + strict > 0.42m cone clearance!
    const phases = [0.0, 0.25, 0.5, 0.75, 1.0];
    for (const st of COMBAT_ANIM_STATES) {
      rig.setState(st, { resetPhase: true });
      for (const ph of phases) {
        const kin = rig.update(0.016, ph);
        assertFiniteVec3(kin.leftShoulder, `${arch.id}/${st}/leftShoulder`);
        assertFiniteVec3(kin.leftElbow, `${arch.id}/${st}/leftElbow`);
        assertFiniteVec3(kin.leftWrist, `${arch.id}/${st}/leftWrist`);
        assertFiniteVec3(kin.rightShoulder, `${arch.id}/${st}/rightShoulder`);
        assertFiniteVec3(kin.rightElbow, `${arch.id}/${st}/rightElbow`);
        assertFiniteVec3(kin.rightWrist, `${arch.id}/${st}/rightWrist`);

        // Verify exact 2-bone virtual arm segment lengths (rigid anatomical kinematics!)
        const rUpper = kin.rightShoulder.distanceTo(kin.rightElbow);
        const rLower = kin.rightElbow.distanceTo(kin.rightWrist);
        const lUpper = kin.leftShoulder.distanceTo(kin.leftElbow);
        const lLower = kin.leftElbow.distanceTo(kin.leftWrist);
        assert.ok(
          Math.abs(rUpper - CHARACTER_DIMENSIONS.UPPER_ARM_LEN) < 1e-3 &&
            Math.abs(rLower - CHARACTER_DIMENSIONS.FOREARM_LEN) < 1e-3,
          `${arch.id}/${st}@${ph}: right virtual arm stretch detected (${rUpper.toFixed(3)}, ${rLower.toFixed(3)})`,
        );
        assert.ok(
          Math.abs(lUpper - CHARACTER_DIMENSIONS.UPPER_ARM_LEN) < 1e-3 &&
            Math.abs(lLower - CHARACTER_DIMENSIONS.FOREARM_LEN) < 1e-3,
          `${arch.id}/${st}@${ph}: left virtual arm stretch detected (${lUpper.toFixed(3)}, ${lLower.toFixed(3)})`,
        );

        // Verify strict radial clearance > 0.42m outside cone & head clearance!
        const report = rig.getClearanceReport();
        assert.ok(
          report.clearsConeStrict,
          `${arch.id}/${st}@${ph}: weapon radial clearance ${report.primaryRadialDist.toFixed(3)}m <= 0.42m`,
        );
        assert.ok(
          report.clearsHeadStrict,
          `${arch.id}/${st}@${ph}: weapon too close to head (${report.distToHead.toFixed(3)}m)`,
        );
        assert.ok(
          report.withinCollisionRadius,
          `${arch.id}/${st}@${ph}: weapon grip (${report.primaryRadialDist.toFixed(3)}m) exceeds AGENT_COLLISION_RADIUS`,
        );
      }
    }

    // Double-check VirtualArmSolver direct call as well
    const directKin = solver.computeVirtualHands('clash_strike', 0.5, arch.weaponType);
    assert.ok(Math.hypot(directKin.weaponPos.x, directKin.weaponPos.z) > 0.42);
  }

  console.log(
    `[PASS] Test 5: All 5 character archetypes verified (Sphere+Cone, 0 arm meshes, 4 eye expressions, 9 combat states, strict >0.42m clearance; weapons: ${weaponPartSummary.join(', ')}).`,
  );
}

// ---------------------------------------------------------------------------
// TEST 6: 1v1, 2v1, and 4v1 Circular Engagement Formation Clearance Checks
// ---------------------------------------------------------------------------
{
  const formationSizes = [1, 2, 4];
  const minCenterDist = SIM_CONFIG.AGENT_COLLISION_RADIUS * 2.0; // 1.30m
  const maxBodyRad = CHARACTER_DIMENSIONS.CONE_BOTTOM_RADIUS + 0.02; // 0.38m

  for (const attackerCount of formationSizes) {
    const defender = createCharacterModel(AGENT_ARCHETYPES[2], FACTION_PRESETS[0].colorHex); // halberd_bastion
    defender.root.position.set(0, 0, 0);
    defender.setState('guard');
    defender.update(0.016, 0.5);
    defender.root.updateMatrixWorld(true);

    const formation = computeEngagementFormation({ x: 0, y: 0, z: 0 }, attackerCount, 1.95);
    const rigs = [defender];

    for (let i = 0; i < attackerCount; i++) {
      const arch = AGENT_ARCHETYPES[i % AGENT_ARCHETYPES.length];
      const att = createCharacterModel(arch, FACTION_PRESETS[1].colorHex);
      att.root.position.set(formation[i].x, 0, formation[i].z);
      att.root.rotation.y = formation[i].yaw;
      att.setState('clash_strike');
      att.update(0.016, 0.45);
      att.root.updateMatrixWorld(true);
      rigs.push(att);
    }

    // Verify pairwise center separation & non-clipping of bodies and weapon mounts across ALL pairs!
    const tmpWeaponWorld = new THREE.Vector3();
    for (let a = 0; a < rigs.length; a++) {
      for (let b = a + 1; b < rigs.length; b++) {
        const dist = rigs[a].root.position.distanceTo(rigs[b].root.position);
        assert.ok(
          dist >= minCenterDist - 1e-4,
          `${attackerCount}v1 formation peer separation violation: ${dist.toFixed(3)}m < ${minCenterDist}m`,
        );
        assert.ok(
          dist > maxBodyRad * 2 + 0.4,
          `${attackerCount}v1 formation body cone overlap risk: dist=${dist.toFixed(3)}m`,
        );

        // Verify agent A's weapon mount world position never enters agent B's cone body volume (and vice versa)
        for (const [ownerIdx, otherIdx] of [[a, b], [b, a]]) {
          rigs[ownerIdx].weaponMount.getWorldPosition(tmpWeaponWorld);
          const otherPos = rigs[otherIdx].root.position;
          const horizToOther = Math.hypot(tmpWeaponWorld.x - otherPos.x, tmpWeaponWorld.z - otherPos.z);
          const otherConeR = getConeRadiusAtY(tmpWeaponWorld.y);
          assert.ok(
            horizToOther > otherConeR + 0.18,
            `${attackerCount}v1 weapon hilt clips into peer body: dist=${horizToOther.toFixed(3)}m vs coneR=${otherConeR.toFixed(3)}m`,
          );
        }
      }
    }
  }

  console.log('[PASS] Test 6: 1v1, 2v1, and 4v1 circular engagement formations passed zero-clipping clearance checks.');
}

// ---------------------------------------------------------------------------
// TEST 7: Strict 3D Weapon Sub-Mesh Sample Self-Clipping Check (Cone & Sphere Head!)
// ---------------------------------------------------------------------------
{
  const phases = [0.0, 0.25, 0.5, 0.75, 1.0];
  const samplePos = new THREE.Vector3();
  const invBody = new THREE.Matrix4();
  let checkedParts = 0;
  const clippingViolations = [];

  for (const arch of AGENT_ARCHETYPES) {
    const rig = createCharacterModel(arch, 0x00d4ff);
    for (const st of COMBAT_ANIM_STATES) {
      rig.setState(st, { resetPhase: true });
      for (const ph of phases) {
        rig.update(0.016, ph);
        rig.root.updateMatrixWorld(true);
        invBody.copy(rig.bodyPivot.matrixWorld).invert();

        const mounts = [rig.weaponMount];
        if (rig.offhandMount) mounts.push(rig.offhandMount);

        for (const m of mounts) {
          m.traverse((obj) => {
            if (!obj.isMesh || obj.name.startsWith('vfx_')) return;
            obj.getWorldPosition(samplePos).applyMatrix4(invBody);
            checkedParts++;

            // Check against cone volume (with slight tolerance for cosmetic outer rim)
            if (
              samplePos.y >= CHARACTER_DIMENSIONS.CONE_BASE_Y + 0.04 &&
              samplePos.y <= CHARACTER_DIMENSIONS.CONE_BASE_Y + CHARACTER_DIMENSIONS.CONE_HEIGHT - 0.02
            ) {
              const coneR = getConeRadiusAtY(samplePos.y);
              const partR = Math.hypot(samplePos.x, samplePos.z);
              if (partR < coneR - 0.01) {
                clippingViolations.push(
                  `${arch.id}/${st}@${ph} part=${obj.name} at y=${samplePos.y.toFixed(2)} r=${partR.toFixed(3)} < coneR=${coneR.toFixed(3)}`,
                );
              }
            }

            // Check against sphere head volume
            const headDist = samplePos.distanceTo(new THREE.Vector3(0, CHARACTER_DIMENSIONS.HEAD_CENTER_Y, 0));
            if (headDist < CHARACTER_DIMENSIONS.HEAD_RADIUS - 0.01) {
              clippingViolations.push(
                `${arch.id}/${st}@${ph} part=${obj.name} clips head (dist=${headDist.toFixed(3)} < ${CHARACTER_DIMENSIONS.HEAD_RADIUS})`,
              );
            }
          });
        }
      }
    }
  }

  assert.equal(
    clippingViolations.length,
    0,
    `Weapon sub-mesh self-clipping detected (${clippingViolations.length} violations), first 5:\n  ${clippingViolations.slice(0, 5).join('\n  ')}`,
  );
  console.log(`[PASS] Test 7: Strict 3D weapon sub-mesh audit passed (${checkedParts} part-pose samples, 0 cone/head clips!).`);
}

// ---------------------------------------------------------------------------
// TEST 8: Building Room-vs-Core Footprint Non-Overlap Check Across All 12 Buildings
// ---------------------------------------------------------------------------
{
  const city = assembleCityFromBlueprint(CITY_MAP_BLUEPRINT);
  let roomsAudited = 0;
  for (const b of city.buildings) {
    const coreBoxes = [...b.stairwells, ...b.elevators].map((c) => ({
      type: c.core.type,
      minX: c.core.x - c.core.w * 0.5,
      maxX: c.core.x + c.core.w * 0.5,
      minZ: c.core.z - c.core.d * 0.5,
      maxZ: c.core.z + c.core.d * 0.5,
    }));

    for (const rm of b.roomInstances) {
      roomsAudited++;
      const rMinX = rm.localX - rm.module.meta.width * 0.5;
      const rMaxX = rm.localX + rm.module.meta.width * 0.5;
      const rMinZ = rm.localZ - rm.module.meta.depth * 0.5;
      const rMaxZ = rm.localZ + rm.module.meta.depth * 0.5;

      for (const cb of coreBoxes) {
        const overlapX = Math.min(rMaxX, cb.maxX) - Math.max(rMinX, cb.minX);
        const overlapZ = Math.min(rMaxZ, cb.maxZ) - Math.max(rMinZ, cb.minZ);
        assert.ok(
          !(overlapX > 0.05 && overlapZ > 0.05),
          `Room ${rm.roomType} on ${b.id} f${rm.floorIndex} overlaps ${cb.type} core by (${overlapX.toFixed(2)}, ${overlapZ.toFixed(2)})`,
        );
      }
    }
  }
  console.log(`[PASS] Test 8: All ${roomsAudited} modular rooms across ${city.buildings.length} buildings are 100% clear of stairwell/elevator cores.`);
}

// ---------------------------------------------------------------------------
// TEST 9: Full 5x25 Skill Clips (66 Dice) + Clash + Tactical Clips Sub-Mesh Zero-Clipping & 2-Bone Audit
// ---------------------------------------------------------------------------
{
  assert.equal(ALL_SKILL_IDS.length, 25, `Expected 25 skill IDs in SKILL_MOVE_CLIPS, got ${ALL_SKILL_IDS.length}`);
  const weaponToArch = new Map(AGENT_ARCHETYPES.map((a) => [a.weaponType, a]));
  const rigByWeapon = new Map();
  for (const arch of AGENT_ARCHETYPES) {
    rigByWeapon.set(arch.weaponType, createCharacterModel(arch, 0x00d4ff));
  }

  const phases = [0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
  const samplePos = new THREE.Vector3();
  const invBody = new THREE.Matrix4();
  const headCenter = new THREE.Vector3(0, CHARACTER_DIMENSIONS.HEAD_CENTER_Y, 0);

  const allClips = [];
  let skillDieCount = 0;
  for (const skillId of ALL_SKILL_IDS) {
    const diceClips = SKILL_MOVE_CLIPS[skillId];
    assert.ok(Array.isArray(diceClips) && diceClips.length >= 1, `Skill ${skillId} must define >= 1 die clip`);
    for (const clip of diceClips) {
      allClips.push(clip);
      skillDieCount++;
    }
  }
  assert.equal(skillDieCount, 66, `Expected 66 per-die skill clips across 25 skills, got ${skillDieCount}`);

  for (const weaponType of weaponToArch.keys()) {
    const clashSet = CLASH_CLIPS[weaponType];
    assert.ok(clashSet, `Missing CLASH_CLIPS for ${weaponType}`);
    for (const c of Object.values(clashSet)) allClips.push(c);

    const tacSet = TACTICAL_CLIPS_BY_WEAPON[weaponType];
    assert.ok(tacSet, `Missing TACTICAL_CLIPS_BY_WEAPON for ${weaponType}`);
    for (const c of Object.values(tacSet)) allClips.push(c);
  }

  let totalClipSamples = 0;
  let totalSubMeshChecks = 0;
  const clipViolations = [];

  for (const clip of allClips) {
    const rig = rigByWeapon.get(clip.weaponType);
    assert.ok(rig, `Unknown weaponType ${clip.weaponType} in clip ${clip.id}`);

    for (const ph of phases) {
      const kin = rig.sampleClipDeterministic(clip, ph);
      totalClipSamples++;

      // Exact 2-bone length invariant check
      const rUpper = kin.rightShoulder.distanceTo(kin.rightElbow);
      const rLower = kin.rightElbow.distanceTo(kin.rightWrist);
      const lUpper = kin.leftShoulder.distanceTo(kin.leftElbow);
      const lLower = kin.leftElbow.distanceTo(kin.leftWrist);
      assert.ok(
        Math.abs(rUpper - CHARACTER_DIMENSIONS.UPPER_ARM_LEN) < 1e-3 &&
          Math.abs(rLower - CHARACTER_DIMENSIONS.FOREARM_LEN) < 1e-3 &&
          Math.abs(lUpper - CHARACTER_DIMENSIONS.UPPER_ARM_LEN) < 1e-3 &&
          Math.abs(lLower - CHARACTER_DIMENSIONS.FOREARM_LEN) < 1e-3,
        `${clip.id}@${ph}: 2-bone IK length violation (R=${rUpper.toFixed(3)}/${rLower.toFixed(3)}, L=${lUpper.toFixed(3)}/${lLower.toFixed(3)})`,
      );

      // Strict radial & head clearance of wrist grips
      const rep = rig.getClearanceReport();
      assert.ok(rep.clearsConeStrict, `${clip.id}@${ph}: wrist radial clearance ${rep.primaryRadialDist.toFixed(3)} <= 0.42`);
      assert.ok(rep.clearsHeadStrict, `${clip.id}@${ph}: wrist too close to head (${rep.distToHead.toFixed(3)}m)`);
      assert.ok(rep.withinCollisionRadius, `${clip.id}@${ph}: wrist exceeds AGENT_COLLISION_RADIUS`);

      // Strict 3D weapon sub-mesh audit against cone & head
      rig.root.updateMatrixWorld(true);
      invBody.copy(rig.bodyPivot.matrixWorld).invert();
      const mounts = [rig.weaponMount];
      if (rig.offhandMount) mounts.push(rig.offhandMount);

      for (const m of mounts) {
        m.traverse((obj) => {
          if (!obj.isMesh || obj.name.startsWith('vfx_')) return;
          obj.getWorldPosition(samplePos).applyMatrix4(invBody);
          totalSubMeshChecks++;

          if (
            samplePos.y >= CHARACTER_DIMENSIONS.CONE_BASE_Y + 0.04 &&
            samplePos.y <= CHARACTER_DIMENSIONS.CONE_BASE_Y + CHARACTER_DIMENSIONS.CONE_HEIGHT - 0.02
          ) {
            const coneR = getConeRadiusAtY(samplePos.y);
            const partR = Math.hypot(samplePos.x, samplePos.z);
            if (partR < coneR - 0.01) {
              clipViolations.push(
                `${clip.id}@${ph} part=${obj.name} at y=${samplePos.y.toFixed(2)} r=${partR.toFixed(3)} < coneR=${coneR.toFixed(3)}`,
              );
            }
          }
          const headDist = samplePos.distanceTo(headCenter);
          if (headDist < CHARACTER_DIMENSIONS.HEAD_RADIUS - 0.01) {
            clipViolations.push(
              `${clip.id}@${ph} part=${obj.name} clips head (dist=${headDist.toFixed(3)} < ${CHARACTER_DIMENSIONS.HEAD_RADIUS})`,
            );
          }
        });
      }
    }
  }

  assert.equal(
    clipViolations.length,
    0,
    `Detected ${clipViolations.length} weapon self-clipping violations across 5x25 skills/clash/tactical clips! First 10:\n  ${clipViolations.slice(0, 10).join('\n  ')}`,
  );
  console.log(
    `[PASS] Test 9: Full 5x25 skills (${skillDieCount} die clips) + clash + tactical clips verified (${allClips.length} clips, ${totalClipSamples} pose samples, ${totalSubMeshChecks} sub-mesh checks, 0 clips, exact 2-bone IK!).`,
  );
}

// ---------------------------------------------------------------------------
// TEST 10: 40-Agent Full 4-Layer Procedural Animation Hot-Loop Performance Benchmark
// ---------------------------------------------------------------------------
{
  const AGENT_COUNT = 40;
  const WARMUP_FRAMES = 40;
  const BENCH_FRAMES = 200;
  const rigs = [];
  for (let i = 0; i < AGENT_COUNT; i++) {
    const arch = AGENT_ARCHETYPES[i % AGENT_ARCHETYPES.length];
    const rig = createCharacterModel(arch, FACTION_PRESETS[i % FACTION_PRESETS.length].colorHex);
    const skillId = ALL_SKILL_IDS[i % ALL_SKILL_IDS.length];
    if (i % 3 === 0) {
      rig.playSkillHit(skillId, null, 0, null);
      rig.triggerDirectionalHitRecoil(-0.8, 0.4, 'slash', 1.1, 45);
    } else if (i % 3 === 1) {
      rig.setBaseStance('move');
      rig.setMotionTelemetry(5.8, 0, 1.2, 0.8, false, 0.85, 0.6);
    } else {
      rig.playClash(i % 2 === 0 ? 'win' : 'lose', (i % 4) + 1);
    }
    rigs.push(rig);
  }

  for (let f = 0; f < WARMUP_FRAMES; f++) {
    for (let i = 0; i < AGENT_COUNT; i++) rigs[i].update(0.016);
  }

  const t0 = performance.now();
  for (let f = 0; f < BENCH_FRAMES; f++) {
    for (let i = 0; i < AGENT_COUNT; i++) {
      rigs[i].update(0.016);
    }
  }
  const elapsedMs = performance.now() - t0;
  const msPerFrame40 = elapsedMs / BENCH_FRAMES;

  assert.ok(
    msPerFrame40 < 4.0,
    `40-agent animation hot-loop too slow: ${msPerFrame40.toFixed(3)}ms/frame (budget < 4.0ms)`,
  );
  console.log(
    `[PASS] Test 10: 40-agent 4-layer animation hot-loop benchmark passed (${msPerFrame40.toFixed(3)}ms / frame across ${BENCH_FRAMES} frames = ${(msPerFrame40 * 1000 / AGENT_COUNT).toFixed(1)}µs/agent).`,
  );
}

console.log('\nALL MODULAR 3D MODEL VERIFICATIONS PASSED SUCCESSFULLY!');

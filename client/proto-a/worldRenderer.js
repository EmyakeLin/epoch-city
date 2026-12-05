/**
 * Epoch City Prototype A — 3D Urban World Renderer (`client/proto-a/worldRenderer.js`).
 *
 * Pure ES Module (zero external CDN URLs, zero HUD/server mutations).
 * Integrates:
 *   - `assembleCityFromBlueprint(CITY_MAP_BLUEPRINT)` (12 modular buildings, strict non-coplanar ground)
 *   - Zero-dependency procedural PMREMGenerator IBL sky/ground reflection environment (dynamic day/dusk/night)
 *   - `createDayNightSystem(scene)` (bright daylight + atmospheric dusk/night orbital lighting & sky dome)
 *   - `createCharacterModel` pool with strict anti-clipping elevation, contact shadow disc & move target guides
 *   - `createDroppedResourceModel` pool for Pure Energy & Ammo pickups
 *   - Silky modern RTS 3D controls:
 *       * LMB drag empty ground = exact ray-plane map pan with smooth inertia
 *       * RMB / MMB drag = smooth damped orbit yaw & pitch (24° ~ 72°)
 *       * Logarithmic smooth wheel zoom (12m ~ 85m) / seamless radial wheel delegation
 *       * Zoom-adaptive WASD / Arrow panning
 *       * Double-click building = toggle cutaway; single-click 3D agent = `onAgentClick(agentId)`
 *       * Unified top-bar viewpoint presets: `setViewpointMode('overview' | 'district' | 'cutaway')`
 *       * Clean pointer/wheel forwarding API (`handlePointerDown/Move/Up/Wheel/DoubleClick`) for HUD overlay
 *   - Exact 1:1 projection context (`getProjectionContext()`) compatible with `ClashOverlay`
 */

import * as THREE from 'three';
import {
  CITY_MAP_BLUEPRINT,
  SIM_CONFIG,
  AGENT_ARCHETYPES,
  FACTION_PRESETS,
  getFloorY,
} from '../../shared/spec.js';
import {
  assembleCityFromBlueprint,
  createDroppedResourceModel,
  createDayNightSystem,
  createCharacterModel,
  COMBAT_ANIM_STATES,
  CHARACTER_DIMENSIONS,
  GROUND_WALK_Y,
  GROUND_LAYERS,
  BUILDING_FLOOR_SURFACE_OFFSET,
  getFactionColorHex,
} from '../models/index.js';
import { optimizeCityForRealtime, TacticalFXEngine } from './tacticalFX.js';

const DEFAULT_FOV_Y_DEG = 44;
const MIN_CAM_DIST = 12;
const MAX_CAM_DIST = 95;
const MIN_CAM_PITCH_RAD = THREE.MathUtils.degToRad(24);
const MAX_CAM_PITCH_RAD = THREE.MathUtils.degToRad(72);
const DEFAULT_CAM_PITCH_RAD = THREE.MathUtils.degToRad(40);
const DEFAULT_CAM_DIST = 30;
const CLICK_DRAG_THRESHOLD_PX = 5;
const DOUBLE_CLICK_WINDOW_MS = 340;
const DOUBLE_CLICK_MAX_DIST_PX = 10;

export const VIEWPOINT_PRESETS = Object.freeze({
  overview: Object.freeze({ mode: 'overview', dist: 58, pitchDeg: 56 }),
  district: Object.freeze({ mode: 'district', dist: 30, pitchDeg: 40 }),
  cutaway: Object.freeze({ mode: 'cutaway', dist: 28, pitchDeg: 44 }),
});
const VIEWPOINT_ORDER = ['overview', 'district', 'cutaway'];

export const AGENT_LAYER_OFFSETS = Object.freeze({
  OUTDOOR_STAND_Y: GROUND_WALK_Y, // 0.278m
  SHADOW_DISC_LOCAL_Y: 0.006,     // world 0.284m
  SELECTION_RING_LOCAL_Y: 0.012,  // world 0.290m
  CLASH_FOOT_RING_LOCAL_Y: 0.016, // world 0.294m (in clashOverlay.js)
  RADIAL_CURSOR_Y: 0.296,         // world 0.296m
  MOVE_GUIDE_Y: 0.300,            // world 0.300m
});

const KIT_ARCHETYPE_MAP = {
  edge: 'katana_duelist',
  ram: 'halberd_bastion',
  needle: 'sniper_owl',
  carbine: 'carbine_raider',
  phantom: 'twinblade_phantom',
  katana: 'katana_duelist',
  halberd: 'halberd_bastion',
  sniper_rifle: 'sniper_owl',
  assault_rifle: 'carbine_raider',
  twin_daggers: 'twinblade_phantom',
  dual_daggers: 'twinblade_phantom',
};

const ANIM_STATE_ALIAS = {
  staggered: 'hit_recoil',
  hit: 'hit_recoil',
  clash: 'clash_parry',
  attack: 'clash_strike',
  declare: 'clash_windup',
};

const EXPRESSION_ALIAS = {
  fierce: 'battle',
  battle: 'battle',
  focused: 'prepared',
  prepared: 'prepared',
  hurt: 'shocked',
  dazed: 'shocked',
  ko: 'shocked',
  shocked: 'shocked',
  normal: 'idle',
  idle: 'idle',
};

const TEAM_FACTION_MAP = {
  A: 'f1',
  B: 'f2',
  C: 'f3',
  D: 'f4',
};

function resolveFactionId(agent) {
  if (agent.factionId) return agent.factionId;
  if (agent.team && TEAM_FACTION_MAP[agent.team]) return TEAM_FACTION_MAP[agent.team];
  if (agent.team && FACTION_PRESETS.some((f) => f.id === agent.team)) return agent.team;
  return 'f1';
}

function resolveArchetype(agent) {
  const candidates = [
    agent.archetypeId,
    agent.archetype?.id,
    KIT_ARCHETYPE_MAP[agent.kit],
    KIT_ARCHETYPE_MAP[agent.weaponType],
    KIT_ARCHETYPE_MAP[agent.weapon],
  ].filter(Boolean);

  for (const id of candidates) {
    const found = AGENT_ARCHETYPES.find((a) => a.id === id);
    if (found) return found;
  }
  return AGENT_ARCHETYPES[0];
}

function findBuildingContaining(x, z, pad = 0.08) {
  for (const b of CITY_MAP_BLUEPRINT.buildings) {
    if (Math.abs(x - b.x) <= b.width * 0.5 + pad && Math.abs(z - b.z) <= b.depth * 0.5 + pad) {
      return b;
    }
  }
  return null;
}

/**
 * Resolve world (x, y, z) for an agent with strict anti-clipping elevation:
 *   - Outdoor ground: clamped >= GROUND_WALK_Y (0.278m > max road/crosswalk 0.272m)
 *   - Indoor building floors: elevated onto slab surface (`getFloorY(floorIndex) + 0.06`, i.e. 0.310m on floor 0)
 */
export function resolveElevatedWorldPos(x, rawY, z, { buildingId = null, floorIndex = null } = {}) {
  const insideBuilding = Boolean(buildingId) || Boolean(findBuildingContaining(x, z, 0.08));
  const validFloor = typeof floorIndex === 'number' && Number.isFinite(floorIndex) ? floorIndex : null;
  if (insideBuilding || (validFloor !== null && validFloor > 0)) {
    const baseY = Number.isFinite(rawY) ? rawY : getFloorY(Math.max(0, validFloor || 0));
    if (validFloor !== null && Math.abs(baseY - getFloorY(validFloor)) <= 0.16) {
      return { x, y: getFloorY(validFloor) + BUILDING_FLOOR_SURFACE_OFFSET, z };
    }
    return { x, y: baseY + BUILDING_FLOOR_SURFACE_OFFSET, z };
  }
  const safeOutdoorY = Math.max(Number.isFinite(rawY) ? rawY : GROUND_WALK_Y, GROUND_WALK_Y);
  return { x, y: safeOutdoorY, z };
}

function resolveWorldPos(agent) {
  let x = 0;
  let rawY = NaN;
  let z = 0;
  const p = agent.position || agent.pos;
  if (Array.isArray(p)) {
    x = Number(p[0]) || 0;
    if (p.length >= 3) {
      rawY = Number.isFinite(Number(p[1])) ? Number(p[1]) : NaN;
      z = Number(p[2]) || 0;
    } else {
      z = Number(p[1]) || 0;
    }
  } else if (p && typeof p === 'object') {
    x = Number(p.x) || 0;
    z = Number(p.z ?? p.y) || 0;
    if (Number.isFinite(Number(p.y)) && p.z !== undefined) {
      rawY = Number(p.y);
    }
  } else {
    x = Number(agent.x) || 0;
    z = Number(agent.z) || 0;
    if (Number.isFinite(Number(agent.y))) {
      rawY = Number(agent.y);
    }
  }
  if (!Number.isFinite(rawY) && typeof agent.floorIndex === 'number') {
    rawY = getFloorY(agent.floorIndex);
  }
  return resolveElevatedWorldPos(x, rawY, z, {
    buildingId: agent.buildingId ?? p?.buildingId ?? null,
    floorIndex: agent.floorIndex ?? p?.floorIndex ?? null,
  });
}

function resolveHeadingRad(agent, prevHeading = 0) {
  if (typeof agent.yaw === 'number' && Number.isFinite(agent.yaw)) return agent.yaw;
  if (typeof agent.heading === 'number' && Number.isFinite(agent.heading)) return agent.heading;
  if (agent.heading && typeof agent.heading === 'object') {
    const hx = Number(agent.heading.x) || 0;
    const hz = Number(agent.heading.z ?? agent.heading.y) || 0;
    if (Math.hypot(hx, hz) > 1e-4) {
      return Math.atan2(hx, hz);
    }
  }
  if (typeof agent.facing === 'number' && Number.isFinite(agent.facing)) {
    return agent.facing >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
  }
  return prevHeading;
}

function resolveMoveTargetPos(agent) {
  const mt = agent.moveTarget || agent.destination || agent.moveDestination || agent.order?.target;
  if (!mt || typeof mt !== 'object') return null;
  const x = Number(mt.x);
  const z = Number(mt.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const rawY = Number.isFinite(Number(mt.y))
    ? Number(mt.y)
    : (typeof mt.floorIndex === 'number' ? getFloorY(mt.floorIndex) : GROUND_WALK_Y);
  return resolveElevatedWorldPos(x, rawY, z, {
    buildingId: mt.buildingId ?? null,
    floorIndex: mt.floorIndex ?? null,
  });
}

function shortestAngleDiff(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function isObjectVisibleInHierarchy(obj) {
  let cur = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function disposeObjectTree(root) {
  if (!root) return;
  root.traverse((node) => {
    if (node.geometry && typeof node.geometry.dispose === 'function') {
      node.geometry.dispose();
    }
    const mat = node.material;
    if (Array.isArray(mat)) {
      for (const m of mat) {
        if (m && typeof m.dispose === 'function') m.dispose();
      }
    } else if (mat && typeof mat.dispose === 'function') {
      mat.dispose();
    }
  });
}

function makeWorldCoordResult(x, y, z) {
  const arr = [x, y, z];
  Object.defineProperties(arr, {
    x: { get() { return this[0]; }, enumerable: false },
    y: { get() { return this[1]; }, enumerable: false },
    z: { get() { return this[2]; }, enumerable: false },
  });
  return arr;
}

/**
 * Pure procedural, zero-external-asset sunlit sky + warm stone ground reflection scene
 * compiled through `THREE.PMREMGenerator` so every metallic surface (steel, brass, glass,
 * weapons, streetlamps) has rich architectural reflections instead of rendering dead black.
 */
export function createProceduralEnvironmentScene() {
  const envScene = new THREE.Scene();
  envScene.name = 'procedural_ibl_env_scene';

  // Smooth vertex-colored sky-to-ground gradient sphere
  const domeGeo = new THREE.SphereGeometry(40, 28, 20);
  const posAttr = domeGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cZenith = new THREE.Color(0x6db6f8);
  const cMidSky = new THREE.Color(0xd2ecff);
  const cHorizon = new THREE.Color(0xf9f3e6);
  const cGround = new THREE.Color(0xa69f92);
  const cNadir = new THREE.Color(0x756f65);
  const tmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const ny = THREE.MathUtils.clamp(posAttr.getY(i) / 40, -1, 1);
    if (ny >= 0.35) {
      tmp.copy(cMidSky).lerp(cZenith, (ny - 0.35) / 0.65);
    } else if (ny >= 0) {
      tmp.copy(cHorizon).lerp(cMidSky, ny / 0.35);
    } else if (ny >= -0.35) {
      tmp.copy(cHorizon).lerp(cGround, -ny / 0.35);
    } else {
      tmp.copy(cGround).lerp(cNadir, (-ny - 0.35) / 0.65);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  domeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const domeMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Crisp studio/daylight reflector cards for gleaming metallic specular highlights
  const addReflector = (w, h, colorHex, x, y, z, lookAtOrigin = true) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide }),
    );
    mesh.position.set(x, y, z);
    if (lookAtOrigin) mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  };

  // Bright sun key reflector
  addReflector(14, 14, 0xfff8e6, 18, 24, 14);
  // Broad zenith sky softbox
  addReflector(28, 28, 0xe8f5ff, 0, 30, 0);
  // Cool sky fill card opposite sun
  addReflector(20, 12, 0xd8ecff, -22, 14, -16);
  // Warm limestone street bounce reflector below
  addReflector(36, 36, 0xc7bfb0, 0, -16, 0);
  // Subtle horizon rim accent panels for crisp facade & weapon silhouettes
  addReflector(24, 6, 0xfff0d8, 26, 6, -12);
  addReflector(24, 6, 0xdceeff, -26, 6, 12);

  return envScene;
}

/**
 * Create a soft radial contact shadow DataTexture (zero external images).
 */
let _sharedShadowTex = null;
function getSharedContactShadowTexture() {
  if (_sharedShadowTex) return _sharedShadowTex;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      const alpha = r >= 1 ? 0 : Math.pow(1 - r, 1.85) * 155;
      const idx = (y * size + x) * 4;
      data[idx] = 16;
      data[idx + 1] = 20;
      data[idx + 2] = 28;
      data[idx + 3] = Math.max(0, Math.min(255, alpha | 0));
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  _sharedShadowTex = tex;
  return tex;
}

function createAgentShadowDisc() {
  const mat = new THREE.MeshBasicMaterial({
    map: getSharedContactShadowTexture(),
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 1.12), mat);
  mesh.rotation.x = -Math.PI * 0.5;
  mesh.position.y = AGENT_LAYER_OFFSETS.SHADOW_DISC_LOCAL_Y; // 0.006m
  mesh.name = 'agent_contact_shadow_disc';
  mesh.renderOrder = 1;
  return mesh;
}

function createSelectionRing() {
  const group = new THREE.Group();
  group.name = 'agent_selection_ring';
  group.position.y = AGENT_LAYER_OFFSETS.SELECTION_RING_LOCAL_Y; // 0.012m (+6mm above shadow disc)
  group.visible = false;

  const outerMat = new THREE.MeshBasicMaterial({
    color: 0x1463f3,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.97, 1.06, 36), outerMat);
  outerRing.rotation.x = -Math.PI * 0.5;
  outerRing.renderOrder = 2;
  group.add(outerRing);

  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.51, 0.56, 28), innerMat);
  innerRing.rotation.x = -Math.PI * 0.5;
  innerRing.renderOrder = 2;
  group.add(innerRing);

  const ticks = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI * 0.25;
    const arc = new THREE.Mesh(
      new THREE.RingGeometry(1.08, 1.15, 8, 1, a - 0.18, 0.36),
      outerMat,
    );
    arc.rotation.x = -Math.PI * 0.5;
    arc.renderOrder = 2;
    ticks.add(arc);
  }
  group.add(ticks);

  return { group, outerMat, innerMat, ticks };
}

function createRadialCursorRig() {
  const group = new THREE.Group();
  group.name = 'tactical_radial_cursor';
  group.position.y = AGENT_LAYER_OFFSETS.RADIAL_CURSOR_Y; // 0.296m
  group.visible = false;

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x1463f3,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const fillMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.15,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const tickMat = new THREE.MeshBasicMaterial({
    color: 0x0ea5e9,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const fillDisc = new THREE.Mesh(new THREE.CircleGeometry(1.0, 48), fillMat);
  fillDisc.rotation.x = -Math.PI * 0.5;
  fillDisc.renderOrder = 4;
  group.add(fillDisc);

  const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.955, 1.0, 56), ringMat);
  outerRing.rotation.x = -Math.PI * 0.5;
  outerRing.renderOrder = 4;
  group.add(outerRing);

  const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.87, 0.895, 48), tickMat);
  innerRing.rotation.x = -Math.PI * 0.5;
  innerRing.renderOrder = 4;
  group.add(innerRing);

  const centerPip = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.28, 20), tickMat);
  centerPip.rotation.x = -Math.PI * 0.5;
  centerPip.renderOrder = 4;
  group.add(centerPip);

  const bracketGroup = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const arc = new THREE.Mesh(
      new THREE.RingGeometry(1.02, 1.06, 10, 1, a - 0.18, 0.36),
      tickMat,
    );
    arc.rotation.x = -Math.PI * 0.5;
    arc.renderOrder = 4;
    bracketGroup.add(arc);
  }
  group.add(bracketGroup);

  return { group, ringMat, fillMat, tickMat, bracketGroup, centerPip };
}

/**
 * Create a 3D dotted tactical move-order trajectory + pulsing destination halo ring.
 */
function createMoveGuideRig(colorHex = 0x1463f3) {
  const group = new THREE.Group();
  group.name = 'agent_move_guide';

  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const lineMat = new THREE.LineDashedMaterial({
    color: colorHex,
    dashSize: 0.55,
    gapSize: 0.35,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const line = new THREE.Line(lineGeo, lineMat);
  line.renderOrder = 5;
  group.add(line);

  const destGroup = new THREE.Group();
  destGroup.name = 'move_dest_halo';

  const haloMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.58, 28), haloMat);
  outerRing.rotation.x = -Math.PI * 0.5;
  outerRing.renderOrder = 5;
  destGroup.add(outerRing);

  const innerRingMat = new THREE.MeshBasicMaterial({
    color: 0xf5f2eb,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.24, 20), innerRingMat);
  innerRing.rotation.x = -Math.PI * 0.5;
  innerRing.renderOrder = 5;
  destGroup.add(innerRing);

  // Subtle vertical tactical waypoint diamond bobbing above destination halo
  const pinMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.88,
  });
  const pin = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), pinMat);
  pin.scale.set(0.8, 1.5, 0.8);
  pin.position.y = 0.52;
  destGroup.add(pin);

  group.add(destGroup);

  return { group, line, lineGeo, lineMat, destGroup, outerRing, haloMat, innerRingMat, pin, pinMat };
}

export class WorldRenderer {
  constructor(canvasEl, options = {}) {
    if (!canvasEl) {
      throw new Error('WorldRenderer requires a valid canvas element');
    }
    this.canvas = canvasEl;
    this.options = options;
    this.myFactionId = options.myFactionId || 'f1';
    this._leftClickDown = null;

    this.fovYDeg = DEFAULT_FOV_Y_DEG;
    this.fovYRad = THREE.MathUtils.degToRad(DEFAULT_FOV_Y_DEG);

    this.renderer = new THREE.WebGLRenderer({
      canvas: canvasEl,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = options.toneMappingExposure ?? 1.18;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const initW = options.width || canvasEl.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280) || 1280;
    const initH = options.height || canvasEl.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720) || 720;
    this.width = Math.max(1, initW);
    this.height = Math.max(1, initH);

    this.camera = new THREE.PerspectiveCamera(this.fovYDeg, this.width / this.height, 0.5, 960);
    this._virtualCamera = new THREE.PerspectiveCamera(this.fovYDeg, this.width / this.height, 0.5, 960);
    this.scene = new THREE.Scene();

    // Procedural PMREMGenerator IBL environment (zero external assets; dynamically scaled by nightFactor!)
    this._envRenderTarget = null;
    this._initProceduralEnvironment();

    // Build modular city (24 buildings across 440m x 340m, strict monotonic non-coplanar ground)
    this.city = assembleCityFromBlueprint(CITY_MAP_BLUEPRINT);
    this.scene.add(this.city.root);
    this._cityOptStats = optimizeCityForRealtime(this.city, this.renderer);
    this.tacticalFX = new TacticalFXEngine(this.scene, this.city);

    // Continuous 24h day/night lighting & sky dome
    this.dayNight = createDayNightSystem(this.scene, {
      initialTimeOfDay: options.initialTimeOfDay ?? 0.42,
      autoAdvance: options.autoAdvance ?? false,
      cycleDuration: options.cycleDuration ?? SIM_CONFIG.DAY_CYCLE_SECONDS,
    });
    const initNight = this.dayNight.lastState?.nightFactor ?? 0;
    this.city.setNightIntensity(initNight);
    this._updateEnvironmentIntensity(initNight);

    // Entity pools
    this.agents = new Map();
    this.drops = new Map();
    this._selectedAgentIds = new Set();
    this._moveGuides = new Map();
    this._manualMoveTargets = new Map();
    this._moveGuideGroup = new THREE.Group();
    this._moveGuideGroup.name = 'agent_move_guides_root';
    this.scene.add(this._moveGuideGroup);

    // Radial cursor 3D ground rig
    this._radialCursor = createRadialCursorRig();
    this.scene.add(this._radialCursor.group);
    this._radialState = { active: false, x: 0, z: 0, y: AGENT_LAYER_OFFSETS.RADIAL_CURSOR_Y, radius: 3.5, colorHex: 0x1463f3 };

    // Camera controller state (Default: 'district' tactical view — central plaza, dist=30m, pitch=40deg)
    this.viewpointMode = 'district';
    this.camFocus = new THREE.Vector3(0, GROUND_WALK_Y, 0);
    this.camTargetFocus = new THREE.Vector3(0, GROUND_WALK_Y, 0);
    this.camYaw = options.initialYaw ?? 0;
    this.camTargetYaw = this.camYaw;
    this.camPitch = DEFAULT_CAM_PITCH_RAD;
    this.camTargetPitch = DEFAULT_CAM_PITCH_RAD;
    this.camDist = options.initialDistance ?? DEFAULT_CAM_DIST;
    this.camTargetDist = this.camDist;

    // Smooth RTS input & inertia state
    this._keysDown = new Set();
    this._panVelocity = new THREE.Vector3();
    this._orbitDrag = {
      active: false,
      button: -1,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      moved: false,
    };
    this._panDrag = {
      active: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      moved: false,
      planeY: GROUND_WALK_Y,
      lastTimeMs: 0,
    };
    this._lastLeftClick = { timeMs: 0, x: 0, y: 0, buildingId: null };
    this._radialMode = false;
    this._onRadialWheel = typeof options.onRadialWheel === 'function' ? options.onRadialWheel : null;
    this._onAgentClick = typeof options.onAgentClick === 'function' ? options.onAgentClick : null;
    this._onBuildingCutaway = typeof options.onBuildingCutaway === 'function' ? options.onBuildingCutaway : null;
    this._onViewpointChange = typeof options.onViewpointChange === 'function' ? options.onViewpointChange : null;
    this._directCanvasInput = options.bindCanvasEvents !== false;
    this._processedEvents = typeof WeakSet !== 'undefined' ? new WeakSet() : null;
    this._cursorStyle = 'grab';

    // Building cutaway state
    this._cutaway = { enabled: false, buildingId: null, floorIndex: null, auto: false };
    this._buildingRoots = this.city.buildings.map((b) => b.group);
    this._buildingOwners = new Map();
    for (const b of this.city.buildings) {
      this._buildingOwners.set(b.id, b.owner ?? null);
    }

    // Raycaster & matrix scratch buffers
    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -GROUND_WALK_Y);
    this._dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -GROUND_WALK_Y);
    this._planeHit = new THREE.Vector3();
    this._planeHitPrev = new THREE.Vector3();
    this._planeHitCurr = new THREE.Vector3();
    this._tmpVec3 = new THREE.Vector3();
    this._tmpProjVec = new THREE.Vector3();
    this._viewProjMat4 = new THREE.Matrix4();
    this._viewProjArray = new Float32Array(16);
    this._camForwardXZ = new THREE.Vector3();
    this._camRightXZ = new THREE.Vector3();
    this._elapsed = 0;
    this._hasBeatSync = false;
    this._frameCounter = 0;

    this._applyCameraTransform();
    this.resize(this.width, this.height);
    this._bindInputs();
  }

  _initProceduralEnvironment() {
    try {
      const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
      const envScene = createProceduralEnvironmentScene();
      this._envRenderTarget = pmremGenerator.fromScene(envScene, 0.04);
      this.scene.environment = this._envRenderTarget.texture;
      this.scene.environmentIntensity = 1.05;
      pmremGenerator.dispose();
      disposeObjectTree(envScene);
    } catch {
      // Safe fallback in environments with stubbed/headless WebGL context
      this.scene.environmentIntensity = 1.05;
    }
  }

  _updateEnvironmentIntensity(nightFactor) {
    const n = THREE.MathUtils.clamp(Number(nightFactor) || 0, 0, 1);
    // Daytime (0.0) -> 1.05 | Dusk/Dawn (0.5) -> 0.72 | Midnight (1.0) -> 0.38
    if (n <= 0.5) {
      this.scene.environmentIntensity = THREE.MathUtils.lerp(1.05, 0.72, n * 2);
    } else {
      this.scene.environmentIntensity = THREE.MathUtils.lerp(0.72, 0.38, (n - 0.5) * 2);
    }
  }

  _markEventHandled(e) {
    if (!e || !this._processedEvents) return true;
    if (this._processedEvents.has(e)) return false;
    this._processedEvents.add(e);
    return true;
  }

  _updateCursorStyle() {
    let next = 'default';
    if (this._radialMode) next = 'crosshair';
    else if (this._panDrag.active && this._panDrag.moved) next = 'grabbing';
    else if (this._orbitDrag.active) next = 'move';
    this._cursorStyle = next;
    if (this.canvas && this.canvas.style) {
      this.canvas.style.cursor = next;
    }
  }

  setMyFaction(factionId) {
    if (factionId) this.myFactionId = factionId;
  }

  getCursorStyle() {
    return this._cursorStyle;
  }

  setOnAgentClick(cb) {
    this._onAgentClick = typeof cb === 'function' ? cb : null;
  }

  setOnViewpointChange(cb) {
    this._onViewpointChange = typeof cb === 'function' ? cb : null;
  }

  setOnBuildingCutaway(cb) {
    this._onBuildingCutaway = typeof cb === 'function' ? cb : null;
  }

  getCutawayState() {
    return { ...this._cutaway };
  }

  trackWorldPos(x, y = 0.28, z = 0) {
    this.camTargetFocus.set(Number(x) || 0, Number(y) || 0, Number(z) || 0);
    this._clampFocusToBounds(this.camTargetFocus);
    this._panVelocity.set(0, 0, 0);
  }

  /**
   * Close-up street-level tactical focus (tighter scale & lower immersive pitch instead of steep top-down!).
   */
  focusCloseUp(x, y = GROUND_WALK_Y, z = 0, { dist = 18, pitchDeg = 30 } = {}) {
    this.focusWorld(x, y, z);
    this.camTargetDist = THREE.MathUtils.clamp(Math.min(this.camTargetDist, dist), MIN_CAM_DIST, dist);
    this.camTargetPitch = THREE.MathUtils.clamp(THREE.MathUtils.degToRad(pitchDeg), MIN_CAM_PITCH_RAD, MAX_CAM_PITCH_RAD);
  }

  trackCloseUp(x, y = GROUND_WALK_Y, z = 0, { dist = 16.5, pitchDeg = 29 } = {}) {
    this.trackWorldPos(x, y, z);
    this.camTargetDist = THREE.MathUtils.clamp(Math.min(this.camTargetDist, dist), MIN_CAM_DIST, dist);
    this.camTargetPitch = THREE.MathUtils.clamp(THREE.MathUtils.degToRad(pitchDeg), MIN_CAM_PITCH_RAD, MAX_CAM_PITCH_RAD);
  }

  setDirectCanvasInput(enabled) {
    this._directCanvasInput = Boolean(enabled);
  }

  _bindInputs() {
    this._onKeyDown = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
      this._keysDown.add(e.code);
    };
    this._onKeyUp = (e) => {
      this._keysDown.delete(e.code);
    };
    this._onBlur = () => {
      this._keysDown.clear();
      this._orbitDrag.active = false;
      this._panDrag.active = false;
      this._panVelocity.set(0, 0, 0);
      this._updateCursorStyle();
    };
    this._onCanvasContextMenu = (e) => {
      if (!this._directCanvasInput) return;
      this.handleContextMenu(e);
    };
    this._onCanvasPointerDown = (e) => {
      if (!this._directCanvasInput) return;
      this.handlePointerDown(e);
    };
    this._onCanvasWheel = (e) => {
      if (!this._directCanvasInput) return;
      this.handleWheel(e);
    };
    this._onWindowPointerMove = (e) => {
      if (this._panDrag.active || this._orbitDrag.active) {
        this.handlePointerMove(e);
      }
    };
    this._onWindowPointerUp = (e) => {
      if (this._panDrag.active || this._orbitDrag.active) {
        this.handlePointerUp(e);
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('keyup', this._onKeyUp);
      window.addEventListener('blur', this._onBlur);
      window.addEventListener('pointermove', this._onWindowPointerMove);
      window.addEventListener('pointerup', this._onWindowPointerUp);
      window.addEventListener('pointercancel', this._onBlur);
    }
    this.canvas.addEventListener('pointerdown', this._onCanvasPointerDown);
    this.canvas.addEventListener('contextmenu', this._onCanvasContextMenu);
    this.canvas.addEventListener('wheel', this._onCanvasWheel, { passive: false });
    this._updateCursorStyle();
  }

  // =========================================================================
  // PUBLIC POINTER / WHEEL FORWARDING CHANNEL (Clean HUD Coexistence!)
  // =========================================================================

  handleContextMenu(e) {
    if (!this._markEventHandled(e)) return;
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
  }

  handlePointerDown(e) {
    if (!e || !this._markEventHandled(e)) return false;
    // Left mouse button (button === 0) NEVER drags/pans the camera — pure click interaction only!
    if (e.button === 0) {
      this._leftClickDown = { x: e.clientX, y: e.clientY };
      return true;
    }
    // Middle button (or Shift + Right button) pans the map smoothly
    if (e.button === 1 || (e.button === 2 && e.shiftKey)) {
      this._panDrag.active = true;
      this._panDrag.button = e.button;
      this._panDrag.pointerId = e.pointerId ?? null;
      this._panDrag.startX = e.clientX;
      this._panDrag.startY = e.clientY;
      this._panDrag.lastX = e.clientX;
      this._panDrag.lastY = e.clientY;
      this._panDrag.moved = false;
      this._panDrag.planeY = this.camFocus.y;
      this._panDrag.lastTimeMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this._panVelocity.set(0, 0, 0);
      this._updateCursorStyle();
      return true;
    }
    // Right button drag orbits 3D camera yaw/pitch
    if (e.button === 2) {
      this._orbitDrag.active = true;
      this._orbitDrag.button = e.button;
      this._orbitDrag.startX = e.clientX;
      this._orbitDrag.startY = e.clientY;
      this._orbitDrag.lastX = e.clientX;
      this._orbitDrag.lastY = e.clientY;
      this._orbitDrag.moved = false;
      this._updateCursorStyle();
      return true;
    }
    return false;
  }

  handlePointerMove(e) {
    if (!e || !this._markEventHandled(e)) return false;
    let consumed = false;

    if (this._orbitDrag.active) {
      const dx = e.clientX - this._orbitDrag.lastX;
      const dy = e.clientY - this._orbitDrag.lastY;
      this._orbitDrag.lastX = e.clientX;
      this._orbitDrag.lastY = e.clientY;
      if (Math.hypot(e.clientX - this._orbitDrag.startX, e.clientY - this._orbitDrag.startY) >= CLICK_DRAG_THRESHOLD_PX) {
        this._orbitDrag.moved = true;
      }
      this.camTargetYaw -= dx * 0.0056;
      this.camTargetPitch = THREE.MathUtils.clamp(
        this.camTargetPitch + dy * 0.0050,
        MIN_CAM_PITCH_RAD,
        MAX_CAM_PITCH_RAD,
      );
      consumed = true;
    }

    if (this._panDrag.active) {
      const distFromStart = Math.hypot(e.clientX - this._panDrag.startX, e.clientY - this._panDrag.startY);
      if (!this._panDrag.moved && distFromStart >= CLICK_DRAG_THRESHOLD_PX) {
        this._panDrag.moved = true;
        this._updateCursorStyle();
      }
      if (this._panDrag.moved) {
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const dtSec = Math.max(0.004, Math.min(0.06, (nowMs - this._panDrag.lastTimeMs) / 1000));
        this._panDrag.lastTimeMs = nowMs;

        const delta = this._computeGroundPanDelta(
          this._panDrag.lastX,
          this._panDrag.lastY,
          e.clientX,
          e.clientY,
          this._panDrag.planeY,
        );
        if (delta) {
          this.camTargetFocus.add(delta);
          this._clampFocusToBounds(this.camTargetFocus);
          // Smoothly track drag velocity for silky inertial glide on mouse release
          const instVx = delta.x / dtSec;
          const instVz = delta.z / dtSec;
          this._panVelocity.x = THREE.MathUtils.lerp(this._panVelocity.x, instVx, 0.45);
          this._panVelocity.z = THREE.MathUtils.lerp(this._panVelocity.z, instVz, 0.45);
        }
      }
      this._panDrag.lastX = e.clientX;
      this._panDrag.lastY = e.clientY;
      consumed = true;
    }

    return consumed;
  }

  handlePointerUp(e) {
    if (!e || !this._markEventHandled(e)) return false;
    let consumed = false;

    if (this._orbitDrag.active && e.button === this._orbitDrag.button) {
      this._orbitDrag.active = false;
      this._updateCursorStyle();
      consumed = true;
    }

    if (this._panDrag.active && (e.button === this._panDrag.button || e.button === 1)) {
      this._panDrag.active = false;
      this._panDrag.moved = false;
      this._updateCursorStyle();
      const speed = Math.hypot(this._panVelocity.x, this._panVelocity.z);
      const maxReleaseSpeed = Math.max(18, this.camDist * 1.15);
      if (speed > maxReleaseSpeed) {
        this._panVelocity.multiplyScalar(maxReleaseSpeed / speed);
      }
      consumed = true;
    }
    if (e.button === 0 && this._leftClickDown) {
      this._leftClickDown = null;
      if (!this._radialMode) {
        this._handleLeftClickOrDoubleClick(e.clientX, e.clientY);
      }
      consumed = true;
    }
    return consumed;
  }

  handlePointerCancel() {
    this._orbitDrag.active = false;
    this._panDrag.active = false;
    this._leftClickDown = null;
    this._panVelocity.set(0, 0, 0);
    this._updateCursorStyle();
  }

  handleWheel(e) {
    if (!e || !this._markEventHandled(e)) return false;
    if (typeof e.preventDefault === 'function') e.preventDefault();

    // Alt + Wheel resizes the selection aura; plain Wheel ALWAYS zooms the 3D scene smoothly!
    if (e.altKey && this._onRadialWheel) {
      this._onRadialWheel(e.deltaY, e);
      return true;
    }

    // Smooth logarithmic zoom across 12m ~ 95m (normalized across mouse wheels & trackpads)
    let dy = Number(e.deltaY) || 0;
    if (e.deltaMode === 1) dy *= 32;
    else if (e.deltaMode === 2) dy *= 400;
    const clamped = THREE.MathUtils.clamp(dy, -260, 260);
    const zoomScale = Math.exp(clamped * 0.00115);
    this.camTargetDist = THREE.MathUtils.clamp(this.camTargetDist * zoomScale, MIN_CAM_DIST, MAX_CAM_DIST);
    return true;
  }

  handleDoubleClick(e) {
    if (!e || !this._markEventHandled(e)) return false;
    if (this._radialMode) return false;
    return this._toggleBuildingCutawayAtScreen(e.clientX, e.clientY);
  }

  _syncVirtualCamera() {
    const cosPitch = Math.cos(this.camTargetPitch);
    const sinPitch = Math.sin(this.camTargetPitch);
    const sinYaw = Math.sin(this.camTargetYaw);
    const cosYaw = Math.cos(this.camTargetYaw);
    this._virtualCamera.fov = this.fovYDeg;
    this._virtualCamera.aspect = this.width / Math.max(1, this.height);
    this._virtualCamera.updateProjectionMatrix();
    this._virtualCamera.position.set(
      this.camTargetFocus.x + sinYaw * cosPitch * this.camTargetDist,
      this.camTargetFocus.y + sinPitch * this.camTargetDist,
      this.camTargetFocus.z + cosYaw * cosPitch * this.camTargetDist,
    );
    this._virtualCamera.lookAt(this.camTargetFocus);
    this._virtualCamera.updateMatrixWorld(true);
  }

  _computeGroundPanDelta(prevX, prevY, currX, currY, planeY) {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width || this.width);
    const h = Math.max(1, rect.height || this.height);
    this._syncVirtualCamera();
    this._dragPlane.constant = -planeY;

    this._ndc.set(((prevX - rect.left) / w) * 2 - 1, -((prevY - rect.top) / h) * 2 + 1);
    this._raycaster.setFromCamera(this._ndc, this._virtualCamera);
    const okPrev = this._raycaster.ray.intersectPlane(this._dragPlane, this._planeHitPrev);

    this._ndc.set(((currX - rect.left) / w) * 2 - 1, -((currY - rect.top) / h) * 2 + 1);
    this._raycaster.setFromCamera(this._ndc, this._virtualCamera);
    const okCurr = this._raycaster.ray.intersectPlane(this._dragPlane, this._planeHitCurr);

    if (!okPrev || !okCurr) return null;
    const dx = this._planeHitPrev.x - this._planeHitCurr.x;
    const dz = this._planeHitPrev.z - this._planeHitCurr.z;
    const stepLen = Math.hypot(dx, dz);
    if (!Number.isFinite(stepLen) || stepLen <= 1e-6) return null;
    const maxStep = Math.max(12, this.camDist * 0.65);
    const scale = stepLen > maxStep ? maxStep / stepLen : 1;
    this._tmpVec3.set(dx * scale, 0, dz * scale);
    return this._tmpVec3;
  }

  _clampFocusToBounds(vec) {
    const b = CITY_MAP_BLUEPRINT.bounds;
    vec.x = THREE.MathUtils.clamp(vec.x, b.minX - 10, b.maxX + 10);
    vec.z = THREE.MathUtils.clamp(vec.z, b.minZ - 10, b.maxZ + 10);
  }

  /**
   * Pick a visible 3D agent under screen coordinates (3D mesh raycast + generous 28px screen-space fallback).
   */
  pickAgentAtScreen(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width || this.width);
    const h = Math.max(1, rect.height || this.height);
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const nx = (sx / w) * 2 - 1;
    const ny = -(sy / h) * 2 + 1;

    // 1. Direct 3D raycast against visible character roots
    const roots = [];
    for (const entry of this.agents.values()) {
      if (entry.rig.root.visible) roots.push(entry.rig.root);
    }
    if (roots.length > 0) {
      this._ndc.set(nx, ny);
      this._raycaster.setFromCamera(this._ndc, this.camera);
      const hits = this._raycaster.intersectObjects(roots, true);
      for (const hit of hits) {
        if (!isObjectVisibleInHierarchy(hit.object)) continue;
        let cur = hit.object;
        while (cur) {
          if (cur.userData?.agentId !== undefined) {
            const entry = this.agents.get(cur.userData.agentId);
            if (entry) {
              return { agentId: entry.id, entry, worldPoint: hit.point.clone() };
            }
          }
          cur = cur.parent;
        }
      }
    }

    // 2. Generous screen-space fallback (28px around projected torso/head) so slim cones click effortlessly
    let best = null;
    let bestScore = Infinity;
    for (const entry of this.agents.values()) {
      if (!entry.rig.root.visible) continue;
      this._tmpProjVec.set(entry.currentPos.x, entry.currentPos.y + 0.92, entry.currentPos.z);
      this._tmpProjVec.project(this.camera);
      if (this._tmpProjVec.z < -1 || this._tmpProjVec.z > 1) continue;
      const px = (this._tmpProjVec.x * 0.5 + 0.5) * w;
      const py = (0.5 - this._tmpProjVec.y * 0.5) * h;
      const distPx = Math.hypot(px - sx, py - sy);
      if (distPx <= 28 && distPx < bestScore) {
        bestScore = distPx;
        best = { agentId: entry.id, entry, worldPoint: entry.currentPos.clone() };
      }
    }
    return best;
  }

  _handleLeftClickOrDoubleClick(clientX, clientY) {
    // 1. Single-click on a 3D agent ALWAYS takes priority (never accidentally cuts buildings!)
    const pickedAgent = this.pickAgentAtScreen(clientX, clientY);
    if (pickedAgent) {
      this._lastLeftClick.timeMs = 0;
      if (this._onAgentClick) {
        this._onAgentClick(pickedAgent.agentId, pickedAgent.entry);
      } else {
        this.setSelectedAgents([pickedAgent.agentId]);
      }
      return;
    }

    // 2. Double-click detection on buildings (single click on building does NOT cutaway!)
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const hit = this.screenToGround(clientX, clientY);
    const isDoubleClick =
      nowMs - this._lastLeftClick.timeMs <= DOUBLE_CLICK_WINDOW_MS &&
      Math.hypot(clientX - this._lastLeftClick.x, clientY - this._lastLeftClick.y) <= DOUBLE_CLICK_MAX_DIST_PX &&
      this._lastLeftClick.buildingId === (hit?.buildingId ?? null);

    if (isDoubleClick) {
      this._lastLeftClick.timeMs = 0;
      if (!this.options.disableBuildingCutawayClick) {
        this._toggleBuildingCutawayAtHit(hit);
      }
    } else {
      this._lastLeftClick = {
        timeMs: nowMs,
        x: clientX,
        y: clientY,
        buildingId: hit?.buildingId ?? null,
      };
    }
  }

  _toggleBuildingCutawayAtScreen(clientX, clientY) {
    if (this.options.disableBuildingCutawayClick) return false;
    const hit = this.screenToGround(clientX, clientY);
    return this._toggleBuildingCutawayAtHit(hit);
  }

  _toggleBuildingCutawayAtHit(hit) {
    if (hit && hit.buildingId) {
      const sameTarget =
        this._cutaway.enabled &&
        !this._cutaway.auto &&
        this._cutaway.buildingId === hit.buildingId;

      if (sameTarget) {
        this._cutaway = { enabled: false, buildingId: null, floorIndex: null, auto: false };
        this.city.setCutaway(false);
        if (this.viewpointMode === 'cutaway') {
          this.viewpointMode = 'district';
          this._onViewpointChange?.(this.viewpointMode);
        }
      } else {
        this._cutaway = {
          enabled: true,
          buildingId: hit.buildingId,
          floorIndex: hit.floorIndex ?? null,
          auto: false,
        };
        this.city.setCutaway(true, this._cutaway.floorIndex, this.camera.position, [hit.buildingId]);
      }
      this._onBuildingCutaway?.(this._cutaway.enabled ? this._cutaway.buildingId : null, this._cutaway.floorIndex);
      return true;
    }

    if (this._cutaway.enabled) {
      this._cutaway = { enabled: false, buildingId: null, floorIndex: null, auto: false };
      this.city.setCutaway(false);
      if (this.viewpointMode === 'cutaway') {
        this.viewpointMode = 'district';
        this._onViewpointChange?.(this.viewpointMode);
      }
      this._onBuildingCutaway?.(null, null);
      return true;
    }
    return false;
  }

  /**
   * Unified top-bar viewpoint mode controller:
   *   - 'overview' (or 0): Macro city overview (58m / 56°), full roofs visible
   *   - 'district' (or 1): Street tactical view (30m / 40°), full silhouettes
   *   - 'cutaway'  (or 2): Interior cutaway view (28m / 44°), automatically cuts away building nearest camera focus
   */
  setViewpointMode(mode) {
    const resolved = typeof mode === 'number'
      ? (VIEWPOINT_ORDER[mode] || 'district')
      : (VIEWPOINT_PRESETS[mode] ? mode : 'district');
    const preset = VIEWPOINT_PRESETS[resolved];
    this.viewpointMode = resolved;
    this.camTargetDist = THREE.MathUtils.clamp(preset.dist, MIN_CAM_DIST, MAX_CAM_DIST);
    this.camTargetPitch = THREE.MathUtils.clamp(
      THREE.MathUtils.degToRad(preset.pitchDeg),
      MIN_CAM_PITCH_RAD,
      MAX_CAM_PITCH_RAD,
    );

    if (resolved === 'cutaway') {
      this._cutaway = { enabled: true, buildingId: null, floorIndex: null, auto: true };
      this._refreshAutoCenterCutaway();
    } else {
      this._cutaway = { enabled: false, buildingId: null, floorIndex: null, auto: false };
      this.city.setCutaway(false);
    }

    this._onViewpointChange?.(resolved);
    return resolved;
  }

  getViewpointMode() {
    return this.viewpointMode;
  }

  setBuildingCutawayFloor(buildingId, floorIndex = -1) {
    if (!buildingId || floorIndex < 0) {
      this._cutaway = { enabled: false, buildingId: null, floorIndex: null, auto: false };
      this.city.setCutaway(false);
      return;
    }
    this._cutaway = { enabled: true, buildingId, floorIndex, auto: false };
    this.city.setCutaway(true, floorIndex, this.camera.position, [buildingId]);
    const b = this.city.buildings?.get?.(buildingId) || CITY_MAP_BLUEPRINT.buildings.find((x) => x.id === buildingId);
    if (b) {
      const bx = b.x ?? b.spec?.x ?? 0;
      const bz = b.z ?? b.spec?.z ?? 0;
      this.focusWorld(bx, getFloorY(floorIndex), bz);
    }
  }

  _refreshAutoCenterCutaway() {
    let bestBuilding = null;
    let bestDist = Infinity;
    for (const b of this.city.buildings) {
      const d = Math.hypot(b.recipe.x - this.camFocus.x, b.recipe.z - this.camFocus.z);
      if (d < bestDist) {
        bestDist = d;
        bestBuilding = b;
      }
    }
    if (bestBuilding) {
      this._cutaway.buildingId = bestBuilding.id;
      this.city.setCutaway(true, this._cutaway.floorIndex, this.camera.position, [bestBuilding.id]);
    }
  }

  // =========================================================================
  // MOVE TARGET GUIDANCE LINES & DESTINATION HALOS
  // =========================================================================

  setMoveMarker(agentId, target) {
    if (agentId == null) return;
    if (!target) {
      this._manualMoveTargets.delete(agentId);
      return;
    }
    const rawY = Number.isFinite(Number(target.y))
      ? Number(target.y)
      : (typeof target.floorIndex === 'number' ? getFloorY(target.floorIndex) : GROUND_WALK_Y);
    const elev = resolveElevatedWorldPos(Number(target.x) || 0, rawY, Number(target.z) || 0, {
      buildingId: target.buildingId ?? null,
      floorIndex: target.floorIndex ?? null,
    });
    this._manualMoveTargets.set(agentId, elev);
  }

  setMoveMarkers(agentIds, target) {
    if (!Array.isArray(agentIds)) return;
    for (const id of agentIds) {
      this.setMoveMarker(id, target);
    }
  }

  clearMoveMarker(agentId) {
    this._manualMoveTargets.delete(agentId);
  }

  clearAllMoveMarkers() {
    this._manualMoveTargets.clear();
  }

  _updateMoveGuides() {
    const activeIds = new Set();

    for (const [id, entry] of this.agents) {
      if (!entry.rig.root.visible || entry.retreated) continue;
      const manual = this._manualMoveTargets.get(id) || null;
      const target = entry.snapshotMoveTarget || manual;
      if (!target) continue;

      const distXZ = Math.hypot(target.x - entry.currentPos.x, target.z - entry.currentPos.z);
      if (distXZ < 0.85 && Math.abs(target.y - entry.currentPos.y) < 0.8) {
        if (manual) this._manualMoveTargets.delete(id);
        continue;
      }

      // Show guide for selected agents or agents with an explicit manual move order
      const shouldShow = this._selectedAgentIds.has(id) || Boolean(manual);
      if (!shouldShow) continue;

      activeIds.add(id);
      let guide = this._moveGuides.get(id);
      if (!guide) {
        guide = createMoveGuideRig(entry.factionColorHex || 0x1463f3);
        this._moveGuideGroup.add(guide.group);
        this._moveGuides.set(id, guide);
      }

      const startY = Math.max(entry.currentPos.y + 0.022, AGENT_LAYER_OFFSETS.MOVE_GUIDE_Y);
      const endY = Math.max(target.y + 0.022, AGENT_LAYER_OFFSETS.MOVE_GUIDE_Y);

      const posArr = guide.lineGeo.attributes.position.array;
      posArr[0] = entry.currentPos.x;
      posArr[1] = startY;
      posArr[2] = entry.currentPos.z;
      posArr[3] = target.x;
      posArr[4] = endY;
      posArr[5] = target.z;
      guide.lineGeo.attributes.position.needsUpdate = true;
      guide.line.computeLineDistances();

      const col = entry.factionColorHex || 0x1463f3;
      guide.lineMat.color.setHex(col);
      guide.haloMat.color.setHex(col);
      guide.pinMat.color.setHex(col);

      guide.destGroup.position.set(target.x, endY, target.z);
      const pulse = 1.0 + Math.sin(this._elapsed * 4.5) * 0.10;
      guide.outerRing.scale.set(pulse, pulse, 1);
      guide.pin.rotation.y = this._elapsed * 2.2;
      guide.pin.position.y = 0.50 + Math.sin(this._elapsed * 3.8) * 0.08;
      guide.group.visible = true;
    }

    for (const [id, guide] of this._moveGuides) {
      if (!activeIds.has(id)) {
        this._moveGuideGroup.remove(guide.group);
        disposeObjectTree(guide.group);
        this._moveGuides.delete(id);
      }
    }
  }

  _applyCameraTransform() {
    const cosPitch = Math.cos(this.camPitch);
    const sinPitch = Math.sin(this.camPitch);
    const sinYaw = Math.sin(this.camYaw);
    const cosYaw = Math.cos(this.camYaw);

    this.camera.position.set(
      this.camFocus.x + sinYaw * cosPitch * this.camDist,
      this.camFocus.y + sinPitch * this.camDist,
      this.camFocus.z + cosYaw * cosPitch * this.camDist,
    );
    this.camera.lookAt(this.camFocus);
    this.camera.updateMatrixWorld(true);
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
    this._viewProjMat4.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this._viewProjArray.set(this._viewProjMat4.elements);
  }

  resize(width, height) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    this.width = w;
    this.height = h;
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    // Strictly keep vertical FOV at 44 deg; only update camera.aspect!
    this.camera.fov = this.fovYDeg;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this._viewProjMat4.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this._viewProjArray.set(this._viewProjMat4.elements);
  }

  focusWorld(x, y = GROUND_WALK_Y, z = 0) {
    this._panVelocity.set(0, 0, 0);
    if (x && typeof x === 'object') {
      const fy = Number.isFinite(Number(x.y)) ? Math.max(Number(x.y), GROUND_WALK_Y) : GROUND_WALK_Y;
      this.camTargetFocus.set(Number(x.x) || 0, fy, Number(x.z) || 0);
    } else {
      const fy = Number.isFinite(Number(y)) ? Math.max(Number(y), GROUND_WALK_Y) : GROUND_WALK_Y;
      this.camTargetFocus.set(Number(x) || 0, fy, Number(z) || 0);
    }
    this._clampFocusToBounds(this.camTargetFocus);
  }

  setRadialMode(active, onWheelCallback = null) {
    this._radialMode = Boolean(active);
    if (this._radialMode) {
      this._panDrag.active = false;
      this._panDrag.moved = false;
    }
    if (typeof onWheelCallback === 'function') {
      this._onRadialWheel = onWheelCallback;
    } else if (!active && arguments.length >= 2) {
      this._onRadialWheel = null;
    }
    this._updateCursorStyle();
  }

  setRadialCursor({ active = false, subtle = false, x = 0, y = null, z = 0, radius = 3.6, colorHex = 0x1463f3, capturedAgents = [] } = {}) {
    this._radialState.active = Boolean(active);
    this._radialState.x = Number(x) || 0;
    this._radialState.z = Number(z) || 0;
    const cursorY = Number.isFinite(Number(y)) && Number(y) > GROUND_LAYERS.BUILDING_GROUND_FLOOR_TOP
      ? Number(y) + 0.018
      : AGENT_LAYER_OFFSETS.RADIAL_CURSOR_Y;
    this._radialState.y = cursorY;
    this._radialState.radius = Math.max(0.5, Number(radius) || 3.6);
    this._radialState.colorHex = typeof colorHex === 'number' ? colorHex : 0x1463f3;

    // Delegate visual rendering to silky TacticalFXEngine soft aura + magnetic tethers!
    this._radialCursor.group.visible = false;
    if (this.tacticalFX) {
      return this.tacticalFX.setSelectionField({
        active: this._radialState.active,
        subtle,
        x: this._radialState.x,
        y: this._radialState.y,
        z: this._radialState.z,
        radius: this._radialState.radius,
        colorHex: this._radialState.colorHex,
        capturedAgents,
      });
    }
    return 0;
  }

  setSelectedAgents(agentIds) {
    this._selectedAgentIds.clear();
    if (agentIds) {
      for (const id of agentIds) {
        if (id != null) this._selectedAgentIds.add(id);
      }
    }
    for (const [id, entry] of this.agents) {
      entry.selectionRing.group.visible = this._selectedAgentIds.has(id) && entry.rig.root.visible;
    }
  }

  setDestinationPreview(opts) {
    if (this.tacticalFX) this.tacticalFX.setDestinationPreview(opts);
  }

  setHoveredAgent(agentId) {
    if (this.tacticalFX) this.tacticalFX.setHoveredAgent(agentId);
  }

  setBeaconAgent(agentId) {
    if (this.tacticalFX) this.tacticalFX.setBeaconAgent(agentId);
  }

  setHoveredBuilding(buildingIdOrObj) {
    if (!this.tacticalFX) return;
    if (!buildingIdOrObj) {
      this.tacticalFX.setHoveredBuilding(null);
      return;
    }
    const b = typeof buildingIdOrObj === 'string'
      ? this.city.buildingsById.get(buildingIdOrObj)
      : buildingIdOrObj;
    this.tacticalFX.setHoveredBuilding(b || null);
  }

  spawnShockwave(opts) {
    if (this.tacticalFX) this.tacticalFX.spawnShockwave(opts);
  }

  spawnOperationConfirmBurst(opType, agentIds, targetPos = null) {
    if (!this.tacticalFX) return;
    const list = [];
    for (const id of agentIds || []) {
      const e = this.agents.get(id);
      if (e) list.push(e);
    }
    this.tacticalFX.spawnOperationConfirmBurst(opType, list, targetPos);
  }

  addTrauma(amount, wx = null, wz = null) {
    if (this.tacticalFX) this.tacticalFX.addTrauma(amount, wx, wz, this.camFocus);
  }

  screenToGround(clientX, clientY, options = {}) {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width || this.width);
    const h = Math.max(1, rect.height || this.height);
    const nx = ((clientX - rect.left) / w) * 2 - 1;
    const ny = -((clientY - rect.top) / h) * 2 + 1;
    this._ndc.set(nx, ny);
    this._raycaster.setFromCamera(this._ndc, this.camera);

    // Step 1 radial selection: strictly intersect ground/active-cutaway-floor plane so cursor NEVER jumps onto roofs!
    if (options.groundPlaneOnly) {
      const activeFloorY = (this._cutaway.enabled && typeof this._cutaway.floorIndex === 'number' && this._cutaway.floorIndex >= 0)
        ? (getFloorY(this._cutaway.floorIndex) + BUILDING_FLOOR_SURFACE_OFFSET)
        : GROUND_WALK_Y;
      this._dragPlane.constant = -activeFloorY;
      const hitPt = this._raycaster.ray.intersectPlane(this._dragPlane, this._planeHit);
      if (hitPt) {
        return {
          x: hitPt.x,
          y: activeFloorY,
          z: hitPt.z,
          buildingId: null,
          floorIndex: this._cutaway.enabled ? this._cutaway.floorIndex : null,
        };
      }
      return { x: this.camFocus.x, y: activeFloorY, z: this.camFocus.z, buildingId: null, floorIndex: null };
    }

    const hits = this._raycaster.intersectObjects(this._buildingRoots, true);
    for (const hit of hits) {
      if (!isObjectVisibleInHierarchy(hit.object)) continue;
      let cur = hit.object;
      let buildingId = null;
      let floorIndex = null;
      while (cur) {
        if (floorIndex === null && typeof cur.userData?.floorIndex === 'number') {
          floorIndex = cur.userData.floorIndex;
        }
        if (buildingId === null && cur.userData?.buildingId) {
          buildingId = cur.userData.buildingId;
          break;
        }
        cur = cur.parent;
      }
      if (buildingId) {
        return {
          x: hit.point.x,
          y: hit.point.y,
          z: hit.point.z,
          buildingId,
          floorIndex,
        };
      }
    }

    const groundHit = this._raycaster.ray.intersectPlane(this._groundPlane, this._planeHit);
    if (groundHit) {
      return {
        x: groundHit.x,
        y: GROUND_WALK_Y,
        z: groundHit.z,
        buildingId: null,
        floorIndex: null,
      };
    }

    return {
      x: this.camFocus.x,
      y: GROUND_WALK_Y,
      z: this.camFocus.z,
      buildingId: null,
      floorIndex: null,
    };
  }

  syncSnapshot(snapshot, events = []) {
    if (!snapshot || typeof snapshot !== 'object') return;

    // 1. Day/Night & dynamic IBL environment intensity sync
    const dayPhase = snapshot.timePhase !== undefined
      ? Number(snapshot.timePhase)
      : (typeof snapshot.timeOfDay === 'number' && snapshot.timeOfDay > 1 ? snapshot.timeOfDay / 24 : snapshot.timeOfDay);
    if (typeof dayPhase === 'number' && Number.isFinite(dayPhase)) {
      const state = this.dayNight.setTimeOfDay(dayPhase);
      this.city.setNightIntensity(state.nightFactor);
      this._updateEnvironmentIntensity(state.nightFactor);
    }

    // 2. Building ownership sync
    if (Array.isArray(snapshot.buildings)) {
      for (const b of snapshot.buildings) {
        if (!b || !b.id) continue;
        const nextOwner = b.ownerFactionId ?? b.owner ?? null;
        if (this._buildingOwners.get(b.id) !== nextOwner) {
          this._buildingOwners.set(b.id, nextOwner);
          this.city.setBuildingOwner(b.id, nextOwner);
        }
      }
    }

    // 3. Agents pool sync
    const agentList = Array.isArray(snapshot.agents)
      ? snapshot.agents
      : (Array.isArray(snapshot.actors) ? snapshot.actors : []);

    const seenIds = new Set();
    for (const a of agentList) {
      if (!a || a.id == null) continue;
      seenIds.add(a.id);

      const factionId = resolveFactionId(a);
      const factionColorHex = typeof a.colorHex === 'number' ? a.colorHex : getFactionColorHex(factionId);
      const pos = resolveWorldPos(a);
      const isRetreated = Boolean(a.retreated || a.alive === false || a.hidden);
      const snapshotMoveTarget = resolveMoveTargetPos(a);

      let entry = this.agents.get(a.id);
      if (!entry) {
        const archetype = resolveArchetype(a);
        const rig = createCharacterModel(archetype, factionColorHex, { agentId: a.id });
        rig.root.userData.agentId = a.id;

        // Enable polygonOffset protection on rig's built-in ground rings so nothing ever Z-fights
        for (const ringMat of [rig.baseRingMat, rig.guardRingMat, rig.preparedRingMat]) {
          if (ringMat) {
            ringMat.depthWrite = false;
            ringMat.polygonOffset = true;
            ringMat.polygonOffsetFactor = -2;
            ringMat.polygonOffsetUnits = -2;
          }
        }

        // Attach contact shadow disc (y_local = 0.006) and selection ring (y_local = 0.012)
        const shadowDisc = createAgentShadowDisc();
        rig.root.add(shadowDisc);
        const selectionRing = createSelectionRing();
        selectionRing.outerMat.color.setHex(factionColorHex);
        rig.root.add(selectionRing.group);

        rig.root.position.set(pos.x, pos.y, pos.z);
        const heading = resolveHeadingRad(a, 0);
        rig.root.rotation.y = heading;
        rig.root.visible = !isRetreated;
        this.scene.add(rig.root);

        entry = {
          id: a.id,
          rig,
          shadowDisc,
          selectionRing,
          archetypeId: archetype.id,
          weaponType: archetype.weaponType,
          isRanged: Boolean(archetype.isRanged),
          factionId,
          factionColorHex,
          currentPos: new THREE.Vector3(pos.x, pos.y, pos.z),
          prevPos: new THREE.Vector3(pos.x, pos.y, pos.z),
          targetPos: new THREE.Vector3(pos.x, pos.y, pos.z),
          snapshotMoveTarget,
          currentHeading: heading,
          prevHeading: heading,
          targetHeading: heading,
          retreated: isRetreated,
          retreatHideTimer: isRetreated ? 0 : 0.78,
          inBuilding: Boolean(a.buildingId),
          inCombat: Boolean(a.inCombat),
          staggered: Boolean(a.staggered || a.broken),
          guarding: Boolean(a.guarding || a.phase === 'guard'),
          prepared: Boolean(a.prepared || Number(a.preparedRemainingMs) > 0 || a.phase === 'prepared'),
          balanceRatio: Math.max(0, Math.min(1, (Number(a.balance ?? 100)) / Math.max(1, Number(a.maxBalance ?? 100)))),
          ammo: Number(a.ammo ?? 0),
          maxAmmo: Number(a.maxAmmo ?? archetype.baseStats?.maxAmmo ?? 0),
          prevSpeedXZ: 0,
          smoothAccelFwd: 0,
          animState: 'idle',
          expression: 'idle',
          actionLockState: null,
          actionLockTimer: 0,
          impulseOffset: new THREE.Vector3(),
          impulseVel: new THREE.Vector3(),
          clashSpacingOffset: new THREE.Vector3(),
          clashSpacingTarget: new THREE.Vector3(),
          activeBeatClip: null,
          beatLockTimer: 0,
        };
        this.agents.set(a.id, entry);
      } else {
        if (entry.factionColorHex !== factionColorHex) {
          entry.factionColorHex = factionColorHex;
          entry.factionId = factionId;
          entry.rig.setFactionColor(factionColorHex);
          entry.selectionRing.outerMat.color.setHex(factionColorHex);
        }

        // Redeploy snap + sky drop-in animation!
        if (entry.retreated && !isRetreated) {
          entry.currentPos.set(pos.x, pos.y, pos.z);
          entry.prevPos.set(pos.x, pos.y, pos.z);
          entry.rig.root.position.copy(entry.currentPos);
          entry.rig.root.visible = true;
          entry.retreatHideTimer = 0.78;
          entry.rig.playTactical('deploy', { blendInSec: 0.02 });
        }

        const nextStaggered = Boolean(a.staggered || a.broken);
        const nextGuarding = Boolean(a.guarding || a.phase === 'guard');
        const nextPrepared = Boolean(a.prepared || Number(a.preparedRemainingMs) > 0 || a.phase === 'prepared');
        const nextAmmo = Number(a.ammo ?? entry.ammo);
        const nextMaxAmmo = Number(a.maxAmmo ?? entry.maxAmmo);

        // State-transition flourishes (guard plant, prepared burst, firearm refill snap, stagger collapse)
        if (!isRetreated) {
          if (!entry.staggered && nextStaggered) {
            entry.rig.playTactical('stagger_break', { blendInSec: 0.04 });
            entry.rig.triggerHitstop(80, 1.3);
          } else if (entry.staggered && !nextStaggered && a.hp > 0) {
            entry.rig.playTactical('recover', { blendInSec: 0.05 });
          } else if (!entry.guarding && nextGuarding) {
            entry.rig.playTactical('guard_plant', { blendInSec: 0.05 });
          } else if (!entry.prepared && nextPrepared && !a.inCombat) {
            entry.rig.playTactical('prepared_burst', { blendInSec: 0.05 });
          } else if (nextMaxAmmo > 0 && nextAmmo - entry.ammo >= 3 && !a.inCombat) {
            entry.rig.playTactical('reload_snap', { blendInSec: 0.05 });
          }
        }

        entry.staggered = nextStaggered;
        entry.guarding = nextGuarding;
        entry.prepared = nextPrepared;
        entry.inBuilding = Boolean(a.buildingId);
        entry.inCombat = Boolean(a.inCombat);
        entry.balanceRatio = Math.max(0, Math.min(1, (Number(a.balance ?? 100)) / Math.max(1, Number(a.maxBalance ?? 100))));
        entry.ammo = nextAmmo;
        entry.maxAmmo = nextMaxAmmo;

        entry.targetPos.set(pos.x, pos.y, pos.z);
        entry.snapshotMoveTarget = snapshotMoveTarget;
        entry.retreated = isRetreated;
      }

      // Compute heading (face combat opponent first, else explicit heading or movement delta)
      const combatOpp = a.inCombat && a.targetAgentId ? this.agents.get(a.targetAgentId) : null;
      if (combatOpp && !combatOpp.retreated) {
        const cdx = combatOpp.currentPos.x - entry.currentPos.x;
        const cdz = combatOpp.currentPos.z - entry.currentPos.z;
        if (Math.hypot(cdx, cdz) > 0.05) {
          entry.targetHeading = Math.atan2(cdx, cdz);
        }
      } else {
        const explicitHeading = resolveHeadingRad(a, null);
        if (explicitHeading !== null) {
          entry.targetHeading = explicitHeading;
        } else {
          const dx = entry.targetPos.x - entry.currentPos.x;
          const dz = entry.targetPos.z - entry.currentPos.z;
          if (Math.hypot(dx, dz) > 0.05) {
            entry.targetHeading = Math.atan2(dx, dz);
          }
        }
      }

      // Determine Layer 1 base locomotion/stance (beat clips & tactical flourishes override cleanly via priority!)
      let baseStance = 'idle';
      if (isRetreated) baseStance = 'retreat';
      else if (entry.staggered) baseStance = 'staggered';
      else if (entry.guarding) baseStance = 'guard';
      else if (entry.prepared) baseStance = 'prepared';
      else if (a.animState === 'move' || entry.currentPos.distanceTo(entry.targetPos) > 0.08) baseStance = 'move';
      else if (a.inCombat || a.phase === 'declaring' || a.phase === 'clash' || a.phase === 'attacking') baseStance = 'combat_ready';
      else baseStance = 'idle';

      const nextExpr = EXPRESSION_ALIAS[a.expression] || a.expression || null;
      if (isRetreated) {
        if (entry.rig.root.visible && entry.animState !== 'retreat') {
          entry.actionLockTimer = 0;
          entry.actionLockState = null;
          entry.animState = 'retreat';
          entry.rig.clearBeatSync();
          entry.rig.playTactical('retreat_ko', { holdAtEnd: true, blendInSec: 0.06 });
        }
      } else {
        if (entry.animState !== baseStance || entry.expression !== nextExpr) {
          entry.animState = baseStance;
          entry.expression = nextExpr;
          entry.rig.setBaseStance(baseStance, entry.beatLockTimer > 0 ? null : nextExpr);
        }
      }

      entry.selectionRing.group.visible = this._selectedAgentIds.has(a.id) && entry.rig.root.visible;
    }

    // Remove agents no longer present in snapshot
    for (const [id, entry] of this.agents) {
      if (!seenIds.has(id)) {
        this.scene.remove(entry.rig.root);
        disposeObjectTree(entry.rig.root);
        this.agents.delete(id);
        this._manualMoveTargets.delete(id);
      }
    }

    // 4. Process discrete combat & tactical events
    //    When `this._hasBeatSync` is true, ClashOverlay's exact beat clock drives clash/hit timing!
    //    Non-exchange tactical events (`break`, `burst`, `recover`, `intercept`, `retreat`, `deploy`, `collect`)
    //    fire immediately for instant tactile feedback.
    if (Array.isArray(events)) {
      for (const ev of events) {
        if (!ev) continue;
        const actorId = ev.actorId ?? ev.actor;
        const targetId = ev.targetId ?? ev.target;
        const atk = actorId ? this.agents.get(actorId) : null;
        const def = targetId ? this.agents.get(targetId) : null;

        if (ev.type === 'retreat' && atk) {
          const isPlanned = ev.cause === 'planned';
          atk.actionLockTimer = 0;
          atk.beatLockTimer = 0;
          atk.animState = 'retreat';
          atk.rig.clearBeatSync();
          atk.rig.playTactical(isPlanned ? 'retreat_planned' : 'retreat_ko', { holdAtEnd: true, blendInSec: 0.05 });
          const fwdX = Math.sin(atk.currentHeading);
          const fwdZ = Math.cos(atk.currentHeading);
          atk.impulseOffset.set(-fwdX * (isPlanned ? 0.40 : 0.30), 0, -fwdZ * (isPlanned ? 0.40 : 0.30));
          continue;
        }

        if (ev.type === 'deploy' && atk && !atk.retreated) {
          atk.rig.playTactical('deploy', { blendInSec: 0.02 });
          continue;
        }

        if (ev.type === 'break' && atk && !atk.retreated) {
          atk.rig.clearBeatSync();
          atk.rig.playTactical('stagger_break', { blendInSec: 0.04 });
          atk.rig.triggerHitstop(85, 1.4);
          continue;
        }

        if (ev.type === 'burst' && def && !def.retreated) {
          this._applyDirectionalRecoil(atk, def, 'blunt', 1.45, 76);
          this.addTrauma(0.36, def.currentPos.x, def.currentPos.z);
          this.spawnShockwave({ x: def.currentPos.x, y: def.currentPos.y, z: def.currentPos.z, colorHex: 0xf59e0b, startR: 0.4, endR: 3.4, duration: 0.45, withPillar: false });
          continue;
        }

        if (ev.type === 'recover' && atk && !atk.retreated) {
          atk.rig.playTactical('recover', { blendInSec: 0.05 });
          continue;
        }

        if (ev.type === 'intercept' && atk && !atk.retreated) {
          if (def) {
            const dx = def.currentPos.x - atk.currentPos.x;
            const dz = def.currentPos.z - atk.currentPos.z;
            const d = Math.hypot(dx, dz) || 1;
            atk.targetHeading = Math.atan2(dx, dz);
            atk.impulseOffset.set((dx / d) * 0.28, 0, (dz / d) * 0.28);
          }
          atk.rig.playTactical('intercept', { blendInSec: 0.04 });
          atk.rig.triggerHitstop(42, 1.0);
          continue;
        }

        if ((ev.type === 'collect' || ev.type === 'salvage') && atk && !atk.retreated) {
          const gainedAmmo = Number(ev.ammo || 0) > 0 && atk.isRanged;
          atk.rig.playTactical(gainedAmmo ? 'reload_snap' : 'pickup', { blendInSec: 0.05 });
          this.spawnShockwave({ x: atk.currentPos.x, y: atk.currentPos.y, z: atk.currentPos.z, colorHex: gainedAmmo ? 0xf59e0b : 0x38bdf8, startR: 0.35, endR: 2.2, duration: 0.42, withPillar: true });
          continue;
        }

        if (ev.type === 'engage' && atk && def) {
          const dx = def.currentPos.x - atk.currentPos.x;
          const dz = def.currentPos.z - atk.currentPos.z;
          atk.targetHeading = Math.atan2(dx, dz);
          if (!ev.unopposed) {
            def.targetHeading = Math.atan2(-dx, -dz);
          }
          if (!this._hasBeatSync) {
            const dist = Math.hypot(dx, dz) || 1;
            atk.impulseOffset.set((dx / dist) * 0.14, 0, (dz / dist) * 0.14);
            atk.rig.setBaseStance('combat_ready', 'battle');
            if (!ev.unopposed) {
              def.impulseOffset.set(-(dx / dist) * 0.14, 0, -(dz / dist) * 0.14);
              def.rig.setBaseStance('combat_ready', 'battle');
            }
          }
          continue;
        }

        // Fallback standalone choreography when ClashOverlay beat-sync is not attached
        if (!this._hasBeatSync && ev.type === 'clash' && atk && def) {
          this._playFallbackClash(atk, def, ev);
        } else if (!this._hasBeatSync && ev.type === 'hit' && atk && def) {
          this._playFallbackHit(atk, def, ev);
        }
      }
    }

    // 5. Dropped resource pickups sync (strictly above max outdoor ground)
    const dropList = Array.isArray(snapshot.drops) ? snapshot.drops : [];
    const activeDropIds = new Set();
    for (const d of dropList) {
      if (!d || d.id == null || d.collected) continue;
      activeDropIds.add(d.id);
      const energyAmt = d.pureEnergy ?? d.energy ?? 0;
      const ammoAmt = d.ammo ?? 0;
      const resourceType = d.resourceType || d.type || (ammoAmt > 0 && !(energyAmt > 0) ? 'ammo' : 'pure_energy');
      const amount = d.amount ?? (resourceType === 'ammo' ? ammoAmt : energyAmt) ?? 10;
      const dx = Number(d.x ?? d.position?.x) || 0;
      const rawDy = Number.isFinite(Number(d.y ?? d.position?.y)) ? Number(d.y ?? d.position?.y) : GROUND_WALK_Y;
      const dz = Number(d.z ?? d.position?.z) || 0;
      const dropPos = resolveElevatedWorldPos(dx, rawDy, dz, {
        buildingId: d.buildingId ?? d.position?.buildingId ?? null,
        floorIndex: d.floorIndex ?? d.position?.floorIndex ?? null,
      });

      let dropEntry = this.drops.get(d.id);
      if (!dropEntry || dropEntry.resourceType !== resourceType) {
        if (dropEntry) {
          this.scene.remove(dropEntry.model.group);
          disposeObjectTree(dropEntry.model.group);
        }
        const model = createDroppedResourceModel(resourceType, amount);
        model.group.position.set(dropPos.x, dropPos.y, dropPos.z);
        this.scene.add(model.group);
        dropEntry = { id: d.id, model, resourceType };
        this.drops.set(d.id, dropEntry);
      } else {
        dropEntry.model.group.position.set(dropPos.x, dropPos.y, dropPos.z);
      }
    }

    for (const [id, dropEntry] of this.drops) {
      if (!activeDropIds.has(id)) {
        this.scene.remove(dropEntry.model.group);
        disposeObjectTree(dropEntry.model.group);
        this.drops.delete(id);
      }
    }
  }

  /**
   * Compute local-space hit direction and trigger Layer 3 directional spring recoil + knockback impulse.
   */
  _applyDirectionalRecoil(atk, def, dmgType = 'slash', power = 1.0, hitstopMs = 45) {
    if (!def || def.retreated) return;
    let nx = -Math.sin(def.currentHeading);
    let nz = -Math.cos(def.currentHeading);
    if (atk) {
      const dx = def.currentPos.x - atk.currentPos.x;
      const dz = def.currentPos.z - atk.currentPos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-3) {
        nx = dx / d;
        nz = dz / d;
      }
    }
    const defFwdX = Math.sin(def.currentHeading);
    const defFwdZ = Math.cos(def.currentHeading);
    const defRightX = defFwdZ;
    const defRightZ = -defFwdX;
    // localFwd < 0 means struck from the front; > 0 means backstabbed!
    const localFwd = -(nx * defFwdX + nz * defFwdZ);
    const localRight = nx * defRightX + nz * defRightZ;

    def.rig.triggerDirectionalHitRecoil(localFwd, localRight, dmgType, power, hitstopMs);
    const kb = (dmgType === 'blunt' ? 0.34 : 0.24) * Math.min(1.4, power);
    def.impulseOffset.x += nx * kb;
    def.impulseOffset.z += nz * kb;
  }

  /**
   * Clamp visual lunge impulse so two combatants NEVER violate `AGENT_COLLISION_RADIUS * 2 = 1.30m`!
   */
  _applySafeLunge(actor, target, fwdMeters, strafeMeters = 0) {
    if (!actor || actor.retreated) return;
    let nx = Math.sin(actor.currentHeading);
    let nz = Math.cos(actor.currentHeading);
    let dist = 10;
    if (target) {
      const dx = target.currentPos.x - actor.currentPos.x;
      const dz = target.currentPos.z - actor.currentPos.z;
      dist = Math.hypot(dx, dz) || 1;
      nx = dx / dist;
      nz = dz / dist;
    }
    let clampedFwd = fwdMeters;
    if (target && clampedFwd > 0) {
      const maxSafeFwd = Math.max(0, dist - (SIM_CONFIG.AGENT_COLLISION_RADIUS * 2.0 + 0.04));
      clampedFwd = Math.min(clampedFwd, maxSafeFwd * 0.65);
    }
    const rx = nz;
    const rz = -nx;
    actor.impulseOffset.set(nx * clampedFwd + rx * strafeMeters, 0, nz * clampedFwd + rz * strafeMeters);
  }

  _playFallbackClash(atk, def, ev) {
    const dx = def.currentPos.x - atk.currentPos.x;
    const dz = def.currentPos.z - atk.currentPos.z;
    atk.targetHeading = Math.atan2(dx, dz);
    def.targetHeading = Math.atan2(-dx, -dz);
    const atkId = ev.actorId ?? ev.actor;
    const defId = ev.targetId ?? ev.target;
    const winnerId = ev.winnerId ?? ev.winner ?? null;
    const cc = ev.clashCount || 1;
    const atkOut = !winnerId ? 'tie' : (winnerId === atkId ? 'win' : 'lose');
    const defOut = !winnerId ? 'tie' : (winnerId === defId ? 'win' : 'lose');
    const atkClip = atk.rig.playClash(atkOut, cc);
    const defClip = def.rig.playClash(defOut, cc);
    if (atk.isRanged) atk.rig.triggerTracerTo(def.currentPos);
    if (def.isRanged) def.rig.triggerTracerTo(atk.currentPos);
    this._applySafeLunge(atk, def, atkClip?.lungeMeters ?? 0.28);
    this._applySafeLunge(def, atk, defClip?.lungeMeters ?? 0.28);
  }

  _playFallbackHit(atk, def, ev) {
    const dx = def.currentPos.x - atk.currentPos.x;
    const dz = def.currentPos.z - atk.currentPos.z;
    atk.targetHeading = Math.atan2(dx, dz);
    if (atk.isRanged) atk.rig.triggerTracerTo(def.currentPos);
    const clip = atk.rig.playSkillHit(ev.skillId, ev.skillName ?? ev.skill, ev.dieIndex ?? 0, ev.diceTotal ?? null);
    const crit = Boolean(ev.crit ?? ev.critical);
    const hs = (clip?.hitstopMs ?? 45) + (crit ? 15 : 0);
    this._applySafeLunge(atk, def, clip?.lungeMeters ?? 0.34, clip?.strafeMeters ?? 0);
    atk.rig.triggerHitstop(hs, crit ? 1.25 : 1.0);
    this._applyDirectionalRecoil(atk, def, ev.dmgType || ev.kind || 'slash', crit ? 1.35 : 1.0, hs);
  }

  /**
   * Layer 4: Synchronize all 3D combatants to `ClashOverlay`'s authoritative beat clock & single-frame triggers!
   */
  _applyBeatSyncFrame(beatSyncFrame) {
    if (!beatSyncFrame) return;

    // Reset spacing targets cleanly each frame; active melee clash pairs set desired micro-step below
    for (const entry of this.agents.values()) {
      entry.clashSpacingTarget.set(0, 0, 0);
    }

    // 1. Handle exact single-frame choreography triggers (BEAT_START / CLASH_IMPACT / CLASH_SHATTER / ATTACK_STRIKE / BEAT_END)
    const triggers = beatSyncFrame.triggers;
    if (Array.isArray(triggers)) {
      for (let i = 0; i < triggers.length; i++) {
        const tr = triggers[i];
        if (!tr) continue;

        if (tr.type === 'BEAT_START') {
          if (tr.beatKind === 'clash') {
            const left = tr.leftId ? this.agents.get(tr.leftId) : null;
            const right = tr.rightId ? this.agents.get(tr.rightId) : null;
            if (left && right && !left.retreated && !right.retreated) {
              const dx = right.currentPos.x - left.currentPos.x;
              const dz = right.currentPos.z - left.currentPos.z;
              left.targetHeading = Math.atan2(dx, dz);
              right.targetHeading = Math.atan2(-dx, -dz);
              if (left.isRanged) left.rig.triggerTracerTo(right.currentPos);
              if (right.isRanged) right.rig.triggerTracerTo(left.currentPos);

              const cc = tr.clashCount || 1;
              const lOut = tr.tie ? 'tie' : (tr.winnerId === tr.leftId ? 'win' : 'lose');
              const rOut = tr.tie ? 'tie' : (tr.winnerId === tr.rightId ? 'win' : 'lose');
              left.activeBeatClip = left.rig.playClash(lOut, cc, { beatSynced: true, blendInSec: 0.05 });
              right.activeBeatClip = right.rig.playClash(rOut, cc, { beatSynced: true, blendInSec: 0.05 });
              left.beatLockTimer = 0.9;
              right.beatLockTimer = 0.9;
            }
          } else if (tr.beatKind === 'hit') {
            const atk = tr.attackerId ? this.agents.get(tr.attackerId) : null;
            const def = tr.targetId ? this.agents.get(tr.targetId) : null;
            if (atk && !atk.retreated) {
              if (def && !def.retreated) {
                const dx = def.currentPos.x - atk.currentPos.x;
                const dz = def.currentPos.z - atk.currentPos.z;
                atk.targetHeading = Math.atan2(dx, dz);
                if (atk.isRanged) atk.rig.triggerTracerTo(def.currentPos);
              }
              atk.activeBeatClip = atk.rig.playSkillHit(tr.skillId, tr.skillName, tr.dieIndex, tr.diceTotal, {
                beatSynced: true,
                blendInSec: 0.05,
              });
              atk.beatLockTimer = 0.7;
            }
          }
        } else if (tr.type === 'CLASH_IMPACT') {
          const left = tr.leftId ? this.agents.get(tr.leftId) : null;
          const right = tr.rightId ? this.agents.get(tr.rightId) : null;
          if (left && right && !left.retreated && !right.retreated) {
            const esc = Math.min(4, tr.clashCount || 1);
            const hs = 48 + esc * 5;
            const surge = 0.24 + esc * 0.03;
            if (!left.isRanged) this._applySafeLunge(left, right, surge);
            else this._applySafeLunge(left, right, -0.10);
            if (!right.isRanged) this._applySafeLunge(right, left, surge);
            else this._applySafeLunge(right, left, -0.10);
            left.rig.triggerHitstop(hs, 1.0 + esc * 0.12);
            right.rig.triggerHitstop(hs, 1.0 + esc * 0.12);
            this.addTrauma(0.14 + esc * 0.03, (left.currentPos.x + right.currentPos.x) * 0.5, (left.currentPos.z + right.currentPos.z) * 0.5);
          }
        } else if (tr.type === 'CLASH_SHATTER') {
          const left = tr.leftId ? this.agents.get(tr.leftId) : null;
          const right = tr.rightId ? this.agents.get(tr.rightId) : null;
          if (left && right && !left.retreated && !right.retreated) {
            if (tr.tie) {
              this._applySafeLunge(left, right, -0.22);
              this._applySafeLunge(right, left, -0.22);
            } else {
              const win = tr.winnerId === tr.leftId ? left : right;
              const lose = win === left ? right : left;
              if (!win.isRanged) this._applySafeLunge(win, lose, 0.28);
              this._applyDirectionalRecoil(win, lose, 'blunt', 0.95, 35);
              lose.rig.setExpression('shocked');
              this.addTrauma(0.22, lose.currentPos.x, lose.currentPos.z);
            }
          }
        } else if (tr.type === 'ATTACK_STRIKE') {
          const atk = tr.attackerId ? this.agents.get(tr.attackerId) : null;
          const def = tr.targetId ? this.agents.get(tr.targetId) : null;
          if (atk && !atk.retreated) {
            const clip = atk.activeBeatClip;
            const baseHs = clip?.hitstopMs ?? 45;
            const hs = baseHs + (tr.critical ? 15 : 0) + (tr.triggeredStagger ? 30 : 0);
            if (def && !def.retreated && atk.isRanged) {
              atk.rig.triggerTracerTo(def.currentPos);
            }
            this._applySafeLunge(atk, def, clip?.lungeMeters ?? (atk.isRanged ? -0.12 : 0.36), clip?.strafeMeters ?? 0);
            atk.rig.triggerHitstop(hs, tr.critical ? 1.3 : 1.0);

            if (def && !def.retreated) {
              const power = (tr.triggeredStagger ? 1.5 : tr.critical ? 1.3 : 1.0);
              this._applyDirectionalRecoil(atk, def, tr.dmgType || 'slash', power, hs);
              if (tr.triggeredStagger) {
                def.rig.clearBeatSync();
                def.rig.playTactical('stagger_break', { blendInSec: 0.03 });
                this.addTrauma(0.42, def.currentPos.x, def.currentPos.z);
              } else if (tr.critical) {
                this.addTrauma(0.26, def.currentPos.x, def.currentPos.z);
              }
            }
          }
        } else if (tr.type === 'BEAT_END') {
          const left = tr.leftId ? this.agents.get(tr.leftId) : null;
          const right = tr.rightId ? this.agents.get(tr.rightId) : null;
          if (left) {
            left.rig.clearBeatSync();
            left.activeBeatClip = null;
            left.beatLockTimer = 0;
          }
          if (right) {
            right.rig.clearBeatSync();
            right.activeBeatClip = null;
            right.beatLockTimer = 0;
          }
        }
      }
    }

    // 2. Continuously scrub active beat clips & maintain safe visual clash spacing
    const exchanges = beatSyncFrame.exchanges;
    if (Array.isArray(exchanges)) {
      const minPairDist = SIM_CONFIG.AGENT_COLLISION_RADIUS * 2.0 + 0.04; // 1.34m > 1.30m strict redline!
      for (let i = 0; i < exchanges.length; i++) {
        const bx = exchanges[i];
        if (bx.beatKind === 'clash') {
          const left = bx.leftId ? this.agents.get(bx.leftId) : null;
          const right = bx.rightId ? this.agents.get(bx.rightId) : null;
          if (left && right && !left.retreated && !right.retreated) {
            const dx = right.currentPos.x - left.currentPos.x;
            const dz = right.currentPos.z - left.currentPos.z;
            const dist = Math.hypot(dx, dz) || 1;
            left.targetHeading = Math.atan2(dx, dz);
            right.targetHeading = Math.atan2(-dx, -dz);
            left.rig.scrubBeatNormT(bx.normT);
            right.rig.scrubBeatNormT(bx.normT);

            // Visual micro-step for close-quarters melee clashes (never violates 1.34m floor!)
            if (!left.isRanged && !right.isRanged && dist < 3.6 && dist > minPairDist) {
              const idealDist = (left.weaponType === 'halberd' || right.weaponType === 'halberd') ? 2.02 : 1.72;
              const delta = THREE.MathUtils.clamp((dist - idealDist) * 0.35, -0.22, 0.32);
              const maxAllowed = Math.max(0, (dist - minPairDist) * 0.45);
              const shift = Math.min(delta, maxAllowed);
              const nx = dx / dist;
              const nz = dz / dist;
              left.clashSpacingTarget.set(nx * shift, 0, nz * shift);
              right.clashSpacingTarget.set(-nx * shift, 0, -nz * shift);
            }
          }
        } else if (bx.beatKind === 'hit') {
          const atk = bx.attackerId ? this.agents.get(bx.attackerId) : null;
          const def = bx.targetId ? this.agents.get(bx.targetId) : null;
          if (atk && !atk.retreated) {
            if (def && !def.retreated) {
              const dx = def.currentPos.x - atk.currentPos.x;
              const dz = def.currentPos.z - atk.currentPos.z;
              atk.targetHeading = Math.atan2(dx, dz);
            }
            atk.rig.scrubBeatNormT(bx.normT);
          }
        }
      }
    }
  }

  render(dt = 0.016, beatSyncFrame = null) {
    const safeDt = Math.min(0.1, Math.max(0.0001, Number(dt) || 0.016));
    this._elapsed += safeDt;
    this._frameCounter++;

    if (beatSyncFrame) {
      this._hasBeatSync = true;
      this._applyBeatSyncFrame(beatSyncFrame);
    }

    // 1. Zoom-adaptive WASD / Arrow smooth camera panning
    let panRight = 0;
    let panFwd = 0;
    if (this._keysDown.has('KeyA') || this._keysDown.has('ArrowLeft')) panRight -= 1;
    if (this._keysDown.has('KeyD') || this._keysDown.has('ArrowRight')) panRight += 1;
    if (this._keysDown.has('KeyW') || this._keysDown.has('ArrowUp')) panFwd += 1;
    if (this._keysDown.has('KeyS') || this._keysDown.has('ArrowDown')) panFwd -= 1;

    if (panRight !== 0 || panFwd !== 0) {
      const len = Math.hypot(panRight, panFwd);
      panRight /= len;
      panFwd /= len;
      const panSpeed = Math.max(10, this.camDist * 0.72);
      this._camForwardXZ.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
      this._camRightXZ.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
      this.camTargetFocus.addScaledVector(this._camRightXZ, panRight * panSpeed * safeDt);
      this.camTargetFocus.addScaledVector(this._camForwardXZ, panFwd * panSpeed * safeDt);
      this._clampFocusToBounds(this.camTargetFocus);
      this._panVelocity.set(0, 0, 0);
    } else if (!this._panDrag.active && this._panVelocity.lengthSq() > 0.01) {
      // Silky post-drag inertia glide
      this.camTargetFocus.addScaledVector(this._panVelocity, safeDt);
      this._clampFocusToBounds(this.camTargetFocus);
      const decay = Math.exp(-safeDt * 9.5);
      this._panVelocity.multiplyScalar(decay);
      if (this._panVelocity.lengthSq() <= 0.02) {
        this._panVelocity.set(0, 0, 0);
      }
    }

    // 2. Smooth camera damping (snappier ground-lock while actively dragging LMB!)
    const focusRate = this._panDrag.active && this._panDrag.moved ? 28 : 13;
    const focusLerp = 1 - Math.exp(-safeDt * focusRate);
    const orbitLerp = 1 - Math.exp(-safeDt * 14);
    const zoomLerp = 1 - Math.exp(-safeDt * 11);

    this.camFocus.lerp(this.camTargetFocus, focusLerp);
    this.camYaw += shortestAngleDiff(this.camYaw, this.camTargetYaw) * orbitLerp;
    this.camPitch += (this.camTargetPitch - this.camPitch) * orbitLerp;
    this.camDist += (this.camTargetDist - this.camDist) * zoomLerp;
    this._applyCameraTransform();
    if (this.dayNight?.setShadowFocus) {
      this.dayNight.setShadowFocus(this.camFocus.x, this.camFocus.z);
    }

    // Keep cutaway faces dynamically aligned with camera (and auto-select center building in 'cutaway' mode)
    if (this._cutaway.enabled) {
      if (this._cutaway.auto) {
        this._refreshAutoCenterCutaway();
      } else if (this._cutaway.buildingId) {
        this.city.setCutaway(true, this._cutaway.floorIndex, this.camera.position, [this._cutaway.buildingId]);
      }
    }

    // 3. Day/night, IBL environment intensity & city animations
    const dnState = this.dayNight.update(safeDt);
    if (dnState) {
      this.city.setNightIntensity(dnState.nightFactor);
      this._updateEnvironmentIntensity(dnState.nightFactor);
    }
    this.city.update(safeDt);

    // 4. Interpolate agents, feed Layer 1 motion telemetry, decay impulses & step 4-Layer CharacterRigs
    const posLerp = 1 - Math.exp(-safeDt * 14);
    const rotLerp = 1 - Math.exp(-safeDt * 16);
    const impulseDecay = Math.exp(-safeDt * 9.8);
    const spacingLerp = 1 - Math.exp(-safeDt * 12);
    const invDt = 1 / safeDt;
    const baseLod = this.camDist > 58 ? 2 : this.camDist > 38 ? 1 : 0;

    for (const [id, entry] of this.agents) {
      entry.prevPos.copy(entry.currentPos);
      entry.prevHeading = entry.currentHeading;

      entry.currentPos.lerp(entry.targetPos, posLerp);
      entry.currentHeading += shortestAngleDiff(entry.currentHeading, entry.targetHeading) * rotLerp;
      if (entry.actionLockTimer > 0) {
        entry.actionLockTimer = Math.max(0, entry.actionLockTimer - safeDt);
      }
      if (entry.beatLockTimer > 0) {
        entry.beatLockTimer = Math.max(0, entry.beatLockTimer - safeDt);
        if (entry.beatLockTimer === 0) entry.rig.clearBeatSync();
      }

      // Compute Layer 1 velocity, forward acceleration & turn yaw-rate (ZERO heap allocations!)
      const vx = (entry.currentPos.x - entry.prevPos.x) * invDt;
      const vy = (entry.currentPos.y - entry.prevPos.y) * invDt;
      const vz = (entry.currentPos.z - entry.prevPos.z) * invDt;
      const speedXZ = Math.hypot(vx, vz);
      const rawAccel = (speedXZ - entry.prevSpeedXZ) * invDt;
      entry.smoothAccelFwd += (rawAccel - entry.smoothAccelFwd) * Math.min(1, safeDt * 12);
      entry.prevSpeedXZ = speedXZ;
      const yawVel = shortestAngleDiff(entry.prevHeading, entry.currentHeading) * invDt;

      const ammoRatio = entry.maxAmmo > 0 ? entry.ammo / entry.maxAmmo : 1.0;
      entry.rig.setMotionTelemetry(
        speedXZ,
        vy,
        entry.smoothAccelFwd,
        yawVel,
        entry.inBuilding,
        entry.balanceRatio,
        ammoRatio,
      );

      entry.impulseOffset.multiplyScalar(impulseDecay);
      entry.clashSpacingOffset.lerp(entry.clashSpacingTarget, spacingLerp);

      const hopY = this.tacticalFX ? this.tacticalFX.getAgentHopOffset(id) : 0;
      entry.rig.root.position.set(
        entry.currentPos.x + entry.impulseOffset.x + entry.clashSpacingOffset.x,
        entry.currentPos.y + entry.impulseOffset.y + hopY,
        entry.currentPos.z + entry.impulseOffset.z + entry.clashSpacingOffset.z,
      );
      entry.rig.root.rotation.y = entry.currentHeading;

      if (entry.retreated) {
        if (entry.rig.root.visible) {
          entry.retreatHideTimer -= safeDt;
          if (entry.retreatHideTimer <= 0) {
            entry.rig.root.visible = false;
            entry.selectionRing.group.visible = false;
          }
        }
      } else {
        entry.rig.root.visible = true;
      }

      if (entry.rig.root.visible) {
        // Keep ALL combatants / active clips at full LOD 0; distant idle units can halve update cost!
        const activeCombat = entry.inCombat || entry.beatLockTimer > 0 || Boolean(entry.rig.animController.activeClip);
        const effLod = activeCombat ? 0 : baseLod;
        if (effLod < 2 || ((this._frameCounter + (entry.rig._seedOffset || 0)) & 1) === 0) {
          entry.rig.update(effLod === 2 ? safeDt * 2 : safeDt, null, effLod);
        }
        if (entry.selectionRing.group.visible) {
          entry.selectionRing.ticks.rotation.y = this._elapsed * 1.1;
          const pulse = 0.74 + Math.sin(this._elapsed * 4.2) * 0.20;
          entry.selectionRing.outerMat.opacity = pulse;
        }
      }
    }

    // 5. Update selected agents' move target dotted guide lines & destination halos
    this._updateMoveGuides();

    // 6. Animate dropped pickups
    for (const dropEntry of this.drops.values()) {
      dropEntry.model.update(safeDt);
    }

    // 7. Step silky TacticalFXEngine (selection aura, magnetic tethers, shockwaves, beacons, cutaway lift & micro camera shake)
    if (this.tacticalFX) {
      const shake = this.tacticalFX.update(safeDt, this.agents, this.camFocus);
      if (shake && (shake.x !== 0 || shake.y !== 0 || shake.z !== 0)) {
        this.camera.position.add(shake);
        this.camera.updateMatrixWorld(true);
      }
      // Smoothly ghost any building/obstacle occluding our own friendly agents from the camera eye!
      this.tacticalFX.updateOcclusionGhosting(safeDt, this.camera.position, this.agents, this.myFactionId);
    }

    // 8. Render 3D scene
    this.renderer.render(this.scene, this.camera);
  }

  getProjectionContext() {
    this.camera.updateMatrixWorld(true);
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
    this._viewProjMat4.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this._viewProjArray.set(this._viewProjMat4.elements);

    return {
      width: this.width,
      height: this.height,
      viewMatrix: this.camera.matrixWorldInverse.elements,
      projMatrix: this.camera.projectionMatrix.elements,
      viewProjMatrix: this._viewProjArray,
      fovYRad: this.fovYRad,
      camFocus: [this.camFocus.x, this.camFocus.y, this.camFocus.z],
      camDist: this.camDist,
      getAgentWorldPos: (id) => {
        const entry = this.agents.get(id);
        if (!entry) return null;
        return makeWorldCoordResult(
          entry.currentPos.x + entry.impulseOffset.x + entry.clashSpacingOffset.x,
          entry.currentPos.y + entry.impulseOffset.y,
          entry.currentPos.z + entry.impulseOffset.z + entry.clashSpacingOffset.z,
        );
      },
      getAgentHeadWorldPos: (id) => {
        const entry = this.agents.get(id);
        if (!entry) return null;
        const headTopOffset = CHARACTER_DIMENSIONS.HEAD_CENTER_Y + CHARACTER_DIMENSIONS.HEAD_RADIUS + 0.16;
        return makeWorldCoordResult(
          entry.currentPos.x + entry.impulseOffset.x + entry.clashSpacingOffset.x,
          entry.currentPos.y + entry.impulseOffset.y + headTopOffset,
          entry.currentPos.z + entry.impulseOffset.z + entry.clashSpacingOffset.z,
        );
      },
    };
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('blur', this._onBlur);
      window.removeEventListener('pointermove', this._onWindowPointerMove);
      window.removeEventListener('pointerup', this._onWindowPointerUp);
      window.removeEventListener('pointercancel', this._onBlur);
    }
    this.canvas.removeEventListener('pointerdown', this._onCanvasPointerDown);
    this.canvas.removeEventListener('contextmenu', this._onCanvasContextMenu);
    this.canvas.removeEventListener('wheel', this._onCanvasWheel);

    for (const entry of this.agents.values()) {
      disposeObjectTree(entry.rig.root);
    }
    this.agents.clear();
    for (const drop of this.drops.values()) {
      disposeObjectTree(drop.model.group);
    }
    this.drops.clear();
    for (const guide of this._moveGuides.values()) {
      disposeObjectTree(guide.group);
    }
    this._moveGuides.clear();

    if (this._envRenderTarget) {
      this._envRenderTarget.dispose();
      this._envRenderTarget = null;
    }

    if (this.tacticalFX) {
      this.tacticalFX.dispose();
    }
    disposeObjectTree(this.city.root);
    disposeObjectTree(this.dayNight.group);
    disposeObjectTree(this._radialCursor.group);
    this.renderer.dispose();
  }
}

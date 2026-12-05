/**
 * Epoch City Prototype A — 3D Urban World Renderer (`client/proto-a/worldRenderer.js`).
 *
 * Pure ES Module (zero external CDN URLs, zero HUD/server mutations).
 * Integrates:
 *   - `assembleCityFromBlueprint(CITY_MAP_BLUEPRINT)` (12 modular buildings, 39 floors, 78 rooms, 57 streetlights)
 *   - `createDayNightSystem(scene)` (continuous 24h orbital sun/moon, sky dome, fog, streetlights)
 *   - `createCharacterModel` pool with smooth position/heading interpolation, animState & expression sync
 *   - `createDroppedResourceModel` pool for Pure Energy & Ammo pickups
 *   - Tactical RTS 3D camera controller (WASD/Arrows pan, RMB/MMB orbit, wheel zoom / radial wheel delegation, LMB cutaway)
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
  getFactionColorHex,
} from '../models/index.js';

const DEFAULT_FOV_Y_DEG = 44;
const MIN_CAM_DIST = 10;
const MAX_CAM_DIST = 85;
const MIN_CAM_PITCH_RAD = THREE.MathUtils.degToRad(22);
const MAX_CAM_PITCH_RAD = THREE.MathUtils.degToRad(70);
const DEFAULT_CAM_PITCH_RAD = THREE.MathUtils.degToRad(40);
const DEFAULT_CAM_DIST = 32;
const CLICK_DRAG_THRESHOLD_PX = 6;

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

function resolveWorldPos(agent) {
  let x = 0;
  let y = SIM_CONFIG.SIDEWALK_Y;
  let z = 0;
  const p = agent.position || agent.pos;
  if (Array.isArray(p)) {
    x = Number(p[0]) || 0;
    if (p.length >= 3) {
      y = Number.isFinite(Number(p[1])) ? Number(p[1]) : SIM_CONFIG.SIDEWALK_Y;
      z = Number(p[2]) || 0;
    } else {
      z = Number(p[1]) || 0;
    }
  } else if (p && typeof p === 'object') {
    x = Number(p.x) || 0;
    z = Number(p.z ?? p.y) || 0;
    if (Number.isFinite(Number(p.y)) && p.z !== undefined) {
      y = Number(p.y);
    }
  } else {
    x = Number(agent.x) || 0;
    z = Number(agent.z) || 0;
    if (Number.isFinite(Number(agent.y))) {
      y = Number(agent.y);
    }
  }
  if (typeof agent.floorIndex === 'number' && !Number.isFinite(Number(agent.y)) && !(p && typeof p === 'object' && p.z !== undefined && Number.isFinite(Number(p.y)))) {
    y = getFloorY(agent.floorIndex);
  }
  return { x, y, z };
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

function createSelectionRing() {
  const group = new THREE.Group();
  group.name = 'agent_selection_ring';
  group.position.y = 0.032;
  group.visible = false;

  const outerMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.97, 1.05, 36), outerMat);
  outerRing.rotation.x = -Math.PI * 0.5;
  group.add(outerRing);

  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.51, 0.555, 28), innerMat);
  innerRing.rotation.x = -Math.PI * 0.5;
  group.add(innerRing);

  const ticks = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI * 0.25;
    const arc = new THREE.Mesh(
      new THREE.RingGeometry(1.07, 1.13, 8, 1, a - 0.18, 0.36),
      outerMat,
    );
    arc.rotation.x = -Math.PI * 0.5;
    ticks.add(arc);
  }
  group.add(ticks);

  return { group, outerMat, innerMat, ticks };
}

function createRadialCursorRig() {
  const group = new THREE.Group();
  group.name = 'tactical_radial_cursor';
  group.position.y = SIM_CONFIG.SIDEWALK_Y + 0.045;
  group.visible = false;

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const fillMat = new THREE.MeshBasicMaterial({
    color: 0x06b6d4,
    transparent: true,
    opacity: 0.13,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const tickMat = new THREE.MeshBasicMaterial({
    color: 0xa5f3fc,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  // Unit-radius meshes scaled dynamically by requested radius
  const fillDisc = new THREE.Mesh(new THREE.CircleGeometry(1.0, 48), fillMat);
  fillDisc.rotation.x = -Math.PI * 0.5;
  group.add(fillDisc);

  const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.955, 1.0, 56), ringMat);
  outerRing.rotation.x = -Math.PI * 0.5;
  group.add(outerRing);

  const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.87, 0.895, 48), tickMat);
  innerRing.rotation.x = -Math.PI * 0.5;
  group.add(innerRing);

  const centerPip = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.28, 20), tickMat);
  centerPip.rotation.x = -Math.PI * 0.5;
  group.add(centerPip);

  const bracketGroup = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const arc = new THREE.Mesh(
      new THREE.RingGeometry(1.02, 1.06, 10, 1, a - 0.18, 0.36),
      tickMat,
    );
    arc.rotation.x = -Math.PI * 0.5;
    bracketGroup.add(arc);
  }
  group.add(bracketGroup);

  return { group, ringMat, fillMat, tickMat, bracketGroup, centerPip };
}

export class WorldRenderer {
  constructor(canvasEl, options = {}) {
    if (!canvasEl) {
      throw new Error('WorldRenderer requires a valid canvas element');
    }
    this.canvas = canvasEl;
    this.options = options;

    this.fovYDeg = DEFAULT_FOV_Y_DEG;
    this.fovYRad = THREE.MathUtils.degToRad(DEFAULT_FOV_Y_DEG);

    this.renderer = new THREE.WebGLRenderer({
      canvas: canvasEl,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = options.toneMappingExposure ?? 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const initW = options.width || canvasEl.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280) || 1280;
    const initH = options.height || canvasEl.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720) || 720;
    this.width = Math.max(1, initW);
    this.height = Math.max(1, initH);

    this.camera = new THREE.PerspectiveCamera(this.fovYDeg, this.width / this.height, 0.5, 600);
    this.scene = new THREE.Scene();

    // Build modular city (12 buildings, 39 floors, 78 rooms, 12 stairwells, 4 elevators, 57 streetlights)
    this.city = assembleCityFromBlueprint(CITY_MAP_BLUEPRINT);
    this.scene.add(this.city.root);

    // Continuous 24h day/night lighting & sky dome
    this.dayNight = createDayNightSystem(this.scene, {
      initialTimeOfDay: options.initialTimeOfDay ?? 0.42,
      autoAdvance: options.autoAdvance ?? false,
      cycleDuration: options.cycleDuration ?? SIM_CONFIG.DAY_CYCLE_SECONDS,
    });
    this.city.setNightIntensity(this.dayNight.lastState?.nightFactor ?? 0);

    // Entity pools
    this.agents = new Map();
    this.drops = new Map();
    this._selectedAgentIds = new Set();

    // Radial cursor 3D ground rig
    this._radialCursor = createRadialCursorRig();
    this.scene.add(this._radialCursor.group);
    this._radialState = { active: false, x: 0, z: 0, radius: 3.5, colorHex: 0x22d3ee };

    // Camera controller state (Default: central plaza (0,0,0), dist=32m, pitch=40deg)
    this.camFocus = new THREE.Vector3(0, 0, 0);
    this.camTargetFocus = new THREE.Vector3(0, 0, 0);
    this.camYaw = options.initialYaw ?? 0;
    this.camTargetYaw = this.camYaw;
    this.camPitch = DEFAULT_CAM_PITCH_RAD;
    this.camTargetPitch = DEFAULT_CAM_PITCH_RAD;
    this.camDist = options.initialDistance ?? DEFAULT_CAM_DIST;
    this.camTargetDist = this.camDist;

    this._keysDown = new Set();
    this._dragState = {
      active: false,
      button: -1,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      moved: false,
    };
    this._leftPress = null;
    this._radialMode = false;
    this._onRadialWheel = typeof options.onRadialWheel === 'function' ? options.onRadialWheel : null;

    // Building cutaway state
    this._cutaway = { enabled: false, buildingId: null, floorIndex: null };
    this._buildingRoots = this.city.buildings.map((b) => b.group);
    this._buildingOwners = new Map();
    for (const b of this.city.buildings) {
      this._buildingOwners.set(b.id, b.owner ?? null);
    }

    // Raycaster & matrix scratch buffers
    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -SIM_CONFIG.SIDEWALK_Y);
    this._planeHit = new THREE.Vector3();
    this._viewProjMat4 = new THREE.Matrix4();
    this._viewProjArray = new Float32Array(16);
    this._camForwardXZ = new THREE.Vector3();
    this._camRightXZ = new THREE.Vector3();
    this._elapsed = 0;

    this._applyCameraTransform();
    this.resize(this.width, this.height);
    this._bindInputs();
  }

  _bindInputs() {
    this._onKeyDown = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      this._keysDown.add(e.code);
    };
    this._onKeyUp = (e) => {
      this._keysDown.delete(e.code);
    };
    this._onBlur = () => {
      this._keysDown.clear();
      this._dragState.active = false;
      this._leftPress = null;
    };
    this._onContextMenu = (e) => {
      e.preventDefault();
    };
    this._onPointerDown = (e) => {
      if (e.button === 2 || e.button === 1) {
        this._dragState.active = true;
        this._dragState.button = e.button;
        this._dragState.startX = e.clientX;
        this._dragState.startY = e.clientY;
        this._dragState.lastX = e.clientX;
        this._dragState.lastY = e.clientY;
        this._dragState.moved = false;
      } else if (e.button === 0) {
        this._leftPress = { x: e.clientX, y: e.clientY, moved: false };
      }
    };
    this._onPointerMove = (e) => {
      if (this._dragState.active) {
        const dx = e.clientX - this._dragState.lastX;
        const dy = e.clientY - this._dragState.lastY;
        this._dragState.lastX = e.clientX;
        this._dragState.lastY = e.clientY;
        if (Math.hypot(e.clientX - this._dragState.startX, e.clientY - this._dragState.startY) >= CLICK_DRAG_THRESHOLD_PX) {
          this._dragState.moved = true;
        }
        this.camTargetYaw -= dx * 0.0058;
        this.camTargetPitch = THREE.MathUtils.clamp(
          this.camTargetPitch + dy * 0.0052,
          MIN_CAM_PITCH_RAD,
          MAX_CAM_PITCH_RAD,
        );
      }
      if (this._leftPress) {
        if (Math.hypot(e.clientX - this._leftPress.x, e.clientY - this._leftPress.y) >= CLICK_DRAG_THRESHOLD_PX) {
          this._leftPress.moved = true;
        }
      }
    };
    this._onPointerUp = (e) => {
      if (this._dragState.active && e.button === this._dragState.button) {
        this._dragState.active = false;
      }
      if (e.button === 0 && this._leftPress) {
        const wasClick = !this._leftPress.moved;
        this._leftPress = null;
        if (wasClick && !this._radialMode && !this.options.disableBuildingCutawayClick) {
          this._handleLeftClickCutaway(e.clientX, e.clientY);
        }
      }
    };
    this._onWheel = (e) => {
      e.preventDefault();
      if (this._radialMode) {
        if (this._onRadialWheel) {
          this._onRadialWheel(e.deltaY, e);
        }
        return;
      }
      const zoomFactor = 1 + THREE.MathUtils.clamp(e.deltaY * 0.001, -0.35, 0.35);
      this.camTargetDist = THREE.MathUtils.clamp(this.camTargetDist * zoomFactor, MIN_CAM_DIST, MAX_CAM_DIST);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('keyup', this._onKeyUp);
      window.addEventListener('blur', this._onBlur);
      window.addEventListener('pointermove', this._onPointerMove);
      window.addEventListener('pointerup', this._onPointerUp);
      window.addEventListener('pointercancel', this._onBlur);
    }
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('contextmenu', this._onContextMenu);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
  }

  _handleLeftClickCutaway(clientX, clientY) {
    const hit = this.screenToGround(clientX, clientY);
    if (hit && hit.buildingId) {
      const sameTarget =
        this._cutaway.enabled &&
        this._cutaway.buildingId === hit.buildingId &&
        this._cutaway.floorIndex === hit.floorIndex;

      if (sameTarget) {
        this._cutaway.enabled = false;
        this._cutaway.buildingId = null;
        this._cutaway.floorIndex = null;
        this.city.setCutaway(false);
      } else {
        this._cutaway.enabled = true;
        this._cutaway.buildingId = hit.buildingId;
        this._cutaway.floorIndex = hit.floorIndex;
        this.city.setCutaway(true, hit.floorIndex, this.camera.position, [hit.buildingId]);
      }
    } else if (this._cutaway.enabled) {
      this._cutaway.enabled = false;
      this._cutaway.buildingId = null;
      this._cutaway.floorIndex = null;
      this.city.setCutaway(false);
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
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    // Strictly keep vertical FOV at 44 deg; only update camera.aspect!
    this.camera.fov = this.fovYDeg;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this._viewProjMat4.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this._viewProjArray.set(this._viewProjMat4.elements);
  }

  focusWorld(x, y = 0, z = 0) {
    if (x && typeof x === 'object') {
      this.camTargetFocus.set(Number(x.x) || 0, Number(x.y) || 0, Number(x.z) || 0);
    } else {
      this.camTargetFocus.set(Number(x) || 0, Number(y) || 0, Number(z) || 0);
    }
  }

  setRadialMode(active, onWheelCallback = null) {
    this._radialMode = Boolean(active);
    if (typeof onWheelCallback === 'function') {
      this._onRadialWheel = onWheelCallback;
    } else if (!active && arguments.length >= 2) {
      this._onRadialWheel = null;
    }
  }

  setRadialCursor({ active = false, x = 0, z = 0, radius = 3.5, colorHex = 0x22d3ee } = {}) {
    this._radialState.active = Boolean(active);
    this._radialState.x = Number(x) || 0;
    this._radialState.z = Number(z) || 0;
    this._radialState.radius = Math.max(0.5, Number(radius) || 3.5);
    this._radialState.colorHex = typeof colorHex === 'number' ? colorHex : 0x22d3ee;

    this._radialCursor.group.visible = this._radialState.active;
    if (this._radialState.active) {
      this._radialCursor.group.position.set(this._radialState.x, SIM_CONFIG.SIDEWALK_Y + 0.045, this._radialState.z);
      this._radialCursor.group.scale.set(this._radialState.radius, 1, this._radialState.radius);
      this._radialCursor.ringMat.color.setHex(this._radialState.colorHex);
      this._radialCursor.fillMat.color.setHex(this._radialState.colorHex);
    }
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

  screenToGround(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width || this.width);
    const h = Math.max(1, rect.height || this.height);
    const nx = ((clientX - rect.left) / w) * 2 - 1;
    const ny = -((clientY - rect.top) / h) * 2 + 1;
    this._ndc.set(nx, ny);
    this._raycaster.setFromCamera(this._ndc, this.camera);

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
        y: groundHit.y,
        z: groundHit.z,
        buildingId: null,
        floorIndex: null,
      };
    }

    return {
      x: this.camFocus.x,
      y: SIM_CONFIG.SIDEWALK_Y,
      z: this.camFocus.z,
      buildingId: null,
      floorIndex: null,
    };
  }

  syncSnapshot(snapshot, events = []) {
    if (!snapshot || typeof snapshot !== 'object') return;

    // 1. Day/Night sync
    const dayPhase = snapshot.timePhase !== undefined
      ? Number(snapshot.timePhase)
      : (typeof snapshot.timeOfDay === 'number' && snapshot.timeOfDay > 1 ? snapshot.timeOfDay / 24 : snapshot.timeOfDay);
    if (typeof dayPhase === 'number' && Number.isFinite(dayPhase)) {
      const state = this.dayNight.setTimeOfDay(dayPhase);
      this.city.setNightIntensity(state.nightFactor);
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

      let entry = this.agents.get(a.id);
      if (!entry) {
        const archetype = resolveArchetype(a);
        const rig = createCharacterModel(archetype, factionColorHex, { agentId: a.id });
        const selectionRing = createSelectionRing();
        rig.root.add(selectionRing.group);
        rig.root.position.set(pos.x, pos.y, pos.z);
        const heading = resolveHeadingRad(a, 0);
        rig.root.rotation.y = heading;
        rig.root.visible = !isRetreated;
        this.scene.add(rig.root);

        entry = {
          id: a.id,
          rig,
          selectionRing,
          archetypeId: archetype.id,
          factionId,
          factionColorHex,
          currentPos: new THREE.Vector3(pos.x, pos.y, pos.z),
          targetPos: new THREE.Vector3(pos.x, pos.y, pos.z),
          currentHeading: heading,
          targetHeading: heading,
          retreated: isRetreated,
          retreatHideTimer: isRetreated ? 0 : 0.75,
          animState: 'idle',
          expression: 'idle',
        };
        this.agents.set(a.id, entry);
      } else {
        if (entry.factionColorHex !== factionColorHex) {
          entry.factionColorHex = factionColorHex;
          entry.factionId = factionId;
          entry.rig.setFactionColor(factionColorHex);
        }

        // Redeploy snap: avoid sliding across map on respawn
        if (entry.retreated && !isRetreated) {
          entry.currentPos.set(pos.x, pos.y, pos.z);
          entry.rig.root.position.copy(entry.currentPos);
          entry.rig.root.visible = true;
          entry.retreatHideTimer = 0.75;
        }
        entry.targetPos.set(pos.x, pos.y, pos.z);
        entry.retreated = isRetreated;
      }

      // Compute heading (explicit heading or movement delta)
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

      // Determine combat/locomotion animState & expression
      let nextState = ANIM_STATE_ALIAS[a.animState] || a.animState;
      if (!nextState || !COMBAT_ANIM_STATES.includes(nextState)) {
        if (isRetreated) nextState = 'retreat';
        else if (a.staggered || a.broken) nextState = 'hit_recoil';
        else if (a.guarding || a.phase === 'guard') nextState = 'guard';
        else if (a.prepared || Number(a.preparedRemainingMs) > 0 || a.phase === 'prepared') nextState = 'prepared';
        else if (a.phase === 'clash') nextState = 'clash_parry';
        else if (a.phase === 'attacking') nextState = 'clash_strike';
        else if (a.phase === 'declaring') nextState = 'clash_windup';
        else if (entry.currentPos.distanceTo(entry.targetPos) > 0.08) nextState = 'move';
        else nextState = 'idle';
      }

      const nextExpr = EXPRESSION_ALIAS[a.expression] || a.expression || null;
      if (entry.animState !== nextState || entry.expression !== nextExpr) {
        entry.animState = nextState;
        entry.expression = nextExpr;
        entry.rig.setState(nextState, nextExpr ? { expression: nextExpr } : undefined);
      } else if (nextExpr) {
        entry.rig.setExpression(nextExpr);
      }

      if (isRetreated && entry.rig.root.visible && entry.animState !== 'retreat') {
        entry.animState = 'retreat';
        entry.rig.setState('retreat');
      }

      entry.selectionRing.group.visible = this._selectedAgentIds.has(a.id) && entry.rig.root.visible;
    }

    // Remove agents no longer present in snapshot
    for (const [id, entry] of this.agents) {
      if (!seenIds.has(id)) {
        this.scene.remove(entry.rig.root);
        disposeObjectTree(entry.rig.root);
        this.agents.delete(id);
      }
    }

    // 4. Process events for transient 3D tracer / strike reactions
    if (Array.isArray(events)) {
      for (const ev of events) {
        if (!ev) continue;
        const actorId = ev.actorId ?? ev.actor;
        const targetId = ev.targetId ?? ev.target;
        if (ev.type === 'hit' && actorId && targetId) {
          const atk = this.agents.get(actorId);
          const def = this.agents.get(targetId);
          if (atk && def) {
            const dx = def.currentPos.x - atk.currentPos.x;
            const dz = def.currentPos.z - atk.currentPos.z;
            if (Math.hypot(dx, dz) > 1e-3) {
              atk.targetHeading = Math.atan2(dx, dz);
            }
            if (atk.rig.weaponBundle?.firearmVFX) {
              atk.rig.triggerTracerTo(def.currentPos);
            }
          }
        }
      }
    }

    // 5. Dropped resource pickups sync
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
      const dy = Number.isFinite(Number(d.y ?? d.position?.y)) ? Number(d.y ?? d.position?.y) : SIM_CONFIG.SIDEWALK_Y;
      const dz = Number(d.z ?? d.position?.z) || 0;

      let dropEntry = this.drops.get(d.id);
      if (!dropEntry || dropEntry.resourceType !== resourceType) {
        if (dropEntry) {
          this.scene.remove(dropEntry.model.group);
          disposeObjectTree(dropEntry.model.group);
        }
        const model = createDroppedResourceModel(resourceType, amount);
        model.group.position.set(dx, dy, dz);
        this.scene.add(model.group);
        dropEntry = { id: d.id, model, resourceType };
        this.drops.set(d.id, dropEntry);
      } else {
        dropEntry.model.group.position.set(dx, dy, dz);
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

  render(dt = 0.016) {
    const safeDt = Math.min(0.1, Math.max(0.0001, Number(dt) || 0.016));
    this._elapsed += safeDt;

    // 1. WASD / Arrow smooth camera panning along camera ground XZ basis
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
      const panSpeed = 16 + this.camDist * 0.45;
      // Camera looks from (+sinYaw, +cosYaw) toward origin => ground forward is (-sinYaw, -cosYaw)
      this._camForwardXZ.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
      this._camRightXZ.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
      this.camTargetFocus.addScaledVector(this._camRightXZ, panRight * panSpeed * safeDt);
      this.camTargetFocus.addScaledVector(this._camForwardXZ, panFwd * panSpeed * safeDt);
      const b = CITY_MAP_BLUEPRINT.bounds;
      this.camTargetFocus.x = THREE.MathUtils.clamp(this.camTargetFocus.x, b.minX - 8, b.maxX + 8);
      this.camTargetFocus.z = THREE.MathUtils.clamp(this.camTargetFocus.z, b.minZ - 8, b.maxZ + 8);
    }

    // 2. Smooth camera damping
    const camLerp = 1 - Math.exp(-safeDt * 12);
    this.camFocus.lerp(this.camTargetFocus, camLerp);
    this.camYaw += shortestAngleDiff(this.camYaw, this.camTargetYaw) * camLerp;
    this.camPitch += (this.camTargetPitch - this.camPitch) * camLerp;
    this.camDist += (this.camTargetDist - this.camDist) * camLerp;
    this._applyCameraTransform();

    // Keep active cutaway faces dynamically aligned with orbiting camera
    if (this._cutaway.enabled && this._cutaway.buildingId) {
      this.city.setCutaway(true, this._cutaway.floorIndex, this.camera.position, [this._cutaway.buildingId]);
    }

    // 3. Day/night & city animations
    const dnState = this.dayNight.update(safeDt);
    if (dnState) {
      this.city.setNightIntensity(dnState.nightFactor);
    }
    this.city.update(safeDt);

    // 4. Interpolate agents & step modular CharacterRigs
    const posLerp = 1 - Math.exp(-safeDt * 14);
    const rotLerp = 1 - Math.exp(-safeDt * 14);
    for (const [id, entry] of this.agents) {
      entry.currentPos.lerp(entry.targetPos, posLerp);
      entry.currentHeading += shortestAngleDiff(entry.currentHeading, entry.targetHeading) * rotLerp;
      entry.rig.root.position.copy(entry.currentPos);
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
        entry.rig.update(safeDt);
        if (entry.selectionRing.group.visible) {
          entry.selectionRing.ticks.rotation.y = this._elapsed * 1.1;
          const pulse = 0.72 + Math.sin(this._elapsed * 4.2) * 0.22;
          entry.selectionRing.outerMat.opacity = pulse;
        }
      }
    }

    // 5. Animate dropped pickups
    for (const dropEntry of this.drops.values()) {
      dropEntry.model.update(safeDt);
    }

    // 6. Animate radial cursor if visible
    if (this._radialCursor.group.visible) {
      this._radialCursor.bracketGroup.rotation.y = this._elapsed * 0.9;
      this._radialCursor.fillMat.opacity = 0.11 + Math.sin(this._elapsed * 4.0) * 0.04;
    }

    // 7. Render 3D scene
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
      getAgentWorldPos: (id) => {
        const entry = this.agents.get(id);
        if (!entry) return null;
        return makeWorldCoordResult(entry.currentPos.x, entry.currentPos.y, entry.currentPos.z);
      },
      getAgentHeadWorldPos: (id) => {
        const entry = this.agents.get(id);
        if (!entry) return null;
        const headTopOffset = CHARACTER_DIMENSIONS.HEAD_CENTER_Y + CHARACTER_DIMENSIONS.HEAD_RADIUS + 0.16;
        return makeWorldCoordResult(
          entry.currentPos.x,
          entry.currentPos.y + headTopOffset,
          entry.currentPos.z,
        );
      },
    };
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('blur', this._onBlur);
      window.removeEventListener('pointermove', this._onPointerMove);
      window.removeEventListener('pointerup', this._onPointerUp);
      window.removeEventListener('pointercancel', this._onBlur);
    }
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('contextmenu', this._onContextMenu);
    this.canvas.removeEventListener('wheel', this._onWheel);

    for (const entry of this.agents.values()) {
      disposeObjectTree(entry.rig.root);
    }
    this.agents.clear();
    for (const drop of this.drops.values()) {
      disposeObjectTree(drop.model.group);
    }
    this.drops.clear();

    disposeObjectTree(this.city.root);
    disposeObjectTree(this.dayNight.group);
    disposeObjectTree(this._radialCursor.group);
    this.renderer.dispose();
  }
}

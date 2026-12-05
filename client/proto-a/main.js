/**
 * Epoch City Prototype A — Main Client Controller (`client/proto-a/main.js`).
 *
 * Orchestrates:
 *   - `WorldRenderer` (Bright modern 3D modular city, procedural IBL, zero-clipping ground, smooth RTS camera)
 *   - `ClashOverlay` (3D-projected character-bound Limbus-style dice clash & floor rings)
 *   - `EpochGUI` (`client/gui-v2/` Constructivist warm-chalk & obsidian-ink rigid Canvas2D HUD)
 *   - `NetClient` (adaptive ws/wss multiplayer client for 2P–4P rooms, facilities, tactics, match loop)
 */

import { FACTION_PRESETS, SIM_CONFIG } from '../../shared/spec.js';
import { WorldRenderer } from './worldRenderer.js';
import { ClashOverlay } from './clashOverlay.js';
import { NetClient } from './netClient.js';

const TIME_SPEED_STEPS = [1, 2, 4];
const DAY_PHASE_HOURS = [10.67, 17.83, 22.25, 6.08]; // day, dusk, night, dawn

class TacticalAudio {
  constructor() {
    this.muted = false;
    this._ctx = null;
  }

  _ensureCtx() {
    if (this.muted) return null;
    if (!this._ctx && typeof window !== 'undefined') {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        try {
          this._ctx = new Ctx();
        } catch {
          return null;
        }
      }
    }
    if (this._ctx && this._ctx.state === 'suspended') {
      this._ctx.resume().catch(() => {});
    }
    return this._ctx;
  }

  _tone(freq, duration, type = 'triangle', gainPeak = 0.045) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.015);
  }

  playClick() {
    this._tone(680, 0.045, 'triangle', 0.032);
  }

  playSkillCast(slotIndex) {
    this._tone(slotIndex === 0 ? 520 : 660, 0.085, 'sawtooth', 0.036);
    setTimeout(() => this._tone(slotIndex === 0 ? 780 : 940, 0.075, 'triangle', 0.032), 40);
  }

  playOrderConfirm() {
    this._tone(460, 0.055, 'triangle', 0.04);
    setTimeout(() => this._tone(680, 0.085, 'triangle', 0.036), 45);
  }

  playError() {
    this._tone(210, 0.11, 'square', 0.032);
  }

  playAlert() {
    this._tone(840, 0.07, 'square', 0.035);
    setTimeout(() => this._tone(620, 0.09, 'square', 0.035), 75);
  }

  playClashAlert() {
    this._tone(880, 0.055, 'sine', 0.025);
  }

  playCaptureChime(count = 1) {
    const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const freq = notes[Math.min(notes.length - 1, Math.max(0, count - 1))];
    this._tone(freq, 0.052, 'sine', 0.028);
  }
}

function getFactionColorHex(factionId) {
  const f = FACTION_PRESETS.find((x) => x.id === factionId);
  return f ? f.colorHex : 0x1463f3;
}

function bootstrap() {
  const worldCanvas = document.getElementById('world-canvas');
  const clashCanvas = document.getElementById('clash-canvas');
  const guiCanvas = document.getElementById('gui-canvas');
  if (!worldCanvas || !clashCanvas || !guiCanvas || !window.EpochGUI) return;

  const audio = new TacticalAudio();
  const world = new WorldRenderer(worldCanvas);
  const overlay = new ClashOverlay(clashCanvas);
  world.setDirectCanvasInput(false);

  let latestSnapshot = null;
  let agentsById = new Map();
  let myFactionId = null;
  let connected = false;
  let timeSpeedIndex = 0;

  // Silky Operations & Manual Deploy Flow State Machine:
  //   - move / prepare / retreat: Click Card -> Step 1 (Silky Aura + Wheel Resize + Roster Pinning + LMB Pan) -> Click/Confirm!
  //   - guard: Click Card -> Step 1 -> Single-Click = Immediate Guard In Place, OR Press-Drag = Guard At Chosen Location (ZERO directional fan!)
  //   - deploy: Click ready off-field agent in left 2x10 roster -> Click 3D map/building spot to deploy manually (ZERO MOBA auto-respawn!)
  const OP_COLOR_HEX = {
    move: 0x1463f3,
    prepare: 0xf0a202,
    guard: 0x00a372,
    retreat: 0xe63229,
    deploy: 0x00a372,
  };
  let activeOpType = null; // null (default always-on Anchor Action Mode!) | 'move' | 'prepare' | 'guard' | 'retreat' | 'deploy'
  let deployingAgentId = null;
  let opStep = 0;          // 0: default ambient Anchor Action Mode, 1: explicit selection / deploy placement, 2: destination pin
  let moveRadiusMeters = 4.2;
  let selectedNonCombatIds = [];
  let ambientCapturedIds = [];
  let lastCommandedIds = [];
  const pinnedRosterOpIds = new Set();
  let pointerOnStage = true;
  let lastActionPreview = null;
  let altResizeFlashUntilMs = 0;
  let guardDragSelectingSpot = false;
  let guardDragSnapshotIds = [];
  let pointerWorld = { x: 0, y: SIM_CONFIG.SIDEWALK_Y, z: 0, buildingId: null, floorIndex: null };
  let lastPointerClient = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 };
  let leftDownPos = null;
  let rightDownPos = null;
  let lastHoverPickMs = 0;
  let hoveredCardAnchor = null;
  let hovered3DAgentId = null;
  let hovered3DBuildingId = null;
  let selectedFocusAgentId = null;
  let stickyCombatPodAgentId = null;
  let stickyCombatPodUntilMs = 0;
  let consumedSkillPodDown = false;
  let heldOpKey = null; // { key, opId, downAtMs, wasAlreadyActive }
  const spaceAnchor = {
    down: false,
    downAtMs: 0,
    tracking: false,
    mode: null,       // 'agent' | 'zone' | 'squad'
    agentId: null,
    zoneId: null,
    label: '',
  };
  const recentDropClaimAt = new Map();

  const HOLD_INSTANT_CAST_MS = 240;
  const SPACE_HOLD_TRACK_MS = 220;

  function resolveCombatSkillTargetAgentId(allowProximityFallback = false) {
    const isMyCombatant = (id) => {
      if (!id) return false;
      const ag = agentsById.get(id);
      return Boolean(ag && (ag.factionId || ag.team) === myFactionId && ag.alive && !ag.retreated && ag.inCombat);
    };
    const hudCombatId = gui?.getHoveredCombatAgentId?.();
    if (isMyCombatant(hudCombatId)) return hudCombatId;
    if (isMyCombatant(hovered3DAgentId)) return hovered3DAgentId;
    if (performance.now() <= stickyCombatPodUntilMs && isMyCombatant(stickyCombatPodAgentId)) {
      return stickyCombatPodAgentId;
    }
    if (isMyCombatant(selectedFocusAgentId)) return selectedFocusAgentId;

    // Proximity fallback on explicit Q/E press: pick friendly in-combat agent nearest to visual cursor anchor!
    if (allowProximityFallback && myFactionId && latestSnapshot && Array.isArray(latestSnapshot.agents)) {
      const anchorPt = world.screenToGround(lastPointerClient.x, lastPointerClient.y, { groundPlaneOnly: true });
      let bestId = null;
      let bestD = 26;
      for (const a of latestSnapshot.agents) {
        if ((a.factionId || a.team) !== myFactionId || !a.alive || a.retreated || !a.inCombat) continue;
        const d = Math.hypot((a.x ?? 0) - (anchorPt?.x ?? 0), (a.z ?? 0) - (anchorPt?.z ?? 0));
        if (d < bestD) {
          bestD = d;
          bestId = a.id;
        }
      }
      if (bestId) return bestId;
    }
    return null;
  }

  function computeMySquadCentroid() {
    const list = Array.isArray(latestSnapshot?.agents) ? latestSnapshot.agents : [];
    const mine = list.filter((a) => (a.factionId || a.team) === myFactionId && a.alive && !a.retreated);
    if (mine.length > 0) {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const a of mine) {
        const entry = world.agents?.get(a.id);
        sx += entry ? entry.currentPos.x : (a.x ?? 0);
        sy += entry ? entry.currentPos.y : (a.y ?? 0.28);
        sz += entry ? entry.currentPos.z : (a.z ?? 0);
      }
      return { x: sx / mine.length, y: sy / mine.length, z: sz / mine.length };
    }
    const preset = FACTION_PRESETS.find((f) => f.id === myFactionId);
    if (preset) return { x: preset.spawnX * 0.65, y: 0.28, z: preset.spawnZ * 0.65 };
    return { x: 0, y: 0.28, z: 0 };
  }

  function findAnchorEngagementZone() {
    const serverZones = Array.isArray(latestSnapshot?.zones) ? latestSnapshot.zones : [];
    if (serverZones.length === 0) return gui?.getActiveZone?.() || null;

    // 1. Prefer engagement zone of hovered/focused combatant
    const focusAgId = hoveredCardAnchor?.agentId || hovered3DAgentId || selectedFocusAgentId;
    const focusAg = focusAgId ? agentsById.get(focusAgId) : null;
    if (focusAg && focusAg.zoneId) {
      const match = serverZones.find((z) => z.id === focusAg.zoneId);
      if (match) return match;
    }

    // 2. Next prefer engagement zone closest to mouse cursor's 3D world anchor
    const anchorPt = world.screenToGround(lastPointerClient.x, lastPointerClient.y, { groundPlaneOnly: true });
    let bestZone = null;
    let bestDist = Infinity;
    for (const z of serverZones) {
      if (typeof z.x !== 'number' || typeof z.z !== 'number') continue;
      const d = Math.hypot((anchorPt?.x ?? 0) - z.x, (anchorPt?.z ?? 0) - z.z);
      const reach = Math.max(24, (Number(z.radius) || 14) + 12);
      if (d <= reach && d < bestDist) {
        bestDist = d;
        bestZone = z;
      }
    }
    if (bestZone) return bestZone;

    // 3. Fallback to currently active zone in HUD
    const activeHudZone = gui?.getActiveZone?.();
    if (activeHudZone) {
      const exact = serverZones.find((z) => z.id === activeHudZone.id);
      if (exact) return exact;
    }
    return serverZones[0];
  }

  function getOpCooldownSec(opType) {
    const fac = latestSnapshot?.factions?.find((f) => f.id === myFactionId);
    const cdMs = fac?.opCards?.[opType]?.cooldownMs || 0;
    return cdMs > 50 ? Math.round((cdMs / 1000) * 10) / 10 : 0;
  }

  function syncOverlayFocus(anchorTrackingOverride = undefined) {
    const combatActionAgentId = resolveCombatSkillTargetAgentId(false);
    const activeSel = activeOpType && activeOpType !== 'deploy'
      ? selectedNonCombatIds
      : (ambientCapturedIds.length > 0 ? ambientCapturedIds : (selectedFocusAgentId ? [selectedFocusAgentId] : []));
    const ctx = {
      hoveredAgentId: hoveredCardAnchor?.agentId || hovered3DAgentId || null,
      combatActionAgentId,
      selectedAgentIds: activeSel,
      hoveredBuildingId: hovered3DBuildingId,
      selectedBuildingId: gui?.state?.selectedBuildingId || null,
      activeOpType,
      opStep,
      hoveredCardAnchor,
      actionPreview: lastActionPreview,
    };
    if (anchorTrackingOverride !== undefined) {
      ctx.anchorTracking = anchorTrackingOverride;
    }
    overlay.setFocusContext(ctx);
  }

  function getMyCommandableOnFieldAgents() {
    if (!myFactionId || !latestSnapshot || !Array.isArray(latestSnapshot.agents)) return [];
    return latestSnapshot.agents.filter(
      (a) => (a.factionId || a.team) === myFactionId && a.alive && !a.retreated,
    );
  }

  function getAliveCommandableSubset(ids) {
    if (!Array.isArray(ids) || ids.length === 0) return [];
    const out = [];
    for (const id of ids) {
      const a = agentsById.get(id);
      if (a && (a.factionId || a.team) === myFactionId && a.alive && !a.retreated) {
        out.push(id);
      }
    }
    return out;
  }

  function countInCombatIds(ids) {
    if (!Array.isArray(ids) || ids.length === 0) return 0;
    let c = 0;
    for (const id of ids) {
      const a = agentsById.get(id);
      if (a && a.inCombat) c++;
    }
    return c;
  }

  function refreshAmbientActionCursor() {
    if (activeOpType || !myFactionId || !pointerOnStage || gui?.isModalOpen?.() || hoveredCardAnchor) {
      if (!activeOpType) {
        ambientCapturedIds = [];
        lastActionPreview = null;
        world.setRadialCursor({ active: false });
      }
      return;
    }

    // Softly yield ambient Action Aura ONLY when cursor is directly over a clickable 3D [Q]/[E] skill button or 3D zone tactic bar!
    const overWorldCtrl = Boolean(overlay.hitTestWorldControl(lastPointerClient.x, lastPointerClient.y));
    if (overWorldCtrl) {
      ambientCapturedIds = [];
      lastActionPreview = null;
      world.setRadialCursor({ active: false });
      world.setSelectedAgents(selectedFocusAgentId ? [selectedFocusAgentId] : []);
      return;
    }

    const candidates = getMyCommandableOnFieldAgents();
    const gPt = world.screenToGround(lastPointerClient.x, lastPointerClient.y, { groundPlaneOnly: true });
    pointerWorld = gPt;
    const isAltFlash = performance.now() < altResizeFlashUntilMs;
    if (candidates.length === 0 && !isAltFlash) {
      ambientCapturedIds = [];
      lastActionPreview = null;
      world.setRadialCursor({ active: false });
      return;
    }

    const effRadius = Math.max(moveRadiusMeters, 1.35);
    const capturedObjects = [];
    const capturedIds = [];
    let combatCapturedCnt = 0;
    for (const a of candidates) {
      const dist = Math.hypot((a.x ?? 0) - gPt.x, (a.z ?? 0) - gPt.z);
      if (dist <= effRadius) {
        capturedObjects.push(a);
        capturedIds.push(a.id);
        if (a.inCombat) combatCapturedCnt++;
      }
    }
    ambientCapturedIds = capturedIds;

    const newlyCaptured = world.setRadialCursor({
      active: true,
      subtle: capturedIds.length === 0 && !isAltFlash,
      x: gPt.x,
      y: gPt.y,
      z: gPt.z,
      radius: moveRadiusMeters,
      colorHex: OP_COLOR_HEX.move,
      capturedAgents: capturedObjects,
    });
    if (newlyCaptured > 0) {
      audio.playCaptureChime(capturedIds.length);
    }

    if (capturedIds.length > 0) {
      world.setSelectedAgents(capturedIds);
      const cdSec = getOpCooldownSec('move');
      const combatTag = combatCapturedCnt > 0 ? `(含${combatCapturedCnt}交战·脱战即行)` : '';
      lastActionPreview = {
        active: true,
        isDestination: false,
        fromAgentIds: capturedIds,
        targetPos: [gPt.x, SIM_CONFIG.SIDEWALK_Y + 0.04, gPt.z],
        colorCss: '#38bdf8',
        glowCss: 'rgba(56, 189, 248, 0.28)',
        cooldownSec: cdSec,
        label: cdSec > 0
          ? `${capturedIds.length}人${combatTag} · 冷却 ${cdSec.toFixed(1)}s`
          : `行动 ${capturedIds.length}人${combatTag} · R${moveRadiusMeters.toFixed(1)}m  [Alt+滚轮 · 2战备 3守御 4撤退]`,
      };
    } else if (isAltFlash) {
      world.setSelectedAgents(selectedFocusAgentId ? [selectedFocusAgentId] : []);
      lastActionPreview = {
        active: true,
        isDestination: false,
        fromAgentIds: [],
        targetPos: [gPt.x, SIM_CONFIG.SIDEWALK_Y + 0.04, gPt.z],
        colorCss: '#38bdf8',
        glowCss: 'rgba(56, 189, 248, 0.24)',
        cooldownSec: 0,
        label: `选区半径 R${moveRadiusMeters.toFixed(1)}m  (Alt+滚轮缩放选区)`,
      };
    } else {
      world.setSelectedAgents(selectedFocusAgentId ? [selectedFocusAgentId] : []);
      lastActionPreview = null;
    }
  }

  function updateOpSelectionFromCursor() {
    if (!activeOpType || activeOpType === 'deploy' || opStep !== 1) return;
    if (guardDragSelectingSpot) return;
    const candidates = getMyCommandableOnFieldAgents();
    const validIds = new Set(candidates.map((a) => a.id));
    for (const pid of [...pinnedRosterOpIds]) {
      if (!validIds.has(pid)) pinnedRosterOpIds.delete(pid);
    }

    const effRadius = Math.max(moveRadiusMeters, 1.35);
    const mergedSet = new Set(pinnedRosterOpIds);
    const capturedObjects = [];
    for (const a of candidates) {
      const dist = Math.hypot((a.x ?? 0) - pointerWorld.x, (a.z ?? 0) - pointerWorld.z);
      if (dist <= effRadius) {
        mergedSet.add(a.id);
      }
    }
    selectedNonCombatIds = [...mergedSet];
    for (const a of candidates) {
      if (mergedSet.has(a.id)) capturedObjects.push(a);
    }

    const newlyCaptured = world.setRadialCursor({
      active: true,
      subtle: false,
      x: pointerWorld.x,
      y: pointerWorld.y,
      z: pointerWorld.z,
      radius: moveRadiusMeters,
      colorHex: OP_COLOR_HEX[activeOpType] || getFactionColorHex(myFactionId),
      capturedAgents: capturedObjects,
    });
    if (newlyCaptured > 0) {
      audio.playCaptureChime(selectedNonCombatIds.length);
    }
    const colCssMap = { move: '#38bdf8', prepare: '#fbbf24', guard: '#34d399', retreat: '#fb7185' };
    lastActionPreview = selectedNonCombatIds.length > 0
      ? {
        active: true,
        isDestination: false,
        fromAgentIds: selectedNonCombatIds,
        targetPos: [pointerWorld.x, SIM_CONFIG.SIDEWALK_Y + 0.04, pointerWorld.z],
        colorCss: colCssMap[activeOpType] || '#38bdf8',
        glowCss: 'rgba(56, 189, 248, 0.28)',
        cooldownSec: getOpCooldownSec(activeOpType),
        label: `${selectedNonCombatIds.length}人 · R${moveRadiusMeters.toFixed(1)}m`,
      }
      : null;
    world.setSelectedAgents(selectedNonCombatIds);
    gui.setOpFlowState(activeOpType, 1, moveRadiusMeters, selectedNonCombatIds);
    syncOverlayFocus();
  }

  function updateDestinationPreviewFromCursor() {
    const isMoveStep2 = activeOpType === 'move' && opStep === 2;
    const isGuardDrag = activeOpType === 'guard' && guardDragSelectingSpot;
    const isDeploy = activeOpType === 'deploy' && Boolean(deployingAgentId);
    if (!isMoveStep2 && !isGuardDrag && !isDeploy) {
      world.setDestinationPreview({ active: false });
      lastActionPreview = null;
      return;
    }
    const fromIds = isDeploy ? [] : (isGuardDrag ? guardDragSnapshotIds : selectedNonCombatIds);

    // Check if aiming directly at an enemy agent or inside an active skirmish -> Reinforce/Engage visual cue!
    let destX = pointerWorld.x;
    let destY = pointerWorld.y;
    let destZ = pointerWorld.z;
    let isReinforce = false;
    let label = '';
    const pickedEnemy = isMoveStep2 ? world.pickAgentAtScreen(lastPointerClient.x, lastPointerClient.y) : null;
    const foeAg = pickedEnemy ? agentsById.get(pickedEnemy.agentId) : null;
    if (foeAg && (foeAg.factionId || foeAg.team) !== myFactionId && foeAg.alive && !foeAg.retreated) {
      destX = foeAg.x ?? destX;
      destY = foeAg.y ?? SIM_CONFIG.SIDEWALK_Y;
      destZ = foeAg.z ?? destZ;
      isReinforce = true;
      label = `驰援接敌 · ${fromIds.length}人 → ${foeAg.name}`;
    } else if (pointerWorld.buildingId) {
      const b = latestSnapshot?.buildings?.find((x) => x.id === pointerWorld.buildingId);
      // When hovering a closed building (floorIndex == null), anchor beacon cleanly at ground elevation so arcs never fly 40m to rooftop!
      if (pointerWorld.floorIndex == null && b) {
        destX = b.x;
        destY = SIM_CONFIG.SIDEWALK_Y + 0.04;
        destZ = b.z;
      }
      if (b) {
        if (isDeploy) {
          const depAg = agentsById.get(deployingAgentId);
          label = `部署 ${depAg ? depAg.name : '代理人'} → ${b.name}`;
        } else if (b.capturable && b.ownerFactionId !== myFactionId && pointerWorld.floorIndex == null) {
          label = `${isGuardDrag ? '守御' : '行动'} ${fromIds.length}人 → ${b.name} ${(b.controlFloorIndex ?? 0) + 1}F 占领`;
        } else {
          const fl = pointerWorld.floorIndex != null ? ` ${pointerWorld.floorIndex + 1}F` : '';
          label = `${isGuardDrag ? '守御' : '行动'} ${fromIds.length}人 → ${b.name}${fl}`;
        }
      }
    } else {
      // Check if cursor is inside an active engagement zone -> Reinforce cue!
      const nearZone = isMoveStep2 && (latestSnapshot?.zones || []).find(
        (z) => Math.hypot(destX - (z.x ?? 0), destZ - (z.z ?? 0)) <= Math.max(12, z.radius || 12),
      );
      if (nearZone) {
        isReinforce = true;
        const zName = (nearZone.label || '交战区').replace(/交战区$/, '');
        label = `驰援 ${nearZone.code || ''} ${zName} · ${fromIds.length}人`.trim();
      } else if (isDeploy) {
        const depAg = agentsById.get(deployingAgentId);
        label = `点击部署 · ${depAg ? depAg.name : '代理人'}`;
      } else {
        label = isGuardDrag ? `守御防点 · ${fromIds.length}人` : `行动派驻 · ${fromIds.length}人  (右键取消)`;
      }
    }

    const cdSec = isDeploy ? 0 : getOpCooldownSec(isGuardDrag ? 'guard' : 'move');
    if (cdSec > 0) {
      label = `${isGuardDrag ? '守御' : '行动'}冷却 ${cdSec.toFixed(1)}s`;
    }

    const previewColorHex = isReinforce ? 0xe63229 : (OP_COLOR_HEX[activeOpType] || 0x1463f3);
    const colorCss = isReinforce ? '#fb7185' : (isGuardDrag || isDeploy ? '#34d399' : '#38bdf8');
    const glowCss = isReinforce
      ? 'rgba(251, 113, 133, 0.34)'
      : (isGuardDrag || isDeploy ? 'rgba(52, 211, 153, 0.34)' : 'rgba(56, 189, 248, 0.34)');

    world.setDestinationPreview({
      active: true,
      x: destX,
      y: destY,
      z: destZ,
      colorHex: previewColorHex,
      fromAgents: fromIds,
    });
    lastActionPreview = {
      active: true,
      isDestination: !isDeploy,
      fromAgentIds: fromIds,
      targetPos: [destX, destY, destZ],
      colorCss,
      glowCss,
      cooldownSec: cdSec,
      label,
    };
  }

  function cancelOpMode() {
    if (!activeOpType && opStep === 0 && !deployingAgentId) return;
    activeOpType = null;
    deployingAgentId = null;
    opStep = 0;
    selectedNonCombatIds = [];
    pinnedRosterOpIds.clear();
    guardDragSelectingSpot = false;
    guardDragSnapshotIds = [];
    lastActionPreview = null;
    world.setRadialMode(false);
    world.setRadialCursor({ active: false });
    world.setDestinationPreview({ active: false });
    world.setSelectedAgents(selectedFocusAgentId ? [selectedFocusAgentId] : []);
    gui.setOpFlowState(null, 0, moveRadiusMeters, []);
    gui.setDeployMode(null);
    hovered3DBuildingId = null;
    world.setHoveredBuilding(null);
    // Seamlessly return to default always-on Anchor Action Mode!
    refreshAmbientActionCursor();
    syncOverlayFocus();
  }

  function confirmOpSelection(explicitIds = null) {
    if (!activeOpType || activeOpType === 'deploy' || opStep !== 1) return;
    const ids = Array.isArray(explicitIds) ? explicitIds : selectedNonCombatIds.slice();
    if (ids.length === 0) {
      gui.showToast('圈内暂无在场代理人，按住 Alt+滚轮 放大选区或在左侧名册点选', 'warn');
      audio.playError();
      return;
    }
    const combatCnt = countInCombatIds(ids);
    const combatNote = combatCnt > 0 ? `（含${combatCnt}名交战中，将尽力或脱战后执行）` : '';
    if (activeOpType === 'prepare') {
      net.castOperation('prepare', ids, {});
      world.spawnOperationConfirmBurst('prepare', ids);
      audio.playOrderConfirm();
      gui.showToast(`战备 · ${ids.length}名代理人${combatNote}`, 'safe');
      cancelOpMode();
      return;
    }
    if (activeOpType === 'retreat') {
      net.castOperation('retreat', ids, {});
      world.spawnOperationConfirmBurst('retreat', ids);
      audio.playOrderConfirm();
      gui.showToast(`撤退 · ${ids.length}名代理人${combatNote}`, 'safe');
      cancelOpMode();
      return;
    }
    if (activeOpType === 'guard') {
      net.castOperation('guard', ids, {});
      world.spawnOperationConfirmBurst('guard', ids);
      audio.playOrderConfirm();
      gui.showToast(`守御 · ${ids.length}名代理人就地固守${combatNote}`, 'safe');
      cancelOpMode();
      return;
    }
    if (activeOpType === 'move') {
      selectedNonCombatIds = ids;
      lastCommandedIds = ids.slice();
      opStep = 2;
      world.setRadialCursor({ active: false });
      world.setRadialMode(false);
      pointerWorld = world.screenToGround(lastPointerClient.x, lastPointerClient.y);
      hovered3DBuildingId = pointerWorld?.buildingId || null;
      world.setHoveredBuilding(hovered3DBuildingId);
      updateDestinationPreviewFromCursor();
      gui.setOpFlowState('move', 2, moveRadiusMeters, selectedNonCombatIds);
      syncOverlayFocus();
      audio.playClick();
    }
  }

  function enterDestinationPinWithIds(ids) {
    if (!Array.isArray(ids) || ids.length === 0) return;
    activeOpType = 'move';
    deployingAgentId = null;
    opStep = 2;
    selectedNonCombatIds = ids.slice();
    lastCommandedIds = ids.slice();
    ambientCapturedIds = [];
    world.setRadialCursor({ active: false });
    world.setRadialMode(false);
    pointerWorld = world.screenToGround(lastPointerClient.x, lastPointerClient.y);
    hovered3DBuildingId = pointerWorld?.buildingId || null;
    world.setHoveredBuilding(hovered3DBuildingId);
    world.setSelectedAgents(selectedNonCombatIds);
    updateDestinationPreviewFromCursor();
    gui.setOpFlowState('move', 2, moveRadiusMeters, selectedNonCombatIds);
    syncOverlayFocus();
    audio.playClick();
  }

  function applyZoneTacticWithFeedback(zoneId, mode) {
    if (!myFactionId) {
      gui.showToast('请先点击左上角接管阵营', 'warn');
      audio.playError();
      return;
    }
    const metaMap = {
      press: { label: '强压', colorHex: 0xe63229 },
      hold: { label: '持衡', colorHex: 0x1463f3 },
      disengage: { label: '撤离', colorHex: 0x00a372 },
    };
    const tm = metaMap[mode] || metaMap.hold;
    const zone = (latestSnapshot?.zones || []).find((z) => z.id === zoneId) || null;
    if (zone && zone.id && zone.id !== '__global__') {
      net.setZoneTactic(zone.id, mode);
      gui.setActiveZoneById(zone.id, mode);
      if (typeof zone.x === 'number' && typeof zone.z === 'number') {
        world.spawnShockwave({ x: zone.x, y: 0.32, z: zone.z, colorHex: tm.colorHex, startR: 1.4, endR: 9.5, duration: 0.45 });
      }
      const zName = (zone.label || '交战区').replace(/交战区$/, '');
      gui.showToast(`${zone.code || '战区'} ${zName} → ${tm.label}`, 'info');
    } else {
      net.setTactic(myFactionId, mode);
      gui.setActiveZoneById('__global__', mode);
      gui.showToast(`全局交锋姿态 → ${tm.label}`, 'info');
    }
    audio.playClick();
  }

  function startDeployMode(agentId) {
    if (!myFactionId || !agentId) return;
    cancelOpMode();
    activeOpType = 'deploy';
    deployingAgentId = agentId;
    opStep = 1;
    pointerWorld = world.screenToGround(lastPointerClient.x, lastPointerClient.y);
    world.setRadialMode(true);
    world.setRadialCursor({ active: false });
    updateDestinationPreviewFromCursor();
    gui.setDeployMode(agentId);
    audio.playClick();
  }

  function startOpMode(opId) {
    if (!myFactionId) {
      gui.showToast('请先点击左上角阵营接管指挥权', 'warn');
      audio.playError();
      cancelOpMode();
      return;
    }
    const candidates = getMyCommandableOnFieldAgents();
    if (candidates.length === 0) {
      gui.showToast('代理人均在待命或休整中', 'warn');
      audio.playError();
      cancelOpMode();
      return;
    }
    activeOpType = opId;
    deployingAgentId = null;
    opStep = 1;
    pinnedRosterOpIds.clear();
    guardDragSelectingSpot = false;
    guardDragSnapshotIds = [];
    pointerWorld = world.screenToGround(lastPointerClient.x, lastPointerClient.y, { groundPlaneOnly: true });
    world.setDestinationPreview({ active: false });
    world.setRadialMode(true, (deltaY) => {
      if (opStep !== 1 || activeOpType === 'deploy') return;
      const factor = deltaY < 0 ? 1.15 : 0.87;
      moveRadiusMeters = Math.max(1.4, Math.min(22, Math.round(moveRadiusMeters * factor * 10) / 10));
      altResizeFlashUntilMs = performance.now() + 900;
      updateOpSelectionFromCursor();
    });
    updateOpSelectionFromCursor();
    audio.playClick();
  }

  function focusAgent(agentId) {
    selectedFocusAgentId = agentId || null;
    const entry = world.agents?.get(agentId);
    if (entry?.currentPos) {
      world.focusWorld(entry.currentPos.x, entry.currentPos.y, entry.currentPos.z);
      world.setSelectedAgents([agentId]);
      world.spawnShockwave({ x: entry.currentPos.x, y: entry.currentPos.y, z: entry.currentPos.z, colorHex: getFactionColorHex(myFactionId), startR: 0.4, endR: 2.1, duration: 0.4 });
      syncOverlayFocus();
      audio.playClick();
      return;
    }
    const ag = agentsById.get(agentId);
    if (ag) {
      world.focusWorld(ag.x ?? 0, ag.y ?? 0.28, ag.z ?? 0);
      world.setSelectedAgents([agentId]);
      world.spawnShockwave({ x: ag.x ?? 0, y: ag.y ?? 0.28, z: ag.z ?? 0, colorHex: getFactionColorHex(myFactionId), startR: 0.4, endR: 2.1, duration: 0.4 });
      syncOverlayFocus();
      audio.playClick();
    }
  }

  function triggerUseSlot(agentId, slotIndex) {
    if (!myFactionId) {
      gui.showToast('请先接管阵营后再操作技能槽', 'warn');
      audio.playError();
      return;
    }
    const ag = agentsById.get(agentId);
    if (!ag || (ag.factionId || ag.team) !== myFactionId) return;
    const slot = ag.hand?.[slotIndex];
    if (slot && !ag.staggered && (slot.empty || slot.category === 'empty')) {
      gui.showToast(`${ag.name} 该技能槽本回合已用光，回合末自动补齐（余下自动普攻）`, 'warn');
      audio.playError();
      return;
    }
    if (ag.queuedSlot !== null && ag.queuedSlot !== undefined) {
      const qName = ag.hand?.[ag.queuedSlot]?.name || (ag.queuedSlot === 0 ? 'Q' : 'E');
      gui.showToast(`${ag.name} 已预约 [${qName}]，将在当前阶段结束立即出招`, 'info');
      audio.playClick();
      return;
    }
    if (slot && !ag.staggered && slot.usable === false) {
      gui.showToast(`${ag.name} 纯能或弹药不足`, 'warn');
      audio.playError();
      return;
    }
    gui.flashSkill(agentId, slotIndex);
    overlay.flashWorldSkill(agentId, slotIndex);
    net.useSlot(agentId, slotIndex);
    audio.playSkillCast(slotIndex);
    const phaseLabelMap = {
      ready: '立即出招',
      declaring: '声明读秒中·即将出招',
      clash: '拼点交锋中·下一动出招',
      attacking: '攻击结算中·下一动出招',
      recovery: '战后等待中·结束即出招',
      resting: '准备出招',
    };
    const skLabel = ag.staggered ? '恢复平衡' : (slot?.name || (slotIndex === 0 ? 'Q技能' : 'E技能'));
    const phText = phaseLabelMap[ag.combatPhase] || '已预约';
    gui.showToast(`${ag.name} [${slotIndex === 0 ? 'Q' : 'E'}] ${skLabel} · ${phText}`, 'safe');
  }

  function tryCollectDropAt(worldPt) {
    if (!myFactionId || !latestSnapshot || !Array.isArray(latestSnapshot.drops)) return false;
    let bestDrop = null;
    let bestDist = 3.0;
    for (const d of latestSnapshot.drops) {
      if (!d) continue;
      const dist = Math.hypot((d.x ?? 0) - worldPt.x, (d.z ?? 0) - worldPt.z);
      if (dist < bestDist) {
        bestDist = dist;
        bestDrop = d;
      }
    }
    if (!bestDrop) return false;
    const allies = getMyCommandableOnFieldAgents();
    if (allies.length === 0) return false;
    let nearest = allies[0];
    let minD = Infinity;
    for (const ally of allies) {
      const d = Math.hypot((ally.x ?? 0) - (bestDrop.x ?? 0), (ally.z ?? 0) - (bestDrop.z ?? 0));
      const bias = ally.inCombat ? 12 : 0;
      if (d + bias < minD) {
        minD = d + bias;
        nearest = ally;
      }
    }
    if (minD <= 3.0) {
      net.collectDrop(nearest.id, bestDrop.id);
    } else {
      net.castOperation('move', [nearest.id], { x: bestDrop.x, z: bestDrop.z, floorIndex: bestDrop.floorIndex ?? 0 });
      world.setMoveMarker(nearest.id, { x: bestDrop.x, z: bestDrop.z, floorIndex: bestDrop.floorIndex ?? 0 });
    }
    audio.playOrderConfirm();
    gui.showToast(`${nearest.name} 前往回收掉落物资`, 'safe');
    return true;
  }

  function autoClaimNearbyDrops(snapshot) {
    if (!myFactionId || !snapshot || !Array.isArray(snapshot.drops)) return;
    const now = performance.now();
    const allies = getMyCommandableOnFieldAgents();
    if (allies.length === 0) return;
    for (const d of snapshot.drops) {
      const lastTry = recentDropClaimAt.get(d.id) || 0;
      if (now - lastTry < 1500) continue;
      for (const ally of allies) {
        if (Math.hypot((ally.x ?? 0) - (d.x ?? 0), (ally.z ?? 0) - (d.z ?? 0)) <= 2.2) {
          recentDropClaimAt.set(d.id, now);
          net.collectDrop(ally.id, d.id);
          break;
        }
      }
    }
  }

  function handleStagePointer(type, e) {
    if (type === 'pointermove') {
      pointerOnStage = true;
      lastPointerClient = { x: e.clientX, y: e.clientY };
      overlay.setPointerScreenPos(e.clientX, e.clientY);

      // Check press-drag guard-location placement when starting guard LMB press with captured agents!
      if (activeOpType === 'guard' && opStep === 1 && leftDownPos && guardDragSnapshotIds.length > 0) {
        const moved = Math.hypot(e.clientX - leftDownPos.x, e.clientY - leftDownPos.y);
        if (!guardDragSelectingSpot && moved >= 18) {
          guardDragSelectingSpot = true;
          world.setRadialCursor({ active: false });
          gui.setOpFlowState('guard', 2, moveRadiusMeters, guardDragSnapshotIds);
        }
        if (guardDragSelectingSpot) {
          pointerWorld = world.screenToGround(e.clientX, e.clientY);
          hovered3DBuildingId = pointerWorld?.buildingId || null;
          world.setHoveredBuilding(hovered3DBuildingId);
          updateDestinationPreviewFromCursor();
          syncOverlayFocus();
          return;
        }
      }

      if (activeOpType) {
        if (activeOpType === 'deploy') {
          pointerWorld = world.screenToGround(e.clientX, e.clientY);
          hovered3DBuildingId = pointerWorld?.buildingId || null;
          world.setHoveredBuilding(hovered3DBuildingId);
          updateDestinationPreviewFromCursor();
        } else if (opStep === 1) {
          pointerWorld = world.screenToGround(e.clientX, e.clientY, { groundPlaneOnly: true });
          hovered3DBuildingId = null;
          world.setHoveredBuilding(null);
          updateOpSelectionFromCursor();
        } else if (opStep === 2) {
          pointerWorld = world.screenToGround(e.clientX, e.clientY);
          hovered3DBuildingId = pointerWorld?.buildingId || null;
          world.setHoveredBuilding(hovered3DBuildingId);
          updateDestinationPreviewFromCursor();
        }
        hovered3DAgentId = null;
        world.setHoveredAgent(null);
        gui.setExternalHoveredAgent(null);
        syncOverlayFocus();
      } else {
        // Default state = Always-On Anchor Action Mode + Instant Combat Controls!
        const nowMs = performance.now();
        const worldCtrl = overlay.hitTestWorldControl(e.clientX, e.clientY);
        if (worldCtrl && (worldCtrl.kind === 'skill' || worldCtrl.kind === 'pod')) {
          stickyCombatPodAgentId = worldCtrl.agentId;
          stickyCombatPodUntilMs = nowMs + 260;
          hovered3DAgentId = worldCtrl.agentId;
          hovered3DBuildingId = null;
          world.setHoveredAgent(worldCtrl.agentId);
          world.setHoveredBuilding(null);
          gui.setExternalHoveredAgent(worldCtrl.agentId);
        } else if (worldCtrl && worldCtrl.kind === 'zoneTactic') {
          hovered3DBuildingId = null;
          world.setHoveredBuilding(null);
        } else if (nowMs - lastHoverPickMs >= 36) {
          lastHoverPickMs = nowMs;
          const picked = world.pickAgentAtScreen(e.clientX, e.clientY);
          if (picked) {
            hovered3DAgentId = picked.agentId;
            const ag = agentsById.get(picked.agentId);
            if (ag && (ag.factionId || ag.team) === myFactionId && ag.inCombat && !ag.retreated) {
              stickyCombatPodAgentId = picked.agentId;
              stickyCombatPodUntilMs = nowMs + 260;
            }
            hovered3DBuildingId = null;
            world.setHoveredAgent(picked.agentId);
            world.setHoveredBuilding(null);
            gui.setExternalHoveredAgent(picked.agentId);
          } else {
            hovered3DAgentId = null;
            world.setHoveredAgent(null);
            gui.setExternalHoveredAgent(null);
            const gHit = world.screenToGround(e.clientX, e.clientY);
            hovered3DBuildingId = gHit?.buildingId || null;
            world.setHoveredBuilding(hovered3DBuildingId);
          }
        }
        refreshAmbientActionCursor();
        syncOverlayFocus();
      }
      world.handlePointerMove(e);
      return;
    }

    if (type === 'pointerdown') {
      overlay.setPointerScreenPos(e.clientX, e.clientY);
      if (e.button === 0 && !activeOpType) {
        const worldCtrl = overlay.hitTestWorldControl(e.clientX, e.clientY);
        if (worldCtrl && worldCtrl.kind === 'skill') {
          consumedSkillPodDown = true;
          triggerUseSlot(worldCtrl.agentId, worldCtrl.slotIndex);
          return;
        }
        if (worldCtrl && worldCtrl.kind === 'zoneTactic') {
          consumedSkillPodDown = true;
          applyZoneTacticWithFeedback(worldCtrl.zoneId, worldCtrl.mode);
          return;
        }
      }
      consumedSkillPodDown = false;
      if (e.button === 0) leftDownPos = { x: e.clientX, y: e.clientY };
      if (e.button === 2) rightDownPos = { x: e.clientX, y: e.clientY };

      // Guard Step 1 with captured agents: hold-and-drag designates an optional defense location; clean click guards in place!
      if (activeOpType === 'guard' && opStep === 1 && e.button === 0) {
        pointerWorld = world.screenToGround(e.clientX, e.clientY, { groundPlaneOnly: true });
        updateOpSelectionFromCursor();
        if (selectedNonCombatIds.length > 0) {
          guardDragSnapshotIds = selectedNonCombatIds.slice();
          guardDragSelectingSpot = false;
          return;
        }
      }
      // Left button NEVER drags/pans the camera (Middle drag / Shift+RMB / WASD pans; RMB drags orbit)
      world.handlePointerDown(e);
      return;
    }

    if (type === 'pointerup') {
      if (consumedSkillPodDown && e.button === 0) {
        consumedSkillPodDown = false;
        return;
      }
      if (e.button === 2 && rightDownPos) {
        const moved = Math.hypot(e.clientX - rightDownPos.x, e.clientY - rightDownPos.y);
        rightDownPos = null;
        world.handlePointerUp(e);
        if (moved < 6) {
          if (activeOpType) {
            cancelOpMode();
            audio.playClick();
          } else {
            const gHit = world.screenToGround(e.clientX, e.clientY);
            if (!tryCollectDropAt(gHit)) {
              // One-Tap Right-Click Redirect for last-commanded or focused squad (includes in-combat agents!)
              let quickIds = getAliveCommandableSubset(lastCommandedIds);
              if (quickIds.length === 0 && selectedFocusAgentId) {
                quickIds = getAliveCommandableSubset([selectedFocusAgentId]);
              }
              if (myFactionId && quickIds.length > 0) {
                const pickedEnemy = world.pickAgentAtScreen(e.clientX, e.clientY);
                const foe = pickedEnemy ? agentsById.get(pickedEnemy.agentId) : null;
                const isFoe = Boolean(foe && (foe.factionId || foe.team) !== myFactionId && foe.alive && !foe.retreated);
                const target = isFoe
                  ? { x: foe.x, y: foe.y, z: foe.z, buildingId: foe.buildingId || null, floorIndex: foe.floorIndex ?? null }
                  : { x: gHit.x, y: gHit.y, z: gHit.z, buildingId: gHit.buildingId || null, floorIndex: gHit.floorIndex ?? null };
                net.castOperation('move', quickIds, target);
                for (const id of quickIds) world.setMoveMarker(id, target);
                world.spawnOperationConfirmBurst('move', quickIds, target);
                audio.playOrderConfirm();
                const combatCnt = countInCombatIds(quickIds);
                const combatNote = combatCnt > 0 ? `（含${combatCnt}交战·脱战即行）` : '';
                const b = target.buildingId ? latestSnapshot?.buildings?.find((x) => x.id === target.buildingId) : null;
                if (isFoe) {
                  gui.showToast(`驰援接敌 · ${quickIds.length}人${combatNote} → ${foe.name}`, 'safe');
                } else if (b && b.capturable && b.ownerFactionId !== myFactionId && target.floorIndex == null) {
                  gui.showToast(`派驻 ${quickIds.length}人${combatNote} → ${b.name} ${(b.controlFloorIndex ?? 0) + 1}F 占领`, 'safe');
                } else if (combatCnt > 0) {
                  gui.showToast(`指令已派发 · ${quickIds.length}人${combatNote}`, 'safe');
                }
              }
            }
          }
        }
        return;
      }

      if (e.button === 0 && leftDownPos) {
        leftDownPos = null;

        // Release from Guard drag-to-defense-location!
        if (activeOpType === 'guard' && guardDragSnapshotIds.length > 0) {
          const ids = guardDragSnapshotIds.slice();
          const wasSpotDrag = guardDragSelectingSpot;
          guardDragSnapshotIds = [];
          guardDragSelectingSpot = false;
          if (wasSpotDrag) {
            const hit = world.screenToGround(e.clientX, e.clientY);
            const target = {
              x: hit.x,
              y: hit.y,
              z: hit.z,
              buildingId: hit.buildingId || null,
              floorIndex: hit.floorIndex ?? null,
            };
            const combatCnt = countInCombatIds(ids);
            const combatNote = combatCnt > 0 ? `（含${combatCnt}交战·脱战后进驻）` : '';
            net.castOperation('guard', ids, target);
            for (const id of ids) world.setMoveMarker(id, target);
            world.spawnOperationConfirmBurst('guard', ids, target);
            audio.playOrderConfirm();
            gui.showToast(`守御 · ${ids.length}名代理人进驻防御点${combatNote}`, 'safe');
            cancelOpMode();
            return;
          }
          // Clean click -> immediate Guard in place
          confirmOpSelection(ids);
          return;
        }

        if (!activeOpType) {
          // Pure left-click interaction (LMB never drags/pans camera!)
          const picked = world.pickAgentAtScreen(e.clientX, e.clientY);
          const pickedAg = picked ? agentsById.get(picked.agentId) : null;
          if (pickedAg && (pickedAg.factionId || pickedAg.team) === myFactionId && pickedAg.alive && !pickedAg.retreated) {
            selectedFocusAgentId = pickedAg.id;
            gui.setSelectedAgent(pickedAg.id);
          }
          // Default Always-On Anchor Action Mode: clean click locks captured squad (including fighting allies!) straight into Destination Pin!
          refreshAmbientActionCursor();
          if (ambientCapturedIds.length > 0) {
            world.handlePointerCancel();
            enterDestinationPinWithIds(ambientCapturedIds);
            return;
          }
          world.handlePointerUp(e);
          tryCollectDropAt(world.screenToGround(e.clientX, e.clientY));
          return;
        }
        world.handlePointerUp(e);

        if (activeOpType === 'deploy' && deployingAgentId) {
          const hit = world.screenToGround(e.clientX, e.clientY);
          const target = {
            x: hit.x,
            y: hit.y,
            z: hit.z,
            buildingId: hit.buildingId || null,
            floorIndex: hit.floorIndex ?? null,
          };
          const ag = agentsById.get(deployingAgentId);
          net.redeploy(deployingAgentId, target);
          world.spawnShockwave({ x: hit.x, y: hit.y, z: hit.z, colorHex: 0x10b981, startR: 0.4, endR: 3.6, duration: 0.55, withPillar: true });
          audio.playOrderConfirm();
          gui.showToast(`${ag ? ag.name : '代理人'} 已部署入场`, 'safe');
          cancelOpMode();
          return;
        }

        if (opStep === 1) {
          pointerWorld = world.screenToGround(e.clientX, e.clientY, { groundPlaneOnly: true });
          updateOpSelectionFromCursor();
          confirmOpSelection();
          return;
        }

        if (opStep === 2 && activeOpType === 'move') {
          const pickedEnemy = world.pickAgentAtScreen(e.clientX, e.clientY);
          const foe = pickedEnemy ? agentsById.get(pickedEnemy.agentId) : null;
          const isFoe = Boolean(foe && (foe.factionId || foe.team) !== myFactionId && foe.alive && !foe.retreated);
          const hit = world.screenToGround(e.clientX, e.clientY);
          const target = isFoe
            ? { x: foe.x, y: foe.y, z: foe.z, buildingId: foe.buildingId || null, floorIndex: foe.floorIndex ?? null }
            : { x: hit.x, y: hit.y, z: hit.z, buildingId: hit.buildingId || null, floorIndex: hit.floorIndex ?? null };
          const combatCnt = countInCombatIds(selectedNonCombatIds);
          lastCommandedIds = selectedNonCombatIds.slice();
          net.castOperation('move', selectedNonCombatIds, target);
          for (const id of selectedNonCombatIds) {
            world.setMoveMarker(id, target);
          }
          world.spawnOperationConfirmBurst('move', selectedNonCombatIds, target);
          audio.playOrderConfirm();
          if (combatCnt > 0) {
            gui.showToast(`行动已派发 · ${selectedNonCombatIds.length}人（含${combatCnt}名交战中，将尽力并脱战后执行）`, 'safe');
          }
          cancelOpMode();
          return;
        }
        return;
      }

      world.handlePointerUp(e);
      return;
    }

    if (type === 'pointercancel') {
      leftDownPos = null;
      guardDragSelectingSpot = false;
      guardDragSnapshotIds = [];
      world.handlePointerCancel();
      return;
    }
    if (type === 'wheel') {
      // Alt + Wheel ALWAYS resizes the selection aura radius (both in default Anchor Action Mode and explicit Step 1)!
      // Plain Wheel (no Alt) ALWAYS zooms the 3D scene directly!
      if (e.altKey) {
        const factor = e.deltaY < 0 ? 1.15 : 0.87;
        moveRadiusMeters = Math.max(1.4, Math.min(22, Math.round(moveRadiusMeters * factor * 10) / 10));
        altResizeFlashUntilMs = performance.now() + 900;
        if (activeOpType && activeOpType !== 'deploy' && opStep === 1) {
          updateOpSelectionFromCursor();
        } else if (!activeOpType) {
          refreshAmbientActionCursor();
          syncOverlayFocus();
        }
        return;
      }
      // Shift + Wheel over any 3D building steps its cutaway floor right at the visual anchor!
      if (e.shiftKey && !activeOpType) {
        const gHit = world.screenToGround(e.clientX, e.clientY);
        const bid = gHit?.buildingId || hovered3DBuildingId;
        if (bid) {
          const b = latestSnapshot?.buildings?.find((x) => x.id === bid);
          const floors = Math.max(1, Number(b?.floors) || 3);
          const cut = world.getCutawayState();
          const curFloor = (cut.enabled && cut.buildingId === bid && typeof cut.floorIndex === 'number')
            ? cut.floorIndex
            : -1;
          const stepDir = e.deltaY < 0 ? 1 : -1;
          const nextFloor = Math.max(-1, Math.min(floors - 1, curFloor + stepDir));
          if (nextFloor !== curFloor) {
            world.setBuildingCutawayFloor(bid, nextFloor);
            gui.setSelectedBuildingFloor(bid, nextFloor);
            syncOverlayFocus();
            audio.playClick();
            gui.showToast(
              nextFloor < 0 ? `${b ? b.name : '楼宇'} · 恢复整楼外观` : `${b ? b.name : '楼宇'} · 剖切 ${nextFloor + 1}F`,
              'info',
            );
          }
          return;
        }
      }
      world.handleWheel(e);
      return;
    }
    if (type === 'dblclick') {
      if (!activeOpType) world.handleDoubleClick(e);
      return;
    }
    if (type === 'contextmenu') {
      world.handleContextMenu(e);
    }
  }

  world.setOnBuildingCutaway((buildingId, floorIndex) => {
    gui.setSelectedBuildingFloor(buildingId || gui?.state?.selectedBuildingId, typeof floorIndex === 'number' ? floorIndex : -1);
    syncOverlayFocus();
  });

  world.setOnAgentClick((agentId) => {
    const ag = agentsById.get(agentId);
    if (!ag) return;
    if ((ag.factionId || ag.team) === myFactionId) {
      selectedFocusAgentId = agentId;
      gui.setSelectedAgent(agentId);
      world.setSelectedAgents([agentId]);
      world.spawnShockwave({ x: ag.x ?? 0, y: ag.y ?? 0.28, z: ag.z ?? 0, colorHex: getFactionColorHex(myFactionId), startR: 0.4, endR: 1.8, duration: 0.36 });
      syncOverlayFocus();
      gui.showToast(`已选中 ${ag.name} · ${ag.weaponName || ''}`, 'info');
      audio.playClick();
    } else {
      world.focusWorld(ag.x ?? 0, ag.y ?? 0.28, ag.z ?? 0);
      gui.showToast(`敌方代理人：${ag.name} (${Math.round(ag.hp)}/${ag.maxHp})`, 'warn');
      audio.playClick();
    }
  });

  const net = new NetClient({
    onStatus: (isConn, info) => {
      connected = isConn;
      if (latestSnapshot) gui.syncFromServer(latestSnapshot, { myFactionId, connected });
      if (!isConn && info?.wasConnected) {
        gui.showToast('连接中断，重连中', 'warn');
      }
    },
    onWelcome: (msg) => {
      if (msg.factionId !== undefined) {
        myFactionId = msg.factionId || null;
        if (myFactionId) {
          overlay.setMyFaction(myFactionId);
          world.setMyFaction(myFactionId);
        }
      }
      if (msg.snapshot) {
        latestSnapshot = msg.snapshot;
        const list = Array.isArray(msg.snapshot.agents) ? msg.snapshot.agents : [];
        agentsById = new Map(list.map((a) => [a.id, a]));
        world.syncSnapshot(msg.snapshot, []);
        overlay.syncSnapshot(msg.snapshot, []);
        gui.syncFromServer(msg.snapshot, { myFactionId, connected: true });

        // Focus camera directly onto the live centroid of my own on-field agents!
        const mine = list.filter((a) => (a.factionId || a.team) === myFactionId && a.alive && !a.retreated);
        if (mine.length > 0) {
          const cx = mine.reduce((s, a) => s + (a.x ?? 0), 0) / mine.length;
          const cz = mine.reduce((s, a) => s + (a.z ?? 0), 0) / mine.length;
          world.focusWorld(cx, 0.28, cz);
        } else if (myFactionId) {
          const preset = FACTION_PRESETS.find((f) => f.id === myFactionId);
          if (preset) world.focusWorld(preset.spawnX * 0.5, 0.28, preset.spawnZ * 0.5);
        }
      }
    },
    onState: (snapshot, events) => {
      latestSnapshot = snapshot;
      const list = Array.isArray(snapshot.agents) ? snapshot.agents : [];
      agentsById = new Map(list.map((a) => [a.id, a]));
      if (snapshot.myFactionId !== undefined) {
        myFactionId = snapshot.myFactionId || null;
        if (myFactionId) {
          overlay.setMyFaction(myFactionId);
          world.setMyFaction(myFactionId);
        }
      }

      world.syncSnapshot(snapshot, events);
      overlay.syncSnapshot(snapshot, events);
      gui.syncFromServer(snapshot, { myFactionId, connected });
      autoClaimNearbyDrops(snapshot);

      if (activeOpType && activeOpType !== 'deploy' && opStep === 1) {
        updateOpSelectionFromCursor();
      } else if (activeOpType === 'deploy' || opStep === 2 || guardDragSelectingSpot) {
        updateDestinationPreviewFromCursor();
      } else {
        refreshAmbientActionCursor();
      }
      syncOverlayFocus();
      if (Array.isArray(events)) {
        for (const ev of events) {
          if (!ev) continue;
          if (ev.type === 'clash') audio.playClashAlert();
          else if (ev.type === 'ambushAlert' && (!ev.factionId || ev.factionId === myFactionId)) {
            audio.playAlert();
            gui.showToast(ev.effectText || '训练场遇袭预警！请立即驰援或撤退', 'warn');
          } else if (ev.type === 'capture' && ev.effectText) {
            const b = snapshot.buildings?.find((x) => x.id === ev.buildingId);
            if (b) {
              world.spawnShockwave({ x: b.x, y: 0.32, z: b.z, colorHex: getFactionColorHex(ev.factionId), startR: 1.5, endR: 14, duration: 0.85, withPillar: true });
            }
            gui.showToast(ev.effectText, ev.factionId === myFactionId ? 'safe' : 'warn');
          } else if (ev.type === 'facility' && ev.factionId === myFactionId && ev.effectText) {
            gui.showToast(ev.effectText, 'safe');
          } else if (ev.type === 'customTactic' && ev.factionId === myFactionId && ev.effectText) {
            gui.showToast(ev.effectText, 'info');
          } else if (ev.type === 'matchVictory' && ev.effectText) {
            gui.showToast(ev.effectText, 'safe');
          }
        }
      }
    },
    onError: (message) => {
      gui.showToast(message, 'warn');
      audio.playError();
    },
  });

  const gui = window.EpochGUI.mount(guiCanvas, {
    transparent: true,
    liveMode: true,
    externalHotkeys: true,
    rosterOpen: true,
    onStagePointer: handleStagePointer,
    getStageCursor: () => {
      const worldCtrl = overlay.hitTestWorldControl(lastPointerClient.x, lastPointerClient.y);
      if (worldCtrl && (worldCtrl.kind === 'skill' || worldCtrl.kind === 'zoneTactic')) return 'pointer';
      return world.getCursorStyle();
    },
    onCastSkill: (agentId, slotIdx) => triggerUseSlot(agentId, slotIdx),
    onSelectAgent: (agentId) => focusAgent(agentId),
    onHoverAgent: (agentId, anchorInfo) => {
      world.setBeaconAgent(agentId);
      hoveredCardAnchor = (agentId && anchorInfo) ? { ...anchorInfo, agentId } : null;
      if (hoveredCardAnchor) {
        pointerOnStage = false;
        refreshAmbientActionCursor();
      }
      syncOverlayFocus();
    },
    onToggleRosterOpAgent: (agentId) => {
      if (!activeOpType || activeOpType === 'deploy' || opStep !== 1) return;
      if (pinnedRosterOpIds.has(agentId)) pinnedRosterOpIds.delete(agentId);
      else pinnedRosterOpIds.add(agentId);
      updateOpSelectionFromCursor();
      audio.playCaptureChime(selectedNonCombatIds.length);
    },
    onConfirmOpSelection: () => confirmOpSelection(),
    onStartDeployMode: (agentId) => startDeployMode(agentId),
    onMinimapJump: (wx, wz) => {
      world.focusWorld(wx, 0.28, wz);
      audio.playClick();
    },
    onSelectBuilding: (b) => {
      if (!b) return;
      world.focusWorld(b.x, 0.28, b.z);
      syncOverlayFocus();
      audio.playClick();
    },
    onSelectFloor: (buildingId, floorIndex) => {
      if (!buildingId) return;
      if (typeof world.setBuildingCutawayFloor === 'function') {
        world.setBuildingCutawayFloor(buildingId, floorIndex);
      } else if (floorIndex >= 0 && typeof world.setViewpointMode === 'function') {
        const b = latestSnapshot?.buildings?.find((x) => x.id === buildingId);
        if (b) world.focusWorld(b.x, 0.28 + floorIndex * 4.2, b.z);
        world.setViewpointMode('cutaway');
      } else if (typeof world.setViewpointMode === 'function') {
        world.setViewpointMode('overview');
      }
      audio.playClick();
    },
    onFocusMission: (m) => {
      if (m && typeof m.x === 'number' && typeof m.z === 'number') {
        world.focusWorld(m.x, 0.28, m.z);
        audio.playClick();
      }
    },
    onDayPhase: (phaseIdx) => {
      const hour = DAY_PHASE_HOURS[phaseIdx % DAY_PHASE_HOURS.length];
      net.setTimeOfDay(hour, TIME_SPEED_STEPS[timeSpeedIndex]);
      audio.playClick();
    },
    onCycleSpeed: () => {
      timeSpeedIndex = (timeSpeedIndex + 1) % TIME_SPEED_STEPS.length;
      const curHour = Number(latestSnapshot?.timeOfDay ?? 10.5);
      net.setTimeOfDay(curHour, TIME_SPEED_STEPS[timeSpeedIndex]);
      audio.playClick();
    },
    onTogglePause: () => {
      net.togglePause();
      audio.playClick();
    },
    onCopyInvite: async () => {
      const url = net.getInviteUrl();
      try {
        await navigator.clipboard.writeText(url);
        gui.showToast('已复制联机链接', 'safe');
        audio.playOrderConfirm();
      } catch {
        window.prompt('复制联机链接：', url);
      }
    },
    onRematch: () => {
      cancelOpMode();
      net.rematch('city');
      audio.playOrderConfirm();
    },
    onClaimFaction: (factionId) => {
      net.joinFaction(factionId, net.getPlayerName());
      audio.playOrderConfirm();
    },
    onToggleFactionAi: (factionId) => {
      net.toggleFactionAi(factionId);
      audio.playClick();
    },
    onStartOpMode: (opId) => startOpMode(opId),
    onCancelOpMode: () => cancelOpMode(),
    onOperation: (cardType, agentIds, target) => {
      if (!myFactionId) {
        gui.showToast('请先接管阵营', 'warn');
        audio.playError();
        return;
      }
      net.castOperation(cardType, agentIds, target || {});
      audio.playOrderConfirm();
      const labels = { prepare: '战备卡', guard: '守御卡', retreat: '撤退卡', move: '行动卡' };
      gui.showToast(`已施放 ${labels[cardType] || cardType} (${agentIds.length}名代理人)`, 'safe');
    },
    onZoneTactic: (zoneId, tactic) => {
      if (!myFactionId) {
        gui.showToast('请先接管阵营', 'warn');
        audio.playError();
        return;
      }
      if (!zoneId || zoneId === '__global__') {
        net.setTactic(myFactionId, tactic);
      } else {
        net.setZoneTactic(zoneId, tactic);
      }
      audio.playClick();
    },
    onFocusZone: (zone) => {
      if (zone && typeof zone.x === 'number' && typeof zone.z === 'number') {
        world.focusWorld(zone.x, 0.28, zone.z);
        audio.playClick();
      }
    },
    onSaveTactics: (rules) => {
      if (!myFactionId) return;
      net.setCustomTactics(rules);
      audio.playOrderConfirm();
    },
    onFacilityPurchase: (facId, item, selectedAgentId) => {
      if (!myFactionId) {
        gui.showToast('请先接管阵营', 'warn');
        audio.playError();
        return;
      }
      net.facilityAction(facId, item.actionId || item.id, selectedAgentId || null);
      audio.playOrderConfirm();
    },
    onRerollFacility: (facId) => {
      if (!myFactionId) return;
      net.rerollFacility(facId);
      audio.playClick();
    },
    onRedeploy: (agentId, target = null) => {
      net.redeploy(agentId, target);
      audio.playOrderConfirm();
    },
    onTreat: (agentId) => {
      net.treat(agentId);
      audio.playClick();
    },
  });

  // =========================================================================
  // REAL-TIME CURSOR-AS-ANCHOR + LEFT-HAND EXECUTOR HOTKEY ENGINE (ZERO PAUSE!)
  // =========================================================================
  const OP_KEY_MAP = { '1': 'move', '2': 'prepare', '3': 'guard', '4': 'retreat' };
  const TACTIC_KEY_MAP = {
    z: { mode: 'press', label: '强压', colorHex: 0xe63229 },
    x: { mode: 'hold', label: '持衡', colorHex: 0x1463f3 },
    c: { mode: 'disengage', label: '撤离', colorHex: 0x00a372 },
  };

  function isTypingTarget(evt) {
    const tag = evt.target && evt.target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(evt.target && evt.target.isContentEditable);
  }

  window.addEventListener('keydown', (evt) => {
    if (isTypingTarget(evt)) return;
    const key = evt.key.toLowerCase();

    // F: Anchor Building Facility toggle (works even when facility drawer is open so F closes it!)
    if (key === 'f' && !evt.repeat) {
      if (gui.state.activeOverlay === 'facility') {
        gui.openBuildingFacility(null);
        audio.playClick();
        return;
      }
      if (gui.isModalOpen()) return;
      const gHit = world.screenToGround(lastPointerClient.x, lastPointerClient.y);
      const bid = hovered3DBuildingId || gHit?.buildingId || gui.state.selectedBuildingId;
      const res = gui.openBuildingFacility(bid);
      if (res.ok) {
        cancelOpMode();
        audio.playClick();
      } else {
        gui.showToast('将光标移至黑市 / 工坊 / 商店 / 训练场楼宇按 F 进入', 'info');
      }
      return;
    }

    if (gui.isModalOpen()) return;

    // Space: Anchor Center (Tap -> Snap to Squad Centroid) / Hold -> Smooth Live Anchor Tracking (ZERO PAUSE!)
    if (evt.code === 'Space') {
      evt.preventDefault();
      if (evt.repeat || spaceAnchor.down) return;
      const anchorAgId = hoveredCardAnchor?.agentId || hovered3DAgentId || selectedFocusAgentId || null;
      const anchorAg = anchorAgId ? agentsById.get(anchorAgId) : null;
      const validAg = Boolean(anchorAg && anchorAg.alive && !anchorAg.retreated);
      const anchorZone = !validAg ? findAnchorEngagementZone() : null;

      spaceAnchor.down = true;
      spaceAnchor.downAtMs = performance.now();
      spaceAnchor.tracking = false;
      if (validAg) {
        spaceAnchor.mode = 'agent';
        spaceAnchor.agentId = anchorAg.id;
        spaceAnchor.zoneId = null;
        spaceAnchor.label = `锚定追踪 · ${anchorAg.name}`;
      } else if (anchorZone && anchorZone.id && anchorZone.id !== '__global__') {
        spaceAnchor.mode = 'zone';
        spaceAnchor.agentId = null;
        spaceAnchor.zoneId = anchorZone.id;
        spaceAnchor.label = `锚定追踪 · ${anchorZone.code || ''} ${anchorZone.label || anchorZone.name || '交战区'}`.trim();
      } else {
        spaceAnchor.mode = 'squad';
        spaceAnchor.agentId = null;
        spaceAnchor.zoneId = null;
        spaceAnchor.label = '锚定追踪 · 己方主力';
      }
      return;
    }

    // Q / E: Instant skill trigger for hovered 3D combatant, selected combatant, Combat Matrix tile, or nearest fighting ally!
    if ((key === 'q' || key === 'e') && !evt.repeat) {
      const combatAgId = resolveCombatSkillTargetAgentId(true);
      if (combatAgId) {
        triggerUseSlot(combatAgId, key === 'q' ? 0 : 1);
      }
      return;
    }

    // Z / X / C: Instant Anchor Engagement-Zone Tactic (强压 / 持衡 / 撤离)
    if (TACTIC_KEY_MAP[key] && !evt.repeat) {
      const tm = TACTIC_KEY_MAP[key];
      const zone = findAnchorEngagementZone();
      applyZoneTacticWithFeedback(zone?.id || '__global__', tm.mode);
      return;
    }

    // R: Attach next ready off-field agent straight onto mouse anchor for 1-click manual deployment!
    if (key === 'r' && !evt.repeat) {
      if (activeOpType === 'deploy') {
        cancelOpMode();
        audio.playClick();
        return;
      }
      if (!myFactionId) return;
      const readyAg = (latestSnapshot?.agents || []).find(
        (a) => (a.factionId || a.team) === myFactionId && a.retreated && a.redeployReady,
      );
      if (readyAg) {
        startDeployMode(readyAg.id);
        gui.showToast(`部署就绪 · ${readyAg.name} · 点击地图落点`, 'safe');
      } else {
        gui.showToast('当前暂无整备就绪的场下代理人', 'info');
      }
      return;
    }

    // 1 / 2 / 3 / 4: Instant 1-Key Execution on Default Ambient Anchor Squad, OR Smart Dual-Mode Selection!
    if (OP_KEY_MAP[key] && !evt.repeat) {
      const opId = OP_KEY_MAP[key];
      if (!activeOpType) {
        refreshAmbientActionCursor();
        if (ambientCapturedIds.length > 0) {
          const ids = ambientCapturedIds.slice();
          if (opId === 'move') {
            enterDestinationPinWithIds(ids);
            return;
          }
          if (opId === 'prepare') {
            const combatCnt = countInCombatIds(ids);
            const combatNote = combatCnt > 0 ? `（含${combatCnt}名交战中，脱战后即刻战备）` : '';
            net.castOperation('prepare', ids, {});
            world.spawnOperationConfirmBurst('prepare', ids);
            audio.playOrderConfirm();
            gui.showToast(`战备 · ${ids.length}名代理人${combatNote}`, 'safe');
            return;
          }
          if (opId === 'retreat') {
            const combatCnt = countInCombatIds(ids);
            const combatNote = combatCnt > 0 ? `（含${combatCnt}名交战中，将尽力脱战后撤退）` : '';
            net.castOperation('retreat', ids, {});
            world.spawnOperationConfirmBurst('retreat', ids);
            audio.playOrderConfirm();
            gui.showToast(`撤退 · ${ids.length}名代理人${combatNote}`, 'safe');
            return;
          }
          if (opId === 'guard') {
            // Instant guard in place on tap, OR hold 3 to designate defense spot on release!
            heldOpKey = { key, opId: 'guard_instant', downAtMs: performance.now(), wasAlreadyActive: false, instantIds: ids };
            return;
          }
        }
      }
      if (opId === 'move' && activeOpType === 'move' && opStep === 2) {
        cancelOpMode();
        audio.playClick();
        return;
      }
      const wasAlreadyActive = activeOpType === opId && opStep === 1;
      heldOpKey = { key, opId, downAtMs: performance.now(), wasAlreadyActive };
      if (!wasAlreadyActive) {
        startOpMode(opId);
      }
    }
  });

  window.addEventListener('keyup', (evt) => {
    const key = evt.key.toLowerCase();

    if (evt.code === 'Space' && spaceAnchor.down) {
      const heldMs = performance.now() - spaceAnchor.downAtMs;
      const wasTracking = spaceAnchor.tracking;
      const snapMode = spaceAnchor.mode;
      const snapAgentId = spaceAnchor.agentId;
      const snapZoneId = spaceAnchor.zoneId;
      spaceAnchor.down = false;
      spaceAnchor.tracking = false;
      syncOverlayFocus(null);
      if (!wasTracking && heldMs < SPACE_HOLD_TRACK_MS) {
        let targetPt = null;
        if (snapMode === 'agent' && snapAgentId) {
          const entry = world.agents?.get(snapAgentId);
          const ag = agentsById.get(snapAgentId);
          if (entry && !entry.retreated) targetPt = { x: entry.currentPos.x, y: entry.currentPos.y, z: entry.currentPos.z };
          else if (ag && ag.alive && !ag.retreated) targetPt = { x: ag.x ?? 0, y: ag.y ?? 0.28, z: ag.z ?? 0 };
        } else if (snapMode === 'zone' && snapZoneId) {
          const z = (latestSnapshot?.zones || []).find((x) => x.id === snapZoneId);
          if (z) targetPt = { x: z.x ?? 0, y: 0.28, z: z.z ?? 0 };
        }
        if (!targetPt) targetPt = computeMySquadCentroid();
        // Close-up street scale (18m / 30° pitch instead of distant top-down overview!)
        world.focusCloseUp(targetPt.x, targetPt.y, targetPt.z, { dist: 18, pitchDeg: 30 });
        audio.playClick();
      }
      return;
    }

    if (heldOpKey && heldOpKey.key === key) {
      const { opId, downAtMs, wasAlreadyActive, instantIds } = heldOpKey;
      heldOpKey = null;
      const heldMs = performance.now() - downAtMs;
      if (opId === 'guard_instant' && Array.isArray(instantIds) && instantIds.length > 0) {
        const combatCnt = countInCombatIds(instantIds);
        const combatNote = combatCnt > 0 ? `（含${combatCnt}名交战中，将尽力或脱战后执行）` : '';
        if (heldMs >= HOLD_INSTANT_CAST_MS) {
          const hit = world.screenToGround(lastPointerClient.x, lastPointerClient.y);
          const target = { x: hit.x, y: hit.y, z: hit.z, buildingId: hit.buildingId || null, floorIndex: hit.floorIndex ?? null };
          net.castOperation('guard', instantIds, target);
          for (const id of instantIds) world.setMoveMarker(id, target);
          world.spawnOperationConfirmBurst('guard', instantIds, target);
          audio.playOrderConfirm();
          gui.showToast(`守御 · ${instantIds.length}名代理人进驻防御点${combatNote}`, 'safe');
        } else {
          net.castOperation('guard', instantIds, {});
          world.spawnOperationConfirmBurst('guard', instantIds);
          audio.playOrderConfirm();
          gui.showToast(`守御 · ${instantIds.length}名代理人就地固守${combatNote}`, 'safe');
        }
        return;
      }
      if (wasAlreadyActive && heldMs < HOLD_INSTANT_CAST_MS) {
        cancelOpMode();
        audio.playClick();
      } else if (heldMs >= HOLD_INSTANT_CAST_MS && activeOpType === opId && opStep === 1) {
        updateOpSelectionFromCursor();
        if (selectedNonCombatIds.length > 0) {
          confirmOpSelection();
        } else {
          cancelOpMode();
        }
      }
    }
  });

  window.addEventListener('blur', () => {
    heldOpKey = null;
    if (spaceAnchor.down) {
      spaceAnchor.down = false;
      spaceAnchor.tracking = false;
      syncOverlayFocus(null);
    }
  });

  function handleResize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    world.resize(w, h);
    overlay.resize(w, h);
  }
  window.addEventListener('resize', handleResize);
  handleResize();

  let lastTime = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    // Continuous smooth anchor tracking while Space is held (>= 220ms)
    if (spaceAnchor.down && now - spaceAnchor.downAtMs >= SPACE_HOLD_TRACK_MS) {
      spaceAnchor.tracking = true;
      let trackPt = null;
      if (spaceAnchor.mode === 'agent' && spaceAnchor.agentId) {
        const entry = world.agents?.get(spaceAnchor.agentId);
        const ag = agentsById.get(spaceAnchor.agentId);
        if (entry && !entry.retreated) {
          trackPt = { x: entry.currentPos.x, y: entry.currentPos.y, z: entry.currentPos.z };
        } else if (ag && ag.alive && !ag.retreated) {
          trackPt = { x: ag.x ?? 0, y: ag.y ?? 0.28, z: ag.z ?? 0 };
        }
      } else if (spaceAnchor.mode === 'zone' && spaceAnchor.zoneId) {
        const z = (latestSnapshot?.zones || []).find((x) => x.id === spaceAnchor.zoneId);
        if (z) trackPt = { x: z.x ?? 0, y: 0.28, z: z.z ?? 0 };
      }
      if (!trackPt) {
        trackPt = computeMySquadCentroid();
      }
      // Close-up tracking scale (16.5m / 29° pitch!)
      world.trackCloseUp(trackPt.x, trackPt.y, trackPt.z, { dist: 16.5, pitchDeg: 29 });
      syncOverlayFocus({
        active: true,
        mode: spaceAnchor.mode,
        label: spaceAnchor.label,
        worldPos: [trackPt.x, trackPt.y + 0.9, trackPt.z],
      });
    }

    // 3-Step Frame-Locked Render Pipeline:
    // 1. Advance ClashOverlay beat clock -> 2. Sync & render 3D characters -> 3. Draw 3D-projected dice & HUD
    overlay.step(dt);
    world.render(dt, overlay.getBeatSyncFrame());
    overlay.draw(world.getProjectionContext());
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  net.connect();
}

bootstrap();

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
  let activeOpType = null; // null | 'move' | 'prepare' | 'guard' | 'retreat' | 'deploy'
  let deployingAgentId = null;
  let opStep = 0;          // 0: idle, 1: selection / deploy placement, 2: destination pin
  let moveRadiusMeters = 3.6;
  let selectedNonCombatIds = [];
  const pinnedRosterOpIds = new Set();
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
  const recentDropClaimAt = new Map();

  function syncOverlayFocus() {
    overlay.setFocusContext({
      hoveredAgentId: hoveredCardAnchor?.agentId || hovered3DAgentId || null,
      selectedAgentIds: activeOpType && activeOpType !== 'deploy'
        ? selectedNonCombatIds
        : (selectedFocusAgentId ? [selectedFocusAgentId] : []),
      hoveredBuildingId: hovered3DBuildingId,
      selectedBuildingId: gui?.state?.selectedBuildingId || null,
      activeOpType,
      opStep,
      hoveredCardAnchor,
    });
  }

  function getMyNonCombatOnFieldAgents() {
    if (!myFactionId || !latestSnapshot || !Array.isArray(latestSnapshot.agents)) return [];
    return latestSnapshot.agents.filter(
      (a) => (a.factionId || a.team) === myFactionId && a.alive && !a.retreated && !a.inCombat,
    );
  }

  function updateOpSelectionFromCursor() {
    if (!activeOpType || activeOpType === 'deploy' || opStep !== 1) return;
    if (guardDragSelectingSpot) return;
    const candidates = getMyNonCombatOnFieldAgents();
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
      return;
    }
    const fromIds = isDeploy ? [] : (isGuardDrag ? guardDragSnapshotIds : selectedNonCombatIds);
    world.setDestinationPreview({
      active: true,
      x: pointerWorld.x,
      y: pointerWorld.y,
      z: pointerWorld.z,
      colorHex: OP_COLOR_HEX[activeOpType] || 0x1463f3,
      fromAgents: fromIds,
    });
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
    world.setRadialMode(false);
    world.setRadialCursor({ active: false });
    world.setDestinationPreview({ active: false });
    world.setSelectedAgents([]);
    gui.setOpFlowState(null, 0, moveRadiusMeters, []);
    gui.setDeployMode(null);
    hovered3DBuildingId = null;
    world.setHoveredBuilding(null);
    syncOverlayFocus();
  }

  function confirmOpSelection(explicitIds = null) {
    if (!activeOpType || activeOpType === 'deploy' || opStep !== 1) return;
    const ids = Array.isArray(explicitIds) ? explicitIds : selectedNonCombatIds.slice();
    if (ids.length === 0) {
      gui.showToast('圈内暂无待命代理人，可滚轮放大半径或在左侧名册点选', 'warn');
      audio.playError();
      return;
    }
    if (activeOpType === 'prepare') {
      net.castOperation('prepare', ids, {});
      world.spawnOperationConfirmBurst('prepare', ids);
      audio.playOrderConfirm();
      gui.showToast(`战备 · ${ids.length}名代理人`, 'safe');
      cancelOpMode();
      return;
    }
    if (activeOpType === 'retreat') {
      net.castOperation('retreat', ids, {});
      world.spawnOperationConfirmBurst('retreat', ids);
      audio.playOrderConfirm();
      gui.showToast(`撤退 · ${ids.length}名代理人`, 'safe');
      cancelOpMode();
      return;
    }
    if (activeOpType === 'guard') {
      net.castOperation('guard', ids, {});
      world.spawnOperationConfirmBurst('guard', ids);
      audio.playOrderConfirm();
      gui.showToast(`守御 · ${ids.length}名代理人就地固守`, 'safe');
      cancelOpMode();
      return;
    }
    if (activeOpType === 'move') {
      selectedNonCombatIds = ids;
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
    const candidates = getMyNonCombatOnFieldAgents();
    if (candidates.length === 0) {
      const anyOnField = (latestSnapshot?.agents || []).some(
        (a) => (a.factionId || a.team) === myFactionId && a.alive && !a.retreated,
      );
      gui.showToast(anyOnField ? '在场代理人均在交战中' : '代理人均在待命或休整中', 'warn');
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
    if (slot && !ag.staggered && slot.usable === false) {
      gui.showToast(`${ag.name} 纯能或弹药不足`, 'warn');
      audio.playError();
      return;
    }
    gui.flashSkill(agentId, slotIndex);
    net.useSlot(agentId, slotIndex);
    audio.playSkillCast(slotIndex);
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
    const allies = getMyNonCombatOnFieldAgents();
    if (allies.length === 0) return false;
    let nearest = allies[0];
    let minD = Infinity;
    for (const ally of allies) {
      const d = Math.hypot((ally.x ?? 0) - (bestDrop.x ?? 0), (ally.z ?? 0) - (bestDrop.z ?? 0));
      if (d < minD) {
        minD = d;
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
    const allies = getMyNonCombatOnFieldAgents();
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
      lastPointerClient = { x: e.clientX, y: e.clientY };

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
        // Throttled 3D world hover reticle & building perimeter outline (max 25Hz for zero overhead!)
        const nowMs = performance.now();
        if (nowMs - lastHoverPickMs >= 40) {
          lastHoverPickMs = nowMs;
          const picked = world.pickAgentAtScreen(e.clientX, e.clientY);
          if (picked) {
            hovered3DAgentId = picked.agentId;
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
          syncOverlayFocus();
        }
      }
      world.handlePointerMove(e);
      return;
    }

    if (type === 'pointerdown') {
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
      // Always allow silky LMB drag-pan across the 440m x 340m city even in Step 1/Step 2/Deploy!
      world.handlePointerDown(e);
      return;
    }

    if (type === 'pointerup') {
      if (e.button === 2 && rightDownPos) {
        const moved = Math.hypot(e.clientX - rightDownPos.x, e.clientY - rightDownPos.y);
        rightDownPos = null;
        world.handlePointerUp(e);
        if (moved < 6) {
          if (activeOpType) {
            cancelOpMode();
            audio.playClick();
          } else {
            tryCollectDropAt(world.screenToGround(e.clientX, e.clientY));
          }
        }
        return;
      }

      if (e.button === 0 && leftDownPos) {
        const moved = Math.hypot(e.clientX - leftDownPos.x, e.clientY - leftDownPos.y);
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
            net.castOperation('guard', ids, target);
            for (const id of ids) world.setMoveMarker(id, target);
            world.spawnOperationConfirmBurst('guard', ids, target);
            audio.playOrderConfirm();
            gui.showToast(`守御 · ${ids.length}名代理人进驻防御点`, 'safe');
            cancelOpMode();
            return;
          }
          // Clean click -> immediate Guard in place (ZERO extra click!)
          confirmOpSelection(ids);
          return;
        }

        world.handlePointerUp(e);

        if (!activeOpType) {
          if (moved < 6) {
            tryCollectDropAt(world.screenToGround(e.clientX, e.clientY));
          }
          return;
        }
        // Dragging >= 6px panned the camera smoothly — do NOT accidentally trigger click confirmation!
        if (moved >= 6) return;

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
          const hit = world.screenToGround(e.clientX, e.clientY);
          const target = {
            x: hit.x,
            y: hit.y,
            z: hit.z,
            buildingId: hit.buildingId || null,
            floorIndex: hit.floorIndex ?? null,
          };
          net.castOperation('move', selectedNonCombatIds, target);
          for (const id of selectedNonCombatIds) {
            world.setMoveMarker(id, target);
          }
          world.spawnOperationConfirmBurst('move', selectedNonCombatIds, target);
          audio.playOrderConfirm();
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
        if (myFactionId) overlay.setMyFaction(myFactionId);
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
        if (myFactionId) overlay.setMyFaction(myFactionId);
      }

      world.syncSnapshot(snapshot, events);
      overlay.syncSnapshot(snapshot, events);
      gui.syncFromServer(snapshot, { myFactionId, connected });
      autoClaimNearbyDrops(snapshot);

      if (activeOpType && activeOpType !== 'deploy' && opStep === 1) {
        updateOpSelectionFromCursor();
      } else if (activeOpType === 'deploy' || opStep === 2 || guardDragSelectingSpot) {
        updateDestinationPreviewFromCursor();
      }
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
    rosterOpen: true,
    onStagePointer: handleStagePointer,
    getStageCursor: () => world.getCursorStyle(),
    onCastSkill: (agentId, slotIdx) => triggerUseSlot(agentId, slotIdx),
    onSelectAgent: (agentId) => focusAgent(agentId),
    onHoverAgent: (agentId, anchorInfo) => {
      world.setBeaconAgent(agentId);
      hoveredCardAnchor = (agentId && anchorInfo) ? { ...anchorInfo, agentId } : null;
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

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

  // Unified Operations Flow State Machine for ALL 4 Cards ('move' | 'prepare' | 'guard' | 'retreat'):
  // Click Card -> Step 1 (Radial Select with Wheel) -> Left-Click Confirm ->
  //   prepare/retreat execute immediately; move -> Step 2 pick destination; guard -> Step 2 aim facing!
  const OP_COLOR_HEX = {
    move: 0x1463f3,
    prepare: 0xf0a202,
    guard: 0x00a372,
    retreat: 0xe63229,
  };
  let activeOpType = null; // null | 'move' | 'prepare' | 'guard' | 'retreat'
  let opStep = 0;          // 0: idle, 1: radial select, 2: target / facing confirm
  let moveRadiusMeters = 10;
  let selectedNonCombatIds = [];
  let guardAnchorWorld = null;
  let guardFacingDeg = 0;
  let pointerWorld = { x: 0, y: SIM_CONFIG.SIDEWALK_Y, z: 0, buildingId: null, floorIndex: null };
  let lastPointerClient = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 };
  let leftDownPos = null;
  let rightDownPos = null;
  const recentDropClaimAt = new Map();

  function getMyNonCombatOnFieldAgents() {
    if (!myFactionId || !latestSnapshot || !Array.isArray(latestSnapshot.agents)) return [];
    return latestSnapshot.agents.filter(
      (a) => (a.factionId || a.team) === myFactionId && a.alive && !a.retreated && !a.inCombat,
    );
  }

  function projectWorldToScreen(wx, wy, wz) {
    const proj = world.getProjectionContext();
    if (!proj || !proj.camera) return { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 };
    const v = proj.projectPoint ? proj.projectPoint(wx, wy, wz) : null;
    if (v) return { x: v.x, y: v.y };
    const pt = new proj.camera.position.constructor(wx, wy, wz).project(proj.camera);
    return {
      x: (pt.x * 0.5 + 0.5) * window.innerWidth,
      y: (-pt.y * 0.5 + 0.5) * window.innerHeight,
    };
  }

  function updateOpSelectionFromCursor() {
    if (!activeOpType || opStep !== 1) return;
    const candidates = getMyNonCombatOnFieldAgents();
    const inside = [];
    for (const a of candidates) {
      const dist = Math.hypot((a.x ?? 0) - pointerWorld.x, (a.z ?? 0) - pointerWorld.z);
      if (dist <= moveRadiusMeters) inside.push(a.id);
    }
    selectedNonCombatIds = inside;
    world.setRadialCursor({
      active: true,
      x: pointerWorld.x,
      z: pointerWorld.z,
      radius: moveRadiusMeters,
      colorHex: OP_COLOR_HEX[activeOpType] || getFactionColorHex(myFactionId),
    });
    world.setSelectedAgents(selectedNonCombatIds);
    gui.setOpFlowState(activeOpType, 1, moveRadiusMeters, selectedNonCombatIds);
  }

  function updateGuardAimOverlay() {
    if (activeOpType !== 'guard' || opStep !== 2 || !guardAnchorWorld) return;
    const anchorScreen = projectWorldToScreen(guardAnchorWorld.x, guardAnchorWorld.y, guardAnchorWorld.z);
    const dx = lastPointerClient.x - anchorScreen.x;
    const dy = lastPointerClient.y - anchorScreen.y;
    if (Math.hypot(dx, dy) > 4) {
      guardFacingDeg = ((Math.atan2(dy, dx) * 180 / Math.PI) % 360 + 360) % 360;
    }
    gui.setOpFlowState('guard', 2, moveRadiusMeters, selectedNonCombatIds, {
      anchorScreen,
      facingDeg: guardFacingDeg,
    });
  }

  function cancelOpMode() {
    if (!activeOpType && opStep === 0) return;
    activeOpType = null;
    opStep = 0;
    selectedNonCombatIds = [];
    guardAnchorWorld = null;
    world.setRadialMode(false);
    world.setRadialCursor({ active: false });
    world.setSelectedAgents([]);
    gui.setOpFlowState(null, 0, moveRadiusMeters, []);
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
      gui.showToast(anyOnField ? '在场干员均在交战中' : '干员均在再部署中', 'warn');
      audio.playError();
      cancelOpMode();
      return;
    }
    activeOpType = opId;
    opStep = 1;
    guardAnchorWorld = null;
    pointerWorld = world.screenToGround(lastPointerClient.x, lastPointerClient.y);
    world.setRadialMode(true, (deltaY) => {
      if (opStep !== 1) return;
      const step = deltaY < 0 ? 1.5 : -1.5;
      moveRadiusMeters = Math.max(3, Math.min(22, moveRadiusMeters + step));
      updateOpSelectionFromCursor();
    });
    updateOpSelectionFromCursor();
    audio.playClick();
  }

  function focusAgent(agentId) {
    const entry = world.agents?.get(agentId);
    if (entry?.currentPos) {
      world.focusWorld(entry.currentPos.x, entry.currentPos.y, entry.currentPos.z);
      world.setSelectedAgents([agentId]);
      audio.playClick();
      return;
    }
    const ag = agentsById.get(agentId);
    if (ag) {
      world.focusWorld(ag.x ?? 0, ag.y ?? 0.28, ag.z ?? 0);
      world.setSelectedAgents([agentId]);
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
      if (activeOpType) {
        pointerWorld = world.screenToGround(e.clientX, e.clientY);
        if (opStep === 1) updateOpSelectionFromCursor();
        else if (activeOpType === 'guard' && opStep === 2) updateGuardAimOverlay();
      }
      world.handlePointerMove(e);
      return;
    }

    if (type === 'pointerdown') {
      if (e.button === 0) leftDownPos = { x: e.clientX, y: e.clientY };
      if (e.button === 2) rightDownPos = { x: e.clientX, y: e.clientY };
      if (activeOpType && e.button === 0) {
        return;
      }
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
        if (!activeOpType) {
          world.handlePointerUp(e);
          if (moved < 6) {
            tryCollectDropAt(world.screenToGround(e.clientX, e.clientY));
          }
          return;
        }
        if (moved >= 6) return;

        const hit = world.screenToGround(e.clientX, e.clientY);
        pointerWorld = hit;

        if (opStep === 1) {
          updateOpSelectionFromCursor();
          if (selectedNonCombatIds.length === 0) {
            gui.showToast('圈内无友方待命干员，移动光标或滚轮放大半径', 'warn');
            audio.playError();
            return;
          }
          if (activeOpType === 'prepare') {
            net.castOperation('prepare', selectedNonCombatIds, {});
            audio.playOrderConfirm();
            gui.showToast(`战备 · ${selectedNonCombatIds.length}人`, 'safe');
            cancelOpMode();
            return;
          }
          if (activeOpType === 'retreat') {
            net.castOperation('retreat', selectedNonCombatIds, {});
            audio.playOrderConfirm();
            gui.showToast(`撤退 · ${selectedNonCombatIds.length}人`, 'safe');
            cancelOpMode();
            return;
          }
          if (activeOpType === 'guard') {
            const chosen = selectedNonCombatIds.map((id) => agentsById.get(id)).filter(Boolean);
            const cx = chosen.reduce((s, a) => s + (a.x ?? 0), 0) / Math.max(1, chosen.length);
            const cy = chosen.reduce((s, a) => s + (a.y ?? 0.28), 0) / Math.max(1, chosen.length);
            const cz = chosen.reduce((s, a) => s + (a.z ?? 0), 0) / Math.max(1, chosen.length);
            guardAnchorWorld = { x: cx, y: cy, z: cz };
            opStep = 2;
            world.setRadialCursor({ active: false });
            world.setRadialMode(false);
            updateGuardAimOverlay();
            audio.playClick();
            return;
          }
          if (activeOpType === 'move') {
            opStep = 2;
            world.setRadialCursor({ active: false });
            world.setRadialMode(false);
            gui.setOpFlowState('move', 2, moveRadiusMeters, selectedNonCombatIds);
            audio.playClick();
            return;
          }
        }

        if (opStep === 2) {
          if (activeOpType === 'move') {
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
            audio.playOrderConfirm();
            cancelOpMode();
            return;
          }
          if (activeOpType === 'guard') {
            updateGuardAimOverlay();
            const deg = Math.round(guardFacingDeg);
            net.castOperation('guard', selectedNonCombatIds, { facingDeg: deg });
            audio.playOrderConfirm();
            gui.showToast(`守御 ${deg}° · ${selectedNonCombatIds.length}人`, 'safe');
            cancelOpMode();
            return;
          }
        }
        return;
      }

      world.handlePointerUp(e);
      return;
    }

    if (type === 'pointercancel') {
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
      gui.setSelectedAgent(agentId);
      world.setSelectedAgents([agentId]);
      gui.showToast(`已选中 ${ag.name} · ${ag.weaponName || ''}`, 'info');
      audio.playClick();
    } else {
      world.focusWorld(ag.x ?? 0, ag.y ?? 0.28, ag.z ?? 0);
      gui.showToast(`敌方干员：${ag.name} (${Math.round(ag.hp)}/${ag.maxHp})`, 'warn');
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
      if (msg.factionId !== undefined) myFactionId = msg.factionId || null;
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
      if (snapshot.myFactionId !== undefined) myFactionId = snapshot.myFactionId || null;

      world.syncSnapshot(snapshot, events);
      overlay.syncSnapshot(snapshot, events);
      gui.syncFromServer(snapshot, { myFactionId, connected });
      autoClaimNearbyDrops(snapshot);

      if (activeOpType && opStep === 1) {
        updateOpSelectionFromCursor();
      } else if (activeOpType === 'guard' && opStep === 2) {
        updateGuardAimOverlay();
      }
      if (Array.isArray(events)) {
        for (const ev of events) {
          if (!ev) continue;
          if (ev.type === 'clash') audio.playClashAlert();
          else if (ev.type === 'ambushAlert' && (!ev.factionId || ev.factionId === myFactionId)) {
            audio.playAlert();
            gui.showToast(ev.effectText || '训练场遇袭预警！请立即驰援或撤退', 'warn');
          } else if (ev.type === 'capture' && ev.effectText) {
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
    onMinimapJump: (wx, wz) => {
      world.focusWorld(wx, 0.28, wz);
      audio.playClick();
    },
    onSelectBuilding: (b) => {
      if (!b) return;
      world.focusWorld(b.x, 0.28, b.z);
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
      gui.showToast(`已施放 ${labels[cardType] || cardType} (${agentIds.length}名干员)`, 'safe');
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
    onRedeploy: (agentId) => {
      net.redeploy(agentId);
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
    world.render(dt);
    const projCtx = world.getProjectionContext();
    overlay.render(dt, projCtx);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  net.connect();
}

bootstrap();

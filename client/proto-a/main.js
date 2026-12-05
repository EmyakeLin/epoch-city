/**
 * Epoch City Prototype A — Main Client Controller (`client/proto-a/main.js`).
 *
 * Orchestrates:
 *   - `WorldRenderer` (3D modular city, day/night cycle, character rigs, radial cursor)
 *   - `ClashOverlay` (3D-projected character-bound clash dice & shock overlays)
 *   - `HudLayer` (rigid 5x3 combat matrix, 2x10 collapsible roster, top-corner micro-bars)
 *   - `NetClient` (adaptive ws/wss multiplayer client with room & faction claiming)
 *   - Radial Move Operation state machine (idle -> selecting_agents -> selecting_target)
 *   - Q/E hover-cast, Tab roster toggle, Esc/RMB cancel, drop collection, WebAudio SFX
 */

import { FACTION_PRESETS, SIM_CONFIG } from '../../shared/spec.js';
import { WorldRenderer } from './worldRenderer.js';
import { ClashOverlay } from './clashOverlay.js';
import { HudLayer, normalizeAgent } from './hudLayer.js';
import { NetClient } from './netClient.js';

const TIME_SPEED_STEPS = [1, 2, 4];
const TIME_PHASE_PRESETS = [0.26, 0.48, 0.74, 0.94]; // Dawn, Noon, Dusk, Midnight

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

  _tone(freq, duration, type = 'triangle', gainPeak = 0.05) {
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
    this._tone(680, 0.05, 'triangle', 0.035);
  }

  playSkillCast(slotIndex) {
    this._tone(slotIndex === 0 ? 520 : 660, 0.09, 'sawtooth', 0.04);
    setTimeout(() => this._tone(slotIndex === 0 ? 780 : 940, 0.08, 'triangle', 0.035), 40);
  }

  playOrderConfirm() {
    this._tone(440, 0.06, 'triangle', 0.045);
    setTimeout(() => this._tone(660, 0.09, 'triangle', 0.04), 45);
  }

  playError() {
    this._tone(210, 0.12, 'square', 0.035);
  }

  playClashAlert() {
    this._tone(880, 0.06, 'sine', 0.03);
  }
}

function getFactionColorHex(factionId) {
  const f = FACTION_PRESETS.find((x) => x.id === factionId);
  return f ? f.colorHex : 0x38bdf8;
}

function syncRendererSnapshot(world, overlay, snapshot, events) {
  if (world) {
    if (typeof world.syncSnapshot === 'function') world.syncSnapshot(snapshot, events);
    else if (typeof world.applySnapshot === 'function') world.applySnapshot(snapshot, events);
    else if (typeof world.updateState === 'function') world.updateState(snapshot, events);
  }
  if (overlay) {
    if (typeof overlay.ingestEvents === 'function') overlay.ingestEvents(events, snapshot);
    else if (typeof overlay.syncSnapshot === 'function') overlay.syncSnapshot(snapshot, events);
    else if (typeof overlay.applySnapshot === 'function') overlay.applySnapshot(snapshot, events);
    else if (typeof overlay.updateState === 'function') overlay.updateState(snapshot, events);
  }
}

function bootstrap() {
  const worldCanvas = document.getElementById('world-canvas');
  const clashCanvas = document.getElementById('clash-canvas');
  const hudRoot = document.getElementById('hud-root');
  if (!worldCanvas || !clashCanvas || !hudRoot) return;

  const audio = new TacticalAudio();
  const world = new WorldRenderer(worldCanvas);
  const overlay = new ClashOverlay(clashCanvas);

  let latestSnapshot = null;
  let normalizedAgents = [];
  let agentsById = new Map();
  let myFactionId = null;
  let timeSpeedIndex = 0;

  // Radial Move State Machine: 'idle' | 'selecting_agents' | 'selecting_target'
  let moveState = 'idle';
  let moveRadiusMeters = 10;
  let selectedNonCombatIds = [];
  let pointerWorld = { x: 0, y: SIM_CONFIG.SIDEWALK_Y, z: 0, buildingId: null, floorIndex: null };
  let lastPointerClient = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 };
  let rightDownPos = null;
  let leftDownPos = null;
  const recentDropClaimAt = new Map();

  function getMyNonCombatOnFieldAgents() {
    if (!myFactionId) return [];
    return normalizedAgents.filter((a) => a.factionId === myFactionId && a.onField && !a.inCombat);
  }

  function updateMoveSelectionFromCursor() {
    if (moveState !== 'selecting_agents') return;
    const candidates = getMyNonCombatOnFieldAgents();
    const inside = [];
    for (const a of candidates) {
      const dist = Math.hypot(a.position.x - pointerWorld.x, a.position.z - pointerWorld.z);
      if (dist <= moveRadiusMeters) {
        inside.push(a.id);
      }
    }
    selectedNonCombatIds = inside;
    world.setRadialCursor({
      active: true,
      x: pointerWorld.x,
      z: pointerWorld.z,
      radius: moveRadiusMeters,
      colorHex: getFactionColorHex(myFactionId),
    });
    world.setSelectedAgents(selectedNonCombatIds);
    hud.setMoveState(moveState, moveRadiusMeters, selectedNonCombatIds);
  }

  function cancelMoveMode() {
    if (moveState === 'idle') return;
    moveState = 'idle';
    selectedNonCombatIds = [];
    world.options.disableBuildingCutawayClick = false;
    world.setRadialMode(false);
    world.setRadialCursor({ active: false });
    world.setSelectedAgents([]);
    hud.setMoveState('idle', moveRadiusMeters, []);
  }

  function startMoveMode() {
    if (!myFactionId) {
      hud.showToast('请先在左上角认领一个阵营', 'warn');
      audio.playError();
      return;
    }
    if (moveState !== 'idle') {
      cancelMoveMode();
      audio.playClick();
      return;
    }
    const candidates = getMyNonCombatOnFieldAgents();
    if (candidates.length === 0) {
      hud.showToast('当前阵营无非战斗在场干员', 'warn');
      audio.playError();
      return;
    }
    moveState = 'selecting_agents';
    world.options.disableBuildingCutawayClick = true;
    pointerWorld = world.screenToGround(lastPointerClient.x, lastPointerClient.y);
    world.setRadialMode(true, (deltaY) => {
      if (moveState !== 'selecting_agents') return;
      const step = deltaY < 0 ? 1.5 : -1.5;
      moveRadiusMeters = Math.max(3, Math.min(22, moveRadiusMeters + step));
      updateMoveSelectionFromCursor();
    });
    updateMoveSelectionFromCursor();
    hud.showToast('滚轮调整选区半径 (3m~22m)，左键圈定友军', 'info');
    audio.playClick();
  }

  function focusAgent(agentId) {
    const entry = world.agents?.get(agentId);
    if (entry?.currentPos) {
      world.focusWorld(entry.currentPos.x, entry.currentPos.y, entry.currentPos.z);
      audio.playClick();
      return;
    }
    const ag = agentsById.get(agentId);
    if (ag?.position) {
      world.focusWorld(ag.position.x, ag.position.y, ag.position.z);
      audio.playClick();
    }
  }

  function triggerUseSlot(agentId, slotIndex) {
    if (!myFactionId) {
      hud.showToast('请先认领阵营后再操作技能槽', 'warn');
      audio.playError();
      return;
    }
    const ag = agentsById.get(agentId);
    if (!ag || ag.factionId !== myFactionId) return;
    const slot = ag.slots?.[slotIndex];
    if (slot && !ag.broken && !slot.canUse) {
      hud.showToast(`${ag.name} 资源不足或冷却中`, 'warn');
      audio.playError();
      return;
    }
    hud.flashSlot(agentId, slotIndex);
    net.useSlot(agentId, slotIndex);
    audio.playSkillCast(slotIndex);
  }

  function handleOperationCard(cardType) {
    if (!myFactionId) {
      hud.showToast('请先在左上角认领一个阵营', 'warn');
      audio.playError();
      return;
    }
    if (cardType === 'move') {
      startMoveMode();
      return;
    }

    cancelMoveMode();
    const candidates = getMyNonCombatOnFieldAgents();
    if (candidates.length === 0) {
      hud.showToast('当前无非战斗在场干员可执行该卡牌', 'warn');
      audio.playError();
      return;
    }
    const targetIds = selectedNonCombatIds.length > 0
      ? selectedNonCombatIds.filter((id) => candidates.some((c) => c.id === id))
      : candidates.map((c) => c.id);

    const finalIds = targetIds.length > 0 ? targetIds : candidates.map((c) => c.id);
    net.castOperation(cardType, finalIds, null);
    audio.playOrderConfirm();

    const labelMap = { prepare: '战备卡', guard: '守御卡', retreat: '撤退卡' };
    hud.showToast(`${labelMap[cardType] || cardType}已施放 (${finalIds.length} 名干员)`, 'safe');
  }

  function tryCollectDropAt(worldPt) {
    if (!myFactionId || !latestSnapshot || !Array.isArray(latestSnapshot.drops)) return false;
    let bestDrop = null;
    let bestDist = 2.8;
    for (const d of latestSnapshot.drops) {
      if (!d || d.collected) continue;
      const dx = Number(d.x ?? d.position?.x) || 0;
      const dz = Number(d.z ?? d.position?.z) || 0;
      const dist = Math.hypot(dx - worldPt.x, dz - worldPt.z);
      if (dist < bestDist) {
        bestDist = dist;
        bestDrop = d;
      }
    }
    if (!bestDrop) return false;

    const allies = normalizedAgents.filter((a) => a.factionId === myFactionId && a.onField);
    if (allies.length === 0) return false;

    const dropX = Number(bestDrop.x ?? bestDrop.position?.x) || 0;
    const dropZ = Number(bestDrop.z ?? bestDrop.position?.z) || 0;
    let nearest = allies[0];
    let minD = Infinity;
    for (const ally of allies) {
      const d = Math.hypot(ally.position.x - dropX, ally.position.z - dropZ);
      if (d < minD) {
        minD = d;
        nearest = ally;
      }
    }
    net.collectDrop(nearest.id, bestDrop.id);
    audio.playOrderConfirm();
    hud.showToast(`${nearest.name} 前往拾取战场补给`, 'safe');
    return true;
  }

  function autoClaimNearbyDrops(snapshot) {
    if (!myFactionId || !snapshot || !Array.isArray(snapshot.drops)) return;
    const now = performance.now();
    const allies = normalizedAgents.filter((a) => a.factionId === myFactionId && a.onField && !a.inCombat);
    if (allies.length === 0) return;

    for (const d of snapshot.drops) {
      if (!d || d.collected) continue;
      const lastTry = recentDropClaimAt.get(d.id) || 0;
      if (now - lastTry < 1500) continue;
      const dx = Number(d.x ?? d.position?.x) || 0;
      const dz = Number(d.z ?? d.position?.z) || 0;
      for (const ally of allies) {
        if (Math.hypot(ally.position.x - dx, ally.position.z - dz) <= 1.8) {
          recentDropClaimAt.set(d.id, now);
          net.collectDrop(ally.id, d.id);
          break;
        }
      }
    }
  }

  const net = new NetClient({
    onStatus: (connected, info) => {
      hud.setConnectionStatus(connected, info);
      if (connected) {
        hud.showToast(`已连接房间 [${net.getRoomId()}]`, 'safe');
      } else if (info?.wasConnected) {
        hud.showToast('连接中断，正在重连…', 'warn');
      }
    },
    onWelcome: (msg) => {
      if (msg.factionId !== undefined) {
        myFactionId = msg.factionId || null;
      }
      hud.setIdentity({
        myFactionId,
        roomId: msg.roomId || net.getRoomId(),
        playerName: msg.playerName || net.getPlayerName(),
      });
      if (myFactionId) {
        const preset = FACTION_PRESETS.find((f) => f.id === myFactionId);
        if (preset) {
          world.focusWorld(preset.spawnX * 0.45, 0, preset.spawnZ * 0.45);
        }
      }
    },
    onState: (snapshot, events) => {
      latestSnapshot = snapshot;
      const simTime = Number(snapshot.time ?? snapshot.simTime ?? 0);
      const rawList = Array.isArray(snapshot.agents)
        ? snapshot.agents
        : (Array.isArray(snapshot.actors) ? snapshot.actors : []);
      normalizedAgents = rawList.map((raw) => normalizeAgent(raw, simTime));
      agentsById = new Map(normalizedAgents.map((a) => [a.id, a]));

      if (snapshot.myFactionId !== undefined) {
        myFactionId = snapshot.myFactionId || null;
        hud.setIdentity({ myFactionId });
      }

      syncRendererSnapshot(world, overlay, snapshot, events);
      hud.update(snapshot);
      autoClaimNearbyDrops(snapshot);

      if (moveState === 'selecting_agents') {
        updateMoveSelectionFromCursor();
      }
      if (Array.isArray(events) && events.some((e) => e && e.type === 'clash')) {
        audio.playClashAlert();
      }
    },
    onError: (message) => {
      hud.showToast(message, 'error');
      audio.playError();
    },
  });

  const hud = new HudLayer(hudRoot, {
    onJoinFaction: (factionId) => {
      audio.playClick();
      net.joinFaction(factionId, net.getPlayerName());
    },
    onToggleFactionAi: (factionId) => {
      audio.playClick();
      net.toggleFactionAi(factionId);
    },
    onRenamePlayer: (name) => {
      const saved = net.setPlayerName(name);
      hud.setIdentity({ playerName: saved });
      hud.showToast(`昵称已更新为 ${saved}`, 'info');
    },
    onCopyInvite: async () => {
      const url = net.getInviteUrl();
      try {
        await navigator.clipboard.writeText(url);
        hud.showToast(`邀请链接已复制（房间 ${net.getRoomId()}）`, 'safe');
        audio.playOrderConfirm();
      } catch {
        window.prompt('复制邀请链接发送给好友：', url);
      }
    },
    onUseSlot: (agentId, slotIndex) => triggerUseSlot(agentId, slotIndex),
    onFocusAgent: (agentId) => focusAgent(agentId),
    onSetTactic: (tactic) => {
      if (!myFactionId) {
        hud.showToast('请先认领阵营后再切换战术', 'warn');
        audio.playError();
        return;
      }
      net.setTactic(myFactionId, tactic);
      audio.playClick();
    },
    onOperationCard: (cardType) => handleOperationCard(cardType),
    onRedeploy: (agentId) => {
      net.redeploy(agentId);
      audio.playOrderConfirm();
    },
    onTreat: (agentId) => {
      net.treat(agentId);
      audio.playClick();
    },
    onTriggerSkirmish: (mode) => {
      cancelMoveMode();
      net.triggerSkirmish(mode);
      audio.playOrderConfirm();
      hud.showToast(mode === '5v5' ? '正在启动 5v5 广场会战…' : '正在切换至全城战术模式…', 'info');
    },
    onCycleTimeOfDay: () => {
      const cur = Number(
        latestSnapshot?.timePhase
        ?? (latestSnapshot?.timeOfDay != null && latestSnapshot.timeOfDay > 1
          ? latestSnapshot.timeOfDay / 24
          : (latestSnapshot?.timeOfDay ?? 0.42)),
      );
      const next = TIME_PHASE_PRESETS.find((t) => t > cur + 0.05) ?? TIME_PHASE_PRESETS[0];
      const speed = TIME_SPEED_STEPS[timeSpeedIndex];
      net.setTimeOfDay(next * 24, speed);
      audio.playClick();
    },
    onCycleTimeSpeed: () => {
      timeSpeedIndex = (timeSpeedIndex + 1) % TIME_SPEED_STEPS.length;
      const speed = TIME_SPEED_STEPS[timeSpeedIndex];
      const curHour = Number(
        latestSnapshot?.timeOfDay != null
          ? (latestSnapshot.timePhase === undefined && latestSnapshot.timeOfDay <= 1
            ? latestSnapshot.timeOfDay * 24
            : latestSnapshot.timeOfDay)
          : 10.08,
      );
      net.setTimeOfDay(curHour, speed);
      audio.playClick();
    },
    onTogglePause: () => {
      net.togglePause();
      audio.playClick();
    },
    onToggleMute: () => {
      audio.muted = !audio.muted;
      hud.setMuted(audio.muted);
      overlay.setMuted(audio.muted);
      if (!audio.muted) audio.playClick();
    },
  });

  hud.setIdentity({
    myFactionId: null,
    roomId: net.getRoomId(),
    playerName: net.getPlayerName(),
  });
  hud.setConnectionStatus(false, { roomId: net.getRoomId(), playerName: net.getPlayerName() });

  // World pointer interactions (Radial Move Selection + Drop Collect)
  worldCanvas.addEventListener('pointermove', (e) => {
    lastPointerClient = { x: e.clientX, y: e.clientY };
    if (moveState !== 'idle') {
      pointerWorld = world.screenToGround(e.clientX, e.clientY);
      if (moveState === 'selecting_agents') {
        updateMoveSelectionFromCursor();
      }
    }
  });

  worldCanvas.addEventListener('pointerdown', (e) => {
    if (e.button === 0) leftDownPos = { x: e.clientX, y: e.clientY };
    if (e.button === 2) rightDownPos = { x: e.clientX, y: e.clientY };
  });

  worldCanvas.addEventListener('pointerup', (e) => {
    if (e.button === 2 && rightDownPos) {
      const moved = Math.hypot(e.clientX - rightDownPos.x, e.clientY - rightDownPos.y);
      rightDownPos = null;
      if (moved < 6) {
        if (moveState !== 'idle') {
          cancelMoveMode();
          audio.playClick();
        } else {
          const hit = world.screenToGround(e.clientX, e.clientY);
          tryCollectDropAt(hit);
        }
      }
      return;
    }

    if (e.button === 0 && leftDownPos) {
      const moved = Math.hypot(e.clientX - leftDownPos.x, e.clientY - leftDownPos.y);
      leftDownPos = null;
      if (moved >= 6) return;

      const hit = world.screenToGround(e.clientX, e.clientY);
      pointerWorld = hit;

      if (moveState === 'selecting_agents') {
        updateMoveSelectionFromCursor();
        if (selectedNonCombatIds.length === 0) {
          hud.showToast('圈内无友方非战斗干员，请移动圆环或滚轮放大半径', 'warn');
          audio.playError();
          return;
        }
        moveState = 'selecting_target';
        world.setRadialCursor({ active: false });
        hud.setMoveState('selecting_target', moveRadiusMeters, selectedNonCombatIds);
        hud.showToast(`已选中 ${selectedNonCombatIds.length} 名干员，左键点击街道或建筑下达移动`, 'info');
        audio.playClick();
        return;
      }

      if (moveState === 'selecting_target') {
        const target = {
          x: hit.x,
          y: hit.y,
          z: hit.z,
          buildingId: hit.buildingId || null,
          floorIndex: hit.floorIndex ?? null,
        };
        net.castOperation('move', selectedNonCombatIds, target);
        audio.playOrderConfirm();
        hud.showToast(`已派遣 ${selectedNonCombatIds.length} 名干员前往目标位置`, 'safe');
        cancelMoveMode();
        return;
      }

      // Idle click: check drop pickup
      tryCollectDropAt(hit);
    }
  });

  // Global keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) {
      return;
    }

    const key = e.key.toLowerCase();
    if (key === 'tab') {
      e.preventDefault();
      hud.toggleRoster();
      audio.playClick();
      return;
    }
    if (key === 'escape') {
      if (moveState !== 'idle') {
        cancelMoveMode();
        audio.playClick();
      }
      return;
    }
    if (key === 'q' || key === 'e') {
      const hoveredId = hud.getHoveredCombatAgentId();
      if (hoveredId) {
        triggerUseSlot(hoveredId, key === 'q' ? 0 : 1);
      } else {
        hud.showToast('请将鼠标悬停在左下角战斗瓦片上，再按 Q / E 释放技能', 'info');
      }
      return;
    }
    if (key === '1') handleOperationCard('move');
    else if (key === '2') handleOperationCard('prepare');
    else if (key === '3') handleOperationCard('guard');
    else if (key === '4') handleOperationCard('retreat');
  });

  // Synchronized window resize
  function handleResize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    world.resize(w, h);
    overlay.resize(w, h);
  }
  window.addEventListener('resize', handleResize);
  handleResize();

  // 60fps master loop: WorldRenderer -> ClashOverlay(projCtx) -> HUD tick
  let lastTime = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    world.render(dt);
    const projCtx = world.getProjectionContext();
    overlay.render(dt, projCtx);
    hud.tick(dt);

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  net.connect();
}

bootstrap();

/**
 * Epoch City GUI v2 — Interactive Controller, Rigid-Container Input Router & Animation Loop.
 * Supports standalone preview (`client/gui-v2.html`) AND live transparent 3D mount (`EpochGUI.mount`).
 */
(function initAppV2(globalScope) {
  'use strict';

  const ns = (globalScope.EpochGUI = globalScope.EpochGUI || {});
  const { MOTION } = ns.TOKENS;
  const {
    DAY_PHASES,
    TACTIC_CONDITIONS,
    TACTIC_ACTIONS,
    RECRUIT_TEMPLATES,
    drawWeightedSkill,
    createInitialState,
  } = ns.DATA;
  const L = ns.LAYOUT;
  const R = ns.RENDER;

  const ARCHETYPE_EMBLEM = {
    katana_duelist: 1,
    sniper_owl: 2,
    halberd_bastion: 3,
    carbine_raider: 4,
    twinblade_phantom: 5,
  };

  const ARCHETYPE_SKILL_ICONS = {
    katana_duelist: { special: 1, tactical: 2, finisher: 3 },
    sniper_owl: { special: 4, tactical: 5, finisher: 6 },
    halberd_bastion: { special: 7, tactical: 8, finisher: 3 },
    carbine_raider: { special: 5, tactical: 4, finisher: 6 },
    twinblade_phantom: { special: 2, tactical: 1, finisher: 8 },
  };

  const STATUS_KEY_TO_CELL = [
    ['burn', 5],
    ['bleed', 6],
    ['wound', 7],
    ['hope', 1],
    ['despair', 8],
    ['tremor', 9],
    ['poise', 2],
    ['charge', 3],
  ];

  function mapServerSkill(sk, archetypeId) {
    if (!sk || sk.empty || sk.category === 'empty') {
      return { empty: true, tier: 'empty', iconId: 'empty', name: null, pureCost: 0, ammoCost: 0, usable: false };
    }
    const tier = sk.isRecover || sk.category === 'recover' ? 'recover' : (sk.category || 'special');
    const iconTable = ARCHETYPE_SKILL_ICONS[archetypeId] || ARCHETYPE_SKILL_ICONS.katana_duelist;
    const iconId = tier === 'recover' ? 'recover' : (iconTable[tier] || 1);
    return {
      empty: false,
      tier,
      iconId,
      name: sk.name || tier,
      pureCost: Number(sk.costEnergy || 0),
      ammoCost: Number(sk.costAmmo || 0),
      usable: sk.usable !== false,
    };
  }

  function mount(canvas, options) {
    const opts = options || {};
    const ctx = canvas.getContext('2d');
    const state = createInitialState();
    state.transparentBackdrop = Boolean(opts.transparent);
    state.liveMode = Boolean(opts.liveMode);
    state.myFactionId = opts.myFactionId || null;
    state.connected = false;
    state.timeSpeed = 1;
    state.paused = false;
    state.gameMode = 'city';
    state.matchState = null;
    state.liveDayNight = null;
    state.opCardsState = null;
    state.facilityOffers = null;
    state.rerollCost = 40;
    if (opts.rosterOpen !== undefined) {
      state.rosterOpen = Boolean(opts.rosterOpen);
      state.rosterSlideVisual = state.rosterOpen ? 1 : 0;
    }

    const mediaReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    state.reducedMotion = Boolean(mediaReduced && mediaReduced.matches);

    let viewW = window.innerWidth;
    let viewH = window.innerHeight;
    let currentLayout = L.computeLayout(viewW, viewH, state);
    let lastTimestamp = performance.now();
    let ruleSeq = 4;
    let rafId = 0;
    let stageDragPointerId = null;
    let lastNotifiedHoverSig = '';
    let externalHoveredAgentId = null;
    const prevAgentsVisual = new Map();

    function showToast(text, kind) {
      state.toastText = text;
      state.toastKind = kind || 'info';
      state.toastRemainSec = MOTION.toastSec;
    }

    function selectZoneIndex(idx, focusCamera) {
      if (!state.zones || state.zones.length === 0) return;
      const clamped = Math.max(0, Math.min(state.zones.length - 1, idx));
      state.activeZoneIndex = clamped;
      const maxWinStart = Math.max(0, state.zones.length - 3);
      if (clamped < state.zoneWindowStart) state.zoneWindowStart = clamped;
      else if (clamped >= state.zoneWindowStart + 3) state.zoneWindowStart = clamped - 2;
      state.zoneWindowStart = Math.max(0, Math.min(maxWinStart, state.zoneWindowStart));
      if (focusCamera && typeof opts.onFocusZone === 'function') {
        opts.onFocusZone(state.zones[clamped]);
      }
    }

    function resizeCanvas() {
      const dpr = Math.max(1, Math.min(1.5, window.devicePixelRatio || 1));
      viewW = Math.max(960, window.innerWidth);
      viewH = Math.max(600, window.innerHeight);
      canvas.width = Math.round(viewW * dpr);
      canvas.height = Math.round(viewH * dpr);
      canvas.style.width = `${viewW}px`;
      canvas.style.height = `${viewH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      currentLayout = L.computeLayout(viewW, viewH, state);
    }

    function syncSelectedByRadius() {
      const candidates = state.agents.filter((a) => a.onField && a.status !== 'combat');
      if (candidates.length === 0) {
        state.selectedOutOfCombatIds = [];
        return;
      }
      const ratio = (state.radialRadiusMeters - 1.4) / 20.6;
      const count = Math.max(1, Math.min(candidates.length, Math.round(1 + ratio * (candidates.length - 1))));
      state.selectedOutOfCombatIds = candidates.slice(0, count).map((a) => a.id);
    }

    function castManualSkill(agentId, slotKey) {
      const ag = state.agents.find((a) => a.id === agentId);
      if (state.liveMode) {
        if (ag && ag.deck) {
          if (slotKey === 'Q') ag.deck.flashQ = 1.0;
          else ag.deck.flashE = 1.0;
        }
        if (typeof opts.onCastSkill === 'function') {
          opts.onCastSkill(agentId, slotKey === 'Q' ? 0 : 1);
        }
        return;
      }
      if (typeof opts.onCastSkill === 'function') {
        opts.onCastSkill(agentId, slotKey === 'Q' ? 0 : 1);
      }
      if (!ag || !ag.deck) return;
      if (ag.staggered) {
        ag.staggered = false;
        ag.bal = ag.maxBal;
        ag.deck.flashQ = 1;
        ag.deck.flashE = 1;
        showToast(`${ag.name} 执行恢复平衡`, 'safe');
        return;
      }
      const isQ = slotKey === 'Q';
      const sk = isQ ? ag.deck.slotQ : ag.deck.slotE;
      if (ag.energy < sk.pureCost) {
        showToast(`${ag.name} 纯能不足`, 'warn');
        return;
      }
      if (ag.usesAmmo && ag.ammo < sk.ammoCost) {
        showToast(`${ag.name} 弹药不足`, 'warn');
        return;
      }
      ag.energy -= sk.pureCost;
      if (ag.usesAmmo) ag.ammo = Math.max(0, ag.ammo - sk.ammoCost);
      const promoted = Object.assign({}, ag.deck.nextGhost);
      if (isQ) { ag.deck.slotQ = promoted; ag.deck.flashQ = 1.0; }
      else { ag.deck.slotE = promoted; ag.deck.flashE = 1.0; }
      ag.deck.nextGhost = drawWeightedSkill();
      showToast(`${ag.name} [${slotKey}] ${sk.name}`, 'info');
    }

    function activateOperation(opId) {
      state.activeOverlay = null;
      state.selectedFactionId = null;
      state.deployingAgentId = null;
      if (state.activeOperation === opId) {
        state.activeOperation = null;
        state.moveStep = 0;
        if (typeof opts.onCancelOpMode === 'function') opts.onCancelOpMode();
        else if (typeof opts.onCancelMoveMode === 'function') opts.onCancelMoveMode();
        return;
      }
      const onFieldAgents = state.agents.filter((a) => a.onField);
      const outAgents = onFieldAgents.filter((a) => a.status !== 'combat');
      if (outAgents.length === 0) {
        showToast(onFieldAgents.length === 0 ? '代理人均在待命或休整中' : '在场代理人均在交战中', 'warn');
        return;
      }
      // UNIFIED FLOW for ALL 4 cards (行动 / 战备 / 守御 / 撤退): Click card -> Silky Select -> Confirm!
      state.activeOperation = opId;
      state.moveStep = 1;
      if (state.liveMode) {
        if (typeof opts.onStartOpMode === 'function') opts.onStartOpMode(opId);
        else if (typeof opts.onStartMoveMode === 'function') opts.onStartMoveMode(opId);
      } else {
        syncSelectedByRadius();
      }
    }

    function handleFacilityPurchase(item) {
      if (typeof opts.onFacilityPurchase === 'function') {
        opts.onFacilityPurchase(state.activeFacilityId, item, state.selectedAgentId);
        return;
      }
      const pf = state.factions[0];
      if (pf.funds < item.costFunds || pf.pureEnergy < item.costEnergy) {
        showToast('资金或纯能不足', 'warn');
        return;
      }
      if (item.effect === 'recruit' && state.agents.length >= 20) {
        showToast('编组已满 20 名', 'warn');
        return;
      }
      pf.funds -= item.costFunds;
      pf.pureEnergy -= item.costEnergy;

      if (item.effect === 'energy') {
        pf.pureEnergy += item.amount;
        for (let i = 0; i < state.agents.length; i += 1) {
          if (state.agents[i].onField) state.agents[i].energy = Math.min(state.agents[i].maxEnergy, state.agents[i].energy + 25);
        }
        showToast(`黑市补给：纯能储备 +${item.amount}`, 'safe');
      } else if (item.effect === 'recruit') {
        const tpl = RECRUIT_TEMPLATES[state.recruitCursor % RECRUIT_TEMPLATES.length];
        state.recruitCursor += 1;
        const id = `ag_${state.agents.length + 1}`;
        state.agents.push({
          id, emblem: tpl.emblem, name: tpl.name, weapon: tpl.weapon,
          onField: true, status: 'idle', zoneId: null, level: 12,
          hp: tpl.maxHp, maxHp: tpl.maxHp, hpVisual: tpl.maxHp,
          bal: tpl.maxBal, maxBal: tpl.maxBal, balanceVisual: tpl.maxBal,
          energy: tpl.maxEnergy, maxEnergy: tpl.maxEnergy,
          usesAmmo: tpl.usesAmmo, ammo: tpl.maxAmmo, maxAmmo: tpl.maxAmmo,
          ready: [1, 1, 0.5], statuses: [1, 3], deck: { slotQ: drawWeightedSkill(), slotE: drawWeightedSkill(), nextGhost: drawWeightedSkill(), flashQ: 0, flashE: 0 },
          staggered: false, redeployRemain: 0, redeployTotal: 0, medicalUsed: false,
        });
        pf.activeAgents = state.agents.filter((a) => a.onField).length;
        showToast(`新代理人 ${tpl.name} 已入列 (${state.agents.length}/20)`, 'safe');
      } else if (item.effect === 'ammo') {
        for (let i = 0; i < state.agents.length; i += 1) {
          if (state.agents[i].usesAmmo) state.agents[i].ammo = state.agents[i].maxAmmo;
        }
        showToast('全队火器弹药已补满', 'safe');
      } else if (item.effect === 'medicalAll') {
        for (let i = 0; i < state.agents.length; i += 1) {
          if (!state.agents[i].onField) {
            state.agents[i].redeployRemain = Math.max(0.5, state.agents[i].redeployRemain * 0.4);
            state.agents[i].medicalUsed = true;
          }
        }
        showToast('场下代理人整备冷却缩减 60%', 'safe');
      } else if (item.effect === 'healSquad') {
        for (let i = 0; i < state.agents.length; i += 1) {
          const a = state.agents[i];
          if (a.onField) {
            a.hp = Math.min(a.maxHp, a.hp + item.amount);
            a.energy = Math.min(a.maxEnergy, a.energy + 20);
          }
        }
        showToast(`场上全员生命 +${item.amount} · 纯能 +20`, 'safe');
      } else if (item.effect === 'levelUp') {
        const t = state.agents.find((a) => a.id === state.selectedAgentId) || state.agents[0];
        t.level += 1;
        showToast(`${t.name} 晋升至 LV.${t.level}`, 'safe');
      } else if (item.effect === 'unlockTactic') {
        state.tacticRules.push({ id: `r_${ruleSeq++}`, enabled: true, condIndex: 1, actionIndex: 1 });
        showToast('已解锁新战术规则至编程库', 'safe');
      } else {
        showToast(`已执行：${item.name}`, 'safe');
      }
    }

    function handleHitClick(hit) {
      if (!hit) {
        if (state.selectedFactionId) { state.selectedFactionId = null; return true; }
        if (state.activeOperation && !state.activeOverlay && !state.liveMode) {
          const opId = state.activeOperation;
          if (opId === 'deploy' && state.deployingAgentId) {
            const dep = state.agents.find((a) => a.id === state.deployingAgentId);
            if (dep) {
              dep.onField = true;
              dep.status = 'idle';
              dep.redeployRemain = 0;
              dep.redeployReady = false;
              dep.medicalUsed = false;
              showToast(`${dep.name} 已部署入场`, 'safe');
            }
            state.activeOperation = null;
            state.deployingAgentId = null;
            state.moveStep = 0;
            return true;
          }
          const ids = state.selectedOutOfCombatIds.slice();
          if (state.moveStep === 1) {
            if (ids.length === 0) {
              showToast('圈内暂无待命代理人', 'warn');
              return true;
            }
            if (opId === 'prepare') {
              for (let i = 0; i < state.agents.length; i += 1) {
                if (ids.indexOf(state.agents[i].id) >= 0) state.agents[i].status = 'prepared';
              }
              if (typeof opts.onOperation === 'function') opts.onOperation('prepare', ids);
              state.activeOperation = null; state.moveStep = 0;
              showToast(`战备 · ${ids.length}人`, 'safe');
              return true;
            }
            if (opId === 'retreat') {
              for (let i = 0; i < state.agents.length; i += 1) {
                const a = state.agents[i];
                if (ids.indexOf(a.id) >= 0) {
                  a.onField = false;
                  a.status = 'redeploy';
                  a.redeployTotal = 8.0;
                  a.redeployRemain = 8.0;
                  a.redeployReady = false;
                  a.medicalUsed = false;
                }
              }
              if (typeof opts.onOperation === 'function') opts.onOperation('retreat', ids);
              state.activeOperation = null; state.moveStep = 0;
              showToast(`撤退 · ${ids.length}人`, 'safe');
              return true;
            }
            if (opId === 'guard') {
              for (let i = 0; i < state.agents.length; i += 1) {
                if (ids.indexOf(state.agents[i].id) >= 0) state.agents[i].status = 'guard';
              }
              if (typeof opts.onOperation === 'function') opts.onOperation('guard', ids, {});
              state.activeOperation = null; state.moveStep = 0;
              showToast(`守御 · ${ids.length}人就地固守`, 'safe');
              return true;
            }
            if (opId === 'move') {
              state.moveStep = 2;
              return true;
            }
          } else if (state.moveStep === 2) {
            if (opId === 'move') {
              if (typeof opts.onOperation === 'function') opts.onOperation('move', ids, { x: state.pointerX, y: state.pointerY });
              state.activeOperation = null; state.moveStep = 0;
              showToast(`已派遣 ${ids.length} 名代理人前往指定坐标`, 'safe');
              return true;
            }
            if (opId === 'guard') {
              for (let i = 0; i < state.agents.length; i += 1) {
                if (ids.indexOf(state.agents[i].id) >= 0) state.agents[i].status = 'guard';
              }
              if (typeof opts.onOperation === 'function') opts.onOperation('guard', ids, { x: state.pointerX, y: state.pointerY });
              state.activeOperation = null; state.moveStep = 0;
              showToast(`守御 · ${ids.length}人进驻防御点`, 'safe');
              return true;
            }
          }
        }
        return false;
      }

      switch (hit.kind) {
        case 'clock':
          if (state.liveMode) {
            if (typeof opts.onDayPhase === 'function') opts.onDayPhase((state.dayPhaseIndex + 1) % DAY_PHASES.length);
          } else {
            state.dayPhaseIndex = (state.dayPhaseIndex + 1) % DAY_PHASES.length;
            if (typeof opts.onDayPhase === 'function') opts.onDayPhase(state.dayPhaseIndex);
          }
          break;
        case 'myStatus':
          state.commandPopoverOpen = !state.commandPopoverOpen;
          break;
        case 'minimapSurface': {
          const wpt = L.minimapToWorld(state.pointerX, state.pointerY, currentLayout.minimapMapRect);
          if (typeof opts.onMinimapJump === 'function') opts.onMinimapJump(wpt.x, wpt.z);
          else showToast(`视角跳转 (${Math.round(wpt.x)}, ${Math.round(wpt.z)})`, 'info');
          break;
        }
        case 'mapBuilding': {
          const b = hit.building;
          state.selectedBuildingId = b.id;
          state.selectedFloorIndex = -1;
          state.commandPopoverOpen = false;
          if (typeof opts.onSelectBuilding === 'function') opts.onSelectBuilding(b);
          else showToast(`聚焦 ${b.name} (${b.floors || 3}层)`, 'info');
          break;
        }
        case 'enterBuildingFacility': {
          const b = hit.building;
          if (b && (b.kind === 'blackmarket' || b.kind === 'workshop' || b.kind === 'shop' || b.kind === 'training')) {
            state.selectedBuildingId = b.id;
            state.activeFacilityId = b.kind;
            state.activeOverlay = 'facility';
            state.commandPopoverOpen = false;
            state.activeOperation = null;
            state.moveStep = 0;
          }
          break;
        }
        case 'selectFloor':
          state.selectedFloorIndex = hit.floorIndex;
          if (typeof opts.onSelectFloor === 'function') opts.onSelectFloor(state.selectedBuildingId, hit.floorIndex);
          else showToast(hit.floorIndex < 0 ? '恢复楼宇完整外观' : `剖切查看 ${hit.floorIndex + 1}F`, 'info');
          break;
        case 'toggleMissions':
          state.missionsOpen = !state.missionsOpen;
          break;
        case 'focusMission': {
          const m = hit.mission;
          if (m) {
            if (m.targetBuildingId) state.selectedBuildingId = m.targetBuildingId;
            if (typeof opts.onFocusMission === 'function') opts.onFocusMission(m);
            else showToast(`定位任务：${m.title}`, 'info');
          }
          break;
        }
        case 'factionClaim':
          state.commandPopoverOpen = false;
          if (typeof opts.onClaimFaction === 'function') opts.onClaimFaction(hit.factionId);
          break;
        case 'factionAi':
          if (typeof opts.onToggleFactionAi === 'function') opts.onToggleFactionAi(hit.factionId);
          break;
        case 'matchSpeed':
          if (typeof opts.onCycleSpeed === 'function') opts.onCycleSpeed();
          break;
        case 'matchPause':
          if (typeof opts.onTogglePause === 'function') opts.onTogglePause();
          break;
        case 'matchInvite':
          if (typeof opts.onCopyInvite === 'function') opts.onCopyInvite();
          break;
        case 'matchRematch':
          state.commandPopoverOpen = false;
          if (typeof opts.onRematch === 'function') opts.onRematch('city');
          break;
        case 'victoryRematch':
          if (typeof opts.onRematch === 'function') opts.onRematch('city');
          break;
        case 'facilityReroll':
          if (typeof opts.onRerollFacility === 'function') opts.onRerollFacility(hit.facilityId);
          break;
        case 'facilityBuy':
          handleFacilityPurchase(hit.item);
          break;
        case 'toggleRoster':
          state.rosterOpen = !state.rosterOpen;
          break;
        case 'roster': {
          const ag = state.agents.find((a) => a.id === hit.agentId);
          if (!ag) break;
          state.selectedAgentId = ag.id;
          if (!ag.onField) {
            const isReadyToDeploy = Boolean(ag.redeployReady || (ag.redeployRemain || 0) <= 0.05);
            if (isReadyToDeploy) {
              // Enter manual 3D map deployment placement mode!
              state.activeOverlay = null;
              state.activeOperation = 'deploy';
              state.deployingAgentId = ag.id;
              state.moveStep = 1;
              if (typeof opts.onStartDeployMode === 'function') {
                opts.onStartDeployMode(ag.id);
              } else if (state.liveMode && typeof opts.onRedeploy === 'function') {
                opts.onRedeploy(ag.id);
              } else {
                showToast(`点击地图部署 ${ag.name}`, 'safe');
              }
            } else if (state.liveMode) {
              if (typeof opts.onTreat === 'function') opts.onTreat(ag.id);
            } else if (!ag.medicalUsed) {
              ag.redeployRemain = Math.max(0.6, ag.redeployRemain * 0.4);
              ag.medicalUsed = true;
              if (typeof opts.onTreat === 'function') opts.onTreat(ag.id);
              showToast(`医疗加速：${ag.name} 整备缩减 60%`, 'safe');
            }
          } else if (state.activeOperation && state.activeOperation !== 'deploy' && state.moveStep === 1 && ag.onField && ag.status !== 'combat') {
            if (state.liveMode && typeof opts.onToggleRosterOpAgent === 'function') {
              opts.onToggleRosterOpAgent(ag.id);
            } else {
              const idx = state.selectedOutOfCombatIds.indexOf(ag.id);
              if (idx >= 0) state.selectedOutOfCombatIds.splice(idx, 1);
              else state.selectedOutOfCombatIds.push(ag.id);
            }
          } else {
            if (ag.zoneId) {
              const zi = state.zones.findIndex((z) => z.id === ag.zoneId);
              if (zi >= 0) selectZoneIndex(zi, false);
            }
            if (typeof opts.onSelectAgent === 'function') opts.onSelectAgent(ag.id);
          }
          break;
        }
        case 'combatTile': {
          state.selectedAgentId = hit.agentId;
          const ag = state.agents.find((a) => a.id === hit.agentId);
          if (ag && ag.zoneId) {
            const zi = state.zones.findIndex((z) => z.id === ag.zoneId);
            if (zi >= 0) selectZoneIndex(zi, false);
          }
          if (typeof opts.onSelectAgent === 'function') opts.onSelectAgent(hit.agentId);
          break;
        }
        case 'castSkill':
          castManualSkill(hit.agentId, hit.slot);
          break;
        case 'operation':
          activateOperation(hit.opId);
          break;
        case 'opConfirm':
          if (state.liveMode && typeof opts.onConfirmOpSelection === 'function') {
            opts.onConfirmOpSelection();
          } else {
            handleHitClick(null);
          }
          break;
        case 'opCancel':
          state.activeOperation = null;
          state.deployingAgentId = null;
          state.moveStep = 0;
          if (typeof opts.onCancelOpMode === 'function') opts.onCancelOpMode();
          else if (typeof opts.onCancelMoveMode === 'function') opts.onCancelMoveMode();
          break;
        case 'moveTarget':
          if (typeof opts.onOperation === 'function') opts.onOperation('move', state.selectedOutOfCombatIds, hit.target);
          state.activeOperation = null;
          state.moveStep = 0;
          showToast(`行动下达：${state.selectedOutOfCombatIds.length} 名代理人 → ${hit.target.label}`, 'safe');
          break;
        case 'zonePrev':
          if (state.zones.length > 0) {
            const nextIdx = (state.activeZoneIndex - 1 + state.zones.length) % state.zones.length;
            selectZoneIndex(nextIdx, true);
          }
          break;
        case 'zoneNext':
          if (state.zones.length > 0) {
            const nextIdx = (state.activeZoneIndex + 1) % state.zones.length;
            selectZoneIndex(nextIdx, true);
          }
          break;
        case 'zoneTab': {
          selectZoneIndex(hit.index, true);
          break;
        }
        case 'tactic': {
          const z = state.zones[state.activeZoneIndex];
          if (z) {
            z.tactic = hit.mode;
            if (typeof opts.onZoneTactic === 'function') opts.onZoneTactic(z.id, hit.mode);
            const lbl = hit.mode === 'press' ? '强压' : (hit.mode === 'hold' ? '持衡' : '撤离');
            showToast(`${z.code} ${z.name} 切换 [${lbl}]`, 'info');
          }
          break;
        }
        case 'openTacticEditor':
          state.selectedFactionId = null;
          state.activeOperation = null;
          state.activeOverlay = state.activeOverlay === 'tacticEditor' ? null : 'tacticEditor';
          break;
        case 'ruleToggle': {
          const r = state.tacticRules.find((x) => x.id === hit.ruleId);
          if (r) r.enabled = !r.enabled;
          break;
        }
        case 'ruleCond': {
          const r = state.tacticRules.find((x) => x.id === hit.ruleId);
          if (r) r.condIndex = (r.condIndex + 1) % TACTIC_CONDITIONS.length;
          break;
        }
        case 'ruleAct': {
          const r = state.tacticRules.find((x) => x.id === hit.ruleId);
          if (r) r.actionIndex = (r.actionIndex + 1) % TACTIC_ACTIONS.length;
          break;
        }
        case 'ruleDel':
          state.tacticRules = state.tacticRules.filter((x) => x.id !== hit.ruleId);
          break;
        case 'ruleAdd':
          if (state.tacticRules.length < 4) {
            state.tacticRules.push({ id: `r_${ruleSeq++}`, enabled: true, condIndex: state.tacticRules.length % TACTIC_CONDITIONS.length, actionIndex: 0 });
          }
          break;
        case 'ruleSave':
          state.activeOverlay = null;
          if (typeof opts.onSaveTactics === 'function') opts.onSaveTactics(state.tacticRules);
          showToast(`已应用 ${state.tacticRules.filter((r) => r.enabled).length} 条战区战术规则`, 'safe');
          break;
        case 'overlayClose':
          state.activeOverlay = null;
          break;
        default:
          break;
      }
      return true;
    }

    function getCanvasCoords(evt) {
      const rect = canvas.getBoundingClientRect();
      return { x: evt.clientX - rect.left, y: evt.clientY - rect.top };
    }

    function isModalBlocking() {
      return Boolean(state.activeOverlay || (state.matchState && state.matchState.status === 'victory'));
    }

    function updateHoverState(pt) {
      state.pointerX = pt.x;
      state.pointerY = pt.y;
      const hit = L.hitTest(currentLayout, pt.x, pt.y);
      state.hoveredHitId = hit ? hit.id : null;

      let hovCombatId = null;
      let hovAnchor = null;
      for (let i = 0; i < currentLayout.combatSlots.length; i += 1) {
        const s = currentLayout.combatSlots[i];
        if (!s.agent) continue;
        const tr = s.rect;
        if (pt.x >= tr.x && pt.x <= tr.x + tr.w && pt.y >= tr.y && pt.y <= tr.y + tr.h) {
          hovCombatId = s.agent.id;
          hovAnchor = { agentId: s.agent.id, x: tr.x + tr.w * 0.5, y: tr.y, source: 'combat' };
          break;
        }
      }
      state.hoveredCombatAgentId = hovCombatId;
      let hovAgentId = hovCombatId;
      if (!hovAgentId && hit && hit.kind === 'roster') {
        hovAgentId = hit.agentId;
        for (let i = 0; i < currentLayout.rosterSlots.length; i += 1) {
          const rs = currentLayout.rosterSlots[i];
          if (rs.agent && rs.agent.id === hit.agentId) {
            hovAnchor = {
              agentId: hit.agentId,
              x: rs.rect.x + rs.rect.w,
              y: rs.rect.y + rs.rect.h * 0.5,
              source: 'roster',
            };
            break;
          }
        }
      }
      state.hoveredAgentId = hovAgentId || externalHoveredAgentId || null;
      const sig = hovAgentId
        ? `${hovAgentId}|${hovAnchor ? `${hovAnchor.source}:${Math.round(hovAnchor.x)}:${Math.round(hovAnchor.y)}` : ''}`
        : '';
      if (sig !== lastNotifiedHoverSig) {
        lastNotifiedHoverSig = sig;
        if (typeof opts.onHoverAgent === 'function') opts.onHoverAgent(hovAgentId, hovAnchor);
      }
      return hit;
    }

    if (state.liveMode) {
      canvas.addEventListener('pointermove', (evt) => {
        const pt = getCanvasCoords(evt);
        const hit = updateHoverState(pt);
        if (stageDragPointerId !== null && !isModalBlocking()) {
          if (typeof opts.onStagePointer === 'function') opts.onStagePointer('pointermove', evt);
          canvas.style.cursor = typeof opts.getStageCursor === 'function' ? opts.getStageCursor() : 'grabbing';
          return;
        }
        if (!hit && !isModalBlocking()) {
          if (typeof opts.onStagePointer === 'function') opts.onStagePointer('pointermove', evt);
          canvas.style.cursor = state.activeOperation
            ? 'crosshair'
            : (typeof opts.getStageCursor === 'function' ? opts.getStageCursor() : 'grab');
        } else {
          canvas.style.cursor = hit ? 'pointer' : 'default';
        }
      });

      canvas.addEventListener('pointerdown', (evt) => {
        const pt = getCanvasCoords(evt);
        const hit = updateHoverState(pt);
        if (isModalBlocking()) {
          if (evt.button === 0 && hit) handleHitClick(hit);
          return;
        }
        if (hit) {
          if (evt.button === 0) handleHitClick(hit);
          return;
        }
        if (state.selectedFactionId && evt.button === 0) {
          state.selectedFactionId = null;
        }
        stageDragPointerId = evt.pointerId;
        if (typeof opts.onStagePointer === 'function') opts.onStagePointer('pointerdown', evt);
      });

      canvas.addEventListener('pointerup', (evt) => {
        if (stageDragPointerId !== null) {
          stageDragPointerId = null;
          if (typeof opts.onStagePointer === 'function') opts.onStagePointer('pointerup', evt);
        }
      });

      canvas.addEventListener('pointercancel', (evt) => {
        if (stageDragPointerId !== null) {
          stageDragPointerId = null;
          if (typeof opts.onStagePointer === 'function') opts.onStagePointer('pointercancel', evt);
        }
      });

      canvas.addEventListener('dblclick', (evt) => {
        const pt = getCanvasCoords(evt);
        const hit = L.hitTest(currentLayout, pt.x, pt.y);
        if (!hit && !isModalBlocking() && typeof opts.onStagePointer === 'function') {
          opts.onStagePointer('dblclick', evt);
        }
      });

      canvas.addEventListener('contextmenu', (evt) => {
        evt.preventDefault();
        const pt = getCanvasCoords(evt);
        const hit = L.hitTest(currentLayout, pt.x, pt.y);
        if (!hit && !isModalBlocking() && typeof opts.onStagePointer === 'function') {
          opts.onStagePointer('contextmenu', evt);
        }
      });

      canvas.addEventListener('wheel', (evt) => {
        const pt = getCanvasCoords(evt);
        const tr = currentLayout.tacticRect;
        if (tr && !isModalBlocking() && pt.x >= tr.x && pt.x <= tr.x + tr.w && pt.y >= tr.y && pt.y <= tr.y + tr.h && state.zones.length > 1) {
          evt.preventDefault();
          const step = evt.deltaY > 0 ? 1 : -1;
          selectZoneIndex((state.activeZoneIndex + step + state.zones.length) % state.zones.length, true);
          return;
        }
        const hit = L.hitTest(currentLayout, pt.x, pt.y);
        if (!hit && !isModalBlocking() && typeof opts.onStagePointer === 'function') {
          evt.preventDefault();
          opts.onStagePointer('wheel', evt);
        }
      }, { passive: false });
    } else {
      canvas.addEventListener('mousemove', (evt) => {
        const pt = getCanvasCoords(evt);
        const hit = updateHoverState(pt);
        canvas.style.cursor = hit ? 'pointer' : (state.activeOperation ? 'crosshair' : 'default');
      });

      canvas.addEventListener('mousedown', (evt) => {
        if (evt.button === 2) {
          state.activeOperation = null;
          state.deployingAgentId = null;
          state.moveStep = 0;
          state.selectedFactionId = null;
          return;
        }
        if (evt.button !== 0) return;
        const pt = getCanvasCoords(evt);
        const hit = L.hitTest(currentLayout, pt.x, pt.y);
        handleHitClick(hit);
      });

      canvas.addEventListener('contextmenu', (evt) => evt.preventDefault());

      canvas.addEventListener('wheel', (evt) => {
        const pt = getCanvasCoords(evt);
        const tr = currentLayout.tacticRect;
        if (tr && !state.activeOverlay && pt.x >= tr.x && pt.x <= tr.x + tr.w && pt.y >= tr.y && pt.y <= tr.y + tr.h && state.zones.length > 1) {
          evt.preventDefault();
          const step = evt.deltaY > 0 ? 1 : -1;
          selectZoneIndex((state.activeZoneIndex + step + state.zones.length) % state.zones.length, false);
          return;
        }
        if (state.activeOperation && state.activeOperation !== 'deploy' && state.moveStep === 1 && !state.activeOverlay) {
          evt.preventDefault();
          const scale = evt.deltaY < 0 ? 1.15 : 0.87;
          state.radialRadiusMeters = Math.max(1.4, Math.min(22, Math.round(state.radialRadiusMeters * scale * 10) / 10));
          syncSelectedByRadius();
        }
      }, { passive: false });
    }

    window.addEventListener('keydown', (evt) => {
      const tag = evt.target && evt.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const key = evt.key.toLowerCase();
      if (key === 'tab') {
        evt.preventDefault();
        state.rosterOpen = !state.rosterOpen;
        return;
      }
      if (key === 'escape') {
        state.activeOverlay = null;
        state.activeOperation = null;
        state.deployingAgentId = null;
        state.moveStep = 0;
        state.commandPopoverOpen = false;
        if (typeof opts.onCancelOpMode === 'function') opts.onCancelOpMode();
        else if (typeof opts.onCancelMoveMode === 'function') opts.onCancelMoveMode();
        return;
      }
      if (key === 'enter' && state.activeOperation && state.activeOperation !== 'deploy' && state.moveStep === 1 && !state.activeOverlay) {
        evt.preventDefault();
        if (state.liveMode && typeof opts.onConfirmOpSelection === 'function') {
          opts.onConfirmOpSelection();
        } else {
          handleHitClick(null);
        }
        return;
      }
      if (opts.externalHotkeys) {
        return;
      }
      if (key === ' ' && state.activeOperation && state.activeOperation !== 'deploy' && state.moveStep === 1 && !state.activeOverlay) {
        evt.preventDefault();
        handleHitClick(null);
        return;
      }
      if (key === 'q' || key === 'e') {
        if (state.hoveredCombatAgentId) {
          castManualSkill(state.hoveredCombatAgentId, key.toUpperCase());
        }
        return;
      }
      if (key === '1') activateOperation('move');
      else if (key === '2') activateOperation('prepare');
      else if (key === '3') activateOperation('guard');
      else if (key === '4') activateOperation('retreat');
    });

    window.addEventListener('resize', resizeCanvas);

    function stepAnimation(dt) {
      const lerpSnap = state.reducedMotion ? 1 : Math.min(1, dt * MOTION.snap);
      const lerpSmooth = state.reducedMotion ? 1 : Math.min(1, dt * MOTION.smooth);
      const lerpBar = state.reducedMotion ? 1 : Math.min(1, dt * MOTION.bar);
      state.animClock = (state.animClock || 0) + dt;

      const targetRosterSlide = state.rosterOpen ? 1 : 0;
      state.rosterSlideVisual += (targetRosterSlide - state.rosterSlideVisual) * lerpSmooth;
      const targetRadPx = 30 + ((Math.max(1.4, state.radialRadiusMeters) - 1.4) / 20.6) * 118;
      state.radialRadiusVisualPx += (targetRadPx - state.radialRadiusVisualPx) * lerpSnap;

      // Tactile HUD spring transitions (operation cards, banners, popovers, modals)
      const opIds = ['move', 'prepare', 'guard', 'retreat'];
      if (!Array.isArray(state.opCardLift) || state.opCardLift.length !== 4) state.opCardLift = [0, 0, 0, 0];
      for (let i = 0; i < 4; i += 1) {
        const isAct = state.activeOperation === opIds[i];
        const isHov = state.hoveredHitId === `op:${opIds[i]}`;
        const targetLift = isAct ? 9 : (isHov ? 5 : 0);
        state.opCardLift[i] += (targetLift - state.opCardLift[i]) * lerpSnap;
      }
      const targetOvT = state.activeOverlay ? 1 : 0;
      state.overlayAnimT = (state.overlayAnimT || 0) + (targetOvT - (state.overlayAnimT || 0)) * lerpSnap;
      const targetPopT = state.commandPopoverOpen ? 1 : 0;
      state.popoverAnimT = (state.popoverAnimT || 0) + (targetPopT - (state.popoverAnimT || 0)) * lerpSnap;
      const targetBanT = state.activeOperation ? 1 : 0;
      state.opBannerAnimT = (state.opBannerAnimT || 0) + (targetBanT - (state.opBannerAnimT || 0)) * lerpSnap;

      for (let i = 0; i < state.agents.length; i += 1) {
        const a = state.agents[i];
        a.hpVisual += (a.hp - a.hpVisual) * lerpBar;
        a.balanceVisual += (a.bal - a.balanceVisual) * lerpBar;
        if (a.deck) {
          if (a.deck.flashQ > 0) a.deck.flashQ = Math.max(0, a.deck.flashQ - dt * 3.8);
          if (a.deck.flashE > 0) a.deck.flashE = Math.max(0, a.deck.flashE - dt * 3.8);
        }
        if (!state.liveMode && !a.onField && a.redeployRemain > 0) {
          a.redeployRemain = Math.max(0, a.redeployRemain - dt);
          if (a.redeployRemain <= 0) {
            a.redeployReady = true;
            a.status = 'deploy_ready';
            showToast(`${a.name} 整备完成，点击名册部署入场`, 'safe');
          }
        }
      }
      if (state.toastRemainSec > 0) state.toastRemainSec = Math.max(0, state.toastRemainSec - dt);
    }

    function syncFromServer(snapshot, meta) {
      if (!snapshot) return;
      if (meta && meta.myFactionId !== undefined) state.myFactionId = meta.myFactionId;
      if (meta && meta.connected !== undefined) state.connected = Boolean(meta.connected);
      if (snapshot.timeSpeed != null) state.timeSpeed = snapshot.timeSpeed;
      if (snapshot.paused != null) state.paused = Boolean(snapshot.paused);
      if (snapshot.mode) state.gameMode = snapshot.mode;
      if (snapshot.matchState) state.matchState = snapshot.matchState;

      // Sync Day/Night display
      if (snapshot.dayNight || typeof snapshot.timeOfDay === 'number') {
        const hr = typeof snapshot.timeOfDay === 'number' ? (((snapshot.timeOfDay % 24) + 24) % 24) : 10.5;
        const hh = String(Math.floor(hr)).padStart(2, '0');
        const mm = String(Math.floor((hr - Math.floor(hr)) * 60)).padStart(2, '0');
        const computedPid = hr >= 5 && hr < 8 ? 'dawn' : (hr >= 8 && hr < 17 ? 'day' : (hr >= 17 && hr < 19.5 ? 'dusk' : 'night'));
        const pid = (snapshot.dayNight && (snapshot.dayNight.phaseId || snapshot.dayNight.phase)) || computedPid;
        const lbl = (snapshot.dayNight && snapshot.dayNight.label) || (pid === 'dawn' ? '黎明' : (pid === 'day' ? '白天' : (pid === 'dusk' ? '黄昏' : '夜晚')));
        const clockText = (snapshot.dayNight && snapshot.dayNight.clockText) || `${hh}:${mm}`;
        state.liveDayNight = { phaseId: pid, label: lbl, clockText, isNight: pid === 'night' };
        const pIdx = DAY_PHASES.findIndex((p) => p.id === pid);
        if (pIdx >= 0) state.dayPhaseIndex = pIdx;
      }

      // Sync Factions (keep Constructivist palette colors by faction id!)
      const paletteById = {
        f1: { color: ns.TOKENS.COLOR.factionBlue, soft: ns.TOKENS.COLOR.factionBlueTint },
        f2: { color: ns.TOKENS.COLOR.factionRed, soft: ns.TOKENS.COLOR.factionRedTint },
        f3: { color: ns.TOKENS.COLOR.factionAmber, soft: ns.TOKENS.COLOR.factionAmberTint },
        f4: { color: ns.TOKENS.COLOR.factionJade, soft: ns.TOKENS.COLOR.factionJadeTint },
      };
      if (Array.isArray(snapshot.factions) && snapshot.factions.length > 0) {
        state.factions = snapshot.factions.map((sf) => {
          const pal = paletteById[sf.id] || paletteById.f1;
          return {
            id: sf.id,
            name: sf.name,
            isPlayer: sf.id === state.myFactionId,
            isAi: Boolean(sf.isAi),
            color: pal.color,
            soft: pal.soft,
            buildings: sf.buildingsOwned ?? 0,
            funds: sf.credits ?? 0,
            pureEnergy: sf.pureEnergyReserve ?? 0,
            score: sf.score ?? 0,
            activeAgents: sf.activeAgents ?? 0,
            totalAgents: sf.totalAgents ?? sf.activeAgents ?? 0,
          };
        });
      }

      const myServerFac = Array.isArray(snapshot.factions)
        ? (snapshot.factions.find((f) => f.id === state.myFactionId) || snapshot.factions[0])
        : null;
      if (myServerFac) {
        state.opCardsState = myServerFac.opCards || null;
        state.facilityOffers = myServerFac.facilityOffers || null;
        if (typeof myServerFac.rerollCost === 'number') state.rerollCost = myServerFac.rerollCost;
        if (Array.isArray(myServerFac.missions) && myServerFac.missions.length > 0) {
          state.missions = myServerFac.missions;
        }
      }

      // Sync Physical Buildings on Minimap
      if (Array.isArray(snapshot.buildings) && snapshot.buildings.length > 0) {
        state.mapBuildings = snapshot.buildings.map((sb) => {
          const facs = Array.isArray(sb.facilities) ? sb.facilities : [];
          let kind = sb.facilityKind || 'control';
          if (!sb.facilityKind) {
            if (facs.includes('room_blackmarket')) kind = 'blackmarket';
            else if (facs.includes('room_workshop')) kind = 'workshop';
            else if (facs.includes('room_training')) kind = 'training';
            else if (facs.includes('room_shop')) kind = 'shop';
            else if (facs.includes('room_clinic')) kind = 'clinic';
          }
          return {
            id: sb.id,
            name: sb.name,
            kind,
            x: sb.x,
            z: sb.z,
            w: sb.width || 14,
            d: sb.depth || 12,
            floors: sb.floors || 3,
            owner: sb.ownerFactionId || null,
            captureProgress: sb.captureProgress || 0,
            presentFactions: sb.presentFactions || [],
          };
        });
      }

      // Sync Friendly Agents into 2x10 Roster & 5x3 Combat Matrix
      const focusFactionId = state.myFactionId || (myServerFac && myServerFac.id) || 'f1';
      const rawAgents = Array.isArray(snapshot.agents) ? snapshot.agents : [];
      const rawAgentNameById = new Map();
      for (let i = 0; i < rawAgents.length; i += 1) {
        if (rawAgents[i] && rawAgents[i].id != null) {
          rawAgentNameById.set(rawAgents[i].id, rawAgents[i].name || String(rawAgents[i].id));
        }
      }
      const myAgents = rawAgents.filter((a) => (a.factionId || a.team) === focusFactionId);
      const usedEmblems = new Set();
      let nextExtraEmblem = 6;
      state.agents = myAgents.map((sa, idx) => {
        const prev = prevAgentsVisual.get(sa.id);
        const onField = Boolean(sa.alive && !sa.retreated);
        const redeployRemain = (sa.redeployRemainingMs || 0) / 1000;
        const redeployReady = !onField && Boolean(sa.redeployReady || redeployRemain <= 0.05);
        let status = 'idle';
        if (!onField) status = redeployReady ? 'deploy_ready' : 'redeploy';
        else if (sa.inCombat) status = 'combat';
        else if (sa.guarding) status = 'guard';
        else if (sa.prepared) status = 'prepared';

        let emblemId = ARCHETYPE_EMBLEM[sa.archetypeId] || 1;
        if (!usedEmblems.has(emblemId)) {
          usedEmblems.add(emblemId);
        } else {
          while (usedEmblems.has(nextExtraEmblem) && nextExtraEmblem <= 20) nextExtraEmblem += 1;
          emblemId = nextExtraEmblem <= 20 ? nextExtraEmblem : ((idx % 20) + 1);
          usedEmblems.add(emblemId);
          nextExtraEmblem += 1;
        }

        const statuses = [];
        if (sa.statuses) {
          for (let i = 0; i < STATUS_KEY_TO_CELL.length; i += 1) {
            const [key, cellIdx] = STATUS_KEY_TO_CELL[i];
            if ((sa.statuses[key] || 0) > 0) statuses.push(cellIdx);
          }
        }
        if (sa.prepared) statuses.push(4);
        if (sa.guarding) statuses.push(11);
        if (Array.isArray(sa.chips) && sa.chips.length > 0) statuses.push(12);

        const hand0 = sa.hand && sa.hand[0];
        const hand1 = sa.hand && sa.hand[1];
        const maxE = Math.max(1, sa.maxPureEnergy || 100);
        const eRatio = (sa.pureEnergy || 0) / maxE;
        const deck = {
          slotQ: mapServerSkill(hand0, sa.archetypeId),
          slotE: mapServerSkill(hand1, sa.archetypeId),
          nextGhost: mapServerSkill(sa.nextSkill, sa.archetypeId),
          flashQ: prev ? prev.flashQ : 0,
          flashE: prev ? prev.flashE : 0,
        };

        const mapped = {
          id: sa.id,
          emblem: emblemId,
          squadIndex: idx + 1,
          name: sa.name,
          weapon: sa.weaponName || '武器',
          onField,
          status,
          worldX: sa.x,
          worldZ: sa.z,
          zoneId: sa.zoneId || null,
          targetAgentId: sa.targetAgentId || null,
          targetAgentName: sa.targetAgentId ? (rawAgentNameById.get(sa.targetAgentId) || null) : null,
          level: sa.level || 12,
          hp: Math.max(0, sa.hp || 0),
          maxHp: Math.max(1, sa.maxHp || 100),
          hpVisual: prev ? prev.hpVisual : Math.max(0, sa.hp || 0),
          bal: Math.max(0, sa.balance || 0),
          maxBal: Math.max(1, sa.maxBalance || 100),
          balanceVisual: prev ? prev.balanceVisual : Math.max(0, sa.balance || 0),
          energy: Math.max(0, sa.pureEnergy || 0),
          maxEnergy: maxE,
          usesAmmo: (sa.maxAmmo || 0) > 0,
          ammo: Math.max(0, sa.ammo || 0),
          maxAmmo: Math.max(0, sa.maxAmmo || 0),
          ready: [
            hand0 && hand0.usable ? 1 : Math.min(0.95, eRatio * 1.4),
            hand1 && hand1.usable ? 1 : Math.min(0.95, eRatio * 1.1),
            Math.min(1, eRatio),
          ],
          statuses: statuses.slice(0, 12),
          deck,
          queuedSlot: sa.queuedSlot ?? null,
          combatPhase: sa.combatPhase || (sa.inCombat ? 'ready' : 'resting'),
          phaseRemainMs: Number(sa.phaseRemainMs) || 0,
          phaseTotalMs: Number(sa.phaseTotalMs) || 0,
          round: Number(sa.round) || 1,
          actionRemaining: typeof sa.actionRemaining === 'number' ? sa.actionRemaining : 3,
          actionCapacity: typeof sa.actionCapacity === 'number' ? sa.actionCapacity : 3,
          staggered: Boolean(sa.staggered),
          redeployReady,
          redeployRemain,
          redeployTotal: (sa.redeployTotalMs || 18000) / 1000,
          medicalUsed: false,
        };
        prevAgentsVisual.set(sa.id, { hpVisual: mapped.hpVisual, balanceVisual: mapped.balanceVisual, flashQ: deck.flashQ, flashE: deck.flashE });
        return mapped;
      });

      if (!state.selectedAgentId || !state.agents.some((a) => a.id === state.selectedAgentId)) {
        state.selectedAgentId = state.agents[0] ? state.agents[0].id : null;
      }

      // Sync Engagement Zones (UNLIMITED dynamic zones Z1..ZN; fallback to global faction tactic when idle)
      const prevActiveZoneId = state.zones[state.activeZoneIndex] && state.zones[state.activeZoneIndex].id;
      const serverZones = Array.isArray(snapshot.zones) ? snapshot.zones : [];
      if (serverZones.length > 0) {
        state.zones = serverZones.map((z, idx) => ({
          id: z.id,
          code: z.code || `Z${idx + 1}`,
          name: (z.label || '交战区').replace(/交战区$/, ''),
          tactic: (z.tacticsByFaction && z.tacticsByFaction[focusFactionId]) || z.tactic || (myServerFac && myServerFac.tactic) || 'hold',
          x: z.x,
          z: z.z,
          radius: z.radius,
        }));
        const preservedIdx = prevActiveZoneId ? state.zones.findIndex((z) => z.id === prevActiveZoneId) : -1;
        state.activeZoneIndex = preservedIdx >= 0 ? preservedIdx : Math.min(state.activeZoneIndex, state.zones.length - 1);
      } else {
        state.zones = [{
          id: '__global__',
          code: '全局',
          name: '默认',
          tactic: (myServerFac && myServerFac.tactic) || 'hold',
          x: 0,
          z: 0,
        }];
        state.activeZoneIndex = 0;
        state.zoneWindowStart = 0;
      }
    }

    function frame(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTimestamp) / 1000));
      lastTimestamp = now;
      stepAnimation(dt);
      // Persist interpolated values back to prevAgentsVisual for live sync continuity
      for (let i = 0; i < state.agents.length; i += 1) {
        const a = state.agents[i];
        prevAgentsVisual.set(a.id, {
          hpVisual: a.hpVisual,
          balanceVisual: a.balanceVisual,
          flashQ: a.deck ? a.deck.flashQ : 0,
          flashE: a.deck ? a.deck.flashE : 0,
        });
      }
      currentLayout = L.computeLayout(viewW, viewH, state);
      R.renderAll(ctx, currentLayout, state);
      rafId = requestAnimationFrame(frame);
    }

    resizeCanvas();
    rafId = requestAnimationFrame(frame);

    return {
      state,
      syncFromServer,
      showToast,
      setSelectedAgent: (id) => { state.selectedAgentId = id; },
      setExternalHoveredAgent: (id) => {
        externalHoveredAgentId = id || null;
        if (!state.hoveredCombatAgentId && !(state.hoveredHitId && state.hoveredHitId.startsWith('roster:'))) {
          state.hoveredAgentId = externalHoveredAgentId;
        }
      },
      setViewpointIndex: (idx) => { state.viewpointIndex = idx; },
      setOpFlowState: (opId, step, radiusMeters, selectedIds) => {
        state.activeOperation = opId || null;
        if (opId !== 'deploy') state.deployingAgentId = null;
        state.moveStep = opId ? (step || 0) : 0;
        if (typeof radiusMeters === 'number') state.radialRadiusMeters = Math.round(radiusMeters * 10) / 10;
        if (Array.isArray(selectedIds)) state.selectedOutOfCombatIds = selectedIds.slice();
      },
      setDeployMode: (agentId) => {
        if (agentId) {
          state.activeOverlay = null;
          state.activeOperation = 'deploy';
          state.deployingAgentId = agentId;
          state.moveStep = 1;
        } else {
          if (state.activeOperation === 'deploy') {
            state.activeOperation = null;
            state.moveStep = 0;
          }
          state.deployingAgentId = null;
        }
      },
      setMoveOverlayState: (active, step, radiusMeters, selectedIds) => {
        state.activeOperation = active ? 'move' : null;
        state.moveStep = active ? step : 0;
        if (typeof radiusMeters === 'number') state.radialRadiusMeters = Math.round(radiusMeters * 10) / 10;
        if (Array.isArray(selectedIds)) state.selectedOutOfCombatIds = selectedIds.slice();
      },
      flashSkill: (agentId, slotIndex) => {
        const ag = state.agents.find((a) => a.id === agentId);
        if (ag && ag.deck) {
          if (slotIndex === 0) ag.deck.flashQ = 1.0;
          else ag.deck.flashE = 1.0;
        }
      },
      getHoveredCombatAgentId: () => state.hoveredCombatAgentId,
      isModalOpen: () => Boolean(state.activeOverlay || (state.matchState && state.matchState.status === 'victory')),
      setSelectedBuildingFloor: (buildingId, floorIndex) => {
        if (buildingId) state.selectedBuildingId = buildingId;
        state.selectedFloorIndex = typeof floorIndex === 'number' ? floorIndex : -1;
      },
      openBuildingFacility: (buildingId) => {
        if (state.activeOverlay === 'facility') {
          state.activeOverlay = null;
          return { ok: true, opened: false, building: null };
        }
        const b = (state.mapBuildings || []).find((x) => x.id === buildingId);
        if (!b || (b.kind !== 'blackmarket' && b.kind !== 'workshop' && b.kind !== 'shop' && b.kind !== 'training')) {
          return { ok: false, opened: false, building: b || null };
        }
        state.selectedBuildingId = b.id;
        state.activeFacilityId = b.kind;
        state.activeOverlay = 'facility';
        state.commandPopoverOpen = false;
        state.activeOperation = null;
        state.deployingAgentId = null;
        state.moveStep = 0;
        return { ok: true, opened: true, building: b };
      },
      getActiveZone: () => state.zones[state.activeZoneIndex] || state.zones[0] || null,
      setActiveZoneById: (zoneId, tactic) => {
        const idx = state.zones.findIndex((z) => z.id === zoneId);
        if (idx >= 0) {
          selectZoneIndex(idx, false);
          if (tactic) state.zones[idx].tactic = tactic;
          return state.zones[idx];
        }
        if (tactic && state.zones[state.activeZoneIndex]) {
          state.zones[state.activeZoneIndex].tactic = tactic;
          return state.zones[state.activeZoneIndex];
        }
        return null;
      },
      hitTest: (x, y) => L.hitTest(currentLayout, x, y),
      destroy: () => cancelAnimationFrame(rafId),
    };
  }

  ns.mount = mount;

  const standaloneCanvas = document.getElementById('epoch-gui-v2-canvas');
  if (standaloneCanvas) {
    const transparent = new URLSearchParams(window.location.search).get('transparent') === '1';
    mount(standaloneCanvas, { transparent });
  }
})(window);

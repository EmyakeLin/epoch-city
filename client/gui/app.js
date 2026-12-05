/**
 * Epoch City — Flat Graphic Canvas GUI Controller, Input Dispatcher & Animation Loop.
 * Handles DPR scaling, hover-to-cast Q/E, wheel radial selection, 2-step move orders,
 * live redeploy countdown + medical speedup, clash simulation, tactic editor, and facilities.
 */
(function initApp(globalScope) {
  'use strict';

  const ns = (globalScope.EpochGUI = globalScope.EpochGUI || {});
  const { MOTION } = ns.TOKENS;
  const {
    DAY_PHASES,
    VIEWPOINT_MODES,
    TACTIC_CONDITIONS,
    TACTIC_ACTIONS,
    drawWeightedSkill,
    rollSimulatedClash,
    createInitialState,
  } = ns.DATA;
  const L = ns.LAYOUT;
  const R = ns.RENDER;

  const canvas = document.getElementById('epoch-gui-canvas');
  const ctx = canvas.getContext('2d');
  const state = createInitialState();

  const mediaReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  state.reducedMotion = Boolean(mediaReduced && mediaReduced.matches);

  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  let currentLayout = L.computeLayout(viewW, viewH, state);
  let lastTimestamp = performance.now();
  let ruleSeq = 4;

  function showToast(text, kind) {
    state.toastText = text;
    state.toastKind = kind || 'info';
    state.toastRemainSec = MOTION.toastSec;
  }

  function resizeCanvas() {
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    viewW = Math.max(1060, window.innerWidth);
    viewH = Math.max(660, window.innerHeight);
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
    const count = state.radialRadiusMeters >= 24 ? candidates.length : (state.radialRadiusMeters >= 15 ? Math.min(2, candidates.length) : 1);
    state.selectedOutOfCombatIds = candidates.slice(0, count).map((a) => a.id);
  }

  function castManualSkill(agentId, slotKey) {
    const ag = state.agents.find((a) => a.id === agentId);
    if (!ag || !ag.deck) return;
    const isQ = slotKey === 'Q';
    const skill = isQ ? ag.deck.slotQ : ag.deck.slotE;

    if (ag.pureEnergy < skill.pureCost) {
      showToast(`${ag.name} 纯能不足 (需 ${skill.pureCost})，请通过设施或补给恢复`, 'warn');
      return;
    }
    if (ag.usesAmmo && ag.ammo < skill.ammoCost) {
      showToast(`${ag.name} 弹药不足 (需 ${skill.ammoCost})，请前往工坊街整备`, 'warn');
      return;
    }

    ag.pureEnergy -= skill.pureCost;
    if (ag.usesAmmo) {
      ag.ammo -= skill.ammoCost;
    }

    // Shift translucent Ghost Next-Skill into the fired slot, draw new 3:2:1 weighted Ghost
    const promoted = Object.assign({}, ag.deck.nextGhost);
    if (isQ) {
      ag.deck.slotQ = promoted;
      ag.deck.flashQ = 1.0;
    } else {
      ag.deck.slotE = promoted;
      ag.deck.flashE = 1.0;
    }
    ag.deck.nextGhost = drawWeightedSkill(ag.archetypeId);

    // Subtle auto-skill rotation visual update
    const autoPool = ['常规I', '常规II', '特攻'];
    const curAutoIdx = autoPool.indexOf(ag.deck.autoActive);
    ag.deck.autoActive = autoPool[(curAutoIdx + 1) % autoPool.length];

    showToast(`${ag.name} 释放 [${slotKey}] ${skill.name} (${skill.tierLabel}) · 下一技能 [${promoted.name}] 已递补`, 'info');
  }

  function activateOperation(opId) {
    state.activeOverlay = null;
    state.selectedFactionId = null;

    if (state.activeOperation === opId) {
      state.activeOperation = null;
      state.moveStep = 0;
      return;
    }

    const outAgents = state.agents.filter((a) => a.onField && a.status !== 'combat');
    if (outAgents.length === 0) {
      showToast('当前无脱战代理人可执行操作区卡牌', 'warn');
      return;
    }

    if (opId === 'move') {
      state.activeOperation = 'move';
      state.moveStep = 1;
      syncSelectedByRadius();
      showToast('行动卡已激活：滚动滚轮缩放选区半径，点击画布进入目标选定', 'info');
    } else if (opId === 'prepare') {
      state.activeOperation = null;
      let count = 0;
      for (let i = 0; i < outAgents.length; i += 1) {
        if (outAgents[i].status !== 'guard') {
          outAgents[i].status = 'prepared';
          outAgents[i].statusLabel = '战备中';
          count += 1;
        }
      }
      if (count === 0) {
        outAgents[0].status = 'prepared';
        outAgents[0].statusLabel = '战备中';
        count = 1;
      }
      showToast(`战备卡生效：${count} 名脱战代理人进入 14s 反伏击先手状态`, 'safe');
    } else if (opId === 'guard') {
      state.activeOperation = 'guard';
      showToast('守御卡部署预览：调整警戒朝向并确认阵地镇守', 'info');
    } else if (opId === 'retreat') {
      state.activeOperation = 'retreat';
    }
  }

  function handleFacilityPurchase(item) {
    const pf = state.factions[0];
    if (pf.funds < item.costFunds || pf.pureEnergy < item.costEnergy) {
      showToast('势力资金或纯能不足，无法执行该项整备', 'warn');
      return;
    }
    pf.funds -= item.costFunds;
    pf.pureEnergy -= item.costEnergy;

    if (item.effect === 'energy') {
      pf.pureEnergy += item.amount;
      showToast(`黑市交易完成：势力纯能储备 +${item.amount}`, 'safe');
    } else if (item.effect === 'ammo') {
      for (let i = 0; i < state.agents.length; i += 1) {
        if (state.agents[i].usesAmmo) {
          state.agents[i].ammo = state.agents[i].maxAmmo;
        }
      }
      showToast('工坊街整备完成：全队火器代理人弹药已补满', 'safe');
    } else if (item.effect === 'agentEnergy') {
      for (let i = 0; i < state.agents.length; i += 1) {
        const a = state.agents[i];
        if (a.onField) a.pureEnergy = Math.min(a.maxPureEnergy, a.pureEnergy + item.amount);
      }
      showToast(`补给完成：场上全员纯能 +${item.amount}`, 'safe');
    } else if (item.effect === 'medical') {
      const off = state.agents.find((a) => !a.onField);
      if (off) {
        off.redeployRemain = Math.max(0.5, off.redeployRemain * 0.4);
        off.medicalUsed = true;
        showToast(`医疗加速凭证生效：${off.name} 剩余冷却缩减 60%`, 'safe');
      } else {
        showToast('已购入医疗加速凭证并存入势力仓库', 'info');
      }
    } else if (item.effect === 'levelUp') {
      const target = state.agents.find((a) => a.id === state.selectedAgentId) || state.agents[0];
      target.level += 1;
      showToast(`实战晋升完成：${target.name} 升至 LV.${target.level}`, 'safe');
    } else if (item.effect === 'unlockTactic') {
      state.tacticRules.push({ id: `r_${ruleSeq++}`, enabled: true, condIndex: 1, actionIndex: 1 });
      showToast('训练场习得新战术：已写入自定义战术编程列表', 'safe');
    } else {
      showToast(`已执行 [${item.name}]：${item.desc}`, 'safe');
    }
  }

  function handleHitClick(hit) {
    if (!hit) {
      // Clicked empty stage area
      if (state.selectedFactionId) {
        state.selectedFactionId = null;
        return;
      }
      if (state.activeOperation === 'move' && !state.activeOverlay) {
        if (state.moveStep === 1) {
          state.moveStep = 2;
          showToast(`已锁定 ${state.selectedOutOfCombatIds.length} 名非交战代理人，请选择非交战目标`, 'info');
        } else if (state.moveStep === 2) {
          state.activeOperation = null;
          state.moveStep = 0;
          showToast(`已向指定城区坐标派遣 ${state.selectedOutOfCombatIds.length} 名代理人 · 途中遇敌将自动接战`, 'safe');
        }
      }
      return;
    }

    switch (hit.kind) {
      case 'clock':
        state.dayPhaseIndex = (state.dayPhaseIndex + 1) % DAY_PHASES.length;
        showToast(`昼夜阶段切换：${DAY_PHASES[state.dayPhaseIndex].label} (${DAY_PHASES[state.dayPhaseIndex].clockText})`, 'info');
        break;

      case 'faction':
        state.selectedFactionId = state.selectedFactionId === hit.factionId ? null : hit.factionId;
        break;

      case 'viewpoint':
        state.viewpointIndex = hit.index;
        showToast(`多视角切换：${VIEWPOINT_MODES[hit.index].label}`, 'info');
        break;

      case 'facility':
        state.selectedFactionId = null;
        state.activeOperation = null;
        if (state.activeOverlay === 'facility' && state.activeFacilityId === hit.facilityId) {
          state.activeOverlay = null;
        } else {
          state.activeOverlay = 'facility';
          state.activeFacilityId = hit.facilityId;
        }
        break;

      case 'facilityTab':
        state.activeFacilityId = hit.facilityId;
        break;

      case 'facilityBuy':
        handleFacilityPurchase(hit.item);
        break;

      case 'medical': {
        const ag = state.agents.find((a) => a.id === hit.agentId);
        if (ag && !ag.onField && !ag.medicalUsed) {
          ag.redeployRemain = Math.max(0.6, ag.redeployRemain * 0.4);
          ag.medicalUsed = true;
          showToast(`医疗室介入：${ag.name} 剩余再部署时间缩短 60%`, 'safe');
        }
        break;
      }

      case 'roster': {
        const ag = state.agents.find((a) => a.id === hit.agentId);
        if (!ag) break;
        state.selectedAgentId = ag.id;
        if (state.activeOperation === 'move') {
          if (!ag.onField || ag.status === 'combat') {
            showToast(`${ag.name} 当前不可选：操作区行动卡仅作用于场上非交战代理人`, 'warn');
          } else {
            const idx = state.selectedOutOfCombatIds.indexOf(ag.id);
            if (idx >= 0 && state.selectedOutOfCombatIds.length > 1) {
              state.selectedOutOfCombatIds.splice(idx, 1);
            } else if (idx < 0) {
              state.selectedOutOfCombatIds.push(ag.id);
            }
          }
        }
        break;
      }

      case 'toggleMissions':
        state.missionsCollapsed = !state.missionsCollapsed;
        break;

      case 'operation':
        activateOperation(hit.opId);
        break;

      case 'opCancel':
        state.activeOperation = null;
        state.moveStep = 0;
        break;

      case 'moveTarget':
        state.activeOperation = null;
        state.moveStep = 0;
        showToast(`行动指令下达：${state.selectedOutOfCombatIds.length} 名代理人前往 [${hit.target.label}]`, 'safe');
        break;

      case 'guardRotate':
        state.guardPreviewFacingDeg = (state.guardPreviewFacingDeg + 45) % 360;
        break;

      case 'guardConfirm': {
        const target = state.agents.find((a) => a.id === state.selectedAgentId && a.onField && a.status !== 'combat')
          || state.agents.find((a) => a.onField && a.status !== 'combat');
        if (target) {
          target.status = 'guard';
          target.statusLabel = '守御镇守';
          showToast(`${target.name} 已按 ${state.guardPreviewFacingDeg}° 朝向建立守御阵地`, 'safe');
        }
        state.activeOperation = null;
        break;
      }

      case 'retreatConfirm': {
        const target = state.agents.find((a) => a.id === state.selectedAgentId && a.onField && a.status !== 'combat')
          || state.agents.find((a) => a.onField && a.status !== 'combat');
        if (target) {
          target.onField = false;
          target.status = 'redeploy';
          target.statusLabel = '撤退再部署';
          target.redeployTotal = 8.0;
          target.redeployRemain = 8.0;
          target.medicalUsed = false;
          showToast(`${target.name} 主动撤退成功：再部署 8.0s · 纯能与弹药零损失`, 'safe');
        }
        state.activeOperation = null;
        break;
      }

      case 'castSkill':
        castManualSkill(hit.agentId, hit.slot);
        break;

      case 'tactic':
        state.activeTactic = hit.mode;
        showToast(`战区战术切换：[${hit.mode === 'press' ? '强压' : (hit.mode === 'hold' ? '持衡' : '撤离')}]`, 'info');
        break;

      case 'openClash':
        state.selectedFactionId = null;
        state.activeOperation = null;
        state.activeOverlay = state.activeOverlay === 'clash' ? null : 'clash';
        break;

      case 'clashMode':
        state.clashData.mode = hit.mode;
        break;

      case 'clashReroll':
        state.clashData = rollSimulatedClash(state.clashData.mode);
        showToast(`重投完成：胜方锁定 ${state.clashData.attackerMax}，生命伤害 ${state.clashData.finalHpDamage} · 震击 ${state.clashData.finalShockDamage}`, 'info');
        break;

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
        } else {
          showToast('当前战区自定义规则槽位已满 (4/4)', 'warn');
        }
        break;

      case 'ruleSave':
        state.activeOverlay = null;
        showToast(`已保存并应用 ${state.tacticRules.filter((r) => r.enabled).length} 条自定义战区战术规则`, 'safe');
        break;

      case 'overlayClose':
        state.activeOverlay = null;
        break;

      default:
        break;
    }
  }

  function getCanvasCoords(evt) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: evt.clientX - rect.left,
      y: evt.clientY - rect.top,
    };
  }

  canvas.addEventListener('mousemove', (evt) => {
    const pt = getCanvasCoords(evt);
    state.pointerX = pt.x;
    state.pointerY = pt.y;
    const hit = L.hitTest(currentLayout, pt.x, pt.y);
    state.hoveredHitId = hit ? hit.id : null;

    // Detect hover over either In-Combat Agent Module for keyboard Q / E hover-cast
    let hovCombatId = null;
    for (let i = 0; i < currentLayout.combatAgentCards.length; i += 1) {
      const cr = currentLayout.combatAgentCards[i].rect;
      if (pt.x >= cr.x && pt.x <= cr.x + cr.w && pt.y >= cr.y && pt.y <= cr.y + cr.h) {
        hovCombatId = currentLayout.combatAgentCards[i].agent.id;
        break;
      }
    }
    state.hoveredCombatAgentId = hovCombatId;
    canvas.style.cursor = hit ? 'pointer' : (state.activeOperation === 'move' ? 'crosshair' : 'default');
  });

  canvas.addEventListener('mousedown', (evt) => {
    if (evt.button === 2) {
      state.activeOperation = null;
      state.moveStep = 0;
      state.selectedFactionId = null;
      return;
    }
    if (evt.button !== 0) return;
    const pt = getCanvasCoords(evt);
    const hit = L.hitTest(currentLayout, pt.x, pt.y);
    handleHitClick(hit);
  });

  canvas.addEventListener('contextmenu', (evt) => {
    evt.preventDefault();
  });

  canvas.addEventListener('wheel', (evt) => {
    if (state.activeOperation === 'move' && state.moveStep === 1 && !state.activeOverlay) {
      evt.preventDefault();
      const delta = evt.deltaY < 0 ? 2 : -2;
      state.radialRadiusMeters = Math.max(8, Math.min(30, state.radialRadiusMeters + delta));
      syncSelectedByRadius();
    }
  }, { passive: false });

  window.addEventListener('keydown', (evt) => {
    const key = evt.key.toLowerCase();
    if (key === 'escape') {
      state.activeOverlay = null;
      state.activeOperation = null;
      state.moveStep = 0;
      state.selectedFactionId = null;
      return;
    }
    if (key === 'q' || key === 'e') {
      const targetId = state.hoveredCombatAgentId;
      if (targetId) {
        castManualSkill(targetId, key.toUpperCase());
      } else {
        showToast('请将鼠标悬停在战斗区某位代理人模块上，再按 Q / E 释放技能', 'info');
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

    // Smooth sliding Viewpoint indicator
    state.viewpointIndicatorPos += (state.viewpointIndex - state.viewpointIndicatorPos) * lerpSnap;

    // Smooth collapsible mission panel height
    const targetMissionExp = state.missionsCollapsed ? 0 : 1;
    state.missionsExpandVisual += (targetMissionExp - state.missionsExpandVisual) * lerpSmooth;

    // Smooth radial selection ring pixel radius
    const targetRadPx = 44 + ((state.radialRadiusMeters - 8) / 22) * 108;
    state.radialRadiusVisualPx += (targetRadPx - state.radialRadiusVisualPx) * lerpSnap;

    // Update agents: bars, cast flashes, off-field redeploy countdown
    for (let i = 0; i < state.agents.length; i += 1) {
      const a = state.agents[i];
      a.hpVisual += (a.hp - a.hpVisual) * lerpBar;
      a.balanceVisual += (a.balance - a.balanceVisual) * lerpBar;
      if (a.deck) {
        if (a.deck.flashQ > 0) a.deck.flashQ = Math.max(0, a.deck.flashQ - dt * 3.8);
        if (a.deck.flashE > 0) a.deck.flashE = Math.max(0, a.deck.flashE - dt * 3.8);
      }
      if (!a.onField && a.redeployRemain > 0) {
        a.redeployRemain = Math.max(0, a.redeployRemain - dt);
        if (a.redeployRemain <= 0) {
          a.onField = true;
          a.status = 'idle';
          a.statusLabel = '待命';
          a.medicalUsed = false;
          showToast(`${a.name} 已完成再部署，重返场上待命`, 'safe');
        }
      }
    }

    if (state.toastRemainSec > 0) {
      state.toastRemainSec = Math.max(0, state.toastRemainSec - dt);
    }
  }

  function frame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTimestamp) / 1000));
    lastTimestamp = now;

    stepAnimation(dt);
    currentLayout = L.computeLayout(viewW, viewH, state);
    R.renderAll(ctx, currentLayout, state);
    requestAnimationFrame(frame);
  }

  resizeCanvas();
  requestAnimationFrame(frame);
})(window);

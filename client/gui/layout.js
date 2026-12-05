/**
 * Epoch City — Deterministic Responsive Canvas HUD Layout & Hitbox Registry.
 * Computes zero-overlap rectangles for every HUD zone, card slot, button, and active overlay.
 */
(function initLayout(globalScope) {
  'use strict';

  const ns = (globalScope.EpochGUI = globalScope.EpochGUI || {});
  const { GEOM } = ns.TOKENS;
  const { VIEWPOINT_MODES, OPERATION_CARDS, NON_COMBAT_TARGETS, FACILITIES } = ns.DATA;

  function computeLayout(viewW, viewH, state) {
    const M = GEOM.outerMargin;
    const contentW = Math.max(1040, viewW - M * 2);
    const hitRegions = [];

    function addHit(id, rect, payload) {
      hitRegions.push(Object.assign({ id, rect }, payload || {}));
    }

    // 1. TOP TACTICAL RIBBON (Height 54)
    const topH = 54;
    const topRect = { x: M, y: M, w: contentW, h: topH };

    const clockW = 178;
    const clockRect = { x: topRect.x, y: topRect.y, w: clockW, h: topH };
    addHit('clock', clockRect, { kind: 'clock' });

    const vpW = 216;
    const facW = 276;
    const rightGroupW = vpW + 8 + facW;
    const factionsX = clockRect.x + clockW + 8;
    const factionsW = Math.max(300, contentW - clockW - rightGroupW - 16);
    const factionsRect = { x: factionsX, y: topRect.y, w: factionsW, h: topH };

    const factionCols = [];
    const factionColW = factionsW / state.factions.length;
    for (let i = 0; i < state.factions.length; i += 1) {
      const fr = {
        x: factionsX + i * factionColW,
        y: topRect.y,
        w: factionColW,
        h: topH,
      };
      factionCols.push({ faction: state.factions[i], rect: fr });
      addHit(`faction:${state.factions[i].id}`, fr, { kind: 'faction', factionId: state.factions[i].id });
    }

    const vpX = factionsX + factionsW + 8;
    const viewpointRect = { x: vpX, y: topRect.y, w: vpW, h: topH };
    const vpTabW = vpW / VIEWPOINT_MODES.length;
    const viewpointTabs = [];
    for (let i = 0; i < VIEWPOINT_MODES.length; i += 1) {
      const tr = { x: vpX + i * vpTabW, y: topRect.y, w: vpTabW, h: topH };
      viewpointTabs.push({ mode: VIEWPOINT_MODES[i], index: i, rect: tr });
      addHit(`viewpoint:${i}`, tr, { kind: 'viewpoint', index: i });
    }

    const facX = vpX + vpW + 8;
    const facilityIds = ['blackmarket', 'workshop', 'shop', 'training'];
    const facGap = 4;
    const facBtnW = (facW - facGap * 3) / 4;
    const facilityBtns = [];
    for (let i = 0; i < facilityIds.length; i += 1) {
      const fid = facilityIds[i];
      const br = { x: facX + i * (facBtnW + facGap), y: topRect.y, w: facBtnW, h: topH };
      facilityBtns.push({ id: fid, facility: FACILITIES[fid], rect: br });
      addHit(`facility:${fid}`, br, { kind: 'facility', facilityId: fid });
    }

    // 2. FULL NEATLY ORDERED AGENT ROSTER BAR (Height 84)
    const rosterY = topRect.y + topH + 8;
    const rosterH = 84;
    const rosterRect = { x: M, y: rosterY, w: contentW, h: rosterH };

    const onFieldAgents = state.agents.filter((a) => a.onField);
    const offFieldAgents = state.agents.filter((a) => !a.onField);
    const orderedAgents = onFieldAgents.concat(offFieldAgents);
    const hasSplit = onFieldAgents.length > 0 && offFieldAgents.length > 0;
    const splitDividerW = hasSplit ? 28 : 0;
    const slotGap = 8;
    const totalGaps = Math.max(0, orderedAgents.length - 1) * slotGap + (hasSplit ? splitDividerW : 0);
    const slotW = (contentW - totalGaps) / Math.max(1, orderedAgents.length);

    const rosterSlots = [];
    let splitDividerRect = null;
    let cursorX = M;
    for (let i = 0; i < orderedAgents.length; i += 1) {
      if (hasSplit && i === onFieldAgents.length) {
        splitDividerRect = { x: cursorX, y: rosterY, w: splitDividerW - 4, h: rosterH };
        cursorX += splitDividerW;
      }
      const ag = orderedAgents[i];
      const sr = { x: cursorX, y: rosterY, w: slotW, h: rosterH };
      let medicalBtnRect = null;
      if (!ag.onField) {
        medicalBtnRect = { x: sr.x + sr.w - 76, y: sr.y + sr.h - 26, w: 68, h: 20 };
        addHit(`medical:${ag.id}`, medicalBtnRect, { kind: 'medical', agentId: ag.id, z: 5 });
      }
      rosterSlots.push({ agent: ag, rect: sr, medicalBtnRect });
      addHit(`roster:${ag.id}`, sr, { kind: 'roster', agentId: ag.id, z: 1 });
      cursorX += slotW + slotGap;
    }

    // 3. BOTTOM SPLIT COMMAND DECK (Height 214)
    const bottomH = 214;
    const bottomY = viewH - M - bottomH;
    const bottomRect = { x: M, y: bottomY, w: contentW, h: bottomH };

    const deckGap = 12;
    const opsW = Math.round(Math.max(396, Math.min(468, contentW * 0.35)));
    const combatW = contentW - opsW - deckGap;
    const opsRect = { x: M, y: bottomY, w: opsW, h: bottomH };
    const combatRect = { x: M + opsW + deckGap, y: bottomY, w: combatW, h: bottomH };

    // Operations 4 Cards
    const opsHeaderH = 28;
    const opsPad = 8;
    const opCardGap = 7;
    const opCardW = (opsW - opsPad * 2 - opCardGap * 3) / 4;
    const opCardH = bottomH - opsHeaderH - opsPad * 2;
    const opCards = [];
    for (let i = 0; i < OPERATION_CARDS.length; i += 1) {
      const card = OPERATION_CARDS[i];
      const cr = {
        x: opsRect.x + opsPad + i * (opCardW + opCardGap),
        y: opsRect.y + opsHeaderH + opsPad,
        w: opCardW,
        h: opCardH,
      };
      opCards.push({ card, rect: cr });
      addHit(`op:${card.id}`, cr, { kind: 'operation', opId: card.id });
    }

    // Combat Zone: Clash Inspector trigger button in header
    const clashBtnW = 136;
    const clashBtnRect = {
      x: combatRect.x + combatRect.w - clashBtnW - 6,
      y: combatRect.y + 4,
      w: clashBtnW,
      h: 20,
    };
    addHit('openClash', clashBtnRect, { kind: 'openClash' });

    // Combat Zone body: Left = In-Combat Agent Modules, Right = Zone Tactic Module
    const combatHeaderH = 28;
    const combatPad = 8;
    const combatBodyY = combatRect.y + combatHeaderH + combatPad;
    const combatBodyH = bottomH - combatHeaderH - combatPad * 2;
    const tacticW = 164;
    const tacticRect = {
      x: combatRect.x + combatRect.w - combatPad - tacticW,
      y: combatBodyY,
      w: tacticW,
      h: combatBodyH,
    };

    const tacticModes = ['press', 'hold', 'disengage'];
    const tacticBtns = [];
    const tBtnTop = tacticRect.y + 38;
    const tBtnH = 28;
    const tBtnGap = 5;
    for (let i = 0; i < tacticModes.length; i += 1) {
      const br = {
        x: tacticRect.x + 8,
        y: tBtnTop + i * (tBtnH + tBtnGap),
        w: tacticRect.w - 16,
        h: tBtnH,
      };
      tacticBtns.push({ mode: tacticModes[i], rect: br });
      addHit(`tactic:${tacticModes[i]}`, br, { kind: 'tactic', mode: tacticModes[i] });
    }
    const tacticProgBtnRect = {
      x: tacticRect.x + 8,
      y: tacticRect.y + tacticRect.h - 30,
      w: tacticRect.w - 16,
      h: 24,
    };
    addHit('openTacticEditor', tacticProgBtnRect, { kind: 'openTacticEditor' });

    // In-Combat Agent Skill Modules (2 fighting agents side-by-side)
    const combatAgents = state.agents.filter((a) => a.onField && a.status === 'combat' && a.deck);
    const agentsAreaW = combatRect.w - combatPad * 2 - tacticW - 10;
    const combatCardGap = 10;
    const combatCardW = (agentsAreaW - Math.max(0, combatAgents.length - 1) * combatCardGap) / Math.max(1, combatAgents.length);
    const combatAgentCards = [];
    for (let i = 0; i < combatAgents.length; i += 1) {
      const ag = combatAgents[i];
      const cx = combatRect.x + combatPad + i * (combatCardW + combatCardGap);
      const cardRect = { x: cx, y: combatBodyY, w: combatCardW, h: combatBodyH };

      const innerPad = 8;
      const topBandH = 54;
      const skillRowY = cardRect.y + topBandH + 6;
      const skillRowH = 82;
      const ghostW = Math.max(52, Math.min(64, Math.round(combatCardW * 0.18)));
      const slotGapSm = 6;
      const slotSkillW = (combatCardW - innerPad * 2 - ghostW - slotGapSm * 2) / 2;

      const ghostRect = { x: cx + innerPad, y: skillRowY, w: ghostW, h: skillRowH };
      const slotQRect = { x: ghostRect.x + ghostW + slotGapSm, y: skillRowY, w: slotSkillW, h: skillRowH };
      const slotERect = { x: slotQRect.x + slotSkillW + slotGapSm, y: skillRowY, w: slotSkillW, h: skillRowH };

      addHit(`skill:${ag.id}:Q`, slotQRect, { kind: 'castSkill', agentId: ag.id, slot: 'Q', z: 5 });
      addHit(`skill:${ag.id}:E`, slotERect, { kind: 'castSkill', agentId: ag.id, slot: 'E', z: 5 });
      addHit(`combatCard:${ag.id}`, cardRect, { kind: 'combatCard', agentId: ag.id, z: 1 });

      combatAgentCards.push({
        agent: ag,
        rect: cardRect,
        ghostRect,
        slotQRect,
        slotERect,
        topBandH,
      });
    }

    // 4. OPEN CENTER STAGE (Pure GUI Overlay Space — ZERO 3D Scene!)
    const stageTop = rosterY + rosterH + 10;
    const stageBot = bottomY - 10;
    const stageRect = { x: M, y: stageTop, w: contentW, h: Math.max(160, stageBot - stageTop) };

    // Left Multi-Objective Mission Tracker
    const missionW = 282;
    const missionHeaderH = 30;
    const missionFullH = Math.min(stageRect.h, 218);
    const missionH = missionHeaderH + (missionFullH - missionHeaderH) * state.missionsExpandVisual;
    const missionRect = { x: M, y: stageTop, w: missionW, h: missionH };
    const missionToggleRect = { x: M, y: stageTop, w: missionW, h: missionHeaderH };
    addHit('toggleMissions', missionToggleRect, { kind: 'toggleMissions' });

    // Top-Right Quick Engagement HUD Tag (opens Clash Inspector directly)
    const quickClashW = 232;
    const quickClashRect = { x: M + contentW - quickClashW, y: stageTop, w: quickClashW, h: 42 };
    addHit('quickClash', quickClashRect, { kind: 'openClash' });

    // Contextual Overlays
    let overlayLayout = null;
    if (state.activeOverlay === 'clash') {
      const ow = Math.min(820, contentW - 20);
      const oh = Math.min(378, Math.max(296, stageRect.h));
      const ox = Math.round((viewW - ow) * 0.5);
      const oy = Math.round(stageTop + (stageRect.h - oh) * 0.5);
      const panelRect = { x: ox, y: oy, w: ow, h: oh };
      const closeRect = { x: ox + ow - 34, y: oy + 6, w: 26, h: 24 };
      const mode1v1Rect = { x: ox + 178, y: oy + 7, w: 82, h: 22 };
      const mode2v1Rect = { x: ox + 266, y: oy + 7, w: 96, h: 22 };
      const rerollRect = { x: ox + ow - 156, y: oy + 7, w: 112, h: 22 };
      addHit('overlayClose', closeRect, { kind: 'overlayClose', z: 20 });
      addHit('clashMode:1v1', mode1v1Rect, { kind: 'clashMode', mode: '1v1', z: 20 });
      addHit('clashMode:2v1', mode2v1Rect, { kind: 'clashMode', mode: '2v1', z: 20 });
      addHit('clashReroll', rerollRect, { kind: 'clashReroll', z: 20 });
      addHit('overlayBody', panelRect, { kind: 'overlayBody', z: 15 });
      overlayLayout = { kind: 'clash', panelRect, closeRect, mode1v1Rect, mode2v1Rect, rerollRect };
    } else if (state.activeOverlay === 'tacticEditor') {
      const ow = Math.min(720, contentW - 20);
      const oh = Math.min(346, Math.max(278, stageRect.h));
      const ox = Math.round((viewW - ow) * 0.5);
      const oy = Math.round(stageTop + (stageRect.h - oh) * 0.5);
      const panelRect = { x: ox, y: oy, w: ow, h: oh };
      const closeRect = { x: ox + ow - 34, y: oy + 6, w: 26, h: 24 };
      const addRuleRect = { x: ox + 16, y: oy + oh - 38, w: 118, h: 26 };
      const saveRect = { x: ox + ow - 148, y: oy + oh - 38, w: 132, h: 26 };

      const ruleRows = [];
      const rowStartY = oy + 52;
      const rowH = 48;
      const rowGap = 8;
      for (let i = 0; i < state.tacticRules.length; i += 1) {
        const rule = state.tacticRules[i];
        const ry = rowStartY + i * (rowH + rowGap);
        if (ry + rowH > oy + oh - 46) break;
        const rowRect = { x: ox + 16, y: ry, w: ow - 32, h: rowH };
        const toggleRect = { x: rowRect.x + 10, y: ry + 13, w: 46, h: 22 };
        const condRect = { x: rowRect.x + 68, y: ry + 9, w: Math.round((rowRect.w - 140) * 0.56), h: 30 };
        const actionRect = { x: condRect.x + condRect.w + 26, y: ry + 9, w: rowRect.w - (condRect.x - rowRect.x) - condRect.w - 72, h: 30 };
        const delRect = { x: rowRect.x + rowRect.w - 34, y: ry + 12, w: 24, h: 24 };
        addHit(`ruleToggle:${rule.id}`, toggleRect, { kind: 'ruleToggle', ruleId: rule.id, z: 20 });
        addHit(`ruleCond:${rule.id}`, condRect, { kind: 'ruleCond', ruleId: rule.id, z: 20 });
        addHit(`ruleAct:${rule.id}`, actionRect, { kind: 'ruleAct', ruleId: rule.id, z: 20 });
        addHit(`ruleDel:${rule.id}`, delRect, { kind: 'ruleDel', ruleId: rule.id, z: 20 });
        ruleRows.push({ rule, rowRect, toggleRect, condRect, actionRect, delRect });
      }
      addHit('overlayClose', closeRect, { kind: 'overlayClose', z: 20 });
      addHit('ruleAdd', addRuleRect, { kind: 'ruleAdd', z: 20 });
      addHit('ruleSave', saveRect, { kind: 'ruleSave', z: 20 });
      addHit('overlayBody', panelRect, { kind: 'overlayBody', z: 15 });
      overlayLayout = { kind: 'tacticEditor', panelRect, closeRect, addRuleRect, saveRect, ruleRows };
    } else if (state.activeOverlay === 'facility') {
      const ow = Math.min(720, contentW - 20);
      const oh = Math.min(336, Math.max(276, stageRect.h));
      const ox = Math.round((viewW - ow) * 0.5);
      const oy = Math.round(stageTop + (stageRect.h - oh) * 0.5);
      const panelRect = { x: ox, y: oy, w: ow, h: oh };
      const closeRect = { x: ox + ow - 34, y: oy + 6, w: 26, h: 24 };

      const tabIds = ['blackmarket', 'workshop', 'shop', 'training'];
      const tabRects = [];
      const tabW = 94;
      for (let i = 0; i < tabIds.length; i += 1) {
        const tr = { x: ox + 16 + i * (tabW + 6), y: oy + 6, w: tabW, h: 24 };
        tabRects.push({ id: tabIds[i], label: FACILITIES[tabIds[i]].shortName, rect: tr });
        addHit(`facTab:${tabIds[i]}`, tr, { kind: 'facilityTab', facilityId: tabIds[i], z: 20 });
      }

      const activeFac = FACILITIES[state.activeFacilityId];
      const itemCards = [];
      const itemStartY = oy + 82;
      const itemH = 66;
      const itemGap = 8;
      for (let i = 0; i < activeFac.items.length; i += 1) {
        const item = activeFac.items[i];
        const iy = itemStartY + i * (itemH + itemGap);
        const ir = { x: ox + 16, y: iy, w: ow - 32, h: itemH };
        const buyRect = { x: ir.x + ir.w - 108, y: iy + 18, w: 96, h: 30 };
        addHit(`facBuy:${item.id}`, buyRect, { kind: 'facilityBuy', item, z: 20 });
        itemCards.push({ item, rect: ir, buyRect });
      }

      addHit('overlayClose', closeRect, { kind: 'overlayClose', z: 20 });
      addHit('overlayBody', panelRect, { kind: 'overlayBody', z: 15 });
      overlayLayout = { kind: 'facility', panelRect, closeRect, tabRects, itemCards, facility: activeFac };
    }

    // Operation Interactive Contextual Floating Panels (when no modal overlay is covering)
    let opOverlay = null;
    if (!state.activeOverlay && state.activeOperation === 'move') {
      const barW = Math.min(680, contentW - 320);
      const barX = Math.round((viewW - barW) * 0.5);
      const barY = stageTop;
      const bannerRect = { x: barX, y: barY, w: barW, h: 42 };
      const cancelRect = { x: barX + barW - 76, y: barY + 9, w: 66, h: 24 };
      addHit('opCancel', cancelRect, { kind: 'opCancel', z: 12 });

      const targetChips = [];
      if (state.moveStep === 2) {
        const chipW = 148;
        const chipH = 44;
        const cols = 3;
        const gridW = cols * chipW + (cols - 1) * 8;
        const gx = Math.round((viewW - gridW) * 0.5);
        const gy = barY + 54;
        for (let i = 0; i < NON_COMBAT_TARGETS.length; i += 1) {
          const col = i % cols;
          const row = Math.floor(i / cols);
          const tr = { x: gx + col * (chipW + 8), y: gy + row * (chipH + 8), w: chipW, h: chipH };
          targetChips.push({ target: NON_COMBAT_TARGETS[i], rect: tr });
          addHit(`moveTarget:${NON_COMBAT_TARGETS[i].id}`, tr, { kind: 'moveTarget', target: NON_COMBAT_TARGETS[i], z: 12 });
        }
      }
      opOverlay = { kind: 'move', bannerRect, cancelRect, targetChips };
    } else if (!state.activeOverlay && state.activeOperation === 'guard') {
      const gw = 460;
      const gh = 186;
      const gx = Math.round((viewW - gw) * 0.5);
      const gy = Math.round(stageTop + (stageRect.h - gh) * 0.5);
      const panelRect = { x: gx, y: gy, w: gw, h: gh };
      const confirmRect = { x: gx + gw - 178, y: gy + gh - 38, w: 92, h: 26 };
      const cancelRect = { x: gx + gw - 78, y: gy + gh - 38, w: 66, h: 26 };
      const rotateRect = { x: gx + 14, y: gy + gh - 38, w: 112, h: 26 };
      addHit('guardConfirm', confirmRect, { kind: 'guardConfirm', z: 12 });
      addHit('guardRotate', rotateRect, { kind: 'guardRotate', z: 12 });
      addHit('opCancel', cancelRect, { kind: 'opCancel', z: 12 });
      opOverlay = { kind: 'guard', panelRect, confirmRect, cancelRect, rotateRect };
    } else if (!state.activeOverlay && state.activeOperation === 'retreat') {
      const rw = Math.min(620, contentW - 310);
      const rh = 112;
      const rx = opsRect.x;
      const ry = bottomY - rh - 10;
      const panelRect = { x: rx, y: ry, w: rw, h: rh };
      const confirmRect = { x: rx + rw - 172, y: ry + rh - 34, w: 96, h: 24 };
      const cancelRect = { x: rx + rw - 68, y: ry + rh - 34, w: 58, h: 24 };
      addHit('retreatConfirm', confirmRect, { kind: 'retreatConfirm', z: 12 });
      addHit('opCancel', cancelRect, { kind: 'opCancel', z: 12 });
      opOverlay = { kind: 'retreat', panelRect, confirmRect, cancelRect };
    }

    // Faction Popover (below selected faction column)
    let factionPopover = null;
    if (state.selectedFactionId && !state.activeOverlay) {
      const col = factionCols.find((c) => c.faction.id === state.selectedFactionId);
      if (col) {
        const pw = 232;
        const ph = 114;
        const px = Math.min(viewW - M - pw, Math.max(M, col.rect.x));
        const py = topRect.y + topH + 6;
        factionPopover = { faction: col.faction, rect: { x: px, y: py, w: pw, h: ph } };
        addHit('factionPopover', factionPopover.rect, { kind: 'factionPopover', z: 14 });
      }
    }

    // Sort hitRegions by descending z so higher floating overlays win hit-tests first
    hitRegions.sort((a, b) => (b.z || 0) - (a.z || 0));

    return {
      viewW,
      viewH,
      topRect,
      clockRect,
      factionsRect,
      factionCols,
      viewpointRect,
      viewpointTabs,
      facilityBtns,
      rosterRect,
      rosterSlots,
      splitDividerRect,
      bottomRect,
      opsRect,
      opCards,
      combatRect,
      clashBtnRect,
      tacticRect,
      tacticBtns,
      tacticProgBtnRect,
      combatAgentCards,
      stageRect,
      missionRect,
      missionToggleRect,
      quickClashRect,
      overlayLayout,
      opOverlay,
      factionPopover,
      hitRegions,
    };
  }

  function hitTest(layout, x, y) {
    for (let i = 0; i < layout.hitRegions.length; i += 1) {
      const h = layout.hitRegions[i];
      const r = h.rect;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        return h;
      }
    }
    return null;
  }

  ns.LAYOUT = {
    computeLayout,
    hitTest,
  };
})(window);

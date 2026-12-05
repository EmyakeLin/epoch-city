/**
 * Epoch City GUI v2 — Rigid Fixed-Size Game Container Layout & Hitbox Registry.
 * ZERO responsive web stretching ribbons. ZERO screen-pinned clash panels.
 * ZERO enemy resource leaks. ZERO remote top-bar shop tabs.
 *
 * Authentic Spatial Urban RTS HUD Composition:
 *   - Top-Left:     Day/Night Dial (144x48) + My Command Telemetry ONLY (212x48)
 *   - Top-Right:    Multi-Floor Cutaway Ladder (30x182) + Live 12-Building Tactical Minimap (244x182)
 *   - Right-Mid:    Collapsible City Missions Tracker (244x146, click to focus mission target)
 *   - Left Edge:    Rigid Collapsible 2x10 Agent Roster Panel (446x552, 212x50 cards, Name+Weapon whitelist)
 *   - Bottom-Left:  Rigid Operations 4-Card Deck (446x200, unified click-card -> radial-select flow)
 *   - Bottom-Right: Rigid 5x3 Zero-Text Combat Matrix (464x200, 84x56 tiles) + Unlimited Zone Tactics (152x200)
 */
(function initLayoutV2(globalScope) {
  'use strict';

  const ns = (globalScope.EpochGUI = globalScope.EpochGUI || {});
  const { OPERATION_CARDS, NON_COMBAT_TARGETS, FACILITIES } = ns.DATA;

  const RIGID = {
    MARGIN: 14,
    TOP_H: 48,
    CLOCK_W: 144,
    MY_STATUS_W: 212,
    MINIMAP_W: 244,
    MINIMAP_H: 182,
    FLOOR_BAR_W: 30,
    MISSIONS_W: 244,
    MISSIONS_H: 146,
    ROSTER_W: 446,
    ROSTER_H: 552,
    ROSTER_CARD_W: 212,
    ROSTER_CARD_H: 50,
    ROSTER_GAP_X: 6,
    ROSTER_GAP_Y: 4,
    ROSTER_PAD_X: 8,
    ROSTER_PAD_Y: 8,
    ROSTER_HANDLE_W: 22,
    OPS_W: 446,
    OPS_H: 200,
    COMBAT_W: 464,
    COMBAT_H: 200,
    COMBAT_TILE_W: 84,
    COMBAT_TILE_H: 56,
    COMBAT_GAP_X: 6,
    COMBAT_GAP_Y: 6,
    COMBAT_PAD_X: 10,
    COMBAT_PAD_Y: 10,
    TACTIC_W: 152,
    TACTIC_H: 200,
  };

  function worldToMinimap(wx, wz, mapRect) {
    // 440m x 340m miniature city bounds: x in [-220, 220], z in [-170, 170]
    const u = (wx + 220) / 440;
    const v = (wz + 170) / 340;
    return {
      x: mapRect.x + Math.max(0, Math.min(1, u)) * mapRect.w,
      y: mapRect.y + Math.max(0, Math.min(1, v)) * mapRect.h,
    };
  }

  function minimapToWorld(mx, my, mapRect) {
    const u = Math.max(0, Math.min(1, (mx - mapRect.x) / Math.max(1, mapRect.w)));
    const v = Math.max(0, Math.min(1, (my - mapRect.y) / Math.max(1, mapRect.h)));
    return {
      x: Math.round((u * 440 - 220) * 10) / 10,
      z: Math.round((v * 340 - 170) * 10) / 10,
    };
  }

  function computeLayout(viewW, viewH, state) {
    const M = RIGID.MARGIN;
    const hitRegions = [];

    function addHit(id, rect, payload) {
      hitRegions.push(Object.assign({ id, rect }, payload || {}));
    }

    // 1A. TOP-LEFT RIGID CLUSTER: Day/Night Dial + My Command Telemetry ONLY (zero enemy info leak!)
    const topY = M;
    const clockRect = { x: M, y: topY, w: RIGID.CLOCK_W, h: RIGID.TOP_H };
    addHit('clock', clockRect, { kind: 'clock', z: 10 });

    const myStatusRect = { x: clockRect.x + clockRect.w + 6, y: topY, w: RIGID.MY_STATUS_W, h: RIGID.TOP_H };
    addHit('myStatus', myStatusRect, { kind: 'myStatus', z: 10 });

    // 1B. TOP-RIGHT RIGID TACTICAL MINIMAP + MULTI-FLOOR CUTAWAY LADDER
    const minimapRect = { x: viewW - M - RIGID.MINIMAP_W, y: topY, w: RIGID.MINIMAP_W, h: RIGID.MINIMAP_H };
    const minimapHeaderH = 22;
    const minimapFooterH = 24;
    const minimapMapRect = {
      x: minimapRect.x + 6,
      y: minimapRect.y + minimapHeaderH + 4,
      w: minimapRect.w - 12,
      h: minimapRect.h - minimapHeaderH - minimapFooterH - 8,
    };
    addHit('minimapSurface', minimapMapRect, { kind: 'minimapSurface', z: 9 });
    addHit('minimapChassis', minimapRect, { kind: 'minimapChassis', z: 6 });

    const buildings = state.mapBuildings || [];
    const minimapBuildings = [];
    for (let i = 0; i < buildings.length; i += 1) {
      const b = buildings[i];
      const p1 = worldToMinimap(b.x - (b.w || 14) * 0.5, b.z - (b.d || 12) * 0.5, minimapMapRect);
      const p2 = worldToMinimap(b.x + (b.w || 14) * 0.5, b.z + (b.d || 12) * 0.5, minimapMapRect);
      const br = {
        x: Math.round(p1.x),
        y: Math.round(p1.y),
        w: Math.max(9, Math.round(p2.x - p1.x)),
        h: Math.max(8, Math.round(p2.y - p1.y)),
      };
      minimapBuildings.push({ building: b, rect: br });
      addHit(`mapBld:${b.id}`, br, { kind: 'mapBuilding', building: b, z: 11 });
    }

    const selBld = buildings.find((b) => b.id === state.selectedBuildingId) || buildings[0] || null;
    const minimapActionRect = {
      x: minimapRect.x + minimapRect.w - 78,
      y: minimapRect.y + minimapRect.h - minimapFooterH + 3,
      w: 72,
      h: minimapFooterH - 6,
    };
    const selBldHasFacility = Boolean(selBld && (selBld.kind === 'blackmarket' || selBld.kind === 'workshop' || selBld.kind === 'shop' || selBld.kind === 'training'));
    if (selBldHasFacility) {
      addHit('enterBuildingFacility', minimapActionRect, { kind: 'enterBuildingFacility', building: selBld, z: 12 });
    }

    // Multi-Floor Cutaway Ladder docked flush to left edge of Minimap (全 / N..1F up to 10F!)
    const floorCount = selBld ? Math.max(1, Math.min(10, selBld.floors || 3)) : 3;
    const floorBarRect = { x: minimapRect.x - RIGID.FLOOR_BAR_W - 4, y: topY, w: RIGID.FLOOR_BAR_W, h: RIGID.MINIMAP_H };
    const floorBtns = [];
    const totalFloorBtns = floorCount + 1; // top button = '全' (-1), then floorCount-1 down to 0
    const fGap = totalFloorBtns > 7 ? 2 : 3;
    const fBtnH = Math.max(11, Math.floor((floorBarRect.h - 22 - fGap * (totalFloorBtns - 1)) / totalFloorBtns));
    const allRect = { x: floorBarRect.x + 3, y: floorBarRect.y + 18, w: floorBarRect.w - 6, h: fBtnH };
    floorBtns.push({ floorIndex: -1, label: '全', rect: allRect });
    addHit('floor:-1', allRect, { kind: 'selectFloor', floorIndex: -1, z: 11 });
    for (let k = 0; k < floorCount; k += 1) {
      const fIdx = floorCount - 1 - k;
      const fr = {
        x: floorBarRect.x + 3,
        y: allRect.y + (k + 1) * (fBtnH + fGap),
        w: floorBarRect.w - 6,
        h: fBtnH,
      };
      floorBtns.push({ floorIndex: fIdx, label: `${fIdx + 1}F`, rect: fr });
      addHit(`floor:${fIdx}`, fr, { kind: 'selectFloor', floorIndex: fIdx, z: 11 });
    }
    addHit('floorBarChassis', floorBarRect, { kind: 'floorBarChassis', z: 6 });

    // 1C. RIGHT-MID COLLAPSIBLE CITY MISSIONS TRACKER (flush below Minimap!)
    const missionsY = minimapRect.y + minimapRect.h + 8;
    const missionsH = state.missionsOpen ? RIGID.MISSIONS_H : 26;
    const missionsRect = { x: minimapRect.x, y: missionsY, w: RIGID.MISSIONS_W, h: missionsH };
    const missionsHeaderRect = { x: missionsRect.x, y: missionsRect.y, w: missionsRect.w, h: 24 };
    addHit('toggleMissions', missionsHeaderRect, { kind: 'toggleMissions', z: 11 });
    addHit('missionsChassis', missionsRect, { kind: 'missionsChassis', z: 6 });

    const missionRows = [];
    if (state.missionsOpen) {
      const mList = (state.missions || []).slice(0, 4);
      for (let i = 0; i < mList.length; i += 1) {
        const mr = { x: missionsRect.x + 6, y: missionsRect.y + 28 + i * 28, w: missionsRect.w - 12, h: 25 };
        missionRows.push({ mission: mList[i], rect: mr });
        addHit(`mission:${mList[i].id}`, mr, { kind: 'focusMission', mission: mList[i], z: 10 });
      }
    }

    // 2. BOTTOM-LEFT RIGID OPERATIONS DECK (EXACT 446 x 200 px!)
    const bottomY = viewH - M - RIGID.OPS_H;
    const opsRect = { x: M, y: bottomY, w: RIGID.OPS_W, h: RIGID.OPS_H };
    const opsHeaderH = 26;
    const opsPad = 8;
    const opCardGap = 6;
    const opCardW = Math.floor((RIGID.OPS_W - opsPad * 2 - opCardGap * 3) / 4);
    const opCardH = RIGID.OPS_H - opsHeaderH - opsPad * 2;
    const opCards = [];
    for (let i = 0; i < OPERATION_CARDS.length; i += 1) {
      const card = OPERATION_CARDS[i];
      const cr = { x: opsRect.x + opsPad + i * (opCardW + opCardGap), y: opsRect.y + opsHeaderH + opsPad, w: opCardW, h: opCardH };
      opCards.push({ card, rect: cr });
      addHit(`op:${card.id}`, cr, { kind: 'operation', opId: card.id, z: 10 });
    }

    // 3. LEFT EDGE RIGID 2x10 AGENT ROSTER PANEL (EXACT 446 x 552 px, collapsible!)
    const rosterTop = topY + RIGID.TOP_H + 10;
    const availRosterH = Math.max(220, bottomY - rosterTop - 10);
    const rosterVisibleH = Math.min(RIGID.ROSTER_H, availRosterH);
    const slideOffset = Math.round((1 - state.rosterSlideVisual) * (RIGID.ROSTER_W + M + 6));
    const rosterX = M - slideOffset;
    const rosterRect = { x: rosterX, y: rosterTop, w: RIGID.ROSTER_W, h: rosterVisibleH, fullH: RIGID.ROSTER_H };

    const handleX = state.rosterSlideVisual > 0.05 ? (rosterX + RIGID.ROSTER_W + 2) : M;
    const rosterHandleRect = { x: handleX, y: rosterTop, w: RIGID.ROSTER_HANDLE_W, h: 74 };
    addHit('toggleRoster', rosterHandleRect, { kind: 'toggleRoster', z: 11 });

    const onFieldAgents = state.agents.filter((a) => a.onField);
    const offFieldAgents = state.agents.filter((a) => !a.onField);
    const orderedAgents = onFieldAgents.concat(offFieldAgents);
    const rosterSlots = [];
    const rosterScaleY = rosterVisibleH < RIGID.ROSTER_H ? (rosterVisibleH / RIGID.ROSTER_H) : 1;
    if (state.rosterSlideVisual > 0.15) {
      addHit('rosterChassis', rosterRect, { kind: 'rosterChassis', z: 4 });
      for (let idx = 0; idx < 20; idx += 1) {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = rosterX + RIGID.ROSTER_PAD_X + col * (RIGID.ROSTER_CARD_W + RIGID.ROSTER_GAP_X);
        const cy = rosterTop + Math.round((RIGID.ROSTER_PAD_Y + row * (RIGID.ROSTER_CARD_H + RIGID.ROSTER_GAP_Y)) * rosterScaleY);
        const ch = Math.max(30, Math.floor(RIGID.ROSTER_CARD_H * rosterScaleY));
        const sr = { x: cx, y: cy, w: RIGID.ROSTER_CARD_W, h: ch, canonicalH: RIGID.ROSTER_CARD_H };
        const ag = orderedAgents[idx] || null;
        rosterSlots.push({ slotIndex: idx, agent: ag, rect: sr });
        if (ag) {
          addHit(`roster:${ag.id}`, sr, { kind: 'roster', agentId: ag.id, z: 8 });
        }
      }
    }

    // 4. BOTTOM-RIGHT RIGID 5x3 COMBAT MATRIX (464 x 200 px, ZERO TEXT!) + UNLIMITED ZONE TACTICS (152 x 200 px)
    const tacticRect = { x: viewW - M - RIGID.TACTIC_W, y: bottomY, w: RIGID.TACTIC_W, h: RIGID.TACTIC_H };
    const combatRect = { x: tacticRect.x - 8 - RIGID.COMBAT_W, y: bottomY, w: RIGID.COMBAT_W, h: RIGID.COMBAT_H };
    addHit('combatChassis', combatRect, { kind: 'combatChassis', z: 4 });
    addHit('tacticChassis', tacticRect, { kind: 'tacticChassis', z: 4 });

    const combatAgents = state.agents.filter((a) => a.onField && a.status === 'combat');
    const combatSlots = [];
    for (let idx = 0; idx < 15; idx += 1) {
      const col = idx % 5;
      const row = Math.floor(idx / 5);
      const tx = combatRect.x + RIGID.COMBAT_PAD_X + col * (RIGID.COMBAT_TILE_W + RIGID.COMBAT_GAP_X);
      const ty = combatRect.y + RIGID.COMBAT_PAD_Y + row * (RIGID.COMBAT_TILE_H + RIGID.COMBAT_GAP_Y);
      const tr = { x: tx, y: ty, w: RIGID.COMBAT_TILE_W, h: RIGID.COMBAT_TILE_H };
      const ag = combatAgents[idx] || null;
      const slotQRect = { x: tx + 25, y: ty + 27, w: 24, h: 24 };
      const slotERect = { x: tx + 55, y: ty + 27, w: 24, h: 24 };
      combatSlots.push({ slotIndex: idx, agent: ag, rect: tr, slotQRect, slotERect });
      if (ag) {
        addHit(`skill:${ag.id}:Q`, slotQRect, { kind: 'castSkill', agentId: ag.id, slot: 'Q', z: 12 });
        addHit(`skill:${ag.id}:E`, slotERect, { kind: 'castSkill', agentId: ag.id, slot: 'E', z: 12 });
        addHit(`combatTile:${ag.id}`, tr, { kind: 'combatTile', agentId: ag.id, z: 8 });
      }
    }

    // Unlimited Engagement Zones Pager (Z1..ZN)
    const totalZones = Math.max(1, state.zones.length);
    const clampedActiveIdx = Math.max(0, Math.min(totalZones - 1, state.activeZoneIndex || 0));
    const maxVisible = 3;
    const hasPager = totalZones > maxVisible;
    let winStart = typeof state.zoneWindowStart === 'number' ? state.zoneWindowStart : 0;
    if (clampedActiveIdx < winStart) winStart = clampedActiveIdx;
    if (clampedActiveIdx >= winStart + maxVisible) winStart = clampedActiveIdx - maxVisible + 1;
    winStart = Math.max(0, Math.min(Math.max(0, totalZones - maxVisible), winStart));

    let zonePrevRect = null;
    let zoneNextRect = null;
    const zoneTabs = [];
    const zGap = 3;
    let tabAreaX = tacticRect.x + 8;
    let tabAreaW = RIGID.TACTIC_W - 16;
    if (hasPager) {
      const arrowW = 16;
      zonePrevRect = { x: tacticRect.x + 6, y: tacticRect.y + 30, w: arrowW, h: 20 };
      zoneNextRect = { x: tacticRect.x + RIGID.TACTIC_W - 6 - arrowW, y: tacticRect.y + 30, w: arrowW, h: 20 };
      addHit('zonePrev', zonePrevRect, { kind: 'zonePrev', z: 11 });
      addHit('zoneNext', zoneNextRect, { kind: 'zoneNext', z: 11 });
      tabAreaX = zonePrevRect.x + arrowW + 3;
      tabAreaW = zoneNextRect.x - 3 - tabAreaX;
    }
    const visCount = Math.min(maxVisible, state.zones.length);
    const zW = visCount > 0 ? Math.floor((tabAreaW - zGap * (visCount - 1)) / visCount) : tabAreaW;
    for (let k = 0; k < visCount; k += 1) {
      const realIdx = winStart + k;
      if (realIdx >= state.zones.length) break;
      const zr = { x: tabAreaX + k * (zW + zGap), y: tacticRect.y + 30, w: zW, h: 20 };
      zoneTabs.push({ zone: state.zones[realIdx], index: realIdx, rect: zr });
      addHit(`zoneTab:${realIdx}`, zr, { kind: 'zoneTab', index: realIdx, z: 10 });
    }

    const tacticModes = ['press', 'hold', 'disengage'];
    const tacticBtns = [];
    for (let i = 0; i < tacticModes.length; i += 1) {
      const br = { x: tacticRect.x + 8, y: tacticRect.y + 68 + i * 31, w: RIGID.TACTIC_W - 16, h: 26 };
      tacticBtns.push({ mode: tacticModes[i], rect: br });
      addHit(`tactic:${tacticModes[i]}`, br, { kind: 'tactic', mode: tacticModes[i], z: 10 });
    }
    const tacticProgBtnRect = { x: tacticRect.x + 8, y: tacticRect.y + RIGID.TACTIC_H - 32, w: RIGID.TACTIC_W - 16, h: 24 };
    addHit('openTacticEditor', tacticProgBtnRect, { kind: 'openTacticEditor', z: 10 });

    const stageTop = topY + RIGID.TOP_H + 12;
    const stageBot = bottomY - 12;
    const stageRect = { x: M, y: stageTop, w: viewW - M * 2, h: Math.max(220, stageBot - stageTop) };

    // 5. CONTEXTUAL MODALS (ONLY Tactic Programmer & Spatial Physical Building Facility Drawer!)
    let overlayLayout = null;
    if (state.activeOverlay === 'tacticEditor') {
      const ow = Math.min(700, viewW - 40);
      const oh = Math.min(340, Math.max(276, stageRect.h));
      const ox = Math.round((viewW - ow) * 0.5);
      const oy = Math.round(stageTop + (stageRect.h - oh) * 0.5);
      const panelRect = { x: ox, y: oy, w: ow, h: oh };
      const closeRect = { x: ox + ow - 34, y: oy + 6, w: 26, h: 24 };
      const addRuleRect = { x: ox + 16, y: oy + oh - 38, w: 118, h: 26 };
      const saveRect = { x: ox + ow - 148, y: oy + oh - 38, w: 132, h: 26 };

      const ruleRows = [];
      for (let i = 0; i < state.tacticRules.length; i += 1) {
        const rule = state.tacticRules[i];
        const ry = oy + 50 + i * 54;
        if (ry + 46 > oy + oh - 46) break;
        const rowRect = { x: ox + 16, y: ry, w: ow - 32, h: 46 };
        const toggleRect = { x: rowRect.x + 10, y: ry + 12, w: 46, h: 22 };
        const condRect = { x: rowRect.x + 66, y: ry + 8, w: Math.round((rowRect.w - 138) * 0.55), h: 30 };
        const actionRect = { x: condRect.x + condRect.w + 26, y: ry + 8, w: rowRect.w - (condRect.x - rowRect.x) - condRect.w - 70, h: 30 };
        const delRect = { x: rowRect.x + rowRect.w - 34, y: ry + 11, w: 24, h: 24 };
        addHit(`ruleToggle:${rule.id}`, toggleRect, { kind: 'ruleToggle', ruleId: rule.id, z: 22 });
        addHit(`ruleCond:${rule.id}`, condRect, { kind: 'ruleCond', ruleId: rule.id, z: 22 });
        addHit(`ruleAct:${rule.id}`, actionRect, { kind: 'ruleAct', ruleId: rule.id, z: 22 });
        addHit(`ruleDel:${rule.id}`, delRect, { kind: 'ruleDel', ruleId: rule.id, z: 22 });
        ruleRows.push({ rule, rowRect, toggleRect, condRect, actionRect, delRect });
      }
      addHit('overlayClose', closeRect, { kind: 'overlayClose', z: 22 });
      addHit('ruleAdd', addRuleRect, { kind: 'ruleAdd', z: 22 });
      addHit('ruleSave', saveRect, { kind: 'ruleSave', z: 22 });
      addHit('overlayBody', panelRect, { kind: 'overlayBody', z: 18 });
      overlayLayout = { kind: 'tacticEditor', panelRect, closeRect, addRuleRect, saveRect, ruleRows };
    } else if (state.activeOverlay === 'facility') {
      const liveOffers = state.facilityOffers && state.facilityOffers[state.activeFacilityId];
      const activeFac = FACILITIES[state.activeFacilityId] || FACILITIES.blackmarket;
      const items = Array.isArray(liveOffers) && liveOffers.length > 0 ? liveOffers : activeFac.items;
      const ow = Math.min(680, viewW - 40);
      const rowStep = items.length >= 4 ? 64 : 72;
      const cardH = items.length >= 4 ? 58 : 64;
      const desiredH = 56 + Math.min(4, items.length) * rowStep;
      const oh = Math.min(350, Math.max(220, Math.min(desiredH, stageRect.h)));
      const ox = Math.round((viewW - ow) * 0.5);
      const oy = Math.round(stageTop + (stageRect.h - oh) * 0.5);
      const panelRect = { x: ox, y: oy, w: ow, h: oh };
      const closeRect = { x: ox + ow - 34, y: oy + 6, w: 26, h: 24 };
      const rerollRect = state.liveMode ? { x: ox + ow - 134, y: oy + 6, w: 94, h: 24 } : null;
      const itemCards = [];
      for (let i = 0; i < Math.min(4, items.length); i += 1) {
        const item = items[i];
        const iy = oy + 46 + i * rowStep;
        if (iy + cardH > oy + oh - 8) break;
        const ir = { x: ox + 16, y: iy, w: ow - 32, h: cardH };
        const buyRect = { x: ir.x + ir.w - 104, y: iy + Math.round((cardH - 28) * 0.5), w: 92, h: 28 };
        addHit(`facBuy:${item.id}`, buyRect, { kind: 'facilityBuy', item, z: 22 });
        itemCards.push({ item, rect: ir, buyRect });
      }
      if (rerollRect) addHit('facReroll', rerollRect, { kind: 'facilityReroll', facilityId: state.activeFacilityId, z: 22 });
      addHit('overlayClose', closeRect, { kind: 'overlayClose', z: 22 });
      addHit('overlayBody', panelRect, { kind: 'overlayBody', z: 18 });
      overlayLayout = { kind: 'facility', panelRect, closeRect, rerollRect, itemCards, facility: activeFac, building: selBld };
    }

    // 5B. MATCH VICTORY OVERLAY
    let victoryOverlay = null;
    if (state.matchState && state.matchState.status === 'victory') {
      const vw = Math.min(500, viewW - 40);
      const vh = 272;
      const vx = Math.round((viewW - vw) * 0.5);
      const vy = Math.round(stageTop + (stageRect.h - vh) * 0.5);
      const panelRect = { x: vx, y: vy, w: vw, h: vh };
      const rematchCityRect = { x: vx + Math.round((vw - 180) * 0.5), y: vy + vh - 46, w: 180, h: 32 };
      addHit('victoryRematchCity', rematchCityRect, { kind: 'victoryRematch', mode: 'city', z: 30 });
      addHit('victoryBody', panelRect, { kind: 'victoryBody', z: 28 });
      victoryOverlay = { panelRect, rematchCityRect };
    }

    // 6. UNIFIED OPERATIONS / MANUAL DEPLOY CONTEXTUAL OVERLAY
    let opOverlay = null;
    if (!state.activeOverlay && state.activeOperation) {
      const isDeploy = state.activeOperation === 'deploy';
      const opCard = isDeploy
        ? { id: 'deploy', name: '部署', accent: ns.TOKENS.COLOR.factionJade }
        : (OPERATION_CARDS.find((c) => c.id === state.activeOperation) || OPERATION_CARDS[0]);
      const barW = Math.min(580, viewW - 60);
      const barX = Math.round((viewW - barW) * 0.5);
      const barY = stageTop;
      const bannerRect = { x: barX, y: barY, w: barW, h: 40 };
      const cancelRect = { x: barX + barW - 72, y: barY + 8, w: 62, h: 24 };
      addHit('opCancel', cancelRect, { kind: 'opCancel', z: 16 });
      let confirmRect = null;
      if (!isDeploy && state.moveStep === 1 && Array.isArray(state.selectedOutOfCombatIds) && state.selectedOutOfCombatIds.length > 0) {
        confirmRect = { x: cancelRect.x - 86, y: barY + 8, w: 78, h: 24 };
        addHit('opConfirm', confirmRect, { kind: 'opConfirm', z: 16 });
      }
      const targetChips = [];
      if (state.activeOperation === 'move' && state.moveStep === 2 && !state.liveMode) {
        const chipW = 148, chipH = 42, cols = 3;
        const gridW = cols * chipW + (cols - 1) * 8;
        const gx = Math.round((viewW - gridW) * 0.5);
        const gy = barY + 50;
        for (let i = 0; i < NON_COMBAT_TARGETS.length; i += 1) {
          const col = i % cols, row = Math.floor(i / cols);
          const tr = { x: gx + col * (chipW + 8), y: gy + row * (chipH + 8), w: chipW, h: chipH };
          targetChips.push({ target: NON_COMBAT_TARGETS[i], rect: tr });
          addHit(`moveTarget:${NON_COMBAT_TARGETS[i].id}`, tr, { kind: 'moveTarget', target: NON_COMBAT_TARGETS[i], z: 16 });
        }
      }
      opOverlay = { kind: 'opFlow', opId: state.activeOperation, opCard, bannerRect, cancelRect, confirmRect, targetChips };
    }

    // 7. COMPACT MULTIPLAYER COMMAND & ROOM POPOVER (ONLY when clicking My Command Telemetry in liveMode!)
    let commandPopover = null;
    if (state.commandPopoverOpen && !state.activeOverlay) {
      const pw = 296;
      const ph = state.liveMode ? 214 : 92;
      const px = M;
      const py = topY + RIGID.TOP_H + 6;
      const rect = { x: px, y: py, w: pw, h: ph };
      const factionBtns = [];
      let inviteRect = null, speedRect = null, pauseRect = null, rematchRect = null;
      if (state.liveMode) {
        for (let i = 0; i < state.factions.length; i += 1) {
          const f = state.factions[i];
          const fy = py + 34 + i * 28;
          const claimR = { x: px + 10, y: fy, w: 186, h: 22 };
          const aiR = { x: px + 202, y: fy, w: 84, h: 22 };
          factionBtns.push({ faction: f, claimRect: claimR, aiRect: aiR });
          addHit(`cmdClaim:${f.id}`, claimR, { kind: 'factionClaim', factionId: f.id, z: 20 });
          addHit(`cmdAi:${f.id}`, aiR, { kind: 'factionAi', factionId: f.id, z: 20 });
        }
        const by1 = py + ph - 58;
        const by2 = py + ph - 30;
        const bW = Math.floor((pw - 32) / 3);
        speedRect = { x: px + 10, y: by1, w: bW, h: 22 };
        pauseRect = { x: px + 16 + bW, y: by1, w: bW, h: 22 };
        rematchRect = { x: px + 22 + bW * 2, y: by1, w: bW, h: 22 };
        inviteRect = { x: px + 10, y: by2, w: pw - 20, h: 22 };
        addHit('matchSpeed', speedRect, { kind: 'matchSpeed', z: 20 });
        addHit('matchPause', pauseRect, { kind: 'matchPause', z: 20 });
        addHit('matchRematch', rematchRect, { kind: 'matchRematch', z: 20 });
        addHit('matchInvite', inviteRect, { kind: 'matchInvite', z: 20 });
      }
      addHit('commandPopoverBody', rect, { kind: 'commandPopoverBody', z: 18 });
      commandPopover = { rect, factionBtns, inviteRect, speedRect, pauseRect, rematchRect };
    }

    hitRegions.sort((a, b) => (b.z || 0) - (a.z || 0));

    return {
      viewW,
      viewH,
      clockRect,
      myStatusRect,
      minimapRect,
      minimapMapRect,
      minimapBuildings,
      minimapActionRect,
      selBld,
      selBldHasFacility,
      floorBarRect,
      floorBtns,
      missionsRect,
      missionsHeaderRect,
      missionRows,
      rosterRect,
      rosterHandleRect,
      rosterSlots,
      rosterScaleY,
      opsRect,
      opCards,
      combatRect,
      combatSlots,
      tacticRect,
      zoneTabs,
      zonePrevRect,
      zoneNextRect,
      zoneWindowStart: winStart,
      tacticBtns,
      tacticProgBtnRect,
      stageRect,
      overlayLayout,
      victoryOverlay,
      opOverlay,
      commandPopover,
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
    RIGID,
    worldToMinimap,
    minimapToWorld,
    computeLayout,
    hitTest,
  };
})(window);

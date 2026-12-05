/**
 * Epoch City — Pure Flat Graphic Design Art Canvas GUI Renderer.
 * Renders ONLY the Game GUI (zero 3D/2D scene) in bold Constructivist / Swiss Graphic Game Poster style.
 */
(function initRender(globalScope) {
  'use strict';

  const ns = (globalScope.EpochGUI = globalScope.EpochGUI || {});
  const { COLOR } = ns.TOKENS;
  const { DAY_PHASES, VIEWPOINT_MODES, TACTIC_CONDITIONS, TACTIC_ACTIONS } = ns.DATA;
  const P = ns.PRIM;

  function getTierColor(tier) {
    if (tier === 'finisher') return COLOR.tierFinisher;
    if (tier === 'tactical') return COLOR.tierTactical;
    if (tier === 'special') return COLOR.tierSpecial;
    return COLOR.tierBasic;
  }

  function getDamageColor(dmgType) {
    if (dmgType === 'slash') return COLOR.dmgSlash;
    if (dmgType === 'pierce') return COLOR.dmgPierce;
    return COLOR.dmgBlunt;
  }

  function getStatusStyle(status) {
    if (status === 'combat') return { bg: COLOR.factionRed, ink: COLOR.textOnDark };
    if (status === 'guard') return { bg: COLOR.factionJade, ink: COLOR.textOnDark };
    if (status === 'prepared') return { bg: COLOR.factionAmber, ink: COLOR.inkDark };
    if (status === 'redeploy') return { bg: COLOR.inkSlate, ink: COLOR.textOnDark };
    return { bg: COLOR.inkDark, ink: COLOR.textOnDark };
  }

  /**
   * Layer 0: Silent neutral matte studio ground (NO game scene, ONLY subtle graphic viewport crop marks).
   */
  function drawStudioBackdrop(ctx, layout, state) {
    const phase = DAY_PHASES[state.dayPhaseIndex];
    ctx.fillStyle = phase.backdrop;
    ctx.fillRect(0, 0, layout.viewW, layout.viewH);

    // Subtle Swiss architectural viewport crop ticks around the empty center stage (zero scene elements!)
    const s = layout.stageRect;
    const isNight = phase.id === 'night';
    const tickCol = isNight ? 'rgba(245, 242, 235, 0.16)' : 'rgba(18, 21, 27, 0.15)';
    const arm = 14;
    ctx.save();
    ctx.strokeStyle = tickCol;
    ctx.lineWidth = 1.5;

    // 4 subtle viewport corner crop marks
    const corners = [
      [s.x, s.y, 1, 1],
      [s.x + s.w, s.y, -1, 1],
      [s.x, s.y + s.h, 1, -1],
      [s.x + s.w, s.y + s.h, -1, -1],
    ];
    for (let i = 0; i < corners.length; i += 1) {
      const [cx, cy, dx, dy] = corners[i];
      ctx.beginPath();
      ctx.moveTo(cx + dx * arm, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * arm);
      ctx.stroke();
    }

    // Minimal understated graphic plate label in the dead-center when no overlay is open
    if (!state.activeOverlay && !state.activeOperation) {
      const centerX = s.x + s.w * 0.5;
      const centerY = s.y + s.h * 0.5;
      P.drawText(ctx, 'EPOCH CITY // FLAT GRAPHIC GUI', centerX, centerY - 8, 360, P.font(700, 12, 'mono'), tickCol, 'center', 'middle');
      P.drawText(ctx, '纯界面画布 · 可点击操作卡、技能槽、昼夜时钟、城区设施与拼点详览交互', centerX, centerY + 12, 520, P.font(500, 12, 'sans'), tickCol, 'center', 'middle');
    }
    ctx.restore();
  }

  /**
   * Layer 1: Top Tactical Ribbon (Day/Night Dial + 4 Multiplayer Factions + Viewpoint + Facilities).
   */
  function drawTopBar(ctx, layout, state) {
    // 1A. Day/Night Horizon Dial
    const cr = layout.clockRect;
    const phase = DAY_PHASES[state.dayPhaseIndex];
    const clockHovered = state.hoveredHitId === 'clock';
    P.drawPlate(ctx, {
      x: cr.x, y: cr.y, w: cr.w, h: cr.h,
      cut: 10, mode: 'tr-bl',
      fill: clockHovered ? COLOR.inkCharcoal : COLOR.inkDark,
      stroke: COLOR.inkDark,
      lineWidth: 2,
      shadowOffset: 2,
      shadowColor: 'rgba(18,21,27,0.28)',
    });

    // Flat geometric Sun/Moon Horizon Arc
    const arcCx = cr.x + 36;
    const arcCy = cr.y + 39;
    const arcR = 21;
    ctx.save();
    ctx.beginPath();
    ctx.arc(arcCx, arcCy, arcR, Math.PI, Math.PI * 2);
    ctx.strokeStyle = COLOR.lineOnDark;
    ctx.lineWidth = 2;
    ctx.stroke();
    P.drawLine(ctx, arcCx - arcR - 5, arcCy, arcCx + arcR + 5, arcCy, COLOR.textSubOnDark, 1.5);

    // Celestial body along horizon arc
    const angle = Math.PI + phase.progress * Math.PI;
    const bodyX = arcCx + Math.cos(angle) * arcR;
    const bodyY = arcCy + Math.sin(angle) * arcR;
    ctx.beginPath();
    ctx.arc(bodyX, bodyY, 6, 0, Math.PI * 2);
    ctx.fillStyle = phase.sunVisible ? COLOR.factionAmber : COLOR.paperLight;
    ctx.fill();
    if (!phase.sunVisible) {
      ctx.beginPath();
      ctx.arc(bodyX + 2.5, bodyY - 1.5, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = COLOR.inkDark;
      ctx.fill();
    }
    ctx.restore();

    P.drawText(ctx, phase.clockText, cr.x + 68, cr.y + 20, 74, P.font(800, 18, 'mono'), COLOR.textOnDark, 'left', 'middle');
    const phaseTagBg = phase.id === 'night' ? COLOR.factionBlue : (phase.id === 'dusk' ? COLOR.factionRed : COLOR.factionAmber);
    const phaseTagInk = phase.id === 'day' || phase.id === 'dawn' ? COLOR.inkDark : COLOR.textOnDark;
    P.drawBadge(ctx, cr.x + 128, cr.y + 10, phase.label, phaseTagBg, phaseTagInk, 4);
    P.drawText(ctx, '昼夜循环 · 点击切换', cr.x + 68, cr.y + 40, 102, P.font(500, 10, 'sans'), COLOR.textSubOnDark, 'left', 'middle');

    // 1B. Multiplayer Faction Strip (4 Factions)
    const fr = layout.factionsRect;
    P.drawPlate(ctx, {
      x: fr.x, y: fr.y, w: fr.w, h: fr.h,
      cut: 10, mode: 'tr-bl',
      fill: COLOR.paperLight,
      stroke: COLOR.inkDark,
      lineWidth: 2,
      shadowOffset: 2,
      shadowColor: 'rgba(18,21,27,0.22)',
    });

    for (let i = 0; i < layout.factionCols.length; i += 1) {
      const col = layout.factionCols[i];
      const f = col.faction;
      const r = col.rect;
      const isHovered = state.hoveredHitId === `faction:${f.id}`;
      const isSelected = state.selectedFactionId === f.id;

      if (isHovered || isSelected) {
        ctx.fillStyle = isSelected ? f.soft : COLOR.paperMid;
        ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
      }
      if (i > 0) {
        P.drawLine(ctx, r.x, r.y + 6, r.x, r.y + r.h - 6, COLOR.lineMid, 1);
      }

      // Bold flat faction color pillar
      ctx.fillStyle = f.color;
      ctx.fillRect(r.x + 6, r.y + 8, 5, r.h - 16);

      const tx = r.x + 16;
      const availW = r.w - 22;
      const titleText = f.isPlayer ? `${f.name} [我方]` : f.name;
      P.drawText(ctx, titleText, tx, r.y + 16, availW - 34, P.font(800, 12, 'sans'), COLOR.textOnLight, 'left', 'middle');

      // Owned building count right aligned
      P.drawIcon(ctx, 'building', r.x + r.w - 30, r.y + 16, 11, f.color);
      P.drawText(ctx, `${f.buildings}`, r.x + r.w - 19, r.y + 16, 20, P.font(800, 12, 'mono'), COLOR.textOnLight, 'left', 'middle');

      // Subline metrics: Funds & Pure Energy
      const subText = f.isPlayer ? `资金 ${f.funds} · 纯能 ${f.pureEnergy}` : `纯能 ${f.pureEnergy} · ${f.activeAgents}人`;
      P.drawText(ctx, subText, tx, r.y + 37, availW, P.font(600, 11, 'mono'), COLOR.textSubOnLight, 'left', 'middle');
    }

    // 1C. Multi-Viewpoint Switcher Rail (Sliding flat indicator)
    const vr = layout.viewpointRect;
    P.drawPlate(ctx, {
      x: vr.x, y: vr.y, w: vr.w, h: vr.h,
      cut: 8, mode: 'tr-bl',
      fill: COLOR.inkDark,
      stroke: COLOR.inkDark,
      lineWidth: 2,
      shadowOffset: 2,
      shadowColor: 'rgba(18,21,27,0.28)',
    });
    const tabW = vr.w / VIEWPOINT_MODES.length;
    const sliderX = vr.x + 4 + state.viewpointIndicatorPos * tabW;
    P.drawPlate(ctx, {
      x: sliderX, y: vr.y + 4, w: tabW - 8, h: vr.h - 8,
      cut: 5, mode: 'tr',
      fill: COLOR.factionBlue,
      stroke: null,
    });
    for (let i = 0; i < layout.viewpointTabs.length; i += 1) {
      const tab = layout.viewpointTabs[i];
      const active = state.viewpointIndex === i;
      const hovered = state.hoveredHitId === `viewpoint:${i}`;
      const col = active ? COLOR.textOnDark : (hovered ? COLOR.paperLight : COLOR.textSubOnDark);
      P.drawText(ctx, tab.mode.label, tab.rect.x + tab.rect.w * 0.5, tab.rect.y + tab.rect.h * 0.5 + 1, tab.rect.w - 4, P.font(700, 12, 'sans'), col, 'center', 'middle');
    }

    // 1D. Urban Facilities Quick Buttons (黑市 / 工坊街 / 商店 / 训练场)
    for (let i = 0; i < layout.facilityBtns.length; i += 1) {
      const btn = layout.facilityBtns[i];
      const r = btn.rect;
      const active = state.activeOverlay === 'facility' && state.activeFacilityId === btn.id;
      const hovered = state.hoveredHitId === `facility:${btn.id}`;
      const fill = active ? COLOR.inkDark : (hovered ? COLOR.paperHover : COLOR.paperLight);
      const fg = active ? COLOR.textOnDark : COLOR.textOnLight;

      P.drawPlate(ctx, {
        x: r.x, y: r.y, w: r.w, h: r.h,
        cut: 7, mode: 'tr',
        fill,
        stroke: COLOR.inkDark,
        lineWidth: 2,
        shadowOffset: active ? 0 : 2,
        shadowColor: 'rgba(18,21,27,0.22)',
      });
      P.drawIcon(ctx, btn.id, r.x + r.w * 0.5, r.y + 20, 15, active ? COLOR.factionAmber : fg);
      P.drawText(ctx, btn.facility.shortName, r.x + r.w * 0.5, r.y + 40, r.w - 6, P.font(700, 11, 'sans'), fg, 'center', 'middle');

      // Hazard corner square on Black Market
      if (btn.id === 'blackmarket') {
        ctx.fillStyle = COLOR.factionRed;
        ctx.fillRect(r.x + 5, r.y + 5, 6, 6);
      }
    }
  }

  /**
   * Layer 2: Neatly Ordered Full Agent Roster Bar (On-Field vs Off-Field with Medical Speedup).
   */
  function drawRosterBar(ctx, layout, state) {
    // Draw vertical split pillar separating 场上 and 场下
    if (layout.splitDividerRect) {
      const d = layout.splitDividerRect;
      P.drawPlate(ctx, {
        x: d.x, y: d.y, w: d.w, h: d.h,
        cut: 5, mode: 'tr-bl',
        fill: COLOR.inkDark,
        stroke: COLOR.inkDark,
        lineWidth: 1.5,
      });
      P.drawText(ctx, '场', d.x + d.w * 0.5, d.y + 28, d.w, P.font(800, 11, 'sans'), COLOR.factionAmber, 'center', 'middle');
      P.drawText(ctx, '下', d.x + d.w * 0.5, d.y + 52, d.w, P.font(800, 11, 'sans'), COLOR.factionAmber, 'center', 'middle');
    }

    for (let i = 0; i < layout.rosterSlots.length; i += 1) {
      const slot = layout.rosterSlots[i];
      const ag = slot.agent;
      const r = slot.rect;
      const isSelected = state.selectedAgentId === ag.id;
      const isHovered = state.hoveredHitId === `roster:${ag.id}`;
      const isMoveMode = state.activeOperation === 'move';
      const isMoveSelected = isMoveMode && state.selectedOutOfCombatIds.indexOf(ag.id) >= 0;
      const isMoveLocked = isMoveMode && (ag.status === 'combat' || !ag.onField);

      const bg = !ag.onField ? COLOR.paperMid : (isHovered ? COLOR.paperHover : COLOR.paperLight);
      const borderCol = isMoveSelected ? COLOR.factionBlue : (isSelected ? COLOR.factionBlue : COLOR.inkDark);
      const borderW = isMoveSelected || isSelected ? 2.5 : 2;

      P.drawPlate(ctx, {
        x: r.x, y: r.y, w: r.w, h: r.h,
        cut: 9, mode: 'tr-bl',
        fill: bg,
        stroke: borderCol,
        lineWidth: borderW,
        shadowOffset: ag.onField ? 2 : 0,
        shadowColor: 'rgba(18,21,27,0.22)',
      });

      // Off-field or move-locked diagonal graphic hatch strip
      if (!ag.onField) {
        P.drawStripeBand(ctx, r.x + 2, r.y + 2, r.w - 4, 8, 'rgba(18,21,27,0.16)', 'transparent', 9, 4, 7, 'tr');
      } else if (isMoveLocked) {
        P.drawStripeBand(ctx, r.x + 2, r.y + 2, r.w - 4, r.h - 4, 'rgba(230,50,41,0.12)', 'transparent', 10, 4, 8, 'tr-bl');
      }

      // Left: Bauhaus Sphere+Cone Avatar + Level Pill
      const avSize = 50;
      const avX = r.x + 8;
      const avY = r.y + 9;
      P.drawAgentAvatar(ctx, avX, avY, avSize, ag, !ag.onField || isMoveLocked);

      P.drawPlate(ctx, {
        x: avX, y: avY + avSize + 3, w: avSize, h: 15,
        cut: 3, mode: 'tr',
        fill: COLOR.inkDark,
      });
      P.drawText(ctx, `LV.${ag.level}`, avX + avSize * 0.5, avY + avSize + 10.5, avSize - 2, P.font(700, 10, 'mono'), COLOR.textOnDark, 'center', 'middle');

      // Right Content Block
      const rx = avX + avSize + 8;
      const rw = r.w - avSize - 22;

      // Row 1: Name + Status Pill
      const stStyle = getStatusStyle(ag.status);
      const tagText = isMoveSelected ? '已选行动' : (isMoveLocked && ag.onField ? '交战锁定' : ag.statusLabel);
      ctx.save();
      ctx.font = P.font(700, 10, 'sans');
      const tagW = Math.min(62, Math.ceil(ctx.measureText(tagText).width) + 10);
      ctx.restore();
      P.drawText(ctx, ag.name, rx, r.y + 16, rw - tagW - 4, P.font(800, 13, 'sans'), COLOR.textOnLight, 'left', 'middle');

      const tagBg = isMoveSelected ? COLOR.factionBlue : stStyle.bg;
      const tagInk = isMoveSelected ? COLOR.textOnDark : stStyle.ink;
      P.drawPlate(ctx, { x: r.x + r.w - 8 - tagW, y: r.y + 7, w: tagW, h: 17, cut: 4, mode: 'tr', fill: tagBg });
      P.drawText(ctx, tagText, r.x + r.w - 8 - tagW * 0.5, r.y + 15.5, tagW - 4, P.font(700, 10, 'sans'), tagInk, 'center', 'middle');

      if (ag.onField) {
        // Row 2: HP Bar + tabular value
        const barW = Math.max(46, rw - 42);
        P.drawTacticalBar(ctx, rx, r.y + 30, barW, 6, ag.hpVisual / ag.maxHp, COLOR.hpFill, COLOR.hpTrackLight, 4);
        P.drawText(ctx, `${Math.round(ag.hp)}`, r.x + r.w - 8, r.y + 33, 38, P.font(700, 10, 'mono'), COLOR.hpFill, 'right', 'middle');

        // Row 3: Balance Bar + tabular value
        P.drawTacticalBar(ctx, rx, r.y + 43, barW, 5, ag.balanceVisual / ag.maxBalance, COLOR.balanceFill, COLOR.balanceTrackLight, 4);
        P.drawText(ctx, `${Math.round(ag.balance)}`, r.x + r.w - 8, r.y + 45.5, 38, P.font(700, 10, 'mono'), COLOR.balanceFill, 'right', 'middle');

        // Row 4: Pure Energy + Ammo + Skill Readiness Pips
        P.drawIcon(ctx, 'energy', rx + 5, r.y + 66, 10, COLOR.pureEnergyFill);
        P.drawText(ctx, `${ag.pureEnergy}`, rx + 13, r.y + 66, 26, P.font(700, 11, 'mono'), COLOR.pureEnergyFill, 'left', 'middle');

        if (ag.usesAmmo) {
          P.drawIcon(ctx, 'ammo', rx + 42, r.y + 66, 10, COLOR.inkDark);
          P.drawText(ctx, `${ag.ammo}/${ag.maxAmmo}`, rx + 50, r.y + 66, 38, P.font(700, 10, 'mono'), COLOR.textOnLight, 'left', 'middle');
        } else {
          P.drawText(ctx, '近战', rx + 40, r.y + 66, 30, P.font(600, 10, 'sans'), COLOR.textSubOnLight, 'left', 'middle');
        }

        // 3 compact skill-readiness geometric squares on far right (常 / 特 / 决)
        const pipColors = [COLOR.tierBasic, COLOR.tierSpecial, COLOR.tierFinisher];
        const pipStartX = r.x + r.w - 32;
        for (let p = 0; p < 3; p += 1) {
          const ready = ag.pureEnergy >= (p + 1) * 12;
          ctx.fillStyle = ready ? pipColors[p] : COLOR.paperTrack;
          ctx.fillRect(pipStartX + p * 8, r.y + 62, 6, 7);
        }
      } else {
        // Off-Field Redeploy Countdown + Medical Speedup Button
        const ratio = ag.redeployTotal > 0 ? Math.max(0, 1 - ag.redeployRemain / ag.redeployTotal) : 1;
        P.drawText(ctx, `再部署冷却 ${ag.redeployRemain.toFixed(1)}s`, rx, r.y + 34, rw, P.font(800, 12, 'mono'), COLOR.inkDark, 'left', 'middle');
        P.drawTacticalBar(ctx, rx, r.y + 46, rw, 6, ratio, COLOR.factionJade, COLOR.paperTrack, 5);

        P.drawText(ctx, ag.medicalUsed ? '已医疗加速' : '场下整备', rx, r.y + 67, rw - 72, P.font(600, 10, 'sans'), COLOR.textSubOnLight, 'left', 'middle');

        if (slot.medicalBtnRect) {
          const mb = slot.medicalBtnRect;
          const mHov = state.hoveredHitId === `medical:${ag.id}`;
          const mBg = ag.medicalUsed ? COLOR.paperTrack : (mHov ? COLOR.inkDark : COLOR.factionJade);
          const mInk = ag.medicalUsed ? COLOR.textMutedOnLight : COLOR.textOnDark;
          P.drawPlate(ctx, { x: mb.x, y: mb.y, w: mb.w, h: mb.h, cut: 4, mode: 'tr', fill: mBg });
          P.drawIcon(ctx, 'medical', mb.x + 11, mb.y + mb.h * 0.5, 9, mInk);
          P.drawText(ctx, '医疗加速', mb.x + 19, mb.y + mb.h * 0.5 + 0.5, mb.w - 22, P.font(700, 10, 'sans'), mInk, 'left', 'middle');
        }
      }
    }
  }

  /**
   * Layer 3: Left Multi-Objective Mission Tracker + Top-Right Quick Engagement Trigger.
   */
  function drawStageWidgets(ctx, layout, state) {
    // 3A. Mission Tracker
    const mr = layout.missionRect;
    P.drawPlate(ctx, {
      x: mr.x, y: mr.y, w: mr.w, h: mr.h,
      cut: 10, mode: 'tr-bl',
      fill: COLOR.paperLight,
      stroke: COLOR.inkDark,
      lineWidth: 2,
      shadowOffset: 3,
      shadowColor: 'rgba(18,21,27,0.22)',
    });

    // Header Bar
    const hH = 30;
    P.drawPlate(ctx, {
      x: mr.x, y: mr.y, w: mr.w, h: hH,
      cut: 10, mode: 'tr',
      fill: COLOR.inkDark,
    });
    ctx.fillStyle = COLOR.factionBlue;
    ctx.fillRect(mr.x + 10, mr.y + 8, 4, 14);
    P.drawText(ctx, `城市多线任务 [${state.missions.length}]`, mr.x + 20, mr.y + 15.5, 190, P.font(800, 12, 'sans'), COLOR.textOnDark, 'left', 'middle');
    const toggleLabel = state.missionsCollapsed ? '展开 +' : '收起 −';
    P.drawText(ctx, toggleLabel, mr.x + mr.w - 14, mr.y + 15.5, 52, P.font(700, 11, 'sans'), COLOR.textSubOnDark, 'right', 'middle');

    if (state.missionsExpandVisual > 0.12) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(mr.x + 2, mr.y + hH, mr.w - 4, Math.max(0, mr.h - hH - 2));
      ctx.clip();

      let curY = mr.y + hH + 8;
      for (let i = 0; i < state.missions.length; i += 1) {
        const m = state.missions[i];
        const tagBg = m.priority === 'danger' ? COLOR.factionRed : (m.priority === 'primary' ? COLOR.factionBlue : COLOR.inkDark);
        const tagW = P.drawBadge(ctx, mr.x + 10, curY, m.tag, tagBg, COLOR.textOnDark, 4);
        P.drawText(ctx, m.title, mr.x + 16 + tagW, curY + 9.5, mr.w - tagW - 66, P.font(700, 12, 'sans'), COLOR.textOnLight, 'left', 'middle');
        P.drawText(ctx, m.progressText, mr.x + mr.w - 10, curY + 9.5, 42, P.font(800, 11, 'mono'), tagBg, 'right', 'middle');

        P.drawText(ctx, m.detail, mr.x + 10, curY + 29, mr.w - 20, P.font(500, 11, 'sans'), COLOR.textSubOnLight, 'left', 'middle');
        P.drawTacticalBar(ctx, mr.x + 10, curY + 41, mr.w - 20, 5, m.progress, tagBg, COLOR.paperTrack, 5);

        curY += 58;
        if (i < state.missions.length - 1) {
          P.drawLine(ctx, mr.x + 10, curY - 5, mr.x + mr.w - 10, curY - 5, COLOR.lineMid, 1);
        }
      }
      ctx.restore();
    }

    // 3B. Top-Right Quick Active Engagement Tag (One-click opens Clash & 4-Zone Breakdown)
    const qr = layout.quickClashRect;
    const qHov = state.hoveredHitId === 'quickClash';
    P.drawPlate(ctx, {
      x: qr.x, y: qr.y, w: qr.w, h: qr.h,
      cut: 9, mode: 'tr-bl',
      fill: qHov ? COLOR.factionRed : COLOR.inkDark,
      stroke: COLOR.inkDark,
      lineWidth: 2,
      shadowOffset: 3,
      shadowColor: 'rgba(18,21,27,0.25)',
    });
    ctx.fillStyle = qHov ? COLOR.paperLight : COLOR.factionRed;
    ctx.fillRect(qr.x + 10, qr.y + 10, 8, 22);
    P.drawText(ctx, '中心塔楼 4F 交战中', qr.x + 26, qr.y + 15, 160, P.font(800, 12, 'sans'), COLOR.textOnDark, 'left', 'middle');
    P.drawText(ctx, '点击查看拼点骰面与四乘区', qr.x + 26, qr.y + 30, 164, P.font(500, 10, 'sans'), qHov ? COLOR.paperLight : COLOR.textSubOnDark, 'left', 'middle');
    P.drawIcon(ctx, 'dice', qr.x + qr.w - 22, qr.y + qr.h * 0.5, 16, COLOR.textOnDark);
  }

  /**
   * Layer 4: Bottom Split Command Deck — STRICTLY Split: Operations (Left) | Combat (Right).
   */
  function drawBottomDeck(ctx, layout, state) {
    // 4A. LEFT ZONE — 操作区 (Non-Combat Agents Only)
    const or = layout.opsRect;
    P.drawPlate(ctx, {
      x: or.x, y: or.y, w: or.w, h: or.h,
      cut: 12, mode: 'tr-bl',
      fill: COLOR.paperLight,
      stroke: COLOR.inkDark,
      lineWidth: 2,
      shadowOffset: 3,
      shadowColor: 'rgba(18,21,27,0.26)',
    });
    // Header
    P.drawPlate(ctx, { x: or.x, y: or.y, w: or.w, h: 28, cut: 12, mode: 'tr', fill: COLOR.inkDark });
    ctx.fillStyle = COLOR.factionBlue;
    ctx.fillRect(or.x + 10, or.y + 7, 5, 14);
    P.drawText(ctx, 'OPS // 操作区', or.x + 21, or.y + 14.5, 150, P.font(800, 13, 'sans'), COLOR.textOnDark, 'left', 'middle');
    const outCount = state.agents.filter((a) => a.onField && a.status !== 'combat').length;
    P.drawText(ctx, `非交战代理人专用 · 可用 ${outCount} 名`, or.x + or.w - 14, or.y + 14.5, 220, P.font(600, 11, 'sans'), COLOR.textSubOnDark, 'right', 'middle');

    // 4 Flat Graphic Operation Cards
    for (let i = 0; i < layout.opCards.length; i += 1) {
      const item = layout.opCards[i];
      const card = item.card;
      const r = item.rect;
      const isActive = state.activeOperation === card.id;
      const isHovered = state.hoveredHitId === `op:${card.id}`;

      const bg = isActive ? COLOR.inkDark : (isHovered ? COLOR.paperHover : COLOR.paperMid);
      const fg = isActive ? COLOR.textOnDark : COLOR.textOnLight;
      const subFg = isActive ? COLOR.textSubOnDark : COLOR.textSubOnLight;

      P.drawPlate(ctx, {
        x: r.x, y: r.y, w: r.w, h: r.h,
        cut: 9, mode: 'tr-bl',
        fill: bg,
        stroke: isActive ? card.accent : COLOR.inkDark,
        lineWidth: isActive ? 2.5 : 1.5,
      });

      // Top pigment bar
      ctx.fillStyle = card.accent;
      ctx.fillRect(r.x + 2, r.y + 2, r.w - 12, 6);

      // Keycap top-left
      P.drawKeycap(ctx, r.x + 8, r.y + 14, 21, card.hotkey, isActive, card.accent);

      // Large Bold Flat Icon Square in upper middle
      const iconBox = 40;
      const ix = r.x + (r.w - iconBox) * 0.5;
      const iy = r.y + 38;
      P.drawPlate(ctx, {
        x: ix, y: iy, w: iconBox, h: iconBox,
        cut: 6, mode: 'tr',
        fill: isActive ? COLOR.inkCharcoal : COLOR.paperLight,
        stroke: isActive ? card.accent : COLOR.inkDark,
        lineWidth: 1.5,
      });
      P.drawIcon(ctx, card.id, ix + iconBox * 0.5, iy + iconBox * 0.5, 20, isActive ? COLOR.textOnDark : card.accent);

      // Title + Tag + Concise Rules
      P.drawText(ctx, card.name, r.x + r.w * 0.5, r.y + 96, r.w - 10, P.font(800, 14, 'sans'), fg, 'center', 'middle');
      P.drawPlate(ctx, {
        x: r.x + 12, y: r.y + 108, w: r.w - 24, h: 17,
        cut: 4, mode: 'tr',
        fill: isActive ? card.accent : COLOR.inkDark,
      });
      const tagInk = isActive && card.accent === COLOR.factionAmber ? COLOR.inkDark : COLOR.textOnDark;
      P.drawText(ctx, card.tag, r.x + r.w * 0.5, r.y + 116.5, r.w - 28, P.font(700, 10, 'sans'), tagInk, 'center', 'middle');

      P.drawText(ctx, card.ruleLine1, r.x + r.w * 0.5, r.y + 139, r.w - 10, P.font(500, 10, 'sans'), subFg, 'center', 'middle');
      P.drawText(ctx, card.ruleLine2, r.x + r.w * 0.5, r.y + 154, r.w - 10, P.font(500, 10, 'sans'), subFg, 'center', 'middle');
    }

    // 4B. RIGHT ZONE — 战斗区 (In-Combat Agents + Zone Tactics)
    const cr = layout.combatRect;
    P.drawPlate(ctx, {
      x: cr.x, y: cr.y, w: cr.w, h: cr.h,
      cut: 12, mode: 'tr-bl',
      fill: COLOR.paperLight,
      stroke: COLOR.inkDark,
      lineWidth: 2,
      shadowOffset: 3,
      shadowColor: 'rgba(18,21,27,0.26)',
    });
    // Header
    P.drawPlate(ctx, { x: cr.x, y: cr.y, w: cr.w, h: 28, cut: 12, mode: 'tr', fill: COLOR.inkDark });
    ctx.fillStyle = COLOR.factionRed;
    ctx.fillRect(cr.x + 10, cr.y + 7, 5, 14);
    P.drawText(ctx, 'CMB // 战斗区', cr.x + 21, cr.y + 14.5, 140, P.font(800, 13, 'sans'), COLOR.textOnDark, 'left', 'middle');
    P.drawText(ctx, `交战代理人 ${layout.combatAgentCards.length} 名 · 手牌权重 特攻:战技:决战技 = 3:2:1`, cr.x + 150, cr.y + 14.5, cr.w - 310, P.font(600, 11, 'sans'), COLOR.textSubOnDark, 'left', 'middle');

    // Clash Inspector Header Button
    const cb = layout.clashBtnRect;
    const cbHov = state.hoveredHitId === 'openClash' || state.activeOverlay === 'clash';
    P.drawPlate(ctx, {
      x: cb.x, y: cb.y, w: cb.w, h: cb.h,
      cut: 5, mode: 'tr',
      fill: cbHov ? COLOR.factionAmber : COLOR.factionRed,
    });
    P.drawIcon(ctx, 'dice', cb.x + 14, cb.y + cb.h * 0.5, 11, cbHov ? COLOR.inkDark : COLOR.textOnDark);
    P.drawText(ctx, '拼点与乘区详览', cb.x + 24, cb.y + cb.h * 0.5 + 0.5, cb.w - 28, P.font(800, 11, 'sans'), cbHov ? COLOR.inkDark : COLOR.textOnDark, 'left', 'middle');

    // In-Combat Agent Skill Modules (EXACT user layout!)
    for (let i = 0; i < layout.combatAgentCards.length; i += 1) {
      drawCombatAgentModule(ctx, layout.combatAgentCards[i], state);
    }

    // Rightmost: Engagement Zone Tactic Module (强压 / 持衡 / 撤离 + 战术编程)
    drawZoneTacticPanel(ctx, layout, state);
  }

  function drawCombatAgentModule(ctx, cardLayout, state) {
    const { agent, rect: r, ghostRect, slotQRect, slotERect } = cardLayout;
    const isCardHovered = state.hoveredCombatAgentId === agent.id;

    P.drawPlate(ctx, {
      x: r.x, y: r.y, w: r.w, h: r.h,
      cut: 10, mode: 'tr-bl',
      fill: isCardHovered ? COLOR.paperHover : COLOR.paperMid,
      stroke: isCardHovered ? COLOR.factionBlue : COLOR.inkDark,
      lineWidth: isCardHovered ? 2.5 : 1.5,
    });

    // TOP OVERVIEW BAND: Emblem + Name + HP Bar + Balance Bar + Auto 3:2:1 Indicator
    const avSize = 44;
    const avX = r.x + 8;
    const avY = r.y + 7;
    P.drawAgentAvatar(ctx, avX, avY, avSize, agent, false);

    const tx = avX + avSize + 8;
    const tw = r.w - avSize - 24;

    // Name + Auto 3:2:1 pill
    P.drawText(ctx, agent.name, tx, r.y + 15, tw - 110, P.font(800, 13, 'sans'), COLOR.textOnLight, 'left', 'middle');
    const autoBadgeText = `自动3:2:1 · ${agent.deck.autoActive}`;
    const autoW = 104;
    P.drawPlate(ctx, { x: r.x + r.w - 8 - autoW, y: r.y + 6, w: autoW, h: 17, cut: 4, mode: 'tr', fill: COLOR.inkDark });
    P.drawText(ctx, autoBadgeText, r.x + r.w - 8 - autoW * 0.5, r.y + 14.5, autoW - 6, P.font(600, 10, 'sans'), COLOR.textSubOnDark, 'center', 'middle');

    // HP & Balance Bars
    const halfBarW = Math.floor((tw - 10) * 0.5);
    P.drawText(ctx, `生命 ${Math.round(agent.hp)}/${agent.maxHp}`, tx, r.y + 30, halfBarW, P.font(700, 10, 'mono'), COLOR.hpFill, 'left', 'middle');
    P.drawTacticalBar(ctx, tx, r.y + 37, halfBarW, 6, agent.hpVisual / agent.maxHp, COLOR.hpFill, COLOR.hpTrackLight, 4);

    const balX = tx + halfBarW + 10;
    P.drawText(ctx, `平衡 ${Math.round(agent.balance)}/${agent.maxBalance}`, balX, r.y + 30, halfBarW, P.font(700, 10, 'mono'), COLOR.balanceFill, 'left', 'middle');
    P.drawTacticalBar(ctx, balX, r.y + 37, halfBarW, 6, agent.balanceVisual / agent.maxBalance, COLOR.balanceFill, COLOR.balanceTrackLight, 4);

    // Pure Energy + Ammo mini bar under overview
    P.drawIcon(ctx, 'energy', tx + 4, r.y + 50, 9, COLOR.pureEnergyFill);
    P.drawText(ctx, `纯能 ${agent.pureEnergy}`, tx + 12, r.y + 50, 62, P.font(700, 10, 'mono'), COLOR.pureEnergyFill, 'left', 'middle');
    if (agent.usesAmmo) {
      P.drawIcon(ctx, 'ammo', tx + 76, r.y + 50, 9, COLOR.inkDark);
      P.drawText(ctx, `弹药 ${agent.ammo}/${agent.maxAmmo}`, tx + 85, r.y + 50, 74, P.font(700, 10, 'mono'), COLOR.textOnLight, 'left', 'middle');
    }

    // BOTTOM SKILL ROW: Far-Left Translucent Ghost Next-Skill + Slot Q + Slot E
    // 1. Far-Left Ghost Next-Skill Preview
    const gr = ghostRect;
    const ghostSkill = agent.deck.nextGhost;
    ctx.save();
    ctx.globalAlpha = 0.56;
    P.drawPlate(ctx, {
      x: gr.x, y: gr.y, w: gr.w, h: gr.h,
      cut: 6, mode: 'tr',
      fill: COLOR.paperLight,
      stroke: COLOR.lineDark,
      lineWidth: 1.5,
      dashed: true,
    });
    ctx.fillStyle = getTierColor(ghostSkill.tier);
    ctx.fillRect(gr.x + 2, gr.y + 2, gr.w - 9, 4);
    P.drawText(ctx, '下一技能', gr.x + gr.w * 0.5, gr.y + 15, gr.w - 4, P.font(700, 9, 'sans'), COLOR.textSubOnLight, 'center', 'middle');
    P.drawIcon(ctx, ghostSkill.dmgType, gr.x + gr.w * 0.5, gr.y + 38, 16, getDamageColor(ghostSkill.dmgType));
    P.drawText(ctx, ghostSkill.name, gr.x + gr.w * 0.5, gr.y + 60, gr.w - 6, P.font(700, 10, 'sans'), COLOR.textOnLight, 'center', 'middle');
    P.drawText(ctx, ghostSkill.tierLabel, gr.x + gr.w * 0.5, gr.y + 72, gr.w - 6, P.font(600, 9, 'sans'), getTierColor(ghostSkill.tier), 'center', 'middle');
    ctx.restore();

    // 2. Slot 1 (Q) & Slot 2 (E)
    drawManualSkillSlot(ctx, slotQRect, agent, agent.deck.slotQ, 'Q', isCardHovered, state.hoveredHitId === `skill:${agent.id}:Q`, agent.deck.flashQ);
    drawManualSkillSlot(ctx, slotERect, agent, agent.deck.slotE, 'E', isCardHovered, state.hoveredHitId === `skill:${agent.id}:E`, agent.deck.flashE);

    // Footer Hover-Cast Affordance Bar
    const footY = r.y + r.h - 11;
    const hintCol = isCardHovered ? COLOR.factionBlue : COLOR.textSubOnLight;
    const hintText = isCardHovered ? '已锁定角色 · 按 [Q] / [E] 立即释放左右技能槽' : '悬停角色模块 · 按 Q / E 释放左右槽位';
    P.drawText(ctx, hintText, r.x + r.w * 0.5, footY, r.w - 16, P.font(isCardHovered ? 800 : 600, 10, 'sans'), hintCol, 'center', 'middle');
  }

  function drawManualSkillSlot(ctx, r, agent, skill, keyLabel, parentHovered, slotHovered, flashVal) {
    const tierColor = getTierColor(skill.tier);
    const dmgColor = getDamageColor(skill.dmgType);
    const canAfford = agent.pureEnergy >= skill.pureCost && (!agent.usesAmmo || agent.ammo >= skill.ammoCost);

    const fill = slotHovered ? COLOR.inkDark : COLOR.paperLight;
    const fg = slotHovered ? COLOR.textOnDark : COLOR.textOnLight;
    const subFg = slotHovered ? COLOR.textSubOnDark : COLOR.textSubOnLight;

    P.drawPlate(ctx, {
      x: r.x, y: r.y, w: r.w, h: r.h,
      cut: 7, mode: 'tr-bl',
      fill,
      stroke: slotHovered || parentHovered ? tierColor : COLOR.inkDark,
      lineWidth: slotHovered ? 2.5 : 1.5,
    });

    // Top Tier Color Ribbon
    ctx.fillStyle = tierColor;
    ctx.fillRect(r.x + 2, r.y + 2, r.w - 10, 5);

    // Keycap [Q] or [E]
    P.drawKeycap(ctx, r.x + 6, r.y + 11, 20, keyLabel, parentHovered || slotHovered, tierColor);

    // Tier label right aligned
    P.drawText(ctx, skill.tierLabel, r.x + r.w - 7, r.y + 20, 44, P.font(800, 10, 'sans'), tierColor, 'right', 'middle');

    // Skill Name
    P.drawText(ctx, skill.name, r.x + 8, r.y + 41, r.w - 14, P.font(800, 13, 'sans'), canAfford ? fg : COLOR.textMutedOnLight, 'left', 'middle');

    // Dice notation + Damage type icon
    P.drawIcon(ctx, skill.dmgType, r.x + 12, r.y + 57, 10, dmgColor);
    P.drawText(ctx, skill.diceText, r.x + 21, r.y + 57, r.w - 26, P.font(600, 10, 'mono'), subFg, 'left', 'middle');

    // Resource cost footer
    const costStr = skill.ammoCost > 0 ? `纯能 ${skill.pureCost} · 弹 ${skill.ammoCost}` : `纯能 ${skill.pureCost}`;
    P.drawText(ctx, costStr, r.x + 8, r.y + 72, r.w - 14, P.font(700, 10, 'mono'), canAfford ? COLOR.pureEnergyFill : COLOR.factionRed, 'left', 'middle');

    // Brief crisp flat cast flash pulse
    if (flashVal > 0.02) {
      ctx.save();
      ctx.globalAlpha = flashVal * 0.65;
      P.drawPlate(ctx, { x: r.x, y: r.y, w: r.w, h: r.h, cut: 7, mode: 'tr-bl', fill: tierColor });
      ctx.restore();
    }
  }

  function drawZoneTacticPanel(ctx, layout, state) {
    const tr = layout.tacticRect;
    P.drawPlate(ctx, {
      x: tr.x, y: tr.y, w: tr.w, h: tr.h,
      cut: 10, mode: 'tr-bl',
      fill: COLOR.inkDark,
      stroke: COLOR.inkDark,
      lineWidth: 2,
    });

    P.drawText(ctx, '战区战术', tr.x + 10, tr.y + 13, 80, P.font(800, 11, 'sans'), COLOR.factionAmber, 'left', 'middle');
    P.drawBadge(ctx, tr.x + tr.w - 58, tr.y + 4, '2v1 优', COLOR.factionBlue, COLOR.textOnDark, 4);
    P.drawText(ctx, state.activeZoneName, tr.x + 10, tr.y + 28, tr.w - 20, P.font(700, 11, 'sans'), COLOR.textOnDark, 'left', 'middle');

    const meta = {
      press: { label: '强压', sub: '高攻打断', color: COLOR.tacticPress },
      hold: { label: '持衡', sub: '稳健保衡', color: COLOR.tacticHold },
      disengage: { label: '撤离', sub: '寻机脱战', color: COLOR.tacticDisengage },
    };

    for (let i = 0; i < layout.tacticBtns.length; i += 1) {
      const tb = layout.tacticBtns[i];
      const info = meta[tb.mode];
      const active = state.activeTactic === tb.mode;
      const hov = state.hoveredHitId === `tactic:${tb.mode}`;

      P.drawPlate(ctx, {
        x: tb.rect.x, y: tb.rect.y, w: tb.rect.w, h: tb.rect.h,
        cut: 6, mode: 'tr',
        fill: active ? info.color : (hov ? COLOR.inkSlate : COLOR.inkCharcoal),
        stroke: active ? COLOR.paperLight : COLOR.lineOnDark,
        lineWidth: active ? 2 : 1,
      });
      P.drawIcon(ctx, tb.mode, tb.rect.x + 16, tb.rect.y + tb.rect.h * 0.5, 13, active ? COLOR.textOnDark : info.color);
      P.drawText(ctx, info.label, tb.rect.x + 30, tb.rect.y + tb.rect.h * 0.5 + 0.5, 48, P.font(800, 12, 'sans'), COLOR.textOnDark, 'left', 'middle');
      P.drawText(ctx, info.sub, tb.rect.x + tb.rect.w - 8, tb.rect.y + tb.rect.h * 0.5 + 0.5, 64, P.font(500, 10, 'sans'), active ? COLOR.paperLight : COLOR.textSubOnDark, 'right', 'middle');
    }

    const pb = layout.tacticProgBtnRect;
    const pHov = state.hoveredHitId === 'openTacticEditor' || state.activeOverlay === 'tacticEditor';
    P.drawPlate(ctx, {
      x: pb.x, y: pb.y, w: pb.w, h: pb.h,
      cut: 5, mode: 'tr',
      fill: pHov ? COLOR.factionAmber : COLOR.paperLight,
    });
    P.drawIcon(ctx, 'code', pb.x + 16, pb.y + pb.h * 0.5, 12, COLOR.inkDark);
    P.drawText(ctx, `战术编程 (${state.tacticRules.length})`, pb.x + 28, pb.y + pb.h * 0.5 + 0.5, pb.w - 34, P.font(800, 11, 'sans'), COLOR.inkDark, 'left', 'middle');
  }

  /**
   * Layer 5A: Active Operations Overlays (Move Radial Cursor Ring / Guard Preview / Retreat Comparison).
   */
  function drawOperationOverlays(ctx, layout, state) {
    const ov = layout.opOverlay;
    if (!ov) return;

    if (ov.kind === 'move') {
      const br = ov.bannerRect;
      P.drawPlate(ctx, {
        x: br.x, y: br.y, w: br.w, h: br.h,
        cut: 10, mode: 'tr-bl',
        fill: COLOR.inkDark,
        stroke: COLOR.factionBlue,
        lineWidth: 2,
        shadowOffset: 3,
      });
      const stepBadge = state.moveStep === 1 ? '步骤 1/2' : '步骤 2/2';
      const stepMsg = state.moveStep === 1
        ? `滚轮缩放选区半径 (R = ${state.radialRadiusMeters}m) · 点击画布确认选中的非交战代理人`
        : '选择非交战移动目标 · 途中遇敌将自动触发动态交战';
      P.drawBadge(ctx, br.x + 10, br.y + 11, stepBadge, COLOR.factionBlue, COLOR.textOnDark, 4);
      P.drawText(ctx, stepMsg, br.x + 76, br.y + 21.5, br.w - 160, P.font(700, 12, 'sans'), COLOR.textOnDark, 'left', 'middle');

      const cr = ov.cancelRect;
      P.drawPlate(ctx, { x: cr.x, y: cr.y, w: cr.w, h: cr.h, cut: 4, mode: 'tr', fill: COLOR.inkSlate });
      P.drawText(ctx, '取消 Esc', cr.x + cr.w * 0.5, cr.y + cr.h * 0.5 + 0.5, cr.w - 4, P.font(700, 10, 'sans'), COLOR.textOnDark, 'center', 'middle');

      // Step 2: Non-combat target graphic chips
      if (state.moveStep === 2) {
        for (let i = 0; i < ov.targetChips.length; i += 1) {
          const item = ov.targetChips[i];
          const tr = item.rect;
          const hov = state.hoveredHitId === `moveTarget:${item.target.id}`;
          P.drawPlate(ctx, {
            x: tr.x, y: tr.y, w: tr.w, h: tr.h,
            cut: 7, mode: 'tr',
            fill: hov ? COLOR.factionBlue : COLOR.paperLight,
            stroke: COLOR.inkDark,
            lineWidth: 2,
            shadowOffset: 2,
          });
          P.drawText(ctx, item.target.kind, tr.x + 10, tr.y + 14, tr.w - 20, P.font(700, 10, 'sans'), hov ? COLOR.factionBlueTint : COLOR.factionBlue, 'left', 'middle');
          P.drawText(ctx, item.target.label, tr.x + 10, tr.y + 30, tr.w - 20, P.font(800, 12, 'sans'), hov ? COLOR.textOnDark : COLOR.textOnLight, 'left', 'middle');
        }
      }

      // Live Pointer-Attached Flat Graphic Reticle (inside open center stage)
      const s = layout.stageRect;
      if (state.pointerY >= s.y && state.pointerY <= s.y + s.h) {
        ctx.save();
        if (state.moveStep === 1) {
          const rad = state.radialRadiusVisualPx;
          // Flat translucent cobalt fill ring
          ctx.beginPath();
          ctx.arc(state.pointerX, state.pointerY, rad, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(20, 99, 243, 0.10)';
          ctx.fill();
          ctx.strokeStyle = COLOR.factionBlue;
          ctx.lineWidth = 2.5;
          ctx.stroke();

          // Outer dashed precision tick circle
          ctx.setLineDash([8, 6]);
          ctx.beginPath();
          ctx.arc(state.pointerX, state.pointerY, rad + 8, 0, Math.PI * 2);
          ctx.strokeStyle = COLOR.inkDark;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.setLineDash([]);

          // 4 cardinal compass ticks
          for (let a = 0; a < 4; a += 1) {
            const ang = (a * Math.PI) / 2;
            const x1 = state.pointerX + Math.cos(ang) * (rad - 7);
            const y1 = state.pointerY + Math.sin(ang) * (rad - 7);
            const x2 = state.pointerX + Math.cos(ang) * (rad + 7);
            const y2 = state.pointerY + Math.sin(ang) * (rad + 7);
            P.drawLine(ctx, x1, y1, x2, y2, COLOR.inkDark, 2);
          }

          // Center cross + readout chip
          P.drawLine(ctx, state.pointerX - 8, state.pointerY, state.pointerX + 8, state.pointerY, COLOR.factionBlue, 2);
          P.drawLine(ctx, state.pointerX, state.pointerY - 8, state.pointerX, state.pointerY + 8, COLOR.factionBlue, 2);

          const tagW = 144;
          const tagX = (state.pointerX + rad + 14 + tagW > layout.viewW - 14)
            ? (state.pointerX - rad - 14 - tagW)
            : (state.pointerX + rad + 14);
          const tagY = Math.max(s.y + 4, Math.min(s.y + s.h - 48, state.pointerY - 22));
          P.drawPlate(ctx, { x: tagX, y: tagY, w: tagW, h: 44, cut: 6, mode: 'tr', fill: COLOR.inkDark, stroke: COLOR.factionBlue, lineWidth: 1.5 });
          P.drawText(ctx, `半径 R = ${state.radialRadiusMeters}m`, tagX + 10, tagY + 14, 124, P.font(800, 12, 'mono'), COLOR.textOnDark, 'left', 'middle');
          P.drawText(ctx, `已圈选 ${state.selectedOutOfCombatIds.length} 名非交战`, tagX + 10, tagY + 31, 124, P.font(600, 10, 'sans'), COLOR.factionAmber, 'left', 'middle');
        } else {
          // Step 2: Crisp Non-Combat Target Pin Reticle
          const px = state.pointerX;
          const py = state.pointerY;
          ctx.beginPath();
          ctx.moveTo(px, py - 18); ctx.lineTo(px + 12, py); ctx.lineTo(px, py + 18); ctx.lineTo(px - 12, py);
          ctx.closePath();
          ctx.strokeStyle = COLOR.factionBlue;
          ctx.lineWidth = 2.5;
          ctx.stroke();
          ctx.fillStyle = COLOR.factionBlue;
          ctx.fillRect(px - 3, py - 3, 6, 6);
        }
        ctx.restore();
      }
    } else if (ov.kind === 'guard') {
      const r = ov.panelRect;
      P.drawPlate(ctx, {
        x: r.x, y: r.y, w: r.w, h: r.h,
        cut: 12, mode: 'tr-bl',
        fill: COLOR.paperLight,
        stroke: COLOR.inkDark,
        lineWidth: 2,
        shadowOffset: 4,
      });
      P.drawPlate(ctx, { x: r.x, y: r.y, w: r.w, h: 30, cut: 12, mode: 'tr', fill: COLOR.factionJade });
      P.drawText(ctx, '守御卡 · 阵地镇守部署预览', r.x + 14, r.y + 15.5, 280, P.font(800, 13, 'sans'), COLOR.textOnDark, 'left', 'middle');

      // Left Graphic Defensive Cone Diagram (Pure Flat Vector!)
      const diagCx = r.x + 86;
      const diagCy = r.y + 92;
      const coneR = 46;
      const rad = (state.guardPreviewFacingDeg * Math.PI) / 180;
      ctx.save();
      ctx.beginPath();
      ctx.arc(diagCx, diagCy, coneR, 0, Math.PI * 2);
      ctx.strokeStyle = COLOR.lineMid;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(diagCx, diagCy);
      ctx.arc(diagCx, diagCy, coneR, rad - 0.62, rad + 0.62);
      ctx.closePath();
      ctx.fillStyle = 'rgba(0, 163, 114, 0.24)';
      ctx.fill();
      ctx.strokeStyle = COLOR.factionJade;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(diagCx, diagCy, 8, 0, Math.PI * 2);
      ctx.fillStyle = COLOR.inkDark;
      ctx.fill();
      ctx.restore();

      // Right Tactical Bonuses Readout
      const bx = r.x + 156;
      P.drawText(ctx, '阵地覆盖与增益参数', bx, r.y + 48, 280, P.font(800, 13, 'sans'), COLOR.textOnLight, 'left', 'middle');
      P.drawBadge(ctx, bx, r.y + 62, '阻挡上限 3 名敌军', COLOR.inkDark, COLOR.textOnDark, 4);
      P.drawBadge(ctx, bx + 132, r.y + 62, '掩体减伤 +25%', COLOR.factionJade, COLOR.textOnDark, 4);
      P.drawBadge(ctx, bx, r.y + 88, '狙击高台加成：射程 +40% / 首击穿甲', COLOR.factionAmber, COLOR.inkDark, 4);
      P.drawText(ctx, `当前朝向 ${state.guardPreviewFacingDeg}° · 敌人踏入警戒扇区立即拦截`, bx, r.y + 124, 290, P.font(600, 11, 'sans'), COLOR.textSubOnLight, 'left', 'middle');

      // Buttons
      const rot = ov.rotateRect;
      P.drawPlate(ctx, { x: rot.x, y: rot.y, w: rot.w, h: rot.h, cut: 5, mode: 'tr', fill: COLOR.inkDark });
      P.drawText(ctx, '旋转警戒朝向 45°', rot.x + rot.w * 0.5, rot.y + rot.h * 0.5 + 0.5, rot.w - 8, P.font(700, 11, 'sans'), COLOR.textOnDark, 'center', 'middle');

      const cf = ov.confirmRect;
      P.drawPlate(ctx, { x: cf.x, y: cf.y, w: cf.w, h: cf.h, cut: 5, mode: 'tr', fill: COLOR.factionJade });
      P.drawText(ctx, '确认镇守', cf.x + cf.w * 0.5, cf.y + cf.h * 0.5 + 0.5, cf.w - 8, P.font(800, 11, 'sans'), COLOR.textOnDark, 'center', 'middle');

      const cc = ov.cancelRect;
      P.drawPlate(ctx, { x: cc.x, y: cc.y, w: cc.w, h: cc.h, cut: 5, mode: 'tr', fill: COLOR.paperMid, stroke: COLOR.inkDark, lineWidth: 1.5 });
      P.drawText(ctx, '取消', cc.x + cc.w * 0.5, cc.y + cc.h * 0.5 + 0.5, cc.w - 8, P.font(700, 11, 'sans'), COLOR.textOnLight, 'center', 'middle');
    } else if (ov.kind === 'retreat') {
      const r = ov.panelRect;
      P.drawPlate(ctx, {
        x: r.x, y: r.y, w: r.w, h: r.h,
        cut: 10, mode: 'tr-bl',
        fill: COLOR.paperLight,
        stroke: COLOR.inkDark,
        lineWidth: 2,
        shadowOffset: 4,
      });

      const halfW = (r.w - 28) * 0.5;
      // Left: Tactical Retreat Card (Safe)
      P.drawPlate(ctx, { x: r.x + 10, y: r.y + 10, w: halfW, h: 60, cut: 6, mode: 'tr', fill: COLOR.safeSoft, stroke: COLOR.factionJade, lineWidth: 1.5 });
      P.drawText(ctx, '撤退卡主动撤离', r.x + 18, r.y + 24, halfW - 16, P.font(800, 12, 'sans'), COLOR.factionJade, 'left', 'middle');
      P.drawText(ctx, '再部署缩短至 8.0s · 零纯能与弹药损失', r.x + 18, r.y + 44, halfW - 16, P.font(700, 11, 'sans'), COLOR.textOnLight, 'left', 'middle');

      // Right: Defeat Retreat Comparison (Danger)
      const rx2 = r.x + 18 + halfW;
      P.drawPlate(ctx, { x: rx2, y: r.y + 10, w: halfW, h: 60, cut: 6, mode: 'tr', fill: COLOR.dangerSoft, stroke: COLOR.factionRed, lineWidth: 1.5 });
      P.drawText(ctx, '对比 · 战败被动撤退', rx2 + 8, r.y + 24, halfW - 16, P.font(800, 12, 'sans'), COLOR.factionRed, 'left', 'middle');
      P.drawText(ctx, '再部署 18.0s · 掉落全部资源（敌拾 100% 弹 / 50% 纯能）', rx2 + 8, r.y + 44, halfW - 16, P.font(600, 10, 'sans'), COLOR.textOnLight, 'left', 'middle');

      const targetAgent = state.agents.find((a) => a.onField && a.status !== 'combat');
      const targetMsg = targetAgent ? `目标代理人：${targetAgent.name} (${targetAgent.statusLabel})` : '当前无脱战代理人可执行撤退';
      P.drawText(ctx, targetMsg, r.x + 12, r.y + r.h - 22, r.w - 200, P.font(700, 11, 'sans'), COLOR.textOnLight, 'left', 'middle');

      const cf = ov.confirmRect;
      P.drawPlate(ctx, { x: cf.x, y: cf.y, w: cf.w, h: cf.h, cut: 5, mode: 'tr', fill: targetAgent ? COLOR.inkDark : COLOR.paperTrack });
      P.drawText(ctx, '执行主动撤退', cf.x + cf.w * 0.5, cf.y + cf.h * 0.5 + 0.5, cf.w - 6, P.font(800, 11, 'sans'), targetAgent ? COLOR.textOnDark : COLOR.textMutedOnLight, 'center', 'middle');

      const cc = ov.cancelRect;
      P.drawPlate(ctx, { x: cc.x, y: cc.y, w: cc.w, h: cc.h, cut: 5, mode: 'tr', fill: COLOR.paperMid, stroke: COLOR.inkDark, lineWidth: 1.5 });
      P.drawText(ctx, '取消', cc.x + cc.w * 0.5, cc.y + cc.h * 0.5 + 0.5, cc.w - 6, P.font(700, 11, 'sans'), COLOR.textOnLight, 'center', 'middle');
    }
  }

  /**
   * Layer 5B: Modal Floating Panels (Dice Clash & 4-Zone Damage / Custom Tactic Editor / Urban Facilities).
   */
  function drawModalOverlay(ctx, layout, state) {
    const ov = layout.overlayLayout;
    if (!ov) return;

    // Subtle graphic scrim over center stage only so Top/Roster/Bottom HUD remain crystal clear
    const s = layout.stageRect;
    ctx.fillStyle = COLOR.scrim;
    ctx.fillRect(s.x - 4, s.y - 4, s.w + 8, s.h + 8);

    if (ov.kind === 'clash') {
      drawClashModal(ctx, ov, state);
    } else if (ov.kind === 'tacticEditor') {
      drawTacticEditorModal(ctx, ov, state);
    } else if (ov.kind === 'facility') {
      drawFacilityModal(ctx, ov, state);
    }
  }

  function drawClashModal(ctx, ov, state) {
    const r = ov.panelRect;
    const cl = state.clashData;
    P.drawPlate(ctx, {
      x: r.x, y: r.y, w: r.w, h: r.h,
      cut: 14, mode: 'tr-bl',
      fill: COLOR.paperLight,
      stroke: COLOR.inkDark,
      lineWidth: 2.5,
      shadowOffset: 5,
    });

    // Header Bar
    P.drawPlate(ctx, { x: r.x, y: r.y, w: r.w, h: 36, cut: 14, mode: 'tr', fill: COLOR.inkDark });
    P.drawText(ctx, '混合拼点与伤害结算', r.x + 16, r.y + 18.5, 160, P.font(800, 14, 'sans'), COLOR.textOnDark, 'left', 'middle');

    // 1v1 / 2v1 Switcher Buttons
    const m1 = ov.mode1v1Rect;
    const m2 = ov.mode2v1Rect;
    P.drawPlate(ctx, { x: m1.x, y: m1.y, w: m1.w, h: m1.h, cut: 4, mode: 'tr', fill: cl.mode === '1v1' ? COLOR.factionBlue : COLOR.inkSlate });
    P.drawText(ctx, '1v1 对拼', m1.x + m1.w * 0.5, m1.y + m1.h * 0.5 + 0.5, m1.w - 4, P.font(700, 11, 'sans'), COLOR.textOnDark, 'center', 'middle');

    P.drawPlate(ctx, { x: m2.x, y: m2.y, w: m2.w, h: m2.h, cut: 4, mode: 'tr', fill: cl.mode === '2v1' ? COLOR.factionBlue : COLOR.inkSlate });
    P.drawText(ctx, '2v1 夹击边界', m2.x + m2.w * 0.5, m2.y + m2.h * 0.5 + 0.5, m2.w - 4, P.font(700, 11, 'sans'), COLOR.textOnDark, 'center', 'middle');

    // Re-roll Simulator Button
    const rr = ov.rerollRect;
    P.drawPlate(ctx, { x: rr.x, y: rr.y, w: rr.w, h: rr.h, cut: 4, mode: 'tr', fill: COLOR.factionAmber });
    P.drawText(ctx, '重新投骰模拟', rr.x + rr.w * 0.5, rr.y + rr.h * 0.5 + 0.5, rr.w - 6, P.font(800, 11, 'sans'), COLOR.inkDark, 'center', 'middle');

    // Close X
    const clBtn = ov.closeRect;
    P.drawPlate(ctx, { x: clBtn.x, y: clBtn.y, w: clBtn.w, h: clBtn.h, cut: 4, mode: 'tr', fill: COLOR.factionRed });
    P.drawText(ctx, '×', clBtn.x + clBtn.w * 0.5, clBtn.y + clBtn.h * 0.5, 20, P.font(800, 15, 'mono'), COLOR.textOnDark, 'center', 'middle');

    // TOP HALF: DICE CLASH ARENA
    const arenaY = r.y + 42;
    const arenaH = cl.mode === '2v1' ? 124 : 98;
    const sideW = Math.floor((r.w - 32 - 54) * 0.5);

    // Left: Attacker Dice Block
    const lx = r.x + 16;
    P.drawPlate(ctx, { x: lx, y: arenaY, w: sideW, h: 96, cut: 8, mode: 'tr-bl', fill: COLOR.factionBlueTint, stroke: COLOR.factionBlue, lineWidth: 2 });
    P.drawText(ctx, `${cl.attackerName} · ${cl.attackerSkill}`, lx + 10, arenaY + 15, sideW - 90, P.font(800, 12, 'sans'), COLOR.inkDark, 'left', 'middle');
    P.drawText(ctx, cl.attackerDiceSpec, lx + sideW - 10, arenaY + 15, 130, P.font(700, 10, 'mono'), COLOR.factionBlue, 'right', 'middle');

    // Render Attacker Dice Tiles
    for (let i = 0; i < cl.attackerRolls.length; i += 1) {
      const val = cl.attackerRolls[i];
      const isMax = val === cl.attackerMax;
      const dx = lx + 12 + i * 44;
      const dy = arenaY + 30;
      P.drawPlate(ctx, {
        x: dx, y: dy, w: 36, h: 36, cut: 6, mode: 'tr',
        fill: isMax ? COLOR.factionBlue : COLOR.paperLight,
        stroke: COLOR.inkDark,
        lineWidth: isMax ? 2.5 : 1.5,
      });
      P.drawText(ctx, `${val}`, dx + 18, dy + 18.5, 32, P.font(800, 16, 'mono'), isMax ? COLOR.textOnDark : COLOR.inkDark, 'center', 'middle');
    }
    P.drawText(ctx, `拼点最大值锁定 ${cl.attackerMax} · 胜方保留点数不重投`, lx + 10, arenaY + 82, sideW - 20, P.font(700, 11, 'sans'), COLOR.factionBlue, 'left', 'middle');

    // Center VS Diamond
    const vsCx = r.x + r.w * 0.5;
    const vsCy = arenaY + 48;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(vsCx, vsCy - 22); ctx.lineTo(vsCx + 22, vsCy); ctx.lineTo(vsCx, vsCy + 22); ctx.lineTo(vsCx - 22, vsCy);
    ctx.closePath();
    ctx.fillStyle = COLOR.inkDark;
    ctx.fill();
    P.drawText(ctx, 'VS', vsCx, vsCy + 0.5, 36, P.font(800, 13, 'mono'), COLOR.factionAmber, 'center', 'middle');
    ctx.restore();

    // Right: Defender Dice Block (First die SHATTERS!)
    const rx = r.x + r.w - 16 - sideW;
    P.drawPlate(ctx, { x: rx, y: arenaY, w: sideW, h: 96, cut: 8, mode: 'tr-bl', fill: COLOR.dangerSoft, stroke: COLOR.factionRed, lineWidth: 2 });
    P.drawText(ctx, `${cl.defenderName} · ${cl.defenderSkill}`, rx + 10, arenaY + 15, sideW - 90, P.font(800, 12, 'sans'), COLOR.inkDark, 'left', 'middle');
    P.drawText(ctx, cl.defenderDiceSpec, rx + sideW - 10, arenaY + 15, 90, P.font(700, 10, 'mono'), COLOR.factionRed, 'right', 'middle');

    for (let i = 0; i < cl.defenderRolls.length; i += 1) {
      const val = cl.defenderRolls[i];
      const isShattered = i === cl.defenderShatteredIndex;
      const dx = rx + 12 + i * 44;
      const dy = arenaY + 30;
      P.drawPlate(ctx, {
        x: dx, y: dy, w: 36, h: 36, cut: 6, mode: 'tr',
        fill: isShattered ? COLOR.paperTrack : COLOR.paperLight,
        stroke: isShattered ? COLOR.factionRed : COLOR.inkDark,
        lineWidth: 1.5,
      });
      P.drawText(ctx, `${val}`, dx + 18, dy + 18.5, 32, P.font(800, 16, 'mono'), isShattered ? COLOR.textMutedOnLight : COLOR.inkDark, 'center', 'middle');
      if (isShattered) {
        P.drawLine(ctx, dx + 3, dy + 3, dx + 33, dy + 33, COLOR.factionRed, 2.5);
        P.drawLine(ctx, dx + 33, dy + 3, dx + 3, dy + 33, COLOR.factionRed, 2.5);
      }
    }
    P.drawText(ctx, `拼点值 ${cl.defenderMax} 落败 · 首骰碎裂 · 余骰重投 [${cl.defenderRerollAfterShatter.join(', ')}]`, rx + 10, arenaY + 82, sideW - 20, P.font(700, 11, 'sans'), COLOR.factionRed, 'left', 'middle');

    // Optional 2v1 Flanking Unopposed Strip
    if (cl.mode === '2v1') {
      const fy = arenaY + 100;
      P.drawPlate(ctx, { x: lx, y: fy, w: r.w - 32, h: 24, cut: 5, mode: 'tr', fill: COLOR.inkDark });
      P.drawText(ctx, `2v1 侧翼协攻 · ${cl.flankerName} [${cl.flankerSkill}] · 骰值 [${cl.flankerRolls.join(', ')}] 直接结算不参与主拼点`, lx + 12, fy + 12.5, r.w - 56, P.font(700, 11, 'sans'), COLOR.factionAmber, 'left', 'middle');
    }

    // BOTTOM HALF: SPLIT 4-ZONE HP DAMAGE vs INDEPENDENT SHOCK (BALANCE DAMAGE)
    const botY = arenaY + arenaH + 6;
    const botH = Math.max(108, r.y + r.h - botY - 10);
    const leftBoxW = Math.floor((r.w - 42) * 0.56);
    const rightBoxW = r.w - 42 - leftBoxW;

    // Left Box: 4-Zone HP Damage
    P.drawPlate(ctx, { x: lx, y: botY, w: leftBoxW, h: botH, cut: 8, mode: 'tr-bl', fill: COLOR.paperMid, stroke: COLOR.inkDark, lineWidth: 2 });
    P.drawPlate(ctx, { x: lx, y: botY, w: leftBoxW, h: 24, cut: 8, mode: 'tr', fill: COLOR.factionRed });
    P.drawText(ctx, `生命伤害 · 四乘区独立累乘`, lx + 10, botY + 12.5, 220, P.font(800, 11, 'sans'), COLOR.textOnDark, 'left', 'middle');
    P.drawText(ctx, `= ${cl.finalHpDamage} 生命伤害`, lx + leftBoxW - 10, botY + 12.5, 130, P.font(800, 12, 'mono'), COLOR.textOnDark, 'right', 'middle');

    P.drawText(ctx, `命中重投基础骰值：${cl.hitRerollValue} (${cl.hitDamageType})`, lx + 10, botY + 38, leftBoxW - 20, P.font(800, 12, 'sans'), COLOR.inkDark, 'left', 'middle');

    // 4 Multiplier Zone Pills
    const zGap = 6;
    const zW = (leftBoxW - 20 - zGap * 3) / 4;
    for (let i = 0; i < cl.zones.length; i += 1) {
      const z = cl.zones[i];
      const zx = lx + 10 + i * (zW + zGap);
      const zy = botY + 50;
      P.drawPlate(ctx, { x: zx, y: zy, w: zW, h: 42, cut: 5, mode: 'tr', fill: COLOR.paperLight, stroke: COLOR.inkDark, lineWidth: 1.5 });
      P.drawText(ctx, z.name, zx + zW * 0.5, zy + 13, zW - 6, P.font(700, 10, 'sans'), COLOR.textSubOnLight, 'center', 'middle');
      P.drawText(ctx, `×${z.effectiveMul.toFixed(2)}`, zx + zW * 0.5, zy + 30, zW - 6, P.font(800, 13, 'mono'), z.effectiveMul !== 1 ? COLOR.factionRed : COLOR.inkDark, 'center', 'middle');
    }
    P.drawText(ctx, '乘区铁律：同区加减得 V · V≥1 乘 (1+X) · V<1 乘 1/(1+x)', lx + 10, botY + botH - 12, leftBoxW - 20, P.font(600, 10, 'sans'), COLOR.textSubOnLight, 'left', 'middle');

    // Right Box: Balance / Shock Damage (Independent!)
    const sx = lx + leftBoxW + 10;
    P.drawPlate(ctx, { x: sx, y: botY, w: rightBoxW, h: botH, cut: 8, mode: 'tr-bl', fill: COLOR.paperMid, stroke: COLOR.inkDark, lineWidth: 2 });
    P.drawPlate(ctx, { x: sx, y: botY, w: rightBoxW, h: 24, cut: 8, mode: 'tr', fill: COLOR.factionAmber });
    P.drawText(ctx, '震击 · 平衡伤害', sx + 10, botY + 12.5, 130, P.font(800, 11, 'sans'), COLOR.inkDark, 'left', 'middle');
    P.drawText(ctx, `= ${cl.finalShockDamage} 震击`, sx + rightBoxW - 10, botY + 12.5, 110, P.font(800, 12, 'mono'), COLOR.inkDark, 'right', 'middle');

    P.drawText(ctx, `纯骰值 ${cl.hitRerollValue} × 平衡倍率 ${cl.shockMultiplier.toFixed(2)}x`, sx + 10, botY + 42, rightBoxW - 20, P.font(800, 13, 'mono'), COLOR.inkDark, 'left', 'middle');
    P.drawText(ctx, '独立于生命四乘区 · 随攻方当前平衡 0.5x~2.5x 浮动', sx + 10, botY + 62, rightBoxW - 20, P.font(600, 10, 'sans'), COLOR.textSubOnLight, 'left', 'middle');

    // Visual 0.5x -> 2.5x Balance Scale Bar
    const scaleX = sx + 10;
    const scaleY = botY + 80;
    const scaleW = rightBoxW - 20;
    P.drawTacticalBar(ctx, scaleX, scaleY, scaleW, 8, cl.attackerBalanceRatio, COLOR.factionAmber, COLOR.paperTrack, 5);
    P.drawText(ctx, '0.5x 濒临失衡', scaleX, scaleY + 19, 90, P.font(600, 10, 'mono'), COLOR.textSubOnLight, 'left', 'middle');
    P.drawText(ctx, '2.5x 满平衡重击', scaleX + scaleW, scaleY + 19, 100, P.font(700, 10, 'mono'), COLOR.factionAmber, 'right', 'middle');
  }

  function drawTacticEditorModal(ctx, ov, state) {
    const r = ov.panelRect;
    P.drawPlate(ctx, {
      x: r.x, y: r.y, w: r.w, h: r.h,
      cut: 14, mode: 'tr-bl',
      fill: COLOR.paperLight,
      stroke: COLOR.inkDark,
      lineWidth: 2.5,
      shadowOffset: 5,
    });
    P.drawPlate(ctx, { x: r.x, y: r.y, w: r.w, h: 36, cut: 14, mode: 'tr', fill: COLOR.inkDark });
    P.drawIcon(ctx, 'code', r.x + 22, r.y + 18, 15, COLOR.factionAmber);
    P.drawText(ctx, '战术学习与自定义编程 · 条件执行流', r.x + 36, r.y + 18.5, 360, P.font(800, 14, 'sans'), COLOR.textOnDark, 'left', 'middle');

    const cl = ov.closeRect;
    P.drawPlate(ctx, { x: cl.x, y: cl.y, w: cl.w, h: cl.h, cut: 4, mode: 'tr', fill: COLOR.factionRed });
    P.drawText(ctx, '×', cl.x + cl.w * 0.5, cl.y + cl.h * 0.5, 20, P.font(800, 15, 'mono'), COLOR.textOnDark, 'center', 'middle');

    for (let i = 0; i < ov.ruleRows.length; i += 1) {
      const row = ov.ruleRows[i];
      const rule = row.rule;
      const rr = row.rowRect;
      P.drawPlate(ctx, {
        x: rr.x, y: rr.y, w: rr.w, h: rr.h,
        cut: 7, mode: 'tr',
        fill: rule.enabled ? COLOR.paperMid : COLOR.paperTrack,
        stroke: rule.enabled ? COLOR.inkDark : COLOR.lineMid,
        lineWidth: 1.5,
      });

      // Enable toggle
      const tg = row.toggleRect;
      P.drawPlate(ctx, { x: tg.x, y: tg.y, w: tg.w, h: tg.h, cut: 4, mode: 'tr', fill: rule.enabled ? COLOR.factionJade : COLOR.inkSlate });
      P.drawText(ctx, rule.enabled ? '启用' : '停用', tg.x + tg.w * 0.5, tg.y + tg.h * 0.5 + 0.5, tg.w - 4, P.font(700, 10, 'sans'), COLOR.textOnDark, 'center', 'middle');

      // WHEN Condition block
      const cr = row.condRect;
      const cHov = state.hoveredHitId === `ruleCond:${rule.id}`;
      P.drawPlate(ctx, { x: cr.x, y: cr.y, w: cr.w, h: cr.h, cut: 5, mode: 'tr', fill: cHov ? COLOR.factionBlue : COLOR.inkDark });
      P.drawText(ctx, `WHEN  ${TACTIC_CONDITIONS[rule.condIndex]}`, cr.x + 10, cr.y + cr.h * 0.5 + 0.5, cr.w - 18, P.font(700, 11, 'sans'), COLOR.textOnDark, 'left', 'middle');

      // Arrow
      P.drawText(ctx, '→', cr.x + cr.w + 13, cr.y + cr.h * 0.5, 20, P.font(800, 15, 'mono'), COLOR.inkDark, 'center', 'middle');

      // DO Action block
      const ar = row.actionRect;
      const aHov = state.hoveredHitId === `ruleAct:${rule.id}`;
      const act = TACTIC_ACTIONS[rule.actionIndex];
      const actCol = act.mode === 'press' ? COLOR.factionRed : (act.mode === 'disengage' ? COLOR.factionJade : COLOR.factionBlue);
      P.drawPlate(ctx, { x: ar.x, y: ar.y, w: ar.w, h: ar.h, cut: 5, mode: 'tr', fill: aHov ? COLOR.inkDark : actCol });
      P.drawText(ctx, `DO  ${act.label}`, ar.x + 10, ar.y + ar.h * 0.5 + 0.5, ar.w - 16, P.font(800, 11, 'sans'), COLOR.textOnDark, 'left', 'middle');

      // Delete button
      const dr = row.delRect;
      P.drawPlate(ctx, { x: dr.x, y: dr.y, w: dr.w, h: dr.h, cut: 4, mode: 'tr', fill: COLOR.paperLight, stroke: COLOR.inkDark, lineWidth: 1.5 });
      P.drawText(ctx, '×', dr.x + dr.w * 0.5, dr.y + dr.h * 0.5, 18, P.font(700, 13, 'mono'), COLOR.factionRed, 'center', 'middle');
    }

    // Footer Buttons
    const ab = ov.addRuleRect;
    P.drawPlate(ctx, { x: ab.x, y: ab.y, w: ab.w, h: ab.h, cut: 5, mode: 'tr', fill: COLOR.inkDark });
    P.drawText(ctx, '+ 新增条件规则', ab.x + ab.w * 0.5, ab.y + ab.h * 0.5 + 0.5, ab.w - 8, P.font(700, 11, 'sans'), COLOR.textOnDark, 'center', 'middle');

    P.drawText(ctx, '点击任意 WHEN / DO 模块即可切换逻辑节点', r.x + r.w * 0.5, r.y + r.h - 25, 290, P.font(500, 11, 'sans'), COLOR.textSubOnLight, 'center', 'middle');

    const sb = ov.saveRect;
    P.drawPlate(ctx, { x: sb.x, y: sb.y, w: sb.w, h: sb.h, cut: 5, mode: 'tr', fill: COLOR.factionBlue });
    P.drawText(ctx, '保存并应用到战区', sb.x + sb.w * 0.5, sb.y + sb.h * 0.5 + 0.5, sb.w - 8, P.font(800, 11, 'sans'), COLOR.textOnDark, 'center', 'middle');
  }

  function drawFacilityModal(ctx, ov, state) {
    const r = ov.panelRect;
    const fac = ov.facility;
    P.drawPlate(ctx, {
      x: r.x, y: r.y, w: r.w, h: r.h,
      cut: 14, mode: 'tr-bl',
      fill: COLOR.paperLight,
      stroke: COLOR.inkDark,
      lineWidth: 2.5,
      shadowOffset: 5,
    });

    // Header + Facility Switcher Tabs
    P.drawPlate(ctx, { x: r.x, y: r.y, w: r.w, h: 36, cut: 14, mode: 'tr', fill: COLOR.inkDark });
    for (let i = 0; i < ov.tabRects.length; i += 1) {
      const tab = ov.tabRects[i];
      const active = tab.id === state.activeFacilityId;
      P.drawPlate(ctx, {
        x: tab.rect.x, y: tab.rect.y, w: tab.rect.w, h: tab.rect.h,
        cut: 5, mode: 'tr',
        fill: active ? COLOR.factionAmber : COLOR.inkSlate,
      });
      P.drawText(ctx, tab.label, tab.rect.x + tab.rect.w * 0.5, tab.rect.y + tab.rect.h * 0.5 + 0.5, tab.rect.w - 8, P.font(800, 11, 'sans'), active ? COLOR.inkDark : COLOR.textOnDark, 'center', 'middle');
    }

    const cl = ov.closeRect;
    P.drawPlate(ctx, { x: cl.x, y: cl.y, w: cl.w, h: cl.h, cut: 4, mode: 'tr', fill: COLOR.factionRed });
    P.drawText(ctx, '×', cl.x + cl.w * 0.5, cl.y + cl.h * 0.5, 20, P.font(800, 15, 'mono'), COLOR.textOnDark, 'center', 'middle');

    // Ambush Risk Hazard Bar (Constructivist striped banner!)
    const riskY = r.y + 44;
    const riskH = 28;
    const riskBg = fac.riskLevel === 'danger' ? COLOR.dangerSoft : (fac.riskLevel === 'warn' ? COLOR.warnSoft : COLOR.safeSoft);
    const riskBorder = fac.riskLevel === 'danger' ? COLOR.factionRed : (fac.riskLevel === 'warn' ? COLOR.factionAmber : COLOR.factionJade);
    P.drawPlate(ctx, { x: r.x + 16, y: riskY, w: r.w - 32, h: riskH, cut: 6, mode: 'tr', fill: riskBg, stroke: riskBorder, lineWidth: 1.5 });
    if (fac.riskLevel !== 'safe') {
      P.drawStripeBand(ctx, r.x + 16, riskY, 18, riskH, riskBorder, 'transparent', 8, 3, 0);
    }
    P.drawIcon(ctx, 'warning', r.x + 44, riskY + riskH * 0.5, 13, riskBorder);
    P.drawText(ctx, `${fac.name} · ${fac.riskText}`, r.x + 58, riskY + riskH * 0.5 + 0.5, r.w - 90, P.font(700, 11, 'sans'), COLOR.inkDark, 'left', 'middle');

    // Item / Action Cards
    const playerFaction = state.factions[0];
    for (let i = 0; i < ov.itemCards.length; i += 1) {
      const card = ov.itemCards[i];
      const ir = card.rect;
      const item = card.item;
      const canBuy = playerFaction.funds >= item.costFunds && playerFaction.pureEnergy >= item.costEnergy;
      P.drawPlate(ctx, {
        x: ir.x, y: ir.y, w: ir.w, h: ir.h,
        cut: 7, mode: 'tr',
        fill: COLOR.paperMid,
        stroke: COLOR.inkDark,
        lineWidth: 1.5,
      });
      P.drawText(ctx, item.name, ir.x + 14, ir.y + 22, ir.w - 140, P.font(800, 13, 'sans'), COLOR.inkDark, 'left', 'middle');
      P.drawText(ctx, item.desc, ir.x + 14, ir.y + 44, ir.w - 220, P.font(600, 11, 'sans'), COLOR.textSubOnLight, 'left', 'middle');

      const costStr = item.costEnergy > 0 ? `资金 ${item.costFunds} · 纯能 ${item.costEnergy}` : `资金 ${item.costFunds}`;
      P.drawText(ctx, costStr, card.buyRect.x - 14, ir.y + 33, 150, P.font(800, 12, 'mono'), canBuy ? COLOR.factionBlue : COLOR.factionRed, 'right', 'middle');

      const br = card.buyRect;
      const bHov = state.hoveredHitId === `facBuy:${item.id}`;
      P.drawPlate(ctx, {
        x: br.x, y: br.y, w: br.w, h: br.h,
        cut: 5, mode: 'tr',
        fill: !canBuy ? COLOR.paperTrack : (bHov ? COLOR.factionBlue : COLOR.inkDark),
      });
      P.drawText(ctx, canBuy ? '立即执行' : '资源不足', br.x + br.w * 0.5, br.y + br.h * 0.5 + 0.5, br.w - 8, P.font(800, 11, 'sans'), canBuy ? COLOR.textOnDark : COLOR.textMutedOnLight, 'center', 'middle');
    }
  }

  function drawFactionPopover(ctx, layout) {
    const fp = layout.factionPopover;
    if (!fp) return;
    const f = fp.faction;
    const r = fp.rect;
    P.drawPlate(ctx, {
      x: r.x, y: r.y, w: r.w, h: r.h,
      cut: 9, mode: 'tr-bl',
      fill: COLOR.inkDark,
      stroke: f.color,
      lineWidth: 2,
      shadowOffset: 4,
    });
    ctx.fillStyle = f.color;
    ctx.fillRect(r.x + 2, r.y + 2, r.w - 11, 5);
    P.drawText(ctx, `${f.name} · 势力态势`, r.x + 12, r.y + 22, r.w - 24, P.font(800, 13, 'sans'), COLOR.textOnDark, 'left', 'middle');
    P.drawText(ctx, `占领楼栋：${f.buildings} 栋`, r.x + 12, r.y + 46, r.w - 24, P.font(700, 11, 'mono'), COLOR.textSubOnDark, 'left', 'middle');
    P.drawText(ctx, `势力资金：${f.funds}`, r.x + 12, r.y + 66, r.w - 24, P.font(700, 11, 'mono'), COLOR.factionAmber, 'left', 'middle');
    P.drawText(ctx, `纯能储备：${f.pureEnergy}  ·  活跃代理人 ${f.activeAgents}`, r.x + 12, r.y + 88, r.w - 24, P.font(700, 11, 'mono'), COLOR.factionBlueTint, 'left', 'middle');
  }

  function drawToast(ctx, layout, state) {
    if (state.toastRemainSec <= 0 || !state.toastText) return;
    const alpha = Math.min(1, state.toastRemainSec / 0.35);
    ctx.save();
    ctx.globalAlpha = alpha;
    const f = P.font(800, 12, 'sans');
    ctx.font = f;
    const tw = Math.min(540, Math.ceil(ctx.measureText(state.toastText).width) + 34);
    const th = 32;
    const tx = Math.round((layout.viewW - tw) * 0.5);
    const ty = layout.bottomRect.y - th - 12;
    const accent = state.toastKind === 'warn' ? COLOR.factionRed : (state.toastKind === 'safe' ? COLOR.factionJade : COLOR.factionBlue);
    P.drawPlate(ctx, { x: tx, y: ty, w: tw, h: th, cut: 7, mode: 'tr-bl', fill: COLOR.inkDark, stroke: accent, lineWidth: 2, shadowOffset: 3 });
    ctx.fillStyle = accent;
    ctx.fillRect(tx + 8, ty + 8, 5, th - 16);
    P.drawText(ctx, state.toastText, tx + 20, ty + th * 0.5 + 0.5, tw - 30, f, COLOR.textOnDark, 'left', 'middle');
    ctx.restore();
  }

  function renderAll(ctx, layout, state) {
    drawStudioBackdrop(ctx, layout, state);
    drawTopBar(ctx, layout, state);
    drawRosterBar(ctx, layout, state);
    drawStageWidgets(ctx, layout, state);
    drawBottomDeck(ctx, layout, state);
    drawOperationOverlays(ctx, layout, state);
    drawModalOverlay(ctx, layout, state);
    drawFactionPopover(ctx, layout);
    drawToast(ctx, layout, state);
  }

  ns.RENDER = {
    renderAll,
  };
})(window);

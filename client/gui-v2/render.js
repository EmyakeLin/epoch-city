/**
 * Epoch City GUI v2 — Constructivist Flat-Graphic Canvas Renderer.
 * Preserves 100% of client/gui.html's warm-chalk (#F5F2EB) & obsidian-ink (#12151B) art direction,
 * while strictly implementing the two approved rigid fixed-size SVG architectures:
 *   1. Rigid 5x3 Combat Agent Matrix (464x200 px, 15 x 84x56 tiles — STRICTLY ZERO TEXT!)
 *   2. Rigid 2x10 Agent Roster Panel (446x552 px, 20 x 212x50 cards — ONLY Agent Name + Weapon Name!)
 *   3. Rigid Corner Clusters + Operations 4-Card Deck + Per-Zone Tactics + On-Demand Facility/Tactic Modals.
 * ZERO full-width stretching ribbons. ZERO screen-pinned clash panels. ZERO annotation text.
 */
(function initRenderV2(globalScope) {
  'use strict';

  const ns = (globalScope.EpochGUI = globalScope.EpochGUI || {});
  const { COLOR } = ns.TOKENS;
  const { DAY_PHASES, TACTIC_CONDITIONS, TACTIC_ACTIONS } = ns.DATA;
  const P = ns.PRIM;

  // =========================================================================
  // PURE VECTOR AGENT EMBLEMS (16x16 local space, faithfully matching SVGs)
  // =========================================================================
  function drawAgentEmblem(ctx, emblemId, x, y, size, inkMain, accent) {
    const sc = size / 16;
    const id = ((emblemId - 1) % 20) + 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';

    const strokeLine = (x1, y1, x2, y2, col, w) => {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
    };
    const poly = (pts, fill, stroke, w) => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 2) {
        if (i === 0) ctx.moveTo(pts[i], pts[i + 1]);
        else ctx.lineTo(pts[i], pts[i + 1]);
      }
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = w || 1.4; ctx.stroke(); }
    };
    const pline = (pts, col, w) => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 2) {
        if (i === 0) ctx.moveTo(pts[i], pts[i + 1]);
        else ctx.lineTo(pts[i], pts[i + 1]);
      }
      ctx.strokeStyle = col; ctx.lineWidth = w || 1.5; ctx.stroke();
    };

    switch (id) {
      case 1:
        strokeLine(3, 13, 13, 3, inkMain, 1.8);
        strokeLine(5, 7.5, 8.5, 11, accent, 1.4);
        ctx.fillStyle = accent; ctx.fillRect(11, 10.5, 2.2, 2.2);
        break;
      case 2:
        poly([8, 2.5, 13.5, 8, 8, 13.5, 2.5, 8], null, inkMain, 1.3);
        strokeLine(8, 1, 8, 4.5, COLOR.factionAmber, 1.3);
        strokeLine(8, 11.5, 8, 15, COLOR.factionAmber, 1.3);
        strokeLine(1, 8, 4.5, 8, COLOR.factionAmber, 1.3);
        strokeLine(11.5, 8, 15, 8, COLOR.factionAmber, 1.3);
        ctx.fillStyle = inkMain; ctx.fillRect(7, 7, 2, 2);
        break;
      case 3:
        strokeLine(8, 2.5, 8, 14, inkMain, 1.6);
        poly([8, 2, 10.5, 5.5, 5.5, 5.5], COLOR.factionJade);
        pline([3.5, 6, 6, 9, 3.5, 11.5], inkMain, 1.4);
        pline([12.5, 6, 10, 9, 12.5, 11.5], inkMain, 1.4);
        break;
      case 4:
        strokeLine(3, 12.5, 8.5, 7, inkMain, 1.7);
        strokeLine(5.5, 13, 11, 7.5, COLOR.factionRed, 1.7);
        strokeLine(8, 10.5, 13.5, 5, inkMain, 1.7);
        poly([10.5, 2.5, 13.5, 2.5, 13.5, 5.5], COLOR.factionRed);
        break;
      case 5:
        pline([3, 4, 6.5, 8, 3, 12], inkMain, 1.6);
        pline([13, 4, 9.5, 8, 13, 12], inkMain, 1.6);
        strokeLine(8, 3, 8, 13, COLOR.factionBlue, 1.4);
        break;
      case 6:
        poly([8, 2, 13.5, 5, 13.5, 11, 8, 14, 2.5, 11, 2.5, 5], null, COLOR.textSubOnDark, 1.1);
        ctx.fillStyle = COLOR.factionBlue; ctx.fillRect(7, 4.5, 2, 7);
        ctx.fillStyle = inkMain; ctx.fillRect(4.5, 7, 7, 2);
        break;
      case 7:
        ctx.beginPath(); ctx.arc(7.8, 8, 5, 0.7, Math.PI * 2 - 0.7);
        ctx.strokeStyle = inkMain; ctx.lineWidth = 2.1; ctx.stroke();
        poly([11.5, 6.2, 13.3, 8, 11.5, 9.8, 9.7, 8], COLOR.factionAmber);
        break;
      case 8:
        poly([9.5, 2, 4, 8.5, 7.8, 8.5, 6.5, 14, 12, 7.5, 8.2, 7.5], inkMain);
        ctx.fillStyle = COLOR.factionBlue; ctx.fillRect(11.5, 11.5, 2, 2);
        break;
      case 9:
        poly([3.5, 3, 12.5, 3, 12.5, 9, 8, 13.5, 3.5, 9], null, inkMain, 1.4);
        poly([8, 3, 12.5, 3, 12.5, 9, 8, 13.5], COLOR.factionJade);
        break;
      case 10:
        pline([2.5, 10.5, 4, 4.5, 8, 8, 12, 4.5, 13.5, 10.5], inkMain, 1.5);
        strokeLine(3, 12.8, 13, 12.8, COLOR.factionAmber, 1.6);
        ctx.fillStyle = COLOR.factionAmber; ctx.fillRect(7, 3, 2, 2);
        break;
      case 11:
        poly([3.5, 3, 12.5, 3, 8, 8], inkMain);
        poly([8, 8, 12.5, 13, 3.5, 13], null, COLOR.factionRed, 1.4);
        break;
      case 12:
        poly([8, 1.8, 9.6, 6.4, 14.2, 8, 9.6, 9.6, 8, 14.2, 6.4, 9.6, 1.8, 8, 6.4, 6.4], inkMain);
        ctx.fillStyle = COLOR.inkDark; ctx.fillRect(7, 7, 2, 2);
        break;
      case 13:
        poly([3, 4, 13, 4, 11, 8.5, 5, 8.5], inkMain);
        ctx.fillStyle = COLOR.factionAmber; ctx.fillRect(5, 10.2, 6, 2.4);
        break;
      case 14:
        pline([2.5, 8.5, 8, 3.5, 13.5, 8.5], inkMain, 1.6);
        pline([4, 12.5, 8, 8.5, 12, 12.5], COLOR.factionBlue, 1.6);
        break;
      case 15:
        poly([5.2, 2.5, 10.8, 2.5, 13.5, 5.2, 13.5, 10.8, 10.8, 13.5, 5.2, 13.5, 2.5, 10.8, 2.5, 5.2], null, inkMain, 1.3);
        poly([8, 5.2, 10.8, 8, 8, 10.8, 5.2, 8], COLOR.factionRed);
        break;
      case 16:
        ctx.fillStyle = inkMain; ctx.fillRect(3, 3, 3.5, 10); ctx.fillRect(9.5, 3, 3.5, 10);
        ctx.fillStyle = COLOR.factionJade; ctx.fillRect(6.5, 6.5, 3, 3);
        break;
      case 17:
        ctx.beginPath(); ctx.arc(8, 8, 2.2, 0, Math.PI * 2); ctx.fillStyle = COLOR.factionBlue; ctx.fill();
        strokeLine(2.5, 4, 6, 6.5, inkMain, 1.5); strokeLine(13.5, 4, 10, 6.5, inkMain, 1.5);
        strokeLine(4, 12.5, 6.5, 10, inkMain, 1.3); strokeLine(12, 12.5, 9.5, 10, inkMain, 1.3);
        break;
      case 18:
        strokeLine(8, 2, 8, 14, inkMain, 1.3);
        strokeLine(2.8, 5, 13.2, 11, COLOR.factionBlue, 1.3);
        strokeLine(13.2, 5, 2.8, 11, COLOR.factionBlue, 1.3);
        break;
      case 19:
        strokeLine(2.5, 12.5, 13.5, 3.5, inkMain, 1.6);
        ctx.beginPath(); ctx.arc(8, 8, 5.2, Math.PI * 0.9, Math.PI * 1.8);
        ctx.strokeStyle = COLOR.factionAmber; ctx.lineWidth = 1.5; ctx.stroke();
        break;
      default:
        ctx.beginPath(); ctx.arc(8, 10, 4.8, Math.PI, Math.PI * 2); ctx.fillStyle = COLOR.factionAmber; ctx.fill();
        strokeLine(2, 12.2, 14, 12.2, inkMain, 1.5);
        break;
    }
    ctx.restore();
  }

  // =========================================================================
  // PURE VECTOR SKILL ICONS (14x14 local space, ZERO text!)
  // =========================================================================
  function drawSkillIcon(ctx, iconId, x, y, size, color, accent) {
    const sc = size / 14;
    const id = iconId === 'recover' ? 'recover' : (((iconId - 1) % 12) + 1);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';

    const line = (x1, y1, x2, y2, w, col) => {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.strokeStyle = col || color; ctx.lineWidth = w || 1.6; ctx.stroke();
    };
    const poly = (pts, fill, stroke, w) => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 2) {
        if (i === 0) ctx.moveTo(pts[i], pts[i + 1]);
        else ctx.lineTo(pts[i], pts[i + 1]);
      }
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = w || 1.4; ctx.stroke(); }
    };

    if (id === 'recover') {
      // Crisp balance-recovery equilibrium glyph (pure vector!)
      ctx.beginPath(); ctx.arc(7, 7, 4.8, -Math.PI * 0.75, Math.PI * 0.75);
      ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.stroke();
      poly([7, 1.2, 9.6, 4.2, 4.4, 4.2], color);
      ctx.fillStyle = color; ctx.fillRect(5.6, 5.6, 2.8, 2.8);
      ctx.restore();
      return;
    }

    switch (id) {
      case 1:
        ctx.beginPath(); ctx.moveTo(2, 12); ctx.quadraticCurveTo(5.5, 5.5, 12, 2);
        ctx.lineWidth = 2; ctx.stroke();
        line(7.5, 11.5, 12, 7, 1.2);
        break;
      case 2:
        line(2, 9, 9, 2, 1.6); line(3.5, 11.5, 11.5, 3.5, 1.8); line(6.5, 12.5, 12.5, 6.5, 1.4);
        break;
      case 3:
        poly([12.8, 7, 7.2, 4, 5.2, 7, 7.2, 10], color);
        line(1.5, 7, 6.5, 7, 1.6);
        break;
      case 4:
        ctx.beginPath(); ctx.arc(7, 7, 4, 0, Math.PI * 2); ctx.lineWidth = 1.3; ctx.stroke();
        line(1.5, 12.5, 12.5, 1.5, 1.7);
        break;
      case 5:
        poly([5.5, 2.5, 7.5, 2.5, 3.5, 6.5, 1.5, 6.5], color);
        poly([9.5, 4, 12, 4, 6, 10, 3.5, 10], color);
        poly([11, 8, 13, 8, 9, 12, 7, 12], color);
        break;
      case 6:
        line(2.5, 2.5, 11.5, 11.5, 1.7); line(11.5, 2.5, 2.5, 11.5, 1.7);
        poly([7, 4.5, 9.5, 7, 7, 9.5, 4.5, 7], color);
        break;
      case 7:
        ctx.beginPath(); ctx.arc(4, 11, 7, -Math.PI * 0.5, 0); ctx.lineWidth = 2.4; ctx.stroke();
        line(2, 12, 7.5, 6.5, 1.6);
        break;
      case 8:
        ctx.fillRect(4.8, 4.8, 4.4, 4.4);
        ctx.beginPath(); ctx.arc(7, 7, 5.3, 0, Math.PI * 2); ctx.setLineDash([4, 3]); ctx.lineWidth = 1.4; ctx.stroke();
        ctx.setLineDash([]);
        break;
      case 9:
        poly([3, 2.5, 11, 2.5, 11, 8, 7, 12, 3, 8], null, color, 1.6);
        ctx.beginPath(); ctx.moveTo(5.2, 7.2); ctx.lineTo(7, 5.2); ctx.lineTo(8.8, 7.2); ctx.lineWidth = 1.5; ctx.stroke();
        break;
      case 10:
        poly([7, 1, 8.8, 5.2, 13, 7, 8.8, 8.8, 7, 13, 5.2, 8.8, 1, 7, 5.2, 5.2], color);
        poly([7, 4.8, 9.2, 7, 7, 9.2, 4.8, 7], accent || COLOR.factionRed);
        break;
      case 11:
        line(1.5, 12.5, 12.5, 1.5, 2.2);
        poly([8.5, 1.5, 12.5, 1.5, 12.5, 5.5], accent || COLOR.factionRed);
        break;
      default:
        poly([7, 3, 11, 7, 7, 11, 3, 7], color);
        ctx.fillStyle = accent || COLOR.factionRed; ctx.fillRect(5.8, 5.8, 2.4, 2.4);
        line(7, 0.8, 7, 2.6, 1.4); line(7, 11.4, 7, 13.2, 1.4);
        line(0.8, 7, 2.6, 7, 1.4); line(11.4, 7, 13.2, 7, 1.4);
        break;
    }
    ctx.restore();
  }

  // =========================================================================
  // PURE VECTOR STATUS EFFECT CELLS (12x12, matching agent_roster_panel.svg)
  // =========================================================================
  function drawStatusCell(ctx, stId, x, y, size) {
    const sc = size / 12;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    if (!stId) {
      ctx.fillStyle = COLOR.paperTrack;
      ctx.fillRect(0, 0, 12, 12);
      ctx.strokeStyle = COLOR.lineMid;
      ctx.lineWidth = 0.7;
      ctx.strokeRect(0.35, 0.35, 11.3, 11.3);
      ctx.restore();
      return;
    }
    const palette = {
      1: { bg: COLOR.factionBlueTint, fg: COLOR.factionBlue },
      2: { bg: COLOR.safeSoft, fg: COLOR.factionJade },
      3: { bg: COLOR.factionBlueTint, fg: COLOR.factionBlue },
      4: { bg: COLOR.dangerSoft, fg: COLOR.factionRed },
      5: { bg: COLOR.dangerSoft, fg: COLOR.factionRed },
      6: { bg: COLOR.warnSoft, fg: '#D95D00' },
      7: { bg: COLOR.factionBlueTint, fg: COLOR.factionBlue },
      8: { bg: COLOR.warnSoft, fg: COLOR.factionAmber },
      9: { bg: '#EDE4FA', fg: '#6D28D9' },
      10: { bg: COLOR.warnSoft, fg: COLOR.factionAmber },
      11: { bg: COLOR.safeSoft, fg: COLOR.factionJade },
      12: { bg: '#EDE4FA', fg: '#6D28D9' },
      13: { bg: COLOR.dangerSoft, fg: COLOR.factionRed },
      14: { bg: COLOR.safeSoft, fg: COLOR.factionJade },
    };
    const p = palette[stId] || palette[1];
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, 12, 12);
    ctx.strokeStyle = p.fg;
    ctx.lineWidth = 0.85;
    ctx.strokeRect(0.4, 0.4, 11.2, 11.2);
    ctx.fillStyle = p.fg;
    ctx.strokeStyle = p.fg;

    if (stId === 1 || stId === 10) {
      ctx.beginPath(); ctx.arc(6, 6, 2.8, 0, Math.PI * 2); ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillRect(5.2, 1.5, 1.6, 2); ctx.fillRect(5.2, 8.5, 1.6, 2);
    } else if (stId === 2) {
      ctx.beginPath(); ctx.moveTo(3, 2.2); ctx.lineTo(9, 2.2); ctx.lineTo(9, 6.5); ctx.lineTo(6, 9.6); ctx.lineTo(3, 6.5); ctx.closePath();
      ctx.lineWidth = 1.3; ctx.stroke();
    } else if (stId === 3 || stId === 11) {
      ctx.beginPath(); ctx.moveTo(3, 7); ctx.lineTo(6, 3.5); ctx.lineTo(9, 7); ctx.lineWidth = 1.4; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(3, 9.5); ctx.lineTo(6, 6); ctx.lineTo(9, 9.5); ctx.lineWidth = 1.4; ctx.stroke();
    } else if (stId === 4 || stId === 13) {
      ctx.beginPath(); ctx.moveTo(7.2, 1.6); ctx.lineTo(3.2, 6.2); ctx.lineTo(6.1, 6.2); ctx.lineTo(4.8, 10.2); ctx.lineTo(8.8, 5.4); ctx.lineTo(5.9, 5.4); ctx.closePath(); ctx.fill();
    } else if (stId === 5 || stId === 6) {
      ctx.beginPath(); ctx.moveTo(6, 1.8); ctx.lineTo(8.8, 6.2); ctx.arc(6, 6.8, 2.8, 0, Math.PI); ctx.closePath(); ctx.fill();
    } else if (stId === 14) {
      ctx.fillRect(4.8, 2.2, 2.4, 7.6); ctx.fillRect(2.2, 4.8, 7.6, 2.4);
    } else {
      ctx.beginPath(); ctx.moveTo(6, 2); ctx.lineTo(9.4, 6); ctx.lineTo(6, 10); ctx.lineTo(2.6, 6); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  // =========================================================================
  // PURE VECTOR COMBAT STATUS BADGE (22x12, matching agent_roster_panel.svg)
  // =========================================================================
  function drawCombatStatusBadge(ctx, status, x, y) {
    ctx.save();
    ctx.translate(x, y);
    let bg = COLOR.factionBlueTint, bd = COLOR.factionBlue, fg = COLOR.factionBlue;
    if (status === 'combat') { bg = COLOR.factionRed; bd = COLOR.inkDark; fg = COLOR.textOnDark; }
    else if (status === 'guard') { bg = COLOR.factionJade; bd = COLOR.inkDark; fg = COLOR.textOnDark; }
    else if (status === 'prepared') { bg = COLOR.factionAmber; bd = COLOR.inkDark; fg = COLOR.inkDark; }
    else if (status === 'deploy_ready') { bg = COLOR.factionJade; bd = COLOR.inkDark; fg = COLOR.textOnDark; }
    else if (status === 'redeploy') { bg = COLOR.paperTrack; bd = COLOR.textMutedOnLight; fg = COLOR.textSubOnLight; }
    P.drawPlate(ctx, { x: 0, y: 0, w: 22, h: 12, cut: 3, mode: 'tr', fill: bg, stroke: bd, lineWidth: 1 });
    ctx.strokeStyle = fg; ctx.fillStyle = fg; ctx.lineWidth = 1.4;
    if (status === 'combat') {
      ctx.beginPath(); ctx.moveTo(6.5, 2.5); ctx.lineTo(15.5, 9.5); ctx.moveTo(15.5, 2.5); ctx.lineTo(6.5, 9.5); ctx.stroke();
    } else if (status === 'guard') {
      ctx.beginPath(); ctx.moveTo(7.5, 2.4); ctx.lineTo(14.5, 2.4); ctx.lineTo(14.5, 6.8); ctx.lineTo(11, 9.8); ctx.lineTo(7.5, 6.8); ctx.closePath(); ctx.stroke();
    } else if (status === 'prepared') {
      ctx.beginPath(); ctx.moveTo(11, 1.8); ctx.lineTo(12.5, 4.8); ctx.lineTo(15.6, 6); ctx.lineTo(12.5, 7.2); ctx.lineTo(11, 10.2); ctx.lineTo(9.5, 7.2); ctx.lineTo(6.4, 6); ctx.lineTo(9.5, 4.8); ctx.closePath(); ctx.fill();
    } else if (status === 'deploy_ready') {
      // Crisp upward deploy arrow signaling ready for manual placement!
      ctx.beginPath(); ctx.moveTo(11, 9.6); ctx.lineTo(11, 3.2); ctx.moveTo(7.8, 6.0); ctx.lineTo(11, 2.8); ctx.lineTo(14.2, 6.0); ctx.stroke();
    } else if (status === 'redeploy') {
      ctx.beginPath(); ctx.moveTo(11, 2.4); ctx.lineTo(11, 7.8); ctx.moveTo(8.2, 5.6); ctx.lineTo(11, 8.4); ctx.lineTo(13.8, 5.6); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.moveTo(11, 2.4); ctx.lineTo(14.8, 6); ctx.lineTo(11, 9.6); ctx.lineTo(7.2, 6); ctx.closePath(); ctx.stroke();
    }
    ctx.restore();
  }

  // =========================================================================
  // LAYER 0: CLEAN BACKDROP (Transparent over 3D game, Matte Paper standalone)
  // =========================================================================
  function drawBackdrop(ctx, layout, state) {
    if (state.transparentBackdrop) {
      ctx.clearRect(0, 0, layout.viewW, layout.viewH);
      return;
    }
    const phase = DAY_PHASES[state.dayPhaseIndex];
    ctx.fillStyle = phase.backdrop;
    ctx.fillRect(0, 0, layout.viewW, layout.viewH);

    // Pure minimal Swiss drafting corner ticks ONLY (zero text clutter!)
    const s = layout.stageRect;
    const isNight = phase.id === 'night';
    const tickCol = isNight ? 'rgba(245, 242, 235, 0.14)' : 'rgba(18, 21, 27, 0.13)';
    ctx.save();
    ctx.strokeStyle = tickCol;
    ctx.lineWidth = 1.5;
    const arm = 14;
    const corners = [
      [s.x, s.y, 1, 1],
      [s.x + s.w, s.y, -1, 1],
      [s.x, s.y + s.h, 1, -1],
      [s.x + s.w, s.y + s.h, -1, -1],
    ];
    for (let i = 0; i < corners.length; i += 1) {
      const [cx, cy, dx, dy] = corners[i];
      ctx.beginPath(); ctx.moveTo(cx + dx * arm, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + dy * arm); ctx.stroke();
    }
    ctx.restore();
  }

  // =========================================================================
  // LAYER 1: TOP-LEFT (MY TELEMETRY ONLY) + TOP-RIGHT (FLOOR LADDER, MINIMAP, MISSIONS)
  // ZERO enemy resource leaks. ZERO remote top-bar shop buttons.
  // =========================================================================
  function drawTopClusters(ctx, layout, state) {
    // 1A. Day/Night Horizon Dial (144 x 48)
    const cr = layout.clockRect;
    const phase = DAY_PHASES[state.dayPhaseIndex] || DAY_PHASES[0];
    const clockHov = state.hoveredHitId === 'clock';
    P.drawPlate(ctx, {
      x: cr.x, y: cr.y, w: cr.w, h: cr.h, cut: 9, mode: 'tr-bl',
      fill: clockHov ? COLOR.inkCharcoal : COLOR.inkDark, stroke: COLOR.inkDark, lineWidth: 2,
      shadowOffset: 2, shadowColor: 'rgba(18,21,27,0.28)',
    });
    const arcCx = cr.x + 28, arcCy = cr.y + 35, arcR = 16;
    ctx.save();
    ctx.beginPath(); ctx.arc(arcCx, arcCy, arcR, Math.PI, Math.PI * 2);
    ctx.strokeStyle = COLOR.lineOnDark; ctx.lineWidth = 2; ctx.stroke();
    P.drawLine(ctx, arcCx - arcR - 3, arcCy, arcCx + arcR + 3, arcCy, COLOR.textSubOnDark, 1.5);
    const angle = Math.PI + phase.progress * Math.PI;
    const bx = arcCx + Math.cos(angle) * arcR, by = arcCy + Math.sin(angle) * arcR;
    ctx.beginPath(); ctx.arc(bx, by, 5, 0, Math.PI * 2);
    ctx.fillStyle = phase.sunVisible ? COLOR.factionAmber : COLOR.paperLight; ctx.fill();
    if (!phase.sunVisible) {
      ctx.beginPath(); ctx.arc(bx + 2, by - 1.5, 3.6, 0, Math.PI * 2); ctx.fillStyle = COLOR.inkDark; ctx.fill();
    }
    ctx.restore();
    const clockText = (state.liveDayNight && state.liveDayNight.clockText) || phase.clockText;
    const phaseLabel = (state.liveDayNight && state.liveDayNight.label) || phase.label;
    const myFac = state.factions.find((f) => f.id === state.myFactionId) || state.factions[0];
    P.drawText(ctx, clockText, cr.x + 54, cr.y + cr.h * 0.5 + 0.5, 52, P.font(800, 15, 'mono'), COLOR.textOnDark, 'left', 'middle');
    const tagBg = phase.id === 'night' ? COLOR.factionBlue : (phase.id === 'dusk' ? COLOR.factionRed : COLOR.factionAmber);
    const tagInk = phase.id === 'day' || phase.id === 'dawn' ? COLOR.inkDark : COLOR.textOnDark;
    P.drawBadge(ctx, cr.x + 104, cr.y + 15, phaseLabel, tagBg, tagInk, 3);

    // 1B. MY COMMAND TELEMETRY ONLY (212 x 48 — ZERO enemy resource spreadsheet!)
    const mr = layout.myStatusRect;
    const myHov = state.hoveredHitId === 'myStatus' || state.commandPopoverOpen;
    P.drawPlate(ctx, {
      x: mr.x, y: mr.y, w: mr.w, h: mr.h, cut: 9, mode: 'tr-bl',
      fill: myHov ? COLOR.paperHover : COLOR.paperLight, stroke: COLOR.inkDark, lineWidth: 2,
      shadowOffset: 2, shadowColor: 'rgba(18,21,27,0.22)',
    });
    ctx.fillStyle = myFac.color;
    ctx.fillRect(mr.x + 5, mr.y + 6, 4, mr.h - 12);
    P.drawText(ctx, myFac.name, mr.x + 14, mr.y + 15, 84, P.font(800, 11.5, 'sans'), COLOR.textOnLight, 'left', 'middle');
    P.drawIcon(ctx, 'building', mr.x + 114, mr.y + 15, 10, myFac.color);
    P.drawText(ctx, `${myFac.buildings}`, mr.x + 123, mr.y + 15, 22, P.font(800, 11, 'mono'), COLOR.textOnLight, 'left', 'middle');
    P.drawText(ctx, `${myFac.activeAgents}/20`, mr.x + mr.w - 10, mr.y + 15, 48, P.font(800, 10.5, 'mono'), myFac.color, 'right', 'middle');

    // Row 2: My Funds + My Pure Energy Reserve
    P.drawText(ctx, `资金 ${Math.floor(myFac.funds)}`, mr.x + 14, mr.y + 33, 92, P.font(800, 10.5, 'mono'), COLOR.inkDark, 'left', 'middle');
    P.drawIcon(ctx, 'energy', mr.x + 114, mr.y + 33, 8, COLOR.pureEnergyFill);
    P.drawText(ctx, `${Math.floor(myFac.pureEnergy)}`, mr.x + 122, mr.y + 33, 44, P.font(800, 10.5, 'mono'), COLOR.pureEnergyFill, 'left', 'middle');
    if (state.liveMode && typeof myFac.score === 'number') {
      const targetScore = (state.matchState && state.matchState.targetScore) || 1000;
      const pct = Math.max(0, Math.min(1, myFac.score / Math.max(1, targetScore)));
      P.drawText(ctx, `${Math.floor(myFac.score)}分`, mr.x + mr.w - 10, mr.y + 33, 44, P.font(800, 10, 'mono'), COLOR.textSubOnLight, 'right', 'middle');
      ctx.fillStyle = COLOR.paperTrack;
      ctx.fillRect(mr.x + 14, mr.y + mr.h - 5, mr.w - 24, 2.5);
      ctx.fillStyle = myFac.color;
      ctx.fillRect(mr.x + 14, mr.y + mr.h - 5, Math.round((mr.w - 24) * pct), 2.5);
    }

    // 1C. TOP-RIGHT MULTI-FLOOR CUTAWAY LADDER (30 x 182)
    const fb = layout.floorBarRect;
    P.drawPlate(ctx, {
      x: fb.x, y: fb.y, w: fb.w, h: fb.h, cut: 6, mode: 'tr-bl',
      fill: COLOR.inkDark, stroke: COLOR.inkDark, lineWidth: 2,
      shadowOffset: 2, shadowColor: 'rgba(18,21,27,0.25)',
    });
    P.drawText(ctx, '层', fb.x + fb.w * 0.5, fb.y + 10.5, fb.w, P.font(800, 9.5, 'sans'), COLOR.factionAmber, 'center', 'middle');
    for (let i = 0; i < layout.floorBtns.length; i += 1) {
      const btn = layout.floorBtns[i];
      const active = state.selectedFloorIndex === btn.floorIndex;
      const hov = state.hoveredHitId === `floor:${btn.floorIndex}`;
      P.drawPlate(ctx, {
        x: btn.rect.x, y: btn.rect.y, w: btn.rect.w, h: btn.rect.h, cut: 3, mode: 'tr',
        fill: active ? COLOR.factionBlue : (hov ? COLOR.inkCharcoal : COLOR.inkSlate),
      });
      P.drawText(ctx, btn.label, btn.rect.x + btn.rect.w * 0.5, btn.rect.y + btn.rect.h * 0.5 + 0.5, btn.rect.w - 2, P.font(800, 9, 'mono'), active ? COLOR.textOnDark : COLOR.paperLight, 'center', 'middle');
    }

    // 1D. TOP-RIGHT TACTICAL CITY MINIMAP (244 x 182)
    const mm = layout.minimapRect;
    const mapR = layout.minimapMapRect;
    P.drawPlate(ctx, {
      x: mm.x, y: mm.y, w: mm.w, h: mm.h, cut: 10, mode: 'tr-bl',
      fill: COLOR.paperLight, stroke: COLOR.inkDark, lineWidth: 2,
      shadowOffset: 3, shadowColor: 'rgba(18,21,27,0.25)',
    });
    P.drawPlate(ctx, { x: mm.x, y: mm.y, w: mm.w, h: 22, cut: 10, mode: 'tr', fill: COLOR.inkDark });
    ctx.fillStyle = COLOR.factionBlue;
    ctx.fillRect(mm.x + 8, mm.y + 5, 4, 12);
    P.drawText(ctx, '地图', mm.x + 17, mm.y + 11.5, 90, P.font(800, 10.5, 'sans'), COLOR.textOnDark, 'left', 'middle');
    if (state.liveMode && state.matchState) {
      const secs = Math.max(0, Math.floor(state.matchState.elapsedSec || 0));
      const tStr = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
      P.drawText(ctx, tStr, mm.x + mm.w - 10, mm.y + 11.5, 64, P.font(700, 9.5, 'mono'), COLOR.factionAmber, 'right', 'middle');
    }

    // Minimap interior blueprint surface
    ctx.save();
    ctx.fillStyle = '#E5E0D4';
    ctx.fillRect(mapR.x, mapR.y, mapR.w, mapR.h);
    ctx.strokeStyle = COLOR.inkDark;
    ctx.lineWidth = 1;
    ctx.strokeRect(mapR.x, mapR.y, mapR.w, mapR.h);
    // Arterial 5x5 urban road grid matching 440m x 340m blueprint
    const midX = mapR.x + mapR.w * 0.5;
    const midY = mapR.y + mapR.h * 0.5;
    ctx.fillStyle = '#CEC8BA';
    ctx.fillRect(mapR.x + 1, midY - 3, mapR.w - 2, 6);
    ctx.fillRect(midX - 3, mapR.y + 1, 6, mapR.h - 2);
    for (const wz of [-118, -58, 58, 118]) {
      const py = ns.LAYOUT.worldToMinimap(0, wz, mapR).y;
      ctx.fillRect(mapR.x + 1, py - 1.5, mapR.w - 2, 3);
    }
    for (const wx of [-146, -68, 68, 146]) {
      const px = ns.LAYOUT.worldToMinimap(wx, 0, mapR).x;
      ctx.fillRect(px - 1.5, mapR.y + 1, 3, mapR.h - 2);
    }

    // 12 Physical Buildings on Minimap
    const ownerColor = {
      f1: COLOR.factionBlue,
      f2: COLOR.factionRed,
      f3: COLOR.factionAmber,
      f4: COLOR.factionJade,
    };
    const kindGlyph = { blackmarket: '黑', workshop: '工', shop: '商', training: '训', clinic: '医', control: '枢' };
    for (let i = 0; i < layout.minimapBuildings.length; i += 1) {
      const mb = layout.minimapBuildings[i];
      const b = mb.building, r = mb.rect;
      const isSel = b.id === state.selectedBuildingId;
      const isHov = state.hoveredHitId === `mapBld:${b.id}`;
      const fillCol = b.owner ? (ownerColor[b.owner] || COLOR.inkSlate) : '#9B9588';
      ctx.fillStyle = fillCol;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = isSel ? COLOR.factionAmber : (isHov ? COLOR.paperLight : COLOR.inkDark);
      ctx.lineWidth = isSel ? 2 : 1;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      P.drawText(ctx, kindGlyph[b.kind] || '楼', r.x + r.w * 0.5, r.y + r.h * 0.5 + 0.5, r.w, P.font(800, 8, 'sans'), COLOR.textOnDark, 'center', 'middle');
    }

    // Active Engagement Zones (Z1..ZN) pulsing crimson rings on Minimap
    const zones = state.zones || [];
    for (let i = 0; i < zones.length; i += 1) {
      const z = zones[i];
      if (typeof z.x !== 'number' || typeof z.z !== 'number') continue;
      const pt = ns.LAYOUT.worldToMinimap(z.x, z.z, mapR);
      const isAct = i === state.activeZoneIndex;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isAct ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = isAct ? 'rgba(230, 50, 41, 0.34)' : 'rgba(230, 50, 41, 0.2)';
      ctx.fill();
      ctx.strokeStyle = COLOR.factionRed;
      ctx.lineWidth = isAct ? 1.8 : 1.1;
      ctx.stroke();
    }

    // Friendly Agents as bright tactical dots on Minimap
    for (let i = 0; i < state.agents.length; i += 1) {
      const a = state.agents[i];
      if (!a.onField) continue;
      const ax = typeof a.worldX === 'number' ? a.worldX : (-35 + (i % 5) * 14);
      const az = typeof a.worldZ === 'number' ? a.worldZ : (-20 + Math.floor(i / 5) * 16);
      const pt = ns.LAYOUT.worldToMinimap(ax, az, mapR);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = a.status === 'combat' ? COLOR.factionRed : (a.status === 'guard' ? COLOR.factionJade : COLOR.factionBlue);
      ctx.fill();
      ctx.strokeStyle = COLOR.paperLight;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    ctx.restore();

    // Minimap Footer: Selected Building Name + Contextual Spatial Facility Enter Button
    const footY = mm.y + mm.h - 24;
    P.drawLine(ctx, mm.x + 6, footY, mm.x + mm.w - 6, footY, COLOR.lineMid, 1);
    if (layout.selBld) {
      const b = layout.selBld;
      const fTag = state.selectedFloorIndex >= 0 ? `${state.selectedFloorIndex + 1}F` : `${b.floors || 3}层`;
      const maxTxtW = layout.selBldHasFacility ? mm.w - 92 : mm.w - 16;
      P.drawText(ctx, `${b.name} · ${fTag}`, mm.x + 8, footY + 12, maxTxtW, P.font(800, 10, 'sans'), COLOR.inkDark, 'left', 'middle');
      if (layout.selBldHasFacility) {
        const ar = layout.minimapActionRect;
        const aHov = state.hoveredHitId === 'enterBuildingFacility';
        P.drawPlate(ctx, { x: ar.x, y: ar.y, w: ar.w, h: ar.h, cut: 4, mode: 'tr', fill: aHov ? COLOR.factionBlue : COLOR.inkDark });
        P.drawText(ctx, '进入设施', ar.x + ar.w * 0.5, ar.y + ar.h * 0.5 + 0.5, ar.w - 4, P.font(800, 9.5, 'sans'), COLOR.textOnDark, 'center', 'middle');
      }
    }

    // 1E. RIGHT-MID COLLAPSIBLE CITY MISSIONS TRACKER (244 x 146)
    const misR = layout.missionsRect;
    P.drawPlate(ctx, {
      x: misR.x, y: misR.y, w: misR.w, h: misR.h, cut: 9, mode: 'tr-bl',
      fill: COLOR.paperLight, stroke: COLOR.inkDark, lineWidth: 2,
      shadowOffset: 2, shadowColor: 'rgba(18,21,27,0.22)',
    });
    P.drawPlate(ctx, { x: misR.x, y: misR.y, w: misR.w, h: 24, cut: 9, mode: 'tr', fill: COLOR.inkDark });
    ctx.fillStyle = COLOR.factionAmber;
    ctx.fillRect(misR.x + 8, misR.y + 6, 4, 12);
    P.drawText(ctx, '任务', misR.x + 17, misR.y + 12.5, 90, P.font(800, 10.5, 'sans'), COLOR.textOnDark, 'left', 'middle');
    const mCnt = (state.missions || []).length;
    P.drawText(ctx, `${mCnt}  ${state.missionsOpen ? '▾' : '▸'}`, misR.x + misR.w - 10, misR.y + 12.5, 56, P.font(800, 9.5, 'mono'), COLOR.factionAmber, 'right', 'middle');

    if (state.missionsOpen) {
      for (let i = 0; i < layout.missionRows.length; i += 1) {
        const row = layout.missionRows[i], m = row.mission, r = row.rect;
        const hov = state.hoveredHitId === `mission:${m.id}`;
        const pct = Math.max(0, Math.min(1, (m.progress || 0) / Math.max(1, m.goal || 1)));
        P.drawPlate(ctx, { x: r.x, y: r.y, w: r.w, h: r.h, cut: 4, mode: 'tr', fill: hov ? COLOR.paperHover : COLOR.paperMid, stroke: hov ? COLOR.factionBlue : COLOR.lineMid, lineWidth: 1 });
        P.drawText(ctx, m.title, r.x + 6, r.y + 9, r.w - 58, P.font(700, 9.5, 'sans'), COLOR.inkDark, 'left', 'middle');
        const rew = m.rewardText || (m.rewardCredits ? `+${m.rewardCredits}` : '');
        P.drawText(ctx, rew, r.x + r.w - 5, r.y + 9, 50, P.font(800, 8.5, 'mono'), COLOR.factionBlue, 'right', 'middle');
        ctx.fillStyle = COLOR.paperTrack;
        ctx.fillRect(r.x + 6, r.y + 18, r.w - 12, 3.5);
        ctx.fillStyle = pct >= 1 ? COLOR.factionJade : COLOR.factionAmber;
        ctx.fillRect(r.x + 6, r.y + 18, Math.round((r.w - 12) * pct), 3.5);
      }
    }
  }

  // =========================================================================
  // LAYER 2: LEFT RIGID 2x10 AGENT ROSTER PANEL (446 x 552 px)
  // STRICT TEXT WHITELIST: ONLY Agent Name + Equipped Weapon Name!
  // =========================================================================
  function drawRosterPanel(ctx, layout, state) {
    // Vertical Tab Handle
    const hr = layout.rosterHandleRect;
    const hHov = state.hoveredHitId === 'toggleRoster';
    P.drawPlate(ctx, {
      x: hr.x, y: hr.y, w: hr.w, h: hr.h, cut: 6, mode: 'tr-bl',
      fill: hHov ? COLOR.factionBlue : COLOR.inkDark, stroke: COLOR.inkDark, lineWidth: 2,
      shadowOffset: 2, shadowColor: 'rgba(18,21,27,0.24)',
    });
    P.drawText(ctx, '代', hr.x + hr.w * 0.5, hr.y + 22, hr.w, P.font(800, 11, 'sans'), COLOR.textOnDark, 'center', 'middle');
    P.drawText(ctx, '理', hr.x + hr.w * 0.5, hr.y + 38, hr.w, P.font(800, 11, 'sans'), COLOR.textOnDark, 'center', 'middle');
    P.drawText(ctx, state.rosterOpen ? '‹' : '›', hr.x + hr.w * 0.5, hr.y + 57, hr.w, P.font(800, 13, 'mono'), COLOR.factionAmber, 'center', 'middle');

    if (state.rosterSlideVisual <= 0.04) return;

    const rr = layout.rosterRect;
    ctx.save();
    P.drawPlate(ctx, {
      x: rr.x, y: rr.y, w: rr.w, h: rr.h, cut: 12, mode: 'tr-bl',
      fill: COLOR.paperMid, stroke: COLOR.inkDark, lineWidth: 2,
      shadowOffset: 3, shadowColor: 'rgba(18,21,27,0.25)',
    });
    // Left Bauhaus accent pillar
    ctx.fillStyle = COLOR.factionBlue;
    ctx.fillRect(rr.x + 2, rr.y + 2, 3, rr.h - 14);

    // Clip inner slots neatly
    ctx.beginPath();
    ctx.rect(rr.x + 2, rr.y + 2, rr.w - 4, rr.h - 4);
    ctx.clip();

    for (let i = 0; i < layout.rosterSlots.length; i += 1) {
      const slot = layout.rosterSlots[i];
      drawRosterCard(ctx, slot, state);
    }
    ctx.restore();
  }

  function drawRosterCard(ctx, slot, state) {
    const { agent: ag, rect: r } = slot;
    const sy = r.h / 50;
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.scale(1, sy);

    if (!ag) {
      // Recessed Empty Slot (212 x 50, ZERO text!)
      P.drawPlate(ctx, { x: 0, y: 0, w: 212, h: 50, cut: 5, mode: 'tr', fill: '#E3DED2', stroke: COLOR.lineMid, lineWidth: 1 });
      ctx.strokeStyle = COLOR.lineMid; ctx.lineWidth = 0.8;
      ctx.strokeRect(6, 4, 12, 12);
      ctx.fillStyle = COLOR.paperTrack;
      ctx.fillRect(22, 8, 44, 4); ctx.fillRect(134, 8, 44, 4);
      ctx.fillRect(6, 21, 78, 5); ctx.fillRect(90, 21, 68, 4);
      ctx.strokeRect(164, 21, 42, 9);
      for (let s = 0; s < 12; s += 1) drawStatusCell(ctx, null, 6 + s * 17, 34, 12);
      ctx.restore();
      return;
    }

    const isDirectHover = state.hoveredHitId === `roster:${ag.id}`;
    const isLinkedHover = !isDirectHover && state.hoveredAgentId === ag.id;
    const isHovered = isDirectHover || isLinkedHover;
    const isSelected = state.selectedAgentId === ag.id;
    const isDeployingThis = state.activeOperation === 'deploy' && state.deployingAgentId === ag.id;
    const isMoveSelected = Boolean(state.activeOperation) && state.activeOperation !== 'deploy' && state.selectedOutOfCombatIds.indexOf(ag.id) >= 0;
    const offField = !ag.onField;
    const deployReady = offField && Boolean(ag.redeployReady || (ag.redeployRemain || 0) <= 0.05);
    const pulse = deployReady ? (0.55 + 0.45 * Math.sin((state.animClock || 0) * 5.2)) : 0;

    let stripeCol = COLOR.factionBlue;
    let fillCol = isLinkedHover ? '#FFF6DB' : (isHovered ? COLOR.paperHover : COLOR.paperLight);
    let strokeCol = isLinkedHover ? COLOR.factionAmber : (isSelected || isMoveSelected ? COLOR.factionBlue : COLOR.inkDark);
    if (isDeployingThis) {
      stripeCol = COLOR.factionJade;
      fillCol = '#E4F7F0';
      strokeCol = COLOR.factionJade;
    } else if (deployReady) {
      stripeCol = COLOR.factionJade;
      fillCol = isHovered ? '#E4F7F0' : '#EDF8F4';
      strokeCol = COLOR.factionJade;
    } else if (offField) {
      stripeCol = COLOR.textMutedOnLight;
      fillCol = '#E4DFD4';
      strokeCol = COLOR.textSubOnLight;
    } else if (ag.status === 'combat') { stripeCol = COLOR.factionRed; }
    else if (ag.status === 'guard') { stripeCol = COLOR.factionJade; }
    else if (ag.status === 'prepared') { stripeCol = COLOR.factionAmber; }

    ctx.globalAlpha = offField && !deployReady ? 0.78 : 1.0;
    P.drawPlate(ctx, {
      x: 0, y: 0, w: 212, h: 50, cut: 5, mode: 'tr',
      fill: fillCol, stroke: strokeCol, lineWidth: isLinkedHover || isSelected || isMoveSelected || isDeployingThis ? 2.2 : (deployReady ? 1.4 + pulse * 0.8 : 1.2), dashed: offField && !deployReady,
    });
    ctx.fillStyle = stripeCol;
    ctx.fillRect(1, 1, 3, 48);

    // Row 1 (y=0..18.5): 12x12 Emblem + STRICT WHITELIST TEXT (Agent Name + Weapon Name ONLY!) + 22x12 Status Badge
    ctx.fillStyle = COLOR.inkDark;
    ctx.fillRect(6, 4, 12, 12);
    drawAgentEmblem(ctx, ag.emblem, 6, 4, 12, COLOR.paperLight, stripeCol);

    P.drawText(ctx, ag.name, 22, 10.5, 92, P.font(800, 10.5, 'sans'), offField && !deployReady ? COLOR.textSubOnLight : COLOR.textOnLight, 'left', 'middle');
    P.drawText(ctx, ag.weapon, 179, 10.5, 62, P.font(600, 8.8, 'sans'), COLOR.textSubOnLight, 'right', 'middle');
    drawCombatStatusBadge(ctx, deployReady ? 'deploy_ready' : ag.status, 184, 4);
    P.drawLine(ctx, 6, 18.5, 206, 18.5, COLOR.lineMid, 0.7);

    // Row 2 (y=19..32): HP & Balance/Redeploy bars (x=6..84) | Pure Energy + Ammo (x=90..158) | 3-Tier Readiness (x=164..206)
    P.drawTacticalBar(ctx, 6, 21, 78, 5, ag.hpVisual / ag.maxHp, offField ? '#B35B5B' : COLOR.hpFill, COLOR.hpTrackLight, 4);
    if (offField) {
      const redRatio = ag.redeployTotal > 0 ? Math.max(0, 1 - ag.redeployRemain / ag.redeployTotal) : 1;
      P.drawTacticalBar(ctx, 6, 27.5, 78, 2.6, redRatio, COLOR.factionJade, COLOR.paperTrack, 0);
      // Bottom full-width graphic redeploy bar
      ctx.fillStyle = COLOR.paperTrack; ctx.fillRect(4, 47.2, 207, 2.2);
      ctx.fillStyle = COLOR.factionJade; ctx.fillRect(4, 47.2, Math.round(207 * redRatio), 2.2);
    } else {
      P.drawTacticalBar(ctx, 6, 27.5, 78, 2.6, ag.balanceVisual / ag.maxBal, ag.staggered ? COLOR.textMutedOnLight : COLOR.balanceFill, COLOR.balanceTrackLight, 0);
    }

    // Pure Energy diamond + bar (x=90..158)
    ctx.beginPath(); ctx.moveTo(92.5, 20.5); ctx.lineTo(94.8, 23); ctx.lineTo(92.5, 25.5); ctx.lineTo(90.2, 23); ctx.closePath();
    ctx.fillStyle = COLOR.pureEnergyFill; ctx.fill();
    ctx.fillStyle = COLOR.pureEnergyTrackLight; ctx.fillRect(97, 21, 61, 3.8);
    ctx.fillStyle = COLOR.pureEnergyFill; ctx.fillRect(97, 21, Math.round(61 * (ag.energy / Math.max(1, ag.maxEnergy))), 3.8);

    // 6-pip Ammo or dashed melee track (y=27)
    if (ag.usesAmmo) {
      ctx.fillStyle = COLOR.factionAmber;
      ctx.fillRect(91.2, 27.2, 2.6, 3);
      const maxAmmo = Math.max(1, ag.maxAmmo || 6);
      const filledPips = Math.max(0, Math.min(6, Math.ceil((ag.ammo / maxAmmo) * 6)));
      for (let a = 0; a < 6; a += 1) {
        ctx.fillStyle = a < filledPips ? COLOR.factionAmber : COLOR.paperTrack;
        ctx.fillRect(97 + a * 10.5, 27, 8.5, 3);
      }
    } else {
      ctx.save();
      ctx.strokeStyle = COLOR.lineMid; ctx.lineWidth = 1.1; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(91, 28.5); ctx.lineTo(158, 28.5); ctx.stroke();
      ctx.restore();
    }

    // 3-Tier Skill Readiness Capsules (x=164..206)
    const rColors = [COLOR.factionBlue, COLOR.factionAmber, COLOR.factionRed];
    for (let k = 0; k < 3; k += 1) {
      const rx = 164 + k * 15;
      const val = ag.ready[k] || 0;
      ctx.fillStyle = COLOR.paperTrack; ctx.fillRect(rx, 21, 12, 9);
      ctx.strokeStyle = COLOR.inkDark; ctx.lineWidth = 0.7; ctx.strokeRect(rx, 21, 12, 9);
      if (val >= 0.99) {
        ctx.fillStyle = rColors[k]; ctx.fillRect(rx + 0.6, 21.6, 10.8, 7.8);
        ctx.fillStyle = k === 2 ? COLOR.paperLight : COLOR.inkDark; ctx.fillRect(rx + 4.5, 24, 3, 3);
      } else if (val > 0) {
        const fh = Math.round(7.8 * val);
        ctx.fillStyle = rColors[k]; ctx.globalAlpha = 0.55;
        ctx.fillRect(rx + 0.6, 29.4 - fh, 10.8, fh);
        ctx.globalAlpha = offField ? 0.78 : 1.0;
      }
    }

    P.drawLine(ctx, 6, 32, 206, 32, COLOR.lineMid, 0.6);

    // Row 3 (y=34..46): 12 Pure-Vector Status Cells (ZERO text!)
    for (let s = 0; s < 12; s += 1) {
      drawStatusCell(ctx, ag.statuses[s] || null, 6 + s * 17, 34, 12);
    }

    ctx.restore();
  }

  // =========================================================================
  // LAYER 3: BOTTOM-LEFT RIGID OPERATIONS DECK (446 x 200 px)
  // =========================================================================
  function drawOperationsDeck(ctx, layout, state) {
    const or = layout.opsRect;
    P.drawPlate(ctx, {
      x: or.x, y: or.y, w: or.w, h: or.h, cut: 12, mode: 'tr-bl',
      fill: COLOR.paperLight, stroke: COLOR.inkDark, lineWidth: 2,
      shadowOffset: 3, shadowColor: 'rgba(18,21,27,0.26)',
    });
    P.drawPlate(ctx, { x: or.x, y: or.y, w: or.w, h: 26, cut: 12, mode: 'tr', fill: COLOR.inkDark });
    ctx.fillStyle = COLOR.factionBlue;
    ctx.fillRect(or.x + 10, or.y + 6, 5, 14);
    P.drawText(ctx, '操作', or.x + 21, or.y + 13.5, 100, P.font(800, 12, 'sans'), COLOR.textOnDark, 'left', 'middle');
    const outCount = state.agents.filter((a) => a.onField && a.status !== 'combat').length;
    P.drawText(ctx, `${outCount}`, or.x + or.w - 14, or.y + 13.5, 60, P.font(800, 11, 'mono'), COLOR.factionAmber, 'right', 'middle');

    for (let i = 0; i < layout.opCards.length; i += 1) {
      const { card, rect: r } = layout.opCards[i];
      const active = state.activeOperation === card.id;
      const hov = state.hoveredHitId === `op:${card.id}`;
      const opInfo = state.opCardsState && state.opCardsState[card.id];
      const cdMs = opInfo ? Math.max(0, opInfo.cooldownMs || 0) : 0;
      const cdMax = opInfo ? Math.max(1, opInfo.maxCooldownMs || 1) : 1;
      const cdRatio = cdMs > 0 ? Math.min(1, cdMs / cdMax) : 0;
      const cardLv = opInfo && opInfo.level ? opInfo.level : 1;
      const liftY = (state.opCardLift && state.opCardLift[i]) || 0;
      const ry = r.y - liftY;
      P.drawPlate(ctx, {
        x: r.x, y: ry, w: r.w, h: r.h, cut: 8, mode: 'tr-bl',
        fill: active ? COLOR.inkDark : (hov ? COLOR.paperHover : COLOR.paperMid),
        stroke: active ? card.accent : (hov ? card.accent : COLOR.inkDark), lineWidth: active ? 2.5 : (hov ? 2 : 1.5),
        shadowOffset: active || hov ? 4 : 1.5, shadowColor: active ? 'rgba(20,99,243,0.34)' : 'rgba(18,21,27,0.22)',
      });
      ctx.fillStyle = card.accent;
      ctx.fillRect(r.x + 2, ry + 2, r.w - 10, 5);
      P.drawKeycap(ctx, r.x + 7, ry + 12, 20, card.hotkey, active, card.accent);
      if (cardLv > 1) {
        P.drawText(ctx, `Lv.${cardLv}`, r.x + r.w - 8, ry + 22, 34, P.font(800, 9.5, 'mono'), active ? COLOR.factionAmber : card.accent, 'right', 'middle');
      }

      const box = 46, ix = r.x + (r.w - box) * 0.5, iy = ry + 42;
      P.drawPlate(ctx, {
        x: ix, y: iy, w: box, h: box, cut: 6, mode: 'tr',
        fill: active ? COLOR.inkCharcoal : COLOR.paperLight, stroke: active ? card.accent : COLOR.inkDark, lineWidth: 1.5,
      });
      P.drawIcon(ctx, card.id, ix + box * 0.5, iy + box * 0.5, 22, active ? COLOR.textOnDark : card.accent);

      P.drawText(ctx, card.name, r.x + r.w * 0.5, ry + 112, r.w - 8, P.font(800, 14, 'sans'), active ? COLOR.textOnDark : COLOR.textOnLight, 'center', 'middle');

      if (cdRatio > 0) {
        ctx.save();
        ctx.fillStyle = 'rgba(18, 21, 27, 0.42)';
        const sh = Math.round((r.h - 10) * cdRatio);
        ctx.fillRect(r.x + 2, ry + r.h - 2 - sh, r.w - 4, sh);
        P.drawText(ctx, `${(cdMs / 1000).toFixed(1)}s`, r.x + r.w * 0.5, ry + 134, r.w - 12, P.font(800, 11, 'mono'), COLOR.factionAmber, 'center', 'middle');
        ctx.restore();
      }
    }
  }

  // =========================================================================
  // LAYER 4: BOTTOM-RIGHT RIGID 5x3 COMBAT MATRIX (464 x 200 px — ZERO TEXT!)
  // Strictly faithful 1:1 to combat_agent_tile.svg in Constructivist palette!
  // =========================================================================
  function drawCombatMatrix(ctx, layout, state) {
    const cr = layout.combatRect;
    P.drawPlate(ctx, {
      x: cr.x, y: cr.y, w: cr.w, h: cr.h, cut: 12, mode: 'tr-bl',
      fill: COLOR.paperMid, stroke: COLOR.inkDark, lineWidth: 2,
      shadowOffset: 3, shadowColor: 'rgba(18,21,27,0.26)',
    });
    // Left crimson tactical pillar (matching combat-panel-chassis)
    ctx.fillStyle = COLOR.factionRed;
    ctx.fillRect(cr.x + 2, cr.y + 2, 3, cr.h - 14);
    ctx.fillStyle = COLOR.factionRed;
    ctx.fillRect(cr.x + 12, cr.y + cr.h - 2, 60, 2);

    for (let i = 0; i < layout.combatSlots.length; i += 1) {
      drawCombatTileZeroText(ctx, layout.combatSlots[i], state);
    }
  }

  function drawCombatTileZeroText(ctx, slot, state) {
    const { agent: ag, rect: r } = slot;
    ctx.save();
    ctx.translate(r.x, r.y);

    if (!ag) {
      // Exact 84x56 Recessed Empty Socket (ZERO text!)
      P.drawPlate(ctx, { x: 0, y: 0, w: 84, h: 56, cut: 5, mode: 'tr', fill: '#DFDAD0', stroke: COLOR.lineMid, lineWidth: 1 });
      ctx.strokeStyle = '#BDB7AA'; ctx.lineWidth = 0.85;
      ctx.strokeRect(5, 5, 16, 16);
      ctx.fillStyle = COLOR.paperTrack;
      ctx.fillRect(25, 7, 54, 5);
      ctx.fillRect(25, 15, 54, 4);
      ctx.strokeRect(25, 27, 24, 24);
      ctx.strokeRect(55, 27, 24, 24);
      ctx.restore();
      return;
    }

    const isHovered = state.hoveredCombatAgentId === ag.id || state.hoveredAgentId === ag.id;
    const isSelected = state.selectedAgentId === ag.id;
    const isCritical = ag.staggered || (ag.hp / ag.maxHp) < 0.35;
    const qEmpty = Boolean(!ag.staggered && ag.deck && ag.deck.slotQ && ag.deck.slotQ.empty);
    const eEmpty = Boolean(!ag.staggered && ag.deck && ag.deck.slotE && ag.deck.slotE.empty);
    const bothSpent = qEmpty && eEmpty;
    const hasFinisher = !ag.staggered && ag.deck && (
      (!qEmpty && ag.deck.slotQ.tier === 'finisher') || (!eEmpty && ag.deck.slotE.tier === 'finisher')
    );

    const phase = ag.combatPhase || 'ready';
    const phasePalette = {
      ready: '#00A372',
      declaring: '#0EA5E9',
      clash: '#F0A202',
      attacking: '#E63229',
      recovery: '#6366F1',
      resting: '#64748B',
    };
    const phaseCol = phasePalette[phase] || '#00A372';
    const phaseRatio = (phase === 'declaring' || phase === 'recovery') && ag.phaseTotalMs > 0
      ? Math.max(0.06, Math.min(1, 1 - (ag.phaseRemainMs || 0) / ag.phaseTotalMs))
      : 1;

    const tileFill = isHovered ? '#FFF8E3' : (isCritical ? '#FBE9E8' : COLOR.paperLight);
    const tileStroke = isHovered ? COLOR.factionBlue : (isSelected ? COLOR.factionAmber : (isCritical ? COLOR.factionRed : COLOR.inkDark));
    P.drawPlate(ctx, {
      x: 0, y: 0, w: 84, h: 56, cut: 5, mode: 'tr',
      fill: tileFill, stroke: tileStroke, lineWidth: isHovered || isSelected ? 2.2 : 1.3,
    });
    // Left vertical live Combat Phase stripe (pure vector, zero text!)
    ctx.fillStyle = phaseCol;
    ctx.fillRect(0.8, 1.5, 2.8, 53);

    if (isHovered) {
      ctx.fillStyle = COLOR.factionBlue; ctx.fillRect(3.6, 0, 32, 2.5);
    } else if (isSelected) {
      ctx.fillStyle = COLOR.factionAmber; ctx.fillRect(3.6, 0, 26, 2.5);
    } else if (isCritical) {
      ctx.fillStyle = COLOR.factionRed; ctx.fillRect(3.6, 53.5, 80.4, 2.5);
    } else if (hasFinisher) {
      ctx.beginPath(); ctx.moveTo(79, 0); ctx.lineTo(84, 0); ctx.lineTo(84, 5); ctx.closePath();
      ctx.fillStyle = COLOR.factionRed; ctx.fill();
    }

    // Top-left 16x16 Geometric Agent Emblem box
    ctx.fillStyle = COLOR.inkDark;
    ctx.fillRect(5, 5, 16, 16);
    drawAgentEmblem(ctx, ag.emblem, 5, 5, 16, COLOR.paperLight, isCritical ? COLOR.factionRed : phaseCol);

    // Top-right HP (54x5) + Balance (54x4) bars with 25/50/75 ticks
    P.drawTacticalBar(ctx, 25, 6.5, 54, 5, ag.hpVisual / ag.maxHp, COLOR.hpFill, COLOR.hpTrackLight, 4);
    if (ag.staggered) {
      P.drawStripeBand(ctx, 25, 13.5, 54, 4, COLOR.factionRed, COLOR.paperTrack, 5, 2, 0);
    } else {
      P.drawTacticalBar(ctx, 25, 13.5, 54, 4, ag.balanceVisual / ag.maxBal, COLOR.balanceFill, COLOR.balanceTrackLight, 0);
    }

    // Live Combat Phase Progress Bar (x=25..79, y=20.2, h=3.2 — shows recovery/declare countdown or clash/attack active state!)
    ctx.fillStyle = COLOR.paperTrack;
    ctx.fillRect(25, 20.2, 54, 3.2);
    ctx.fillStyle = phaseCol;
    const phaseBarW = Math.max(3, Math.round(54 * phaseRatio));
    ctx.fillRect(25, 20.2, phaseBarW, 3.2);
    if (phase === 'clash' || phase === 'attacking') {
      const pulseW = 10;
      const scanX = 25 + Math.floor((((state.animClock || 0) * 62) % (54 - pulseW)));
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(scanX, 20.4, pulseW, 2.6);
    }

    // Pure-vector Phase Glyph (x=5..21, y=22..26) + Personal Round Action Grid Pips (x=5..21, y=49..52)
    ctx.save();
    ctx.fillStyle = phaseCol;
    ctx.strokeStyle = phaseCol;
    ctx.lineWidth = 1.1;
    if (phase === 'clash') {
      ctx.beginPath(); ctx.moveTo(9, 22); ctx.lineTo(17, 26); ctx.moveTo(17, 22); ctx.lineTo(9, 26); ctx.stroke();
    } else if (phase === 'attacking') {
      ctx.beginPath(); ctx.moveTo(8, 25.5); ctx.lineTo(13, 21.8); ctx.lineTo(18, 25.5); ctx.closePath(); ctx.fill();
    } else if (phase === 'recovery') {
      ctx.beginPath(); ctx.moveTo(9.5, 22); ctx.lineTo(16.5, 22); ctx.lineTo(9.5, 26); ctx.lineTo(16.5, 26); ctx.closePath(); ctx.stroke();
    } else if (phase === 'declaring') {
      ctx.beginPath(); ctx.arc(13, 24, 2.2, 0, Math.PI * 2); ctx.stroke();
      ctx.fillRect(12.2, 23.2, 1.6, 1.6);
    } else {
      ctx.fillRect(9.5, 22.8, 7, 2.4);
    }
    ctx.restore();

    // Bottom-left Far-Left Translucent Next-Skill Ghost Icon + Bracket (brightens when both slots spent!)
    ctx.save();
    ctx.strokeStyle = bothSpent ? COLOR.factionAmber : COLOR.textSubOnLight;
    ctx.lineWidth = bothSpent ? 1.3 : 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath(); ctx.moveTo(5.5, 30); ctx.lineTo(5.5, 42); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = bothSpent ? 0.78 : (isHovered ? 0.45 : 0.30);
    ctx.beginPath(); ctx.moveTo(20.2, 34.2); ctx.lineTo(22, 36); ctx.lineTo(20.2, 37.8); ctx.stroke();
    const ghostIcon = ag.staggered ? 'recover' : (ag.deck ? ag.deck.nextGhost.iconId : 1);
    drawSkillIcon(ctx, ghostIcon, 6.5, 29.5, 13, bothSpent ? COLOR.factionAmber : COLOR.inkDark, COLOR.factionRed);
    ctx.restore();

    // Personal Round Action Grid Pips below ghost icon (e.g. 3 grids before roundEnd refill!)
    const cap = Math.max(1, Math.min(5, ag.actionCapacity || 3));
    const rem = Math.max(0, Math.min(cap, ag.actionRemaining ?? cap));
    const pipW = cap <= 3 ? 4.4 : 3.2;
    const pipGap = 1.4;
    for (let g = 0; g < cap; g += 1) {
      ctx.fillStyle = g < rem ? (bothSpent ? COLOR.factionAmber : COLOR.inkDark) : COLOR.paperTrack;
      ctx.fillRect(5.5 + g * (pipW + pipGap), 48.2, pipW, 3.2);
    }

    // Two side-by-side 24x24 Vector Skill Slots (x=25 and x=55, y=27)
    const slots = [
      { sx: 25, skill: ag.deck ? ag.deck.slotQ : null, key: 'Q', flash: ag.deck ? ag.deck.flashQ : 0 },
      { sx: 55, skill: ag.deck ? ag.deck.slotE : null, key: 'E', flash: ag.deck ? ag.deck.flashE : 0 },
    ];
    for (let k = 0; k < 2; k += 1) {
      const s = slots[k];
      const slotHov = state.hoveredHitId === `skill:${ag.id}:${s.key}`;
      const isRec = ag.staggered;
      const isEmptySlot = Boolean(!isRec && s.skill && s.skill.empty);
      const isQueued = ag.queuedSlot === k;

      if (isEmptySlot) {
        // Spent manual skill slot for THIS personal round -> recessed dashed empty socket until roundEnd!
        P.drawPlate(ctx, { x: s.sx, y: 27, w: 24, h: 24, cut: 3.5, mode: 'tr', fill: '#D9D4C8', stroke: COLOR.textMutedOnLight, lineWidth: 1, dashed: true });
        ctx.strokeStyle = COLOR.textMutedOnLight;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(s.sx + 7, 44);
        ctx.lineTo(s.sx + 17, 34);
        ctx.stroke();
        continue;
      }

      const tier = isRec ? 'recover' : (s.skill ? s.skill.tier : 'special');
      let bg = COLOR.inkDark, bd = COLOR.inkDark, rib = COLOR.factionBlue, fg = COLOR.paperLight;
      if (tier === 'recover') { bg = '#FDF0CF'; bd = COLOR.factionAmber; rib = COLOR.factionAmber; fg = COLOR.inkDark; }
      else if (tier === 'tactical') { bg = '#241F16'; bd = COLOR.factionAmber; rib = COLOR.factionAmber; fg = '#FFE8B0'; }
      else if (tier === 'finisher') { bg = '#2D1418'; bd = COLOR.factionRed; rib = COLOR.factionRed; fg = '#FFFFFF'; }
      else { bg = '#161C26'; bd = COLOR.factionBlue; rib = COLOR.factionBlue; fg = '#E8F2FF'; }

      if (s.flash > 0.05) { bg = rib; fg = COLOR.inkDark; }
      P.drawPlate(ctx, { x: s.sx, y: 27, w: 24, h: 24, cut: 3.5, mode: 'tr', fill: bg, stroke: isQueued ? COLOR.factionAmber : (slotHov ? COLOR.factionBlue : bd), lineWidth: isQueued ? 2.1 : (slotHov ? 1.8 : 1.1) });
      ctx.fillStyle = isQueued ? COLOR.factionAmber : rib; ctx.fillRect(s.sx + 1, 28, 19, 2);
      if (isQueued) {
        ctx.fillStyle = COLOR.factionAmber;
        ctx.fillRect(s.sx + 2, 48.2, 20, 2);
      } else if (tier === 'finisher') { ctx.fillRect(s.sx + 6, 48.2, 12, 1.5); }
      drawSkillIcon(ctx, isRec ? 'recover' : (s.skill ? s.skill.iconId : 1), s.sx + 5, 32.5, 14, fg, COLOR.factionRed);
      if (!isQueued && (isHovered || slotHov)) {
        ctx.fillStyle = slotHov ? COLOR.factionBlue : COLOR.inkDark;
        ctx.fillRect(s.sx + 4, 49.4, 16, 1.6);
      }
    }

    ctx.restore();
  }

  // Floating Combat Phase & Round Inspector Strip positioned STRICTLY ABOVE layout.combatRect (preserves 0 text inside combatRect!)
  function drawCombatHoverCallout(ctx, layout, state) {
    if (state.activeOverlay || (state.matchState && state.matchState.status === 'victory')) return;
    const focusId = state.hoveredCombatAgentId || state.hoveredAgentId || state.selectedAgentId;
    let slot = focusId ? layout.combatSlots.find((s) => s.agent && s.agent.id === focusId) : null;
    if (!slot) {
      slot = layout.combatSlots.find((s) => s.agent) || null;
    }
    if (!slot || !slot.agent) return;

    const ag = slot.agent;
    const cr = layout.combatRect;
    const bw = cr.w;
    const bh = 28;
    const bx = cr.x;
    const by = cr.y - bh - 6;

    const phase = ag.combatPhase || 'ready';
    const secStr = ag.phaseRemainMs > 40 ? ` ${(ag.phaseRemainMs / 1000).toFixed(1)}s` : '';
    const phaseMeta = {
      ready: { text: '就绪', col: COLOR.factionJade, dark: false },
      declaring: { text: `声明${secStr}`, col: '#0EA5E9', dark: false },
      clash: { text: '拼点中', col: COLOR.factionAmber, dark: true },
      attacking: { text: '攻击中', col: COLOR.factionRed, dark: false },
      recovery: { text: `等待${secStr}`, col: '#6366F1', dark: false },
      resting: { text: '休整', col: '#64748B', dark: false },
    }[phase] || { text: '交战', col: COLOR.factionBlue, dark: false };

    ctx.save();
    P.drawPlate(ctx, {
      x: bx, y: by, w: bw, h: bh, cut: 7, mode: 'tr-bl',
      fill: COLOR.inkDark, stroke: phaseMeta.col, lineWidth: 1.8,
      shadowOffset: 2, shadowColor: 'rgba(18,21,27,0.34)',
    });
    ctx.fillStyle = phaseMeta.col;
    ctx.fillRect(bx + 2, by + 2, 3, bh - 8);

    // Matching 16x16 Agent Emblem
    ctx.fillStyle = COLOR.inkCharcoal;
    ctx.fillRect(bx + 8, by + 6, 16, 16);
    drawAgentEmblem(ctx, ag.emblem, bx + 8, by + 6, 16, COLOR.paperLight, phaseMeta.col);

    const sqStr = ag.squadIndex ? `#${ag.squadIndex} ` : '';
    P.drawText(ctx, `${sqStr}${ag.name}`, bx + 28, by + bh * 0.5 + 0.5, 86, P.font(800, 11, 'sans'), COLOR.textOnDark, 'left', 'middle');

    // Live Combat Phase Pill
    const pillX = bx + 116;
    const pillW = 62;
    P.drawPlate(ctx, { x: pillX, y: by + 5, w: pillW, h: 18, cut: 3, mode: 'tr', fill: phaseMeta.col });
    P.drawText(ctx, phaseMeta.text, pillX + pillW * 0.5, by + 14.5, pillW - 4, P.font(800, 9.5, 'sans'), phaseMeta.dark ? COLOR.inkDark : COLOR.textOnDark, 'center', 'middle');

    // Personal Round & Remaining Action Grids
    const cap = ag.actionCapacity || 3;
    const rem = ag.actionRemaining ?? cap;
    P.drawText(ctx, `R${ag.round || 1} ${rem}/${cap}格`, bx + 184, by + bh * 0.5 + 0.5, 58, P.font(800, 9.5, 'mono'), COLOR.textSubOnDark, 'left', 'middle');

    // Skill Slot States (shows Queued ★, Empty 本回合已用 -> 自动普攻, or Skill Name)
    const qSk = ag.deck && ag.deck.slotQ;
    const eSk = ag.deck && ag.deck.slotE;
    let skillSummary = '';
    if (ag.staggered) {
      skillSummary = ag.queuedSlot !== null ? '★ 已预约 恢复平衡' : '[Q/E] 恢复平衡';
    } else if (qSk && qSk.empty && eSk && eSk.empty) {
      skillSummary = '双槽已用光 · 自动普攻（回合末补齐）';
    } else {
      const qTxt = qSk && qSk.empty ? '[Q]已用' : `${ag.queuedSlot === 0 ? '★' : ''}[Q]${(qSk && qSk.name) || '特攻'}`;
      const eTxt = eSk && eSk.empty ? '[E]已用' : `${ag.queuedSlot === 1 ? '★' : ''}[E]${(eSk && eSk.name) || '战技'}`;
      skillSummary = `${qTxt}  ${eTxt}`;
    }
    P.drawText(ctx, skillSummary, bx + bw - 10, by + bh * 0.5 + 0.5, 212, P.font(700, 10, 'sans'), ag.queuedSlot !== null ? '#FDE047' : COLOR.factionAmber, 'right', 'middle');
    ctx.restore();
  }
  // =========================================================================
  function drawPerZoneTactics(ctx, layout, state) {
    const tr = layout.tacticRect;
    const activeZone = state.zones[state.activeZoneIndex] || state.zones[0];
    P.drawPlate(ctx, {
      x: tr.x, y: tr.y, w: tr.w, h: tr.h, cut: 12, mode: 'tr-bl',
      fill: COLOR.paperLight, stroke: COLOR.inkDark, lineWidth: 2,
      shadowOffset: 3, shadowColor: 'rgba(18,21,27,0.26)',
    });
    P.drawPlate(ctx, { x: tr.x, y: tr.y, w: tr.w, h: 24, cut: 12, mode: 'tr', fill: COLOR.inkDark });
    P.drawText(ctx, '交战区', tr.x + 10, tr.y + 12.5, tr.w - 50, P.font(800, 11, 'sans'), COLOR.textOnDark, 'left', 'middle');
    const zoneCountStr = `${Math.min(state.zones.length, (state.activeZoneIndex || 0) + 1)}/${Math.max(1, state.zones.length)}`;
    P.drawText(ctx, zoneCountStr, tr.x + tr.w - 10, tr.y + 12.5, 42, P.font(800, 10, 'mono'), COLOR.factionAmber, 'right', 'middle');

    // Sliding Zone Switcher (supports unlimited engagement zones Z1..ZN!)
    if (layout.zonePrevRect && layout.zoneNextRect) {
      const pr = layout.zonePrevRect;
      const nr = layout.zoneNextRect;
      const canPrev = (state.activeZoneIndex || 0) > 0;
      const canNext = (state.activeZoneIndex || 0) < state.zones.length - 1;
      const pHov = state.hoveredHitId === 'zonePrev';
      const nHov = state.hoveredHitId === 'zoneNext';
      P.drawPlate(ctx, { x: pr.x, y: pr.y, w: pr.w, h: pr.h, cut: 3, mode: 'tr', fill: pHov ? COLOR.factionBlue : COLOR.inkDark });
      P.drawText(ctx, '‹', pr.x + pr.w * 0.5, pr.y + pr.h * 0.5, pr.w, P.font(800, 12, 'mono'), canPrev ? COLOR.textOnDark : COLOR.textMutedOnDark, 'center', 'middle');
      P.drawPlate(ctx, { x: nr.x, y: nr.y, w: nr.w, h: nr.h, cut: 3, mode: 'tr', fill: nHov ? COLOR.factionBlue : COLOR.inkDark });
      P.drawText(ctx, '›', nr.x + nr.w * 0.5, nr.y + nr.h * 0.5, nr.w, P.font(800, 12, 'mono'), canNext ? COLOR.textOnDark : COLOR.textMutedOnDark, 'center', 'middle');
    }
    const stanceColMap = { press: COLOR.tacticPress, hold: COLOR.tacticHold, disengage: COLOR.tacticDisengage };
    for (let i = 0; i < layout.zoneTabs.length; i += 1) {
      const zt = layout.zoneTabs[i];
      const active = zt.index === state.activeZoneIndex;
      P.drawPlate(ctx, {
        x: zt.rect.x, y: zt.rect.y, w: zt.rect.w, h: zt.rect.h, cut: 4, mode: 'tr',
        fill: active ? COLOR.factionBlue : COLOR.paperMid, stroke: COLOR.inkDark, lineWidth: 1.2,
      });
      P.drawText(ctx, zt.zone.code, zt.rect.x + zt.rect.w * 0.5, zt.rect.y + zt.rect.h * 0.5, zt.rect.w - 4, P.font(800, 9.5, 'mono'), active ? COLOR.textOnDark : COLOR.textOnLight, 'center', 'middle');
      ctx.fillStyle = stanceColMap[zt.zone.tactic] || COLOR.tacticHold;
      ctx.fillRect(zt.rect.x + 2, zt.rect.y + zt.rect.h - 3, zt.rect.w - 4, 2);
    }
    if (activeZone) {
      P.drawText(ctx, activeZone.name, tr.x + tr.w * 0.5, tr.y + 59, tr.w - 14, P.font(700, 10, 'sans'), COLOR.textSubOnLight, 'center', 'middle');
    }

    const meta = {
      press: { label: '强压', col: COLOR.tacticPress },
      hold: { label: '持衡', col: COLOR.tacticHold },
      disengage: { label: '撤离', col: COLOR.tacticDisengage },
    };
    for (let i = 0; i < layout.tacticBtns.length; i += 1) {
      const btn = layout.tacticBtns[i];
      const m = meta[btn.mode];
      const active = activeZone.tactic === btn.mode;
      const hov = state.hoveredHitId === `tactic:${btn.mode}`;
      P.drawPlate(ctx, {
        x: btn.rect.x, y: btn.rect.y, w: btn.rect.w, h: btn.rect.h, cut: 5, mode: 'tr',
        fill: active ? m.col : (hov ? COLOR.paperHover : COLOR.paperMid),
        stroke: active ? COLOR.inkDark : COLOR.lineDark, lineWidth: active ? 2 : 1.2,
      });
      ctx.fillStyle = active ? COLOR.paperLight : m.col;
      ctx.fillRect(btn.rect.x + 6, btn.rect.y + 6, 4, btn.rect.h - 12);
      P.drawText(ctx, m.label, btn.rect.x + 18, btn.rect.y + btn.rect.h * 0.5 + 0.5, btn.rect.w - 24, P.font(800, 12, 'sans'), active ? COLOR.textOnDark : COLOR.textOnLight, 'left', 'middle');
    }

    const pb = layout.tacticProgBtnRect;
    const pHov = state.hoveredHitId === 'openTacticEditor';
    P.drawPlate(ctx, { x: pb.x, y: pb.y, w: pb.w, h: pb.h, cut: 5, mode: 'tr', fill: pHov ? COLOR.factionBlue : COLOR.inkDark });
    P.drawIcon(ctx, 'code', pb.x + 14, pb.y + pb.h * 0.5, 11, COLOR.factionAmber);
    P.drawText(ctx, `战术编程 (${state.tacticRules.filter((r) => r.enabled).length})`, pb.x + 25, pb.y + pb.h * 0.5 + 0.5, pb.w - 28, P.font(700, 10.5, 'sans'), COLOR.textOnDark, 'left', 'middle');
  }

  // =========================================================================
  // LAYER 6: UNIFIED OPERATIONS CONTEXTUAL OVERLAY (ALL 4 Cards: Click -> Select)
  // =========================================================================
  function drawOperationOverlays(ctx, layout, state) {
    const ov = layout.opOverlay;
    if (!ov || ov.kind !== 'opFlow') return;

    const animT = Math.max(0.05, Math.min(1, state.opBannerAnimT || 1));
    const slideY = (1 - animT) * -10;
    const b = ov.bannerRect;
    const card = ov.opCard;
    const accent = card.id === 'retreat' ? COLOR.factionRed : card.accent;

    ctx.save();
    ctx.globalAlpha = animT;
    ctx.translate(0, slideY);
    P.drawPlate(ctx, { x: b.x, y: b.y, w: b.w, h: b.h, cut: 8, mode: 'tr-bl', fill: COLOR.inkDark, stroke: accent, lineWidth: 2, shadowOffset: 3 });
    ctx.fillStyle = accent;
    ctx.fillRect(b.x + 6, b.y + 8, 4, b.h - 16);

    const cnt = state.selectedOutOfCombatIds.length;
    const rText = (Number(state.radialRadiusMeters) || 3.6).toFixed(1);
    let msg = '';
    if (card.id === 'deploy') {
      const depAg = state.agents.find((a) => a.id === state.deployingAgentId);
      msg = `部署 · ${depAg ? depAg.name : '代理人'} · 点击地图落点`;
    } else if (state.moveStep === 1) {
      msg = card.id === 'guard'
        ? `${card.name}  R${rText}m  ${cnt}人 · 单击原地 / 拖至防点`
        : `${card.name}  R${rText}m  ${cnt}人`;
    } else if (card.id === 'move') {
      msg = `${card.name}  ${cnt}人 · 点击落点`;
    } else if (card.id === 'guard') {
      msg = `${card.name}  ${cnt}人 · 点击防御点`;
    }
    const rightReserved = ov.confirmRect ? 174 : 92;
    P.drawText(ctx, msg, b.x + 18, b.y + b.h * 0.5 + 0.5, b.w - rightReserved, P.font(800, 11.5, 'sans'), COLOR.textOnDark, 'left', 'middle');

    if (ov.confirmRect) {
      const cf = ov.confirmRect;
      const cfHov = state.hoveredHitId === 'opConfirm';
      P.drawPlate(ctx, { x: cf.x, y: cf.y, w: cf.w, h: cf.h, cut: 4, mode: 'tr', fill: cfHov ? COLOR.factionAmber : COLOR.factionJade });
      P.drawText(ctx, '确认', cf.x + cf.w * 0.5, cf.y + cf.h * 0.5 + 0.5, cf.w - 6, P.font(800, 11, 'sans'), cfHov ? COLOR.inkDark : COLOR.textOnDark, 'center', 'middle');
    }

    const c = ov.cancelRect;
    P.drawPlate(ctx, { x: c.x, y: c.y, w: c.w, h: c.h, cut: 4, mode: 'tr', fill: COLOR.factionRed });
    P.drawText(ctx, '取消', c.x + c.w * 0.5, c.y + c.h * 0.5 + 0.5, c.w - 6, P.font(700, 11, 'sans'), COLOR.textOnDark, 'center', 'middle');
    ctx.restore();

    // Step 1 radial ring in standalone preview (in liveMode, TacticalFXEngine renders the true 3D ground aura!)
    if (card.id !== 'deploy' && state.moveStep === 1 && !state.liveMode) {
      const px = state.pointerX, py = state.pointerY, rad = state.radialRadiusVisualPx;
      ctx.save();
      ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.globalAlpha = 0.16; ctx.fillStyle = accent; ctx.fill();
      ctx.globalAlpha = 1; ctx.strokeStyle = accent; ctx.lineWidth = 2.2; ctx.setLineDash([8, 5]); ctx.stroke();
      ctx.setLineDash([]);
      P.drawPlate(ctx, { x: px - 64, y: py - rad - 26, w: 128, h: 20, cut: 4, mode: 'tr', fill: COLOR.inkDark, stroke: accent, lineWidth: 1.2 });
      P.drawText(ctx, `${card.name} R${rText}m · ${cnt}人`, px, py - rad - 15.5, 120, P.font(800, 10, 'mono'), COLOR.factionAmber, 'center', 'middle');
      ctx.restore();
    }

    // Step 2 standalone Move quick-target chips
    if (card.id === 'move' && state.moveStep === 2 && !state.liveMode) {
      for (let i = 0; i < ov.targetChips.length; i += 1) {
        const item = ov.targetChips[i], tr = item.rect;
        const hov = state.hoveredHitId === `moveTarget:${item.target.id}`;
        P.drawPlate(ctx, { x: tr.x, y: tr.y, w: tr.w, h: tr.h, cut: 6, mode: 'tr', fill: hov ? COLOR.factionBlue : COLOR.paperLight, stroke: COLOR.inkDark, lineWidth: 2, shadowOffset: 2 });
        P.drawText(ctx, item.target.label, tr.x + 10, tr.y + 15, tr.w - 16, P.font(800, 11, 'sans'), hov ? COLOR.textOnDark : COLOR.textOnLight, 'left', 'middle');
        P.drawText(ctx, item.target.kind, tr.x + 10, tr.y + 31, tr.w - 16, P.font(600, 9.5, 'sans'), hov ? COLOR.factionBlueTint : COLOR.textSubOnLight, 'left', 'middle');
      }
    }
  }

  // =========================================================================
  // LAYER 7: CONTEXTUAL MODALS (ONLY Tactic Programmer & 4 Urban Facilities)
  // =========================================================================
  function drawModalOverlay(ctx, layout, state) {
    const ov = layout.overlayLayout;
    if (!ov) return;
    const t = Math.max(0.05, Math.min(1, state.overlayAnimT || 1));
    ctx.save();
    ctx.globalAlpha = t;
    ctx.fillStyle = COLOR.scrim;
    ctx.fillRect(0, 0, layout.viewW, layout.viewH);
    const pr = ov.panelRect;
    const cx = pr.x + pr.w * 0.5;
    const cy = pr.y + pr.h * 0.5;
    const sc = 0.94 + 0.06 * t;
    ctx.translate(cx, cy);
    ctx.scale(sc, sc);
    ctx.translate(-cx, -cy);

    if (ov.kind === 'tacticEditor') {
      const r = ov.panelRect;
      P.drawPlate(ctx, { x: r.x, y: r.y, w: r.w, h: r.h, cut: 14, mode: 'tr-bl', fill: COLOR.paperLight, stroke: COLOR.inkDark, lineWidth: 2.5, shadowOffset: 5 });
      P.drawPlate(ctx, { x: r.x, y: r.y, w: r.w, h: 36, cut: 14, mode: 'tr', fill: COLOR.inkDark });
      P.drawIcon(ctx, 'code', r.x + 22, r.y + 18, 15, COLOR.factionAmber);
      const az = state.zones[state.activeZoneIndex] || state.zones[0];
      P.drawText(ctx, `战术编程 · ${az.code} ${az.name}`, r.x + 38, r.y + 18.5, 360, P.font(800, 14, 'sans'), COLOR.textOnDark, 'left', 'middle');
      P.drawPlate(ctx, { x: ov.closeRect.x, y: ov.closeRect.y, w: ov.closeRect.w, h: ov.closeRect.h, cut: 4, mode: 'tr', fill: COLOR.factionRed });
      P.drawText(ctx, '×', ov.closeRect.x + ov.closeRect.w * 0.5, ov.closeRect.y + ov.closeRect.h * 0.5, 20, P.font(800, 15, 'mono'), COLOR.textOnDark, 'center', 'middle');

      for (let i = 0; i < ov.ruleRows.length; i += 1) {
        const row = ov.ruleRows[i], rule = row.rule, rr = row.rowRect;
        P.drawPlate(ctx, { x: rr.x, y: rr.y, w: rr.w, h: rr.h, cut: 6, mode: 'tr', fill: rule.enabled ? COLOR.paperMid : COLOR.paperTrack, stroke: rule.enabled ? COLOR.inkDark : COLOR.lineMid, lineWidth: 1.5 });
        P.drawPlate(ctx, { x: row.toggleRect.x, y: row.toggleRect.y, w: row.toggleRect.w, h: row.toggleRect.h, cut: 4, mode: 'tr', fill: rule.enabled ? COLOR.factionJade : COLOR.inkSlate });
        P.drawText(ctx, rule.enabled ? '启用' : '停用', row.toggleRect.x + row.toggleRect.w * 0.5, row.toggleRect.y + row.toggleRect.h * 0.5 + 0.5, 42, P.font(700, 10, 'sans'), COLOR.textOnDark, 'center', 'middle');
        const cHov = state.hoveredHitId === `ruleCond:${rule.id}`;
        P.drawPlate(ctx, { x: row.condRect.x, y: row.condRect.y, w: row.condRect.w, h: row.condRect.h, cut: 5, mode: 'tr', fill: cHov ? COLOR.factionBlue : COLOR.inkDark });
        P.drawText(ctx, `若  ${TACTIC_CONDITIONS[rule.condIndex]}`, row.condRect.x + 10, row.condRect.y + row.condRect.h * 0.5 + 0.5, row.condRect.w - 18, P.font(700, 11, 'sans'), COLOR.textOnDark, 'left', 'middle');
        P.drawText(ctx, '→', row.condRect.x + row.condRect.w + 13, row.condRect.y + row.condRect.h * 0.5, 20, P.font(800, 14, 'mono'), COLOR.inkDark, 'center', 'middle');
        const act = TACTIC_ACTIONS[rule.actionIndex];
        const actCol = act.mode === 'press' ? COLOR.factionRed : (act.mode === 'disengage' ? COLOR.factionJade : COLOR.factionBlue);
        const aHov = state.hoveredHitId === `ruleAct:${rule.id}`;
        P.drawPlate(ctx, { x: row.actionRect.x, y: row.actionRect.y, w: row.actionRect.w, h: row.actionRect.h, cut: 5, mode: 'tr', fill: aHov ? COLOR.inkDark : actCol });
        P.drawText(ctx, `则  ${act.label}`, row.actionRect.x + 10, row.actionRect.y + row.actionRect.h * 0.5 + 0.5, row.actionRect.w - 16, P.font(800, 11, 'sans'), COLOR.textOnDark, 'left', 'middle');
        P.drawPlate(ctx, { x: row.delRect.x, y: row.delRect.y, w: row.delRect.w, h: row.delRect.h, cut: 4, mode: 'tr', fill: COLOR.paperLight, stroke: COLOR.inkDark, lineWidth: 1.5 });
        P.drawText(ctx, '×', row.delRect.x + row.delRect.w * 0.5, row.delRect.y + row.delRect.h * 0.5, 18, P.font(700, 13, 'mono'), COLOR.factionRed, 'center', 'middle');
      }
      P.drawPlate(ctx, { x: ov.addRuleRect.x, y: ov.addRuleRect.y, w: ov.addRuleRect.w, h: ov.addRuleRect.h, cut: 5, mode: 'tr', fill: COLOR.inkDark });
      P.drawText(ctx, '+ 新增规则', ov.addRuleRect.x + ov.addRuleRect.w * 0.5, ov.addRuleRect.y + ov.addRuleRect.h * 0.5 + 0.5, 108, P.font(700, 11, 'sans'), COLOR.textOnDark, 'center', 'middle');
      P.drawPlate(ctx, { x: ov.saveRect.x, y: ov.saveRect.y, w: ov.saveRect.w, h: ov.saveRect.h, cut: 5, mode: 'tr', fill: COLOR.factionBlue });
      P.drawText(ctx, '应用到当前战区', ov.saveRect.x + ov.saveRect.w * 0.5, ov.saveRect.y + ov.saveRect.h * 0.5 + 0.5, 120, P.font(800, 11, 'sans'), COLOR.textOnDark, 'center', 'middle');
    } else if (ov.kind === 'facility') {
      const r = ov.panelRect, fac = ov.facility;
      P.drawPlate(ctx, { x: r.x, y: r.y, w: r.w, h: r.h, cut: 14, mode: 'tr-bl', fill: COLOR.paperLight, stroke: COLOR.inkDark, lineWidth: 2.5, shadowOffset: 5 });
      P.drawPlate(ctx, { x: r.x, y: r.y, w: r.w, h: 36, cut: 14, mode: 'tr', fill: COLOR.inkDark });
      P.drawIcon(ctx, state.activeFacilityId, r.x + 22, r.y + 18, 15, COLOR.factionAmber);
      const bTitle = ov.building ? `${ov.building.name}` : fac.name;
      const selAg = state.agents.find((a) => a.id === state.selectedAgentId) || state.agents[0];
      const hdrTxt = selAg ? `${bTitle} · ${selAg.name}` : bTitle;
      P.drawText(ctx, hdrTxt, r.x + 38, r.y + 18.5, r.w - 190, P.font(800, 13.5, 'sans'), COLOR.textOnDark, 'left', 'middle');
      if (ov.rerollRect) {
        const rr = ov.rerollRect;
        const rHov = state.hoveredHitId === 'facReroll';
        P.drawPlate(ctx, { x: rr.x, y: rr.y, w: rr.w, h: rr.h, cut: 4, mode: 'tr', fill: rHov ? COLOR.factionBlue : COLOR.inkSlate });
        P.drawText(ctx, `刷新 (${state.rerollCost || 40})`, rr.x + rr.w * 0.5, rr.y + rr.h * 0.5 + 0.5, rr.w - 6, P.font(800, 10.5, 'sans'), COLOR.textOnDark, 'center', 'middle');
      }
      P.drawPlate(ctx, { x: ov.closeRect.x, y: ov.closeRect.y, w: ov.closeRect.w, h: ov.closeRect.h, cut: 4, mode: 'tr', fill: COLOR.factionRed });
      P.drawText(ctx, '×', ov.closeRect.x + ov.closeRect.w * 0.5, ov.closeRect.y + ov.closeRect.h * 0.5, 20, P.font(800, 15, 'mono'), COLOR.textOnDark, 'center', 'middle');

      const pf = state.factions.find((f) => f.id === state.myFactionId) || state.factions[0];
      for (let i = 0; i < ov.itemCards.length; i += 1) {
        const card = ov.itemCards[i], ir = card.rect, item = card.item;
        const soldOut = typeof item.stock === 'number' && item.stock <= 0;
        const canBuy = !soldOut && pf.funds >= item.costFunds && pf.pureEnergy >= item.costEnergy && (item.effect !== 'recruit' || state.agents.length < 20);
        P.drawPlate(ctx, { x: ir.x, y: ir.y, w: ir.w, h: ir.h, cut: 7, mode: 'tr', fill: soldOut ? COLOR.paperTrack : COLOR.paperMid, stroke: COLOR.inkDark, lineWidth: 1.5 });
        const titleStr = typeof item.stock === 'number' ? `${item.name}  ${item.stock}/${item.maxStock || item.stock}` : item.name;
        P.drawText(ctx, titleStr, ir.x + 14, ir.y + Math.round(ir.h * 0.34), ir.w - 220, P.font(800, 12.5, 'sans'), COLOR.inkDark, 'left', 'middle');
        P.drawText(ctx, item.desc || '', ir.x + 14, ir.y + Math.round(ir.h * 0.70), ir.w - 240, P.font(600, 10.5, 'sans'), COLOR.textSubOnLight, 'left', 'middle');
        const costStr = item.costEnergy > 0 ? `资金 ${item.costFunds} · 纯能 ${item.costEnergy}` : `资金 ${item.costFunds}`;
        P.drawText(ctx, costStr, card.buyRect.x - 12, ir.y + Math.round(ir.h * 0.52), 140, P.font(800, 11.5, 'mono'), canBuy ? COLOR.factionBlue : COLOR.factionRed, 'right', 'middle');
        const br = card.buyRect, bHov = state.hoveredHitId === `facBuy:${item.id}`;
        P.drawPlate(ctx, { x: br.x, y: br.y, w: br.w, h: br.h, cut: 5, mode: 'tr', fill: !canBuy ? COLOR.paperTrack : (bHov ? COLOR.factionBlue : COLOR.inkDark) });
        const btnLabel = soldOut ? '售罄' : (canBuy ? '执行' : '不足');
        P.drawText(ctx, btnLabel, br.x + br.w * 0.5, br.y + br.h * 0.5 + 0.5, br.w - 8, P.font(800, 11, 'sans'), canBuy ? COLOR.textOnDark : COLOR.textMutedOnLight, 'center', 'middle');
      }
    }
    ctx.restore();
  }

  function drawVictoryOverlay(ctx, layout, state) {
    const vo = layout.victoryOverlay;
    if (!vo || !state.matchState) return;
    ctx.fillStyle = COLOR.scrim;
    ctx.fillRect(0, 0, layout.viewW, layout.viewH);
    const r = vo.panelRect;
    const m = state.matchState;
    const winFac = state.factions.find((f) => f.id === m.winnerFactionId) || state.factions[0];
    P.drawPlate(ctx, { x: r.x, y: r.y, w: r.w, h: r.h, cut: 14, mode: 'tr-bl', fill: COLOR.paperLight, stroke: winFac.color, lineWidth: 3, shadowOffset: 6 });
    P.drawPlate(ctx, { x: r.x, y: r.y, w: r.w, h: 46, cut: 14, mode: 'tr', fill: COLOR.inkDark });
    ctx.fillStyle = winFac.color;
    ctx.fillRect(r.x + 14, r.y + 11, 6, 24);
    P.drawText(ctx, `${winFac.name} 胜出`, r.x + 28, r.y + 23.5, r.w - 48, P.font(800, 17, 'sans'), COLOR.textOnDark, 'left', 'middle');
    const mins = Math.floor((m.elapsedSec || 0) / 60);
    const secs = Math.floor((m.elapsedSec || 0) % 60);
    P.drawText(ctx, `${m.reason || '积分达标'} · ${mins}分${secs}秒`, r.x + 24, r.y + 68, r.w - 48, P.font(700, 12.5, 'sans'), COLOR.inkDark, 'left', 'middle');

    for (let i = 0; i < state.factions.length; i += 1) {
      const f = state.factions[i];
      const ry = r.y + 92 + i * 30;
      P.drawPlate(ctx, { x: r.x + 24, y: ry, w: r.w - 48, h: 25, cut: 4, mode: 'tr', fill: f.id === winFac.id ? f.soft : COLOR.paperMid, stroke: COLOR.inkDark, lineWidth: 1 });
      ctx.fillStyle = f.color;
      ctx.fillRect(r.x + 26, ry + 3, 4, 19);
      P.drawText(ctx, f.name, r.x + 38, ry + 13, 120, P.font(800, 11.5, 'sans'), COLOR.inkDark, 'left', 'middle');
      P.drawText(ctx, `积分 ${Math.floor(f.score || 0)}/${m.targetScore || 1000}`, r.x + 165, ry + 13, 120, P.font(700, 11, 'mono'), COLOR.inkDark, 'left', 'middle');
      P.drawText(ctx, `楼栋 ${f.buildings} · 代理人 ${f.activeAgents}`, r.x + r.w - 34, ry + 13, 150, P.font(700, 11, 'mono'), COLOR.textSubOnLight, 'right', 'middle');
    }

    const rc = vo.rematchCityRect;
    P.drawPlate(ctx, { x: rc.x, y: rc.y, w: rc.w, h: rc.h, cut: 6, mode: 'tr', fill: state.hoveredHitId === 'victoryRematchCity' ? COLOR.factionBlue : COLOR.inkDark });
    P.drawText(ctx, '再来一局', rc.x + rc.w * 0.5, rc.y + rc.h * 0.5 + 0.5, rc.w - 10, P.font(800, 13, 'sans'), COLOR.textOnDark, 'center', 'middle');
  }

  function drawCommandPopover(ctx, layout, state) {
    const cp = layout.commandPopover;
    if (!cp) return;
    const t = Math.max(0.05, Math.min(1, state.popoverAnimT || 1));
    ctx.save();
    ctx.globalAlpha = t;
    ctx.translate(0, (1 - t) * -8);
    const r = cp.rect;
    const myFac = state.factions.find((f) => f.id === state.myFactionId) || state.factions[0];
    P.drawPlate(ctx, { x: r.x, y: r.y, w: r.w, h: r.h, cut: 9, mode: 'tr-bl', fill: COLOR.inkDark, stroke: myFac.color, lineWidth: 2, shadowOffset: 4 });
    ctx.fillStyle = myFac.color;
    ctx.fillRect(r.x + 2, r.y + 2, r.w - 11, 5);
    const title = state.liveMode ? '房间与势力' : myFac.name;
    P.drawText(ctx, title, r.x + 12, r.y + 20, r.w - 24, P.font(800, 12, 'sans'), COLOR.textOnDark, 'left', 'middle');

    if (!state.liveMode) {
      P.drawText(ctx, `楼栋 ${myFac.buildings} · 编组 ${myFac.activeAgents}/20`, r.x + 12, r.y + 46, r.w - 24, P.font(700, 11, 'mono'), COLOR.textSubOnDark, 'left', 'middle');
      P.drawText(ctx, `资金 ${Math.floor(myFac.funds)} · 纯能 ${Math.floor(myFac.pureEnergy)}`, r.x + 12, r.y + 70, r.w - 24, P.font(700, 11, 'mono'), COLOR.factionAmber, 'left', 'middle');
      ctx.restore();
      return;
    }

    for (let i = 0; i < cp.factionBtns.length; i += 1) {
      const fb = cp.factionBtns[i], f = fb.faction;
      const isMine = state.myFactionId === f.id;
      P.drawPlate(ctx, { x: fb.claimRect.x, y: fb.claimRect.y, w: fb.claimRect.w, h: fb.claimRect.h, cut: 4, mode: 'tr', fill: isMine ? f.color : COLOR.inkSlate });
      P.drawText(ctx, `${f.name}${isMine ? '（当前）' : ''}`, fb.claimRect.x + 8, fb.claimRect.y + 11.5, fb.claimRect.w - 12, P.font(800, 10, 'sans'), COLOR.textOnDark, 'left', 'middle');
      P.drawPlate(ctx, { x: fb.aiRect.x, y: fb.aiRect.y, w: fb.aiRect.w, h: fb.aiRect.h, cut: 4, mode: 'tr', fill: f.isAi ? COLOR.factionAmber : COLOR.inkCharcoal });
      P.drawText(ctx, f.isAi ? 'AI 开' : 'AI 关', fb.aiRect.x + fb.aiRect.w * 0.5, fb.aiRect.y + 11.5, fb.aiRect.w - 6, P.font(800, 9.5, 'sans'), f.isAi ? COLOR.inkDark : COLOR.textOnDark, 'center', 'middle');
    }

    const rowBtns = [
      { id: 'matchSpeed', rect: cp.speedRect, label: `${state.timeSpeed || 1}x`, fill: COLOR.inkSlate },
      { id: 'matchPause', rect: cp.pauseRect, label: state.paused ? '继续' : '暂停', fill: state.paused ? COLOR.factionAmber : COLOR.inkSlate, dark: state.paused },
      { id: 'matchRematch', rect: cp.rematchRect, label: '重开', fill: COLOR.factionRed },
    ];
    for (let i = 0; i < rowBtns.length; i += 1) {
      const b = rowBtns[i];
      P.drawPlate(ctx, { x: b.rect.x, y: b.rect.y, w: b.rect.w, h: b.rect.h, cut: 4, mode: 'tr', fill: state.hoveredHitId === b.id ? COLOR.factionBlue : b.fill });
      P.drawText(ctx, b.label, b.rect.x + b.rect.w * 0.5, b.rect.y + 11.5, b.rect.w - 4, P.font(800, 9.5, 'sans'), b.dark ? COLOR.inkDark : COLOR.textOnDark, 'center', 'middle');
    }
    P.drawPlate(ctx, { x: cp.inviteRect.x, y: cp.inviteRect.y, w: cp.inviteRect.w, h: cp.inviteRect.h, cut: 4, mode: 'tr', fill: state.hoveredHitId === 'matchInvite' ? COLOR.factionAmber : COLOR.factionBlue });
    P.drawText(ctx, '复制联机链接', cp.inviteRect.x + cp.inviteRect.w * 0.5, cp.inviteRect.y + 11.5, cp.inviteRect.w - 10, P.font(800, 10.5, 'sans'), state.hoveredHitId === 'matchInvite' ? COLOR.inkDark : COLOR.textOnDark, 'center', 'middle');
    ctx.restore();
  }

  function drawToast(ctx, layout, state) {
    if (state.toastRemainSec <= 0 || !state.toastText) return;
    const alpha = Math.min(1, state.toastRemainSec / 0.35);
    ctx.save();
    ctx.globalAlpha = alpha;
    const f = P.font(800, 12, 'sans');
    ctx.font = f;
    const tw = Math.min(480, Math.ceil(ctx.measureText(state.toastText).width) + 34);
    const th = 30;
    const tx = Math.round((layout.viewW - tw) * 0.5);
    const ty = layout.opsRect.y - th - 12;
    const accent = state.toastKind === 'warn' ? COLOR.factionRed : (state.toastKind === 'safe' ? COLOR.factionJade : COLOR.factionBlue);
    P.drawPlate(ctx, { x: tx, y: ty, w: tw, h: th, cut: 7, mode: 'tr-bl', fill: COLOR.inkDark, stroke: accent, lineWidth: 2, shadowOffset: 3 });
    ctx.fillStyle = accent; ctx.fillRect(tx + 8, ty + 7, 4, th - 14);
    P.drawText(ctx, state.toastText, tx + 19, ty + th * 0.5 + 0.5, tw - 28, f, COLOR.textOnDark, 'left', 'middle');
    ctx.restore();
  }

  function renderAll(ctx, layout, state) {
    drawBackdrop(ctx, layout, state);
    drawTopClusters(ctx, layout, state);
    drawRosterPanel(ctx, layout, state);
    drawOperationsDeck(ctx, layout, state);
    drawCombatMatrix(ctx, layout, state);
    drawCombatHoverCallout(ctx, layout, state);
    drawPerZoneTactics(ctx, layout, state);
    drawOperationOverlays(ctx, layout, state);
    drawModalOverlay(ctx, layout, state);
    drawCommandPopover(ctx, layout, state);
    drawVictoryOverlay(ctx, layout, state);
    drawToast(ctx, layout, state);
  }

  ns.RENDER = {
    renderAll,
    drawAgentEmblem,
    drawSkillIcon,
    drawStatusCell,
    drawCombatStatusBadge,
  };
})(window);

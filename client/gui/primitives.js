/**
 * Epoch City — Flat Graphic Design Art Canvas 2D Primitives, Bold Geometric Icons & Stylized Avatars.
 * Pure flat shapes, razor-sharp diagonal cuts, offset hard graphic shadow plates (zero blur!),
 * kinetic parallelogram gauges, Constructivist hazard stripes, and Bauhaus agent emblems.
 */
(function initPrimitives(globalScope) {
  'use strict';

  const ns = (globalScope.EpochGUI = globalScope.EpochGUI || {});
  const { COLOR, FONT } = ns.TOKENS;

  function font(weight, size, kind) {
    if (kind === 'mono') return `${weight} ${size}px ${FONT.mono}`;
    if (kind === 'display') return `${weight} ${size}px ${FONT.display}`;
    return `${weight} ${size}px ${FONT.sans}`;
  }

  function traceCutRect(ctx, x, y, w, h, cut, mode) {
    const c = Math.max(0, Math.min(cut || 0, Math.floor(Math.min(w, h) * 0.44)));
    const r = x + w;
    const b = y + h;
    const m = mode || 'tr-bl';
    const tl = m === 'all' || m === 'tl-br';
    const tr = m === 'all' || m === 'tr-bl' || m === 'tr';
    const br = m === 'all' || m === 'tl-br' || m === 'br';
    const bl = m === 'all' || m === 'tr-bl' || m === 'bl';

    ctx.beginPath();
    ctx.moveTo(tl ? x + c : x, y);
    if (tr) { ctx.lineTo(r - c, y); ctx.lineTo(r, y + c); } else { ctx.lineTo(r, y); }
    if (br) { ctx.lineTo(r, b - c); ctx.lineTo(r - c, b); } else { ctx.lineTo(r, b); }
    if (bl) { ctx.lineTo(x + c, b); ctx.lineTo(x, b - c); } else { ctx.lineTo(x, b); }
    if (tl) { ctx.lineTo(x, y + c); }
    ctx.closePath();
  }

  /**
   * Flat Graphic Plate: crisp solid fill, optional hard zero-blur graphic offset shadow, crisp miter stroke.
   */
  function drawPlate(ctx, opts) {
    const { x, y, w, h, cut = 8, mode = 'tr-bl', fill, stroke, lineWidth = 2, shadowOffset = 0, shadowColor = COLOR.inkDark, dashed = false } = opts;

    if (shadowOffset > 0) {
      traceCutRect(ctx, x + shadowOffset, y + shadowOffset, w, h, cut, mode);
      ctx.fillStyle = shadowColor;
      ctx.fill();
    }

    if (fill) {
      traceCutRect(ctx, x, y, w, h, cut, mode);
      ctx.fillStyle = fill;
      ctx.fill();
    }

    if (stroke && lineWidth > 0) {
      const half = lineWidth * 0.5;
      ctx.save();
      if (dashed) ctx.setLineDash([5, 4]);
      traceCutRect(ctx, x + half, y + half, Math.max(1, w - lineWidth), Math.max(1, h - lineWidth), Math.max(0, cut - half * 0.6), mode);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = 'miter';
      ctx.stroke();
      ctx.restore();
    }
  }

  /**
   * Slanted graphic parallelogram (for high-energy game bars, tags, and speed indicators).
   */
  function drawSlantRect(ctx, x, y, w, h, skew, fill, stroke, lineWidth) {
    const s = skew || 6;
    ctx.beginPath();
    ctx.moveTo(x + s, y);
    ctx.lineTo(x + w + s, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth || 1.5;
      ctx.stroke();
    }
  }

  /**
   * Constructivist diagonal stripe band (pure flat graphic art — hazard, redeploy, lockout).
   */
  function drawStripeBand(ctx, x, y, w, h, stripeColor, bgColor, step, stripeW, cut, mode) {
    ctx.save();
    if (cut && cut > 0) {
      traceCutRect(ctx, x, y, w, h, cut, mode || 'tr-bl');
    } else {
      ctx.beginPath();
      ctx.rect(x, y, w, h);
    }
    ctx.clip();
    if (bgColor) {
      ctx.fillStyle = bgColor;
      ctx.fillRect(x, y, w, h);
    }
    const spacing = step || 10;
    const sw = stripeW || 4;
    ctx.fillStyle = stripeColor;
    for (let ox = -h - spacing; ox < w + h + spacing; ox += spacing) {
      ctx.beginPath();
      ctx.moveTo(x + ox, y + h);
      ctx.lineTo(x + ox + sw, y + h);
      ctx.lineTo(x + ox + sw + h, y);
      ctx.lineTo(x + ox + h, y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Crisp graphic segmented/slanted tactical gauge bar.
   */
  function drawTacticalBar(ctx, x, y, w, h, ratio, fillColor, trackColor, notchCount) {
    const clamped = Math.max(0, Math.min(1, ratio));
    const fillW = Math.round(w * clamped);

    ctx.fillStyle = trackColor;
    ctx.fillRect(x, y, w, h);

    if (fillW > 0) {
      ctx.fillStyle = fillColor;
      ctx.fillRect(x, y, fillW, h);
    }

    if (notchCount && notchCount > 1) {
      ctx.fillStyle = COLOR.inkDark;
      for (let i = 1; i < notchCount; i += 1) {
        const nx = Math.round(x + (w * i) / notchCount);
        ctx.fillRect(nx, y, 1, h);
      }
    }
  }

  function drawLine(ctx, x1, y1, x2, y2, color, width) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
    ctx.stroke();
    ctx.restore();
  }

  function drawText(ctx, text, x, y, maxW, fontSpec, color, align, baseline) {
    ctx.save();
    ctx.font = fontSpec;
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = baseline || 'middle';
    const str = String(text);
    if (!maxW || ctx.measureText(str).width <= maxW) {
      ctx.fillText(str, x, y);
      ctx.restore();
      return;
    }
    const ell = '…';
    const budget = Math.max(0, maxW - ctx.measureText(ell).width);
    let len = str.length;
    while (len > 0 && ctx.measureText(str.slice(0, len)).width > budget) {
      len -= 1;
    }
    ctx.fillText(str.slice(0, len) + ell, x, y);
    ctx.restore();
  }

  function drawBadge(ctx, x, y, text, bgColor, textColor, cut) {
    ctx.save();
    const f = font(700, 11, 'sans');
    ctx.font = f;
    const tw = Math.ceil(ctx.measureText(text).width);
    const padX = 7;
    const w = tw + padX * 2;
    const h = 19;
    drawPlate(ctx, { x, y, w, h, cut: cut !== undefined ? cut : 5, mode: 'tr', fill: bgColor, stroke: null, lineWidth: 0 });
    drawText(ctx, text, x + padX, y + h * 0.5 + 0.5, w - padX * 2, f, textColor, 'left', 'middle');
    ctx.restore();
    return w;
  }

  function drawKeycap(ctx, x, y, size, label, active, accentColor) {
    const fill = active ? (accentColor || COLOR.factionBlue) : COLOR.inkDark;
    const ink = COLOR.textOnDark;
    drawPlate(ctx, {
      x, y, w: size, h: size,
      cut: 5, mode: 'tr',
      fill,
      stroke: active ? COLOR.paperLight : COLOR.lineOnDark,
      lineWidth: 1.5,
    });
    drawText(ctx, label, x + size * 0.5, y + size * 0.5 + 0.5, size - 2, font(800, 12, 'mono'), ink, 'center', 'middle');
  }

  /**
   * Bold Geometric Flat Vector Icon Set (Constructivist Game Art style, zero emoji).
   */
  function drawIcon(ctx, id, cx, cy, size, color) {
    const r = size * 0.5;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';

    if (id === 'move') {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r * 0.38, 0); ctx.lineTo(r * 0.42, 0);
      ctx.moveTo(r * 0.08, -r * 0.34); ctx.lineTo(r * 0.44, 0); ctx.lineTo(r * 0.08, r * 0.34);
      ctx.stroke();
    } else if (id === 'prepare') {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.92); ctx.lineTo(r * 0.92, 0); ctx.lineTo(0, r * 0.92); ctx.lineTo(-r * 0.92, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.38); ctx.lineTo(r * 0.38, 0); ctx.lineTo(0, r * 0.38); ctx.lineTo(-r * 0.38, 0);
      ctx.closePath();
      ctx.fill();
    } else if (id === 'guard') {
      ctx.beginPath();
      ctx.moveTo(-r * 0.76, -r * 0.8);
      ctx.lineTo(r * 0.76, -r * 0.8);
      ctx.lineTo(r * 0.76, r * 0.14);
      ctx.lineTo(0, r * 0.92);
      ctx.lineTo(-r * 0.76, r * 0.14);
      ctx.closePath();
      ctx.stroke();
      ctx.fillRect(-r * 0.24, -r * 0.44, r * 0.48, r * 0.76);
    } else if (id === 'retreat') {
      ctx.beginPath();
      ctx.moveTo(r * 0.16, -r * 0.78); ctx.lineTo(r * 0.78, -r * 0.78); ctx.lineTo(r * 0.78, r * 0.78); ctx.lineTo(r * 0.16, r * 0.78);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(r * 0.34, 0); ctx.lineTo(-r * 0.76, 0);
      ctx.moveTo(-r * 0.32, -r * 0.4); ctx.lineTo(-r * 0.76, 0); ctx.lineTo(-r * 0.32, r * 0.4);
      ctx.stroke();
    } else if (id === 'blackmarket') {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.9); ctx.lineTo(r * 0.9, 0); ctx.lineTo(0, r * 0.9); ctx.lineTo(-r * 0.9, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = COLOR.inkDark;
      ctx.fillRect(-r * 0.42, -r * 0.16, r * 0.84, r * 0.32);
    } else if (id === 'workshop') {
      ctx.beginPath();
      ctx.moveTo(-r * 0.84, -r * 0.48); ctx.lineTo(r * 0.84, -r * 0.48); ctx.lineTo(r * 0.46, r * 0.08); ctx.lineTo(-r * 0.84, r * 0.08);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(-r * 0.42, r * 0.14, r * 0.84, r * 0.46);
      ctx.fillRect(-r * 0.78, r * 0.62, r * 1.56, r * 0.24);
    } else if (id === 'shop') {
      ctx.fillRect(-r * 0.74, -r * 0.22, r * 1.48, r * 1.04);
      ctx.beginPath();
      ctx.moveTo(-r * 0.42, -r * 0.22); ctx.lineTo(-r * 0.42, -r * 0.72); ctx.lineTo(r * 0.42, -r * 0.72); ctx.lineTo(r * 0.42, -r * 0.22);
      ctx.stroke();
    } else if (id === 'training') {
      ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r, 0); ctx.lineTo(-r * 0.38, 0);
      ctx.moveTo(r * 0.38, 0); ctx.lineTo(r, 0);
      ctx.moveTo(0, -r); ctx.lineTo(0, -r * 0.38);
      ctx.moveTo(0, r * 0.38); ctx.lineTo(0, r);
      ctx.stroke();
      ctx.fillRect(-2, -2, 4, 4);
    } else if (id === 'slash') {
      ctx.beginPath();
      ctx.moveTo(-r * 0.78, r * 0.78); ctx.lineTo(r * 0.78, -r * 0.78);
      ctx.moveTo(-r * 0.12, r * 0.78); ctx.lineTo(r * 0.78, -r * 0.12);
      ctx.stroke();
    } else if (id === 'pierce') {
      ctx.beginPath();
      ctx.moveTo(-r * 0.88, 0); ctx.lineTo(r * 0.18, -r * 0.48); ctx.lineTo(r * 0.88, 0); ctx.lineTo(r * 0.18, r * 0.48);
      ctx.closePath();
      ctx.fill();
    } else if (id === 'blunt') {
      ctx.fillRect(-r * 0.62, -r * 0.62, r * 1.24, r * 1.24);
    } else if (id === 'press') {
      ctx.beginPath();
      ctx.moveTo(-r * 0.56, -r * 0.56); ctx.lineTo(0, 0); ctx.lineTo(-r * 0.56, r * 0.56);
      ctx.moveTo(r * 0.12, -r * 0.56); ctx.lineTo(r * 0.68, 0); ctx.lineTo(r * 0.12, r * 0.56);
      ctx.stroke();
    } else if (id === 'hold') {
      ctx.fillRect(-r * 0.8, -r * 0.36, r * 1.6, r * 0.24);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.12); ctx.lineTo(r * 0.52, r * 0.66); ctx.lineTo(-r * 0.52, r * 0.66);
      ctx.closePath();
      ctx.fill();
    } else if (id === 'disengage') {
      ctx.beginPath();
      ctx.moveTo(r * 0.64, -r * 0.56); ctx.lineTo(r * 0.08, 0); ctx.lineTo(r * 0.64, r * 0.56);
      ctx.moveTo(-r * 0.08, -r * 0.56); ctx.lineTo(-r * 0.64, 0); ctx.lineTo(-r * 0.08, r * 0.56);
      ctx.stroke();
    } else if (id === 'code') {
      ctx.fillRect(-r * 0.86, -r * 0.72, r * 0.7, r * 0.56);
      ctx.strokeRect(r * 0.14, r * 0.14, r * 0.7, r * 0.56);
      ctx.beginPath();
      ctx.moveTo(-r * 0.16, -r * 0.44); ctx.lineTo(r * 0.49, -r * 0.44); ctx.lineTo(r * 0.49, r * 0.14);
      ctx.stroke();
    } else if (id === 'dice') {
      ctx.strokeRect(-r * 0.76, -r * 0.76, r * 1.52, r * 1.52);
      const p = r * 0.36;
      ctx.fillRect(-p - 1.4, -p - 1.4, 2.8, 2.8);
      ctx.fillRect(p - 1.4, -p - 1.4, 2.8, 2.8);
      ctx.fillRect(-1.4, -1.4, 2.8, 2.8);
      ctx.fillRect(-p - 1.4, p - 1.4, 2.8, 2.8);
      ctx.fillRect(p - 1.4, p - 1.4, 2.8, 2.8);
    } else if (id === 'medical') {
      const a = r * 0.82;
      const t = r * 0.28;
      ctx.fillRect(-t, -a, t * 2, a * 2);
      ctx.fillRect(-a, -t, a * 2, t * 2);
    } else if (id === 'warning') {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.86); ctx.lineTo(r * 0.9, r * 0.76); ctx.lineTo(-r * 0.9, r * 0.76);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = COLOR.inkDark;
      ctx.fillRect(-1.3, -r * 0.24, 2.6, r * 0.52);
      ctx.fillRect(-1.3, r * 0.42, 2.6, 2.4);
    } else if (id === 'energy') {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.9); ctx.lineTo(r * 0.58, 0); ctx.lineTo(0, r * 0.9); ctx.lineTo(-r * 0.58, 0);
      ctx.closePath();
      ctx.fill();
    } else if (id === 'ammo') {
      ctx.fillRect(-r * 0.56, -r * 0.44, r * 0.4, r * 1.2);
      ctx.fillRect(r * 0.16, -r * 0.44, r * 0.4, r * 1.2);
      ctx.fillRect(-r * 0.46, -r * 0.8, r * 0.2, r * 0.3);
      ctx.fillRect(r * 0.26, -r * 0.8, r * 0.2, r * 0.3);
    } else if (id === 'building') {
      ctx.fillRect(-r * 0.68, -r * 0.82, r * 1.36, r * 1.64);
      ctx.fillStyle = COLOR.paperLight;
      ctx.fillRect(-r * 0.4, -r * 0.5, r * 0.28, r * 0.28);
      ctx.fillRect(r * 0.12, -r * 0.5, r * 0.28, r * 0.28);
      ctx.fillRect(-r * 0.4, r * 0.02, r * 0.28, r * 0.28);
      ctx.fillRect(r * 0.12, r * 0.02, r * 0.28, r * 0.28);
    }
    ctx.restore();
  }

  /**
   * Bauhaus Flat Graphic Poster Emblem: Sphere-Head (round/dot eyes) + Cone-Body + Accessory/Hat.
   */
  function drawAgentAvatar(ctx, x, y, size, agent, isDimmed) {
    ctx.save();
    if (isDimmed) ctx.globalAlpha = 0.5;

    // Bold flat framed backdrop with diagonal graphic split
    drawPlate(ctx, {
      x, y, w: size, h: size,
      cut: 7, mode: 'tr',
      fill: COLOR.paperMid,
      stroke: COLOR.inkDark,
      lineWidth: 2,
    });

    traceCutRect(ctx, x + 1, y + 1, size - 2, size - 2, 6, 'tr');
    ctx.clip();

    // Diagonal geometric color wedge in background (poster art touch!)
    ctx.fillStyle = agent.trimColor;
    ctx.beginPath();
    ctx.moveTo(x, y + size * 0.66);
    ctx.lineTo(x + size, y + size * 0.36);
    ctx.lineTo(x + size, y + size);
    ctx.lineTo(x, y + size);
    ctx.closePath();
    ctx.globalAlpha = isDimmed ? 0.14 : 0.22;
    ctx.fill();
    ctx.globalAlpha = isDimmed ? 0.5 : 1;

    // Solid bottom accent stripe
    ctx.fillStyle = agent.trimColor;
    ctx.fillRect(x, y + size - 4, size, 4);

    const cx = x + size * 0.5;
    const coneTopY = y + size * 0.48;
    const coneBotY = y + size - 3;
    const coneHalf = size * 0.35;

    // Cone Body (pure crisp flat triangle)
    ctx.beginPath();
    ctx.moveTo(cx, coneTopY);
    ctx.lineTo(cx + coneHalf, coneBotY);
    ctx.lineTo(cx - coneHalf, coneBotY);
    ctx.closePath();
    ctx.fillStyle = agent.coneColor;
    ctx.fill();
    ctx.strokeStyle = COLOR.inkDark;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Trim collar graphic band
    const bandY = coneTopY + (coneBotY - coneTopY) * 0.34;
    ctx.beginPath();
    ctx.moveTo(cx - coneHalf * 0.34, bandY);
    ctx.lineTo(cx + coneHalf * 0.34, bandY);
    ctx.strokeStyle = agent.trimColor;
    ctx.lineWidth = 3;
    ctx.stroke();

    if (agent.accessory === 'scarf_katana') {
      ctx.fillStyle = agent.trimColor;
      ctx.fillRect(cx - size * 0.22, coneTopY, size * 0.44, 4);
      ctx.beginPath();
      ctx.moveTo(cx + size * 0.14, coneTopY + 2);
      ctx.lineTo(cx + size * 0.33, coneTopY + 12);
      ctx.lineTo(cx + size * 0.22, coneTopY + 14);
      ctx.lineTo(cx + size * 0.06, coneTopY + 4);
      ctx.closePath();
      ctx.fill();
    }

    // Sphere Head (pure flat chalk white disc + bold ink outline)
    const headR = size * 0.225;
    const headY = y + size * 0.36;
    ctx.beginPath();
    ctx.arc(cx, headY, headR, 0, Math.PI * 2);
    ctx.fillStyle = COLOR.paperLight;
    ctx.fill();
    ctx.strokeStyle = COLOR.inkDark;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Eyes (圆圆眼 vs 豆豆眼)
    const ex = headR * 0.38;
    const ey = headY + headR * 0.08;
    ctx.fillStyle = COLOR.inkDark;
    if (agent.eyeStyle === 'round') {
      const er = Math.max(2.0, headR * 0.25);
      ctx.beginPath();
      ctx.arc(cx - ex, ey, er, 0, Math.PI * 2);
      ctx.arc(cx + ex, ey, er, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COLOR.paperLight;
      ctx.fillRect(cx - ex - 0.7, ey - 1.3, 1.3, 1.3);
      ctx.fillRect(cx + ex - 0.7, ey - 1.3, 1.3, 1.3);
    } else {
      const dr = Math.max(1.5, headR * 0.15);
      ctx.beginPath();
      ctx.arc(cx - ex, ey, dr, 0, Math.PI * 2);
      ctx.arc(cx + ex, ey, dr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Geometric Hat / Headgear
    if (agent.hat === 'beret') {
      ctx.beginPath();
      ctx.ellipse(cx - 1.5, headY - headR * 0.84, headR * 1.12, headR * 0.38, -0.2, 0, Math.PI * 2);
      ctx.fillStyle = agent.trimColor;
      ctx.fill();
      ctx.strokeStyle = COLOR.inkDark;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    } else if (agent.hat === 'cap') {
      ctx.fillStyle = agent.trimColor;
      ctx.beginPath();
      ctx.arc(cx, headY - headR * 0.36, headR * 0.98, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COLOR.inkDark;
      ctx.fillRect(cx - headR * 0.18, headY - headR * 0.44, headR * 1.48, 3);
    } else if (agent.hat === 'goggles') {
      ctx.fillStyle = COLOR.inkDark;
      ctx.fillRect(cx - headR * 0.98, headY - headR * 0.64, headR * 1.96, 4.2);
      ctx.fillStyle = agent.trimColor;
      ctx.fillRect(cx - headR * 0.74, headY - headR * 0.76, headR * 0.58, 5.8);
      ctx.fillRect(cx + headR * 0.16, headY - headR * 0.76, headR * 0.58, 5.8);
    } else if (agent.hat === 'tophat') {
      ctx.fillStyle = COLOR.inkDark;
      ctx.fillRect(cx - headR * 1.14, headY - headR * 0.8, headR * 2.28, 3);
      ctx.fillRect(cx - headR * 0.68, headY - headR * 1.68, headR * 1.36, headR * 0.9);
      ctx.fillStyle = agent.trimColor;
      ctx.fillRect(cx - headR * 0.68, headY - headR * 1.04, headR * 1.36, 2.8);
    }

    ctx.restore();
  }

  ns.PRIM = {
    font,
    traceCutRect,
    drawPlate,
    drawSlantRect,
    drawStripeBand,
    drawTacticalBar,
    drawLine,
    drawText,
    drawBadge,
    drawKeycap,
    drawIcon,
    drawAgentAvatar,
  };
})(window);

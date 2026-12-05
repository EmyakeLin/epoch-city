/**
 * Epoch City — Flat Graphic Design Art Game GUI Tokens.
 * Visual Direction: Constructivist / Swiss Graphic Poster × Modern Tactical Game HUD.
 * Pure flat color blocks, sharp angled cuts, stark ink-and-chalk contrast, vivid pigments.
 * Zero 3D chrome, zero drop shadows, zero blur, zero fake scene.
 */
(function initTokens(globalScope) {
  'use strict';

  const ns = (globalScope.EpochGUI = globalScope.EpochGUI || {});

  const COLOR = {
    // Silent neutral matte studio ground (NO game scene — pure backdrop so GUI pops like art prints)
    backdropDay: '#DDD9CE',
    backdropDusk: '#CFC3B4',
    backdropNight: '#1B1E26',
    backdropDawn: '#D4DBE0',

    // High-contrast graphic print surfaces (alternating Obsidian Ink & Chalk Paper blocks)
    inkDark: '#12151B',        // Deep matte obsidian card / header plate
    inkCharcoal: '#1F242E',    // Elevated dark flat block
    inkSlate: '#2C3340',       // Dark muted track / divider
    paperLight: '#F5F2EB',     // Stark warm chalk card surface
    paperMid: '#EAE5DA',       // Recessed paper surface
    paperTrack: '#D8D3C6',     // Empty gauge track on light surface
    paperHover: '#FFFFFF',

    // Typography inks
    textOnLight: '#12151B',
    textSubOnLight: '#4F5763',
    textMutedOnLight: '#858D99',
    textOnDark: '#F5F2EB',
    textSubOnDark: '#A6AFBD',
    textMutedOnDark: '#697282',

    // Structural lines
    lineDark: '#12151B',
    lineMid: '#B8B2A5',
    lineOnDark: '#353D4D',

    // Vivid Bauhaus / Game Faction Pigments (flat solid fills)
    factionBlue: '#1463F3',
    factionBlueTint: '#DCE8FF',
    factionRed: '#E63229',
    factionRedTint: '#FADADA',
    factionAmber: '#F0A202',
    factionAmberTint: '#FCEBC4',
    factionJade: '#00A372',
    factionJadeTint: '#D2F2E6',

    // Combat & Resource Pigments
    hpFill: '#E63229',
    hpTrack: '#3A2326',
    hpTrackLight: '#F3D7D6',
    balanceFill: '#F0A202',
    balanceTrack: '#3A311F',
    balanceTrackLight: '#F4E6C5',
    pureEnergyFill: '#1877FF',
    pureEnergyTrack: '#1E2F4D',
    pureEnergyTrackLight: '#D5E5FF',
    ammoFill: '#F5F2EB',
    ammoFillLight: '#12151B',
    ammoEmptyDark: '#3A4252',
    ammoEmptyLight: '#CFCAC0',

    // Skill Tiers (bold graphic bands)
    tierBasic: '#6D7787',
    tierSpecial: '#1463F3',
    tierTactical: '#F0A202',
    tierFinisher: '#E63229',

    // Damage Types
    dmgSlash: '#E63229',
    dmgPierce: '#1463F3',
    dmgBlunt: '#F0A202',

    // Tactic Modes
    tacticPress: '#E63229',
    tacticHold: '#1463F3',
    tacticDisengage: '#00A372',

    // Hazard / Alert
    dangerBg: '#E63229',
    dangerSoft: '#FCE2E1',
    warnBg: '#F0A202',
    warnSoft: '#FDF0CF',
    safeBg: '#00A372',
    safeSoft: '#D5F3E8',
    scrim: 'rgba(18, 21, 27, 0.36)',
  };

  const FONT = {
    sans: '"HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", sans-serif',
    display: '"DIN Condensed", "Arial Narrow", "Bahnschrift", "HarmonyOS Sans SC", sans-serif',
    mono: '"JetBrains Mono", "Bahnschrift", "Consolas", monospace',
  };

  const GEOM = {
    cutLg: 14,
    cutMd: 9,
    cutSm: 6,
    skewX: 8,
    border: 2,
    borderThin: 1,
    outerMargin: 14,
    gap: 10,
  };

  const MOTION = {
    snap: 18,
    smooth: 12,
    bar: 10,
    toastSec: 3.0,
  };

  ns.TOKENS = {
    COLOR,
    FONT,
    GEOM,
    MOTION,
  };
})(window);

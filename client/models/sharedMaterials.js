/**
 * Epoch City — Shared Procedural Textures & Material Palette (`client/models/sharedMaterials.js`).
 * Pure ES Module, zero HTML dependencies, 100% safe in both WebGL browsers and headless Node.js.
 */

import * as THREE from 'three';
import { DISTRICT_ZONES, FACTION_PRESETS } from '../../shared/spec.js';

export const NEUTRAL_FACTION_COLOR = 0x94a3b8;

/**
 * Resolve faction ID to hex color using `FACTION_PRESETS` from `shared/spec.js`.
 */
export function getFactionColorHex(factionId) {
  if (!factionId) return NEUTRAL_FACTION_COLOR;
  const preset = FACTION_PRESETS.find((f) => f.id === factionId);
  return preset ? preset.colorHex : NEUTRAL_FACTION_COLOR;
}

/**
 * Deterministic 2D hash for crisp procedural DataTextures without external image files.
 */
function hash2D(x, y, seed = 1337) {
  let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

/**
 * Create a seamless procedural RGBA DataTexture usable in both WebGL and Node.js.
 */
function buildDataTexture(size, painter, repeatX = 1, repeatY = 1) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const [r, g, b, a] = painter(x, y, size);
      data[idx] = Math.max(0, Math.min(255, r | 0));
      data[idx + 1] = Math.max(0, Math.min(255, g | 0));
      data[idx + 2] = Math.max(0, Math.min(255, b | 0));
      data[idx + 3] = Math.max(0, Math.min(255, a | 0));
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create a procedural signage texture. Uses Canvas2D when in a browser for legible typography,
 * and falls back cleanly to a high-contrast geometric stripe DataTexture in headless Node.js.
 */
export function createSignTexture(label, bgCss = '#111827', fgCss = '#f8fafc', accentCss = '#38bdf8') {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = bgCss;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = accentCss;
      ctx.lineWidth = 6;
      ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

      ctx.fillStyle = accentCss;
      ctx.fillRect(16, 16, 14, canvas.height - 32);
      ctx.fillRect(canvas.width - 30, 16, 14, canvas.height - 32);

      ctx.fillStyle = fgCss;
      ctx.font = 'bold 44px "Noto Sans SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(label || ''), canvas.width / 2, canvas.height / 2 + 2);

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    }
  }

  // Headless Node fallback: crisp DataTexture encoding bg + accent border + label hash glyph bars
  const bg = new THREE.Color(bgCss);
  const fg = new THREE.Color(fgCss);
  const ac = new THREE.Color(accentCss);
  const seed = [...String(label || 'SIGN')].reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7);
  return buildDataTexture(32, (x, y, s) => {
    const border = x < 2 || x >= s - 2 || y < 3 || y >= s - 3;
    if (border) return [ac.r * 255, ac.g * 255, ac.b * 255, 255];
    const glyphRow = y >= 11 && y <= 20 && x >= 5 && x <= 26;
    if (glyphRow && hash2D(x >> 1, y >> 1, seed) > 0.45) {
      return [fg.r * 255, fg.g * 255, fg.b * 255, 255];
    }
    return [bg.r * 255, bg.g * 255, bg.b * 255, 255];
  });
}

/**
 * Create reusable procedural architectural texture set.
 * High-luminance neutral grey/white base albedo so PBR multiplication (`albedo = color * map`)
 * preserves crisp tactile grain, expansion joints, tile lines, and corrugated ribs without darkening!
 */
export function createProceduralTextureSet() {
  const asphalt = buildDataTexture(
    64,
    (x, y) => {
      const n = hash2D(x, y, 101);
      const fine = hash2D(x * 3 + 7, y * 3 + 11, 109);
      const fleck = fine > 0.9 ? 14 : 0;
      const v = Math.min(192, 152 + n * 32 + fleck);
      return [v - 2, v, v + 4, 255];
    },
    6,
    6,
  );

  const concrete = buildDataTexture(
    64,
    (x, y, s) => {
      const seam = x === 0 || y === 0 || y === s / 2;
      const n = hash2D(x, y, 202);
      const base = seam ? 186 : 216 + n * 24;
      return [base + 2, base + 1, base - 2, 255];
    },
    2,
    2,
  );

  const interiorFloor = buildDataTexture(
    64,
    (x, y) => {
      const tile = x % 16 === 0 || y % 16 === 0;
      const n = hash2D(x, y, 303);
      const base = tile ? 188 : 214 + n * 20;
      return [base, base + 2, base + 5, 255];
    },
    3,
    3,
  );

  const sidewalk = buildDataTexture(
    64,
    (x, y) => {
      const seam = x % 32 === 0 || y % 32 === 0;
      const n = hash2D(x, y, 404);
      const v = seam ? 190 : 222 + n * 20;
      return [v + 3, v + 1, v - 4, 255];
    },
    4,
    4,
  );

  const industrialMetal = buildDataTexture(
    64,
    (x, y) => {
      const rib = x % 8 < 2 ? -18 : 12;
      const n = hash2D(x, y, 505);
      const v = Math.max(185, Math.min(235, 204 + rib + n * 16));
      return [v + 3, v + 1, v - 1, 255];
    },
    2,
    2,
  );

  return {
    asphalt,
    concrete,
    interiorFloor,
    sidewalk,
    industrialMetal,
  };
}

/**
 * Architectural zone style descriptors so each district has a distinct, bright modern-urban
 * identity harmonizing with the warm-paper / obsidian-ink Constructivist HUD.
 */
export function getZoneArchitecturalStyle(zoneType) {
  switch (zoneType) {
    case DISTRICT_ZONES.WORKSHOP_STREET:
      return {
        zone: zoneType,
        wallColor: 0xcabfb0,
        trimColor: 0xd97706,
        frameColor: 0x57534e,
        glassColor: 0xb3cce0,
        windowGlowColor: 0xffbc58,
        slabColor: 0xd4cabd,
        accentNeon: 0xf59e0b,
        facadeStyle: 'industrial',
      };
    case DISTRICT_ZONES.BLACK_MARKET:
      return {
        zone: zoneType,
        wallColor: 0x7e7898,
        trimColor: 0xd946ef,
        frameColor: 0x453e5e,
        glassColor: 0xa98ef5,
        windowGlowColor: 0xf0abfc,
        slabColor: 0x928cad,
        accentNeon: 0xe879f9,
        facadeStyle: 'clandestine',
      };
    case DISTRICT_ZONES.SUBURB:
      return {
        zone: zoneType,
        wallColor: 0xddd7cb,
        trimColor: 0x0ea5e9,
        frameColor: 0x536273,
        glassColor: 0xc2e9fd,
        windowGlowColor: 0xfff3c4,
        slabColor: 0xe4dfd4,
        accentNeon: 0x10b981,
        facadeStyle: 'suburban',
      };
    case DISTRICT_ZONES.DOWNTOWN:
    default:
      return {
        zone: DISTRICT_ZONES.DOWNTOWN,
        wallColor: 0xd0d9e3,
        trimColor: 0x1463f3,
        frameColor: 0x4a5a6e,
        glassColor: 0x9bd0fc,
        windowGlowColor: 0xffe8a3,
        slabColor: 0xdad7cf,
        accentNeon: 0x38bdf8,
        facadeStyle: 'modern',
      };
  }
}

/**
 * Shared PBR material library reused across modular rooms, stairs, elevators, and props.
 * Balanced architectural metalness (0.28..0.58) so steel & brass gleam crisply under IBL without darkening.
 */
export function createSharedBuildingMaterials(textures = createProceduralTextureSet()) {
  return {
    textures,
    concrete: new THREE.MeshStandardMaterial({
      color: 0xe2ddd4,
      map: textures.concrete,
      roughness: 0.82,
      metalness: 0.05,
    }),
    floorTile: new THREE.MeshStandardMaterial({
      color: 0xdbe2ea,
      map: textures.interiorFloor,
      roughness: 0.68,
      metalness: 0.08,
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      color: 0x526072,
      roughness: 0.42,
      metalness: 0.46,
    }),
    brushedMetal: new THREE.MeshStandardMaterial({
      color: 0xb8c4d4,
      roughness: 0.34,
      metalness: 0.54,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xe2b75c,
      roughness: 0.34,
      metalness: 0.56,
    }),
    industrialSteel: new THREE.MeshStandardMaterial({
      color: 0xa8a196,
      map: textures.industrialMetal,
      roughness: 0.50,
      metalness: 0.38,
    }),
    wood: new THREE.MeshStandardMaterial({
      color: 0xa47451,
      roughness: 0.74,
      metalness: 0.04,
    }),
    darkWood: new THREE.MeshStandardMaterial({
      color: 0x73503a,
      roughness: 0.70,
      metalness: 0.05,
    }),
    whiteEnamel: new THREE.MeshStandardMaterial({
      color: 0xf4f2ec,
      roughness: 0.34,
      metalness: 0.12,
    }),
    oliveCrate: new THREE.MeshStandardMaterial({
      color: 0x6f8558,
      roughness: 0.70,
      metalness: 0.16,
    }),
    sandbag: new THREE.MeshStandardMaterial({
      color: 0xc2b293,
      roughness: 0.90,
      metalness: 0.02,
    }),
    foliage: new THREE.MeshStandardMaterial({
      color: 0x3fa36d,
      roughness: 0.78,
      metalness: 0.03,
    }),
    curtainDark: new THREE.MeshStandardMaterial({
      color: 0x7a347e,
      roughness: 0.84,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
    matCanvas: new THREE.MeshStandardMaterial({
      color: 0x355f91,
      roughness: 0.82,
      metalness: 0.04,
    }),
    glassClear: new THREE.MeshStandardMaterial({
      color: 0xbce3fa,
      roughness: 0.14,
      metalness: 0.18,
      transparent: true,
      opacity: 0.40,
    }),
    glassTinted: new THREE.MeshStandardMaterial({
      color: 0x6890b8,
      roughness: 0.18,
      metalness: 0.24,
      transparent: true,
      opacity: 0.46,
    }),
    glowCyan: new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.85,
      roughness: 0.25,
      metalness: 0.1,
    }),
    glowTeal: new THREE.MeshStandardMaterial({
      color: 0x5eead4,
      emissive: 0x14b8a6,
      emissiveIntensity: 0.8,
      roughness: 0.25,
      metalness: 0.1,
    }),
    glowAmber: new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xd97706,
      emissiveIntensity: 0.9,
      roughness: 0.28,
      metalness: 0.15,
    }),
    glowMagenta: new THREE.MeshStandardMaterial({
      color: 0xe879f9,
      emissive: 0xc026d3,
      emissiveIntensity: 0.95,
      roughness: 0.25,
      metalness: 0.12,
    }),
    glowRed: new THREE.MeshStandardMaterial({
      color: 0xfb7185,
      emissive: 0xe11d48,
      emissiveIntensity: 0.9,
      roughness: 0.25,
      metalness: 0.1,
    }),
    glowGreen: new THREE.MeshStandardMaterial({
      color: 0x4ade80,
      emissive: 0x16a34a,
      emissiveIntensity: 0.8,
      roughness: 0.25,
      metalness: 0.1,
    }),
  };
}

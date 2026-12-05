/**
 * Epoch City Prototype A — Limbus-Style Clash Floating HUD, 3D-to-2D Polyhedral Dice & 3D Ground Rings (`client/proto-a/clashOverlay.js`).
 *
 * Pure ES Module (zero external CDN URLs, zero DOM coupling outside the supplied 2D canvas & offscreen WebGL1 dice canvas).
 * Preserves 100% of the approved visual specification:
 *   1. Strict 1:1 world-projected scale lock via `computeWorldPixelsPerMeter` (0.000px drift on aspect/width resize)
 *   2. Limbus-style character-bound floating modules (active engagements only, auto-mirrored by projected screen X):
 *        - Skewed metallic skill bar containing ONLY the pure skill name (no slash/pierce/blunt text tags)
 *        - Character name directly below the bar
 *        - Large hollow ring on the inner (opponent-facing) end with dual luminous flowing arcs
 *        - True 3D-rendered polyhedral dice (`d4/d6/d8/d10/d12/d16/d20` via offscreen WebGL1 `PolyDiceRenderer`)
 *          arranged inner-to-outer above the bar, labeled `min~max` (tilde `~`, zero `-25%` badges, zero idle face numbers)
 *        - Clash choreography: sequential 3D roll -> max die hologram projection into ring -> loser index-0 3D shatter (`uExplode`)
 *        - Attack choreography: surviving dice physically leave slot -> enter ring & reroll -> crimson pure-vector
 *          `slash`/`pierce`/`blunt` icon below ring + concise effect banner below module -> consumed from ring
 *   3. True 3D ground-projected 3-layer concentric foot rings for ALL active on-field agents (zero `ctx.ellipse`):
 *        - 360° Faction tactical halo (`0.64m` > `0.465m` cone base) + 4 orbital ticks
 *        - 180° Balance inner arc (`0.715~0.795m`, left 0% -> right 100%) with lag trail; switches to 6 cold-gray jagged
 *          shattered shards when staggered (zero "失衡 2.0×" text)
 *        - 180° HP outer arc (`0.835~0.935m`, left 0% -> right 100%) with lag trail
 *        - Tangent-anchored HP (left) & Balance (right) values strictly within `[-R_hpOuter, +R_hpOuter]`
 *        - All 8 status archetypes (`burn/bleed/wound/tremor/poise/charge/hope/despair`) equalized with pure-vector icons + integer stacks
 *   4. Clean dynamic ballistic clash counter VFX (pure numeral, zero "合", zero smoke/clouds) + crisp impact flare/rays/cuts
 *   5. 100% equal parity across all simultaneous multi-pair clashes (no focus dimming/hiding)
 */

import { AGENT_ARCHETYPES, CITY_MAP_BLUEPRINT, FACTION_PRESETS, SIM_CONFIG, getFloorY } from '../../shared/spec.js';

export const DICE_TIERS = [4, 6, 8, 10, 12, 16, 20];
export const STATUS_ARCHETYPES = ['burn', 'bleed', 'wound', 'tremor', 'poise', 'charge', 'hope', 'despair'];
export const REF_PPM = 110.0;
export const OUTDOOR_AGENT_GROUND_Y = 0.278;
export const INDOOR_FLOOR_SURFACE_OFFSET = 0.06;

export const FOOT_WORLD_RADII = {
  coneBase: 0.465,
  faction: 0.64,
  factionInner: 0.59,
  factionTicks: 0.678,
  balInner: 0.715,
  balOuter: 0.795,
  balCenter: 0.755,
  hpInner: 0.835,
  hpOuter: 0.935,
  hpCenter: 0.885,
  labelRadius: 0.88,
  labelAnglePastEnd: 0.56,
  floorY: 0.016,
};

const HUD_BASE = {
  barW: 162,
  barH: 27,
  ringR: 25,
  ringOverlap: 6,
  diceSize: 30,
  diceGap: 7,
  diceYOffset: -30,
  nameYOffset: 24,
  effectYOffset: 44,
  padX: 6,
  padY: 5,
};

const AFFINITY_STYLES = {
  slash:  { primary: '#d93b3b', bright: '#ff7a5c', glow: 'rgba(255, 86, 60, 0.72)',  dark: '#260f12' },
  pierce: { primary: '#5a68e8', bright: '#8ec5ff', glow: 'rgba(104, 152, 255, 0.72)', dark: '#121629' },
  blunt:  { primary: '#d89228', bright: '#ffd26b', glow: 'rgba(248, 186, 68, 0.75)', dark: '#261b0c' },
  wound:  { primary: '#22a88c', bright: '#66f5d2', glow: 'rgba(64, 224, 184, 0.72)', dark: '#0d221f' },
  envy:   { primary: '#9942d8', bright: '#d992ff', glow: 'rgba(182, 102, 255, 0.72)', dark: '#1e1029' },
};

const DAMAGE_ICON_RED_PALETTE = {
  casingOuter: '#200408',
  casingBgTop: '#520a13',
  casingBgBot: '#1a0307',
  rimMain:     '#e5242c',
  rimBright:   '#ff685c',
  bodyDark:    '#8c101a',
  bodyMain:    '#dd1e28',
  bodyBright:  '#ff4b42',
  edgeGlow:    '#ff9688',
  specular:    '#ffece8',
};

const TEAM_FACTION_MAP = { A: 'f1', B: 'f2', C: 'f3', D: 'f4' };

const ARCHETYPE_BASE_EMBLEM = {
  katana_duelist: 1,
  sniper_owl: 2,
  halberd_bastion: 3,
  carbine_raider: 4,
  twinblade_phantom: 5,
};

const FACTION_TAG_COLORS = {
  f1: { main: '#1463F3', light: '#60A5FA', dark: '#0B234A', name: '苍蓝同盟' },
  f2: { main: '#E63229', light: '#FB7185', dark: '#4A0F12', name: '绯红议会' },
  f3: { main: '#F0A202', light: '#FCD34D', dark: '#4A3106', name: '琥珀财团' },
  f4: { main: '#00A372', light: '#34D399', dark: '#083D2D', name: '翠影结社' },
};

const FACILITY_TAG_LABELS = {
  blackmarket: '黑市',
  workshop: '工坊',
  shop: '商店',
  training: '训练',
  clinic: '医疗',
};

function computeDeterministicEmblems(agentList) {
  const emblemById = new Map();
  const squadIdxById = new Map();
  const byFaction = new Map();
  for (const a of agentList) {
    if (!a || a.id == null) continue;
    const fid = a.factionId || TEAM_FACTION_MAP[a.team] || a.team || 'f1';
    if (!byFaction.has(fid)) byFaction.set(fid, []);
    byFaction.get(fid).push(a);
  }
  for (const list of byFaction.values()) {
    const used = new Set();
    let nextExtra = 6;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      squadIdxById.set(a.id, i + 1);
      const preferred = ARCHETYPE_BASE_EMBLEM[a.archetypeId] || 1;
      if (!used.has(preferred)) {
        used.add(preferred);
        emblemById.set(a.id, preferred);
      } else {
        while (used.has(nextExtra) && nextExtra <= 20) nextExtra += 1;
        const assigned = nextExtra <= 20 ? nextExtra : ((i % 20) + 1);
        used.add(assigned);
        emblemById.set(a.id, assigned);
        nextExtra += 1;
      }
    }
  }
  return { emblemById, squadIdxById };
}

// =========================================================================
// 1. PURE 3D MATH & WORLD PROJECTION LOCK HELPERS
// =========================================================================
const V3 = {
  sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; },
  add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; },
  scale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; },
  dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; },
  cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  },
  norm(a) {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
};

const M4 = {
  identity() {
    const m = new Float32Array(16);
    m[0] = m[5] = m[10] = m[15] = 1;
    return m;
  },
  multiply(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  },
  perspective(fovYRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovYRad * 0.5);
    const nf = 1 / (near - far);
    const out = new Float32Array(16);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) * nf;
    out[11] = -1;
    out[14] = (2 * far * near) * nf;
    return out;
  },
  lookAt(eye, target, up) {
    const z = V3.norm(V3.sub(eye, target));
    const x = V3.norm(V3.cross(up, z));
    const y = V3.cross(z, x);
    const out = new Float32Array(16);
    out[0] = x[0]; out[1] = y[0]; out[2] = z[0]; out[3] = 0;
    out[4] = x[1]; out[5] = y[1]; out[6] = z[1]; out[7] = 0;
    out[8] = x[2]; out[9] = y[2]; out[10] = z[2]; out[11] = 0;
    out[12] = -V3.dot(x, eye);
    out[13] = -V3.dot(y, eye);
    out[14] = -V3.dot(z, eye);
    out[15] = 1;
    return out;
  },
  scale(x, y, z) {
    const m = M4.identity();
    m[0] = x; m[5] = y; m[10] = z;
    return m;
  },
  rotX(a) {
    const m = M4.identity();
    const c = Math.cos(a), s = Math.sin(a);
    m[5] = c; m[6] = s; m[9] = -s; m[10] = c;
    return m;
  },
  rotY(a) {
    const m = M4.identity();
    const c = Math.cos(a), s = Math.sin(a);
    m[0] = c; m[2] = -s; m[8] = s; m[10] = c;
    return m;
  },
  rotZ(a) {
    const m = M4.identity();
    const c = Math.cos(a), s = Math.sin(a);
    m[0] = c; m[1] = s; m[4] = -s; m[5] = c;
    return m;
  },
};

export function projectWorldPoint(pos, vp, viewMatrix, width, height) {
  const x = pos[0], y = pos[1], z = pos[2];
  const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
  const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
  const cz = vp[2] * x + vp[6] * y + vp[10] * z + vp[14];
  const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
  const vz = -(viewMatrix[2] * x + viewMatrix[6] * y + viewMatrix[10] * z + viewMatrix[14]);
  const invW = cw > 0.0001 ? 1 / cw : 1;
  const ndcX = cx * invW;
  const ndcY = cy * invW;
  return {
    sx: (ndcX * 0.5 + 0.5) * width,
    sy: (0.5 - ndcY * 0.5) * height,
    ndcZ: cz * invW,
    viewDepth: Math.max(0.5, vz),
    visible: cw > 0.05,
  };
}

export function computeWorldPixelsPerMeter(worldPos, vp, viewMatrix, width, height) {
  const camUp = [viewMatrix[1], viewMatrix[5], viewMatrix[9]];
  const p0 = projectWorldPoint(worldPos, vp, viewMatrix, width, height);
  const p1 = projectWorldPoint(
    [worldPos[0] + camUp[0], worldPos[1] + camUp[1], worldPos[2] + camUp[2]],
    vp,
    viewMatrix,
    width,
    height,
  );
  return Math.hypot(p1.sx - p0.sx, p1.sy - p0.sy);
}

function computeCharacterBoundScale(worldPos, vp, viewMatrix, width, height) {
  const ppm = computeWorldPixelsPerMeter(worldPos, vp, viewMatrix, width, height);
  return ppm / REF_PPM;
}

function computeGroundBasis(viewMatrix) {
  let rx = viewMatrix[0], rz = viewMatrix[8];
  const rLen = Math.hypot(rx, rz) || 1;
  rx /= rLen; rz /= rLen;
  let tx = viewMatrix[2], tz = viewMatrix[10];
  const tLen = Math.hypot(tx, tz) || 1;
  tx /= tLen; tz /= tLen;
  return { rightXZ: [rx, 0, rz], towardXZ: [tx, 0, tz] };
}

function sampleGroundPoint3D(centerPos, basis, radius, theta) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const baseY = Number.isFinite(centerPos[1]) ? centerPos[1] : 0;
  return [
    centerPos[0] + basis.rightXZ[0] * (radius * c) + basis.towardXZ[0] * (radius * s),
    baseY + FOOT_WORLD_RADII.floorY,
    centerPos[2] + basis.rightXZ[2] * (radius * c) + basis.towardXZ[2] * (radius * s),
  ];
}

function projectGroundArcPoints(centerPos, basis, radius, startTheta, endTheta, segments, vp, viewMatrix, width, height) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const th = startTheta + (endTheta - startTheta) * u;
    pts.push(projectWorldPoint(sampleGroundPoint3D(centerPos, basis, radius, th), vp, viewMatrix, width, height));
  }
  return pts;
}

function computeProjectedFootMetrics(charPos, vp, viewMatrix, width, height) {
  const basis = computeGroundBasis(viewMatrix);
  const leftCone = projectWorldPoint(sampleGroundPoint3D(charPos, basis, FOOT_WORLD_RADII.coneBase, Math.PI), vp, viewMatrix, width, height);
  const rightCone = projectWorldPoint(sampleGroundPoint3D(charPos, basis, FOOT_WORLD_RADII.coneBase, 0), vp, viewMatrix, width, height);

  const leftFac = projectWorldPoint(sampleGroundPoint3D(charPos, basis, FOOT_WORLD_RADII.faction, Math.PI), vp, viewMatrix, width, height);
  const rightFac = projectWorldPoint(sampleGroundPoint3D(charPos, basis, FOOT_WORLD_RADII.faction, 0), vp, viewMatrix, width, height);

  const leftLbl = projectWorldPoint(
    sampleGroundPoint3D(charPos, basis, FOOT_WORLD_RADII.labelRadius, Math.PI + FOOT_WORLD_RADII.labelAnglePastEnd),
    vp, viewMatrix, width, height,
  );
  const rightLbl = projectWorldPoint(
    sampleGroundPoint3D(charPos, basis, FOOT_WORLD_RADII.labelRadius, -FOOT_WORLD_RADII.labelAnglePastEnd),
    vp, viewMatrix, width, height,
  );
  const statusAnchor = projectWorldPoint(
    sampleGroundPoint3D(charPos, basis, FOOT_WORLD_RADII.hpOuter + 0.12, Math.PI * 0.5),
    vp, viewMatrix, width, height,
  );

  return {
    basis,
    conePxRx: Math.hypot(rightCone.sx - leftCone.sx, rightCone.sy - leftCone.sy) * 0.5,
    factionPxRx: Math.hypot(rightFac.sx - leftFac.sx, rightFac.sy - leftFac.sy) * 0.5,
    leftLbl,
    rightLbl,
    statusAnchor,
  };
}

// =========================================================================
// 2. TRUE 3D POLYHEDRA & OFFSCREEN WEBGL1 DICE RENDERER
// =========================================================================
function buildPolygonMesh(polygons) {
  const positions = [];
  const normals = [];
  const centers = [];
  const edgeDists = [];

  for (let p = 0; p < polygons.length; p++) {
    const verts = polygons[p];
    const n = verts.length;
    const cx = verts.reduce((s, v) => s + v[0], 0) / n;
    const cy = verts.reduce((s, v) => s + v[1], 0) / n;
    const cz = verts.reduce((s, v) => s + v[2], 0) / n;
    const center = [cx, cy, cz];

    const e1 = V3.sub(verts[1], verts[0]);
    const e2 = V3.sub(verts[2], verts[0]);
    let normal = V3.norm(V3.cross(e1, e2));
    let ordered = verts;
    if (V3.dot(normal, center) < 0) {
      normal = V3.scale(normal, -1);
      ordered = verts.slice().reverse();
    }

    if (n === 3) {
      const bCoords = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      for (let k = 0; k < 3; k++) {
        positions.push(ordered[k][0], ordered[k][1], ordered[k][2]);
        normals.push(normal[0], normal[1], normal[2]);
        centers.push(center[0], center[1], center[2]);
        edgeDists.push(bCoords[k][0], bCoords[k][1], bCoords[k][2]);
      }
    } else {
      for (let k = 0; k < n; k++) {
        const a = ordered[k];
        const b = ordered[(k + 1) % n];
        const tri = [center, a, b];
        const ed = [[1, 1, 1], [1, 1, 0], [1, 1, 0]];
        for (let j = 0; j < 3; j++) {
          positions.push(tri[j][0], tri[j][1], tri[j][2]);
          normals.push(normal[0], normal[1], normal[2]);
          centers.push(center[0], center[1], center[2]);
          edgeDists.push(ed[j][0], ed[j][1], ed[j][2]);
        }
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    centers: new Float32Array(centers),
    edgeDists: new Float32Array(edgeDists),
    vertexCount: positions.length / 3,
  };
}

function createPolyhedronData(sides) {
  if (sides === 4) {
    const s = 1 / Math.sqrt(3);
    const v = [[s, s, s], [s, -s, -s], [-s, s, -s], [-s, -s, s]];
    return buildPolygonMesh([
      [v[0], v[1], v[2]],
      [v[0], v[3], v[1]],
      [v[0], v[2], v[3]],
      [v[1], v[3], v[2]],
    ]);
  }
  if (sides === 6) {
    const r = 0.72;
    return buildPolygonMesh([
      [[-r, -r, r], [r, -r, r], [r, r, r], [-r, r, r]],
      [[r, -r, -r], [-r, -r, -r], [-r, r, -r], [r, r, -r]],
      [[-r, r, r], [r, r, r], [r, r, -r], [-r, r, -r]],
      [[-r, -r, -r], [r, -r, -r], [r, -r, r], [-r, -r, r]],
      [[r, -r, r], [r, -r, -r], [r, r, -r], [r, r, r]],
      [[-r, -r, -r], [-r, -r, r], [-r, r, r], [-r, r, -r]],
    ]);
  }
  if (sides === 8) {
    const v = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    return buildPolygonMesh([
      [v[2], v[4], v[0]], [v[2], v[0], v[5]], [v[2], v[5], v[1]], [v[2], v[1], v[4]],
      [v[3], v[0], v[4]], [v[3], v[5], v[0]], [v[3], v[1], v[5]], [v[3], v[4], v[1]],
    ]);
  }
  if (sides === 10 || sides === 16) {
    const n = sides / 2;
    const top = [0, 1.0, 0];
    const bot = [0, -1.0, 0];
    const h = sides === 10 ? 0.115 : 0.085;
    const rad = 0.94;
    const upRing = [];
    const loRing = [];
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 0.5) / n) * Math.PI * 2;
      upRing.push([Math.cos(a0) * rad, h, Math.sin(a0) * rad]);
      loRing.push([Math.cos(a1) * rad, -h, Math.sin(a1) * rad]);
    }
    const polys = [];
    for (let i = 0; i < n; i++) {
      const ni = (i + 1) % n;
      polys.push([top, upRing[ni], loRing[i], upRing[i]]);
      polys.push([bot, loRing[i], upRing[ni], loRing[ni]]);
    }
    return buildPolygonMesh(polys);
  }

  const phi = (1 + Math.sqrt(5)) / 2;
  const rawIco = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ].map(V3.norm);
  const icoFaces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  if (sides === 20) {
    return buildPolygonMesh(icoFaces.map((f) => [rawIco[f[0]], rawIco[f[1]], rawIco[f[2]]]));
  }

  const faceCentroids = icoFaces.map((f) =>
    V3.norm(V3.add(V3.add(rawIco[f[0]], rawIco[f[1]]), rawIco[f[2]])),
  );
  const dodecaPolys = [];
  for (let vi = 0; vi < rawIco.length; vi++) {
    const axis = rawIco[vi];
    const adj = [];
    for (let fi = 0; fi < icoFaces.length; fi++) {
      if (icoFaces[fi].indexOf(vi) >= 0) adj.push(faceCentroids[fi]);
    }
    const ref = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = V3.norm(V3.cross(ref, axis));
    const w = V3.cross(axis, u);
    adj.sort((a, b) => Math.atan2(V3.dot(a, w), V3.dot(a, u)) - Math.atan2(V3.dot(b, w), V3.dot(b, u)));
    dodecaPolys.push(adj);
  }
  return buildPolygonMesh(dodecaPolys);
}

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error('PolyDiceRenderer shader error: ' + gl.getShaderInfoLog(sh));
  }
  return sh;
}

function linkProgram(gl, vsSrc, fsSrc) {
  const p = gl.createProgram();
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('PolyDiceRenderer program link error: ' + gl.getProgramInfoLog(p));
  }
  return p;
}

export class PolyDiceRenderer {
  constructor() {
    this.tileSize = 96;
    this.gridCols = 10;
    this.gridRows = 10;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.tileSize * this.gridCols;
    this.canvas.height = this.tileSize * this.gridRows;
    const gl = this.canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    this.gl = gl;
    if (!gl) return;

    const vs = `
      precision mediump float;
      attribute vec3 aPos;
      attribute vec3 aNormal;
      attribute vec3 aCenter;
      attribute vec3 aEdge;
      uniform mat4 uMVP;
      uniform mat4 uModel;
      uniform float uExplode;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec3 vEdge;
      void main() {
        vec3 p = aPos;
        vec3 n = aNormal;
        if (uExplode > 0.001) {
          vec3 local = aPos - aCenter;
          float ang = uExplode * 4.8;
          float ca = cos(ang), sa = sin(ang);
          vec3 rotL = vec3(
            local.x * ca - local.z * sa,
            local.y * ca + local.x * sa * 0.4,
            local.x * sa + local.z * ca
          ) * max(0.12, 1.0 - uExplode * 0.65);
          n = normalize(vec3(n.x * ca - n.z * sa, n.y, n.x * sa + n.z * ca));
          p = aCenter + aNormal * (uExplode * 1.45) + rotL;
        }
        vec4 wp = uModel * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize((uModel * vec4(n, 0.0)).xyz);
        vEdge = aEdge;
        gl_Position = uMVP * vec4(p, 1.0);
      }
    `;
    const fs = `
      precision mediump float;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec3 vEdge;
      uniform vec3 uBaseColor;
      uniform vec3 uEdgeColor;
      uniform float uHologram;
      uniform float uExplode;
      uniform float uHighlight;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(vec3(0.0, 0.25, 3.2) - vWorldPos);
        vec3 L1 = normalize(vec3(0.65, 0.95, 0.85));
        vec3 L2 = normalize(vec3(-0.85, -0.35, 0.65));

        float diff1 = max(dot(N, L1), 0.0);
        float diff2 = max(dot(N, L2), 0.0) * 0.42;
        vec3 H1 = normalize(L1 + V);
        float spec = pow(max(dot(N, H1), 0.0), 28.0) * 0.72;
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.3);

        float minEdge = min(vEdge.x, min(vEdge.y, vEdge.z));
        float edgeLine = 1.0 - smoothstep(0.025, 0.105, minEdge);

        vec3 col = uBaseColor * (0.34 + diff1 * 0.82 + diff2) + vec3(spec);
        col = mix(col, uEdgeColor * (1.15 + uHighlight * 0.55), edgeLine * 0.92);
        col += uEdgeColor * fresnel * (0.42 + uHighlight * 0.45);

        float alpha = 1.0;
        if (uHologram > 0.5) {
          col = mix(col, uEdgeColor * 1.35 + vec3(0.28), 0.42) + uEdgeColor * fresnel * 0.75;
          alpha = 0.72 + edgeLine * 0.28;
        }
        if (uExplode > 0.001) {
          col += vec3(1.0, 0.55, 0.2) * uExplode * 0.9;
          alpha *= clamp(1.0 - uExplode * 1.05, 0.0, 1.0);
        }
        gl_FragColor = vec4(col, alpha);
      }
    `;

    this.prog = linkProgram(gl, vs, fs);
    this.loc = {
      aPos: gl.getAttribLocation(this.prog, 'aPos'),
      aNormal: gl.getAttribLocation(this.prog, 'aNormal'),
      aCenter: gl.getAttribLocation(this.prog, 'aCenter'),
      aEdge: gl.getAttribLocation(this.prog, 'aEdge'),
      uMVP: gl.getUniformLocation(this.prog, 'uMVP'),
      uModel: gl.getUniformLocation(this.prog, 'uModel'),
      uExplode: gl.getUniformLocation(this.prog, 'uExplode'),
      uBaseColor: gl.getUniformLocation(this.prog, 'uBaseColor'),
      uEdgeColor: gl.getUniformLocation(this.prog, 'uEdgeColor'),
      uHologram: gl.getUniformLocation(this.prog, 'uHologram'),
      uHighlight: gl.getUniformLocation(this.prog, 'uHighlight'),
    };

    const proj = M4.perspective((34 * Math.PI) / 180, 1.0, 0.2, 20.0);
    const view = M4.lookAt([0, 0.25, 3.35], [0, 0, 0], [0, 1, 0]);
    this.vp = M4.multiply(proj, view);

    this.meshes = {};
    for (const s of DICE_TIERS) {
      const data = createPolyhedronData(s);
      this.meshes[s] = {
        posBuf: this._makeBuf(data.positions),
        normBuf: this._makeBuf(data.normals),
        centerBuf: this._makeBuf(data.centers),
        edgeBuf: this._makeBuf(data.edgeDists),
        count: data.vertexCount,
      };
    }
  }

  _makeBuf(arr) {
    const gl = this.gl;
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    return b;
  }

  renderRequests(requests) {
    const gl = this.gl;
    if (!gl || !requests.length) return;

    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.useProgram(this.prog);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.SCISSOR_TEST);

    const maxTiles = this.gridCols * this.gridRows;
    const count = Math.min(requests.length, maxTiles);
    for (let i = 0; i < count; i++) {
      const req = requests[i];
      const col = i % this.gridCols;
      const row = Math.floor(i / this.gridCols);
      const vx = col * this.tileSize;
      const vy = (this.gridRows - 1 - row) * this.tileSize;
      req.atlasX = vx;
      req.atlasY = row * this.tileSize;
      req.atlasSize = this.tileSize;

      gl.viewport(vx, vy, this.tileSize, this.tileSize);
      gl.scissor(vx, vy, this.tileSize, this.tileSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);

      const mesh = this.meshes[req.sides] || this.meshes[6];
      const sc = req.scaleMul || 1.0;
      let model = M4.multiply(M4.rotY(req.ry), M4.rotX(req.rx));
      model = M4.multiply(model, M4.rotZ(req.rz));
      model = M4.multiply(model, M4.scale(sc, sc, sc));
      const mvp = M4.multiply(this.vp, model);

      gl.uniformMatrix4fv(this.loc.uMVP, false, mvp);
      gl.uniformMatrix4fv(this.loc.uModel, false, model);
      gl.uniform1f(this.loc.uExplode, req.explode || 0);
      gl.uniform3fv(this.loc.uBaseColor, req.baseColor);
      gl.uniform3fv(this.loc.uEdgeColor, req.edgeColor);
      gl.uniform1f(this.loc.uHologram, req.hologram ? 1.0 : 0.0);
      gl.uniform1f(this.loc.uHighlight, req.highlight || 0.0);

      this._bindAttr(this.loc.aPos, mesh.posBuf, 3);
      this._bindAttr(this.loc.aNormal, mesh.normBuf, 3);
      this._bindAttr(this.loc.aCenter, mesh.centerBuf, 3);
      this._bindAttr(this.loc.aEdge, mesh.edgeBuf, 3);

      if (req.hologram) {
        gl.disable(gl.CULL_FACE);
      } else {
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);
      }
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  _bindAttr(loc, buf, size) {
    if (loc < 0) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  }

  dispose() {
    const gl = this.gl;
    if (!gl) return;
    for (const m of Object.values(this.meshes)) {
      gl.deleteBuffer(m.posBuf);
      gl.deleteBuffer(m.normBuf);
      gl.deleteBuffer(m.centerBuf);
      gl.deleteBuffer(m.edgeBuf);
    }
    this.meshes = {};
    if (this.prog) gl.deleteProgram(this.prog);
    this.prog = null;
    this.gl = null;
  }
}

// =========================================================================
// 3. PROCEDURAL WEB AUDIO SYNTHESIZER
// =========================================================================
class SoundEngine {
  constructor(muted = false) {
    this.enabled = !muted;
    this.ctx = null;
    this.noiseBuf = null;
  }

  setMuted(muted) {
    this.enabled = !muted;
    if (this.ctx) {
      if (muted && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      } else if (!muted && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }
  }

  unlock() {
    if (!this.enabled || typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const len = Math.floor(this.ctx.sampleRate * 0.4);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  playDiceTick(idx = 0) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const freq = 580 + (idx % 5) * 95;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.42, t + 0.045);
    gain.gain.setValueAtTime(0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.07);
  }

  playProjectBeam() {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(1180, t + 0.14);
    gain.gain.setValueAtTime(0.07, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.19);
  }

  playClashClang() {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const freqs = [1240, 1890, 2760];
    freqs.forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = i === 0 ? 'sawtooth' : 'sine';
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.91, t + 0.24);
      g.gain.setValueAtTime(0.06 / (i + 1), t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.25);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(t);
      o.stop(t + 0.26);
    });
    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = 3200;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.ctx.destination);
      src.start(t);
      src.stop(t + 0.1);
    }
  }

  playDiceShatter() {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    [1960, 1480, 980].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, t + i * 0.025);
      o.frequency.exponentialRampToValueAtTime(f * 0.55, t + i * 0.025 + 0.12);
      g.gain.setValueAtTime(0.07, t + i * 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.025 + 0.13);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(t + i * 0.025);
      o.stop(t + i * 0.025 + 0.14);
    });
  }

  playHit(affinity, isMajor) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(isMajor ? 165 : 135, t);
    sub.frequency.exponentialRampToValueAtTime(38, t + (isMajor ? 0.24 : 0.14));
    sg.gain.setValueAtTime(isMajor ? 0.22 : 0.14, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + (isMajor ? 0.26 : 0.16));
    sub.connect(sg);
    sg.connect(this.ctx.destination);
    sub.start(t);
    sub.stop(t + 0.28);

    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = affinity === 'blunt' ? 'lowpass' : 'highpass';
      flt.frequency.value = affinity === 'blunt' ? 950 : 1800;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.ctx.destination);
      src.start(t);
      src.stop(t + 0.14);
    }
  }

  dispose() {
    if (this.ctx && typeof this.ctx.close === 'function') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.noiseBuf = null;
  }
}

// =========================================================================
// 4. CLASH COUNTER VFX (PURE NUMERAL + CRISP IMPACT FLARE, ZERO SMOKE)
// =========================================================================
export function createClashVfxInstance(worldPos, clashCount, sceneScale = 1.0, rngFn = Math.random) {
  const rand = typeof rngFn === 'function' ? rngFn : Math.random;
  const count = Math.max(1, clashCount || 1);
  const esc = Math.min(4, count);
  const sc = sceneScale || 1.0;
  const sideSign = count % 2 === 1 ? -1 : 1;

  const spawnOffsetX = sideSign * (18 + rand() * 24 + (esc - 1) * 7) * sc;
  const spawnOffsetY = -(18 + rand() * 24 + (esc - 1) * 6) * sc;
  const vx = sideSign * (135 + rand() * 110 + (esc - 1) * 36) * sc;
  const vy = -(115 + rand() * 88 + (esc - 1) * 30) * sc;
  const tiltAngle = sideSign * (0.11 + rand() * 0.14 + (esc - 1) * 0.032);
  const angVel = -sideSign * (1.6 + esc * 0.55);

  const baseFontPx = 56 + (esc - 1) * 11;
  const peakScale = 2.15 + (esc - 1) * 0.28;
  const maxLife = 0.88 + (esc - 1) * 0.08;

  const sparkBudgetMul = sc < 0.85 ? 0.65 : 1.0;
  const particleCount = Math.round((16 + esc * 10) * sparkBudgetMul);
  const particles = [];
  for (let i = 0; i < particleCount; i++) {
    const ang = rand() * Math.PI * 2;
    const spd = (150 + rand() * 280 + esc * 48) * sc;
    particles.push({
      kind: 'spark',
      x: (rand() - 0.5) * 10 * sc,
      y: (rand() - 0.5) * 10 * sc,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 20 * sc,
      life: 0,
      maxLife: 0.22 + rand() * 0.22,
      size: (1.6 + rand() * 2.2) * sc,
      color: i % 3 === 0 ? '#ffffff' : (i % 2 === 0 ? '#ffe58f' : '#ff9b42'),
    });
  }

  const slashCutCount = 2 + esc;
  const slashCuts = [];
  for (let i = 0; i < slashCutCount; i++) {
    slashCuts.push({
      angle: i === 0 ? 0.56 : (i === 1 ? -0.60 : (rand() - 0.5) * Math.PI),
      len: (70 + rand() * 42 + esc * 18) * sc,
      thick: (2.6 + rand() * 2.0 + esc * 0.45) * sc,
      offset: (rand() - 0.5) * 10 * sc,
    });
  }

  const flareRays = 6 + esc * 2;
  const electricArcCount = esc >= 2 ? (esc * 2 - 1) : 0;
  const electricArcs = [];
  for (let i = 0; i < electricArcCount; i++) {
    const baseA = (i / Math.max(1, electricArcCount)) * Math.PI * 2 + rand() * 0.6;
    const pts = [];
    const segs = 5;
    for (let k = 0; k <= segs; k++) {
      const frac = k / segs;
      const rad = (14 + frac * (40 + esc * 11)) * sc;
      const jitter = k === 0 || k === segs ? 0 : (rand() - 0.5) * 14 * sc;
      pts.push({
        x: Math.cos(baseA) * rad - Math.sin(baseA) * jitter,
        y: Math.sin(baseA) * rad + Math.cos(baseA) * jitter,
      });
    }
    electricArcs.push({ pts, phase: rand() * 6.28 });
  }

  const afterimages = [
    { scaleMul: 1.54 + (esc - 1) * 0.08, lagX: -vx * 0.042, lagY: -vy * 0.042, tint: '#ff8c3a', maxT: 0.22 },
    { scaleMul: 1.26 + (esc - 1) * 0.05, lagX: -vx * 0.020, lagY: -vy * 0.020, tint: '#fff7d6', maxT: 0.15 },
  ];

  return {
    type: 'clash_ring',
    worldPos: worldPos.slice(),
    clashCount: count,
    escalation: esc,
    sceneScale: sc,
    life: 0,
    maxLife,
    ox: spawnOffsetX,
    oy: spawnOffsetY,
    vx,
    vy,
    tiltAngle,
    angVel,
    baseFontPx,
    peakScale,
    flareRays,
    particles,
    slashCuts,
    electricArcs,
    afterimages,
  };
}

export function stepClashVfx(vfx, dt) {
  vfx.life += dt;
  const drag = Math.exp(-dt * 7.2);
  vfx.ox += vfx.vx * dt;
  vfx.oy += vfx.vy * dt;
  vfx.vx *= drag;
  vfx.vy *= drag;

  vfx.tiltAngle += vfx.angVel * dt;
  vfx.angVel *= Math.exp(-dt * 9.5);

  for (let i = vfx.particles.length - 1; i >= 0; i--) {
    const pt = vfx.particles[i];
    pt.life += dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += 420 * vfx.sceneScale * dt;
    pt.vx *= Math.exp(-dt * 2.1);
  }
}

function evalClashCounterMotion(normT, peakScaleOverride) {
  const t = Math.max(0, Math.min(1, normT));
  const peak = peakScaleOverride || 2.48;
  let scale = 1.0;
  let shakeAmp = 0;
  if (t < 0.09) {
    const k = t / 0.09;
    scale = peak - k * 0.34;
    shakeAmp = 1.0;
  } else if (t < 0.21) {
    const k = (t - 0.09) / 0.12;
    const start = peak - 0.34;
    scale = start - k * (start - 0.84);
    shakeAmp = 0.85 * (1 - k * 0.3);
  } else if (t < 0.35) {
    const k = (t - 0.21) / 0.14;
    scale = 0.84 + Math.sin(k * Math.PI * 0.5) * 0.36;
    shakeAmp = 0.45 * (1 - k);
  } else if (t < 0.52) {
    const k = (t - 0.35) / 0.17;
    scale = 1.20 - k * 0.24 + Math.sin(k * Math.PI) * 0.05;
    shakeAmp = 0.12 * (1 - k);
  } else {
    const k = (t - 0.52) / 0.48;
    scale = 0.98 + Math.min(0.04, k * 0.08);
    shakeAmp = 0;
  }
  const alpha = t < 0.72 ? 1.0 : Math.max(0, 1 - (t - 0.72) / 0.28);
  return { scale, shakeAmp, alpha };
}

// =========================================================================
// 5. SNAPSHOT / EVENT NORMALIZATION HELPERS
// =========================================================================
function hexToRgb01(hex) {
  const h = String(hex || '#ff7a5c').replace('#', '');
  if (h.length < 6) return [1, 0.5, 0.35];
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
}

function tierToSides(tier) {
  const idx = Math.max(1, Math.min(DICE_TIERS.length, Number(tier) || 1)) - 1;
  return DICE_TIERS[idx];
}

function nearestDieSides(span) {
  let best = DICE_TIERS[0];
  let bestDiff = Infinity;
  for (const s of DICE_TIERS) {
    const d = Math.abs(s - span);
    if (d < bestDiff) {
      bestDiff = d;
      best = s;
    }
  }
  return best;
}

function normalizeDieSpec(rawDie, idx = 0) {
  const d = rawDie || {};
  const dmgType = d.dmgType || d.kind || d.type || 'slash';
  let sides = Number(d.sides || d.faces) || 0;
  let overflowCount = Array.isArray(d.overflow)
    ? d.overflow.length
    : (Number(d.overflowCount ?? d.overflow) || 0);
  if (!sides && typeof d.level === 'number') {
    if (d.level > 7) {
      sides = 20;
      overflowCount = Math.max(overflowCount, d.level - 7);
    } else {
      sides = tierToSides(d.level);
    }
  }
  const base = Number(d.base ?? d.flatMod ?? 0) || 0;
  const strength = Number(d.strength || 0) || 0;
  let minVal = d.rangeMin !== undefined
    ? Number(d.rangeMin)
    : (d.min !== undefined ? Number(d.min) : (1 + base + overflowCount + strength));
  let maxVal = d.rangeMax !== undefined
    ? Number(d.rangeMax)
    : (d.max !== undefined ? Number(d.max) : ((sides || 6) + base + overflowCount * 4 + strength));
  if (!sides) {
    sides = nearestDieSides(Math.max(4, maxVal - minVal + 1));
  }
  if (minVal > maxVal) {
    const t = minVal;
    minVal = maxVal;
    maxVal = t;
  }

  const finalVal = d.final ?? d.value ?? d.rolled ?? null;
  return {
    id: d.id || `die_${idx}_${sides}`,
    homeSlotIdx: d.homeSlotIdx ?? idx,
    sides,
    dmgType,
    isOverflow: Boolean(d.isOverflow || overflowCount > 0),
    overflowCount,
    min: Math.round(minVal),
    max: Math.round(maxVal),
    rangeLabel: `${Math.round(minVal)}~${Math.round(maxVal)}`,
    value: finalVal !== null ? Number(finalVal) : 0,
    showNumber: false,
    locked: false,
    inBar: true,
    rolling: false,
    rollSettled: false,
    shattering: false,
    shatterT: 0,
    popT: 0,
    rx: 0.35 + idx * 0.6,
    ry: 0.45 + idx * 0.8,
    rz: 0.18 * idx,
    spinX: 11 + idx * 2.1,
    spinY: 14 + idx * 1.7,
    spinZ: 7 + idx * 1.4,
  };
}

function elevateAgentGroundY(x, rawY, z, agent) {
  const isInsideFootprint = CITY_MAP_BLUEPRINT.buildings.some(
    (b) => Math.abs(x - b.x) <= b.width * 0.5 + 0.1 && Math.abs(z - b.z) <= b.depth * 0.5 + 0.1,
  );
  const hasBuilding = Boolean(agent?.buildingId) || isInsideFootprint;
  const floorIdx = typeof agent?.floorIndex === 'number' && Number.isFinite(agent.floorIndex) ? agent.floorIndex : null;
  if (hasBuilding || (floorIdx !== null && floorIdx > 0)) {
    const baseY = Number.isFinite(rawY) ? rawY : getFloorY(Math.max(0, floorIdx || 0));
    if (floorIdx !== null && Math.abs(baseY - getFloorY(floorIdx)) <= 0.15) {
      return getFloorY(floorIdx) + INDOOR_FLOOR_SURFACE_OFFSET;
    }
    return baseY + INDOOR_FLOOR_SURFACE_OFFSET;
  }
  return Math.max(Number.isFinite(rawY) ? rawY : OUTDOOR_AGENT_GROUND_Y, OUTDOOR_AGENT_GROUND_Y);
}

function resolveAgentPosition(agent) {
  const p = agent.position || agent.pos;
  let x = 0;
  let y = SIM_CONFIG.SIDEWALK_Y;
  let z = 0;
  if (Array.isArray(p)) {
    x = Number(p[0]) || 0;
    y = p.length >= 3 && Number.isFinite(Number(p[1])) ? Number(p[1]) : SIM_CONFIG.SIDEWALK_Y;
    z = Number(p.length >= 3 ? p[2] : p[1]) || 0;
  } else if (p && typeof p === 'object') {
    x = Number(p.x) || 0;
    y = Number.isFinite(Number(p.y)) && p.z !== undefined ? Number(p.y) : SIM_CONFIG.SIDEWALK_Y;
    z = Number(p.z ?? p.y) || 0;
  } else {
    x = Number(agent.x) || 0;
    y = Number.isFinite(Number(agent.y)) ? Number(agent.y) : SIM_CONFIG.SIDEWALK_Y;
    z = Number(agent.z) || 0;
  }
  return [x, elevateAgentGroundY(x, y, z, agent), z];
}

function resolveAgentSideIsAlly(agent, factionPresets = FACTION_PRESETS) {
  if (agent.side === 'ally') return true;
  if (agent.side === 'enemy') return false;
  const fid = agent.factionId || TEAM_FACTION_MAP[agent.team] || agent.team;
  if (fid === 'f1' || fid === 'A') return true;
  const idx = factionPresets.findIndex((f) => f.id === fid);
  return idx <= 0;
}

function getAgentFactionPalette(agent) {
  const isAlly = resolveAgentSideIsAlly(agent);
  const fid = agent.factionId || TEAM_FACTION_MAP[agent.team] || agent.team;
  const preset = FACTION_PRESETS.find((f) => f.id === fid);
  if (preset && preset.id === 'f3') {
    return { isAlly, main: '#fbbf24', inner: 'rgba(254, 240, 138, 0.5)', ticks: 'rgba(251, 191, 36, 0.8)', hpA: '#b45309', hpB: '#f59e0b', hpC: '#fde68a', hpText: '#fef3c7' };
  }
  if (preset && preset.id === 'f4') {
    return { isAlly, main: '#2ec4b6', inner: 'rgba(153, 246, 228, 0.5)', ticks: 'rgba(46, 196, 182, 0.8)', hpA: '#0f766e', hpB: '#14b8a6', hpC: '#99f6e4', hpText: '#ccfbf1' };
  }
  if (isAlly) {
    return {
      isAlly: true,
      main: '#4ec8ff',
      inner: 'rgba(166, 232, 255, 0.48)',
      ticks: 'rgba(114, 216, 255, 0.78)',
      hpA: '#148c6b',
      hpB: '#2cd89d',
      hpC: '#7cfad0',
      hpText: '#9efee0',
    };
  }
  return {
    isAlly: false,
    main: '#ff444c',
    inner: 'rgba(255, 162, 162, 0.48)',
    ticks: 'rgba(255, 108, 108, 0.78)',
    hpA: '#8c1320',
    hpB: '#e22c38',
    hpC: '#ff685e',
    hpText: '#ffb0b0',
  };
}

function getActiveStatuses(agent) {
  const out = [];
  const st = agent.statuses || {};
  for (let i = 0; i < STATUS_ARCHETYPES.length; i++) {
    const key = STATUS_ARCHETYPES[i];
    let count = 0;
    if (key === 'tremor') {
      count = st.tremor ?? agent.tremorStacks ?? 0;
    } else if (key === 'wound') {
      count = st.wound ?? st.rupture ?? 0;
    } else if (key === 'poise') {
      count = st.poise ?? st.focus ?? 0;
    } else {
      count = st[key] || 0;
    }
    if (count > 0) {
      out.push({ id: key, count: Math.floor(count) });
    }
  }
  return out;
}

function lookupSkillDiceFromArchetypes(agent, skillName) {
  if (!agent) return null;
  const archId = agent.archetypeId;
  const candidates = archId
    ? AGENT_ARCHETYPES.filter((a) => a.id === archId)
    : AGENT_ARCHETYPES;
  for (const arch of candidates) {
    if (!arch.skills) continue;
    for (const sk of Object.values(arch.skills)) {
      if (sk.name === skillName && Array.isArray(sk.dice)) {
        return sk.dice.map((d, idx) => normalizeDieSpec(d, idx));
      }
    }
  }
  return null;
}

// =========================================================================
// 6. CLASH OVERLAY ENGINE
// =========================================================================
export class ClashOverlay {
  constructor(canvas2dEl, options = {}) {
    if (!canvas2dEl) {
      throw new Error('ClashOverlay requires a valid 2D canvas element');
    }
    this.canvas = canvas2dEl;
    this.ctx = canvas2dEl.getContext('2d');
    this.options = options;

    this.width = options.width || canvas2dEl.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280) || 1280;
    this.height = options.height || canvas2dEl.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720) || 720;
    this.dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;

    this.diceRenderer = new PolyDiceRenderer();
    this.sound = new SoundEngine(Boolean(options.muted));

    this.agents = new Map();
    this.buildings = [];
    this.buildingsById = new Map();
    this.zones = [];
    this.exchanges = new Map();
    this.sparks = [];
    this.slashes = [];
    this.popups = [];
    this._elapsed = 0;
    this._beatSyncTriggers = [];
    this._steppedThisFrame = false;
    this.myFactionId = options.myFactionId || 'f1';
    this._emblemByAgentId = new Map();
    this._squadIdxByAgentId = new Map();
    this._activeSkillPod = null;
    this._skillPodSmoothPos = null;
    this._zoneControlHits = [];
    this._worldSkillFlash = new Map(); // `${agentId}:${slotIndex}` -> flashT (0..1)
    this._pointerScreen = { x: -9999, y: -9999 };
    this.focus = {
      hoveredAgentId: null,
      combatActionAgentId: null,
      selectedAgentIds: new Set(),
      hoveredBuildingId: null,
      selectedBuildingId: null,
      activeOpType: null,
      opStep: 0,
      hoveredCardAnchor: null,
      anchorTracking: null,
      actionPreview: null,
    };

    this.resize(this.width, this.height);

    this._onUnlockAudio = () => this.sound.unlock();
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this._onUnlockAudio, { passive: true });
      window.addEventListener('keydown', this._onUnlockAudio, { passive: true });
    }
  }

  resize(width, height) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    this.width = w;
    this.height = h;
    this.dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
    this.canvas.width = Math.max(1, Math.round(w * this.dpr));
    this.canvas.height = Math.max(1, Math.round(h * this.dpr));
  }

  setMuted(muted) {
    this.sound.setMuted(Boolean(muted));
  }

  setMyFaction(factionId) {
    if (factionId) this.myFactionId = factionId;
  }

  setFocusContext(ctx = {}) {
    if (!ctx || typeof ctx !== 'object') return;
    if ('hoveredAgentId' in ctx) this.focus.hoveredAgentId = ctx.hoveredAgentId || null;
    if ('combatActionAgentId' in ctx) this.focus.combatActionAgentId = ctx.combatActionAgentId || null;
    if ('selectedAgentIds' in ctx) {
      this.focus.selectedAgentIds = new Set(Array.isArray(ctx.selectedAgentIds) ? ctx.selectedAgentIds : []);
    }
    if ('hoveredBuildingId' in ctx) this.focus.hoveredBuildingId = ctx.hoveredBuildingId || null;
    if ('selectedBuildingId' in ctx) this.focus.selectedBuildingId = ctx.selectedBuildingId || null;
    if ('activeOpType' in ctx) this.focus.activeOpType = ctx.activeOpType || null;
    if ('opStep' in ctx) this.focus.opStep = Number(ctx.opStep) || 0;
    if ('hoveredCardAnchor' in ctx) this.focus.hoveredCardAnchor = ctx.hoveredCardAnchor || null;
    if ('anchorTracking' in ctx) this.focus.anchorTracking = ctx.anchorTracking || null;
    if ('actionPreview' in ctx) this.focus.actionPreview = ctx.actionPreview || null;
  }

  setPointerScreenPos(x, y) {
    this._pointerScreen.x = Number.isFinite(x) ? x : -9999;
    this._pointerScreen.y = Number.isFinite(y) ? y : -9999;
  }

  flashWorldSkill(agentId, slotIndex) {
    if (agentId == null) return;
    this._worldSkillFlash.set(`${agentId}:${slotIndex === 1 ? 1 : 0}`, 1.0);
  }

  hitTestSkillPod(sx, sy) {
    const pod = this._activeSkillPod;
    if (!pod) return null;
    for (let i = 0; i < pod.slots.length; i++) {
      const s = pod.slots[i];
      const r = s.rect;
      if (sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h) {
        return { kind: 'skill', agentId: pod.agentId, slotIndex: s.slotIndex };
      }
    }
    const b = pod.keepOpenBounds;
    if (b && sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) {
      return { kind: 'pod', agentId: pod.agentId };
    }
    return null;
  }

  hitTestWorldControl(sx, sy) {
    const podHit = this.hitTestSkillPod(sx, sy);
    if (podHit) return podHit;
    for (let i = this._zoneControlHits.length - 1; i >= 0; i--) {
      const zh = this._zoneControlHits[i];
      const r = zh.rect;
      if (sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h) {
        return { kind: 'zoneTactic', zoneId: zh.zoneId, mode: zh.mode, label: zh.label };
      }
    }
    return null;
  }

  _isMyFaction(agent) {
    if (!agent) return false;
    const fid = agent.factionId || TEAM_FACTION_MAP[agent.team] || agent.team;
    if (this.myFactionId) return fid === this.myFactionId;
    return resolveAgentSideIsAlly(agent);
  }

  _ensureAgentState(a) {
    const pos = resolveAgentPosition(a);
    const maxHp = Math.max(1, Number(a.maxHp) || 100);
    const hp = Math.max(0, Number(a.hp ?? maxHp));
    const maxBalance = Math.max(1, Number(a.maxBalance) || 100);
    const balance = Math.max(0, Number(a.balance ?? maxBalance));
    const staggered = Boolean(a.staggered || a.broken || a.isStaggered);
    const retreated = Boolean(a.retreated || a.alive === false || a.hidden);

    let st = this.agents.get(a.id);
    if (!st) {
      st = {
        id: a.id,
        name: a.name || String(a.id),
        archetypeId: a.archetypeId || null,
        weaponName: a.weaponName || '',
        factionId: a.factionId || TEAM_FACTION_MAP[a.team] || a.team || 'f1',
        team: a.team || null,
        side: a.side || null,
        pos,
        hp,
        maxHp,
        displayHp: hp,
        lagHp: hp,
        hpLagDelay: 0,
        balance,
        maxBalance,
        displayBalance: balance,
        lagBalance: balance,
        balLagDelay: 0,
        staggered,
        retreated,
        inCombat: Boolean(!retreated && a.inCombat),
        targetAgentId: a.targetAgentId || null,
        activeExchangeId: a.activeExchangeId || null,
        guarding: Boolean(a.guarding),
        prepared: Boolean(a.prepared),
        disengaging: Boolean(a.disengaging),
        pendingOp: a.pendingOp ? { ...a.pendingOp } : null,
        moving: Boolean(a.moveTarget || a.animState === 'move'),
        buildingId: a.buildingId || null,
        floorIndex: typeof a.floorIndex === 'number' ? a.floorIndex : 0,
        hand: Array.isArray(a.hand) ? a.hand.map((h) => ({ ...h })) : null,
        queuedSlot: a.queuedSlot ?? null,
        combatPhase: a.combatPhase || (a.inCombat ? 'ready' : 'resting'),
        phaseRemainMs: Number(a.phaseRemainMs) || 0,
        phaseTotalMs: Number(a.phaseTotalMs) || 0,
        round: Number(a.round) || 1,
        actionRemaining: typeof a.actionRemaining === 'number' ? a.actionRemaining : 3,
        actionCapacity: typeof a.actionCapacity === 'number' ? a.actionCapacity : 3,
        pureEnergy: Number(a.pureEnergy ?? 0),
        maxPureEnergy: Math.max(1, Number(a.maxPureEnergy ?? 100)),
        ammo: Number(a.ammo ?? 0),
        maxAmmo: Number(a.maxAmmo ?? 0),
        hitFlash: 0,
        statuses: a.statuses ? { ...a.statuses } : {},
        tremorStacks: a.tremorStacks ?? a.statuses?.tremor ?? 0,
        palette: getAgentFactionPalette(a),
      };
      this.agents.set(a.id, st);
    } else {
      st.name = a.name || st.name;
      st.archetypeId = a.archetypeId || st.archetypeId;
      if (a.weaponName) st.weaponName = a.weaponName;
      st.factionId = a.factionId || TEAM_FACTION_MAP[a.team] || a.team || st.factionId;
      st.team = a.team || st.team;
      st.side = a.side || st.side;
      st.palette = getAgentFactionPalette(a);
      st.pos = pos;

      if (hp < st.hp - 0.05) {
        st.hpLagDelay = 0.24;
        st.hitFlash = 1.0;
      }
      if (balance < st.balance - 0.05) {
        st.balLagDelay = 0.24;
      }

      // Snap on redeploy
      if (st.retreated && !retreated) {
        st.displayHp = hp;
        st.lagHp = hp;
        st.displayBalance = balance;
        st.lagBalance = balance;
      }

      st.hp = hp;
      st.maxHp = maxHp;
      st.balance = balance;
      st.maxBalance = maxBalance;
      st.staggered = staggered;
      st.retreated = retreated;
      st.inCombat = Boolean(!retreated && a.inCombat);
      st.targetAgentId = a.targetAgentId || null;
      st.activeExchangeId = a.activeExchangeId || null;
      st.guarding = Boolean(a.guarding);
      st.prepared = Boolean(a.prepared);
      st.disengaging = Boolean(a.disengaging);
      st.pendingOp = a.pendingOp ? { ...a.pendingOp } : null;
      st.moving = Boolean(a.moveTarget || a.animState === 'move');
      st.buildingId = a.buildingId || null;
      st.floorIndex = typeof a.floorIndex === 'number' ? a.floorIndex : 0;
      if (Array.isArray(a.hand)) st.hand = a.hand.map((h) => ({ ...h }));
      st.queuedSlot = a.queuedSlot !== undefined ? a.queuedSlot : st.queuedSlot;
      if (a.combatPhase !== undefined) st.combatPhase = a.combatPhase;
      if (a.phaseRemainMs !== undefined) st.phaseRemainMs = Number(a.phaseRemainMs) || 0;
      if (a.phaseTotalMs !== undefined) st.phaseTotalMs = Number(a.phaseTotalMs) || 0;
      if (a.round !== undefined) st.round = Number(a.round) || 1;
      if (a.actionRemaining !== undefined) st.actionRemaining = Number(a.actionRemaining);
      if (a.actionCapacity !== undefined) st.actionCapacity = Number(a.actionCapacity);
      if (a.pureEnergy !== undefined) st.pureEnergy = Number(a.pureEnergy);
      if (a.maxPureEnergy !== undefined) st.maxPureEnergy = Math.max(1, Number(a.maxPureEnergy));
      if (a.ammo !== undefined) st.ammo = Number(a.ammo);
      if (a.maxAmmo !== undefined) st.maxAmmo = Number(a.maxAmmo);
      if (a.statuses) st.statuses = { ...a.statuses };
      st.tremorStacks = a.tremorStacks ?? a.statuses?.tremor ?? st.tremorStacks;
    }
    return st;
  }

  _createFighterModule(agentId, opponentId, skillName, diceSpecs = [], affinity = 'slash') {
    const agent = this.agents.get(agentId);
    const rawDice = Array.isArray(diceSpecs) && diceSpecs.length > 0
      ? diceSpecs
      : (lookupSkillDiceFromArchetypes(agent, skillName) || []);
    const barDice = rawDice.map((d, idx) => normalizeDieSpec(d, idx));
    const firstDmgType = barDice[0]?.dmgType || affinity || 'slash';

    return {
      agentId,
      opponentId: opponentId || null,
      name: agent?.name || String(agentId),
      skillName: skillName || '交锋',
      skillId: null,
      affinity: AFFINITY_STYLES[firstDmgType] ? firstDmgType : 'slash',
      barDice,
      initialDiceCount: Math.max(1, barDice.length),
      clashLocked: false,
      ringState: {
        flowActive: true,
        flowPhase: 0,
        mode: 'empty',
        dieRef: null,
        fromSlotIdx: -1,
        sides: 6,
        isOverflow: false,
        value: 0,
        showNumber: false,
        progress: 0,
        rolling: false,
        consumeT: 0,
        flashT: 0,
        rx: 0.4,
        ry: 0.6,
        rz: 0.2,
      },
      effectBanner: {
        visible: false,
        text: '',
        color: '#ff9688',
        t: 0,
        isMajor: false,
      },
      hitDamageIcon: {
        visible: false,
        dmgType: 'slash',
        t: 0,
      },
    };
  }

  _getOrCreateExchange(exId, sourceId, targetId, opts = {}) {
    let ex = this.exchanges.get(exId);
    if (!ex) {
      ex = {
        id: exId,
        sourceId,
        targetId: targetId || null,
        unopposed: Boolean(opts.unopposed),
        clashCount: Number(opts.clashCount) || 0,
        fighters: new Map(),
        animQueue: [],
        activeBeat: null,
        beatPhase: 'IDLE',
        beatT: 0,
        hitTriggered: false,
        strikeCounter: 0,
        idleTimer: 0,
        closing: false,
      };
      this.exchanges.set(exId, ex);
    }
    if (sourceId && !ex.fighters.has(sourceId)) {
      ex.fighters.set(
        sourceId,
        this._createFighterModule(sourceId, targetId, opts.skillName, opts.leftDice),
      );
    }
    if (targetId && !ex.unopposed && opts.replySkillName && !ex.fighters.has(targetId)) {
      ex.fighters.set(
        targetId,
        this._createFighterModule(targetId, sourceId, opts.replySkillName, opts.rightDice),
      );
    }
    return ex;
  }

  syncSnapshot(snapshot, events = []) {
    if (!snapshot || typeof snapshot !== 'object') return;

    if (snapshot.myFactionId) {
      this.myFactionId = snapshot.myFactionId;
    }

    const agentList = Array.isArray(snapshot.agents)
      ? snapshot.agents
      : (Array.isArray(snapshot.actors) ? snapshot.actors : []);

    const { emblemById, squadIdxById } = computeDeterministicEmblems(agentList);
    this._emblemByAgentId = emblemById;
    this._squadIdxByAgentId = squadIdxById;

    if (Array.isArray(snapshot.buildings)) {
      this.buildings = snapshot.buildings.map((b) => ({
        id: b.id,
        name: b.name || b.id,
        x: Number(b.x) || 0,
        z: Number(b.z) || 0,
        width: Number(b.width) || 16,
        depth: Number(b.depth) || 14,
        floors: Number(b.floors) || 3,
        ownerFactionId: b.ownerFactionId || null,
        capturable: Boolean(b.capturable),
        captureProgress: Number(b.captureProgress) || 0,
        capturingFactionId: b.capturingFactionId || null,
        controlFloorIndex: typeof b.controlFloorIndex === 'number' ? b.controlFloorIndex : 0,
        facilityKind: b.facilityKind || null,
        presentFactions: Array.isArray(b.presentFactions) ? b.presentFactions : [],
      }));
      this.buildingsById = new Map(this.buildings.map((b) => [b.id, b]));
    }

    if (Array.isArray(snapshot.zones)) {
      this.zones = snapshot.zones.map((z, idx) => ({
        id: z.id,
        code: z.code || `Z${idx + 1}`,
        label: (z.label || '交战区').replace(/交战区$/, ''),
        x: Number(z.x) || 0,
        z: Number(z.z) || 0,
        radius: Number(z.radius) || 14,
        tactic: (z.tacticsByFaction && z.tacticsByFaction[this.myFactionId]) || z.tactic || 'hold',
      }));
    }

    const seenAgents = new Set();
    for (const a of agentList) {
      if (!a || a.id == null) continue;
      seenAgents.add(a.id);
      this._ensureAgentState(a);
    }
    for (const id of this.agents.keys()) {
      if (!seenAgents.has(id)) {
        this.agents.delete(id);
      }
    }

    // Ingest discrete combat events into per-exchange choreography queues
    if (Array.isArray(events)) {
      for (const ev of events) {
        if (!ev || !ev.type) continue;
        this._ingestEvent(ev);
      }
    }

    // Reconcile snapshot.exchanges (handles mid-clash sync or snapshot-only updates)
    if (Array.isArray(snapshot.exchanges)) {
      const activeSnapIds = new Set();
      for (const sx of snapshot.exchanges) {
        if (!sx || sx.id == null) continue;
        activeSnapIds.add(sx.id);
        const sourceId = sx.attackerId ?? sx.sourceId ?? sx.leftId ?? sx.actorId ?? sx.actor;
        const targetId = sx.defenderId ?? sx.targetId ?? sx.rightId;
        const unopposed = sx.unopposed !== undefined ? Boolean(sx.unopposed) : (sx.type === 'oneSided');
        const skillName = sx.attackerSkill?.name ?? sx.skillName ?? sx.skill ?? sx.leftSkill;
        const replySkillName = sx.defenderSkill?.name ?? sx.replySkillName ?? sx.reply ?? sx.rightSkill;
        const rawLeftDice = Array.isArray(sx.attackerSkill?.dice)
          ? sx.attackerSkill.dice.filter((d) => !d.shattered && !d.spent)
          : sx.leftDice;
        const rawRightDice = Array.isArray(sx.defenderSkill?.dice)
          ? sx.defenderSkill.dice.filter((d) => !d.shattered && !d.spent)
          : sx.rightDice;

        const ex = this._getOrCreateExchange(sx.id, sourceId, targetId, {
          unopposed,
          skillName,
          replySkillName,
          leftDice: rawLeftDice,
          rightDice: rawRightDice,
          clashCount: sx.clashCount,
        });
        ex.idleTimer = 0;

        // Refresh skill/dice metadata if empty
        const fSrc = sourceId ? ex.fighters.get(sourceId) : null;
        if (fSrc) {
          if (skillName) fSrc.skillName = skillName;
          if (sx.attackerSkill?.id) fSrc.skillId = sx.attackerSkill.id;
          if (Array.isArray(rawLeftDice) && fSrc.barDice.length === 0 && !ex.activeBeat && ex.animQueue.length === 0) {
            fSrc.barDice = rawLeftDice.map((d, i) => normalizeDieSpec(d, i));
            fSrc.initialDiceCount = Math.max(1, fSrc.barDice.length);
          }
        }
        const fTgt = targetId ? ex.fighters.get(targetId) : null;
        if (fTgt) {
          if (replySkillName) fTgt.skillName = replySkillName;
          if (sx.defenderSkill?.id) fTgt.skillId = sx.defenderSkill.id;
          if (Array.isArray(rawRightDice) && fTgt.barDice.length === 0 && !ex.activeBeat && ex.animQueue.length === 0) {
            fTgt.barDice = rawRightDice.map((d, i) => normalizeDieSpec(d, i));
            fTgt.initialDiceCount = Math.max(1, fTgt.barDice.length);
          }
        }
      }

      for (const [exId, ex] of this.exchanges) {
        if (!activeSnapIds.has(exId) && !ex.activeBeat && ex.animQueue.length === 0) {
          ex.closing = true;
        }
      }
    }
  }

  _ingestEvent(ev) {
    const actorId = ev.actorId ?? ev.actor ?? null;
    const targetId = ev.targetId ?? ev.target ?? null;
    const exId = ev.exchangeId ?? ev.exchange ?? (actorId && targetId ? `adhoc_${actorId}_${targetId}` : null);
    const skillName = ev.skillName ?? ev.skill ?? null;
    const replySkillName = ev.replySkillName ?? ev.reply ?? null;

    if (ev.type === 'retreat' && actorId != null) {
      for (const [id, ex] of this.exchanges) {
        if (ex.sourceId === actorId || ex.targetId === actorId || ex.fighters.has(actorId)) {
          this.exchanges.delete(id);
        }
      }
      return;
    }

    if (ev.type === 'engage' && exId != null) {
      const leftDice = ev.attackerDice ?? ev.leftDice ?? ev.dice;
      const rightDice = ev.defenderDice ?? ev.rightDice;
      const ex = this._getOrCreateExchange(exId, actorId, targetId, {
        unopposed: ev.unopposed,
        skillName,
        replySkillName,
        leftDice,
        rightDice,
      });
      ex.unopposed = Boolean(ev.unopposed);
      ex.closing = false;
      ex.idleTimer = 0;
      const fA = ex.fighters.get(actorId);
      if (fA) {
        if (skillName) fA.skillName = skillName;
        if (ev.skillId) fA.skillId = ev.skillId;
      }
      if (targetId && replySkillName && !ex.unopposed) {
        if (!ex.fighters.has(targetId)) {
          ex.fighters.set(targetId, this._createFighterModule(targetId, actorId, replySkillName, rightDice));
        } else {
          ex.fighters.get(targetId).skillName = replySkillName;
        }
        if (ev.replySkillId) ex.fighters.get(targetId).skillId = ev.replySkillId;
      }
      return;
    }

    if (ev.type === 'clash' && exId != null) {
      const leftDice = ev.attackerDice ?? ev.leftDice;
      const rightDice = ev.defenderDice ?? ev.rightDice;
      const leftRolls = ev.attackerRolls ?? ev.left ?? [];
      const rightRolls = ev.defenderRolls ?? ev.right ?? [];
      const leftScore = ev.attackerScore ?? ev.leftScore;
      const rightScore = ev.defenderScore ?? ev.rightScore;
      const winner = ev.winnerId ?? ev.winner ?? null;
      const leftLocked = Boolean(ev.attackerLocked ?? ev.leftLocked);
      const rightLocked = Boolean(ev.defenderLocked ?? ev.rightLocked);

      const ex = this._getOrCreateExchange(exId, actorId, targetId, {
        leftDice,
        rightDice,
      });
      ex.closing = false;
      ex.idleTimer = 0;

      // Ensure both fighters exist & have barDice populated
      for (const [fid, oppId, diceArr] of [
        [actorId, targetId, leftDice],
        [targetId, actorId, rightDice],
      ]) {
        if (!fid) continue;
        let fm = ex.fighters.get(fid);
        if (!fm) {
          fm = this._createFighterModule(fid, oppId, null, diceArr);
          ex.fighters.set(fid, fm);
        } else if (fm.barDice.length === 0 && Array.isArray(diceArr) && diceArr.length > 0) {
          fm.barDice = diceArr.map((d, i) => normalizeDieSpec(d, i));
          fm.initialDiceCount = Math.max(1, fm.barDice.length);
          fm.affinity = AFFINITY_STYLES[fm.barDice[0]?.dmgType] ? fm.barDice[0].dmgType : fm.affinity;
        }
      }

      ex.animQueue.push({
        kind: 'clash',
        leftId: actorId,
        rightId: targetId,
        leftSkillId: ev.leftSkillId ?? ex.fighters.get(actorId)?.skillId ?? null,
        rightSkillId: ev.rightSkillId ?? ex.fighters.get(targetId)?.skillId ?? null,
        leftRolls,
        rightRolls,
        leftDice: leftDice || [],
        rightDice: rightDice || [],
        leftScore,
        rightScore,
        leftLocked,
        rightLocked,
        winner,
        tie: Boolean(ev.tie || !winner),
        clashCount: ev.clashCount || null,
      });
      return;
    }

    if (ev.type === 'hit' && exId != null) {
      const ex = this._getOrCreateExchange(exId, actorId, targetId, {
        unopposed: true,
        skillName,
        leftDice: ev.die ? [ev.die] : undefined,
      });
      ex.closing = false;
      ex.idleTimer = 0;

      let fm = ex.fighters.get(actorId);
      if (!fm) {
        fm = this._createFighterModule(actorId, targetId, skillName, ev.die ? [ev.die] : []);
        ex.fighters.set(actorId, fm);
      } else if (fm.barDice.length === 0 && ev.die) {
        fm.barDice = [normalizeDieSpec(ev.die, 0)];
        fm.initialDiceCount = Math.max(1, fm.barDice.length);
      }
      if (skillName) fm.skillName = skillName;
      if (ev.skillId) fm.skillId = ev.skillId;

      let totalMult = Number(ev.totalMult) || 1;
      if (ev.zones && typeof ev.zones === 'object') {
        totalMult = Object.values(ev.zones).reduce((acc, v) => acc * (Number(v) || 1), 1);
      }

      const critical = Boolean(ev.crit ?? ev.critical);
      const dmgType = ev.dmgType || ev.kind || ev.die?.kind || ev.die?.dmgType || 'slash';

      ex.animQueue.push({
        kind: 'hit',
        attackerId: actorId,
        targetId,
        skillId: ev.skillId ?? fm.skillId ?? null,
        skillType: ev.skillType ?? null,
        skillName: skillName || fm.skillName || null,
        dieIndex: Number.isFinite(Number(ev.dieIndex)) ? Number(ev.dieIndex) : 0,
        diceTotal: Number.isFinite(Number(ev.diceTotal)) ? Number(ev.diceTotal) : null,
        roll: Number(ev.roll ?? ev.die?.final ?? 1),
        die: ev.die || null,
        dmgType,
        damage: Number(ev.damage) || 0,
        shock: Number(ev.shock) || 0,
        critical,
        triggeredStagger: Boolean(ev.triggeredStagger),
        totalMult,
        effectText: ev.effectText || (ev.triggeredStagger ? '失衡！' : (critical ? '暴击命中' : '命中')),
      });
      return;
    }

    if ((ev.type === 'finish' || ev.type === 'stalemate') && exId != null) {
      const ex = this.exchanges.get(exId);
      if (ex) {
        ex.animQueue.push({ kind: 'finish' });
      }
    }
  }

  _stepExchangeChoreography(ex, dt) {
    const speedBoost = ex.animQueue.length > 2 ? 1.85 : (ex.animQueue.length > 0 ? 1.35 : 1.0);
    const stepDt = dt * speedBoost;

    // Step passive animations on all fighter modules in this exchange
    for (const fm of ex.fighters.values()) {
      fm.ringState.flashT = Math.max(0, fm.ringState.flashT - dt * 2.8);
      if (fm.ringState.flowActive) {
        fm.ringState.flowPhase += dt * 4.2;
      }
      if (fm.effectBanner.visible) fm.effectBanner.t += dt;
      if (fm.hitDamageIcon.visible) fm.hitDamageIcon.t += dt;

      for (let i = 0; i < fm.barDice.length; i++) {
        const d = fm.barDice[i];
        d.popT = Math.max(0, d.popT - dt * 4.5);
        if (d.rolling) {
          d.rx += d.spinX * dt;
          d.ry += d.spinY * dt;
          d.rz += d.spinZ * dt;
        } else if (d.shattering) {
          d.rx += 4.5 * dt;
          d.ry += 6.0 * dt;
        } else {
          d.ry += 0.55 * dt;
          d.rx = 0.36 + Math.sin(d.ry * 0.7 + i) * 0.12;
        }
      }

      if (fm.ringState.mode !== 'empty') {
        if (fm.ringState.rolling) {
          fm.ringState.rx += 15.5 * dt;
          fm.ringState.ry += 19.2 * dt;
          fm.ringState.rz += 10.4 * dt;
        } else {
          fm.ringState.ry += 0.85 * dt;
        }
      }
    }

    // Pop next beat if idle
    if (!ex.activeBeat) {
      if (ex.animQueue.length > 0) {
        const nextBeat = ex.animQueue.shift();
        if (nextBeat.kind === 'finish') {
          ex.closing = true;
          return;
        }
        this._beginBeat(ex, nextBeat);
      } else {
        ex.idleTimer += dt;
        if (ex.closing || ex.idleTimer > 4.5) {
          this.exchanges.delete(ex.id);
        }
        return;
      }
    }

    const beat = ex.activeBeat;
    ex.beatT += stepDt;

    if (beat.kind === 'clash') {
      const fL = ex.fighters.get(beat.leftId);
      const fR = ex.fighters.get(beat.rightId);
      const fighters = [fL, fR].filter(Boolean);

      if (ex.beatPhase === 'CLASH_ROLL') {
        const STAGGER = 0.08;
        const ROLL_DUR = 0.16;
        let allSettled = true;
        for (const [sideIdx, f] of [[0, fL], [1, fR]]) {
          if (!f) continue;
          const locked = sideIdx === 0 ? beat.leftLocked : beat.rightLocked;
          const rolls = sideIdx === 0 ? beat.leftRolls : beat.rightRolls;
          const diceMeta = sideIdx === 0 ? beat.leftDice : beat.rightDice;
          if (locked) continue;

          for (let i = 0; i < f.barDice.length; i++) {
            const d = f.barDice[i];
            const startAt = i * STAGGER;
            const settleAt = startAt + ROLL_DUR;
            if (ex.beatT >= startAt && !d.rollStarted) {
              d.rollStarted = true;
              d.rolling = true;
              d.showNumber = false;
            }
            if (ex.beatT >= settleAt && !d.rollSettled) {
              const targetVal = rolls[i] ?? diceMeta[i]?.final ?? d.min;
              d.value = Math.round(targetVal);
              d.showNumber = true;
              d.rolling = false;
              d.rollSettled = true;
              d.popT = 1.0;
              this.sound.playDiceTick(i);
            }
            if (!d.rollSettled) allSettled = false;
          }
        }
        if (allSettled && ex.beatT >= 0.14) {
          this._startClashProject(ex, beat);
        }
      } else if (ex.beatPhase === 'CLASH_PROJECT') {
        const DUR = 0.24;
        const p = Math.min(1, ex.beatT / DUR);
        for (const f of fighters) {
          f.ringState.progress = p;
          f.ringState.showNumber = p >= 0.42;
        }
        if (ex.beatT >= DUR) {
          ex.beatPhase = 'CLASH_IMPACT';
          ex.beatT = 0;
          ex.hitTriggered = false;
        }
      } else if (ex.beatPhase === 'CLASH_IMPACT') {
        const DUR = 0.24;
        if (!ex.hitTriggered && ex.beatT >= 0.06) {
          ex.hitTriggered = true;
          ex.clashCount = beat.clashCount || (ex.clashCount + 1);
          const aPos = this.agents.get(beat.leftId)?.pos || [0, SIM_CONFIG.SIDEWALK_Y, 0];
          const bPos = this.agents.get(beat.rightId)?.pos || aPos;
          const midPos = [
            (aPos[0] + bPos[0]) * 0.5,
            (aPos[1] + bPos[1]) * 0.5 + 1.25,
            (aPos[2] + bPos[2]) * 0.5,
          ];
          this.slashes.push(createClashVfxInstance(midPos, ex.clashCount, 0.88, Math.random));
          this.sound.playClashClang();
          for (const f of fighters) f.ringState.flashT = 1.0;
          this._beatSyncTriggers.push({
            type: 'CLASH_IMPACT',
            exchangeId: ex.id,
            leftId: beat.leftId,
            rightId: beat.rightId,
            winnerId: beat.winner || null,
            tie: !beat.winner,
            clashCount: ex.clashCount,
            leftSkillId: beat.leftSkillId || null,
            rightSkillId: beat.rightSkillId || null,
          });
        }
        if (ex.beatT >= DUR) {
          ex.beatPhase = 'CLASH_SHATTER';
          ex.beatT = 0;
          const loserId = beat.winner ? (beat.winner === beat.leftId ? beat.rightId : beat.leftId) : null;
          const loser = loserId ? ex.fighters.get(loserId) : null;
          if (loser && loser.barDice[0]) {
            loser.barDice[0].shattering = true;
            loser.barDice[0].shatterT = 0;
            this.sound.playDiceShatter();
          }
          this._beatSyncTriggers.push({
            type: 'CLASH_SHATTER',
            exchangeId: ex.id,
            leftId: beat.leftId,
            rightId: beat.rightId,
            winnerId: beat.winner || null,
            loserId,
            tie: !beat.winner,
            clashCount: ex.clashCount,
          });
        }
      } else if (ex.beatPhase === 'CLASH_SHATTER') {
        const DUR = beat.winner ? 0.26 : 0.16;
        const loserId = beat.winner ? (beat.winner === beat.leftId ? beat.rightId : beat.leftId) : null;
        const loser = loserId ? ex.fighters.get(loserId) : null;
        if (loser && loser.barDice[0]) {
          loser.barDice[0].shattering = true;
          loser.barDice[0].shatterT = Math.min(1, ex.beatT / DUR);
        }
        if (ex.beatT >= DUR) {
          if (loser) {
            loser.barDice.shift();
            loser.ringState.mode = 'empty';
            loser.ringState.dieRef = null;
            if (loser.barDice.length === 0) {
              loser.ringState.flowActive = false;
            }
          }
          const winner = beat.winner ? ex.fighters.get(beat.winner) : null;
          if (winner && (!loser || loser.barDice.length === 0)) {
            winner.ringState.mode = 'empty';
            winner.ringState.dieRef = null;
          }
          this._beatSyncTriggers.push({
            type: 'BEAT_END',
            exchangeId: ex.id,
            leftId: beat.leftId,
            rightId: beat.rightId,
          });
          ex.activeBeat = null;
          ex.beatPhase = 'IDLE';
        }
      }
      return;
    }

    if (beat.kind === 'hit') {
      const attacker = ex.fighters.get(beat.attackerId);
      const defender = this.agents.get(beat.targetId);
      if (!attacker) {
        ex.activeBeat = null;
        ex.beatPhase = 'IDLE';
        return;
      }

      if (ex.beatPhase === 'ATTACK_ENTER') {
        const DUR = 0.18;
        attacker.effectBanner.visible = false;
        attacker.hitDamageIcon.visible = false;
        attacker.ringState.progress = Math.min(1, ex.beatT / DUR);
        if (ex.beatT >= DUR) {
          const die = attacker.barDice[0] || normalizeDieSpec(beat.die, 0);
          die.value = Math.round(beat.roll);
          attacker.ringState.value = die.value;
          attacker.ringState.rolling = false;
          attacker.ringState.showNumber = true;
          attacker.ringState.flashT = 0.9;
          this.sound.playDiceTick(0);
          ex.beatPhase = 'ATTACK_STRIKE';
          ex.beatT = 0;
          ex.hitTriggered = false;
        }
      } else if (ex.beatPhase === 'ATTACK_STRIKE') {
        const DUR = 0.30;
        if (!ex.hitTriggered && ex.beatT >= 0.07) {
          ex.hitTriggered = true;
          const isStag = beat.triggeredStagger || defender?.staggered;
          this.sound.playHit(beat.dmgType || attacker.affinity, isStag);

          const style = AFFINITY_STYLES[attacker.affinity] || AFFINITY_STYLES.slash;
          attacker.effectBanner.visible = true;
          attacker.effectBanner.text = beat.effectText || '命中';
          attacker.effectBanner.color = isStag ? '#ffda5c' : style.bright;
          attacker.effectBanner.isMajor = Boolean(isStag || beat.critical);
          attacker.effectBanner.t = 0;

          attacker.hitDamageIcon.visible = true;
          attacker.hitDamageIcon.dmgType = beat.dmgType || 'slash';
          attacker.hitDamageIcon.t = 0;

          if (defender) {
            defender.hitFlash = 1.0;
            this._spawnHitVfx(this.agents.get(beat.attackerId), defender, beat, ex.strikeCounter++);
          }
          this._beatSyncTriggers.push({
            type: 'ATTACK_STRIKE',
            exchangeId: ex.id,
            attackerId: beat.attackerId,
            targetId: beat.targetId,
            skillId: beat.skillId || attacker.skillId || null,
            skillName: beat.skillName || attacker.skillName || null,
            dieIndex: beat.dieIndex ?? 0,
            diceTotal: beat.diceTotal ?? null,
            dmgType: beat.dmgType || 'slash',
            damage: beat.damage || 0,
            critical: Boolean(beat.critical),
            triggeredStagger: Boolean(beat.triggeredStagger),
          });
        }
        if (ex.beatT >= DUR) {
          ex.beatPhase = 'ATTACK_CONSUME';
          ex.beatT = 0;
          attacker.ringState.consumeT = 0;
        }
      } else if (ex.beatPhase === 'ATTACK_CONSUME') {
        const DUR = 0.18;
        attacker.ringState.consumeT = Math.min(1, ex.beatT / DUR);
        if (ex.beatT >= 0.12) {
          attacker.effectBanner.visible = false;
          attacker.hitDamageIcon.visible = false;
        }
        if (ex.beatT >= DUR) {
          attacker.barDice.shift();
          attacker.ringState.mode = 'empty';
          attacker.ringState.dieRef = null;
          attacker.ringState.showNumber = false;
          attacker.ringState.consumeT = 0;
          attacker.effectBanner.visible = false;
          attacker.hitDamageIcon.visible = false;
          if (attacker.barDice.length === 0) {
            attacker.ringState.flowActive = false;
          }
          this._beatSyncTriggers.push({
            type: 'BEAT_END',
            exchangeId: ex.id,
            leftId: beat.attackerId,
            rightId: beat.targetId,
          });
          ex.activeBeat = null;
          ex.beatPhase = 'IDLE';
        }
      }
    }
  }

  _beginBeat(ex, beat) {
    ex.activeBeat = beat;
    ex.beatT = 0;
    ex.hitTriggered = false;

    if (beat.kind === 'clash') {
      ex.beatPhase = 'CLASH_ROLL';
      this._beatSyncTriggers.push({
        type: 'BEAT_START',
        exchangeId: ex.id,
        beatKind: 'clash',
        leftId: beat.leftId,
        rightId: beat.rightId,
        winnerId: beat.winner || null,
        tie: !beat.winner,
        clashCount: beat.clashCount || (ex.clashCount + 1),
        leftSkillId: beat.leftSkillId || null,
        rightSkillId: beat.rightSkillId || null,
      });
      for (const [fid, locked, diceArr] of [
        [beat.leftId, beat.leftLocked, beat.leftDice],
        [beat.rightId, beat.rightLocked, beat.rightDice],
      ]) {
        const f = ex.fighters.get(fid);
        if (!f) continue;
        // Re-sync barDice length if skills modified dice count
        if (Array.isArray(diceArr) && diceArr.length > 0 && f.barDice.length !== diceArr.length && !locked) {
          f.barDice = diceArr.map((d, i) => normalizeDieSpec(d, i));
          f.initialDiceCount = Math.max(f.initialDiceCount, f.barDice.length);
        }
        f.ringState.flowActive = true;
        f.ringState.mode = 'empty';
        f.ringState.dieRef = null;
        f.ringState.showNumber = false;
        f.effectBanner.visible = false;
        f.hitDamageIcon.visible = false;

        for (const d of f.barDice) {
          d.inBar = true;
          d.shattering = false;
          d.shatterT = 0;
          if (locked) {
            d.locked = true;
            d.showNumber = true;
            d.rolling = false;
            d.rollStarted = true;
            d.rollSettled = true;
          } else {
            d.locked = false;
            d.showNumber = false;
            d.rolling = false;
            d.rollStarted = false;
            d.rollSettled = false;
          }
        }
      }
      return;
    }

    if (beat.kind === 'hit') {
      const attacker = ex.fighters.get(beat.attackerId);
      if (!attacker) return;
      if (attacker.barDice.length === 0) {
        attacker.barDice.push(normalizeDieSpec(beat.die, 0));
      }
      const die = attacker.barDice[0];
      die.inBar = false;
      die.locked = false;
      die.shattering = false;
      attacker.effectBanner.visible = false;
      attacker.hitDamageIcon.visible = false;
      attacker.ringState.flowActive = true;
      attacker.ringState.mode = 'enter';
      attacker.ringState.dieRef = die;
      attacker.ringState.fromSlotIdx = die.homeSlotIdx;
      attacker.ringState.sides = die.sides;
      attacker.ringState.isOverflow = die.isOverflow;
      attacker.ringState.progress = 0;
      attacker.ringState.rolling = true;
      attacker.ringState.showNumber = false;
      attacker.ringState.consumeT = 0;
      ex.beatPhase = 'ATTACK_ENTER';
      this._beatSyncTriggers.push({
        type: 'BEAT_START',
        exchangeId: ex.id,
        beatKind: 'hit',
        attackerId: beat.attackerId,
        targetId: beat.targetId,
        skillId: beat.skillId || attacker.skillId || null,
        skillName: beat.skillName || attacker.skillName || null,
        dieIndex: beat.dieIndex ?? 0,
        diceTotal: beat.diceTotal ?? null,
        dmgType: beat.dmgType || 'slash',
        critical: Boolean(beat.critical),
        triggeredStagger: Boolean(beat.triggeredStagger),
      });
    }
  }

  _startClashProject(ex, beat) {
    ex.beatPhase = 'CLASH_PROJECT';
    ex.beatT = 0;
    for (const [fid, score] of [
      [beat.leftId, beat.leftScore],
      [beat.rightId, beat.rightScore],
    ]) {
      const f = ex.fighters.get(fid);
      if (!f || f.barDice.length === 0) continue;
      let bestIdx = 0;
      let bestVal = -Infinity;
      for (let i = 0; i < f.barDice.length; i++) {
        if (f.barDice[i].value > bestVal) {
          bestVal = f.barDice[i].value;
          bestIdx = i;
        }
      }
      const maxDie = f.barDice[bestIdx];
      maxDie.inBar = true;
      maxDie.popT = 1.0;
      f.ringState.mode = 'project';
      f.ringState.dieRef = maxDie;
      f.ringState.fromSlotIdx = maxDie.homeSlotIdx;
      f.ringState.sides = maxDie.sides;
      f.ringState.isOverflow = maxDie.isOverflow;
      f.ringState.value = typeof score === 'number' ? Math.round(score) : maxDie.value;
      f.ringState.progress = 0;
      f.ringState.showNumber = false;
      f.ringState.rolling = false;
      f.ringState.rx = maxDie.rx;
      f.ringState.ry = maxDie.ry;
      f.ringState.rz = maxDie.rz;
    }
    this.sound.playProjectBeam();
  }

  _spawnHitVfx(attackerAgent, defenderAgent, beat, strikeIndex) {
    const atkPos = attackerAgent?.pos || defenderAgent.pos;
    const defPos = defenderAgent.pos;
    const dx = defPos[0] - atkPos[0];
    const dz = defPos[2] - atkPos[2];
    const dist = Math.hypot(dx, dz);
    const dirX = dist > 1e-3 ? dx / dist : 1;
    const isRanged = attackerAgent?.archetypeId === 'sniper_owl' || attackerAgent?.archetypeId === 'carbine_raider';
    const style = AFFINITY_STYLES[beat.dmgType] || AFFINITY_STYLES.slash;
    const targetPos = [defPos[0], defPos[1] + 1.15, defPos[2]];

    if (isRanged) {
      this.slashes.push({
        type: 'tracer',
        fromPos: [atkPos[0] + dirX * 0.65, atkPos[1] + 1.08, atkPos[2]],
        worldPos: targetPos,
        life: 0,
        maxLife: 0.22,
        color: style.bright,
      });
    } else {
      this.slashes.push({
        type: 'slash_arc',
        worldPos: targetPos,
        dir: dirX >= 0 ? 1 : -1,
        angle: -0.75 + (strikeIndex % 3) * 0.65,
        life: 0,
        maxLife: 0.28,
        color: style.bright,
        core: '#fff8e8',
      });
    }

    for (let i = 0; i < 14; i++) {
      const ang = (dirX >= 0 ? -0.9 : Math.PI - 0.9) + Math.random() * 1.8;
      const spd = 85 + Math.random() * 190;
      this.sparks.push({
        worldPos: targetPos,
        ox: 0,
        oy: 0,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 30,
        life: 0,
        maxLife: 0.24 + Math.random() * 0.20,
        color: i % 2 === 0 ? '#fff5d0' : style.bright,
        size: 2.2 + Math.random() * 2.0,
      });
    }

    if (beat.damage > 0) {
      const dmgInt = Math.max(1, Math.round(beat.damage));
      const subTag = beat.triggeredStagger
        ? '失衡！'
        : (defenderAgent.staggered ? '致命 2.0×' : (beat.totalMult >= 1.2 ? `${beat.totalMult.toFixed(1)}×` : ''));
      this.popups.push({
        worldPos: [defPos[0] - dirX * 0.12, defPos[1] + 1.55, defPos[2]],
        text: `${dmgInt}`,
        subTag,
        color: beat.triggeredStagger || defenderAgent.staggered ? '#ffd95e' : '#fff2d6',
        stroke: beat.triggeredStagger || defenderAgent.staggered ? '#8c1d18' : '#1c1215',
        isMajor: Boolean(beat.triggeredStagger || defenderAgent.staggered),
        life: 0,
        maxLife: 0.72,
        jitterX: (Math.random() - 0.5) * 16,
      });
    }
  }

  _stepVfxAndAgents(dt, projCtx) {
    // Sync agent live interpolated world positions from WorldRenderer
    for (const [id, st] of this.agents) {
      if (projCtx && typeof projCtx.getAgentWorldPos === 'function') {
        const wp = projCtx.getAgentWorldPos(id);
        if (wp) {
          st.pos = [wp[0], wp[1], wp[2]];
        }
      }
      st.displayHp += (st.hp - st.displayHp) * Math.min(1, dt * 15);
      st.displayBalance += (st.balance - st.displayBalance) * Math.min(1, dt * 15);
      if (st.hpLagDelay > 0) {
        st.hpLagDelay = Math.max(0, st.hpLagDelay - dt);
      } else {
        st.lagHp += (st.hp - st.lagHp) * Math.min(1, dt * 4.2);
        if (st.lagHp < st.hp) st.lagHp = st.hp;
      }
      if (st.balLagDelay > 0) {
        st.balLagDelay = Math.max(0, st.balLagDelay - dt);
      } else {
        st.lagBalance += (st.balance - st.lagBalance) * Math.min(1, dt * 4.5);
        if (st.lagBalance < st.balance) st.lagBalance = st.balance;
      }
      st.hitFlash = Math.max(0, st.hitFlash - dt * 3.8);
    }

    for (const ex of this.exchanges.values()) {
      this._stepExchangeChoreography(ex, dt);
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      s.ox += s.vx * dt;
      s.oy += s.vy * dt;
      s.vy += 420 * dt;
      if (s.life >= s.maxLife) this.sparks.splice(i, 1);
    }

    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const sl = this.slashes[i];
      if (sl.type === 'clash_ring') {
        stepClashVfx(sl, dt);
      } else {
        sl.life += dt;
      }
      if (sl.life >= sl.maxLife) this.slashes.splice(i, 1);
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      this.popups[i].life += dt;
      if (this.popups[i].life >= this.popups[i].maxLife) this.popups.splice(i, 1);
    }
  }

  _computeModuleLayout(fm, vp, viewMatrix, width, height, projCtx) {
    const selfAgent = this.agents.get(fm.agentId);
    if (!selfAgent || selfAgent.retreated) return null;

    const selfFootPos = selfAgent.pos;
    const headPos = projCtx?.getAgentHeadWorldPos?.(fm.agentId) || [selfFootPos[0], selfFootPos[1] + 1.88, selfFootPos[2]];
    const projSelf = projectWorldPoint(selfFootPos, vp, viewMatrix, width, height);

    let isLeftOnScreen = true;
    if (fm.opponentId && this.agents.has(fm.opponentId)) {
      const oppAgent = this.agents.get(fm.opponentId);
      const projOpp = projectWorldPoint(oppAgent.pos, vp, viewMatrix, width, height);
      isLeftOnScreen = projSelf.sx <= projOpp.sx;
    } else {
      isLeftOnScreen = resolveAgentSideIsAlly(selfAgent);
    }

    // Left baseline: dir = +1 (ring on right/inner side, bar extends left)
    // Right mirrored: dir = -1 (ring on left/inner side, bar extends right)
    const dir = isLeftOnScreen ? 1 : -1;
    const basis = computeGroundBasis(viewMatrix);
    const hudAnchorX = 0.44;
    const hudOffsetXZ = isLeftOnScreen ? -hudAnchorX : hudAnchorX;
    const anchorWorld = [
      selfFootPos[0] + basis.rightXZ[0] * hudOffsetXZ,
      headPos[1] + 0.45,
      selfFootPos[2] + basis.rightXZ[2] * hudOffsetXZ,
    ];

    const proj = projectWorldPoint(anchorWorld, vp, viewMatrix, width, height);
    if (!proj.visible) return null;

    const charCenterWorld = [selfFootPos[0], selfFootPos[1] + 0.85, selfFootPos[2]];
    const charCenterProj = projectWorldPoint(charCenterWorld, vp, viewMatrix, width, height);

    // 1:1 aspect-independent world-projected scale lock via computeWorldPixelsPerMeter
    const ppm = computeWorldPixelsPerMeter(charCenterWorld, vp, viewMatrix, width, height);
    const scale = Math.max(0.62, Math.min(1.45, (ppm / REF_PPM) * 1.45));

    const barW = HUD_BASE.barW * scale;
    const barH = HUD_BASE.barH * scale;
    const ringR = HUD_BASE.ringR * scale;
    const ringOverlap = HUD_BASE.ringOverlap * scale;
    const diceSize = HUD_BASE.diceSize * scale;
    const diceGap = HUD_BASE.diceGap * scale;

    const ringX = proj.sx;
    const ringY = proj.sy;

    const barInnerX = ringX - dir * (ringR - ringOverlap);
    const barOuterX = barInnerX - dir * barW;
    const barLeft = Math.min(barInnerX, barOuterX);
    const barRight = Math.max(barInnerX, barOuterX);
    const barCenterX = (barLeft + barRight) * 0.5;
    const barCenterY = ringY;

    const slotCount = Math.max(fm.initialDiceCount || 1, fm.barDice.length);
    const slots = [];
    const diceRowY = barCenterY + HUD_BASE.diceYOffset * scale;
    const firstSlotOffset = ringR + diceSize * 0.52;
    for (let i = 0; i < slotCount; i++) {
      const sx = ringX - dir * (firstSlotOffset + i * (diceSize + diceGap));
      slots.push({ x: sx, y: diceRowY, size: diceSize });
    }

    return {
      isLeft: isLeftOnScreen,
      dir,
      scale,
      viewDepth: charCenterProj.viewDepth,
      visible: proj.visible,
      ringX,
      ringY,
      ringR,
      barLeft,
      barRight,
      barInnerX,
      barOuterX,
      barCenterX,
      barCenterY,
      barW,
      barH,
      diceSize,
      diceRowY,
      slots,
      nameX: barCenterX,
      nameY: barCenterY + HUD_BASE.nameYOffset * scale,
      effectX: barCenterX,
      effectY: barCenterY + HUD_BASE.effectYOffset * scale,
      dmgIconX: ringX,
      dmgIconY: ringY + ringR + 18 * scale,
      dmgIconR: 15.5 * scale,
    };
  }

  /**
   * Step choreography beat clocks, VFX lifetimes & HP/balance bar smoothing.
   * Call BEFORE `WorldRenderer.render(dt, overlay.getBeatSyncFrame())` for exact 0-frame-drift lockstep!
   */
  step(dt = 0.016, projCtx = null) {
    const safeDt = Math.min(0.1, Math.max(0.0001, Number(dt) || 0.016));
    this._elapsed += safeDt;
    this._beatSyncTriggers.length = 0;
    this._stepVfxAndAgents(safeDt, projCtx);
    this._steppedThisFrame = true;
  }

  /**
   * Export authoritative beat progress & exact frame trigger events for WorldRenderer 3D character lockstep.
   */
  getBeatSyncFrame() {
    const activeExchanges = [];
    for (const ex of this.exchanges.values()) {
      const beat = ex.activeBeat;
      if (!beat) continue;
      const speedBoost = ex.animQueue.length > 2 ? 1.85 : (ex.animQueue.length > 0 ? 1.35 : 1.0);
      let normT = 0;
      if (beat.kind === 'clash') {
        if (ex.beatPhase === 'CLASH_ROLL') {
          normT = Math.min(0.22, (ex.beatT / 0.24) * 0.22);
        } else if (ex.beatPhase === 'CLASH_PROJECT') {
          normT = 0.22 + Math.min(1, ex.beatT / 0.24) * 0.14;
        } else if (ex.beatPhase === 'CLASH_IMPACT') {
          if (ex.beatT < 0.06) {
            normT = 0.36 + (ex.beatT / 0.06) * 0.09;
          } else {
            normT = 0.45 + Math.min(1, (ex.beatT - 0.06) / 0.18) * 0.20;
          }
        } else if (ex.beatPhase === 'CLASH_SHATTER') {
          const dur = beat.winner ? 0.26 : 0.16;
          normT = 0.65 + Math.min(1, ex.beatT / dur) * 0.34;
        }
        activeExchanges.push({
          exchangeId: ex.id,
          beatKind: 'clash',
          beatPhase: ex.beatPhase,
          normT,
          speedBoost,
          leftId: beat.leftId,
          rightId: beat.rightId,
          winnerId: beat.winner || null,
          tie: !beat.winner,
          clashCount: ex.clashCount || beat.clashCount || 1,
        });
      } else if (beat.kind === 'hit') {
        if (ex.beatPhase === 'ATTACK_ENTER') {
          normT = Math.min(0.30, (ex.beatT / 0.18) * 0.30);
        } else if (ex.beatPhase === 'ATTACK_STRIKE') {
          if (ex.beatT < 0.07) {
            normT = 0.30 + (ex.beatT / 0.07) * 0.12;
          } else {
            normT = 0.42 + Math.min(1, (ex.beatT - 0.07) / 0.23) * 0.34;
          }
        } else if (ex.beatPhase === 'ATTACK_CONSUME') {
          normT = 0.76 + Math.min(1, ex.beatT / 0.18) * 0.23;
        }
        activeExchanges.push({
          exchangeId: ex.id,
          beatKind: 'hit',
          beatPhase: ex.beatPhase,
          normT,
          speedBoost,
          attackerId: beat.attackerId,
          targetId: beat.targetId,
          skillId: beat.skillId || null,
          skillName: beat.skillName || null,
          dieIndex: beat.dieIndex ?? 0,
          diceTotal: beat.diceTotal ?? null,
          dmgType: beat.dmgType || 'slash',
          critical: Boolean(beat.critical),
          triggeredStagger: Boolean(beat.triggeredStagger),
        });
      }
    }
    return {
      exchanges: activeExchanges,
      triggers: this._beatSyncTriggers,
    };
  }

  /**
   * Draw all 3D-projected foot rings, polyhedral dice modules, clash numerals & popups using latest projCtx.
   */
  draw(projCtx = null) {
    // Sync agent live interpolated world positions (including freshly applied 3D lunge/clash offsets!)
    if (projCtx && typeof projCtx.getAgentWorldPos === 'function') {
      for (const [id, st] of this.agents) {
        const wp = projCtx.getAgentWorldPos(id);
        if (wp) {
          st.pos = [wp[0], wp[1], wp[2]];
        }
      }
    }

    const ctx = this.ctx;
    const width = projCtx?.width || this.width;
    const height = projCtx?.height || this.height;
    const scaleX = this.canvas.width / Math.max(1, width);
    const scaleY = this.canvas.height / Math.max(1, height);

    ctx.save();
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (!projCtx || !projCtx.viewProjMatrix || !projCtx.viewMatrix) {
      ctx.restore();
      this._steppedThisFrame = false;
      return;
    }

    const vp = projCtx.viewProjMatrix;
    const view = projCtx.viewMatrix;

    // 1. Draw True 3D Ground Foot Rings for ALL active on-field agents (depth sorted back-to-front)
    const footEntries = [];
    for (const agent of this.agents.values()) {
      if (agent.retreated) continue;
      const centerProj = projectWorldPoint([agent.pos[0], agent.pos[1] + 0.5, agent.pos[2]], vp, view, width, height);
      if (!centerProj.visible) continue;
      footEntries.push({ agent, viewDepth: centerProj.viewDepth });
    }
    footEntries.sort((a, b) => b.viewDepth - a.viewDepth);
    for (const fe of footEntries) {
      this._drawFootRing(ctx, fe.agent, vp, view, width, height, this._elapsed);
    }

    // 1.3 Draw Crisp 3D-Projected Action Mode Trajectories & Anchor Tethers
    this._drawActionTrajectories(ctx, vp, view, width, height, projCtx);

    // 1.5 Draw Limbus-Style Clash & Targeting Arcs between active combatants
    this._drawTargetingArcs(ctx, vp, view, width, height, projCtx);

    // 1.8 Draw 3D Building Capture & Facility Signposts
    this._drawBuildingTags(ctx, vp, view, width, height, projCtx);

    // 2. Collect all active Clash/Strike Floating Modules (100% parity — never dim or hide!)
    const moduleEntries = [];
    const diceRequests = [];
    const activeModuleAgentIds = new Set();

    for (const ex of this.exchanges.values()) {
      for (const fm of ex.fighters.values()) {
        const layout = this._computeModuleLayout(fm, vp, view, width, height, projCtx);
        if (!layout) continue;
        const agent = this.agents.get(fm.agentId);
        const style = AFFINITY_STYLES[fm.affinity] || AFFINITY_STYLES.slash;
        const isAllySide = agent ? resolveAgentSideIsAlly(agent) : layout.isLeft;
        const baseCol = isAllySide ? [0.16, 0.22, 0.34] : [0.28, 0.14, 0.18];
        const edgeCol = hexToRgb01(style.bright);
        const overflowBase = [0.42, 0.30, 0.10];
        const overflowEdge = [1.0, 0.88, 0.42];

        const barReqs = [];
        for (let di = 0; di < fm.barDice.length; di++) {
          const d = fm.barDice[di];
          if (!d.inBar) {
            barReqs.push(null);
            continue;
          }
          const isProjectedSource = fm.ringState.mode === 'project' && fm.ringState.dieRef === d;
          const req = {
            sides: d.sides,
            rx: d.rx,
            ry: d.ry,
            rz: d.rz,
            explode: d.shattering ? d.shatterT : 0,
            hologram: false,
            highlight: (isProjectedSource || d.locked) ? 0.9 : (d.popT * 0.7),
            scaleMul: 1.0 + d.popT * 0.14,
            baseColor: d.isOverflow ? overflowBase : baseCol,
            edgeColor: d.isOverflow ? overflowEdge : (isProjectedSource ? [1.0, 0.88, 0.48] : edgeCol),
          };
          diceRequests.push(req);
          barReqs.push(req);
        }

        let ringReq = null;
        if (fm.ringState.mode !== 'empty') {
          const rs = fm.ringState;
          const isProj = rs.mode === 'project';
          ringReq = {
            sides: rs.sides,
            rx: rs.rx,
            ry: rs.ry,
            rz: rs.rz,
            explode: rs.consumeT > 0 ? rs.consumeT * 0.85 : 0,
            hologram: isProj,
            highlight: 1.0,
            scaleMul: 1.06 * (1.0 - rs.consumeT * 0.35),
            baseColor: rs.isOverflow ? overflowBase : baseCol,
            edgeColor: rs.isOverflow ? overflowEdge : (isProj ? [1.0, 0.90, 0.50] : edgeCol),
          };
          diceRequests.push(ringReq);
        }

        moduleEntries.push({ fm, agent, layout, style, barReqs, ringReq });
        activeModuleAgentIds.add(fm.agentId);
      }
    }

    // 2.5 Draw 3D Agent Identity Nameplates (Emblem + Squad # + Name + Status Pill)
    this._drawAgentIdentityTags(ctx, vp, view, width, height, projCtx, activeModuleAgentIds);

    // Render all 3D polyhedral dice into offscreen WebGL1 atlas in one batch
    this.diceRenderer.renderRequests(diceRequests);

    // 3. Draw Combat VFX (Clash Counter Numerals + Sparks + Slash Arcs)
    this._drawVfx(ctx, vp, view, width, height);

    // 4. Draw all Floating Limbus Modules sorted back-to-front with 100% parity
    moduleEntries.sort((a, b) => b.layout.viewDepth - a.layout.viewDepth);
    for (const e of moduleEntries) {
      this._drawLimbusModule(ctx, e);
    }

    // 5. Draw Damage Popups
    this._drawPopups(ctx, vp, view, width, height);

    // 6. Draw Active HUD Card <-> 3D Agent Glowing Connector Tether
    this._drawCardToAgentTether(ctx, vp, view, width, height, projCtx);

    // 7. Draw 3D Clickable Side Q/E Skill Pod beside focused friendly in-combat agent
    this._drawWorldCombatSkillPod(ctx, vp, view, width, height, projCtx);

    // 7.5 Draw In-World Clickable Engagement Zone Tactic Bars directly above active skirmishes
    this._drawEngagementZoneControls(ctx, vp, view, width, height, projCtx);

    // 8. Draw Space-Hold Anchor Lock Tracking Indicator
    this._drawAnchorTrackingHud(ctx, vp, view, width, height, projCtx);

    // Decay world Q/E flash timers
    for (const [k, v] of this._worldSkillFlash) {
      const next = v - 0.06;
      if (next <= 0) this._worldSkillFlash.delete(k);
      else this._worldSkillFlash.set(k, next);
    }

    ctx.restore();
    this._steppedThisFrame = false;
  }

  /**
   * Backwards-compatible unified render call (steps choreography + draws overlay).
   */
  render(dt = 0.016, projCtx = null) {
    if (!this._steppedThisFrame) {
      this.step(dt, projCtx);
    }
    this.draw(projCtx);
  }

  _traceGroundPoly(ctx, pts, close) {
    if (!pts || pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].sx, pts[0].sy);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].sx, pts[i].sy);
    if (close) ctx.closePath();
  }

  _traceGroundRibbon(ctx, centerPos, basis, rIn, rOut, startTh, endTh, segs, chamferRad, vp, view, width, height) {
    const ch = chamferRad || 0;
    const outerPts = projectGroundArcPoints(centerPos, basis, rOut, startTh - ch, endTh + ch, segs, vp, view, width, height);
    const innerPts = projectGroundArcPoints(centerPos, basis, rIn, endTh, startTh, segs, vp, view, width, height);
    ctx.beginPath();
    ctx.moveTo(outerPts[0].sx, outerPts[0].sy);
    for (let i = 1; i < outerPts.length; i++) ctx.lineTo(outerPts[i].sx, outerPts[i].sy);
    for (let i = 0; i < innerPts.length; i++) ctx.lineTo(innerPts[i].sx, innerPts[i].sy);
    ctx.closePath();
    return { outerPts, innerPts };
  }

  _drawFootRing(ctx, f, vp, view, width, height, time) {
    const footCenter = projectWorldPoint([f.pos[0], f.pos[1] + FOOT_WORLD_RADII.floorY, f.pos[2]], vp, view, width, height);
    if (!footCenter.visible) return;

    const rawScale = computeCharacterBoundScale([f.pos[0], f.pos[1] + 0.85, f.pos[2]], vp, view, width, height);
    const s = Math.max(0.45, rawScale);
    const fm = computeProjectedFootMetrics(f.pos, vp, view, width, height);
    const basis = fm.basis;
    const R = FOOT_WORLD_RADII;
    const pal = f.palette || getAgentFactionPalette(f);
    const isAlly = pal.isAlly;

    ctx.save();

    // LAYER 1 (INNERMOST): TRUE 3D GROUND-PROJECTED 360° FACTION TACTICAL HALO
    const glowPts = projectGroundArcPoints(f.pos, basis, R.faction, 0, Math.PI * 2, 36, vp, view, width, height);
    this._traceGroundPoly(ctx, glowPts, true);
    const auraGrad = ctx.createRadialGradient(
      footCenter.sx, footCenter.sy, Math.max(1, fm.conePxRx * 0.55),
      footCenter.sx, footCenter.sy, Math.max(2, fm.factionPxRx * 1.08),
    );
    if (isAlly) {
      auraGrad.addColorStop(0.0, 'rgba(28, 128, 255, 0.04)');
      auraGrad.addColorStop(0.68, 'rgba(42, 168, 255, 0.18)');
      auraGrad.addColorStop(1.0, 'rgba(92, 212, 255, 0.34)');
    } else {
      auraGrad.addColorStop(0.0, 'rgba(220, 28, 38, 0.05)');
      auraGrad.addColorStop(0.68, 'rgba(232, 36, 48, 0.20)');
      auraGrad.addColorStop(1.0, 'rgba(255, 72, 76, 0.36)');
    }
    ctx.fillStyle = auraGrad;
    ctx.fill();

    this._traceGroundRibbon(ctx, f.pos, basis, R.faction - 0.032, R.faction + 0.022, 0, Math.PI * 2, 40, 0, vp, view, width, height);
    ctx.fillStyle = 'rgba(8, 9, 14, 0.72)';
    ctx.fill();

    this._traceGroundPoly(ctx, glowPts, true);
    ctx.strokeStyle = pal.main;
    ctx.lineWidth = Math.max(1.4, 2.5 * rawScale);
    ctx.stroke();

    const innerFacPts = projectGroundArcPoints(f.pos, basis, R.factionInner, 0, Math.PI * 2, 36, vp, view, width, height);
    this._traceGroundPoly(ctx, innerFacPts, true);
    ctx.strokeStyle = pal.inner;
    ctx.lineWidth = Math.max(0.8, 1.1 * rawScale);
    ctx.stroke();

    const orbitPhase = time * (isAlly ? 0.38 : -0.38);
    ctx.strokeStyle = pal.ticks;
    ctx.lineWidth = Math.max(1.0, 1.8 * rawScale);
    for (let seg = 0; seg < 4; seg++) {
      const a0 = orbitPhase + seg * (Math.PI * 0.5) + 0.14;
      const a1 = a0 + 0.58;
      const arcPts = projectGroundArcPoints(f.pos, basis, R.factionTicks, a0, a1, 8, vp, view, width, height);
      this._traceGroundPoly(ctx, arcPts, false);
      ctx.stroke();

      const tickA = orbitPhase + seg * (Math.PI * 0.5);
      const pIn = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, R.faction - 0.025, tickA), vp, view, width, height);
      const pOut = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, R.faction + 0.048, tickA), vp, view, width, height);
      ctx.beginPath();
      ctx.moveTo(pIn.sx, pIn.sy);
      ctx.lineTo(pOut.sx, pOut.sy);
      ctx.stroke();
    }

    // LAYER 2 (MIDDLE): TRUE 3D GROUND-PROJECTED 180° BALANCE ARC (Left 0% -> Right 100%)
    const balRatio = f.staggered ? 0 : Math.max(0, Math.min(1, f.displayBalance / Math.max(1, f.maxBalance)));
    const lagBalRatio = f.staggered
      ? Math.max(0, Math.min(1, f.lagBalance / Math.max(1, f.maxBalance)))
      : Math.max(balRatio, Math.min(1, f.lagBalance / Math.max(1, f.maxBalance)));
    const chamferBal = 0.042;

    if (f.staggered) {
      // 6 cold-gray jagged shattered arc shards (zero "失衡 2.0×" text)
      const shardCount = 6;
      const crackGap = 0.068;
      const segSpan = (Math.PI - crackGap * (shardCount - 1)) / shardCount;
      for (let si = 0; si < shardCount; si++) {
        const sStart = Math.PI - si * (segSpan + crackGap);
        const sEnd = sStart - segSpan;
        const dr = (si % 2 === 0 ? 0.012 : -0.014) + ((si === 2 || si === 3) ? 0.010 : 0);
        const rInS = R.balInner + dr;
        const rOutS = R.balOuter + dr;
        const outerPts = projectGroundArcPoints(f.pos, basis, rOutS, sStart, sEnd, 6, vp, view, width, height);
        const innerPts = projectGroundArcPoints(f.pos, basis, rInS, sEnd, sStart, 6, vp, view, width, height);

        const midR = (rInS + rOutS) * 0.5;
        const jagRight = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, midR, sEnd - 0.022), vp, view, width, height);
        const jagLeft = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, midR, sStart + 0.022), vp, view, width, height);

        ctx.beginPath();
        ctx.moveTo(outerPts[0].sx, outerPts[0].sy);
        for (let k = 1; k < outerPts.length; k++) ctx.lineTo(outerPts[k].sx, outerPts[k].sy);
        if (si < shardCount - 1) ctx.lineTo(jagRight.sx, jagRight.sy);
        for (let k = 0; k < innerPts.length; k++) ctx.lineTo(innerPts[k].sx, innerPts[k].sy);
        if (si > 0) ctx.lineTo(jagLeft.sx, jagLeft.sy);
        ctx.closePath();

        const shGrad = ctx.createLinearGradient(outerPts[0].sx, outerPts[0].sy, innerPts[0].sx, innerPts[0].sy);
        shGrad.addColorStop(0.0, '#767a84');
        shGrad.addColorStop(0.55, '#4c5059');
        shGrad.addColorStop(1.0, '#2f3239');
        ctx.fillStyle = shGrad;
        ctx.fill();

        ctx.strokeStyle = 'rgba(10, 11, 15, 0.94)';
        ctx.lineWidth = Math.max(1.0, 1.5 * rawScale);
        ctx.stroke();

        this._traceGroundPoly(ctx, outerPts, false);
        ctx.strokeStyle = 'rgba(202, 206, 216, 0.45)';
        ctx.lineWidth = Math.max(0.7, 1.0 * rawScale);
        ctx.stroke();

        if (si < shardCount - 1) {
          const gapTh = sEnd - crackGap * 0.5;
          const chipR = (si % 2 === 0) ? (R.balOuter + 0.024) : (R.balInner - 0.018);
          const c0 = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, chipR, gapTh), vp, view, width, height);
          const c1 = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, chipR + 0.022, gapTh + 0.026), vp, view, width, height);
          const c2 = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, chipR - 0.014, gapTh - 0.024), vp, view, width, height);
          ctx.beginPath();
          ctx.moveTo(c0.sx, c0.sy);
          ctx.lineTo(c1.sx, c1.sy);
          ctx.lineTo(c2.sx, c2.sy);
          ctx.closePath();
          ctx.fillStyle = '#5c606a';
          ctx.fill();
        }
      }
    } else {
      this._traceGroundRibbon(ctx, f.pos, basis, R.balInner, R.balOuter, Math.PI, 0, 28, chamferBal, vp, view, width, height);
      ctx.fillStyle = 'rgba(10, 10, 16, 0.86)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 224, 152, 0.34)';
      ctx.lineWidth = Math.max(0.9, 1.25 * rawScale);
      ctx.stroke();

      if (lagBalRatio - balRatio > 0.008) {
        const lagStart = Math.PI * (1 - balRatio);
        const lagEnd = Math.PI * (1 - lagBalRatio);
        this._traceGroundRibbon(ctx, f.pos, basis, R.balInner + 0.008, R.balOuter - 0.008, lagStart, lagEnd, 14, 0, vp, view, width, height);
        ctx.fillStyle = 'rgba(255, 242, 198, 0.86)';
        ctx.fill();
      }

      if (balRatio > 0.004) {
        const balEnd = Math.PI * (1 - balRatio);
        const balSegs = Math.max(6, Math.round(26 * balRatio));
        const bRibbon = this._traceGroundRibbon(
          ctx, f.pos, basis, R.balInner + 0.008, R.balOuter - 0.008, Math.PI, balEnd,
          balSegs, balRatio > 0.96 ? chamferBal * 0.7 : 0, vp, view, width, height,
        );
        const pLeftB = bRibbon.outerPts[0];
        const pRightB = bRibbon.outerPts[bRibbon.outerPts.length - 1];
        const bGrad = ctx.createLinearGradient(pLeftB.sx, pLeftB.sy, pRightB.sx, pRightB.sy);
        bGrad.addColorStop(0.0, '#b86b12');
        bGrad.addColorStop(0.58, '#f0b22c');
        bGrad.addColorStop(0.92, '#ffe066');
        bGrad.addColorStop(1.0, '#fff6c4');
        ctx.fillStyle = bGrad;
        ctx.fill();

        this._traceGroundPoly(ctx, bRibbon.outerPts, false);
        ctx.strokeStyle = 'rgba(255, 248, 210, 0.72)';
        ctx.lineWidth = Math.max(0.8, 1.15 * rawScale);
        ctx.stroke();

        const leadIn = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, R.balInner + 0.005, balEnd), vp, view, width, height);
        const leadOut = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, R.balOuter - 0.005, balEnd), vp, view, width, height);
        ctx.beginPath();
        ctx.moveTo(leadIn.sx, leadIn.sy);
        ctx.lineTo(leadOut.sx, leadOut.sy);
        ctx.strokeStyle = '#fff9dc';
        ctx.lineWidth = Math.max(1.3, 2.2 * rawScale);
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(10, 10, 16, 0.65)';
      ctx.lineWidth = Math.max(0.8, 1.2 * rawScale);
      for (const frac of [0.25, 0.5, 0.75]) {
        const th = Math.PI * (1 - frac);
        const tIn = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, R.balInner + 0.004, th), vp, view, width, height);
        const tOut = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, R.balOuter - 0.004, th), vp, view, width, height);
        ctx.beginPath();
        ctx.moveTo(tIn.sx, tIn.sy);
        ctx.lineTo(tOut.sx, tOut.sy);
        ctx.stroke();
      }
    }

    // LAYER 3 (OUTERMOST): TRUE 3D GROUND-PROJECTED 180° HP ARC (Left 0% -> Right 100%)
    const hpRatio = Math.max(0, Math.min(1, f.displayHp / Math.max(1, f.maxHp)));
    const lagHpRatio = Math.max(hpRatio, Math.min(1, f.lagHp / Math.max(1, f.maxHp)));
    const chamferHp = 0.048;

    this._traceGroundRibbon(ctx, f.pos, basis, R.hpInner, R.hpOuter, Math.PI, 0, 32, chamferHp, vp, view, width, height);
    ctx.fillStyle = 'rgba(7, 8, 12, 0.90)';
    ctx.fill();
    ctx.strokeStyle = isAlly ? 'rgba(154, 245, 218, 0.34)' : 'rgba(255, 168, 168, 0.34)';
    ctx.lineWidth = Math.max(1.0, 1.45 * rawScale);
    ctx.stroke();

    if (lagHpRatio - hpRatio > 0.006) {
      const lagStart = Math.PI * (1 - hpRatio);
      const lagEnd = Math.PI * (1 - lagHpRatio);
      this._traceGroundRibbon(ctx, f.pos, basis, R.hpInner + 0.010, R.hpOuter - 0.010, lagStart, lagEnd, 14, 0, vp, view, width, height);
      ctx.fillStyle = 'rgba(255, 236, 214, 0.90)';
      ctx.fill();
    }

    if (hpRatio > 0.004) {
      const hpEnd = Math.PI * (1 - hpRatio);
      const hpSegs = Math.max(6, Math.round(30 * hpRatio));
      const hRibbon = this._traceGroundRibbon(
        ctx, f.pos, basis, R.hpInner + 0.010, R.hpOuter - 0.010, Math.PI, hpEnd,
        hpSegs, hpRatio > 0.96 ? chamferHp * 0.72 : 0, vp, view, width, height,
      );
      const pLeftH = hRibbon.outerPts[0];
      const pRightH = hRibbon.outerPts[hRibbon.outerPts.length - 1];
      const hGrad = ctx.createLinearGradient(pLeftH.sx, pLeftH.sy, pRightH.sx, pRightH.sy);
      if (f.hitFlash > 0.35) {
        hGrad.addColorStop(0.0, '#ffdad6');
        hGrad.addColorStop(1.0, '#ffffff');
      } else {
        hGrad.addColorStop(0.0, pal.hpA);
        hGrad.addColorStop(0.55, pal.hpB);
        hGrad.addColorStop(0.92, pal.hpC);
        hGrad.addColorStop(1.0, '#ffffff');
      }
      ctx.fillStyle = hGrad;
      ctx.fill();

      this._traceGroundPoly(ctx, hRibbon.outerPts, false);
      ctx.strokeStyle = isAlly ? 'rgba(216, 255, 240, 0.72)' : 'rgba(255, 212, 206, 0.72)';
      ctx.lineWidth = Math.max(0.85, 1.2 * rawScale);
      ctx.stroke();

      const leadIn = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, R.hpInner + 0.008, hpEnd), vp, view, width, height);
      const leadOut = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, R.hpOuter - 0.008, hpEnd), vp, view, width, height);
      ctx.beginPath();
      ctx.moveTo(leadIn.sx, leadIn.sy);
      ctx.lineTo(leadOut.sx, leadOut.sy);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.4, 2.3 * rawScale);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(8, 8, 13, 0.62)';
    ctx.lineWidth = Math.max(0.8, 1.3 * rawScale);
    for (const frac of [0.25, 0.5, 0.75]) {
      const th = Math.PI * (1 - frac);
      const tIn = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, R.hpInner + 0.006, th), vp, view, width, height);
      const tOut = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, R.hpOuter - 0.006, th), vp, view, width, height);
      ctx.beginPath();
      ctx.moveTo(tIn.sx, tIn.sy);
      ctx.lineTo(tOut.sx, tOut.sy);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(238, 224, 198, 0.78)';
    ctx.lineWidth = Math.max(1.1, 1.8 * rawScale);
    for (const endTh of [Math.PI, 0]) {
      const cIn = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, R.balInner - 0.015, endTh), vp, view, width, height);
      const cOut = projectWorldPoint(sampleGroundPoint3D(f.pos, basis, R.hpOuter + 0.025, endTh), vp, view, width, height);
      ctx.beginPath();
      ctx.moveTo(cIn.sx, cIn.sy);
      ctx.lineTo(cOut.sx, cOut.sy);
      ctx.stroke();
    }

    // LAYER 4: TANGENT ARC-CONTINUATION READOUTS (Strictly INSIDE R_hpOuter)
    const fontPx = Math.max(8, Math.round(11.8 * s));
    ctx.font = `800 ${fontPx}px "Consolas", "Segoe UI", ui-monospace, monospace`;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(2.0, 3.4 * s);
    ctx.strokeStyle = 'rgba(6, 7, 11, 0.96)';

    ctx.textAlign = 'left';
    const hpTxt = `${Math.ceil(f.displayHp)}`;
    ctx.strokeText(hpTxt, fm.leftLbl.sx, fm.leftLbl.sy);
    ctx.fillStyle = pal.hpText;
    ctx.fillText(hpTxt, fm.leftLbl.sx, fm.leftLbl.sy);

    ctx.textAlign = 'right';
    const balTxt = `${Math.ceil(f.displayBalance)}`;
    ctx.strokeText(balTxt, fm.rightLbl.sx, fm.rightLbl.sy);
    ctx.fillStyle = f.staggered ? '#9ca0ac' : '#ffe488';
    ctx.fillText(balTxt, fm.rightLbl.sx, fm.rightLbl.sy);

    // LAYER 5: UNIFIED 8 STATUS EFFECT ICONS + INTEGER STACKS (All statuses equal!)
    const activeStatuses = getActiveStatuses(f);
    if (activeStatuses.length > 0) {
      const sIcon = Math.max(0.58, rawScale);
      const iconR = 6.8 * sIcon;
      const itemStep = 27.5 * sIcon;
      const startX = fm.statusAnchor.sx - ((activeStatuses.length - 1) * itemStep) * 0.5 - 2.0 * sIcon;
      const rowY = fm.statusAnchor.sy + 9.5 * sIcon;
      for (let si = 0; si < activeStatuses.length; si++) {
        const st = activeStatuses[si];
        this._drawStatusEffectBadge(ctx, startX + si * itemStep, rowY, iconR, st.id, st.count, sIcon);
      }
    }

    ctx.restore();
  }

  _drawStatusEffectBadge(ctx, cx, cy, r, statusId, count, s) {
    ctx.save();
    ctx.translate(cx, cy);

    ctx.beginPath();
    ctx.arc(0, 0, r * 1.12, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(8, 9, 14, 0.88)';
    ctx.fill();

    if (statusId === 'burn') {
      ctx.strokeStyle = '#ff7838';
      ctx.lineWidth = Math.max(0.9, 1.2 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.82);
      ctx.bezierCurveTo(r * 0.52, -r * 0.25, r * 0.62, r * 0.35, 0, r * 0.72);
      ctx.bezierCurveTo(-r * 0.62, r * 0.35, -r * 0.52, -r * 0.25, 0, -r * 0.82);
      ctx.closePath();
      ctx.fillStyle = '#ff5e24';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.22);
      ctx.quadraticCurveTo(r * 0.26, r * 0.18, 0, r * 0.55);
      ctx.quadraticCurveTo(-r * 0.26, r * 0.18, 0, -r * 0.22);
      ctx.fillStyle = '#ffe074';
      ctx.fill();
    } else if (statusId === 'bleed') {
      ctx.strokeStyle = '#f23846';
      ctx.lineWidth = Math.max(0.9, 1.2 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.78);
      ctx.bezierCurveTo(r * 0.56, r * 0.05, r * 0.52, r * 0.68, 0, r * 0.72);
      ctx.bezierCurveTo(-r * 0.52, r * 0.68, -r * 0.56, r * 0.05, 0, -r * 0.78);
      ctx.closePath();
      ctx.fillStyle = '#dc1f2e';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-r * 0.16, r * 0.20, r * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = '#ffaba8';
      ctx.fill();
    } else if (statusId === 'wound') {
      ctx.strokeStyle = '#3ae4b0';
      ctx.lineWidth = Math.max(0.9, 1.2 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(r * 0.56, -r * 0.64);
      ctx.lineTo(r * 0.08, -r * 0.04);
      ctx.lineTo(r * 0.36, r * 0.02);
      ctx.lineTo(-r * 0.56, r * 0.68);
      ctx.lineTo(-r * 0.08, r * 0.06);
      ctx.lineTo(-r * 0.36, -r * 0.02);
      ctx.closePath();
      ctx.fillStyle = '#32dca6';
      ctx.fill();
    } else if (statusId === 'tremor') {
      ctx.strokeStyle = '#f6be3c';
      ctx.lineWidth = Math.max(0.9, 1.2 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.60);
      ctx.lineTo(r * 0.60, 0);
      ctx.lineTo(0, r * 0.60);
      ctx.lineTo(-r * 0.60, 0);
      ctx.closePath();
      ctx.fillStyle = '#f4b62e';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-r * 0.78, -r * 0.25); ctx.lineTo(-r * 0.78, r * 0.25);
      ctx.moveTo(r * 0.78, -r * 0.25); ctx.lineTo(r * 0.78, r * 0.25);
      ctx.strokeStyle = '#fff2a8';
      ctx.lineWidth = Math.max(0.9, 1.2 * s);
      ctx.stroke();
    } else if (statusId === 'poise') {
      ctx.strokeStyle = '#62ccff';
      ctx.lineWidth = Math.max(0.9, 1.2 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.44, 0, Math.PI * 2);
      ctx.strokeStyle = '#8ce0ff';
      ctx.lineWidth = Math.max(1.0, 1.3 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.76); ctx.lineTo(0, r * 0.76);
      ctx.moveTo(-r * 0.76, 0); ctx.lineTo(r * 0.76, 0);
      ctx.strokeStyle = '#e4f8ff';
      ctx.lineWidth = Math.max(0.8, 1.1 * s);
      ctx.stroke();
    } else if (statusId === 'charge') {
      ctx.strokeStyle = '#a87aff';
      ctx.lineWidth = Math.max(0.9, 1.2 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(r * 0.22, -r * 0.74);
      ctx.lineTo(-r * 0.42, r * 0.06);
      ctx.lineTo(r * 0.04, r * 0.06);
      ctx.lineTo(-r * 0.24, r * 0.74);
      ctx.lineTo(r * 0.44, -r * 0.08);
      ctx.lineTo(-r * 0.02, -r * 0.08);
      ctx.closePath();
      ctx.fillStyle = '#c098ff';
      ctx.fill();
    } else if (statusId === 'hope') {
      ctx.strokeStyle = '#ffe27a';
      ctx.lineWidth = Math.max(0.9, 1.2 * s);
      ctx.stroke();
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 - Math.PI * 0.5;
        const rad = k % 2 === 0 ? r * 0.78 : r * 0.26;
        if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fillStyle = '#fff1a8';
      ctx.fill();
    } else {
      // despair
      ctx.strokeStyle = '#d4588a';
      ctx.lineWidth = Math.max(0.9, 1.2 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.56, 0.4, Math.PI * 1.75);
      ctx.strokeStyle = '#e878a4';
      ctx.lineWidth = Math.max(1.4, 2.0 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r * 0.45, -r * 0.45);
      ctx.lineTo(r * 0.45, r * 0.45);
      ctx.strokeStyle = '#ffc2dc';
      ctx.lineWidth = Math.max(0.9, 1.2 * s);
      ctx.stroke();
    }

    const numFont = Math.max(8, Math.round(9.8 * s));
    ctx.font = `900 ${numFont}px "Consolas", "Segoe UI", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const txt = `${count}`;
    ctx.lineWidth = Math.max(2.0, 2.8 * s);
    ctx.strokeStyle = 'rgba(6, 7, 11, 0.98)';
    ctx.strokeText(txt, r * 0.62, r * 0.52);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(txt, r * 0.62, r * 0.52);

    ctx.restore();
  }

  _drawLimbusModule(ctx, entry) {
    const { fm: f, agent, layout: L, style, barReqs, ringReq } = entry;
    const s = L.scale;
    const dir = L.dir;

    ctx.save();
    ctx.globalAlpha = 1.0;

    // A. MIDDLE SKEWED METALLIC BAR (PURE SKILL NAME ONLY)
    const skew = 11 * s;
    const hHalf = L.barH * 0.5;
    const innerX = L.barInnerX;
    const outerX = L.barOuterX;

    ctx.save();
    ctx.beginPath();
    if (L.isLeft) {
      ctx.moveTo(outerX + skew, L.barCenterY - hHalf);
      ctx.lineTo(innerX, L.barCenterY - hHalf);
      ctx.lineTo(innerX, L.barCenterY + hHalf);
      ctx.lineTo(outerX, L.barCenterY + hHalf);
    } else {
      ctx.moveTo(innerX, L.barCenterY - hHalf);
      ctx.lineTo(outerX - skew, L.barCenterY - hHalf);
      ctx.lineTo(outerX, L.barCenterY + hHalf);
      ctx.lineTo(innerX, L.barCenterY + hHalf);
    }
    ctx.closePath();

    const barGrad = ctx.createLinearGradient(outerX, L.barCenterY, innerX, L.barCenterY);
    barGrad.addColorStop(0.0, style.primary);
    barGrad.addColorStop(0.24, style.dark);
    barGrad.addColorStop(0.84, 'rgba(14, 13, 19, 0.94)');
    barGrad.addColorStop(1.0, style.primary);
    ctx.fillStyle = barGrad;
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(L.barLeft, L.barCenterY - hHalf, L.barW, hHalf * 0.65);
    ctx.fillStyle = style.bright;
    ctx.fillRect(L.isLeft ? outerX + skew * 0.55 : outerX - skew * 0.55 - 4 * s, L.barCenterY - hHalf, 4 * s, L.barH);
    ctx.restore();

    ctx.strokeStyle = style.bright;
    ctx.lineWidth = Math.max(1.1, 1.6 * s);
    ctx.stroke();
    ctx.restore();

    const skillFont = Math.max(10, Math.round(14.5 * s));
    ctx.font = `800 ${skillFont}px "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(2, 3.2 * s);
    ctx.strokeStyle = 'rgba(8, 8, 12, 0.92)';
    ctx.strokeText(f.skillName, L.barCenterX, L.barCenterY + 0.5 * s);
    ctx.fillStyle = '#fcf7ec';
    ctx.fillText(f.skillName, L.barCenterX, L.barCenterY + 0.5 * s);

    // B. CHARACTER NAME + MATCHING EMBLEM DIRECTLY BELOW BAR
    const nameFont = Math.max(9.5, Math.round(12.2 * s));
    ctx.font = `700 ${nameFont}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    const isMyAlly = agent ? this._isMyFaction(agent) : resolveAgentSideIsAlly(agent || {});
    const isFocusedActor = this.focus.hoveredAgentId === f.agentId || this.focus.selectedAgentIds.has(f.agentId);
    const sqIdx = isMyAlly ? this._squadIdxByAgentId.get(f.agentId) : null;
    const emblemId = isMyAlly ? this._emblemByAgentId.get(f.agentId) : null;
    const displayName = sqIdx ? `#${sqIdx} ${f.name}` : f.name;
    const nameW = ctx.measureText(displayName).width;
    const embSz = emblemId ? Math.max(10, Math.round(13 * s)) : 0;
    const totalW = nameW + (embSz > 0 ? embSz + 4 * s : 0);
    const startX = L.nameX - totalW * 0.5;

    if (isFocusedActor) {
      const padX = 6 * s;
      const pillH = Math.max(15, Math.round(18 * s));
      ctx.save();
      ctx.fillStyle = 'rgba(12, 18, 30, 0.92)';
      ctx.strokeStyle = '#ffcb47';
      ctx.lineWidth = Math.max(1.4, 2.0 * s);
      ctx.fillRect(startX - padX, L.nameY - pillH * 0.5, totalW + padX * 2, pillH);
      ctx.strokeRect(startX - padX, L.nameY - pillH * 0.5, totalW + padX * 2, pillH);
      ctx.restore();
    }

    if (embSz > 0) {
      this._drawAgentEmblemMini(ctx, emblemId, startX, L.nameY - embSz * 0.5, embSz, '#F5F2EB', isFocusedActor ? '#F0A202' : '#1463F3');
    }
    const textX = embSz > 0 ? startX + embSz + 4 * s + nameW * 0.5 : L.nameX;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(2.2, 3.4 * s);
    ctx.strokeStyle = 'rgba(6, 7, 11, 0.95)';
    ctx.strokeText(displayName, textX, L.nameY);
    ctx.fillStyle = isFocusedActor ? '#ffe680' : (isMyAlly ? '#dce9ff' : '#ffd6d2');
    ctx.fillText(displayName, textX, L.nameY);

    // C. LARGE HOLLOW RING ON INNER END (DUAL FLOWING ARCS)
    const rx = L.ringX, ry = L.ringY, rr = L.ringR;
    const rs = f.ringState;

    ctx.save();
    ctx.beginPath();
    ctx.arc(rx, ry, rr * 0.92, 0, Math.PI * 2);
    ctx.fillStyle = rs.mode !== 'empty' ? 'rgba(10, 10, 16, 0.62)' : 'rgba(10, 10, 16, 0.24)';
    ctx.fill();

    if (rs.flowActive) {
      const ph = rs.flowPhase;
      const pulse = 0.72 + Math.sin(ph * 2.2) * 0.28;

      const halo = ctx.createRadialGradient(rx, ry, rr * 0.48, rx, ry, rr * 1.24);
      halo.addColorStop(0.0, 'rgba(0,0,0,0)');
      halo.addColorStop(0.68, style.glow);
      halo.addColorStop(1.0, 'rgba(0,0,0,0)');
      ctx.beginPath();
      ctx.arc(rx, ry, rr * 1.24, 0, Math.PI * 2);
      ctx.fillStyle = halo;
      ctx.globalAlpha = 0.65 * pulse;
      ctx.fill();
      ctx.globalAlpha = 1.0;

      for (let k = 0; k < 2; k++) {
        const a0 = ph * (k === 0 ? 1.55 : -2.1) + k * Math.PI;
        const arcR = rr * (k === 0 ? 0.88 : 0.72);
        ctx.beginPath();
        ctx.arc(rx, ry, arcR, a0, a0 + Math.PI * 0.85);
        ctx.strokeStyle = k === 0 ? '#fff4cf' : style.bright;
        ctx.lineWidth = Math.max(1.6, (k === 0 ? 3.2 : 2.2) * s);
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(rx, ry, arcR, a0 + Math.PI, a0 + Math.PI * 1.68);
        ctx.strokeStyle = style.primary;
        ctx.lineWidth = Math.max(1.2, 2.0 * s);
        ctx.stroke();
      }
    }

    ctx.beginPath();
    ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.strokeStyle = rs.flashT > 0.05 ? '#fff8de' : style.bright;
    ctx.lineWidth = Math.max(1.8, 3.0 * s);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(rx, ry, rr * 0.80, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 240, 210, 0.32)';
    ctx.lineWidth = Math.max(0.8, 1.1 * s);
    ctx.stroke();

    for (let tIdx = 0; tIdx < 4; tIdx++) {
      const ang = tIdx * Math.PI * 0.5;
      ctx.beginPath();
      ctx.moveTo(rx + Math.cos(ang) * rr * 0.86, ry + Math.sin(ang) * rr * 0.86);
      ctx.lineTo(rx + Math.cos(ang) * rr * 1.12, ry + Math.sin(ang) * rr * 1.12);
      ctx.strokeStyle = style.bright;
      ctx.lineWidth = Math.max(1.1, 1.6 * s);
      ctx.stroke();
    }
    ctx.restore();

    // D. 3D-TO-2D POLYHEDRAL DICE ROW ABOVE THE BAR (INNER TO OUTER)
    for (let i = 0; i < L.slots.length; i++) {
      const slot = L.slots[i];
      ctx.beginPath();
      ctx.arc(slot.x, slot.y, slot.size * 0.34, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 245, 225, 0.16)';
      ctx.lineWidth = Math.max(0.8, 1.1 * s);
      ctx.stroke();
    }

    for (let di = 0; di < f.barDice.length; di++) {
      const die = f.barDice[di];
      const req = barReqs[di];
      if (!die || !die.inBar || !req) continue;
      const slot = L.slots[die.homeSlotIdx] || L.slots[di];
      if (!slot) continue;

      const isProjectedSrc = rs.mode === 'project' && rs.dieRef === die;
      if (isProjectedSrc || die.locked) {
        ctx.beginPath();
        ctx.arc(slot.x, slot.y, slot.size * 0.56, 0, Math.PI * 2);
        ctx.strokeStyle = isProjectedSrc ? '#ffe28a' : 'rgba(255, 218, 128, 0.65)';
        ctx.lineWidth = Math.max(1.2, 1.9 * s);
        ctx.stroke();
      }

      const drawSz = slot.size * 1.24;
      ctx.drawImage(
        this.diceRenderer.canvas,
        req.atlasX, req.atlasY, req.atlasSize, req.atlasSize,
        slot.x - drawSz * 0.5, slot.y - drawSz * 0.5, drawSz, drawSz,
      );

      if (!die.shattering) {
        const rangeFont = Math.max(8, Math.round(9.8 * s));
        ctx.font = `800 ${rangeFont}px "Segoe UI", "Arial Narrow", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const rangeY = slot.y - slot.size * 0.68;
        ctx.lineWidth = Math.max(1.8, 2.6 * s);
        ctx.strokeStyle = 'rgba(6, 7, 11, 0.96)';
        ctx.strokeText(die.rangeLabel, slot.x, rangeY);
        ctx.fillStyle = '#f5e8c8';
        ctx.fillText(die.rangeLabel, slot.x, rangeY);
      }

      if (die.showNumber && !die.shattering) {
        const numFont = Math.max(10, Math.round(14.5 * s));
        ctx.font = `900 ${numFont}px "Segoe UI", "Arial Narrow", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const txt = `${die.value}`;
        ctx.lineWidth = Math.max(2.4, 3.8 * s);
        ctx.strokeStyle = 'rgba(7, 7, 12, 0.96)';
        ctx.strokeText(txt, slot.x, slot.y + 0.5 * s);
        ctx.fillStyle = isProjectedSrc ? '#fff2a6' : '#ffffff';
        ctx.fillText(txt, slot.x, slot.y + 0.5 * s);
      }
    }

    // E. BIG RING DIE: HOLOGRAM PROJECTION (CLASH) VS PHYSICAL ENTRY (ATTACK)
    if (rs.mode !== 'empty' && ringReq) {
      const srcSlot = L.slots[Math.max(0, Math.min(L.slots.length - 1, rs.fromSlotIdx))] || { x: L.barCenterX, y: L.diceRowY, size: L.diceSize };
      const p = Math.max(0, Math.min(1, rs.progress));
      const ease = 1 - Math.pow(1 - p, 3);

      if (rs.mode === 'project') {
        const ctrlX = (srcSlot.x + rx) * 0.5;
        const ctrlY = Math.min(srcSlot.y, ry) - 20 * s;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(srcSlot.x, srcSlot.y);
        ctx.quadraticCurveTo(ctrlX, ctrlY, rx, ry);
        ctx.strokeStyle = style.glow;
        ctx.lineWidth = Math.max(2.5, 6.5 * s) * (1.15 - p * 0.35);
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(srcSlot.x, srcSlot.y);
        ctx.quadraticCurveTo(ctrlX, ctrlY, rx, ry);
        ctx.strokeStyle = '#fff4cf';
        ctx.lineWidth = Math.max(1.1, 2.2 * s);
        ctx.stroke();

        if (p < 0.95) {
          const omt = 1 - ease;
          const gx = omt * omt * srcSlot.x + 2 * omt * ease * ctrlX + ease * ease * rx;
          const gy = omt * omt * srcSlot.y + 2 * omt * ease * ctrlY + ease * ease * ry;
          const ghostSz = L.diceSize * (0.9 + ease * 0.65);
          ctx.globalAlpha = 0.72;
          ctx.drawImage(
            this.diceRenderer.canvas,
            ringReq.atlasX, ringReq.atlasY, ringReq.atlasSize, ringReq.atlasSize,
            gx - ghostSz * 0.5, gy - ghostSz * 0.5, ghostSz, ghostSz,
          );
        }
        ctx.restore();

        if (p >= 0.35) {
          const appear = Math.min(1, (p - 0.35) / 0.45);
          const ringDieSz = rr * 1.85 * (0.65 + appear * 0.35);
          ctx.save();
          ctx.globalAlpha = appear * 0.95;
          ctx.drawImage(
            this.diceRenderer.canvas,
            ringReq.atlasX, ringReq.atlasY, ringReq.atlasSize, ringReq.atlasSize,
            rx - ringDieSz * 0.5, ry - ringDieSz * 0.5, ringDieSz, ringDieSz,
          );
          ctx.restore();
        }
      } else if (rs.mode === 'enter') {
        const ctrlX = (srcSlot.x + rx) * 0.5;
        const ctrlY = Math.min(srcSlot.y, ry) - 16 * s;
        const omt = 1 - ease;
        const dx = omt * omt * srcSlot.x + 2 * omt * ease * ctrlX + ease * ease * rx;
        const dy = omt * omt * srcSlot.y + 2 * omt * ease * ctrlY + ease * ease * ry;
        const drawSz = (L.diceSize * 1.2 + (rr * 1.92 - L.diceSize * 1.2) * ease) * (1 - rs.consumeT * 0.2);

        if (p < 0.92) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(srcSlot.x, srcSlot.y);
          ctx.quadraticCurveTo(ctrlX, ctrlY, dx, dy);
          ctx.strokeStyle = style.bright;
          ctx.globalAlpha = 0.55 * (1 - p * 0.5);
          ctx.lineWidth = Math.max(1.5, 3.2 * s);
          ctx.stroke();
          ctx.restore();
        }

        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - rs.consumeT * 1.05);
        ctx.drawImage(
          this.diceRenderer.canvas,
          ringReq.atlasX, ringReq.atlasY, ringReq.atlasSize, ringReq.atlasSize,
          dx - drawSz * 0.5, dy - drawSz * 0.5, drawSz, drawSz,
        );
        ctx.restore();
      }

      if (rs.dieRef && rs.consumeT < 0.85) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - rs.consumeT * 1.15);
        const rf = Math.max(8.5, Math.round(10.5 * s));
        ctx.font = `800 ${rf}px "Segoe UI", "Arial Narrow", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = Math.max(2, 3 * s);
        ctx.strokeStyle = 'rgba(6, 7, 11, 0.96)';
        ctx.strokeText(rs.dieRef.rangeLabel, rx, ry - rr - 9 * s);
        ctx.fillStyle = '#f7ebd0';
        ctx.fillText(rs.dieRef.rangeLabel, rx, ry - rr - 9 * s);
        ctx.restore();
      }

      if (rs.showNumber && rs.consumeT < 0.85) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - rs.consumeT * 1.15);
        const bigFont = Math.max(14, Math.round(27 * s));
        ctx.font = `900 ${bigFont}px "Impact", "Arial Narrow", "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const txt = `${rs.value}`;
        ctx.lineWidth = Math.max(3, 5.2 * s);
        ctx.strokeStyle = 'rgba(8, 6, 12, 0.96)';
        ctx.strokeText(txt, rx, ry + 1 * s);
        ctx.fillStyle = rs.flashT > 0.1 ? '#ffffff' : '#fff7dc';
        ctx.fillText(txt, rx, ry + 1 * s);
        ctx.restore();
      }
    }

    // F. HIT-ONLY EFFECT BANNER DIRECTLY BELOW MODULE
    if (f.effectBanner.visible && f.effectBanner.text) {
      const eb = f.effectBanner;
      const pop = Math.min(1, eb.t / 0.11);
      const slideX = (1 - pop) * (-dir * 14 * s);
      const efFont = Math.max(9.5, Math.round((eb.isMajor ? 12.6 : 11.4) * s));
      ctx.font = `800 ${efFont}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      const tw = ctx.measureText(eb.text).width;
      const bw = tw + 20 * s;
      const bh = 19 * s;
      const ex = L.effectX + slideX;
      const ey = L.effectY;

      ctx.save();
      ctx.globalAlpha = Math.min(1, pop * 1.2);
      const sk = 6 * s;
      ctx.beginPath();
      ctx.moveTo(ex - bw * 0.5 + sk, ey - bh * 0.5);
      ctx.lineTo(ex + bw * 0.5, ey - bh * 0.5);
      ctx.lineTo(ex + bw * 0.5 - sk, ey + bh * 0.5);
      ctx.lineTo(ex - bw * 0.5, ey + bh * 0.5);
      ctx.closePath();
      ctx.fillStyle = eb.isMajor ? 'rgba(74, 22, 18, 0.94)' : 'rgba(14, 14, 21, 0.92)';
      ctx.fill();
      ctx.strokeStyle = eb.color;
      ctx.lineWidth = Math.max(1.0, 1.4 * s);
      ctx.stroke();

      ctx.fillStyle = eb.color;
      ctx.fillRect(ex - bw * 0.5 + sk * 0.5, ey - bh * 0.5, 3 * s, bh);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = eb.isMajor ? '#ffe48a' : '#fff7e8';
      ctx.fillText(eb.text, ex + 1.5 * s, ey + 0.5 * s);
      ctx.restore();
    }

    // G. HIT-ONLY UNIFIED CRIMSON BEZIER VECTOR DAMAGE-TYPE ICON DIRECTLY BELOW RING
    if (f.hitDamageIcon.visible) {
      this._drawDamageTypeIcon(ctx, L.dmgIconX, L.dmgIconY, L.dmgIconR, f.hitDamageIcon.dmgType, f.hitDamageIcon.t, s);
    }

    ctx.restore();
  }

  _drawDamageTypeIcon(ctx, cx, cy, r, dmgType, elapsed, s) {
    const pal = DAMAGE_ICON_RED_PALETTE;
    const pop = Math.min(1, elapsed / 0.11);
    const sc = pop < 0.62
      ? (0.50 + (pop / 0.62) * 0.72)
      : (1.22 - ((pop - 0.62) / 0.38) * 0.22);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sc, sc);

    const outer = r * 1.02;
    const mid = r * 0.90;
    const cut = outer * 0.40;
    ctx.beginPath();
    ctx.moveTo(0, -outer);
    ctx.lineTo(outer - cut * 0.55, -outer + cut * 0.55);
    ctx.lineTo(outer, 0);
    ctx.lineTo(outer - cut * 0.55, outer - cut * 0.55);
    ctx.lineTo(0, outer);
    ctx.lineTo(-(outer - cut * 0.55), outer - cut * 0.55);
    ctx.lineTo(-outer, 0);
    ctx.lineTo(-(outer - cut * 0.55), -outer + cut * 0.55);
    ctx.closePath();

    const bgGrad = ctx.createLinearGradient(0, -outer, 0, outer);
    bgGrad.addColorStop(0.0, pal.casingBgTop);
    bgGrad.addColorStop(1.0, pal.casingBgBot);
    ctx.fillStyle = bgGrad;
    ctx.fill();
    ctx.strokeStyle = pal.casingOuter;
    ctx.lineWidth = Math.max(2.2, 3.2 * s);
    ctx.stroke();
    ctx.strokeStyle = pal.rimMain;
    ctx.lineWidth = Math.max(1.2, 1.8 * s);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -mid);
    ctx.lineTo(mid * 0.72, -mid * 0.72);
    ctx.lineTo(mid, 0);
    ctx.lineTo(mid * 0.72, mid * 0.72);
    ctx.lineTo(0, mid);
    ctx.lineTo(-mid * 0.72, mid * 0.72);
    ctx.lineTo(-mid, 0);
    ctx.lineTo(-mid * 0.72, -mid * 0.72);
    ctx.closePath();
    ctx.strokeStyle = pal.rimBright;
    ctx.lineWidth = Math.max(0.7, 0.95 * s);
    ctx.stroke();

    if (dmgType === 'slash') {
      const bladeGrad = ctx.createLinearGradient(-r * 0.55, r * 0.55, r * 0.65, -r * 0.65);
      bladeGrad.addColorStop(0.0, pal.bodyDark);
      bladeGrad.addColorStop(0.45, pal.bodyMain);
      bladeGrad.addColorStop(1.0, pal.bodyBright);

      ctx.beginPath();
      ctx.moveTo(-r * 0.54, r * 0.50);
      ctx.bezierCurveTo(-r * 0.34, -r * 0.14, r * 0.08, -r * 0.56, r * 0.66, -r * 0.60);
      ctx.bezierCurveTo(r * 0.34, -r * 0.16, r * 0.04, r * 0.24, -r * 0.32, r * 0.58);
      ctx.closePath();
      ctx.fillStyle = bladeGrad;
      ctx.fill();
      ctx.strokeStyle = pal.casingOuter;
      ctx.lineWidth = Math.max(1.0, 1.4 * s);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-r * 0.46, r * 0.34);
      ctx.bezierCurveTo(-r * 0.26, -r * 0.14, r * 0.10, -r * 0.50, r * 0.64, -r * 0.59);
      ctx.bezierCurveTo(r * 0.26, -r * 0.36, -r * 0.10, -r * 0.06, -r * 0.38, r * 0.40);
      ctx.closePath();
      const edgeGrad = ctx.createLinearGradient(-r * 0.4, r * 0.3, r * 0.6, -r * 0.6);
      edgeGrad.addColorStop(0.0, pal.edgeGlow);
      edgeGrad.addColorStop(1.0, pal.specular);
      ctx.fillStyle = edgeGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(-r * 0.36, r * 0.46);
      ctx.quadraticCurveTo(-r * 0.04, r * 0.02, r * 0.40, -r * 0.38);
      ctx.strokeStyle = pal.casingOuter;
      ctx.lineWidth = Math.max(0.9, 1.3 * s);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-r * 0.06, r * 0.58);
      ctx.bezierCurveTo(r * 0.24, r * 0.34, r * 0.48, r * 0.04, r * 0.60, -r * 0.24);
      ctx.bezierCurveTo(r * 0.44, r * 0.10, r * 0.22, r * 0.38, -r * 0.18, r * 0.62);
      ctx.closePath();
      ctx.fillStyle = pal.edgeGlow;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(-r * 0.58, r * 0.36);
      ctx.lineTo(-r * 0.28, r * 0.64);
      ctx.lineTo(-r * 0.38, r * 0.70);
      ctx.lineTo(-r * 0.64, r * 0.44);
      ctx.closePath();
      ctx.fillStyle = pal.rimBright;
      ctx.fill();
    } else if (dmgType === 'pierce') {
      ctx.save();
      ctx.translate(r * 0.18, -r * 0.18);
      ctx.rotate(-Math.PI * 0.25);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.16, r * 0.42, 0, 0, Math.PI * 2);
      ctx.strokeStyle = pal.rimBright;
      ctx.lineWidth = Math.max(1.1, 1.7 * s);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.moveTo(-r * 0.64, r * 0.62);
      ctx.lineTo(-r * 0.04, r * 0.02);
      ctx.strokeStyle = pal.bodyDark;
      ctx.lineWidth = Math.max(2.6, 3.8 * s);
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r * 0.62, r * 0.59);
      ctx.lineTo(-r * 0.06, r * 0.03);
      ctx.strokeStyle = pal.rimBright;
      ctx.lineWidth = Math.max(0.9, 1.3 * s);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-r * 0.06, -r * 0.06);
      ctx.quadraticCurveTo(-r * 0.26, -r * 0.34, -r * 0.44, -r * 0.26);
      ctx.quadraticCurveTo(-r * 0.22, -r * 0.08, -r * 0.16, r * 0.06);
      ctx.closePath();
      ctx.fillStyle = pal.bodyBright;
      ctx.fill();
      ctx.strokeStyle = pal.casingOuter;
      ctx.lineWidth = Math.max(0.8, 1.1 * s);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(r * 0.06, r * 0.06);
      ctx.quadraticCurveTo(r * 0.34, r * 0.26, r * 0.26, r * 0.44);
      ctx.quadraticCurveTo(r * 0.08, r * 0.22, -r * 0.06, r * 0.16);
      ctx.closePath();
      ctx.fillStyle = pal.bodyDark;
      ctx.fill();
      ctx.strokeStyle = pal.casingOuter;
      ctx.lineWidth = Math.max(0.8, 1.1 * s);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(r * 0.70, -r * 0.68);
      ctx.bezierCurveTo(r * 0.32, -r * 0.52, r * 0.02, -r * 0.32, -r * 0.10, -r * 0.06);
      ctx.lineTo(-r * 0.02, r * 0.02);
      ctx.closePath();
      const litGrad = ctx.createLinearGradient(-r * 0.1, -r * 0.1, r * 0.7, -r * 0.7);
      litGrad.addColorStop(0.0, pal.bodyBright);
      litGrad.addColorStop(1.0, pal.specular);
      ctx.fillStyle = litGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(r * 0.70, -r * 0.68);
      ctx.lineTo(-r * 0.02, r * 0.02);
      ctx.lineTo(r * 0.06, r * 0.10);
      ctx.bezierCurveTo(r * 0.32, -r * 0.02, r * 0.52, -r * 0.32, r * 0.70, -r * 0.68);
      ctx.closePath();
      ctx.fillStyle = pal.bodyMain;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(-r * 0.06, r * 0.06);
      ctx.lineTo(r * 0.68, -r * 0.66);
      ctx.strokeStyle = pal.specular;
      ctx.lineWidth = Math.max(0.9, 1.3 * s);
      ctx.stroke();
    } else {
      // blunt
      ctx.beginPath();
      const sx0 = r * 0.30, sy0 = r * 0.30;
      const starPts = 5;
      for (let i = 0; i < starPts * 2; i++) {
        const a = -0.55 + (i / (starPts * 2)) * Math.PI * 2;
        const rad = i % 2 === 0 ? r * 0.42 : r * 0.16;
        const px = sx0 + Math.cos(a) * rad;
        const py = sy0 + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      const burstGrad = ctx.createRadialGradient(sx0, sy0, r * 0.04, sx0, sy0, r * 0.42);
      burstGrad.addColorStop(0.0, pal.specular);
      burstGrad.addColorStop(0.55, pal.bodyBright);
      burstGrad.addColorStop(1.0, pal.rimMain);
      ctx.fillStyle = burstGrad;
      ctx.fill();
      ctx.strokeStyle = pal.casingOuter;
      ctx.lineWidth = Math.max(0.8, 1.1 * s);
      ctx.stroke();

      ctx.save();
      ctx.translate(-r * 0.06, -r * 0.04);
      ctx.rotate(-0.68);

      ctx.beginPath();
      ctx.moveTo(-r * 0.10, 0);
      ctx.lineTo(r * 0.10, 0);
      ctx.lineTo(r * 0.13, r * 0.62);
      ctx.lineTo(-r * 0.13, r * 0.62);
      ctx.closePath();
      ctx.fillStyle = pal.bodyDark;
      ctx.fill();
      ctx.strokeStyle = pal.casingOuter;
      ctx.lineWidth = Math.max(0.9, 1.2 * s);
      ctx.stroke();

      ctx.fillStyle = pal.rimBright;
      ctx.fillRect(-r * 0.16, -r * 0.02, r * 0.32, r * 0.11);

      ctx.beginPath();
      ctx.moveTo(-r * 0.46, -r * 0.56);
      ctx.lineTo(r * 0.46, -r * 0.56);
      ctx.lineTo(r * 0.58, -r * 0.42);
      ctx.lineTo(r * 0.58, -r * 0.14);
      ctx.lineTo(r * 0.44, 0.0);
      ctx.lineTo(-r * 0.44, 0.0);
      ctx.lineTo(-r * 0.58, -r * 0.14);
      ctx.lineTo(-r * 0.58, -r * 0.42);
      ctx.closePath();
      ctx.fillStyle = pal.bodyMain;
      ctx.fill();
      ctx.strokeStyle = pal.casingOuter;
      ctx.lineWidth = Math.max(1.1, 1.5 * s);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-r * 0.44, -r * 0.54);
      ctx.lineTo(r * 0.44, -r * 0.54);
      ctx.lineTo(r * 0.50, -r * 0.36);
      ctx.lineTo(-r * 0.50, -r * 0.36);
      ctx.closePath();
      const topGrad = ctx.createLinearGradient(0, -r * 0.54, 0, -r * 0.36);
      topGrad.addColorStop(0.0, pal.specular);
      topGrad.addColorStop(1.0, pal.bodyBright);
      ctx.fillStyle = topGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(-r * 0.50, -r * 0.18);
      ctx.lineTo(r * 0.50, -r * 0.18);
      ctx.lineTo(r * 0.42, -r * 0.02);
      ctx.lineTo(-r * 0.42, -r * 0.02);
      ctx.closePath();
      ctx.fillStyle = pal.bodyDark;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(r * 0.48, -r * 0.48);
      ctx.lineTo(r * 0.56, -r * 0.40);
      ctx.lineTo(r * 0.56, -r * 0.16);
      ctx.lineTo(r * 0.48, -r * 0.08);
      ctx.closePath();
      ctx.fillStyle = pal.edgeGlow;
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      ctx.moveTo(r * 0.06, r * 0.64);
      ctx.quadraticCurveTo(r * 0.44, r * 0.60, r * 0.66, r * 0.14);
      ctx.strokeStyle = pal.edgeGlow;
      ctx.lineWidth = Math.max(1.0, 1.5 * s);
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawVfx(ctx, vp, view, width, height) {
    for (const sl of this.slashes) {
      const p = projectWorldPoint(sl.worldPos, vp, view, width, height);
      if (!p.visible) continue;
      const rawS = computeCharacterBoundScale(sl.worldPos, vp, view, width, height);
      const s = Math.max(0.55, Math.min(1.45, rawS * 1.35));
      const t = sl.life / sl.maxLife;
      const alpha = Math.max(0, 1 - t);

      ctx.save();
      if (sl.type === 'clash_ring') {
        const esc = sl.escalation || 1;
        const ringT = Math.min(1, sl.life / 0.40);
        const ringAlpha = Math.max(0, 1 - ringT);

        if (ringAlpha > 0.01) {
          const r = (20 + ringT * (84 + esc * 18)) * s;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255, 236, 168, ${ringAlpha * 0.94})`;
          ctx.lineWidth = Math.max(1.8, ((5.4 + esc * 1.0) * (1 - ringT)) * s);
          ctx.stroke();

          ctx.save();
          ctx.translate(p.sx, p.sy);
          ctx.globalAlpha = ringAlpha;

          const coreR = (26 + esc * 6) * s * (1 - ringT * 0.45);
          const coreGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, coreR);
          coreGrad.addColorStop(0.0, '#ffffff');
          coreGrad.addColorStop(0.38, 'rgba(255, 224, 126, 0.85)');
          coreGrad.addColorStop(1.0, 'rgba(255, 130, 38, 0)');
          ctx.beginPath();
          ctx.arc(0, 0, coreR, 0, Math.PI * 2);
          ctx.fillStyle = coreGrad;
          ctx.fill();

          const rayCount = sl.flareRays || 8;
          for (let ri = 0; ri < rayCount; ri++) {
            const a = (ri / rayCount) * Math.PI * 2 + sl.tiltAngle;
            const len = ((ri % 2 === 0 ? 58 : 34) + esc * 12 + ringT * 26) * s;
            const g = ctx.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
            g.addColorStop(0.0, '#ffffff');
            g.addColorStop(0.45, 'rgba(255, 214, 108, 0.78)');
            g.addColorStop(1.0, 'rgba(255, 120, 32, 0)');
            ctx.strokeStyle = g;
            ctx.lineWidth = Math.max(1.1, (ri % 2 === 0 ? 2.4 : 1.4) * s * (1 - ringT * 0.5));
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
            ctx.stroke();
          }

          for (let ci = 0; ci < sl.slashCuts.length; ci++) {
            const cut = sl.slashCuts[ci];
            ctx.save();
            ctx.rotate(cut.angle);
            ctx.translate(0, cut.offset * s);
            const len = cut.len + ringT * 38 * s;
            const g = ctx.createLinearGradient(-len, 0, len, 0);
            g.addColorStop(0.0, 'rgba(255,180,72,0)');
            g.addColorStop(0.42, 'rgba(255,220,124,0.88)');
            g.addColorStop(0.5, '#ffffff');
            g.addColorStop(0.58, 'rgba(255,190,82,0.88)');
            g.addColorStop(1.0, 'rgba(255,110,32,0)');
            ctx.fillStyle = g;
            ctx.fillRect(-len, -cut.thick * 0.45 * s, len * 2, cut.thick * 0.9 * s);
            ctx.restore();
          }
          ctx.restore();
        }

        const motion = evalClashCounterMotion(t, sl.peakScale);
        const jitterX = motion.shakeAmp > 0 ? Math.sin(sl.life * 105 + sl.clashCount) * (4.0 + esc * 1.0) * s * motion.shakeAmp : 0;
        const jitterY = motion.shakeAmp > 0 ? Math.cos(sl.life * 128 + sl.clashCount * 2) * (3.2 + esc * 0.8) * s * motion.shakeAmp : 0;
        const cx = p.sx + sl.ox * s + jitterX;
        const cy = p.sy + sl.oy * s + jitterY;
        const cFont = Math.max(26, Math.round(sl.baseFontPx * s * sl.sceneScale));
        const txt = `${sl.clashCount}`;

        for (let pi = 0; pi < sl.particles.length; pi++) {
          const pt = sl.particles[pi];
          if (pt.life >= pt.maxLife) continue;
          const pa = Math.max(0, 1 - pt.life / pt.maxLife);
          const px = p.sx + pt.x * s;
          const py = p.sy + pt.y * s;
          ctx.save();
          ctx.globalAlpha = pa;
          ctx.strokeStyle = pt.color;
          ctx.lineWidth = Math.max(1.2, pt.size * s * pa);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px - pt.vx * 0.028 * s, py - pt.vy * 0.028 * s);
          ctx.stroke();
          ctx.restore();
        }

        if (sl.clashCount > 0) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.globalAlpha = motion.alpha;

          if (sl.electricArcs.length > 0 && t < 0.58) {
            const arcAlpha = Math.max(0, 1 - t / 0.58);
            ctx.save();
            ctx.globalAlpha = motion.alpha * arcAlpha;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            for (let ai = 0; ai < sl.electricArcs.length; ai++) {
              const arc = sl.electricArcs[ai];
              ctx.beginPath();
              for (let k = 0; k < arc.pts.length; k++) {
                const pt = arc.pts[k];
                const jx = k > 0 ? Math.sin(sl.life * 65 + k * 2 + arc.phase) * 3.0 * s : 0;
                const jy = k > 0 ? Math.cos(sl.life * 72 + k * 3 + arc.phase) * 3.0 * s : 0;
                if (k === 0) ctx.moveTo(pt.x * s + jx, pt.y * s + jy);
                else ctx.lineTo(pt.x * s + jx, pt.y * s + jy);
              }
              ctx.strokeStyle = 'rgba(255, 212, 92, 0.9)';
              ctx.lineWidth = Math.max(1.6, 2.8 * s);
              ctx.stroke();
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = Math.max(0.8, 1.2 * s);
              ctx.stroke();
            }
            ctx.restore();
          }

          ctx.font = `900 italic ${cFont}px "Impact", "Arial Black", "Segoe UI", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (let gi = 0; gi < sl.afterimages.length; gi++) {
            const gh = sl.afterimages[gi];
            if (t >= gh.maxT) continue;
            const gp = t / gh.maxT;
            ctx.save();
            ctx.translate(gh.lagX * s * (1 + gp * 0.85), gh.lagY * s * (1 + gp * 0.85));
            ctx.rotate(sl.tiltAngle * 1.12);
            const gScale = motion.scale * (gh.scaleMul - gp * 0.25);
            ctx.scale(gScale, gScale);
            ctx.globalAlpha = motion.alpha * (1 - gp) * 0.48;
            ctx.lineWidth = Math.max(4, 8 * s);
            ctx.strokeStyle = gh.tint;
            ctx.strokeText(txt, 0, 0);
            ctx.fillStyle = gh.tint;
            ctx.fillText(txt, 0, 0);
            ctx.restore();
          }

          ctx.rotate(sl.tiltAngle);
          ctx.scale(motion.scale, motion.scale);

          ctx.lineWidth = Math.max(6, (11.5 + esc * 1.6) * s);
          ctx.strokeStyle = 'rgba(255, 112, 32, 0.82)';
          ctx.lineJoin = 'round';
          ctx.strokeText(txt, 0, 0);

          ctx.lineWidth = Math.max(3.6, 6.4 * s);
          ctx.strokeStyle = 'rgba(18, 6, 8, 0.98)';
          ctx.strokeText(txt, 0, 0);

          if (t < 0.08) {
            ctx.fillStyle = '#ffffff';
            ctx.fillText(txt, 0, 0);
          } else {
            const numGrad = ctx.createLinearGradient(0, -cFont * 0.5, 0, cFont * 0.5);
            numGrad.addColorStop(0.0, '#ffffff');
            numGrad.addColorStop(0.32, '#fff5ae');
            numGrad.addColorStop(0.72, '#ffbe3b');
            numGrad.addColorStop(1.0, '#f25818');
            ctx.fillStyle = numGrad;
            ctx.fillText(txt, 0, 0);
          }
          ctx.restore();
        }
      } else if (sl.type === 'slash_arc') {
        ctx.translate(p.sx, p.sy);
        ctx.rotate(sl.angle);
        ctx.scale(sl.dir, 1);
        ctx.globalAlpha = alpha;
        const r = (48 + t * 18) * s;
        ctx.beginPath();
        ctx.arc(-18 * s, 0, r, -0.95, 0.95);
        ctx.strokeStyle = sl.color;
        ctx.lineWidth = Math.max(2, (11 * (1 - t * 0.6)) * s);
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(-16 * s, 0, r * 0.96, -0.82, 0.82);
        ctx.strokeStyle = sl.core;
        ctx.lineWidth = Math.max(1, (4.2 * (1 - t * 0.5)) * s);
        ctx.stroke();
      } else if (sl.type === 'tracer') {
        const fp = projectWorldPoint(sl.fromPos, vp, view, width, height);
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.moveTo(fp.sx, fp.sy);
        ctx.lineTo(p.sx, p.sy);
        ctx.strokeStyle = sl.color;
        ctx.lineWidth = Math.max(2, 5.5 * s * (1 - t * 0.6));
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(fp.sx, fp.sy);
        ctx.lineTo(p.sx, p.sy);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1, 2.0 * s);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const sp of this.sparks) {
      const p = projectWorldPoint(sp.worldPos, vp, view, width, height);
      if (!p.visible) continue;
      const a = Math.max(0, 1 - sp.life / sp.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = sp.color;
      ctx.lineWidth = Math.max(1.2, sp.size * a);
      ctx.beginPath();
      ctx.moveTo(p.sx + sp.ox, p.sy + sp.oy);
      ctx.lineTo(p.sx + sp.ox - sp.vx * 0.028, p.sy + sp.oy - sp.vy * 0.028);
      ctx.stroke();
      ctx.restore();
    }
  }


  _drawPopups(ctx, vp, view, width, height) {
    for (const pop of this.popups) {
      const p = projectWorldPoint(pop.worldPos, vp, view, width, height);
      if (!p.visible) continue;
      const rawS = computeCharacterBoundScale(pop.worldPos, vp, view, width, height);
      const s = Math.max(0.60, Math.min(1.45, rawS * 1.35));
      const t = pop.life / pop.maxLife;
      const rise = Math.pow(t, 0.55) * 44 * s;
      const alpha = t < 0.72 ? 1.0 : Math.max(0, 1 - (t - 0.72) / 0.28);
      const popScale = t < 0.14 ? (0.65 + (t / 0.14) * 0.55) : (1.2 - Math.min(0.2, (t - 0.14) * 0.8));

      ctx.save();
      ctx.translate(p.sx + pop.jitterX * s, p.sy - rise);
      ctx.scale(popScale, popScale);
      ctx.globalAlpha = alpha;

      const fontPx = Math.max(16, Math.round((pop.isMajor ? 36 : 28) * s));
      ctx.font = `900 italic ${fontPx}px "Impact", "Arial Narrow", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(3, 5.5 * s);
      ctx.strokeStyle = pop.stroke;
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);

      if (pop.subTag) {
        const sf = Math.max(10, Math.round(13 * s));
        ctx.font = `900 ${sf}px "PingFang SC", "Microsoft YaHei", sans-serif`;
        ctx.lineWidth = Math.max(2.5, 3.8 * s);
        ctx.strokeStyle = 'rgba(18, 6, 8, 0.96)';
        ctx.strokeText(pop.subTag, 0, fontPx * 0.62);
        ctx.fillStyle = '#ffdf6b';
        ctx.fillText(pop.subTag, 0, fontPx * 0.62);
      }
      ctx.restore();
    }
  }

  _drawAgentEmblemMini(ctx, emblemId, x, y, size, inkMain = '#F5F2EB', accent = '#1463F3') {
    ctx.save();
    ctx.fillStyle = '#12151B';
    ctx.fillRect(x, y, size, size);
    const guiDraw = typeof window !== 'undefined' && window.EpochGUI?.RENDER?.drawAgentEmblem;
    if (typeof guiDraw === 'function') {
      guiDraw(ctx, emblemId || 1, x, y, size, inkMain, accent);
    } else {
      // Lightweight geometric fallback for headless tests
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x + 1, y + 1, size - 2, size - 2);
      ctx.fillStyle = inkMain;
      ctx.beginPath();
      ctx.moveTo(x + size * 0.5, y + 2);
      ctx.lineTo(x + size - 2, y + size * 0.5);
      ctx.lineTo(x + size * 0.5, y + size - 2);
      ctx.lineTo(x + 2, y + size * 0.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  _drawChamferedBox(ctx, x, y, w, h, cut, fill, stroke, lineWidth = 1.4) {
    const c = Math.min(cut, w * 0.3, h * 0.45);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - c, y);
    ctx.lineTo(x + w, y + c);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + c, y + h);
    ctx.lineTo(x, y + h - c);
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  /**
   * Limbus-Company-style curved clash & targeting arcs linking every combatant to their live target.
   */
  _drawTargetingArcs(ctx, vp, view, width, height, projCtx) {
    const links = [];
    const seenPairs = new Set();

    // 1. Active exchanges (authoritative clash vs one-sided)
    for (const ex of this.exchanges.values()) {
      const a = this.agents.get(ex.sourceId);
      const b = this.agents.get(ex.targetId);
      if (!a || !b || a.retreated || b.retreated) continue;
      const pairKey = ex.unopposed ? `${a.id}->${b.id}` : [a.id, b.id].sort().join('<->');
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      links.push({ a, b, isClash: !ex.unopposed });
    }

    // 2. Fallback targeting links from live snapshot targetAgentId (declaring / closing in to clash)
    for (const a of this.agents.values()) {
      if (a.retreated || !a.inCombat || !a.targetAgentId) continue;
      const b = this.agents.get(a.targetAgentId);
      if (!b || b.retreated) continue;
      const symKey = [a.id, b.id].sort().join('<->');
      const dirKey = `${a.id}->${b.id}`;
      if (seenPairs.has(symKey) || seenPairs.has(dirKey)) continue;
      const mutual = b.inCombat && b.targetAgentId === a.id;
      seenPairs.add(mutual ? symKey : dirKey);
      links.push({ a, b, isClash: mutual });
    }

    if (links.length === 0) return;

    const focusHover = this.focus.hoveredAgentId;
    const hasFocus = Boolean(focusHover);

    for (const lnk of links) {
      const { a, b, isClash } = lnk;
      const posA = [a.pos[0], a.pos[1] + 1.18, a.pos[2]];
      const posB = [b.pos[0], b.pos[1] + 1.18, b.pos[2]];
      const pA = projectWorldPoint(posA, vp, view, width, height);
      const pB = projectWorldPoint(posB, vp, view, width, height);
      if (!pA.visible || !pB.visible) continue;
      if (
        (pA.sx < -160 && pB.sx < -160) || (pA.sx > width + 160 && pB.sx > width + 160) ||
        (pA.sy < -160 && pB.sy < -160) || (pA.sy > height + 160 && pB.sy > height + 160)
      ) {
        continue;
      }

      const distPx = Math.hypot(pB.sx - pA.sx, pB.sy - pA.sy);
      if (distPx < 6) continue;

      const involvesFocus = focusHover && (a.id === focusHover || b.id === focusHover);
      const involvesSelected = this.focus.selectedAgentIds.has(a.id) || this.focus.selectedAgentIds.has(b.id);
      const aIsMine = this._isMyFaction(a);
      const bIsMine = this._isMyFaction(b);

      const midX = (pA.sx + pB.sx) * 0.5;
      const liftPx = Math.max(26, Math.min(118, distPx * 0.27 + (isClash ? 12 : 6)));
      const ctrlX = midX;
      const ctrlY = Math.min(pA.sy, pB.sy) - liftPx;

      let mainCol = '#ffcb47';
      let glowCol = 'rgba(255, 203, 71, 0.34)';
      if (!isClash) {
        if (aIsMine) {
          mainCol = '#38bdf8';
          glowCol = 'rgba(56, 189, 248, 0.32)';
        } else if (bIsMine) {
          mainCol = '#fb7185';
          glowCol = 'rgba(251, 113, 133, 0.34)';
        } else {
          mainCol = '#f59e0b';
          glowCol = 'rgba(245, 158, 11, 0.28)';
        }
      }

      const alpha = hasFocus
        ? (involvesFocus ? 1.0 : 0.24)
        : (involvesSelected ? 0.96 : (isClash ? 0.88 : 0.78));
      const strokeW = (involvesFocus ? 3.2 : (isClash ? 2.4 : 2.0));

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';

      // Soft luminous outer stroke
      ctx.beginPath();
      ctx.moveTo(pA.sx, pA.sy);
      ctx.quadraticCurveTo(ctrlX, ctrlY, pB.sx, pB.sy);
      ctx.strokeStyle = glowCol;
      ctx.lineWidth = strokeW + 4.5;
      ctx.stroke();

      // Core arc stroke
      ctx.beginPath();
      ctx.moveTo(pA.sx, pA.sy);
      ctx.quadraticCurveTo(ctrlX, ctrlY, pB.sx, pB.sy);
      ctx.strokeStyle = mainCol;
      ctx.lineWidth = strokeW;
      if (!isClash) {
        ctx.setLineDash([8, 5]);
        ctx.lineDashOffset = -(this._elapsed * 38);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Midpoint quadratic point (t = 0.5)
      const apexX = 0.25 * pA.sx + 0.5 * ctrlX + 0.25 * pB.sx;
      const apexY = 0.25 * pA.sy + 0.5 * ctrlY + 0.25 * pB.sy;

      if (isClash) {
        // Clash diamond badge at apex
        const r = involvesFocus ? 9.5 : 7.5;
        ctx.save();
        ctx.translate(apexX, apexY);
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r, 0);
        ctx.closePath();
        ctx.fillStyle = '#12151B';
        ctx.fill();
        ctx.strokeStyle = mainCol;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        // Crossed clash vector blades inside diamond
        const cr = r * 0.48;
        ctx.beginPath();
        ctx.moveTo(-cr, -cr); ctx.lineTo(cr, cr);
        ctx.moveTo(cr, -cr); ctx.lineTo(-cr, cr);
        ctx.strokeStyle = '#fff7d6';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      } else {
        // Crisp directional arrowhead landing on defender
        const tanX = pB.sx - ctrlX;
        const tanY = pB.sy - ctrlY;
        const ang = Math.atan2(tanY, tanX);
        const headLen = involvesFocus ? 11 : 9;
        ctx.save();
        ctx.translate(pB.sx, pB.sy);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-headLen, -headLen * 0.48);
        ctx.lineTo(-headLen * 0.72, 0);
        ctx.lineTo(-headLen, headLen * 0.48);
        ctx.closePath();
        ctx.fillStyle = mainCol;
        ctx.fill();
        ctx.strokeStyle = '#12151B';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }

      // Focused callout pill at apex when player hovers either combatant or their HUD card!
      if (involvesFocus) {
        const lbl = isClash ? `拼点 · ${a.name} × ${b.name}` : `${a.name} → ${b.name}`;
        ctx.font = '800 10.5px "PingFang SC", "Microsoft YaHei", sans-serif';
        const tw = ctx.measureText(lbl).width;
        const pw = tw + 16;
        const ph = 18;
        const py = apexY - (isClash ? 22 : 16);
        this._drawChamferedBox(ctx, apexX - pw * 0.5, py - ph * 0.5, pw, ph, 4, 'rgba(18, 21, 27, 0.92)', mainCol, 1.3);
        ctx.fillStyle = '#F5F2EB';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, apexX, py + 0.5);
      }
      ctx.restore();
    }
  }

  /**
   * 3D Building Capture & Facility Signposts: shows building name, owner stripe, capture floor (e.g. 中枢 4F),
   * live capture progress bar, contested alert, and hover dispatch prompt during 行动 Step 2!
   */
  _drawBuildingTags(ctx, vp, view, width, height, projCtx) {
    if (!Array.isArray(this.buildings) || this.buildings.length === 0) return;

    const camFocus = Array.isArray(projCtx?.camFocus) ? projCtx.camFocus : null;
    const camDist = Number(projCtx?.camDist) || 46;
    const maxDist = camDist > 92 ? 96 : 138;
    const isMoveTargetStep = this.focus.activeOpType === 'move' && this.focus.opStep === 2;
    const isGuardTargetStep = this.focus.activeOpType === 'guard' && this.focus.opStep === 2;

    const candidates = [];
    for (const b of this.buildings) {
      const isHovered = this.focus.hoveredBuildingId === b.id;
      const isSelected = this.focus.selectedBuildingId === b.id;
      const isCapturing = b.captureProgress > 0.2;
      const isContested = b.presentFactions.length >= 2;
      const priority = isHovered || isCapturing || isContested || isSelected;

      const dist = camFocus ? Math.hypot(b.x - camFocus[0], b.z - camFocus[2]) : 0;
      if (!priority && dist > maxDist) continue;

      const roofY = getFloorY(b.floors) + 0.9;
      const p = projectWorldPoint([b.x, roofY, b.z], vp, view, width, height);
      if (!p.visible) continue;
      if (p.sx < 28 || p.sx > width - 28 || p.sy < 54 || p.sy > height - 96) continue;
      candidates.push({ b, p, dist, isHovered, isSelected, isCapturing, isContested, priority });
    }

    // Sort priority & closest first for clean screen-space decluttering, then draw back-to-front
    candidates.sort((u, v) => {
      if (u.priority !== v.priority) return u.priority ? -1 : 1;
      return u.p.viewDepth - v.p.viewDepth;
    });

    const placed = [];
    const visibleItems = [];
    for (const item of candidates) {
      const boxW = 136;
      const boxH = item.isCapturing ? 42 : 28;
      if (!item.isHovered && !item.isCapturing && !item.isContested) {
        let collides = false;
        for (const q of placed) {
          if (Math.abs(item.p.sx - q.x) < (boxW + q.w) * 0.44 && Math.abs(item.p.sy - q.y) < (boxH + q.h) * 0.56) {
            collides = true;
            break;
          }
        }
        if (collides) continue;
      }
      placed.push({ x: item.p.sx, y: item.p.sy, w: boxW, h: boxH });
      visibleItems.push(item);
    }

    // Draw far-to-near so closer/hovered signposts sit cleanly on top
    visibleItems.sort((u, v) => {
      if (u.isHovered !== v.isHovered) return u.isHovered ? 1 : -1;
      return v.p.viewDepth - u.p.viewDepth;
    });

    for (const item of visibleItems) {
      const { b, p, isHovered, isSelected, isCapturing, isContested } = item;
      const ownerPal = b.ownerFactionId ? (FACTION_TAG_COLORS[b.ownerFactionId] || FACTION_TAG_COLORS.f1) : null;
      const stripeCol = ownerPal ? ownerPal.main : '#8C867A';
      const isMine = b.ownerFactionId && b.ownerFactionId === this.myFactionId;
      const facTag = b.facilityKind && FACILITY_TAG_LABELS[b.facilityKind] ? FACILITY_TAG_LABELS[b.facilityKind] : null;

      let statusText = '据点';
      let statusBg = '#3B4252';
      let statusFg = '#E5E7EB';
      if (b.capturable) {
        if (isContested) {
          statusText = '争夺中';
          statusBg = '#F0A202';
          statusFg = '#12151B';
        } else if (isMine) {
          statusText = facTag ? `${facTag}·已占` : '已占领';
          statusBg = '#00A372';
          statusFg = '#FFFFFF';
        } else {
          const floorLbl = `${b.controlFloorIndex + 1}F占领`;
          statusText = facTag ? `${facTag}·${floorLbl}` : `中枢 ${floorLbl}`;
          statusBg = b.ownerFactionId ? stripeCol : '#1463F3';
          statusFg = '#FFFFFF';
        }
      } else if (facTag) {
        statusText = facTag;
      }

      ctx.save();
      ctx.font = '800 11px "PingFang SC", "Microsoft YaHei", sans-serif';
      const nameW = ctx.measureText(b.name).width;
      ctx.font = '800 9.5px "PingFang SC", "Microsoft YaHei", sans-serif';
      const badgeW = ctx.measureText(statusText).width + 10;

      const cardW = Math.max(106, Math.ceil(12 + nameW + 8 + badgeW + 6));
      const cardH = isCapturing ? 34 : 22;
      const cx = Math.round(p.sx);
      const cardY = Math.round(p.sy - cardH - 12);
      const cardX = Math.round(cx - cardW * 0.5);

      // Subtle vertical stem anchoring plate to building roof
      ctx.strokeStyle = isHovered ? '#38bdf8' : 'rgba(245, 242, 235, 0.55)';
      ctx.lineWidth = isHovered ? 1.8 : 1.1;
      ctx.beginPath();
      ctx.moveTo(cx, cardY + cardH);
      ctx.lineTo(cx, p.sy);
      ctx.stroke();
      ctx.fillStyle = isHovered ? '#38bdf8' : stripeCol;
      ctx.beginPath();
      ctx.arc(cx, p.sy, 2.5, 0, Math.PI * 2);
      ctx.fill();

      // Main Constructivist plate
      const borderCol = isHovered ? '#38bdf8' : (isContested ? '#F0A202' : (isSelected ? '#ffcb47' : '#12151B'));
      this._drawChamferedBox(
        ctx, cardX, cardY, cardW, cardH, 5,
        isHovered ? 'rgba(18, 25, 38, 0.95)' : 'rgba(18, 21, 27, 0.86)',
        borderCol,
        isHovered || isContested ? 1.8 : 1.2,
      );
      // Left faction color stripe
      ctx.fillStyle = stripeCol;
      ctx.fillRect(cardX + 1.5, cardY + 1.5, 3.5, cardH - 4);

      // Building name
      ctx.font = '800 11px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#F5F2EB';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.name, cardX + 9, cardY + 11.5);

      // Right capture/facility badge
      const bx = cardX + cardW - badgeW - 5;
      const by = cardY + 3.5;
      ctx.fillStyle = statusBg;
      ctx.fillRect(bx, by, badgeW, 15);
      ctx.font = '800 9.5px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = statusFg;
      ctx.textAlign = 'center';
      ctx.fillText(statusText, bx + badgeW * 0.5, by + 8);

      // Live capture progress bar inside plate
      if (isCapturing) {
        const capPal = FACTION_TAG_COLORS[b.capturingFactionId] || FACTION_TAG_COLORS.f1;
        const barX = cardX + 9;
        const barY = cardY + 23;
        const barW = cardW - 52;
        const pct = Math.max(0, Math.min(1, b.captureProgress / 100));
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(barX, barY, barW, 5);
        ctx.fillStyle = capPal.main;
        ctx.fillRect(barX, barY, Math.round(barW * pct), 5);
        ctx.font = '800 9px "Segoe UI", monospace';
        ctx.fillStyle = capPal.light;
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(b.captureProgress)}%`, cardX + cardW - 6, barY + 2.5);
      }

      // Contextual Action Callout when hovering a building during 行动 Step 2 or 守御 placement!
      if (isHovered && (isMoveTargetStep || isGuardTargetStep)) {
        const actionMsg = b.capturable && !isMine
          ? `点击派驻 · 直达 ${b.controlFloorIndex + 1}F 自动占领`
          : (isGuardTargetStep ? `点击进驻守御 · ${b.name}` : `点击进驻 · ${b.name}`);
        ctx.font = '800 10.5px "PingFang SC", "Microsoft YaHei", sans-serif';
        const aw = ctx.measureText(actionMsg).width + 18;
        const ah = 20;
        const ax = Math.round(cx - aw * 0.5);
        const ay = cardY - ah - 5;
        const actCol = isGuardTargetStep ? '#00A372' : '#1463F3';
        this._drawChamferedBox(ctx, ax, ay, aw, ah, 4, actCol, '#F5F2EB', 1.2);
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(actionMsg, cx, ay + ah * 0.5 + 0.5);
      } else if (isHovered && !this.focus.activeOpType) {
        const hasFacility = Boolean(facTag && b.facilityKind !== 'clinic');
        const hintMsg = hasFacility ? `[F] 进入${facTag}  ·  Shift+滚轮 剖切` : 'Shift+滚轮 剖切  ·  双击展开';
        ctx.font = '700 9.5px "PingFang SC", "Microsoft YaHei", sans-serif';
        const hw = ctx.measureText(hintMsg).width + 14;
        const hh = 17;
        const hx = Math.round(cx - hw * 0.5);
        const hy = cardY - hh - 4;
        this._drawChamferedBox(ctx, hx, hy, hw, hh, 3, 'rgba(18, 21, 27, 0.90)', '#38bdf8', 1.1);
        ctx.fillStyle = '#E2E8F0';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(hintMsg, cx, hy + hh * 0.5 + 0.5);
      }
      ctx.restore();
    }
  }

  /**
   * 3D Agent Identity Nameplates: displays matching pure-vector Emblem + Squad # + Name + Tactical State
   * cleanly above each on-field agent who is not currently carrying a floating Limbus dice module.
   */
  _drawAgentIdentityTags(ctx, vp, view, width, height, projCtx, activeModuleAgentIds) {
    const camFocus = Array.isArray(projCtx?.camFocus) ? projCtx.camFocus : null;
    const entries = [];

    for (const agent of this.agents.values()) {
      if (agent.retreated) continue;
      if (activeModuleAgentIds && activeModuleAgentIds.has(agent.id)) continue;

      const isMine = this._isMyFaction(agent);
      const isHovered = this.focus.hoveredAgentId === agent.id;
      const isSelected = this.focus.selectedAgentIds.has(agent.id);
      const isTargetedByFocus = Boolean(
        this.focus.hoveredAgentId && this.agents.get(this.focus.hoveredAgentId)?.targetAgentId === agent.id,
      );

      if (!isMine && !isHovered && !isSelected && !isTargetedByFocus && !agent.inCombat) {
        const dist = camFocus ? Math.hypot(agent.pos[0] - camFocus[0], agent.pos[2] - camFocus[2]) : 0;
        if (dist > 78) continue;
      }

      const headWp = typeof projCtx?.getAgentHeadWorldPos === 'function'
        ? projCtx.getAgentHeadWorldPos(agent.id)
        : null;
      const worldAnchor = headWp
        ? [headWp[0], headWp[1] + 0.16, headWp[2]]
        : [agent.pos[0], agent.pos[1] + 2.08, agent.pos[2]];
      const p = projectWorldPoint(worldAnchor, vp, view, width, height);
      if (!p.visible) continue;
      if (p.sx < -80 || p.sx > width + 80 || p.sy < 24 || p.sy > height - 24) continue;

      entries.push({ agent, p, isMine, isHovered, isSelected, isTargetedByFocus });
    }

    // Draw far-to-near, with hovered/selected always on top
    entries.sort((a, b) => {
      const pa = (a.isHovered ? 2 : 0) + (a.isSelected ? 1 : 0);
      const pb = (b.isHovered ? 2 : 0) + (b.isSelected ? 1 : 0);
      if (pa !== pb) return pa - pb;
      return b.p.viewDepth - a.p.viewDepth;
    });

    for (const e of entries) {
      const { agent, p, isMine, isHovered, isSelected, isTargetedByFocus } = e;
      const facPal = FACTION_TAG_COLORS[agent.factionId] || FACTION_TAG_COLORS.f1;
      const sqIdx = isMine ? this._squadIdxByAgentId.get(agent.id) : null;
      const emblemId = isMine ? this._emblemByAgentId.get(agent.id) : null;

      let stateChip = '';
      let stateCol = '#64748B';
      if (agent.buildingId) {
        const b = this.buildingsById.get(agent.buildingId);
        if (b && b.capturable && b.ownerFactionId !== agent.factionId && agent.floorIndex === b.controlFloorIndex) {
          stateChip = '占领中';
          stateCol = '#00A372';
        } else {
          stateChip = `${agent.floorIndex + 1}F`;
          stateCol = '#475569';
        }
      }
      if (!stateChip) {
        if (agent.pendingOp) {
          const pMap = { move: '待行动', prepare: '待战备', guard: '待守御', retreat: '待撤退' };
          stateChip = pMap[agent.pendingOp.cardType] || '待执行';
          stateCol = '#F0A202';
        } else if (agent.disengaging) { stateChip = '撤离'; stateCol = '#F0A202'; }
        else if (agent.inCombat) { stateChip = '交战'; stateCol = '#E63229'; }
        else if (agent.guarding) { stateChip = '守御'; stateCol = '#00A372'; }
        else if (agent.prepared) { stateChip = '战备'; stateCol = '#F0A202'; }
      }

      ctx.save();
      const idxText = sqIdx ? `${String(sqIdx).padStart(2, '0')}` : '';
      ctx.font = '800 9.5px "Segoe UI", monospace';
      const idxW = idxText ? ctx.measureText(idxText).width + 4 : 0;
      ctx.font = '800 10.5px "PingFang SC", "Microsoft YaHei", sans-serif';
      const nameW = ctx.measureText(agent.name).width;
      ctx.font = '800 8.8px "PingFang SC", "Microsoft YaHei", sans-serif';
      const chipW = stateChip ? ctx.measureText(stateChip).width + 8 : 0;

      const embSz = isMine ? 13 : 0;
      const dotW = !isMine ? 8 : 0;
      const padL = isMine ? 4 : 6;
      const padR = 6;
      const pillW = Math.ceil(padL + embSz + dotW + (embSz ? 4 : 2) + idxW + nameW + (chipW ? 5 + chipW : 0) + padR);
      const pillH = 20;

      const bounce = isHovered ? Math.sin(this._elapsed * 7.5) * 2.2 : 0;
      const px = Math.round(p.sx - pillW * 0.5);
      const py = Math.round(p.sy - pillH - 6 + bounce);

      const bgFill = isHovered
        ? 'rgba(14, 24, 42, 0.96)'
        : (isMine ? 'rgba(18, 21, 27, 0.88)' : 'rgba(34, 14, 18, 0.82)');
      const bdStroke = isHovered
        ? '#ffcb47'
        : (isSelected ? '#38bdf8' : (isTargetedByFocus ? '#fb7185' : facPal.main));
      const bdW = isHovered || isSelected ? 1.8 : 1.1;

      this._drawChamferedBox(ctx, px, py, pillW, pillH, 4, bgFill, bdStroke, bdW);

      let cursorX = px + padL;
      const midY = py + pillH * 0.5;

      if (isMine && emblemId) {
        this._drawAgentEmblemMini(ctx, emblemId, cursorX, py + 3.5, embSz, '#F5F2EB', isHovered ? '#F0A202' : facPal.main);
        cursorX += embSz + 4;
      } else {
        ctx.fillStyle = facPal.main;
        ctx.fillRect(cursorX, py + 5, 4, pillH - 10);
        cursorX += dotW + 2;
      }

      if (idxText) {
        ctx.font = '800 9.5px "Segoe UI", monospace';
        ctx.fillStyle = isHovered ? '#ffcb47' : facPal.light;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(idxText, cursorX, midY + 0.5);
        cursorX += idxW;
      }

      ctx.font = '800 10.5px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = isHovered ? '#FFFFFF' : (isMine ? '#F5F2EB' : '#FFDAD6');
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(agent.name, cursorX, midY + 0.5);
      cursorX += nameW;

      if (stateChip) {
        cursorX += 5;
        ctx.fillStyle = stateCol;
        ctx.fillRect(cursorX, py + 3.5, chipW, 13);
        ctx.font = '800 8.8px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = stateCol === '#F0A202' ? '#12151B' : '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.fillText(stateChip, cursorX + chipW * 0.5, midY + 0.5);
      }

      // Highlight chevron above hovered/selected/commanded agent
      if (isHovered || isSelected) {
        const chevY = py - 5;
        ctx.fillStyle = isHovered ? '#ffcb47' : '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(p.sx, chevY + 4);
        ctx.lineTo(p.sx - 4.5, chevY - 2);
        ctx.lineTo(p.sx + 4.5, chevY - 2);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /**
   * Glowing Constructivist leader-wire linking a hovered Bottom-Right Combat Matrix tile
   * or Left Roster card directly to that exact 3D agent on screen (or clamped edge arrow if off-screen).
   */
  _drawCardToAgentTether(ctx, vp, view, width, height, projCtx) {
    const anchor = this.focus.hoveredCardAnchor;
    if (!anchor || !anchor.agentId) return;
    const agent = this.agents.get(anchor.agentId);
    if (!agent || agent.retreated) return;

    const torsoPos = [agent.pos[0], agent.pos[1] + 1.05, agent.pos[2]];
    const proj = projectWorldPoint(torsoPos, vp, view, width, height);
    const inView = proj.visible && proj.sx >= 16 && proj.sx <= width - 16 && proj.sy >= 16 && proj.sy <= height - 16;

    const startX = Number(anchor.x) || width * 0.5;
    const startY = Number(anchor.y) || height * 0.5;
    const accent = anchor.source === 'combat' ? '#ffcb47' : '#38bdf8';
    const glow = anchor.source === 'combat' ? 'rgba(255, 203, 71, 0.32)' : 'rgba(56, 189, 248, 0.30)';

    ctx.save();
    if (inView) {
      const tx = proj.sx;
      const ty = proj.sy;
      const dx = tx - startX;
      const dy = ty - startY;
      const ctrlX = anchor.source === 'combat' ? startX + dx * 0.25 : startX + dx * 0.55;
      const ctrlY = anchor.source === 'combat' ? Math.min(startY, ty) - 48 : startY + dy * 0.25;

      // Outer glow wire
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.quadraticCurveTo(ctrlX, ctrlY, tx, ty);
      ctx.strokeStyle = glow;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Animated dashed crisp leader wire
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.quadraticCurveTo(ctrlX, ctrlY, tx, ty);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.0;
      ctx.setLineDash([7, 5]);
      ctx.lineDashOffset = -(this._elapsed * 46);
      ctx.stroke();
      ctx.setLineDash([]);

      // Origin anchor node on HUD card edge
      ctx.fillStyle = '#12151B';
      ctx.beginPath();
      ctx.arc(startX, startY, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Crisp 4-corner Constructivist target bracket around the 3D character
      const br = 22 + Math.sin(this._elapsed * 6) * 2.5;
      const arm = 7;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.2;
      const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
      for (const [sx, sy] of corners) {
        ctx.beginPath();
        ctx.moveTo(tx + sx * br, ty + sy * (br - arm));
        ctx.lineTo(tx + sx * br, ty + sy * br);
        ctx.lineTo(tx + sx * (br - arm), ty + sy * br);
        ctx.stroke();
      }

      // Secondary crimson target crosshair on this agent's current enemy target!
      if (agent.targetAgentId) {
        const foe = this.agents.get(agent.targetAgentId);
        if (foe && !foe.retreated) {
          const fp = projectWorldPoint([foe.pos[0], foe.pos[1] + 1.05, foe.pos[2]], vp, view, width, height);
          if (fp.visible && fp.sx >= 12 && fp.sx <= width - 12 && fp.sy >= 12 && fp.sy <= height - 12) {
            ctx.strokeStyle = '#fb7185';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.arc(fp.sx, fp.sy, 17, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(fp.sx - 23, fp.sy); ctx.lineTo(fp.sx - 12, fp.sy);
            ctx.moveTo(fp.sx + 12, fp.sy); ctx.lineTo(fp.sx + 23, fp.sy);
            ctx.moveTo(fp.sx, fp.sy - 23); ctx.lineTo(fp.sx, fp.sy - 12);
            ctx.moveTo(fp.sx, fp.sy + 12); ctx.lineTo(fp.sx, fp.sy + 23);
            ctx.stroke();
          }
        }
      }
    } else {
      // Agent is off-screen: draw clamped viewport-edge indicator pointing straight toward them!
      const cx = width * 0.5;
      const cy = height * 0.5;
      let dirX = proj.sx - cx;
      let dirY = proj.sy - cy;
      if (!proj.visible) {
        dirX = -dirX;
        dirY = -dirY;
      }
      const len = Math.hypot(dirX, dirY) || 1;
      dirX /= len;
      dirY /= len;

      const padX = 110;
      const padY = 82;
      const halfW = Math.max(40, width * 0.5 - padX);
      const halfH = Math.max(40, height * 0.5 - padY);
      const scale = Math.min(
        Math.abs(dirX) > 0.001 ? halfW / Math.abs(dirX) : Infinity,
        Math.abs(dirY) > 0.001 ? halfH / Math.abs(dirY) : Infinity,
      );
      const ex = cx + dirX * scale;
      const ey = cy + dirY * scale;

      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(ex, ey);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = -(this._elapsed * 40);
      ctx.stroke();
      ctx.setLineDash([]);

      const camFocus = Array.isArray(projCtx?.camFocus) ? projCtx.camFocus : [0, 0, 0];
      const distM = Math.round(Math.hypot(agent.pos[0] - camFocus[0], agent.pos[2] - camFocus[2]));
      const lbl = `${agent.name} · ${distM}m · 点击跳转`;
      ctx.font = '800 10.5px "PingFang SC", "Microsoft YaHei", sans-serif';
      const tw = ctx.measureText(lbl).width + 20;
      const th = 22;
      this._drawChamferedBox(ctx, ex - tw * 0.5, ey - th * 0.5, tw, th, 5, 'rgba(18, 21, 27, 0.94)', accent, 1.8);
      ctx.fillStyle = '#F5F2EB';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, ex, ey + 0.5);
    }
    ctx.restore();
  }

  /**
   * 3D Clickable Side Q/E Skill Pod floating directly beside a hovered or selected friendly in-combat agent.
   * Damps screen-space motion when pointer is inside the pod so lunging fighters never jitter buttons away!
   */
  _drawWorldCombatSkillPod(ctx, vp, view, width, height) {
    const prevPod = this._activeSkillPod;
    this._activeSkillPod = null;
    if (this.focus.activeOpType) {
      this._skillPodSmoothPos = null;
      return;
    }

    let targetId = this.focus.combatActionAgentId || this.focus.hoveredAgentId || null;
    let agent = targetId ? this.agents.get(targetId) : null;
    if (!agent || agent.retreated || !agent.inCombat || !this._isMyFaction(agent)) {
      agent = null;
      if (this.focus.selectedAgentIds && this.focus.selectedAgentIds.size === 1) {
        const [onlyId] = this.focus.selectedAgentIds;
        const cand = this.agents.get(onlyId);
        if (cand && !cand.retreated && cand.inCombat && this._isMyFaction(cand)) {
          agent = cand;
        }
      }
    }
    if (!agent) {
      this._skillPodSmoothPos = null;
      return;
    }

    const torsoPos = [agent.pos[0], agent.pos[1] + 0.98, agent.pos[2]];
    const p = projectWorldPoint(torsoPos, vp, view, width, height);
    if (!p.visible || p.sx < 24 || p.sx > width - 24 || p.sy < 48 || p.sy > height - 48) {
      this._skillPodSmoothPos = null;
      return;
    }

    const btnW = 64;
    const btnH = 48;
    const gap = 6;
    const podW = btnW * 2 + gap;
    const podH = btnH;

    // Place cleanly to the side away from active opponent so it never occludes clash arcs/opponent
    let placeLeft = false;
    if (agent.targetAgentId) {
      const foe = this.agents.get(agent.targetAgentId);
      if (foe && !foe.retreated) {
        const fp = projectWorldPoint([foe.pos[0], foe.pos[1] + 0.98, foe.pos[2]], vp, view, width, height);
        if (fp.visible && fp.sx > p.sx) placeLeft = true;
      }
    }
    if (!placeLeft && p.sx + 38 + podW > width - 22) placeLeft = true;
    if (placeLeft && p.sx - 38 - podW < 22) placeLeft = false;

    const goalX = Math.round(placeLeft ? (p.sx - 36 - podW) : (p.sx + 36));
    const goalY = Math.round(Math.max(52, Math.min(height - 230, p.sy - podH * 0.5)));

    // Smooth-damp pod screen position (heavily stabilized while cursor is over the pod so clicking is effortless!)
    const pointerOverPrevPod = Boolean(
      prevPod && prevPod.agentId === agent.id && prevPod.bounds &&
      this._pointerScreen.x >= prevPod.bounds.x - 10 && this._pointerScreen.x <= prevPod.bounds.x + prevPod.bounds.w + 10 &&
      this._pointerScreen.y >= prevPod.bounds.y - 10 && this._pointerScreen.y <= prevPod.bounds.y + prevPod.bounds.h + 10,
    );
    let podX = goalX;
    let podY = goalY;
    if (this._skillPodSmoothPos && this._skillPodSmoothPos.agentId === agent.id) {
      const rate = pointerOverPrevPod ? 0.06 : 0.28;
      this._skillPodSmoothPos.x += (goalX - this._skillPodSmoothPos.x) * rate;
      this._skillPodSmoothPos.y += (goalY - this._skillPodSmoothPos.y) * rate;
      podX = Math.round(this._skillPodSmoothPos.x);
      podY = Math.round(this._skillPodSmoothPos.y);
    } else {
      this._skillPodSmoothPos = { agentId: agent.id, x: goalX, y: goalY };
    }

    const hand = Array.isArray(agent.hand) ? agent.hand : [];
    const ARCH_ICONS = {
      katana_duelist: { special: 1, tactical: 2, finisher: 3 },
      sniper_owl: { special: 4, tactical: 5, finisher: 6 },
      halberd_bastion: { special: 7, tactical: 8, finisher: 3 },
      carbine_raider: { special: 5, tactical: 4, finisher: 6 },
      twinblade_phantom: { special: 2, tactical: 1, finisher: 8 },
    };
    const iconTbl = ARCH_ICONS[agent.archetypeId] || ARCH_ICONS.katana_duelist;
    const guiDrawSkill = typeof window !== 'undefined' && window.EpochGUI?.RENDER?.drawSkillIcon;

    const slotsMeta = [
      { slotIndex: 0, key: 'Q', x: podX, sk: hand[0] || null },
      { slotIndex: 1, key: 'E', x: podX + btnW + gap, sk: hand[1] || null },
    ];

    // Record hitboxes + generous bridge box connecting character torso to pod so cursor travel never flickers!
    const bridgeLeft = Math.min(p.sx - 26, podX - 10);
    const bridgeRight = Math.max(p.sx + 26, podX + podW + 10);
    const bridgeTop = Math.min(p.sy - 30, podY - 10);
    const bridgeBot = Math.max(p.sy + 30, podY + podH + 10);
    this._activeSkillPod = {
      agentId: agent.id,
      bounds: { x: podX, y: podY, w: podW, h: podH },
      keepOpenBounds: { x: bridgeLeft, y: bridgeTop, w: bridgeRight - bridgeLeft, h: bridgeBot - bridgeTop },
      slots: slotsMeta.map((m) => ({
        slotIndex: m.slotIndex,
        rect: { x: m.x, y: podY, w: btnW, h: btnH },
      })),
    };

    ctx.save();
    // Crisp leader tick linking pod cleanly to agent torso
    const anchorEdgeX = podX + podW * 0.5 < p.sx ? (podX + podW) : podX;
    ctx.strokeStyle = 'rgba(255, 203, 71, 0.88)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(p.sx + (anchorEdgeX < p.sx ? -16 : 16), p.sy);
    ctx.lineTo(anchorEdgeX, podY + podH * 0.5);
    ctx.stroke();

    // Compact Live Combat Phase & Personal Round Header directly above Q/E buttons!
    const phase = agent.combatPhase || 'ready';
    const remSec = agent.phaseRemainMs > 40 ? ` ${(agent.phaseRemainMs / 1000).toFixed(1)}s` : '';
    const phMeta = {
      ready: { text: '就绪可出招', col: '#00A372' },
      declaring: { text: `声明中${remSec}`, col: '#38bdf8' },
      clash: { text: '拼点交锋', col: '#F0A202' },
      attacking: { text: '攻击结算', col: '#E63229' },
      recovery: { text: `空窗等待${remSec}`, col: '#818CF8' },
      resting: { text: '休整中', col: '#94A3B8' },
    }[phase] || { text: '交战中', col: '#38bdf8' };
    const hdrH = 18;
    const hdrY = podY - hdrH - 3;
    this._drawChamferedBox(ctx, podX, hdrY, podW, hdrH, 4, 'rgba(18, 21, 27, 0.92)', phMeta.col, 1.2);
    ctx.fillStyle = phMeta.col;
    ctx.fillRect(podX + 1.5, hdrY + 1.5, 3, hdrH - 4);
    ctx.font = '800 9.5px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#F5F2EB';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(phMeta.text, podX + 8, hdrY + 8.5);
    const cap = agent.actionCapacity || 3;
    const rem = agent.actionRemaining ?? cap;
    ctx.font = '800 9px "Segoe UI", monospace';
    ctx.fillStyle = '#CBD5E1';
    ctx.textAlign = 'right';
    ctx.fillText(`R${agent.round || 1} ${rem}/${cap}格`, podX + podW - 6, hdrY + 8.5);
    if ((phase === 'declaring' || phase === 'recovery') && agent.phaseTotalMs > 0) {
      const ratio = Math.max(0.05, Math.min(1, 1 - agent.phaseRemainMs / agent.phaseTotalMs));
      ctx.fillStyle = phMeta.col;
      ctx.fillRect(podX + 4, hdrY + hdrH - 2.5, Math.round((podW - 8) * ratio), 2);
    }

    for (const m of slotsMeta) {
      const rx = m.x;
      const ry = podY;
      const sk = m.sk;
      const isRec = Boolean(agent.staggered || sk?.isRecover || sk?.category === 'recover');
      const isEmptySlot = Boolean(!isRec && (sk?.empty || sk?.category === 'empty'));
      const tier = isRec ? 'recover' : (sk?.category || 'special');
      const usable = !isEmptySlot && (isRec || !sk || sk.usable !== false);
      const isQueued = agent.queuedSlot === m.slotIndex;
      const flashT = this._worldSkillFlash.get(`${agent.id}:${m.slotIndex}`) || 0;
      const isBtnHover =
        this._pointerScreen.x >= rx && this._pointerScreen.x <= rx + btnW &&
        this._pointerScreen.y >= ry && this._pointerScreen.y <= ry + btnH;

      if (isEmptySlot) {
        ctx.save();
        ctx.globalAlpha = 0.72;
        this._drawChamferedBox(ctx, rx, ry, btnW, btnH, 5, 'rgba(28, 32, 40, 0.88)', '#64748B', 1.1);
        ctx.fillStyle = '#475569';
        ctx.fillRect(rx + 4, ry + 6, 15, 15);
        ctx.font = '900 10px "Segoe UI", monospace';
        ctx.fillStyle = '#CBD5E1';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(m.key, rx + 11.5, ry + 14);
        ctx.font = '700 9.5px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = '#94A3B8';
        ctx.fillText('回合末补', rx + btnW * 0.5, ry + 36);
        ctx.restore();
        continue;
      }

      let bg = '#161C26';
      let rib = '#1463F3';
      let fg = '#F5F2EB';
      if (tier === 'recover') { bg = '#FDF0CF'; rib = '#F0A202'; fg = '#12151B'; }
      else if (tier === 'tactical') { bg = '#241F16'; rib = '#F0A202'; fg = '#FFE8B0'; }
      else if (tier === 'finisher') { bg = '#2D1418'; rib = '#E63229'; fg = '#FFFFFF'; }

      if (flashT > 0.05) { bg = rib; fg = '#12151B'; }
      const liftY = isBtnHover ? -2 : 0;

      ctx.save();
      ctx.globalAlpha = usable || isQueued ? 0.97 : 0.54;
      this._drawChamferedBox(
        ctx, rx, ry + liftY, btnW, btnH, 5,
        bg,
        isQueued ? '#ffcb47' : (isBtnHover ? '#ffcb47' : rib),
        isQueued ? 2.4 : (isBtnHover ? 2.0 : 1.4),
      );
      // Top tier accent ribbon
      ctx.fillStyle = isQueued ? '#ffcb47' : rib;
      ctx.fillRect(rx + 1.5, ry + liftY + 1.5, btnW - 8, 2.8);

      // Top-left crisp Keycap badge [Q] / [E]
      ctx.fillStyle = isQueued || isBtnHover ? '#ffcb47' : '#F5F2EB';
      ctx.fillRect(rx + 4, ry + liftY + 6, 15, 15);
      ctx.font = '900 10px "Segoe UI", monospace';
      ctx.fillStyle = '#12151B';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(m.key, rx + 11.5, ry + liftY + 14);

      // Skill vector icon (top-right area)
      const iconId = isRec ? 'recover' : (iconTbl[tier] || 1);
      if (typeof guiDrawSkill === 'function') {
        guiDrawSkill(ctx, iconId, rx + 35, ry + liftY + 6, 16, fg, '#E63229');
      } else {
        ctx.fillStyle = fg;
        ctx.fillRect(rx + 38, ry + liftY + 9, 9, 9);
      }

      // Concise skill name (or 已预约 indicator when queued!)
      const skName = isQueued ? '已预约' : (isRec ? '恢复平衡' : (sk?.name || (m.slotIndex === 0 ? '特攻' : '战技')));
      ctx.font = '800 10px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = isQueued ? '#ffcb47' : fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(skName.slice(0, 5), rx + btnW * 0.5, ry + liftY + 37);
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * Crisp, anti-aliased 3D-projected Bezier Action Mode trajectories (Destination Pin + Ambient Capture Tethers).
   */
  _drawActionTrajectories(ctx, vp, view, width, height) {
    const ap = this.focus.actionPreview;
    if (!ap || !ap.active) return;

    const ids = Array.isArray(ap.fromAgentIds) ? ap.fromAgentIds : [];
    const col = ap.colorCss || '#38bdf8';
    const glow = ap.glowCss || 'rgba(56, 189, 248, 0.32)';
    const tp = Array.isArray(ap.targetPos) ? ap.targetPos : null;
    if (!tp) return;

    const destProj = projectWorldPoint(tp, vp, view, width, height);

    ctx.save();
    // Draw true 3D-projected curved trajectories from every locked/captured agent to destination/anchor
    for (let i = 0; i < ids.length; i++) {
      const ag = this.agents.get(ids[i]);
      if (!ag || ag.retreated) continue;
      const ax = ag.pos[0];
      const ay = ag.pos[1] + 0.42;
      const az = ag.pos[2];
      const bx = tp[0];
      const by = tp[1] + 0.08;
      const bz = tp[2];
      const dist = Math.hypot(bx - ax, bz - az);
      if (dist < 0.35) continue;

      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      const lift = ap.isDestination ? Math.min(2.6, 0.45 + dist * 0.07) : Math.min(1.2, 0.25 + dist * 0.04);
      const my = Math.max(ay, by) + lift;

      const segs = 14;
      const pts = [];
      let anyVisible = false;
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const omt = 1 - u;
        const wx = omt * omt * ax + 2 * omt * u * mx + u * u * bx;
        const wy = omt * omt * ay + 2 * omt * u * my + u * u * by;
        const wz = omt * omt * az + 2 * omt * u * mz + u * u * bz;
        const pp = projectWorldPoint([wx, wy, wz], vp, view, width, height);
        if (pp.visible) anyVisible = true;
        pts.push(pp);
      }
      if (!anyVisible || pts.length < 2) continue;

      // Soft outer glow stroke
      ctx.beginPath();
      ctx.moveTo(pts[0].sx, pts[0].sy);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].sx, pts[k].sy);
      ctx.strokeStyle = glow;
      ctx.lineWidth = ap.isDestination ? 6.5 : 4.2;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Animated dashed core trajectory
      ctx.beginPath();
      ctx.moveTo(pts[0].sx, pts[0].sy);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].sx, pts[k].sy);
      ctx.strokeStyle = col;
      ctx.lineWidth = ap.isDestination ? 2.4 : 1.7;
      ctx.setLineDash(ap.isDestination ? [10, 6] : [5, 5]);
      ctx.lineDashOffset = -(this._elapsed * (ap.isDestination ? 52 : 28));
      ctx.stroke();
      ctx.setLineDash([]);

      // Sharp directional arrowhead landing cleanly at destination in Step 2!
      if (ap.isDestination) {
        const pEnd = pts[pts.length - 1];
        const pPrev = pts[pts.length - 2];
        if (pEnd.visible) {
          const ang = Math.atan2(pEnd.sy - pPrev.sy, pEnd.sx - pPrev.sx);
          const hl = 10.5;
          ctx.save();
          ctx.translate(pEnd.sx, pEnd.sy);
          ctx.rotate(ang);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(-hl, -hl * 0.46);
          ctx.lineTo(-hl * 0.72, 0);
          ctx.lineTo(-hl, hl * 0.46);
          ctx.closePath();
          ctx.fillStyle = col;
          ctx.fill();
          ctx.strokeStyle = '#12151B';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Compact contextual cursor badge (shows count / building capture / reinforce / cooldown right at cursor!)
    if (destProj.visible && ap.label) {
      const lbl = ap.label;
      ctx.font = '800 10.5px "PingFang SC", "Microsoft YaHei", sans-serif';
      const tw = ctx.measureText(lbl).width + 18;
      const th = 20;
      const bx = Math.round(Math.max(12, Math.min(width - tw - 12, destProj.sx - tw * 0.5)));
      const by = Math.round(Math.max(48, Math.min(height - 92, destProj.sy + 20)));
      const borderCol = ap.cooldownSec > 0 ? '#F0A202' : col;
      this._drawChamferedBox(ctx, bx, by, tw, th, 4, 'rgba(18, 21, 27, 0.92)', borderCol, 1.5);
      ctx.fillStyle = ap.cooldownSec > 0 ? '#FCD34D' : '#F5F2EB';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, bx + tw * 0.5, by + th * 0.5 + 0.5);
    }
    ctx.restore();
  }

  /**
   * In-World Clickable Engagement Zone Tactical Bars directly above every active skirmish zone!
   * Lets players switch [强压 / 持衡 / 撤离] directly on the 3D battlefield with 1 click or Z/X/C!
   */
  _drawEngagementZoneControls(ctx, vp, view, width, height) {
    this._zoneControlHits = [];
    if (!Array.isArray(this.zones) || this.zones.length === 0) return;

    const stancePalette = {
      press: { label: '强压', key: 'Z', col: '#E63229' },
      hold: { label: '持衡', key: 'X', col: '#1463F3' },
      disengage: { label: '撤离', key: 'C', col: '#00A372' },
    };
    const basis = computeGroundBasis(view);

    for (let zi = 0; zi < this.zones.length; zi++) {
      const z = this.zones[zi];
      const curMode = stancePalette[z.tactic] ? z.tactic : 'hold';
      const curMeta = stancePalette[curMode];

      // 1. Subtle ground-projected dashed perimeter ring marking the live skirmish boundary
      const ringPts = projectGroundArcPoints(
        [z.x, 0.30, z.z],
        basis,
        Math.max(7, Math.min(20, z.radius || 12)),
        0,
        Math.PI * 2,
        36,
        vp,
        view,
        width,
        height,
      );
      if (ringPts.some((pt) => pt.visible)) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ringPts[0].sx, ringPts[0].sy);
        for (let i = 1; i < ringPts.length; i++) ctx.lineTo(ringPts[i].sx, ringPts[i].sy);
        ctx.closePath();
        ctx.strokeStyle = curMeta.col;
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([8, 6]);
        ctx.lineDashOffset = -(this._elapsed * 16);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // 2. Floating Clickable Zone Tactic Bar anchored cleanly above skirmish center
      const p = projectWorldPoint([z.x, 3.6, z.z], vp, view, width, height);
      if (!p.visible || p.sx < 40 || p.sx > width - 40 || p.sy < 54 || p.sy > height - 210) continue;

      const title = `${z.code} ${z.label}`.trim();
      ctx.save();
      ctx.font = '800 10px "PingFang SC", "Microsoft YaHei", sans-serif';
      const titleW = Math.min(92, ctx.measureText(title).width + 12);
      const btnW = 44;
      const btnGap = 3;
      const barW = Math.ceil(titleW + 6 + btnW * 3 + btnGap * 2 + 6);
      const barH = 22;
      const bx = Math.round(Math.max(12, Math.min(width - barW - 12, p.sx - barW * 0.5)));
      const by = Math.round(Math.max(54, Math.min(height - 220, p.sy - 28)));

      this._drawChamferedBox(ctx, bx, by, barW, barH, 4, 'rgba(18, 21, 27, 0.88)', curMeta.col, 1.4);
      ctx.fillStyle = curMeta.col;
      ctx.fillRect(bx + 1.5, by + 1.5, 3, barH - 4);

      ctx.fillStyle = '#F5F2EB';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, bx + 8, by + barH * 0.5 + 0.5);

      const modes = ['press', 'hold', 'disengage'];
      let cursorX = bx + titleW + 4;
      for (let mi = 0; mi < modes.length; mi++) {
        const m = modes[mi];
        const meta = stancePalette[m];
        const isAct = curMode === m;
        const rect = { x: cursorX, y: by + 3, w: btnW, h: barH - 6 };
        const isHov =
          this._pointerScreen.x >= rect.x && this._pointerScreen.x <= rect.x + rect.w &&
          this._pointerScreen.y >= rect.y && this._pointerScreen.y <= rect.y + rect.h;

        this._zoneControlHits.push({ zoneId: z.id, mode: m, label: meta.label, rect });

        ctx.fillStyle = isAct ? meta.col : (isHov ? '#2A3342' : '#1D232E');
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        if (isHov || isAct) {
          ctx.strokeStyle = isHov ? '#ffcb47' : '#F5F2EB';
          ctx.lineWidth = 1;
          ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1);
        }
        ctx.font = '800 9px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = isAct ? '#FFFFFF' : '#CBD5E1';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${meta.key}${meta.label}`, rect.x + rect.w * 0.5, rect.y + rect.h * 0.5 + 0.5);

        cursorX += btnW + btnGap;
      }
      ctx.restore();
    }
  }

  /**
   * Subtle Space-Hold Anchor Lock indicator (shows live tracked agent / engagement zone / squad centroid).
   */
  _drawAnchorTrackingHud(ctx, vp, view, width, height) {
    const tr = this.focus.anchorTracking;
    if (!tr || !tr.active) return;

    ctx.save();
    const lbl = tr.label || '锚点追踪';
    ctx.font = '800 11px "PingFang SC", "Microsoft YaHei", sans-serif';
    const tw = ctx.measureText(lbl).width + 30;
    const th = 24;
    const bx = Math.round((width - tw) * 0.5);
    const by = 16;
    this._drawChamferedBox(ctx, bx, by, tw, th, 5, 'rgba(18, 21, 27, 0.90)', '#38bdf8', 1.6);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(bx + 6, by + 6, 4, th - 12);
    ctx.fillStyle = '#F5F2EB';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, bx + 16, by + th * 0.5 + 0.5);

    if (Array.isArray(tr.worldPos)) {
      const p = projectWorldPoint(tr.worldPos, vp, view, width, height);
      if (p.visible && p.sx >= 12 && p.sx <= width - 12 && p.sy >= 12 && p.sy <= height - 12) {
        const r = 28 + Math.sin(this._elapsed * 7) * 2.5;
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.88)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this._onUnlockAudio);
      window.removeEventListener('keydown', this._onUnlockAudio);
    }
    this.agents.clear();
    this.exchanges.clear();
    this.sparks.length = 0;
    this.slashes.length = 0;
    this.popups.length = 0;
    this.diceRenderer.dispose();
    this.sound.dispose();
  }
}

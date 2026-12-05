import { createRequire } from 'node:module';
import {
  AGENT_ARCHETYPES,
  CITY_MAP_BLUEPRINT,
  FACTION_PRESETS,
  MODULE_TYPES,
  OPERATION_CARD_TYPES,
  SIM_CONFIG,
  TACTIC_MODES,
  getBuildingEntranceWorld,
  getCoreWorldPos,
  getFloorY,
  getRoomWorldCenter,
} from '../shared/spec.js';

const require = createRequire(import.meta.url);
const Combat = require('./combat/combat.js');
const CombatRules = require('./combat/rules.js');

const ARCHETYPE_BY_ID = new Map(AGENT_ARCHETYPES.map((a) => [a.id, a]));
const FACTION_BY_ID = new Map(FACTION_PRESETS.map((f) => [f.id, f]));
const BUILDING_BY_ID = new Map(CITY_MAP_BLUEPRINT.buildings.map((b) => [b.id, b]));

const TACTIC_TO_KERNEL = {
  [TACTIC_MODES.PRESS]: 'pressure',
  [TACTIC_MODES.HOLD]: 'steady',
  [TACTIC_MODES.DISENGAGE]: 'withdraw',
  pressure: 'pressure',
  steady: 'steady',
  withdraw: 'withdraw',
};

const KERNEL_TO_TACTIC = {
  pressure: TACTIC_MODES.PRESS,
  steady: TACTIC_MODES.HOLD,
  withdraw: TACTIC_MODES.DISENGAGE,
};

const SLOT_TO_CATEGORY = {
  basic1: 'basic1',
  basic2: 'basic2',
  special: 'special',
  tech: 'tactical',
  ultimate: 'finisher',
  recover: 'recover',
};

const MIN_SEPARATION = SIM_CONFIG.AGENT_COLLISION_RADIUS * 2; // 1.3m

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function hypotXZ(a, b) {
  return Math.hypot((a.x ?? 0) - (b.x ?? 0), (a.z ?? 0) - (b.z ?? 0));
}

function hypot3D(a, b) {
  return Math.hypot((a.x ?? 0) - (b.x ?? 0), (a.y ?? 0) - (b.y ?? 0), (a.z ?? 0) - (b.z ?? 0));
}

function isInsideBuildingFootprint(x, z, b, pad = 0.65) {
  const hw = b.width / 2 + pad;
  const hd = b.depth / 2 + pad;
  return x >= b.x - hw && x <= b.x + hw && z >= b.z - hd && z <= b.z + hd;
}

function findBuildingAt(x, z, pad = 0) {
  for (const b of CITY_MAP_BLUEPRINT.buildings) {
    if (isInsideBuildingFootprint(x, z, b, pad)) return b;
  }
  return null;
}

function nudgeOutOfBuildings(x, z, pad = 1.1) {
  let nx = clamp(x, -76, 76);
  let nz = clamp(z, -56, 56);
  for (const b of CITY_MAP_BLUEPRINT.buildings) {
    const hw = b.width / 2 + pad;
    const hd = b.depth / 2 + pad;
    if (Math.abs(nx - b.x) < hw && Math.abs(nz - b.z) < hd) {
      const dx = hw - Math.abs(nx - b.x);
      const dz = hd - Math.abs(nz - b.z);
      if (dx < dz) {
        nx = b.x + (nx >= b.x ? hw : -hw);
      } else {
        nz = b.z + (nz >= b.z ? hd : -hd);
      }
    }
  }
  return { x: clamp(nx, -76, 76), z: clamp(nz, -56, 56) };
}

function preferredCoreType(b) {
  const hasElevator = (b.cores || []).some((c) => c.type === MODULE_TYPES.ELEVATOR);
  return hasElevator ? MODULE_TYPES.ELEVATOR : MODULE_TYPES.STAIRWELL;
}

function floorTransitionRate(coreType) {
  return coreType === MODULE_TYPES.ELEVATOR
    ? SIM_CONFIG.FLOOR_HEIGHT / SIM_CONFIG.ELEVATOR_TIME_PER_FLOOR
    : SIM_CONFIG.FLOOR_HEIGHT / SIM_CONFIG.STAIR_TIME_PER_FLOOR;
}

function buildKernelKits() {
  const lit = (v) => ['lit', v];
  const self = ['get', 'self'];
  const foe = ['get', 'other'];
  const add = (who, status, n) => [who, lit(status), n, 'ADD_STATUS'];
  const die = (kind, level, base, effectLabel = '') => ({ kind, level, base, effectLabel });
  const sk = (id, name, type, dice, cost = {}, effects = {}, effectLabel = '', actionCost = 1) => ({
    id,
    name,
    type,
    dice,
    cost,
    actionCost,
    effects,
    effectLabel,
  });

  return {
    katana_duelist: [
      sk('k_b1', '居合斩', 'basic1', [die('slash', 3, 2, '集中 +1'), die('slash', 2, 2)], {}, {
        hit: add(self, 'focus', 1),
      }, '集中 +1'),
      sk('k_b2', '二连突', 'basic2', [die('pierce', 3, 2, '蓄势 +2'), die('slash', 3, 2)], {}, {
        clashWon: add(self, 'charge', 2),
      }, '蓄势 +2'),
      sk('k_sp', '疾风四闪', 'special', [
        die('slash', 3, 1), die('slash', 3, 1), die('slash', 4, 2), die('slash', 5, 2, '蓄势 +3'),
      ], { energy: 14 }, {
        start: add(self, 'charge', 3),
        hit: add(self, 'focus', 1),
      }, '蓄势 +3'),
      sk('k_tc', '断钢架势', 'tech', [
        die('slash', 5, 3, '消耗蓄势升阶'), die('slash', 5, 2), die('pierce', 5, 2),
      ], { energy: 18 }, {
        start: [self, lit('charge'), 8, 'SPEND_STATUS', 4, 'DIV', 'FLOOR', 'RAISE_DICE'],
      }, '蓄势升阶'),
      sk('k_fn', '明镜一闪', 'ultimate', [
        die('slash', 6, 4, '集中 +4'), die('slash', 6, 3), die('slash', 7, 4),
      ], { energy: 30 }, {
        start: add(self, 'focus', 4),
      }, '集中 +4', 2),
    ],

    sniper_owl: [
      sk('s_b1', '精准点射', 'basic1', [die('pierce', 4, 2, '集中 +1')], { ammo: 1 }, {
        hit: add(self, 'focus', 1),
      }, '集中 +1'),
      sk('s_b2', '双发速射', 'basic2', [die('pierce', 3, 2, '希望 +1'), die('pierce', 3, 2)], { ammo: 2 }, {
        hit: add(self, 'hope', 1),
      }, '希望 +1'),
      sk('s_sp', '穿甲狙杀', 'special', [
        die('pierce', 5, 3, '施加 裂伤 +2'), die('pierce', 4, 2),
      ], { energy: 13, ammo: 2 }, {
        hit: add(foe, 'wound', 2),
      }, '施加 裂伤 +2'),
      sk('s_tc', '高空压制', 'tech', [
        die('pierce', 4, 3, '施加 绝望 +2'), die('pierce', 4, 3), die('pierce', 5, 3),
      ], { energy: 16, ammo: 3 }, {
        hit: add(foe, 'despair', 2),
      }, '施加 绝望 +2'),
      sk('s_fn', '贯楼一击', 'ultimate', [
        die('pierce', 7, 5, '集中 +3 / 裂伤 +3'), die('pierce', 6, 4),
      ], { energy: 28, ammo: 4 }, {
        start: [...add(self, 'focus', 3), ...add(self, 'hope', 3)],
        hit: add(foe, 'wound', 3),
      }, '施加 裂伤 +3', 2),
    ],

    halberd_bastion: [
      sk('h_b1', '横扫立威', 'basic1', [die('blunt', 3, 2, '施加 震颤 +2'), die('slash', 3, 1)], {}, {
        hit: add(foe, 'tremor', 2),
      }, '施加 震颤 +2'),
      sk('h_b2', '重戟震地', 'basic2', [die('blunt', 4, 2, '施加 震颤 +3'), die('blunt', 3, 2)], {}, {
        clashWon: add(foe, 'tremor', 3),
      }, '施加 震颤 +3'),
      sk('h_sp', '铁壁反冲', 'special', [
        die('blunt', 4, 3, '施加 震颤 +3'), die('blunt', 4, 2), die('slash', 4, 2),
      ], { energy: 14 }, {
        hit: add(foe, 'tremor', 3),
      }, '施加 震颤 +3'),
      sk('h_tc', '固守连环', 'tech', [
        die('blunt', 5, 3), die('blunt', 5, 3), die('slash', 5, 2, '震破爆发'),
      ], { energy: 18 }, {
        hit: [['get', 'last'], ['if', [foe, 'BURST'], []]],
      }, '震破爆发'),
      sk('h_fn', '崩山裂阵', 'ultimate', [
        die('blunt', 6, 5, '施加 震颤 +4 / 震破'), die('blunt', 6, 4),
      ], { energy: 32 }, {
        hit: [...add(foe, 'tremor', 4), ['get', 'first'], ['if', [foe, 'BURST'], []]],
      }, '震破爆发', 2),
    ],

    carbine_raider: [
      sk('c_b1', '三发点射', 'basic1', [die('pierce', 3, 1, '施加 烧伤 +1'), die('pierce', 3, 1)], { ammo: 2 }, {
        hit: add(foe, 'burn', 1),
      }, '施加 烧伤 +1'),
      sk('c_b2', '压制连射', 'basic2', [die('pierce', 3, 1), die('pierce', 3, 1), die('pierce', 3, 2, '施加 烧伤 +2')], { ammo: 3 }, {
        hit: add(foe, 'burn', 2),
      }, '施加 烧伤 +2'),
      sk('c_sp', '近距倾泻', 'special', [
        die('pierce', 4, 2, '施加 烧伤 +3'), die('pierce', 4, 2), die('blunt', 4, 2),
      ], { energy: 13, ammo: 4 }, {
        hit: add(foe, 'burn', 3),
      }, '施加 烧伤 +3'),
      sk('c_tc', '战术穿插', 'tech', [
        die('pierce', 4, 3, '蓄势 +2'), die('pierce', 5, 3), die('pierce', 5, 3),
      ], { energy: 17, ammo: 5 }, {
        start: add(self, 'charge', 2),
        hit: add(foe, 'burn', 2),
      }, '施加 烧伤 +2'),
      sk('c_fn', '全弹暴走', 'ultimate', [
        die('pierce', 5, 4, '施加 烧伤 +4'), die('pierce', 5, 4), die('pierce', 6, 4), die('pierce', 6, 4),
      ], { energy: 26, ammo: 8 }, {
        hit: add(foe, 'burn', 4),
      }, '施加 烧伤 +4', 2),
    ],

    twinblade_phantom: [
      sk('t_b1', '交错割裂', 'basic1', [die('slash', 3, 1, '施加 流血 +2'), die('pierce', 3, 1)], {}, {
        hit: add(foe, 'bleed', 2),
      }, '施加 流血 +2'),
      sk('t_b2', '影步三刃', 'basic2', [die('slash', 3, 1), die('slash', 3, 1), die('pierce', 3, 2, '施加 流血 +2')], {}, {
        hit: add(foe, 'bleed', 2),
      }, '施加 流血 +2'),
      sk('t_sp', '背刺连环', 'special', [
        die('pierce', 4, 2, '施加 裂伤 +2'), die('slash', 4, 2), die('pierce', 5, 2),
      ], { energy: 12 }, {
        hit: add(foe, 'wound', 2),
      }, '施加 裂伤 +2'),
      sk('t_tc', '幽影绞杀', 'tech', [
        die('slash', 5, 3, '施加 流血 +3'), die('pierce', 5, 3), die('slash', 5, 3),
      ], { energy: 18 }, {
        hit: add(foe, 'bleed', 3),
      }, '施加 流血 +3'),
      sk('t_fn', '千刃绝影', 'ultimate', [
        die('slash', 6, 3, '施加 流血 +3 / 裂伤 +2'), die('pierce', 6, 3), die('slash', 6, 4), die('pierce', 7, 4),
      ], { energy: 30 }, {
        hit: [...add(foe, 'bleed', 3), ...add(foe, 'wound', 2)],
      }, '施加 流血/裂伤', 2),
    ],
  };
}

const KERNEL_KITS = buildKernelKits();

function getPlazaFormation(factionId) {
  const sign = factionId === 'f1' ? -1 : 1;
  // Staggered W-formation on central plaza (strictly outside downtown building footprints)
  const offsets = [
    { archetypeId: 'halberd_bastion', x: 9.5 * sign, z: 0 },
    { archetypeId: 'katana_duelist', x: 11.5 * sign, z: 5.5 * sign },
    { archetypeId: 'twinblade_phantom', x: 11.5 * sign, z: -5.5 * sign },
    { archetypeId: 'carbine_raider', x: 15.5 * sign, z: 2.8 * sign },
    { archetypeId: 'sniper_owl', x: 16.5 * sign, z: -3.2 * sign },
  ];
  return offsets.map((o) => {
    const p = nudgeOutOfBuildings(o.x, o.z);
    return { archetypeId: o.archetypeId, x: p.x, y: SIM_CONFIG.SIDEWALK_Y, z: p.z, floorIndex: 0, buildingId: null };
  });
}

function getCityFormation(factionId) {
  const preset = FACTION_BY_ID.get(factionId) || FACTION_PRESETS[0];
  const base = nudgeOutOfBuildings(preset.spawnX, preset.spawnZ, 1.5);
  const signX = base.x <= 0 ? 1 : -1;
  const signZ = base.z <= 0 ? 1 : -1;
  const offsets = [
    { archetypeId: 'halberd_bastion', dx: 2.5 * signX, dz: 0 },
    { archetypeId: 'katana_duelist', dx: 1.5 * signX, dz: 3.5 },
    { archetypeId: 'twinblade_phantom', dx: 1.5 * signX, dz: -3.5 },
    { archetypeId: 'carbine_raider', dx: -1.5 * signX, dz: 2.2 * signZ },
    { archetypeId: 'sniper_owl', dx: -2.5 * signX, dz: -2.2 * signZ },
  ];
  return offsets.map((o) => {
    const p = nudgeOutOfBuildings(base.x + o.dx, base.z + o.dz, 1.1);
    return { archetypeId: o.archetypeId, x: p.x, y: SIM_CONFIG.SIDEWALK_Y, z: p.z, floorIndex: 0, buildingId: null };
  });
}

/**
 * Create a 3D urban movement adapter implementing Combat's 6-method movement interface.
 */
function createCityMovement(metaMap, getRoomModuleAt) {
  return function movementFactory(actors, arena, byId) {
    let lastTickMs = 0;
    let savedTargetOf = null;
    let savedMobility = null;

    function initBody(a) {
      const meta = metaMap.get(a.id);
      const spawn = a.spawn || { x: 0, y: SIM_CONFIG.SIDEWALK_Y, z: 0, floorIndex: 0, buildingId: null };
      const yaw = a.team === 'f1' ? Math.PI / 2 : a.team === 'f2' ? -Math.PI / 2 : 0;
      a.body = {
        x: spawn.x,
        y: spawn.y ?? SIM_CONFIG.SIDEWALK_Y,
        z: spawn.z,
        floorIndex: spawn.floorIndex ?? 0,
        buildingId: spawn.buildingId ?? null,
        spawn: { ...spawn },
        yaw,
        heading: { x: Math.sin(yaw), y: Math.cos(yaw) },
        moving: false,
      };
      if (meta) meta.moveTarget = null;
    }

    for (const a of actors) initBody(a);

    function position(a) {
      const b = a.body;
      return {
        x: b.x,
        y: b.y,
        z: b.z,
        floorIndex: b.floorIndex,
        buildingId: b.buildingId,
      };
    }

    function getWeaponRange(a) {
      const meta = metaMap.get(a.id);
      if (!meta) return 3.2;
      const arch = ARCHETYPE_BY_ID.get(meta.archetypeId);
      if (!arch) return 3.2;
      if (!arch.isRanged) return 3.2;
      if (arch.weaponType === 'sniper_rifle') {
        const mod = getRoomModuleAt(a.body.buildingId, a.body.floorIndex, a.body.x, a.body.z);
        return mod === MODULE_TYPES.ROOM_SNIPER_DECK ? 30.0 : 24.0;
      }
      if (arch.weaponType === 'assault_rifle') return 14.0;
      return 3.2;
    }

    function isRangedActor(a) {
      const meta = metaMap.get(a.id);
      return Boolean(meta && ARCHETYPE_BY_ID.get(meta.archetypeId)?.isRanged);
    }

    function canEngageLineOfSight(a, b) {
      const ba = a.body;
      const bb = b.body;
      if (!ba.buildingId && !bb.buildingId) return true;
      if (ba.buildingId && ba.buildingId === bb.buildingId) {
        return ba.floorIndex === bb.floorIndex;
      }
      // Sniper deck / lobby allow firing outdoors
      const modA = getRoomModuleAt(ba.buildingId, ba.floorIndex, ba.x, ba.z);
      const modB = getRoomModuleAt(bb.buildingId, bb.floorIndex, bb.x, bb.z);
      const openA = !ba.buildingId || modA === MODULE_TYPES.ROOM_SNIPER_DECK || modA === MODULE_TYPES.ROOM_LOBBY;
      const openB = !bb.buildingId || modB === MODULE_TYPES.ROOM_SNIPER_DECK || modB === MODULE_TYPES.ROOM_LOBBY;
      return openA && openB;
    }

    function inReach(a, b) {
      if (!a || !b) return false;
      const range = getWeaponRange(a);
      if (!isRangedActor(a)) {
        if ((a.body.buildingId || null) !== (b.body.buildingId || null)) {
          // Allow melee across threshold if both are at ground level and within range
          if (a.body.floorIndex !== 0 || b.body.floorIndex !== 0) return false;
        } else if (a.body.floorIndex !== b.body.floorIndex) {
          return false;
        }
        return hypotXZ(a.body, b.body) <= range && Math.abs(a.body.y - b.body.y) <= 2.4;
      }
      if (!canEngageLineOfSight(a, b)) return false;
      return hypot3D(a.body, b.body) <= range;
    }

    function distance(a, b) {
      return hypot3D(a.body, b.body);
    }

    function distanceToPoint(a, pt) {
      if (pt.floorIndex !== undefined && a.body.floorIndex !== pt.floorIndex) {
        return hypot3D(a.body, pt) + 4.0;
      }
      return hypot3D(a.body, pt);
    }

    function faceToward(a, tx, tz) {
      const dx = tx - a.body.x;
      const dz = tz - a.body.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-4) {
        a.body.yaw = Math.atan2(dx, dz);
        a.body.heading = { x: dx / d, y: dz / d };
      }
    }

    function stepHorizontalToward(a, tx, tz, stepDist) {
      const dx = tx - a.body.x;
      const dz = tz - a.body.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 1e-4) return true;
      let moveX = dx / dist;
      let moveZ = dz / dist;

      // Steer tangentially around outdoor buildings if not entering them
      if (!a.body.buildingId) {
        const probeDist = Math.min(dist, Math.max(stepDist * 2, 1.5));
        const px = a.body.x + moveX * probeDist;
        const pz = a.body.z + moveZ * probeDist;
        const obstacle = findBuildingAt(px, pz, 0.7);
        if (obstacle) {
          const toCenterX = obstacle.x - a.body.x;
          const toCenterZ = obstacle.z - a.body.z;
          // Choose perpendicular tangent closer to target direction
          const t1x = -toCenterZ;
          const t1z = toCenterX;
          const dot = t1x * moveX + t1z * moveZ;
          const sign = dot >= 0 ? 1 : -1;
          const len = Math.hypot(t1x, t1z) || 1;
          moveX = (t1x * sign) / len;
          moveZ = (t1z * sign) / len;
        }
      }

      const advance = Math.min(dist, stepDist);
      a.body.x = clamp(a.body.x + moveX * advance, -76, 76);
      a.body.z = clamp(a.body.z + moveZ * advance, -56, 56);
      faceToward(a, a.body.x + moveX, a.body.z + moveZ);
      a.body.moving = true;
      return dist <= stepDist + 0.15;
    }

    function moveAlongBuildingRoute(a, goal, stepDist, dtSec) {
      const body = a.body;
      const targetBuildingId = goal.buildingId || null;
      const targetFloor = goal.floorIndex ?? 0;

      // 1. Currently inside a building
      if (body.buildingId) {
        const b = BUILDING_BY_ID.get(body.buildingId);
        if (!b) {
          body.buildingId = null;
          body.floorIndex = 0;
          body.y = SIM_CONFIG.SIDEWALK_Y;
          return false;
        }

        // Need to exit current building first?
        if (targetBuildingId !== body.buildingId) {
          if (body.floorIndex > 0) {
            const coreType = preferredCoreType(b);
            const corePos = getCoreWorldPos(b, coreType, body.floorIndex);
            if (hypotXZ(body, corePos) > 0.6) {
              stepHorizontalToward(a, corePos.x, corePos.z, stepDist);
              return false;
            }
            const targetY = getFloorY(0);
            const rate = floorTransitionRate(coreType);
            body.y = Math.max(targetY, body.y - rate * dtSec);
            body.floorIndex = Math.max(0, Math.round((body.y - SIM_CONFIG.SIDEWALK_Y) / SIM_CONFIG.FLOOR_HEIGHT));
            body.moving = true;
            return false;
          }
          const ent = getBuildingEntranceWorld(b);
          if (hypotXZ(body, ent) > 0.65) {
            stepHorizontalToward(a, ent.x, ent.z, stepDist);
            return false;
          }
          body.buildingId = null;
          body.floorIndex = 0;
          body.y = SIM_CONFIG.SIDEWALK_Y;
          return false;
        }

        // Same building: check floor change
        if (body.floorIndex !== targetFloor) {
          const coreType = preferredCoreType(b);
          const corePos = getCoreWorldPos(b, coreType, body.floorIndex);
          if (hypotXZ(body, corePos) > 0.6) {
            stepHorizontalToward(a, corePos.x, corePos.z, stepDist);
            return false;
          }
          const targetY = getFloorY(targetFloor);
          const rate = floorTransitionRate(coreType);
          const dy = targetY - body.y;
          if (Math.abs(dy) <= rate * dtSec) {
            body.y = targetY;
            body.floorIndex = targetFloor;
          } else {
            body.y += Math.sign(dy) * rate * dtSec;
            body.floorIndex = clamp(
              Math.round((body.y - SIM_CONFIG.SIDEWALK_Y) / SIM_CONFIG.FLOOR_HEIGHT),
              0,
              b.floors.length - 1,
            );
          }
          body.moving = true;
          return false;
        }

        // Same building, same floor -> move inside footprint
        const arrived = stepHorizontalToward(a, goal.x, goal.z, stepDist);
        body.y = getFloorY(targetFloor);
        return arrived;
      }

      // 2. Currently outdoors, goal is inside a building
      if (targetBuildingId) {
        const b = BUILDING_BY_ID.get(targetBuildingId);
        if (!b) return stepHorizontalToward(a, goal.x, goal.z, stepDist);
        const ent = getBuildingEntranceWorld(b);
        if (hypotXZ(body, ent) > 0.85) {
          stepHorizontalToward(a, ent.x, ent.z, stepDist);
          return false;
        }
        // Step inside lobby
        body.buildingId = b.id;
        body.floorIndex = 0;
        body.y = SIM_CONFIG.SIDEWALK_Y;
        stepHorizontalToward(a, b.x, b.z, stepDist);
        return false;
      }

      // 3. Both outdoors
      return stepHorizontalToward(a, goal.x, goal.z, stepDist);
    }

    function applyCollisionSeparation() {
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        if (a.retreated || a.hp <= 0) continue;
        for (let j = i + 1; j < actors.length; j++) {
          const b = actors[j];
          if (b.retreated || b.hp <= 0) continue;
          if (a.body.floorIndex !== b.body.floorIndex) continue;
          if (Math.abs(a.body.y - b.body.y) > 1.8) continue;
          const dx = b.body.x - a.body.x;
          const dz = b.body.z - a.body.z;
          const dist = Math.hypot(dx, dz);
          if (dist < MIN_SEPARATION) {
            const push = (MIN_SEPARATION - dist) * 0.5 + 0.005;
            const nx = dist > 1e-4 ? dx / dist : ((i % 2 === 0 ? 1 : -1) * 0.707);
            const nz = dist > 1e-4 ? dz / dist : ((j % 2 === 0 ? 1 : -1) * 0.707);
            a.body.x = clamp(a.body.x - nx * push, -76, 76);
            a.body.z = clamp(a.body.z - nz * push, -56, 56);
            b.body.x = clamp(b.body.x + nx * push, -76, 76);
            b.body.z = clamp(b.body.z + nz * push, -56, 56);
          }
        }
        // Keep outdoor actors outside solid building footprints
        if (!a.body.buildingId) {
          const b = findBuildingAt(a.body.x, a.body.z, 0.55);
          if (b) {
            const nudged = nudgeOutOfBuildings(a.body.x, a.body.z, 0.75);
            a.body.x = nudged.x;
            a.body.z = nudged.z;
          }
        }
      }
    }

    function stepAt(time, targetOf, mobility) {
      const dtMs = Math.max(0, time - lastTickMs);
      lastTickMs = time;
      const dtSec = dtMs / 1000;
      let pending = false;

      for (const a of actors) {
        if (dtMs > 0) a.body.moving = false;
        if (a.retreated || a.hp <= 0) continue;
        const meta = metaMap.get(a.id);
        const speed = SIM_CONFIG.BASE_MOVE_SPEED * (typeof mobility === 'function' ? mobility(a) : 1);
        const stepDist = speed * dtSec;

        const target = typeof targetOf === 'function' ? targetOf(a) : null;
        if (target && !target.retreated && target.hp > 0 && target !== a) {
          if (dtMs > 0) faceToward(a, target.body.x, target.body.z);
          if (!inReach(a, target)) {
            pending = true;
            if (dtMs > 0) {
              moveAlongBuildingRoute(a, {
                x: target.body.x,
                z: target.body.z,
                floorIndex: target.body.floorIndex,
                buildingId: target.body.buildingId,
              }, stepDist, dtSec);
            }
          } else if (dtMs > 0 && !isRangedActor(a) && hypotXZ(a.body, target.body) > 2.2) {
            // Melee fighters step closer so clash visually happens face-to-face
            stepHorizontalToward(a, target.body.x, target.body.z, stepDist * 0.65);
          }
          continue;
        }

        // Out of combat: process Operations Card moveTarget
        if (meta?.moveTarget && !a.inCombat && !a.exchange && !a.decl) {
          if (meta.guarding) {
            meta.moveTarget = null;
          } else if (dtMs > 0) {
            const arrived = moveAlongBuildingRoute(a, meta.moveTarget, stepDist, dtSec);
            if (arrived) {
              meta.moveTarget = null;
            } else {
              pending = true;
            }
          } else {
            pending = true;
          }
        }
      }

      if (dtMs > 0) applyCollisionSeparation();
      return pending;
    }

    function tick(time, targetOf, mobility) {
      if (targetOf) savedTargetOf = targetOf;
      if (mobility) savedMobility = mobility;
      return stepAt(time, targetOf, mobility);
    }

    function stepFree(time) {
      if (time > lastTickMs) {
        stepAt(time, savedTargetOf, savedMobility);
      }
    }

    function depart() {
      // Position stays at retreat site for drop spatialization
    }

    function respawn(a) {
      const spawn = a.body.spawn;
      a.body.x = spawn.x;
      a.body.y = spawn.y ?? SIM_CONFIG.SIDEWALK_Y;
      a.body.z = spawn.z;
      a.body.floorIndex = spawn.floorIndex ?? 0;
      a.body.buildingId = spawn.buildingId ?? null;
      a.body.moving = false;
      const meta = metaMap.get(a.id);
      if (meta) {
        meta.moveTarget = null;
        meta.guarding = false;
        meta.clinicAssistedDeployment = -1;
      }
      applyCollisionSeparation();
      return true;
    }

    return {
      position,
      inReach,
      tick,
      stepFree,
      depart,
      respawn,
      distance,
      distanceToPoint,
      addActor(a) {
        initBody(a);
        applyCollisionSeparation();
      },
    };
  };
}

export function createWorldSim({ roomId = 'main', seed = 417, mode = '5v5' } = {}) {
  let tick = 0;
  let simTimeMs = 0;
  let paused = false;
  let timeOfDay = 13.5; // Afternoon sunlight by default (0..24h)
  let timeSpeed = 1;
  let currentMode = mode === 'city' ? 'city' : '5v5';
  let eventSeq = 1;
  let lastMovementAdapter = null;

  const metaMap = new Map();
  const factionState = new Map();
  const buildingState = new Map();
  const customEvents = [];
  let battle = null;
  let lastSeenBattleEventIdx = 0;
  let lastAiPulseMs = 0;
  let lastFacilityPulseMs = 0;

  function initBuildings() {
    buildingState.clear();
    for (const b of CITY_MAP_BLUEPRINT.buildings) {
      buildingState.set(b.id, {
        id: b.id,
        name: b.name,
        zone: b.zone,
        ownerFactionId: b.initialOwner ?? null,
        capturable: b.capturable,
        floors: b.floors.length,
        floorSpecs: b.floors,
        x: b.x,
        z: b.z,
        width: b.width,
        depth: b.depth,
        facilities: [...new Set(b.floors.flatMap((f) => f.rooms))],
        captureProgress: 0,
        capturingFactionId: null,
      });
    }
  }

  function initFactions() {
    factionState.clear();
    for (const preset of FACTION_PRESETS) {
      factionState.set(preset.id, {
        id: preset.id,
        name: preset.name,
        colorCss: preset.colorCss,
        colorHex: preset.colorHex,
        isAi: preset.id === 'f2',
        deployed: preset.id === 'f1' || preset.id === 'f2',
        tactic: TACTIC_MODES.HOLD,
      });
    }
  }

  function getRoomModuleAt(buildingId, floorIndex, x, z) {
    if (!buildingId) return null;
    const b = BUILDING_BY_ID.get(buildingId);
    if (!b) return null;
    const floor = b.floors[floorIndex];
    if (!floor || !floor.rooms?.length) return null;
    if (floor.rooms.length === 1) return floor.rooms[0];
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < floor.rooms.length; i++) {
      const center = getRoomWorldCenter(b, floorIndex, i);
      const d = Math.hypot(x - center.x, z - center.z);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return floor.rooms[bestIdx];
  }

  function buildActorsForFaction(factionId, formationMode = mode) {
    const spots = formationMode === 'city' ? getCityFormation(factionId) : getPlazaFormation(factionId);
    return spots.map((spot, idx) => {
      const arch = ARCHETYPE_BY_ID.get(spot.archetypeId);
      const id = `${factionId}_${arch.id}_${idx + 1}`;
      metaMap.set(id, {
        id,
        archetypeId: arch.id,
        weaponName: arch.title,
        weaponType: arch.weaponType,
        factionId,
        moveTarget: null,
        guarding: false,
        lastHitAt: -9999,
        lastClashAt: -9999,
        trainingBonus: 0,
        clinicAssistedDeployment: -1,
      });
      return {
        id,
        name: arch.name,
        team: factionId,
        kit: arch.id,
        station: idx,
        maxHp: arch.baseStats.maxHp,
        maxBalance: arch.baseStats.maxBalance,
        energy: arch.baseStats.maxPureEnergy,
        ammo: arch.baseStats.maxAmmo,
        attackLevel: arch.baseStats.level,
        defenseLevel: arch.baseStats.level,
        resistances: { ...arch.resistances },
        spawn: spot,
        statuses: formationMode === '5v5' && idx === 1 ? { focus: 2 } : {},
      };
    });
  }

  function startBattle(formationMode = mode) {
    currentMode = formationMode === 'city' ? 'city' : '5v5';
    tick = 0;
    simTimeMs = 0;
    eventSeq = 1;
    customEvents.length = 0;
    lastSeenBattleEventIdx = 0;
    lastAiPulseMs = 0;
    lastFacilityPulseMs = 0;
    metaMap.clear();
    initBuildings();
    initFactions();

    const initialActors = [
      ...buildActorsForFaction('f1', formationMode),
      ...buildActorsForFaction('f2', formationMode),
    ];

    const movementFactory = createCityMovement(metaMap, getRoomModuleAt);

    battle = Combat.createBattle({
      seed,
      actors: initialActors,
      kits: KERNEL_KITS,
      rules: {
        redeployMs: SIM_CONFIG.BASE_REDEPLOY_SEC * 1000,
        medicalMs: Math.round(SIM_CONFIG.BASE_REDEPLOY_SEC * 1000 * SIM_CONFIG.MEDICAL_REDEPLOY_REDUCTION),
        restBalancePerSecond: SIM_CONFIG.BALANCE_REGEN_PER_SEC,
        maxConsecutiveTies: SIM_CONFIG.MAX_TIE_REROLLS,
        enemyEnergyRecovery: SIM_CONFIG.PURE_ENERGY_SALVAGE_RATIO,
        initialEnergy: 95,
        initialAmmo: 18,
      },
      tactics: {
        steady: { ...CombatRules.tactics.steady },
        pressure: { ...CombatRules.tactics.pressure },
        withdraw: { ...CombatRules.tactics.withdraw },
      },
      arena: {
        reach: 3.2,
        pickupReach: 4.0,
        sight: 42.0,
        pursuit: 48.0,
        pulseMs: 50,
      },
      movement(actors, arena, byId) {
        lastMovementAdapter = movementFactory(actors, arena, byId);
        return lastMovementAdapter;
      },
    });
  }

  startBattle(mode);

  function deployFaction(factionId) {
    const f = factionState.get(factionId);
    if (!f) return false;
    if (f.deployed) return true;
    f.deployed = true;
    const defs = buildActorsForFaction(factionId, 'city');
    for (const def of defs) {
      battle.addActor(def);
    }
    battle.setTactic(factionId, TACTIC_TO_KERNEL[f.tactic] || 'steady');
    pushCustomEvent('factionDeploy', null, null, { factionId, effectText: `${f.name} 增援入场` });
    return true;
  }

  function pushCustomEvent(type, actorId = null, targetId = null, extra = {}) {
    customEvents.push({
      seq: eventSeq++,
      time: simTimeMs,
      type,
      exchangeId: extra.exchangeId ?? null,
      actorId,
      targetId,
      winnerId: extra.winnerId ?? null,
      loserId: extra.loserId ?? null,
      clashCount: extra.clashCount ?? null,
      attackerScore: extra.attackerScore ?? null,
      defenderScore: extra.defenderScore ?? null,
      attackerRolls: extra.attackerRolls ?? null,
      defenderRolls: extra.defenderRolls ?? null,
      shatteredIndex: extra.shatteredIndex ?? null,
      dieIndex: extra.dieIndex ?? null,
      roll: extra.roll ?? null,
      dmgType: extra.dmgType ?? null,
      damage: extra.damage ?? null,
      shock: extra.shock ?? null,
      crit: extra.crit ?? false,
      effectText: extra.effectText ?? '',
      skillName: extra.skillName ?? null,
      passive: extra.passive ?? false,
      ...extra,
    });
  }

  function mapKernelEvent(ev) {
    const metaActor = ev.actor ? metaMap.get(ev.actor) : null;
    if (ev.type === 'hit' && ev.target) {
      const targetMeta = metaMap.get(ev.target);
      if (targetMeta) targetMeta.lastHitAt = simTimeMs;
    }
    if (ev.type === 'clash') {
      if (metaActor) metaActor.lastClashAt = simTimeMs;
      const targetMeta = ev.target ? metaMap.get(ev.target) : null;
      if (targetMeta) targetMeta.lastClashAt = simTimeMs;
    }

    let effectText = '';
    if (ev.type === 'hit') {
      const parts = [];
      if (ev.die?.effectLabel) parts.push(ev.die.effectLabel);
      if (ev.critical) parts.push('暴击');
      effectText = parts.join(' · ') || `${ev.kind || 'slash'} 命中`;
    } else if (ev.type === 'burst') {
      effectText = '震破爆发';
    } else if (ev.type === 'break') {
      effectText = '平衡崩溃';
    } else if (ev.type === 'retreat') {
      effectText = ev.cause === 'planned' ? '计划撤退' : '战败撤退';
    } else if (ev.type === 'deploy') {
      effectText = '干员部署';
    } else if (ev.type === 'medical') {
      effectText = '医疗加速';
    } else if (ev.type === 'collect') {
      effectText = `拾取 纯能+${Math.round(ev.energy || 0)} 弹药+${ev.ammo || 0}`;
    }

    const winnerId = ev.winner ?? null;
    const loserId = winnerId ? (winnerId === ev.actor ? ev.target : ev.actor) : null;
    return {
      seq: eventSeq++,
      time: ev.time ?? simTimeMs,
      type: ev.type,
      exchangeId: ev.exchange ?? null,
      actorId: ev.actor ?? null,
      targetId: ev.target ?? null,
      winnerId,
      loserId,
      clashCount: ev.clashCount ?? null,
      attackerScore: ev.leftScore ?? null,
      defenderScore: ev.rightScore ?? null,
      attackerRolls: ev.left ?? null,
      defenderRolls: ev.right ?? null,
      shatteredIndex: ev.type === 'clash' && winnerId ? 0 : null,
      dieIndex: ev.dieIndex ?? 0,
      roll: ev.roll ?? null,
      dmgType: ev.kind ?? null,
      damage: ev.damage ?? ev.overflow ?? null,
      shock: ev.shock ?? ev.lost ?? null,
      crit: Boolean(ev.critical),
      effectText,
      skillName: ev.skill ?? null,
      passive: Boolean(ev.passive),
      ...(ev.unopposed !== undefined ? { unopposed: Boolean(ev.unopposed) } : {}),
      ...(ev.reply !== undefined ? { replySkillName: ev.reply ?? null } : {}),
      ...(ev.leftLocked !== undefined ? { attackerLocked: Boolean(ev.leftLocked) } : {}),
      ...(ev.rightLocked !== undefined ? { defenderLocked: Boolean(ev.rightLocked) } : {}),
      ...(Array.isArray(ev.leftDice) ? { attackerDice: ev.leftDice } : {}),
      ...(Array.isArray(ev.rightDice) ? { defenderDice: ev.rightDice } : {}),
      ...(ev.die ? { die: ev.die } : {}),
      ...(ev.triggeredStagger !== undefined ? { triggeredStagger: Boolean(ev.triggeredStagger) } : {}),
    };
  }

  function processFacilities(dtSec) {
    const snap = battle.snapshot();
    for (const bState of buildingState.values()) {
      bState.capturingFactionId = null;
    }

    const controlContenders = new Map(); // buildingId -> Set(factionId)

    for (const snapActor of snap.actors) {
      if (snapActor.retreated || snapActor.hp <= 0 || snapActor.inCombat) continue;
      const a = battle.getActor(snapActor.id);
      const meta = metaMap.get(snapActor.id);
      if (!a || !meta || !a.body.buildingId) continue;
      const bState = buildingState.get(a.body.buildingId);
      if (!bState) continue;

      const mod = getRoomModuleAt(a.body.buildingId, a.body.floorIndex, a.body.x, a.body.z);
      if (!mod) continue;

      switch (mod) {
        case MODULE_TYPES.ROOM_CLINIC: {
          a.hp = Math.min(a.maxHp, a.hp + 12 * dtSec);
          // Treat one retreated ally of same faction per deployment
          for (const allySnap of snap.actors) {
            if (allySnap.team !== a.team || !allySnap.retreated) continue;
            const ally = battle.getActor(allySnap.id);
            const allyMeta = metaMap.get(allySnap.id);
            if (ally && allyMeta && allyMeta.clinicAssistedDeployment !== ally.deployment) {
              if (battle.treat(ally.id)) {
                allyMeta.clinicAssistedDeployment = ally.deployment;
              }
              break;
            }
          }
          break;
        }
        case MODULE_TYPES.ROOM_WORKSHOP: {
          const arch = ARCHETYPE_BY_ID.get(meta.archetypeId);
          if (arch?.usesAmmo) {
            a.ammo = Math.min(arch.baseStats.maxAmmo, a.ammo + 5 * dtSec);
          }
          break;
        }
        case MODULE_TYPES.ROOM_BLACKMARKET: {
          const arch = ARCHETYPE_BY_ID.get(meta.archetypeId);
          const maxE = arch?.baseStats.maxPureEnergy ?? 100;
          a.energy = Math.min(maxE, a.energy + 6 * dtSec);
          break;
        }
        case MODULE_TYPES.ROOM_TRAINING: {
          if (meta.trainingBonus < 3) {
            meta.trainingProgress = (meta.trainingProgress || 0) + dtSec;
            if (meta.trainingProgress >= 3.0) {
              meta.trainingProgress = 0;
              meta.trainingBonus += 1;
              a.attackLevel += 1;
              a.defenseLevel += 1;
            }
          }
          break;
        }
        case MODULE_TYPES.ROOM_CONTROL: {
          if (bState.capturable) {
            if (!controlContenders.has(bState.id)) controlContenders.set(bState.id, new Set());
            controlContenders.get(bState.id).add(a.team);
          }
          break;
        }
      }
    }

    for (const [bId, factionsPresent] of controlContenders.entries()) {
      if (factionsPresent.size !== 1) continue; // contested
      const [factionId] = factionsPresent;
      const bState = buildingState.get(bId);
      if (!bState || bState.ownerFactionId === factionId) continue;
      bState.capturingFactionId = factionId;
      bState.captureProgress = Math.min(100, bState.captureProgress + 25 * dtSec);
      if (bState.captureProgress >= 100) {
        bState.ownerFactionId = factionId;
        bState.captureProgress = 0;
        const f = factionState.get(factionId);
        pushCustomEvent('capture', null, null, {
          factionId,
          buildingId: bId,
          effectText: `${f?.name || factionId} 占领 ${bState.name}`,
        });
      }
    }
  }

  function runAi() {
    const snap = battle.snapshot();
    for (const f of factionState.values()) {
      if (!f.deployed || !f.isAi) continue;
      const myAgents = snap.actors.filter((a) => a.team === f.id);
      const enemies = snap.actors.filter((a) => a.team !== f.id && !a.retreated && a.hp > 0);

      for (const a of myAgents) {
        if (a.retreated) {
          if (simTimeMs >= a.returnAt) {
            battle.redeploy(a.id);
          }
          continue;
        }
        if (a.hp <= 0) continue;

        // Opportunistically cast hand tactical/special skills in combat
        if (a.inCombat && a.queuedSlot === null) {
          if (a.canUse[1]) battle.useSlot(a.id, 1);
          else if (a.canUse[0]) battle.useSlot(a.id, 0);
        }

        // Move toward central spire or nearest enemy if idle out of combat
        const meta = metaMap.get(a.id);
        if (!a.inCombat && !meta?.moveTarget && !meta?.guarding) {
          if (enemies.length > 0) {
            let closest = enemies[0];
            let bestD = Infinity;
            for (const e of enemies) {
              const d = hypot3D(a.position, e.position);
              if (d < bestD) {
                bestD = d;
                closest = e;
              }
            }
            if (bestD > 30) {
              meta.moveTarget = {
                x: closest.position.x,
                z: closest.position.z,
                floorIndex: closest.position.floorIndex ?? 0,
                buildingId: closest.position.buildingId ?? null,
              };
            }
          } else {
            const spire = buildingState.get('b_central_spire');
            if (spire && spire.ownerFactionId !== f.id) {
              const ent = getBuildingEntranceWorld(CITY_MAP_BLUEPRINT.buildings[0]);
              meta.moveTarget = { x: ent.x, z: ent.z, floorIndex: 0, buildingId: null };
            }
          }
        }
      }
    }
  }

  function step(dtMs = 50) {
    if (paused) return [];
    tick += 1;
    simTimeMs += dtMs;
    timeOfDay = (timeOfDay + (dtMs / 1000) * timeSpeed * (24 / SIM_CONFIG.DAY_CYCLE_SECONDS)) % 24;

    const prevLen = battle.events.length;
    battle.advance(dtMs);

    // Step free out-of-combat movement if combat navigation wasn't active
    if (lastMovementAdapter) {
      lastMovementAdapter.stepFree(simTimeMs);
    }

    if (simTimeMs - lastFacilityPulseMs >= 200) {
      const fDt = (simTimeMs - lastFacilityPulseMs) / 1000;
      lastFacilityPulseMs = simTimeMs;
      processFacilities(fDt);
    }

    if (simTimeMs - lastAiPulseMs >= 650) {
      lastAiPulseMs = simTimeMs;
      runAi();
    }

    const newCombatEvents = battle.events.slice(prevLen);
    lastSeenBattleEventIdx = battle.events.length;

    const mapped = newCombatEvents.map(mapKernelEvent);
    if (customEvents.length > 0) {
      mapped.push(...customEvents.splice(0, customEvents.length));
    }
    return mapped;
  }

  function serializeActionSkill(action) {
    if (!action) return null;
    const origDice = action.skill.dice || [];
    const shatteredCount = Math.max(0, origDice.length - action.dice.length);
    const spentCount = action.hitRolls ? action.hitRolls.length : 0;
    const r = CombatRules.rules;

    const dice = origDice.map((d, i) => {
      const level = Math.max(1, d.level + (action.levelBonus || 0));
      const sides = r.faces[Math.min(level, r.faces.length) - 1];
      const overflow = Math.max(0, level - r.faces.length);
      const base = d.base ?? 0;
      const min = Math.max(r.firstFace, d.min ?? r.firstFace);
      const max = Math.min(sides, d.max ?? sides);
      const shattered = i < shatteredCount;
      const survIdx = i - shatteredCount;
      const spent = !shattered && survIdx < spentCount;

      let rolled = null;
      if (spent) rolled = action.hitRolls[survIdx];
      else if (!shattered && action.locked?.dice?.[survIdx]) rolled = action.locked.dice[survIdx].final;
      else if (!shattered && action.lastPool?.[survIdx]) rolled = action.lastPool[survIdx].final;

      return {
        level,
        base,
        min,
        max,
        overflow,
        dmgType: d.kind,
        effectLabel: d.effectLabel || action.skill.effectLabel || '',
        shattered,
        spent,
        rolled,
        rangeMin: base + min,
        rangeMax: base + max + overflow * r.overflowFaces,
      };
    });

    return {
      name: action.skill.name,
      dice,
    };
  }

  function getSnapshot(players = []) {
    const raw = battle.snapshot();
    const ownedCounts = new Map();
    for (const b of buildingState.values()) {
      if (b.ownerFactionId) {
        ownedCounts.set(b.ownerFactionId, (ownedCounts.get(b.ownerFactionId) || 0) + 1);
      }
    }

    const buildings = [...buildingState.values()].map((b) => ({
      id: b.id,
      name: b.name,
      zone: b.zone,
      ownerFactionId: b.ownerFactionId,
      floors: b.floors,
      x: b.x,
      z: b.z,
      width: b.width,
      depth: b.depth,
      facilities: b.facilities,
    }));

    const drops = raw.drops
      .filter((d) => !d.collected)
      .map((d) => ({
        id: d.id,
        x: d.position?.x ?? d.x ?? 0,
        y: d.position?.y ?? d.y ?? SIM_CONFIG.SIDEWALK_Y,
        z: d.position?.z ?? d.z ?? 0,
        floorIndex: d.position?.floorIndex ?? d.floorIndex ?? 0,
        pureEnergy: Math.round((d.energy ?? 0) * 10) / 10,
        ammo: Math.round(d.ammo ?? 0),
        ownerFactionId: d.team,
      }));

    const factions = [...factionState.values()].map((f) => ({
      id: f.id,
      name: f.name,
      colorCss: f.colorCss,
      colorHex: f.colorHex,
      isAi: f.isAi,
      deployed: f.deployed,
      tactic: f.tactic,
      buildingsOwned: ownedCounts.get(f.id) || 0,
    }));

    const activeExchanges = battle.getExchanges();
    const exchangeById = new Map(activeExchanges.map((x) => [x.id, x]));

    const agents = raw.actors.map((ra) => {
      const actorObj = battle.getActor(ra.id);
      const meta = metaMap.get(ra.id);
      const arch = meta ? ARCHETYPE_BY_ID.get(meta.archetypeId) : null;
      const ex = ra.exchange ? exchangeById.get(ra.exchange) : null;

      let animState = 'idle';
      let expression = 'normal';
      if (ra.retreated || ra.hp <= 0) {
        animState = 'retreat';
        expression = 'ko';
      } else if (ra.broken) {
        animState = 'staggered';
        expression = 'dazed';
      } else if (simTimeMs - (meta?.lastHitAt ?? -9999) < 350) {
        animState = 'hit';
        expression = 'hurt';
      } else if (ra.phase === 'clash') {
        animState = 'clash';
        expression = 'fierce';
      } else if (ra.phase === 'attacking') {
        animState = 'attack';
        expression = 'fierce';
      } else if (ra.phase === 'declaring') {
        animState = 'declare';
        expression = 'focused';
      } else if (meta?.guarding) {
        animState = 'guard';
        expression = 'focused';
      } else if (actorObj?.body?.moving) {
        animState = 'move';
      }

      const handTypes = actorObj?.hand || ['special', 'tech'];
      const hand = handTypes.map((t, slotIdx) => {
        const skillObj = ra.broken ? CombatRules.recover : actorObj.kit[t];
        return {
          slot: slotIdx,
          name: skillObj.name,
          category: ra.broken ? 'recover' : (SLOT_TO_CATEGORY[t] || t),
          costEnergy: skillObj.cost?.energy || 0,
          costAmmo: skillObj.cost?.ammo || 0,
          usable: ra.canUse[slotIdx],
          isRecover: ra.broken,
        };
      });

      const nextType = actorObj?.next || 'special';
      const nextObj = ra.broken ? CombatRules.recover : actorObj.kit[nextType];
      const nextSkill = {
        slot: 'next',
        name: nextObj.name,
        category: ra.broken ? 'recover' : (SLOT_TO_CATEGORY[nextType] || nextType),
        isRecover: ra.broken,
      };

      const targetAgentId = ex
        ? (ex.source.id === ra.id ? ex.target.id : ex.source.id)
        : (ra.declaredTarget ?? actorObj?.scout?.id ?? null);

      const poiseStacks = (ra.statuses.poise || 0) + (ra.statuses.focus || 0);

      return {
        id: ra.id,
        name: ra.name,
        archetypeId: meta?.archetypeId ?? 'katana_duelist',
        weaponName: meta?.weaponName ?? '武器',
        weaponType: meta?.weaponType ?? 'katana',
        factionId: ra.team,
        team: ra.team,
        x: ra.position.x,
        y: ra.position.y,
        z: ra.position.z,
        heading: actorObj?.body?.yaw ?? 0,
        floorIndex: ra.position.floorIndex ?? 0,
        buildingId: ra.position.buildingId ?? null,
        inCombat: ra.inCombat,
        alive: !ra.retreated && ra.hp > 0,
        deployed: true,
        retreated: ra.retreated,
        redeployRemainingMs: ra.retreated ? Math.max(0, Math.round(ra.returnAt - simTimeMs)) : 0,
        redeployTotalMs: SIM_CONFIG.BASE_REDEPLOY_SEC * 1000,
        animState,
        expression,
        hp: Math.round(ra.hp * 10) / 10,
        maxHp: ra.maxHp,
        balance: Math.round(ra.balance * 10) / 10,
        maxBalance: ra.maxBalance,
        staggered: ra.broken,
        shockLocked: ra.shockLocked,
        pureEnergy: Math.round(ra.energy * 10) / 10,
        maxPureEnergy: arch?.baseStats.maxPureEnergy ?? 100,
        ammo: Math.floor(ra.ammo),
        maxAmmo: arch?.baseStats.maxAmmo ?? 0,
        prepared: (actorObj?.preparedUntil ?? 0) > simTimeMs,
        preparedRemainingMs: Math.max(0, Math.round((actorObj?.preparedUntil ?? 0) - simTimeMs)),
        guarding: Boolean(meta?.guarding),
        queuedSlot: ra.queuedSlot ?? null,
        actionRemaining: ra.remaining,
        actionCapacity: ra.capacity,
        statuses: {
          burn: ra.statuses.burn || 0,
          bleed: ra.statuses.bleed || 0,
          wound: ra.statuses.wound || 0,
          hope: ra.statuses.hope || 0,
          despair: ra.statuses.despair || 0,
          tremor: ra.statuses.tremor || 0,
          poise: poiseStacks,
          charge: ra.statuses.charge || 0,
        },
        hand,
        nextSkill,
        activeExchangeId: ra.exchange ?? null,
        targetAgentId,
      };
    });

    const exchanges = activeExchanges.map((x) => {
      const [leftAction, rightAction] = x.actions;
      return {
        id: x.id,
        type: x.paired ? 'clash' : 'oneSided',
        attackerId: x.source.id,
        defenderId: x.target.id,
        clashCount: x.clashCount || 0,
        attackerSkill: serializeActionSkill(leftAction),
        defenderSkill: serializeActionSkill(rightAction),
        passiveDefender: Boolean(rightAction?.passive),
      };
    });

    return {
      roomId,
      tick,
      simTimeMs,
      timeOfDay: Math.round(timeOfDay * 100) / 100,
      timePhase: Math.round((timeOfDay / 24) * 10000) / 10000,
      timeSpeed,
      mode: currentMode,
      paused,
      players,
      buildings,
      drops,
      factions,
      agents,
      exchanges,
    };
  }

  function validateAgentOwnership(factionId, agentId) {
    const a = battle.getActor(agentId);
    if (!a) return { ok: false, error: '干员不存在' };
    if (a.team !== factionId) return { ok: false, error: '无权操控其他阵营干员' };
    return { ok: true, actor: a };
  }

  function useSlot(factionId, agentId, slot) {
    const check = validateAgentOwnership(factionId, agentId);
    if (!check.ok) return check;
    const ok = battle.useSlot(agentId, Number(slot));
    return ok ? { ok: true } : { ok: false, error: '当前无法使用该技能槽位' };
  }

  function setTactic(factionId, tacticKey) {
    const normalized = KERNEL_TO_TACTIC[tacticKey] || tacticKey;
    const kernelKey = TACTIC_TO_KERNEL[normalized];
    const f = factionState.get(factionId);
    if (!f || !kernelKey) return { ok: false, error: '无效阵营或战术模式' };
    f.tactic = normalized;
    battle.setTactic(factionId, kernelKey);
    return { ok: true };
  }

  function castOperation(factionId, { cardType, agentIds = [], target = {} } = {}) {
    if (!factionState.has(factionId)) return { ok: false, error: '未知阵营' };
    if (!Array.isArray(agentIds) || agentIds.length === 0) return { ok: false, error: '未选中任何干员' };

    // Strict ownership check across all requested agentIds
    for (const id of agentIds) {
      const check = validateAgentOwnership(factionId, id);
      if (!check.ok) return check;
    }

    const allyIds = battle.snapshot().actors
      .filter((a) => a.team === factionId && !a.retreated && a.hp > 0)
      .map((a) => a.id);

    let applied = 0;
    for (const id of agentIds) {
      const a = battle.getActor(id);
      const meta = metaMap.get(id);
      if (!a || !meta || a.retreated || a.hp <= 0) continue;
      // Strict rule: Operations Cards only affect NON-COMBAT alive agents
      if (a.inCombat || a.exchange !== null || a.decl !== null) continue;

      if (cardType === OPERATION_CARD_TYPES.MOVE) {
        let dest = null;
        if (target?.buildingId && BUILDING_BY_ID.has(target.buildingId)) {
          const b = BUILDING_BY_ID.get(target.buildingId);
          const floorIdx = clamp(Number(target.floorIndex ?? 0), 0, b.floors.length - 1);
          const roomCount = b.floors[floorIdx]?.rooms?.length || 1;
          let roomIdx = 0;
          if (target.roomIdx !== undefined && target.roomIdx !== null) {
            roomIdx = clamp(Number(target.roomIdx), 0, roomCount - 1);
          } else if (Number.isFinite(target.x) && Number.isFinite(target.z) && roomCount > 1) {
            let bestD = Infinity;
            for (let ri = 0; ri < roomCount; ri++) {
              const c = getRoomWorldCenter(b, floorIdx, ri);
              const d = Math.hypot(target.x - c.x, target.z - c.z);
              if (d < bestD) {
                bestD = d;
                roomIdx = ri;
              }
            }
          }
          const center = getRoomWorldCenter(b, floorIdx, roomIdx);
          dest = { x: center.x, z: center.z, floorIndex: floorIdx, buildingId: b.id };
        } else if (Number.isFinite(target?.x) && Number.isFinite(target?.z)) {
          const buildingAt = findBuildingAt(target.x, target.z, 0);
          if (buildingAt) {
            const floorIdx = clamp(Number(target.floorIndex ?? 0), 0, buildingAt.floors.length - 1);
            dest = { x: target.x, z: target.z, floorIndex: floorIdx, buildingId: buildingAt.id };
          } else {
            dest = { x: clamp(target.x, -76, 76), z: clamp(target.z, -56, 56), floorIndex: 0, buildingId: null };
          }
        }
        if (dest) {
          meta.guarding = false;
          a.guardFor = [];
          meta.moveTarget = dest;
          applied++;
        }
      } else if (cardType === OPERATION_CARD_TYPES.PREPARE) {
        a.preparedUntil = simTimeMs + SIM_CONFIG.PREPARED_DURATION_SEC * 1000;
        applied++;
      } else if (cardType === OPERATION_CARD_TYPES.GUARD) {
        meta.moveTarget = null;
        meta.guarding = true;
        a.guardFor = [...allyIds];
        applied++;
      } else if (cardType === OPERATION_CARD_TYPES.RETREAT) {
        meta.moveTarget = null;
        meta.guarding = false;
        a.guardFor = [];
        if (battle.withdraw(id, true)) applied++;
      }
    }

    if (applied === 0) {
      return { ok: false, error: '所选干员均在交战中或无法执行该行动牌' };
    }
    pushCustomEvent('operation', agentIds[0], null, {
      cardType,
      factionId,
      applied,
      effectText: `执行 ${cardType} (${applied}名干员)`,
    });
    return { ok: true, applied };
  }

  function collectDrop(factionId, agentId, dropId) {
    const check = validateAgentOwnership(factionId, agentId);
    if (!check.ok) return check;
    const ok = battle.collect(agentId, Number(dropId));
    return ok ? { ok: true } : { ok: false, error: '距离过远或掉落物已失效' };
  }

  function redeploy(factionId, agentId) {
    const check = validateAgentOwnership(factionId, agentId);
    if (!check.ok) return check;
    const ok = battle.redeploy(agentId);
    return ok ? { ok: true } : { ok: false, error: '再部署冷却未完成' };
  }

  function treat(factionId, agentId) {
    const check = validateAgentOwnership(factionId, agentId);
    if (!check.ok) return check;
    const ok = battle.treat(agentId);
    return ok ? { ok: true } : { ok: false, error: '当前无需医疗加速' };
  }

  function triggerSkirmish(nextMode = '5v5') {
    const resolved = nextMode === 'city' ? 'city' : '5v5';
    startBattle(resolved);
    return { ok: true, mode: resolved };
  }

  function setTimeOfDay(hour, speed) {
    if (hour !== undefined && hour !== null) {
      if (!Number.isFinite(hour)) return { ok: false, error: '无效时间' };
      timeOfDay = ((hour % 24) + 24) % 24;
    }
    if (speed !== undefined && speed !== null) {
      if (!Number.isFinite(speed) || speed <= 0) return { ok: false, error: '无效时间倍速' };
      timeSpeed = clamp(speed, 0.25, 16);
    }
    return { ok: true, timeOfDay, timeSpeed };
  }

  function togglePause(explicit) {
    paused = typeof explicit === 'boolean' ? explicit : !paused;
    return { ok: true, paused };
  }

  function setFactionAi(factionId, isAi) {
    const f = factionState.get(factionId);
    if (!f) return { ok: false, error: '未知阵营' };
    f.isAi = Boolean(isAi);
    return { ok: true, factionId, isAi: f.isAi };
  }

  function getStats() {
    const snap = battle.snapshot();
    return {
      roomId,
      tick,
      simTimeMs,
      timeOfDay,
      paused,
      agents: snap.actors.length,
    };
  }

  return {
    roomId,
    step,
    getSnapshot,
    getStats,
    deployFaction,
    setFactionAi,
    useSlot,
    setTactic,
    castOperation,
    collectDrop,
    redeploy,
    treat,
    triggerSkirmish,
    setTimeOfDay,
    togglePause,
  };
}

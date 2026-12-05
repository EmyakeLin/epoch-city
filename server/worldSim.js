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
const CombatMechanics = require('./combat/mechanics.js');

const WEAPON_NAME_BY_TYPE = {
  katana: '精密太刀',
  sniper_rifle: '电磁狙击枪',
  halberd: '重型战戟',
  assault_rifle: '突击步枪',
  twin_daggers: '双刃匕首',
};

const ARCHETYPE_BY_ID = new Map(AGENT_ARCHETYPES.map((a) => [a.id, a]));
const FACTION_BY_ID = new Map(FACTION_PRESETS.map((f) => [f.id, f]));
const BUILDING_BY_ID = new Map(CITY_MAP_BLUEPRINT.buildings.map((b) => [b.id, b]));

const HQ_BUILDING_IDS = new Set(['b_suburb_hq_w', 'b_suburb_hq_e']);
const HIGH_VALUE_TOWER_IDS = new Set(['b_central_spire', 'b_civic_exchange']);

const TACTIC_TO_KERNEL = {
  [TACTIC_MODES.PRESS]: 'pressure',
  [TACTIC_MODES.HOLD]: 'steady',
  [TACTIC_MODES.DISENGAGE]: 'withdraw',
  flank_burst: 'pressure',
  fortress_counter: 'steady',
  residual_ammo_press: 'pressure',
  pressure: 'pressure',
  steady: 'steady',
  withdraw: 'withdraw',
};

const KERNEL_TO_TACTIC = {
  pressure: TACTIC_MODES.PRESS,
  steady: TACTIC_MODES.HOLD,
  withdraw: TACTIC_MODES.DISENGAGE,
};

const MAX_AGENTS_PER_FACTION = 20;
const TARGET_VICTORY_SCORE = 1000;
const DOMINANCE_BUILDING_COUNT = 8;
const DOMINANCE_HOLD_MS = 45000;
const REROLL_COST = 40;
const MAX_CHIPS_PER_AGENT = 2;
const MAX_OP_UPGRADE_LEVEL = 3; // Lv.1 -> Lv.4
const MAX_DRILL_COUNT = 6;

const BASE_OP_COOLDOWNS_MS = {
  [OPERATION_CARD_TYPES.MOVE]: 1500,
  [OPERATION_CARD_TYPES.PREPARE]: 6000,
  [OPERATION_CARD_TYPES.GUARD]: 4000,
  [OPERATION_CARD_TYPES.RETREAT]: 5000,
};

const FACILITY_REQUIRED_MODULE = {
  blackmarket: MODULE_TYPES.ROOM_BLACKMARKET,
  workshop: MODULE_TYPES.ROOM_WORKSHOP,
  shop: MODULE_TYPES.ROOM_SHOP,
  training: MODULE_TYPES.ROOM_TRAINING,
};

const LEARNABLE_TACTICS = [
  { id: 'flank_burst', label: '侧翼爆发' },
  { id: 'fortress_counter', label: '堡垒反击' },
  { id: 'residual_ammo_press', label: '残弹强压' },
];

const RECRUIT_ARCHETYPE_CATALOG = [
  { actionId: 'recruit_katana', archetypeId: 'katana_duelist', name: '黑市契约·太刀剑客', desc: '招募 1 名太刀剑客（白刃近战、蓄势连斩）', costFunds: 115, costEnergy: 15 },
  { actionId: 'recruit_sniper', archetypeId: 'sniper_owl', name: '黑市契约·高台狙击手', desc: '招募 1 名电磁狙击手（高台远射、穿甲裂伤）', costFunds: 125, costEnergy: 20 },
  { actionId: 'recruit_halberd', archetypeId: 'halberd_bastion', name: '黑市契约·阵地重卫', desc: '招募 1 名重型战戟手（高血量、震破破衡）', costFunds: 130, costEnergy: 20 },
  { actionId: 'recruit_carbine', archetypeId: 'carbine_raider', name: '黑市契约·突击枪手', desc: '招募 1 名突击步枪手（多段连射、烧伤压制）', costFunds: 115, costEnergy: 15 },
  { actionId: 'recruit_phantom', archetypeId: 'twinblade_phantom', name: '黑市契约·双刃潜袭者', desc: '招募 1 名双刃潜袭者（高速切入、流血裂伤）', costFunds: 120, costEnergy: 15 },
];

const OP_UPGRADE_CATALOG = [
  { actionId: 'upgrade_move', opType: OPERATION_CARD_TYPES.MOVE, name: '行动卡调度升阶', desc: '行动卡冷却缩短 18%，脱战机动冲刺提速', baseCost: 75 },
  { actionId: 'upgrade_prepare', opType: OPERATION_CARD_TYPES.PREPARE, name: '战备卡先手升阶', desc: '战备卡冷却缩短 18%，先手防伏击持续 +3s', baseCost: 80 },
  { actionId: 'upgrade_guard', opType: OPERATION_CARD_TYPES.GUARD, name: '守御卡阵地升阶', desc: '守御卡冷却缩短 18%，守御防级与减伤提升', baseCost: 80 },
  { actionId: 'upgrade_retreat', opType: OPERATION_CARD_TYPES.RETREAT, name: '撤退卡回收升阶', desc: '撤退卡冷却缩短 18%，计划撤退返场加速', baseCost: 75 },
];

function buildLightPointChips() {
  const lit = (v) => ['lit', v];
  const self = ['get', 'self'];
  const foe = ['get', 'other'];
  const add = (who, status, n) => [who, lit(status), n, 'ADD_STATUS'];
  return {
    chip_burn: {
      id: 'chip_burn',
      name: '烈焰光点',
      shortTag: '烈焰',
      desc: '命中施加烧伤+2；特攻/战技/决战技骰基础伤害+1',
      costFunds: 115,
      costEnergy: 20,
      minPhase: 1,
      skillTypes: ['basic1', 'basic2', 'special', 'tech', 'ultimate'],
      diceMod(sk) {
        if (sk.type === 'special' || sk.type === 'tech' || sk.type === 'ultimate') {
          for (const d of sk.dice) d.base = (d.base ?? 0) + 1;
        }
      },
      hooks: {
        hit: add(foe, 'burn', 2),
      },
    },
    chip_bleed: {
      id: 'chip_bleed',
      name: '裂血光点',
      shortTag: '裂血',
      desc: '命中施加流血+2 与裂伤+1，重创持续出招目标',
      costFunds: 120,
      costEnergy: 20,
      minPhase: 1,
      skillTypes: ['basic1', 'basic2', 'special', 'tech', 'ultimate'],
      diceMod() {},
      hooks: {
        hit: [...add(foe, 'bleed', 2), ...add(foe, 'wound', 1)],
      },
    },
    chip_tremor: {
      id: 'chip_tremor',
      name: '震破光点',
      shortTag: '震破',
      desc: '命中施加震破+3；敌方震破>=6时触发震破爆发',
      costFunds: 125,
      costEnergy: 20,
      minPhase: 1,
      skillTypes: ['basic1', 'basic2', 'special', 'tech', 'ultimate'],
      diceMod() {},
      hooks: {
        hit: [
          ...add(foe, 'tremor', 3),
          foe, lit('tremor'), 'STATUS', 6, 'GT',
          ['if', [foe, 'BURST'], []],
        ],
      },
    },
    chip_charge: {
      id: 'chip_charge',
      name: '蓄势光点',
      shortTag: '蓄势',
      desc: '拼胜获得蓄势+2；战技/决战技骰阶+1（可突破7阶溢出d4）',
      costFunds: 135,
      costEnergy: 25,
      minPhase: 2,
      skillTypes: ['basic1', 'basic2', 'special', 'tech', 'ultimate'],
      diceMod(sk) {
        if (sk.type === 'tech' || sk.type === 'ultimate') {
          for (const d of sk.dice) d.level = (d.level ?? 1) + 1;
        }
      },
      hooks: {
        clashWon: add(self, 'charge', 2),
      },
    },
    chip_focus: {
      id: 'chip_focus',
      name: '明镜光点',
      shortTag: '明镜',
      desc: '出招启动获得集中+2 与希望+1，显著提高暴击与高骰期望',
      costFunds: 125,
      costEnergy: 20,
      minPhase: 1,
      skillTypes: ['basic1', 'basic2', 'special', 'tech', 'ultimate'],
      diceMod() {},
      hooks: {
        start: [...add(self, 'focus', 2), ...add(self, 'hope', 1)],
      },
    },
    chip_shred: {
      id: 'chip_shred',
      name: '破防光点',
      shortTag: '破防',
      desc: '命中施加绝望+2；全技能骰面下限+1 稳态输出',
      costFunds: 130,
      costEnergy: 25,
      minPhase: 2,
      skillTypes: ['basic1', 'basic2', 'special', 'tech', 'ultimate'],
      diceMod(sk) {
        const faces = CombatRules.rules.faces;
        for (const d of sk.dice) {
          const sides = faces[Math.min(Math.max(1, d.level), faces.length) - 1];
          d.min = Math.min(sides, (d.min ?? 1) + 1);
        }
      },
      hooks: {
        hit: add(foe, 'despair', 2),
      },
    },
  };
}

const LIGHT_POINT_CHIPS = buildLightPointChips();
const ALL_CHIP_LIST = Object.values(LIGHT_POINT_CHIPS);

const GUI_COND_MAP = ['balance_low', 'enemy_no_ammo', 'flank_2v1', 'hp_low', 'enemy_broken'];
const GUI_ACT_MAP = ['disengage', 'press', 'hold', 'press'];

function normalizeCustomRule(raw, idx = 0) {
  if (!raw || typeof raw !== 'object') return null;
  let condition = raw.condition;
  if (!condition && typeof raw.condIndex === 'number') {
    condition = GUI_COND_MAP[clamp(raw.condIndex, 0, GUI_COND_MAP.length - 1)];
  }
  let action = raw.action;
  if (!action && typeof raw.actionIndex === 'number') {
    action = GUI_ACT_MAP[clamp(raw.actionIndex, 0, GUI_ACT_MAP.length - 1)];
  }
  if (!condition || !action) return null;
  const threshold = Number.isFinite(Number(raw.threshold))
    ? Number(raw.threshold)
    : (condition === 'hp_low' ? (raw.condIndex === 3 ? 40 : 35) : condition === 'balance_low' ? 30 : condition === 'energy_high' || condition === 'pure_energy_high' ? 70 : null);
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `rule_${idx + 1}`,
    enabled: raw.enabled !== false,
    condition: String(condition),
    action: String(action),
    threshold,
    lastFiredAt: -99999,
  };
}

function cloneActorKit(actor) {
  const nextKit = {};
  for (const [k, sk] of Object.entries(actor.kit)) {
    const clonedEffects = {};
    for (const [hk, code] of Object.entries(sk.effects || {})) {
      clonedEffects[hk] = Array.isArray(code) ? [...code] : code;
    }
    nextKit[k] = {
      ...sk,
      dice: (sk.dice || []).map((d) => ({ ...d })),
      effects: clonedEffects,
      hooks: { ...(sk.hooks || {}) },
    };
  }
  actor.kit = nextKit;
}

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

function normalizeDeg(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 0;
  return ((n % 360) + 360) % 360;
}

function angleDiffDeg(a, b) {
  let diff = ((a - b + 540) % 360) - 180;
  return Math.abs(diff);
}

function getBuildingScoreRate(b) {
  if (HQ_BUILDING_IDS.has(b.id) || !b.capturable) return 0.5;
  if (HIGH_VALUE_TOWER_IDS.has(b.id)) return 2.4;
  return 1.0;
}

function getBuildingFacilityKind(b) {
  if (HQ_BUILDING_IDS.has(b.id)) return 'clinic';
  if (HIGH_VALUE_TOWER_IDS.has(b.id)) return 'control';
  if (b.id === 'b_watchtower_ne' || b.id === 'b_watchtower_sw') return 'control';
  const rooms = [...new Set((b.floors || []).flatMap((f) => f.rooms || []))];
  if (rooms.includes(MODULE_TYPES.ROOM_BLACKMARKET)) return 'blackmarket';
  if (rooms.includes(MODULE_TYPES.ROOM_WORKSHOP)) return 'workshop';
  if (rooms.includes(MODULE_TYPES.ROOM_TRAINING)) return 'training';
  if (rooms.includes(MODULE_TYPES.ROOM_SHOP)) return 'shop';
  if (rooms.includes(MODULE_TYPES.ROOM_CLINIC)) return 'clinic';
  return 'control';
}

function getEscalationPhase(elapsedSec) {
  if (elapsedSec >= 600) {
    return { phase: 3, phaseLabel: '后期决战', phaseMultiplier: 1.8 };
  }
  if (elapsedSec >= 240) {
    return { phase: 2, phaseLabel: '中期构筑', phaseMultiplier: 1.35 };
  }
  return { phase: 1, phaseLabel: '早期扩张', phaseMultiplier: 1.0 };
}

function computeDayNight(hour) {
  const h = ((hour % 24) + 24) % 24;
  const hh = String(Math.floor(h)).padStart(2, '0');
  const mm = String(Math.floor((h - Math.floor(h)) * 60)).padStart(2, '0');
  const clockText = `${hh}:${mm}`;
  if (h >= 5.0 && h < 8.0) {
    return {
      phase: 'dawn',
      phaseId: 'dawn',
      label: '黎明',
      clockText,
      isNight: false,
      blackMarketDiscount: h < 6.0,
      buffText: h < 6.0
        ? '黎明微光：黑市夜幕折扣收尾中，全城视野逐步恢复'
        : '黎明微光：全城视野恢复，交战节奏平稳过渡',
    };
  }
  if (h >= 8.0 && h < 17.0) {
    return {
      phase: 'day',
      phaseId: 'day',
      label: '白天',
      clockText,
      isNight: false,
      blackMarketDiscount: false,
      buffText: '日间视野：高台狙击射程+4m / 工坊产出+25%',
    };
  }
  if (h >= 17.0 && h < 19.5) {
    return {
      phase: 'dusk',
      phaseId: 'dusk',
      label: '黄昏',
      clockText,
      isNight: false,
      blackMarketDiscount: h >= 18.0,
      buffText: h >= 18.0
        ? '黄昏入夜：黑市折扣-25%已开启，准备夜间潜袭'
        : '黄昏余晖：长影渐起，准备切换夜战布防',
    };
  }
  return {
    phase: 'night',
    phaseId: 'night',
    label: '夜晚',
    clockText,
    isNight: true,
    blackMarketDiscount: true,
    buffText: '夜幕掩护：室外索敌-25% / 黑市折扣-25% / 潜袭加速',
  };
}

function pickDistinct(list, count, rng) {
  const pool = [...list];
  const out = [];
  while (out.length < count && pool.length > 0) {
    const idx = Math.floor(rng() * pool.length);
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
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
  let nx = clamp(x, -206, 206);
  let nz = clamp(z, -156, 156);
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
  return { x: clamp(nx, -206, 206), z: clamp(nz, -156, 156) };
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
      sk('h_b1', '横扫立威', 'basic1', [die('blunt', 3, 2, '施加 震破 +2'), die('slash', 3, 1)], {}, {
        hit: add(foe, 'tremor', 2),
      }, '施加 震破 +2'),
      sk('h_b2', '重戟震地', 'basic2', [die('blunt', 4, 2, '施加 震破 +3'), die('blunt', 3, 2)], {}, {
        clashWon: add(foe, 'tremor', 3),
      }, '施加 震破 +3'),
      sk('h_sp', '铁壁反冲', 'special', [
        die('blunt', 4, 3, '施加 震破 +3'), die('blunt', 4, 2), die('slash', 4, 2),
      ], { energy: 14 }, {
        hit: add(foe, 'tremor', 3),
      }, '施加 震破 +3'),
      sk('h_tc', '固守连环', 'tech', [
        die('blunt', 5, 3), die('blunt', 5, 3), die('slash', 5, 2, '震破爆发'),
      ], { energy: 18 }, {
        hit: [['get', 'last'], ['if', [foe, 'BURST'], []]],
      }, '震破爆发'),
      sk('h_fn', '崩山裂阵', 'ultimate', [
        die('blunt', 6, 5, '施加 震破 +4 / 震破爆发'), die('blunt', 6, 4),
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
  if (factionId === 'f1') {
    // West Downtown frontline on central west avenue near b_watchtower_sw & b_central_spire
    const spots = [
      { archetypeId: 'halberd_bastion', x: -36, z: 1.5 },
      { archetypeId: 'katana_duelist', x: -38.5, z: 6.5 },
      { archetypeId: 'twinblade_phantom', x: -38, z: -4.0 },
      { archetypeId: 'carbine_raider', x: -42.5, z: 3.5 },
      { archetypeId: 'sniper_owl', x: -43.5, z: -2.0 },
    ];
    return spots.map((o) => {
      const p = nudgeOutOfBuildings(o.x, o.z, 1.2);
      return { archetypeId: o.archetypeId, x: p.x, y: SIM_CONFIG.SIDEWALK_Y, z: p.z, floorIndex: 0, buildingId: null };
    });
  }
  if (factionId === 'f2') {
    // East Downtown frontline on central east avenue near b_watchtower_ne & b_civic_exchange
    const spots = [
      { archetypeId: 'halberd_bastion', x: 36, z: -1.5 },
      { archetypeId: 'katana_duelist', x: 38.5, z: -6.5 },
      { archetypeId: 'twinblade_phantom', x: 38, z: 4.0 },
      { archetypeId: 'carbine_raider', x: 42.5, z: -3.5 },
      { archetypeId: 'sniper_owl', x: 43.5, z: 2.0 },
    ];
    return spots.map((o) => {
      const p = nudgeOutOfBuildings(o.x, o.z, 1.2);
      return { archetypeId: o.archetypeId, x: p.x, y: SIM_CONFIG.SIDEWALK_Y, z: p.z, floorIndex: 0, buildingId: null };
    });
  }
  const preset = FACTION_BY_ID.get(factionId) || FACTION_PRESETS[2];
  const base = nudgeOutOfBuildings(preset.spawnX, preset.spawnZ, 1.5);
  const signZ = base.z <= 0 ? 1 : -1;
  const offsets = [
    { archetypeId: 'halberd_bastion', dx: 0, dz: 3.5 * signZ },
    { archetypeId: 'katana_duelist', dx: 3.5, dz: 2.0 * signZ },
    { archetypeId: 'twinblade_phantom', dx: -3.5, dz: 2.0 * signZ },
    { archetypeId: 'carbine_raider', dx: 2.2, dz: -1.5 * signZ },
    { archetypeId: 'sniper_owl', dx: -2.2, dz: -1.5 * signZ },
  ];
  return offsets.map((o) => {
    const p = nudgeOutOfBuildings(base.x + o.dx, base.z + o.dz, 1.2);
    return { archetypeId: o.archetypeId, x: p.x, y: SIM_CONFIG.SIDEWALK_Y, z: p.z, floorIndex: 0, buildingId: null };
  });
}

function getRecruitSpawnSpot(factionId, seq) {
  let anchor = null;
  if (factionId === 'f1') {
    const hq = BUILDING_BY_ID.get('b_suburb_hq_w');
    anchor = hq ? getBuildingEntranceWorld(hq) : { x: -56, z: -18 };
  } else if (factionId === 'f2') {
    const hq = BUILDING_BY_ID.get('b_suburb_hq_e');
    anchor = hq ? getBuildingEntranceWorld(hq) : { x: 56, z: 18 };
  } else {
    const preset = FACTION_BY_ID.get(factionId) || FACTION_PRESETS[0];
    anchor = { x: preset.spawnX, z: preset.spawnZ };
  }
  const angle = (seq * 1.35) % (Math.PI * 2);
  const radius = 2.0 + (seq % 3) * 1.1;
  const p = nudgeOutOfBuildings(anchor.x + Math.cos(angle) * radius, anchor.z + Math.sin(angle) * radius, 1.25);
  return { x: p.x, y: SIM_CONFIG.SIDEWALK_Y, z: p.z, floorIndex: 0, buildingId: null };
}

/**
 * Create a 3D urban movement adapter implementing Combat's movement interface
 * with Day/Night range & speed shifts, building interiors, and Operations Card priorities.
 */
function createCityMovement(metaMap, getRoomModuleAt, getSimContext) {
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
      const mod = getRoomModuleAt(a.body.buildingId, a.body.floorIndex, a.body.x, a.body.z);
      const onSniperDeck = mod === MODULE_TYPES.ROOM_SNIPER_DECK;
      const ctx = getSimContext();
      const dayVantageBonus = onSniperDeck && ctx.dayNight.phase === 'day' ? 4.0 : 0;
      const guardVantageBonus = meta.guarding && onSniperDeck ? 6.0 : 0;
      if (arch.weaponType === 'sniper_rifle') {
        return (onSniperDeck ? 30.0 : 24.0) + guardVantageBonus + dayVantageBonus;
      }
      if (arch.weaponType === 'assault_rifle') {
        return 14.0 + guardVantageBonus + (onSniperDeck && ctx.dayNight.phase === 'day' ? 2.0 : 0);
      }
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
      const modA = getRoomModuleAt(ba.buildingId, ba.floorIndex, ba.x, ba.z);
      const modB = getRoomModuleAt(bb.buildingId, bb.floorIndex, bb.x, bb.z);
      const openA = !ba.buildingId || modA === MODULE_TYPES.ROOM_SNIPER_DECK || modA === MODULE_TYPES.ROOM_LOBBY;
      const openB = !bb.buildingId || modB === MODULE_TYPES.ROOM_SNIPER_DECK || modB === MODULE_TYPES.ROOM_LOBBY;
      return openA && openB;
    }

    function getEffectiveSight(a, candidate) {
      const ctx = getSimContext();
      if (ctx.mode === '5v5') return 42.0;

      const meta = metaMap.get(a.id);
      const ranged = isRangedActor(a);
      const weaponRange = getWeaponRange(a);

      // Cannot detect through closed walls (indoor closed room vs outdoors, or two separate closed rooms)
      if (!canEngageLineOfSight(a, candidate)) {
        // Still allow indoor floor-change combat discovery if in the same building on adjacent floor? No: same floor required by canEngageLineOfSight!
        return 0;
      }

      // Guarding melee units hold their defensive chokepoint instead of chasing across town
      if (meta?.guarding && !ranged) {
        return Math.max(weaponRange + 2.5, 6.0);
      }

      let sight = ranged ? Math.max(26.0, weaponRange) : 26.0;
      // Night tactical shift: outdoor detection shrinks by 25% (enabling flanking)
      if (ctx.dayNight.isNight && !a.body.buildingId) {
        sight *= 0.75;
      }
      // Guarding sniper on sniper deck retains full weapon range sight
      if (meta?.guarding && ranged) {
        sight = Math.max(sight, weaponRange);
      }
      return sight;
    }

    function inReach(a, b) {
      if (!a || !b) return false;
      const range = getWeaponRange(a);
      if (!isRangedActor(a)) {
        if ((a.body.buildingId || null) !== (b.body.buildingId || null)) {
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
      const meta = metaMap.get(a.id);

      // Hysteresis-locked AABB perimeter steering around outdoor buildings (zero corner oscillation)
      if (!a.body.buildingId) {
        const pad = 0.85;
        const advance0 = Math.min(dist, stepDist);
        const probeDist = Math.min(dist, Math.max(advance0, 1.15));
        const obs = findBuildingAt(a.body.x + moveX * advance0, a.body.z + moveZ * advance0, pad)
          || findBuildingAt(a.body.x + moveX * probeDist, a.body.z + moveZ * probeDist, pad);
        if (obs) {
          const cw = obs.width / 2 + 1.55;
          const cd = obs.depth / 2 + 1.55;
          const L = obs.x - cw;
          const R = obs.x + cw;
          const T = obs.z - cd;
          const B = obs.z + cd;
          // 4 corners in clockwise order: NW(0), NE(1), SE(2), SW(3)
          const corners = [
            { x: L, z: T },
            { x: R, z: T },
            { x: R, z: B },
            { x: L, z: B },
          ];
          // Determine which edge we are currently nearest to: 0=North, 1=East, 2=South, 3=West
          const dN = Math.abs(a.body.z - T);
          const dE = Math.abs(a.body.x - R);
          const dS = Math.abs(a.body.z - B);
          const dW = Math.abs(a.body.x - L);
          let edge = 0;
          let minD = dN;
          if (dE < minD) { minD = dE; edge = 1; }
          if (dS < minD) { minD = dS; edge = 2; }
          if (dW < minD) { edge = 3; }

          // Lock CW (+1) or CCW (-1) per obstacle so agent never flips at a corner
          let dir = (meta && meta.avoidObsId === obs.id && meta.avoidDir) ? meta.avoidDir : 0;
          if (!dir) {
            const cwCorner = corners[(edge + 1) % 4];
            const ccwCorner = corners[edge];
            const cwCost = hypotXZ(a.body, cwCorner) + hypotXZ(cwCorner, { x: tx, z: tz });
            const ccwCost = hypotXZ(a.body, ccwCorner) + hypotXZ(ccwCorner, { x: tx, z: tz });
            dir = cwCost <= ccwCost ? 1 : -1;
            if (meta) {
              meta.avoidObsId = obs.id;
              meta.avoidDir = dir;
            }
          }

          let targetCornerIdx = dir === 1 ? (edge + 1) % 4 : edge;
          let wp = corners[targetCornerIdx];
          if (hypotXZ(a.body, wp) < 0.75) {
            targetCornerIdx = (targetCornerIdx + dir + 4) % 4;
            wp = corners[targetCornerIdx];
          }
          const wdx = wp.x - a.body.x;
          const wdz = wp.z - a.body.z;
          const wlen = Math.hypot(wdx, wdz);
          if (wlen > 1e-4) {
            moveX = wdx / wlen;
            moveZ = wdz / wlen;
          }
        } else if (meta && meta.avoidObsId) {
          meta.avoidObsId = null;
          meta.avoidDir = 0;
        }
      }

      const advance = Math.min(dist, stepDist);
      a.body.x = clamp(a.body.x + moveX * advance, -206, 206);
      a.body.z = clamp(a.body.z + moveZ * advance, -156, 156);
      faceToward(a, a.body.x + moveX, a.body.z + moveZ);
      a.body.moving = true;
      return dist <= stepDist + 0.15;
    }

    function moveAlongBuildingRoute(a, goal, stepDist, dtSec) {
      const body = a.body;
      const targetBuildingId = goal.buildingId || null;
      const targetFloor = goal.floorIndex ?? 0;

      if (body.buildingId) {
        const b = BUILDING_BY_ID.get(body.buildingId);
        if (!b) {
          body.buildingId = null;
          body.floorIndex = 0;
          body.y = SIM_CONFIG.SIDEWALK_Y;
          return false;
        }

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

        const arrived = stepHorizontalToward(a, goal.x, goal.z, stepDist);
        body.y = getFloorY(targetFloor);
        return arrived;
      }

      if (targetBuildingId) {
        const b = BUILDING_BY_ID.get(targetBuildingId);
        if (!b) return stepHorizontalToward(a, goal.x, goal.z, stepDist);
        const ent = getBuildingEntranceWorld(b);
        if (hypotXZ(body, ent) > 0.85) {
          stepHorizontalToward(a, ent.x, ent.z, stepDist);
          return false;
        }
        body.buildingId = b.id;
        body.floorIndex = 0;
        body.y = SIM_CONFIG.SIDEWALK_Y;
        stepHorizontalToward(a, b.x, b.z, stepDist);
        return false;
      }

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
            a.body.x = clamp(a.body.x - nx * push, -206, 206);
            a.body.z = clamp(a.body.z - nz * push, -156, 156);
            b.body.x = clamp(b.body.x + nx * push, -206, 206);
            b.body.z = clamp(b.body.z + nz * push, -156, 156);
          }
        }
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
      const ctx = getSimContext();
      let pending = false;

      for (const a of actors) {
        if (dtMs > 0) a.body.moving = false;
        if (a.retreated || a.hp <= 0) continue;
        const meta = metaMap.get(a.id);
        let speedMult = typeof mobility === 'function' ? mobility(a) : 1;
        // Night melee speed bonus (+10% outdoors)
        if (ctx.dayNight.isNight && !a.body.buildingId && !isRangedActor(a)) {
          speedMult *= 1.10;
        }
        // Move card upgrade sprint boost
        if (meta && meta.moveBoostUntil > ctx.simTimeMs && meta.moveTarget) {
          speedMult *= (meta.moveBoostMult || 1);
        }
        const speed = SIM_CONFIG.BASE_MOVE_SPEED * speedMult;
        const stepDist = speed * dtSec;

        // Clear disengaging flag once safely out of combat and clear of immediate threat
        if (meta?.disengaging && !a.inCombat && !a.exchange && !a.decl) {
          let nearestEnemyD = Infinity;
          for (const other of actors) {
            if (other.team === a.team || other.retreated || other.hp <= 0) continue;
            const d3 = hypot3D(a.body, other.body);
            if (d3 < nearestEnemyD) nearestEnemyD = d3;
          }
          if (nearestEnemyD >= 18.0 || ctx.factionTactics?.[a.team] !== TACTIC_MODES.DISENGAGE) {
            meta.disengaging = false;
          }
        }

        // Best-effort in-combat Move / Guard-at-Spot order: when not mid-exchange, actively break away toward target destination!
        const hasPendingMoveLike = Boolean(
          !a.exchange
          && meta?.pendingOp
          && meta.pendingOp.dest
          && (meta.pendingOp.cardType === OPERATION_CARD_TYPES.MOVE || meta.pendingOp.cardType === OPERATION_CARD_TYPES.GUARD),
        );
        if (hasPendingMoveLike && a.inCombat) {
          if (a.decl) a.decl = null;
          if (a.scout) a.scout = null;
          pending = true;
          if (dtMs > 0) {
            moveAlongBuildingRoute(a, meta.pendingOp.dest, stepDist * 1.12, dtSec);
          }
          continue;
        }

        // In-combat 「撤离」 tactic (or pending 「撤退」 order): agent stays ON THE 3D FIELD and physically runs away from enemies
        // toward faction safe vector until combat disengagement completes!
        const tacticDisengaging = Boolean(
          !a.exchange
          && (meta?.disengaging
            || meta?.pendingOp?.cardType === OPERATION_CARD_TYPES.RETREAT
            || (a.inCombat && (meta?.effectiveTactic === TACTIC_MODES.DISENGAGE || ctx.factionTactics?.[a.team] === TACTIC_MODES.DISENGAGE))),
        );
        if (tacticDisengaging && (a.inCombat || meta?.disengaging)) {
          if (meta) {
            meta.disengaging = true;
            meta.guarding = false;
          }
          if (a.decl) a.decl = null;
          if (a.scout) a.scout = null;
          pending = true;
          if (dtMs > 0) {
            let awayX = 0;
            let awayZ = 0;
            let nearEnemies = 0;
            for (const other of actors) {
              if (other.team === a.team || other.retreated || other.hp <= 0) continue;
              const d3 = hypot3D(a.body, other.body);
              if (d3 < 45.0) {
                const dx = a.body.x - other.body.x;
                const dz = a.body.z - other.body.z;
                const d2 = Math.max(0.25, Math.hypot(dx, dz));
                const w = 1 / d2;
                awayX += (dx / d2) * w;
                awayZ += (dz / d2) * w;
                nearEnemies++;
              }
            }
            const awayLen = Math.hypot(awayX, awayZ);
            if (awayLen > 1e-4) {
              awayX /= awayLen;
              awayZ /= awayLen;
            }
            const preset = FACTION_BY_ID.get(a.team);
            const safeX = preset?.spawnX ?? (a.team === 'f1' ? -102 : a.team === 'f2' ? 102 : 0);
            const safeZ = preset?.spawnZ ?? (a.team === 'f1' ? -30 : a.team === 'f2' ? 30 : 0);
            const toSafeX = safeX - a.body.x;
            const toSafeZ = safeZ - a.body.z;
            const safeLen = Math.hypot(toSafeX, toSafeZ);
            let dirX = awayX;
            let dirZ = awayZ;
            if (safeLen > 1e-3) {
              const sw = nearEnemies > 0 ? 0.35 : 1.0;
              dirX = dirX * (nearEnemies > 0 ? 0.65 : 0) + (toSafeX / safeLen) * sw;
              dirZ = dirZ * (nearEnemies > 0 ? 0.65 : 0) + (toSafeZ / safeLen) * sw;
            }
            const alen = Math.hypot(dirX, dirZ);
            dirX = alen > 1e-4 ? dirX / alen : (a.team === 'f1' ? -1 : 1);
            dirZ = alen > 1e-4 ? dirZ / alen : 0;
            const escapeDist = stepDist * 1.18;
            if (a.body.buildingId) {
              // Exit building to safe street coordinate
              moveAlongBuildingRoute(a, {
                x: clamp(a.body.x + dirX * 28, -206, 206),
                z: clamp(a.body.z + dirZ * 28, -156, 156),
                floorIndex: 0,
                buildingId: null,
              }, escapeDist, dtSec);
            } else {
              stepHorizontalToward(
                a,
                clamp(a.body.x + dirX * 24, -206, 206),
                clamp(a.body.z + dirZ * 24, -156, 156),
                escapeDist,
              );
            }
          }
          continue;
        }

        const rawTarget = typeof targetOf === 'function' ? targetOf(a) : null;
        const hasActiveCombatTarget = Boolean(a.decl || a.exchange);
        const allowScoutChase = Boolean(
          !hasActiveCombatTarget
          && rawTarget
          && !meta?.moveTarget
          && !meta?.guarding
          && !meta?.disengaging
          && (ctx.mode === '5v5' || hypot3D(a.body, rawTarget.body) <= 32.0),
        );
        const target = (hasActiveCombatTarget || allowScoutChase) ? rawTarget : null;

        if (target && !target.retreated && target.hp > 0 && target !== a) {
          if (dtMs > 0) faceToward(a, target.body.x, target.body.z);
          if (meta?.disengaging && a.exchange) {
            // While defending a clash during disengage, hold defensive spacing instead of charging forward
            continue;
          }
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
            stepHorizontalToward(a, target.body.x, target.body.z, stepDist * 0.65);
          }
          continue;
        }

        // Out of combat: process Operations Card (Move OR Guard-at-location) / AI moveTarget
        if (meta?.moveTarget && !a.inCombat && !a.exchange && !a.decl) {
          if (dtMs > 0) {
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
        if (meta.sniperDeckGuardActive) {
          a.attackLevel = Math.max(1, a.attackLevel - 2);
          meta.sniperDeckGuardActive = false;
        }
        if (meta.daySniperBonusActive) {
          a.attackLevel = Math.max(1, a.attackLevel - 1);
          meta.daySniperBonusActive = false;
        }
        if (meta.guardDefBonus) {
          a.defenseLevel = Math.max(1, a.defenseLevel - meta.guardDefBonus);
          meta.guardDefBonus = 0;
        }
        meta.guarding = false;
        meta.disengaging = false;
        meta.clinicAssistedDeployment = -1;
        a.guardFor = [];
        a.incoming = {};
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
      getEffectiveSight,
      getWeaponRange,
      applyCollisionSeparation,
      addActor(a) {
        initBody(a);
        applyCollisionSeparation();
      },
    };
  };
}

export function createWorldSim({ roomId = 'main', seed = 417, mode = 'city', autoRedeploy = false } = {}) {
  let currentSeed = Number.isFinite(Number(seed)) ? (Number(seed) >>> 0) : 417;
  let tick = 0;
  let simTimeMs = 0;
  let paused = false;
  let timeOfDay = 10.5;
  let timeSpeed = 1;
  let currentMode = mode === '5v5' ? '5v5' : 'city';
  let eventSeq = 1;
  let recruitSeq = 1;
  let zoneSeq = 1;
  let missionSeq = 1;
  let stockCycle = 0;
  let lastMovementAdapter = null;
  let stockRng = CombatMechanics.seeded((currentSeed ^ 0x9e3779b9) >>> 0);
  let chipRule = null;

  const metaMap = new Map();
  const factionState = new Map();
  const buildingState = new Map();
  const customEvents = [];
  const zoneOverrides = new Map(); // zoneId -> Map(factionId -> tactic)
  const zoneClashCounts = new Map(); // zoneId -> number
  const lastAmbushAlertAt = new Map(); // buildingId -> simTimeMs
  let activeZones = [];
  let dominanceRemainMs = null;
  let matchState = {
    status: 'playing',
    winnerFactionId: null,
    targetScore: TARGET_VICTORY_SCORE,
    elapsedSec: 0,
    phase: 1,
    phaseLabel: '早期扩张',
    phaseMultiplier: 1.0,
    dominanceFactionId: null,
    dominanceRemainSec: null,
    dominanceThreshold: DOMINANCE_BUILDING_COUNT,
    reason: null,
    seed: currentSeed,
  };
  let battle = null;
  let lastAiPulseMs = 0;
  let lastFacilityPulseMs = 0;
  let lastEconomyPulseMs = 0;
  let lastCustomTacticPulseMs = 0;
  let lastSalvagePulseMs = 0;

  function getBattleRules() {
    return {
      redeployMs: SIM_CONFIG.BASE_REDEPLOY_SEC * 1000,
      plannedReturnFactor: SIM_CONFIG.TACTICAL_RETREAT_REDEPLOY_SEC / SIM_CONFIG.BASE_REDEPLOY_SEC,
      medicalMs: Math.round(SIM_CONFIG.BASE_REDEPLOY_SEC * 1000 * SIM_CONFIG.MEDICAL_REDEPLOY_REDUCTION),
      restBalancePerSecond: SIM_CONFIG.BALANCE_REGEN_PER_SEC,
      maxConsecutiveTies: SIM_CONFIG.MAX_TIE_REROLLS,
      enemyEnergyRecovery: SIM_CONFIG.PURE_ENERGY_SALVAGE_RATIO,
      initialEnergy: 95,
      initialAmmo: 18,
    };
  }

  function hasLocalFacilityAccess(factionId, facilityId) {
    const reqMod = FACILITY_REQUIRED_MODULE[facilityId];
    if (!reqMod) return false;
    for (const b of buildingState.values()) {
      if (b.ownerFactionId === factionId && b.facilities.includes(reqMod)) {
        return true;
      }
    }
    if (battle) {
      const snap = battle.snapshot();
      for (const a of snap.actors) {
        if (a.team !== factionId || a.retreated || a.hp <= 0 || a.inCombat) continue;
        const bId = a.position?.buildingId;
        if (!bId) continue;
        const b = buildingState.get(bId);
        if (b && b.facilities.includes(reqMod)) return true;
      }
    }
    return false;
  }

  function computeFacilityPricing(factionId, facilityId, baseCostFunds) {
    const dn = computeDayNight(timeOfDay);
    const local = hasLocalFacilityAccess(factionId, facilityId);
    const isNightBlackMarket = facilityId === 'blackmarket' && dn.blackMarketDiscount;

    let cost = local ? baseCostFunds : Math.round(baseCostFunds * 1.25);
    let discountTag = local ? '据点直购' : '远程调拨 +25%';
    if (isNightBlackMarket) {
      cost = Math.round(cost * 0.75);
      discountTag = '夜幕黑市 -25%';
    }
    return { costFunds: Math.max(1, cost), discountTag, local };
  }

  function generateOffersForFacility(facilityId, phase, f) {
    const cycleTag = `c${stockCycle}`;
    if (facilityId === 'blackmarket') {
      const recruits = pickDistinct(RECRUIT_ARCHETYPE_CATALOG, 2, stockRng);
      const phaseBonus = phase >= 3 ? 2 : phase >= 2 ? 1 : 0;
      const offers = [
        {
          id: `bm_energy_${cycleTag}`,
          actionId: 'buy_energy',
          name: '高纯度纯能芯块',
          desc: '势力纯能储备 +120，场上全员纯能 +25',
          baseCostFunds: 60,
          costEnergy: 0,
          stock: 3,
          maxStock: 3,
          tag: '纯能补给',
          effect: 'energy',
        },
        ...recruits.map((r) => ({
          id: `bm_${r.actionId}_${cycleTag}`,
          actionId: r.actionId,
          archetypeId: r.archetypeId,
          name: phaseBonus > 0 ? `${r.name} (Lv.+${phaseBonus})` : r.name,
          desc: r.desc,
          baseCostFunds: r.costFunds + phaseBonus * 10,
          costEnergy: r.costEnergy,
          stock: 2,
          maxStock: 2,
          tag: phase >= 3 ? '精英契约' : '雇佣扩编',
          effect: 'recruit',
        })),
        {
          id: `bm_stim_${cycleTag}`,
          actionId: 'contraband_stim',
          name: '违禁超频激发剂',
          desc: '场上全员攻击等级 +2、纯能 +35',
          baseCostFunds: 90,
          costEnergy: 15,
          stock: 2,
          maxStock: 2,
          tag: '违禁强化',
          effect: 'stim',
        },
      ];
      return offers;
    }

    if (facilityId === 'workshop') {
      const eligibleChips = ALL_CHIP_LIST.filter((c) => c.minPhase <= phase);
      const chipPool = eligibleChips.length >= 2 ? eligibleChips : ALL_CHIP_LIST;
      const chipCount = phase >= 2 ? 3 : 2;
      const chosenChips = pickDistinct(chipPool, Math.min(chipCount, chipPool.length), stockRng);
      return [
        ...chosenChips.map((chip) => ({
          id: `ws_${chip.id}_${cycleTag}`,
          actionId: chip.id,
          chipId: chip.id,
          name: `光点芯片·${chip.name}`,
          desc: chip.desc,
          baseCostFunds: chip.costFunds,
          costEnergy: chip.costEnergy,
          stock: 2,
          maxStock: 2,
          tag: '光点芯片',
          effect: 'chip',
        })),
        {
          id: `ws_ammo_${cycleTag}`,
          actionId: 'resupply_ammo',
          name: '全队穿甲弹药整备',
          desc: '所有在场火器代理人弹药立刻补满',
          baseCostFunds: 45,
          costEnergy: 0,
          stock: 4,
          maxStock: 4,
          tag: '弹药补给',
          effect: 'ammo',
        },
        {
          id: `ws_armor_${cycleTag}`,
          actionId: 'armor_plate',
          name: '复合装甲镀层',
          desc: '目标或残血友军生命上限 +18 并回复 +35 生命',
          baseCostFunds: 85,
          costEnergy: 0,
          stock: 3,
          maxStock: 3,
          tag: '护甲改装',
          effect: 'armor',
        },
      ];
    }

    if (facilityId === 'shop') {
      // Pick up to 3 non-maxed operation upgrades (prioritizing lower levels) + field_medkit
      const upgradable = OP_UPGRADE_CATALOG
        .filter((u) => (f?.opUpgrades?.[u.opType] || 0) < MAX_OP_UPGRADE_LEVEL)
        .sort((a, b) => (f?.opUpgrades?.[a.opType] || 0) - (f?.opUpgrades?.[b.opType] || 0));
      const chosenUpgrades = upgradable.length <= 3
        ? upgradable
        : [upgradable[0], ...pickDistinct(upgradable.slice(1), 2, stockRng)];
      return [
        ...chosenUpgrades.map((u) => {
          const curLvl = f?.opUpgrades?.[u.opType] || 0;
          return {
            id: `sh_${u.actionId}_lv${curLvl + 2}_${cycleTag}`,
            actionId: u.actionId,
            opType: u.opType,
            name: `${u.name} Lv.${curLvl + 1}→${curLvl + 2}`,
            desc: u.desc,
            baseCostFunds: u.baseCost + curLvl * 35,
            costEnergy: 0,
            stock: 1,
            maxStock: 1,
            tag: '行动强化',
            effect: 'upgradeOp',
          };
        }),
        {
          id: `sh_medkit_${cycleTag}`,
          actionId: 'field_medkit',
          name: '野战纯能急救包',
          desc: '在场友军回复 +35 生命/+15 纯能，并加速场下撤退代理人返场',
          baseCostFunds: 70,
          costEnergy: 0,
          stock: 3,
          maxStock: 3,
          tag: '医疗补给',
          effect: 'medkit',
        },
      ];
    }

    // training
    const traineePick = pickDistinct(RECRUIT_ARCHETYPE_CATALOG, 1, stockRng)[0];
    const nextTactic = LEARNABLE_TACTICS.find((t) => !(f?.learnedTactics || []).includes(t.id));
    return [
      {
        id: `tr_drill_${cycleTag}`,
        actionId: 'drill_squad',
        name: '全队实战对抗演训',
        desc: '全员永久等级 +1（攻级+1 / 防级+1 / 生命上限+10）',
        baseCostFunds: 85,
        costEnergy: 0,
        stock: 3,
        maxStock: 3,
        tag: '实战特训',
        effect: 'drill',
      },
      {
        id: `tr_tactic_${cycleTag}`,
        actionId: 'learn_tactic',
        name: nextTactic ? `习得战术·${nextTactic.label}` : '高阶战术复训（已全解锁）',
        desc: nextTactic
          ? `解锁「${nextTactic.label}」战术指令至阵营战术库`
          : '已习得全部高阶战术逻辑',
        baseCostFunds: 75,
        costEnergy: 0,
        stock: nextTactic ? 1 : 0,
        maxStock: 1,
        tag: '战术教范',
        effect: 'tactic',
      },
      {
        id: `tr_trainee_${traineePick.archetypeId}_${cycleTag}`,
        actionId: 'recruit_trainee',
        archetypeId: traineePick.archetypeId,
        name: `征召新兵·${ARCHETYPE_BY_ID.get(traineePick.archetypeId)?.title || '学员'}`,
        desc: '低成本征召 1 名 Lv.10 机动增援（上限 20 名）',
        baseCostFunds: 75,
        costEnergy: 0,
        stock: 2,
        maxStock: 2,
        tag: '新兵征召',
        effect: 'recruitTrainee',
      },
    ];
  }

  function refreshAllFacilityStocks(reason = 'cycle') {
    stockCycle += 1;
    const phase = matchState.phase || 1;
    for (const f of factionState.values()) {
      f.facilityOffers = {
        blackmarket: generateOffersForFacility('blackmarket', phase, f),
        workshop: generateOffersForFacility('workshop', phase, f),
        shop: generateOffersForFacility('shop', phase, f),
        training: generateOffersForFacility('training', phase, f),
      };
    }
    if (reason !== 'init') {
      pushCustomEvent('stockRefresh', null, null, {
        stockCycle,
        phase,
        reason,
        effectText: reason === 'phase'
          ? `战局进入第 ${phase} 阶段（${matchState.phaseLabel}），全城设施高阶库存已更新`
          : '昼夜轮转完成，全城 4 大设施货架库存已刷新',
      });
    }
  }

  function serializeFactionOffers(f) {
    const out = {};
    for (const facId of ['blackmarket', 'workshop', 'shop', 'training']) {
      const list = f.facilityOffers?.[facId] || [];
      out[facId] = list.map((o) => {
        const pricing = computeFacilityPricing(f.id, facId, o.baseCostFunds);
        return {
          id: o.id,
          actionId: o.actionId,
          name: o.name,
          desc: o.desc,
          costFunds: pricing.costFunds,
          costEnergy: o.costEnergy,
          stock: o.stock,
          maxStock: o.maxStock,
          tag: o.tag,
          discountTag: pricing.discountTag,
          effect: o.effect,
        };
      });
    }
    return out;
  }

  function createMission(f, kind, existingMissions = []) {
    const usedBuildings = new Set(existingMissions.map((m) => m.targetBuildingId).filter(Boolean));
    const id = `m_${f.id}_${missionSeq++}`;

    if (kind === 'capture_building') {
      const priorityIds = ['b_central_spire', 'b_civic_exchange', 'b_workshop_main', 'b_blackmarket_hub', 'b_suburb_shop_n', 'b_suburb_shop_s', 'b_watchtower_ne', 'b_watchtower_sw'];
      const neutralCandidates = priorityIds
        .map((bid) => buildingState.get(bid))
        .filter((b) => b && b.capturable && b.ownerFactionId === null && !usedBuildings.has(b.id));
      const enemyCandidates = priorityIds
        .map((bid) => buildingState.get(bid))
        .filter((b) => b && b.capturable && b.ownerFactionId !== f.id && !usedBuildings.has(b.id));
      const fallback = [...buildingState.values()].filter((b) => b.capturable && b.ownerFactionId !== f.id);
      const pool = neutralCandidates.length > 0 ? neutralCandidates : (enemyCandidates.length > 0 ? enemyCandidates : fallback);
      const targetB = pool.length > 0 ? pool[Math.floor(stockRng() * pool.length)] : buildingState.get('b_central_spire');
      return {
        id,
        kind: 'capture_building',
        title: `夺取 ${targetB.name}`,
        desc: `派遣代理人进入并占领 ${targetB.name}`,
        targetBuildingId: targetB.id,
        x: targetB.x,
        z: targetB.z,
        progress: 0,
        goal: 1,
        rewardCredits: 180,
        rewardScore: 90,
        completed: false,
      };
    }

    if (kind === 'hold_sector') {
      const holdCandidates = [...buildingState.values()].filter(
        (b) => b.capturable && !usedBuildings.has(b.id) && (b.ownerFactionId === f.id || HIGH_VALUE_TOWER_IDS.has(b.id)),
      );
      const fallback = [...buildingState.values()].filter((b) => b.capturable);
      const pool = holdCandidates.length > 0 ? holdCandidates : fallback;
      const targetB = pool[Math.floor(stockRng() * pool.length)];
      return {
        id,
        kind: 'hold_sector',
        title: `固守 ${targetB.name}`,
        desc: `控制并驻守 ${targetB.name} 累计 30 秒`,
        targetBuildingId: targetB.id,
        x: targetB.x,
        z: targetB.z,
        progress: 0,
        goal: 30,
        rewardCredits: 140,
        rewardScore: 70,
        completed: false,
      };
    }

    if (kind === 'salvage_supply') {
      return {
        id,
        kind: 'salvage_supply',
        title: '战地物资回收',
        desc: '在城市战场上回收 2 份纯能/弹药掉落包',
        targetBuildingId: null,
        x: 0,
        z: 0,
        progress: 0,
        goal: 2,
        rewardCredits: 120,
        rewardScore: 60,
        completed: false,
      };
    }

    return {
      id,
      kind: 'repel_agents',
      title: '击退敌方代理人',
      desc: '在城区交锋中迫使 3 名敌方代理人战败撤退',
      targetBuildingId: null,
      x: 0,
      z: 0,
      progress: 0,
      goal: 3,
      rewardCredits: 160,
      rewardScore: 80,
      completed: false,
    };
  }

  function initFactionMissions(f) {
    const kinds = ['capture_building', 'hold_sector', 'salvage_supply', 'repel_agents'];
    const list = [];
    for (const kind of kinds) {
      list.push(createMission(f, kind, list));
    }
    f.missions = list;
  }

  function completeMissionAndRotate(f, idx) {
    const m = f.missions[idx];
    if (!m || m.completed) return;
    m.completed = true;
    m.progress = m.goal;
    f.credits += m.rewardCredits;
    f.score = Math.round((f.score + m.rewardScore) * 10) / 10;

    pushCustomEvent('missionComplete', null, null, {
      factionId: f.id,
      missionId: m.id,
      kind: m.kind,
      title: m.title,
      targetBuildingId: m.targetBuildingId,
      rewardCredits: m.rewardCredits,
      rewardScore: m.rewardScore,
      effectText: `${f.name} 完成城市任务【${m.title}】(+${m.rewardCredits}资金 / +${m.rewardScore}积分)`,
    });

    const allKinds = ['capture_building', 'hold_sector', 'salvage_supply', 'repel_agents'];
    f.missionKindReadyAt = f.missionKindReadyAt || {};
    // Prevent rapid back-to-back farming of combat/salvage missions so matches pace cleanly over 12-18 min
    if (m.kind === 'repel_agents' || m.kind === 'salvage_supply') {
      f.missionKindReadyAt[m.kind] = simTimeMs + 120000;
    } else {
      f.missionKindReadyAt[m.kind] = simTimeMs + 45000;
    }
    const otherActive = f.missions.filter((_, i) => i !== idx);
    const activeKinds = new Set(otherActive.map((x) => x.kind));
    const hasUnownedCapturable = [...buildingState.values()].some((b) => b.capturable && b.ownerFactionId !== f.id);
    const availableKinds = allKinds.filter((k) => {
      if (k === 'capture_building' && !hasUnownedCapturable) return false;
      return simTimeMs >= (f.missionKindReadyAt[k] || 0);
    });
    const preferredKinds = availableKinds.filter((k) => !activeKinds.has(k));
    const pool = preferredKinds.length > 0
      ? preferredKinds
      : (availableKinds.length > 0 ? availableKinds : (hasUnownedCapturable ? ['capture_building', 'hold_sector'] : ['hold_sector']));
    const nextKind = pool[Math.floor(stockRng() * pool.length)];
    f.missions[idx] = createMission(f, nextKind, otherActive);
  }

  function advanceFactionMission(factionId, kind, delta, matchPredicate = null) {
    const f = factionState.get(factionId);
    if (!f || !f.deployed || !Array.isArray(f.missions)) return;
    for (let i = 0; i < f.missions.length; i++) {
      const m = f.missions[i];
      if (m.completed || m.kind !== kind) continue;
      if (matchPredicate && !matchPredicate(m)) continue;
      m.progress = Math.min(m.goal, Math.round((m.progress + delta) * 10) / 10);
      if (m.progress >= m.goal) {
        completeMissionAndRotate(f, i);
      }
    }
  }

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
        facilityKind: getBuildingFacilityKind(b),
        scoreRate: getBuildingScoreRate(b),
        captureProgress: 0,
        capturingFactionId: null,
      });
    }
  }

  function initFactions() {
    factionState.clear();
    for (const preset of FACTION_PRESETS) {
      const f = {
        id: preset.id,
        name: preset.name,
        colorCss: preset.colorCss,
        colorHex: preset.colorHex,
        isAi: preset.id === 'f2',
        deployed: preset.id === 'f1' || preset.id === 'f2',
        tactic: TACTIC_MODES.HOLD,
        credits: 240,
        pureEnergyReserve: 80,
        score: 0,
        customTactics: [],
        opUpgrades: { move: 0, prepare: 0, guard: 0, retreat: 0 },
        opCooldownReadyAt: { move: 0, prepare: 0, guard: 0, retreat: 0 },
        learnedTactics: ['press', 'hold', 'disengage'],
        facilityOffers: { blackmarket: [], workshop: [], shop: [], training: [] },
        missions: [],
        missionKindReadyAt: {},
        lastAiSpendMs: 0,
      };
      initFactionMissions(f);
      factionState.set(preset.id, f);
    }
    refreshAllFacilityStocks('init');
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

  function createActorDef(factionId, arch, spot, idx, customOpts = {}) {
    const id = customOpts.id || `${factionId}_${arch.id}_${idx + 1}`;
    const level = customOpts.level ?? arch.baseStats.level;
    const maxHp = customOpts.maxHp ?? arch.baseStats.maxHp;
    const name = customOpts.name ?? arch.name;
    metaMap.set(id, {
      id,
      archetypeId: arch.id,
      weaponName: WEAPON_NAME_BY_TYPE[arch.weaponType] || arch.weaponType || '武器',
      weaponType: arch.weaponType,
      factionId,
      level,
      moveTarget: null,
      moveBoostUntil: 0,
      moveBoostMult: 1,
      guarding: false,
      guardPost: null,
      guardFacingDeg: 0,
      guardDefBonus: 0,
      disengaging: false,
      sniperDeckGuardActive: false,
      daySniperBonusActive: false,
      chips: [],
      chipLevel: 0,
      kitCloned: false,
      maxPureEnergy: arch.baseStats.maxPureEnergy,
      zoneId: null,
      effectiveTactic: null,
      lastHitAt: -9999,
      lastHitByFactionId: null,
      lastClashAt: -9999,
      trainingBonus: 0,
      drillCount: 0,
      stimCount: 0,
      clinicAssistedDeployment: -1,
    });
    return {
      id,
      name,
      team: factionId,
      kit: arch.id,
      station: idx,
      maxHp,
      maxBalance: arch.baseStats.maxBalance,
      energy: arch.baseStats.maxPureEnergy,
      ammo: arch.baseStats.maxAmmo,
      attackLevel: level,
      defenseLevel: level,
      resistances: { ...arch.resistances },
      spawn: spot,
      statuses: {},
    };
  }

  function buildActorsForFaction(factionId, formationMode = currentMode) {
    const spots = formationMode === 'city' ? getCityFormation(factionId) : getPlazaFormation(factionId);
    return spots.map((spot, idx) => {
      const arch = ARCHETYPE_BY_ID.get(spot.archetypeId);
      const def = createActorDef(factionId, arch, spot, idx);
      if (formationMode === '5v5' && idx === 1) {
        def.statuses = { focus: 2 };
      }
      return def;
    });
  }

  function getSimContext() {
    const factionTactics = {};
    for (const [fid, f] of factionState.entries()) {
      factionTactics[fid] = f.tactic;
    }
    return {
      mode: currentMode,
      simTimeMs,
      timeOfDay,
      dayNight: computeDayNight(timeOfDay),
      factionTactics,
    };
  }

  function startBattle(formationMode = currentMode, nextSeed = currentSeed) {
    currentSeed = Number.isFinite(Number(nextSeed)) ? (Number(nextSeed) >>> 0) : currentSeed;
    currentMode = formationMode === '5v5' ? '5v5' : 'city';
    tick = 0;
    simTimeMs = 0;
    paused = false;
    timeOfDay = 10.5;
    eventSeq = 1;
    recruitSeq = 1;
    zoneSeq = 1;
    missionSeq = 1;
    stockCycle = 0;
    dominanceRemainMs = null;
    stockRng = CombatMechanics.seeded((currentSeed ^ 0x9e3779b9) >>> 0);
    customEvents.length = 0;
    zoneOverrides.clear();
    zoneClashCounts.clear();
    lastAmbushAlertAt.clear();
    activeZones = [];
    lastAiPulseMs = 0;
    lastFacilityPulseMs = 0;
    lastEconomyPulseMs = 0;
    lastCustomTacticPulseMs = 0;
    lastSalvagePulseMs = 0;
    matchState = {
      status: 'playing',
      winnerFactionId: null,
      targetScore: TARGET_VICTORY_SCORE,
      elapsedSec: 0,
      phase: 1,
      phaseLabel: '早期扩张',
      phaseMultiplier: 1.0,
      dominanceFactionId: null,
      dominanceRemainSec: null,
      dominanceThreshold: DOMINANCE_BUILDING_COUNT,
      reason: null,
      seed: currentSeed,
    };
    metaMap.clear();
    initBuildings();
    initFactions();

    const battleRules = getBattleRules();
    chipRule = CombatMechanics.create({
      data: {
        ...CombatRules,
        rules: { ...CombatRules.rules, ...battleRules },
      },
      random: CombatMechanics.seeded((currentSeed ^ 0x517cc1b7) >>> 0),
      emit(type, actor, target, extra) {
        if (battle) {
          battle.events.push({
            type,
            time: simTimeMs,
            actor: actor?.id ?? null,
            target: target?.id ?? null,
            ...(extra || {}),
          });
        }
      },
    });

    const initialActors = [
      ...buildActorsForFaction('f1', currentMode),
      ...buildActorsForFaction('f2', currentMode),
    ];

    const movementFactory = createCityMovement(metaMap, getRoomModuleAt, getSimContext);

    // Custom VM pipeline:
    // 1. victory: [] prevents combat kernel from freezing when all agents of one faction are temporarily retreated!
    // 2. considerOpponent: uses SHOULD_SCOUT & EFFECTIVE_SIGHT so Day/Night sight, guard range, and non-combat orders work without busy-looping!
    // 3. scan: schedules periodic 150ms wake so out-of-combat movement (moveTarget) promptly detects enemies entering sight!
    const get = (key) => ['get', key];
    const set = (key) => ['set', key];
    const A = get('a');
    const customPipelines = {
      victory: [],
      scan: [
        'FLUSH_DEATHS',
        'RUNNING', ['if', [], [['return']]],
        'ACTORS', ['each', 'a', 'decide'],
        'ACTORS', ['each', 'a', 'observe'],
        ['call', 'victory'],
        'NEXT_SCAN_AT', 'WAKE_AT',
      ],
      considerOpponent: [
        A, get('candidate'), 'MAY_DECLARE', ['if', [
          A, get('candidate'), 'DISTANCE', set('distance'),
          A, get('candidate'), get('distance'), 'RANK_TARGET', set('rank'),
          A, get('candidate'), 'SHOULD_SCOUT', ['if', [
            get('ranking.any'), get('candidate'), get('rank'), get('distance'), 'OFFER_TARGET',
          ], []],
          get('distance'), A, get('candidate'), 'EFFECTIVE_SIGHT', get('arena.reach'), 'MAX', 'GT', 'NOT',
          ['if', [get('ranking.seen'), get('candidate'), get('rank'), get('distance'), 'OFFER_TARGET'], []],
        ], []],
      ],
    };

    battle = Combat.createBattle({
      seed: currentSeed,
      actors: initialActors,
      kits: KERNEL_KITS,
      rules: battleRules,
      tactics: {
        steady: { ...CombatRules.tactics.steady },
        pressure: { ...CombatRules.tactics.pressure },
        withdraw: { ...CombatRules.tactics.withdraw },
      },
      arena: {
        reach: 3.2,
        pickupReach: 4.0,
        sight: currentMode === '5v5' ? 42.0 : 26.0,
        pursuit: 48.0,
        pulseMs: 50,
      },
      words: {
        EFFECTIVE_SIGHT: {
          take: 2,
          gives: 1,
          run: (_, a, cand) => (lastMovementAdapter ? lastMovementAdapter.getEffectiveSight(a, cand) : 26.0),
        },
        SHOULD_SCOUT: {
          take: 2,
          gives: 1,
          run: (_, a, cand) => {
            if (!lastMovementAdapter) return false;
            if (lastMovementAdapter.inReach(a, cand)) return false;
            if (currentMode === '5v5') return true;
            if (lastMovementAdapter.getEffectiveSight(a, cand) <= 0) return false;
            const meta = metaMap.get(a.id);
            if (meta?.moveTarget || meta?.guarding) return false;
            return lastMovementAdapter.distance(a, cand) <= 32.0;
          },
        },
        NEXT_SCAN_AT: {
          take: 0,
          gives: 1,
          run: () => simTimeMs + 150,
        },
        WITHDRAWING: {
          take: 1,
          gives: 1,
          run: (_, a) => {
            const meta = metaMap.get(a.id);
            const eff = meta?.effectiveTactic || factionState.get(a.team)?.tactic || TACTIC_MODES.HOLD;
            return eff === TACTIC_MODES.DISENGAGE || Boolean(meta?.disengaging);
          },
        },
        TACTICAL_EXIT: {
          take: 1,
          gives: 0,
          run: (_, a) => {
            // 「撤离」战术：绝不直接消失或掉落物资！停止新接敌，在 3D 地图上实体拉远脱离交战区
            const meta = metaMap.get(a.id);
            if (meta) {
              meta.disengaging = true;
              meta.guarding = false;
            }
            a.decl = null;
            a.scout = null;
            a.queuedSlot = null;
            if (!a.exchange) a.phase = a.rest ? 'resting' : 'ready';
          },
        },
      },
      pipelines: customPipelines,
      movement(actors, arena, byId) {
        lastMovementAdapter = movementFactory(actors, arena, byId);
        return lastMovementAdapter;
      },
    });
  }

  startBattle(currentMode, currentSeed);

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
      if (targetMeta) {
        targetMeta.lastHitAt = simTimeMs;
        if (metaActor?.factionId) targetMeta.lastHitByFactionId = metaActor.factionId;
      }
    }
    if (ev.type === 'clash') {
      if (metaActor) metaActor.lastClashAt = simTimeMs;
      const targetMeta = ev.target ? metaMap.get(ev.target) : null;
      if (targetMeta) targetMeta.lastClashAt = simTimeMs;
    }
    if (ev.type === 'collect' && metaActor?.factionId) {
      advanceFactionMission(metaActor.factionId, 'salvage_supply', 1);
    }
    if (ev.type === 'retreat' && ev.cause !== 'planned' && metaActor?.factionId) {
      let killerFactionId = metaActor.lastHitByFactionId;
      if (!killerFactionId || killerFactionId === metaActor.factionId) {
        const deployedOpponents = [...factionState.values()].filter(
          (f) => f.deployed && f.id !== metaActor.factionId,
        );
        if (deployedOpponents.length === 1) killerFactionId = deployedOpponents[0].id;
      }
      if (killerFactionId && killerFactionId !== metaActor.factionId) {
        advanceFactionMission(killerFactionId, 'repel_agents', 1);
      }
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
      effectText = '代理人部署';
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
      diceTotal: ev.diceTotal ?? null,
      roll: ev.roll ?? null,
      dmgType: ev.kind ?? null,
      damage: ev.damage ?? ev.overflow ?? null,
      shock: ev.shock ?? ev.lost ?? null,
      crit: Boolean(ev.critical),
      effectText,
      skillName: ev.skill ?? null,
      skillId: ev.skillId ?? null,
      skillType: ev.skillType ?? null,
      tie: ev.type === 'clash' ? !winnerId : false,
      cause: ev.cause ?? null,
      passive: Boolean(ev.passive),
      ...(ev.unopposed !== undefined ? { unopposed: Boolean(ev.unopposed) } : {}),
      ...(ev.reply !== undefined ? { replySkillName: ev.reply ?? null } : {}),
      ...(ev.replySkillId !== undefined ? { replySkillId: ev.replySkillId ?? null } : {}),
      ...(ev.replySkillType !== undefined ? { replySkillType: ev.replySkillType ?? null } : {}),
      ...(ev.leftSkillId !== undefined ? { leftSkillId: ev.leftSkillId ?? null } : {}),
      ...(ev.rightSkillId !== undefined ? { rightSkillId: ev.rightSkillId ?? null } : {}),
      ...(ev.leftLocked !== undefined ? { attackerLocked: Boolean(ev.leftLocked) } : {}),
      ...(ev.rightLocked !== undefined ? { defenderLocked: Boolean(ev.rightLocked) } : {}),
      ...(Array.isArray(ev.leftDice) ? { attackerDice: ev.leftDice } : {}),
      ...(Array.isArray(ev.rightDice) ? { defenderDice: ev.rightDice } : {}),
      ...(ev.die ? { die: ev.die } : {}),
      ...(ev.zones ? { zones: ev.zones } : {}),
      ...(ev.triggeredStagger !== undefined ? { triggeredStagger: Boolean(ev.triggeredStagger) } : {}),
    };
  }

  function getFactionOpCards(f) {
    const cards = {};
    for (const type of [
      OPERATION_CARD_TYPES.MOVE,
      OPERATION_CARD_TYPES.PREPARE,
      OPERATION_CARD_TYPES.GUARD,
      OPERATION_CARD_TYPES.RETREAT,
    ]) {
      const upgradeLvl = f.opUpgrades[type] || 0;
      const maxCooldownMs = Math.max(500, Math.round(BASE_OP_COOLDOWNS_MS[type] * Math.pow(0.82, upgradeLvl)));
      const cooldownMs = Math.max(0, Math.round((f.opCooldownReadyAt[type] || 0) - simTimeMs));
      cards[type] = {
        cooldownMs,
        maxCooldownMs,
        level: 1 + upgradeLvl,
        ready: cooldownMs <= 0,
      };
    }
    return cards;
  }

  function syncGuardModifiers(snap) {
    const dn = computeDayNight(timeOfDay);
    const aliveActors = snap.actors.filter((ra) => !ra.retreated && ra.hp > 0);
    const aliveByFaction = new Map();
    for (const ra of aliveActors) {
      if (!aliveByFaction.has(ra.team)) aliveByFaction.set(ra.team, []);
      aliveByFaction.get(ra.team).push(ra);
    }

    for (const ra of snap.actors) {
      const a = battle.getActor(ra.id);
      const meta = metaMap.get(ra.id);
      const f = factionState.get(ra.team);
      if (!a || !meta || !f) continue;

      const mod = !ra.retreated && ra.hp > 0
        ? getRoomModuleAt(a.body.buildingId, a.body.floorIndex, a.body.x, a.body.z)
        : null;
      const onSniperDeck = mod === MODULE_TYPES.ROOM_SNIPER_DECK;

      // Day tactical shift: sniper deck grants +1 attackLevel during Daytime
      const wantDaySniper = onSniperDeck && dn.phase === 'day' && !ra.retreated && ra.hp > 0;
      if (wantDaySniper && !meta.daySniperBonusActive) {
        a.attackLevel += 1;
        meta.daySniperBonusActive = true;
      } else if (!wantDaySniper && meta.daySniperBonusActive) {
        a.attackLevel = Math.max(1, a.attackLevel - 1);
        meta.daySniperBonusActive = false;
      }

      if (meta.guarding && !ra.retreated && ra.hp > 0) {
        if (onSniperDeck && !meta.sniperDeckGuardActive) {
          a.attackLevel += 2;
          meta.sniperDeckGuardActive = true;
        } else if (!onSniperDeck && meta.sniperDeckGuardActive) {
          a.attackLevel = Math.max(1, a.attackLevel - 2);
          meta.sniperDeckGuardActive = false;
        }

        const guardUpgrade = f.opUpgrades[OPERATION_CARD_TYPES.GUARD] || 0;
        const desiredDefBonus = 1 + guardUpgrade;
        if (meta.guardDefBonus !== desiredDefBonus) {
          a.defenseLevel += desiredDefBonus - (meta.guardDefBonus || 0);
          meta.guardDefBonus = desiredDefBonus;
        }

        // Solid all-around fortification defense bonus (no artificial directional cone)
        const penalty = 0.24 + guardUpgrade * 0.05;
        a.incoming = { defender: [{ penalty }] };
        // Guard nearby allies (within 10m or same building/floor)
        const allies = aliveByFaction.get(ra.team) || [];
        a.guardFor = allies
          .filter((al) => al.id === ra.id
            || (al.position.buildingId && al.position.buildingId === a.body.buildingId && al.position.floorIndex === a.body.floorIndex)
            || hypot3D(a.body, al.position) <= 10.0)
          .map((al) => al.id);
      } else {
        if (meta.sniperDeckGuardActive) {
          a.attackLevel = Math.max(1, a.attackLevel - 2);
          meta.sniperDeckGuardActive = false;
        }
        if (meta.guardDefBonus) {
          a.defenseLevel = Math.max(1, a.defenseLevel - meta.guardDefBonus);
          meta.guardDefBonus = 0;
        }
        if (a.incoming && a.incoming.defender) {
          delete a.incoming.defender;
        }
        if (a.guardFor.length > 0) a.guardFor = [];
      }
    }
  }

  function processFacilities(dtSec) {
    const snap = battle.snapshot();
    syncGuardModifiers(snap);

    for (const bState of buildingState.values()) {
      bState.capturingFactionId = null;
    }

    const controlContenders = new Map(); // buildingId -> Set(factionId)
    const occupantsByBuilding = new Map(); // buildingId -> Array<snapActor>

    for (const snapActor of snap.actors) {
      if (snapActor.retreated || snapActor.hp <= 0) continue;
      const bId = snapActor.position?.buildingId;
      if (bId) {
        if (!occupantsByBuilding.has(bId)) occupantsByBuilding.set(bId, []);
        occupantsByBuilding.get(bId).push(snapActor);
      }

      if (snapActor.inCombat) continue;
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
          const maxE = meta.maxPureEnergy ?? 100;
          a.energy = Math.min(maxE, a.energy + 6 * dtSec);
          break;
        }
        case MODULE_TYPES.ROOM_TRAINING: {
          if (meta.trainingBonus < 3) {
            meta.trainingProgress = (meta.trainingProgress || 0) + dtSec;
            if (meta.trainingProgress >= 3.0) {
              meta.trainingProgress = 0;
              meta.trainingBonus += 1;
              meta.level += 1;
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

      // Capturable buildings without a dedicated ROOM_CONTROL (e.g., training dojos, suburb shops) can be captured from any interior room
      if (bState.capturable && !bState.facilities.includes(MODULE_TYPES.ROOM_CONTROL)) {
        if (!controlContenders.has(bState.id)) controlContenders.set(bState.id, new Set());
        controlContenders.get(bState.id).add(a.team);
      }
    }

    // Training Ambush Alert: enemy enters a ROOM_TRAINING building owned by faction F while F has an agent inside (throttled per 10s)
    for (const [bId, occupants] of occupantsByBuilding.entries()) {
      const bState = buildingState.get(bId);
      if (!bState || !bState.ownerFactionId) continue;
      if (!bState.facilities.includes(MODULE_TYPES.ROOM_TRAINING)) continue;
      const ownerAgent = occupants.find((o) => o.team === bState.ownerFactionId);
      const intruder = occupants.find((o) => o.team !== bState.ownerFactionId);
      if (ownerAgent && intruder) {
        const lastAlert = lastAmbushAlertAt.get(bId) ?? -99999;
        if (simTimeMs - lastAlert >= 10000) {
          lastAmbushAlertAt.set(bId, simTimeMs);
          pushCustomEvent('ambushAlert', intruder.id, ownerAgent.id, {
            factionId: bState.ownerFactionId,
            intruderFactionId: intruder.team,
            buildingId: bId,
            buildingName: bState.name,
            effectText: `警报：敌方代理人突入 ${bState.name} 训练场！`,
          });
        }
      }
    }

    // Capture progress update
    for (const [bId, factionsPresent] of controlContenders.entries()) {
      if (factionsPresent.size !== 1) continue; // contested
      const [factionId] = factionsPresent;
      const bState = buildingState.get(bId);
      if (!bState || bState.ownerFactionId === factionId) continue;
      bState.capturingFactionId = factionId;
      bState.captureProgress = Math.min(100, Math.round((bState.captureProgress + 25 * dtSec) * 10) / 10);
      if (bState.captureProgress >= 100) {
        bState.ownerFactionId = factionId;
        bState.captureProgress = 0;
        bState.capturingFactionId = null;
        const f = factionState.get(factionId);
        pushCustomEvent('capture', null, null, {
          factionId,
          buildingId: bId,
          effectText: `${f?.name || factionId} 占领 ${bState.name}`,
        });
        advanceFactionMission(factionId, 'capture_building', 1, (m) => m.targetBuildingId === bId);
      }
    }

    // Update hold_sector missions (owning OR guarding/occupying target building advances timer)
    for (const f of factionState.values()) {
      if (!f.deployed || !Array.isArray(f.missions)) continue;
      for (let i = 0; i < f.missions.length; i++) {
        const m = f.missions[i];
        if (m.completed || m.kind !== 'hold_sector' || !m.targetBuildingId) continue;
        const tb = buildingState.get(m.targetBuildingId);
        if (!tb) continue;
        const occupants = occupantsByBuilding.get(tb.id) || [];
        const hasFriendlyInside = occupants.some((o) => o.team === f.id);
        const hasFriendlyGuardNear = snap.actors.some((a) => {
          if (a.team !== f.id || a.retreated || a.hp <= 0) return false;
          const am = metaMap.get(a.id);
          return Boolean(am?.guarding) && hypotXZ(a.position, tb) <= Math.max(tb.width, tb.depth) * 0.8 + 8;
        });
        if ((hasFriendlyInside && tb.ownerFactionId === f.id) || hasFriendlyGuardNear) {
          m.progress = Math.min(m.goal, Math.round((m.progress + dtSec) * 10) / 10);
          if (m.progress >= m.goal) {
            completeMissionAndRotate(f, i);
          }
        }
      }
    }
  }

  function processAutoSalvage() {
    const snap = battle.snapshot();
    const uncollected = snap.drops.filter((d) => !d.collected);
    if (uncollected.length === 0) return;

    const freeAgents = snap.actors.filter(
      (a) => !a.retreated && a.hp > 0 && !a.inCombat && a.exchange === null,
    );
    if (freeAgents.length === 0) return;

    for (const drop of uncollected) {
      const dp = drop.position || { x: drop.x ?? 0, y: drop.y ?? SIM_CONFIG.SIDEWALK_Y, z: drop.z ?? 0, floorIndex: drop.floorIndex ?? 0 };
      const dropFloor = dp.floorIndex ?? 0;
      for (const a of freeAgents) {
        if ((a.position?.floorIndex ?? 0) !== dropFloor) continue;
        if (hypotXZ(a.position, dp) <= 2.4 && Math.abs((a.position.y ?? 0) - (dp.y ?? 0)) <= 1.8) {
          if (battle.collect(a.id, drop.id)) {
            const gainedEnergy = Math.round((drop.energy || 0) * (drop.team === a.team ? 1 : SIM_CONFIG.PURE_ENERGY_SALVAGE_RATIO) * 10) / 10;
            pushCustomEvent('salvage', a.id, null, {
              factionId: a.team,
              dropId: drop.id,
              pureEnergy: gainedEnergy,
              ammo: Math.round(drop.ammo || 0),
              effectText: `自动回收 纯能+${gainedEnergy} 弹药+${Math.round(drop.ammo || 0)}`,
            });
            break;
          }
        }
      }
    }
  }

  function processEconomyPulse() {
    const snap = battle.snapshot();
    const dn = computeDayNight(timeOfDay);
    const phaseMult = matchState.phaseMultiplier || 1.0;

    for (const bState of buildingState.values()) {
      if (!bState.ownerFactionId) continue;
      const f = factionState.get(bState.ownerFactionId);
      if (!f || !f.deployed) continue;

      // Score accumulation scaled by escalation phase multiplier
      const scoreGain = bState.scoreRate * phaseMult;
      f.score = Math.round((f.score + scoreGain) * 10) / 10;

      // Building category & facility yields
      if (HQ_BUILDING_IDS.has(bState.id) || !bState.capturable) {
        f.credits += 20;
        // Clinic support at HQ accelerates retreated redeploy by 1500ms
        for (const ra of snap.actors) {
          if (ra.team !== f.id || !ra.retreated) continue;
          const ally = battle.getActor(ra.id);
          if (ally && ally.returnAt > simTimeMs + 100) {
            ally.returnAt = Math.max(simTimeMs + 100, ally.returnAt - 1500);
          }
        }
        continue;
      }

      if (HIGH_VALUE_TOWER_IDS.has(bState.id)) {
        f.credits += 28;
        if (bState.facilities.includes(MODULE_TYPES.ROOM_CLINIC)) {
          for (const ra of snap.actors) {
            if (ra.team !== f.id || !ra.retreated) continue;
            const ally = battle.getActor(ra.id);
            if (ally && ally.returnAt > simTimeMs + 100) {
              ally.returnAt = Math.max(simTimeMs + 100, ally.returnAt - 1500);
            }
          }
        }
        continue;
      }

      // Standard capturable buildings: facility-specific yields
      for (const facility of bState.facilities) {
        switch (facility) {
          case MODULE_TYPES.ROOM_SHOP:
            f.credits += 22;
            break;
          case MODULE_TYPES.ROOM_BLACKMARKET:
            f.pureEnergyReserve += 14;
            break;
          case MODULE_TYPES.ROOM_WORKSHOP: {
            // Day tactical shift: Workshop yields +25% credits during Day
            const workshopCredits = dn.phase === 'day' ? Math.round(10 * 1.25) : 10;
            f.credits += workshopCredits;
            for (const ra of snap.actors) {
              if (ra.team !== f.id || ra.retreated || ra.hp <= 0) continue;
              const a = battle.getActor(ra.id);
              const meta = metaMap.get(ra.id);
              const arch = meta ? ARCHETYPE_BY_ID.get(meta.archetypeId) : null;
              if (a && arch?.usesAmmo) {
                a.ammo = Math.min(arch.baseStats.maxAmmo, a.ammo + 3);
              }
            }
            break;
          }
          case MODULE_TYPES.ROOM_CLINIC:
            for (const ra of snap.actors) {
              if (ra.team !== f.id || !ra.retreated) continue;
              const ally = battle.getActor(ra.id);
              if (ally && ally.returnAt > simTimeMs + 100) {
                ally.returnAt = Math.max(simTimeMs + 100, ally.returnAt - 1500);
              }
            }
            break;
        }
      }
    }
  }

  function resolveZoneLabel(cx, cz) {
    if (Math.hypot(cx, cz) < 18) return '中央广场交战区';
    let bestB = null;
    let bestBDist = Infinity;
    for (const b of CITY_MAP_BLUEPRINT.buildings) {
      const d = Math.hypot(cx - b.x, cz - b.z);
      if (d < bestBDist) {
        bestBDist = d;
        bestB = b;
      }
    }
    if (bestB && bestBDist <= 24) return `${bestB.name}交战区`;
    let bestZ = CITY_MAP_BLUEPRINT.zones[0];
    let bestZDist = Infinity;
    for (const z of CITY_MAP_BLUEPRINT.zones) {
      const d = Math.hypot(cx - z.x, cz - z.z);
      if (d < bestZDist) {
        bestZDist = d;
        bestZ = z;
      }
    }
    return `${bestZ?.label || '城区'}交战区`;
  }

  function updateEngagementZones(newCombatEvents = []) {
    const snap = battle.snapshot();
    const engaged = snap.actors.filter(
      (a) => !a.retreated && a.hp > 0 && (a.inCombat || a.exchange !== null || a.declaredTarget !== null),
    );

    for (const meta of metaMap.values()) {
      meta.zoneId = null;
      meta.effectiveTactic = factionState.get(meta.factionId)?.tactic ?? TACTIC_MODES.HOLD;
    }

    if (engaged.length === 0) {
      activeZones = [];
      return;
    }

    const visited = new Set();
    const components = [];

    for (const root of engaged) {
      if (visited.has(root.id)) continue;
      const comp = [];
      const queue = [root];
      visited.add(root.id);
      while (queue.length > 0) {
        const cur = queue.shift();
        comp.push(cur);
        for (const other of engaged) {
          if (visited.has(other.id)) continue;
          const sameExchange = cur.exchange !== null && cur.exchange === other.exchange;
          const targeting = cur.declaredTarget === other.id || other.declaredTarget === cur.id;
          if (sameExchange || targeting || hypot3D(cur.position, other.position) < 18.0) {
            visited.add(other.id);
            queue.push(other);
          }
        }
      }
      components.push(comp);
    }

    const usedPrevIds = new Set();
    const nextZones = [];
    const exchanges = battle.getExchanges();

    for (const comp of components) {
      const cx = comp.reduce((s, a) => s + (a.position.x ?? 0), 0) / comp.length;
      const cz = comp.reduce((s, a) => s + (a.position.z ?? 0), 0) / comp.length;
      const compIds = new Set(comp.map((a) => a.id));

      let matchedPrev = null;
      for (const prev of activeZones) {
        if (usedPrevIds.has(prev.id)) continue;
        const sharesMember = [...prev.allyIds, ...prev.enemyIds].some((id) => compIds.has(id));
        const closeCenter = Math.hypot(cx - prev.x, cz - prev.z) < 22.0;
        if (sharesMember || closeCenter) {
          matchedPrev = prev;
          break;
        }
      }

      const zoneId = matchedPrev ? matchedPrev.id : `zone_${zoneSeq++}`;
      if (matchedPrev) usedPrevIds.add(matchedPrev.id);

      let clashCount = zoneClashCounts.get(zoneId) || 0;
      for (const ev of newCombatEvents) {
        if (ev.type === 'clash' && (compIds.has(ev.actor) || compIds.has(ev.target))) {
          clashCount += 1;
        }
      }
      if (clashCount === 0) {
        const activeClashEx = exchanges.filter((ex) => ex.paired && (compIds.has(ex.source.id) || compIds.has(ex.target.id)));
        if (activeClashEx.length > 0) clashCount = activeClashEx.length;
      }
      zoneClashCounts.set(zoneId, clashCount);

      let maxR = 0;
      for (const a of comp) {
        const d = Math.hypot((a.position.x ?? 0) - cx, (a.position.z ?? 0) - cz);
        if (d > maxR) maxR = d;
      }

      const factionIdsInZone = [...new Set(comp.map((a) => a.team))];
      const primaryFaction = factionIdsInZone.includes('f1') ? 'f1' : factionIdsInZone[0];
      const allyIds = comp.filter((a) => a.team === primaryFaction).map((a) => a.id);
      const enemyIds = comp.filter((a) => a.team !== primaryFaction).map((a) => a.id);

      const overrideMap = zoneOverrides.get(zoneId);
      const tacticsByFaction = {};
      for (const fid of factionIdsInZone) {
        const f = factionState.get(fid);
        tacticsByFaction[fid] = overrideMap?.get(fid) ?? f?.tactic ?? TACTIC_MODES.HOLD;
      }

      for (const a of comp) {
        const meta = metaMap.get(a.id);
        const actorObj = battle.getActor(a.id);
        const effTactic = tacticsByFaction[a.team] || TACTIC_MODES.HOLD;
        if (meta) {
          meta.zoneId = zoneId;
          meta.effectiveTactic = effTactic;
        }
        if (actorObj) {
          if (effTactic === TACTIC_MODES.DISENGAGE) {
            if (!a.retreated && a.hp > 0) {
              if (meta) {
                meta.disengaging = true;
                meta.guarding = false;
              }
              if (!a.exchange) {
                actorObj.decl = null;
                actorObj.scout = null;
              }
            }
          } else if (effTactic === TACTIC_MODES.PRESS || effTactic === 'flank_burst' || effTactic === 'residual_ammo_press') {
            if (meta) meta.disengaging = false;
            actorObj.nextDeclareFactor = Math.min(actorObj.nextDeclareFactor, effTactic === 'flank_burst' ? 0.80 : 0.86);
            actorObj.nextWaitFactor = Math.min(actorObj.nextWaitFactor, effTactic === 'residual_ammo_press' ? 0.86 : 0.92);
          } else if (meta) {
            meta.disengaging = false;
          }
        }
      }

      nextZones.push({
        id: zoneId,
        code: `Z${zoneId.replace(/^zone_/, '')}`,
        label: resolveZoneLabel(cx, cz),
        x: Math.round(cx * 10) / 10,
        z: Math.round(cz * 10) / 10,
        radius: Math.max(8, Math.round((maxR + 4) * 10) / 10),
        tactic: tacticsByFaction[primaryFaction] || TACTIC_MODES.HOLD,
        tacticsByFaction,
        allyIds,
        enemyIds,
        clashCount,
      });
    }

    activeZones = nextZones;
  }

  function evaluateCustomTactics() {
    const snap = battle.snapshot();
    for (const f of factionState.values()) {
      if (!f.deployed || f.customTactics.length === 0) continue;
      const myActors = snap.actors.filter((a) => a.team === f.id);
      const onFieldAllies = myActors.filter((a) => !a.retreated && a.hp > 0);
      const enemies = snap.actors.filter((a) => a.team !== f.id && !a.retreated && a.hp > 0);

      for (const rule of f.customTactics) {
        if (!rule.enabled) continue;
        if (simTimeMs - (rule.lastFiredAt ?? -99999) < 2500) continue;

        let matched = false;
        let matchedAlly = null;
        let matchedEnemy = null;
        let matchedZone = null;

        switch (rule.condition) {
          case 'hp_low': {
            const ratio = (rule.threshold ?? 35) / 100;
            matchedAlly = onFieldAllies.find((a) => a.hp / a.maxHp < ratio) || null;
            matched = Boolean(matchedAlly);
            break;
          }
          case 'balance_low': {
            const ratio = (rule.threshold ?? 30) / 100;
            matchedAlly = onFieldAllies.find((a) => a.balance / a.maxBalance < ratio) || null;
            matched = Boolean(matchedAlly);
            break;
          }
          case 'enemy_no_ammo': {
            matchedEnemy = enemies.find((e) => {
              const meta = metaMap.get(e.id);
              const arch = meta ? ARCHETYPE_BY_ID.get(meta.archetypeId) : null;
              return arch?.usesAmmo && e.ammo <= 0;
            }) || null;
            matched = Boolean(matchedEnemy);
            break;
          }
          case 'flank_2v1': {
            matchedZone = activeZones.find((z) => {
              const allyCnt = onFieldAllies.filter((a) => z.allyIds.includes(a.id) || z.enemyIds.includes(a.id)).length;
              const enemyCnt = enemies.filter((e) => z.allyIds.includes(e.id) || z.enemyIds.includes(e.id)).length;
              return allyCnt >= 2 && enemyCnt === 1;
            }) || null;
            matched = Boolean(matchedZone);
            break;
          }
          case 'enemy_broken':
          case 'enemy_staggered': {
            matchedEnemy = enemies.find((e) => e.broken && e.inCombat) || enemies.find((e) => e.broken) || null;
            matched = Boolean(matchedEnemy);
            break;
          }
          case 'energy_high':
          case 'pure_energy_high': {
            const ratio = (rule.threshold ?? 70) / 100;
            matchedAlly = onFieldAllies.find((a) => {
              const meta = metaMap.get(a.id);
              const maxE = meta?.maxPureEnergy || 100;
              return a.energy / maxE >= ratio;
            }) || null;
            matched = Boolean(matchedAlly);
            break;
          }
        }

        if (!matched) continue;

        if (!matchedZone && matchedAlly) {
          const m = metaMap.get(matchedAlly.id);
          if (m?.zoneId) matchedZone = activeZones.find((z) => z.id === m.zoneId) || null;
        }

        let executed = false;
        switch (rule.action) {
          case 'disengage':
          case 'retreat_medical': {
            if (rule.action === 'disengage') {
              if (matchedZone) {
                setZoneTactic(f.id, { zoneId: matchedZone.id, tactic: TACTIC_MODES.DISENGAGE });
                executed = true;
              } else if (matchedAlly) {
                const m = metaMap.get(matchedAlly.id);
                const ao = battle.getActor(matchedAlly.id);
                if (m) m.disengaging = true;
                if (ao && !ao.exchange) {
                  ao.decl = null;
                  ao.scout = null;
                }
                executed = true;
              }
            } else {
              if (matchedZone) {
                setZoneTactic(f.id, { zoneId: matchedZone.id, tactic: TACTIC_MODES.DISENGAGE });
                executed = true;
              } else if (matchedAlly && !matchedAlly.inCombat && !matchedAlly.exchange && battle.withdraw(matchedAlly.id, true)) {
                executed = true;
              }
              for (const ra of myActors) {
                if (ra.retreated && battle.treat(ra.id)) {
                  executed = true;
                  break;
                }
              }
            }
            break;
          }
          case 'press':
          case 'focus_fire':
          case 'flank_burst':
          case 'residual_ammo_press': {
            const targetTactic = (rule.action === 'flank_burst' || rule.action === 'residual_ammo_press')
              ? rule.action
              : TACTIC_MODES.PRESS;
            if (matchedZone) {
              setZoneTactic(f.id, { zoneId: matchedZone.id, tactic: targetTactic });
            } else {
              setTactic(f.id, targetTactic);
            }
            const striker = onFieldAllies.find((a) => a.inCombat && a.queuedSlot === null && (a.canUse[1] || a.canUse[0]));
            if (striker) {
              battle.useSlot(striker.id, striker.canUse[1] ? 1 : 0);
            }
            executed = true;
            break;
          }
          case 'hold':
          case 'fortress_counter': {
            const targetTactic = rule.action === 'fortress_counter' ? 'fortress_counter' : TACTIC_MODES.HOLD;
            if (matchedZone) {
              setZoneTactic(f.id, { zoneId: matchedZone.id, tactic: targetTactic });
            } else {
              setTactic(f.id, targetTactic);
            }
            executed = true;
            break;
          }
          case 'cast_skill':
          case 'cast_finisher':
          case 'use_tactical': {
            const candidates = onFieldAllies.filter((a) => a.inCombat && a.queuedSlot === null);
            for (const c of candidates) {
              if (c.canUse[1] && battle.useSlot(c.id, 1)) {
                matchedAlly = c;
                executed = true;
                break;
              }
              if (c.canUse[0] && battle.useSlot(c.id, 0)) {
                matchedAlly = c;
                executed = true;
                break;
              }
            }
            break;
          }
          case 'cast_prepare':
          case 'cast_guard': {
            const idleAlly = onFieldAllies.find((a) => !a.inCombat && a.exchange === null && a.declaredTarget === null);
            if (idleAlly) {
              const card = rule.action === 'cast_guard' ? OPERATION_CARD_TYPES.GUARD : OPERATION_CARD_TYPES.PREPARE;
              const res = castOperation(f.id, { cardType: card, agentIds: [idleAlly.id] });
              executed = res.ok;
            }
            break;
          }
        }

        if (executed) {
          rule.lastFiredAt = simTimeMs;
          pushCustomEvent('customTactic', matchedAlly?.id ?? null, matchedEnemy?.id ?? null, {
            factionId: f.id,
            ruleId: rule.id,
            condition: rule.condition,
            action: rule.action,
            effectText: `战术编程触发：${rule.condition} → ${rule.action}`,
          });
        }
      }
    }
  }

  function evaluateVictory(dtMs) {
    if (matchState.status === 'victory') return;

    const ownedCounts = new Map();
    for (const b of buildingState.values()) {
      if (b.ownerFactionId) {
        ownedCounts.set(b.ownerFactionId, (ownedCounts.get(b.ownerFactionId) || 0) + 1);
      }
    }

    const deployedFactions = [...factionState.values()].filter((f) => f.deployed);

    // 1. Score victory (TARGET_VICTORY_SCORE = 1000)
    for (const f of deployedFactions) {
      if (f.score >= TARGET_VICTORY_SCORE) {
        matchState = {
          ...matchState,
          status: 'victory',
          winnerFactionId: f.id,
          elapsedSec: Math.round((simTimeMs / 1000) * 10) / 10,
          reason: `占领积分达到 ${TARGET_VICTORY_SCORE}`,
        };
        pushCustomEvent('matchVictory', null, null, {
          factionId: f.id,
          reason: matchState.reason,
          effectText: `${f.name} 胜利：${matchState.reason}`,
        });
        return;
      }
    }

    // 2. Dominance Countdown: holding >= 8 buildings simultaneously for 45s wins cleanly
    const domFaction = deployedFactions.find((f) => (ownedCounts.get(f.id) || 0) >= DOMINANCE_BUILDING_COUNT) || null;
    if (domFaction) {
      if (matchState.dominanceFactionId !== domFaction.id) {
        matchState.dominanceFactionId = domFaction.id;
        dominanceRemainMs = DOMINANCE_HOLD_MS;
        matchState.dominanceRemainSec = Math.round((dominanceRemainMs / 1000) * 10) / 10;
        pushCustomEvent('dominanceStart', null, null, {
          factionId: domFaction.id,
          buildingsOwned: ownedCounts.get(domFaction.id),
          dominanceRemainSec: matchState.dominanceRemainSec,
          effectText: `${domFaction.name} 控制 ${ownedCounts.get(domFaction.id)} 栋建筑，启动 45s 绝对控场倒计时！`,
        });
      } else {
        dominanceRemainMs = Math.max(0, (dominanceRemainMs ?? DOMINANCE_HOLD_MS) - dtMs);
        matchState.dominanceRemainSec = Math.round((dominanceRemainMs / 1000) * 10) / 10;
        if (dominanceRemainMs <= 0) {
          matchState = {
            ...matchState,
            status: 'victory',
            winnerFactionId: domFaction.id,
            dominanceRemainSec: 0,
            elapsedSec: Math.round((simTimeMs / 1000) * 10) / 10,
            reason: `绝对控场：持续控制 ${DOMINANCE_BUILDING_COUNT} 栋以上建筑 45 秒`,
          };
          pushCustomEvent('matchVictory', null, null, {
            factionId: domFaction.id,
            reason: matchState.reason,
            effectText: `${domFaction.name} 胜利：${matchState.reason}`,
          });
          return;
        }
      }
    } else if (matchState.dominanceFactionId !== null) {
      matchState.dominanceFactionId = null;
      dominanceRemainMs = null;
      matchState.dominanceRemainSec = null;
    }

    // NOTE: Intentionally NO wipe-out victory when agents are temporarily retreated waiting for redeploy!
  }

  function findTargetRoomInBuilding(bId, preferredModules) {
    const b = BUILDING_BY_ID.get(bId);
    if (!b) return null;
    for (const wanted of preferredModules) {
      for (let fi = 0; fi < b.floors.length; fi++) {
        const rooms = b.floors[fi].rooms || [];
        const ri = rooms.indexOf(wanted);
        if (ri !== -1) {
          const c = getRoomWorldCenter(b, fi, ri);
          return { buildingId: b.id, floorIndex: fi, roomIdx: ri, x: c.x, z: c.z };
        }
      }
    }
    const c = getRoomWorldCenter(b, 0, 0);
    return { buildingId: b.id, floorIndex: 0, roomIdx: 0, x: c.x, z: c.z };
  }

  function runAiEconomy(f, myAgents) {
    if (currentMode !== 'city') return;
    if (simTimeMs - (f.lastAiSpendMs || 0) < 3200) return;
    f.lastAiSpendMs = simTimeMs;

    const alive = myAgents.filter((a) => !a.retreated && a.hp > 0);
    const retreated = myAgents.filter((a) => a.retreated);

    // 1. Emergency ammo resupply for firearm agents
    const lowAmmo = alive.some((a) => {
      const m = metaMap.get(a.id);
      const arch = m ? ARCHETYPE_BY_ID.get(m.archetypeId) : null;
      return arch?.usesAmmo && a.ammo <= 4;
    });
    if (lowAmmo && f.credits >= 60) {
      const res = useFacility(f.id, 'workshop', 'resupply_ammo');
      if (res.ok) return;
    }

    // 2. Medkit if multiple allies injured or retreated
    if ((retreated.length >= 2 || alive.filter((a) => a.hp / a.maxHp < 0.5).length >= 2) && f.credits >= 90) {
      const res = useFacility(f.id, 'shop', 'field_medkit');
      if (res.ok) return;
    }

    // 3. Gradually recruit reinforcements scaling with phase (Phase 1: 9, Phase 2: 12, Phase 3: 15)
    const desiredSquad = Math.min(15, 6 + matchState.phase * 3);
    if (myAgents.length < desiredSquad) {
      const bmRecruit = (f.facilityOffers.blackmarket || []).find((o) => o.effect === 'recruit' && o.stock > 0);
      if (bmRecruit && f.credits >= 155 && f.pureEnergyReserve >= bmRecruit.costEnergy) {
        const res = useFacility(f.id, 'blackmarket', bmRecruit.id);
        if (res.ok) return;
      }
      const trainee = (f.facilityOffers.training || []).find((o) => o.actionId === 'recruit_trainee' && o.stock > 0);
      if (trainee && f.credits >= 100) {
        const res = useFacility(f.id, 'training', trainee.id);
        if (res.ok) return;
      }
    }

    // 4. Install Light-Point Chips onto eligible on-field agents
    const chipCandidate = alive.find((a) => (metaMap.get(a.id)?.chips?.length || 0) < MAX_CHIPS_PER_AGENT);
    if (chipCandidate && f.credits >= 165 && f.pureEnergyReserve >= 20) {
      const chipOffer = (f.facilityOffers.workshop || []).find((o) => o.effect === 'chip' && o.stock > 0);
      if (chipOffer) {
        const res = useFacility(f.id, 'workshop', chipOffer.id, { agentId: chipCandidate.id });
        if (res.ok) return;
      }
    }

    // 5. Buy pure energy if low
    if (f.pureEnergyReserve < 30 && f.credits >= 80) {
      const res = useFacility(f.id, 'blackmarket', 'buy_energy');
      if (res.ok) return;
    }

    // 6. Upgrade Operations Cards or Squad Drill
    if (f.credits >= 145) {
      const opOffer = (f.facilityOffers.shop || []).find((o) => o.effect === 'upgradeOp' && o.stock > 0);
      if (opOffer) {
        const res = useFacility(f.id, 'shop', opOffer.id);
        if (res.ok) return;
      }
      const drillRes = useFacility(f.id, 'training', 'drill_squad');
      if (drillRes.ok) return;
    }
  }

  function runAi() {
    const snap = battle.snapshot();
    const dn = computeDayNight(timeOfDay);

    for (const f of factionState.values()) {
      if (!f.deployed || !f.isAi) continue;
      const myAgents = snap.actors.filter((a) => a.team === f.id);
      const enemies = snap.actors.filter((a) => a.team !== f.id && !a.retreated && a.hp > 0);

      // Spend economy strategically in city mode
      runAiEconomy(f, myAgents);

      // Build distance-aware prioritized multi-front capture/defense objectives in city mode
      const objectiveBuildings = [];
      if (currentMode === 'city') {
        const preset = FACTION_BY_ID.get(f.id) || FACTION_PRESETS[0];
        const aliveForCentroid = myAgents.filter((a) => !a.retreated && a.hp > 0);
        const refX = aliveForCentroid.length > 0
          ? aliveForCentroid.reduce((s, a) => s + a.position.x, 0) / aliveForCentroid.length
          : preset.spawnX;
        const refZ = aliveForCentroid.length > 0
          ? aliveForCentroid.reduce((s, a) => s + a.position.z, 0) / aliveForCentroid.length
          : preset.spawnZ;

        for (const b of buildingState.values()) {
          if (!b.capturable) continue;
          let prio = 0;
          if (b.ownerFactionId !== f.id) {
            prio = HIGH_VALUE_TOWER_IDS.has(b.id) ? 105
              : (b.id === 'b_workshop_main' || b.id === 'b_blackmarket_hub') ? 88
                : 68;
            if (b.ownerFactionId === null) prio += 10;
          } else if (b.capturingFactionId && b.capturingFactionId !== f.id) {
            prio = 102;
          }
          if (prio > 0) {
            const isMissionTarget = (f.missions || []).some(
              (m) => !m.completed && m.kind === 'capture_building' && m.targetBuildingId === b.id,
            );
            if (isMissionTarget) prio += 22;
            const dist = Math.hypot(b.x - refX, b.z - refZ);
            objectiveBuildings.push({ b, prio: prio - dist * 0.75 });
          }
        }
        objectiveBuildings.sort((a, b) => b.prio - a.prio);
      }

      const idleNonCombat = [];
      let guardingCount = 0;
      for (const a of myAgents) {
        if (a.retreated) {
          if (simTimeMs >= a.returnAt) {
            battle.redeploy(a.id);
          }
          continue;
        }
        if (a.hp <= 0) continue;

        const meta = metaMap.get(a.id);
        if (meta?.guarding) guardingCount++;

        // Combat micro: cast hand skills
        if (a.inCombat && a.queuedSlot === null) {
          if (a.canUse[1]) battle.useSlot(a.id, 1);
          else if (a.canUse[0]) battle.useSlot(a.id, 0);
          continue;
        }

        // Out-of-combat critically low HP -> planned retreat (zero loss, 8s redeploy)
        if (!a.inCombat && a.exchange === null && a.declaredTarget === null && a.hp / a.maxHp < 0.28) {
          const retRes = castOperation(f.id, { cardType: OPERATION_CARD_TYPES.RETREAT, agentIds: [a.id] });
          if (retRes.ok) continue;
        }

        if (!a.inCombat && a.exchange === null && a.declaredTarget === null) {
          idleNonCombat.push(a);
        }
      }

      if (currentMode === 'city' && idleNonCombat.length > 0) {
        // Opportunistic Prepare card before pushing towers or during night
        const needPrep = idleNonCombat.filter((a) => {
          const ao = battle.getActor(a.id);
          return ao && (ao.preparedUntil ?? 0) <= simTimeMs + 1000;
        });
        if (needPrep.length >= 2 && (dn.isNight || objectiveBuildings.length > 0)) {
          castOperation(f.id, {
            cardType: OPERATION_CARD_TYPES.PREPARE,
            agentIds: needPrep.slice(0, 4).map((a) => a.id),
          });
        }

        const topTargets = objectiveBuildings.slice(0, 3);
        let assignedIdx = 0;
        for (const a of idleNonCombat) {
          const meta = metaMap.get(a.id);
          if (!meta) continue;
          const arch = ARCHETYPE_BY_ID.get(meta.archetypeId);
          const curBuilding = a.position.buildingId ? buildingState.get(a.position.buildingId) : null;

          // Hold/guard an owned high-value tower or sniper deck if squad is large enough
          if (
            curBuilding
            && curBuilding.ownerFactionId === f.id
            && !meta.guarding
            && !meta.moveTarget
            && guardingCount < Math.max(1, Math.floor(myAgents.length / 4))
            && (HIGH_VALUE_TOWER_IDS.has(curBuilding.id) || arch?.weaponType === 'sniper_rifle')
          ) {
            const facingRad = Math.atan2(0 - a.position.x, 0 - a.position.z);
            const facingDeg = normalizeDeg((facingRad * 180) / Math.PI);
            const gRes = castOperation(f.id, {
              cardType: OPERATION_CARD_TYPES.GUARD,
              agentIds: [a.id],
              target: { facingDeg },
            });
            if (gRes.ok) {
              guardingCount++;
              continue;
            }
          }

          if (meta.moveTarget || meta.guarding) continue;

          if (topTargets.length > 0) {
            const chosen = topTargets[assignedIdx % topTargets.length].b;
            assignedIdx++;
            const preferRooms = arch?.weaponType === 'sniper_rifle'
              ? [MODULE_TYPES.ROOM_SNIPER_DECK, MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_LOBBY]
              : [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_WORKSHOP, MODULE_TYPES.ROOM_BLACKMARKET, MODULE_TYPES.ROOM_SHOP, MODULE_TYPES.ROOM_TRAINING, MODULE_TYPES.ROOM_LOBBY];
            const dest = findTargetRoomInBuilding(chosen.id, preferRooms);
            if (dest) {
              meta.moveTarget = dest;
            }
          } else if (enemies.length > 0) {
            let closest = enemies[0];
            let bestD = Infinity;
            for (const e of enemies) {
              const d = hypot3D(a.position, e.position);
              if (d < bestD) {
                bestD = d;
                closest = e;
              }
            }
            meta.moveTarget = {
              x: closest.position.x,
              z: closest.position.z,
              floorIndex: closest.position.floorIndex ?? 0,
              buildingId: closest.position.buildingId ?? null,
            };
          }
        }
      } else if (currentMode === '5v5') {
        for (const a of idleNonCombat) {
          const meta = metaMap.get(a.id);
          if (!meta || meta.moveTarget || meta.guarding || enemies.length === 0) continue;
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
        }
      }
    }
  }

  function step(dtMs = 50) {
    if (paused || matchState.status === 'victory') return [];
    tick += 1;
    simTimeMs += dtMs;

    const prevHour = timeOfDay;
    timeOfDay = (timeOfDay + (dtMs / 1000) * timeSpeed * (24 / SIM_CONFIG.DAY_CYCLE_SECONDS)) % 24;

    // Escalation phase check
    const elapsedSec = Math.round((simTimeMs / 1000) * 10) / 10;
    const prevPhase = matchState.phase;
    const phaseInfo = getEscalationPhase(elapsedSec);
    matchState.elapsedSec = elapsedSec;
    matchState.phase = phaseInfo.phase;
    matchState.phaseLabel = phaseInfo.phaseLabel;
    matchState.phaseMultiplier = phaseInfo.phaseMultiplier;

    if (phaseInfo.phase !== prevPhase) {
      refreshAllFacilityStocks('phase');
    } else if (prevHour > 20 && timeOfDay < 4) {
      // Full 24h Day/Night cycle wrapped -> rotate facility stock
      refreshAllFacilityStocks('dayNightCycle');
    }

    const prevLen = battle.events.length;
    battle.advance(dtMs);

    if (lastMovementAdapter) {
      lastMovementAdapter.stepFree(simTimeMs);
    }

    // Execute queued in-combat operations the exact tick an agent breaks cleanly out of combat!
    processPendingOps();

    // Auto-redeploy ANY agent (human or AI) whose redeploy countdown has completed
    if (autoRedeploy) {
      const postAdvanceSnap = battle.snapshot();
      for (const ra of postAdvanceSnap.actors) {
        if (ra.retreated && simTimeMs >= ra.returnAt) {
          battle.redeploy(ra.id);
        }
      }
    }

    if (simTimeMs - lastFacilityPulseMs >= 200) {
      const fDt = (simTimeMs - lastFacilityPulseMs) / 1000;
      lastFacilityPulseMs = simTimeMs;
      processFacilities(fDt);
    }

    if (simTimeMs - lastSalvagePulseMs >= 250) {
      lastSalvagePulseMs = simTimeMs;
      processAutoSalvage();
    }

    if (simTimeMs - lastEconomyPulseMs >= 2000) {
      lastEconomyPulseMs = simTimeMs;
      processEconomyPulse();
    }

    const newCombatEvents = battle.events.slice(prevLen);

    updateEngagementZones(newCombatEvents);

    if (simTimeMs - lastCustomTacticPulseMs >= 400) {
      lastCustomTacticPulseMs = simTimeMs;
      evaluateCustomTactics();
    }

    if (simTimeMs - lastAiPulseMs >= 650) {
      lastAiPulseMs = simTimeMs;
      runAi();
    }

    evaluateVictory(dtMs);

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
      id: action.skill.id,
      type: action.skill.type,
      name: action.skill.name,
      dice,
    };
  }

  function getSnapshot(players = []) {
    const raw = battle.snapshot();
    const dn = computeDayNight(timeOfDay);

    const ownedCounts = new Map();
    for (const b of buildingState.values()) {
      if (b.ownerFactionId) {
        ownedCounts.set(b.ownerFactionId, (ownedCounts.get(b.ownerFactionId) || 0) + 1);
      }
    }

    const presentFactionsByBuilding = new Map();
    const totalByFaction = new Map();
    const activeByFaction = new Map();
    for (const ra of raw.actors) {
      totalByFaction.set(ra.team, (totalByFaction.get(ra.team) || 0) + 1);
      if (!ra.retreated && ra.hp > 0) {
        activeByFaction.set(ra.team, (activeByFaction.get(ra.team) || 0) + 1);
        const bId = ra.position?.buildingId;
        if (bId) {
          if (!presentFactionsByBuilding.has(bId)) presentFactionsByBuilding.set(bId, new Set());
          presentFactionsByBuilding.get(bId).add(ra.team);
        }
      }
    }

    const buildings = [...buildingState.values()].map((b) => {
      let controlFloorIndex = 0;
      const fSpecs = b.floorSpecs || [];
      for (let fi = 0; fi < fSpecs.length; fi++) {
        if ((fSpecs[fi].rooms || []).includes(MODULE_TYPES.ROOM_CONTROL)) {
          controlFloorIndex = fi;
          break;
        }
      }
      return {
        id: b.id,
        name: b.name,
        zone: b.zone,
        ownerFactionId: b.ownerFactionId,
        capturable: b.capturable,
        captureProgress: Math.round(b.captureProgress * 10) / 10,
        capturingFactionId: b.capturingFactionId,
        controlFloorIndex,
        floors: b.floors,
        x: b.x,
        z: b.z,
        width: b.width,
        depth: b.depth,
        facilities: b.facilities,
        facilityKind: b.facilityKind,
        presentFactions: [...(presentFactionsByBuilding.get(b.id) || [])],
        scoreRate: b.scoreRate,
      };
    });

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
      credits: Math.round(f.credits),
      pureEnergyReserve: Math.round(f.pureEnergyReserve),
      score: Math.round(f.score * 10) / 10,
      activeAgents: activeByFaction.get(f.id) || 0,
      totalAgents: totalByFaction.get(f.id) || 0,
      maxAgents: MAX_AGENTS_PER_FACTION,
      opCards: getFactionOpCards(f),
      customTactics: f.customTactics.map((r) => ({
        id: r.id,
        enabled: r.enabled,
        condition: r.condition,
        action: r.action,
        threshold: r.threshold,
      })),
      learnedTactics: [...f.learnedTactics],
      facilityOffers: serializeFactionOffers(f),
      missions: (f.missions || []).map((m) => {
        if (m.kind === 'salvage_supply' && drops.length > 0) {
          return { ...m, x: Math.round(drops[0].x * 10) / 10, z: Math.round(drops[0].z * 10) / 10 };
        }
        return { ...m };
      }),
      rerollCost: REROLL_COST,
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
        if (ra.broken) {
          const skillObj = CombatRules.recover;
          return {
            slot: slotIdx,
            empty: false,
            name: skillObj.name,
            category: 'recover',
            costEnergy: skillObj.cost?.energy || 0,
            costAmmo: skillObj.cost?.ammo || 0,
            usable: ra.canUse[slotIdx],
            isRecover: true,
          };
        }
        if (!t || !actorObj?.kit?.[t]) {
          return {
            slot: slotIdx,
            empty: true,
            name: null,
            category: 'empty',
            costEnergy: 0,
            costAmmo: 0,
            usable: false,
            isRecover: false,
          };
        }
        const skillObj = actorObj.kit[t];
        return {
          slot: slotIdx,
          empty: false,
          name: skillObj.name,
          category: SLOT_TO_CATEGORY[t] || t,
          costEnergy: skillObj.cost?.energy || 0,
          costAmmo: skillObj.cost?.ammo || 0,
          usable: ra.canUse[slotIdx],
          isRecover: false,
        };
      });

      // Track live combat phase timing windows for smooth countdown bars on HUD & 3D skill pods!
      let phaseRemainMs = 0;
      let phaseTotalMs = 0;
      if (ra.phase === 'declaring' && ra.declarationReadyAt != null) {
        phaseRemainMs = Math.max(0, Math.round(ra.declarationReadyAt - simTimeMs));
      } else if (ra.phase === 'recovery' && ra.readyAt != null) {
        phaseRemainMs = Math.max(0, Math.round(ra.readyAt - simTimeMs));
      }
      if (meta) {
        const phaseEnd = ra.phase === 'declaring' ? ra.declarationReadyAt : (ra.phase === 'recovery' ? ra.readyAt : 0);
        if (meta._lastPhase !== ra.phase || meta._lastPhaseEnd !== phaseEnd) {
          meta._lastPhase = ra.phase;
          meta._lastPhaseEnd = phaseEnd;
          meta._phaseTotalMs = Math.max(phaseRemainMs, 1);
        }
        phaseTotalMs = phaseRemainMs > 0 ? Math.max(meta._phaseTotalMs || phaseRemainMs, phaseRemainMs) : 0;
      }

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
        level: meta?.level ?? arch?.baseStats.level ?? 12,
        chips: (meta?.chips || []).map((c) => ({ ...c })),
        zoneId: meta?.zoneId ?? null,
        effectiveTactic: meta?.effectiveTactic ?? (factionState.get(ra.team)?.tactic ?? TACTIC_MODES.HOLD),
        guardFacingDeg: meta?.guardFacingDeg ?? 0,
        moveTarget: meta?.moveTarget ? { ...meta.moveTarget } : null,
        x: ra.position.x,
        y: ra.position.y,
        z: ra.position.z,
        heading: actorObj?.body?.yaw ?? 0,
        floorIndex: ra.position.floorIndex ?? 0,
        buildingId: ra.position.buildingId ?? null,
        inCombat: Boolean(!ra.retreated && ra.hp > 0 && ra.inCombat),
        alive: !ra.retreated && ra.hp > 0,
        deployed: true,
        retreated: ra.retreated,
        redeployReady: Boolean(ra.retreated && simTimeMs >= ra.returnAt),
        redeployRemainingMs: ra.retreated ? Math.max(0, Math.round(ra.returnAt - simTimeMs)) : 0,
        redeployTotalMs: SIM_CONFIG.BASE_REDEPLOY_SEC * 1000,
        disengaging: Boolean(meta?.disengaging),
        animState,
        expression,
        hp: Math.round(ra.hp * 10) / 10,
        maxHp: ra.maxHp,
        balance: Math.round(ra.balance * 10) / 10,
        maxBalance: ra.maxBalance,
        staggered: ra.broken,
        shockLocked: ra.shockLocked,
        pureEnergy: Math.round(ra.energy * 10) / 10,
        maxPureEnergy: meta?.maxPureEnergy ?? arch?.baseStats.maxPureEnergy ?? 100,
        ammo: Math.floor(ra.ammo),
        maxAmmo: arch?.baseStats.maxAmmo ?? 0,
        prepared: (actorObj?.preparedUntil ?? 0) > simTimeMs,
        preparedRemainingMs: Math.max(0, Math.round((actorObj?.preparedUntil ?? 0) - simTimeMs)),
        guarding: Boolean(meta?.guarding),
        pendingOp: meta?.pendingOp
          ? {
            cardType: meta.pendingOp.cardType,
            dest: meta.pendingOp.dest ? { ...meta.pendingOp.dest } : null,
          }
          : null,
        queuedSlot: ra.queuedSlot ?? null,
        combatPhase: ra.phase || 'ready',
        phaseRemainMs,
        phaseTotalMs,
        round: ra.round || 1,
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
      dayNight: dn,
      matchState: { ...matchState },
      players,
      buildings,
      drops,
      factions,
      zones: activeZones.map((z) => ({
        ...z,
        tacticsByFaction: { ...z.tacticsByFaction },
        allyIds: [...z.allyIds],
        enemyIds: [...z.enemyIds],
      })),
      agents,
      exchanges,
    };
  }

  function validateAgentOwnership(factionId, agentId) {
    const a = battle.getActor(agentId);
    if (!a) return { ok: false, error: '代理人不存在' };
    if (a.team !== factionId) return { ok: false, error: '无权操控其他阵营代理人' };
    return { ok: true, actor: a };
  }

  function useSlot(factionId, agentId, slot) {
    const check = validateAgentOwnership(factionId, agentId);
    if (!check.ok) return check;
    const idx = Number(slot);
    const a = check.actor;
    if (a.retreated || a.hp <= 0) return { ok: false, error: '代理人已退场' };
    if (idx !== 0 && idx !== 1) return { ok: false, error: '无效技能槽位' };
    if (a.queuedSlot !== null) {
      return {
        ok: false,
        error: a.queuedSlot === idx
          ? '该技能已预约，将在下一动立即出招'
          : '本动已预约另一技能，等待当前动作出招后可再选',
      };
    }
    if (!a.broken && !a.hand[idx]) {
      return { ok: false, error: '该技能槽本回合已用光，个人回合结束后自动补齐' };
    }
    const ok = battle.useSlot(agentId, idx);
    if (!ok) return { ok: false, error: '纯能或弹药不足，当前无法预约该技能' };
    return { ok: true, queued: true, phase: a.phase };
  }

  function setTactic(factionId, tacticKey) {
    const normalized = KERNEL_TO_TACTIC[tacticKey] || tacticKey;
    const kernelKey = TACTIC_TO_KERNEL[normalized];
    const f = factionState.get(factionId);
    if (!f || !kernelKey) return { ok: false, error: '无效阵营或战术模式' };
    f.tactic = normalized;
    for (const meta of metaMap.values()) {
      if (meta.factionId === factionId) {
        if (normalized === TACTIC_MODES.DISENGAGE) {
          const ao = battle.getActor(meta.id);
          if (ao && ao.inCombat && !ao.retreated && ao.hp > 0) {
            meta.disengaging = true;
            if (!ao.exchange) {
              ao.decl = null;
              ao.scout = null;
            }
          }
        } else {
          meta.disengaging = false;
        }
      }
    }
    battle.setTactic(factionId, kernelKey);
    return { ok: true, tactic: normalized };
  }

  function setZoneTactic(factionId, { zoneId, tactic } = {}) {
    const f = factionState.get(factionId);
    if (!f) return { ok: false, error: '未知阵营' };
    if (!zoneId || typeof zoneId !== 'string') return { ok: false, error: '无效战区 ID' };
    const normalized = KERNEL_TO_TACTIC[tactic] || tactic;
    const kernelKey = TACTIC_TO_KERNEL[normalized];
    if (!kernelKey) return { ok: false, error: '无效战区战术模式' };

    if (!zoneOverrides.has(zoneId)) zoneOverrides.set(zoneId, new Map());
    zoneOverrides.get(zoneId).set(factionId, normalized);

    const active = activeZones.find((z) => z.id === zoneId);
    if (active) {
      active.tacticsByFaction[factionId] = normalized;
      if (factionId === 'f1' || !active.tacticsByFaction.f1) {
        active.tactic = normalized;
      }
      for (const id of [...active.allyIds, ...active.enemyIds]) {
        const meta = metaMap.get(id);
        const actorObj = battle.getActor(id);
        if (meta && meta.factionId === factionId) {
          meta.effectiveTactic = normalized;
          if (actorObj) {
            if (normalized === TACTIC_MODES.DISENGAGE && !actorObj.retreated && actorObj.hp > 0) {
              meta.disengaging = true;
              meta.guarding = false;
              if (!actorObj.exchange) {
                actorObj.decl = null;
                actorObj.scout = null;
              }
            } else if (normalized === TACTIC_MODES.PRESS || normalized === 'flank_burst' || normalized === 'residual_ammo_press') {
              meta.disengaging = false;
              actorObj.nextDeclareFactor = Math.min(actorObj.nextDeclareFactor, 0.84);
              actorObj.nextWaitFactor = Math.min(actorObj.nextWaitFactor, 0.90);
            } else {
              meta.disengaging = false;
            }
          }
        }
      }
    }

    pushCustomEvent('zoneTactic', null, null, {
      factionId,
      zoneId,
      tactic: normalized,
      effectText: `战区 ${active?.label || zoneId} 切换战术：${normalized}`,
    });
    return { ok: true, zoneId, tactic: normalized };
  }

  function setCustomTactics(factionId, rules = []) {
    const f = factionState.get(factionId);
    if (!f) return { ok: false, error: '未知阵营' };
    if (!Array.isArray(rules)) return { ok: false, error: '战术规则格式无效' };

    const normalized = [];
    for (let i = 0; i < Math.min(rules.length, 8); i++) {
      const parsed = normalizeCustomRule(rules[i], i);
      if (parsed) normalized.push(parsed);
    }
    f.customTactics = normalized;
    pushCustomEvent('customTacticsUpdated', null, null, {
      factionId,
      count: normalized.length,
      effectText: `自定义战术已更新（${normalized.length} 条生效）`,
    });
    return { ok: true, rules: normalized };
  }

  function processPendingOps() {
    let touchedGuard = false;
    const snap = battle.snapshot();
    for (const ra of snap.actors) {
      const meta = metaMap.get(ra.id);
      if (!meta || !meta.pendingOp) continue;
      const a = battle.getActor(ra.id);
      if (!a || a.retreated || a.hp <= 0) {
        meta.pendingOp = null;
        continue;
      }
      // Wait until cleanly disengaged (not inCombat, not in exchange, not declaring)
      if (a.inCombat || a.exchange !== null || a.decl !== null) continue;

      const op = meta.pendingOp;
      meta.pendingOp = null;
      const upgradeLvl = op.upgradeLvl || 0;

      if (op.cardType === OPERATION_CARD_TYPES.MOVE && op.dest) {
        meta.guarding = false;
        meta.guardPost = null;
        meta.disengaging = false;
        a.guardFor = [];
        meta.moveTarget = op.dest;
        if (upgradeLvl > 0) {
          meta.moveBoostUntil = simTimeMs + 4000 + upgradeLvl * 1500;
          meta.moveBoostMult = 1 + upgradeLvl * 0.08;
        }
        touchedGuard = true;
      } else if (op.cardType === OPERATION_CARD_TYPES.PREPARE) {
        const durSec = SIM_CONFIG.PREPARED_DURATION_SEC + upgradeLvl * 3;
        a.preparedUntil = simTimeMs + durSec * 1000;
      } else if (op.cardType === OPERATION_CARD_TYPES.GUARD) {
        meta.disengaging = false;
        meta.guarding = true;
        meta.guardPost = op.dest || null;
        meta.moveTarget = op.dest || null;
        if (Number.isFinite(op.facingDeg)) {
          const facingRad = (op.facingDeg * Math.PI) / 180;
          meta.guardFacingDeg = op.facingDeg;
          a.body.yaw = facingRad;
          a.body.heading = { x: Math.sin(facingRad), y: Math.cos(facingRad) };
        }
        a.guardFor = snap.actors.filter((x) => x.team === a.team && !x.retreated && x.hp > 0).map((x) => x.id);
        touchedGuard = true;
      } else if (op.cardType === OPERATION_CARD_TYPES.RETREAT) {
        meta.moveTarget = null;
        meta.guarding = false;
        meta.guardPost = null;
        meta.disengaging = false;
        a.guardFor = [];
        if (battle.withdraw(a.id, true)) {
          if (upgradeLvl > 0) {
            a.returnAt = Math.max(simTimeMs + 4500, a.returnAt - upgradeLvl * 600);
          }
        }
        touchedGuard = true;
      }
    }
    if (touchedGuard) {
      syncGuardModifiers(battle.snapshot());
    }
  }

  function castOperation(factionId, { cardType, agentIds = [], target = {} } = {}) {
    const f = factionState.get(factionId);
    if (!f) return { ok: false, error: '未知阵营' };
    if (!BASE_OP_COOLDOWNS_MS[cardType]) return { ok: false, error: '未知行动牌类型' };
    if (!Array.isArray(agentIds) || agentIds.length === 0) return { ok: false, error: '未选中任何代理人' };

    // Strict ownership check across all requested agentIds
    for (const id of agentIds) {
      const check = validateAgentOwnership(factionId, id);
      if (!check.ok) return check;
    }

    // Per-faction operation card cooldown enforcement
    const readyAt = f.opCooldownReadyAt[cardType] || 0;
    if (simTimeMs < readyAt) {
      return { ok: false, error: '该行动牌仍在冷却中', cooldownMs: Math.round(readyAt - simTimeMs) };
    }

    const upgradeLvl = f.opUpgrades[cardType] || 0;
    const rawSnap = battle.snapshot();
    const allyIds = rawSnap.actors
      .filter((a) => a.team === factionId && !a.retreated && a.hp > 0)
      .map((a) => a.id);

    function findControlFloorAndRoom(b) {
      for (let fi = 0; fi < (b.floors || []).length; fi++) {
        const rooms = b.floors[fi].rooms || [];
        const ri = rooms.indexOf(MODULE_TYPES.ROOM_CONTROL);
        if (ri !== -1) return { floorIdx: fi, roomIdx: ri };
      }
      return { floorIdx: 0, roomIdx: 0 };
    }

    function resolveDest(tgt) {
      if (tgt?.buildingId && BUILDING_BY_ID.has(tgt.buildingId)) {
        const b = BUILDING_BY_ID.get(tgt.buildingId);
        const bState = buildingState.get(b.id);
        const hasExplicitFloor = tgt.floorIndex !== undefined && tgt.floorIndex !== null && Number.isFinite(Number(tgt.floorIndex));
        let floorIdx = 0;
        let roomIdx = 0;
        if (hasExplicitFloor) {
          floorIdx = clamp(Number(tgt.floorIndex), 0, b.floors.length - 1);
          const roomCount = b.floors[floorIdx]?.rooms?.length || 1;
          if (tgt.roomIdx !== undefined && tgt.roomIdx !== null) {
            roomIdx = clamp(Number(tgt.roomIdx), 0, roomCount - 1);
          } else if (Number.isFinite(tgt.x) && Number.isFinite(tgt.z) && roomCount > 1) {
            let bestD = Infinity;
            for (let ri = 0; ri < roomCount; ri++) {
              const c = getRoomWorldCenter(b, floorIdx, ri);
              const d = Math.hypot(tgt.x - c.x, tgt.z - c.z);
              if (d < bestD) {
                bestD = d;
                roomIdx = ri;
              }
            }
          }
        } else if (bState && bState.capturable && bState.ownerFactionId !== factionId) {
          // Clicking a closed neutral/enemy capturable building automatically routes straight to its ROOM_CONTROL floor!
          const ctrl = findControlFloorAndRoom(b);
          floorIdx = ctrl.floorIdx;
          roomIdx = ctrl.roomIdx;
        }
        const center = getRoomWorldCenter(b, floorIdx, roomIdx);
        return { x: center.x, z: center.z, floorIndex: floorIdx, buildingId: b.id };
      }
      if (Number.isFinite(tgt?.x) && Number.isFinite(tgt?.z)) {
        const buildingAt = findBuildingAt(tgt.x, tgt.z, 0);
        if (buildingAt) {
          const bState = buildingState.get(buildingAt.id);
          const hasExplicitFloor = tgt.floorIndex !== undefined && tgt.floorIndex !== null && Number.isFinite(Number(tgt.floorIndex));
          if (!hasExplicitFloor && bState && bState.capturable && bState.ownerFactionId !== factionId) {
            const ctrl = findControlFloorAndRoom(buildingAt);
            const center = getRoomWorldCenter(buildingAt, ctrl.floorIdx, ctrl.roomIdx);
            return { x: center.x, z: center.z, floorIndex: ctrl.floorIdx, buildingId: buildingAt.id };
          }
          const floorIdx = clamp(Number(tgt.floorIndex ?? 0), 0, buildingAt.floors.length - 1);
          return { x: tgt.x, z: tgt.z, floorIndex: floorIdx, buildingId: buildingAt.id };
        }
        return { x: clamp(tgt.x, -206, 206), z: clamp(tgt.z, -156, 156), floorIndex: 0, buildingId: null };
      }
      return null;
    }

    let applied = 0;
    let queuedInCombat = 0;
    for (const id of agentIds) {
      const a = battle.getActor(id);
      const meta = metaMap.get(id);
      if (!a || !meta || a.retreated || a.hp <= 0) continue;
      const busyInCombat = Boolean(a.inCombat || a.exchange !== null || a.decl !== null);

      if (busyInCombat) {
        // Rule update: In-combat agents accept operation orders, actively strive to execute or disengage, and complete upon leaving combat!
        if (cardType === OPERATION_CARD_TYPES.MOVE) {
          const dest = resolveDest(target);
          if (dest) {
            meta.guarding = false;
            meta.guardPost = null;
            meta.disengaging = true;
            meta.moveTarget = dest;
            if (!a.exchange) {
              a.decl = null;
              a.scout = null;
            }
            meta.pendingOp = { cardType, dest, upgradeLvl };
            applied++;
            queuedInCombat++;
          }
        } else if (cardType === OPERATION_CARD_TYPES.PREPARE) {
          meta.pendingOp = { cardType, dest: null, upgradeLvl };
          applied++;
          queuedInCombat++;
        } else if (cardType === OPERATION_CARD_TYPES.GUARD) {
          const guardDest = resolveDest(target);
          const facingDeg = target && Number.isFinite(Number(target.facingDeg)) ? normalizeDeg(target.facingDeg) : null;
          meta.pendingOp = { cardType, dest: guardDest, facingDeg, upgradeLvl };
          if (!guardDest) {
            // Immediate defensive brace in place even while in combat!
            meta.guarding = true;
            meta.guardPost = null;
            a.guardFor = [...allyIds];
          } else {
            meta.disengaging = true;
            meta.moveTarget = guardDest;
            if (!a.exchange) {
              a.decl = null;
              a.scout = null;
            }
          }
          applied++;
          queuedInCombat++;
        } else if (cardType === OPERATION_CARD_TYPES.RETREAT) {
          meta.guarding = false;
          meta.guardPost = null;
          meta.disengaging = true;
          if (!a.exchange) {
            a.decl = null;
            a.scout = null;
          }
          meta.pendingOp = { cardType, dest: null, upgradeLvl };
          applied++;
          queuedInCombat++;
        }
        continue;
      }

      // Out of combat -> execute immediately!
      meta.pendingOp = null;
      if (cardType === OPERATION_CARD_TYPES.MOVE) {
        const dest = resolveDest(target);
        if (dest) {
          meta.guarding = false;
          meta.guardPost = null;
          meta.disengaging = false;
          a.guardFor = [];
          meta.moveTarget = dest;
          if (upgradeLvl > 0) {
            meta.moveBoostUntil = simTimeMs + 4000 + upgradeLvl * 1500;
            meta.moveBoostMult = 1 + upgradeLvl * 0.08;
          }
          applied++;
        }
      } else if (cardType === OPERATION_CARD_TYPES.PREPARE) {
        const durSec = SIM_CONFIG.PREPARED_DURATION_SEC + upgradeLvl * 3;
        a.preparedUntil = simTimeMs + durSec * 1000;
        applied++;
      } else if (cardType === OPERATION_CARD_TYPES.GUARD) {
        const guardDest = resolveDest(target);
        meta.disengaging = false;
        meta.guarding = true;
        meta.guardPost = guardDest;
        meta.moveTarget = guardDest; // null -> immediate guard in place; non-null -> move to defense spot & guard!
        if (target && Number.isFinite(Number(target.facingDeg))) {
          const facingDeg = normalizeDeg(target.facingDeg);
          const facingRad = (facingDeg * Math.PI) / 180;
          meta.guardFacingDeg = facingDeg;
          a.body.yaw = facingRad;
          a.body.heading = { x: Math.sin(facingRad), y: Math.cos(facingRad) };
        }
        a.guardFor = [...allyIds];
        applied++;
      } else if (cardType === OPERATION_CARD_TYPES.RETREAT) {
        meta.moveTarget = null;
        meta.guarding = false;
        meta.guardPost = null;
        meta.disengaging = false;
        a.guardFor = [];
        if (battle.withdraw(id, true)) {
          if (upgradeLvl > 0) {
            a.returnAt = Math.max(simTimeMs + 4500, a.returnAt - upgradeLvl * 600);
          }
          applied++;
        }
      }
    }

    if (applied === 0) {
      return { ok: false, error: '当前无可响应的在场代理人' };
    }

    // Apply guard modifiers immediately so snapshot reflects them right away
    if (cardType === OPERATION_CARD_TYPES.GUARD || cardType === OPERATION_CARD_TYPES.MOVE || cardType === OPERATION_CARD_TYPES.RETREAT) {
      syncGuardModifiers(battle.snapshot());
    }

    const maxCd = Math.max(500, Math.round(BASE_OP_COOLDOWNS_MS[cardType] * Math.pow(0.82, upgradeLvl)));
    f.opCooldownReadyAt[cardType] = simTimeMs + maxCd;

    pushCustomEvent('operation', agentIds[0], null, {
      cardType,
      factionId,
      applied,
      queuedInCombat,
      effectText: `执行 ${cardType} (${applied}名代理人)`,
    });
    return { ok: true, applied, queuedInCombat, cooldownMs: maxCd };
  }

  function installLightPointChip(actor, meta, chipId) {
    const chipDef = LIGHT_POINT_CHIPS[chipId];
    if (!chipDef) return { ok: false, error: '未知光点芯片' };
    if (meta.chips.length >= MAX_CHIPS_PER_AGENT) {
      return { ok: false, error: '该代理人光点芯片槽位已满（上限 2 枚）' };
    }

    if (!meta.kitCloned) {
      cloneActorKit(actor);
      meta.kitCloned = true;
    }

    for (const skType of chipDef.skillTypes) {
      const sk = actor.kit[skType];
      if (!sk) continue;
      chipDef.diceMod(sk);
      for (const [hookName, chipCode] of Object.entries(chipDef.hooks || {})) {
        const prevCode = Array.isArray(sk.effects?.[hookName]) ? sk.effects[hookName] : [];
        const mergedCode = [...prevCode, ...chipCode];
        // Verify stack-balanced bytecode against server/combat VM before applying
        chipRule.vm.compile(mergedCode, 0);
        const chipFn = chipRule.vm.compile(chipCode, 0);
        const prevHook = sk.hooks?.[hookName];
        sk.effects = { ...(sk.effects || {}), [hookName]: mergedCode };
        sk.hooks = {
          ...(sk.hooks || {}),
          [hookName]: prevHook
            ? (frame) => {
              prevHook(frame);
              if (frame.self && frame.self.hp > 0) chipFn(frame);
            }
            : chipFn,
        };
      }
      if (sk.effectLabel && !sk.effectLabel.includes(chipDef.shortTag)) {
        sk.effectLabel = `${sk.effectLabel} · ${chipDef.shortTag}`;
      } else if (!sk.effectLabel) {
        sk.effectLabel = chipDef.name;
      }
    }

    meta.chips.push({ id: chipDef.id, name: chipDef.name, tag: chipDef.shortTag });
    meta.chipLevel = meta.chips.length;
    return { ok: true, chip: chipDef };
  }

  function useFacility(factionId, facilityId, actionOrOfferId, options = {}) {
    const f = factionState.get(factionId);
    if (!f || !f.deployed) return { ok: false, error: '阵营未部署或不存在' };
    if (!FACILITY_REQUIRED_MODULE[facilityId]) return { ok: false, error: '无效设施 ID' };

    const offers = f.facilityOffers?.[facilityId] || [];
    let offer = offers.find((o) => o.id === actionOrOfferId || o.actionId === actionOrOfferId);

    // Support convenient generic aliases
    if (!offer && facilityId === 'blackmarket' && actionOrOfferId === 'recruit_agent') {
      offer = offers.find((o) => o.effect === 'recruit' && o.stock > 0) || offers.find((o) => o.effect === 'recruit');
    }
    if (!offer && facilityId === 'workshop' && actionOrOfferId === 'install_chip') {
      if (options.chipId) {
        offer = offers.find((o) => o.chipId === options.chipId);
      }
      if (!offer) {
        offer = offers.find((o) => o.effect === 'chip' && o.stock > 0) || offers.find((o) => o.effect === 'chip');
      }
    }

    if (!offer) {
      return { ok: false, error: '当前设施货架暂无该补给，可尝试刷新库存' };
    }
    if (offer.stock <= 0) {
      return { ok: false, error: '该补给当前库存已售罄，请等待刷新或手动刷新' };
    }

    const pricing = computeFacilityPricing(factionId, facilityId, offer.baseCostFunds);
    const costFunds = pricing.costFunds;
    const costEnergy = offer.costEnergy || 0;

    if (f.credits < costFunds) {
      return { ok: false, error: `资金不足（需要 ${costFunds}，当前 ${Math.round(f.credits)}）` };
    }
    if (f.pureEnergyReserve < costEnergy) {
      return { ok: false, error: `纯能储备不足（需要 ${costEnergy}，当前 ${Math.round(f.pureEnergyReserve)}）` };
    }

    const rawSnap = battle.snapshot();
    const myActors = rawSnap.actors.filter((a) => a.team === factionId);
    const aliveAllies = myActors.filter((a) => !a.retreated && a.hp > 0);
    const requestedAgentId = options?.agentId ?? options?.targetAgentId ?? null;

    // Validate ownership if caller explicitly targeted an agent
    if (requestedAgentId) {
      const ownCheck = validateAgentOwnership(factionId, requestedAgentId);
      if (!ownCheck.ok) return ownCheck;
    }

    let effectText = offer.name;
    let affectedAgentId = null;
    let extraResult = {};

    if (offer.effect === 'energy') {
      f.pureEnergyReserve += 120;
      for (const ra of aliveAllies) {
        const a = battle.getActor(ra.id);
        const m = metaMap.get(ra.id);
        if (a) a.energy = Math.min(m?.maxPureEnergy ?? 100, a.energy + 25);
      }
      effectText = `${offer.name}：纯能储备 +120，全员纯能 +25`;
    } else if (offer.effect === 'recruit' || offer.effect === 'recruitTrainee') {
      if (myActors.length >= MAX_AGENTS_PER_FACTION) {
        return { ok: false, error: `阵营编队已达上限（${MAX_AGENTS_PER_FACTION} 名）` };
      }
      const archId = offer.archetypeId || options.archetypeId || 'katana_duelist';
      const arch = ARCHETYPE_BY_ID.get(archId) || AGENT_ARCHETYPES[0];
      const seq = recruitSeq++;
      const spot = getRecruitSpawnSpot(factionId, seq);
      const isTrainee = offer.effect === 'recruitTrainee';
      const phaseBonus = isTrainee ? 0 : (matchState.phase >= 3 ? 2 : matchState.phase >= 2 ? 1 : 0);
      const recruitLevel = isTrainee ? 10 : arch.baseStats.level + phaseBonus;
      const recruitMaxHp = isTrainee
        ? Math.round(arch.baseStats.maxHp * 0.9)
        : arch.baseStats.maxHp + phaseBonus * 12;
      const newId = `${factionId}_${arch.id}_r${seq}`;
      const newName = isTrainee ? `${arch.name}·新兵${seq}` : `${arch.name}·${seq}`;
      const def = createActorDef(factionId, arch, spot, myActors.length, {
        id: newId,
        name: newName,
        level: recruitLevel,
        maxHp: recruitMaxHp,
      });
      if (!battle.addActor(def)) {
        metaMap.delete(newId);
        return { ok: false, error: '招募部署失败' };
      }
      affectedAgentId = newId;
      extraResult = { recruitedAgentId: newId, archetypeId: arch.id, level: recruitLevel };
      effectText = `${f.name} 招募 ${newName}（Lv.${recruitLevel}）入列`;
    } else if (offer.effect === 'stim') {
      if (aliveAllies.length === 0) return { ok: false, error: '当前无在场友军代理人' };
      let boosted = 0;
      for (const ra of aliveAllies) {
        const a = battle.getActor(ra.id);
        const m = metaMap.get(ra.id);
        if (!a || !m) continue;
        if ((m.stimCount || 0) < 3) {
          a.attackLevel += 2;
          m.stimCount = (m.stimCount || 0) + 1;
        }
        a.energy = Math.min(m.maxPureEnergy ?? 100, a.energy + 35);
        boosted++;
      }
      effectText = `${offer.name}：${boosted} 名友军攻击等级 +2 / 纯能 +35`;
    } else if (offer.effect === 'chip') {
      let targetSnap = null;
      if (requestedAgentId) {
        targetSnap = aliveAllies.find((a) => a.id === requestedAgentId) || null;
        if (!targetSnap) return { ok: false, error: '目标代理人不在场，无法装配芯片' };
      } else {
        targetSnap = [...aliveAllies]
          .filter((a) => (metaMap.get(a.id)?.chips?.length || 0) < MAX_CHIPS_PER_AGENT)
          .sort((a, b) => {
            const ca = metaMap.get(a.id)?.chips?.length || 0;
            const cb = metaMap.get(b.id)?.chips?.length || 0;
            if (ca !== cb) return ca - cb;
            return (metaMap.get(b.id)?.level || 0) - (metaMap.get(a.id)?.level || 0);
          })[0] || null;
      }
      if (!targetSnap) {
        return { ok: false, error: '没有可装配芯片的在场友军代理人（每名上限 2 枚）' };
      }
      const actorObj = battle.getActor(targetSnap.id);
      const targetMeta = metaMap.get(targetSnap.id);
      const chipRes = installLightPointChip(actorObj, targetMeta, offer.chipId || offer.actionId);
      if (!chipRes.ok) return chipRes;
      affectedAgentId = targetSnap.id;
      extraResult = { agentId: targetSnap.id, chipId: chipRes.chip.id, chips: targetMeta.chips.map((c) => ({ ...c })) };
      effectText = `${targetSnap.name} 装配【${chipRes.chip.name}】`;
    } else if (offer.effect === 'ammo') {
      let refilled = 0;
      for (const ra of aliveAllies) {
        const a = battle.getActor(ra.id);
        const m = metaMap.get(ra.id);
        const arch = m ? ARCHETYPE_BY_ID.get(m.archetypeId) : null;
        if (a && arch?.usesAmmo) {
          a.ammo = arch.baseStats.maxAmmo;
          refilled++;
        }
      }
      if (refilled === 0) return { ok: false, error: '当前无在场火器代理人需要补弹' };
      effectText = `${offer.name}：${refilled} 名火器代理人弹药补满`;
    } else if (offer.effect === 'armor') {
      let targetSnap = null;
      if (requestedAgentId) {
        targetSnap = aliveAllies.find((a) => a.id === requestedAgentId) || null;
      } else {
        targetSnap = [...aliveAllies].sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))[0] || null;
      }
      if (!targetSnap) return { ok: false, error: '没有在场友军代理人可加装装甲' };
      const actorObj = battle.getActor(targetSnap.id);
      actorObj.maxHp += 18;
      actorObj.hp = Math.min(actorObj.maxHp, actorObj.hp + 35);
      affectedAgentId = targetSnap.id;
      extraResult = { agentId: targetSnap.id, maxHp: actorObj.maxHp, hp: actorObj.hp };
      effectText = `${targetSnap.name} 加装复合装甲（生命上限 +18）`;
    } else if (offer.effect === 'upgradeOp') {
      const opType = offer.opType;
      const curLvl = f.opUpgrades[opType] || 0;
      if (curLvl >= MAX_OP_UPGRADE_LEVEL) {
        return { ok: false, error: '该行动牌已达最高等级（Lv.4）' };
      }
      f.opUpgrades[opType] = curLvl + 1;
      extraResult = { opType, level: curLvl + 2 };
      effectText = `${offer.name} 强化成功（当前 Lv.${curLvl + 2}）`;
    } else if (offer.effect === 'medkit') {
      let healed = 0;
      let treated = 0;
      for (const ra of myActors) {
        const a = battle.getActor(ra.id);
        const m = metaMap.get(ra.id);
        if (!a) continue;
        if (!ra.retreated && ra.hp > 0) {
          a.hp = Math.min(a.maxHp, a.hp + 35);
          a.energy = Math.min(m?.maxPureEnergy ?? 100, a.energy + 15);
          healed++;
        } else if (ra.retreated && battle.treat(ra.id)) {
          treated++;
        }
      }
      extraResult = { healed, treated };
      effectText = `${offer.name}：回复 ${healed} 名代理人，加速 ${treated} 名返场`;
    } else if (offer.effect === 'drill') {
      let drilled = 0;
      for (const ra of myActors) {
        const a = battle.getActor(ra.id);
        const m = metaMap.get(ra.id);
        if (!a || !m || (m.drillCount || 0) >= MAX_DRILL_COUNT) continue;
        m.drillCount = (m.drillCount || 0) + 1;
        m.level += 1;
        a.attackLevel += 1;
        a.defenseLevel += 1;
        a.maxHp += 10;
        if (!ra.retreated && a.hp > 0) a.hp = Math.min(a.maxHp, a.hp + 10);
        drilled++;
      }
      if (drilled === 0) return { ok: false, error: '全员演训等级已达上限' };
      extraResult = { drilled };
      effectText = `${offer.name}：${drilled} 名代理人永久晋升 +1 级`;
    } else if (offer.effect === 'tactic') {
      const nextTactic = LEARNABLE_TACTICS.find((t) => !f.learnedTactics.includes(t.id));
      if (!nextTactic) return { ok: false, error: '已习得全部高阶战术' };
      f.learnedTactics.push(nextTactic.id);
      extraResult = { tacticId: nextTactic.id, label: nextTactic.label };
      effectText = `${f.name} 习得高阶战术【${nextTactic.label}】`;
    } else {
      return { ok: false, error: '未支持的设施效果' };
    }

    // Commit cost & decrement stock
    f.credits -= costFunds;
    f.pureEnergyReserve -= costEnergy;
    offer.stock = Math.max(0, offer.stock - 1);

    pushCustomEvent('facility', affectedAgentId, null, {
      factionId,
      facilityId,
      offerId: offer.id,
      actionId: offer.actionId,
      costFunds,
      costEnergy,
      discountTag: pricing.discountTag,
      effectText,
    });

    return {
      ok: true,
      facilityId,
      offerId: offer.id,
      actionId: offer.actionId,
      costFunds,
      costEnergy,
      discountTag: pricing.discountTag,
      ...extraResult,
    };
  }

  function rerollFacilityStock(factionId, facilityId) {
    const f = factionState.get(factionId);
    if (!f || !f.deployed) return { ok: false, error: '阵营未部署或不存在' };
    if (!FACILITY_REQUIRED_MODULE[facilityId]) return { ok: false, error: '无效设施 ID' };
    if (f.credits < REROLL_COST) {
      return { ok: false, error: `刷新库存资金不足（需要 ${REROLL_COST}，当前 ${Math.round(f.credits)}）` };
    }
    f.credits -= REROLL_COST;
    stockCycle += 1;
    f.facilityOffers[facilityId] = generateOffersForFacility(facilityId, matchState.phase || 1, f);
    const serialized = serializeFactionOffers(f)[facilityId];
    pushCustomEvent('facilityReroll', null, null, {
      factionId,
      facilityId,
      costFunds: REROLL_COST,
      effectText: `${f.name} 刷新了 ${facilityId} 货架库存`,
    });
    return { ok: true, facilityId, costFunds: REROLL_COST, offers: serialized };
  }

  function collectDrop(factionId, agentId, dropId) {
    const check = validateAgentOwnership(factionId, agentId);
    if (!check.ok) return check;
    const ok = battle.collect(agentId, Number(dropId));
    return ok ? { ok: true } : { ok: false, error: '距离过远或掉落物已失效' };
  }

  function redeploy(factionId, agentId, target = null) {
    const check = validateAgentOwnership(factionId, agentId);
    if (!check.ok) return check;
    const ok = battle.redeploy(agentId);
    if (!ok) return { ok: false, error: '部署冷却未完成' };

    const a = check.actor;
    if (a && target && typeof target === 'object') {
      if (target.buildingId && BUILDING_BY_ID.has(target.buildingId)) {
        const b = BUILDING_BY_ID.get(target.buildingId);
        const floorIdx = clamp(Number(target.floorIndex ?? 0), 0, b.floors.length - 1);
        const center = getRoomWorldCenter(b, floorIdx, 0);
        a.body.buildingId = b.id;
        a.body.floorIndex = floorIdx;
        a.body.x = center.x;
        a.body.y = getFloorY(floorIdx);
        a.body.z = center.z;
      } else if (Number.isFinite(Number(target.x)) && Number.isFinite(Number(target.z))) {
        const tx = Number(target.x);
        const tz = Number(target.z);
        const buildingAt = findBuildingAt(tx, tz, 0);
        if (buildingAt) {
          const floorIdx = clamp(Number(target.floorIndex ?? 0), 0, buildingAt.floors.length - 1);
          a.body.buildingId = buildingAt.id;
          a.body.floorIndex = floorIdx;
          a.body.x = tx;
          a.body.y = getFloorY(floorIdx);
          a.body.z = tz;
        } else {
          const p = nudgeOutOfBuildings(tx, tz, 1.0);
          a.body.buildingId = null;
          a.body.floorIndex = 0;
          a.body.x = p.x;
          a.body.y = SIM_CONFIG.SIDEWALK_Y;
          a.body.z = p.z;
        }
      }
      if (lastMovementAdapter?.applyCollisionSeparation) {
        lastMovementAdapter.applyCollisionSeparation();
      }
    }
    return { ok: true };
  }

  function treat(factionId, agentId) {
    const check = validateAgentOwnership(factionId, agentId);
    if (!check.ok) return check;
    const ok = battle.treat(agentId);
    return ok ? { ok: true } : { ok: false, error: '当前无需医疗加速' };
  }

  function triggerSkirmish(nextMode = '5v5') {
    const resolved = nextMode === 'city' ? 'city' : '5v5';
    startBattle(resolved, currentSeed);
    return { ok: true, mode: resolved, seed: currentSeed };
  }

  function rematch({ mode: nextMode, seed: nextSeed } = {}) {
    const resolvedMode = nextMode === '5v5' ? '5v5' : nextMode === 'city' ? 'city' : currentMode;
    let resolvedSeed;
    if (nextSeed !== undefined && nextSeed !== null && Number.isFinite(Number(nextSeed))) {
      resolvedSeed = Number(nextSeed) >>> 0;
    } else {
      resolvedSeed = ((Math.imul(currentSeed ^ 0x6d2b79f5, 1664525) + 1013904223 + (Date.now() & 0xffff)) >>> 0);
      if (resolvedSeed === currentSeed) resolvedSeed = (resolvedSeed + 1) >>> 0;
    }
    startBattle(resolvedMode, resolvedSeed);
    pushCustomEvent('rematch', null, null, {
      mode: resolvedMode,
      seed: resolvedSeed,
      effectText: `新对局已开启（模式：${resolvedMode}，随机种子：${resolvedSeed}）`,
    });
    return { ok: true, mode: resolvedMode, seed: resolvedSeed };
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
    return { ok: true, timeOfDay, timeSpeed, dayNight: computeDayNight(timeOfDay) };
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
      mode: currentMode,
      seed: currentSeed,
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
    setZoneTactic,
    setCustomTactics,
    castOperation,
    collectDrop,
    redeploy,
    treat,
    useFacility,
    rerollFacilityStock,
    triggerSkirmish,
    rematch,
    setTimeOfDay,
    togglePause,
  };
}

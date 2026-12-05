/**
 * Epoch City — Single Source of Truth Specification (`shared/spec.js`).
 * Built completely from scratch. Defines:
 * - Modular/componentized building recipes (map stores assembly recipes, NOT bespoke building meshes)
 * - Urban zones (Downtown, Suburbs, Black Market, Workshop Street, Shops, Training Grounds)
 * - Day/Night cycle config
 * - Sphere-head + Cone-body + Simulated-arm character & detailed weapon descriptors
 * - Strict Damage Multiplier Zones & Dice Clash / Balance / Shock specifications
 * - Operations & Combat card structures and Multiplayer faction slots
 */

export const SIM_CONFIG = {
  TICK_RATE: 20,
  FLOOR_HEIGHT: 4.2,
  GROUND_Y: 0.0,
  SIDEWALK_Y: 0.25,
  DAY_CYCLE_SECONDS: 180,          // Full 24h day-night cycle duration in real seconds
  MAX_AGENTS_PER_PLAYER: 6,        // Cap on active/roster agents commanded per player
  AGENT_COLLISION_RADIUS: 0.65,    // Strict non-clipping separation radius
  STAIR_TIME_PER_FLOOR: 1.5,
  ELEVATOR_TIME_PER_FLOOR: 0.35,
  BASE_MOVE_SPEED: 7.2,            // Scales upward with current Balance ratio
  BALANCE_REGEN_PER_SEC: 14.0,     // Fast out-of-combat Balance recovery
  PREPARED_DURATION_SEC: 14.0,     // 战备卡 duration
  BASE_REDEPLOY_SEC: 18.0,         // Defeat retreat redeploy timer
  TACTICAL_RETREAT_REDEPLOY_SEC: 8.0, // 撤退卡 reduced redeploy timer (no resource loss)
  MEDICAL_REDEPLOY_REDUCTION: 0.6, // Medical care speeds up remaining redeploy by 60%
  PURE_ENERGY_SALVAGE_RATIO: 0.5,  // Opponents recover strictly 50% of dropped Pure Energy (100% of Ammo)
  MAX_TIE_REROLLS: 12,             // Infinite-tie guard for identical clash dice
};

/**
 * Multi-player faction palette (supports 2 to 4+ simultaneous human/AI players).
 */
export const FACTION_PRESETS = [
  { id: 'f1', name: '苍蓝同盟', colorHex: 0x00d4ff, colorCss: '#00d4ff', spawnX: -102, spawnZ: -30 },
  { id: 'f2', name: '绯红议会', colorHex: 0xff3366, colorCss: '#ff3366', spawnX: 102,  spawnZ: 30 },
  { id: 'f3', name: '琥珀财团', colorHex: 0xffb703, colorCss: '#ffb703', spawnX: -18,  spawnZ: -102 },
  { id: 'f4', name: '翠影结社', colorHex: 0x2ec4b6, colorCss: '#2ec4b6', spawnX: 18,   spawnZ: 102 },
];

export const DAMAGE_TYPES = {
  SLASH: 'slash',   // 斩击
  PIERCE: 'pierce', // 穿刺
  BLUNT: 'blunt',   // 打击
};

/**
 * Core Multiplier Zones (extensible registry).
 * Strict rule:
 *   Within each zone, sum all additive modifiers first -> total value V (base 1.0 + sumDeltas).
 *   If V >= 1: multiply by (1 + X), where X = V - 1  (i.e. V).
 *   If V <  1: multiply by 1 / (1 + x), where x = 1 - V.
 */
export const DEFAULT_MULTIPLIER_ZONES = [
  'resistance', // 1. 抗性乘区
  'attacker',   // 2. 攻击方乘区
  'defender',   // 3. 受击方乘区
  'levelDiff',  // 4. 等级差乘区
];

/**
 * Skill tiers & strict probability distributions.
 */
export const SKILL_SLOTS = {
  BASIC_1: 'basic1',       // 常规攻击I (auto weight 3)
  BASIC_2: 'basic2',       // 常规攻击II (auto weight 2)
  SPECIAL: 'special',      // 特攻 (auto weight 1, hand deck weight 3)
  TACTICAL: 'tactical',    // 战技 (manual only, hand deck weight 2)
  FINISHER: 'finisher',    // 决战技 (manual only, hand deck weight 1)
};

export const AUTO_SKILL_WEIGHTS = [
  { slot: SKILL_SLOTS.BASIC_1, weight: 3 },
  { slot: SKILL_SLOTS.BASIC_2, weight: 2 },
  { slot: SKILL_SLOTS.SPECIAL, weight: 1 },
];

export const COMBAT_DECK_WEIGHTS = [
  { slot: SKILL_SLOTS.SPECIAL,  weight: 3 },
  { slot: SKILL_SLOTS.TACTICAL, weight: 2 },
  { slot: SKILL_SLOTS.FINISHER, weight: 1 },
];

export const OPERATION_CARD_TYPES = {
  MOVE: 'move',         // 行动卡: radial cursor selection + mouse-wheel resize -> non-combat target
  PREPARE: 'prepare',   // 战备卡: anti-ambush + first-strike initiative for duration
  GUARD: 'guard',       // 守御卡: Arknights-style position defense with blocking & cover/vantage
  RETREAT: 'retreat',   // 撤退卡: reduced redeploy time, ZERO Pure Energy / Ammo loss
};

export const TACTIC_MODES = {
  PRESS: 'press',       // 强压
  HOLD: 'hold',         // 持衡
  DISENGAGE: 'disengage', // 撤离
};

/**
 * Modular Building Component Types (EVERY building is assembled purely from these module IDs).
 */
export const MODULE_TYPES = {
  STAIRWELL: 'stairwell',     // 独立楼梯井组件
  ELEVATOR: 'elevator',       // 独立电梯井组件
  ROOM_LOBBY: 'room_lobby',   // 门厅/出入口房间组件
  ROOM_OFFICE: 'room_office', // 商业/办公掩体房间组件
  ROOM_SHOP: 'room_shop',     // 商店组件（强化卡牌/道具）
  ROOM_WORKSHOP: 'room_workshop', // 工坊组件（武器/装备/弹药）
  ROOM_BLACKMARKET: 'room_blackmarket', // 黑市组件（纯能/稀有招募/违禁强化）
  ROOM_TRAINING: 'room_training', // 训练场组件（培养升级/学习战术）
  ROOM_CLINIC: 'room_clinic', // 医疗室组件（加速撤退代理人再部署/回血）
  ROOM_SNIPER_DECK: 'room_sniper_deck', // 狙击观测层/高台组件（远程狙击塔加成）
  ROOM_CONTROL: 'room_control', // 占领中枢房间组件（改变楼栋所有权的核心点）
};

export const DISTRICT_ZONES = {
  DOWNTOWN: 'downtown',       // 中心城区
  SUBURB: 'suburb',           // 郊区
  WORKSHOP_STREET: 'workshop_street', // 工坊街
  BLACK_MARKET: 'black_market',       // 黑市
};

/**
 * Modular City Map Blueprint:
 * Stores ONLY how each building is composed from modular floor/room/stairwell/elevator components!
 */
export const CITY_MAP_BLUEPRINT = {
  bounds: { minX: -220, maxX: 220, minZ: -170, maxZ: 170 },
  zones: [
    { id: 'z_downtown', type: DISTRICT_ZONES.DOWNTOWN, label: '中心城区', x: 0, z: 0, w: 128, d: 108 },
    { id: 'z_workshop', type: DISTRICT_ZONES.WORKSHOP_STREET, label: '工坊街', x: -108, z: 62, w: 76, d: 108 },
    { id: 'z_blackmarket', type: DISTRICT_ZONES.BLACK_MARKET, label: '暗影黑市', x: 108, z: -62, w: 76, d: 108 },
    { id: 'z_suburb_w', type: DISTRICT_ZONES.SUBURB, label: '西郊片区', x: -144, z: -56, w: 136, d: 112 },
    { id: 'z_suburb_e', type: DISTRICT_ZONES.SUBURB, label: '东郊片区', x: 144, z: 56, w: 136, d: 112 },
  ],
  roads: [
    // Main urban arterial avenues & cross-district street grid (440m x 340m miniature city)
    { id: 'r_ew_main',    x1: -206, z1: 0,    x2: 206, z2: 0,    width: 12, kind: 'avenue' },
    { id: 'r_ns_main',    x1: 0,    z1: -156, x2: 0,   z2: 156,  width: 12, kind: 'avenue' },
    { id: 'r_ew_north',   x1: -196, z1: -58,  x2: 196, z2: -58,  width: 8,  kind: 'street' },
    { id: 'r_ew_south',   x1: -196, z1: 58,   x2: 196, z2: 58,   width: 8,  kind: 'street' },
    { id: 'r_ew_outer_n', x1: -188, z1: -118, x2: 188, z2: -118, width: 7,  kind: 'street' },
    { id: 'r_ew_outer_s', x1: -188, z1: 118,  x2: 188, z2: 118,  width: 7,  kind: 'street' },
    { id: 'r_ns_west',    x1: -68,  z1: -146, x2: -68, z2: 146,  width: 8,  kind: 'street' },
    { id: 'r_ns_east',    x1: 68,   z1: -146, x2: 68,  z2: 146,  width: 8,  kind: 'street' },
    { id: 'r_ns_outer_w', x1: -146, z1: -140, x2: -146, z2: 140, width: 7,  kind: 'street' },
    { id: 'r_ns_outer_e', x1: 146,  z1: -140, x2: 146,  z2: 140, width: 7,  kind: 'street' },
  ],
  buildings: [
    // --- DOWNTOWN MULTI-STORY MODULAR TOWERS (8 towers, 5F-10F) ---
    {
      id: 'b_central_spire',
      name: '中心塔楼',
      zone: DISTRICT_ZONES.DOWNTOWN,
      capturable: true,
      initialOwner: null,
      x: -24, z: -24, width: 18, depth: 16, entranceSide: 'south',
      cores: [
        { type: MODULE_TYPES.STAIRWELL, corner: 'nw' },
        { type: MODULE_TYPES.ELEVATOR, corner: 'ne' },
      ],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_SHOP] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_SNIPER_DECK] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_SNIPER_DECK] },
        { rooms: [MODULE_TYPES.ROOM_SNIPER_DECK, MODULE_TYPES.ROOM_CONTROL] },
      ],
    },
    {
      id: 'b_civic_exchange',
      name: '中城商业厦',
      zone: DISTRICT_ZONES.DOWNTOWN,
      capturable: true,
      initialOwner: null,
      x: 24, z: 24, width: 18, depth: 16, entranceSide: 'north',
      cores: [
        { type: MODULE_TYPES.STAIRWELL, corner: 'se' },
        { type: MODULE_TYPES.ELEVATOR, corner: 'sw' },
      ],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_SHOP] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_SHOP] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_SNIPER_DECK] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_SNIPER_DECK, MODULE_TYPES.ROOM_CONTROL] },
      ],
    },
    {
      id: 'b_watchtower_ne',
      name: '东望哨塔楼',
      zone: DISTRICT_ZONES.DOWNTOWN,
      capturable: true,
      initialOwner: 'f2',
      x: 26, z: -24, width: 16, depth: 14, entranceSide: 'west',
      cores: [
        { type: MODULE_TYPES.STAIRWELL, corner: 'ne' },
        { type: MODULE_TYPES.ELEVATOR, corner: 'se' },
      ],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_SNIPER_DECK] },
        { rooms: [MODULE_TYPES.ROOM_SNIPER_DECK, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },
    {
      id: 'b_watchtower_sw',
      name: '西望哨塔楼',
      zone: DISTRICT_ZONES.DOWNTOWN,
      capturable: true,
      initialOwner: 'f1',
      x: -26, z: 24, width: 16, depth: 14, entranceSide: 'east',
      cores: [
        { type: MODULE_TYPES.STAIRWELL, corner: 'sw' },
        { type: MODULE_TYPES.ELEVATOR, corner: 'nw' },
      ],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_SNIPER_DECK] },
        { rooms: [MODULE_TYPES.ROOM_SNIPER_DECK, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },
    {
      id: 'b_downtown_clinic_nw',
      name: '中城急救中心',
      zone: DISTRICT_ZONES.DOWNTOWN,
      capturable: true,
      initialOwner: null,
      x: -50, z: -26, width: 14, depth: 14, entranceSide: 'south',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'nw' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_CLINIC, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_SNIPER_DECK, MODULE_TYPES.ROOM_OFFICE] },
      ],
    },
    {
      id: 'b_downtown_plaza_se',
      name: '东区银穹商厦',
      zone: DISTRICT_ZONES.DOWNTOWN,
      capturable: true,
      initialOwner: null,
      x: 50, z: 26, width: 14, depth: 14, entranceSide: 'north',
      cores: [
        { type: MODULE_TYPES.STAIRWELL, corner: 'se' },
        { type: MODULE_TYPES.ELEVATOR, corner: 'ne' },
      ],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_SHOP] },
        { rooms: [MODULE_TYPES.ROOM_SHOP, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_SNIPER_DECK] },
        { rooms: [MODULE_TYPES.ROOM_SNIPER_DECK, MODULE_TYPES.ROOM_OFFICE] },
      ],
    },
    {
      id: 'b_skybridge_tower_sw',
      name: '西城观察大厦',
      zone: DISTRICT_ZONES.DOWNTOWN,
      capturable: true,
      initialOwner: null,
      x: -50, z: 26, width: 14, depth: 14, entranceSide: 'north',
      cores: [
        { type: MODULE_TYPES.STAIRWELL, corner: 'sw' },
        { type: MODULE_TYPES.ELEVATOR, corner: 'se' },
      ],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_SHOP] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_SNIPER_DECK, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_SNIPER_DECK, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },
    {
      id: 'b_clock_spire_ne',
      name: '钟塔金融楼',
      zone: DISTRICT_ZONES.DOWNTOWN,
      capturable: true,
      initialOwner: null,
      x: 50, z: -26, width: 14, depth: 14, entranceSide: 'south',
      cores: [
        { type: MODULE_TYPES.STAIRWELL, corner: 'ne' },
        { type: MODULE_TYPES.ELEVATOR, corner: 'nw' },
      ],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_SHOP] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_SNIPER_DECK] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_SNIPER_DECK, MODULE_TYPES.ROOM_CONTROL] },
      ],
    },

    // --- WORKSHOP STREET (工坊街: weapons, gear, ammo & southern training, 4 buildings) ---
    {
      id: 'b_workshop_main',
      name: '工坊街·军械总坊',
      zone: DISTRICT_ZONES.WORKSHOP_STREET,
      capturable: true,
      initialOwner: null,
      x: -102, z: 30, width: 18, depth: 14, entranceSide: 'east',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'sw' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_WORKSHOP] },
        { rooms: [MODULE_TYPES.ROOM_WORKSHOP, MODULE_TYPES.ROOM_SHOP] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_WORKSHOP] },
        { rooms: [MODULE_TYPES.ROOM_WORKSHOP, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },
    {
      id: 'b_workshop_forge',
      name: '重锻铸造工坊',
      zone: DISTRICT_ZONES.WORKSHOP_STREET,
      capturable: true,
      initialOwner: null,
      x: -124, z: 86, width: 16, depth: 14, entranceSide: 'north',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'sw' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_WORKSHOP] },
        { rooms: [MODULE_TYPES.ROOM_WORKSHOP, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_WORKSHOP] },
      ],
    },
    {
      id: 'b_training_dojo',
      name: '南区实战训练场',
      zone: DISTRICT_ZONES.WORKSHOP_STREET,
      capturable: true,
      initialOwner: 'f1',
      x: -88, z: 86, width: 16, depth: 14, entranceSide: 'north',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'se' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_TRAINING] },
        { rooms: [MODULE_TYPES.ROOM_TRAINING, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_TRAINING, MODULE_TYPES.ROOM_OFFICE] },
      ],
    },
    {
      id: 'b_workshop_depot',
      name: '工坊街·弹药储库',
      zone: DISTRICT_ZONES.WORKSHOP_STREET,
      capturable: true,
      initialOwner: null,
      x: -36, z: 86, width: 16, depth: 12, entranceSide: 'north',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'sw' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_WORKSHOP] },
        { rooms: [MODULE_TYPES.ROOM_WORKSHOP, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },

    // --- BLACK MARKET (暗影黑市: pure energy, rare cards/recruits & northern training, 4 buildings) ---
    {
      id: 'b_blackmarket_hub',
      name: '暗影黑市总阁',
      zone: DISTRICT_ZONES.BLACK_MARKET,
      capturable: true,
      initialOwner: null,
      x: 102, z: -30, width: 18, depth: 14, entranceSide: 'west',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'ne' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_BLACKMARKET] },
        { rooms: [MODULE_TYPES.ROOM_BLACKMARKET, MODULE_TYPES.ROOM_SHOP] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_BLACKMARKET] },
        { rooms: [MODULE_TYPES.ROOM_BLACKMARKET, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },
    {
      id: 'b_blackmarket_vault',
      name: '密约纯能金库',
      zone: DISTRICT_ZONES.BLACK_MARKET,
      capturable: true,
      initialOwner: null,
      x: 124, z: -86, width: 16, depth: 14, entranceSide: 'south',
      cores: [
        { type: MODULE_TYPES.STAIRWELL, corner: 'ne' },
        { type: MODULE_TYPES.ELEVATOR, corner: 'nw' },
      ],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_BLACKMARKET] },
        { rooms: [MODULE_TYPES.ROOM_BLACKMARKET, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_BLACKMARKET] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_BLACKMARKET] },
        { rooms: [MODULE_TYPES.ROOM_SNIPER_DECK, MODULE_TYPES.ROOM_CONTROL] },
      ],
    },
    {
      id: 'b_training_east',
      name: '北区战术演武馆',
      zone: DISTRICT_ZONES.BLACK_MARKET,
      capturable: true,
      initialOwner: 'f2',
      x: 88, z: -86, width: 16, depth: 14, entranceSide: 'south',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'nw' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_TRAINING] },
        { rooms: [MODULE_TYPES.ROOM_TRAINING, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_TRAINING, MODULE_TYPES.ROOM_OFFICE] },
      ],
    },
    {
      id: 'b_blackmarket_alley',
      name: '夜雾暗巷交易所',
      zone: DISTRICT_ZONES.BLACK_MARKET,
      capturable: true,
      initialOwner: null,
      x: 36, z: -86, width: 16, depth: 12, entranceSide: 'south',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'ne' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_BLACKMARKET] },
        { rooms: [MODULE_TYPES.ROOM_BLACKMARKET, MODULE_TYPES.ROOM_SHOP] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },

    // --- SUBURB OUTPOSTS, SHOPS, RELAYS & MEDICAL BASES (8 buildings, 2F-4F) ---
    {
      id: 'b_suburb_hq_w',
      name: '西郊据点与医疗站',
      zone: DISTRICT_ZONES.SUBURB,
      capturable: false,
      initialOwner: 'f1',
      x: -116, z: -30, width: 18, depth: 14, entranceSide: 'east',
      cores: [
        { type: MODULE_TYPES.STAIRWELL, corner: 'nw' },
        { type: MODULE_TYPES.ELEVATOR, corner: 'sw' },
      ],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_WORKSHOP, MODULE_TYPES.ROOM_TRAINING] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },
    {
      id: 'b_suburb_hq_e',
      name: '东郊据点与医疗站',
      zone: DISTRICT_ZONES.SUBURB,
      capturable: false,
      initialOwner: 'f2',
      x: 116, z: 30, width: 18, depth: 14, entranceSide: 'west',
      cores: [
        { type: MODULE_TYPES.STAIRWELL, corner: 'se' },
        { type: MODULE_TYPES.ELEVATOR, corner: 'ne' },
      ],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_WORKSHOP, MODULE_TYPES.ROOM_TRAINING] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },
    {
      id: 'b_suburb_shop_n',
      name: '北郊补给商店',
      zone: DISTRICT_ZONES.SUBURB,
      capturable: true,
      initialOwner: null,
      x: -36, z: -86, width: 15, depth: 12, entranceSide: 'south',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'nw' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_SHOP] },
        { rooms: [MODULE_TYPES.ROOM_SHOP, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },
    {
      id: 'b_suburb_shop_s',
      name: '南郊补给商店',
      zone: DISTRICT_ZONES.SUBURB,
      capturable: true,
      initialOwner: null,
      x: 36, z: 86, width: 15, depth: 12, entranceSide: 'north',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'se' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_SHOP] },
        { rooms: [MODULE_TYPES.ROOM_SHOP, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },
    {
      id: 'b_suburb_relay_nw',
      name: '西郊通信高塔',
      zone: DISTRICT_ZONES.SUBURB,
      capturable: true,
      initialOwner: null,
      x: -106, z: -86, width: 14, depth: 14, entranceSide: 'south',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'nw' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_SNIPER_DECK, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },
    {
      id: 'b_suburb_relay_se',
      name: '东郊雷达高塔',
      zone: DISTRICT_ZONES.SUBURB,
      capturable: true,
      initialOwner: null,
      x: 106, z: 86, width: 14, depth: 14, entranceSide: 'north',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'se' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_OFFICE, MODULE_TYPES.ROOM_CLINIC] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_OFFICE] },
        { rooms: [MODULE_TYPES.ROOM_SNIPER_DECK, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },
    {
      id: 'b_outer_outpost_w',
      name: '西陲旧厂房',
      zone: DISTRICT_ZONES.SUBURB,
      capturable: true,
      initialOwner: null,
      x: -176, z: -26, width: 16, depth: 14, entranceSide: 'east',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'nw' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_WORKSHOP] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },
    {
      id: 'b_outer_outpost_e',
      name: '东陲物流站',
      zone: DISTRICT_ZONES.SUBURB,
      capturable: true,
      initialOwner: null,
      x: 176, z: 26, width: 16, depth: 14, entranceSide: 'west',
      cores: [{ type: MODULE_TYPES.STAIRWELL, corner: 'se' }],
      floors: [
        { rooms: [MODULE_TYPES.ROOM_LOBBY, MODULE_TYPES.ROOM_SHOP] },
        { rooms: [MODULE_TYPES.ROOM_CONTROL, MODULE_TYPES.ROOM_SNIPER_DECK] },
      ],
    },
  ],
};

/**
 * Character Archetype Catalog — Sphere Head (round/dot eyes) + Cone Body + Accessories + Detailed Weapons.
 * Weapons consume Pure Energy; firearm archetypes ALSO consume Ammo.
 */
export const AGENT_ARCHETYPES = [
  {
    id: 'katana_duelist',
    name: '白刃·零',
    title: '太刀剑客',
    weaponType: 'katana',          // 精密太刀
    usesAmmo: false,
    isRanged: false,
    attackRange: 2.8,
    blockCapacity: 2,
    eyeStyle: 'round',             // 圆圆眼
    outfit: { coneColor: 0x1e293b, trimColor: 0x38bdf8, accessory: 'scarf_katana', hat: 'none' },
    baseStats: { level: 12, maxHp: 135, maxBalance: 100, maxPureEnergy: 100, maxAmmo: 0 },
    resistances: { slash: 0.75, pierce: 1.0, blunt: 1.25 },
    skills: {
      basic1:   { id: 'k_b1', name: '居合斩',   pureCost: 5,  ammoCost: 0, dice: [{ min: 3, max: 10, type: 'slash' }, { min: 2, max: 9, type: 'slash' }] },
      basic2:   { id: 'k_b2', name: '二连突',   pureCost: 8,  ammoCost: 0, dice: [{ min: 3, max: 11, type: 'pierce' }, { min: 4, max: 12, type: 'slash' }] },
      special:  { id: 'k_sp', name: '疾风四闪', pureCost: 14, ammoCost: 0, dice: [{ min: 1, max: 12, type: 'slash' }, { min: 1, max: 12, type: 'slash' }, { min: 1, max: 12, type: 'slash' }, { min: 1, max: 20, type: 'slash' }] },
      tactical: { id: 'k_tc', name: '断钢架势', pureCost: 18, ammoCost: 0, dice: [{ min: 6, max: 15, type: 'slash' }, { min: 5, max: 15, type: 'slash' }, { min: 4, max: 16, type: 'pierce' }] },
      finisher: { id: 'k_fn', name: '明镜一闪', pureCost: 30, ammoCost: 0, dice: [{ min: 8, max: 22, type: 'slash' }, { min: 6, max: 20, type: 'slash' }, { min: 8, max: 24, type: 'slash' }] },
    },
  },
  {
    id: 'sniper_owl',
    name: '长夜·鸮',
    title: '高台狙击手',
    weaponType: 'sniper_rifle',    // 精密电磁狙击步枪
    usesAmmo: true,
    isRanged: true,
    attackRange: 26.0,
    blockCapacity: 1,
    eyeStyle: 'dot',               // 豆豆眼
    outfit: { coneColor: 0x334155, trimColor: 0xf59e0b, accessory: 'cloak_cape', hat: 'goggles' },
    baseStats: { level: 12, maxHp: 98, maxBalance: 105, maxPureEnergy: 90, maxAmmo: 18 },
    resistances: { slash: 1.35, pierce: 0.85, blunt: 1.1 },
    skills: {
      basic1:   { id: 's_b1', name: '精准点射', pureCost: 4,  ammoCost: 1, dice: [{ min: 4, max: 12, type: 'pierce' }] },
      basic2:   { id: 's_b2', name: '双发速射', pureCost: 7,  ammoCost: 2, dice: [{ min: 3, max: 10, type: 'pierce' }, { min: 3, max: 11, type: 'pierce' }] },
      special:  { id: 's_sp', name: '穿甲狙杀', pureCost: 13, ammoCost: 2, dice: [{ min: 5, max: 18, type: 'pierce' }, { min: 3, max: 13, type: 'pierce' }] },
      tactical: { id: 's_tc', name: '高空压制', pureCost: 16, ammoCost: 3, dice: [{ min: 4, max: 14, type: 'pierce' }, { min: 4, max: 14, type: 'pierce' }, { min: 5, max: 16, type: 'pierce' }] },
      finisher: { id: 's_fn', name: '贯楼一击', pureCost: 28, ammoCost: 4, dice: [{ min: 10, max: 28, type: 'pierce' }, { min: 8, max: 22, type: 'pierce' }] },
    },
  },
  {
    id: 'halberd_bastion',
    name: '铁幕·岳',
    title: '阵地重卫',
    weaponType: 'halberd',         // 精工重型战戟
    usesAmmo: false,
    isRanged: false,
    attackRange: 3.3,
    blockCapacity: 3,
    eyeStyle: 'dot',               // 豆豆眼
    outfit: { coneColor: 0x27272a, trimColor: 0x10b981, accessory: 'shoulder_mantle', hat: 'beret' },
    baseStats: { level: 13, maxHp: 185, maxBalance: 120, maxPureEnergy: 110, maxAmmo: 0 },
    resistances: { slash: 0.85, pierce: 0.85, blunt: 0.75 },
    skills: {
      basic1:   { id: 'h_b1', name: '横扫立威', pureCost: 6,  ammoCost: 0, dice: [{ min: 4, max: 11, type: 'blunt' }, { min: 3, max: 10, type: 'slash' }] },
      basic2:   { id: 'h_b2', name: '重戟震地', pureCost: 9,  ammoCost: 0, dice: [{ min: 5, max: 13, type: 'blunt' }, { min: 3, max: 11, type: 'blunt' }] },
      special:  { id: 'h_sp', name: '铁壁反冲', pureCost: 14, ammoCost: 0, dice: [{ min: 5, max: 14, type: 'blunt' }, { min: 4, max: 14, type: 'blunt' }, { min: 3, max: 15, type: 'slash' }] },
      tactical: { id: 'h_tc', name: '固守连环', pureCost: 18, ammoCost: 0, dice: [{ min: 6, max: 16, type: 'blunt' }, { min: 6, max: 16, type: 'blunt' }, { min: 5, max: 15, type: 'slash' }] },
      finisher: { id: 'h_fn', name: '崩山裂阵', pureCost: 32, ammoCost: 0, dice: [{ min: 9, max: 24, type: 'blunt' }, { min: 9, max: 24, type: 'blunt' }] },
    },
  },
  {
    id: 'carbine_raider',
    name: '火花·凛',
    title: '突击枪手',
    weaponType: 'assault_rifle',   // 精密突击步枪
    usesAmmo: true,
    isRanged: true,
    attackRange: 14.0,
    blockCapacity: 1,
    eyeStyle: 'round',             // 圆圆眼
    outfit: { coneColor: 0x3b1d36, trimColor: 0xf43f5e, accessory: 'ammo_strap', hat: 'cap' },
    baseStats: { level: 11, maxHp: 118, maxBalance: 95, maxPureEnergy: 95, maxAmmo: 30 },
    resistances: { slash: 1.15, pierce: 0.9, blunt: 1.0 },
    skills: {
      basic1:   { id: 'c_b1', name: '三发点射', pureCost: 5,  ammoCost: 2, dice: [{ min: 2, max: 9, type: 'pierce' }, { min: 2, max: 9, type: 'pierce' }] },
      basic2:   { id: 'c_b2', name: '压制连射', pureCost: 8,  ammoCost: 3, dice: [{ min: 2, max: 10, type: 'pierce' }, { min: 2, max: 10, type: 'pierce' }, { min: 2, max: 10, type: 'pierce' }] },
      special:  { id: 'c_sp', name: '近距倾泻', pureCost: 13, ammoCost: 4, dice: [{ min: 3, max: 12, type: 'pierce' }, { min: 3, max: 12, type: 'pierce' }, { min: 4, max: 14, type: 'blunt' }] },
      tactical: { id: 'c_tc', name: '战术穿插', pureCost: 17, ammoCost: 5, dice: [{ min: 4, max: 14, type: 'pierce' }, { min: 4, max: 15, type: 'pierce' }, { min: 5, max: 16, type: 'pierce' }] },
      finisher: { id: 'c_fn', name: '全弹暴走', pureCost: 26, ammoCost: 8, dice: [{ min: 6, max: 18, type: 'pierce' }, { min: 6, max: 18, type: 'pierce' }, { min: 6, max: 20, type: 'pierce' }, { min: 6, max: 22, type: 'pierce' }] },
    },
  },
  {
    id: 'twinblade_phantom',
    name: '影梭·狐',
    title: '双刃潜袭者',
    weaponType: 'twin_daggers',    // 精工双刃匕首
    usesAmmo: false,
    isRanged: false,
    attackRange: 2.5,
    blockCapacity: 1,
    eyeStyle: 'round',             // 圆圆眼
    outfit: { coneColor: 0x172554, trimColor: 0xa855f7, accessory: 'hood_ribbon', hat: 'tophat' },
    baseStats: { level: 13, maxHp: 112, maxBalance: 115, maxPureEnergy: 105, maxAmmo: 0 },
    resistances: { slash: 0.9, pierce: 0.9, blunt: 1.3 },
    skills: {
      basic1:   { id: 't_b1', name: '交错割裂', pureCost: 4,  ammoCost: 0, dice: [{ min: 2, max: 9, type: 'slash' }, { min: 2, max: 9, type: 'pierce' }] },
      basic2:   { id: 't_b2', name: '影步三刃', pureCost: 7,  ammoCost: 0, dice: [{ min: 2, max: 10, type: 'slash' }, { min: 2, max: 10, type: 'slash' }, { min: 3, max: 11, type: 'pierce' }] },
      special:  { id: 't_sp', name: '背刺连环', pureCost: 12, ammoCost: 0, dice: [{ min: 3, max: 13, type: 'pierce' }, { min: 3, max: 13, type: 'slash' }, { min: 4, max: 16, type: 'pierce' }] },
      tactical: { id: 't_tc', name: '幽影绞杀', pureCost: 18, ammoCost: 0, dice: [{ min: 5, max: 16, type: 'slash' }, { min: 5, max: 16, type: 'pierce' }, { min: 5, max: 17, type: 'slash' }] },
      finisher: { id: 't_fn', name: '千刃绝影', pureCost: 30, ammoCost: 0, dice: [{ min: 7, max: 20, type: 'slash' }, { min: 7, max: 20, type: 'pierce' }, { min: 7, max: 22, type: 'slash' }, { min: 8, max: 24, type: 'pierce' }] },
    },
  },
];

/**
 * Deterministic Modular Anchor Geometry (shared strictly by Logic & 3D Renderer to prevent clipping!).
 */
export function getFloorY(floorIndex) {
  return SIM_CONFIG.SIDEWALK_Y + floorIndex * SIM_CONFIG.FLOOR_HEIGHT;
}

export function getCoreLocalOffset(building, corner) {
  const halfW = building.width / 2;
  const halfD = building.depth / 2;
  const insetX = Math.max(1.8, halfW - 2.2);
  const insetZ = Math.max(1.8, halfD - 2.2);
  switch (corner) {
    case 'nw': return { x: -insetX, z: -insetZ };
    case 'ne': return { x:  insetX, z: -insetZ };
    case 'sw': return { x: -insetX, z:  insetZ };
    case 'se':
    default:   return { x:  insetX, z:  insetZ };
  }
}

export function getBuildingEntranceWorld(building) {
  const hw = building.width / 2;
  const hd = building.depth / 2;
  const pad = 2.0;
  switch (building.entranceSide) {
    case 'north': return { x: building.x, y: SIM_CONFIG.SIDEWALK_Y, z: building.z - hd - pad };
    case 'south': return { x: building.x, y: SIM_CONFIG.SIDEWALK_Y, z: building.z + hd + pad };
    case 'west':  return { x: building.x - hw - pad, y: SIM_CONFIG.SIDEWALK_Y, z: building.z };
    case 'east':
    default:      return { x: building.x + hw + pad, y: SIM_CONFIG.SIDEWALK_Y, z: building.z };
  }
}

export function getRoomWorldCenter(building, floorIndex, roomIdx = 0) {
  const roomCount = Math.max(1, building.floors[floorIndex]?.rooms?.length || 2);
  const span = building.width * 0.44;
  const offsetX = roomCount === 1 ? 0 : (roomIdx === 0 ? -span * 0.5 : span * 0.5);
  return {
    x: building.x + offsetX,
    y: getFloorY(floorIndex),
    z: building.z + (building.entranceSide === 'north' ? -1.0 : 1.0),
  };
}

export function getCoreWorldPos(building, coreType, floorIndex) {
  const core = (building.cores || []).find((c) => c.type === coreType);
  if (!core) return { x: building.x, y: getFloorY(floorIndex), z: building.z };
  const off = getCoreLocalOffset(building, core.corner);
  return {
    x: building.x + off.x,
    y: getFloorY(floorIndex),
    z: building.z + off.z,
  };
}

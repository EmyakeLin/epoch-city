/**
 * Epoch City Canvas GUI — Canonical State & Interactive Data Model.
 * Strictly aligned with `shared/spec.js` (4 factions, 6 roster slots, 3:2:1 skill decks,
 * 4-zone multiplier math, 1v1 & 2v1 dice clash, programmable tactics, urban facilities).
 */
(function initData(globalScope) {
  'use strict';

  const ns = (globalScope.EpochGUI = globalScope.EpochGUI || {});
  const { COLOR } = ns.TOKENS;

  const DAY_PHASES = [
    { id: 'day', label: '白天', clockText: '10:40', progress: 0.34, backdrop: COLOR.backdropDay, sunVisible: true },
    { id: 'dusk', label: '黄昏', clockText: '17:50', progress: 0.68, backdrop: COLOR.backdropDusk, sunVisible: true },
    { id: 'night', label: '夜晚', clockText: '22:15', progress: 0.88, backdrop: COLOR.backdropNight, sunVisible: false },
    { id: 'dawn', label: '黎明', clockText: '06:05', progress: 0.12, backdrop: COLOR.backdropDawn, sunVisible: true },
  ];

  const VIEWPOINT_MODES = [
    { id: 'city', label: '城市总览' },
    { id: 'slice', label: '楼栋切层' },
    { id: 'agent', label: '角色聚焦' },
  ];

  const FACTION_LIST = [
    { id: 'f1', name: '苍蓝同盟', isPlayer: true, color: COLOR.factionBlue, soft: COLOR.factionBlueTint, buildings: 4, funds: 2480, pureEnergy: 640, activeAgents: 5 },
    { id: 'f2', name: '绯红议会', isPlayer: false, color: COLOR.factionRed, soft: COLOR.factionRedTint, buildings: 3, funds: 2150, pureEnergy: 510, activeAgents: 5 },
    { id: 'f3', name: '琥珀财团', isPlayer: false, color: COLOR.factionAmber, soft: COLOR.factionAmberTint, buildings: 2, funds: 3120, pureEnergy: 420, activeAgents: 4 },
    { id: 'f4', name: '翠影结社', isPlayer: false, color: COLOR.factionJade, soft: COLOR.factionJadeTint, buildings: 1, funds: 1790, pureEnergy: 580, activeAgents: 4 },
  ];

  const MISSIONS = [
    {
      id: 'm1',
      tag: '占领',
      title: '控制中心塔楼 4F 占领中枢',
      detail: '推进中 · 中心城区主控楼栋',
      progress: 0.68,
      progressText: '68%',
      priority: 'primary',
    },
    {
      id: 'm2',
      tag: '通道',
      title: '稳固工坊街至中心城区补给线',
      detail: '已守御 2 处路口 · 余 1 处待布防',
      progress: 0.66,
      progressText: '2/3',
      priority: 'normal',
    },
    {
      id: 'm3',
      tag: '设施',
      title: '暗影黑市完成纯能整备并防伏击',
      detail: '高危区域 · 建议先施放战备卡',
      progress: 0.35,
      progressText: '预警',
      priority: 'danger',
    },
  ];

  const OPERATION_CARDS = [
    {
      id: 'move',
      hotkey: '1',
      name: '行动卡',
      tag: '两段选区',
      ruleLine1: '滚轮缩放选区半径',
      ruleLine2: '仅选非交战目标',
      accent: COLOR.factionBlue,
    },
    {
      id: 'prepare',
      hotkey: '2',
      name: '战备卡',
      tag: '持续 14s',
      ruleLine1: '反伏击与警戒状态',
      ruleLine2: '突遇接战抢占先手',
      accent: COLOR.factionAmber,
    },
    {
      id: 'guard',
      hotkey: '3',
      name: '守御卡',
      tag: '阵地阻挡',
      ruleLine1: '定点镇守与掩体减伤',
      ruleLine2: '高台狙击享射程加成',
      accent: COLOR.factionJade,
    },
    {
      id: 'retreat',
      hotkey: '4',
      name: '撤退卡',
      tag: '零损耗',
      ruleLine1: '再部署缩短至 8s',
      ruleLine2: '保留全部纯能与弹药',
      accent: COLOR.inkDark,
    },
  ];

  const NON_COMBAT_TARGETS = [
    { id: 't_ground', label: '城区指定地块', kind: '地块' },
    { id: 't_spire', label: '中心塔楼 4F 中枢', kind: '可占领楼栋' },
    { id: 't_blackmarket', label: '暗影黑市总阁', kind: '黑市 · 高危' },
    { id: 't_workshop', label: '工坊街军械总坊', kind: '工坊街' },
    { id: 't_shop', label: '北郊补给商店', kind: '商店' },
    { id: 't_training', label: '南区实战训练场', kind: '训练场' },
  ];

  const SKILL_CATALOG = {
    katana_duelist: {
      autoLabel: '常规I · 居合斩',
      special: { id: 'k_sp', tier: 'special', tierLabel: '特攻', name: '疾风四闪', diceText: '3x[1~12]+1x[1~20]', dmgType: 'slash', pureCost: 14, ammoCost: 0 },
      tactical: { id: 'k_tc', tier: 'tactical', tierLabel: '战技', name: '断钢架势', diceText: '2x[5~15]+1x[4~16]', dmgType: 'slash', pureCost: 18, ammoCost: 0 },
      finisher: { id: 'k_fn', tier: 'finisher', tierLabel: '决战技', name: '明镜一闪', diceText: '3x[6~24]', dmgType: 'slash', pureCost: 30, ammoCost: 0 },
    },
    carbine_raider: {
      autoLabel: '常规II · 压制连射',
      special: { id: 'c_sp', tier: 'special', tierLabel: '特攻', name: '近距倾泻', diceText: '2x[3~12]+1x[4~14]', dmgType: 'pierce', pureCost: 13, ammoCost: 4 },
      tactical: { id: 'c_tc', tier: 'tactical', tierLabel: '战技', name: '战术穿插', diceText: '3x[4~16]', dmgType: 'pierce', pureCost: 17, ammoCost: 5 },
      finisher: { id: 'c_fn', tier: 'finisher', tierLabel: '决战技', name: '全弹暴走', diceText: '4x[6~22]', dmgType: 'pierce', pureCost: 26, ammoCost: 8 },
    },
  };

  function drawWeightedSkill(archetypeId) {
    const pool = SKILL_CATALOG[archetypeId];
    const roll = Math.random() * 6;
    if (roll < 3) return Object.assign({}, pool.special);
    if (roll < 5) return Object.assign({}, pool.tactical);
    return Object.assign({}, pool.finisher);
  }

  function createInitialAgents() {
    return [
      {
        id: 'ag_1',
        archetypeId: 'katana_duelist',
        name: '白刃·零',
        role: '太刀剑客',
        level: 12,
        onField: true,
        status: 'combat',
        statusLabel: '交战中',
        location: '中心塔楼 4F',
        hp: 112,
        maxHp: 135,
        hpVisual: 112,
        balance: 84,
        maxBalance: 100,
        balanceVisual: 84,
        pureEnergy: 78,
        maxPureEnergy: 100,
        usesAmmo: false,
        ammo: 0,
        maxAmmo: 0,
        blockCapacity: 2,
        eyeStyle: 'round',
        hat: 'none',
        accessory: 'scarf_katana',
        coneColor: '#1E293B',
        trimColor: '#0F62FE',
        redeployRemain: 0,
        redeployTotal: 0,
        medicalUsed: false,
        deck: {
          autoActive: '常规I',
          slotQ: Object.assign({}, SKILL_CATALOG.katana_duelist.special),
          slotE: Object.assign({}, SKILL_CATALOG.katana_duelist.finisher),
          nextGhost: Object.assign({}, SKILL_CATALOG.katana_duelist.tactical),
          flashQ: 0,
          flashE: 0,
        },
      },
      {
        id: 'ag_2',
        archetypeId: 'carbine_raider',
        name: '火花·凛',
        role: '突击枪手',
        level: 11,
        onField: true,
        status: 'combat',
        statusLabel: '交战中',
        location: '中心塔楼 4F',
        hp: 96,
        maxHp: 118,
        hpVisual: 96,
        balance: 72,
        maxBalance: 95,
        balanceVisual: 72,
        pureEnergy: 64,
        maxPureEnergy: 95,
        usesAmmo: true,
        ammo: 22,
        maxAmmo: 30,
        blockCapacity: 1,
        eyeStyle: 'round',
        hat: 'cap',
        accessory: 'ammo_strap',
        coneColor: '#4A2040',
        trimColor: '#D62828',
        redeployRemain: 0,
        redeployTotal: 0,
        medicalUsed: false,
        deck: {
          autoActive: '常规II',
          slotQ: Object.assign({}, SKILL_CATALOG.carbine_raider.tactical),
          slotE: Object.assign({}, SKILL_CATALOG.carbine_raider.special),
          nextGhost: Object.assign({}, SKILL_CATALOG.carbine_raider.finisher),
          flashQ: 0,
          flashE: 0,
        },
      },
      {
        id: 'ag_3',
        archetypeId: 'halberd_bastion',
        name: '铁幕·岳',
        role: '阵地重卫',
        level: 13,
        onField: true,
        status: 'guard',
        statusLabel: '守御镇守',
        location: '工坊街北口',
        hp: 185,
        maxHp: 185,
        hpVisual: 185,
        balance: 120,
        maxBalance: 120,
        balanceVisual: 120,
        pureEnergy: 102,
        maxPureEnergy: 110,
        usesAmmo: false,
        ammo: 0,
        maxAmmo: 0,
        blockCapacity: 3,
        eyeStyle: 'dot',
        hat: 'beret',
        accessory: 'shoulder_mantle',
        coneColor: '#272A2E',
        trimColor: '#0E8566',
        redeployRemain: 0,
        redeployTotal: 0,
        medicalUsed: false,
        deck: null,
      },
      {
        id: 'ag_4',
        archetypeId: 'sniper_owl',
        name: '长夜·鸮',
        role: '高台狙击',
        level: 12,
        onField: true,
        status: 'prepared',
        statusLabel: '战备中',
        location: '西望哨塔 4F',
        hp: 98,
        maxHp: 98,
        hpVisual: 98,
        balance: 105,
        maxBalance: 105,
        balanceVisual: 105,
        pureEnergy: 86,
        maxPureEnergy: 90,
        usesAmmo: true,
        ammo: 14,
        maxAmmo: 18,
        blockCapacity: 1,
        eyeStyle: 'dot',
        hat: 'goggles',
        accessory: 'cloak_cape',
        coneColor: '#334155',
        trimColor: '#C98300',
        redeployRemain: 0,
        redeployTotal: 0,
        medicalUsed: false,
        deck: null,
      },
      {
        id: 'ag_5',
        archetypeId: 'twinblade_phantom',
        name: '影梭·狐',
        role: '双刃潜袭',
        level: 13,
        onField: true,
        status: 'idle',
        statusLabel: '待命',
        location: '西郊据点',
        hp: 112,
        maxHp: 112,
        hpVisual: 112,
        balance: 115,
        maxBalance: 115,
        balanceVisual: 115,
        pureEnergy: 98,
        maxPureEnergy: 105,
        usesAmmo: false,
        ammo: 0,
        maxAmmo: 0,
        blockCapacity: 1,
        eyeStyle: 'round',
        hat: 'tophat',
        accessory: 'hood_ribbon',
        coneColor: '#1E2A5E',
        trimColor: '#7C3AED',
        redeployRemain: 0,
        redeployTotal: 0,
        medicalUsed: false,
        deck: null,
      },
      {
        id: 'ag_6',
        archetypeId: 'medic_crow',
        name: '霜羽·鸦',
        role: '战术策应',
        level: 11,
        onField: false,
        status: 'redeploy',
        statusLabel: '撤退再部署',
        location: '场下医疗室',
        hp: 104,
        maxHp: 104,
        hpVisual: 104,
        balance: 90,
        maxBalance: 90,
        balanceVisual: 90,
        pureEnergy: 74,
        maxPureEnergy: 95,
        usesAmmo: true,
        ammo: 12,
        maxAmmo: 16,
        blockCapacity: 1,
        eyeStyle: 'dot',
        hat: 'beret',
        accessory: 'cloak_cape',
        coneColor: '#3F4A54',
        trimColor: '#0F62FE',
        redeployRemain: 12.6,
        redeployTotal: 18.0,
        medicalUsed: false,
        deck: null,
      },
    ];
  }

  const FACILITIES = {
    blackmarket: {
      id: 'blackmarket',
      name: '暗影黑市总阁',
      shortName: '黑市',
      riskLevel: 'danger',
      riskText: '伏击高危区 · 敌对势力常驻巡逻，建议先施放战备卡再进入交易',
      items: [
        { id: 'bm_1', name: '高纯度纯能芯块', desc: '势力纯能储备 +120', costFunds: 320, costEnergy: 0, effect: 'energy', amount: 120 },
        { id: 'bm_2', name: '违禁决战技模组', desc: '提升决战技骰面下限 +2', costFunds: 540, costEnergy: 60, effect: 'buff', amount: 1 },
        { id: 'bm_3', name: '黑市情报契约', desc: '揭示敌对势力在黑市周边伏击点', costFunds: 240, costEnergy: 0, effect: 'intel', amount: 1 },
      ],
    },
    workshop: {
      id: 'workshop',
      name: '工坊街军械总坊',
      shortName: '工坊街',
      riskLevel: 'warn',
      riskText: '中危争夺区 · 工坊补给线易受侧翼突袭',
      items: [
        { id: 'ws_1', name: '全队穿甲弹药整备', desc: '所有火器代理人弹药补满', costFunds: 180, costEnergy: 20, effect: 'ammo', amount: 99 },
        { id: 'ws_2', name: '精密太刀刃口精锻', desc: '白刃·零 斩击攻击乘区 +0.15', costFunds: 420, costEnergy: 40, effect: 'buff', amount: 1 },
        { id: 'ws_3', name: '高台狙击稳定架', desc: '长夜·鸮 守御高台射程额外 +4m', costFunds: 360, costEnergy: 30, effect: 'buff', amount: 1 },
      ],
    },
    shop: {
      id: 'shop',
      name: '城区综合补给商店',
      shortName: '商店',
      riskLevel: 'safe',
      riskText: '常规补给区 · 当前我方控制，可安全进行物资补给',
      items: [
        { id: 'sh_1', name: '医疗室加速凭证', desc: '立即减少场下再部署冷却 60%', costFunds: 160, costEnergy: 0, effect: 'medical', amount: 1 },
        { id: 'sh_2', name: '复合抗性护板', desc: '受击方乘区减伤修正 -0.12', costFunds: 290, costEnergy: 0, effect: 'buff', amount: 1 },
        { id: 'sh_3', name: '应急纯能电池', desc: '场上全员纯能立即恢复 +25', costFunds: 220, costEnergy: 0, effect: 'agentEnergy', amount: 25 },
      ],
    },
    training: {
      id: 'training',
      name: '南区实战训练场',
      shortName: '训练场',
      riskLevel: 'safe',
      riskText: '我方控制设施 · 可进行代理人升级与新战术逻辑学习',
      items: [
        { id: 'tr_1', name: '实战演练晋升', desc: '选中代理人等级 +1，扩大等级差乘区优势', costFunds: 400, costEnergy: 30, effect: 'levelUp', amount: 1 },
        { id: 'tr_2', name: '习得战术 [残弹强压]', desc: '解锁条件模块至自定义战术编程库', costFunds: 260, costEnergy: 0, effect: 'unlockTactic', amount: 1 },
        { id: 'tr_3', name: '平衡恢复特训', desc: '脱战平衡恢复速率永久 +15%', costFunds: 310, costEnergy: 20, effect: 'buff', amount: 1 },
      ],
    },
  };

  const TACTIC_CONDITIONS = [
    '己方任一代理人平衡 < 30%',
    '敌方火器主手弹药 = 0',
    '当前战区处于 2v1 夹击优势',
    '己方主拼点手生命 < 40%',
    '敌方拼点首骰碎裂且进入震击',
  ];

  const TACTIC_ACTIONS = [
    { label: '切换战术 [撤离]', mode: 'disengage' },
    { label: '切换战术 [强压]', mode: 'press' },
    { label: '切换战术 [持衡]', mode: 'hold' },
    { label: '高平衡手接管主拼点', mode: 'press' },
  ];

  function createCanonicalClash() {
    return {
      mode: '1v1', // '1v1' | '2v1'
      zoneName: '中心塔楼 4F 交战区',
      attackerName: '白刃·零',
      attackerSkill: '疾风四闪 [特攻]',
      attackerDiceSpec: '3x[1~12] + 1x[1~20]',
      attackerRolls: [3, 1, 12, 3],
      attackerMax: 12,
      defenderName: '绯红重锋',
      defenderSkill: '重锤突进 [特攻]',
      defenderDiceSpec: '3x[1~10]',
      defenderRolls: [4, 9, 7],
      defenderMax: 9,
      defenderShatteredIndex: 0,
      defenderRerollAfterShatter: [6, 5],
      winnerSide: 'attacker',
      hitRerollValue: 5,
      hitDamageType: '斩击',
      zones: [
        { name: '抗性乘区', delta: '+0.50', rawV: 1.50, effectiveMul: 1.50 },
        { name: '攻击方乘区', delta: '+0.00', rawV: 1.00, effectiveMul: 1.00 },
        { name: '受击方乘区', delta: '+0.00', rawV: 1.00, effectiveMul: 1.00 },
        { name: '等级差乘区', delta: '+0.00', rawV: 1.00, effectiveMul: 1.00 },
      ],
      finalHpDamage: 7.5,
      attackerBalanceRatio: 1.0,
      shockMultiplier: 2.5,
      finalShockDamage: 12.5,
      flankerName: '火花·凛',
      flankerSkill: '近距倾泻 [无对抗单方面打击]',
      flankerRolls: [9, 11, 8],
    };
  }

  function computeEffectiveZoneMultiplier(rawV) {
    if (rawV >= 1.0) {
      return rawV;
    }
    const shortfall = 1.0 - rawV;
    return 1.0 / (1.0 + shortfall);
  }

  function rollSimulatedClash(currentMode) {
    const rollRange = (minVal, maxVal) => Math.floor(Math.random() * (maxVal - minVal + 1)) + minVal;
    const atkRolls = [rollRange(1, 12), rollRange(1, 12), rollRange(1, 12), rollRange(1, 20)];
    const defRolls = [rollRange(1, 10), rollRange(1, 10), rollRange(1, 10)];
    let atkMax = Math.max.apply(null, atkRolls);
    let defMax = Math.max.apply(null, defRolls);
    if (atkMax === defMax) {
      atkRolls[3] = Math.min(20, atkRolls[3] + 1);
      atkMax = Math.max.apply(null, atkRolls);
    }
    const attackerWon = atkMax > defMax;
    const hitReroll = rollRange(3, 12);
    const resRaw = 1.5;
    const atkRaw = 1.15;
    const defRaw = 0.85;
    const lvlRaw = 1.05;
    const resMul = computeEffectiveZoneMultiplier(resRaw);
    const atkMul = computeEffectiveZoneMultiplier(atkRaw);
    const defMul = computeEffectiveZoneMultiplier(defRaw);
    const lvlMul = computeEffectiveZoneMultiplier(lvlRaw);
    const totalMul = resMul * atkMul * defMul * lvlMul;
    const hpDamage = Math.round(hitReroll * totalMul * 10) / 10;
    const balanceRatio = 0.84;
    const shockMul = Math.round((0.5 + 2.0 * balanceRatio) * 100) / 100;
    const shockDamage = Math.round(hitReroll * shockMul * 10) / 10;

    return {
      mode: currentMode,
      zoneName: '中心塔楼 4F 交战区',
      attackerName: '白刃·零',
      attackerSkill: '疾风四闪 [特攻]',
      attackerDiceSpec: '3x[1~12] + 1x[1~20]',
      attackerRolls: atkRolls,
      attackerMax: atkMax,
      defenderName: '绯红重锋',
      defenderSkill: '重锤突进 [特攻]',
      defenderDiceSpec: '3x[1~10]',
      defenderRolls: defRolls,
      defenderMax: defMax,
      defenderShatteredIndex: 0,
      defenderRerollAfterShatter: [rollRange(1, 10), rollRange(1, 10)],
      winnerSide: attackerWon ? 'attacker' : 'defender',
      hitRerollValue: hitReroll,
      hitDamageType: '斩击',
      zones: [
        { name: '抗性乘区', delta: '+0.50', rawV: resRaw, effectiveMul: Math.round(resMul * 100) / 100 },
        { name: '攻击方乘区', delta: '+0.15', rawV: atkRaw, effectiveMul: Math.round(atkMul * 100) / 100 },
        { name: '受击方乘区', delta: '-0.15', rawV: defRaw, effectiveMul: Math.round(defMul * 100) / 100 },
        { name: '等级差乘区', delta: '+0.05', rawV: lvlRaw, effectiveMul: Math.round(lvlMul * 100) / 100 },
      ],
      finalHpDamage: hpDamage,
      attackerBalanceRatio: balanceRatio,
      shockMultiplier: shockMul,
      finalShockDamage: shockDamage,
      flankerName: '火花·凛',
      flankerSkill: '近距倾泻 [无对抗单方面打击]',
      flankerRolls: [rollRange(3, 12), rollRange(3, 12), rollRange(4, 14)],
    };
  }

  function createInitialState() {
    return {
      dayPhaseIndex: 0,
      viewpointIndex: 0,
      viewpointIndicatorPos: 0,
      missionsCollapsed: false,
      missionsExpandVisual: 1,
      selectedFactionId: null,
      factions: FACTION_LIST.map((f) => Object.assign({}, f)),
      missions: MISSIONS.map((m) => Object.assign({}, m)),
      agents: createInitialAgents(),
      selectedAgentId: 'ag_5',

      // Operations state machine
      activeOperation: null,       // null | 'move' | 'prepare' | 'guard' | 'retreat'
      moveStep: 0,                 // 0: idle, 1: radial radius agent selection, 2: non-combat target pin
      radialRadiusMeters: 16,
      radialRadiusVisualPx: 92,
      selectedOutOfCombatIds: ['ag_4', 'ag_5'],
      guardPreviewFacingDeg: 35,

      // Combat Zone Tactic state
      activeZoneName: '中心塔楼 4F 交战区',
      activeTactic: 'hold',        // 'press' | 'hold' | 'disengage'
      hoveredCombatAgentId: null,

      // Active Floating GUI Overlay (mutually exclusive center overlay for zero clutter)
      // null | 'clash' | 'tacticEditor' | 'facility'
      activeOverlay: null,
      activeFacilityId: 'blackmarket',
      clashData: createCanonicalClash(),
      tacticRules: [
        { id: 'r1', enabled: true, condIndex: 0, actionIndex: 0 },
        { id: 'r2', enabled: true, condIndex: 1, actionIndex: 1 },
        { id: 'r3', enabled: true, condIndex: 2, actionIndex: 3 },
      ],

      // Pointer & interaction tracking
      pointerX: 640,
      pointerY: 360,
      hoveredHitId: null,
      pressedHitId: null,
      reducedMotion: false,

      // Toast feedback
      toastText: '',
      toastKind: 'info', // 'info' | 'warn' | 'safe'
      toastRemainSec: 0,
    };
  }

  ns.DATA = {
    DAY_PHASES,
    VIEWPOINT_MODES,
    OPERATION_CARDS,
    NON_COMBAT_TARGETS,
    FACILITIES,
    TACTIC_CONDITIONS,
    TACTIC_ACTIONS,
    drawWeightedSkill,
    createCanonicalClash,
    rollSimulatedClash,
    createInitialState,
  };
})(window);

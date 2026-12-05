/**
 * Epoch City GUI v2 — Canonical Data Model (15–20 Agent Roster, Multi-Zone Tactics,
 * Rigid 5x3 Zero-Text Combat Matrix, Rigid 2x10 Roster, Operations Cards & 4 Facilities).
 * Constructivist / Swiss Flat-Graphic Aesthetic — ZERO screen-pinned clash panels.
 */
(function initDataV2(globalScope) {
  'use strict';

  const ns = (globalScope.EpochGUI = globalScope.EpochGUI || {});
  const { COLOR } = ns.TOKENS;

  const DAY_PHASES = [
    { id: 'day', label: '白天', clockText: '10:40', progress: 0.34, backdrop: COLOR.backdropDay, sunVisible: true },
    { id: 'dusk', label: '黄昏', clockText: '17:50', progress: 0.68, backdrop: COLOR.backdropDusk, sunVisible: true },
    { id: 'night', label: '夜晚', clockText: '22:15', progress: 0.88, backdrop: COLOR.backdropNight, sunVisible: false },
    { id: 'dawn', label: '黎明', clockText: '06:05', progress: 0.12, backdrop: COLOR.backdropDawn, sunVisible: true },
  ];

  const MAP_BUILDINGS = [
    { id: 'b_central_spire', name: '中心塔楼', short: '中枢', kind: 'control', x: -24, z: -24, w: 18, d: 16, floors: 10, owner: null },
    { id: 'b_civic_exchange', name: '中城商业厦', short: '商厦', kind: 'shop', x: 24, z: 24, w: 18, d: 16, floors: 8, owner: null },
    { id: 'b_watchtower_ne', name: '东望哨塔楼', short: '东哨', kind: 'control', x: 26, z: -24, w: 16, d: 14, floors: 6, owner: 'f2' },
    { id: 'b_watchtower_sw', name: '西望哨塔楼', short: '西哨', kind: 'control', x: -26, z: 24, w: 16, d: 14, floors: 6, owner: 'f1' },
    { id: 'b_downtown_clinic_nw', name: '中城急救中心', short: '急救', kind: 'clinic', x: -50, z: -26, w: 14, d: 14, floors: 5, owner: null },
    { id: 'b_downtown_plaza_se', name: '东区银穹商厦', short: '银穹', kind: 'shop', x: 50, z: 26, w: 14, d: 14, floors: 7, owner: null },
    { id: 'b_skybridge_tower_sw', name: '西城观察大厦', short: '观察', kind: 'control', x: -50, z: 26, w: 14, d: 14, floors: 7, owner: null },
    { id: 'b_clock_spire_ne', name: '钟塔金融楼', short: '钟塔', kind: 'control', x: 50, z: -26, w: 14, d: 14, floors: 8, owner: null },
    { id: 'b_workshop_main', name: '工坊街·军械总坊', short: '工坊', kind: 'workshop', x: -102, z: 30, w: 18, d: 14, floors: 4, owner: null },
    { id: 'b_workshop_forge', name: '重锻铸造工坊', short: '铸造', kind: 'workshop', x: -124, z: 86, w: 16, d: 14, floors: 3, owner: null },
    { id: 'b_training_dojo', name: '南区实战训练场', short: '训练', kind: 'training', x: -88, z: 86, w: 16, d: 14, floors: 3, owner: 'f1' },
    { id: 'b_workshop_depot', name: '工坊街·弹药储库', short: '弹库', kind: 'workshop', x: -36, z: 86, w: 16, d: 12, floors: 3, owner: null },
    { id: 'b_blackmarket_hub', name: '暗影黑市总阁', short: '黑市', kind: 'blackmarket', x: 102, z: -30, w: 18, d: 14, floors: 4, owner: null },
    { id: 'b_blackmarket_vault', name: '密约纯能金库', short: '金库', kind: 'blackmarket', x: 124, z: -86, w: 16, d: 14, floors: 5, owner: null },
    { id: 'b_training_east', name: '北区战术演武馆', short: '演武', kind: 'training', x: 88, z: -86, w: 16, d: 14, floors: 3, owner: 'f2' },
    { id: 'b_blackmarket_alley', name: '夜雾暗巷交易所', short: '暗巷', kind: 'blackmarket', x: 36, z: -86, w: 16, d: 12, floors: 3, owner: null },
    { id: 'b_suburb_hq_w', name: '西郊据点与医疗站', short: '据点', kind: 'clinic', x: -116, z: -30, w: 18, d: 14, floors: 4, owner: 'f1' },
    { id: 'b_suburb_hq_e', name: '东郊据点与医疗站', short: '敌营', kind: 'clinic', x: 116, z: 30, w: 18, d: 14, floors: 4, owner: 'f2' },
    { id: 'b_suburb_shop_n', name: '北郊补给商店', short: '北店', kind: 'shop', x: -36, z: -86, w: 15, d: 12, floors: 3, owner: null },
    { id: 'b_suburb_shop_s', name: '南郊补给商店', short: '南店', kind: 'shop', x: 36, z: 86, w: 15, d: 12, floors: 3, owner: null },
    { id: 'b_suburb_relay_nw', name: '西郊通信高塔', short: '西塔', kind: 'control', x: -106, z: -86, w: 14, d: 14, floors: 4, owner: null },
    { id: 'b_suburb_relay_se', name: '东郊雷达高塔', short: '东塔', kind: 'control', x: 106, z: 86, w: 14, d: 14, floors: 4, owner: null },
    { id: 'b_outer_outpost_w', name: '西陲旧厂房', short: '西厂', kind: 'workshop', x: -176, z: -26, w: 16, d: 14, floors: 2, owner: null },
    { id: 'b_outer_outpost_e', name: '东陲物流站', short: '东站', kind: 'shop', x: 176, z: 26, w: 16, d: 14, floors: 2, owner: null },
  ];

  const INITIAL_MISSIONS = [
    { id: 'm1', kind: 'capture', title: '夺取中心塔楼 4F 中枢', targetBuildingId: 'b_central_spire', x: -16, z: -15, progress: 65, goal: 100, rewardText: '+180资金' },
    { id: 'm2', kind: 'hold', title: '镇守西望哨塔高台防线', targetBuildingId: 'b_watchtower_sw', x: -18, z: 16, progress: 38, goal: 60, rewardText: '+140资金' },
    { id: 'm3', kind: 'salvage', title: '回收交战区纯能物资', targetBuildingId: 'b_civic_exchange', x: 16, z: 15, progress: 1, goal: 2, rewardText: '+120资金' },
    { id: 'm4', kind: 'raid', title: '进驻工坊街精锻武器芯片', targetBuildingId: 'b_workshop_main', x: -54, z: 22, progress: 0, goal: 1, rewardText: '+160资金' },
  ];

  const FACTION_LIST = [
    { id: 'f1', name: '苍蓝同盟', isPlayer: true, color: COLOR.factionBlue, soft: COLOR.factionBlueTint, buildings: 4, funds: 2480, pureEnergy: 640, activeAgents: 12 },
    { id: 'f2', name: '绯红议会', isPlayer: false, color: COLOR.factionRed, soft: COLOR.factionRedTint, buildings: 3, funds: 2150, pureEnergy: 510, activeAgents: 11 },
    { id: 'f3', name: '琥珀财团', isPlayer: false, color: COLOR.factionAmber, soft: COLOR.factionAmberTint, buildings: 2, funds: 3120, pureEnergy: 420, activeAgents: 10 },
    { id: 'f4', name: '翠影结社', isPlayer: false, color: COLOR.factionJade, soft: COLOR.factionJadeTint, buildings: 1, funds: 1790, pureEnergy: 580, activeAgents: 9 },
  ];

  const OPERATION_CARDS = [
    { id: 'move', hotkey: '1', name: '行动', accent: COLOR.factionBlue },
    { id: 'prepare', hotkey: '2', name: '战备', accent: COLOR.factionAmber },
    { id: 'guard', hotkey: '3', name: '守御', accent: COLOR.factionJade },
    { id: 'retreat', hotkey: '4', name: '撤退', accent: COLOR.inkDark },
  ];

  const NON_COMBAT_TARGETS = [
    { id: 't_ground', label: '中心广场路口', kind: '地块' },
    { id: 't_spire', label: '中心塔楼 4F 中枢', kind: '占领楼栋' },
    { id: 't_blackmarket', label: '暗影黑市总阁', kind: '黑市' },
    { id: 't_workshop', label: '工坊街军械总坊', kind: '工坊街' },
    { id: 't_shop', label: '城区补给商店', kind: '商店' },
    { id: 't_training', label: '南区实战训练场', kind: '训练场' },
  ];

  const ENGAGEMENT_ZONES = [
    { id: 'z1', code: 'Z1', name: '中心塔楼 4F', tactic: 'hold', x: -16, z: -15 },
    { id: 'z2', code: 'Z2', name: '工坊街北口', tactic: 'press', x: -48, z: 14 },
    { id: 'z3', code: 'Z3', name: '暗影黑市巷道', tactic: 'disengage', x: 50, z: -22 },
    { id: 'z4', code: 'Z4', name: '中城商业厦 2F', tactic: 'press', x: 16, z: 15 },
    { id: 'z5', code: 'Z5', name: '东望哨塔高台', tactic: 'hold', x: 18, z: -16 },
    { id: 'z6', code: 'Z6', name: '西郊主干道', tactic: 'press', x: -44, z: -10 },
  ];

  const SKILL_POOL = [
    { id: 'sk_01', tier: 'special', iconId: 1, name: '疾风四闪', pureCost: 12, ammoCost: 0 },
    { id: 'sk_02', tier: 'special', iconId: 2, name: '连斩突进', pureCost: 10, ammoCost: 0 },
    { id: 'sk_03', tier: 'special', iconId: 3, name: '穿甲点射', pureCost: 11, ammoCost: 2 },
    { id: 'sk_04', tier: 'tactical', iconId: 4, name: '断钢架势', pureCost: 16, ammoCost: 0 },
    { id: 'sk_05', tier: 'tactical', iconId: 5, name: '火力压制', pureCost: 15, ammoCost: 3 },
    { id: 'sk_06', tier: 'tactical', iconId: 6, name: '双刃绞杀', pureCost: 16, ammoCost: 0 },
    { id: 'sk_07', tier: 'tactical', iconId: 7, name: '裂地重戟', pureCost: 18, ammoCost: 0 },
    { id: 'sk_08', tier: 'special', iconId: 8, name: '震荡脉冲', pureCost: 12, ammoCost: 0 },
    { id: 'sk_09', tier: 'tactical', iconId: 9, name: '铁幕守反', pureCost: 14, ammoCost: 0 },
    { id: 'sk_10', tier: 'finisher', iconId: 10, name: '明镜一闪', pureCost: 26, ammoCost: 0 },
    { id: 'sk_11', tier: 'finisher', iconId: 11, name: '静默穿心', pureCost: 24, ammoCost: 3 },
    { id: 'sk_12', tier: 'finisher', iconId: 12, name: '全弹倾泻', pureCost: 26, ammoCost: 4 },
  ];

  function drawWeightedSkill() {
    const r = Math.random() * 6;
    const targetTier = r < 3 ? 'special' : (r < 5 ? 'tactical' : 'finisher');
    const pool = SKILL_POOL.filter((s) => s.tier === targetTier);
    return Object.assign({}, pool[Math.floor(Math.random() * pool.length)]);
  }

  function makeDeck(qIdx, eIdx, gIdx) {
    return {
      slotQ: Object.assign({}, SKILL_POOL[qIdx % SKILL_POOL.length]),
      slotE: Object.assign({}, SKILL_POOL[eIdx % SKILL_POOL.length]),
      nextGhost: Object.assign({}, SKILL_POOL[gIdx % SKILL_POOL.length]),
      flashQ: 0,
      flashE: 0,
    };
  }

  function createInitialAgents() {
    const specs = [
      // 7 In-Combat Agents (populate 5x3 rigid combat matrix!)
      { id: 'ag_01', emblem: 1, name: '白刃·零', weapon: '精密太刀', onField: true, status: 'combat', zoneId: 'z1', hp: 112, maxHp: 135, bal: 82, maxBal: 100, energy: 78, maxEnergy: 100, usesAmmo: false, ammo: 0, maxAmmo: 0, ready: [1, 1, 0.7], statuses: [1, 3, 5, 7, 10, 11], deck: makeDeck(1, 5, 6), staggered: false },
      { id: 'ag_02', emblem: 2, name: '长夜·鸮', weapon: '电磁狙击', onField: true, status: 'combat', zoneId: 'z1', hp: 92, maxHp: 98, bal: 96, maxBal: 105, energy: 86, maxEnergy: 95, usesAmmo: true, ammo: 5, maxAmmo: 6, ready: [1, 1, 1], statuses: [1, 7, 10, 14, 3], deck: makeDeck(3, 10, 2), staggered: false },
      { id: 'ag_03', emblem: 3, name: '铁幕·岳', weapon: '重型战戟', onField: true, status: 'combat', zoneId: 'z1', hp: 178, maxHp: 185, bal: 110, maxBal: 120, energy: 94, maxEnergy: 110, usesAmmo: false, ammo: 0, maxAmmo: 0, ready: [1, 1, 1], statuses: [2, 3, 7, 8, 14, 1, 9], deck: makeDeck(8, 6, 7), staggered: false },
      { id: 'ag_04', emblem: 4, name: '火花·凛', weapon: '突击步枪', onField: true, status: 'combat', zoneId: 'z2', hp: 36, maxHp: 118, bal: 0, maxBal: 95, energy: 44, maxEnergy: 95, usesAmmo: true, ammo: 4, maxAmmo: 6, ready: [1, 0.65, 0.35], statuses: [4, 5, 6, 8, 12, 13, 1, 11], deck: makeDeck(2, 4, 11), staggered: true },
      { id: 'ag_05', emblem: 5, name: '影梭·狐', weapon: '双刃匕首', onField: true, status: 'combat', zoneId: 'z2', hp: 102, maxHp: 112, bal: 112, maxBal: 115, energy: 92, maxEnergy: 105, usesAmmo: false, ammo: 0, maxAmmo: 0, ready: [1, 1, 1], statuses: [1, 3, 5, 10, 11, 13], deck: makeDeck(5, 9, 0), staggered: false },
      { id: 'ag_06', emblem: 6, name: '霜钟·砚', weapon: '脉冲霰弹', onField: true, status: 'combat', zoneId: 'z2', hp: 98, maxHp: 126, bal: 88, maxBal: 100, energy: 68, maxEnergy: 95, usesAmmo: true, ammo: 3, maxAmmo: 6, ready: [1, 1, 0.5], statuses: [2, 6, 7, 14], deck: makeDeck(7, 4, 8), staggered: false },
      { id: 'ag_07', emblem: 7, name: '赤砂·狼', weapon: '锯齿长刀', onField: true, status: 'combat', zoneId: 'z3', hp: 86, maxHp: 120, bal: 64, maxBal: 100, energy: 58, maxEnergy: 90, usesAmmo: false, ammo: 0, maxAmmo: 0, ready: [1, 0.7, 0.4], statuses: [4, 5, 6, 9], deck: makeDeck(0, 6, 5), staggered: false },
      // 6 Out-of-Combat On-Field Agents (guard / prepared / idle)
      { id: 'ag_08', emblem: 8, name: '雷契·隼', weapon: '电弧长枪', onField: true, status: 'guard', zoneId: null, hp: 142, maxHp: 142, bal: 105, maxBal: 105, energy: 88, maxEnergy: 100, usesAmmo: false, ammo: 0, maxAmmo: 0, ready: [1, 1, 1], statuses: [2, 3, 7], deck: makeDeck(3, 8, 9), staggered: false },
      { id: 'ag_09', emblem: 9, name: '磐石·盾', weapon: '攻城重盾', onField: true, status: 'guard', zoneId: null, hp: 196, maxHp: 196, bal: 130, maxBal: 130, energy: 82, maxEnergy: 95, usesAmmo: false, ammo: 0, maxAmmo: 0, ready: [1, 1, 0.8], statuses: [2, 14, 1], deck: makeDeck(8, 6, 1), staggered: false },
      { id: 'ag_10', emblem: 10, name: '金律·鸢', weapon: '连发卡宾', onField: true, status: 'prepared', zoneId: null, hp: 108, maxHp: 108, bal: 100, maxBal: 100, energy: 76, maxEnergy: 95, usesAmmo: true, ammo: 6, maxAmmo: 6, ready: [1, 1, 0.9], statuses: [1, 10, 11], deck: makeDeck(2, 4, 11), staggered: false },
      { id: 'ag_11', emblem: 11, name: '烬羽·鸦', weapon: '热熔手枪', onField: true, status: 'prepared', zoneId: null, hp: 96, maxHp: 104, bal: 92, maxBal: 95, energy: 64, maxEnergy: 90, usesAmmo: true, ammo: 5, maxAmmo: 6, ready: [1, 0.8, 0.5], statuses: [1, 6, 7], deck: makeDeck(2, 5, 10), staggered: false },
      { id: 'ag_12', emblem: 12, name: '星芒·鹿', weapon: '光点长弓', onField: true, status: 'idle', zoneId: null, hp: 104, maxHp: 104, bal: 98, maxBal: 98, energy: 95, maxEnergy: 100, usesAmmo: true, ammo: 6, maxAmmo: 6, ready: [1, 1, 1], statuses: [3, 10], deck: makeDeck(2, 10, 3), staggered: false },
      { id: 'ag_13', emblem: 13, name: '玄机·策', weapon: '战术双棍', onField: true, status: 'idle', zoneId: null, hp: 118, maxHp: 118, bal: 102, maxBal: 102, energy: 80, maxEnergy: 95, usesAmmo: false, ammo: 0, maxAmmo: 0, ready: [1, 1, 0.6], statuses: [7, 14], deck: makeDeck(1, 7, 8), staggered: false },
      // 3 Off-Field Redeploying Agents
      { id: 'ag_14', emblem: 14, name: '寒锋·燕', weapon: '曲刃短剑', onField: false, status: 'redeploy', zoneId: null, hp: 62, maxHp: 110, bal: 50, maxBal: 100, energy: 35, maxEnergy: 95, usesAmmo: false, ammo: 0, maxAmmo: 0, ready: [0.4, 0.25, 0], statuses: [14, 2], deck: makeDeck(0, 5, 9), staggered: false, redeployRemain: 11.4, redeployTotal: 18.0, medicalUsed: false },
      { id: 'ag_15', emblem: 15, name: '孤灯·隼', weapon: '重型栓狙', onField: false, status: 'redeploy', zoneId: null, hp: 74, maxHp: 96, bal: 68, maxBal: 100, energy: 40, maxEnergy: 90, usesAmmo: true, ammo: 2, maxAmmo: 6, ready: [0.6, 0.4, 0.1], statuses: [14, 7], deck: makeDeck(2, 10, 3), staggered: false, redeployRemain: 5.2, redeployTotal: 8.0, medicalUsed: true },
      { id: 'ag_16', emblem: 16, name: '重钟·熊', weapon: '破甲大锤', onField: false, status: 'redeploy', zoneId: null, hp: 90, maxHp: 175, bal: 40, maxBal: 115, energy: 30, maxEnergy: 105, usesAmmo: false, ammo: 0, maxAmmo: 0, ready: [0.3, 0.2, 0], statuses: [14], deck: makeDeck(6, 8, 7), staggered: false, redeployRemain: 14.8, redeployTotal: 18.0, medicalUsed: false },
    ];
    return specs.map((a, idx) => Object.assign({
      level: 12,
      hpVisual: a.hp,
      balanceVisual: a.bal,
      redeployRemain: 0,
      redeployTotal: 0,
      medicalUsed: false,
      queuedSlot: null,
      combatPhase: a.status === 'combat' ? (['clash', 'declaring', 'attacking', 'recovery', 'ready'][idx % 5]) : 'resting',
      phaseRemainMs: a.status === 'combat' && (idx % 5 === 1 || idx % 5 === 3) ? 450 : 0,
      phaseTotalMs: a.status === 'combat' && (idx % 5 === 1 || idx % 5 === 3) ? 900 : 0,
      round: 1,
      actionRemaining: 3 - (idx % 3),
      actionCapacity: 3,
    }, a));
  }

  const RECRUIT_TEMPLATES = [
    { emblem: 17, name: '苍岚·鹤', weapon: '纯能长刀', usesAmmo: false, maxHp: 128, maxBal: 105, maxEnergy: 105, maxAmmo: 0 },
    { emblem: 18, name: '银霜·狸', weapon: '微型冲锋', usesAmmo: true, maxHp: 112, maxBal: 98, maxEnergy: 92, maxAmmo: 6 },
    { emblem: 19, name: '夜帷·枭', weapon: '链刃钩爪', usesAmmo: false, maxHp: 122, maxBal: 108, maxEnergy: 100, maxAmmo: 0 },
    { emblem: 20, name: '曜阳·狮', weapon: '攻城炮戟', usesAmmo: true, maxHp: 168, maxBal: 118, maxEnergy: 110, maxAmmo: 6 },
  ];

  const FACILITIES = {
    blackmarket: {
      id: 'blackmarket',
      name: '暗影黑市总阁',
      shortName: '黑市',
      items: [
        { id: 'bm_energy', name: '高纯度纯能芯块', desc: '纯能储备 +120，在场全员纯能 +25', costFunds: 240, costEnergy: 0, effect: 'energy', amount: 120 },
        { id: 'bm_recruit', name: '代理人契约招募', desc: '扩编 1 名新代理人入列', costFunds: 420, costEnergy: 40, effect: 'recruit', amount: 1 },
        { id: 'bm_mod', name: '决战技光点芯', desc: '决战技骰面下限 +2', costFunds: 520, costEnergy: 60, effect: 'buff', amount: 1 },
      ],
    },
    workshop: {
      id: 'workshop',
      name: '工坊街军械总坊',
      shortName: '工坊街',
      items: [
        { id: 'ws_ammo', name: '穿甲弹药整备', desc: '火器代理人弹药补满', costFunds: 160, costEnergy: 15, effect: 'ammo', amount: 6 },
        { id: 'ws_chip', name: '武器光点芯片', desc: '攻击等级 +2，强化骰阶', costFunds: 380, costEnergy: 35, effect: 'chip', amount: 1 },
        { id: 'ws_sniper', name: '高台狙击稳定架', desc: '高台射程 +5m，攻级 +2', costFunds: 320, costEnergy: 25, effect: 'buff', amount: 1 },
      ],
    },
    shop: {
      id: 'shop',
      name: '城区综合补给商店',
      shortName: '商店',
      items: [
        { id: 'sh_med', name: '医疗加速凭证', desc: '场下代理人剩余整备冷却 -60%', costFunds: 150, costEnergy: 0, effect: 'medicalAll', amount: 1 },
        { id: 'sh_op', name: '操作卡调度芯片', desc: '操作卡冷却缩减', costFunds: 260, costEnergy: 0, effect: 'upgradeOp', amount: 1 },
        { id: 'sh_heal', name: '野战纯能急救包', desc: '在场代理人生命 +40，纯能 +20', costFunds: 210, costEnergy: 0, effect: 'healSquad', amount: 40 },
      ],
    },
    training: {
      id: 'training',
      name: '南区实战训练场',
      shortName: '训练场',
      items: [
        { id: 'tr_level', name: '实战晋升', desc: '选中代理人等级 +1', costFunds: 360, costEnergy: 25, effect: 'levelUp', amount: 1 },
        { id: 'tr_tactic', name: '高阶战术逻辑', desc: '解锁新战术规则', costFunds: 240, costEnergy: 0, effect: 'unlockTactic', amount: 1 },
        { id: 'tr_bal', name: '平衡恢复特训', desc: '脱战平衡恢复 +20%', costFunds: 290, costEnergy: 15, effect: 'buff', amount: 1 },
      ],
    },
  };

  const TACTIC_CONDITIONS = [
    '己方任一代理人平衡 < 30%',
    '敌方火器主手弹药 = 0',
    '当前战区形成 2v1 夹击',
    '己方主拼点手生命 < 40%',
    '敌方核心陷入失衡态',
  ];

  const TACTIC_ACTIONS = [
    { label: '切换战术 [撤离]', mode: 'disengage' },
    { label: '切换战术 [强压]', mode: 'press' },
    { label: '切换战术 [持衡]', mode: 'hold' },
    { label: '高平衡手接管主拼点', mode: 'press' },
  ];

  function createInitialState() {
    return {
      transparentBackdrop: false,
      dayPhaseIndex: 0,
      rosterOpen: true,
      rosterSlideVisual: 1,
      missionsOpen: true,
      selectedBuildingId: 'b_central_spire',
      selectedFloorIndex: -1, // -1: 整楼外观, 0..N-1: 指定楼层剖切
      mapBuildings: MAP_BUILDINGS.map((b) => Object.assign({}, b)),
      missions: INITIAL_MISSIONS.map((m) => Object.assign({}, m)),
      commandPopoverOpen: false,
      factions: FACTION_LIST.map((f) => Object.assign({}, f)),
      agents: createInitialAgents(),
      recruitCursor: 0,
      selectedAgentId: 'ag_08',

      // Operations state
      activeOperation: null,       // null | 'move' | 'prepare' | 'guard' | 'retreat' | 'deploy'
      deployingAgentId: null,      // agent id currently being manually deployed onto 3D map
      moveStep: 0,                 // 0: idle, 1: wheel radial / roster selection, 2: target pin
      radialRadiusMeters: 3.6,
      radialRadiusVisualPx: 54,
      selectedOutOfCombatIds: ['ag_10', 'ag_11', 'ag_12'],

      // Tactile HUD spring animation states
      opCardLift: [0, 0, 0, 0],
      overlayAnimT: 0,
      popoverAnimT: 0,
      opBannerAnimT: 0,
      animClock: 0,

      // Per-Engagement-Zone Tactics (unlimited dynamic zones with sliding viewport)
      zones: ENGAGEMENT_ZONES.map((z) => Object.assign({}, z)),
      activeZoneIndex: 0,
      zoneWindowStart: 0,
      hoveredAgentId: null,
      hoveredCombatAgentId: null,
      hoveredCombatSlot: null,

      // Contextual Modals ONLY ('tacticEditor' | 'facility' — NEVER a clash panel!)
      activeOverlay: null,
      activeFacilityId: 'blackmarket',
      tacticRules: [
        { id: 'r1', enabled: true, condIndex: 0, actionIndex: 0 },
        { id: 'r2', enabled: true, condIndex: 1, actionIndex: 1 },
        { id: 'r3', enabled: true, condIndex: 4, actionIndex: 3 },
      ],

      // Pointer & animation
      pointerX: 720,
      pointerY: 360,
      hoveredHitId: null,
      reducedMotion: false,
      toastText: '',
      toastKind: 'info',
      toastRemainSec: 0,
    };
  }

  ns.DATA = {
    DAY_PHASES,
    MAP_BUILDINGS,
    INITIAL_MISSIONS,
    OPERATION_CARDS,
    NON_COMBAT_TARGETS,
    FACILITIES,
    TACTIC_CONDITIONS,
    TACTIC_ACTIONS,
    RECRUIT_TEMPLATES,
    drawWeightedSkill,
    createInitialState,
  };
})(window);

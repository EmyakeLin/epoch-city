/**
 * Epoch City Prototype A — Rigid Pixel-Locked Game HUD (`client/proto-a/hudLayer.js`).
 *
 * Strictly faithful to the approved SVG blueprints:
 *   1. Bottom-Left Rigid 5x3 Combat Agent Matrix (464 x 200 px, 15 fixed 84x56 tiles, STRICTLY ZERO TEXT!)
 *      + Adjacent vertical 3-choice Tactic column + 4 Operation Cards.
 *   2. Right Collapsible Rigid 2x10 Agent Roster Panel (446 x 552 px, 20 fixed 212x50 cards,
 *      STRICT TEXT WHITELIST = ONLY Agent Name + Weapon Name).
 *   3. Minimal Top-Corner Micro-Bars (multiplayer faction claim & AI toggle, room & invite copy,
 *      24h day/night clock, building control count, 5v5/city mode switch, pause, audio, Tab roster).
 *   - ZERO screen-top/center clash monitor bars!
 */

import { FACTION_PRESETS, CITY_MAP_BLUEPRINT } from '../../shared/spec.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const COMBAT_COL_X = [10, 100, 190, 280, 370];
const COMBAT_ROW_Y = [10, 72, 134];

const ROSTER_COL_X = [8, 226];
const ROSTER_ROW_Y = [8, 62, 116, 170, 224, 278, 332, 386, 440, 494];

const ARCHETYPE_EMBLEM = {
  katana_duelist: 'em-01',
  sniper_owl: 'em-02',
  halberd_bastion: 'em-03',
  carbine_raider: 'em-04',
  twinblade_phantom: 'em-05',
  edge: 'em-01',
  ram: 'em-03',
  needle: 'em-10',
};

const WEAPON_LABEL = {
  katana: '高频太刀',
  sniper_rifle: '电磁狙击枪',
  halberd: '重型战戟',
  assault_rifle: '突击步枪',
  twin_daggers: '双刃匕首',
  katana_duelist: '高频太刀',
  sniper_owl: '电磁狙击枪',
  halberd_bastion: '重型战戟',
  carbine_raider: '突击步枪',
  twinblade_phantom: '双刃匕首',
  edge: '高频太刀',
  ram: '重型战戟',
  needle: '电磁针枪',
};

const SKILL_ICON_BY_KEY = {
  basic1: 'sk-01',
  basic2: 'sk-02',
  special: 'sk-04',
  tactical: 'sk-06',
  tech: 'sk-06',
  finisher: 'sk-10',
  ultimate: 'sk-10',
  recover: 'sk-recover',
};

const STATUS_ICON_MAP = {
  charge: 'st-01',
  guard: 'st-02',
  shield: 'st-02',
  hope: 'st-03',
  haste: 'st-03',
  tremor: 'st-04',
  shock: 'st-04',
  bleed: 'st-05',
  burn: 'st-06',
  focus: 'st-07',
  poise: 'st-07',
  wound: 'st-08',
  despair: 'st-09',
  prepared: 'st-10',
  strength: 'st-11',
  broken: 'st-12',
  bind: 'st-12',
  vuln: 'st-13',
  regen: 'st-14',
};

function svgEl(tag, attrs = {}, textContent = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  }
  if (textContent !== null) el.textContent = textContent;
  return el;
}

function hashIndex(str, mod) {
  let h = 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    h = (h * 31 + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % mod;
}

function normalizeSkillTier(rawType) {
  if (!rawType) return 'special';
  const t = String(rawType).toLowerCase();
  if (t === 'tech' || t === 'tactical') return 'tactical';
  if (t === 'ultimate' || t === 'finisher') return 'finisher';
  if (t === 'recover') return 'recover';
  if (t === 'basic1' || t === 'basic2') return 'special';
  return 'special';
}

function normalizeSkillIcon(rawType, slotIdx = 0, agentId = '') {
  const t = String(rawType || '').toLowerCase();
  if (t === 'recover') return 'sk-recover';
  if (t === 'finisher' || t === 'ultimate') {
    const finIcons = ['sk-10', 'sk-11', 'sk-12'];
    return finIcons[hashIndex(agentId + slotIdx, finIcons.length)];
  }
  if (t === 'tactical' || t === 'tech') {
    const tacIcons = ['sk-06', 'sk-07', 'sk-08', 'sk-09'];
    return tacIcons[hashIndex(agentId + slotIdx, tacIcons.length)];
  }
  if (SKILL_ICON_BY_KEY[t]) return SKILL_ICON_BY_KEY[t];
  const spIcons = ['sk-01', 'sk-02', 'sk-03', 'sk-04', 'sk-05'];
  return spIcons[hashIndex(agentId + slotIdx, spIcons.length)];
}

function formatClock(timeOfDay) {
  const t = ((Number.isFinite(timeOfDay) ? timeOfDay : 0.42) % 1 + 1) % 1;
  const hours = t * 24;
  const hh = String(Math.floor(hours)).padStart(2, '0');
  const mm = String(Math.floor((hours % 1) * 60)).padStart(2, '0');
  return `${hh}:${mm}`;
}

function isNightPhase(timeOfDay) {
  const t = ((Number.isFinite(timeOfDay) ? timeOfDay : 0.42) % 1 + 1) % 1;
  return t < 0.24 || t >= 0.78;
}

/**
 * Normalize server or spec agent object into unified HUD view-model.
 */
export function normalizeAgent(raw, simTime = 0) {
  const factionId = raw.factionId ?? raw.team ?? 'f1';
  const onField = raw.onField !== undefined ? Boolean(raw.onField) : !raw.retreated;
  const hp = Number(raw.hp ?? 0);
  const maxHp = Math.max(1, Number(raw.maxHp ?? 100));
  const balance = Number(raw.balance ?? 0);
  const maxBalance = Math.max(1, Number(raw.maxBalance ?? 100));
  const energy = Number(raw.pureEnergy ?? raw.energy ?? 0);
  const maxEnergy = Math.max(1, Number(raw.maxPureEnergy ?? raw.maxEnergy ?? 100));

  const weaponType = raw.weaponType || raw.kit || '';
  const usesAmmo = raw.usesAmmo !== undefined
    ? Boolean(raw.usesAmmo)
    : (Number(raw.maxAmmo ?? 0) > 0 || Number(raw.ammo ?? 0) > 0 || weaponType === 'sniper_rifle' || weaponType === 'assault_rifle' || weaponType === 'needle');
  const ammo = Number(raw.ammo ?? 0);
  const maxAmmo = Math.max(usesAmmo ? 1 : 0, Number(raw.maxAmmo ?? (usesAmmo ? 30 : 0)));

  const broken = Boolean(raw.broken || raw.staggered || (onField && balance <= 0));
  const inCombat = Boolean(
    onField && (
      raw.inCombat ||
      raw.status === 'combat' ||
      raw.phase === 'clash' ||
      raw.phase === 'attacking' ||
      raw.phase === 'declaring' ||
      raw.exchange != null
    ),
  );
  const guarding = Boolean(onField && !inCombat && (raw.guarding || raw.status === 'guard' || (Array.isArray(raw.guardFor) && raw.guardFor.length > 0)));
  const prepared = Boolean(
    onField && !inCombat && (
      raw.prepared ||
      raw.status === 'prepared' ||
      Number(raw.preparedRemainingMs) > 0 ||
      (raw.preparedUntil && raw.preparedUntil > simTime)
    ),
  );

  let redeployRemain = 0;
  if (!onField) {
    if (raw.redeployRemainingMs !== undefined) {
      redeployRemain = Math.max(0, Number(raw.redeployRemainingMs) / 1000);
    } else if (raw.redeployRemain !== undefined) {
      redeployRemain = Math.max(0, Number(raw.redeployRemain));
    } else if (raw.returnAt !== undefined) {
      const diff = Number(raw.returnAt) - Number(simTime || 0);
      const isMs = Number(raw.returnAt) > 1000 || Number(simTime) > 1000;
      redeployRemain = Math.max(0, isMs ? diff / 1000 : diff);
    }
  }
  const redeployTotal = Math.max(
    1,
    Number(raw.redeployTotalMs !== undefined ? Number(raw.redeployTotalMs) / 1000 : (raw.redeployTotal ?? 18)),
  );
  const redeployReady = !onField && redeployRemain <= 0.05;

  // Slots & next skill
  const rawHand = Array.isArray(raw.hand) ? raw.hand : [];
  const rawSlots = Array.isArray(raw.slots) ? raw.slots : [];
  const rawSlotTypes = Array.isArray(raw.slotTypes) ? raw.slotTypes : [];
  const rawCanUse = Array.isArray(raw.canUse) ? raw.canUse : [true, true];

  const slots = [0, 1].map((idx) => {
    const hObj = typeof rawHand[idx] === 'object' && rawHand[idx] !== null ? rawHand[idx] : null;
    const sObj = typeof rawSlots[idx] === 'object' && rawSlots[idx] !== null ? rawSlots[idx] : null;
    const rawType = (hObj?.isRecover || sObj?.isRecover)
      ? 'recover'
      : (hObj?.category || sObj?.tier || sObj?.type || rawSlotTypes[idx] || (idx === 0 ? 'special' : 'tactical'));
    const tier = broken ? 'recover' : normalizeSkillTier(rawType);
    const canUse = hObj?.usable !== undefined
      ? Boolean(hObj.usable)
      : (sObj?.canUse !== undefined ? Boolean(sObj.canUse) : Boolean(rawCanUse[idx] ?? true));
    return {
      tier,
      rawType,
      canUse,
      iconId: broken ? 'sk-recover' : normalizeSkillIcon(rawType, idx, raw.id),
    };
  });

  const rawNextType = (raw.nextSkill && typeof raw.nextSkill === 'object')
    ? (raw.nextSkill.isRecover ? 'recover' : (raw.nextSkill.category || 'special'))
    : (raw.nextType || raw.next?.tier || raw.next?.type || raw.deck?.nextGhost?.tier || 'special');
  const nextIconId = normalizeSkillIcon(rawNextType, 2, raw.id);

  // Emblem & Weapon Name
  const emblemId = raw.emblemId
    || ARCHETYPE_EMBLEM[raw.archetypeId]
    || ARCHETYPE_EMBLEM[raw.kit]
    || `em-${String((hashIndex(raw.id || raw.name, 20) + 1)).padStart(2, '0')}`;

  const weaponName = raw.weaponName
    || WEAPON_LABEL[weaponType]
    || WEAPON_LABEL[raw.archetypeId]
    || WEAPON_LABEL[raw.kit]
    || raw.title
    || '制式武装';

  // Active statuses list
  const statuses = [];
  if (broken) statuses.push('broken');
  if (prepared) statuses.push('prepared');
  if (guarding) statuses.push('guard');
  if (raw.statuses && typeof raw.statuses === 'object') {
    for (const [key, val] of Object.entries(raw.statuses)) {
      if (Number(val) > 0 && statuses.length < 12) {
        if (!statuses.includes(key)) statuses.push(key);
      }
    }
  }

  // Position normalized to { x, y, z }
  const pos = raw.position || { x: raw.x ?? 0, y: raw.y ?? 0.25, z: raw.z ?? 0 };
  const position = {
    x: Number(pos.x ?? 0),
    y: pos.z !== undefined ? Number(pos.y ?? 0.25) : 0.25,
    z: pos.z !== undefined ? Number(pos.z) : Number(pos.y ?? 0),
  };

  return {
    id: raw.id,
    name: raw.name || raw.id,
    weaponName,
    emblemId,
    factionId,
    onField,
    inCombat,
    guarding,
    prepared,
    broken,
    hp,
    maxHp,
    balance,
    maxBalance,
    energy,
    maxEnergy,
    usesAmmo,
    ammo,
    maxAmmo,
    slots,
    nextIconId,
    queuedSlot: raw.queuedSlot ?? null,
    statuses,
    redeployRemain,
    redeployTotal,
    redeployReady,
    position,
    raw,
  };
}

function buildSvgSpriteDefs() {
  const svg = svgEl('svg', {
    id: 'hud-svg-defs',
    width: '0',
    height: '0',
    'aria-hidden': 'true',
    style: 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;',
  });

  svg.innerHTML = `<defs>
    <pattern id="crit-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="4" stroke="#E5484D" stroke-width="1" stroke-opacity="0.45" />
    </pattern>

    <!-- 20 Minimalist Geometric Agent Emblems (16x16) -->
    <g id="em-01"><line x1="3" y1="13" x2="13" y2="3" stroke="#F2F0EA" stroke-width="1.8" stroke-linecap="square" /><line x1="5" y1="7.5" x2="8.5" y2="11" stroke="#38BDF8" stroke-width="1.4" stroke-linecap="square" /><rect x="11" y="10.5" width="2.2" height="2.2" fill="#38BDF8" /></g>
    <g id="em-02"><polygon points="8,2.5 13.5,8 8,13.5 2.5,8" fill="none" stroke="#F2F0EA" stroke-width="1.3" /><line x1="8" y1="1" x2="8" y2="4.5" stroke="#F5B027" stroke-width="1.3" /><line x1="8" y1="11.5" x2="8" y2="15" stroke="#F5B027" stroke-width="1.3" /><line x1="1" y1="8" x2="4.5" y2="8" stroke="#F5B027" stroke-width="1.3" /><line x1="11.5" y1="8" x2="15" y2="8" stroke="#F5B027" stroke-width="1.3" /><rect x="7" y="7" width="2" height="2" fill="#F2F0EA" /></g>
    <g id="em-03"><line x1="8" y1="2.5" x2="8" y2="14" stroke="#F2F0EA" stroke-width="1.6" /><polygon points="8,2 10.5,5.5 5.5,5.5" fill="#10B981" /><polyline points="3.5,6 6,9 3.5,11.5" fill="none" stroke="#F2F0EA" stroke-width="1.4" /><polyline points="12.5,6 10,9 12.5,11.5" fill="none" stroke="#F2F0EA" stroke-width="1.4" /></g>
    <g id="em-04"><line x1="3" y1="12.5" x2="8.5" y2="7" stroke="#F2F0EA" stroke-width="1.7" /><line x1="5.5" y1="13" x2="11" y2="7.5" stroke="#F43F5E" stroke-width="1.7" /><line x1="8" y1="10.5" x2="13.5" y2="5" stroke="#F2F0EA" stroke-width="1.7" /><polygon points="10.5,2.5 13.5,2.5 13.5,5.5" fill="#F43F5E" /></g>
    <g id="em-05"><polyline points="3,4 6.5,8 3,12" fill="none" stroke="#F2F0EA" stroke-width="1.6" /><polyline points="13,4 9.5,8 13,12" fill="none" stroke="#F2F0EA" stroke-width="1.6" /><line x1="8" y1="3" x2="8" y2="13" stroke="#A78BFA" stroke-width="1.4" /></g>
    <g id="em-06"><polygon points="8,2 13.5,5 13.5,11 8,14 2.5,11 2.5,5" fill="none" stroke="#64748B" stroke-width="1.1" /><rect x="7" y="4.5" width="2" height="7" fill="#38BDF8" /><rect x="4.5" y="7" width="7" height="2" fill="#F2F0EA" /></g>
    <g id="em-07"><path d="M11.5,3.2 A5.5,5.5 0 1,0 11.5,12.8 A4.2,4.2 0 1,1 11.5,3.2 Z" fill="#F2F0EA" /><polygon points="11.5,6.4 13.1,8 11.5,9.6 9.9,8" fill="#F5B027" /></g>
    <g id="em-08"><polygon points="9.5,2 4,8.5 7.8,8.5 6.5,14 12,7.5 8.2,7.5" fill="#F2F0EA" /><rect x="11.5" y="11.5" width="2" height="2" fill="#38BDF8" /></g>
    <g id="em-09"><polygon points="3.5,3 12.5,3 12.5,9 8,13.5 3.5,9" fill="none" stroke="#F2F0EA" stroke-width="1.4" /><polygon points="8,3 12.5,3 12.5,9 8,13.5" fill="#10B981" fill-opacity="0.35" /><line x1="8" y1="3" x2="8" y2="13.5" stroke="#10B981" stroke-width="1.2" /></g>
    <g id="em-10"><polyline points="2.5,10.5 4,4.5 8,8 12,4.5 13.5,10.5" fill="none" stroke="#F2F0EA" stroke-width="1.5" stroke-linejoin="miter" /><line x1="3" y1="12.8" x2="13" y2="12.8" stroke="#F5B027" stroke-width="1.6" /><rect x="7" y="3" width="2" height="2" fill="#F5B027" /></g>
    <g id="em-11"><polygon points="3.5,3 12.5,3 8,8" fill="#F2F0EA" /><polygon points="8,8 12.5,13 3.5,13" fill="none" stroke="#F43F5E" stroke-width="1.4" /></g>
    <g id="em-12"><polygon points="8,1.8 9.6,6.4 14.2,8 9.6,9.6 8,14.2 6.4,9.6 1.8,8 6.4,6.4" fill="#F2F0EA" /><rect x="7" y="7" width="2" height="2" fill="#0D0F13" /></g>
    <g id="em-13"><polygon points="3,4 13,4 11,8.5 5,8.5" fill="#F2F0EA" /><rect x="5" y="10.2" width="6" height="2.4" fill="#F5B027" /></g>
    <g id="em-14"><polyline points="2.5,8.5 8,3.5 13.5,8.5" fill="none" stroke="#F2F0EA" stroke-width="1.6" /><polyline points="4,12.5 8,8.5 12,12.5" fill="none" stroke="#38BDF8" stroke-width="1.6" /></g>
    <g id="em-15"><polygon points="5.2,2.5 10.8,2.5 13.5,5.2 13.5,10.8 10.8,13.5 5.2,13.5 2.5,10.8 2.5,5.2" fill="none" stroke="#F2F0EA" stroke-width="1.3" /><polygon points="8,5.2 10.8,8 8,10.8 5.2,8" fill="#F43F5E" /></g>
    <g id="em-16"><rect x="3" y="3" width="3.5" height="10" fill="#F2F0EA" /><rect x="9.5" y="3" width="3.5" height="10" fill="#F2F0EA" /><rect x="6.5" y="6.5" width="3" height="3" fill="#10B981" /></g>
    <g id="em-17"><circle cx="8" cy="8" r="2.2" fill="#38BDF8" /><line x1="2.5" y1="4" x2="6" y2="6.5" stroke="#F2F0EA" stroke-width="1.5" /><line x1="13.5" y1="4" x2="10" y2="6.5" stroke="#F2F0EA" stroke-width="1.5" /><line x1="4" y1="12.5" x2="6.5" y2="10" stroke="#F2F0EA" stroke-width="1.3" /><line x1="12" y1="12.5" x2="9.5" y2="10" stroke="#F2F0EA" stroke-width="1.3" /></g>
    <g id="em-18"><line x1="8" y1="2" x2="8" y2="14" stroke="#F2F0EA" stroke-width="1.3" /><line x1="2.8" y1="5" x2="13.2" y2="11" stroke="#67E8F9" stroke-width="1.3" /><line x1="13.2" y1="5" x2="2.8" y2="11" stroke="#67E8F9" stroke-width="1.3" /></g>
    <g id="em-19"><path d="M3,11 A5.5,5.5 0 0,1 13,5" fill="none" stroke="#A78BFA" stroke-width="1.5" /><line x1="2.5" y1="12.5" x2="13.5" y2="3.5" stroke="#F2F0EA" stroke-width="1.6" /></g>
    <g id="em-20"><path d="M3,10 A5,5 0 0,1 13,10 Z" fill="#FB923C" /><line x1="2" y1="12.2" x2="14" y2="12.2" stroke="#F2F0EA" stroke-width="1.5" /></g>

    <!-- 12 Minimalist Vector Skill Icons (14x14) + Golden Restore-Balance Icon -->
    <g id="sk-01"><path d="M2,12 Q5.5,5.5 12,2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" /><line x1="7.5" y1="11.5" x2="12" y2="7" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.6" /></g>
    <g id="sk-02"><line x1="2" y1="9" x2="9" y2="2" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" /><line x1="3.5" y1="11.5" x2="11.5" y2="3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" /><line x1="6.5" y1="12.5" x2="12.5" y2="6.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="square" /></g>
    <g id="sk-03"><polygon points="12.8,7 7.2,4 5.2,7 7.2,10" fill="currentColor" /><line x1="1.5" y1="7" x2="6.5" y2="7" stroke="currentColor" stroke-width="1.6" /></g>
    <g id="sk-04"><circle cx="7" cy="7" r="4" fill="none" stroke="currentColor" stroke-width="1.3" /><line x1="1.5" y1="12.5" x2="12.5" y2="1.5" stroke="currentColor" stroke-width="1.7" /></g>
    <g id="sk-05"><polygon points="5.5,2.5 7.5,2.5 3.5,6.5 1.5,6.5" fill="currentColor" /><polygon points="9.5,4 12,4 6,10 3.5,10" fill="currentColor" /><polygon points="11,8 13,8 9,12 7,12" fill="currentColor" /></g>
    <g id="sk-06"><line x1="2.5" y1="2.5" x2="11.5" y2="11.5" stroke="currentColor" stroke-width="1.7" /><line x1="11.5" y1="2.5" x2="2.5" y2="11.5" stroke="currentColor" stroke-width="1.7" /><polygon points="7,4.5 9.5,7 7,9.5 4.5,7" fill="currentColor" /></g>
    <g id="sk-07"><path d="M2.5,3.5 A7.5,7.5 0 0,1 11.5,11.5 L8.5,11.5 A4.5,4.5 0 0,0 2.5,6.5 Z" fill="currentColor" /><line x1="2" y1="12" x2="7.5" y2="6.5" stroke="currentColor" stroke-width="1.6" /></g>
    <g id="sk-08"><rect x="4.8" y="4.8" width="4.4" height="4.4" fill="currentColor" /><path d="M2,5.5 A5.5,5.5 0 0,1 5.5,2" fill="none" stroke="currentColor" stroke-width="1.5" /><path d="M8.5,2 A5.5,5.5 0 0,1 12,5.5" fill="none" stroke="currentColor" stroke-width="1.5" /><path d="M12,8.5 A5.5,5.5 0 0,1 8.5,12" fill="none" stroke="currentColor" stroke-width="1.5" /><path d="M5.5,12 A5.5,5.5 0 0,1 2,8.5" fill="none" stroke="currentColor" stroke-width="1.5" /></g>
    <g id="sk-09"><polygon points="3,2.5 11,2.5 11,8 7,12 3,8" fill="none" stroke="currentColor" stroke-width="1.6" /><polyline points="5.2,7.2 7,5.2 8.8,7.2" fill="none" stroke="currentColor" stroke-width="1.5" /></g>
    <g id="sk-10"><polygon points="7,1 8.8,5.2 13,7 8.8,8.8 7,13 5.2,8.8 1,7 5.2,5.2" fill="currentColor" /><polygon points="7,4.8 9.2,7 7,9.2 4.8,7" fill="#F43F5E" /></g>
    <g id="sk-11"><line x1="1.5" y1="12.5" x2="12.5" y2="1.5" stroke="currentColor" stroke-width="2.2" /><polygon points="8.5,1.5 12.5,1.5 12.5,5.5" fill="#F43F5E" /><polygon points="5,5 9,9 7,11 3,7" fill="none" stroke="currentColor" stroke-width="1.3" /></g>
    <g id="sk-12"><polygon points="7,3 11,7 7,11 3,7" fill="currentColor" /><rect x="5.8" y="5.8" width="2.4" height="2.4" fill="#F43F5E" /><line x1="7" y1="0.8" x2="7" y2="2.6" stroke="currentColor" stroke-width="1.4" /><line x1="7" y1="11.4" x2="7" y2="13.2" stroke="currentColor" stroke-width="1.4" /><line x1="0.8" y1="7" x2="2.6" y2="7" stroke="currentColor" stroke-width="1.4" /><line x1="11.4" y1="7" x2="13.2" y2="7" stroke="currentColor" stroke-width="1.4" /></g>
    <g id="sk-recover">
      <line x1="2" y1="6.5" x2="12" y2="6.5" stroke="#FDE047" stroke-width="1.6" stroke-linecap="square" />
      <polygon points="7,7.5 4.2,12 9.8,12" fill="#F5B027" />
      <polyline points="4.2,4.2 7,1.4 9.8,4.2" fill="none" stroke="#FEF08A" stroke-width="1.6" stroke-linecap="square" />
      <rect x="1.5" y="7.5" width="2.2" height="2.2" fill="#FDE047" />
      <rect x="10.3" y="7.5" width="2.2" height="2.2" fill="#FDE047" />
    </g>

    <!-- Skill Slot Frames (24x24) -->
    <g id="slot-special"><polygon points="0,0 21,0 24,3 24,24 0,24" fill="#1B202A" stroke="#425066" stroke-width="1" /><rect x="1" y="1" width="19" height="2" fill="#38BDF8" /></g>
    <g id="slot-tactical"><polygon points="0,0 20.5,0 24,3.5 24,24 0,24" fill="#231E17" stroke="#D99B26" stroke-width="1" /><rect x="1" y="1" width="18.5" height="2" fill="#F5B027" /><polygon points="20.5,0 24,0 24,3.5" fill="#F5B027" fill-opacity="0.75" /></g>
    <g id="slot-finisher"><polygon points="0,0 20,0 24,4 24,24 0,24" fill="#29151B" stroke="#F43F5E" stroke-width="1.3" /><rect x="1.5" y="1.5" width="17.5" height="2" fill="#F43F5E" /><rect x="6" y="21.2" width="12" height="1.5" fill="#F43F5E" /><polyline points="2.5,6 2.5,2.5 6,2.5" fill="none" stroke="#FFE4E6" stroke-width="0.9" /><polyline points="21.5,18 21.5,21.5 18,21.5" fill="none" stroke="#FFE4E6" stroke-width="0.9" /></g>
    <g id="slot-recover"><polygon points="0,0 20,0 24,4 24,24 0,24" fill="#2B210E" stroke="#FACC15" stroke-width="1.3" /><rect x="1.5" y="1.5" width="17.5" height="2" fill="#FACC15" /><rect x="5" y="21.2" width="14" height="1.5" fill="#F5B027" /><polygon points="20,0 24,0 24,4" fill="#FACC15" fill-opacity="0.85" /></g>
    <g id="slot-hover-rim"><polygon points="0,0 21,0 24,3 24,24 0,24" fill="none" stroke="#F2F0EA" stroke-width="1.1" stroke-opacity="0.85" /><rect x="4" y="23.2" width="16" height="1.6" fill="#F2F0EA" /></g>
    <g id="slot-queued-rim"><polygon points="0,0 21,0 24,3 24,24 0,24" fill="none" stroke="#38BDF8" stroke-width="1.5" /><rect x="2" y="22.5" width="20" height="2" fill="#38BDF8" /></g>
    <g id="ghost-bracket"><line x1="0.5" y1="2" x2="0.5" y2="14" stroke="#8592A8" stroke-width="1" stroke-dasharray="2,2" stroke-opacity="0.55" /><polyline points="15.2,6.2 17,8 15.2,9.8" fill="none" stroke="#8592A8" stroke-width="1" stroke-opacity="0.4" /></g>

    <!-- 5x3 Rigid Tile Templates (84x56) -->
    <g id="tile-base"><polygon points="0,0 79,0 84,5 84,56 0,56" fill="#161921" stroke="#2D3342" stroke-width="1" /><rect x="5" y="5" width="16" height="16" fill="#101319" stroke="#2A303E" stroke-width="0.8" /><line x1="5" y1="24" x2="79" y2="24" stroke="#232836" stroke-width="0.8" /></g>
    <g id="tile-hover"><polygon points="0,0 79,0 84,5 84,56 0,56" fill="#1D222E" stroke="#F2F0EA" stroke-width="1.4" /><rect x="0" y="0" width="24" height="2" fill="#F2F0EA" /><rect x="5" y="5" width="16" height="16" fill="#12161F" stroke="#F2F0EA" stroke-width="0.9" stroke-opacity="0.65" /><line x1="5" y1="24" x2="79" y2="24" stroke="#3A4256" stroke-width="0.8" /></g>
    <g id="tile-critical"><polygon points="0,0 79,0 84,5 84,56 0,56" fill="#1D161A" stroke="#D93D47" stroke-width="1.2" /><rect x="0" y="54" width="84" height="2" fill="#E5484D" /><rect x="5" y="5" width="16" height="16" fill="#140F12" stroke="#8F2D34" stroke-width="0.9" /><line x1="5" y1="24" x2="79" y2="24" stroke="#3E2328" stroke-width="0.8" /></g>
    <g id="tile-finisher-ready"><polygon points="0,0 79,0 84,5 84,56 0,56" fill="#1A1821" stroke="#6B3442" stroke-width="1.1" /><polygon points="79,0 84,0 84,5" fill="#F43F5E" /><rect x="5" y="5" width="16" height="16" fill="#121118" stroke="#4D3540" stroke-width="0.8" /><line x1="5" y1="24" x2="79" y2="24" stroke="#342632" stroke-width="0.8" /></g>
    <g id="tile-empty"><polygon points="0,0 79,0 84,5 84,56 0,56" fill="#101319" stroke="#1D222E" stroke-width="0.9" /><polyline points="0,6 0,0 6,0" fill="none" stroke="#31394A" stroke-width="1" /><polyline points="0,50 0,56 6,56" fill="none" stroke="#31394A" stroke-width="1" /><polyline points="78,56 84,56 84,50" fill="none" stroke="#31394A" stroke-width="1" /><rect x="5" y="5" width="16" height="16" fill="none" stroke="#1C212D" stroke-width="0.8" /><rect x="25" y="7" width="54" height="5" fill="#151922" /><rect x="25" y="15" width="54" height="4" fill="#151922" /><rect x="25" y="27" width="24" height="24" fill="none" stroke="#1B202C" stroke-width="0.8" /><rect x="55" y="27" width="24" height="24" fill="none" stroke="#1B202C" stroke-width="0.8" /></g>

    <g id="combat-panel-chassis"><polygon points="0,0 452,0 464,12 464,200 12,200 0,188" fill="#11141B" stroke="#2D3546" stroke-width="1.3" /><rect x="0" y="0" width="3" height="188" fill="#F43F5E" /><polygon points="452,0 464,0 464,12" fill="#2A3244" /><line x1="12" y1="199" x2="72" y2="199" stroke="#F43F5E" stroke-width="1.6" /><line x1="408" y1="1" x2="448" y2="1" stroke="#455068" stroke-width="1.2" /></g>
    <g id="hp-ticks"><line x1="38.5" y1="7" x2="38.5" y2="12" stroke="#161921" stroke-width="0.9" /><line x1="52" y1="7" x2="52" y2="12" stroke="#161921" stroke-width="0.9" /><line x1="65.5" y1="7" x2="65.5" y2="12" stroke="#161921" stroke-width="0.9" /></g>

    <!-- 5 Combat Status Badges (22x12) -->
    <g id="cs-combat"><polygon points="0,0 19,0 22,3 22,12 0,12" fill="#3B141D" stroke="#F43F5E" stroke-width="0.9" /><line x1="6.5" y1="2.5" x2="15.5" y2="9.5" stroke="#FFE4E6" stroke-width="1.5" stroke-linecap="square" /><line x1="15.5" y1="2.5" x2="6.5" y2="9.5" stroke="#FFE4E6" stroke-width="1.5" stroke-linecap="square" /><rect x="10" y="5" width="2" height="2" fill="#F43F5E" /></g>
    <g id="cs-guard"><polygon points="0,0 19,0 22,3 22,12 0,12" fill="#102B23" stroke="#10B981" stroke-width="0.9" /><polygon points="7.5,2.2 14.5,2.2 14.5,6.8 11,9.8 7.5,6.8" fill="none" stroke="#34D399" stroke-width="1.2" /><rect x="10.1" y="4" width="1.8" height="3.2" fill="#34D399" /></g>
    <g id="cs-prepared"><polygon points="0,0 19,0 22,3 22,12 0,12" fill="#2E230F" stroke="#F5B027" stroke-width="0.9" /><polygon points="11,1.8 12.4,4.8 15.6,6 12.4,7.2 11,10.2 9.6,7.2 6.4,6 9.6,4.8" fill="#F5B027" /></g>
    <g id="cs-idle"><polygon points="0,0 19,0 22,3 22,12 0,12" fill="#122334" stroke="#38BDF8" stroke-width="0.9" /><polygon points="11,2.2 15,6 11,9.8 7,6" fill="none" stroke="#38BDF8" stroke-width="1.15" /><rect x="10" y="5" width="2" height="2" fill="#E0F2FE" /></g>
    <g id="cs-offfield"><polygon points="0,0 19,0 22,3 22,12 0,12" fill="#1A1E28" stroke="#64748B" stroke-width="0.85" stroke-dasharray="2.5,1.5" /><line x1="11" y1="2.2" x2="11" y2="7.5" stroke="#94A3B8" stroke-width="1.35" /><polyline points="8.2,5.6 11,8.4 13.8,5.6" fill="none" stroke="#94A3B8" stroke-width="1.3" /><line x1="7" y1="10" x2="15" y2="10" stroke="#34D399" stroke-width="1.1" /></g>

    <!-- Resource Templates -->
    <g id="res-energy-base"><polygon points="2.5,0.5 4.8,3 2.5,5.5 0.2,3" fill="#22D3EE" /><rect x="7" y="1" width="61" height="3.8" fill="#162632" /></g>
    <g id="ammo-melee"><line x1="0.8" y1="8.5" x2="4.2" y2="8.5" stroke="#3C4557" stroke-width="1.2" /><line x1="7" y1="8.5" x2="68" y2="8.5" stroke="#262D3B" stroke-width="1.2" stroke-dasharray="4,3" /></g>
    <g id="hp-ticks-78"><line x1="25.5" y1="21" x2="25.5" y2="26" stroke="#151821" stroke-width="0.9" /><line x1="45" y1="21" x2="45" y2="26" stroke="#151821" stroke-width="0.9" /><line x1="64.5" y1="21" x2="64.5" y2="26" stroke="#151821" stroke-width="0.9" /></g>

    <!-- 14 Status Effect Cells (12x12) -->
    <g id="st-01"><rect x="0" y="0" width="12" height="12" fill="#132433" stroke="#38BDF8" stroke-width="0.65" stroke-opacity="0.75" /><polygon points="6,1.6 7.2,4.4 10,5.6 7.2,6.8 6,9.6 4.8,6.8 2,5.6 4.8,4.4" fill="#38BDF8" /><rect x="4.5" y="10.3" width="3" height="1" fill="#38BDF8" /></g>
    <g id="st-02"><rect x="0" y="0" width="12" height="12" fill="#112922" stroke="#10B981" stroke-width="0.65" stroke-opacity="0.75" /><polygon points="3,2.1 9,2.1 9,6.2 6,9.2 3,6.2" fill="none" stroke="#10B981" stroke-width="1.2" /><rect x="5.1" y="3.9" width="1.8" height="2.8" fill="#10B981" /><rect x="3.5" y="10.3" width="2" height="1" fill="#10B981" /><rect x="6.5" y="10.3" width="2" height="1" fill="#10B981" /></g>
    <g id="st-03"><rect x="0" y="0" width="12" height="12" fill="#132433" stroke="#38BDF8" stroke-width="0.65" stroke-opacity="0.75" /><polyline points="3,5.8 6,2.8 9,5.8" fill="none" stroke="#38BDF8" stroke-width="1.35" stroke-linecap="square" /><polyline points="3,8.5 6,5.5 9,8.5" fill="none" stroke="#38BDF8" stroke-width="1.35" stroke-linecap="square" /></g>
    <g id="st-04"><rect x="0" y="0" width="12" height="12" fill="#2E141C" stroke="#F43F5E" stroke-width="0.65" stroke-opacity="0.82" /><polygon points="7.2,1.5 3.2,6 6.1,6 4.8,9.6 8.8,5.1 5.9,5.1" fill="#F43F5E" /><rect x="2.5" y="10.3" width="2" height="1" fill="#F43F5E" /><rect x="5" y="10.3" width="2" height="1" fill="#F43F5E" /><rect x="7.5" y="10.3" width="2" height="1" fill="#F43F5E" /></g>
    <g id="st-05"><rect x="0" y="0" width="12" height="12" fill="#2C1519" stroke="#E5484D" stroke-width="0.65" stroke-opacity="0.78" /><path d="M6,1.8 L8.6,6 A2.6,2.6 0 1,1 3.4,6 Z" fill="#E5484D" /><rect x="3.5" y="10.3" width="2" height="1" fill="#E5484D" /><rect x="6.5" y="10.3" width="2" height="1" fill="#E5484D" /></g>
    <g id="st-06"><rect x="0" y="0" width="12" height="12" fill="#2E1D12" stroke="#FB923C" stroke-width="0.65" stroke-opacity="0.78" /><polygon points="6,1.6 9,6 7.7,9.2 4.3,9.2 3,6" fill="#FB923C" /><polygon points="6,4.7 7.3,6.8 6,8.3 4.7,6.8" fill="#0D0F13" /></g>
    <g id="st-07"><rect x="0" y="0" width="12" height="12" fill="#10272E" stroke="#22D3EE" stroke-width="0.65" stroke-opacity="0.78" /><polygon points="6,1.6 8.5,5.6 6,9.6 3.5,5.6" fill="#22D3EE" /><rect x="1.8" y="4.9" width="1.2" height="1.4" fill="#22D3EE" /><rect x="9" y="4.9" width="1.2" height="1.4" fill="#22D3EE" /></g>
    <g id="st-08"><rect x="0" y="0" width="12" height="12" fill="#2B2212" stroke="#F5B027" stroke-width="0.65" stroke-opacity="0.78" /><polygon points="4.5,3.8 6,1.8 7.5,3.8 7.5,9.1 4.5,9.1" fill="#F5B027" /><line x1="2.4" y1="8.8" x2="9.6" y2="2.2" stroke="#0D0F13" stroke-width="1.35" /></g>
    <g id="st-09"><rect x="0" y="0" width="12" height="12" fill="#201933" stroke="#A78BFA" stroke-width="0.65" stroke-opacity="0.78" /><polygon points="2,5.6 6,2.8 10,5.6 6,8.4" fill="none" stroke="#A78BFA" stroke-width="1.15" /><line x1="2.6" y1="8.8" x2="9.4" y2="2.4" stroke="#A78BFA" stroke-width="1.2" /></g>
    <g id="st-10"><rect x="0" y="0" width="12" height="12" fill="#2A2512" stroke="#FACC15" stroke-width="0.65" stroke-opacity="0.78" /><circle cx="6" cy="5.6" r="2.7" fill="none" stroke="#FACC15" stroke-width="1.05" /><line x1="6" y1="1.6" x2="6" y2="3.7" stroke="#FACC15" stroke-width="1.05" /><line x1="6" y1="7.5" x2="6" y2="9.6" stroke="#FACC15" stroke-width="1.05" /><line x1="2" y1="5.6" x2="4.1" y2="5.6" stroke="#FACC15" stroke-width="1.05" /><line x1="7.9" y1="5.6" x2="10" y2="5.6" stroke="#FACC15" stroke-width="1.05" /></g>
    <g id="st-11"><rect x="0" y="0" width="12" height="12" fill="#112A28" stroke="#2DD4BF" stroke-width="0.65" stroke-opacity="0.78" /><polyline points="2.8,2.8 5.8,5.6 2.8,8.4" fill="none" stroke="#2DD4BF" stroke-width="1.35" stroke-linecap="square" /><polyline points="6.2,2.8 9.2,5.6 6.2,8.4" fill="none" stroke="#2DD4BF" stroke-width="1.35" stroke-linecap="square" /></g>
    <g id="st-12"><rect x="0" y="0" width="12" height="12" fill="#261834" stroke="#C084FC" stroke-width="0.65" stroke-opacity="0.78" /><rect x="2.2" y="3.8" width="4.4" height="3.6" fill="none" stroke="#C084FC" stroke-width="1.15" /><rect x="5.4" y="3.8" width="4.4" height="3.6" fill="none" stroke="#C084FC" stroke-width="1.15" /></g>
    <g id="st-13"><rect x="0" y="0" width="12" height="12" fill="#2E1720" stroke="#FB7185" stroke-width="0.65" stroke-opacity="0.78" /><polygon points="2.4,2.4 5.4,2.4 5.4,9" fill="#FB7185" /><polygon points="9.6,2.4 6.6,2.4 6.6,9" fill="#FB7185" /><rect x="4.5" y="10.3" width="3" height="1" fill="#FB7185" /></g>
    <g id="st-14"><rect x="0" y="0" width="12" height="12" fill="#112B22" stroke="#34D399" stroke-width="0.65" stroke-opacity="0.78" /><rect x="4.9" y="2" width="2.2" height="7.2" fill="#34D399" /><rect x="2.4" y="4.5" width="7.2" height="2.2" fill="#34D399" /></g>
    <g id="st-empty"><rect x="0" y="0" width="12" height="12" fill="#10131A" stroke="#1E2432" stroke-width="0.6" /></g>

    <!-- 2x10 Roster Card Shells (212x50) & Panel Chassis (446x552) -->
    <g id="card-active"><polygon points="0,0 207,0 212,5 212,50 0,50" fill="#171B24" stroke="#2D3546" stroke-width="0.9" /><rect x="0" y="0" width="3" height="50" fill="#38BDF8" /><rect x="6" y="4" width="12" height="12" fill="#101319" stroke="#2A3140" stroke-width="0.7" /><line x1="6" y1="18.5" x2="206" y2="18.5" stroke="#222836" stroke-width="0.65" /><line x1="6" y1="32" x2="206" y2="32" stroke="#1E2431" stroke-width="0.6" /></g>
    <g id="card-combat"><polygon points="0,0 207,0 212,5 212,50 0,50" fill="#1B161E" stroke="#5A2835" stroke-width="0.95" /><rect x="0" y="0" width="3" height="50" fill="#F43F5E" /><rect x="6" y="4" width="12" height="12" fill="#121016" stroke="#4D2933" stroke-width="0.7" /><line x1="6" y1="18.5" x2="206" y2="18.5" stroke="#312028" stroke-width="0.65" /><line x1="6" y1="32" x2="206" y2="32" stroke="#2B1C24" stroke-width="0.6" /></g>
    <g id="card-guard"><polygon points="0,0 207,0 212,5 212,50 0,50" fill="#151C21" stroke="#244B40" stroke-width="0.9" /><rect x="0" y="0" width="3" height="50" fill="#10B981" /><rect x="6" y="4" width="12" height="12" fill="#101518" stroke="#244239" stroke-width="0.7" /><line x1="6" y1="18.5" x2="206" y2="18.5" stroke="#1E332F" stroke-width="0.65" /><line x1="6" y1="32" x2="206" y2="32" stroke="#1B2C29" stroke-width="0.6" /></g>
    <g id="card-prepared"><polygon points="0,0 207,0 212,5 212,50 0,50" fill="#1A191F" stroke="#523E1E" stroke-width="0.9" /><rect x="0" y="0" width="3" height="50" fill="#F5B027" /><rect x="6" y="4" width="12" height="12" fill="#141317" stroke="#4A3B21" stroke-width="0.7" /><line x1="6" y1="18.5" x2="206" y2="18.5" stroke="#302B22" stroke-width="0.65" /><line x1="6" y1="32" x2="206" y2="32" stroke="#2B261E" stroke-width="0.6" /></g>
    <g id="card-offfield"><polygon points="0,0 207,0 212,5 212,50 0,50" fill="#11141B" stroke="#363E4F" stroke-width="0.9" stroke-dasharray="4,3" /><rect x="0" y="0" width="3" height="50" fill="#4B5568" /><rect x="6" y="4" width="12" height="12" fill="#0E1117" stroke="#272E3D" stroke-width="0.7" /><line x1="6" y1="18.5" x2="206" y2="18.5" stroke="#1E232F" stroke-width="0.65" /><line x1="6" y1="32" x2="206" y2="32" stroke="#1A1F2B" stroke-width="0.6" /></g>
    <g id="card-offfield-ready"><polygon points="0,0 207,0 212,5 212,50 0,50" fill="#10221C" stroke="#34D399" stroke-width="1.15" /><rect x="0" y="0" width="3" height="50" fill="#34D399" /><rect x="6" y="4" width="12" height="12" fill="#0D1714" stroke="#2E6F58" stroke-width="0.8" /><line x1="6" y1="18.5" x2="206" y2="18.5" stroke="#1F3D33" stroke-width="0.65" /><line x1="6" y1="32" x2="206" y2="32" stroke="#1A332A" stroke-width="0.6" /></g>

    <g id="roster-slot-empty">
      <polygon points="0,0 207,0 212,5 212,50 0,50" fill="#101319" stroke="#1C212E" stroke-width="0.85" />
      <polyline points="0,5 0,0 5,0" fill="none" stroke="#30384A" stroke-width="1" />
      <polyline points="0,45 0,50 5,50" fill="none" stroke="#30384A" stroke-width="1" />
      <polyline points="207,50 212,50 212,45" fill="none" stroke="#30384A" stroke-width="1" />
      <rect x="6" y="4" width="12" height="12" fill="none" stroke="#1B212E" stroke-width="0.7" />
      <rect x="22" y="8" width="44" height="4" fill="#161A24" />
      <rect x="134" y="8" width="44" height="4" fill="#161A24" />
      <rect x="184" y="4" width="22" height="12" fill="none" stroke="#1B212E" stroke-width="0.7" />
      <rect x="6" y="21" width="78" height="5" fill="#151922" />
      <rect x="90" y="21" width="68" height="4" fill="#151922" />
      <rect x="164" y="21" width="42" height="9" fill="none" stroke="#1B212E" stroke-width="0.7" />
      <use href="#st-empty" x="6" y="34" /><use href="#st-empty" x="23" y="34" /><use href="#st-empty" x="40" y="34" /><use href="#st-empty" x="57" y="34" /><use href="#st-empty" x="74" y="34" /><use href="#st-empty" x="91" y="34" />
      <use href="#st-empty" x="108" y="34" /><use href="#st-empty" x="125" y="34" /><use href="#st-empty" x="142" y="34" /><use href="#st-empty" x="159" y="34" /><use href="#st-empty" x="176" y="34" /><use href="#st-empty" x="193" y="34" />
    </g>

    <g id="roster-panel-chassis"><polygon points="0,0 434,0 446,12 446,552 12,552 0,540" fill="#11141B" stroke="#2D3546" stroke-width="1.3" /><rect x="0" y="0" width="3" height="540" fill="#38BDF8" /><polygon points="434,0 446,0 446,12" fill="#2A3244" /><line x1="12" y1="551" x2="84" y2="551" stroke="#38BDF8" stroke-width="1.6" /><line x1="382" y1="1" x2="430" y2="1" stroke="#455068" stroke-width="1.2" /></g>
  </defs>`;
  return svg;
}

export class HudLayer {
  /**
   * @param {HTMLElement} rootEl
   * @param {Object} handlers
   */
  constructor(rootEl, handlers = {}) {
    this.rootEl = rootEl;
    this.handlers = handlers;

    this.myFactionId = null;
    this.roomId = 'main';
    this.playerName = '';
    this.connected = false;
    this.muted = false;
    this.isRosterOpen = false;

    this.hoveredCombatAgentId = null;
    this.focusedAgentId = null;
    this.activeTactic = 'hold';
    this.moveState = 'idle'; // 'idle' | 'selecting_agents' | 'selecting_target'
    this.moveRadiusMeters = 10;
    this.selectedNonCombatIds = [];

    this._combatAgents = [];
    this._rosterAgents = [];
    this._allAgents = [];
    this._lastSnapshot = null;
    this._toastTimer = null;
    this._slotFlash = new Map(); // key: `${agentId}:${slotIndex}` -> remainingSec

    this.rootEl.innerHTML = '';
    this.rootEl.appendChild(buildSvgSpriteDefs());

    this._buildTopBars();
    this._buildBottomLeftCluster();
    this._buildRightRosterDrawer();
    this._buildToastStrip();
  }

  getHoveredCombatAgentId() {
    return this.hoveredCombatAgentId;
  }

  isRosterExpanded() {
    return this.isRosterOpen;
  }

  setRosterExpanded(open) {
    this.isRosterOpen = Boolean(open);
    this._rosterDrawer.classList.toggle('is-open', this.isRosterOpen);
    this._rosterTabBtn.classList.toggle('is-active', this.isRosterOpen);
    this._drawerHandle.setAttribute('aria-expanded', String(this.isRosterOpen));
  }

  toggleRoster() {
    this.setRosterExpanded(!this.isRosterOpen);
  }

  setMoveState(state, radiusMeters = 10, selectedIds = []) {
    this.moveState = state;
    this.moveRadiusMeters = radiusMeters;
    this.selectedNonCombatIds = Array.isArray(selectedIds) ? selectedIds : [];
    const moveBtn = this._opButtons.get('move');
    if (moveBtn) {
      moveBtn.classList.toggle('is-active', state !== 'idle');
    }
    this._updateMoveHint();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._muteBtn.classList.toggle('is-muted', this.muted);
    this._muteBtn.dataset.state = this.muted ? 'muted' : 'on';
  }

  setConnectionStatus(connected, meta = {}) {
    this.connected = Boolean(connected);
    if (meta.roomId) this.roomId = String(meta.roomId);
    if (meta.playerName) this.playerName = String(meta.playerName);
    this._connDot.classList.toggle('is-online', this.connected);
    this._connText.textContent = this.connected ? '在线' : '重连';
    this._roomText.textContent = this.roomId;
    if (!this._editingName && this.playerName) {
      this._nameInput.value = this.playerName;
    }
  }

  setIdentity({ myFactionId, roomId, playerName }) {
    if (myFactionId !== undefined) this.myFactionId = myFactionId || null;
    if (roomId) this.roomId = String(roomId);
    if (playerName) this.playerName = String(playerName);
    this._roomText.textContent = this.roomId;
    if (!this._editingName && this.playerName) {
      this._nameInput.value = this.playerName;
    }
    if (this._lastSnapshot) {
      this.update(this._lastSnapshot);
    }
  }

  flashSlot(agentId, slotIndex) {
    this._slotFlash.set(`${agentId}:${slotIndex}`, 0.28);
    this._renderCombatMatrix();
  }

  showToast(text, kind = 'info') {
    if (!text) return;
    this._toastEl.textContent = text;
    this._toastEl.className = `hud-toast is-visible is-${kind}`;
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this._toastEl.classList.remove('is-visible');
    }, 2400);
  }

  tick(dt) {
    if (this._slotFlash.size > 0) {
      let changed = false;
      for (const [k, v] of this._slotFlash.entries()) {
        const next = v - dt;
        if (next <= 0) {
          this._slotFlash.delete(k);
          changed = true;
        } else {
          this._slotFlash.set(k, next);
        }
      }
      if (changed) this._renderCombatMatrix();
    }
  }

  _buildTopBars() {
    // Top-Left Micro Bar: Conn + Room/Invite + Name + 4-Faction Switcher
    const topLeft = document.createElement('div');
    topLeft.id = 'hud-top-left';
    topLeft.className = 'hud-top-left hud-interactive';

    const netStrip = document.createElement('div');
    netStrip.className = 'hud-net-strip';

    this._connDot = document.createElement('span');
    this._connDot.className = 'conn-dot';
    this._connText = document.createElement('span');
    this._connText.className = 'conn-label';
    this._connText.textContent = '重连';

    const roomTag = document.createElement('span');
    roomTag.className = 'room-chip';
    roomTag.textContent = '房:';
    this._roomText = document.createElement('strong');
    this._roomText.textContent = this.roomId;
    roomTag.appendChild(this._roomText);

    this._inviteBtn = document.createElement('button');
    this._inviteBtn.type = 'button';
    this._inviteBtn.className = 'hud-mini-btn';
    this._inviteBtn.textContent = '复制邀请';
    this._inviteBtn.addEventListener('click', () => {
      if (this.handlers.onCopyInvite) this.handlers.onCopyInvite();
    });

    this._editingName = false;
    this._nameInput = document.createElement('input');
    this._nameInput.type = 'text';
    this._nameInput.className = 'name-input';
    this._nameInput.maxLength = 18;
    this._nameInput.value = this.playerName;
    this._nameInput.setAttribute('aria-label', '玩家昵称');
    this._nameInput.addEventListener('focus', () => {
      this._editingName = true;
    });
    const commitName = () => {
      this._editingName = false;
      const val = this._nameInput.value.trim();
      if (val && this.handlers.onRenamePlayer) {
        this.handlers.onRenamePlayer(val);
      } else {
        this._nameInput.value = this.playerName;
      }
    };
    this._nameInput.addEventListener('blur', commitName);
    this._nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this._nameInput.blur();
      } else if (e.key === 'Escape') {
        this._nameInput.value = this.playerName;
        this._nameInput.blur();
      }
      e.stopPropagation();
    });

    netStrip.append(this._connDot, this._connText, roomTag, this._inviteBtn, this._nameInput);

    // 4-Faction Switcher
    const factionStrip = document.createElement('div');
    factionStrip.className = 'hud-faction-strip';
    this._factionNodes = new Map();

    for (const preset of FACTION_PRESETS) {
      const chip = document.createElement('div');
      chip.className = 'faction-chip';
      chip.style.setProperty('--faction-color', preset.colorCss);

      const joinBtn = document.createElement('button');
      joinBtn.type = 'button';
      joinBtn.className = 'faction-join-btn';

      const bar = document.createElement('span');
      bar.className = 'faction-bar';

      const nameEl = document.createElement('span');
      nameEl.className = 'faction-name';
      nameEl.textContent = preset.name;

      const ownerEl = document.createElement('span');
      ownerEl.className = 'faction-owner';
      ownerEl.textContent = '空位';

      const bldEl = document.createElement('span');
      bldEl.className = 'faction-bld';
      bldEl.textContent = '0栋';

      joinBtn.append(bar, nameEl, ownerEl, bldEl);
      joinBtn.addEventListener('click', () => {
        if (this.handlers.onJoinFaction) this.handlers.onJoinFaction(preset.id);
      });

      const aiBtn = document.createElement('button');
      aiBtn.type = 'button';
      aiBtn.className = 'faction-ai-btn';
      aiBtn.textContent = 'AI';
      aiBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.handlers.onToggleFactionAi) this.handlers.onToggleFactionAi(preset.id);
      });

      chip.append(joinBtn, aiBtn);
      factionStrip.appendChild(chip);
      this._factionNodes.set(preset.id, { chip, ownerEl, bldEl, aiBtn });
    }

    topLeft.append(netStrip, factionStrip);
    this.rootEl.appendChild(topLeft);

    // Top-Right Micro Bar: Clock + Captures + 5v5/City + Pause + Mute + Roster(Tab)
    const topRight = document.createElement('div');
    topRight.id = 'hud-top-right';
    topRight.className = 'hud-top-right hud-interactive';

    // Clock cluster
    const clockBox = document.createElement('div');
    clockBox.className = 'hud-clock-box';

    this._clockBtn = document.createElement('button');
    this._clockBtn.type = 'button';
    this._clockBtn.className = 'hud-clock-btn';
    this._clockIcon = svgEl('svg', { width: '14', height: '14', viewBox: '0 0 16 16', 'aria-hidden': 'true' });
    this._clockLabel = document.createElement('span');
    this._clockLabel.className = 'hud-clock-time';
    this._clockLabel.textContent = '10:05';
    this._clockBtn.append(this._clockIcon, this._clockLabel);
    this._clockBtn.addEventListener('click', () => {
      if (this.handlers.onCycleTimeOfDay) this.handlers.onCycleTimeOfDay();
    });

    this._speedBtn = document.createElement('button');
    this._speedBtn.type = 'button';
    this._speedBtn.className = 'hud-mini-btn';
    this._speedBtn.textContent = '1×';
    this._speedBtn.addEventListener('click', () => {
      if (this.handlers.onCycleTimeSpeed) this.handlers.onCycleTimeSpeed();
    });
    clockBox.append(this._clockBtn, this._speedBtn);

    // Captured buildings counter
    this._capturePill = document.createElement('div');
    this._capturePill.className = 'hud-capture-pill';
    this._captureText = document.createElement('span');
    this._captureText.textContent = `占领 0/${CITY_MAP_BLUEPRINT.buildings.length}`;
    this._capturePill.appendChild(this._captureText);

    // Mode buttons: 5v5 广场会战 / 全城模式
    const modeBox = document.createElement('div');
    modeBox.className = 'hud-mode-group';
    this._mode5v5Btn = document.createElement('button');
    this._mode5v5Btn.type = 'button';
    this._mode5v5Btn.className = 'hud-top-btn';
    this._mode5v5Btn.textContent = '5v5 广场会战';
    this._mode5v5Btn.addEventListener('click', () => {
      if (this.handlers.onTriggerSkirmish) this.handlers.onTriggerSkirmish('5v5');
    });

    this._modeCityBtn = document.createElement('button');
    this._modeCityBtn.type = 'button';
    this._modeCityBtn.className = 'hud-top-btn is-active';
    this._modeCityBtn.textContent = '全城模式';
    this._modeCityBtn.addEventListener('click', () => {
      if (this.handlers.onTriggerSkirmish) this.handlers.onTriggerSkirmish('city');
    });
    modeBox.append(this._mode5v5Btn, this._modeCityBtn);

    // Pause, Audio, Roster(Tab)
    this._pauseBtn = document.createElement('button');
    this._pauseBtn.type = 'button';
    this._pauseBtn.className = 'hud-top-btn';
    this._pauseBtn.textContent = '暂停';
    this._pauseBtn.addEventListener('click', () => {
      if (this.handlers.onTogglePause) this.handlers.onTogglePause();
    });

    this._muteBtn = document.createElement('button');
    this._muteBtn.type = 'button';
    this._muteBtn.className = 'hud-top-btn';
    this._muteBtn.textContent = '音效';
    this._muteBtn.addEventListener('click', () => {
      if (this.handlers.onToggleMute) this.handlers.onToggleMute();
    });

    this._rosterTabBtn = document.createElement('button');
    this._rosterTabBtn.type = 'button';
    this._rosterTabBtn.className = 'hud-top-btn hud-tab-trigger';
    this._rosterTabBtn.textContent = '代理人(Tab)';
    this._rosterTabBtn.addEventListener('click', () => this.toggleRoster());

    topRight.append(clockBox, this._capturePill, modeBox, this._pauseBtn, this._muteBtn, this._rosterTabBtn);
    this.rootEl.appendChild(topRight);
    this._updateClockIcon(0.42);
  }

  _updateClockIcon(timeOfDay) {
    const night = isNightPhase(timeOfDay);
    this._clockIcon.innerHTML = night
      ? '<path d="M10.5,2.5 A5.5,5.5 0 1,0 13.5,11.5 A4.4,4.4 0 1,1 10.5,2.5 Z" fill="#93C5FD" />'
      : '<circle cx="8" cy="8" r="3.2" fill="#FACC15" /><line x1="8" y1="1.5" x2="8" y2="3.4" stroke="#FACC15" stroke-width="1.3" /><line x1="8" y1="12.6" x2="8" y2="14.5" stroke="#FACC15" stroke-width="1.3" /><line x1="1.5" y1="8" x2="3.4" y2="8" stroke="#FACC15" stroke-width="1.3" /><line x1="12.6" y1="8" x2="14.5" y2="8" stroke="#FACC15" stroke-width="1.3" />';
  }

  _buildBottomLeftCluster() {
    const container = document.createElement('div');
    container.id = 'hud-bottom-left';
    container.className = 'hud-bottom-left';

    // 1. Rigid 5x3 Combat Matrix (464 x 200 px, STRICTLY ZERO TEXT!)
    const matrixWrap = document.createElement('div');
    matrixWrap.className = 'combat-matrix-wrap hud-interactive';

    const svg = svgEl('svg', {
      class: 'combat-matrix-svg',
      width: '464',
      height: '200',
      viewBox: '0 0 464 200',
      'shape-rendering': 'geometricPrecision',
    });
    svg.appendChild(svgEl('use', { href: '#combat-panel-chassis' }));

    this._combatSlots = [];
    for (let idx = 0; idx < 15; idx += 1) {
      const col = idx % 5;
      const row = Math.floor(idx / 5);
      const tx = COMBAT_COL_X[col];
      const ty = COMBAT_ROW_Y[row];

      const g = svgEl('g', {
        class: 'combat-tile',
        transform: `translate(${tx}, ${ty})`,
        'data-idx': String(idx),
      });

      const emptyUse = svgEl('use', { href: '#tile-empty' });
      const activeGroup = svgEl('g', { class: 'tile-active-layer', visibility: 'hidden' });

      const shellUse = svgEl('use', { href: '#tile-base' });
      const emblemGroup = svgEl('g', { transform: 'translate(5, 5)' });
      const emblemUse = svgEl('use', { href: '#em-01' });
      emblemGroup.appendChild(emblemUse);

      // HP bar (x=25, y=7, w=54, h=5)
      const hpTrack = svgEl('rect', { x: '25', y: '7', width: '54', height: '5', fill: '#262B36' });
      const hpFill = svgEl('rect', { x: '25', y: '7', width: '54', height: '5', fill: '#E5484D' });
      const hpTicks = svgEl('use', { href: '#hp-ticks' });

      // Balance bar (x=25, y=15, w=54, h=4)
      const balTrack = svgEl('rect', { x: '25', y: '15', width: '54', height: '4', fill: '#262B36' });
      const balHatch = svgEl('rect', { x: '25', y: '15', width: '54', height: '4', fill: 'url(#crit-hatch)', visibility: 'hidden' });
      const balFill = svgEl('rect', { x: '25', y: '15', width: '54', height: '4', fill: '#F0B429' });

      // Ghost next-skill preview (x=5, y=31)
      const ghostGroup = svgEl('g', { transform: 'translate(5, 31)' });
      ghostGroup.appendChild(svgEl('use', { href: '#ghost-bracket' }));
      const ghostIconWrap = svgEl('g', { transform: 'translate(1, 1)', opacity: '0.30', color: '#DCE3EE' });
      const ghostIconUse = svgEl('use', { href: '#sk-01' });
      ghostIconWrap.appendChild(ghostIconUse);
      ghostGroup.appendChild(ghostIconWrap);

      // Left Skill Slot (0 -> Q) at (25, 27)
      const slot0Group = svgEl('g', { transform: 'translate(25, 27)' });
      const slot0Frame = svgEl('use', { href: '#slot-special' });
      const slot0IconWrap = svgEl('g', { transform: 'translate(5, 5.5)', color: '#EEF3FA' });
      const slot0Icon = svgEl('use', { href: '#sk-02' });
      slot0IconWrap.appendChild(slot0Icon);
      const slot0HoverRim = svgEl('use', { href: '#slot-hover-rim', visibility: 'hidden' });
      const slot0QueuedRim = svgEl('use', { href: '#slot-queued-rim', visibility: 'hidden' });
      slot0Group.append(slot0Frame, slot0IconWrap, slot0HoverRim, slot0QueuedRim);

      // Right Skill Slot (1 -> E) at (55, 27)
      const slot1Group = svgEl('g', { transform: 'translate(55, 27)' });
      const slot1Frame = svgEl('use', { href: '#slot-tactical' });
      const slot1IconWrap = svgEl('g', { transform: 'translate(5, 5.5)', color: '#FDE7B2' });
      const slot1Icon = svgEl('use', { href: '#sk-06' });
      slot1IconWrap.appendChild(slot1Icon);
      const slot1HoverRim = svgEl('use', { href: '#slot-hover-rim', visibility: 'hidden' });
      const slot1QueuedRim = svgEl('use', { href: '#slot-queued-rim', visibility: 'hidden' });
      slot1Group.append(slot1Frame, slot1IconWrap, slot1HoverRim, slot1QueuedRim);

      // Transparent pointer hit rects
      const focusHit = svgEl('rect', { x: '0', y: '0', width: '84', height: '25', fill: 'transparent', class: 'hit-focus' });
      const slot0Hit = svgEl('rect', { x: '23', y: '25', width: '28', height: '30', fill: 'transparent', class: 'hit-slot' });
      const slot1Hit = svgEl('rect', { x: '53', y: '25', width: '28', height: '30', fill: 'transparent', class: 'hit-slot' });

      activeGroup.append(
        shellUse, emblemGroup,
        hpTrack, hpFill, hpTicks,
        balTrack, balHatch, balFill,
        ghostGroup, slot0Group, slot1Group,
        focusHit, slot0Hit, slot1Hit,
      );
      g.append(emptyUse, activeGroup);
      svg.appendChild(g);

      const slotEntry = {
        idx,
        agentId: null,
        g,
        emptyUse,
        activeGroup,
        shellUse,
        emblemUse,
        hpTrack,
        hpFill,
        balTrack,
        balHatch,
        balFill,
        ghostIconWrap,
        ghostIconUse,
        slot0Group,
        slot0Frame,
        slot0IconWrap,
        slot0Icon,
        slot0HoverRim,
        slot0QueuedRim,
        slot1Group,
        slot1Frame,
        slot1IconWrap,
        slot1Icon,
        slot1HoverRim,
        slot1QueuedRim,
      };

      g.addEventListener('mouseenter', () => {
        if (!slotEntry.agentId) return;
        this.hoveredCombatAgentId = slotEntry.agentId;
        this._renderCombatMatrix();
      });
      g.addEventListener('mouseleave', () => {
        if (this.hoveredCombatAgentId === slotEntry.agentId) {
          this.hoveredCombatAgentId = null;
          this._renderCombatMatrix();
        }
      });
      focusHit.addEventListener('click', (e) => {
        e.stopPropagation();
        if (slotEntry.agentId && this.handlers.onFocusAgent) {
          this.handlers.onFocusAgent(slotEntry.agentId);
        }
      });
      slot0Hit.addEventListener('click', (e) => {
        e.stopPropagation();
        if (slotEntry.agentId && this.handlers.onUseSlot) {
          this.handlers.onUseSlot(slotEntry.agentId, 0);
        }
      });
      slot1Hit.addEventListener('click', (e) => {
        e.stopPropagation();
        if (slotEntry.agentId && this.handlers.onUseSlot) {
          this.handlers.onUseSlot(slotEntry.agentId, 1);
        }
      });

      this._combatSlots.push(slotEntry);
    }

    matrixWrap.appendChild(svg);

    // 2. Right-Adjacent Compact Tactic 3-Choice + 4 Operation Cards Dock (fixed height 200px)
    const cmdDock = document.createElement('div');
    cmdDock.className = 'cmd-dock hud-interactive';

    // Vertical Tactic 3-choice column (强压 / 持衡 / 撤离)
    const tacticCol = document.createElement('div');
    tacticCol.className = 'tactic-col';
    this._tacticButtons = new Map();
    const tacticDefs = [
      { id: 'press', label: '强压', cls: 'tactic-press' },
      { id: 'hold', label: '持衡', cls: 'tactic-hold' },
      { id: 'disengage', label: '撤离', cls: 'tactic-disengage' },
    ];
    for (const td of tacticDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tactic-btn ${td.cls}`;
      btn.textContent = td.label;
      btn.addEventListener('click', () => {
        if (this.handlers.onSetTactic) this.handlers.onSetTactic(td.id);
      });
      tacticCol.appendChild(btn);
      this._tacticButtons.set(td.id, btn);
    }

    // Bottom row of 4 Operation Cards (行动 / 战备 / 守御 / 撤退)
    const opsWrap = document.createElement('div');
    opsWrap.className = 'ops-wrap';

    this._moveHintEl = document.createElement('div');
    this._moveHintEl.className = 'ops-move-hint';
    this._moveHintEl.textContent = '';

    const opsRow = document.createElement('div');
    opsRow.className = 'ops-row';
    this._opButtons = new Map();
    const opDefs = [
      { id: 'move', label: '行动', key: '1', cls: 'op-move', icon: '<circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" stroke-width="1.4"/><line x1="8" y1="1.5" x2="8" y2="4.5" stroke="currentColor" stroke-width="1.3"/><line x1="8" y1="11.5" x2="8" y2="14.5" stroke="currentColor" stroke-width="1.3"/><line x1="1.5" y1="8" x2="4.5" y2="8" stroke="currentColor" stroke-width="1.3"/><line x1="11.5" y1="8" x2="14.5" y2="8" stroke="currentColor" stroke-width="1.3"/>' },
      { id: 'prepare', label: '战备', key: '2', cls: 'op-prepare', icon: '<polygon points="8,1.5 9.8,5.8 14.5,8 9.8,10.2 8,14.5 6.2,10.2 1.5,8 6.2,5.8" fill="currentColor"/>' },
      { id: 'guard', label: '守御', key: '3', cls: 'op-guard', icon: '<polygon points="3,2.5 13,2.5 13,8.5 8,13.5 3,8.5" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="7" y="4.5" width="2" height="5" fill="currentColor"/>' },
      { id: 'retreat', label: '撤退', key: '4', cls: 'op-retreat', icon: '<line x1="8" y1="2.5" x2="8" y2="11" stroke="currentColor" stroke-width="1.6"/><polyline points="4.5,7.8 8,11.5 11.5,7.8" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="3" y1="13.8" x2="13" y2="13.8" stroke="currentColor" stroke-width="1.4"/>' },
    ];
    for (const od of opDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `op-card ${od.cls}`;
      const ico = svgEl('svg', { width: '16', height: '16', viewBox: '0 0 16 16', 'aria-hidden': 'true' });
      ico.innerHTML = od.icon;
      const lbl = document.createElement('span');
      lbl.className = 'op-card-label';
      lbl.textContent = od.label;
      btn.append(ico, lbl);
      btn.addEventListener('click', () => {
        if (this.handlers.onOperationCard) this.handlers.onOperationCard(od.id);
      });
      opsRow.appendChild(btn);
      this._opButtons.set(od.id, btn);
    }

    opsWrap.append(this._moveHintEl, opsRow);
    cmdDock.append(tacticCol, opsWrap);
    container.append(matrixWrap, cmdDock);
    this.rootEl.appendChild(container);
  }

  _updateMoveHint() {
    if (this.moveState === 'selecting_agents') {
      this._moveHintEl.textContent = `圈选友军 ${Math.round(this.moveRadiusMeters)}m · 已选 ${this.selectedNonCombatIds.length} 人`;
      this._moveHintEl.classList.add('is-visible');
    } else if (this.moveState === 'selecting_target') {
      this._moveHintEl.textContent = `已锁 ${this.selectedNonCombatIds.length} 人 · 点击目标派遣`;
      this._moveHintEl.classList.add('is-visible');
    } else {
      this._moveHintEl.textContent = '';
      this._moveHintEl.classList.remove('is-visible');
    }
  }

  _buildRightRosterDrawer() {
    const drawer = document.createElement('div');
    drawer.id = 'hud-roster-drawer';
    drawer.className = 'hud-roster-drawer';
    this._rosterDrawer = drawer;

    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'roster-drawer-handle hud-interactive';
    handle.setAttribute('aria-expanded', 'false');
    handle.textContent = '代理';
    handle.addEventListener('click', () => this.toggleRoster());
    this._drawerHandle = handle;

    const panelWrap = document.createElement('div');
    panelWrap.className = 'roster-panel-wrap hud-interactive';

    const svg = svgEl('svg', {
      class: 'roster-panel-svg',
      width: '446',
      height: '552',
      viewBox: '0 0 446 552',
      'shape-rendering': 'geometricPrecision',
    });
    svg.appendChild(svgEl('use', { href: '#roster-panel-chassis' }));

    this._rosterSlots = [];
    for (let idx = 0; idx < 20; idx += 1) {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const rx = ROSTER_COL_X[col];
      const ry = ROSTER_ROW_Y[row];

      const g = svgEl('g', {
        class: 'roster-card',
        transform: `translate(${rx}, ${ry})`,
        'data-idx': String(idx),
      });

      const emptyUse = svgEl('use', { href: '#roster-slot-empty' });
      const activeGroup = svgEl('g', { class: 'roster-active-layer', visibility: 'hidden' });

      const shellUse = svgEl('use', { href: '#card-active' });
      const emblemWrap = svgEl('g', { transform: 'translate(6, 4) scale(0.75)' });
      const emblemUse = svgEl('use', { href: '#em-01' });
      emblemWrap.appendChild(emblemUse);

      // STRICT TEXT WHITELIST: ONLY Agent Name + Weapon Name!
      const nameText = svgEl('text', {
        x: '22',
        y: '13',
        'font-family': 'HarmonyOS Sans SC, PingFang SC, Microsoft YaHei UI, sans-serif',
        'font-size': '10',
        'font-weight': '700',
        fill: '#F2F0EA',
        'text-anchor': 'start',
      }, '');

      const weaponText = svgEl('text', {
        x: '179',
        y: '13',
        'font-family': 'HarmonyOS Sans SC, PingFang SC, Microsoft YaHei UI, sans-serif',
        'font-size': '8.6',
        'font-weight': '500',
        fill: '#8FA0BA',
        'text-anchor': 'end',
      }, '');

      const stateBadgeUse = svgEl('use', { href: '#cs-idle', x: '184', y: '4' });

      // HP + Balance/Redeploy bars
      const hpTrack = svgEl('rect', { x: '6', y: '21', width: '78', height: '5', fill: '#262B36' });
      const hpFill = svgEl('rect', { x: '6', y: '21', width: '78', height: '5', fill: '#E5484D' });
      const hpTicks = svgEl('use', { href: '#hp-ticks-78' });
      const subTrack = svgEl('rect', { x: '6', y: '27.5', width: '78', height: '2.5', fill: '#262B36' });
      const subFill = svgEl('rect', { x: '6', y: '27.5', width: '78', height: '2.5', fill: '#F0B429' });

      // Pure Energy + Ammo (x=90, y=20)
      const resGroup = svgEl('g', { transform: 'translate(90, 20)' });
      resGroup.appendChild(svgEl('use', { href: '#res-energy-base' }));
      const energyFill = svgEl('rect', { x: '7', y: '1', width: '61', height: '3.8', fill: '#22D3EE' });
      const meleeTrack = svgEl('use', { href: '#ammo-melee', visibility: 'hidden' });
      const ammoGroup = svgEl('g', { visibility: 'visible' });
      const ammoCap = svgEl('polygon', { points: '1.2,7.6 2.5,6.2 3.8,7.6 3.8,10.2 1.2,10.2', fill: '#F5B027' });
      ammoGroup.appendChild(ammoCap);
      const ammoPips = [];
      const pipX = [7, 17.5, 28, 38.5, 49, 59.5];
      for (let p = 0; p < 6; p += 1) {
        const pip = svgEl('rect', { x: String(pipX[p]), y: '7', width: '8.5', height: '3', fill: '#F5B027' });
        ammoGroup.appendChild(pip);
        ammoPips.push(pip);
      }
      resGroup.append(energyFill, meleeTrack, ammoGroup);

      // 3-tier Skill Readiness indicator (x=164, y=20.5)
      const rdyGroup = svgEl('g', { transform: 'translate(164, 20.5)' });
      const rdySlots = [0, 1, 2].map((sIdx) => {
        const sx = sIdx * 15;
        const box = svgEl('rect', { x: String(sx), y: '0.5', width: '12', height: '9.5', fill: '#141821', stroke: '#314154', 'stroke-width': '0.8' });
        const fill = svgEl('rect', { x: String(sx + 0.8), y: '0.5', width: '10.4', height: '9', fill: '#38BDF8', 'fill-opacity': '0.7' });
        const pip = svgEl('rect', { x: String(sx + 4.5), y: '3.8', width: '3', height: '3', fill: '#0D0F13' });
        rdyGroup.append(box, fill, pip);
        return { box, fill, pip };
      });

      // 12 Status Effect Vector Cells (y=34)
      const statusUses = [];
      for (let s = 0; s < 12; s += 1) {
        const su = svgEl('use', { href: '#st-empty', x: String(6 + s * 17), y: '34' });
        statusUses.push(su);
      }

      // Bottom card-edge redeploy progress bar (x=3, y=48, w=209, h=2)
      const redeployTrack = svgEl('rect', { x: '3', y: '48', width: '209', height: '2', fill: '#1E2430', visibility: 'hidden' });
      const redeployFill = svgEl('rect', { x: '3', y: '48', width: '0', height: '2', fill: '#34D399', visibility: 'hidden' });

      // Selection / Hover outline
      const selectRim = svgEl('polygon', {
        points: '0,0 207,0 212,5 212,50 0,50',
        fill: 'none',
        stroke: '#38BDF8',
        'stroke-width': '1.3',
        visibility: 'hidden',
      });

      const hitRect = svgEl('rect', { x: '0', y: '0', width: '212', height: '50', fill: 'transparent', class: 'hit-roster-card' });

      activeGroup.append(
        shellUse, emblemWrap, nameText, weaponText, stateBadgeUse,
        hpTrack, hpFill, hpTicks, subTrack, subFill,
        resGroup, rdyGroup, ...statusUses,
        redeployTrack, redeployFill, selectRim, hitRect,
      );
      g.append(emptyUse, activeGroup);
      svg.appendChild(g);

      const entry = {
        idx,
        agentId: null,
        agent: null,
        g,
        emptyUse,
        activeGroup,
        shellUse,
        emblemUse,
        nameText,
        weaponText,
        stateBadgeUse,
        hpTrack,
        hpFill,
        subTrack,
        subFill,
        energyFill,
        meleeTrack,
        ammoGroup,
        ammoCap,
        ammoPips,
        rdySlots,
        statusUses,
        redeployTrack,
        redeployFill,
        selectRim,
      };

      hitRect.addEventListener('click', (e) => {
        e.stopPropagation();
        const ag = entry.agent;
        if (!ag) return;
        if (!ag.onField) {
          if (ag.redeployReady) {
            if (this.handlers.onRedeploy) this.handlers.onRedeploy(ag.id);
          } else if (this.handlers.onTreat) {
            this.handlers.onTreat(ag.id);
          }
          return;
        }
        if (this.handlers.onFocusAgent) this.handlers.onFocusAgent(ag.id);
      });

      this._rosterSlots.push(entry);
    }

    panelWrap.appendChild(svg);
    drawer.append(handle, panelWrap);
    this.rootEl.appendChild(drawer);
  }

  _buildToastStrip() {
    this._toastEl = document.createElement('div');
    this._toastEl.className = 'hud-toast';
    this.rootEl.appendChild(this._toastEl);
  }

  update(snapshot) {
    if (!snapshot) return;
    this._lastSnapshot = snapshot;

    const simTime = Number(snapshot.time ?? snapshot.simTime ?? 0);
    if (snapshot.roomId) {
      this.roomId = String(snapshot.roomId);
      this._roomText.textContent = this.roomId;
    }

    // Parse all agents
    const rawList = Array.isArray(snapshot.agents)
      ? snapshot.agents
      : (Array.isArray(snapshot.actors) ? snapshot.actors : []);

    this._allAgents = rawList.map((raw) => normalizeAgent(raw, simTime));

    // Filter strictly by claimed myFactionId
    const myAgents = this.myFactionId
      ? this._allAgents.filter((a) => a.factionId === this.myFactionId)
      : [];

    this._rosterAgents = myAgents.slice(0, 20);
    this._combatAgents = myAgents.filter((a) => a.onField && a.inCombat).slice(0, 15);

    if (this.hoveredCombatAgentId && !this._combatAgents.some((a) => a.id === this.hoveredCombatAgentId)) {
      this.hoveredCombatAgentId = null;
    }

    this._updateTopBars(snapshot);
    this._renderCombatMatrix();
    this._renderRosterPanel();
  }

  _updateTopBars(snapshot) {
    const buildings = Array.isArray(snapshot.buildings) ? snapshot.buildings : CITY_MAP_BLUEPRINT.buildings;
    const totalCapturable = buildings.filter((b) => b.capturable !== false).length || buildings.length;

    const countByFaction = new Map();
    for (const b of buildings) {
      const owner = b.ownerFactionId ?? b.owner ?? b.initialOwner ?? null;
      if (owner) countByFaction.set(owner, (countByFaction.get(owner) || 0) + 1);
    }

    // Resolve players map / list
    const playerByFaction = new Map();
    const rawPlayers = snapshot.players;
    if (Array.isArray(rawPlayers)) {
      for (const p of rawPlayers) {
        const fid = p.factionId || p.team;
        if (fid) playerByFaction.set(fid, p);
      }
    } else if (rawPlayers && typeof rawPlayers === 'object') {
      for (const [fid, p] of Object.entries(rawPlayers)) {
        if (p) playerByFaction.set(fid, p);
      }
    }

    const rawFactions = Array.isArray(snapshot.factions) ? snapshot.factions : [];
    const factionInfoMap = new Map(rawFactions.map((f) => [f.id, f]));

    for (const preset of FACTION_PRESETS) {
      const ui = this._factionNodes.get(preset.id);
      if (!ui) continue;
      const fInfo = factionInfoMap.get(preset.id) || {};
      const pInfo = playerByFaction.get(preset.id) || null;
      const isMine = this.myFactionId === preset.id;

      const humanName = pInfo?.playerName || pInfo?.name || fInfo.playerName || fInfo.controllerName || null;
      const isHuman = Boolean(humanName || pInfo?.connected || pInfo?.isHuman || fInfo.isHuman);
      const isAi = Boolean(pInfo?.isAi ?? fInfo.isAi ?? (!isHuman && (preset.id === 'f1' || preset.id === 'f2' || fInfo.active)));

      ui.chip.classList.toggle('is-mine', isMine);
      ui.chip.classList.toggle('is-human', isHuman && !isMine);

      if (isMine) {
        ui.ownerEl.textContent = `我方·${this.playerName}`;
      } else if (isHuman && humanName) {
        ui.ownerEl.textContent = humanName;
      } else if (isAi) {
        ui.ownerEl.textContent = 'AI';
      } else {
        ui.ownerEl.textContent = '空位';
      }

      const bCount = countByFaction.get(preset.id) || 0;
      ui.bldEl.textContent = `${bCount}栋`;

      ui.aiBtn.classList.toggle('is-ai-on', isAi && !isHuman);
      ui.aiBtn.disabled = isHuman && !isMine;
    }

    // Active tactic for myFactionId
    const myFactionData = factionInfoMap.get(this.myFactionId);
    const tacticFromAgents = this._allAgents.find((a) => a.factionId === this.myFactionId && a.raw.tactic)?.raw.tactic;
    const tactic = myFactionData?.tactic || tacticFromAgents || this.activeTactic || 'hold';
    this.activeTactic = tactic;
    for (const [mode, btn] of this._tacticButtons.entries()) {
      btn.classList.toggle('is-active', mode === tactic);
    }

    // Top-right clock, capture, mode, pause
    const timeOfDay = Number(
      snapshot.timePhase
      ?? (typeof snapshot.timeOfDay === 'number' && snapshot.timeOfDay > 1 ? snapshot.timeOfDay / 24 : (snapshot.timeOfDay ?? 0.42)),
    );
    this._clockLabel.textContent = formatClock(timeOfDay);
    this._updateClockIcon(timeOfDay);

    const speed = Number(snapshot.timeSpeed ?? snapshot.speed ?? 1);
    this._speedBtn.textContent = `${speed}×`;

    const myCaptures = this.myFactionId ? (countByFaction.get(this.myFactionId) || 0) : 0;
    this._captureText.textContent = `占领 ${myCaptures}/${totalCapturable}`;

    const mode = snapshot.mode || snapshot.skirmishMode || 'city';
    this._mode5v5Btn.classList.toggle('is-active', mode === '5v5');
    this._modeCityBtn.classList.toggle('is-active', mode !== '5v5');

    const paused = Boolean(snapshot.paused);
    this._pauseBtn.textContent = paused ? '继续' : '暂停';
    this._pauseBtn.classList.toggle('is-paused', paused);
  }

  _renderCombatMatrix() {
    for (let i = 0; i < 15; i += 1) {
      const slot = this._combatSlots[i];
      const ag = this._combatAgents[i] || null;
      if (!ag) {
        slot.agentId = null;
        slot.emptyUse.setAttribute('visibility', 'visible');
        slot.activeGroup.setAttribute('visibility', 'hidden');
        continue;
      }

      slot.agentId = ag.id;
      slot.emptyUse.setAttribute('visibility', 'hidden');
      slot.activeGroup.setAttribute('visibility', 'visible');

      const isHover = this.hoveredCombatAgentId === ag.id;
      const hpRatio = Math.max(0, Math.min(1, ag.hp / ag.maxHp));
      const balRatio = Math.max(0, Math.min(1, ag.balance / ag.maxBalance));
      const isCritical = ag.broken || hpRatio <= 0.3 || balRatio <= 0.2;
      const hasReadyFinisher = !ag.broken && ag.slots.some((s) => s.tier === 'finisher' && s.canUse);

      let shellHref = '#tile-base';
      if (isHover) shellHref = '#tile-hover';
      else if (isCritical) shellHref = '#tile-critical';
      else if (hasReadyFinisher) shellHref = '#tile-finisher-ready';
      slot.shellUse.setAttribute('href', shellHref);

      slot.emblemUse.setAttribute('href', `#${ag.emblemId}`);

      // HP & Balance bars (54px wide)
      slot.hpTrack.setAttribute('fill', isCritical ? '#2B1C20' : '#262B36');
      slot.hpFill.setAttribute('width', (54 * hpRatio).toFixed(1));
      slot.hpFill.setAttribute('fill', isCritical ? '#FF4D57' : '#E5484D');

      slot.balTrack.setAttribute('fill', isCritical ? '#2B1C20' : '#262B36');
      slot.balHatch.setAttribute('visibility', isCritical ? 'visible' : 'hidden');
      slot.balFill.setAttribute('width', (54 * balRatio).toFixed(1));
      slot.balFill.setAttribute('fill', isCritical ? '#FF6B35' : (hasReadyFinisher ? '#F5B82E' : '#F0B429'));

      // Ghost next skill
      slot.ghostIconWrap.setAttribute('opacity', isHover ? '0.36' : '0.28');
      slot.ghostIconWrap.setAttribute('color', isHover ? '#F2F0EA' : '#DCE3EE');
      slot.ghostIconUse.setAttribute('href', `#${ag.nextIconId}`);

      // Skill slots 0 (Q) & 1 (E)
      const slotEntries = [
        {
          data: ag.slots[0],
          group: slot.slot0Group,
          frame: slot.slot0Frame,
          iconWrap: slot.slot0IconWrap,
          icon: slot.slot0Icon,
          hoverRim: slot.slot0HoverRim,
          queuedRim: slot.slot0QueuedRim,
          flash: this._slotFlash.has(`${ag.id}:0`),
        },
        {
          data: ag.slots[1],
          group: slot.slot1Group,
          frame: slot.slot1Frame,
          iconWrap: slot.slot1IconWrap,
          icon: slot.slot1Icon,
          hoverRim: slot.slot1HoverRim,
          queuedRim: slot.slot1QueuedRim,
          flash: this._slotFlash.has(`${ag.id}:1`),
        },
      ];

      for (let sIdx = 0; sIdx < 2; sIdx += 1) {
        const s = slotEntries[sIdx];
        const tier = s.data.tier;
        const frameId = tier === 'recover'
          ? '#slot-recover'
          : (tier === 'finisher' ? '#slot-finisher' : (tier === 'tactical' ? '#slot-tactical' : '#slot-special'));
        const iconColor = tier === 'recover'
          ? '#FEF08A'
          : (tier === 'finisher' ? '#FFFFFF' : (tier === 'tactical' ? (isHover ? '#FFF2CC' : '#FDE7B2') : (isHover ? '#FFFFFF' : '#EEF3FA')));

        s.frame.setAttribute('href', frameId);
        s.icon.setAttribute('href', `#${s.data.iconId}`);
        s.iconWrap.setAttribute('color', iconColor);

        const usable = tier === 'recover' || s.data.canUse;
        s.group.setAttribute('opacity', usable ? '1' : '0.4');
        s.hoverRim.setAttribute('visibility', (isHover && usable) || s.flash ? 'visible' : 'hidden');
        s.queuedRim.setAttribute('visibility', ag.queuedSlot === sIdx ? 'visible' : 'hidden');
      }
    }
  }

  _renderRosterPanel() {
    for (let i = 0; i < 20; i += 1) {
      const card = this._rosterSlots[i];
      const ag = this._rosterAgents[i] || null;
      if (!ag) {
        card.agentId = null;
        card.agent = null;
        card.emptyUse.setAttribute('visibility', 'visible');
        card.activeGroup.setAttribute('visibility', 'hidden');
        continue;
      }

      card.agentId = ag.id;
      card.agent = ag;
      card.emptyUse.setAttribute('visibility', 'hidden');
      card.activeGroup.setAttribute('visibility', 'visible');

      // Shell & combat status badge
      let shellId = '#card-active';
      let badgeId = '#cs-idle';
      if (!ag.onField) {
        shellId = ag.redeployReady ? '#card-offfield-ready' : '#card-offfield';
        badgeId = '#cs-offfield';
      } else if (ag.inCombat) {
        shellId = '#card-combat';
        badgeId = '#cs-combat';
      } else if (ag.guarding) {
        shellId = '#card-guard';
        badgeId = '#cs-guard';
      } else if (ag.prepared) {
        shellId = '#card-prepared';
        badgeId = '#cs-prepared';
      }

      card.shellUse.setAttribute('href', shellId);
      card.stateBadgeUse.setAttribute('href', badgeId);
      card.activeGroup.setAttribute('opacity', (!ag.onField && !ag.redeployReady) ? '0.76' : '1');
      card.emblemUse.setAttribute('href', `#${ag.emblemId}`);

      // STRICT TEXT WHITELIST: ONLY Agent Name + Weapon Name
      card.nameText.textContent = ag.name;
      card.nameText.setAttribute('fill', ag.onField ? '#F2F0EA' : (ag.redeployReady ? '#A7F3D0' : '#9BA4B5'));
      card.weaponText.textContent = ag.weaponName;
      card.weaponText.setAttribute('fill', ag.onField ? '#8FA0BA' : '#677185');

      // HP & Balance / Redeploy bars (78px wide)
      const hpRatio = Math.max(0, Math.min(1, ag.hp / ag.maxHp));
      const balRatio = Math.max(0, Math.min(1, ag.balance / ag.maxBalance));
      const redeployProgress = ag.onField ? 0 : Math.max(0, Math.min(1, 1 - ag.redeployRemain / ag.redeployTotal));

      card.hpTrack.setAttribute('fill', ag.onField ? '#262B36' : '#232732');
      card.hpFill.setAttribute('width', (78 * hpRatio).toFixed(1));
      card.hpFill.setAttribute('fill', !ag.onField ? '#8C3B43' : (ag.broken || hpRatio <= 0.3 ? '#FF4D57' : '#E5484D'));

      if (ag.onField) {
        card.subTrack.setAttribute('fill', '#262B36');
        card.subFill.setAttribute('width', (78 * balRatio).toFixed(1));
        card.subFill.setAttribute('fill', ag.broken || balRatio <= 0.2 ? '#FF6B35' : '#F0B429');
        card.redeployTrack.setAttribute('visibility', 'hidden');
        card.redeployFill.setAttribute('visibility', 'hidden');
      } else {
        card.subTrack.setAttribute('fill', '#1D222D');
        card.subFill.setAttribute('width', (78 * redeployProgress).toFixed(1));
        card.subFill.setAttribute('fill', '#34D399');
        card.redeployTrack.setAttribute('visibility', 'visible');
        card.redeployFill.setAttribute('visibility', 'visible');
        card.redeployFill.setAttribute('width', (209 * redeployProgress).toFixed(1));
      }

      // Energy (61px wide) & Ammo (6 pips)
      const eRatio = Math.max(0, Math.min(1, ag.energy / ag.maxEnergy));
      card.energyFill.setAttribute('width', (61 * eRatio).toFixed(1));
      card.energyFill.setAttribute('fill-opacity', ag.onField ? '1' : '0.55');

      if (ag.usesAmmo) {
        card.meleeTrack.setAttribute('visibility', 'hidden');
        card.ammoGroup.setAttribute('visibility', 'visible');
        const filledPips = Math.round((ag.ammo / Math.max(1, ag.maxAmmo)) * 6);
        const lowAmmo = filledPips <= 2;
        const activeCol = lowAmmo ? '#FB923C' : '#F5B027';
        card.ammoCap.setAttribute('fill', filledPips > 0 ? activeCol : '#29241B');
        for (let p = 0; p < 6; p += 1) {
          card.ammoPips[p].setAttribute('fill', p < filledPips ? activeCol : '#29241B');
        }
      } else {
        card.meleeTrack.setAttribute('visibility', 'visible');
        card.ammoGroup.setAttribute('visibility', 'hidden');
      }

      // 3-tier Skill Readiness capsules (Special / Tactical / Finisher)
      const tiers = [
        { key: 'special', color: '#38BDF8', dimStroke: '#265B7A', bg: '#121E29', pip: '#0D0F13' },
        { key: 'tactical', color: '#F5B027', dimStroke: '#75551B', bg: '#1E1A13', pip: '#0D0F13' },
        { key: 'finisher', color: '#F43F5E', dimStroke: '#6E2837', bg: '#1C1419', pip: '#FFE4E6' },
      ];
      for (let t = 0; t < 3; t += 1) {
        const cfg = tiers[t];
        const ui = card.rdySlots[t];
        const matchingSlot = ag.slots.find((s) => s.tier === cfg.key);
        const ready = ag.onField && !ag.broken && Boolean(matchingSlot && matchingSlot.canUse);
        if (!ag.onField) {
          ui.box.setAttribute('fill', '#141821');
          ui.box.setAttribute('stroke', cfg.dimStroke);
          ui.fill.setAttribute('visibility', 'hidden');
          ui.pip.setAttribute('visibility', 'hidden');
        } else if (ready) {
          ui.box.setAttribute('fill', cfg.color);
          ui.box.setAttribute('stroke', cfg.color);
          ui.fill.setAttribute('visibility', 'hidden');
          ui.pip.setAttribute('visibility', 'visible');
          ui.pip.setAttribute('fill', cfg.pip);
        } else {
          ui.box.setAttribute('fill', cfg.bg);
          ui.box.setAttribute('stroke', cfg.dimStroke);
          ui.fill.setAttribute('visibility', 'visible');
          ui.fill.setAttribute('fill', cfg.color);
          ui.fill.setAttribute('fill-opacity', '0.45');
          ui.fill.setAttribute('y', '4.8');
          ui.fill.setAttribute('height', '4.4');
          ui.pip.setAttribute('visibility', 'hidden');
        }
      }

      // 12 Status Effect Vector Cells
      for (let s = 0; s < 12; s += 1) {
        const stKey = ag.statuses[s];
        const iconId = stKey ? (STATUS_ICON_MAP[stKey] || 'st-01') : 'st-empty';
        card.statusUses[s].setAttribute('href', `#${iconId}`);
      }

      // Highlight if selected in move-selection mode
      const isSelectedMove = this.moveState !== 'idle' && this.selectedNonCombatIds.includes(ag.id);
      card.selectRim.setAttribute('visibility', isSelectedMove ? 'visible' : 'hidden');
    }
  }
}

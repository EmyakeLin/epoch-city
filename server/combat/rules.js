/* Authored rules, sample loadouts and encounter data. All durations are simulation milliseconds. */
(function (root) {
  "use strict";
  const get = path => ["get", path];
  const lit = value => ["lit", value];
  const self = get("self"), foe = get("other");
  const stat = (who, name) => [who, lit(name), "STATUS"];
  const add = (who, name, amount) => [who, lit(name), amount, "ADD_STATUS"];
  const decay = (name, key) => [self, lit(name), 0, get("rules." + key), "SUB", "ADD_STATUS"];
  const choice = (condition, yes, no = []) => [...condition, ["if", yes, no]];
  const die = (kind, level, base = 0, extra = {}) => ({ kind, level, base, ...extra });
  const skill = (id, name, type, dice, extra = {}) =>
    ({ id, name, type, dice, cost: {}, actionCost: 1, effects: {}, ...extra });

  const rules = {
    faces: [4, 6, 8, 10, 12, 16, 20], overflowFaces: 4, firstFace: 1,
    minShock: 0.5, maxShock: 2.5, fatalResistance: 2, passiveFactor: 0.75,
    statusMax: 20, hpPerStack: 0.01, burnDecay: 4, reservedDecay: 3, moodDecay: 4,
    moodDivisor: 3, ruptureOnLoss: 0.1, burstPerStack: 0.05, critPerStack: 0.05,
    critLevelFactor: 1.2, levelBenefitPerPoint: 0.04, safeBalance: 1,
    fullBalanceBias: 0.65, mobilityAtZero: 0.7, mobilityAtFull: 1.25,
    declarationMs: 580, recoveryMs: 900, engageMs: 420, clashMs: 620, hitMs: 440, maxConsecutiveTies: 6,
    disengageMs: 1250, restDelayMs: 2400, restBalancePerSecond: 36, redeployMs: 10000, medicalMs: 3000,
    enemyEnergyRecovery: 0.5, plannedReturnFactor: 0.5, preparedDeclareFactor: 0.65, second: 1000,
    defaultSeed: 417, defaultScenario: "pincer", capacity: 3, maxHp: 135, maxBalance: 75,
    initialEnergy: 32, initialAmmo: 8, attackLevel: 10, defenseLevel: 10, speed: 1,
    autoDraw: [["basic1",3],["basic2",2],["special",1]],
    handDraw: [["special",3],["tech",2],["ultimate",1]],
    zones: ["resistance", "attacker", "defender", "level"],
    statusNames: ["burn","bleed","wound","hope","despair","tremor","charge","focus","strength"]
  };

  // Reads are relative to one operation's frame. Effect words receive actual actor handles.
  const formulas = {
    declaration: [get("rules.declarationMs"), get("mobility"), "DIV", get("tactic.declare"), "MUL",
      get("prepared"), ["if",[get("rules.preparedDeclareFactor"),"MUL"]], get("self.nextDeclareFactor"),"MUL","ROUND"],
    recovery: [get("rules.recoveryMs"), get("mobility"), "DIV", get("tactic.wait"), "MUL", get("self.nextWaitFactor"),"MUL","ROUND"],
    canDeclare: [get("free"), get("hostile"), "AND", get("available"), "AND"],
    declarationTarget: [get("candidate"),"GUARDED_BY"],
    unopposed: [get("targetBusy"), get("canRespond"), "NOT", "OR", get("ambush"),"OR"],
    clashScore: [get("score"), ...choice([get("passive")], [get("rules.passiveFactor"), "MUL", "ROUND"])],
    shockFactor: choice([get("self.shockLocked")], [get("rules.minShock")], [
      get("rules.maxShock"), get("rules.minShock"), "SUB", get("balanceRatio"), "MUL", get("rules.minShock"), "ADD"]),
    attackLevel: [get("self.attackLevel"), ...choice([get("critical")], [get("rules.critLevelFactor"), "MUL"])],
    levelBenefit: [get("attackLevel"),get("other.defenseLevel"),"SUB",get("rules.levelBenefitPerPoint"),"MUL"],
    roundComplete: [get("self.remaining"), get("actionCost"), "SUB", 0, "MAX", 0, "EQ"]
  };
  const healthFraction = [get("self.maxHp"), get("stacks"), "MUL", get("rules.hpPerStack"), "MUL"];
  const statuses = {
    burn: { roundEnd: [self,...healthFraction, "DIRECT_LOSS", ...decay("burn","burnDecay")] },
    bleed: { attackDie: [self,...healthFraction, "DIRECT_LOSS", self, lit("bleed"), "RESERVE"] },
    wound: { hurt: [self,...healthFraction, "DIRECT_LOSS", self, lit("wound"), "RESERVE"] },
    hope: { clashLost: decay("hope","moodDecay"), roundEnd: decay("hope","moodDecay") },
    despair: { clashWon: decay("despair","moodDecay"), roundEnd: decay("despair","moodDecay") },
    tremor: { skillLost: [self,get("score"),get("stacks"),"MUL",get("rules.ruptureOnLoss"),"MUL","SAFE_SHOCK"] }
  };

  const kits = {
    edge: [
      skill("edge1","收势平斩","basic1",[die("slash",2,2),die("slash",2,2)],{effects:{hit:add(self,"charge",2)}}),
      skill("edge2","蓄锋步","basic2",[die("slash",3,2),die("pierce",3,2)],{effects:{
        clashWon:add(self,"charge",2),finish:[self,0.8,"SCALE_NEXT_WAIT"]}}),
      skill("edge3","光点导流","special",[die("slash",4,2),die("slash",5,1)],{cost:{energy:4},effects:{
        start:[...add(self,"charge",3), ...choice([...stat(self,"charge"),5,"GT"],
          [self,1,"EXTEND_ROUND",self,0.75,"SCALE_NEXT_DECLARE"])]}}),
      skill("edge4","超频斩升","tech",[die("slash",6,3),die("pierce",6,3)],{cost:{energy:7},effects:{
        start:[self,lit("charge"),12,"SPEND_STATUS",4,"DIV","FLOOR","RAISE_DICE"]}}),
      skill("edge5","光点裂界","ultimate",[die("slash",7,4),die("slash",7,5)],{cost:{energy:10},actionCost:2,effects:{
        start:[self,lit("charge"),rules.statusMax,"SPEND_STATUS",3,"DIV","FLOOR","RAISE_DICE"]}})
    ],
    ram: [
      skill("ram1","沉戟横拍","basic1",[die("blunt",2,2),die("blunt",2,2)],{effects:{hit:add(foe,"tremor",2)}}),
      skill("ram2","震地压阵","basic2",[die("blunt",3,2),die("pierce",3,3)],{effects:{clashWon:add(foe,"tremor",3)}}),
      skill("ram3","撼岳回震","special",[die("blunt",4,3),die("blunt",5,2)],{cost:{energy:4},effects:{hit:add(foe,"tremor",4)}}),
      skill("ram4","裂衡共振","tech",[die("pierce",5,3),die("blunt",5,3)],{cost:{energy:7},effects:{
        hit:choice([get("last")],[foe,"BURST"])}}),
      skill("ram5","崩城清算","ultimate",[die("blunt",6,4),die("blunt",7,4)],{cost:{energy:10},actionCost:2,effects:{
        hit:[...add(foe,"tremor",4),...choice([get("first")],[foe,"BURST"])]}})
    ],
    needle: [
      skill("pin1","刺划","basic1",[die("pierce",2,2),die("slash",2,1)],{effects:{hit:add(foe,"bleed",2)}}),
      skill("pin2","凿痕","basic2",[die("pierce",3,2)],{effects:{hit:add(foe,"wound",3)}}),
      skill("pin3","灼针","special",[die("pierce",4,2),die("pierce",3,2)],{cost:{ammo:1},effects:{hit:add(foe,"burn",3)}}),
      skill("pin4","凝神","tech",[die("pierce",5,3)],{effects:{start:[...add(self,"focus",5),...add(self,"hope",3)]}}),
      skill("pin5","贯星","ultimate",[die("pierce",6,4),die("pierce",6,4)],{cost:{ammo:2,energy:6},actionCost:2,effects:{hit:add(foe,"despair",4)}})
    ]
  };
  const recover = skill("recover","恢复平衡","recover",[],{});
  const tactics = {
    steady: {declare:1,wait:1, rank:[get("distance")]},
    pressure: {declare:0.86,wait:0.92, rank:[get("candidate.hp"),get("candidate.maxHp"),"DIV"]},
    withdraw: {declare:1,wait:1,withdraw:true,rank:[get("candidate.order")]}
  };
  const edge = {id:"a1",name:"折光",team:"A",kit:"edge",speed:1.08};
  const ram = {id:"b1",name:"沉砧",team:"B",kit:"ram",speed:0.96};
  const needle = {id:"a2",name:"雨针",team:"A",kit:"needle",speed:0.92};
  const scenarios = {
    duel:[edge,ram], pincer:[edge,needle,ram],
    swarm:[edge,needle,{id:"a3",name:"玄铁",team:"A",kit:"ram",speed:0.98},
      {id:"a4",name:"余烬",team:"A",kit:"needle",speed:0.85},{...ram,maxHp:220,maxBalance:110}],
    open:[edge,{...ram,canInitiate:false,canRespond:false}],
    grand:[
      {...edge,station:0}, {...needle,station:1},
      {id:"a3",name:"玄铁",team:"A",kit:"ram",station:2,speed:0.91,maxHp:155},
      {id:"a4",name:"余烬",team:"A",kit:"needle",station:3,speed:1.00},
      {id:"a5",name:"白刃",team:"A",kit:"edge",station:4,speed:1.04},
      {...ram,station:0},
      {id:"b2",name:"青锋",team:"B",kit:"edge",station:1,speed:1.06},
      {id:"b3",name:"霜钉",team:"B",kit:"needle",station:2,speed:1.01},
      {id:"b4",name:"铁壁",team:"B",kit:"ram",station:3,speed:0.93,maxHp:155},
      {id:"b5",name:"赤羽",team:"B",kit:"needle",station:4,speed:1.08}
    ]
  };
  const scenarioSeeds = {grand:428};
  const arena={columns:14,rows:5,originX:124,originY:122,spacing:64,pace:195,reach:92,sight:256,pursuit:384,pulseMs:40,exitMs:340,second:rules.second};
  const deployments={
    duel:[[4,1],[8,3]],pincer:[[5,1],[4,4],[8,2]],swarm:[[3,1],[5,4],[5,0],[3,3],[8,2]],open:[[4,3],[8,1]],
    grand:[[0,0],[3,1],[6,0],[11,1],[13,2],[0,4],[5,3],[7,2],[9,2],[12,4]]
  };
  root.CombatRules = {rules, formulas, statuses, kits, tactics, scenarios, scenarioSeeds, arena, deployments, recover};
  if (typeof module === "object" && module.exports) module.exports = root.CombatRules;
})(globalThis);

/* Discrete combat rules. The timeline calls these only at a clash, contact or return pose. */
(function (root) {
  "use strict";
  const VM = root.CombatVM || require("./vm.js");
  const has = (o,k) => Object.hasOwn(o,k);
  const clamp = (value, lower, upper) => Math.max(lower, Math.min(upper, value));
  const benefitFactor = benefit => benefit >= 0 ? 1 + benefit : 1 / (1 - benefit);
  const fromFactor = factor => factor >= 1 ? factor - 1 : 1 - 1 / factor;
  function seeded(seed) {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6D2B79F5) >>> 0;
      let bits = Math.imul(state ^ state >>> 15, state | 1);
      bits ^= bits + Math.imul(bits ^ bits >>> 7, bits | 61);
      return ((bits ^ bits >>> 14) >>> 0) / 4294967296;
    };
  }
  function weighted(table, random) {
    const total = table.reduce((sum,pair) => sum + pair[1],0);
    let draw = random() * total;
    for (const [value,weight] of table) {
      draw -= weight;
      if (draw < 0) return value;
    }
    return table[table.length - 1][0];
  }

  function create({ data, random, emit }) {
    const r = data.rules;
    const status = (agent,name) => agent.statuses[name] || 0;
    const ratio = actor => actor.balance / actor.maxBalance;
    const balanceMobility = actor => r.mobilityAtZero + ratio(actor) * (r.mobilityAtFull - r.mobilityAtZero);
    const mobility = actor => actor.speed * balanceMobility(actor);
    const face = sides => r.firstFace + Math.floor(random() * sides);
    const amount = (obj,key) => Number(obj[key] || 0);

    function addStatus(actor,name,delta) {
      let change = delta;
      if (delta > 0 && actor.pendingDecay[name]) {
        const offset = Math.min(delta,actor.pendingDecay[name]);
        change -= offset;
        actor.pendingDecay[name] -= offset;
      }
      const old = status(actor,name);
      actor.statuses[name] = clamp(old + change,0,r.statusMax);
      emit("status",actor,null,{status:name,stacks:actor.statuses[name],reserved:amount(actor.pendingDecay,name)});
      return actor.statuses[name] - old;
    }
    function loseHp(actor,value,frame,direct = false) {
      const lost = Math.min(actor.hp,Math.max(0,value));
      if (!lost) return 0;
      actor.hp -= lost;
      emit("loss",actor,frame.other,{amount:lost,cause:frame.cause,exchange:frame.exchange});
      if (!direct && actor.hp > 0) fireStatuses("hurt",actor,frame.other,{exchange:frame.exchange});
      return lost;
    }
    function shock(actor,value,safe = false) {
      const floor = safe ? Math.min(actor.balance,r.safeBalance) : 0;
      const prior = actor.balance;
      actor.balance = Math.max(floor,prior - Math.max(0,value));
      if (prior > 0 && actor.balance === 0) {
        actor.broken = true;
        actor.shockLocked = true;
        emit("break",actor);
      }
      return {lost:prior - actor.balance, overflow:Math.max(0,value - prior)};
    }
    function burst(target,frame) {
      const stacks = status(target,"tremor");
      if (!stacks) return;
      const wasBroken = target.broken;
      const receipt = shock(target,target.maxBalance * stacks * r.burstPerStack);
      if (!wasBroken && target.broken) {
        loseHp(target,receipt.overflow,{...frame,other:frame.self,cause:"tremor"},true);
        addStatus(target,"tremor",-stacks);
      } else addStatus(target,"tremor",-Math.floor(stacks / 2));
      emit("burst",frame.self,target,{exchange:frame.exchange,...receipt});
    }
    const word = (take,gives,run) => ({take,gives,run});
    const vm = VM.create({
      STATUS:word(2,1,(_,actor,name) => status(actor,name)),
      ADD_STATUS:word(3,0,(_,actor,name,n) => addStatus(actor,name,n)),
      SPEND_STATUS:word(3,1,(_,actor,name,max) => -addStatus(actor,name,-Math.min(status(actor,name),max))),
      RESERVE:word(2,0,(_,actor,name) => {actor.pendingDecay[name] = amount(actor.pendingDecay,name) + r.reservedDecay;}),
      LOSE_HP:word(2,0,(f,actor,n) => loseHp(actor,n,f)),
      DIRECT_LOSS:word(2,0,(f,actor,n) => loseHp(actor,n,f,true)),
      SAFE_SHOCK:word(2,0,(_,actor,n) => shock(actor,n,true)),
      BURST:word(1,0,(f,actor) => burst(actor,f)),
      RAISE_DICE:word(1,0,(f,n) => {f.action.levelBonus += n;}),
      EXTEND_ROUND:word(2,0,(_,actor,n) => expandRound(actor,n)),
      SCALE_NEXT_WAIT:word(2,0,(_,actor,factor) => {actor.nextWaitFactor *= factor;}),
      SCALE_NEXT_DECLARE:word(2,0,(_,actor,factor) => {actor.nextDeclareFactor *= factor;}),
      GUARDED_BY:word(1,1,(f,candidate) => f.guards.find(g=>g.guardFor.includes(candidate.id)) || candidate),
      LOCK_ROLL:word(2,0,(_,action,rolled) => {action.locked=rolled;}),
      RELEASE_ROLL:word(1,0,(_,action) => {action.locked=null;}),
      SHATTER_FIRST:word(1,0,(_,action) => {action.dice.shift();}),
      ...(data.words || {})
    });
    function expandRound(actor,n) {
      const capacity = Math.max(1,actor.capacity + n);
      actor.remaining = clamp(actor.remaining + capacity - actor.capacity,1,capacity);
      actor.capacity = capacity;
    }
    const compileEffects = effects => Object.fromEntries(Object.entries(effects || {})
      .map(([name,code]) => [name,vm.compile(code)]));
    const formulas = Object.fromEntries(Object.entries(data.formulas).map(([key,code]) => [key,vm.compile(code,1)]));
    const statusHooks = Object.entries(data.statuses).map(([name,effects]) => [name,compileEffects(effects)]);
    const query = (name,frame) => formulas[name]({...frame,rules:r});

    function fireStatuses(hook,self,other,extra = {}) {
      for (const [name,handlers] of statusHooks) {
        const stacks = status(self,name);
        if (stacks && handlers[hook]) handlers[hook]({...extra,self,other,stacks,rules:r,cause:name});
      }
    }
    function fire(hook,action,other,extra = {}) {
      const self = action.actor;
      const frame = {self,other,action,rules:r,exchange:action.exchange,cause:action.skill.id,...extra};
      fireStatuses(hook,self,other,frame);
      if (action.skill.hooks[hook] && self.hp > 0) action.skill.hooks[hook](frame);
    }
    function roundEnd(actor,actionCost) {
      const complete = query("roundComplete",{self:actor,actionCost});
      actor.remaining = Math.max(0,actor.remaining - actionCost);
      if (!complete) return;
      const round = actor.round;
      fireStatuses("roundEnd",actor,null);
      for (const [name,loss] of Object.entries(actor.pendingDecay)) {
        if (loss) addStatus(actor,name,-loss);
      }
      actor.pendingDecay = {};
      actor.capacity = actor.baseCapacity;
      actor.remaining = actor.capacity;
      if (Array.isArray(actor.hand)) {
        for (let i = 0; i < actor.hand.length; i++) {
          if (actor.hand[i] === null) {
            actor.hand[i] = actor.next ?? weighted(r.handDraw,random);
            actor.next = weighted(r.handDraw,random);
          }
        }
      }
      actor.round++;
      emit("roundEnd",actor,null,{round});
    }
    function bonusMood(actor,name) {
      const stacks = status(actor,name);
      if (!stacks) return 0;
      const grade = Math.min(r.faces.length,Math.ceil(stacks / r.moodDivisor));
      return face(r.faces[grade - 1]);
    }
    function roll(action,die) {
      const actor = action.actor;
      const level = Math.max(1,die.level + action.levelBonus);
      const sides = r.faces[Math.min(level,r.faces.length) - 1];
      const first = face(sides);
      let raw = first;
      if (actor.broken) raw = Math.min(first,face(sides));
      else if (r.fullBalanceBias > 0 && random() < ratio(actor) * r.fullBalanceBias) raw = Math.max(first,face(sides));
      const lower = Math.max(r.firstFace,die.min ?? r.firstFace);
      const upper = Math.min(sides,die.max ?? sides);
      const variable = clamp(raw + bonusMood(actor,"hope") - bonusMood(actor,"despair"),lower,upper);
      const overflow = Array.from({length:Math.max(0,level - r.faces.length)},() => face(r.overflowFaces));
      const strength = status(actor,"strength");
      const base = die.base ?? 0;
      const final = Math.max(0,base + variable + overflow.reduce((a,b) => a+b,0) + strength);
      return {kind:die.kind,level,sides,raw,base,variable,overflow,strength,final};
    }
    function signed(value) {
      if (typeof value === "number") return value;
      if (has(value,"penalty")) return -value.penalty;
      return value.benefit;
    }
    function damageZones(action,target,roll,critical) {
      const actor = action.actor;
      const resistance = target.broken ? r.fatalResistance : (target.resistances[roll.kind] ?? 1);
      const attackLevel = query("attackLevel",{self:actor,critical});
      const sums = {resistance:fromFactor(resistance),level:query("levelBenefit",{attackLevel,other:target})};
      const sources = [actor.outgoing,target.incoming,action.skill.modifiers || {}];
      for (const source of sources) {
        for (const [name,terms] of Object.entries(source)) {
          const items = Array.isArray(terms) ? terms : [terms];
          sums[name] = items.reduce((sum,t) => sum + signed(t),amount(sums,name));
        }
      }
      const zones = {};
      for (const name of new Set([...r.zones,...Object.keys(sums)])) zones[name] = benefitFactor(amount(sums,name));
      return {zones,attackLevel,multiplier:Object.values(zones).reduce((a,b) => a*b,1)};
    }
    return {vm,query,compileEffects,fire,fireStatuses,roundEnd,roll,loseHp,shock,damageZones,addStatus,expandRound,mobility,balanceMobility};
  }
  root.CombatMechanics = {create,seeded,weighted,benefitFactor,fromFactor,clamp};
  if (typeof module === "object" && module.exports) module.exports = root.CombatMechanics;
})(globalThis);

/* A deterministic event timeline, usable from file:// pages and from Node without a DOM. */
(function (root) {
  "use strict";
  const content = root.CombatRules || require("./rules.js");
  const M = root.CombatMechanics || require("./mechanics.js");
  const Movement = root.CombatMovement || require("./movement.js");
  const pipelines = root.CombatPipelines || require("./pipelines.js");
  const alive = actor => !actor.retreated && actor.hp > 0;
  const busy = actor => actor.exchange !== null;
  const positive = (value,label) => {
    if (!Number.isFinite(value) || value <= 0) throw new RangeError(label + " must be positive");
    return value;
  };
  function createBattle(options = {}) {
    const data = {...content,rules:{...content.rules,...options.rules},
      formulas:{...content.formulas,...options.formulas},tactics:{...content.tactics,...options.tactics},
      kits:{...content.kits,...options.kits},statuses:{...content.statuses,...options.statusRules},words:options.words};
    const r = data.rules, random = options.random || M.seeded(options.seed ?? r.defaultSeed);
    const queue = [], events = [], exchanges = new Map(), teams = new Map(), drops = [];
    let time = 0, exchangeId = 0, ended = false, winner = null, pumpAt = null;

    function emit(type,actor = null,target = null,extra = {}) {
      const event={type,time,actor:actor?.id ?? null,target:target?.id ?? null,...extra};
      if(type==="engage" || type==="clash" || type==="hit"){
        event.position=movement.position(actor,time);event.targetPosition=movement.position(target,time);
        event.distance=movement.distance(actor,target,time);event.reach=arena.reach;
      }
      events.push(event);
    }
    const rule = M.create({data:{...data,words:{...timelineWords(),...options.words}},random,emit});
    const kits = Object.fromEntries(Object.entries(data.kits).map(([kit,skills]) => [kit,
      Object.fromEntries(skills.map(s => [s.type,{...s,hooks:rule.compileEffects(s.effects)}]))]));
    const recover = {...data.recover,hooks:rule.compileEffects(data.recover.effects)};
    const tactics = Object.fromEntries(Object.entries(data.tactics).map(([key,t]) =>
      [key,{...t,rankTarget:rule.vm.compile(t.rank,1)}]));
    const handDraw = () => M.weighted(r.handDraw,random);

    function initActor(a, order) {
      const maxHp = positive(a.maxHp ?? r.maxHp,"maxHp");
      const maxBalance = positive(a.maxBalance ?? r.maxBalance,"maxBalance");
      const baseCapacity = positive(a.capacity ?? r.capacity,"capacity");
      const kit = kits[a.kit ?? "edge"];
      if (!kit || ![...r.autoDraw,...r.handDraw].every(([type]) => kit[type])) throw new Error("Incomplete loadout: " + a.kit);
      const balance = M.clamp(a.balance ?? maxBalance,0,maxBalance);
      const initialHand = a.hand || [handDraw(),handDraw()];
      if (initialHand.length !== 2 || !initialHand.every(type => r.handDraw.some(([key]) => key === type))) {
        throw new Error("Expected two manual skill types");
      }
      const hp = M.clamp(a.hp ?? maxHp,0,maxHp);
      const rest = a.initialWait ?? 0;
      if (!teams.has(a.team)) teams.set(a.team,options.teamTactics?.[a.team] || "steady");
      return {id:a.id, name:a.name ?? a.id, team:a.team, order, station:a.station ?? 0, spawn:a.spawn, kit, hp,maxHp,balance,maxBalance,
        speed:positive(a.speed ?? r.speed,"speed"), attackLevel:a.attackLevel ?? r.attackLevel,
        defenseLevel:a.defenseLevel ?? r.defenseLevel,resistances:{...a.resistances},outgoing:{...a.outgoing},incoming:{...a.incoming},
        energy:a.energy ?? r.initialEnergy,ammo:a.ammo ?? r.initialAmmo,baseCapacity,capacity:baseCapacity,
        remaining:baseCapacity,round:1,hand:[...initialHand],next:a.next ?? handDraw(),queuedSlot:null,
        statuses:Object.fromEntries(Object.entries(a.statuses || {}).map(([k,n]) => [k,M.clamp(n,0,r.statusMax)])),
        pendingDecay:{},broken:balance === 0,shockLocked:balance === 0,retreated:hp === 0,
        canInitiate:a.canInitiate ?? true,canRespond:a.canRespond ?? true,decl:null,exchange:null,
        inCombat:false,encounters:0,quiet:null,scout:null,deployment:0,ambush:!!a.ambush,preparedUntil:a.preparedFor ?? 0,guardFor:[...(a.guardFor || [])],nextWaitFactor:1,nextDeclareFactor:1,
        phase:hp === 0 ? "retreated" : rest > 0 ? "recovery" : "ready",readyAt:rest,rest:null,returnAt:0};
    }
    const actors = (options.actors || data.scenarios[r.defaultScenario]).map((a,order) => initActor(a,order));
    const byId = new Map(actors.map(a => [a.id,a]));
    if (byId.size !== actors.length || actors.some(a => !a.id || !a.team)) throw new Error("Every combatant needs a unique id and a team");
    if ([...teams.values()].some(t => !tactics[t])) throw new Error("Unknown initial tactic");
    const arena={...content.arena,...r.arena,...options.arena};
    const movement = typeof options.movement === "function"
      ? options.movement(actors, arena, byId)
      : (options.movement || Movement.create(actors, arena));
    let navigationQueued=false;
    const exec=rule.vm.link({...pipelines,...options.pipelines},(delay,resume)=>schedule(time+delay,resume),
      options.onTrace ? (stage,pc,op,f)=>options.onTrace({time,stage,pc,op,actor:f.a?.id,exchange:f.x?.id}) : null);
    function run(stage,frame={}){return exec(stage,{rules:r,arena,...frame});}

    function targetOf(a){
      if(a.decl)return byId.get(a.decl.targetId);
      const x=exchanges.get(a.exchange);
      return x ? (a===x.source?x.target:x.source) : a.scout;
    }
    function navigate(){
      if(navigationQueued || ended)return;
      navigationQueued=true;schedule(time,()=>run("navigation"));
    }
    function schedule(at,run) {
      const task = {at,run};
      // The insertion sequence breaks ties between concurrently scheduled animation beats.
      let lo = 0, hi = queue.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (queue[mid].at <= at) lo = mid + 1; else hi = mid;
      }
      queue.splice(lo,0,task);
    }
    function wake(at = time) {
      if (ended || pumpAt !== null && pumpAt <= at) return;
      pumpAt = at;
      schedule(at,() => {if (pumpAt === at) {pumpAt = null; run("scan");}});
    }
    function jump(to) {
      time = to;
      for (const a of actors) {
        if (!a.rest) continue;
        const elapsed = to - a.rest.at;
        a.balance = Math.min(a.maxBalance,a.rest.balance + elapsed * r.restBalancePerSecond / r.second);
        if (a.balance > 0) a.broken = false;
      }
    }
    const tactic = a => tactics[teams.get(a.team)];
    const duration = (key,a) => Math.max(1,rule.query(key,{self:a,mobility:rule.mobility(a),tactic:tactic(a),prepared:time<a.preparedUntil}));
    const afford = (a,s) => Boolean(s) && a.energy >= (s.cost?.energy || 0) && a.ammo >= (s.cost?.ammo || 0);
    const shown = (a,t) => a.broken ? recover : (t ? a.kit[t] : null);
    function canUse(a,i) {
      if (!a || ended || !alive(a) || !(a.canInitiate || a.canRespond) || (i !== 0 && i !== 1) || a.queuedSlot !== null) {
        return false;
      }
      const s = shown(a,a.hand[i]);
      return Boolean(s && afford(a,s));
    }
    const autoSkill = (a,type) => a.broken && type === "basic1" ? recover : a.kit[type];
    const availableAuto = a => r.autoDraw.filter(([type]) => afford(a,autoSkill(a,type)));
    function chooseSkill(a) {
      if (a.queuedSlot !== null) {
        const s = shown(a,a.hand[a.queuedSlot]);
        if (s && afford(a,s)) return {skill:s,slot:a.queuedSlot};
      }
      const allowed = availableAuto(a);
      if (!allowed.length) return null;
      const type = M.weighted(allowed,random);
      return {skill:autoSkill(a,type),slot:null};
    }
    function useSlot(id,i) {
      const a = byId.get(id);
      if (!canUse(a,i)) return false;
      a.queuedSlot = i;
      emit("queueSkill",a,null,{slot:i,skill:shown(a,a.hand[i]).name});
      run("slotInput",{a,slot:i});
      return true;
    }
    function commit(a,op,other,id) {
      const {skill,slot} = op;
      a.energy -= skill.cost?.energy || 0;
      a.ammo -= skill.cost?.ammo || 0;
      if (slot !== null) {
        // Manual skill slot becomes spent (null) for the remainder of THIS personal round; refilled at roundEnd!
        if (skill !== recover) { a.hand[slot] = null; }
        a.queuedSlot = null;
      }
      a.decl = null;a.scout=null;
      a.exchange = id;
      const action = {actor:a,skill,dice:skill.dice.slice(),levelBonus:0,locked:null,exchange:id,passive:false};
      emit("skill",a,other,{exchange:id,skill:skill.name,skillType:skill.type,slot,energy:a.energy,ammo:a.ammo});
      rule.fire("start",action,other);
      return action;
    }
    function retire(a,cause) {
      if (a.retreated) return false;
      const pos = movement.position(a,time);
      movement.depart(a,time);
      a.retreated = true; a.phase = "retreated"; a.decl = null; a.queuedSlot = null;
      const planned = cause === "planned";
      a.returnAt = time + r.redeployMs * (planned ? r.plannedReturnFactor : 1);
      a.inCombat=false;a.quiet=null;a.scout=null;run("startRest",{a});
      const dropPos = {...pos};
      const drop = {
        id:drops.length,owner:a.id,team:a.team,energy:a.energy,ammo:a.ammo,collected:false,
        position:dropPos,x:dropPos.x,y:dropPos.y,
        ...(dropPos.z !== undefined ? {z:dropPos.z} : {}),
        ...(dropPos.floorIndex !== undefined ? {floorIndex:dropPos.floorIndex} : {})
      };
      if (!planned) {drops.push(drop); a.energy = 0; a.ammo = 0;}
      emit("retreat",a,null,{cause,drop:planned ? null : {...drop,position:{...dropPos}},returnAt:a.returnAt});
      wake();
      return true;
    }
    function flushDeaths() {
      for (const a of actors) if (a.hp <= 0 && !a.retreated) retire(a,"hp");
    }
    function offerTarget(best,b,rank,distance){
      if(!best.target||rank<best.rank||rank===best.rank&&(distance<best.distance||distance===best.distance&&b.order<best.target.order)){
        best.target=b;best.rank=rank;best.distance=distance;
      }
    }
    function reserve(a,b,paired){
      if(!alive(a)||!alive(b)||busy(a)||(paired&&busy(b)))return null;
      const x={id:++exchangeId,source:a,target:b,targetDeployment:b.deployment,actions:[],ties:0,clashCount:0,paired};
      a.exchange=x.id;if(paired)b.exchange=x.id;
      exchanges.set(x.id,x);return x;
    }
    function valid(x){return exchanges.has(x.id)&&alive(x.source)&&alive(x.target)&&x.target.deployment===x.targetDeployment;}
    function hasThreat(a){
      if(a.decl && alive(byId.get(a.decl.targetId)) && byId.get(a.decl.targetId).deployment===a.decl.targetDeployment)return true;
      if(actors.some(b=>alive(b)&&b.decl?.targetId===a.id&&b.decl.targetDeployment===a.deployment))return true;
      for(const x of exchanges.values())if(x.source!==x.target && (x.source===a||x.target===a)&&valid(x))return true;
      return false;
    }
    function touch(a,opponent,direction){
      a.quiet=null;a.rest=null;
      if(a.phase==="resting")a.phase="ready";
      if(a.inCombat)return;
      a.inCombat=true;a.encounters++;
      emit(a.encounters===1?"encounter":"reengage",a,opponent,{session:a.encounters,direction});
    }
    function leave(a){
      if(a.inCombat)emit("disengage",a,null,{session:a.encounters});
      a.inCombat=false;a.quiet=null;
      if(!busy(a)&&!a.decl&&a.readyAt<=time)a.phase="resting";
    }
    function timelineWords(){
      const read=(n,fn)=>({take:n,gives:1,run:(_, ...args)=>fn(...args)});
      const act=(n,fn)=>({take:n,gives:0,run:(_, ...args)=>fn(...args)});
      const observer=fn=>({take:0,gives:0,run:fn});
      return {
        ACTORS:read(0,()=>actors),RUNNING:read(0,()=>!ended),ALIVE:read(1,alive),FREE:read(1,a=>!busy(a)),
        EXISTS:read(1,v=>v!=null),HAS_DECL:read(1,a=>!!a.decl),READY:read(1,a=>time>=a.readyAt),
        NO_EXCHANGES:read(0,()=>!exchanges.size),SURVIVING_TEAMS:read(0,()=>new Set(actors.filter(alive).map(a=>a.team)).size),
        END_BATTLE:act(0,()=>{ended=true;winner=actors.find(alive)?.team??null;emit("end",null,null,{winner});}),
        CLEAR_QUEUE:act(1,a=>{a.queuedSlot=null;a.scout=null;}),
        FLUSH_DEATHS:act(0,flushDeaths),SIGNAL_SCAN:act(0,()=>wake()),WAKE_AT:act(1,at=>wake(at)),
        STEP_MOVEMENT:read(0,()=>!ended&&movement.tick(time,targetOf,rule.balanceMobility)),NAVIGATE:act(0,navigate),
        NAV_IDLE:act(0,()=>{navigationQueued=false;}),
        CAN_INITIATE:read(1,a=>a.canInitiate&&(a.queuedSlot!==null||availableAuto(a).length>0)),
        WITHDRAWING:read(1,a=>!!tactic(a).withdraw),TACTICAL_EXIT:act(1,a=>retire(a,"tactic")),
        MARK_READY:act(1,a=>{a.phase=a.rest?"resting":"ready";}),MARK_ATTACKING:act(1,a=>{a.phase="attacking";}),
        NEW_RANKING:read(0,()=>({seen:{target:null},any:{target:null}})),
        MAY_DECLARE:read(2,(a,b)=>rule.query("canDeclare",{free:!busy(b),hostile:a.team!==b.team,available:alive(b)})),
        DISTANCE:read(2,(a,b)=>movement.distance(a,b,time)),
        RANK_TARGET:read(3,(a,b,distance)=>tactic(a).rankTarget({self:a,candidate:b,distance,rules:r})),
        OFFER_TARGET:act(4,offerTarget),
        SET_SCOUT:act(2,(b,a)=>{a.scout=b;}),INTERCEPT_TARGET:read(2,(a,b)=>{
          const guards=actors.filter(g=>alive(g)&&!busy(g)&&g.team===b.team&&g.guardFor.length&&movement.distance(g,b,time)<=arena.reach);
          const target=rule.query("declarationTarget",{self:a,candidate:b,guards});
          if(target!==b)emit("intercept",target,a,{protects:b.id});return target;
        }),
        DECLARE_DELAY:read(2,a=>duration("declaration",a)),ISSUE_DECL:read(3,(a,b,delay)=>{
          a.nextDeclareFactor=1;a.phase="declaring";a.scout=null;
          a.decl={targetId:b.id,targetDeployment:b.deployment,at:time+delay};
          emit("declare",a,b,{duration:delay});return a.decl;
        }),
        CLEAR_DECL:act(1,a=>{a.decl=null;}),OWNS_DECL:read(2,(a,d)=>!ended&&alive(a)&&a.decl===d),
        SAME_DEPLOYMENT:read(2,(b,d)=>alive(b)&&b.deployment===d.targetDeployment),
        WITHIN_PURSUIT:read(2,(a,b)=>movement.distance(a,b,time)<=Math.max(arena.reach,arena.pursuit)),
        IN_REACH:read(2,(a,b)=>movement.inReach(a,b,time)), PICK_SKILL:read(1,chooseSkill),
        PASSIVE:read(1,b=>time<b.readyAt),IS_RECOVERY:read(1,c=>c?.skill===recover),
        RECOVERY_CHOICE:read(1,slot=>({skill:recover,slot})),CONSUME_AMBUSH:read(2,(a,b)=>{
          const v=a.ambush&&time>=b.preparedUntil;a.ambush=false;return v;
        }),
        UNOPPOSED:read(2,(b,ambush)=>rule.query("unopposed",{targetBusy:busy(b),canRespond:b.canRespond,ambush})),
        TRY_PAIR:read(2,(a,b)=>reserve(a,b,true)),LOCK_SINGLE:read(2,(a,b)=>reserve(a,b,false)),
        COMMIT_SKILL:read(4,(a,c,b,x)=>{const h=commit(a,c,b,x.id);x.actions.push(h);return h;}),
        SET_PASSIVE:act(2,(h,v)=>{h.passive=v;}),ANNOUNCE_ENGAGE:act(2,(x,ambush)=>{
          const [l,h]=x.actions;x.source.phase=h?"clash":"attacking";if(h)x.target.phase="clash";
          emit("engage",x.source,x.target,{exchange:x.id,passive:!!h?.passive,unopposed:!x.paired,ambush,
            duration:r.engageMs,skill:l.skill.name,skillId:l.skill.id,skillType:l.skill.type,
            reply:h?.skill.name??null,replySkillId:h?.skill.id??null,replySkillType:h?.skill.type??null});
        }),
        RESTORE_BALANCE:act(2,(a,x)=>{a.balance=a.maxBalance;if(a.rest){a.rest.balance=a.balance;a.rest.at=time;}a.broken=false;a.phase="attacking";emit("recover",a,null,{exchange:x.id,duration:r.engageMs});}),
        VALID_EXCHANGE:read(1,valid),DICE_LEFT:read(1,h=>h.dice.length>0),DICE_COUNT:read(1,h=>h.dice.length),
        POOL:read(1,h=>h.dice.map(d=>rule.roll(h,d))),SCORE_POOL:read(2,(h,dice)=>({dice,
          score:rule.query("clashScore",{self:h.actor,passive:h.passive,score:Math.max(...dice.map(d=>d.final))})})),
        REPORT_CLASH:observer(f=>{const {left,right,l,r:rr,win,x}=f;
          x.clashCount=(x.clashCount||0)+1;left.lastPool=l.dice;right.lastPool=rr.dice;
          emit("clash",left.actor,right.actor,{exchange:x.id,clashCount:x.clashCount,
            leftSkillId:left.skill.id,rightSkillId:right.skill.id,
            left:l.dice.map(d=>d.final),right:rr.dice.map(d=>d.final),
            leftDice:l.dice,rightDice:rr.dice,leftScore:l.score,rightScore:rr.score,passive:right.passive,leftLocked:!!left.locked,
            rightLocked:!!right.locked,winner:win?.actor.id??null,broken:win?[f.lost.actor.id]:[],duration:r.clashMs});}),
        RESET_TIES:act(1,x=>{x.ties=0;}),COUNT_TIE:read(1,x=>++x.ties),
        REPORT_STALEMATE:act(1,x=>emit("stalemate",x.source,x.target,{exchange:x.id,ties:x.ties})),
        FIRE_HOOK:act(3,(h,b,k)=>rule.fire(k,h,b)),SKILL_LOST:act(3,(h,b,score)=>rule.fire("skillLost",h,b,{score})),
        OPPONENT:read(2,(x,h)=>h.actor===x.source?x.target:x.source),
        ROLL_HIT:read(2,(h,i)=>rule.roll(h,h.dice[i])),CHECK_CRIT:read(1,a=>random()<(a.statuses.focus||0)*r.critPerStack),
        DAMAGE_ZONES:read(4,(h,b,d,c)=>rule.damageZones(h,b,d,c)),SHOCK_FACTOR:read(1,a=>rule.query("shockFactor",{self:a,balanceRatio:a.balance/a.maxBalance})),
        REPORT_HIT:observer(f=>{const {action:h,other,rolled:d,critical,zones,damage,shock}=f;
          h.hitRolls=h.hitRolls||[];h.hitRolls.push(d.final);
          emit("hit",h.actor,other,{exchange:h.exchange,skill:h.skill.name,skillId:h.skill.id,skillType:h.skill.type,
            dieIndex:f.index??0,diceTotal:h.dice.length,roll:d.final,die:d,kind:d.kind,critical,
            attackLevel:zones.attackLevel,zones:zones.zones,damage,shock,duration:r.hitMs});}),
        DAMAGE_HP:act(3,(h,b,n)=>rule.loseHp(b,n,{other:h.actor,cause:"hit",exchange:h.exchange})),
        DAMAGE_BALANCE:act(2,(b,n)=>rule.shock(b,n)),HIT_HOOK:act(4,(h,b,i,d)=>rule.fire("hit",h,b,{first:i===0,last:i===h.dice.length-1,roll:d.final})),
        CLOSE_EXCHANGE:read(1,x=>exchanges.delete(x.id)),RELEASE_SLOT:read(2,(a,x)=>{
          if(a.exchange!==x.id)return false;a.exchange=null;return true;}),
        REPORT_FINISH:observer(f=>emit("finish",f.a,f.other,{exchange:f.x.id,completed:f.performed,skill:f.action.skill.name})),
        SPEND_ACTION_GRID:act(2,(a,n)=>rule.roundEnd(a,n)),RECOVERY_DELAY:read(1,a=>duration("recovery",a)),
        BEGIN_COOLDOWN:act(2,(a,d)=>{a.phase="recovery";a.readyAt=time+d;a.nextWaitFactor=1;}),
        IN_COMBAT:read(1,a=>a.inCombat),HAS_THREAT:read(1,hasThreat),TOUCH_ENCOUNTER:act(3,touch),LEAVE_ENCOUNTER:act(1,leave),
        HAS_REST:read(1,a=>a.rest!==null),START_REST:read(1,a=>(a.rest={balance:a.balance,at:time})),
        SAME_REST:read(2,(a,rest)=>a.rest===rest),
        UNLOCK_SHOCK:act(1,a=>{a.shockLocked=false;}),
        QUIET_PENDING:read(1,a=>a.quiet!==null),CLEAR_QUIET:act(1,a=>{a.quiet=null;}),
        START_QUIET:read(1,a=>(a.quiet={})),OWNS_QUIET:read(2,(a,t)=>alive(a)&&a.inCombat&&a.quiet===t)
      };
    }
    function advance(ms) {
      if (!Number.isFinite(ms) || ms < 0) throw new RangeError("advance expects elapsed milliseconds");
      const start = events.length, until = time + ms;
      while (queue.length && queue[0].at <= until) {
        const task = queue.shift();
        jump(task.at); task.run();
      }
      jump(until);
      return events.slice(start);
    }
    function setTactic(team,key) {
      if (ended || !teams.has(team) || !Object.hasOwn(tactics,key)) return false;
      teams.set(team,key); emit("tactic",null,null,{team,tactic:key}); wake(); return true;
    }
    function collect(actorId,dropId) {
      const a = byId.get(actorId), drop = drops[dropId];
      if (!a || !alive(a) || !drop || drop.collected) return false;
      const pickupReach = arena.pickupReach ?? (arena.reach * 1.5);
      if (drop.position) {
        const ap = movement.position(a, time);
        const dp = drop.position;
        const dist = typeof movement.distanceToPoint === "function"
          ? movement.distanceToPoint(a, dp, time)
          : Math.hypot((ap.x ?? 0) - (dp.x ?? 0), (ap.y ?? 0) - (dp.y ?? 0), (ap.z ?? 0) - (dp.z ?? 0));
        if (dist > pickupReach) return false;
      }
      const energy = drop.energy * (drop.team === a.team ? 1 : r.enemyEnergyRecovery);
      a.energy += energy; a.ammo += drop.ammo; drop.collected = true;
      emit("collect",a,null,{drop:dropId,energy,ammo:drop.ammo}); wake(); return true;
    }
    function redeploy(actorId,supply = {}) {
      const a = byId.get(actorId);
      if (!a?.retreated || time < a.returnAt || busy(a) || !movement.respawn(a,time)) return false;
      a.quiet=null;a.scout=null;a.inCombat=false;a.deployment++; a.retreated = false; a.hp = a.maxHp; a.balance = a.maxBalance; a.broken = false; a.shockLocked = false;
      a.nextWaitFactor = 1; a.nextDeclareFactor = 1;
      a.phase = "ready"; a.readyAt = time; a.rest = null; a.statuses = {}; a.pendingDecay = {};
      a.capacity = a.baseCapacity; a.remaining = a.capacity; a.round = 1;
      for (let i = 0; i < a.hand.length; i++) {
        if (a.hand[i] === null) {
          a.hand[i] = a.next ?? handDraw();
          a.next = handDraw();
        }
      }
      a.energy += supply.energy ?? 0; a.ammo += supply.ammo ?? 0;
      ended = false; winner = null;
      emit("deploy",a); wake(); return true;
    }
    function addActor(def) {
      if (!def?.id || !def?.team || byId.has(def.id)) return false;
      const actor = initActor(def, actors.length);
      actors.push(actor);
      byId.set(actor.id, actor);
      if (typeof movement.addActor === "function") movement.addActor(actor, time);
      ended = false; winner = null;
      emit("deploy", actor); wake(); return true;
    }
    function snapshot() {
      return {time,ended,winner,drops:drops.map(d=>({...d,...(d.position?{position:{...d.position}}:{})})),actors:actors.map(a => ({
        id:a.id,name:a.name,team:a.team,station:a.station,position:movement.position(a,time),heading:{...a.body.heading},
        hp:a.hp,maxHp:a.maxHp,balance:a.balance,maxBalance:a.maxBalance,
        inCombat:a.inCombat,encounters:a.encounters,phase:a.phase,slots:a.hand.map(t=>shown(a,t)?.name ?? null),slotTypes:a.hand.map(t=>shown(a,t)?.type ?? null),
        nextSkill:shown(a,a.next)?.name ?? null,nextType:shown(a,a.next)?.type ?? null,queuedSlot:a.queuedSlot,canUse:[canUse(a,0),canUse(a,1)],
        energy:a.energy,ammo:a.ammo,round:a.round,remaining:a.remaining,capacity:a.capacity,
        statuses:{...a.statuses},pendingDecay:{...a.pendingDecay},broken:a.broken,shockLocked:a.shockLocked,
        retreated:a.retreated,tactic:teams.get(a.team),exchange:a.exchange,declaredTarget:a.decl?.targetId ?? null,
        declarationReadyAt:a.decl?.at ?? null,readyAt:a.readyAt,returnAt:a.returnAt
      }))};
    }
    wake();
    return {advance,snapshot,events,useSlot,setTactic,collect,redeploy,addActor,
      getActor(id) { return byId.get(id) || null; },
      getExchanges() { return [...exchanges.values()]; },
      withdraw(id, planned = false) {
        const a=byId.get(id);
        return !!a && alive(a) && retire(a, (planned || a.phase === "resting") ? "planned" : "command");
      },
      treat(id) {
        const a=byId.get(id); if (!a?.retreated || a.returnAt <= time) return false;
        a.returnAt = Math.max(time,a.returnAt - r.medicalMs); emit("medical",a,null,{returnAt:a.returnAt}); return true;
      },
      applyStatus(id,name,stacks) {
        const a=byId.get(id); if (!a || !alive(a) || !Number.isInteger(stacks)) return false;
        rule.addStatus(a,name,stacks); return true;
      },
      extendRound(id,amount) {
        const a=byId.get(id); if (!a || !alive(a) || !Number.isInteger(amount)) return false;
        rule.expandRound(a,amount); return true;
      }};
  }
  function createDemo({scenario = content.rules.defaultScenario,seed} = {}) {
    if (!Object.hasOwn(content.scenarios,scenario)) throw new Error("Unknown encounter: " + scenario);
    const actors=content.scenarios[scenario].map((a,i)=>({...a,spawn:content.deployments[scenario][i]}));
    return createBattle({actors,seed:seed ?? content.scenarioSeeds[scenario] ?? content.rules.defaultSeed});
  }
  root.Combat = {createBattle,createDemo};
  if (typeof module === "object" && module.exports) module.exports = root.Combat;
})(globalThis);

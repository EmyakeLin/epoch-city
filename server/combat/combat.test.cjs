/* Run with node --test combat.test.cjs. Fixtures drive the same public API as the player. */
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {createBattle,createDemo} = require("./combat.js");
const {create:makeVM} = require("./vm.js");
const {weighted,seeded} = require("./mechanics.js");
const {rules,scenarios} = require("./rules.js");
const die = (level,base=0,more={}) => ({kind:"slash",level,base,...more});
const fixed = n => die(1,n-1,{min:1,max:1});
const types = ["basic1","basic2","special","tech","ultimate"];
const kit = (dice,extra={}) => types.map(type=>({type,id:type,name:type,dice,cost:{},actionCost:1,effects:{},...extra}));
const actor = (id,team,more={}) => ({id,team,kit:team,hand:["tech","ultimate"],next:"special",...more});
const lab = (opts={}) => createBattle({
  // Dice/timeline fixtures start in mutual reach. Spatial cases use the normal weapon range.
  arena:{reach:10000,...opts.arena},
  seed:7,random:opts.random || (()=>0), actors:opts.actors || [actor("a","A",opts.a),actor("b","B",{canInitiate:false,...opts.b})],
  kits:{A:kit(opts.left || [fixed(5)],opts.lskill),B:kit(opts.right || [fixed(3)],opts.rskill)},
  rules:{autoDraw:[["basic1",1]],declarationMs:10,engageMs:20,clashMs:30,hitMs:40,recoveryMs:100,
    fullBalanceBias:0,mobilityAtFull:1,mobilityAtZero:1,maxHp:1000,maxBalance:100,...opts.rules},
  pipelines:opts.pipelines,onTrace:opts.onTrace,formulas:opts.formulas,tactics:opts.tactics,statusRules:opts.statusRules,words:opts.words
});
const unit = (s,id="a") => s.snapshot().actors.find(a=>a.id===id);
const stream = (s,type) => s.events.filter(e=>e.type===type);
const first = (s,type) => stream(s,type)[0];
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test("四动取最高骰，碎首位，胜方原整列锁定；剩余每颗命中另掷",()=>{
  let tape=[];
  const s=lab({left:[die(5),die(5),die(5),die(7)],right:[die(5),die(5)],random:()=>tape.shift()??0});
  s.advance(10);
  tape=[2.2/12,0,11.2/12,2.2/20,0,8.2/12];
  s.advance(20);
  const one=first(s,"clash");
  assert.deepEqual(one.left,[3,1,12,3]);assert.equal(one.leftScore,12);
  assert.deepEqual(one.right,[1,9]);assert.deepEqual(one.broken,["b"]);
  tape=[4.2/12];s.advance(30);
  const two=stream(s,"clash")[1];
  assert.equal(two.leftLocked,true);assert.deepEqual(two.left,one.left);assert.deepEqual(two.right,[5]);
  s.advance(30+3*40);
  assert.deepEqual(stream(s,"hit").map(e=>e.roll),[1,1,1,1]);
});
test("胜方保值可被重投反超，反超后换边锁定",()=>{
  let tape=[];const s=lab({left:[die(5),die(5)],right:[die(5),die(5)],random:()=>tape.shift()??0});
  s.advance(10);tape=[.5,0,.2,.3];s.advance(20);tape=[.99];s.advance(30);tape=[0];s.advance(30);
  assert.deepEqual(stream(s,"clash").map(e=>[e.winner,e.leftLocked,e.rightLocked]),[
    ["a",false,false],["b",true,false],["b",false,true]]);
});
test("平点双方重投且保留首骰，恒等骰最终无伤收招",()=>{
  const s=lab({left:[fixed(5)],right:[fixed(5)],rules:{maxConsecutiveTies:3}});
  s.advance(120);assert.equal(stream(s,"clash").length,3);
  assert.ok(stream(s,"clash").every(e=>e.broken.length===0));assert.equal(stream(s,"hit").length,0);
  assert.equal(stream(s,"stalemate").length,1);assert.equal(unit(s).remaining,2);
});
test("所有骰阶；每溢出一级独立掷 d4 加到同一母骰；强壮加终值",()=>{
  const levels=[1,2,3,4,5,6,7,8,9], f=()=>.9999;
  const s=lab({left:levels.map(l=>die(l,2)),b:{canRespond:false,maxHp:10000,maxBalance:10000},a:{statuses:{strength:3}},random:f});
  s.advance(30+(levels.length-1)*40);
  const hits=stream(s,"hit");assert.equal(hits.length,levels.length);
  assert.deepEqual(hits.map(h=>h.die.sides),[4,6,8,10,12,16,20,20,20]);
  assert.deepEqual(hits.slice(-2).map(h=>h.die.overflow),[[4],[4,4]]);
  assert.equal(hits.at(-1).roll,33);
});
test("希望/绝望改变变动点，越界时下限优先；失衡取劣势",()=>{
  function shot(statuses,printed,random=()=>0) {
    const s=lab({left:[printed],a:{statuses},b:{canRespond:false},random});s.advance(30);return first(s,"hit").die;
  }
  assert.equal(shot({hope:20},die(3),()=>.999).variable,8);
  assert.equal(shot({hope:20},die(3),()=>0).variable,2);
  assert.equal(shot({despair:20},die(3),()=>0).variable,1);
  assert.equal(shot({},die(3,0,{min:6,max:2})).variable,6);
  let tape=[];
  const s=lab({left:[die(2,4)],right:[die(2,4)],b:{balance:0},rules:{autoDraw:[["basic2",1]]},random:()=>tape.shift()??0});
  s.advance(10);tape=[.5,.99,0];s.advance(20);
  assert.equal(first(s,"clash").rightDice[0].variable,1);
});
test("5 点斩击 ×1.5 抗性 = 7.5 生命、12.5 震击；乘区按有符号最终效益加算",()=>{
  const sample=opts=>{const s=lab({b:{canRespond:false,resistances:{slash:1.5}},...opts});s.advance(30);return first(s,"hit");};
  const baseline=sample({});assert.equal(baseline.damage,7.5);assert.equal(baseline.shock,12.5);
  const reduced=sample({a:{outgoing:{attacker:[{penalty:.8},{benefit:.3}],weather:[.1,.1]}}});
  near(reduced.zones.attacker,1/1.5);near(reduced.damage,7.5/1.5*1.2);assert.equal(reduced.shock,12.5);
  const increased=sample({a:{outgoing:{attacker:[.25,.25]}}});assert.equal(increased.zones.attacker,1.5);
});
test("集中满层暴击提升攻击等级 20%，震击独立",()=>{
  const s=lab({a:{statuses:{focus:20}},b:{canRespond:false}});s.advance(30);
  const h=first(s,"hit");assert.equal(h.critical,true);assert.equal(h.attackLevel,12);near(h.zones.level,1.08);near(h.shock,12.5);
});
test("待机截止前一毫秒被动迎击，恰好截止正常；减值只作用于拼点",()=>{
  for(const [wait,passive] of [[11,true],[10,false],[9,false]]) {
    const s=lab({left:[fixed(2)],right:[fixed(10)],b:{initialWait:wait}});
    s.advance(60);assert.equal(first(s,"engage").passive,passive);assert.equal(first(s,"clash").rightScore,passive?8:10);
    assert.equal(first(s,"hit").roll,10);
  }
});
test("速度仅改变声明和空窗；高平衡同时改善骰分布及机动",()=>{
  const fast=lab({a:{speed:2},b:{canRespond:false}}),slow=lab({b:{canRespond:false}});
  fast.advance(100);slow.advance(100);
  assert.equal(first(fast,"declare").duration*2,first(slow,"declare").duration);
  assert.equal(first(fast,"hit").time-first(fast,"engage").time,first(slow,"hit").time-first(slow,"engage").time);
  const compare=bal=>{
    const s=lab({left:[die(7)],a:{balance:bal},b:{canRespond:false},random:seeded(99),
      rules:{maxHp:1e8,maxBalance:100,fullBalanceBias:1,mobilityAtZero:.5,mobilityAtFull:1}});
    s.advance(65000);return [first(s,"declare").duration,stream(s,"hit").map(h=>h.roll)];
  };
  const [fastTime,full]=compare(100),[slowTime,low]=compare(.1);
  assert.ok(fastTime<slowTime);assert.ok(full.reduce((a,b)=>a+b)/full.length>low.reduce((a,b)=>a+b)/low.length);
});
test("二至八人围攻只占用一个防守位；侧击收招不扣防守者行动格",()=>{
  for(let count=2;count<=8;count++) {
    const roster=Array.from({length:count},(_,i)=>actor("a"+i,"A"));
    roster.push(actor("b","B",{canInitiate:false,maxBalance:5000}));
    const s=lab({actors:roster});s.advance(70);
    assert.equal(stream(s,"engage").filter(e=>e.unopposed).length,count-1);
    assert.equal(stream(s,"engage").filter(e=>!e.unopposed).length,1);assert.equal(unit(s,"b").remaining,3);
    s.advance(30);assert.equal(unit(s,"b").remaining,2);
  }
});
test("已交锋的目标不接受新声明；已有声明可以侧击；三方同时配对",()=>{
  const s=lab({actors:[actor("a","A"),actor("c","A",{initialWait:11}),actor("b","B",{canInitiate:false})]});
  s.advance(99);assert.equal(stream(s,"declare").filter(e=>e.actor==="c").length,0);
  s.advance(2);assert.equal(stream(s,"declare").filter(e=>e.actor==="c").length,1);
  const multi=createBattle({actors:[{id:"x",team:"X"},{id:"y",team:"Y"},{id:"z",team:"Z"}]});
  multi.advance(120000);assert.ok(multi.snapshot().ended);
});
test("守卫拦截，战备阻止突袭并使正面声明提前",()=>{
  const setup=preparedFor=>lab({actors:[actor("a","A",{ambush:true}),actor("b","B",{canInitiate:false}),
    actor("g","B",{guardFor:["b"],canInitiate:false,preparedFor})]});
  for(const [ms,unopposed] of [[100,false],[0,true]]) {
    const s=setup(ms);s.advance(10);assert.equal(first(s,"engage").target,"g");assert.equal(first(s,"engage").unopposed,unopposed);
  }
  const s=lab({a:{preparedFor:100}});s.advance(0);assert.equal(first(s,"declare").duration,7);
});
test("流血/裂伤可多次预约，重施先抵账；个人收招才扣层",()=>{
  const s=lab({left:[fixed(1),fixed(1)],b:{canRespond:false,statuses:{wound:3}},a:{capacity:1,statuses:{bleed:5}}});
  s.advance(30);assert.equal(unit(s).hp,950);assert.equal(unit(s,"b").hp,969);
  assert.equal(unit(s).pendingDecay.bleed,3);assert.equal(unit(s,"b").pendingDecay.wound,3);
  s.applyStatus("a","bleed",2);assert.equal(unit(s).statuses.bleed,5);assert.equal(unit(s).pendingDecay.bleed,1);
  s.advance(40);assert.equal(unit(s).pendingDecay.bleed,4);
  s.advance(39);assert.equal(unit(s).round,1);s.advance(1);assert.equal(unit(s).round,2);assert.equal(unit(s).statuses.bleed,1);
  assert.equal(unit(s,"b").pendingDecay.wound,6);assert.equal(unit(s,"b").round,1);
});
test("多技能个人回合、临时扩格、烧伤及希望/绝望在最后收招清算",()=>{
  const s=lab({a:{capacity:2,statuses:{burn:5,hope:7,despair:7}},b:{canRespond:false}});
  s.extendRound("a",1);s.advance(409);assert.equal(unit(s).round,1);assert.equal(unit(s).hp,1000);
  s.advance(1);assert.equal(unit(s).round,2);assert.equal(unit(s).hp,950);assert.equal(unit(s).capacity,2);
  assert.equal(unit(s).statuses.burn,1);assert.equal(unit(s).statuses.hope,3);assert.equal(unit(s).statuses.despair,3);
});
test("震破整技落败保留最低平衡；爆发破衡时溢出转生命，否则减去一半层数",()=>{
  const s=lab({b:{balance:2,statuses:{tremor:20}}});s.advance(30);
  assert.equal(unit(s,"b").balance,1);assert.equal(unit(s,"b").broken,false);
  const burstEffects={effects:{hit:[["get","other"],"BURST"]}};
  const burst=lab({left:[fixed(1)],b:{canRespond:false,balance:10,statuses:{tremor:4}},lskill:burstEffects});
  burst.advance(30);near(first(burst,"burst").overflow,12.5);near(unit(burst,"b").hp,986.5);
  assert.equal(unit(burst,"b").statuses.tremor,0);
  const ok=lab({left:[fixed(1)],b:{canRespond:false,statuses:{tremor:5}},lskill:burstEffects});
  ok.advance(30);assert.equal(unit(ok,"b").statuses.tremor,3);
});
test("失衡覆盖手牌、预告和自动一技；恢复后原槽不动且本场震击仍为 0.5 倍",()=>{
  const s=lab({a:{balance:0},b:{canRespond:false}});
  assert.deepEqual(unit(s).slots,["恢复平衡","恢复平衡"]);assert.equal(unit(s).nextSkill,"恢复平衡");
  assert.equal(s.useSlot("a",1),true);assert.deepEqual(unit(s).slots,["tech","ultimate"]);
  assert.equal(unit(s).nextSkill,"special");assert.equal(unit(s).balance,100);assert.equal(unit(s).shockLocked,true);
  s.advance(150);const h=first(s,"hit");assert.equal(h.shock,h.roll*.5);
  s.withdraw("b");s.advance(1000);assert.equal(unit(s).shockLocked,true);s.advance(3000);assert.equal(unit(s).shockLocked,false);
  const auto=lab({a:{balance:0}});auto.advance(10);assert.equal(first(auto,"skill").skillType,"recover");
  const target=lab({b:{balance:0,canRespond:false}});target.advance(30);assert.equal(first(target,"hit").zones.resistance,2);
});
test("开局同时撤离、交锋中撤退及声明中目标消失，没有迟到命中",()=>{
  for(const t of [0,9,10,29,30,59]) {
    const s=lab();s.advance(t);s.withdraw("b");s.advance(500);
    assert.equal(stream(s,"hit").length,0);assert.equal(s.snapshot().winner,"A");
    assert.ok(unit(s).exchange===null);assert.equal(unit(s).remaining,3);
  }
  const s=lab();s.setTactic("A","withdraw");s.setTactic("B","withdraw");s.advance(0);
  assert.equal(s.snapshot().ended,true);assert.equal(s.snapshot().winner,null);
});
test("濒死出刀触发流血先撤退、不会产生幽灵攻击；中途击倒不返场",()=>{
  const s=lab({a:{hp:1,statuses:{bleed:4}},b:{canRespond:false}});s.advance(300);
  assert.equal(stream(s,"hit").length,0);assert.equal(unit(s).retreated,true);
  const t=lab({left:[fixed(100),fixed(100)],b:{hp:1,canRespond:false}});t.advance(1000);
  assert.equal(stream(t,"hit").length,1);assert.equal(stream(t,"retreat").length,1);
});
test("同一代理人撤退并在原定命中帧前重部署，旧声明和旧刀均失效",()=>{
  for(const t of [5,15]) {
    const s=lab({b:{canRespond:false},rules:{redeployMs:1}});
    s.advance(t);s.withdraw("b");s.advance(1);assert.ok(s.redeploy("b"));
    s.advance(30-t-1);
    assert.equal(unit(s,"b").hp,1000);
    assert.equal(stream(s,"hit").length,0);
    if(t===5)assert.ok(stream(s,"engage").every(e=>e.time!==10));
    s.advance(500);assert.ok(stream(s,"hit").some(e=>e.time>30));
  }
});
test("资源于真正出招实付；未生效声明不换牌，已用槽本回合置空并在个人回合结束补齐（用光后自动普攻）",()=>{
  const s=lab({lskill:{cost:{energy:4,ammo:1}}});assert.ok(s.useSlot("a",1));assert.equal(s.useSlot("a",0),false);
  s.advance(9);assert.equal(unit(s).energy,32);s.advance(1);assert.equal(unit(s).energy,28);assert.equal(unit(s).ammo,7);
  // 出招后 slot 1 在本回合置空，绝不中途立即补牌
  assert.deepEqual(unit(s).slots,["tech",null]);assert.equal(s.useSlot("a",1),false);assert.equal(first(s,"skill").skillType,"ultimate");
  // 预约 slot 0 并推进至第二动真正出招：两槽均空后，本回合第 3 行动格只能自动普攻，直至个人回合结束（roundEnd）统一补齐！
  assert.ok(s.useSlot("a",0));
  while(unit(s).slots[0]!==null && unit(s).round===1) s.advance(10);
  assert.equal(unit(s).round,1,"Second action should still be inside round 1");
  assert.deepEqual(unit(s).slots,[null,null]);
  assert.equal(s.useSlot("a",0),false);assert.equal(s.useSlot("a",1),false);
  // 推进完成第 3 行动格（自动普攻）并结算个人回合结束 -> 两空槽自动补满！
  const skillsBeforeAuto=stream(s,"skill").length;
  while(unit(s).round===1) s.advance(10);
  assert.equal(unit(s).round,2,"Expected personal round 1 to complete into round 2");
  const thirdSkill=stream(s,"skill")[skillsBeforeAuto];
  assert.equal(thirdSkill.slot,null,"3rd action grid after spending both manual slots must auto-attack");
  assert.ok(unit(s).slots[0]!==null && unit(s).slots[1]!==null,"Empty skill slots must refill at personal roundEnd");
  const canceled=lab({lskill:{cost:{energy:4}}});canceled.useSlot("a",1);canceled.advance(9);canceled.withdraw("b");
  canceled.advance(20);assert.equal(unit(canceled).energy,32);assert.deepEqual(unit(canceled).slots,["tech","ultimate"]);
  const empty=lab({a:{energy:0},lskill:{cost:{energy:2}}});assert.equal(empty.useSlot("a",0),false);
  empty.advance(600000);assert.equal(stream(empty,"declare").length,0);
});
test("撤退物资一次性拾取、敌方纯能半收；医疗提前再部署；计划撤退保存物资",()=>{
  const s=lab({b:{hp:1,energy:9,ammo:3,canRespond:false}});s.advance(100);
  assert.ok(unit(s,"b").retreated);assert.equal(s.redeploy("b"),false);
  assert.equal(s.collect("a",0),true);assert.equal(s.collect("a",0),false);
  assert.equal(unit(s).energy,36.5);assert.equal(unit(s).ammo,11);
  assert.ok(s.treat("b"));s.advance(6930);assert.ok(s.redeploy("b",{energy:8,ammo:1}));s.advance(0);
  assert.equal(unit(s,"b").energy,8);assert.equal(s.snapshot().ended,false);
  const p=lab();p.withdraw("b");p.advance(0);p.withdraw("a");assert.equal(unit(p).energy,32);
  assert.equal(p.snapshot().drops.length,1);p.advance(5000);assert.ok(p.redeploy("a"));assert.equal(unit(p).energy,32);
});
test("自动/手动 3:2:1 区间边界、可支付候选、普通技能不耗纯能",()=>{
  for (const table of [rules.autoDraw,rules.handDraw]) {
    assert.deepEqual([0,.4999,.5,.8333,5/6,.9999].map(n=>weighted(table,()=>n)),[table[0][0],table[0][0],table[1][0],table[1][0],table[2][0],table[2][0]]);
  }
  const s=lab({a:{energy:0,ammo:0}});s.advance(100);assert.ok(first(s,"hit"));assert.equal(unit(s).energy,0);
});
test("可编程词条消耗实付、动态升阶及改写时间；VM 在加载时拒绝栈不平衡",()=>{
  const self=["get","self"];
  const s=lab({a:{statuses:{charge:2}},left:[die(7)],b:{canRespond:false},lskill:{effects:{
    start:[self,["lit","charge"],5,"SPEND_STATUS","RAISE_DICE",self,2,"SCALE_NEXT_WAIT"]}}});
  s.advance(70);assert.equal(first(s,"hit").die.level,9);assert.equal(unit(s).statuses.charge,0);
  assert.equal(unit(s).readyAt,270);
  const vm=makeVM();assert.throws(()=>vm.compile(["ADD"]),/underflow/);
  assert.throws(()=>vm.compile([true,["if",[4],[]]],1),/branches/);
  assert.throws(()=>vm.compile([5]),/results/);
  const rank={declare:1,wait:1,rank:[["get","candidate.hp"]]};
  const t=lab({actors:[actor("a","A"),actor("b","B",{hp:900}),actor("c","B",{hp:5})],tactics:{hunt:rank}});
  t.setTactic("A","hunt");t.advance(0);assert.equal(first(t,"declare").target,"c");
});
test("只改目标的纵坐标，声明读完的时刻相同，远处的目标必须走到射程内才能交锋",()=>{
  const setup=(spawn)=>lab({arena:{reach:92,sight:320},a:{spawn:[3,0]},b:{spawn,canRespond:false}});
  const nearFight=setup([4,0]),farFight=setup([4,4]);
  nearFight.advance(30);farFight.advance(30);
  assert.equal(first(nearFight,"declare").duration,first(farFight,"declare").duration);
  assert.equal(stream(nearFight,"hit").length,1);
  assert.equal(stream(farFight,"engage").length,0);assert.equal(unit(farFight).energy,32);
  const from=unit(farFight).position;farFight.advance(1200);
  assert.ok(unit(farFight).position.y>from.y+64);
  assert.ok(first(farFight,"engage").time>first(nearFight,"engage").time);
  assert.ok(first(farFight,"hit").distance<=92);
});
test("同一对手在正前方，堵住直路时绕过队友；可通行时走直线",()=>{
  function trace(blockerRow){
    const s=lab({arena:{reach:92},actors:[actor("a","A",{spawn:[2,2]}),
      actor("screen","A",{spawn:[4,blockerRow],canInitiate:false}),actor("b","B",{spawn:[8,2],canInitiate:false,canRespond:false})]});
    const paths=[],home=unit(s).position;
    while(!first(s,"hit")&&s.snapshot().time<5000){
      s.advance(16);const a=unit(s).position,b=unit(s,"screen").position;
      assert.ok(Math.abs(a.x-b.x)>=46 || Math.abs(a.y-b.y)>=44);
      paths.push(a);
    }
    assert.ok(first(s,"hit"));return {paths,home,time:first(s,"hit").time};
  }
  const clear=trace(0),blocked=trace(2);
  assert.ok(clear.paths.every(p=>p.y===clear.home.y));
  assert.ok(blocked.paths.some(p=>Math.abs(p.y-blocked.home.y)>=60));
  assert.ok(blocked.time>clear.time);
});
test("持衡读取场上的实际距离，出场序号相近的远敌不会抢走近敌",()=>{
  const s=lab({arena:{reach:92},actors:[actor("a","A",{station:0,spawn:[3,1]}),
    actor("far","B",{station:0,spawn:[12,1],canInitiate:false}),actor("near","B",{station:4,spawn:[4,2],canInitiate:false})]});
  s.advance(0);assert.equal(first(s,"declare").target,"near");
});
test("一圈友军封死接敌位时不隔人命中；撤走一个阻挡者后可沿空位接敌",()=>{
  const blockers=[[0,1],[1,0],[1,1]].map((spawn,i)=>actor("wall"+i,"A",{spawn,canInitiate:false}));
  const s=lab({arena:{reach:92},actors:[actor("a","A",{spawn:[5,2]}),...blockers,
    actor("b","B",{spawn:[0,0],canInitiate:false,canRespond:false})]});
  s.advance(3000);assert.equal(stream(s,"hit").length,0);assert.equal(unit(s,"a").remaining,3);
  s.withdraw("wall2");s.advance(4000);assert.ok(first(s,"hit"));assert.ok(first(s,"hit").time>3000);
});
test("大会战实际轨迹包含斜移和纵移，每个模拟采样中十人都遵守碰撞和位移速度",()=>{
  const s=createDemo({scenario:"grand"});let actors=s.snapshot().actors;
  const start=new Map(actors.map(a=>[a.id,a.position]));
  let diagonal=false,vertical=false;const moved=new Set();
  while(!s.snapshot().ended && s.snapshot().time<180000){
    s.advance(32);const next=s.snapshot().actors;
    for(let i=0;i<next.length;i++){
      const a=next[i],p=a.position,last=actors[i].position;
      const dx=Math.abs(p.x-last.x),dy=Math.abs(p.y-last.y);
      assert.ok(Math.hypot(dx,dy)<=8.1);
      if(dx>.5 && dy>.5)diagonal=true;
      if(dx<.01 && dy>1)vertical=true;
      if(Math.abs(p.y-start.get(a.id).y)>30)moved.add(a.id);
      for(const b of next.slice(i+1))if(!a.retreated&&!b.retreated){
        assert.ok(Math.abs(p.x-b.position.x)>=46 || Math.abs(p.y-b.position.y)>=44);
      }
    }
    actors=next;
  }
  assert.ok(s.snapshot().ended&&vertical&&diagonal);assert.ok(moved.size>=5);
});
test("大会战十人同时入场，五组各自拼点，阵线变化后允许换敌和侧击",()=>{
  const s=createDemo({scenario:"grand"});
  const actors=s.snapshot().actors;
  for(const team of ["A","B"])assert.equal(actors.filter(a=>a.team===team&&!a.retreated).length,5);
  const roster=new Map(actors.map(a=>[a.id,a]));
  const open=new Set(),participants=new Set();
  let peak=0,changed=false,flanked=false;
  s.advance(120000);
  for(const e of s.events){
    if(e.type==="engage"){
      if(e.unopposed)flanked=true;
      else{
        open.add(e.exchange);peak=Math.max(peak,open.size);
        changed ||= roster.get(e.actor).station!==roster.get(e.target).station;
      }
    }
    if(e.type==="clash"){participants.add(e.actor);participants.add(e.target);}
    if(e.type==="finish")open.delete(e.exchange);
  }
  assert.equal(peak,5);assert.equal(participants.size,10);
  assert.ok(changed&&flanked);assert.equal(stream(s,"end").length,1);
});
test("全部演示场景 × 32 个种子：完赛、事件同序、步长无关、无重复主交锋",()=>{
  for(const scenario of Object.keys(scenarios)) for(let seed=1;seed<=32;seed++) {
    const a=createDemo({scenario,seed}), b=createDemo({scenario,seed});
    const limit=180000;
    a.advance(limit);for(let t=0;t<limit;t+=375)b.advance(375);
    assert.deepEqual(a.events,b.events);assert.deepEqual(a.snapshot(),b.snapshot());assert.ok(a.snapshot().ended);
    const active=new Map(),retired=new Set();
    for(const e of a.events) {
      if(["engage","clash","hit"].includes(e.type)){
        near(e.distance,Math.hypot(e.position.x-e.targetPosition.x,e.position.y-e.targetPosition.y));
        assert.ok(e.distance<=e.reach,scenario+" "+seed+" "+e.type);
      }
      if(e.type==="skill") {assert.ok(!active.has(e.actor));active.set(e.actor,e.exchange);}
      if(e.type==="finish"||e.type==="retreat")active.delete(e.actor);
      if(e.type==="retreat")retired.add(e.actor);
      if(e.type==="hit") {assert.ok(!retired.has(e.actor)&&!retired.has(e.target));assert.ok(Number.isFinite(e.damage)&&e.damage>=0);}
    }
    assert.equal(active.size,0);
  }
});

test("声明前必须进入感知范围，沿二维路线索敌，到接触距离才配对",()=>{
  const s=lab({arena:{reach:92,sight:128},a:{spawn:[0,0]},b:{spawn:[6,3],canRespond:false}});
  s.advance(120);
  assert.equal(stream(s,"declare").length,0);assert.equal(unit(s).inCombat,false);
  const p=unit(s).position;assert.ok(p.x>124||p.y>122);
  let separation=Infinity;
  for(let i=0;i<3000&&!first(s,"declare");i++){
    s.advance(1);const a=unit(s).position,b=unit(s,"b").position;separation=Math.hypot(a.x-b.x,a.y-b.y);
  }
  assert.ok(first(s,"declare"));assert.ok(separation<=128&&separation>92);
  s.advance(1000);assert.ok(first(s,"hit").distance<=92);
});

test("同一时刻五人抢一目标的自由五对五，敌方用新声明拉回刚脱战的角色",()=>{
  const sides=[[[1,1],[2,0],[2,2],[1,3],[3,4]],[[4,2],[10,0],[11,1],[10,3],[12,4]]];
  const actors=sides.flatMap((cells,t)=>cells.map((spawn,i)=>({id:"AB"[t]+(i+1),team:"AB"[t],kit:["edge","needle","ram"][(i+t)%3],spawn})));
  const s=createBattle({actors});s.advance(2000);
  assert.deepEqual(stream(s,"declare").filter(e=>e.time===0&&e.target==="B1").map(e=>e.actor),["A1","A2","A3","A4","A5"]);
  const grouped=stream(s,"engage").filter(e=>e.target==="B1");
  assert.deepEqual(grouped.map(e=>[e.actor,e.unopposed]),[["A3",false],["A5",true],["A1",true],["A2",true],["A4",true]]);
  assert.equal(unit(s,"B1").exchange,grouped[0].exchange);
  s.advance(41547-2000);
  assert.equal(unit(s,"A5").inCombat,false);assert.equal(unit(s,"A5").retreated,false);
  const before=unit(s,"A5");assert.equal(s.snapshot().ended,false);
  s.advance(18);
  const incoming=stream(s,"reengage").find(e=>e.actor==="A5"&&e.time===41565);
  assert.deepEqual([incoming.target,incoming.direction],["B4","incoming"]);
  assert.ok(!stream(s,"declare").some(e=>e.actor==="A5"&&e.time===incoming.time));
  const after=unit(s,"A5");assert.equal(after.inCombat,true);assert.equal(after.encounters,before.encounters+1);
  for(const k of ["hp","remaining","ammo","energy","round"])assert.equal(after[k],before[k]);
  near(after.balance,Math.min(before.maxBalance,before.balance+18*rules.restBalancePerSecond/1000));
  s.advance(15000);
  for(const x of grouped.slice(1)){
    assert.ok(!stream(s,"clash").some(e=>e.exchange===x.exchange));assert.ok(stream(s,"hit").some(e=>e.exchange===x.exchange));
  }
  assert.ok(stream(s,"hit").some(e=>e.time>incoming.time&&(e.actor==="A5"||e.target==="A5")));
  const replay=createBattle({actors});replay.advance(56565);assert.deepEqual(s.events,replay.events);
  assert.equal(first(s,"end").time,53183);
});

function localEncounter(secondArrival,balance=35){
  const actors=[actor("a1","A",{spawn:[0,0]}),actor("a2","A",{spawn:[2,0],initialWait:secondArrival}),
    actor("b1","B",{spawn:[1,0],canInitiate:false,canRespond:false,balance}),
    ...[0,2,4].map((row,i)=>actor("ax"+i,"A",{spawn:[10,row]})),
    ...[0,1,2,4].map((row,i)=>actor("bx"+i,"B",{spawn:[12,row]}))];
  const s=lab({actors,arena:{reach:92,sight:128},rules:{disengageMs:75,restDelayMs:100}});
  s.advance(31);assert.ok(stream(s,"hit").some(e=>e.target==="b1"));s.withdraw("a1");s.advance(0);
  return s;
}
test("个人脱战只看本人的关系，到期休整恢复，敌人重新声明即停止恢复",()=>{
  const s=localEncounter(350),damaged=unit(s,"b1").balance;
  s.advance(74);assert.equal(unit(s,"b1").inCombat,true);s.advance(1);
  assert.ok(!s.snapshot().ended&&stream(s,"disengage").some(e=>e.actor==="b1"&&e.time===106));
  s.advance(100);near(unit(s,"b1").balance,damaged+3.6);
  s.advance(100);near(unit(s,"b1").balance,damaged+7.2);
  s.advance(44);const pulled=unit(s,"b1");near(pulled.balance,damaged+.244*36);
  assert.equal(pulled.inCombat,true);assert.equal(pulled.retreated,false);
  s.advance(29);near(unit(s,"b1").balance,pulled.balance);s.advance(1);
  assert.ok(unit(s,"b1").balance<pulled.balance);
});
test("静默窗口内再来敌人撤销旧计时；主拼点中断时，仍在出刀的侧击者保持接敌",()=>{
  const s=localEncounter(90);s.advance(82);
  assert.equal(unit(s,"b1").encounters,1);assert.equal(unit(s,"b1").inCombat,true);
  assert.ok(!stream(s,"disengage").some(e=>e.actor==="b1"));
  const t=lab({actors:[actor("a1","A"),actor("a2","A"),actor("b","B",{canInitiate:false})],
    left:[fixed(5),fixed(5)],rules:{disengageMs:20}});
  t.advance(31);t.withdraw("a1");t.advance(60);
  assert.equal(unit(t,"b").exchange,null);assert.equal(unit(t,"b").inCombat,true);
  t.advance(38);assert.equal(stream(t,"disengage").length,0);
  t.advance(1);assert.equal(stream(t,"disengage").find(e=>e.actor==="b").time,130);
});
test("修改迟到声明的 Pipeline 就能关闭侧击；同一台 VM 保留主拼点并发出逐指令轨迹",()=>{
  const actors=[actor("a1","A"),actor("a2","A"),actor("b","B",{canInitiate:false})];
  const trace=[];const original=lab({actors}),changed=lab({actors,
    pipelines:{lateDeclaration:[["goto","cancelDeclaration"]]},onTrace:t=>trace.push(t)});
  original.advance(80);changed.advance(80);
  assert.ok(stream(original,"hit").some(e=>e.actor==="a2"));
  assert.deepEqual(stream(changed,"engage").map(e=>[e.actor,e.unopposed]),[["a1",false]]);
  assert.ok(first(changed,"clash"));assert.equal(unit(changed,"a2").energy,32);
  for(const [stage,op] of [["considerOpponent","RANK_TARGET"],["mature","TRY_PAIR"],["cancelDeclaration","CLEAR_DECL"],["strike","ROLL_HIT"]]){
    assert.ok(trace.some(t=>t.stage===stage&&t.op===op&&Number.isInteger(t.pc)));
  }
});
test("跨 WAIT 保留调用栈、操作数和局部回执，各个 FORK 独立继续",()=>{
  const waits=[],received=[],vm=makeVM({SAVE:{take:1,gives:0,run:(_,v)=>received.push(v)}});
  const start=vm.link({
    main:[7,["set","value"],["fork","child"],["call","sub"],["get","value"],"SAVE"],
    child:[99,["set","value"],1,["wait"],["get","value"],"SAVE"],
    sub:[40,2,["wait"],2,"ADD",["set","value"]]
  },(delay,resume)=>waits.push([delay,resume]));
  start("main",{});assert.deepEqual(received,[]);assert.deepEqual(waits.map(w=>w[0]),[1,2]);
  for(const [,resume] of waits)resume();assert.deepEqual(received,[99,42]);
  assert.throws(()=>vm.link({main:[["goto","missing"]]},()=>{}),/Unknown pipeline/);
  assert.throws(()=>vm.link({main:[1,["goto","child"],"SAVE"],child:[]},()=>{}),/live operands/);
});

test("平衡从脱战开始恢复，震击倍率锁只在同一次休整持续满时长时释放",()=>{
  const early=localEncounter(200,1);
  early.advance(168);assert.ok(unit(early,"b1").balance>0&&unit(early,"b1").shockLocked);
  early.advance(1);assert.ok(unit(early,"b1").inCombat);
  early.advance(7);assert.ok(unit(early,"b1").shockLocked);
  const late=localEncounter(250,1);late.advance(174);assert.equal(unit(late,"b1").shockLocked,true);
  late.advance(1);assert.equal(unit(late,"b1").shockLocked,false);assert.equal(unit(late,"b1").inCombat,false);
  late.advance(44);assert.ok(unit(late,"b1").inCombat);assert.equal(unit(late,"b1").shockLocked,false);
});
test("同一份迟到声明，在主交锋收招前到期变侧击，收招后到期拉入被动拼点",()=>{
  for(const at of [99,101]){
    const actors=[actor("a1","A"),actor("a2","A",{speed:10/at}),actor("b","B",{canInitiate:false})];
    const s=lab({actors});s.advance(at);
    const incoming=stream(s,"engage").find(e=>e.actor==="a2");
    assert.equal(first(s,"declare").time,0);assert.equal(incoming.time,at);
    assert.equal(incoming.unopposed,at<100);assert.equal(incoming.passive,at>100);
    assert.equal(unit(s,"b").exchange,at>100?incoming.exchange:first(s,"engage").exchange);
  }
});

test("修正1：redeploy 显式重置 shockLocked（医疗加速小于 2400ms 返场不残留 0.5x 锁）",()=>{
  const s=lab({a:{balance:0},b:{canRespond:false},rules:{redeployMs:4000,medicalMs:3000,restDelayMs:2400}});
  assert.equal(unit(s,"a").shockLocked,true);
  assert.equal(s.withdraw("a"),true);
  assert.equal(s.treat("a"),true);
  s.advance(1000);
  assert.equal(s.redeploy("a"),true);
  assert.equal(unit(s,"a").shockLocked,false);
  s.advance(100);
  const h=first(s,"hit");
  assert.ok(h);
  near(h.shock,h.roll*2.5);
  s.advance(2500);
  assert.equal(unit(s,"a").shockLocked,false);
});

test("修正2：裂伤 wound 仅对骰子攻击命中伤害生效，burn/bleed/tremor burst 均不触发 wound",()=>{
  // burn + bleed 均不触发自身的 wound
  const dot=lab({
    left:[fixed(1)],
    a:{capacity:1,statuses:{burn:5,bleed:5,wound:4}},
    b:{canRespond:false,canInitiate:false}
  });
  dot.advance(100);
  // bleed(5% of 1000 = 50) + burn(5% of 1000 = 50) = 100, 不触发 wound
  assert.equal(unit(dot,"a").hp,900);
  assert.equal(unit(dot,"a").pendingDecay.wound,undefined);
  assert.equal(unit(dot,"a").statuses.wound,4);

  // tremor burst 溢出转血伤不触发 wound；仅 0 伤骰子命中 + burst 时完全不触发 wound
  const burstEffects={effects:{hit:[["get","other"],"BURST"]}};
  const zeroHitBurst=lab({
    left:[die(1,-1,{min:1,max:1})],
    b:{canRespond:false,balance:10,statuses:{tremor:4,wound:3}},
    lskill:burstEffects
  });
  zeroHitBurst.advance(30);
  near(first(zeroHitBurst,"burst").overflow,10);
  near(unit(zeroHitBurst,"b").hp,990);
  assert.equal(unit(zeroHitBurst,"b").pendingDecay.wound,undefined);

  // 骰子命中造成血量伤害(>0)触发一次 wound，后续 burst 溢出不二次触发 wound
  const hitPlusBurst=lab({
    left:[fixed(1)],
    b:{canRespond:false,balance:10,statuses:{tremor:4,wound:3}},
    lskill:burstEffects
  });
  hitPlusBurst.advance(30);
  near(unit(hitPlusBurst,"b").hp,1000-1-30-12.5);
  assert.equal(unit(hitPlusBurst,"b").pendingDecay.wound,3);
});

test("修正3：drops 携带空间坐标且 collect 校验 pickupReach（超距拒拾，近距可拾）",()=>{
  const s=lab({
    arena:{reach:92,pickupReach:120},
    actors:[
      actor("a","A",{spawn:[0,0],canInitiate:false}),
      actor("c","A",{spawn:[5,0],canInitiate:false}),
      actor("b","B",{spawn:[6,0],energy:9,ammo:3,canInitiate:false,canRespond:false})
    ]
  });
  assert.equal(s.withdraw("b"),true);
  const drop=s.snapshot().drops[0];
  assert.ok(drop.position && Number.isFinite(drop.position.x) && Number.isFinite(drop.position.y));
  assert.equal(drop.x,124+6*64);
  assert.equal(drop.y,122);
  // a 距离 6*64 = 384 > pickupReach(120)，拒拾
  assert.equal(s.collect("a",0),false);
  assert.equal(s.snapshot().drops[0].collected,false);
  assert.equal(unit(s,"a").energy,32);
  // c 距离 1*64 = 64 <= pickupReach(120)，成功拾取
  assert.equal(s.collect("c",0),true);
  assert.equal(s.snapshot().drops[0].collected,true);
  assert.equal(unit(s,"c").energy,36.5);
  assert.equal(unit(s,"c").ammo,11);
});

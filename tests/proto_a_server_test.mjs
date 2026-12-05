import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createServer } from '../server/index.js';
import { createWorldSim } from '../server/worldSim.js';

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const inbox = [];
    const waiters = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      if (waiters.length > 0) {
        for (let i = 0; i < waiters.length; i++) {
          const w = waiters[i];
          if (w.predicate(msg)) {
            waiters.splice(i, 1);
            clearTimeout(w.timer);
            w.resolve(msg);
            return;
          }
        }
      }
      inbox.push(msg);
    });

    ws.once('open', () => {
      resolve({
        ws,
        send(obj) {
          ws.send(JSON.stringify(obj));
        },
        waitFor(predicate, timeoutMs = 4000) {
          const idx = inbox.findIndex(predicate);
          if (idx !== -1) {
            return Promise.resolve(inbox.splice(idx, 1)[0]);
          }
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              const wi = waiters.findIndex((w) => w.resolve === res);
              if (wi !== -1) waiters.splice(wi, 1);
              rej(new Error(`Timed out waiting for WS message (${timeoutMs}ms)`));
            }, timeoutMs);
            waiters.push({ predicate, resolve: res, reject: rej, timer });
          });
        },
        drain() {
          return inbox.splice(0, inbox.length);
        },
        close() {
          return new Promise((res) => {
            if (ws.readyState === WebSocket.CLOSED) return res();
            ws.once('close', () => res());
            ws.close();
          });
        },
      });
    });

    ws.once('error', reject);
  });
}

test('HTTP 静态路由、MIME 类型与 /api/health 检查', async () => {
  const srv = createServer({ port: 0, tickMs: 15, simStepMs: 50 });
  const addr = await srv.start();
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    const resRoot = await fetch(`${base}/`);
    assert.equal(resRoot.status, 200);
    assert.match(resRoot.headers.get('content-type') || '', /text\/html/);

    const resThree = await fetch(`${base}/vendor/three/three.module.js`);
    assert.equal(resThree.status, 200);
    assert.match(resThree.headers.get('content-type') || '', /text\/javascript/);

    const resSpec = await fetch(`${base}/shared/spec.js`);
    assert.equal(resSpec.status, 200);
    assert.match(resSpec.headers.get('content-type') || '', /text\/javascript/);

    const resCss = await fetch(`${base}/proto-a/proto-a.css`);
    assert.equal(resCss.status, 200);
    assert.match(resCss.headers.get('content-type') || '', /text\/css/);

    for (const jsRoute of [
      '/proto-a/main.js',
      '/proto-a/worldRenderer.js',
      '/proto-a/clashOverlay.js',
      '/proto-a/hudLayer.js',
      '/proto-a/netClient.js',
      '/models/index.js',
    ]) {
      const r = await fetch(`${base}${jsRoute}`);
      assert.equal(r.status, 200, `Expected 200 for ${jsRoute}`);
      assert.match(r.headers.get('content-type') || '', /text\/javascript/, `Expected JS MIME for ${jsRoute}`);
    }

    const resHealth = await fetch(`${base}/api/health`);
    assert.equal(resHealth.status, 200);
    const health = await resHealth.json();
    assert.equal(health.ok, true);
    assert.equal(typeof health.clients, 'number');
    assert.equal(health.agents, 10);
    assert.equal(typeof health.tick, 'number');
    assert.equal(typeof health.timeOfDay, 'number');
  } finally {
    await srv.close();
  }
});

test('多人联机（f1/f2/f3 动态接入）、冻结协议字段、越权拦截、战技拼点与掉线释放', async () => {
  const srv = createServer({ port: 0, tickMs: 12, simStepMs: 50 });
  const addr = await srv.start();
  const wsBase = `ws://127.0.0.1:${addr.port}/ws`;

  let c1;
  let c2;
  let c3;
  try {
    c1 = await connectWs(`${wsBase}?room=main&name=Alice`);
    const w1 = await c1.waitFor((m) => m.type === 'welcome');
    assert.equal(w1.factionId, 'f1');
    assert.equal(w1.roomId, 'main');
    assert.ok(w1.clientId);
    assert.ok(Array.isArray(w1.factions) && w1.factions.length === 4);

    c2 = await connectWs(`${wsBase}?room=main&name=Bob`);
    const w2 = await c2.waitFor((m) => m.type === 'welcome');
    assert.equal(w2.factionId, 'f2');

    // 第 3 位真实玩家连入同一房间，自动认领 f3 并动态部署 5 名代理人进同一 3D 城市
    c3 = await connectWs(`${wsBase}?room=main&name=Charlie`);
    const w3 = await c3.waitFor((m) => m.type === 'welcome');
    assert.equal(w3.factionId, 'f3');

    const s3 = await c1.waitFor((m) => m.type === 'state' && m.snapshot.agents.length === 15);
    const snap = s3.snapshot;

    // 校验完整冻结 snapshot schema
    assert.equal(snap.roomId, 'main');
    assert.equal(snap.players.length, 3);
    assert.equal(snap.buildings.length, 24);
    for (const b of snap.buildings) {
      assert.ok(b.id && b.name && b.zone);
      assert.equal(typeof b.floors, 'number');
      assert.ok(Array.isArray(b.facilities));
    }

    const f3Agents = snap.agents.filter((a) => a.factionId === 'f3');
    assert.equal(f3Agents.length, 5);
    const sample = snap.agents[0];
    for (const key of [
      'id', 'name', 'archetypeId', 'weaponName', 'weaponType', 'factionId', 'team',
      'x', 'y', 'z', 'heading', 'floorIndex', 'buildingId',
      'inCombat', 'alive', 'deployed', 'retreated', 'redeployRemainingMs', 'redeployTotalMs',
      'animState', 'expression', 'hp', 'maxHp', 'balance', 'maxBalance', 'staggered', 'shockLocked',
      'pureEnergy', 'maxPureEnergy', 'ammo', 'maxAmmo', 'preparedRemainingMs', 'guarding',
      'actionRemaining', 'actionCapacity', 'statuses', 'hand', 'nextSkill',
      'activeExchangeId', 'targetAgentId',
    ]) {
      assert.ok(Object.hasOwn(sample, key), `Missing snapshot agent key: ${key}`);
    }
    for (const st of ['burn', 'bleed', 'wound', 'hope', 'despair', 'tremor', 'poise', 'charge']) {
      assert.ok(Object.hasOwn(sample.statuses, st), `Missing status key: ${st}`);
    }
    assert.equal(sample.hand.length, 2);
    assert.equal(sample.nextSkill.slot, 'next');

    // 严防越权：c1(f1) 试图操控 f2 代理人或伪造 factionId 必须被拦截
    const f2Agent = snap.agents.find((a) => a.factionId === 'f2');
    c1.drain();
    c1.send({ type: 'useSlot', agentId: f2Agent.id, slot: 0 });
    const errReject = await c1.waitFor((m) => m.type === 'error');
    assert.equal(errReject.code, 'REJECTED');

    c1.send({ type: 'castOperation', factionId: 'f2', cardType: 'prepare', agentIds: [f2Agent.id] });
    const errForbid = await c1.waitFor((m) => m.type === 'error');
    assert.equal(errForbid.code, 'FORBIDDEN');

    // 掉线优雅释放阵营：c3 断开后，f3 回归 AI 接管，在线玩家表剩 2 人
    await c3.close();
    c3 = null;
    const afterLeave = await c1.waitFor(
      (m) => m.type === 'state' && m.snapshot.players.length === 2,
    );
    const f3Info = afterLeave.snapshot.factions.find((f) => f.id === 'f3');
    assert.equal(f3Info.isAi, true);

    // 测试 Operations Cards: 切到 city 模式让 f1 代理人处于非交战状态再测试 行动/战备/守御/撤退
    c1.send({ type: 'triggerSkirmish', mode: 'city' });
    const cityState = await c1.waitFor(
      (m) => m.type === 'state' && m.snapshot.agents.length === 10 && m.snapshot.agents.every((a) => !a.inCombat),
    );
    const f1Agents = cityState.snapshot.agents.filter((a) => a.factionId === 'f1');
    const runner = f1Agents[0];
    const prepAgent = f1Agents[1];
    const guardAgent = f1Agents[2];
    const retreatAgent = f1Agents[3];
    const startX = runner.x;

    c1.send({
      type: 'castOperation',
      cardType: 'move',
      agentIds: [runner.id],
      target: { buildingId: 'b_central_spire', floorIndex: 3, roomIdx: 0 },
    });
    c1.send({ type: 'castOperation', cardType: 'prepare', agentIds: [prepAgent.id] });
    c1.send({ type: 'castOperation', cardType: 'guard', agentIds: [guardAgent.id] });
    c1.send({ type: 'castOperation', cardType: 'retreat', agentIds: [retreatAgent.id] });

    const opsState = await c1.waitFor((m) => {
      if (m.type !== 'state') return false;
      const r = m.snapshot.agents.find((a) => a.id === runner.id);
      const p = m.snapshot.agents.find((a) => a.id === prepAgent.id);
      const g = m.snapshot.agents.find((a) => a.id === guardAgent.id);
      const ret = m.snapshot.agents.find((a) => a.id === retreatAgent.id);
      return r && Math.hypot(r.x - startX, r.z - runner.z) > 0.5
        && p?.preparedRemainingMs > 10000
        && g?.guarding === true
        && ret?.retreated === true;
    });

    const retreatedSnap = opsState.snapshot.agents.find((a) => a.id === retreatAgent.id);
    // 撤退卡：零纯能/弹药损失 + 冷却减半 (<= 9000ms)
    assert.equal(retreatedSnap.pureEnergy, retreatedSnap.maxPureEnergy);
    assert.ok(retreatedSnap.redeployRemainingMs > 0 && retreatedSnap.redeployRemainingMs <= 9500);

    // 一键切回 5v5 中心广场会战，下达 Q/E 战技与战术模式，收集真实 clash / hit / dmgType / 状态事件
    c1.send({ type: 'triggerSkirmish', mode: '5v5' });
    c1.send({ type: 'setTactic', tactic: 'press' });
    c2.send({ type: 'setTactic', tactic: 'hold' });

    const fresh5v5 = await c1.waitFor(
      (m) => m.type === 'state' && m.snapshot.agents.every((a) => !a.retreated && a.hp === a.maxHp),
    );
    for (const a of fresh5v5.snapshot.agents.filter((x) => x.factionId === 'f1')) {
      c1.send({ type: 'useSlot', agentId: a.id, slot: 0 });
    }
    for (const a of fresh5v5.snapshot.agents.filter((x) => x.factionId === 'f2')) {
      c2.send({ type: 'useSlot', agentId: a.id, slotIndex: 1 });
    }
    c1.send({ type: 'toggleFactionAi', factionId: 'f4' });
    const f4AiState = await c1.waitFor(
      (m) => m.type === 'state' && m.snapshot.factions.find((f) => f.id === 'f4')?.isAi === true,
    );
    assert.equal(f4AiState.snapshot.factions.find((f) => f.id === 'f4').deployed, true);

    const collectedEvents = [];
    let sawLiveExchange = false;
    await c1.waitFor((m) => {
      if (m.type !== 'state') return false;
      collectedEvents.push(...m.events);
      if (m.snapshot.exchanges.length > 0) {
        const ex = m.snapshot.exchanges[0];
        if (ex.attackerSkill?.dice?.length > 0 && typeof ex.attackerSkill.dice[0].rangeMax === 'number') {
          sawLiveExchange = true;
        }
      }
      const hasClash = collectedEvents.some((e) => e.type === 'clash' && Array.isArray(e.attackerRolls));
      const hasHit = collectedEvents.some((e) => e.type === 'hit' && ['slash', 'pierce', 'blunt'].includes(e.dmgType));
      return hasClash && hasHit && sawLiveExchange;
    }, 6000);

    const hitEv = collectedEvents.find((e) => e.type === 'hit');
    assert.ok(Number.isFinite(hitEv.damage) && Number.isFinite(hitEv.shock));
    assert.ok(typeof hitEv.effectText === 'string' && hitEv.effectText.length > 0);
  } finally {
    if (c3) await c3.close();
    if (c2) await c2.close();
    if (c1) await c1.close();
    await srv.close();
  }
});

test('多房间隔离互不串状态，且掉落物携带 3D 坐标与距离拾取校验', async () => {
  const srv = createServer({ port: 0, tickMs: 15, simStepMs: 50 });
  const addr = await srv.start();
  const wsBase = `ws://127.0.0.1:${addr.port}/ws`;

  let ca;
  let cb;
  try {
    ca = await connectWs(`${wsBase}?room=alpha`);
    cb = await connectWs(`${wsBase}?room=beta`);
    await ca.waitFor((m) => m.type === 'welcome');
    await cb.waitFor((m) => m.type === 'welcome');

    ca.send({ type: 'setTimeOfDay', hour: 22.5 });
    ca.send({ type: 'togglePause', paused: true });

    const sa = await ca.waitFor((m) => m.type === 'state' && m.snapshot.paused === true);
    assert.equal(sa.snapshot.roomId, 'alpha');
    assert.ok(Math.abs(sa.snapshot.timeOfDay - 22.5) < 0.2);

    const sb = await cb.waitFor((m) => m.type === 'state' && m.snapshot.tick >= 3);
    assert.equal(sb.snapshot.roomId, 'beta');
    assert.equal(sb.snapshot.paused, false);
    assert.ok(sb.snapshot.timeOfDay < 20);
  } finally {
    if (cb) await cb.close();
    if (ca) await ca.close();
    await srv.close();
  }

  // 直接校验 worldSim 掉落物 3D 空间化 + pickupReach 超距拒绝/近距允许
  const sim = createWorldSim({ roomId: 'drop_check', mode: '5v5' });
  for (let i = 0; i < 400; i++) {
    sim.step(50);
    const snap = sim.getSnapshot();
    if (snap.drops.length > 0) {
      const drop = snap.drops[0];
      assert.ok(Number.isFinite(drop.x) && Number.isFinite(drop.y) && Number.isFinite(drop.z));
      assert.equal(typeof drop.floorIndex, 'number');

      const farAgent = snap.agents.find(
        (a) => a.alive && Math.hypot(a.x - drop.x, a.y - drop.y, a.z - drop.z) > 4.5,
      );
      if (farAgent) {
        const res = sim.collectDrop(farAgent.factionId, farAgent.id, drop.id);
        assert.equal(res.ok, false);
      }
      return;
    }
  }
  assert.fail('Expected at least one drop to spawn during 20s of 5v5 combat');
});

test('12–18 分钟赛局节奏、三阶段升级、无过早团灭 Bug、8 栋建筑 45s 控场倒计时与 rematch 重开', () => {
  const sim = createWorldSim({ roomId: 'pacing_check', seed: 1024 });
  const snap0 = sim.getSnapshot();

  // 默认模式应为 city，目标积分 1000，Phase 1
  assert.equal(snap0.mode, 'city');
  assert.equal(snap0.matchState.status, 'playing');
  assert.equal(snap0.matchState.targetScore, 1000);
  assert.equal(snap0.matchState.phase, 1);
  assert.equal(snap0.matchState.phaseLabel, '早期扩张');
  assert.equal(snap0.matchState.phaseMultiplier, 1.0);
  assert.equal(snap0.matchState.dominanceRemainSec, null);

  // 校验建筑 scoreRate 梯度（HQ=0.5, 标准=1.0, 中心高价值塔楼=2.4）与物理 facilityKind
  const hqW = snap0.buildings.find((b) => b.id === 'b_suburb_hq_w');
  const spire = snap0.buildings.find((b) => b.id === 'b_central_spire');
  const workshop = snap0.buildings.find((b) => b.id === 'b_workshop_main');
  const blackmarket = snap0.buildings.find((b) => b.id === 'b_blackmarket_hub');
  const shopN = snap0.buildings.find((b) => b.id === 'b_suburb_shop_n');
  const training = snap0.buildings.find((b) => b.id === 'b_training_dojo');
  assert.equal(hqW.scoreRate, 0.5);
  assert.equal(spire.scoreRate, 2.4);
  assert.equal(workshop.scoreRate, 1.0);
  assert.equal(hqW.facilityKind, 'clinic');
  assert.equal(spire.facilityKind, 'control');
  assert.equal(workshop.facilityKind, 'workshop');
  assert.equal(blackmarket.facilityKind, 'blackmarket');
  assert.equal(shopN.facilityKind, 'shop');
  assert.equal(training.facilityKind, 'training');
  assert.ok(Array.isArray(workshop.presentFactions));

  // 关闭 AI 并令 f1 全部 5 名代理人同时计划撤退：绝不可触发过早团灭胜利！
  sim.setFactionAi('f1', false);
  sim.setFactionAi('f2', false);
  const f1Ids = snap0.agents.filter((a) => a.factionId === 'f1').map((a) => a.id);
  const retRes = sim.castOperation('f1', { cardType: 'retreat', agentIds: f1Ids });
  assert.equal(retRes.ok, true);
  assert.equal(retRes.applied, 5);

  for (let i = 0; i < 40; i++) sim.step(50); // 2s with all f1 agents retreated
  const afterAllRetreat = sim.getSnapshot();
  assert.equal(afterAllRetreat.matchState.status, 'playing', 'All-retreated squad must NOT prematurely end the match');
  assert.equal(afterAllRetreat.factions.find((f) => f.id === 'f1').activeAgents, 0);

  // 等待计划撤退 8s 完成（含 HQ 医疗加速），再部署恢复满编
  for (let i = 0; i < 160; i++) sim.step(50);
  for (const id of f1Ids) sim.redeploy('f1', id);
  const afterRedeploy = sim.getSnapshot();
  assert.equal(afterRedeploy.factions.find((f) => f.id === 'f1').activeAgents, 5);

  // 验证 3 阶段时间推进（Phase 1 -> Phase 2 @ 240s -> Phase 3 @ 600s）
  // 使用大步长快速推进至 Phase 2（245s）和 Phase 3（605s）
  const phaseSim = createWorldSim({ roomId: 'phase_check', seed: 2026, mode: 'city' });
  phaseSim.setFactionAi('f1', false);
  phaseSim.setFactionAi('f2', false);
  // 防止过早积分达 1000 前检查阶段，f1 初始 3 栋 (2.5/2s = 1.25/s)：240s 时约 300 分，600s 时约 907 分 (< 1000!)
  for (let i = 0; i < 245; i++) phaseSim.step(1000);
  const p2Snap = phaseSim.getSnapshot();
  assert.equal(p2Snap.matchState.status, 'playing');
  assert.equal(p2Snap.matchState.phase, 2);
  assert.equal(p2Snap.matchState.phaseLabel, '中期构筑');
  assert.equal(p2Snap.matchState.phaseMultiplier, 1.35);

  for (let i = 0; i < 360; i++) phaseSim.step(1000); // total 605s
  const p3Snap = phaseSim.getSnapshot();
  assert.equal(p3Snap.matchState.phase, 3);
  assert.equal(p3Snap.matchState.phaseLabel, '后期决战');
  assert.equal(p3Snap.matchState.phaseMultiplier, 1.8);

  // 验证 8 栋建筑 45s 控场倒计时 + 获胜 + rematch 随机新种子重开
  const domSim = createWorldSim({ roomId: 'dom_check', seed: 777, mode: 'city', autoRedeploy: false });
  domSim.setFactionAi('f1', false);
  domSim.setFactionAi('f2', false);
  // 令 f2 全员暂撤退以便纯测 f1 占领 5 栋建筑达到 8 栋触发 45s 控场倒计时
  const domF2Ids = domSim.getSnapshot().agents.filter((a) => a.factionId === 'f2').map((a) => a.id);
  domSim.castOperation('f2', { cardType: 'retreat', agentIds: domF2Ids });
  // 让 f1 占领 5 栋中立建筑（初始 3 栋 + 5 栋 = 8 栋）
  const captureTargets = [
    { buildingId: 'b_suburb_shop_n', floorIndex: 0, roomIdx: 0 },
    { buildingId: 'b_suburb_shop_s', floorIndex: 0, roomIdx: 0 },
    { buildingId: 'b_workshop_main', floorIndex: 2, roomIdx: 0 },
    { buildingId: 'b_blackmarket_hub', floorIndex: 2, roomIdx: 0 },
    { buildingId: 'b_central_spire', floorIndex: 3, roomIdx: 0 },
  ];
  const domAgents = domSim.getSnapshot().agents.filter((a) => a.factionId === 'f1');
  for (let idx = 0; idx < captureTargets.length; idx++) {
    // 等待行动卡冷却结束后逐一派往 5 栋建筑
    for (let w = 0; w < 35; w++) domSim.step(50);
    domSim.castOperation('f1', {
      cardType: 'move',
      agentIds: [domAgents[idx].id],
      target: captureTargets[idx],
    });
  }
  // 推进足够时间让 5 名代理人各自抵达并完成占领（~35s）
  let sawDominanceCountdown = false;
  let domWon = false;
  for (let i = 0; i < 3600; i++) {
    domSim.step(50);
    const ms = domSim.getSnapshot().matchState;
    if (ms.dominanceFactionId === 'f1' && ms.dominanceRemainSec !== null && ms.dominanceRemainSec > 0) {
      sawDominanceCountdown = true;
    }
    if (ms.status === 'victory' && ms.winnerFactionId === 'f1') {
      domWon = true;
      break;
    }
  }
  assert.equal(sawDominanceCountdown, true, 'Expected 45s dominance countdown after owning >= 8 buildings');
  assert.equal(domWon, true, 'Expected victory after holding >= 8 buildings for 45s');

  // rematch 重开并生成全新种子
  const rematchRes = domSim.rematch({ mode: 'city' });
  assert.equal(rematchRes.ok, true);
  assert.notEqual(rematchRes.seed, 777);
  const freshSnap = domSim.getSnapshot();
  assert.equal(freshSnap.matchState.status, 'playing');
  assert.equal(freshSnap.matchState.winnerFactionId, null);
  assert.equal(freshSnap.matchState.seed, rematchRes.seed);
  assert.equal(freshSnap.factions.find((f) => f.id === 'f1').score, 0);
});

test('四大设施交互、随机轮换货架与刷新、全部 6 枚光点芯片真实改写 VM 技能、扩编至 8+ 代理人', () => {
  const sim = createWorldSim({ roomId: 'fac_check', seed: 5150, mode: 'city' });
  sim.setFactionAi('f1', false);
  sim.setFactionAi('f2', false);

  // 推进经济积累资金与纯能（~260s 进入 Phase 2 解锁高阶芯片 chip_charge/chip_shred，资金充裕）
  for (let i = 0; i < 260; i++) sim.step(1000);

  let snap = sim.getSnapshot();
  let f1 = snap.factions.find((f) => f.id === 'f1');
  assert.ok(f1.credits >= 2000, `Expected accumulated credits >= 2000, got ${f1.credits}`);
  assert.equal(f1.rerollCost, 40);

  // 校验 4 大设施均有动态货架（Phase 1 为 3-4 项，Phase 2/3 工坊解锁高阶芯片扩展至 5 项），并校验据点直购 vs 远程调拨 +25%
  for (const facId of ['blackmarket', 'workshop', 'shop', 'training']) {
    const offers = f1.facilityOffers[facId];
    assert.ok(Array.isArray(offers) && offers.length >= 3 && offers.length <= 5, `Facility ${facId} should have 3-5 offers, got ${offers.length}`);
    for (const o of offers) {
      assert.ok(o.id && o.actionId && o.name && o.desc && o.tag && o.discountTag && o.effect);
      assert.equal(typeof o.costFunds, 'number');
      assert.equal(typeof o.stock, 'number');
    }
  }
  // f1 拥有 HQ（含 workshop & training）和 training_dojo，因此 workshop/training 是据点直购，blackmarket/shop 是远程调拨 +25%
  assert.equal(f1.facilityOffers.workshop[0].discountTag, '据点直购');
  assert.equal(f1.facilityOffers.training[0].discountTag, '据点直购');
  // 设回正午白天检查远程调拨 +25%
  sim.setTimeOfDay(12.0);
  snap = sim.getSnapshot();
  f1 = snap.factions.find((f) => f.id === 'f1');
  assert.equal(f1.facilityOffers.blackmarket[0].discountTag, '远程调拨 +25%');

  // 1. 黑市：购买纯能 + 违禁超频 + 雇佣代理人扩编（突破 5 人直达 8+ 人）
  assert.equal(sim.useFacility('f1', 'blackmarket', 'buy_energy').ok, true);
  assert.equal(sim.useFacility('f1', 'blackmarket', 'contraband_stim').ok, true);
  const recruitOffers = f1.facilityOffers.blackmarket.filter((o) => o.effect === 'recruit');
  assert.ok(recruitOffers.length >= 2);
  assert.equal(sim.useFacility('f1', 'blackmarket', recruitOffers[0].id).ok, true);
  assert.equal(sim.useFacility('f1', 'blackmarket', recruitOffers[1].id).ok, true);
  // 训练场再招 2 名新兵 -> 总计 5 + 2 + 2 = 9 名代理人 (> 8)
  assert.equal(sim.useFacility('f1', 'training', 'recruit_trainee').ok, true);
  assert.equal(sim.useFacility('f1', 'training', 'recruit_trainee').ok, true);

  snap = sim.getSnapshot();
  f1 = snap.factions.find((f) => f.id === 'f1');
  assert.equal(f1.totalAgents, 9);

  // 2. 训练场：实战演训 (+1 等级 / +10 maxHp) + 习得战术
  const beforeLvl = snap.agents.find((a) => a.factionId === 'f1').level;
  const beforeMaxHp = snap.agents.find((a) => a.factionId === 'f1').maxHp;
  assert.equal(sim.useFacility('f1', 'training', 'drill_squad').ok, true);
  assert.equal(sim.useFacility('f1', 'training', 'learn_tactic').ok, true);
  snap = sim.getSnapshot();
  f1 = snap.factions.find((f) => f.id === 'f1');
  assert.equal(snap.agents.find((a) => a.factionId === 'f1').level, beforeLvl + 1);
  assert.equal(snap.agents.find((a) => a.factionId === 'f1').maxHp, beforeMaxHp + 10);
  assert.ok(f1.learnedTactics.includes('flank_burst'));

  // 3. 商店：升级行动卡 Lv.1 -> Lv.2（冷却缩短）+ 野战急救包
  const shopUpgrade = f1.facilityOffers.shop.find((o) => o.effect === 'upgradeOp');
  const opKey = shopUpgrade.actionId.replace('upgrade_', '');
  const cdBefore = f1.opCards[opKey].maxCooldownMs;
  assert.equal(sim.useFacility('f1', 'shop', shopUpgrade.id).ok, true);
  assert.equal(sim.useFacility('f1', 'shop', 'field_medkit').ok, true);
  snap = sim.getSnapshot();
  f1 = snap.factions.find((f) => f.id === 'f1');
  assert.equal(f1.opCards[opKey].level, 2);
  assert.ok(f1.opCards[opKey].maxCooldownMs < cdBefore);

  // 4. 工坊：弹药整备 + 复合装甲 + 刷新货架 + 安装全部 6 种光点芯片并验证单代理人 2 枚上限
  assert.equal(sim.useFacility('f1', 'workshop', 'resupply_ammo').ok, true);
  const armorTarget = snap.agents.find((a) => a.factionId === 'f1');
  const hpBeforeArmor = armorTarget.maxHp;
  assert.equal(sim.useFacility('f1', 'workshop', 'armor_plate', { agentId: armorTarget.id }).ok, true);
  assert.equal(sim.getSnapshot().agents.find((a) => a.id === armorTarget.id).maxHp, hpBeforeArmor + 18);

  const installedChipIds = new Set();
  const f1AgentList = sim.getSnapshot().agents.filter((a) => a.factionId === 'f1');
  let agentCursor = 0;
  for (let rerolls = 0; rerolls < 20 && installedChipIds.size < 6; rerolls++) {
    const curF1 = sim.getSnapshot().factions.find((f) => f.id === 'f1');
    // 确保纯能足够
    if (curF1.pureEnergyReserve < 30) {
      sim.rerollFacilityStock('f1', 'blackmarket');
      sim.useFacility('f1', 'blackmarket', 'buy_energy');
    }
    for (const offer of curF1.facilityOffers.workshop) {
      if (offer.effect === 'chip' && !installedChipIds.has(offer.actionId) && offer.stock > 0) {
        const targetId = f1AgentList[Math.floor(agentCursor / 2)].id;
        const r = sim.useFacility('f1', 'workshop', offer.id, { agentId: targetId });
        assert.equal(r.ok, true, `Installing ${offer.actionId} failed: ${r.error}`);
        installedChipIds.add(offer.actionId);
        agentCursor++;
      }
    }
    if (installedChipIds.size < 6) {
      const creditsBefore = sim.getSnapshot().factions.find((f) => f.id === 'f1').credits;
      const rr = sim.rerollFacilityStock('f1', 'workshop');
      assert.equal(rr.ok, true);
      assert.equal(sim.getSnapshot().factions.find((f) => f.id === 'f1').credits, creditsBefore - 40);
    }
  }
  assert.equal(installedChipIds.size, 6, `Expected all 6 Light-Point Chips installed, got ${[...installedChipIds].join(',')}`);

  // 校验单代理人最多装配 2 枚光点芯片（第 3 枚被拒绝）
  const fullChipAgent = sim.getSnapshot().agents.find((a) => a.factionId === 'f1' && a.chips.length === 2);
  assert.ok(fullChipAgent);
  const anyChipOffer = sim.getSnapshot().factions.find((f) => f.id === 'f1').facilityOffers.workshop.find((o) => o.effect === 'chip' && o.stock > 0);
  if (anyChipOffer) {
    const thirdRes = sim.useFacility('f1', 'workshop', anyChipOffer.id, { agentId: fullChipAgent.id });
    assert.equal(thirdRes.ok, false);
  }

  // 在 5v5 实战中运行装备光点芯片的代理人，验证 VM 字节码无任何运行时错误并产生真实拼点/命中
  const combatSim = createWorldSim({ roomId: 'chip_combat', seed: 99, mode: '5v5' });
  const cSnap = combatSim.getSnapshot();
  const cF1Agents = cSnap.agents.filter((a) => a.factionId === 'f1');
  const firstChip = cSnap.factions.find((f) => f.id === 'f1').facilityOffers.workshop.find((o) => o.effect === 'chip');
  assert.equal(combatSim.useFacility('f1', 'workshop', firstChip.id, { agentId: cF1Agents[0].id }).ok, true);
  let chipCombatHits = 0;
  for (let i = 0; i < 160; i++) {
    const evs = combatSim.step(50);
    chipCombatHits += evs.filter((e) => e.type === 'hit').length;
  }
  assert.ok(chipCombatHits > 0, 'Expected chip-augmented combat to execute cleanly and produce hits');
});

test('昼夜战术法则、黑市夜幕 -25% 折扣、自动回收掉落与训练场突袭警报', () => {
  const sim = createWorldSim({ roomId: 'daynight_check', seed: 314, mode: 'city', autoRedeploy: false });
  sim.setFactionAi('f1', false);
  sim.setFactionAi('f2', false);

  // 验证 4 个昼夜时段状态
  sim.setTimeOfDay(6.5);
  assert.equal(sim.getSnapshot().dayNight.phase, 'dawn');
  assert.equal(sim.getSnapshot().dayNight.isNight, false);

  sim.setTimeOfDay(11.0);
  const daySnap = sim.getSnapshot();
  assert.equal(daySnap.dayNight.phase, 'day');
  assert.equal(daySnap.dayNight.isNight, false);
  const dayBmPrice = daySnap.factions.find((f) => f.id === 'f1').facilityOffers.blackmarket.find((o) => o.actionId === 'buy_energy').costFunds;

  sim.setTimeOfDay(18.2);
  assert.equal(sim.getSnapshot().dayNight.phase, 'dusk');

  sim.setTimeOfDay(22.5);
  const nightSnap = sim.getSnapshot();
  assert.equal(nightSnap.dayNight.phase, 'night');
  assert.equal(nightSnap.dayNight.isNight, true);
  const nightBmOffer = nightSnap.factions.find((f) => f.id === 'f1').facilityOffers.blackmarket.find((o) => o.actionId === 'buy_energy');
  assert.equal(nightBmOffer.discountTag, '夜幕黑市 -25%');
  assert.equal(nightBmOffer.costFunds, Math.round(dayBmPrice * 0.75), 'Black Market night price must be 25% cheaper');

  // 训练场突袭警报：将 f1 与 f2 各派 1 名代理人进入 f1 所属的 b_training_dojo（其余暂撤以避免路上被拦）
  const f1All = nightSnap.agents.filter((a) => a.factionId === 'f1');
  const f2All = nightSnap.agents.filter((a) => a.factionId === 'f2');
  const f1Unit = f1All[0];
  const f2Unit = f2All[0];
  sim.castOperation('f1', { cardType: 'retreat', agentIds: f1All.slice(1).map((a) => a.id) });
  sim.castOperation('f2', { cardType: 'retreat', agentIds: f2All.slice(1).map((a) => a.id) });
  sim.castOperation('f1', { cardType: 'move', agentIds: [f1Unit.id], target: { buildingId: 'b_training_dojo', floorIndex: 0, roomIdx: 1 } });
  sim.castOperation('f2', { cardType: 'move', agentIds: [f2Unit.id], target: { buildingId: 'b_training_dojo', floorIndex: 0, roomIdx: 0 } });
  let sawAmbushAlert = false;
  let sawPhysicalPresence = false;
  for (let i = 0; i < 1200; i++) {
    const evs = sim.step(50);
    if (evs.some((e) => e.type === 'ambushAlert' && e.buildingId === 'b_training_dojo')) {
      sawAmbushAlert = true;
    }
    const dojo = sim.getSnapshot().buildings.find((b) => b.id === 'b_training_dojo');
    if (dojo.presentFactions.includes('f1')) sawPhysicalPresence = true;
    if (sawAmbushAlert && sawPhysicalPresence) break;
  }
  assert.equal(sawPhysicalPresence, true, 'Expected physical building presentFactions to reflect interior agents');
  assert.equal(sawAmbushAlert, true, 'Expected ambushAlert when enemy enters owned ROOM_TRAINING building');

  // 自动回收：5v5 战斗掉落物资后，非交战邻近代理人自动拾取并触发 salvage 事件
  const salvSim = createWorldSim({ roomId: 'salvage_check', seed: 417, mode: '5v5' });
  let sawSalvage = false;
  for (let i = 0; i < 700; i++) {
    const evs = salvSim.step(50);
    if (evs.some((e) => e.type === 'salvage')) {
      sawSalvage = true;
      break;
    }
  }
  assert.equal(sawSalvage, true, 'Expected non-combat nearby agent to auto-salvage battlefield drops');
});

test('定向守御卡、多战区独立战术（支持 >3 个同时交锋区）、IF-THEN 自定义战术与城市多目标任务', () => {
  const sim = createWorldSim({ roomId: 'tactics_check', seed: 808, mode: 'city', autoRedeploy: false });
  sim.setFactionAi('f1', false);
  sim.setFactionAi('f2', false);

  const snap0 = sim.getSnapshot();
  const f1Agents = snap0.agents.filter((a) => a.factionId === 'f1');

  // 1. 定向守御卡（facingDeg）与冷却校验
  const gRes = sim.castOperation('f1', {
    cardType: 'guard',
    agentIds: [f1Agents[0].id],
    target: { facingDeg: 135 },
  });
  assert.equal(gRes.ok, true);
  const gAgent = sim.getSnapshot().agents.find((a) => a.id === f1Agents[0].id);
  assert.equal(gAgent.guarding, true);
  assert.equal(gAgent.guardFacingDeg, 135);
  // 冷却期间立即再次施放守御卡应被拒绝
  const gCdRes = sim.castOperation('f1', {
    cardType: 'guard',
    agentIds: [f1Agents[1].id],
    target: { facingDeg: 45 },
  });
  assert.equal(gCdRes.ok, false);

  // 2. 城市多目标任务 schema 校验与自动结算轮换
  const f1Init = snap0.factions.find((f) => f.id === 'f1');
  assert.ok(Array.isArray(f1Init.missions) && f1Init.missions.length === 4);
  for (const m of f1Init.missions) {
    for (const key of ['id', 'kind', 'title', 'desc', 'targetBuildingId', 'x', 'z', 'progress', 'goal', 'rewardCredits', 'rewardScore', 'completed']) {
      assert.ok(Object.hasOwn(m, key), `Missing mission field: ${key}`);
    }
  }
  const capMission = f1Init.missions.find((m) => m.kind === 'capture_building');
  assert.ok(capMission && capMission.targetBuildingId);
  const targetB = snap0.buildings.find((b) => b.id === capMission.targetBuildingId);
  // 暂撤 f2 避免测试单兵跑图占楼时在半路 1v5
  sim.castOperation('f2', {
    cardType: 'retreat',
    agentIds: snap0.agents.filter((a) => a.factionId === 'f2').map((a) => a.id),
  });
  // 找该建筑的 ROOM_CONTROL（或 0 层）派一名 f1 代理人前去占领
  const destFloor = targetB.id === 'b_central_spire' || targetB.id === 'b_civic_exchange' ? 3
    : targetB.id === 'b_workshop_main' || targetB.id === 'b_blackmarket_hub' || targetB.id === 'b_watchtower_ne' || targetB.id === 'b_watchtower_sw' ? 2
      : 0;
  sim.castOperation('f1', {
    cardType: 'move',
    agentIds: [f1Agents[2].id],
    target: { buildingId: capMission.targetBuildingId, floorIndex: destFloor, roomIdx: 0 },
  });
  let sawMissionComplete = false;
  for (let i = 0; i < 1200; i++) {
    const evs = sim.step(50);
    if (evs.some((e) => e.type === 'missionComplete' && e.missionId === capMission.id)) {
      sawMissionComplete = true;
      break;
    }
  }
  assert.equal(sawMissionComplete, true, 'Expected capture_building mission to complete and emit missionComplete');
  const f1AfterMission = sim.getSnapshot().factions.find((f) => f.id === 'f1');
  assert.equal(f1AfterMission.missions.length, 4, 'Completed mission should rotate in a fresh mission');
  assert.ok(!f1AfterMission.missions.some((m) => m.id === capMission.id), 'Old completed mission should be replaced');
  assert.ok(f1AfterMission.score >= 90, 'Mission completion should award +90 score');

  // 3. IF-THEN 自定义战术自动触发
  const ruleRes = sim.setCustomTactics('f1', [
    { id: 'r_prep', enabled: true, condition: 'energy_high', threshold: 70, action: 'cast_prepare' },
  ]);
  assert.equal(ruleRes.ok, true);
  let sawCustomTactic = false;
  for (let i = 0; i < 40; i++) {
    const evs = sim.step(50);
    if (evs.some((e) => e.type === 'customTactic' && e.ruleId === 'r_prep')) {
      sawCustomTactic = true;
      break;
    }
  }
  assert.equal(sawCustomTactic, true, 'Expected live IF-THEN customTactic rule to fire');

  // 4. 多于 3 个同时交锋区（4 条平行通道同时接敌 -> zones.length >= 4 且每个 zoneId 可独立设置战术）
  const multiZoneSim = createWorldSim({ roomId: 'four_zones', seed: 404, mode: 'city' });
  multiZoneSim.setFactionAi('f1', false);
  multiZoneSim.setFactionAi('f2', false);
  multiZoneSim.setTimeOfDay(22.5); // 夜战视野 19.5m，确保 4 条相距 >=26m 的交战带完全隔离
  const mzSnap = multiZoneSim.getSnapshot();
  const mzF1 = mzSnap.agents.filter((a) => a.factionId === 'f1');
  const mzF2 = mzSnap.agents.filter((a) => a.factionId === 'f2');
  // 将第 5 对暂撤以免干扰 4 条独立交战带
  multiZoneSim.castOperation('f1', { cardType: 'retreat', agentIds: [mzF1[4].id] });
  multiZoneSim.castOperation('f2', { cardType: 'retreat', agentIds: [mzF2[4].id] });

  const duelLanes = [-118, -58, 0, 58];
  // 第 1 步：各就各位到各自通道的两翼（x = -38 / x = +38）
  for (let k = 0; k < 4; k++) {
    for (let w = 0; w < 35; w++) multiZoneSim.step(50);
    multiZoneSim.castOperation('f1', { cardType: 'move', agentIds: [mzF1[k].id], target: { x: -38, z: duelLanes[k] } });
    multiZoneSim.castOperation('f2', { cardType: 'move', agentIds: [mzF2[k].id], target: { x: 38, z: duelLanes[k] } });
  }
  for (let i = 0; i < 500; i++) multiZoneSim.step(50); // 25s 就位

  // 第 2 步：4 路同步向中线推进接敌
  for (let k = 0; k < 4; k++) {
    for (let w = 0; w < 35; w++) multiZoneSim.step(50);
    multiZoneSim.castOperation('f1', { cardType: 'move', agentIds: [mzF1[k].id], target: { x: -2, z: duelLanes[k] } });
    multiZoneSim.castOperation('f2', { cardType: 'move', agentIds: [mzF2[k].id], target: { x: 2, z: duelLanes[k] } });
  }
  let fourZonesSnap = null;
  for (let i = 0; i < 500; i++) {
    multiZoneSim.step(50);
    const s = multiZoneSim.getSnapshot();
    if (s.zones.length >= 4) {
      fourZonesSnap = s;
      break;
    }
  }
  assert.ok(fourZonesSnap && fourZonesSnap.zones.length >= 4, `Expected >= 4 simultaneous engagement zones without cap, got ${fourZonesSnap?.zones?.length ?? 0}`);
  const fourthZone = fourZonesSnap.zones[3];
  assert.ok(fourthZone.code && fourthZone.code.startsWith('Z'));
  const ztRes = multiZoneSim.setZoneTactic('f1', { zoneId: fourthZone.id, tactic: 'press' });
  assert.equal(ztRes.ok, true);
  const updatedZone = multiZoneSim.getSnapshot().zones.find((z) => z.id === fourthZone.id);
  assert.equal(updatedZone.tacticsByFaction.f1, 'press');
});

test('WS 新协议全链路（camelCase/snake_case 双向兼容）、/gui-v2 静态路由与越权拒绝', async () => {
  const srv = createServer({ port: 0, tickMs: 12, simStepMs: 50, seed: 606 });
  const addr = await srv.start();
  const base = `http://127.0.0.1:${addr.port}`;
  const wsBase = `ws://127.0.0.1:${addr.port}/ws`;

  let c1;
  let c2;
  try {
    // 校验 /gui-v2 静态路由
    const rGuiHtml = await fetch(`${base}/gui-v2`);
    assert.equal(rGuiHtml.status, 200);
    assert.match(rGuiHtml.headers.get('content-type') || '', /text\/html/);
    const rGuiJs = await fetch(`${base}/gui-v2/app.js`);
    assert.equal(rGuiJs.status, 200);
    assert.match(rGuiJs.headers.get('content-type') || '', /text\/javascript/);

    c1 = await connectWs(`${wsBase}?room=proto_v2&name=P1`);
    const w1 = await c1.waitFor((m) => m.type === 'welcome');
    assert.equal(w1.factionId, 'f1');
    assert.equal(w1.snapshot.mode, 'city');
    assert.ok(w1.snapshot.dayNight && w1.snapshot.matchState);
    assert.ok(Array.isArray(w1.snapshot.zones));

    c2 = await connectWs(`${wsBase}?room=proto_v2&name=P2`);
    const w2 = await c2.waitFor((m) => m.type === 'welcome');
    assert.equal(w2.factionId, 'f2');

    // 1. 严防越权：c1(f1) 使用新协议伪造 factionId: 'f2' 必须全部被 FORBIDDEN 拦截
    c1.drain();
    c1.send({ type: 'set_zone_tactic', factionId: 'f2', zoneId: 'zone_1', tactic: 'press' });
    assert.equal((await c1.waitFor((m) => m.type === 'error')).code, 'FORBIDDEN');

    c1.send({ type: 'set_custom_tactics', factionId: 'f2', rules: [] });
    assert.equal((await c1.waitFor((m) => m.type === 'error')).code, 'FORBIDDEN');

    c1.send({ type: 'facility_action', factionId: 'f2', facilityId: 'workshop', actionId: 'resupply_ammo' });
    assert.equal((await c1.waitFor((m) => m.type === 'error')).code, 'FORBIDDEN');

    c1.send({ type: 'reroll_facility', factionId: 'f2', facilityId: 'workshop' });
    assert.equal((await c1.waitFor((m) => m.type === 'error')).code, 'FORBIDDEN');

    // c1 试图将工坊装甲装到 f2 代理人身上 -> REJECTED
    const f2Agent = w1.snapshot.agents.find((a) => a.factionId === 'f2');
    c1.send({ type: 'facility_action', facilityId: 'workshop', actionId: 'armor_plate', agentId: f2Agent.id });
    assert.equal((await c1.waitFor((m) => m.type === 'error')).code, 'REJECTED');

    // 2. 合法新协议指令：set_custom_tactics / facility_action / reroll_facility / setZoneTactic / rematch
    c1.send({
      type: 'set_custom_tactics',
      rules: [{ id: 'ws_r1', enabled: true, condition: 'hp_low', threshold: 35, action: 'disengage' }],
    });
    const stCustom = await c1.waitFor(
      (m) => m.type === 'state' && m.snapshot.factions.find((f) => f.id === 'f1')?.customTactics?.length === 1,
    );
    assert.equal(stCustom.snapshot.factions.find((f) => f.id === 'f1').customTactics[0].id, 'ws_r1');

    const beforeCredits = stCustom.snapshot.factions.find((f) => f.id === 'f1').credits;
    c1.send({ type: 'facility_action', facilityId: 'workshop', actionId: 'resupply_ammo' });
    const stFac = await c1.waitFor(
      (m) => m.type === 'state' && m.snapshot.factions.find((f) => f.id === 'f1').credits < beforeCredits,
    );
    const beforeOfferId = stFac.snapshot.factions.find((f) => f.id === 'f1').facilityOffers.workshop[0].id;

    c1.send({ type: 'rerollFacility', facilityId: 'workshop' });
    const stReroll = await c1.waitFor(
      (m) => m.type === 'state' && m.snapshot.factions.find((f) => f.id === 'f1').facilityOffers.workshop[0].id !== beforeOfferId,
    );
    assert.ok(stReroll.snapshot.factions.find((f) => f.id === 'f1').facilityOffers.workshop[0].id !== beforeOfferId);

    // camelCase & snake_case rematch 重开生成新种子
    const oldSeed = stReroll.snapshot.matchState.seed;
    c1.send({ type: 'rematch', mode: 'city' });
    const stRematch = await c1.waitFor(
      (m) => m.type === 'state' && m.snapshot.matchState.seed !== oldSeed,
    );
    assert.equal(stRematch.snapshot.matchState.status, 'playing');
    assert.notEqual(stRematch.snapshot.matchState.seed, oldSeed);
  } finally {
    if (c2) await c2.close();
    if (c1) await c1.close();
    await srv.close();
  }
});

test('核心法则：手动选点部署（零自动复活）、撤离实地脱战（不消失不掉资源）与守御原地/定点双模式', () => {
  const sim = createWorldSim({ roomId: 'core_rules_check', seed: 919, mode: 'city' });
  sim.setFactionAi('f1', false);
  sim.setFactionAi('f2', false);

  const snap0 = sim.getSnapshot();
  const f1Agents = snap0.agents.filter((a) => a.factionId === 'f1');

  // 1. 守御卡双模式：无目标立即原地守御 + 指定坐标行军至防御点守御
  const guardInPlace = sim.castOperation('f1', { cardType: 'guard', agentIds: [f1Agents[0].id] });
  assert.equal(guardInPlace.ok, true);
  assert.equal(sim.getSnapshot().agents.find((a) => a.id === f1Agents[0].id).guarding, true);

  for (let i = 0; i < 90; i++) sim.step(50); // 等待守御卡冷却
  const startPos = sim.getSnapshot().agents.find((a) => a.id === f1Agents[1].id);
  const guardAtSpot = sim.castOperation('f1', {
    cardType: 'guard',
    agentIds: [f1Agents[1].id],
    target: { x: startPos.x - 16, z: startPos.z + 6 },
  });
  assert.equal(guardAtSpot.ok, true);
  for (let i = 0; i < 80; i++) sim.step(50);
  const movedGuard = sim.getSnapshot().agents.find((a) => a.id === f1Agents[1].id);
  assert.equal(movedGuard.guarding, true);
  assert.ok(Math.hypot(movedGuard.x - startPos.x, movedGuard.z - startPos.z) > 8, 'Guard with target must march to designated defense spot');

  // 2. 手动部署（绝不 MOBA 自动复活）：计划撤退冷却结束后停留在可部署待命态，玩家选点后才在目标坐标入场
  const retId = f1Agents[2].id;
  assert.equal(sim.castOperation('f1', { cardType: 'retreat', agentIds: [retId] }).ok, true);
  for (let i = 0; i < 200; i++) sim.step(50); // 10s > 8s planned cooldown
  const waitingSnap = sim.getSnapshot().agents.find((a) => a.id === retId);
  assert.equal(waitingSnap.retreated, true, 'Human player agent must NOT auto-respawn when cooldown reaches 0');
  assert.equal(waitingSnap.redeployReady, true, 'Ready off-field agent must expose redeployReady=true');
  assert.equal(waitingSnap.redeployRemainingMs, 0);

  const customDeploy = sim.redeploy('f1', retId, { x: -82, z: -10 });
  assert.equal(customDeploy.ok, true);
  const deployedSnap = sim.getSnapshot().agents.find((a) => a.id === retId);
  assert.equal(deployedSnap.retreated, false);
  assert.ok(Math.hypot(deployedSnap.x - (-82), deployedSnap.z - (-10)) < 3.0, `Expected manual deploy near (-82,-10), got (${deployedSnap.x},${deployedSnap.z})`);

  // 3. 「撤离」战术 vs 「撤退」行动牌：处于交战态下达撤离战术 -> 实体拉远脱战、留在场上、不消失、不掉纯能弹药！
  const disSim = createWorldSim({ roomId: 'disengage_check', seed: 505, mode: '5v5' });
  disSim.setFactionAi('f1', false);
  disSim.setFactionAi('f2', false);
  // 推进直至 f1 代理人真正进入交战态
  let engagedF1 = null;
  for (let i = 0; i < 160; i++) {
    disSim.step(50);
    const s = disSim.getSnapshot();
    engagedF1 = s.agents.find((a) => a.factionId === 'f1' && a.inCombat && !a.retreated);
    if (engagedF1) break;
  }
  assert.ok(engagedF1, 'Expected f1 agent to enter active combat in 5v5');
  const beforeDisengagePos = { x: engagedF1.x, z: engagedF1.z };

  // 切换 f1 为「撤离」战术，同时让 f2 持衡/停追以便验证实地撤离脱离交战
  disSim.setTactic('f1', 'disengage');
  disSim.setTactic('f2', 'disengage');
  let disengagedOnField = false;
  for (let i = 0; i < 240; i++) {
    disSim.step(50);
    const cur = disSim.getSnapshot().agents.find((a) => a.id === engagedF1.id);
    assert.equal(cur.retreated, false, 'Disengage tactic MUST NOT vanish/retire the agent off-field!');
    if (!cur.inCombat && Math.hypot(cur.x - beforeDisengagePos.x, cur.z - beforeDisengagePos.z) > 2.0) {
      disengagedOnField = true;
      break;
    }
  }
  assert.equal(disengagedOnField, true, 'Agent under disengage tactic must physically pull back on-field until inCombat clears');
  assert.equal(disSim.getSnapshot().drops.length, 0, 'Disengage tactic must NOT drop Pure Energy / Ammo onto the ground');

  // 4. 智能占楼寻路：点击未剖切的中立/敌方楼栋（未传 floorIndex）自动引导至 ROOM_CONTROL 所在楼层并完成占领
  const capSim = createWorldSim({ roomId: 'smart_capture_check', seed: 303, mode: 'city' });
  capSim.setFactionAi('f1', false);
  capSim.setFactionAi('f2', false);
  const capSnap0 = capSim.getSnapshot();
  const spire0 = capSnap0.buildings.find((b) => b.id === 'b_central_spire');
  assert.equal(spire0.controlFloorIndex, 3, 'Central Spire control room must be on 4F (index 3)');
  assert.equal(spire0.ownerFactionId, null);

  const capF1 = capSnap0.agents.filter((a) => a.factionId === 'f1').slice(0, 2).map((a) => a.id);
  const moveClosed = capSim.castOperation('f1', {
    cardType: 'move',
    agentIds: capF1,
    target: { buildingId: 'b_central_spire' },
  });
  assert.equal(moveClosed.ok, true);

  let capturedSpire = false;
  let reachedControlFloor = false;
  for (let i = 0; i < 600; i++) {
    capSim.step(100);
    const s = capSim.getSnapshot();
    const sp = s.buildings.find((b) => b.id === 'b_central_spire');
    if (s.agents.some((a) => capF1.includes(a.id) && a.buildingId === 'b_central_spire' && a.floorIndex === 3)) {
      reachedControlFloor = true;
    }
    if (sp.ownerFactionId === 'f1') {
      capturedSpire = true;
      break;
    }
  }
  assert.equal(reachedControlFloor, true, 'Clicking a closed building without floorIndex must auto-route to its ROOM_CONTROL floor');
  assert.equal(capturedSpire, true, 'Agents auto-routed to closed building control room must capture it cleanly');
});

test('战斗中派发操作指令：交战中可接单、尽力执行并在脱战后自动完成（行动/守御/战备/撤退）', () => {
  const sim = createWorldSim({ roomId: 'incombat_orders_check', seed: 606, mode: '5v5' });
  sim.setFactionAi('f1', false);
  sim.setFactionAi('f2', false);

  let fighters = [];
  for (let i = 0; i < 180; i++) {
    sim.step(50);
    const s = sim.getSnapshot();
    fighters = s.agents.filter((a) => a.factionId === 'f1' && a.alive && !a.retreated && a.inCombat);
    if (fighters.length >= 3) break;
  }
  assert.ok(fighters.length >= 3, `Expected >= 3 f1 fighters in active combat, got ${fighters.length}`);

  // 1. 战斗中派发「行动」：立刻返回 ok + queuedInCombat=1 + pendingOp，并尽力向目标拉扯，脱战后继续抵达！
  const mover = fighters[0];
  const moveDest = { x: -38, z: -12 };
  const moveRes = sim.castOperation('f1', { cardType: 'move', agentIds: [mover.id], target: moveDest });
  assert.equal(moveRes.ok, true);
  assert.equal(moveRes.applied, 1);
  assert.equal(moveRes.queuedInCombat, 1);
  const moverSnap1 = sim.getSnapshot().agents.find((a) => a.id === mover.id);
  assert.equal(moverSnap1.pendingOp?.cardType, 'move');

  // 2. 战斗中派发原地「守御」：立刻开启 guarding 姿态 + 排入 pendingOp
  const guarder = fighters[1];
  const guardRes = sim.castOperation('f1', { cardType: 'guard', agentIds: [guarder.id], target: {} });
  assert.equal(guardRes.ok, true);
  assert.equal(guardRes.queuedInCombat, 1);
  const guardSnap1 = sim.getSnapshot().agents.find((a) => a.id === guarder.id);
  assert.equal(guardSnap1.guarding, true);

  // 3. 战斗中派发「战备」与「撤退」：排入 pendingOp，待脱战后分别激活战备状态与计划撤退！
  const prepper = fighters[2];
  const prepRes = sim.castOperation('f1', { cardType: 'prepare', agentIds: [prepper.id] });
  assert.equal(prepRes.ok, true);
  assert.equal(prepRes.queuedInCombat, 1);
  assert.equal(sim.getSnapshot().agents.find((a) => a.id === prepper.id)?.pendingOp?.cardType, 'prepare');

  // 令 f2 撤离，先验证 mover 即使在己方仍为 hold 时也会主动拉扯脱战并奔向目标点；随后 f1 脱战验证 prepper 自动激活战备！
  sim.setTactic('f2', 'disengage');
  let moverCompleted = false;
  let prepCompleted = false;
  const startDistToDest = Math.hypot(mover.x - moveDest.x, mover.z - moveDest.z);
  for (let i = 0; i < 360; i++) {
    sim.step(50);
    if (i === 120) sim.setTactic('f1', 'disengage');
    const snap = sim.getSnapshot();
    const curMover = snap.agents.find((a) => a.id === mover.id);
    if (curMover && !curMover.inCombat && curMover.pendingOp === null && Math.hypot(curMover.x - moveDest.x, curMover.z - moveDest.z) < startDistToDest - 4) {
      moverCompleted = true;
    }
    const curPrep = snap.agents.find((a) => a.id === prepper.id);
    if (curPrep && !curPrep.inCombat && curPrep.prepared && curPrep.pendingOp === null) {
      prepCompleted = true;
    }
    if (moverCompleted && prepCompleted) break;
  }
  assert.equal(moverCompleted, true, 'In-combat MOVE order must pull out and continue toward destination upon leaving combat');
  assert.equal(prepCompleted, true, 'In-combat PREPARE order must activate prepared buff immediately upon leaving combat');

  // 4. 再测试战斗中派发「撤退」：尽力脱战后自动执行计划撤退离场！
  const retSim = createWorldSim({ roomId: 'incombat_retreat_check', seed: 607, mode: '5v5' });
  retSim.setFactionAi('f1', false);
  retSim.setFactionAi('f2', false);
  let retFighter = null;
  for (let i = 0; i < 180; i++) {
    retSim.step(50);
    retFighter = retSim.getSnapshot().agents.find((a) => a.factionId === 'f1' && a.alive && !a.retreated && a.inCombat);
    if (retFighter) break;
  }
  assert.ok(retFighter, 'Expected an in-combat f1 fighter for retreat test');
  const retRes = retSim.castOperation('f1', { cardType: 'retreat', agentIds: [retFighter.id] });
  assert.equal(retRes.ok, true);
  assert.equal(retRes.queuedInCombat, 1);
  assert.equal(retSim.getSnapshot().agents.find((a) => a.id === retFighter.id)?.pendingOp?.cardType, 'retreat');

  retSim.setTactic('f2', 'disengage');
  let retreatedAfterDisengage = false;
  for (let i = 0; i < 360; i++) {
    retSim.step(50);
    const cur = retSim.getSnapshot().agents.find((a) => a.id === retFighter.id);
    if (cur && cur.retreated) {
      retreatedAfterDisengage = true;
      break;
    }
  }
  assert.equal(retreatedAfterDisengage, true, 'In-combat RETREAT order must disengage and execute recall once out of combat');
});

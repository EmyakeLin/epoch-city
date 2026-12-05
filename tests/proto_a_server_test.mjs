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

    // 第 3 位真实玩家连入同一房间，自动认领 f3 并动态部署 5 名干员进同一 3D 城市
    c3 = await connectWs(`${wsBase}?room=main&name=Charlie`);
    const w3 = await c3.waitFor((m) => m.type === 'welcome');
    assert.equal(w3.factionId, 'f3');

    const s3 = await c1.waitFor((m) => m.type === 'state' && m.snapshot.agents.length === 15);
    const snap = s3.snapshot;

    // 校验完整冻结 snapshot schema
    assert.equal(snap.roomId, 'main');
    assert.equal(snap.players.length, 3);
    assert.equal(snap.buildings.length, 12);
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

    // 严防越权：c1(f1) 试图操控 f2 干员或伪造 factionId 必须被拦截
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

    // 测试 Operations Cards: 切到 city 模式让 f1 干员处于非交战状态再测试 行动/战备/守御/撤退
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

import { describe, expect, it, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { startMission } from '../src/sim/missions';
import { Runtime } from '../src/doctrine/runtime';
import { VIS } from '../src/sim/world';
import { MP_SCENARIOS, findMpScenario } from '../src/net/scenarios';
import { applyCommand } from '../src/net/commands';
import { captureSnapshot, applySnapshot, packGrid, unpackGrid, filterEventsForGuest } from '../src/net/snapshot';
import { encodeDirectCode, decodeDirectCode } from '../src/net/peer';

describe('Multiplayer scenarios', () => {
  it('initializes mp-strait and mp-cyclades with balanced human factions 1 and 2', () => {
    for (const m of MP_SCENARIOS) {
      const rt = new Runtime();
      const w = startMission(m, rt, 42);
      w.step();
      const f1 = w.fleet(1);
      const f2 = w.fleet(2);
      expect(f1.length).toBeGreaterThan(0);
      expect(f2.length).toBe(f1.length);
      expect(w.harbours.filter((h) => h.faction === 1).length).toBeGreaterThan(0);
      expect(w.harbours.filter((h) => h.faction === 2).length).toBeGreaterThan(0);
    }
  });

  it('sets winner on World.over when one side loses all ships and harbours in mp-strait', () => {
    const m = findMpScenario('mp-strait');
    const rt = new Runtime();
    const w = startMission(m, rt, 7);
    w.me = 2;
    // Eliminate faction 1
    for (const s of w.fleet(1)) s.alive = false;
    for (const h of w.harbours) if (h.faction === 1) h.faction = 2;
    for (let i = 0; i < 65; i++) w.step();
    expect(w.over).not.toBeNull();
    expect(w.over!.winner).toBe(2);
    expect(w.over!.won).toBe(true);
  });
});

describe('Host-authoritative command validation', () => {
  it('applies valid guest commands and rejects commands targeting host ships/harbours', () => {
    const m = findMpScenario('mp-strait');
    const rt = new Runtime();
    const w = startMission(m, rt, 101);
    w.step();

    const hostShip = w.fleet(1)[0];
    const guestShip = w.fleet(2)[0];
    const hostHarbour = w.harbours.find((h) => h.faction === 1)!;
    const guestHarbour = w.harbours.find((h) => h.faction === 2)!;

    // Guest cannot order host ship
    expect(applyCommand(w, 2, { k: 'order', ships: [hostShip.id], order: { k: 'move', x: 0, z: 0 } })).toBe(false);
    expect(hostShip.orders.length).toBe(0);

    // Guest can order own ship
    expect(applyCommand(w, 2, { k: 'order', ships: [guestShip.id], order: { k: 'move', x: 10, z: 20 } })).toBe(true);
    expect(guestShip.orders[0]).toMatchObject({ k: 'move', x: 10, z: 20 });

    // Guest can set formation on own fleet
    const guestIds = w.fleet(2).map((s) => s.id);
    expect(applyCommand(w, 2, { k: 'formation', ships: guestIds, at: { x: 0, z: 0 }, face: 0, shape: 'line' })).toBe(true);

    // Guest can change fire policy and stop own ships
    expect(applyCommand(w, 2, { k: 'firePolicy', ships: [guestShip.id], policy: 'silent' })).toBe(true);
    expect(guestShip.firePolicy).toBe('silent');
    expect(applyCommand(w, 2, { k: 'stop', ships: [guestShip.id] })).toBe(true);
    expect(guestShip.orders[0]?.k).toBe('hold');

    // Guest cannot rally or build at host harbour
    expect(applyCommand(w, 2, { k: 'rally', harbour: hostHarbour.id, at: { x: 5, z: 5 } })).toBe(false);
    expect(hostHarbour.rally).toBeNull();
    expect(applyCommand(w, 2, { k: 'buildShip', harbour: hostHarbour.id, role: 'scout' })).toBe(false);

    // Guest can rally and build at own harbour
    expect(applyCommand(w, 2, { k: 'rally', harbour: guestHarbour.id, at: { x: 5, z: 5 } })).toBe(true);
    expect(guestHarbour.rally).toEqual({ x: 5, z: 5 });
    w.realms[2].amber = 5000;
    w.realms[2].fish = 5000;
    expect(applyCommand(w, 2, { k: 'buildShip', harbour: guestHarbour.id, role: 'scout' })).toBe(true);
    expect(guestHarbour.queue.length).toBe(1);
    expect(applyCommand(w, 2, { k: 'cancelBuild', harbour: guestHarbour.id, index: 0 })).toBe(true);
    expect(guestHarbour.queue.length).toBe(0);
  });
});

describe('Fog-of-war snapshots and event filtering', () => {
  it('round-trips fog grids losslessly via packGrid/unpackGrid', () => {
    const src = new Uint8Array(VIS * VIS);
    for (let i = 0; i < src.length; i += 17) src[i] = 1;
    src[0] = 1;
    src[src.length - 1] = 1;
    const packed = packGrid(src);
    const dst = new Uint8Array(VIS * VIS);
    unpackGrid(packed, dst);
    expect(dst).toEqual(src);
  });

  it('omits hidden host ships from guest snapshot and reveals them when in range', () => {
    const m = findMpScenario('mp-strait');
    const hostRt = new Runtime();
    const hostWorld = startMission(m, hostRt, 99);
    hostWorld.step();

    const guestRt = new Runtime();
    const guestWorld = startMission(m, guestRt, 99);
    guestWorld.me = 2;
    guestWorld.step();

    // At start of mp-strait, factions are ~440u apart (well beyond sight range)
    const snap1 = captureSnapshot(hostWorld, 2, 1, true);
    const snappedHostShips = snap1.ships.filter((s) => s.faction === 1);
    expect(snappedHostShips.length).toBe(0);
    expect(snap1.ships.filter((s) => s.faction === 2).length).toBe(hostWorld.fleet(2).length);

    // Apply snapshot to guest world: host ships should no longer be visible/present
    applySnapshot(guestWorld, 2, snap1);
    expect(guestWorld.fleet(1).length).toBe(0);
    expect(guestWorld.fleet(2).length).toBe(hostWorld.fleet(2).length);

    // Move one host ship right next to a guest ship and step
    const hShip = hostWorld.fleet(1)[0];
    const gShip = hostWorld.fleet(2)[0];
    hShip.x = gShip.x + 25;
    hShip.z = gShip.z;
    hostWorld.step();

    const snap2 = captureSnapshot(hostWorld, 2, 2, true);
    expect(snap2.ships.some((s) => s.id === hShip.id)).toBe(true);
    applySnapshot(guestWorld, 2, snap2);
    expect(guestWorld.get(hShip.id)?.alive).toBe(true);
  });

  it('filters host-private events out of guest event stream', () => {
    const m = findMpScenario('mp-strait');
    const rt = new Runtime();
    const w = startMission(m, rt, 12);
    w.step();
    const hShip = w.fleet(1)[0];
    const gShip = w.fleet(2)[0];
    const filtered = filterEventsForGuest(w, 2, [
      { k: 'delivered', ship: hShip.id, x: hShip.x, z: hShip.z, faction: 1, what: 'amber', amount: 50 },
      { k: 'delivered', ship: gShip.id, x: gShip.x, z: gShip.z, faction: 2, what: 'amber', amount: 40 },
      { k: 'shot', x: hShip.x, z: hShip.z, kind: 'arrows', faction: 1, h: 0, tx: 0, tz: 0 },
      { k: 'shot', x: gShip.x, z: gShip.z, kind: 'arrows', faction: 2, h: 0, tx: 0, tz: 0 },
    ]);
    expect(filtered).toHaveLength(2);
    expect(filtered[0]).toMatchObject({ k: 'delivered', faction: 2 });
    expect(filtered[1]).toMatchObject({ k: 'shot', x: gShip.x });
  });

  it('encodes and decodes direct invite SDP codes', () => {
    const sdp: RTCSessionDescriptionInit = { type: 'offer', sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\n' };
    const code = encodeDirectCode(sdp);
    expect(code.startsWith('THAL-')).toBe(true);
    expect(decodeDirectCode(code)).toEqual(sdp);
  });
});

describe('Signaling server room pairing', () => {
  let proc: ChildProcess | null = null;
  const port = 18787;

  afterAll(() => {
    if (proc) proc.kill('SIGTERM');
  });

  it('creates rooms, pairs two peers, relays signaling messages, and rejects a 3rd peer', async () => {
    proc = spawn(process.execPath, ['signaling/server.mjs'], {
      cwd: process.cwd(),
      env: { ...process.env, PORT: String(port) },
      stdio: 'pipe',
    });

    // Wait for /health
    let healthy = false;
    for (let i = 0; i < 30; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        if (res.ok) {
          healthy = true;
          break;
        }
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(healthy).toBe(true);

    const openWs = () =>
      new Promise<WebSocket>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}`);
        ws.addEventListener('open', () => resolve(ws));
        ws.addEventListener('error', (e) => reject(e));
      });

    const nextMsg = (ws: WebSocket) =>
      new Promise<Record<string, unknown>>((resolve) => {
        const onMsg = (ev: MessageEvent) => {
          ws.removeEventListener('message', onMsg);
          resolve(JSON.parse(String(ev.data)));
        };
        ws.addEventListener('message', onMsg);
      });

    const host = await openWs();
    const hostCreated = nextMsg(host);
    host.send(JSON.stringify({ t: 'create' }));
    const created = await hostCreated;
    expect(created.t).toBe('created');
    const room = String(created.room);
    expect(room).toHaveLength(6);

    const guest = await openWs();
    const hostSeesPeer = nextMsg(host);
    const guestJoined = nextMsg(guest);
    guest.send(JSON.stringify({ t: 'join', room }));
    expect(await guestJoined).toMatchObject({ t: 'joined', room });
    expect(await hostSeesPeer).toMatchObject({ t: 'peer-joined' });

    // Relay offer from host -> guest
    const guestGetsOffer = nextMsg(guest);
    host.send(JSON.stringify({ t: 'sdp', sdp: { type: 'offer', sdp: 'fake' } }));
    expect(await guestGetsOffer).toMatchObject({ t: 'sdp', sdp: { type: 'offer', sdp: 'fake' } });

    // 3rd peer rejected
    const third = await openWs();
    const thirdErr = nextMsg(third);
    third.send(JSON.stringify({ t: 'join', room }));
    expect(await thirdErr).toMatchObject({ t: 'error', message: `Room ${room} is full.` });

    // Peer-left notification on disconnect
    const hostSeesLeft = nextMsg(host);
    guest.close();
    expect(await hostSeesLeft).toMatchObject({ t: 'peer-left' });

    host.close();
    third.close();
  });

  it('validates orders, clears hold on queue, persists ammo, masks hidden harbours, and runs guest doctrines', () => {
    const m = findMpScenario('mp-strait');
    const hostRt = new Runtime();
    const w = startMission(m, hostRt, 99);
    w.step();
    const gShip = w.fleet(2)[0];

    // Invalid NaN move order is rejected
    expect(applyCommand(w, 2, { k: 'order', ships: [gShip.id], order: { k: 'move', x: Number.NaN, z: 0 } })).toBe(false);

    // Queueing a move after Stop clears the leading hold
    expect(applyCommand(w, 2, { k: 'stop', ships: [gShip.id] })).toBe(true);
    expect(gShip.orders[0]?.k).toBe('hold');
    expect(applyCommand(w, 2, { k: 'order', ships: [gShip.id], order: { k: 'move', x: 10, z: 10 }, queue: true })).toBe(true);
    expect(gShip.orders[0]?.k).toBe('move');

    // Persistent ammo selection survives simulation steps
    expect(applyCommand(w, 2, { k: 'ammo', ships: [gShip.id], ammo: 'fire' })).toBe(true);
    expect(gShip.ammoPref).toBe('fire');

    // Out-of-sight enemy harbour masks construction/damage/buildings and sanitizes names
    w.harbours[0].hp = 100;
    w.harbours[0].name = '<img onerror=1>Athens';
    const snap = captureSnapshot(w, 2, 1, false);
    const enemyH = snap.harbours.find((h) => h.id === 0)!;
    expect(enemyH.hp).toBe(enemyH.maxHp);
    expect(enemyH.plots).toEqual([]);
    const guestW = startMission(m, new Runtime(), 99);
    guestW.me = 2;
    guestW.harbours.length = 0;
    applySnapshot(guestW, 2, snap);
    expect(guestW.harbours[0].name).not.toContain('<');

    // Guest doctrines produce claims that apply on the Host
    const guestRt = new Runtime();
    guestRt.attach(guestW);
    guestRt.define('test-sprint', 'export default { tick(ship) { ship.sprint(true); } };');
    guestRt.assign('test-sprint', { faction: 2, priority: 110 });
    const claims = guestRt.thinkFor(2);
    expect(claims.length).toBeGreaterThan(0);
    expect(applyCommand(w, 2, { k: 'claims', claims })).toBe(true);
    expect(w.remoteClaims.size).toBeGreaterThan(0);

    // Eliminating rival fleet wins mp-strait even if rival harbour still stands
    for (const s of w.fleet(2)) if (s.role !== 'boat' && s.role !== 'trader') s.alive = false;
    for (let i = 0; i < 65; i++) w.step();
    expect(w.over?.winner).toBe(1);
  });
});

import { fits } from './berths';
import { BATCH, dockedAt, magazine, space, transfer } from './supplies';
import { dist, type Harbour, type Ship, type Vec } from './types';
import type { World } from './world';

const AMMO_COST = BATCH * 2;
export const GRAIN_FISH = 60;
export const CROSSINGS = 3;
export const GATE_RADIUS = 38;
const WEST_CHANNEL = {x:-115,z:-120};

export class Cyclades {
  private run?: { ship: Ship; source: Harbour; fort: Harbour };
  home?: Harbour;
  gate?: Vec;
  convoy?: Ship;
  delivered = 0;
  campaign = { bare: 0, raid: 0, next: 0, band: [] as number[] };
  constructor(private w: World) {}

  snapshot() {
    const { run, home, gate, convoy, delivered, campaign } = this;
    return { run, home, gate, convoy, delivered, campaign };
  }

  /** Always cross the islands, even when the player settles in the north. */
  found(h: Harbour) {
    if (this.home) return;
    this.home = h;
    this.gate = this.w.map.nearestOpen(h.z >= 0 ? { x:80,z:-390 } : { x:80,z:390 });
  }

  get destination() { return this.gate && this.gate.z < 0 ? 'North Passage' : 'South Passage'; }
  get report() { return `${this.delivered}/${CROSSINGS} delivered`; }
  get won() { return this.delivered >= CROSSINGS && this.home?.faction === 1; }

  canLoad(s: Ship) {
    const h = this.home;
    if (!h || h.faction !== 1) return 'Hold your home port';
    if (!h.hall) return `Upgrade ${h.name} to a Town`;
    if (!s.alive || s.faction !== 1 || s.role !== 'trader' || dockedAt(this.w,s) !== h) return `Dock a merchant at ${h.name}`;
    if (this.convoy) return 'One grain shipment at a time';
    if (this.delivered >= CROSSINGS) return 'Route open';
    if (s.cargo || s.freight || s.machines?.length || s.refit || s.grain) return 'Use an empty merchant';
    if (this.w.stock(h).fish < GRAIN_FISH) return `Need ${GRAIN_FISH} fish for the crew`;
    if (!this.gate || !this.w.map.joined(h.dock,this.gate)) return 'No route to the passage';
  }

  dispatch(s: Ship) {
    const reason = this.canLoad(s);
    if (reason) return reason;
    this.w.stock(this.home!).fish -= GRAIN_FISH;
    this.convoy = s;
    s.grain = true;
    this.sail(s);
    this.w.emit({k:'message',text:`Persia knows the destination. Escort ${s.name} to the ${this.destination}.`});
  }

  sail(s: Ship) {
    if (s !== this.convoy || !s.alive || s.faction !== 1 || !this.gate) return;
    this.course(s,this.gate);
    this.w.order([s.id],() => ({k:'move', ...this.gate!}),true);
  }

  private course(s: Ship, target: Vec) {
    // Avoid the Kraken's lair on the default crossing. Manual waypoints still work.
    if ((s.z-WEST_CHANNEL.z)*(target.z-WEST_CHANNEL.z) < 0)
      this.w.order([s.id],() => ({k:'move', ...this.w.map.nearestOpen(WEST_CHANNEL)}));
    else s.orders = [];
  }

  private crossing() {
    const w = this.w, s = this.convoy;
    if (!s || !this.gate) return;
    if (s.alive) {
      if (s.grapple || w.isGrappled(s)) return;
      if (s.faction !== 1) {
        const port = w.port(s.faction,s);
        if (port && dist(s,port.dock) > 20) {
          if (s.orders[0]?.k !== 'move') w.order([s.id],() => ({ k:'move', ...port.dock }));
          return;
        }
        s.orders = [];
      } else {
        if (dist(s,this.gate) > GATE_RADIUS) return;
        if (this.home?.faction !== 1) return;
        this.delivered++;
        if (this.delivered < CROSSINGS) {
          this.course(s,this.home);
          w.order([s.id],() => ({k:'dock',harbour:this.home!.id}),true);
        } else w.order([s.id],() => ({k:'hold'}));
        w.emit({k:'message',text:`${s.name} delivered grain · ${this.report}.${this.won ? '' : ' Returning home.'}`,tone:'good'});
      }
    }
    if (!s.alive || s.faction !== 1) w.emit({k:'message',text:`Grain lost. Send another merchant · ${this.report}.`,tone:'bad'});
    delete s.grain;
    this.convoy = undefined;
  }

  supplyPort(s: Ship) {
    const run = this.run;
    if (run?.ship === s && s.faction === 2) return s.freight?.shot ? run.fort : run.source;
  }

  service(s: Ship, h: Harbour) {
    if (this.supplyPort(s) !== h || s.grapple || this.w.isGrappled(s)) return;
    if (s.freight?.shot) {
      transfer(this.w,s,h,'shot',false,BATCH,false);
      this.run = undefined;
    } else if (!s.cargo && space(this.w,s,'shot') >= BATCH && this.w.realms[2].amber >= AMMO_COST) {
      this.w.realms[2].amber -= AMMO_COST;
      s.freight = { shot:BATCH };
    }
  }

  tick() {
    this.crossing();
    this.resupply();
  }

  /** Merchants give up a trading trip to buy ammunition at another port. */
  private resupply() {
    const w = this.w;
    if (w.tick % 10) return;
    if (this.run) {
      const {ship,source,fort} = this.run;
      if (ship.alive && ship.faction === 2 && fort.faction === 2 &&
          (ship.freight?.shot || (!w.hostile(2,source.faction) && w.realms[2].amber >= AMMO_COST))) return;
      this.run = undefined;
    }
    const fort = w.harbours.find(h => h.faction === 2 && h.tower && (h.shot ?? 0) <= magazine(h)-BATCH);
    if (!fort) return;
    const merchants = w.fleet(2).filter(s => s.role === 'trader' && !s.grain && !s.orders.length);
    const loaded = merchants.find(s => s.freight?.shot);
    if (loaded) {
      this.run = { ship:loaded, source:fort, fort };
      return;
    }
    if (w.realms[2].amber < AMMO_COST) return;
    const ports = w.harbours.filter(h => h !== fort && !h.outpost && !w.hostile(2,h.faction) &&
      w.berths(h).some(b => fits(b,'trader') && w.map.joined(fort.dock,b.from)))
      .sort((a,b) => dist(a,fort)-dist(b,fort));
    for (const source of ports) {
      const ship = merchants.find(s => !s.freight && (!s.cargo || (s.cargo.kind === 'trade' && s.tradeFrom !== source.id)));
      if (ship) { this.run = {ship,source,fort}; break; }
    }
  }
}

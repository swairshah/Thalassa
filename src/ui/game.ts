import * as artillery from '../sim/artillery';
import { batteryPanel, equipment, foundry, laboratory, shade, stockpile } from './artillery';
import { channels, district, EXIT, shallow, deepHull, standardFit, type Channel } from '../sim/passage';
import { updatePanel, purpose } from './panel';
import { briefing, chart, plan } from './passage';
import { armoury, canChooseDock, cargoPanel, grainOrders, unloadPicker } from './cargo';
import { GATE_RADIUS } from '../sim/cyclades';
import { aboard, dockedAt, makeShot, transfer } from '../sim/supplies';
import type { Supply } from '../sim/types';
import { lesson, LESSON_COUNT, type Pupil } from './lessons';
import { Runtime, DIRECT, type Assignment } from '../doctrine/runtime';
import { BUILDABLE, BUILDING_LIST, BUILDINGS, civil, CLASSES, CRAFTS, FACTIONS, GEAR, POWERS } from '../sim/defs';
import { HALF, WORLD } from '../sim/map';
import { MISSIONS, spawnGroup, startMission, type Mission } from '../sim/missions';
import { DT, VIS, TOWER_DOWN, type Formation, type World } from '../sim/world';
import { angTo, clamp, dist, type Building, type Craft, type Gear, type Power, type Price, type FactionId, type Harbour, type Order, type Role, type Ship, type SimEvent, type Vec } from '../sim/types';
import { coast, repeats, ROOM, survey } from '../sim/plots';
import { View } from '../render/view';
import { compass, chartShips, chartTarget, chartWindow, vessel } from './helm';
import { chartSites, surveyChart } from './chart';
import { markShip, shimmer } from './marks';
import { Audio } from './audio';
import { API, makeEditor, TEMPLATE } from './editor';
import { BONE, GOLD, INK, RED, stamp, VIOLET } from './ink';
import { DEFS, em, ic, light, portraits, ship as relief, st } from './marble';
import { guide, type Step } from './guide';
import { capture, describe, readSlots, restore, SLOT_COUNT, writeSlot, type Save } from './saves';

const $ = (id: string) => document.getElementById(id)!;
const BATTLE_RATE = .22, MAX_SPEED = 8;
const EXAMPLE = 'for (const s of rams) s.ram(enemies.nearest(s))';
type Gfx = 'auto' | 'full' | 'low'; const GFX = 'thalassa.gfx';
const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const KEY = 'thalassa.doctrines', SHAPES: Formation[] = ['line', 'wedge', 'column'], GREEK = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa'];
const WINDS = ['Boreas', 'Kaikias', 'Apeliotes', 'Euros', 'Notos', 'Lips', 'Zephyros', 'Skiron'];
const words = (c: Partial<Price> & { fish?: number }) => [c.amber && `${c.amber} amber`, c.fish && `${c.fish} fish`].filter(Boolean).join(', ');
const paintings = ['move','stop','cargo','explore','amber','fish','town','fort','fight','board','ram','escort','repair','patrol','shape','ammo'] as const;
function tile(art: typeof paintings[number], label: string, tip: string, act: string, value = '', key = '', on = false, dim = false) {
  const i = paintings.indexOf(art);
  return `<button class="command ${on ? 'on' : dim ? 'no' : ''}" data-act="${act}" data-v="${value}" data-tip="${esc(label + (key ? ` (${key})` : '') + ' · ' + tip)}">
    <i style="background-position:${i%4*100/3}% ${Math.floor(i/4)*100/3}%"></i><span>${label}</span>${key ? `<kbd>${key}</kbd>` : ''}</button>`;
}
const POWER_KEYS: [Power, string][] = [['wrath', 'P'], ['mending', 'O'], ['fury', 'I'], ['wind', 'U'], ['fire','Y'], ['shield','J']];
const SHOTS = ['stone', 'fire-pots', 'quicklime'] as const, SHOT_NAME = { stone: 'Stone', 'fire-pots': 'Fire pots', quicklime: 'Quicklime' };
const DOCTRINE_EMBLEM: Record<string, string> = { 'repair-when-hurt': 'repair', 'board-and-bombard': 'board', 'standard-orders': 'standard', 'merchant-routine': 'coin', quartermaster: 'yard', 'protect-region': 'escort', 'fire-pots': 'pots', quicklime: 'lime', 'kraken-mind': 'trident' };
const WHAT = { fish: 'provisions', amber: 'amber' };

/** What the doctrine sheet shows: one assignment, your own orders, or the library. */
type Sheet = number | 'orders' | 'add' | null;
type Tab = 'buildings' | 'ships' | 'smithy' | 'workshop' | 'powers';
/** What a click would do with the ships you hold. */
interface Intent { say: string; more?: string; at: Vec; r: number; hull?: Ship; foe?: boolean; run(queue: boolean): void }
type Mode = null | 'unload' | 'move' | 'fish' | 'amber' | 'focus' | 'convoy' | 'explore' | 'fight' | 'board' | 'ram' | 'escort' | 'patrol' | 'region' | 'wrath' | 'mending' | 'shield' | 'place' | 'settle';
const MODE_TEXT: Record<Exclude<Mode, null>, string> = { unload:'Choose a friendly dock on the map or in the sidebar', shield: 'Click a friendly ship, tower or town to shield it. Esc cancels', move: 'Click open water to sail there', fish: 'Click a school of fish', amber: 'Click an amber beach', focus: 'Click a visible enemy inside a firing band. Esc cancels', convoy: 'Click a grain ship or drag over the merchants to protect', explore: 'Drag over the water to scout, or click to scout one point', fight: 'Click an enemy ship or harbour, or a place to fight your way to', board: 'Click an enemy ship to board it', ram: 'Click an enemy ship to ram it', escort: 'Click a friendly ship to escort', patrol: 'Click where the patrol should turn around', region: 'Drag a guard zone. Only ships assigned Protect Region will defend it', wrath: 'Click where the wave should break', mending: 'Click among the ships to mend', place: 'Click where it should stand', settle: 'Click an empty coast' };

declare global { interface Window { shell?: { fullscreen(): void; onSwipe(f: (d: string) => void): void } } }

const SHORT: Partial<Record<Role, string>> = { boat: 'Boat', trader: 'Merchant', scout: 'Scout', boarder: 'Marines', bomber: 'Catapult', fire: 'Fire Ship', flagship: 'Flagship' };
const rank = (id: string) => (id === 'passage' ? 0 : id === 'lessons' ? 1 : id === 'cyclades' ? 2 : 3);
/** Missions that begin with settlers and an empty coast. */
const SLATE = new Set(['cyclades', 'lessons']);

export class Game {
  w!: World; m!: Mission; rt = new Runtime(); view: View; audio = new Audio();
  sel = new Set<number>(); port: number | null = null; mode: Mode = null; shape: Formation = 'line'; speed = 1; paused = false; playing = false; sheet: Sheet = null; editing: string | null = null;
  private groups: Record<string, number[]> = {}; private acc = 0; private last = performance.now(); private ui = 0; private g: CanvasRenderingContext2D; private keys = new Set<string>(); private mouse = { x: innerWidth / 2, y: innerHeight / 2, in: false };
  private drag: { k: 'box' | 'order' | 'region' | 'pan'; x: number; y: number; at: Vec; moved: boolean; shift: boolean } | null = null;
  private pings: { x: number; z: number; c: string; t: number }[] = []; private floats: { x: number; z: number; text: string; c: string; t: number }[] = []; private html = new Map<string, string>(); private ed: ReturnType<typeof makeEditor> | null = null; private lastClick = { t: 0, id: 0 }; private logN = -1; private hinted = { doctrine: false };
  private tab: Tab = 'buildings'; private pane: 'main' | 'doctrines' = 'main'; private hover = ''; private art = portraits(); private step: Step | null = null; private alarm: { x: number; z: number; until: number } | null = null; private pupil!: Pupil; private bed: number | null = null; private foe: number | null = null; private placing: { h: Harbour; b: Building } | null = null; private hoverSite: { h: Harbour; b: Building; id: number; p: { x: number; y: number; z: number } } | null = null;
  private site: { h: number; id: number } | null = null; private aim: Intent | null = null;
  private pressed = false; private slots = new Map<string, number>(); private lift: { key: string; y: number; order: string[] } | null = null; private railKey = ''; private chart!: ReturnType<typeof surveyChart>;

  private frame = chartWindow();
  constructor() {
    this.view = new View($('gl') as HTMLCanvasElement); this.view.low = this.wantsLow(); this.g = ($('overlay') as HTMLCanvasElement).getContext('2d')!;
    for (const [id, src] of Object.entries(this.saved())) this.rt.define(id, src);
    $('ui').innerHTML = `${DEFS}<div id="bar" class="slab"><div id="wind"></div><div id="info"></div><div id="top"></div><div id="time"></div></div><button id="alert" class="hide" data-act="alert"></button><div id="feed"></div><form id="quill" class="slab hide">${ic('chisel')}<input type="text" spellcheck="false" aria-label="One-line order"></form>
      <div id="side" class="slab">
        <div id="resizeSide" role="separator" aria-label="Sidebar width" aria-orientation="vertical" aria-keyshortcuts="Shift+Tab" tabindex="0" title="Drag to resize · Double-click to reset · Shift+Tab then left/right arrows"></div>
        <div id="map"><canvas width="440" height="440"></canvas></div>
        <div id="commands"><div id="task" class="hide"></div><div id="ctx"></div><div id="rail" class="hide"></div><div id="sand"></div></div>
      </div><div id="sheet" class="slab hide"></div>
      <div id="editor" class="slab hide"><header><select data-change="open" aria-label="Doctrine"></select><button class="act" data-act="new">New</button><button class="act" data-act="fork">Duplicate</button><button class="act" data-act="erase">Delete</button><button class="act main" data-act="save">Run <b>⌘↵</b></button><button class="act" data-act="closeEditor">Close</button></header><div class="body"><div class="code"></div><div class="api">${API.map(([h, l]) => `<h4>${h}</h4>${l.map(([s, d]) => `<code>${esc(s)}</code>${d}`).join('')}`).join('')}</div></div><div class="stat"></div><div class="log"></div></div><div id="menu"></div><div id="over" class="modal hide"></div><div id="tip" class="hide"></div>`;
    this.bind(); this.view.onThunder = () => this.audio.play('thunder', 0.8);
    this.start(MISSIONS[0], false); this.menu(); requestAnimationFrame(this.loop);
  }
  private saved(): Record<string, string> { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } }
  private put(id: string, el: string, force = false) { if (this.html.get(id) === el || (this.pressed && !force)) return; const e = $(id), a = document.activeElement; if (a && e.contains(a) && /INPUT|SELECT/.test(a.tagName)) return; this.html.set(id, el); if (id === 'ctx' || id === 'task') updatePanel(e, el); else e.innerHTML = el; }

  start(m: Mission, play = true, loaded?: ReturnType<typeof restore>) {
    this.saveList = [];
    this.drag = this.hoverSite = this.lift = null;
    this.keys.clear();
    this.acc = this.ui = 0;
    delete $('over').dataset.seen;
    this.firstHauls.clear(); this.beforeHelp = null; this.lastThreat = -Infinity;
    this.foundryAt = this.loading = this.refit = undefined;
    this.group = 'light';
    this.armsTab = this.choosingPort = this.shipOrders = undefined;
    this.cargoSize = 0;
    this.convoyDetour = false;
    this.foe = this.site = this.aim = this.bed = null; this.pane = 'main'; this.alarm = null; this.view.follow = null; this.view.tiltBias = 0;
    this.m = m;
    if (loaded) { this.rt = loaded.rt; this.w = loaded.w; }
    else { this.w = startMission(m, this.rt); this.w.step(); }
    this.alert = null; this.quiet = 0; this.view.start(this.w, m.sky); this.sel.clear(); this.port = null; this.groups = {}; this.pings = []; this.floats = []; this.playing = play; this.paused = false; this.speed = 1; this.setMode(null); this.show(null); this.slots.clear(); $('feed').innerHTML = ''; $('over').classList.add('hide'); this.html.clear();
    if (!play) { this.rt.assign('board-and-bombard'); this.rt.assign('repair-when-hurt'); }
    const f = this.w.fleet(1).filter((s) => !civil(s.role)), c = this.mid(f); this.tab = 'buildings'; this.step = null; this.view.look(c.x, c.z, play ? 150 : 125, m.id === 'strait' ? 0.25 : 0.5, true); if (play) for (const s of f) this.sel.add(s.id);
    this.chart = this.survey(); light(this.view.env.hour);
    if (play && SLATE.has(m.id)) { const c = this.mid(this.w.fleet(1)); this.view.look(c.x, c.z, 120, m.id === 'lessons' ? 0.9 : 0.4, true); }
    if (play && this.w.passage) {
      this.paused = true; this.sel.clear();
      this.view.look(-252, 0, 295, 0, true);
    }
    $('commands').scrollTop = 0;
    this.pupil = { w: this.w, sel: [], at: this.view.at, from: { ...this.view.goal }, mem: {} };
    if (loaded) {
      const c = loaded.commands;
      this.sel = c.selection; this.groups = c.groups; this.port = c.port; this.site = c.site;
      this.shape = c.shape; this.speed = c.speed; this.acc = c.acc; this.firstHauls = c.firstHauls;
      Object.assign(this.pupil, c.pupil);
      this.view.look(c.camera.x, c.camera.z, c.camera.d, c.camera.yaw, true);
      this.view.tiltBias = c.tilt; this.view.follow = c.follow;
      this.paused = true;
      if (this.w.over) $('over').dataset.seen = '1';
      this.say('Game loaded · Paused · Space to resume', 'good');
    } else if (m.id === 'lessons') {
      // Mark a landing place that is allowed, in sight and clear of the ships.
      this.w.step(); let b = 1e9; const f = this.w.fleet(1), who = f.find((q) => q.role === 'trader')!;
      for (let x = -160; x <= 160; x += 5) for (let z = -160; z <= 160; z += 5) { const q = { x: who.x + x, z: who.z + z }, c = coast(this.w.map, this.w.harbours, q); if ('no' in c || this.w.canSettle(1, who, c)) continue; const d = Math.hypot(x, z) + (f.some((k) => dist(k, c) < 26) ? 500 : 0); if (d < b) { b = d; this.pupil.mem.sx = c.x; this.pupil.mem.sz = c.z; } }
    }
    document.body.classList.toggle('playing', play); if (play) $('menu').classList.add('hide');
  }
  private menu() { this.playing = false; $('menu').classList.remove('hide'); this.closeEditor(); document.body.classList.remove('playing'); $('over').classList.add('hide'); this.put('menu', `<h1>${st('Thalassa', innerWidth < 1200 ? 62 : 78)}</h1><p>Raise a town, build a fleet, and write the doctrine it fights by.</p><div class="ms"><button class="slab" data-act="loadGame"><h3>Load game</h3><span>Saved missions</span></button>${[...MISSIONS].sort((a, b) => rank(a.id) - rank(b.id)).map((m) => `<button class="slab" data-act="play" data-id="${m.id}"><h3>${m.title}</h3><span>${m.kicker}</span><p>${m.brief}</p></button>`).join('')}</div><div class="foot"><button data-act="help">How to play</button><button data-act="mute">${this.soundLabel()}</button></div>${this.gfxPick()}`); }
  private beforeHelp: boolean | null = null;
  private soundLabel() { return this.audio.muted ? 'Sound: off' : 'Sound: on'; }
  private help() {
    this.keys.clear(); this.beforeHelp ??= this.paused; this.paused = true;
    const o = $('over'); o.classList.remove('hide');
    o.innerHTML = `<div class="slab">${this.playing ? `<h2>${this.m.title}</h2>
      <div class="row"><button data-act="saveGame">Save game</button><button data-act="loadGame">Load game</button></div>
      ${this.m.objectives(this.w).map((o) => `<p>${o.done ? '✓ ' : ''}${o.text}${o.progress && !o.done ? `, <em>${o.progress.replace('/', ' of ')}</em>` : ''}</p>`).join('')}` : ''}<h2>Shortcuts</h2><table>${[['Left click, drag', 'Select ships. Double-click selects every ship of that type on screen.'], ['Right click', 'Smart order: sail, attack, gather, repair or assault, depending on the target. Drag to set facing and width. Shift queues.'], ['? (Shift + /), Esc', 'Show shortcuts, close or cancel'], ['WASD or arrows, Q E, wheel', 'Move, turn and zoom the camera. Period follows the selection.'], ['F B R', 'Fight toward, board, ram'], ['G T H X K', 'Escort, patrol, guard, repair, stop'], ['V, C', 'Change formation, change what catapults throw'], ['Tab, N', 'Open your town, follow the next step'], ['Shift + Tab', 'Resize the sidebar with left/right arrows. Tab to finish.'], ['U O P', 'Sea: wind, healing, wave'], ['Y J I', 'War: fire, shield, war cry'], ['Z', 'Draw a guard zone. Select warships, then L → Add → Protect Region to defend it.'], ['⌃1 to ⌃9, 1 to 9', 'Save and recall a group'], ['Space, + −', 'Pause and change speed. You can give orders while paused.'], ['Enter, `', 'Type a one-line order, open the code editor']].map(([a, b]) => `<tr><td>${a}<td>${b}`).join('')}</table><p>Ships use the wind and grow tired when they sprint. Rams do the most damage to a flank at speed. Weaken a crew with arrows before you board. Knock down a harbour’s towers, then send marines.</p><p>Ships wait for orders. To start a repeating job, click a boat, then click a patch. Drag a box over the sea to have the selected ships scout it. Click a building in your town to use it.</p><p>Doctrines (L) shows every script steering your ships, strongest first. Drag one to move it. Anything above the red block, which stands for your own orders, can overrule you.</p>${this.gfxPick()}<div class="settings-actions"><button class="main" data-act="resume">${this.playing ? 'Back to mission' : 'Done'}</button><button type="button" data-act="mute">${this.soundLabel()}</button>${this.playing ? '<button data-act="leave">Leave mission…</button>' : ''}</div></div>`;
  }

  private saveList: Save[] = [];
  private saving = false;
  private async slotsMenu(write: boolean) {
    this.beforeHelp ??= this.paused;
    this.paused = true;
    this.keys.clear();
    const o = $('over');
    o.classList.remove('hide');
    o.innerHTML = '<div class="slab"><p>Reading saved games…</p></div>';
    const pending = o.firstChild;
    const back = `<button data-act="${this.playing ? 'help' : 'resume'}">Back</button>`;
    try {
      const saves = await readSlots();
      if (o.firstChild !== pending || o.classList.contains('hide')) return;
      this.saveList = saves;
      const buttons = Array.from({ length: SLOT_COUNT }, (_, i) => {
        const slot = i + 1, save = saves.find(s => s.slot === slot);
        return `<button data-act="${write ? 'writeSlot' : 'readSlot'}" data-id="${slot}" ${!write && !save ? 'disabled' : ''}>
          <b>${slot}</b><span>${save ? describe(save) : 'Empty slot'}</span></button>`;
      });
      const hint = write ? 'Choose a slot on this device.' : saves.length ? 'Games load paused. Press Space to resume.' : 'No saved games on this device yet.';
      o.innerHTML = `<div class="slab"><h2>${write ? 'Save' : 'Load'} game</h2><p>${hint}</p><div class="save-slots">${buttons.join('')}</div>${back}</div>`;
    } catch {
      if (o.firstChild === pending) o.innerHTML = `<div class="slab"><p>Could not read local saves. Check storage access and try again.</p>${back}</div>`;
    }
  }

  private async chooseSlot(slot: number, write: boolean, confirmed: boolean) {
    const o = $('over'), save = this.saveList.find(s => s.slot === slot);
    if (this.saving || (write ? !this.playing : !save)) return;
    if (!confirmed && save && (write || this.playing)) {
      o.innerHTML = `<div class="slab"><h2>${write ? 'Replace' : 'Load'} slot ${slot}?</h2>
        <p>${describe(save)}</p><p>${write ? 'The previous save in this slot will be lost.' : 'Unsaved progress in this mission will be lost.'}</p>
        <div class="row"><button data-act="${write ? 'saveGame' : 'loadGame'}">Cancel</button>
        <button class="main" data-act="${write ? 'writeSlot' : 'readSlot'}" data-id="${slot}" data-confirm="yes">${write ? 'Replace' : 'Load game'}</button></div></div>`;
      return;
    }
    if (!write) {
      let loaded;
      try { loaded = restore(save!, this.saved()); }
      catch {
        o.innerHTML = '<div class="slab"><p>This save is damaged or incompatible with this version.</p><button data-act="loadGame">Back</button></div>';
        return;
      }
      this.closeEditor();
      this.start(loaded.m, true, loaded);
      return;
    }
    this.saving = true;
    o.innerHTML = '<div class="slab"><p>Saving…</p></div>';
    try {
      const written = await writeSlot(capture(slot, this.m, this.w, this.rt, {
        camera: this.view.goal, tilt: this.view.tiltBias, follow: this.view.follow,
        selection: this.sel, groups: this.groups, port: this.port, site: this.site,
        shape: this.shape, speed: this.speed, acc: this.acc, firstHauls: this.firstHauls,
        pupil: { from: this.pupil.from, mem: this.pupil.mem },
      }), save?.savedAt);
      if (!written) {
        o.innerHTML = '<div class="slab"><p>This slot changed in another window. Nothing was overwritten.</p><button data-act="saveGame">Refresh slots</button></div>';
        return;
      }
      this.act('resume', {});
      this.say(`Game saved in slot ${slot}`, 'good');
    } catch {
      o.innerHTML = '<div class="slab"><p>Could not save. Check free space and doctrine memory. Your previous saves are unchanged.</p><button data-act="saveGame">Back</button></div>';
    } finally { this.saving = false; }
  }

  // ---------- detail
  private gfx = (localStorage.getItem(GFX) ?? 'auto') as Gfx; private slow = 0;
  private soft() { const g = this.view.r.getContext(), x = g.getExtension('WEBGL_debug_renderer_info'); return x ? /swiftshader|llvmpipe|basic render|software|warp/i.test(String(g.getParameter(x.UNMASKED_RENDERER_WEBGL))) : false; }
  private wantsLow() { return this.gfx === 'low' || (this.gfx === 'auto' && this.soft()); }
  private setGfx(v: Gfx) { this.gfx = v; this.slow = 0; localStorage.setItem(GFX, v); this.view.setLow(this.wantsLow()); document.body.classList.toggle('low', this.view.low); }
  /** A machine that cannot keep up gets low detail without having to find the setting. */
  private keepUp(real: number) { if (this.gfx !== 'auto' || this.view.low || document.hidden || !this.playing) return; this.slow = real > 1 / 24 ? this.slow + real : Math.max(0, this.slow - real * 2); if (this.slow > 5) { this.view.setLow(true); document.body.classList.add('low'); this.say('Switched to low detail so the game runs faster. Change it in the menu.'); } }
  private gfxPick() { return `<p class="gfx">Graphics ${(['auto', 'full', 'low'] as Gfx[]).map((v) => `<button data-act="gfx" data-v="${v}" class="${this.gfx === v ? 'on' : ''}">${{ auto: 'Automatic', full: 'Full', low: 'Low detail' }[v]}</button>`).join('')}</p>`; }

  // ---------- loop
  private advance(real: number) {
    if (this.paused || (this.w.over && this.playing && !$('over').classList.contains('hide'))) return 0;
    const run = real * (this.playing ? BATTLE_RATE * this.speed : 1);
    this.acc += run;
    while (this.acc >= DT - 1e-10) { this.w.step(); this.acc = Math.max(0,this.acc - DT); }
    return run;
  }
  private loop = () => {
    requestAnimationFrame(this.loop); const n = performance.now(), real = Math.min(0.1, (n - this.last) / 1000); this.last = n; this.keepUp(real);
    const run = this.advance(real);
    for (const e of this.w.events.splice(0)) this.event(e);
    if (this.w.over && !this.playing && !this.paused) this.start(MISSIONS[0], false);
    for (const id of this.sel) { const s = this.w.get(id); if (!s || s.faction !== 1) this.sel.delete(id); }
    const convoy = this.w.passage;
    if (this.w.cyclades?.convoy?.id === this.view.follow && this.w.cyclades?.convoy?.faction !== 1) this.view.follow = null;
    if (convoy?.grain.some(s => s.id === this.view.follow && (!s.alive || s.faction !== 1))) {
      this.view.follow = convoy.available.find(s => s.orders[0]?.k === 'move')?.id ?? null;
    }
    this.camera(real); this.view.rings = this.rings(real); this.view.frame(this.acc / DT, run, real);
    if (this.playing && run > 0) this.harbourSounds();
    this.audio.tick(real); this.overlay(real);
    if (this.playing && (this.ui -= real) < 0) { this.ui = 0.12; this.hud(); this.alerts(); }
    if (this.playing) this.rail(real);
    if (this.playing && this.w.over && $('over').classList.contains('hide') && !$('over').dataset.seen) this.end();
  };
  private end() { const o = this.w.over!, r = this.w.realms[1], e = $('over'); e.dataset.seen = '1'; this.audio.play(o.won ? 'win' : 'lose'); this.closeEditor(); e.classList.remove('hide'); e.innerHTML = `<div class="slab"><h2>${o.won ? 'Victory' : 'Defeat'}</h2><p>${o.text}</p><div class="stats num">${[[r.sunk, 'sunk'], [r.captured, 'captured'], [r.lost, 'lost'], [`${Math.floor(this.w.time / 60)}:${String(Math.floor(this.w.time % 60)).padStart(2, '0')}`, 'duration']].map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join('')}</div><div class="row"><button class="main" data-act="play" data-id="${this.m.id}">Play again</button><button data-act="menu">Missions</button><button data-act="resume">Keep sailing</button></div></div>`; }
  /** Moves the camera by a distance on screen, in pixels. */
  private pan(dx: number, dy: number) { const v = this.view.goal, k = (v.d * 0.69) / innerHeight, c = Math.cos(v.yaw), n = Math.sin(v.yaw), x = dx * k, z = (dy * k) / Math.sin(this.view.pitch(v.d)); this.view.follow = null; v.x += x * c + z * n; v.z += -x * n + z * c; }
  private camera(dt: number) {
    if (!this.playing) { const f = this.w.fleet(1), c = this.mid(f.length ? f : this.w.ships); const v = this.view; v.look(v.goal.x + (c.x - v.goal.x) * dt * 0.4, v.goal.z + (c.z - v.goal.z) * dt * 0.4, 112, v.goal.yaw + dt * 0.035); return; }
    const K = this.keys, v = this.view.goal, sp = v.d * 0.95 * dt; let x = 0, z = 0; if (K.has('KeyW') || K.has('ArrowUp')) z--; if (K.has('KeyS') || K.has('ArrowDown')) z++; if (K.has('KeyA') || K.has('ArrowLeft')) x--; if (K.has('KeyD') || K.has('ArrowRight')) x++;
    if (this.mouse.in && !this.drag && document.hasFocus() && document.elementFromPoint(this.mouse.x,this.mouse.y)?.id === 'gl') { if (this.mouse.x < 3) x--; if (this.mouse.x > innerWidth - 4) x++; if (this.mouse.y < 3) z--; if (this.mouse.y > innerHeight - 4) z++; }
    if (K.has('KeyQ')) v.yaw -= dt * 1.4; if (K.has('KeyE')) v.yaw += dt * 1.4;
    if (x || z) { this.view.follow = null; const c = Math.cos(v.yaw), s = Math.sin(v.yaw); v.x += (x * c + z * s) * sp; v.z += (-x * s + z * c) * sp; }
  }
  private firstHauls = new Set<string>();
  private pauseOnContact = localStorage.getItem('thalassa.contact') === 'true';
  private event(e: SimEvent) {
    if (e.k === 'harbourHit') {
      if (this.playing && e.faction === 1) this.danger();
      return;
    }
    if (e.k === 'hit') this.struck(e.ship);
    this.view.event(e); if (!('x' in e) && !['harbour', 'towerDown', 'wave', 'message', 'upgraded', 'built', 'found', 'power'].includes(e.k)) return;
    const at = this.view.at, vol = (x: number, z: number) => this.w.visible(1, x, z) ? clamp(1.25 - Math.hypot(x - at.x, z - at.z) / 260, 0, 1) * clamp(150 / at.d, 0.2, 1) : 0, A = (k: string, x: number, z: number, m = 1) => { const p = this.view.project(x, 0, z); this.audio.play(k, vol(x, z) * m, clamp((p.x / innerWidth) * 2 - 1, -1, 1) * 0.7); };
    if (!this.playing) return;
    switch (e.k) {
      case 'shot': A(e.kind, e.x, e.z); this.audio.heat = Math.min(3, this.audio.heat + 0.05 * vol(e.x, e.z)); break;
      case 'impact': A(e.kind === 'arrows' || e.kind === 'bolt' ? 'arrows' : e.hit ? 'crack' : 'splash', e.x, e.z, e.kind === 'arrows' ? 0.3 : 0.9); break;
      case 'ram': A('ram', e.x, e.z); this.audio.heat += 0.5; break;
      case 'sunk': A('sunk', e.x, e.z); if (e.faction === 1) this.say(`${e.name} was sunk`, 'bad'); else if (this.w.byId.get(e.by)?.faction === 1) this.say(`${this.w.byId.get(e.by)!.name} sank ${e.name}`, 'good'); break;
      case 'captured': {
        const s = this.w.get(e.ship);
        if (e.to === 1) {
          this.say(`${e.name} captured · ${s?.cls.name} · ${s ? Math.ceil(s.hull/s.maxHull*100) : 0}% hull · holding fire`, 'good');
          this.audio.play('horn', 0.7); this.floats.push({ x: e.x, z: e.z, text: `Captured · ${s?.cls.name ?? e.name}`, c: '#ffe2a6', t: 0 });
        } else if (e.from === 1) {
          this.audio.play('danger');
          if (s?.grain) this.warn(`Board ${e.name} before it reaches the enemy port`, e, s.id);
          else this.say(`${e.name} was taken by the enemy`, 'bad');
        }
        break;
      }
      case 'harbour': this.audio.play(e.from === 1 ? 'danger' : 'horn'); if (e.to === 1) this.say(`${e.name} is yours`, 'good'); else if (e.from === 1) this.say(`${e.name} has fallen`, 'bad'); else this.say(`${e.name} was taken by the ${FACTIONS[e.to].name}`); break;
      case 'towerDown': { const h = this.w.harbours[e.harbour]; A('ram', h.x, h.z); if (h.faction === 1) this.say(`The towers at ${h.name} are down`, 'bad'); else if (this.w.visible(1, h.x, h.z)) this.say(`The towers at ${h.name} are down. Send marines.`, 'good'); break; }
      case 'built': if (e.faction === 1) {
        this.say(`${this.w.get(e.ship)?.name} launched at ${this.w.harbours[e.harbour].name}`);
        this.audio.play('launch',.82);
      } break;
      case 'treasure': if (e.faction === 1) {
        const reward = `+${e.amount} ${e.resource}`;
        A('coin', e.x, e.z);
        this.floats.push({ x: e.x, z: e.z, text: reward, c: '#ffd75e', t: 0 });
        this.say(`${this.w.byId.get(e.ship)?.name ?? 'Treasure'} · ${reward}`, 'good');
      } break;
      case 'delivered': if (e.faction === 1) {
        A('coin', e.x, e.z, 0.35);
        this.floats.push({ x: e.x, z: e.z, text: `+${e.amount} ${this.w.passage ? e.what : WHAT[e.what]}`, c: e.what === 'fish' ? '#9be3ea' : e.what === 'amber' ? '#ffb347' : '#ffd75e', t: 0 });
        const port = this.w.port(1,e);
        if (port?.stores) {
          this.say(`${port.name} received ${e.amount} ${e.what} · stored locally`, 'good');
        } else if (this.w.passage && !this.firstHauls.has(e.what)) {
          this.firstHauls.add(e.what);
          this.say(e.what === 'fish' ? `+${e.amount} fish · Select a merchant at Paros to add swordsmen.` : `+${e.amount} amber · Build a Workshop at Paros to launch archers.`, 'good');
        }
      } break;
      case 'upgraded': { const h = this.w.harbours[e.harbour]; if (h.faction === 1) { this.say(`${e.what} finished at ${h.name}`, 'good'); this.audio.play('finished', 0.8); this.floats.push({ x: h.x, z: h.z, text: `${e.what} finished`, c: '#ffe2a6', t: 0 }); } break; }
      case 'founded': this.chart = this.survey(); if (e.faction === 1) { const h = this.w.harbours[e.harbour]; this.say(`${h.name} founded`, 'good'); this.audio.play('horn', 0.8); this.sel.clear(); this.port = h.id; this.site = this.foe = this.bed = null; this.tab = 'buildings'; } break;
      case 'alarm': {
        if (e.interception && this.pauseOnContact) this.paused = true;
        this.warn(e.text, e, e.ship, e.interception, e.fort); this.ping(e, RED);
        this.alarm = { x: e.x, z: e.z, until: performance.now() + 12000 }; this.audio.play('danger'); break;
      }
      case 'fitted': if (e.faction === 1) this.floats.push({ x: e.x, z: e.z, text: `${GEAR[e.what].name} fitted`, c: '#ffe2a6', t: 0 }); break;
      case 'scouted': if (e.faction === 1) this.say(`${this.w.get(e.ship)?.name ?? 'Your ship'} has seen the whole area`, 'good'); break;
      case 'found': if (e.faction === 1) { this.say(e.what === 'amber' ? 'Amber found' : 'Fishing ground found', 'good'); this.audio.play('coin', 0.5); this.ping(e, GOLD); } break;
      case 'power': if (e.faction === 1) { this.say(POWERS[e.what].name, 'good'); this.audio.play(e.what === 'wrath' ? 'thunder' : 'horn', 0.9); } break;
      case 'wave': this.say(`Wave ${e.n} of ${e.of} is coming`, 'bad'); this.audio.play('danger'); break;
      case 'message': this.say(e.text, e.tone); break;
    }
  }
  // ---------- alerts
  private lastThreat = -Infinity;
  private danger() {
    if (this.w.time - this.lastThreat > 12) this.audio.play('danger');
    this.lastThreat = this.w.time;
  }
  private harbourSounds() {
    const at = this.view.at;
    let closest = 205, site: Vec | undefined;
    for (const h of this.w.harbours) {
      if (h.faction !== 1) continue;
      const calm = this.w.time - h.lastHitAt;
      const job = h.queue[0];
      const work = h.works && calm > 5 ? h.works.plot ?? h
        : job?.t > 0 ? job.site : null;
      if (work && dist(at,work) < closest) { closest = dist(at,work); site = work; }
    }
    if (site) {
      const pan = this.view.project(site.x,2,site.z).x / innerWidth * 2 - 1;
      this.audio.play('hammer', (1-closest/205)*clamp(200/at.d,.32,1),clamp(pan,-.9,.9));
    }
  }
  private alert: { text: string; at: Vec; ship?: number; foes: Ship[]; until: number; interception?: boolean; fort?: number } | null = null; private quiet = 0;
  /** Trouble stays under the bar until it is dealt with or old. Clicking it goes there with your warships in hand. */
  private warn(text: string, at: Vec, ship?: number, interception = false, fort?: number) { this.alert = { text, at: { x: at.x, z: at.z }, ship, interception, fort, foes: fort !== undefined ? [] : this.w.ships.filter((q) => q.alive && this.w.hostile(1, q.faction) && dist(q, at) < 220), until: this.w.time + 30 }; }
  private struck(id: number) {
    const s = this.w.byId.get(id);
    if (s?.faction !== 1 || !this.playing) return;
    this.danger();
    if (!s.alive || this.w.time < this.quiet || this.alert) return;
    const p = this.view.project(s.x, 2, s.z); if (p.on && p.x > 0 && p.y > 40 && p.x < $('side').offsetLeft && p.y < innerHeight) return;
    this.quiet = this.w.time + 25; this.warn(`${s.name} is under attack`, s, s.id); this.ping(s, RED); this.alarm = { x: s.x, z: s.z, until: performance.now() + 8000 };
  }
  private alerts() {
    const a = this.alert, el = $('alert');
    if (a && (this.w.time > a.until || (a.foes.length && a.foes.every(q => !q.alive || q.faction === 1)))) this.alert = null;
    el.classList.toggle('hide', !this.alert);
    if (!this.alert) return;
    const hint = this.alert.interception ? (this.paused ? ' · Space to resume' : ' · Space to pause') : '';
    const boat = this.alert.ship && this.w.get(this.alert.ship);
    const guard = boat && boat.faction === 1 && !boat.grain && civil(boat.role) ? this.w.passage?.escortFor(boat) : null;
    const help = boat && guard?.idle && !guard.assigned ? `<b data-act="guardBoat" data-id="${boat.id}" data-v="${guard.idle.id}">Send ${esc(guard.idle.name)} to escort</b>` : '';
    this.put('alert', `${esc(this.alert.text + hint)}<b>Go there</b>${help}`);
  }
  private convoyDetour = false;
  private answer() {
    if (this.w.passage?.grain.some(s => s.id === this.view.follow)) this.convoyDetour = true;
    this.view.follow = null;
    const a = this.alert; if (!a) return; this.alert = null;
    if (a.fort !== undefined) {
      const h = this.w.harbours.find(h => h.faction === 1 && h.plots.some(p => p.id === a.fort));
      this.view.look(a.at.x,a.at.z,140);
      if (h) { this.setMode(null); this.visit(h,a.fort); }
      return;
    }
    const own = a.ship ? this.w.get(a.ship) : undefined, at = own?.alive ? own : a.at, foe = this.w.ships.filter((q) => q.alive && this.w.hostile(1, q.faction) && this.w.visible(1, q.x, q.z)).sort((p, q) => dist(p, at) - dist(q, at))[0], to = foe && dist(foe, at) < 260 ? foe : at;
    this.port = null;
    this.sel = new Set(this.w.fleet(1).filter(q => !civil(q.role) && dist(q, to) < (this.w.passage ? 180 : 320)).map(q => q.id));
    this.view.look(to.x, to.z, this.w.passage ? 280 : 170); this.foe = null;
    if (this.sel.size && foe) this.say(own?.grain && own.faction !== 1 ? 'Press B and click the captured grain ship.' : 'Warships selected. Right-click an enemy to attack.');
  }
  say(t: string, tone = '') { const d = document.createElement('div'); d.className = tone; d.textContent = t; const f = $('feed'); f.append(d); while (f.children.length > 2) f.firstChild!.remove(); setTimeout(() => d.remove(), 4500); }

  // ---------- input
  private bind() {
    const c = $('gl'), ui = $('ui');
    $('task').addEventListener('change', e => {
      const input = e.target as HTMLInputElement;
      if (input.dataset.change !== 'contact') return;
      this.pauseOnContact = input.checked;
      localStorage.setItem('thalassa.contact', String(input.checked));
      input.blur();
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault()); ui.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('pointerdown', () => this.audio.wake()); addEventListener('keydown', () => this.audio.wake()); addEventListener('blur', () => this.keys.clear()); document.addEventListener('pointerleave', () => (this.mouse.in = false));
    addEventListener('pointermove', (e) => { this.mouse = { x: e.clientX, y: e.clientY, in: true }; const d = this.drag; if (d) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) d.moved = true; if (d.k === 'pan') { this.pan(-e.movementX, -e.movementY); } } this.tip(); });
    c.addEventListener('pointerdown', (e) => {
      if (!this.playing) return; (document.activeElement as HTMLElement)?.blur?.(); c.setPointerCapture(e.pointerId); const at = this.view.ground(e.clientX, e.clientY), right = e.button === 2 || (e.button === 0 && e.ctrlKey), b = { x: e.clientX, y: e.clientY, at, moved: false, shift: e.shiftKey };
      if (e.button === 1) this.drag = { k: 'pan', ...b };
      else if (this.mode === 'unload') this.target(at,e.clientX,e.clientY,e.shiftKey);
      else if (right) { if (this.mode) this.setMode(null); else this.drag = { k: 'order', ...b }; }
      else if (this.mode === 'convoy' || this.mode === 'explore') this.drag = { k: 'box', ...b }; else if (this.mode === 'region') this.drag = { k: 'region', ...b }; else if (this.mode) this.target(at, e.clientX, e.clientY, e.shiftKey); else this.drag = { k: 'box', ...b };
    });
    c.addEventListener('pointerup', (e) => {
      const d = this.drag; this.drag = null; if (!d) return; const to = this.view.ground(e.clientX, e.clientY);
      if (d.k === 'box') this.pick(d, e); if (d.k === 'order') this.smart(d.at, d.x, d.y, d.moved ? to : null, d.shift);
      if (d.k === 'region') { const r = Math.max(35, dist(d.at, to)), used = this.w.regions.map((q) => q.name), name = GREEK.find((q) => !used.includes(q)) ?? `Region ${used.length + 1}`; this.w.regions.push({ name, x: d.at.x, z: d.at.z, r });
        const doc = this.pendingRegion; this.setMode(null);
        if (doc) this.act('assign', {id:doc});
        else this.say(`${name} drawn. To defend it: select ships → L → Add → Protect Region.`); this.audio.play('order'); }
    });
    // A pinch or a mouse wheel zooms. A swipe moves the camera.
    let kind: 'zoom' | 'pan' = 'zoom', last = -999;
    c.addEventListener('wheel', (e) => {
      e.preventDefault(); if (!this.playing) return; const g = this.view.goal, now = performance.now(), notch = (e as WheelEvent & { wheelDeltaY: number }).wheelDeltaY;
      if (e.ctrlKey) kind = 'zoom'; else if (now - last > 180) kind = e.deltaMode || (!e.deltaX && notch && notch % 120 === 0) ? 'zoom' : 'pan'; last = now;
      if (kind === 'pan') return this.pan(e.deltaX, e.deltaY);
      const b = this.view.ground(e.clientX, e.clientY), k = Math.exp(clamp(e.deltaY, -60, 60) * (e.ctrlKey ? 0.012 : 0.0035)), d = clamp(g.d * k, 32, 620), q = 1 - d / g.d; if (this.view.follow === null && q > 0) { g.x += (b.x - g.x) * q; g.z += (b.z - g.z) * q; } g.d = d;
    }, { passive: false });
    window.shell?.onSwipe((d) => this.playing && this.pan(({ left: -1, right: 1 }[d] ?? 0) * innerWidth * 0.4, ({ up: -1, down: 1 }[d] ?? 0) * innerHeight * 0.4));
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('keydown', (e) => this.key(e));
    ui.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-act]');
      if (!b || (b instanceof HTMLButtonElement && b.disabled) || (!$('over').classList.contains('hide') && !$('over').contains(b))) return;
      this.audio.play('click'); this.act(b.dataset.act!, b.dataset, e);
      if (b instanceof HTMLButtonElement) b.blur();
    });
    ui.addEventListener('pointerdown', (e) => { this.pressed = true; this.grab(e); }, true); addEventListener('pointerup', () => setTimeout(() => (this.pressed = false))); addEventListener('pointercancel', () => (this.pressed = false));
    ui.addEventListener('keydown', (e) => { const g = (e.target as Element).closest?.('[data-slide]') as HTMLElement | null; if (!g || !/Arrow(Left|Right)/.test(e.key)) return; e.preventDefault(); const k = g.dataset.slide!; this.set(k, Number(this.open()?.params[k]) + (e.key === 'ArrowLeft' ? -1 : 1) * Number(g.dataset.step)); ($('sheet').querySelector(`[data-slide="${k}"]`) as HTMLElement | null)?.focus(); e.stopPropagation(); });
    ui.addEventListener('change', (e) => { const t = e.target as HTMLInputElement; if (t.dataset.change === 'open') this.openEditor(t.value); if (t.dataset.change === 'mind') { this.rt.assignments = this.rt.assignments.filter((a) => a.faction !== 2 || a.system); if (t.value) this.rt.assign(t.value, { faction: 2 }); t.blur(); } });
    this.quill.addEventListener('blur', () => $('quill').classList.add('hide'));
    ui.addEventListener('submit', (e) => { e.preventDefault(); const i = this.quill; this.quick(i.value); if (!i.classList.contains('bad')) { i.value = ''; i.blur(); } });
    const grip = $('resizeSide'), widthKey = 'thalassa.sidebar', initial = 292;
    const resizeSide = (width: number, save = false) => {
      const max = Math.max(256, Math.min(392, Math.floor(innerWidth * .36)));
      const value = clamp(Math.round(width),256,max);
      document.documentElement.style.setProperty('--side-w',`${value}px`);
      grip.setAttribute('aria-valuemin','256');
      grip.setAttribute('aria-valuemax',String(max));
      grip.setAttribute('aria-valuenow',String(value));
      if (save) localStorage.setItem(widthKey,String(value));
    };
    const restore = () => resizeSide(Number(localStorage.getItem(widthKey)) || initial);
    restore();
    addEventListener('resize',restore);
    grip.onpointerdown = e => { if (!e.button) grip.setPointerCapture(e.pointerId); };
    grip.onpointermove = e => { if (grip.hasPointerCapture(e.pointerId)) resizeSide(innerWidth - e.clientX); };
    grip.onlostpointercapture = () => resizeSide($('side').offsetWidth,true);
    grip.ondblclick = () => resizeSide(initial,true);
    grip.onkeydown = e => {
      if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
      e.stopPropagation(); e.preventDefault();
      resizeSide($('side').offsetWidth + (e.key === 'ArrowLeft' ? 12 : -12),true);
    };
    const mm = $('map').querySelector('canvas')!, go = (e: PointerEvent) => {
      if (!(e.buttons & 3) || this.lift) return;
      if (e.type === 'pointerdown') mm.setPointerCapture(e.pointerId);
      else if (!mm.hasPointerCapture(e.pointerId)) return;
      const r = mm.getBoundingClientRect(), u = clamp((e.clientX - r.left) / r.width,0,1), v = clamp((e.clientY - r.top) / r.height,0,1);
      const p = e.type === 'pointerdown' ? chartTarget(this.w, this.sel, mm.width, u * mm.width, v * mm.height,this.frame)
        : this.frame.point(u,v);
      if (e.buttons & 2) { if (e.type === 'pointerdown') this.smart(p, -1, -1, null, e.shiftKey); }
      else { this.view.follow = null; this.view.look(p.x, p.z); }
    };
    mm.addEventListener('pointerdown', go); mm.addEventListener('pointermove', go);
  }
  private key(e: KeyboardEvent) {
    const el = (e.target ?? document.body) as HTMLElement; if (el.closest?.('.cm-editor') || /INPUT|SELECT/.test(el.tagName)) { if (e.key === 'Tab' && el === this.quill && !this.quill.value) { this.quill.value = EXAMPLE; e.preventDefault(); } if (e.key === 'Escape') { el.blur(); if (el.closest?.('.cm-editor')) this.closeEditor(); } return; }
    if (e.metaKey || e.repeat && !['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE'].includes(e.code)) return;
    const shortcuts = e.key === '?' || (e.shiftKey && e.code === 'Slash');
    if (!$('over').classList.contains('hide')) {
      if (!this.saving && this.beforeHelp !== null && (shortcuts || e.code === 'Escape')) { e.preventDefault(); this.act('resume', {}); }
      return;
    }
    if (shortcuts) { e.preventDefault(); this.help(); return; }
    if (!this.playing) return;
    if (e.code === 'KeyK' && this.sel.size) { this.act('stop', {}); return; }
    const n = /^Digit([1-9])$/.exec(e.code)?.[1]; if (n && this.port !== null && !this.sel.size && this.w.harbours[this.port].faction === 1 && !e.ctrlKey && !e.shiftKey) { const k = Number(n) - 1, b = $('ctx').querySelectorAll<HTMLElement>('.cell')[k]; if (b) this.act(b.dataset.act!, b.dataset); return; } if (n) { if (e.ctrlKey || e.shiftKey) { this.groups[n] = [...this.sel]; this.say(`Group ${n} saved`); } else if (this.groups[n]) { const live = this.groups[n].filter((i) => this.w.get(i)?.faction === 1), same = live.length === this.sel.size && live.every((i) => this.sel.has(i)); this.sel = new Set(live); this.port = null; if (same) this.center(); } e.preventDefault(); return; }


    this.keys.add(e.code); const go = (m: Mode) => { if (!this.ships().some((s) => !civil(s.role)) && m !== 'escort') return this.say('Select a warship first', 'bad'); if (m === 'ram' && !this.ships().some((s) => s.cls.ram > 0)) return this.say('Only Triremes and flagships can ram', 'bad'); this.setMode(this.mode === m ? null : m); };
    switch (e.code) {
      case 'F11': e.preventDefault(); this.act('full', {}); break;
      case 'Space': this.paused = !this.paused; e.preventDefault(); break; case 'Equal': this.act('speed', { v: String(Math.min(MAX_SPEED, this.speed * 2)) }); break; case 'Minus': this.act('speed', { v: String(Math.max(0.5, this.speed / 2)) }); break;
      case 'Escape': if (this.mode) this.setMode(null); else if (this.editing) this.closeEditor(); else if (this.sheet !== null) this.show(null); else if (this.foe !== null) this.foe = null; else { this.sel.clear(); this.port = this.bed = this.site = null; } break;
      case 'KeyF': case 'KeyB': case 'KeyR': { const t = this.foe !== null && this.ships().length && !this.mode ? this.w.get(this.foe) : undefined, m = ({ KeyF: 'fight', KeyB: 'board', KeyR: 'ram' } as const)[e.code]; if (t && this.w.sees(1, t)) this.strike(m === 'fight' ? 'attack' : m, t); else go(m); break; } case 'KeyG': go('escort'); break; case 'KeyT': go('patrol'); break; case 'KeyZ': this.setMode('region'); break;
      case 'KeyH': this.act('hold', {}); break; case 'KeyX': this.act('repair', {}); break; case 'KeyV': this.act('shape', {}); break; case 'KeyC': this.act('ammo', {}); break;
      case 'KeyY': case 'KeyJ': case 'KeyP': case 'KeyO': case 'KeyI': case 'KeyU': this.act('power', { v: POWER_KEYS.find(([, k]) => `Key${k}` === e.code)![0] }); break; case 'KeyN': this.act('next', {}); break;
      case 'Tab': {
        e.preventDefault();
        const grip = $('resizeSide');
        if (el === grip) grip.blur();
        else if (e.shiftKey) grip.focus();
        else if (this.port !== null && !this.sel.size && !this.site) this.act('ships', {});
        else { const h = this.capital(); if (h) this.act('town', { v: String(h.id) }); }
        break;
      }
      case 'Period': { const s = this.ships()[0]; this.view.follow = this.view.follow === null && s ? s.id : null; break; }
      case 'Enter': { e.preventDefault(); $('quill').classList.remove('hide'); this.quill.focus(); break; } case 'KeyL': this.act('pane', {}); break; case 'Backquote': e.preventDefault(); this.editing ? this.closeEditor() : this.act('code', {}); break;
    }
  }
  private group: artillery.Group = 'light';
  private refit?: number;
  private loading?: number;
  private foundryAt?: number;
  private selectedFort() {
    if (this.port === null || this.sel.size) return;
    const h = this.w.harbours[this.port];
    if (h.faction !== 1 || !h.tower) return;
    const p = h.outpost ? artillery.forts(h)[0] : this.lot()?.p;
    if (p?.what === 'tower' && h.works?.plot !== p) return {h,p};
  }
  private focusFort(x: number, y: number) {
    const fort = this.selectedFort(), enemy = this.prey(x,y);
    if (!fort) return this.setMode(null);
    if (!enemy) return this.say('Click an enemy ship inside the range rings', 'bad');
    const no = artillery.focus(this.w,fort.h,fort.p,enemy);
    if (no) return this.say(no,'bad');
    this.setMode(null); this.ping(enemy,RED); this.audio.play('order');
    this.say(`Focusing on ${enemy.name} for ${artillery.focusTime}s`);
  }
  private pendingRegion?: string;
  private foundingFort = false;
  private convertMerchant = false;
  private cargoSize = 0;
  private choosingPort?: number;
  private armsTab?: number;
  private shipOrders?: number;
  private sale?: { port: Harbour; asset: number | artillery.Machine };
  private setMode(m: Mode) { this.mode = m; if (m !== 'region') this.pendingRegion = undefined; if (m !== 'settle') this.foundingFort = this.convertMerchant = false; if (m !== 'place') this.placing = null; if (m && m !== 'focus' && m !== 'region' && m !== 'place' && !(m in POWERS)) this.port = null; document.body.classList.toggle('mode', !!m); this.info(); }
  /** Your main harbour. */
  private capital() { return this.w.harbours.find((q) => q.faction === 1 && q.hq) ?? this.w.harbours.find((q) => q.faction === 1); }
  private ships() { return [...this.sel].map((i) => this.w.get(i)).filter((s): s is Ship => !!s); }
  private mid(s: Vec[]) { let x = 0, z = 0; for (const q of s) { x += q.x; z += q.z; } const n = s.length || 1; return { x: x / n, z: z / n }; }
  private center() { if (this.sel.size) { const c = this.mid(this.ships()); this.view.look(c.x, c.z); } }
  /** The enemy under the pointer. Aiming is generous when you have chosen to attack. */
  private prey(x: number, y: number) { return this.under(x, y, (s) => s.faction !== 1 && s.role !== 'monster' || (s.faction !== 1 && this.mode !== 'board'), this.mode === 'ram' || this.mode === 'board' ? 90 : 44); }
  /** What attacking a ship would probably do, in plain words. */
  private odds(k: 'ram' | 'board', t: Ship) {
    const s = this.ships(); if (k === 'board') { const q = s.filter(x => !civil(x.role) && this.w.strength(x)); if (!q.length || t.role === 'monster') return 'No eligible boarding party'; const p = 1 - q.reduce((a, x) => a * (1 - this.w.boardOdds(x, t)), 1); return `${q.length} of ${s.length} · ${Math.round(p * 100)}% to capture`; }
    const q = s.filter((x) => x.cls.ram > 0); if (!q.length) return 'Only Triremes and flagships can ram'; return `A good hit takes about ${Math.round(Math.max(...q.map((x) => this.w.ramPower(x, t))) * 100)}% of its hull`;
  }
  private strike(k: 'ram' | 'board' | 'attack', t: Ship, q = false) {
    if (k === 'ram' && !this.ships().some((s) => s.cls.ram > 0)) return this.say('Only Triremes and flagships can ram', 'bad');
    if (k === 'board' && !this.ships().some(s => !civil(s.role) && this.w.strength(s))) return this.say('No fighting crew. Recruit swordsmen at port.', 'bad');
    if (k === 'board' && t.role === 'monster') return this.say('That cannot be boarded', 'bad');
    this.order((s) => (civil(s.role) || (k === 'ram' && !s.cls.ram) || (k === 'board' && !this.w.strength(s)) ? null : { k, target: t.id }), q); this.ping(t, RED); this.say(`${k === 'ram' ? 'Ramming' : k === 'board' ? 'Boarding' : 'Attacking'} ${t.name}`);
  }
  private under(x: number, y: number, f: (s: Ship) => boolean, reach = 34) { let b: Ship | undefined, bd = reach; for (const s of this.w.ships) { if (!s.alive || !f(s) || !this.w.sees(1, s)) continue; const p = this.view.project(s.x, this.view.heightOf(s.id) + 2, s.z), q = this.view.project(s.x + Math.sin(s.h) * s.cls.length * 0.5, 2, s.z + Math.cos(s.h) * s.cls.length * 0.5), d = Math.hypot(p.x - x, p.y - y) * Math.min(1, 30 / Math.max(12, Math.hypot(p.x - q.x, p.y - q.y))); if (d < bd) { bd = d; b = s; } } return b; }
  /** Houses spread inland as a town grows, so the area that counts as the town grows with them. */
  private inTown(p: Vec, h: Harbour) { const inland = (p.x - h.x) * Math.sin(h.dir) + (p.z - h.z) * Math.cos(h.dir) < 6; return inland && dist(p, h) < Math.min(72, 34 + h.hall * 14 + h.market * 4); }
  private harbourAt(p: Vec) { return this.w.harbours.find((h) => dist(p, h) < 32 || this.inTown(p, h) || dist(p, { x: h.x - Math.sin(h.dir) * 22, z: h.z - Math.cos(h.dir) * 22 }) < 26); }
  private pick(d: { x: number; y: number; at: Vec; moved: boolean; shift: boolean }, e: PointerEvent) {
    if (this.mode === 'convoy' || this.mode === 'explore') {
      const mode = this.mode; this.setMode(null);
      if (mode === 'explore') {
        if (d.moved) return this.survey2(d);
        const p = this.w.map.nearestOpen(d.at);
        this.order(s => ({ k: 'scout', area: [p], tx: p.x, tz: p.z, until: this.w.time + 240, since: this.w.time, home: { x:s.x, z:s.z } }));
        return;
      }
      const passage = this.w.passage!;
      const targets = passage.available.filter(s => {
        const p = this.view.project(s.x, 3, s.z);
        return p.on && (d.moved ? (p.x-d.x)*(p.x-e.clientX)<=0 && (p.y-d.y)*(p.y-e.clientY)<=0 : this.under(e.clientX,e.clientY,q=>!!q.grain) === s);
      });
      if (!targets.length) return this.say('No grain merchants selected', 'bad');
      passage.assign(this.ships(), targets);
      this.sel = new Set(targets.map(s => s.id)); this.say('Escort assigned. Choose a channel for the grain ships.'); return;
    }
    if (!d.moved && !d.shift && this.sel.size && this.treasureAt(e.clientX, e.clientY)) {
      const pickup = this.intent(e.clientX, e.clientY);
      if (pickup) return pickup.run(false);
    }
    // Clicking an enemy with ships selected opens what they can do to it.
    const enemy = d.moved ? undefined : this.under(e.clientX, e.clientY, () => true); if (enemy && enemy.faction !== 1 && (this.w.passage || !this.ships().some((s) => !civil(s.role)))) { this.foe = enemy.id; this.port = null; return; } this.foe = null;
    const act = d.moved || d.shift || this.w.passage ? null : this.intent(e.clientX, e.clientY); if (act) return act.run(false);
    if (d.moved && !d.shift && this.box(d).scout) return this.survey2(d);
    if (!d.moved && !this.capital() && this.ships().some((q) => civil(q.role)) && !this.under(e.clientX, e.clientY, () => true)) { const p = this.view.land(e.clientX, e.clientY), no = this.w.map.h(p.x, p.z) > 0.3 && this.w.canSettle(1, this.ships().find((q) => civil(q.role))!, p); if (no) return this.say(`${no}. Try another stretch of coast`, 'bad'); }
    if (!d.shift) this.sel.clear(); this.bed = this.site = null;
    if (d.moved) { const [x0, x1] = [d.x, e.clientX].sort((a, b) => a - b), [y0, y1] = [d.y, e.clientY].sort((a, b) => a - b); const hit = this.w.fleet(1).filter((s) => { const p = this.view.project(s.x, 2, s.z); return p.on && p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1; }), war = hit.filter((s) => !civil(s.role)); for (const s of war.length && !this.w.passage ? war : hit) this.sel.add(s.id); this.port = null; return; }
    const s = this.under(e.clientX, e.clientY, (q) => q.faction === 1); if (s) { const now = performance.now(); this.port = null; if (this.lastClick.id === s.id && now - this.lastClick.t < 350) for (const q of this.w.fleet(1)) { if (q.role === s.role && this.view.project(q.x, 0, q.z).on) this.sel.add(q.id); } else if (d.shift && this.sel.has(s.id)) this.sel.delete(s.id); else this.sel.add(s.id); this.lastClick = { t: now, id: s.id }; return; }
    const site = this.siteAt(e.clientX, e.clientY); if (site) return this.visit(site.h, site.id);
    this.bed = this.bedAt(e.clientX, e.clientY)?.id ?? null; if (this.bed !== null) { this.port = null; return; }
    const h = this.townAt(e.clientX, e.clientY); this.port = h ? h.id : null; if (h) this.tab = 'buildings';
  }
  /** Selects one building, so the panel shows what it can do. */
  private visit(h: Harbour, id: number) { this.sale = undefined; this.sel.clear(); this.foe = this.bed = null; this.port = h.id; this.site = { h: h.id, id }; this.tab = 'buildings'; this.audio.play('click'); }
  /** The building you picked, while it stands and is yours. */
  private lot() { const q = this.site && this.w.harbours[this.site.h], p = q && q.faction === 1 && this.port === q.id ? q.plots.find((x) => x.id === this.site!.id) : undefined; return q && p ? { h: q, p } : null; }
  /** The fish or amber under the pointer. */
  private bedAt(x: number, y: number) { const g = this.view.land(x, y); let b: World['shoals'][number] | undefined, bd = 1e9; for (const q of this.w.shoals) { if (!this.w.known(1, q)) continue; const p = this.view.project(q.x, 1, q.z), d = dist(q, g); if ((d < q.r + 6 || (p.on && Math.hypot(p.x - x, p.y - y) < 38)) && d < bd) { bd = d; b = q; } } return b; }
  private volume(b: World['shoals'][number]) {
    const fill = clamp(b.fish/b.capacity,0,1);
    return {fill, color:b.kind === 'fish' ? '#82d2d5' : '#edb455'};
  }
  private volumeBar(b: World['shoals'][number]) {
    const {fill,color} = this.volume(b);
    return `<span class="groove" aria-label="Volume"><i style="width:${100*fill}%;background:${color}"></i></span>`;
  }
  /** A town under the pointer, by its houses and quay but not the open water in front. */
  private townAt(x: number, y: number) { const g = this.view.land(x, y), h = this.harbourAt(g); return h && (this.w.map.h(g.x, g.z) > 0.3 || this.pierAt(g) === h) ? h : undefined; }
  /** The harbour whose quay or piers are here. */
  private pierAt(p: Vec) { const on = (o: Vec, r: number, w: number, l: number) => { const dx = p.x - o.x, dz = p.z - o.z, a = dx * Math.cos(r) - dz * Math.sin(r), c = dx * Math.sin(r) + dz * Math.cos(r); return Math.abs(a) < w && c > -6 && c < l; }; return this.w.harbours.find((h) => on(h, h.dir, h.big ? 25 : 18, 30) || h.plots.some((q) => q.what === 'moorage' && on(q, q.r, 10, 30))); }

  private treasureAt(x: number, y: number) {
    let best: World['treasures'][number] | undefined, radius = 21;
    for (const t of this.w.treasures) {
      if (!this.w.visible(1, t.x, t.z)) continue;
      const p = this.view.project(t.x, this.view.env.wave(t.x, t.z) + 1, t.z);
      const d = Math.hypot(p.x - x, p.y - y);
      if (p.on && d < radius) { best = t; radius = d; }
    }
    return best;
  }

  /** Works out what clicking here means for the ships you hold. The same answer drives the label, the ring and the click. */
  private intent(x: number, y: number, order = false): Intent | null {
    const s = this.ships(), w = this.w; if (!s.length || this.mode) return null; const war = s.filter((q) => !civil(q.role)), work = s.filter((q) => civil(q.role) && !q.grain), many = (n: Ship[]) => (n.length > 1 ? `${n.length} ships` : n[0].name);
    const chest = this.treasureAt(x, y);
    if (chest) {
      const near = s.filter(q => q.role !== 'monster' && !(w.passage && deepHull(q) && shallow(chest.x, chest.z)))
        .sort((a, b) => dist(a, chest) - dist(b, chest))[0];
      if (!near) return { say:'', at:chest, r:0, run: () => this.say('Send a shallow ship to the treasure', 'bad') };
      return { say:'', at:chest, r:0, run: queue => {
        if (!w.map.joined(near, chest)) return this.say('No sea route to the treasure', 'bad');
        w.order([near.id], () => ({ k: 'move', x: chest.x, z: chest.z, treasure: chest.id }), queue);
        this.foe = null; this.audio.play('order'); this.ping(chest, GOLD);
      } };
    }
    const foe = this.under(x, y, (q) => q.faction !== 1, 44); if (foe) return war.length ? { say: `Attack ${foe.name}`, more: foe.role === 'monster' ? undefined : war.some((q) => q.cls.boarding >= 1) ? `Or press B to board: ${this.odds('board', foe)}` : undefined, at: foe, r: 0, hull: foe, foe: true, run: (q) => { this.foe = foe.id; this.port = null; this.strike('attack', foe, q); } } : null;
    const site = this.siteAt(x,y);
    if (site && site.h.faction !== 1 && war.length) {
      const f = w.enemyFort(site.h,site.id);
      if (f) return { say:`${f.hp ? 'Bombard' : site.h === w.passage?.fort || site.h.hp > site.h.maxHp*TOWER_DOWN ? 'Disarmed' : 'Land troops'} · ${f.name}`, more:this.fortInfo(site.h,site.id), at:f.p, r:7, foe:true,
        run: queue => this.bombard(site.h,site.id,queue) };
    }
    const dock = site ? (w.passage || order ? site.h : undefined) : this.pierAt(this.view.ground(x,y));
    if (order && dock?.faction === 1 && s.some(canChooseDock))
      return {say:`Unload at ${dock.name}`,at:dock,r:16,run:queue => this.deliver(dock,queue,true)};
    if (dock?.faction === 1 && !this.under(x, y, q => q.faction === 1) && (w.passage || dock.outpost || (order && site?.b === 'tower') || s.some(q => q.freight || q.machines?.length || (dock === w.cyclades?.home && q.role === 'trader' && !q.cargo)))) {
      return { say: `Dock at ${dock.name}`, more: dock.outpost ? 'Weapons and ammunition' : 'Load or unload cargo', at: dock, r: 16,
        run: queue => this.dockAt(dock, queue) };
    }
    if (this.under(x, y, (q) => q.faction === 1 && (!!this.capital() || !this.sel.has(q.id)))) return null;
    const trade = (h: Harbour): Intent | null => {
      const buy = work.filter(q => q.role === 'trader');
      if (!buy.length || w.passage || h.outpost || w.hostile(1,h.faction)) return null;
      return { say: `Trade with ${h.name}`, more: `${many(buy)}, back and forth. Longer trips pay more`, at:h, r:30, run: queue => {
        this.order(k => buy.includes(k) ? { k:'trade', harbour:h.id } : null, queue);
        this.ping(h.dock,GOLD);
      } };
    };
    if (site) return site.h.faction === 0 && !war.length ? trade(site.h) : null;
    const bed = this.bedAt(x, y); if (bed && !work.length && s.some(q => q.grain)) return { say: `Sealed grain for ${w.cyclades?.destination ?? 'Naxos'}`, at: bed, r: 12, run: () => this.say('Use a boat to gather. The grain is sealed.', 'bad') };
    if (bed && work.length) {
      if (!bed.fish) return { say: 'Depleted', more: 'Choose another site on the chart', at: bed, r: bed.r, run: () => this.say('This site is depleted', 'bad') };
      const port = w.returnPort(work[0],bed), risk = w.passage?.patrolRisk(bed);
      return { say: bed.kind === 'amber' ? 'Dig amber here' : 'Fish here',
        more: `${port ? `Unload at ${port.name}` : 'No harbour'}${risk ? ` · ${risk}` : ''}`,
        at: bed, r: bed.r, run: queue => {
          this.order(k => work.includes(k) ? { k: 'fish', shoal: bed.id } : null, queue);
          this.ping(bed, '#9be3ea'); this.say(`${many(work)} · ${bed.kind} runs${port ? ` to ${port.name}` : ''}${risk ? ` · ${risk}, send an escort` : ''}`, risk ? 'bad' : 'good');
        } };
    }
    // Until there is a town, any good stretch of coast is an invitation.
    if (work.length && !this.capital()) { const p = this.view.land(x, y), who = work.find((q) => q.role === 'trader') ?? work[0], c = coast(w.map, w.harbours, p); if ('r' in c && dist(c, p) < 22 && !w.canSettle(1, who, p)) return { say: 'Found your settlement here', at: { x: c.x - Math.sin(c.r) * 12, z: c.z - Math.cos(c.r) * 12 }, r: 24, run: () => { who.orders = [{ k: 'settle', ...p }]; this.ping(p, GOLD); this.audio.play('order'); } }; }
    const pier = this.pierAt(this.view.ground(x, y)), h = pier?.faction === 1 ? pier : this.townAt(x, y); if (!h || !this.charted(h)) return null;
    if (h.faction === 1) { if (!pier) return null; const hurt = s.some((q) => q.hull < q.maxHull * 0.98 || q.crew < q.maxCrew * 0.97), load = s.some((q) => q.cargo); if (!war.length && !hurt && (!load || !work.some((q) => q.cargo && !q.orders.some((o) => o.k === 'fish' || o.k === 'trade')))) return null; return { say: `${hurt ? 'Repair' : load ? 'Unload' : 'Tie up'} at ${h.name}`, at: { x: h.x + Math.sin(h.dir) * 12, z: h.z + Math.cos(h.dir) * 12 }, r: 22, run: (q) => { const jobs = new Map(work.map((k) => [k.id, k.orders.filter((o) => o.k === 'fish' || o.k === 'trade')])); this.order(() => ({ k: 'repair', harbour: h.id }), q); for (const k of work) if (!q) k.orders.push(...jobs.get(k.id)!); this.ping(h.dock, GOLD); } }; }
    if (war.length) return { say: `Attack ${h.name}`, more: h.hp > h.maxHp * TOWER_DOWN && !war.some(q => w.siegeGun(q)) ? 'You have no weapons to break the walls' : h.faction ? undefined : 'A free city. Capture it for another port', at: h, r: 30, foe: true, run: (q) => { this.order((k) => (civil(k.role) ? null : { k: 'assault', harbour: h.id }), q); this.ping(h.dock, RED); } };
    return trade(h);
  }
  private charted(h: Vec) { return !!this.w.realms[1].explored[(((h.z + HALF) / 10) | 0) * VIS + (((h.x + HALF) / 10) | 0)]; }
  /** Your ships inside a dragged box. With ships in hand and none in the box, the box is an area to scout. */
  private box(d: { x: number; y: number }) { const [x0, x1] = [d.x, this.mouse.x].sort((a, b) => a - b), [y0, y1] = [d.y, this.mouse.y].sort((a, b) => a - b), n = this.w.fleet(1).filter((s) => { const p = this.view.project(s.x, 2, s.z); return p.on && p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1; }).filter((s) => !this.sel.has(s.id)).length, own = this.ships().some((s) => { const p = this.view.project(s.x, 2, s.z); return p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1; }); return { scout: this.mode === 'explore' || (!this.mode && !this.w.passage && !n && this.sel.size > 0 && !own && x1 - x0 > 24 && y1 - y0 > 24), n }; }
  private quad(d: { x: number; y: number }) { return [[d.x, d.y], [this.mouse.x, d.y], [this.mouse.x, this.mouse.y], [d.x, this.mouse.y]].map(([a, b]) => this.view.ground(a, b)); }
  private survey2(d: { x: number; y: number }) {
    const area = this.quad(d), o = { area, since: this.w.time }, s = this.ships(), can = s.filter((q) => this.w.unseen(1, q, o)); if (!can.length) return this.say('Your ships can already see all of that', 'bad');
    this.order(q => can.includes(q) ? { k: 'scout', area, since: this.w.time, home: { x: q.x, z: q.z } } : null, false); this.say(`${s.length > 1 ? `${s.length} ships are` : `${s[0].name} is`} scouting the area`, 'good');
  }
  private bombard(h: Harbour, id: number, queue: boolean) {
    const f = this.w.enemyFort(h,id);
    if (!f) return;
    if (!f.hp) {
      if (h === this.w.passage?.fort) return this.say('South Fort is disarmed. The channel is open.');
      if (h.hp > h.maxHp*TOWER_DOWN) return this.say('Tower down. Target a remaining tower or attack the harbour.');
      this.order(s => civil(s.role) ? null : { k:'assault', harbour:h.id },queue);
      this.ping(h,RED);
      return this.say(`Land troops at ${h.name}`);
    }
    if (!this.ships().some(s => this.w.siegeGun(s))) return this.say('Use a ship with a catapult, ballista or fire weapon.', 'bad');
    this.order(s => this.w.siegeGun(s) ? { k:'bombard', harbour:h.id, fort:id } : null,queue);
    this.ping(f.p,RED);
    this.say(`Bombard ${f.name}`);
  }
  private fortInfo(h: Harbour, id: number) {
    const f = this.w.enemyFort(h,id);
    if (!f || !this.w.visible(1,f.p.x,f.p.z)) return '';
    const ammo = h.outpost || (h.faction === 2 && h !== this.w.passage?.fort) ? ` · ${h.shot ?? 0} shots` : '';
    const fire = f.power ? `${f.power} damage/volley · range ${f.range}` : ammo && f.hp && !h.shot ? 'Out of ammunition' : 'Disarmed';
    return `${Math.ceil(f.hp)}/${Math.ceil(f.max)} HP · ${fire}${ammo}`;
  }
  private siteAt(x: number, y: number) {
    // A building counts from its foot to its roof, so tall ones are as easy to hit as wide ones.
    let best: Game['hoverSite'] = null, bd = 1;
    for (const h of this.w.harbours) for (const q of h.plots) {
      if (h.faction !== 1 && (q.what !== 'tower' || h.works?.plot === q || !this.w.visible(1,q.x,q.z))) continue;
      const y0 = Math.max(1, this.w.map.h(q.x, q.z)), a = this.view.project(q.x, y0, q.z), b = this.view.project(q.x, y0 + (q.what === 'tower' ? 15 : 7), q.z); if (!a.on) continue; const side = this.view.project(q.x + Math.cos(this.view.at.yaw) * ROOM[q.what], y0, q.z - Math.sin(this.view.at.yaw) * ROOM[q.what]), R = Math.max(18, Math.hypot(side.x - a.x, side.y - a.y)), t = clamp((y - a.y) / (b.y - a.y || 1), 0, 1), d = Math.hypot(a.x + (b.x - a.x) * t - x, a.y + (b.y - a.y) * t - y) / R; if (d < bd) { bd = d; best = { h, b: q.what, id: q.id, p: { x: q.x, y: y0, z: q.z } }; } }
    return best;
  }
  private order(make: (s: Ship, i: number) => Order | null, q = false) { this.w.order([...this.sel], make, q); this.audio.play('order'); }
  private ping(p: Vec, c: string) { this.pings.push({ x: p.x, z: p.z, c, t: 0 }); }
  private sail(at: Vec, face: number | undefined, q: boolean, attack = false, width?: number) { const s = this.ships(); if (!s.length) return; const c = this.mid(s), f = face ?? angTo(c, at), slots = this.w.formation(s, at, f, this.shape, width), cap = s.length > 1 ? Math.min(...s.map((x) => x.cls.speed)) : undefined; this.order((x) => ({ k: 'move', ...slots.get(x.id)!, face: f, cap, attack }), q); for (const p of slots.values()) this.ping(p, attack ? RED : GOLD); }
  private smart(at: Vec, x: number, y: number, to: Vec | null, q: boolean) {
    if (this.selectedFort()) return this.focusFort(x,y);
    if (this.port !== null && !this.sel.size) { const h = this.w.harbours[this.port]; if (h.faction === 1) { h.rally = this.w.map.nearestOpen(at); this.ping(h.rally, GOLD); this.say(`New ships from ${h.name} will sail here`); this.audio.play('order'); } return; }
    if (!this.sel.size) return;
    if (this.w.passage && shallow(at.x, at.z) && this.ships().some(deepHull) && (to || x < 0 || !this.treasureAt(x,y))) return this.say('Shoals: deselect deep hulls or choose the south channel', 'bad');
    if (to) { const dx = to.x - at.x, dz = to.z - at.z, L = Math.hypot(dx, dz); return this.sail({ x: at.x + dx / 2, z: at.z + dz / 2 }, Math.atan2(-dz, dx) + (this.facing(at, to) ? 0 : Math.PI), q, false, this.sel.size > 1 ? L : undefined); }
    const act = x >= 0 ? this.intent(x, y, true) : null; if (act) return act.run(q);
    const h = x < 0 ? this.harbourAt(at) : undefined;
    if (h?.faction === 1) return this.ships().some(canChooseDock) ? this.deliver(h,q,true) : this.dockAt(h, q);
    if (h) { this.ping(h.dock, RED); return this.order(() => ({ k: 'assault', harbour: h.id }), q); }
    this.sail(at, undefined, q);
  }
  /** A dragged line faces away from where the ships are coming from. */
  private facing(a: Vec, b: Vec) { const f = Math.atan2(-(b.z - a.z), b.x - a.x), c = this.mid(this.ships()), m = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }; return Math.sin(f) * (m.x - c.x) + Math.cos(f) * (m.z - c.z) > 0; }
  private target(at: Vec, x: number, y: number, q: boolean) {
    if (this.mode === 'unload') {
      const h = this.pierAt(at) ?? this.siteAt(x,y)?.h ?? this.harbourAt(at);
      if (h?.faction !== 1) return this.say('Choose a friendly dock','bad');
      return this.deliver(h,q);
    }
    if (this.mode === 'focus') return this.focusFort(x,y);
    if (this.mode === 'place') { const { h, b } = this.placing!, p = this.view.land(x, y), no = this.w.canRaise(1, h, b), v = survey(this.w.map, this.w.harbours, h, b, p); if (no) this.say(no, 'bad'); else if ('no' in v) return this.say(v.no, 'bad'); else { this.w.upgrade(1, h, b, p); this.audio.play('order'); } return this.setMode(null); }
    if (this.mode === 'settle') {
      const s = this.ships().find(q => civil(q.role) && !q.grain), p = this.view.land(x, y), fort = this.foundingFort;
      if (!s) return this.say('Select a boat or an empty merchant', 'bad');
      const no = this.w.canSettle(1, s, p, fort, this.convertMerchant);
      if (no) return this.say(no, 'bad');
      this.w.order([s.id], () => ({ k: 'settle', ...p, fort, convert: this.convertMerchant }));
      this.ping(p, GOLD); this.audio.play('order'); return this.setMode(null);
    }
    const m = this.mode, foe = this.prey(x, y);
    if (m === 'shield') {
      const s = this.under(x,y,() => true,22), site = this.siteAt(x,y), h = site?.h ?? this.townAt(x,y);
      const target = s ? {ship:s.id} : h ? {harbour:h.id,fort:site?.b === 'tower' ? site.id : undefined} : undefined;
      const no = this.w.canCall(1,m);
      if (no) { this.setMode(null); return this.say(no,'bad'); }
      if (!this.w.call(1,m,at,target)) return this.say('Choose an unshielded friendly ship or standing building','bad');
      return this.setMode(null);
    }
    if (m === 'wrath' || m === 'mending') { this.w.call(1, m, at); return this.setMode(null); }
    if (m === 'move') {
      if (this.w.passage && shallow(at.x,at.z) && this.ships().some(deepHull)) return this.say('Deep hulls cannot enter the shoals', 'bad');
      this.sail(this.w.map.nearestOpen(at),undefined,q);
    } else if (m === 'fish' || m === 'amber') {
      const bed = this.bedAt(x,y);
      if (!bed || bed.kind !== m) return this.say(MODE_TEXT[m], 'bad');
      if (!bed.fish) return this.say('This site is depleted', 'bad');
      this.order(s => civil(s.role) && !s.grain ? { k:'fish', shoal:bed.id } : null,q);
      this.ping(bed,GOLD);
      const risk = this.w.passage?.patrolRisk(bed);
      if (risk) this.say(`${risk}, send an escort`, 'bad');
    } else if (m === 'fight') {
      const site = this.siteAt(x,y), h = this.harbourAt(at);
      if (site && site.h.faction !== 1) this.bombard(site.h,site.id,q);
      else if (foe) this.strike('attack', foe, q); else if (h && h.faction !== 1) { this.order(() => ({ k: 'assault', harbour: h.id }), q); this.ping(h.dock, RED); } else this.sail(at, undefined, q, true); }
    else if (m === 'board' || m === 'ram') { if (!foe) return this.say(this.w.ships.some((s) => s.alive && s.faction !== 1 && this.w.sees(1, s)) ? 'Click one of the ships ringed in red' : 'No enemy ship is in sight', 'bad'); this.foe = foe.id; this.strike(m, foe, q); }
    else if (m === 'escort') { const f = this.under(x, y, (s) => s.faction === 1); if (!f) return; this.order((s) => (s.id === f.id ? null : { k: 'escort', target: f.id }), q); this.ping(f, GOLD); }
    else if (m === 'patrol') { const b = this.w.map.nearestOpen(at); this.order((s) => ({ k: 'patrol', ax: s.x, az: s.z, bx: b.x, bz: b.z, leg: 1 }), q); this.ping(b, GOLD); }
    if (!q) this.setMode(null);
  }
  private quick(src: string) {
    if (!src.trim()) return; const id = `order-${Date.now().toString(36)}`, name = src.trim().length > 38 ? src.trim().slice(0, 36) + '…' : src.trim(), code = `const { boarders, bombers, rams, scouts, fireships, traders, boats, warships } = group, { enemies, fleet, harbours, regions } = world; const ship = group[0]; ${src}`; const d = this.rt.define(id, code, false, name), i = this.quill;
    if (d.error) { i.classList.add('bad'); this.say(d.error.message, 'bad'); this.rt.remove(id); return; } i.classList.remove('bad'); this.rt.assign(id, { ships: this.sel.size ? this.sel : undefined, priority: 110 }); this.say(`Standing order given to ${this.sel.size || 'all'} ship${this.sel.size === 1 ? '' : 's'}`, 'good');
  }

  /** Changes what every catapult throws. */
  private unlockedShots() {
    const r = this.w.realms[1];
    return SHOTS.filter(k => k === 'stone' || (k === 'fire-pots' ? r.learned.fire : r.craft.siegecraft));
  }
  private load(next: (typeof SHOTS)[number]) {
    const now = this.shot();
    const old = this.rt.assignments.find((q) => q.faction === 1 && q.doctrine.id === now); if (old) this.rt.unassign(old);
    if (next !== 'stone') { if (!this.rt.library.has(next)) this.rt.define(next, `export default {\n  name: '${SHOT_NAME[next]}',\n  description: '${next === 'quicklime' ? 'Catapults throw quicklime, which burns crews and spares hulls.' : 'Catapults throw burning pots instead of stone.'}',\n  roles: ['bomber', 'flagship', 'siege'],\n  priority: 90,\n  tick(ship) { ship.ammo('${next === 'quicklime' ? 'lime' : 'fire'}'); },\n};\n`, true); this.rt.assign(next); }
    this.say(`Catapults load ${SHOT_NAME[next].toLowerCase()}`); 
  }
  private deliver(h?: Harbour, queue = false, rightClick = false) {
    const w = this.w;
    let accepted = 0, skipped = 0;
    for (const s of this.ships()) {
      const loaded = !!(s.cargo || s.freight);
      if (s.faction !== 1 || s.grain) continue;
      const origin = s.cargo?.kind === 'trade' && s.tradeFrom === h?.id;
      if (rightClick && h && (origin || !canChooseDock(s) || (h.outpost && (!s.freight?.shot || s.cargo)))) {
        w.order([s.id],() => ({k:'dock',harbour:h.id}),queue);
        if (origin) this.say(`Dock at ${h.name} for repairs. Sell these goods at a different port.`);
        continue;
      }
      if (!canChooseDock(s)) continue;
      if (!w.orderUnload(s,h,queue)) { skipped++; continue; }
      if (rightClick && h && !loaded) w.order([s.id],() => ({k:'dock',harbour:h.id}),queue);
      accepted++;
    }
    if (skipped && !accepted) return this.say('Choose a compatible dock. Trade goods need a different port from their origin.', 'bad');
    if (this.mode === 'unload') this.setMode(null);
    if (h) this.ping(h.dock,GOLD);
    this.audio.play('order');
    if (accepted) this.say(`Unload at ${h?.name ?? 'the nearest dock'} from now on.${skipped ? ` ${skipped} skipped.` : ''}`);
  }
  private dockAt(h: Harbour, queue = false) {
    if (h.faction !== 1) return;
    if (this.w.passage && shallow(h.dock.x,h.dock.z) && this.ships().some(deepHull)) return this.say('Only shallow hulls can reach this pier', 'bad');
    this.armsTab = this.choosingPort = undefined;
    this.order(() => ({ k: 'dock', harbour: h.id }), queue);
    this.ping(h.dock, GOLD);
  }
  private act(a: string, d: DOMStringMap, ev?: MouseEvent) {
    const h = this.port !== null ? this.w.harbours[this.port] : null, L = this.rt.assignments.find((q) => q.id === Number(d.a));
    const sale = this.sale;
    this.sale = undefined;
    switch (a) {
      case 'offer': {
        if (!h || this.lot()?.p.what !== 'market') break;
        const asset = artillery.models.find(m => m === d.v) ?? Number(d.v);
        const quote = this.w.offer(1,h,asset);
        if (typeof quote === 'string') this.say(quote,'bad');
        else this.sale = {port:h,asset};
        break;
      }
      case 'cancelSale': break;
      case 'sell': {
        if (!h || sale?.port !== h || String(sale.asset) !== d.v || this.lot()?.p.what !== 'market') break;
        const result = this.w.sell(1,h,sale.asset);
        if (typeof result === 'string') this.say(result,'bad');
        else { this.say(`${h.name} received ${words(result)}`,'good'); this.audio.play('coin',.6); }
        break;
      }
      case 'saveGame': case 'loadGame': void this.slotsMenu(a === 'saveGame'); break;
      case 'writeSlot': case 'readSlot': void this.chooseSlot(Number(d.id), a === 'writeSlot', d.confirm === 'yes'); break;
      case 'play': this.closeEditor(); this.start(MISSIONS.find((m) => m.id === d.id)!); break;
      case 'menu': this.start(MISSIONS[0], false); this.menu(); break;
      case 'showGate': {
        const p = this.w.cyclades?.gate;
        if (p) { this.view.follow = null; this.view.look(p.x,p.z,220,0); }
        break;
      }
      case 'dispatchGrain': case 'resumeGrain': {
        const route = this.w.cyclades, s = this.w.get(Number(d.id));
        if (!route || !s || !this.sel.has(s.id) || s.faction !== 1) break;
        if (a === 'dispatchGrain') {
          const no = route.dispatch(s);
          if (no) { this.say(no,'bad'); break; }
        } else route.sail(s);
        this.audio.play('order');
        break;
      }
      case 'grain': case 'fleet': {
        const p = this.w.passage!; this.port = this.foe = this.bed = null; this.setMode(null);
        const selected = a === 'grain' ? p.available : this.w.fleet(1).filter(s => s.grain || !civil(s.role));
        this.sel = new Set(selected.map(s => s.id));
        if (!selected.length) this.say('Recapture a grain ship with Board', 'bad');
        break;
      }
      case 'followConvoy': {
        this.convoyDetour = false;
        const p = this.w.passage!;
        if (p.grain.some(s => s.id === this.view.follow)) { this.view.follow = null; break; }
        const moving = p.available.filter(s => s.orders[0]?.k === 'move');
        const ship = moving[Math.floor(moving.length / 2)];
        if (ship) {
          this.view.follow = ship.id;
          this.view.look(ship.x, ship.z, 305, 0);
        }
        break;
      }
      case 'route': {
        const p = this.w.passage!, via = d.v as Channel;
        const sailing = p.group(this.ships()).filter(s => via === 'south' || !deepHull(s));
        if (!p.dispatch(this.ships(), via, d.split === 'true')) return this.say('Select the grain ships to send', 'bad');
        this.sel = new Set(sailing.map(s => s.id));
        this.say(`${via === 'south' ? 'South' : 'North'} crossing ordered${this.paused ? ' · Space to sail' : ''}`, 'good');
        this.audio.play('order'); break;
      }
      case 'recruit': {
        const ship = this.ships()[0]; if (!ship) break;
        const no = this.w.passage!.recruit(ship); this.say(no ?? `Swordsmen aboard ${ship.name}`, no ? 'bad' : 'good'); break;
      }
      case 'fire': for (const s of this.ships()) if (!civil(s.role)) s.firePolicy = d.v as Ship['firePolicy']; break;
      case 'aimcrew': for (const s of this.ships()) if (!civil(s.role)) s.aimCrew = d.v === 'crew'; break;
      case 'unrally': if (h) h.rally = null; break;
      case 'alert': this.answer(); break;
      case 'gfx': this.setGfx(d.v as Gfx); document.querySelectorAll<HTMLElement>('[data-act=gfx]').forEach((q) => q.classList.toggle('on', q.dataset.v === d.v)); break;
      case 'help': this.saveList = []; this.help(); break;
      case 'resume': this.saveList = []; $('over').classList.add('hide'); this.paused = this.beforeHelp ?? false; this.beforeHelp = null; break;
      case 'leave': $('over').innerHTML = `<div class="slab"><h2>Leave this mission?</h2><p>Unsaved progress will be lost.</p><div class="row"><button class="main" data-act="resume">Keep playing</button><button data-act="saveGame">Save game</button><button data-act="menu">Leave mission</button></div></div>`; break;
      case 'mute':
        this.audio.toggle();
        document.querySelectorAll('[data-act="mute"]').forEach(b => b.textContent = this.soundLabel());
        break;
      case 'full': if (window.shell) window.shell.fullscreen(); else if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().then(() => (navigator as unknown as { keyboard?: { lock(k: string[]): void } }).keyboard?.lock(['Escape'])); break;
      case 'pause': this.paused = !this.paused; break; case 'speed': this.speed = Number(d.v); this.paused = false; break;
      case 'attack': this.key(new KeyboardEvent('keydown', { code: { fight: 'KeyF', ram: 'KeyR', board: 'KeyB' }[d.v!] })); break;
      case 'mode': this.setMode(this.mode === d.v ? null : (d.v as Mode)); break; case 'hold': this.order(() => ({ k: 'hold' })); break; case 'stop': this.setMode(null); this.order(() => ({ k: 'hold' })); for (const s of this.ships()) this.w.passage?.escorts.delete(s.id); this.say('Route cleared. Holding position.'); break;
      case 'unload': this.setMode('unload'); $('commands').scrollTop = 0; break;
      case 'cancelDelivery': this.setMode(null); break;
      case 'deliver': {
        if (this.mode !== 'unload') break;
        if (d.id === 'auto') this.deliver();
        else {
          const h = this.w.harbours[Number(d.id)];
          if (h?.faction === 1) this.deliver(h);
        }
        break;
      }
      case 'repair': this.order(s => { const p = this.w.port(1, s); return p ? { k: 'repair', harbour: p.id } : null; }); break;
      case 'guardBoat': {
        const ship = this.w.get(Number(d.id)), guard = this.w.get(Number(d.v));
        if (!ship || ship.faction !== 1 || !guard || this.w.passage?.escortFor(ship).idle !== guard) return this.say('Escort no longer available', 'bad');
        this.w.order([guard.id], () => ({ k:'escort', target:ship.id }));
        this.say(`${guard.name} will screen ${ship.name} from attackers`, 'good');
        this.ping(guard, GOLD);
        break;
      }
      case 'followShip': {
        const ship = this.ships()[0];
        this.view.follow = ship && this.view.follow !== ship.id ? ship.id : null;
        break;
      }
      case 'shipOrders': {
        this.shipOrders = this.shipOrders === Number(d.id) ? undefined : Number(d.id);
        break;
      }
      case 'destinations': {
        const ship = this.ships()[0];
        this.choosingPort = this.choosingPort === ship?.id ? undefined : ship?.id;
        break;
      }
      case 'dockAt': this.dockAt(this.w.harbours[Number(d.id)]); break;
      case 'quantity': this.cargoSize = Number(d.v); break;
      case 'cargoTab': this.armsTab = d.v === 'arms' ? this.ships()[0]?.id : undefined; break;
      case 'makeShot': {
        const port = this.w.harbours[Number(d.id)];
        if (port.faction !== 1) break;
        if (makeShot(this.w, port)) this.say(`${port.name} · ${port.shot} shots ready to load`, 'good');
        else this.say('Not enough materials or magazine space', 'bad');
        break;
      }
      case 'transfer': {
        const ship = this.ships()[0], port = this.w.harbours[Number(d.id)], load = d.load === '1';
        if (!ship || ship.faction !== 1 || !port) break;
        const n = transfer(this.w, ship, port, d.v as Supply, load, Math.min(this.cargoSize || Infinity, this.w.hold(ship)));
        this.say(n ? `${load ? 'Loaded' : 'Unloaded'} ${+n.toFixed(2)} ${d.v}` : 'Check berth, stock and free space', n ? 'good' : 'bad');
        break;
      }
      case 'found': {
        const fort = d.v === 'fort';
        if (fort && !this.w.harbours.some(p => p.faction === 1 && !p.outpost)) return this.say('Found one settlement first to support a fortress.', 'bad');
        if (this.mode === 'settle' && this.foundingFort === fort && this.convertMerchant === (d.v === 'convert')) return this.setMode(null);
        this.foundingFort = fort; this.convertMerchant = d.v === 'convert';
        this.setMode('settle');
        this.say(this.convertMerchant ? 'Click a coast to give up this merchant. Esc cancels.' : 'Click a green coast · your ship stays here after building');
        break;
      }
      case 'shape': this.shape = SHAPES[(SHAPES.indexOf(this.shape) + 1) % 3]; break;
      case 'ammo': {
        if (this.w.realms[1].until.fire > this.w.time) { this.say('Burning stones active. Previous ammunition resumes when Power of Fire ends.'); break; }
        const shots = this.unlockedShots();
        if (shots.length === 1) { this.say('Learn Power of Fire for fire pots or research Siegecraft for quicklime','bad'); break; }
        this.load(shots[(shots.indexOf(this.shot()) + 1) % shots.length]); break;
      }
      case 'pickship': {
        const id = Number(d.id);
        if (ev?.shiftKey && this.sel.has(id)) this.sel.delete(id);
        else { this.sel = new Set([id]); this.port = this.site = this.bed = null; this.shipOrders = undefined; }
        break;
      }
      case 'role': this.port = null; this.sel = new Set(this.w.fleet(1).filter((s) => (d.v === 'war' ? !civil(s.role) : s.role === d.v) && (!d.in || this.sel.has(s.id))).map((s) => s.id)); break;
      case 'build': if (h && !this.w.build(1, h, d.v as Role)) this.say(this.w.canBuild(1, h, d.v as Role) ?? '', 'bad'); break; case 'cancel': if (h) this.w.cancelBuild(h, Number(d.v)); break; case 'upgrade': if (h) { const no = this.w.canRaise(1, h, d.v as Building); if (no) this.say(no, 'bad'); else if (d.v !== 'hall' && (!h[d.v as Building] || repeats(d.v as Building))) { this.setMode('place'); this.placing = { h, b: d.v as Building }; this.info(); } else { this.w.upgrade(1, h, d.v as Building); this.audio.play('order'); } } break;
      case 'pane': this.pane = this.pane === 'main' ? 'doctrines' : 'main'; this.show(null); break;
      case 'strike': { const t = this.foe !== null ? this.w.get(this.foe) : undefined; if (t) this.strike(d.v as 'ram' | 'board' | 'attack', t); break; }
      case 'fit': { let n = 0, no: string | null = null; for (const q of this.ships()) { const e = this.w.canFit(1, q, d.v as Gear); if (e) no ??= e; else { this.w.fit(1, q, d.v as Gear); n++; } } if (n) { this.audio.play('order'); this.say(`${n} ${n > 1 ? 'ships are' : 'ship is'} sailing in to be fitted`); } else if (no) this.say(no, 'bad'); break; }
      case 'work': {
        const b = this.w.shoals.find(q => q.id === this.bed);
        if (!b?.fish) return this.say('Site depleted', 'bad');
        const boats = this.w.fleet(1).filter(q => q.role === 'boat' && !q.freight && (!q.orders.length || q.orders[0]?.k === 'hold'))
          .sort((x,y) => dist(x,b) - dist(y,b)).slice(0,Number(d.v));
        if (!boats.length) return this.say('No idle boats. Select one to change its job.', 'bad');
        this.sel = new Set(boats.map(q => q.id)); this.bed = null;
        this.order(() => ({ k:'fish', shoal:b.id })); this.ping(b,GOLD);
        break;
      }
      case 'cancelPlace': this.setMode(null); break;
      case 'autoPlace': {
        if (!this.placing) break;
        const {h: base, b} = this.placing;
        if (!this.w.upgrade(1,base,b)) return this.say(this.w.canRaise(1,base,b) ?? 'No free site in this district', 'bad');
        this.setMode(null); this.audio.play('order'); break;
      }
      case 'tab': this.tab = d.v as Tab; this.site = null; break;
      case 'ships': { this.tab = 'ships'; const y = h?.plots.find((q) => q.what === 'yard' && h.works?.plot !== q); if (h && y) this.site = { h: h.id, id: y.id }; break; }
      case 'mend': { const l = this.hurt(); this.w.order(l.map((s) => s.id), () => ({ k: 'repair', harbour: this.w.port(1, l[0])!.id })); this.audio.play('order'); break; }
      case 'food': if (this.w.buyFood(1, h ?? undefined)) this.audio.play('coin', 0.6); else this.say('Provisions cost 90 amber', 'bad'); break;
      case 'researchGroup': this.group = d.v as artillery.Group; break;
      case 'research': {
        if (!h) break;
        const no = artillery.research(this.w,h,this.group,d.v as artillery.Improvement);
        if (no) this.say(no,'bad'); else this.say('Research applied to existing and future units','good');
        break;
      }
      case 'foundry': if (h) this.foundryAt = this.foundryAt === h.id ? undefined : h.id; break;
      case 'produce': {
        if (!h) break;
        const m = d.v as artillery.Machine, no = artillery.produce(this.w,h,m);
        if (no) this.say(no,'bad'); else this.say(`${artillery.machines[m][0]} ready at ${h.name}`, 'good');
        break;
      }
      case 'equipment': case 'pack': case 'loadArms': case 'unloadArms': {
        const ship = this.ships()[0]; if (!ship) break;
        if (a === 'equipment') this.loading = this.loading === ship.id ? undefined : ship.id;
        else {
          const m = d.v as artillery.Machine;
          const no = a === 'unloadArms' ? artillery.unload(this.w,ship,m) : artillery.pack(this.w,ship,m,a === 'loadArms');
          if (no) this.say(no,'bad'); else this.loading = undefined;
        }
        break;
      }
      case 'repairFort': case 'replenishFort':
      case 'refit': case 'fortFit': case 'scrap': case 'install': case 'expand': case 'unfocus': {
        const fort = this.selectedFort(); if (!fort) break;
        const {h,p} = fort, b = artillery.battery(p);
        let no: string | undefined;
        if (a === 'repairFort' || a === 'replenishFort') no = artillery.service(this.w,h,a === 'repairFort' ? 'repair' : 'replenish');
        if (a === 'refit') this.refit = this.refit === p.id ? undefined : p.id;
        if (a === 'unfocus') delete b.focus;
        if (a === 'scrap') b.mounts.splice(Number(d.v),1);
        if (a === 'expand') no = artillery.expand(this.w,h,p);
        if (a === 'fortFit') no = artillery.fit(this.w,h,p,d.v as artillery.Machine,d.source === 'stock' ? 'stock' : undefined);
        if (a === 'install') {
          const ship = this.w.get(Number(d.id));
          if (ship) no = artillery.fit(this.w,h,p,d.v as artillery.Machine,ship);
        }
        if (no) this.say(no,'bad');
        break;
      }
      case 'hire': if (h) { const no = this.w.canHire(1, h); if (no) this.say(no, 'bad'); else { this.w.hire(1, h); this.audio.play('order'); } } break;
      case 'chart': { const no = this.w.canChart(1), b = no ? null : this.w.chart(1); if (b) { this.view.look(b.x, b.z); this.ping(b, GOLD); this.audio.play('coin', 0.6); } else this.say(no ?? '', 'bad'); break; }
      case 'back': this.port = null; break; case 'halt': if (h) this.w.cancelWorks(h); break;
      case 'craft': { const c = d.v as Craft, no = this.w.canCraft(1, c); if (no) this.say(no, 'bad'); else { this.w.craft(1, c); this.say(c === 'siegecraft' ? CRAFTS[c].blurb : `${CRAFTS[c].name} fitted to every ship`, 'good'); this.audio.play('ram', 0.4); } break; }
      case 'learn': {
        const v = d.v as Power, no = this.w.canLearn(1,v);
        if (no) this.say(no,'bad');
        else if (this.w.learn(1,v)) this.say(v === 'fire' ? 'Fire Siphons available at the Shipyard' : `${POWERS[v].name} learned`,'good');
        break;
      }
      case 'power': {
        const v = d.v as Power, no = this.w.canCall(1,v);
        if (no) this.say(no,'bad');
        else if (v === 'shield' || v === 'wrath' || v === 'mending') this.setMode(this.mode === v ? null : v);
        else { this.setMode(null); this.w.call(1,v,this.view.at); }
        break;
      }
      case 'town': { const q = this.w.harbours[Number(d.v)]; this.sel.clear(); this.foe = null; this.port = q.id; this.tab = (d.n as Tab) ?? 'buildings'; { const want = ({ ships: 'yard', smithy: 'smithy', workshop: 'workshop', powers: 'war' } as Partial<Record<Tab, Building>>)[this.tab], y = want && !(want === 'yard' && ['boat', 'trader', 'scout'].includes(this.step?.focus ?? '') && !q.yard) && q.plots.find((x) => x.what === want && q.works?.plot !== x); this.site = y ? { h: q.id, id: y.id } : null; } this.view.follow = null; this.view.look(q.x + Math.sin(q.dir) * 4, q.z + Math.cos(q.dir) * 4, 130); break; }
      case 'next': { const q = this.step; if (!q) break; if (q.tab && this.w.harbours.some((x) => x.faction === 1)) this.act('town', { v: String(this.capital()?.id ?? 0), n: q.tab }); else { if (q.select) { this.port = null; this.sel = new Set(this.w.fleet(1).filter((x) => (q.ship ? x.id === q.ship : q.select!.includes(x.role))).map((x) => x.id)); } if (q.at) this.view.look(q.at.x, q.at.z, 170); } break; }
      case 'sheet': { const v: Sheet = d.v === 'orders' || d.v === 'add' ? d.v : Number(d.v); this.show(this.sheet === v ? null : v); break; } case 'set': this.set(d.k!, d.v === 'true' ? true : d.v === 'false' ? false : d.n ? Number(d.n) : d.v ?? null); break;
      case 'assign': { const doc = this.rt.library.get(d.id!)!, needs = Object.values(doc.hooks?.params ?? {}).some((p) => p.type === 'region'); if (needs && !this.w.regions.length) { this.show(null); this.pendingRegion = d.id; this.setMode('region'); this.say('Drag a circle to assign this zone. Esc cancels.'); break; } const fleet = !!doc.hooks?.admiral || !this.sel.size; const x = this.rt.assign(d.id!, { ships: fleet ? undefined : this.sel }); if (x.priority < DIRECT && !fleet) for (const s of this.ships()) s.orders = []; this.show(null); this.hinted.doctrine = true; this.say(`${doc.name} assigned to ${fleet ? 'the whole fleet' : `${this.sel.size} ship${this.sel.size > 1 ? 's' : ''}`}`, 'good'); break; }
      case 'toggle': if (L) { L.enabled = !L.enabled; this.railKey = ''; } break; case 'drop': if (L) { this.rt.unassign(L); this.show(null); this.say(`${L.doctrine.name} removed`); } break;
      case 'code': this.show(null); this.openEditor(d.id ?? this.editing ?? this.stack().find((q) => !q.system)?.doctrine.id ?? 'protect-region'); break; case 'closeEditor': this.closeEditor(); break;
      case 'new': this.create(TEMPLATE); break; case 'fork': this.create(this.ed!.get().replace(/name: '([^']*)'/, "name: '$1 (mine)'")); break; case 'erase': { const q = this.rt.library.get(this.editing!); if (!q || q.builtin) { this.say('Built-in doctrines stay. Duplicate one to change it.', 'bad'); break; } this.rt.remove(q.id); const s = this.saved(); delete s[q.id]; localStorage.setItem(KEY, JSON.stringify(s)); this.openEditor('protect-region'); break; } case 'save': this.save(); break;
      case 'spawn': { const f = Number(d.f) as FactionId, p = this.w.map.randomWater(this.w.rng, f === 1 ? { x: -120, z: 170 } : { x: 150, z: -150 }, 60); spawnGroup(this.w, f, p, f === 1 ? 2.4 : -0.7, d.v === 'mix' ? ['ram', 'ram', 'boarder', 'boarder', 'bomber', 'bomber', 'fire'] : d.v === 'monster' ? ['monster'] : [d.v as Role, d.v as Role, d.v as Role]); if (d.v === 'monster' && !this.rt.assignments.some((q) => q.faction === 4)) this.rt.assign('kraken-mind', { faction: 4 }); break; } case 'clear': for (const s of this.w.ships) if (s.faction === Number(d.f)) { s.hull = 0; s.alive = false; s.sinkAt = this.w.time - 14; } break;
    }
    this.ui = 0;
  }
  private stack(): Assignment[] { return this.sel.size ? this.rt.stackFor(this.sel) : this.rt.assignments.filter((a) => a.faction === 1); }
  private fmt(k: string | undefined, v: number) { return k === 'percent' ? `${Math.round(v * 100)}%` : String(v); }

  // ---------- editor
  private openEditor(id: string) {
    const e = $('editor'); e.classList.remove('hide'); document.body.classList.add('editing'); this.ed ??= makeEditor(e.querySelector('.code')!, () => this.save()); const d = this.rt.library.get(id) ?? [...this.rt.library.values()][0]; this.editing = d.id; this.ed.set(d.source); this.logN = -1;
    const opt = (b: boolean) => [...this.rt.library.values()].filter((q) => q.builtin === b && !q.id.startsWith('order-')).map((q) => `<option value="${q.id}" ${q === d ? 'selected' : ''}>${esc(q.name)}</option>`).join(''); e.querySelector('select')!.innerHTML = `<optgroup label="Yours">${opt(false)}</optgroup><optgroup label="Built in">${opt(true)}</optgroup>` + (d.id.startsWith('order-') ? `<option selected value="${d.id}">${esc(d.name)}</option>` : '');
    this.stat(d.builtin ? 'Built in. Running a change saves your own copy.' : 'Changes apply to the running battle.'); if (d.error || this.rt.assignments.find((a) => a.doctrine === d && a.error)) { const x = d.error ?? this.rt.assignments.find((a) => a.doctrine === d && a.error)!.error!; this.stat(`Line ${x.line}: ${x.message}`, 'bad'); this.ed.jump(x.line); }
  }
  private closeEditor() { this.editing = null; document.body.classList.remove('editing'); $('editor').classList.add('hide'); }
  private stat(t: string, c = '') { const s = $('editor').querySelector('.stat')!; s.className = 'stat ' + c; s.textContent = t; }
  private create(src: string) { let i = 1; while (this.rt.library.has(`mine-${i}`)) i++; const id = `mine-${i}`; this.rt.define(id, src); this.store(id, src); this.openEditor(id); return id; }
  private store(id: string, src: string) { const s = this.saved(); s[id] = src; localStorage.setItem(KEY, JSON.stringify(s)); }
  private save() {
    const src = this.ed!.get(); let id = this.editing!, d = this.rt.library.get(id)!;
    if (d.builtin && src !== d.source) { const using = this.rt.assignments.filter((a) => a.doctrine === d && a.faction === 1); id = this.create(src.replace(/name: '([^']*)'/, (m, n) => (n === d.name ? `name: '${n} (mine)'` : m))); d = this.rt.library.get(id)!; for (const a of using) a.doctrine = d; }
    else { d = this.rt.define(id, src, d.builtin); if (!id.startsWith('order-') && !d.builtin) this.store(id, src); }
    if (d.error) { this.stat(`Line ${d.error.line}: ${d.error.message}`, 'bad'); this.ed!.jump(d.error.line); return; }
    const on = this.rt.assignments.some((a) => a.doctrine === d && a.faction === 1); if (!on) { this.rt.assign(id, { ships: this.sel.size && !d.hooks?.admiral ? this.sel : undefined }); if ((d.hooks?.priority ?? 50) < DIRECT) for (const s of this.ships()) s.orders = []; }
    this.openEditor(id); this.stat(on ? 'Updated in the running battle.' : `Running on ${this.sel.size && !d.hooks?.admiral ? `${this.sel.size} selected ships` : 'the whole fleet'}.`, 'good'); this.html.delete('sheet');
  }

  // ---------- hud
  private get quill() { return $('quill').querySelector('input')!; }
  private hud() {
    const w = this.w, q = w.realms[1], t = Math.floor(w.time), n = (x: number) => Math.floor(x).toLocaleString(), free = this.m.id === 'proving', d = w.wind.dir, hour = this.view.env.hour; light(hour);
    const wind = WINDS[Math.round((Math.atan2(-Math.sin(d), Math.cos(d)) / Math.PI) * 4 + 8) % 8], force = ['calm', 'light', 'fresh', 'strong', 'a gale'][Math.min(4, Math.floor(w.wind.strength * 5))];
    const cell = (i: string, v: string, tip: string) => `<span data-tip="${tip}">${i}<b>${v}</b></span>`;
    const carried = (kind: 'fish' | 'amber') => Math.ceil(w.fleet(1).reduce((n, s) => n + aboard(s,kind), 0));
    this.put('top', `${cell(ic('amber'), free ? '∞' : n(q.amber), `Amber · ${carried('amber')} still at sea`)}${cell(ic('jar'), free ? '∞' : n(q.fish), `Fish · ${carried('fish')} still at sea`)}${cell(ic('hull'), `${w.fleet(1).length}/${w.fleetCap(1)}`, 'Fleet capacity · build a Moorage for more')}`);
    const sun = hour >= 5 && hour < 19.5;
    this.put('wind', `<span data-tip="${wind}, strength ${Math.round(w.wind.strength * 10)} (${force}). Sailing with the wind is faster.">${compass(this.view.at.yaw, d)}</span>`);
    this.put('time', `<span data-tip="A full day lasts eighteen game minutes."><svg viewBox="0 0 24 24">${sun ? '<circle cx="12" cy="12" r="6" fill="var(--red)"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3" stroke="var(--red)" stroke-width="2"/>' : '<path d="M15 2.500A9.500 9.500 0 1 0 21.500 15 8 8 0 0 1 15 2.500z" fill="var(--ink)"/>'}</svg></span><b>${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</b><button data-act="pause" data-tip="${this.paused ? 'Resume' : 'Pause'} (Space)"><svg viewBox="0 0 14 14"><path d="${this.paused ? 'M3 1l10 6-10 6z' : 'M2 1h3.500v12H2zM8.500 1H12v12H8.500z'}" fill="currentColor"/></svg></button><button data-act="speed" data-v="${this.speed >= MAX_SPEED ? 1 : this.speed * 2}" data-tip="Battle speed (+ and −)">${this.speed}×</button><button data-act="full" data-tip="Full screen (F11)" aria-label="Full screen"><svg viewBox="0 0 24 24"><path d="M3 3h7v3H6v4H3zM14 3h7v7h-3V6h-4zM3 14h3v4h4v3H3zM18 14h3v7h-7v-3h4z" fill="currentColor"/></svg></button><button data-act="help" data-tip="Goals, sound and shortcuts (?)" aria-label="Menu"><svg viewBox="0 0 24 24"><path d="M3 5h18v3H3zM3 10.500h18v3H3zM3 16h18v3H3z" fill="currentColor"/></svg></button>`);
    if (this.m.id === 'lessons') {
      this.pupil.sel = this.ships();
      const was = this.pupil.mem.n;
      this.step = lesson(this.pupil);
      if (was !== undefined && this.pupil.mem.n > was) this.audio.play('coin', 0.7);
      if (was === 0 && this.step?.at) {
        const t = this.step.at, p = this.view.project(t.x,2,t.z);
        if (!p.on || p.x < 100 || p.x > $('side').offsetLeft - 80 || p.y < 100 || p.y > innerHeight - 150) this.view.look(t.x,t.z);
      }
    } else this.step = this.m.id === 'cyclades' ? guide(w) : null;
    // A harbour the guide sends you to has to be in sight, or there is nothing to click.
    const goal = this.step?.at; if (goal && w.harbours.includes(goal as Harbour) && !this.charted(goal)) w.unveil(1, goal, 90);
    this.task(); this.info();
    $('sand').classList.toggle('hide', !free); if (free) this.put('sand', ([1, 2] as FactionId[]).map((f) => `<h4>${f === 1 ? 'Add to your side' : 'Add to the enemy'}</h4><div>${(['mix', 'ram', 'boarder', 'bomber', 'fire', 'scout', ...(f === 2 ? ['monster'] : ['flagship'])] as string[]).map((v) => `<button data-act="spawn" data-f="${v === 'monster' ? 4 : f}" data-v="${v}">${v === 'mix' ? 'Mixed fleet' : v === 'monster' ? 'Kraken' : `3 ${CLASSES[v as Role].plural.toLowerCase()}`}</button>`).join('')}<button class="red" data-act="clear" data-f="${f}">Remove all</button></div>`).join('') + `<h4>Enemy doctrine</h4><select data-change="mind" aria-label="Enemy doctrine"><option value="">None: standard orders</option>${[...this.rt.library.values()].filter((q) => q.hooks && !q.id.startsWith('order-')).map((q) => `<option value="${q.id}" ${this.rt.assignments.some((x) => x.faction === 2 && !x.system && x.doctrine === q) ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}</select>`);
    this.context(); if (this.sheet !== null) this.page(); this.minimap();
    if (this.editing && this.logN !== this.rt.logs.length) { this.logN = this.rt.logs.length; const l = $('editor').querySelector('.log')!; l.innerHTML = this.rt.logs.slice(-60).map((q) => `<div class="${q.error ? 'e' : ''}"><span>${q.t.toFixed(1)} ${esc(q.from)}</span> ${esc(q.text)}${q.error && q.line ? ` (line ${q.line})` : ''}</div>`).join('') || '<span>Output from log() and errors appear here.</span>'; l.scrollTop = l.scrollHeight; }
  }
  /** In lessons, the current step stays in view above everything else in the panel. */
  private task() {
    if (this.w.passage && this.pane !== 'doctrines') {
      $('task').classList.remove('hide');
      this.put('task', briefing(this.w.passage, this.paused, this.w.passage.grain.some(s => s.id === this.view.follow), this.pauseOnContact, this.convoyDetour)); return;
    }
    const g = this.m.id === 'lessons' ? this.step : null; $('task').classList.toggle('hide', !g); if (!g) return;
    this.put('task', `<small>Lesson ${g.n} of ${LESSON_COUNT}</small><h3>${g.title}</h3><p>${g.how}</p>${g.progress ? `<span class="groove"><i style="width:${Math.round(g.progress * 100)}%"></i></span>` : ''}`);
  }
  /** The one panel: only what the selected thing can do. */
  private context() {
    const s = this.ships(), h = this.port !== null && !s.length ? this.w.harbours[this.port] : null; if (this.pane === 'doctrines' && h) this.pane = 'main';
    const doc = this.pane === 'doctrines';
    if ($('rail').classList.contains('hide') === doc) $('commands').scrollTop = 0;
    $('rail').classList.toggle('hide', !doc);
    let q = '';
    if (doc) q = `<header><button data-act="pane" data-tip="Back">‹</button><h3>Doctrines</h3></header>`;
    else if (this.foe !== null && this.w.get(this.foe) && this.w.get(this.foe)!.faction !== 1 && this.w.sees(1, this.w.get(this.foe)!)) q = this.enemy(this.w.get(this.foe)!);
    else if (this.placing) {
      const { h: base, b } = this.placing;
      q = `<header><h3>${base.name} · ${BUILDINGS[b].name}</h3></header><p>Click a green footprint inside this district. To build on another island, select its settlement or found one with an empty boat.</p><button class="deal" data-act="autoPlace">Choose a free site for me</button><button class="more" data-act="cancelPlace">Cancel · Esc</button>`;
    }
    else if (h) q = this.town(h);
    else if (s.length) q = this.crew(s);
    else if (this.bed !== null) {
      const b = this.w.shoals.find(k => k.id === this.bed)!, risk = this.w.passage?.patrolRisk(b);
      const n = this.w.fleet(1).filter(k => k.orders[0]?.k === 'fish' && k.orders[0].shoal === b.id).length;
      q = `<header><h3>${b.kind === 'amber' ? 'Amber beach' : 'Fishing ground'}</h3></header>${this.volumeBar(b)}` + (!b.fish ? '<p>Depleted. Try another site.</p>' :
        `<p>${n} assigned<br>Nearest port · ${this.w.port(1,b)?.name ?? 'none'}</p>
        ${risk ? `<p class="foe">${risk} · escort advised</p>` : ''}
        <button class="go" data-act="work" data-v="1" data-tip="The nearest idle boat will work here until the site runs out">Send idle boat</button>`);
    }
    else if (this.w.passage) q = `<header><h3>The Salt Passage</h3></header>
      <p>Click to select. Right-click a job or destination. Shift adds waypoints.</p>
      <p>Fish and amber run out. Scout the island beaches or escort boats across the channels.</p>
      <p>North: shoals and a boarding patrol. South: deep water under two fort guns.</p>
      <button class="go" data-act="fleet">Plan crossing</button>
      <p>Lose Paros or two grain ships and the route closes.</p>`;
    else if (this.step && this.m.id !== 'lessons') { const g = this.step; q = `<header><h3>${g.title[0].toUpperCase()}${g.title.slice(1)}</h3></header><p>${g.how}</p>${g.progress ? `<span class="groove"><i style="width:${Math.round(g.progress * 100)}%"></i></span>` : ''}<button class="go" data-act="next">${g.tab ? 'Open the town' : 'Show me'}</button>`; }
    if (this.m.id !== 'lessons' && this.step && (s.length || h || this.foe !== null || this.bed !== null) && !doc) q += `<button class="next" data-act="next" data-tip="${esc(this.step.how)}"><small>Next</small>${this.step.title[0].toUpperCase()}${this.step.title.slice(1)}</button>`;
    this.put('ctx', q); const i = this.quill, hint = EXAMPLE; if (i.placeholder !== hint) i.placeholder = hint;
  }
  /** An enemy you clicked, and what the ships you hold can do to it. */
  private enemy(t: Ship) {
    const shipment = t.grain ? '<p>Board to recover the grain.</p>' : t.freight?.shot ? `<p>${t.freight.shot} shots aboard. Board to take the ammunition or sink it to cut supplies.</p>` : '';
    const s = this.ships().filter((x) => !civil(x.role)), p = Math.round((t.hull / t.maxHull) * 100), c = Math.round((t.crew / t.maxCrew) * 100), b = (v: string, k: string, l: string, tip: string, no = false) => `<button class="do ${no ? 'no' : ''}" data-act="strike" data-v="${v}" data-tip="${tip}"><span>${l}</span><kbd>${k}</kbd></button>`;
    return `<header><h3>${esc(t.name)}</h3></header><p class="foe">${FACTIONS[t.faction].name}, ${t.cls.name}</p>${shipment}${relief(t.role, { fire: t.burning > 0 }).replace('<svg ', '<svg class="face" ')}<dl><dt>Hull</dt><dd><span class="groove ${p < 35 ? 'hurt' : ''}"><i style="width:${p}%"></i></span></dd><dt>Crew</dt><dd><span class="groove ${c < 35 ? 'hurt' : ''}"><i style="width:${c}%"></i></span></dd></dl>${s.length ? `<div class="acts2">${b('attack', 'F', 'Attack', 'Keep in range and shoot')}${b('ram', 'R', 'Ram', this.odds('ram', t), !s.some((x) => x.cls.ram > 0))}${b('board', 'B', 'Board', this.odds('board', t), t.role === 'monster')}</div><p>${t.role === 'monster' ? '' : `Boarding: ${this.odds('board', t)}.`}</p>` : '<p>Select warships first, then click this ship to attack it.</p>'}`;
  }
  private status(s: Ship) {
    const job = s.orders[0];
    if (job?.k === 'fish') {
      const bed = this.w.shoals.find(b => b.id === job.shoal);
      if (bed) {
        const action = this.paused ? 'Paused' : this.moorage(s) ?? (s.helm?.v.k === 'dock' ? 'Returning' : bed.kind === 'fish' ? 'Fishing' : 'Digging amber');
        return `${action} → ${this.w.returnPort(s,bed)?.name ?? 'No port'}`;
      }
    }
    if (job?.k === 'dock') return `${job.unload ? 'Unload' : dockedAt(this.w,s)?.id === job.harbour ? 'Docked' : 'Dock for cargo'} · ${this.w.harbours[job.harbour].name}${this.paused ? ' · paused' : ''}`;
    if (job?.k === 'bombard' && job.fort !== undefined) return `Bombard · ${this.w.enemyFort(this.w.harbours[job.harbour],job.fort)?.name ?? 'Fortress'}`;
    if (job?.k === 'settle') return `${job.fort ? 'Found fort' : 'Found settlement'}${this.paused ? ' · paused' : ' · sailing to shore'}`;
    if (job?.k === 'move' && job.treasure !== undefined) return this.paused ? 'Collect treasure · paused' : 'Collecting treasure';
    if (this.paused && job) return `${job.k === 'fish' ? 'Gather' : job.k === 'move' ? 'Sail' : job.k} · paused`;
    if (s.helm?.v.k === 'dock' && s.cargo && !s.berth) return `${this.moorage(s) ?? `Returning to ${this.w.harbours[s.helm.v.harbour].name}`} · ${Math.floor(s.cargo.amount)} ${s.cargo.kind}`;
    if (s.helm?.v.k === 'fish' && s.cargo) return `${this.verb(s)} · ${Math.floor(s.cargo.amount)}/${this.w.hold(s)}`;
    const activity = this.moorage(s) || (s.refit ? 'Going in to be fitted' : s.helm ? this.verb(s) : 'Waiting for orders');
    if (s.cargo && !s.grain && !s.docked) {
      const goods = s.cargo.kind === 'trade' ? 'Trade goods' : `${Math.floor(s.cargo.amount)} ${s.cargo.kind}`;
      return `${activity} · ${goods}`;
    }
    const source = s.helm?.by;
    return source && source !== 'Your orders' ? `${activity} · ${esc(source)}` : activity;
  }
  private crew(s: Ship[]) {
    if (this.mode === 'unload') return unloadPicker(this.w,s);
    const w = this.w, one = s.length === 1 ? s[0] : null, work = s.every((x) => civil(x.role)), avg = Math.round((s.reduce((a, x) => a + x.hull / x.maxHull, 0) / s.length) * 50) * 2, kinds = [...new Set(s.map((x) => x.role))], shot = this.shot();
    const mode = (art: 'move' | 'explore' | 'amber' | 'fish' | 'escort' | 'patrol', label: string, key = '') =>
      tile(art,label,MODE_TEXT[art],'mode',art,key,this.mode === art);
    const found = (fort: boolean) => {
      const cost = w.settleCost(1,fort), needsHome = fort && !w.harbours.some(h => h.faction === 1 && !h.outpost);
      const tip = needsHome ? 'Found a settlement first.' : `${words(cost)}. Keep the ship. ${fort ? 'Supply weapons and ammunition by sea.' : 'Build a quay with local stores.'}`;
      return tile(fort ? 'fort' : 'town',fort ? 'Fortress' : 'Settle',tip,'found',fort ? 'fort' : 'town','',this.mode === 'settle' && this.foundingFort === fort,needsHome);
    };
    const build = work && one && !one.grain ? found(false) + found(true) : '';
    const loaded = s.some(q => !q.grain && (q.cargo || q.freight));
    const receive = one && one.unloadAt !== undefined && w.returnPort(one);
    const unload = tile('cargo','Unload',`Choose a dock for this and future loads. Now: ${receive ? receive.name : 'nearest'}. Weapons stay aboard.`,'unload');
    const tiles = [mode('move','Move'),tile('stop','Stop','Clear the route and hold position.','stop','','K')];
    if (work && s.some(q => !q.grain)) {
      tiles.push(unload,mode('explore','Scout'),mode('amber','Amber'),mode('fish','Fish'),build);
    } else {
      if (!work) {
        tiles.push(tile('fight','Attack',MODE_TEXT.fight,'attack','fight','F',this.mode === 'fight'),
          tile('board','Board',MODE_TEXT.board,'attack','board','B',this.mode === 'board'));
        if (s.some(q => q.cls.ram)) tiles.push(tile('ram','Ram',MODE_TEXT.ram,'attack','ram','R',this.mode === 'ram'));
        tiles.push(mode('patrol','Patrol','T'));
        if (s.length > 2) tiles.push(tile('shape','Form',`Change formation. Now: ${this.shape}.`,'shape','','V'));
        if (this.unlockedShots().length > 1 && s.some(q => ['bomber','flagship','siege'].includes(q.role))) {
          const burning = w.realms[1].until.fire > w.time;
          tiles.push(tile('ammo','Shot',burning ? `Burning stones. ${SHOT_NAME[shot]} resumes after Power of Fire.` : `Cycle ammunition. Now: ${SHOT_NAME[shot]}.`,'ammo','','C',burning || shot !== 'stone'));
        }
        if (loaded) tiles.push(unload);
      }
      tiles.push(mode('explore','Scout'));
    }
    tiles.push(tile('repair','Repair','Go to the nearest friendly dock.','repair','','X'),mode('escort','Escort','G'));
    const orders = `<div class="commands">${tiles.join('')}</div>`;
    const conversion = one?.role === 'trader' && this.capital() && this.mode === 'settle' && !this.foundingFort ?
      `<button class="deal" data-act="found" data-v="convert">${this.convertMerchant ? 'Cancel conversion' : `Give up ${esc(one.name)} instead · save 100 amber`}</button>` : '';
    const gear = work ? conversion : w.passage ? '' : w.has(1, 'workshop') ? `<div class="grid gear">${(Object.keys(GEAR) as Gear[]).map((k) => { const n = s.filter((x) => x.gear === k).length; return `<button data-act="fit" data-v="${k}" class="${s.every((x) => w.canFit(1, x, k)) ? 'no' : ''}" data-tip="${GEAR[k].cost.amber} amber a ship. ${GEAR[k].blurb}">${GEAR[k].name}${n ? ` <b>${n}</b>` : ''}</button>`; }).join('')}</div>` : '';
    const known = POWER_KEYS.filter(([k]) => w.realms[1].learned[k] && w.has(1,POWERS[k].temple));
    const powers = !work && known.length ? `<div class="grid four">${known.map(([k,key]) => {
      const active = w.realms[1].until[k] - w.time, wait = w.realms[1].ready[k] - w.time;
      const icon = em(k === 'fire' ? 'pots' : k === 'shield' ? 'escort' : k);
      return `<button class="met ${this.mode === k || active > 0 ? 'on' : ''} ${w.canCall(1,k) && active <= 0 ? 'no' : ''}" data-act="power" data-v="${k}" data-tip="${POWERS[k].name} (${key}), ${POWERS[k].amber} amber. ${POWERS[k].blurb}">${wait > 0 ? `<b>${Math.ceil(active > 0 ? active : wait)}</b>` : icon}</button>`;
    }).join('')}</div>` : '';
    const role = one ? `<p class="kind"><b>${one.cls.name}</b>${w.passage ? deepHull(one) ? ' · deep' : ' · shallow' : ''}<br>${purpose(one,!!w.passage)}</p>` : '';
    const portrait = kinds.length === 1 ? vessel(kinds[0]) : '';
    const burning = s.filter(q => q.burning > 0).length;
    const warning = burning ? `<small class="short">${one ? 'Burning' : `${burning} burning`}</small>` : '';
    const docked = one && !one.grain && dockedAt(w,one);
    const cargo = one ? (this.choosingPort === one.id ? '' : grainOrders(w,one)) + cargoPanel(w, one, this.cargoSize <= w.hold(one) ? this.cargoSize : 0, this.choosingPort === one.id) : '';
    if (one && docked && this.shipOrders !== one.id) {
      const arms = equipment(w,docked,one,this.loading === one.id);
      const show = !!arms && this.armsTab === one.id;
      const tabs = arms && this.choosingPort !== one.id ? `<div class="pair">
        <button data-act="cargoTab" data-v="goods" class="${show ? '' : 'on'}">Goods & ammo</button>
        <button data-act="cargoTab" data-v="arms" class="${show ? 'on' : ''}">Arms ${one.machines?.length ?? 0}/${artillery.racks(one)}</button></div>` : '';
      return `<header>${portrait}<h3>${esc(one.name)} · Cargo${warning}</h3></header><p class="status">${this.status(one)}</p>${build || loaded ? `<div class="commands">${build}${unload}</div>` : ''}${conversion}${tabs}${show && tabs ? arms : cargo}
        <div class="pair"><button data-act="shipOrders" data-id="${one.id}">Ship orders</button><button data-act="pane">Doctrines</button></div>`;
    }
    if (!docked) this.armsTab = this.shipOrders = undefined;
    const actions = docked && one ? `<button class="deal" data-act="shipOrders" data-id="${one.id}">Transfer cargo</button>` : cargo;
    const details = one ? `<p class="status">${this.status(one)}</p>${orders}${conversion}${actions}${this.voyage(one)}${work ? this.cargo(one) :
      `<p>Hull ${Math.ceil(one.hull)}/${one.maxHull} · crew ${Math.ceil(one.crew)}/${one.maxCrew}<br>Board ${w.strength(one).toFixed(1)} · ${one.kills} victories</p>`}` :
      `<div class="roll fleet">${s.map(q => {
        const status = this.status(q);
        return `<button data-act="pickship" data-id="${q.id}" data-tip="${status}">${vessel(q.role)}<b>${esc(q.name)} <small>${q.cls.name}</small></b><span>${status}</span></button>`;
      }).join('')}</div>`;
    if (w.passage && !one && s.some(q => q.grain)) {
      const escorts = s.filter(q => !civil(q.role));
      return `<header><h3>Grain convoy${warning}</h3></header>${details}${plan(w.passage, s)}
        ${escorts.length ? '<button class="more" data-act="role" data-v="war" data-in="1">Command escorts</button>' : ''}
        <p>Click a ship’s name to give it separate orders.</p>`;
    }
    const fighters = s.filter(q => !civil(q.role)), preferCrew = fighters.every(q => q.aimCrew);
    const policy = work ? '' : `<div class="policy">${(['guard','return','silent'] as const).map(k =>
      `<button data-act="fire" data-v="${k}" class="${fighters.every(q => (q.firePolicy ?? 'guard') === k) ? 'on' : ''}" data-tip="Standing fire policy. A direct attack overrides this.">${{guard:'Fire at will', return:'Return fire', silent:'Hold fire'}[k]}</button>`).join('')}</div>
      <button class="more" data-act="aimcrew" data-v="${preferCrew ? 'hull' : 'crew'}" data-tip="Target crew: lighter shots, stone catapults hold fire.">${preferCrew ? 'Aiming at crew · target hull' : 'Target crew'}</button>`;
    const filters = kinds.length > 1 ? `<div class="grid kinds">${kinds.map(k =>
      `<button data-act="role" data-v="${k}" data-in="1" data-tip="Keep only the ${CLASSES[k].plural.toLowerCase()}">${vessel(k)}<b>${s.filter(x => x.role === k).length}</b></button>`).join('')}</div>` : '';
    return `<header>${portrait}<h3>${one ? esc(one.name) : `${s.length} ships`}${warning}</h3></header>${role}${one ? '' : orders}${details}${w.passage ? plan(w.passage, s) : ''}${filters}<span class="groove ${avg < 35 ? 'hurt' : ''}" data-tip="Hull ${avg}%"><i style="width:${avg}%"></i></span>${policy}${work ? '' : gear}${powers}<button class="more" data-act="pane" data-tip="Behaviours these ships follow by themselves">Doctrines</button>`;
  }
  private voyage(s: Ship) {
    if (s.grain || !civil(s.role) || dockedAt(this.w,s)) return '';
    const job = s.orders[0], p = this.w.passage;
    if (job?.k !== 'fish' && job?.k !== 'settle' && job?.k !== 'dock' && !s.freight && this.view.follow !== s.id) return '';
    const bed = job?.k === 'fish' && this.w.shoals.find(b => b.id === job.shoal);
    const risk = p && bed && p.patrolRisk(bed);
    const guard = p?.escortFor(s);
    const help = guard?.assigned ? `<p>Escorted by ${esc(guard.assigned.name)}</p>` :
      guard?.idle && (risk || s.freight) ? `<button class="deal" data-act="guardBoat" data-id="${s.id}" data-v="${guard.idle.id}" data-tip="The escort moves between this boat and visible threats.">Escort with ${esc(guard.idle.name)}</button>` : '';
    return `${risk ? `<p class="foe">${risk}</p>` : ''}${help}<button class="more" data-act="followShip">${this.view.follow === s.id ? 'Stop following' : 'Follow ship'} · .</button>`;
  }
  /** The hold, one square for every ten it can carry. */
  private cargo(s: Ship) {
    if (s.grain) return this.w.passage ? '<p>Sealed grain · Naxos</p>' : '';
    if (s.freight || dockedAt(this.w, s)) return s.cargo?.kind === 'trade' ? '<p>Trade goods · sell at the next port</p>' : '';
    const size = this.w.passage ? 100 : 10, n = Math.ceil(this.w.hold(s) / size), c = s.cargo, full = !c ? 0 : c.kind === 'trade' ? n : Math.ceil(c.amount / size), icon = c ? ic({ trade: 'coin', fish: 'jar', amber: 'amber' }[c.kind]) : '';
    return `<div class="hold" data-tip="${c ? (c.kind === 'trade' ? 'Trade goods, sold at the next port' : `${Math.floor(c.amount)} ${WHAT[c.kind]} of ${this.w.hold(s)}`) : `Empty. Holds ${this.w.hold(s)}.`}">${Array.from({ length: n }, (_, i) => `<i>${i < full ? icon : ''}</i>`).join('')}</div>`;
  }
  /** A town, or the one building you picked in it. */
  private town(h: Harbour) {
    const w = this.w, r = { ...w.realms[1], ...h.stores };
    const islands = w.harbours.filter(o => o.faction === 1 && o !== h);
    const workshop = h.workshop ? `<button class="more" data-act="town" data-v="${h.id}" data-n="workshop" data-tip="Improve range, damage or fire rate for your ships and forts">Open Workshop</button>` : '';
    const switchPort = islands.length ? `<button data-act="town" data-v="${islands.find(o => o.id > h.id)?.id ?? islands[0].id}" data-tip="Visit the next settlement or fort" aria-label="Next island">›</button>` : '';
    const moored = w.fleet(1).filter(s => dockedAt(w,s) === h);
    const route = w.cyclades;
    const crossing = route?.home === h && h.hall ?
      `<button class="more" data-act="showGate" data-tip="Select an empty merchant docked here to send grain. Click to see the passage.">Grain route · ${route.report}</button>` : '';
    const manifest = crossing + (moored.length ? `<div class="roll">${moored.map(s => `<button data-act="pickship" data-id="${s.id}"><b>${esc(s.name)}<small>${s.cls.name}</small></b><span>${s.grain ? 'Grain' : 'Transfer cargo'}</span></button>`).join('')}</div>` : '');
    const local = `<div class="stocks" data-tip="${h.stores ? 'Local stores' : 'Stores'} at ${h.name}">
      <span>Amber<b>${Math.floor(r.amber)}</b></span><span>Fish<b>${Math.floor(r.fish)}</b></span>
      <span>Shots<b>${h.shot ?? 0}</b></span></div>`;
    if (h.outpost && h.faction === 1) {
      const p = artillery.forts(h)[0];
      return `<header><h3>${h.name}</h3>${switchPort}</header>${batteryPanel(w,h,p,this.refit === p.id)}
        <p>Deliver Workshop weapons and ammunition here via Dock for cargo.</p>${manifest}`;
    }
    if (h.faction !== 1 && this.site?.h === h.id) {
      const f = w.enemyFort(h,this.site.id);
      if (f && !w.visible(1,f.p.x,f.p.z)) return `<header><h3>${h.name}</h3></header><p>Out of sight</p>`;
      if (f && h !== w.passage?.fort) return `<header><h3>${f.name}</h3></header><p>${this.fortInfo(h,f.p.id)}</p><p>Select a warship and right-click the tower to bombard it.</p>`;
    }
    if (h === w.passage?.fort && h.faction === 2) return `<header><h3>${h.name}</h3></header><p>${w.passage.armed ? 'Break both weapons to open the route.' : 'Disarmed'}</p>${w.passage.mounts.map(m => `<p>${m.name} · ${m.hp > 0 ? `${Math.ceil(m.hp)} HP · range ${m.weapon.min}–${m.weapon.range}` : 'broken'}</p>`).join('')}`;
    if (h.faction !== 1) return `<header><h3>${h.name}</h3></header><p>${FACTIONS[h.faction].name}. ${h.faction ? '' : 'Trade with it, or take it.'}</p><span class="groove" data-tip="Walls"><i style="width:${Math.round((h.hp / h.maxHp) * 100)}%"></i></span><p>Garrison of ${Math.ceil(h.garrison)}</p>`;
    const done = (v: number) => `<span class="groove"><i style="width:${Math.round(v * 50) * 2}%"></i></span>`;
    /** The price as it is printed on a button. What you cannot afford is red. */
    const cost = (c: Partial<Price> & { fish?: number }, funds: Price = r) => `<span class="cost">${c.amber ? `<i class="${funds.amber < c.amber ? 'red' : ''}">${ic('amber')}${c.amber}</i>` : ''}${c.fish ? `<i class="${r.fish < c.fish ? 'red' : ''}">${ic('jar')}${c.fish}</i>` : ''}</span>`;
    const cell = (act: string, v: string, pic: string, tip: string, o: { no?: string | null; cls?: string; extra?: string; name?: string; cost?: Partial<Price> | null } = {}) => `<button class="cell ${o.no ? 'no' : ''} ${o.cls ?? ''}" data-act="${act}" data-v="${v}" data-tip="${esc(tip)}">${pic}${o.extra ?? ''}${o.name ? `<small>${o.name}</small>` : ''}${o.cost && !o.no?.startsWith('Needs a') ? cost(o.cost, act === 'upgrade' ? w.buildingFunds(h) : ['craft','power','learn'].includes(act) ? w.realms[1] : r) : ''}</button>`;
    const deal = (act: string, v: string, label: string, c: Partial<Price> | null, tip: string, no?: string | null, cls = '') => `<button class="deal ${no ? 'no' : ''} ${cls}" data-act="${act}" data-v="${v}" data-tip="${esc(tip)}${no ? ` ${no}.` : ''}"><span>${label}</span>${c ? cost(c, act === 'upgrade' ? w.buildingFunds(h) : ['craft','power','learn'].includes(act) ? w.realms[1] : r) : ''}</button>`;
    const raise = (b: Building, label: string) => { const c = w.upgradeCost(h, b), no = w.canRaise(1, h, b); return h.works?.what === b ? `<button class="deal" data-act="halt" data-tip="Stop work and get everything back"><span>Building, ${Math.ceil(h.works!.t)} s</span></button>` : c ? deal('upgrade', b, label, c, BUILDINGS[b].gives, no, this.step?.focus === b ? 'hint' : '') : ''; };
    const ships = (l: Role[]) => `${h.queue[0] ? `<p>${h.queue[0].t <= 0 ? 'Launch blocked · clear the slip or a berth' : `${h.queue.length} ordered · ${Math.ceil(h.queue[0].t / (h.yard > 1 ? 1.3 : 1))} s to launch`}</p>` : ''}${h.rally ? '<button class="more" data-act="unrally">Clear rally point</button>' : ''}<div class="grid">${l.map((k) => {
      const c = w.price(1,k,h), no = w.canBuild(1,h,k), n = h.queue.filter(x => x.cls === k).length, now = h.queue[0]?.cls === k ? h.queue[0] : null;
      return cell('build', k, vessel(k), `${w.passage ? standardFit(k)?.cls.name : CLASSES[k].name}, ${words(c)}. ${w.passage ? 'Standard fit.' : CLASSES[k].blurb}${no ? ` ${no}.` : ''}`, { no, cost: c, name: w.passage ? (standardFit(k)?.cls.name.split(' ')[0] ?? k) : SHORT[k] ?? CLASSES[k].name, cls: this.step?.focus === k ? 'hint' : '', extra: `${n ? `<b>${n}</b>` : ''}${now ? done(1 - now.t / CLASSES[k].time) : ''}` });
    }).join('')}</div>${h.queue.length ? `<button class="more" data-act="cancel" data-v="${h.queue.length - 1}" data-tip="Cancel the last ship and get everything back">Cancel last</button>` : ''}`;
    const crafts = () => `<div class="grid">${(Object.keys(CRAFTS) as Craft[]).filter(k => !w.passage || k === 'speed').map(k => {
      const c = w.craftCost(1,k), no = w.canCraft(1,k), n = r.craft[k];
      const icon = em({ armour: 'escort', speed: 'wind', ram: 'ram', power: 'fight', range: 'patrol', siegecraft: 'pots' }[k]);
      const name = { armour: 'Armour', speed: 'Speed', ram: 'Rams', power: 'Power', range: 'Range', siegecraft: 'Siegecraft' }[k];
      const bonus = k === 'speed' ? ` · +${Math.round((w.speedFactor(1)-1)*100)}%` : '';
      return cell('craft', k, `<span class="met">${icon}</span>`, `${CRAFTS[k].name}${c ? `, ${words(c)}` : ''}. ${CRAFTS[k].blurb}${no ? ` ${no}.` : ''}`, {no,cost:c,name:n ? name+bonus : name,extra:n ? `<b>${n}</b>` : ''});
    }).join('')}</div>`;
    const L = this.lot(), q = L?.p;
    if (q) {
      const back = `<header><button data-act="tab" data-v="buildings" data-tip="The whole town" aria-label="Back to the town">‹</button><img src="${this.art[q.what]}" alt=""><h3>${q.what === 'yard' && h.yard > 1 ? 'Dock' : BUILDINGS[q.what].name}</h3></header>`;
      if (h.works?.plot === q || (h.works?.what === q.what && q.what === 'yard')) return `${back}<p>${h.works.what === 'yard' && h.yard ? 'Growing into a Dock' : 'The builders are at work'}. ${Math.ceil(h.works.t)} s left.</p>${done(1 - h.works.t / h.works.total)}<button class="more" data-act="halt" data-tip="Stop work and get everything back">Stop and refund</button>`;
      const hurt = this.hurt().length, berths = w.berths(h), used = w.ships.filter((s) => s.alive && s.berth && s.berth.b.harbour === h.id).length;
      if (w.passage) {
        if (q.what === 'workshop') return `${back}${crafts()}${foundry(w,h,this.foundryAt === h.id)}${armoury(w,h)}${laboratory(w,this.group)}<p>Standard weapons are supplied with every galley.</p>${ships(['scout','bomber','boarder','siege'])}`;
        if (q.what === 'school') return `${back}<p>Longer sight. Unlocks siege ships with a Workshop.</p>${ships(['siege'])}`;
        if (q.what === 'smithy') return `${back}<p>Unlocks fitted boarding galleys and royal ships.</p>${ships(['boarder','flagship'])}`;
        if (q.what === 'tower') return `${back}${batteryPanel(w,h,q,this.refit === q.id)}`;
      }
      switch (q.what) {
        case 'yard': return `${back}${local}${ships(w.passage ? BUILDABLE.filter(k => k !== 'fire') : BUILDABLE)}${armoury(w,h)}${h.yard === 1 ? raise('yard', 'Turn into a Dock') : ''}${manifest}`;
        case 'moorage': return `${back}${local}<p>${used} of ${berths.length} berths in use. Ships unload at the nearest one.</p>${ships(['boat', 'trader', 'scout'])}${hurt ? `<button class="deal" data-act="mend" data-tip="Every hurt ship comes in, and goes back to waiting when it is whole"><span>Call in ${hurt} hurt ${hurt > 1 ? 'ships' : 'ship'}</span></button>` : ''}${manifest}`;
        case 'market': {
          const label = (asset: number | artillery.Machine) => {
            if (typeof asset !== 'number') return artillery.machines[asset][0];
            const s = w.get(asset);
            return s ? `${esc(s.name)} · ${s.cls.name}` : 'Ship';
          };
          if (this.sale?.port === h) {
            const {asset} = this.sale, quote = w.offer(1,h,asset);
            const cancel = '<button class="more" data-act="cancelSale">Cancel</button>';
            if (typeof quote === 'string') return `${back}<p>${quote}</p>${cancel}`;
            return `${back}<p>Sell ${label(asset)}?</p><p>${h.name} receives ${words(quote)}. This cannot be undone.</p>
              ${cancel}${deal('sell',String(asset),'Confirm sale',null,'Remove this asset and collect payment here.')}`;
          }
          const assets = [
            ...artillery.models.filter(m => h.arsenal?.[m]),
            ...w.fleet(1).filter(s => !s.grain && w.nearMarket(s,h)).map(s => s.id),
          ];
          const offers = assets.map(asset => {
            const quote = w.offer(1,h,asset), no = typeof quote === 'string' ? quote : null;
            const detail = typeof quote === 'string' ? quote : `Sell for ${words(quote)}`;
            return deal('offer',String(asset),`${label(asset)}<small>${detail}</small>`,null,'Review sale.',no);
          });
          return `${back}${local}${deal('food','','Buy 60 fish',{amber:90},'Ships need provisions to launch.',r.amber < 90 ? 'Not enough amber' : null)}
            <p>Sell for ${40+h.market*10}% · stored weapons and empty ships near this pier.</p>${offers.join('')}`;
        }
        case 'workshop': return `${back}<p>Permanent research · current and future ships</p>${crafts()}${foundry(w,h,this.foundryAt === h.id)}${armoury(w,h)}${laboratory(w,this.group)}`;
        case 'smithy': return `${back}<p>Unlocks the Temple of War in a Town. Research ship speed and armour at the Workshop.</p>${workshop}`;
        case 'tower': return `${back}${batteryPanel(w,h,q,this.refit === q.id)}${deal('hire', '', 'Hire 12 guards', { amber: 60 }, 'More guards make the harbour harder to storm.', w.canHire(1, h))}`;
        case 'sea': case 'war': {
          const rows = POWER_KEYS.filter(([k]) => POWERS[k].temple === q.what).map(([k,key]) => {
            const d = POWERS[k], active = Math.ceil(r.until[k]-w.time), wait = Math.ceil(r.ready[k]-w.time);
            const tip = `${d.blurb} ${d.amber} amber per cast.${d.wait ? ` Recharges in ${d.wait}s.` : ''}`;
            if (!r.learned[k]) return deal('learn',k,`Learn ${d.name}<small>${d.amber} per cast${k === 'fire' ? ' · Unlock Fire Siphons' : ''}</small>`,w.learnCost(1,k),tip,w.canLearn(1,k));
            const status = active > 0 ? `Active · ${active}s` : wait > 0 ? `Ready in ${wait}s` : `Cast · ${key}`;
            return deal('power',k,`${d.name}<small>${status}</small>`,{amber:d.amber},tip,w.canCall(1,k),this.mode === k ? 'on' : '');
          });
          return `${back}<p>Learn once. Pay amber for each cast.</p>${rows.join('')}`;
        }
        case 'school': return `${back}<p>Ships see further and upgrades cost a quarter less.</p>${deal('chart', '', 'Find fish or amber', { amber: 80 }, 'The sages show you fish or amber nobody has found yet.', w.canChart(1))}`;
      }
    }
    if (this.tab === 'ships' && !h.yard) return `<header><button data-act="tab" data-v="buildings" aria-label="Back to the town">‹</button><h3>Boats</h3></header>${ships(['boat', 'trader', 'scout'])}`;
    // The town itself: what can still be built here. Buildings that stand are picked in the town.
    return `<header><h3>${h.name}</h3>${switchPort}</header>${local}${stockpile(h)}<div class="grid">${BUILDING_LIST.filter((b) => (!w.passage || !!district[b]) && (h.hall || h[b] || !BUILDINGS[b].needs?.includes('hall')) && (!h[b] || repeats(b))).map((b) => {
      const B = BUILDINGS[b], c = w.upgradeCost(h, b), no = w.canRaise(1, h, b), on = h.works?.what === b ? h.works : null;
      return cell(on ? 'halt' : 'upgrade', b, `<img src="${this.art[b]}" alt="${B.name}" draggable="false">`, on ? `${B.name}, ${Math.ceil(on.t)} s left. Click to stop work and get everything back.` : `${B.name}${c ? `, ${words(c)}` : ''}. ${B.gives}${no && c ? ` ${no}.` : ''}`, { no: on ? null : no, cost: on ? null : c, cls: !on && this.step?.focus === b ? 'hint' : '', name: { sea: 'Sea Temple', war: 'War Temple', school: 'School' }[b as string] ?? B.name, extra: on ? done(1 - on.t / on.total) : h[b] ? `<b>${h[b]}</b>` : '' });
    }).join('')}</div>${h.hall ? '' : raise('hall', 'Become a town')}<button class="deal ${['boat', 'trader', 'scout'].includes(this.step?.focus ?? '') ? 'hint' : ''}" data-act="ships" data-tip="Fishing boats, merchants and scouts${h.yard ? ', and warships' : ''}"><span>Build ${h.yard ? 'ships' : 'boats'}</span></button>${workshop}${h.stores ? '<p>Construction uses local stores first, then the home treasury.</p>' : '<p>Select a boat or merchant to build a fortress or settlement on another coast.</p>'}${manifest}`;
  }
  /** Ships that need a pier and are not on their way to one. */
  private hurt() { return this.w.fleet(1).filter((s) => s.hull < s.maxHull * 0.9 && !s.grapple && s.helm?.v.k !== 'dock'); }
  private shot() { return SHOTS.find((k) => k !== 'stone' && this.rt.assignments.some((a) => a.faction === 1 && a.doctrine.id === k)) ?? 'stone'; }
  // ---------- doctrines
  private open() { return this.rt.assignments.find((a) => a.id === this.sheet); }
  private show(v: Sheet) { this.sheet = v; this.railKey = ''; this.html.delete('sheet'); $('sheet').classList.toggle('hide', v === null); if (v !== null) this.page(true); }
  private set(k: string, v: unknown) {
    const a = this.open(), p = a?.doctrine.hooks?.params?.[k]; if (!a || !p) return;
    if (typeof v === 'number') { const st = p.step ?? 1, lo = p.min ?? 0, hi = p.max ?? 100; v = clamp(Number((lo + Math.round((v - lo) / st) * st).toFixed(4)), lo, hi); } a.params[k] = v; this.page(true);
  }
  private keysOnThread() { const s = this.stack(), i = s.findIndex((a) => a.priority < DIRECT), k = s.map((a) => String(a.id)); k.splice(i < 0 ? k.length : i, 0, 'orders'); return k; }
  private fixed(k: string) { return k !== 'orders' && !!this.rt.assignments.find((a) => String(a.id) === k)?.system; }
  /** Doctrines above the red block can overrule the player. Positions are local to the scrolling list. */
  private rail(dt: number) {
    if (this.pane !== 'doctrines') return;
    if (this.lift) {
      const panel = $('commands'), { top, bottom } = panel.getBoundingClientRect();
      const edge = clamp(this.mouse.y - bottom + 32, 0, 32) - clamp(top + 32 - this.mouse.y, 0, 32);
      if (edge) {
        const before = panel.scrollTop;
        panel.scrollTop += Math.sign(edge) * Math.ceil(Math.abs(edge) * dt * 12);
        if (before !== panel.scrollTop) this.moveDoctrine(this.lift.key, this.lift.y + panel.scrollTop - before, this.lift.order);
      }
    }
    const keys = this.lift?.order ?? this.keysOnThread(), mine = keys.indexOf('orders'), top = 24, gap = 36; let moving = false;
    const ys = keys.map((k, i) => { const to = this.lift?.key === k ? this.lift.y : top + 17 + i * gap + (i >= mine ? 3 : 0) + (i > mine ? 22 : 0); let y = this.slots.get(k) ?? to; y += (to - y) * Math.min(1, dt * 14); if (Math.abs(to - y) > 0.3) moving = true; else y = to; this.slots.set(k, y); return y; });
    const A = keys.map((k) => this.rt.assignments.find((a) => String(a.id) === k)), sum = (a: Assignment) => { if (a.error) return 'stopped by an error'; if (!a.enabled) return 'off'; if (a.system) return 'always last'; const q = Object.entries(a.doctrine.hooks?.params ?? {})[0]; return q && typeof a.params[q[0]] === 'number' ? this.fmt(q[1].type, Number(a.params[q[0]])) : typeof a.params[q?.[0] ?? ''] === 'string' ? esc(a.params[q![0]]) : ''; };
    const key = keys.map((k, i) => `${k}${A[i]?.enabled}${A[i] && sum(A[i]!)}${A[i]?.doctrine.name}`).join() + this.sheet + innerHeight + this.sel.size; if (key === this.railKey && !moving && !this.lift) return; this.railKey = key;
    const who = this.sel.size ? (this.sel.size === 1 ? 'On this ship' : `On these ${this.sel.size} ships`) : 'On the whole fleet', cap = (y: number, t: string) => `<div class="cap" style="top:${y.toFixed(1)}px">${t}</div>`, end = Math.max(Math.max(...ys) + 22, ys[mine] + 42);
    $('rail').style.height = `${end + 32}px`;
    $('rail').innerHTML = `${cap(top - 20, mine ? 'These overrule you' : who)}${cap(ys[mine] + 20, 'These obey you')}${keys.map((k, i) => { const a = A[i], order = a?.doctrine.id.startsWith('order-'); return `<div class="node ${a ? 'slab' : 'me'} ${i > mine ? 'under' : ''} ${a && !a.enabled ? 'off' : ''} ${a?.error ? 'err' : ''} ${String(this.sheet) === k ? 'open' : ''}" data-k="${k}" style="top:${ys[i].toFixed(1)}px">${a ? `<button class="gl met ${a.enabled ? 'on' : ''}" aria-label="${a.system ? 'About' : `Switch ${esc(a.doctrine.name)} ${a.enabled ? 'off' : 'on'}`}" ${a.system ? '' : `data-tip="Click to switch ${a.enabled ? 'off' : 'on'}. Drag the row to reorder."`}>${em(order ? 'chisel' : DOCTRINE_EMBLEM[a.doctrine.id] ?? 'eye')}</button><button class="nm">${esc(a.doctrine.name)}</button><span class="sum">${sum(a)}</span>` : `${ic('eye')}<button class="nm">${st('Your orders', 13)}</button>`}</div>`; }).join('')}<div class="foot slab" style="top:${end}px"><button data-act="sheet" data-v="add">Add</button><button data-act="mode" data-v="region" data-tip="Draw a boundary for Protect Region. Drawing alone sends no ships.">Draw guard zone</button></div>`;
    $('rail').classList.toggle('lifting', !!this.lift);
  }
  /** Rewrites priorities to match a new order on the thread, leaving doctrines that are not shown where they were. */
  private arrange(shown: string[]) {
    const all = this.rt.assignments.filter((a) => a.faction === 1 && !a.system), ids = all.map((a) => String(a.id)), cutAt = all.findIndex((a) => a.priority < DIRECT); ids.splice(cutAt < 0 ? ids.length : cutAt, 0, 'orders');
    const want = shown.filter((k) => !this.fixed(k)), set = new Set(want); let n = 0; const next = ids.map((k) => (set.has(k) ? want[n++] : k)), e = next.indexOf('orders');
    next.forEach((k, i) => { const a = all.find((q) => String(q.id) === k); if (a) a.priority = i < e ? DIRECT + (e - i) * 10 : DIRECT - ((i - e) * 90) / (next.length - e); }); this.rt.sort();
  }
  private moveDoctrine(key: string, position: number, order: string[]) {
    const y = clamp(position, 20, 44 + 36 * order.length);
    const rest = order.filter(q => q !== key), movable = rest.filter(q => !this.fixed(q));
    const i = movable.filter(q => this.slots.get(q)! < y).length;
    const index = i < movable.length ? rest.indexOf(movable[i]) : movable.length ? rest.indexOf(movable[i - 1]) + 1 : 0;
    rest.splice(index, 0, key);
    this.lift = { key, y, order: rest };
  }
  private grab(e: PointerEvent) {
    const t = e.target as Element, slide = t.closest('[data-slide]') as HTMLElement | null, node = t.closest('.node') as HTMLElement | null; if (e.button) return;
    const track = (move: (v: PointerEvent) => void, up: () => void) => { const end = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', end); up(); }; addEventListener('pointermove', move); addEventListener('pointerup', end); };
    if (slide) { e.preventDefault(); const k = slide.dataset.slide!, x0 = e.clientX, v0 = Number(this.open()?.params[k]), per = Number(slide.dataset.per); track((v) => this.set(k, v0 + (v.clientX - x0) * per), () => {}); return; }
    if (!node) return; const k = node.dataset.k!, y0 = e.clientY, start = this.keysOnThread(), glyphHit = !!t.closest('.gl'); let moved = false; e.preventDefault();
    const rail = $('rail'), offset = y0 - rail.getBoundingClientRect().top - this.slots.get(k)!;
    track((v) => {
      const dy = v.clientY - y0; if (!moved && Math.abs(dy) < 6) return; if (this.fixed(k)) { if (!moved) this.say('Standing routines always come last'); moved = true; return; } if (!moved) this.show(null); moved = true;
      this.moveDoctrine(k, v.clientY - rail.getBoundingClientRect().top - offset, this.lift?.order ?? start);
    }, () => {
      const L = this.lift; this.lift = null; this.railKey = ''; if (L) { this.arrange(L.order); const eyeAt = L.order.indexOf('orders'), a = this.rt.assignments.find((q) => String(q.id) === k); this.audio.play('order'); this.say(k === 'orders' ? (eyeAt ? `${eyeAt} doctrine${eyeAt > 1 ? 's' : ''} can overrule you` : 'Nothing can overrule you now') : `${a?.doctrine.name} ${L.order.indexOf(k) < eyeAt ? 'can overrule you' : 'obeys you first'}`); }
      if (moved) return; this.audio.play('click'); if (glyphHit && k !== 'orders' && !this.fixed(k)) this.act('toggle', { a: k }); else this.act('sheet', { v: k });
    });
  }
  private page(force = false) {
    const e = $('sheet'), v = this.sheet; let b = '', y = 150;
    if (v === 'add') b = `<h2>${st('Add a doctrine', 14)}</h2><div class="scroll">${[...this.rt.library.values()].filter((d) => d.hooks && !d.id.startsWith('order-') && !['kraken-mind', 'standard-orders', 'merchant-routine'].includes(d.id)).sort((p, q) => Number(p.builtin) - Number(q.builtin)).map((d) => `<button class="lib" data-act="assign" data-id="${d.id}"><span class="met">${em(DOCTRINE_EMBLEM[d.id] ?? 'eye')}</span><span><b>${esc(d.name)}</b><small>${esc(d.hooks!.description ?? '')}</small></span></button>`).join('')}</div><div class="acts"><button data-act="new">Write a new one</button></div>`;
    else if (v === 'orders') b = `<h2>${st('Your orders', 14)}</h2><p class="lead">Everything you command by hand sits at the red block. Drag it up or down: doctrines above it can overrule you, those below it cannot.</p>`;
    else {
      const a = this.open(); if (!a) return this.show(null); const D = a.doctrine, P = D.hooks?.params ?? {}, live = [...a.ships].filter((i) => this.w.get(i)?.faction === 1).length; y = $('rail').getBoundingClientRect().top + (this.slots.get(String(a.id)) ?? 40) - 17;
      b = `<h2>${st(D.name.slice(0, 22), 13.5)}</h2><p class="lead">${esc(D.hooks?.description ?? D.name)} ${a.scope === 'fleet' ? 'For the whole fleet.' : `For ${live} ship${live === 1 ? '' : 's'}.`}</p>${Object.entries(P).map(([k, p]) => this.dial(a, k, p)).join('')}${a.error ? `<p class="red">Line ${a.error.line}: ${esc(a.error.message)}</p>` : ''}<div class="acts"><button data-act="code" data-id="${D.id}">Open the code</button>${a.system ? '' : `<button data-act="toggle" data-a="${a.id}">Switch ${a.enabled ? 'off' : 'on'}</button><button data-act="drop" data-a="${a.id}">Remove</button>`}</div>`;
    }
    this.put('sheet', b, force); e.style.top = `${clamp(y, 62, Math.max(62, innerHeight - e.offsetHeight - 150))}px`;
  }
  /** One setting: a ruled scale, a row of ships, or a stud. */
  private dial(a: Assignment, k: string, p: { label?: string; type?: string; value?: unknown; min?: number; max?: number; step?: number; options?: string[] }) {
    const v = a.params[k], l = esc(p.label ?? k), W = 320;
    if (p.type === 'boolean' || typeof p.value === 'boolean') return `<button class="set choice" data-act="set" data-k="${k}" data-v="${!v}" role="checkbox" aria-checked="${!!v}"><span class="met ${v ? 'on' : ''}">${v ? '<svg viewBox="0 0 24 24"><path d="M4 12l6 6L20 6" fill="none" stroke="#fff3e2" stroke-width="3.500"/></svg>' : ''}</span>${l}</button>`;
    if (p.type === 'region' || p.type === 'harbour' || p.type === 'select') { const o = p.type === 'region' ? this.w.regions.map((q) => q.name) : p.type === 'harbour' ? this.w.harbours.map((q) => q.name) : p.options ?? []; return `<div class="set pickone"><span>${l}</span>${o.length ? o.map((x) => `<button class="${x === v ? 'on' : ''}" data-act="set" data-k="${k}" data-v="${esc(x)}">${esc(x)}</button>`).join('') : '<button class="on" data-act="mode" data-v="region">Mark one on the water</button>'}</div>`; }
    const lo = p.min ?? 0, hi = p.max ?? 100, sp = p.step ?? 1, n = Number(v), head = `<div class="hd"><span>${l}</span><b>${this.fmt(p.type, n)}</b></div>`;
    if (sp === 1 && hi <= 6) return `<div class="set">${head}<div class="gal">${Array.from({ length: hi }, (_, i) => `<button data-act="set" data-k="${k}" data-n="${Math.max(lo, i + 1)}" aria-label="${i + 1}">${relief('boarder', { off: i >= n })}</button>`).join('')}</div></div>`;
    const X = ((n - lo) / (hi - lo)) * W; let t = ''; for (let i = 0; i <= 20; i++) t += `M${i * 16} 15v${i % 5 ? 4 : 8}`;
    const pips = a.doctrine.id === 'repair-when-hurt' && k !== 'returnAt' ? this.ships().map((q) => `<path d="M${(clamp((q.hull / q.maxHull - lo) / (hi - lo), 0, 1) * W).toFixed(0)} 26l3 5h-6z" fill="${q.hull / q.maxHull < n ? 'var(--red)' : 'var(--ink)'}"/>`).join('') : '';
    return `<div class="set">${head}<svg class="rule" viewBox="-7 0 334 36"><path d="${t}M0 14.500H320" stroke="var(--soft)" stroke-width="1.300"/><path d="M0 14.500H${X}" stroke="var(--red)" stroke-width="3.500"/>${pips}<g data-slide="${k}" data-per="${(hi - lo) / W}" data-step="${sp}" role="slider" tabindex="0" aria-label="${l}" aria-valuenow="${n}"><rect x="${X - 18}" y="-4" width="36" height="40" fill="transparent"/><path d="M${X - 7} 0h14v7l-7 8-7-8z" fill="var(--red)"/></g></svg></div>`;
  }
  /** What a ship is doing at a quay, if it is at one. */
  private moorage(s: Ship) {
    const b = s.berth, h = s.helm?.v; if (!b) return h?.k === 'dock' && dist(s, this.w.harbours[h.harbour].dock) < 90 ? 'Dock occupied · waiting offshore' : null; const at = this.w.harbours[b.b.harbour].name;
    if (b.stage === 2 && s.orders[0]?.k === 'dock') {
      const job = s.handling;
      return job && job.until > this.w.time && job.harbour === b.b.harbour ? `${job.load ? 'Loading' : 'Unloading'} ${job.kind}` : `Docked at ${at}`;
    }
    return b.stage === 0 ? `Coming in to ${at}` : b.stage === 1 ? 'Tying up' : b.stage === 3 ? 'Casting off' : s.refit ? 'Docked, fitting a weapon' : s.cargo && s.cargo.kind !== 'trade' && h?.k === 'dock' ? `Unloading ${Math.ceil(s.cargo.amount)} ${WHAT[s.cargo.kind]}` : h?.k === 'dock' && s.role === 'trader' ? (s.cargo ? 'Selling goods' : 'Loading goods') : s.hull < s.maxHull * 0.99 ? `Docked, repairing ${Math.floor((s.hull / s.maxHull) * 100)}%` : s.crew < s.maxCrew * 0.97 ? 'Docked, taking on crew' : `Docked at ${at}`;
  }
  private verb(s: Ship) { if (s.orders[0]?.k === 'scout') return 'Scouting'; const h = s.helm!.v, nm = (i: number) => esc(this.w.get(i)?.name ?? ''); switch (h.k) { case 'move': return 'Sailing'; case 'engage': return `Fighting ${nm(h.target)}`; case 'keep': return `Escorting ${nm(h.target)}`; case 'board': return `Boarding ${nm(h.target)}`; case 'ram': return `Ramming ${nm(h.target)}`; case 'flee': return 'Fleeing'; case 'dock': return this.moorage(s) ?? `Making for ${this.w.harbours[h.harbour].name}`; case 'assault': return `Assaulting ${this.w.harbours[h.harbour].name}`; case 'steer': return 'Steering'; case 'fish': { const b = this.w.shoals.find((q) => q.id === h.shoal), am = b?.kind === 'amber'; return b && dist(b, s) > b.r + 14 ? `Sailing to the ${am ? 'amber' : 'fish'}` : am ? 'Digging amber' : 'Fishing'; } case 'hold': return 'Holding'; } }
  private tip() { this.info(); }
  /** One line in the top bar: what a click will do, or what the pointer is on. */
  private info() {
    this.hover = this.mouse.in ? document.elementFromPoint(this.mouse.x, this.mouse.y)?.closest('[data-tip]')?.getAttribute('data-tip') ?? '' : '';
    const v = this.placing && this.mouse.in ? survey(this.w.map, this.w.harbours, this.placing.h, this.placing.b, this.view.land(this.mouse.x, this.mouse.y)) : null;
    let q = this.placing ? `<b>${BUILDINGS[this.placing.b].name}</b> ${v && 'no' in v ? v.no : 'Click to build here'}. Esc cancels.` : this.mode === 'settle' && this.mouse.in ? ((c) => `<b>${this.foundingFort ? 'Build fortress' : 'New settlement'}</b> ${c ?? (this.convertMerchant ? `Give up ${esc(this.ships()[0].name)} for this settlement` : 'Click to build · keep the ship')}. Esc cancels.`)(this.ships()[0] ? this.w.canSettle(1, this.ships()[0], this.view.land(this.mouse.x, this.mouse.y), this.foundingFort, this.convertMerchant) : 'Select a boat first') : this.mode === 'ram' || this.mode === 'board' ? ((t) => (t ? `<b>${this.mode === 'ram' ? 'Ram' : 'Board'} ${esc(t.name)}</b> ${this.odds(this.mode as 'ram', t)}` : `${MODE_TEXT[this.mode!]}. Esc cancels.`))(this.mouse.in ? this.prey(this.mouse.x, this.mouse.y) : undefined) : this.mode ? `${MODE_TEXT[this.mode]}. Esc cancels.` : esc(this.hover);
    if (!q && this.mouse.in && !this.drag && this.playing) {
      const s = this.under(this.mouse.x, this.mouse.y, () => true), g = s ? null : this.view.ground(this.mouse.x, this.mouse.y), b = g && this.w.shoals.find((k) => this.w.known(1, k) && dist(k, g) < k.r), h = g && !b && this.harbourAt(g);
      if (s) q = `<b>${esc(s.name)}</b> ${s.cls.name}, hull ${Math.ceil((s.hull / s.maxHull) * 100)}%`; else if (this.hoverSite) q = `<b>${this.hoverSite.b === 'yard' && this.hoverSite.h.yard > 1 ? 'Dock' : BUILDINGS[this.hoverSite.b].name}</b>`; else if (h && this.w.realms[1].explored[(((h.z + HALF) / 10) | 0) * VIS + (((h.x + HALF) / 10) | 0)]) q = `<b>${h.name}</b> ${FACTIONS[h.faction].name}, walls ${Math.ceil((h.hp / h.maxHp) * 100)}%, garrison ${Math.ceil(h.garrison)}`;
    }
    if (!q && this.paused) q = 'Paused · Give orders, then press Space';
    if (!q && this.sel.size) q = 'Right-click to order · Shift to queue · K to stop';
    this.put('info', q, true);
  }
  /** Inks the coastlines once for each mission. */
  private survey() {
    return surveyChart(this.w.map, $('map').querySelector('canvas')!.width, VIS);
  }
  private minimap() {
    const c = $('map').querySelector('canvas')!, g = c.getContext('2d')!, S = c.width, k = S / WORLD;
    const X = (v: number) => (v + HALF) * k, w = this.w, r = w.realms[1], { land, fog, mask, tmp } = this.chart;
    const m = mask.getContext('2d')!, im = m.createImageData(VIS, VIS), t = tmp.getContext('2d')!;
    for (let i = 0; i < VIS * VIS; i++) im.data[i * 4 + 3] = r.visible[i] ? 255 : r.explored[i] ? 150 : 0;
    m.putImageData(im, 0, 0);
    t.globalCompositeOperation = 'copy'; t.drawImage(land, 0, 0);
    t.globalCompositeOperation = 'destination-in'; t.drawImage(mask, 0, 0, S, S);
    if (!c.matches(':active')) this.frame = chartWindow(this.view.at);
    const { left, top, span } = this.frame;
    g.save();
    g.scale(WORLD/span,WORLD/span);
    g.translate(-X(left),-X(top));
    g.drawImage(fog, 0, 0); g.drawImage(tmp, 0, 0); g.drawImage(this.chart.grid, 0, 0);
    g.lineWidth = 2.5; g.setLineDash([8, 6]); for (const R of w.regions) { g.strokeStyle = GOLD; g.beginPath(); g.arc(X(R.x), X(R.z), R.r * k, 0, 7); g.stroke(); } g.setLineDash([]);
    if (w.passage) chart(w.passage, g, k);
    const gate = w.cyclades?.gate;
    if (gate) {
      g.strokeStyle = GOLD; g.lineWidth = 2;
      g.beginPath(); g.arc(X(gate.x),X(gate.z),GATE_RADIUS*k,0,2*Math.PI); g.stroke();
    }
    chartSites(g, w, X, h => this.charted(h));
    if (this.alarm && performance.now() < this.alarm.until) { g.strokeStyle = '#ff2a10'; g.lineWidth = 5; g.beginPath(); g.arc(X(this.alarm.x), X(this.alarm.z), 12 + (performance.now() / 40) % 26, 0, 7); g.stroke(); }
    if (this.step?.at) { g.strokeStyle = '#981d12'; g.lineWidth = 4; g.beginPath(); g.arc(X(this.step.at.x), X(this.step.at.z), 13 + Math.sin(performance.now() / 180) * 4, 0, 7); g.stroke(); }
    const right = $('side').offsetLeft, bottom = $('bar').offsetTop;
    g.beginPath(); for (const [x, y] of [[0, 0], [right, 0], [right, bottom], [0, bottom]]) { const p = this.view.ground(x, y); g.lineTo(clamp(X(p.x), -900, 1400), clamp(X(p.z), -900, 1400)); } g.closePath();
    g.strokeStyle = '#0b1a2366'; g.lineWidth = 4; g.stroke();
    g.strokeStyle = '#ffe8af'; g.lineWidth = 1.7; g.stroke();
    g.restore();
    chartShips(g, w, this.sel,this.frame);
  }

  // ---------- overlay
  private rings(dt: number) {
    const out: View['rings'] = []; if (!this.playing) return out; const over = this.drag ? undefined : this.under(this.mouse.x, this.mouse.y, () => true);
    const mark = (s: Ship, color: string, a: number) => { const q = this.view.ships.get(s.id)?.root; out.push({ k: 'hull', x: q?.position.x ?? s.x, z: q?.position.z ?? s.z, h: s.h, w: this.view.beamOf(s.id) + 3.7, l: s.cls.length / 2 + 3.6, color, a, v: s.hull / s.maxHull }); };
    if (over && !this.sel.has(over.id)) mark(over, over.faction === 1 ? '#fbf1db' : '#ff3b1f', 0.9);
    const aim = this.mode === 'ram' || this.mode === 'board' ? this.prey(this.mouse.x, this.mouse.y) : undefined, pulse = 0.65 + 0.35 * Math.sin(performance.now() / 160);
    for (const s of this.w.ships) if (s.alive && s.faction !== 1 && this.w.sees(1, s) && (s.id === this.foe || this.mode === 'focus' || this.mode === 'ram' || this.mode === 'fight' || (this.mode === 'board' && s.role !== 'monster'))) mark(s, '#ff3b1f', s === aim || s.id === this.foe ? 1.6 : pulse);
    const star = (p: Vec, r: number, color: string, a = 1) => out.push({ k: 'star', x: p.x, z: p.z, h: performance.now() * 0.0004, w: r, l: r, color, a });
    if (this.port !== null && !this.sel.size) { const h = this.w.harbours[this.port]; if (h.rally) star(h.rally, 3.5, '#ffd98a'); }
    this.pings = this.pings.filter((p) => (p.t += dt * 1.3) < 1); for (const p of this.pings) star(p, 3 + 5 * (1 - p.t), p.c, 1 - p.t * p.t);
    if (this.drag?.k === 'order' && this.drag.moved && this.sel.size) { const a = this.drag.at, b = this.view.ground(this.mouse.x, this.mouse.y), f = Math.atan2(-(b.z - a.z), b.x - a.x) + (this.facing(a, b) ? 0 : Math.PI); for (const [id, p] of this.w.formation(this.ships(), { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, f, this.shape, this.sel.size > 1 ? dist(a, b) : undefined)) out.push({ k: 'ghost', x: p.x, z: p.z, h: f, w: this.view.beamOf(id) + 3.4, l: this.w.get(id)!.cls.length / 2 + 3.4, color: '#ffe2a6', a: 0.6 }); }
    return out;
  }
  private overlay(dt: number) {
    const c = $('overlay') as HTMLCanvasElement, pr = this.view.low ? 1 : Math.min(2, devicePixelRatio), g = this.g, W = innerWidth, H = innerHeight; if (c.width !== W * pr || c.height !== H * pr) { c.width = W * pr; c.height = H * pr; } g.setTransform(pr, 0, 0, pr, 0, 0); g.clearRect(0, 0, W, H); if (!this.playing) return;
    const w = this.w, P = (p: Vec, y = 1) => this.view.project(p.x, y, p.z), circle = (p: Vec, r: number, col: string, fill = '', dash: number[] = []) => { g.beginPath(); let any = false; for (let i = 0; i <= 60; i++) { const q = this.view.project(p.x + Math.sin(i * 0.10472) * r, 1, p.z + Math.cos(i * 0.10472) * r); any ||= q.on; g.lineTo(q.x, q.y); } if (!any) return; if (fill) { g.fillStyle = fill; g.fill(); } g.strokeStyle = col; g.setLineDash(dash); g.stroke(); g.setLineDash([]); };
    const text = (s: string, x: number, y: number, col: string, font = '700 16px "GFS Neohellenic"') => { g.font = font; g.textAlign = 'center'; g.lineWidth = 4.5; g.strokeStyle = INK; g.strokeText(s, x, y); g.fillStyle = col; g.fillText(s, x, y); };
    g.lineJoin = 'round'; g.lineWidth = 2; for (const r of w.regions) { circle(r, r.r, '#ffd27a', 'rgba(255,210,122,.07)', [10, 7]); g.lineWidth = 2; const p = P({ x: r.x, z: r.z - r.r }); if (p.on) text(r.name, p.x, p.y - 6, '#ffe0a0', 'italic 700 20px "GFS Neohellenic"'); g.lineWidth = 2; }
    if (w.cyclades?.gate) {
      const gate = w.cyclades.gate, a = P(gate);
      circle(gate,GATE_RADIUS,GOLD,'rgba(255,211,131,.07)',[10,6]);
      if (a.on) text(`${w.cyclades.destination} · ${w.cyclades.report}`,a.x,a.y,GOLD);
    }
    if (w.passage) {
      const p = w.passage, exit = P(EXIT);
      circle(EXIT, 65, GOLD, 'rgba(255,211,131,.07)', [10,6]);
      if (exit.on) text('Naxos · deliver grain', exit.x, exit.y, GOLD);
      const fort = P(p.fort, 28);
      if (p.armed) for (const m of p.mounts) if (m.hp > 0) {
        const col = m.name === 'Ballista' ? '#fe8876' : '#ffce83';
        for (const r of [m.weapon.range,m.weapon.min]) if (r) circle(p.fort, r, col, '', [7,10]);
      }
      if (fort.on) text(p.armed ? p.mounts.filter(m => m.hp).map(m => m.name).join(' · ') : 'Disarmed',fort.x,fort.y-26,BONE);
      for (const s of p.grain) if (s.alive && w.sees(1,s)) {
        const a = P(s, 14); if (a.on) text(s.faction === 1 ? '◆' : 'Recapture',a.x,a.y,s.faction === 1 ? GOLD : '#ff8060');
      }
      const route = document.elementFromPoint(this.mouse.x, this.mouse.y)?.closest<HTMLElement>('[data-act=route]')?.dataset.v as Channel | undefined;
      if (route) {
        const ships = this.ships();
        g.strokeStyle = 'rgba(255,225,150,.55)'; g.lineWidth = 1.4; g.setLineDash([6,9]); g.beginPath();
        for (const q of [this.mid(ships), ...channels[route]]) { const a = P(q); g.lineTo(a.x,a.y); }
        g.stroke(); g.setLineDash([]);
      }
    }
    if (this.drag?.k === 'region') circle(this.drag.at, Math.max(35, dist(this.drag.at, this.view.ground(this.mouse.x, this.mouse.y))), '#ffd27a', 'rgba(255,210,122,.16)');
    g.globalAlpha = 0.42; g.lineWidth = 1.2; for (const a of this.stack()) for (const m of a.marks) { if (m.k === 'circle') circle(m, m.r!, m.color, '', [4, 6]); else if (m.k === 'line') { const p = P(m, 2), q = P({ x: m.x2!, z: m.z2! }, 2); if (p.on || q.on) { g.strokeStyle = m.color; g.setLineDash([3, 6]); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); g.setLineDash([]); } } else { const p = P(m); if (p.on) text(m.text!, p.x, p.y, m.color); } }
    g.globalAlpha = 1;
    if (this.step?.at && !this.mode) { const p = P(this.step.at, 'cls' in this.step.at ? 24 : 14), y = p.y - 16 + Math.sin(performance.now() / 200) * 5; if (p.on) { g.beginPath(); g.moveTo(p.x, y); g.lineTo(p.x - 13, y - 19); g.lineTo(p.x - 5, y - 19); g.lineTo(p.x - 5, y - 36); g.lineTo(p.x + 5, y - 36); g.lineTo(p.x + 5, y - 19); g.lineTo(p.x + 13, y - 19); g.closePath(); g.strokeStyle = INK; g.lineWidth = 5; g.stroke(); g.fillStyle = '#ffce6a'; g.fill(); } }
    for (const s of this.ships()) if (s.berth && s.berth.stage < 2) { const b = s.berth.b, L = s.cls.length / 2, cs = Math.cos(b.r), sn = Math.sin(b.r); g.beginPath(); for (const [a, c] of [[-2.8, -L], [2.8, -L], [2.8, L * 0.6], [0, L], [-2.8, L * 0.6]]) { const q = P({ x: b.x + a * cs + c * sn, z: b.z - a * sn + c * cs }); g.lineTo(q.x, q.y); } g.closePath(); g.fillStyle = 'rgba(255,214,128,.2)'; g.fill(); g.strokeStyle = GOLD; g.lineWidth = 2; g.setLineDash([7, 5]); g.stroke(); g.setLineDash([]); }
    const ward = (unit: Vec & {shieldUntil?: number}, radius: number) => {
      if ((unit.shieldUntil ?? 0) > w.time) circle(unit,radius,'#98e2fb','rgba(115,205,250,.12)',[7,3]);
    };
    for (const s of w.ships) if (s.alive && s.faction === 1) ward(s,s.cls.length*.6);
    for (const h of w.harbours) if (h.faction === 1) {
      ward(h,20);
      for (const p of h.plots) ward(p,9);
    }
    if (this.mode === 'wrath' || this.mode === 'mending') circle(this.view.ground(this.mouse.x, this.mouse.y), POWERS[this.mode].radius, this.mode === 'wrath' ? '#9fe0ff' : '#9dffd0', 'rgba(160,225,255,.14)', [10, 7]);
    if (this.placing && this.mouse.in) {
      const { h, b } = this.placing, c = this.view.land(this.mouse.x, this.mouse.y), v = survey(w.map, w.harbours, h, b, c), ok = 'r' in v, a = ok ? v.r : h.dir, R = ROOM[b] * 0.86, cs = Math.cos(a), sn = Math.sin(a);
      const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; g.beginPath(); C.forEach(([ax, az], n) => { const [bx, bz] = C[(n + 1) % 4]; for (let i = 0; i < 6; i++) { const lx = (ax + ((bx - ax) * i) / 6) * R, lz = (az + ((bz - az) * i) / 6) * R, x = c.x + lx * cs + lz * sn, z = c.z - lx * sn + lz * cs, q = this.view.project(x, Math.max(0.5, w.map.h(x, z) + 0.4), z); g.lineTo(q.x, q.y); } });
      g.closePath(); g.fillStyle = ok ? 'rgba(90,220,120,.3)' : 'rgba(230,60,40,.3)'; g.fill(); g.lineWidth = 3; g.strokeStyle = ok ? '#7dff9c' : '#ff5a3c'; g.stroke();
    }
    if (this.mode === 'settle' && this.mouse.in) { const p = this.view.land(this.mouse.x, this.mouse.y), c = coast(w.map, w.harbours, p, this.foundingFort), ok = 'r' in c && this.ships()[0] && !w.canSettle(1, this.ships()[0], p, this.foundingFort, this.convertMerchant); g.lineWidth = 3; circle('r' in c ? { x: c.x - Math.sin(c.r) * 12, z: c.z - Math.cos(c.r) * 12 } : p, 24, ok ? '#7dff9c' : '#ff5a3c', ok ? 'rgba(90,220,120,.25)' : 'rgba(230,60,40,.25)'); }
    const out = this.mouse.in && document.elementFromPoint(this.mouse.x, this.mouse.y)?.id === 'gl'; this.hoverSite = out && !this.drag && (!this.mode || this.mode === 'fight') ? this.siteAt(this.mouse.x, this.mouse.y) : null;
    const foot = (x: number, z: number, r: number, col: string, fill: string) => { g.beginPath(); for (let i = 0; i <= 40; i++) { const X = x + Math.sin(i * 0.15708) * r, Z = z + Math.cos(i * 0.15708) * r, q = this.view.project(X, Math.max(0.6, w.map.h(X, Z) + 0.4), Z); g.lineTo(q.x, q.y); } g.fillStyle = fill; g.fill(); g.strokeStyle = INK; g.lineWidth = 5; g.globalAlpha = 0.5; g.stroke(); g.globalAlpha = 1; g.strokeStyle = col; g.lineWidth = 2.5; g.stroke(); };
    if (this.placing) {
      const base = this.placing.h;
      foot(base.x - Math.sin(base.dir)*17, base.z - Math.cos(base.dir)*17, 42, 'rgba(220,225,170,.55)', 'rgba(200,220,130,.06)');
    }
    const fort = this.selectedFort();
    if (fort && fort.h.shot && fort.h.hp > fort.h.maxHp*TOWER_DOWN) {
      const b = artillery.battery(fort.p), target = artillery.priority(w,fort.h,b);
      g.save(); g.lineWidth = 1.4;
      for (const model of new Set(b.mounts.map(m => m.model))) {
        const gun = artillery.weapon(w,model);
        g.globalAlpha = .74; circle(fort.p,gun.range,shade(model));
        g.globalAlpha = .55; circle(fort.p,gun.min,shade(model),'',[4,6]);
      }
      g.globalAlpha = 1;
      if (target && w.sees(1,target)) circle(target, target.cls.length*.7,RED);
      g.restore();
    }
    const lot = this.sel.size ? null : this.lot(); if (lot) foot(lot.p.x, lot.p.z, ROOM[lot.p.what] + 1, GOLD, 'rgba(255,206,106,.16)'); if (this.hoverSite && this.hoverSite.id !== lot?.p.id) foot(this.hoverSite.p.x, this.hoverSite.p.z, ROOM[this.hoverSite.b] + 1, BONE, 'rgba(255,246,225,.12)');
    // Areas being scouted stay marked until they have been seen.
    const poly = (A: Vec[], dash: boolean) => { g.beginPath(); for (let i = 0; i < A.length; i++) for (let k = 0; k < 8; k++) { const a = A[i], b = A[(i + 1) % A.length], q = P({ x: a.x + ((b.x - a.x) * k) / 8, z: a.z + ((b.z - a.z) * k) / 8 }); g.lineTo(q.x, q.y); } g.closePath(); g.fillStyle = 'rgba(155,227,234,.13)'; g.fill(); g.strokeStyle = '#9be3ea'; g.lineWidth = 2; g.setLineDash(dash ? [9, 7] : []); g.stroke(); g.setLineDash([]); };
    const areas = new Set<Vec[]>(); for (const s of this.ships()) for (const o of s.orders) if (o.k === 'scout') areas.add(o.area); for (const A of areas) { poly(A, true); const c = P(this.mid(A)); if (c.on) text('Scouting', c.x, c.y, '#c9f3f6', '700 17px "GFS Neohellenic"'); }
    this.aim = out && !this.drag ? this.intent(this.mouse.x, this.mouse.y) : null; $('gl').style.cursor = this.aim ? (this.aim.foe ? 'crosshair' : 'pointer') : this.hoverSite ? 'pointer' : '';
    shimmer(g, this.view);
    if (out && !this.drag && (!this.mode || this.mode === 'amber' || this.mode === 'fish') && !this.hoverSite && !this.under(this.mouse.x,this.mouse.y,()=>true)) {
      const b = this.bedAt(this.mouse.x,this.mouse.y);
      if (b && (!this.aim || this.aim.at === b)) {
        const {fill,color} = this.volume(b), name = b.kind === 'fish' ? 'Fish' : 'Amber';
        const x = clamp(this.mouse.x,60,$('side').offsetLeft-60), y = Math.max(20,this.mouse.y-30);
        text(fill ? name : `${name} · Depleted`,x,y,'#fff1ce');
        g.fillStyle = INK; g.fillRect(x-47,y+5,94,9);
        g.fillStyle = color; g.fillRect(x-45,y+7,90*fill,5);
      }
    }
    if (this.view.at.d > 155 && !this.mode) for (const t of w.treasures) {
      if (!w.visible(1, t.x, t.z)) continue;
      const p = P(t, 1);
      if (!p.on) continue;
      const r = this.sel.size ? 9 : 6;
      g.beginPath(); g.moveTo(p.x, p.y - r); g.lineTo(p.x + r, p.y);
      g.lineTo(p.x, p.y + r); g.lineTo(p.x - r, p.y); g.closePath();
      g.strokeStyle = INK; g.lineWidth = 3; g.stroke();
      g.strokeStyle = GOLD; g.lineWidth = 1.5; g.stroke();
    }
    if (this.sel.size && ((!this.mode && this.view.at.d < 330) || this.mode === 'fish' || this.mode === 'amber') && this.ships().some((s) => civil(s.role))) for (const b of w.shoals) if ((!this.mode || this.mode === b.kind) && b.fish > 0 && w.known(1, b) && this.aim?.at !== b) circle(b, b.kind === 'amber' ? 12 : b.r, 'rgba(255,240,200,.5)', '', [5, 9]);
    if (this.aim?.say) {
      const a = this.aim, col = a.foe ? '#ff8a66' : '#ffe2a6';
      if (!a.hull && a.r) {
        g.lineWidth = 3;
        if (w.map.h(a.at.x, a.at.z) > 0.3) foot(a.at.x, a.at.z, a.r, col, a.foe ? 'rgba(255,90,50,.12)' : 'rgba(255,214,128,.16)');
        else circle(a.at, a.r, col, a.foe ? 'rgba(255,90,50,.12)' : 'rgba(255,214,128,.16)');
      }
      const x = clamp(this.mouse.x, 190, W - 440), y = this.mouse.y > H - 90 ? this.mouse.y - 40 : this.mouse.y + 42;
      text(w.passage ? `Right-click · ${a.say}` : a.say, x, y, col, '700 21px "GFS Neohellenic"');
      if (a.more) text(a.more, x, y + 20, '#fff3d4', '700 16px "GFS Neohellenic"');
    }
    if (this.hoverSite && this.hoverSite.h.faction !== 1) {
      const {h,id} = this.hoverSite, f = w.enemyFort(h,id);
      if (f && !this.aim) {
        const x = clamp(this.mouse.x,155,$('side').offsetLeft-155), y = this.mouse.y > H-150 ? this.mouse.y-64 : this.mouse.y+44;
        text(f.name,x,y,'#ffbc99'); text(this.fortInfo(h,id),x,y+21,BONE);
      }
    } else if (this.hoverSite) { const { b, p: q } = this.hoverSite, p = this.view.project(q.x, q.y + 11, q.z); text(b === 'yard' && this.hoverSite.h.yard > 1 ? 'Dock' : BUILDINGS[b].name, p.x, p.y, '#ffe2a6', '700 20px "GFS Neohellenic"'); } else if (lot && !this.drag) { const p = this.view.project(lot.p.x, Math.max(1, w.map.h(lot.p.x, lot.p.z)) + 11, lot.p.z); if (p.on && lot.h.works?.plot !== lot.p) text(lot.p.what === 'yard' && lot.h.yard > 1 ? 'Dock' : BUILDINGS[lot.p.what].name, p.x, p.y, GOLD, '700 20px "GFS Neohellenic"'); }
    for (const h of w.harbours) if (h.faction === 1 && h.works) { const q = h.works.plot ?? h.plots.find((k) => k.what === h.works!.what), p = q && this.view.project(q.x, Math.max(1, w.map.h(q.x, q.z)) + 12, q.z); if (p?.on) { const v = 1 - h.works.t / h.works.total; text(`${BUILDINGS[h.works.what].name}, ${Math.ceil(h.works.t)} s`, p.x, p.y - 8, '#fff3d4'); g.fillStyle = INK; g.fillRect(p.x - 37, p.y - 1, 74, 8); g.fillStyle = GOLD; g.fillRect(p.x - 35, p.y + 1, 70 * v, 4); } }
    const stroke = (x0: number, y0: number, x1: number, y1: number, col: string, wd: number) => { g.lineCap = 'round'; g.strokeStyle = INK; g.globalAlpha = 0.8; g.lineWidth = wd + 3; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.globalAlpha = 1; g.strokeStyle = col; g.lineWidth = wd; g.stroke(); };
    // Courses are inked as dashes that bow slightly, ending in the emblem of the order.
    g.globalAlpha = 1; const drawn = new Set<string>(), EMBLEM: Record<string, string> = { attack: 'fight', assault: 'fight', bombard:'fight', board: 'board', ram: 'ram', escort: 'escort', patrol: 'patrol', repair: 'repair', move: '', fish: '' }; void VIOLET;
    for (const s of this.ships()) { let p = P(s); for (const o of s.orders) { const t = o.k === 'move' ? o : o.k === 'patrol' ? { x: o.bx, z: o.bz } : 'target' in o ? w.get(o.target) : o.k === 'bombard' && o.fort !== undefined ? w.enemyFort(w.harbours[o.harbour],o.fort)?.p : 'harbour' in o ? w.harbours[o.harbour] : 'shoal' in o ? w.shoals.find((b) => b.id === o.shoal) : null; if (!t) continue; const q = P(t), dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy); if (L > 24 && (p.on || q.on)) { const path = new Path2D(), foe = ['attack','ram','board','assault','bombard'].includes(o.k); path.moveTo(p.x, p.y); path.quadraticCurveTo((p.x + q.x) / 2 - dy * 0.1, (p.y + q.y) / 2 + dx * 0.1, q.x - (dx / L) * 18, q.y - (dy / L) * 18); g.lineCap = 'round'; g.setLineDash([6, 10]); g.lineDashOffset = 0; g.strokeStyle = INK; g.globalAlpha = 0.24; g.lineWidth = 2.8; g.stroke(path); g.globalAlpha = 0.62; g.strokeStyle = foe || (o.k === 'move' && o.attack) ? '#ff9a6a' : GOLD; g.lineWidth = 1.3; g.stroke(path); g.setLineDash([]); } const em = o.k === 'move' && o.attack ? 'fight' : EMBLEM[o.k], id = `${em}${Math.round(q.x / 40)},${Math.round(q.y / 40)}`; if (em && q.on && !drawn.has(id)) { drawn.add(id); const im = stamp(em, GOLD); g.globalAlpha = .72; if (im.complete) g.drawImage(im, q.x - 13, q.y - 13, 26, 26); } p = q; } } g.globalAlpha = 1;
    let aimed = -1;
    if ((this.mode === 'ram' || this.mode === 'board') && this.mouse.in) { const t = this.prey(this.mouse.x, this.mouse.y); if (t) { aimed = t.id; const p = P(t, 9); text(`${this.mode === 'ram' ? 'Ram' : 'Board'} ${t.name}`, p.x, p.y - 40, '#ffd0b8', '700 22px "GFS Neohellenic"'); text(this.odds(this.mode, t), p.x, p.y - 20, '#fff3d4'); } }
    const far = this.view.at.d > 330, over = this.drag || !this.mouse.in ? undefined : this.under(this.mouse.x, this.mouse.y, () => true); const tags: { x: number; y: number }[] = [];
    for (const h of w.harbours) { if (!w.realms[1].explored[(((h.z + HALF) / 10) | 0) * VIS + (((h.x + HALF) / 10) | 0)]) continue; const p = this.view.project(h.x, 27, h.z); if (!p.on) continue; text(h.name, p.x, p.y, FACTIONS[h.faction].css, `700 ${this.port === h.id ? 26 : 21}px "GFS Neohellenic"`); if (w.visible(1, h.x, h.z) && (h.hp < h.maxHp || h.garrison < h.maxGarrison)) { if (h.hp > 0) stroke(p.x - 32, p.y + 9, p.x - 32 + (64 * h.hp) / h.maxHp, p.y + 9, BONE, 3); if (h.garrison > 0) stroke(p.x - 32, p.y + 16, p.x - 32 + (64 * h.garrison) / h.maxGarrison, p.y + 16, VIOLET, 2); } if (h.faction === 1 && h.queue[0]) { const q = h.queue[0]; stroke(p.x - 32, p.y + 23, p.x - 32 + 64 * (1 - q.t / CLASSES[q.cls].time), p.y + 23, GOLD, 2.5); } }
    for (const s of w.ships) {
      if (!s.alive || !w.sees(1, s) || s.id === aimed) continue;
      const sel = this.sel.has(s.id), label = sel && markShip(g,this.view,s);
      const top = s.cls.length * (far ? 0.3 : 0.78) + 3, p = label || this.view.project(s.x, top, s.z);
      if ('on' in p && !p.on) continue;
      const hp = s.hull / s.maxHull, bw = clamp(5200 / this.view.at.d, 16, 44) * (s.role === 'flagship' || s.role === 'monster' ? 1.4 : 1);
      const hot = over?.id === s.id && this.mode !== 'ram' && this.mode !== 'board';
      const cargo = s === w.cyclades?.convoy ? s.faction === 1 ? 'Grain' : 'Recapture' :
        s.faction === 2 && s.freight?.shot ? `Ammo · ${s.freight.shot}` : '';
      if (cargo && !hot && !sel) text(cargo,p.x,p.y-9,GOLD);
      if (hp < .995 || (s.faction !== 1 && !far) || s.grapple) {
        if (!label) stroke(p.x - bw / 2, p.y + 1, p.x - bw / 2 + bw * hp, p.y + 1, s.faction === 1 ? (hp > 0.35 ? BONE : RED) : FACTIONS[s.faction].css, 3);
        if ((!label || s.grapple) && s.crew < s.maxCrew * .98) stroke(p.x - bw / 2, p.y + 8, p.x - bw / 2 + (bw * s.crew) / s.maxCrew, p.y + 8, '#e8dabd', 1.5);
      }
      if (hot || (sel && this.sel.size === 1 && hp < .3)) {
        const state = cargo || (s.burning > 0 ? 'Burning' : s.faction === 1 && s.helm ? s.say?.text ?? this.verb(s) : '');
        text(`${s.name} · ${s.cls.name}, hull ${Math.ceil(hp * 100)}%`, p.x, p.y - (state ? 26 : 8), hp < .3 ? '#ff9a78' : BONE, '700 19px "GFS Neohellenic"');
        if (state) text(state, p.x, p.y - 8, s.burning > 0 ? '#ff9a78' : GOLD, 'italic 700 17px "GFS Neohellenic"');
        continue;
      }
      if (s.berth && s.berth.stage && s.faction === 1 && !s.grapple && !far && (sel || this.view.at.d < 125)) { const busy = s.berth.stage === 2 && s.hull < s.maxHull * 0.99, v = busy ? s.hull / s.maxHull : s.berth.stage === 2 && s.cargo && s.cargo.kind !== 'trade' ? s.cargo.amount / w.hold(s) : 0; text(this.moorage(s) ?? '', p.x, p.y - 8, busy ? '#9dffd0' : '#ffe2a6', '700 15px "GFS Neohellenic"'); if (v) stroke(p.x - 24, p.y, p.x - 24 + 48 * v, p.y, '#7fe0b0', 3); continue; }
      if (s.grapple) { const t = w.get(s.grapple); if (t && s.faction === 1 && !tags.some((q) => Math.abs(q.x - p.x) < 90 && Math.abs(q.y - p.y) < 20) && tags.push(p)) text('Fighting on deck', p.x, p.y - 6, '#ffe2a6'); } else if (s.say && s.faction === 1 && !far && s.orders[0]?.k !== 'hold') text(s.say.text, p.x, p.y - 6, '#fff3d4');
    }
    this.floats = this.floats.filter((f) => (f.t += dt * 0.6) < 1); for (const f of this.floats) { const p = this.view.project(f.x, 8 + f.t * 10, f.z); g.globalAlpha = 1 - f.t * f.t; text(f.text, p.x, p.y, f.c, 'italic 700 20px "GFS Neohellenic"'); } g.globalAlpha = 1;
    if (this.drag?.k === 'box' && this.drag.moved && this.box(this.drag).scout) { poly(this.quad(this.drag), false); text('Scout this area', (this.drag.x + this.mouse.x) / 2, (this.drag.y + this.mouse.y) / 2, '#c9f3f6', '700 22px "GFS Neohellenic"'); }
    else if (this.drag?.k === 'box' && this.drag.moved) { const d = this.drag; g.strokeStyle = GOLD; g.fillStyle = 'rgba(247,198,90,.09)'; g.setLineDash([10, 6]); g.lineWidth = 1.5; g.beginPath(); g.rect(d.x, d.y, this.mouse.x - d.x, this.mouse.y - d.y); g.fill(); g.stroke(); g.setLineDash([]); }
  }
}

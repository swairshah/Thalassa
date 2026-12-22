import { Runtime, DIRECT, type Assignment } from '../doctrine/runtime';
import { FACTIONS, BUILDABLE, CLASSES, UPGRADES, type Upgrade } from '../sim/defs';
import { HALF, WORLD } from '../sim/map';
import { MISSIONS, spawnGroup, startMission, type Mission } from '../sim/missions';
import { DT, VIS, type Formation, type World } from '../sim/world';
import { angTo, clamp, dist, type FactionId, type Harbour, type Order, type Role, type Ship, type SimEvent, type Vec } from '../sim/types';
import { View } from '../render/view';
import { Audio } from './audio';
import { API, makeEditor, TEMPLATE } from './editor';

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const ROLE_COL: Record<Role, string> = { scout: '#8fd0e8', boarder: '#7fe0a2', ram: '#ffb347', bomber: '#ff7a5c', fire: '#ff5030', trader: '#d9cfa8', flagship: '#ffe08a', monster: '#4fd6b8' };
const KEY = 'thalassa.doctrines', SHAPES: Formation[] = ['line', 'wedge', 'column'], GREEK = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa'];
type Mode = null | 'fight' | 'board' | 'ram' | 'escort' | 'patrol' | 'region';
const MODE_TEXT: Record<Exclude<Mode, null>, string> = { fight: 'Click a place to sail there and fight on the way, or click an enemy', board: 'Click an enemy ship to board it', ram: 'Click an enemy ship to ram it', escort: 'Click a friendly ship to escort', patrol: 'Click where the patrol should turn around', region: 'Drag a circle on the water to mark a region' };

export class Game {
  w!: World; m!: Mission; rt = new Runtime(); view: View; audio = new Audio();
  sel = new Set<number>(); port: number | null = null; mode: Mode = null; shape: Formation = 'line'; speed = 1; paused = false; playing = false; library = false; editing: string | null = null;
  private groups: Record<string, number[]> = {}; private acc = 0; private last = performance.now(); private ui = 0; private g: CanvasRenderingContext2D; private keys = new Set<string>(); private mouse = { x: innerWidth / 2, y: innerHeight / 2, in: false };
  private drag: { k: 'box' | 'order' | 'region' | 'pan'; x: number; y: number; at: Vec; moved: boolean; shift: boolean } | null = null;
  private pings: { x: number; z: number; c: string; t: number }[] = []; private floats: { x: number; z: number; text: string; c: string; t: number }[] = []; private html = new Map<string, string>(); private land!: HTMLCanvasElement; private ed: ReturnType<typeof makeEditor> | null = null; private lastClick = { t: 0, id: 0 }; private logN = -1; private tipFor: Element | null = null; private hinted = { doctrine: false };

  constructor() {
    this.view = new View($('gl') as HTMLCanvasElement); this.g = ($('overlay') as HTMLCanvasElement).getContext('2d')!;
    for (const [id, src] of Object.entries(this.saved())) this.rt.define(id, src);
    $('ui').innerHTML = `<div id="goals" class="panel"></div><div id="sand" class="panel"></div><div id="top" class="panel"></div><div id="modebar"></div><div id="feed"></div><div id="map" class="panel"><canvas width="452" height="452"></canvas></div><div id="cmd" class="panel"></div><div id="doc" class="panel"></div>
      <div id="editor" class="panel hide"><header><select data-change="open" aria-label="Doctrine"></select><button data-act="new">New</button><button data-act="fork">Duplicate</button><button data-act="erase">Delete</button><button class="main" data-act="save">Run<kbd style="color:#1c0a04">⌘↵</kbd></button><button class="bare" data-act="closeEditor">Close</button></header><div class="body"><div class="code"></div><div class="api">${API.map(([h, l]) => `<h4>${h}</h4>${l.map(([s, d]) => `<code>${esc(s)}</code>${d}`).join('')}`).join('')}</div></div><div class="stat"></div><div class="log"></div></div><div id="menu"></div><div id="over" class="modal hide"></div><div id="tip" class="hide"></div>`;
    this.bind(); this.view.onThunder = () => this.audio.play('thunder', 0.8);
    this.start(MISSIONS[0], false); this.menu(); requestAnimationFrame(this.loop);
  }
  private saved(): Record<string, string> { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } }
  private put(id: string, el: string, k?: (e: HTMLElement) => void) { if (this.html.get(id) === el) return; const e = $(id); const a = document.activeElement; if (a && e.contains(a) && /INPUT|SELECT/.test(a.tagName) && id !== 'cmd') return; const typed = id === 'cmd' ? (e.querySelector('form input') as HTMLInputElement | null) : null, keep = typed ? { v: typed.value, f: a === typed, s: typed.selectionStart } : null; this.html.set(id, el); e.innerHTML = el; if (keep) { const i = e.querySelector('form input') as HTMLInputElement | null; if (i) { i.value = keep.v; if (keep.f) { i.focus(); i.setSelectionRange(keep.s, keep.s); } } } k?.(e); }

  start(m: Mission, play = true) {
    this.m = m; this.w = startMission(m, this.rt); this.view.start(this.w, m.sky); this.sel.clear(); this.port = null; this.groups = {}; this.pings = []; this.floats = []; this.playing = play; this.paused = false; this.speed = 1; this.setMode(null); this.library = false; $('feed').innerHTML = ''; $('over').classList.add('hide'); this.html.clear();
    if (!play) { this.rt.assign('board-and-bombard'); this.rt.assign('repair-when-hurt'); }
    const f = this.w.fleet(1).filter((s) => s.role !== 'trader'), c = this.mid(f); this.view.look(c.x, c.z, play ? 150 : 125, m.id === 'strait' ? 0.25 : 0.5, true); if (play) for (const s of f) this.sel.add(s.id);
    this.land = document.createElement('canvas'); this.land.width = this.land.height = 200; const g = this.land.getContext('2d')!, im = g.createImageData(200, 200); for (let j = 0; j < 200; j++) for (let i = 0; i < 200; i++) { const h = this.w.map.h(i * 5 - HALF, j * 5 - HALF), k = (j * 200 + i) * 4, c2 = h > 14 ? [150, 138, 112] : h > 0 ? [138, 140, 88] : h > -5 ? [48, 122, 122] : [20, 62, 82]; im.data.set([...c2, 255], k); } g.putImageData(im, 0, 0);
    document.body.classList.toggle('playing', play); for (const i of ['goals', 'top', 'map', 'cmd', 'doc', 'sand', 'modebar']) $(i).classList.toggle('hide', !play || i === 'modebar'); if (play) $('menu').classList.add('hide');
  }
  private menu() { this.playing = false; $('menu').classList.remove('hide'); this.closeEditor(); for (const i of ['goals', 'top', 'map', 'cmd', 'doc', 'sand', 'modebar']) $(i).classList.add('hide'); $('over').classList.add('hide'); this.put('menu', `<h1>Thalassa</h1><p>Command a fleet by hand, or write the doctrine it fights by.</p><div class="ms">${MISSIONS.map((m) => `<button data-act="play" data-id="${m.id}"><h3>${m.title}</h3><span>${m.kicker}</span><p>${m.brief}</p></button>`).join('')}</div><div class="foot"><button data-act="help">How to play</button><button data-act="mute">Sound on / off</button></div>`); }
  private help() { this.paused = true; const o = $('over'); o.classList.remove('hide'); o.innerHTML = `<div><h2>How to play</h2><table>${[['Left click, drag', 'Select ships. Double-click selects every ship of that type on screen.'], ['Right click', 'Smart order: sail, attack, board, ram, repair or assault, depending on the target. Drag to set facing and width. Shift queues.'], ['WASD, Q E, wheel', 'Move, turn and zoom the camera. Period follows the selection.'], ['F B R', 'Fight toward, board, ram'], ['G T H X', 'Escort, patrol, hold, repair'], ['V, C', 'Change formation, change catapult ammunition'], ['Z', 'Draw a region that your doctrines can use'], ['⌃1 to ⌃9, 1 to 9', 'Save and recall a group'], ['Space, + −', 'Pause and change speed. You can give orders while paused.'], ['Enter, `', 'Type a one-line order, open the code editor']].map(([a, b]) => `<tr><td>${a}<td>${b}`).join('')}</table><p>Ships use the wind and grow tired when they sprint. Rams do the most damage to a flank at speed. Weaken a crew with arrows before you board. Knock down a harbour’s towers, then send marines.</p><p>The Doctrines panel shows every script steering your ships, strongest first. Anything above “Your orders” can overrule you.</p><button class="main" data-act="resume">Got it</button></div>`; }

  // ---------- loop
  private loop = () => {
    requestAnimationFrame(this.loop); const n = performance.now(), real = Math.min(0.1, (n - this.last) / 1000); this.last = n;
    const run = this.paused || (this.w.over && this.playing && !$('over').classList.contains('hide')) ? 0 : real * (this.playing ? this.speed : 1); this.acc += run; let k = 0;
    while (this.acc >= DT && k++ < 12) { this.w.step(); this.acc -= DT; } if (k >= 12) this.acc = 0;
    for (const e of this.w.events.splice(0)) this.event(e);
    if (this.w.over && !this.playing) this.start(MISSIONS[0], false);
    for (const id of this.sel) { const s = this.w.get(id); if (!s || s.faction !== 1) this.sel.delete(id); }
    this.camera(real); this.view.rings = this.rings(real); this.view.frame(this.acc / DT, run, real); this.audio.tick(real); this.overlay(real);
    if (this.playing && (this.ui -= real) < 0) { this.ui = 0.12; this.hud(); }
    if (this.playing && this.w.over && $('over').classList.contains('hide') && !$('over').dataset.seen) this.end();
  };
  private end() { const o = this.w.over!, r = this.w.realms[1], e = $('over'); e.dataset.seen = '1'; this.audio.play(o.won ? 'win' : 'lose'); this.closeEditor(); e.classList.remove('hide'); e.innerHTML = `<div><h2>${o.won ? 'Victory' : 'Defeat'}</h2><p>${o.text}</p><div class="stats num">${[[r.sunk, 'sunk'], [r.captured, 'captured'], [r.lost, 'lost'], [`${Math.floor(this.w.time / 60)}:${String(Math.floor(this.w.time % 60)).padStart(2, '0')}`, 'duration']].map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join('')}</div><div class="row"><button class="main" data-act="play" data-id="${this.m.id}">Play again</button><button data-act="menu">Missions</button><button data-act="resume">Keep sailing</button></div></div>`; }
  private camera(dt: number) {
    if (!this.playing) { const f = this.w.fleet(1), c = this.mid(f.length ? f : this.w.ships); const v = this.view; v.look(v.goal.x + (c.x - v.goal.x) * dt * 0.4, v.goal.z + (c.z - v.goal.z) * dt * 0.4, 112, v.goal.yaw + dt * 0.035); return; }
    const K = this.keys, v = this.view.goal, sp = v.d * 0.95 * dt; let x = 0, z = 0; if (K.has('KeyW') || K.has('ArrowUp')) z--; if (K.has('KeyS') || K.has('ArrowDown')) z++; if (K.has('KeyA') || K.has('ArrowLeft')) x--; if (K.has('KeyD') || K.has('ArrowRight')) x++;
    if (this.mouse.in && !this.drag && document.hasFocus()) { if (this.mouse.x < 3) x--; if (this.mouse.x > innerWidth - 4) x++; if (this.mouse.y < 3) z--; if (this.mouse.y > innerHeight - 4) z++; }
    if (K.has('KeyQ')) v.yaw -= dt * 1.4; if (K.has('KeyE')) v.yaw += dt * 1.4;
    if (x || z) { this.view.follow = null; const c = Math.cos(v.yaw), s = Math.sin(v.yaw); v.x += (x * c + z * s) * sp; v.z += (-x * s + z * c) * sp; }
  }
  private event(e: SimEvent) {
    this.view.event(e); if (!('x' in e) && !['harbour', 'towerDown', 'wave', 'message', 'upgraded', 'built'].includes(e.k)) return;
    const at = this.view.at, vol = (x: number, z: number) => this.w.visible(1, x, z) ? clamp(1.25 - Math.hypot(x - at.x, z - at.z) / 260, 0, 1) * clamp(150 / at.d, 0.2, 1) : 0, A = (k: string, x: number, z: number, m = 1) => { const p = this.view.project(x, 0, z); this.audio.play(k, vol(x, z) * m, clamp((p.x / innerWidth) * 2 - 1, -1, 1) * 0.7); };
    if (!this.playing) return;
    switch (e.k) {
      case 'shot': A(e.kind, e.x, e.z); this.audio.heat = Math.min(3, this.audio.heat + 0.05 * vol(e.x, e.z)); break;
      case 'impact': A(e.kind === 'arrows' || e.kind === 'bolt' ? 'arrows' : e.hit ? 'crack' : 'splash', e.x, e.z, e.kind === 'arrows' ? 0.3 : 0.9); break;
      case 'ram': A('ram', e.x, e.z); this.audio.heat += 0.5; break;
      case 'sunk': A('sunk', e.x, e.z); if (e.faction === 1) this.say(`${e.name} was sunk`, 'bad'); else if (this.w.byId.get(e.by)?.faction === 1) this.say(`${this.w.byId.get(e.by)!.name} sank ${e.name}`, 'good'); break;
      case 'captured': if (e.to === 1) { this.say(`${e.name} captured`, 'good'); this.audio.play('horn', 0.7); this.floats.push({ x: e.x, z: e.z, text: 'Captured', c: '#a4ebba', t: 0 }); } else if (e.from === 1) this.say(`${e.name} was taken by the enemy`, 'bad'); break;
      case 'harbour': this.audio.play('horn'); if (e.to === 1) this.say(`${e.name} is yours`, 'good'); else if (e.from === 1) this.say(`${e.name} has fallen`, 'bad'); else this.say(`${e.name} was taken by the ${FACTIONS[e.to].name}`); break;
      case 'towerDown': { const h = this.w.harbours[e.harbour]; A('ram', h.x, h.z); if (h.faction === 1) this.say(`The towers at ${h.name} are down`, 'bad'); else if (this.w.visible(1, h.x, h.z)) this.say(`The towers at ${h.name} are down. Send marines.`, 'good'); break; }
      case 'built': if (e.faction === 1) this.say(`${this.w.get(e.ship)?.name} launched at ${this.w.harbours[e.harbour].name}`); break;
      case 'treasure': if (e.faction === 1) { A('coin', e.x, e.z); this.floats.push({ x: e.x, z: e.z, text: `+${e.gold} gold`, c: '#ffd75e', t: 0 }); } break;
      case 'delivered': if (e.faction === 1) { A('coin', e.x, e.z, 0.35); this.floats.push({ x: e.x, z: e.z, text: `+${e.amount} ${e.what === 'gold' ? 'gold' : 'provisions'}`, c: e.what === 'gold' ? '#ffd75e' : '#9be3ea', t: 0 }); } break;
      case 'wave': this.say(`Wave ${e.n} of ${e.of} is coming`, 'bad'); this.audio.play('horn'); break;
      case 'message': this.say(e.text, e.tone); break;
    }
  }
  say(t: string, tone = '') { const d = document.createElement('div'); d.className = tone; d.textContent = t; const f = $('feed'); f.append(d); while (f.children.length > 6) f.firstChild!.remove(); setTimeout(() => d.remove(), 9000); }

  // ---------- input
  private bind() {
    const c = $('gl'), ui = $('ui');
    c.addEventListener('contextmenu', (e) => e.preventDefault()); ui.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('pointerdown', () => this.audio.wake()); addEventListener('blur', () => this.keys.clear()); document.addEventListener('pointerleave', () => (this.mouse.in = false));
    addEventListener('pointermove', (e) => { this.mouse = { x: e.clientX, y: e.clientY, in: true }; const d = this.drag; if (d) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) d.moved = true; if (d.k === 'pan') { this.view.goal.yaw -= e.movementX * 0.006; this.view.tiltBias = clamp(this.view.tiltBias + e.movementY * 0.004, -0.5, 0.5); } } this.tip(e.target as Element); });
    c.addEventListener('pointerdown', (e) => {
      if (!this.playing) return; (document.activeElement as HTMLElement)?.blur?.(); c.setPointerCapture(e.pointerId); const at = this.view.ground(e.clientX, e.clientY), right = e.button === 2 || (e.button === 0 && e.ctrlKey), b = { x: e.clientX, y: e.clientY, at, moved: false, shift: e.shiftKey };
      if (e.button === 1) this.drag = { k: 'pan', ...b }; else if (right) { if (this.mode) this.setMode(null); else this.drag = { k: 'order', ...b }; } else if (this.mode === 'region') this.drag = { k: 'region', ...b }; else if (this.mode) this.target(at, e.clientX, e.clientY, e.shiftKey); else this.drag = { k: 'box', ...b };
    });
    c.addEventListener('pointerup', (e) => {
      const d = this.drag; this.drag = null; if (!d) return; const to = this.view.ground(e.clientX, e.clientY);
      if (d.k === 'box') this.pick(d, e); if (d.k === 'order') this.smart(d.at, d.x, d.y, d.moved ? to : null, d.shift);
      if (d.k === 'region') { const r = Math.max(35, dist(d.at, to)), used = this.w.regions.map((q) => q.name), name = GREEK.find((q) => !used.includes(q)) ?? `Region ${used.length + 1}`; this.w.regions.push({ name, x: d.at.x, z: d.at.z, r }); this.setMode(null); this.say(`Region ${name} marked. Add the Protect Region doctrine to guard it.`); this.audio.play('order'); }
    });
    c.addEventListener('wheel', (e) => { e.preventDefault(); if (!this.playing) return; const g = this.view.goal, b = this.view.ground(e.clientX, e.clientY), k = Math.exp(clamp(e.deltaY, -60, 60) * (e.ctrlKey ? 0.012 : 0.0035)), d = clamp(g.d * k, 32, 620), q = 1 - d / g.d; if (this.view.follow === null && q > 0) { g.x += (b.x - g.x) * q; g.z += (b.z - g.z) * q; } g.d = d; g.yaw += e.deltaX * 0.0015; }, { passive: false });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('keydown', (e) => this.key(e));
    ui.addEventListener('click', (e) => { const b = (e.target as Element).closest('[data-act]') as HTMLElement | null; if (b && !(b as HTMLButtonElement).disabled) { this.audio.play('click'); this.act(b.dataset.act!, b.dataset, e); if (b instanceof HTMLButtonElement) b.blur(); } });
    ui.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; if (t.dataset.param) this.param(t); });
    ui.addEventListener('change', (e) => { const t = e.target as HTMLInputElement; if (t.dataset.change === 'open') this.openEditor(t.value); if (t.dataset.change === 'mind') { this.rt.assignments = this.rt.assignments.filter((a) => a.faction !== 2 || a.system); if (t.value) this.rt.assign(t.value, { faction: 2 }); t.blur(); } if (t.dataset.param) { t.blur(); this.html.delete('doc'); } });
    ui.addEventListener('submit', (e) => { e.preventDefault(); const i = (e.target as HTMLElement).querySelector('input')!; this.quick(i.value); if (!i.classList.contains('bad')) { i.value = ''; i.blur(); } });
    const mm = $('map').querySelector('canvas')!, go = (e: PointerEvent) => { const r = mm.getBoundingClientRect(), p = { x: ((e.clientX - r.left) / r.width) * WORLD - HALF, z: ((e.clientY - r.top) / r.height) * WORLD - HALF }; if (e.buttons & 2) { if (e.type === 'pointerdown') this.smart(p, -1, -1, null, e.shiftKey); } else if (e.buttons & 1) { this.view.follow = null; this.view.look(p.x, p.z); } };
    mm.addEventListener('pointerdown', go); mm.addEventListener('pointermove', go);
  }
  private key(e: KeyboardEvent) {
    const el = e.target as HTMLElement; if (el.closest?.('.cm-editor') || /INPUT|SELECT/.test(el.tagName)) { if (e.key === 'Escape') { el.blur(); if (el.closest?.('.cm-editor')) this.closeEditor(); } return; }
    if (!this.playing) return; if (e.metaKey) return;
    const n = /^Digit([1-9])$/.exec(e.code)?.[1]; if (n) { if (e.ctrlKey || e.shiftKey) { this.groups[n] = [...this.sel]; this.say(`Group ${n} saved`); } else if (this.groups[n]) { const live = this.groups[n].filter((i) => this.w.get(i)?.faction === 1), same = live.length === this.sel.size && live.every((i) => this.sel.has(i)); this.sel = new Set(live); this.port = null; if (same) this.center(); } e.preventDefault(); return; }
    this.keys.add(e.code); const go = (m: Mode) => this.sel.size && this.setMode(m);
    switch (e.code) {
      case 'Space': this.paused = !this.paused; e.preventDefault(); break; case 'Equal': this.act('speed', { v: String(Math.min(4, this.speed * 2)) }); break; case 'Minus': this.act('speed', { v: String(Math.max(0.5, this.speed / 2)) }); break;
      case 'Escape': if (this.mode) this.setMode(null); else if (this.editing) this.closeEditor(); else if (this.library) this.library = false; else { this.sel.clear(); this.port = null; } break;
      case 'KeyF': go('fight'); break; case 'KeyB': go('board'); break; case 'KeyR': go('ram'); break; case 'KeyG': go('escort'); break; case 'KeyT': go('patrol'); break; case 'KeyZ': this.setMode('region'); break;
      case 'KeyH': this.act('hold', {}); break; case 'KeyX': this.act('repair', {}); break; case 'KeyV': this.act('shape', {}); break; case 'KeyC': this.act('ammo', {}); break;
      case 'Period': { const s = this.ships()[0]; this.view.follow = this.view.follow === null && s ? s.id : null; break; }
      case 'Enter': { e.preventDefault(); ($('cmd').querySelector('form input') as HTMLElement | null)?.focus(); break; } case 'Backquote': e.preventDefault(); this.editing ? this.closeEditor() : this.act('code', {}); break;
    }
  }
  private setMode(m: Mode) { this.mode = m; document.body.classList.toggle('mode', !!m); const b = $('modebar'); b.classList.toggle('hide', !m || !this.playing); if (m) b.textContent = MODE_TEXT[m] + '. Esc cancels.'; }
  private ships() { return [...this.sel].map((i) => this.w.get(i)).filter((s): s is Ship => !!s); }
  private mid(s: Vec[]) { let x = 0, z = 0; for (const q of s) { x += q.x; z += q.z; } const n = s.length || 1; return { x: x / n, z: z / n }; }
  private center() { if (this.sel.size) { const c = this.mid(this.ships()); this.view.look(c.x, c.z); } }
  private under(x: number, y: number, f: (s: Ship) => boolean) { let b: Ship | undefined, bd = 34; for (const s of this.w.ships) { if (!s.alive || !f(s) || !this.w.sees(1, s)) continue; const p = this.view.project(s.x, this.view.heightOf(s.id) + 2, s.z), q = this.view.project(s.x + Math.sin(s.h) * s.cls.length * 0.5, 2, s.z + Math.cos(s.h) * s.cls.length * 0.5), d = Math.hypot(p.x - x, p.y - y) * Math.min(1, 30 / Math.max(12, Math.hypot(p.x - q.x, p.y - q.y))); if (d < bd) { bd = d; b = s; } } return b; }
  private harbourAt(p: Vec) { return this.w.harbours.find((h) => dist(p, h) < 32 || dist(p, { x: h.x - Math.sin(h.dir) * 22, z: h.z - Math.cos(h.dir) * 22 }) < 26); }
  private pick(d: { x: number; y: number; at: Vec; moved: boolean; shift: boolean }, e: PointerEvent) {
    if (!d.shift) this.sel.clear();
    if (d.moved) { const [x0, x1] = [d.x, e.clientX].sort((a, b) => a - b), [y0, y1] = [d.y, e.clientY].sort((a, b) => a - b); const hit = this.w.fleet(1).filter((s) => { const p = this.view.project(s.x, 2, s.z); return p.on && p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1; }), war = hit.filter((s) => s.role !== 'trader'); for (const s of war.length ? war : hit) this.sel.add(s.id); this.port = null; return; }
    const s = this.under(e.clientX, e.clientY, (q) => q.faction === 1); if (s) { const now = performance.now(); this.port = null; if (this.lastClick.id === s.id && now - this.lastClick.t < 350) for (const q of this.w.fleet(1)) { if (q.role === s.role && this.view.project(q.x, 0, q.z).on) this.sel.add(q.id); } else if (d.shift && this.sel.has(s.id)) this.sel.delete(s.id); else this.sel.add(s.id); this.lastClick = { t: now, id: s.id }; return; }
    const h = this.harbourAt(d.at); this.port = h ? h.id : null;
  }
  private order(make: (s: Ship, i: number) => Order | null, q = false) { this.w.order([...this.sel], make, q); this.audio.play('order'); }
  private ping(p: Vec, c: string) { this.pings.push({ x: p.x, z: p.z, c, t: 0 }); }
  private sail(at: Vec, face: number | undefined, q: boolean, attack = false, width?: number) { const s = this.ships(); if (!s.length) return; const c = this.mid(s), f = face ?? angTo(c, at), slots = this.w.formation(s, at, f, this.shape, width), cap = s.length > 1 ? Math.min(...s.map((x) => x.cls.speed)) : undefined; this.order((x) => ({ k: 'move', ...slots.get(x.id)!, face: f, cap, attack }), q); for (const p of slots.values()) this.ping(p, attack ? '#ff7a5c' : '#8fe6b0'); }
  private smart(at: Vec, x: number, y: number, to: Vec | null, q: boolean) {
    if (this.port !== null && !this.sel.size) { const h = this.w.harbours[this.port]; if (h.faction === 1) { h.rally = this.w.map.nearestOpen(at); this.ping(h.rally, '#8fe6b0'); this.audio.play('order'); } return; }
    if (!this.sel.size) return;
    if (to) { const dx = to.x - at.x, dz = to.z - at.z, L = Math.hypot(dx, dz); return this.sail({ x: at.x + dx / 2, z: at.z + dz / 2 }, Math.atan2(-dz, dx) + (this.facing(at, to) ? 0 : Math.PI), q, false, this.sel.size > 1 ? L : undefined); }
    const foe = x >= 0 ? this.under(x, y, (s) => s.faction !== 1) : undefined; if (foe) { this.ping(foe, '#ff7a5c'); return this.order((s) => ({ k: s.role === 'boarder' && foe.role !== 'monster' ? 'board' : s.role === 'ram' ? 'ram' : 'attack', target: foe.id }), q); }
    const h = this.harbourAt(at); if (h) { this.ping(h.dock, h.faction === 1 ? '#8fe6b0' : '#ff7a5c'); return this.order(() => (h.faction === 1 ? { k: 'repair', harbour: h.id } : { k: 'assault', harbour: h.id }), q); }
    const sh = this.w.shoals.find((s) => dist(s, at) < 20); if (sh && this.ships().every((s) => s.role === 'trader')) { this.ping(sh, '#9be3ea'); return this.order(() => ({ k: 'fish', shoal: sh.id }), q); }
    this.sail(at, undefined, q);
  }
  /** A dragged line faces away from where the ships are coming from. */
  private facing(a: Vec, b: Vec) { const f = Math.atan2(-(b.z - a.z), b.x - a.x), c = this.mid(this.ships()), m = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }; return Math.sin(f) * (m.x - c.x) + Math.cos(f) * (m.z - c.z) > 0; }
  private target(at: Vec, x: number, y: number, q: boolean) {
    const m = this.mode, foe = this.under(x, y, (s) => s.faction !== 1);
    if (m === 'fight') { const h = this.harbourAt(at); if (foe) { this.order(() => ({ k: 'attack', target: foe.id }), q); this.ping(foe, '#ff7a5c'); } else if (h && h.faction !== 1) { this.order(() => ({ k: 'assault', harbour: h.id }), q); this.ping(h.dock, '#ff7a5c'); } else this.sail(at, undefined, q, true); }
    else if (m === 'board' || m === 'ram') { if (!foe) return; this.order((s) => (m === 'ram' && !s.cls.ram ? { k: 'attack', target: foe.id } : { k: m, target: foe.id }), q); this.ping(foe, '#ff7a5c'); }
    else if (m === 'escort') { const f = this.under(x, y, (s) => s.faction === 1); if (!f) return; this.order((s) => (s.id === f.id ? null : { k: 'escort', target: f.id }), q); this.ping(f, '#8fe6b0'); }
    else if (m === 'patrol') { const b = this.w.map.nearestOpen(at); this.order((s) => ({ k: 'patrol', ax: s.x, az: s.z, bx: b.x, bz: b.z, leg: 1 }), q); this.ping(b, '#8fe6b0'); }
    if (!q) this.setMode(null);
  }
  private quick(src: string) {
    if (!src.trim()) return; const id = `order-${Date.now().toString(36)}`, name = src.trim().length > 38 ? src.trim().slice(0, 36) + '…' : src.trim(), code = `const { boarders, bombers, rams, scouts, fireships, traders, warships } = group, { enemies, fleet, harbours, regions } = world; const ship = group[0]; ${src}`; const d = this.rt.define(id, code, false, name), i = $('cmd').querySelector('form input') as HTMLInputElement;
    if (d.error) { i.classList.add('bad'); this.say(d.error.message, 'bad'); this.rt.remove(id); return; } i.classList.remove('bad'); this.rt.assign(id, { ships: this.sel.size ? this.sel : undefined, priority: 110 }); this.say(`Standing order given to ${this.sel.size || 'all'} ship${this.sel.size === 1 ? '' : 's'}`, 'good');
  }

  private act(a: string, d: DOMStringMap, ev?: MouseEvent) {
    const h = this.port !== null ? this.w.harbours[this.port] : null, L = this.rt.assignments.find((q) => q.id === Number(d.a));
    switch (a) {
      case 'play': delete $('over').dataset.seen; this.closeEditor(); this.start(MISSIONS.find((m) => m.id === d.id)!); break; case 'menu': delete $('over').dataset.seen; this.start(MISSIONS[0], false); this.menu(); break;
      case 'help': this.help(); break; case 'resume': $('over').classList.add('hide'); this.paused = false; break; case 'mute': this.audio.toggle(); break;
      case 'pause': this.paused = !this.paused; break; case 'speed': this.speed = Number(d.v); this.paused = false; break;
      case 'mode': this.setMode(this.mode === d.v ? null : (d.v as Mode)); break; case 'hold': this.order(() => ({ k: 'hold' })); break; case 'stop': for (const s of this.ships()) { s.orders = []; s.post = { x: s.x, z: s.z }; } break;
      case 'repair': this.order((s) => { const p = this.w.harbours.filter((q) => q.faction === 1).sort((x, y) => dist(x, s) - dist(y, s))[0]; return p ? { k: 'repair', harbour: p.id } : null; }); break;
      case 'shape': this.shape = SHAPES[(SHAPES.indexOf(this.shape) + 1) % 3]; break;
      case 'ammo': { const fire = this.rt.assignments.find((q) => q.doctrine.id === 'fire-pots'); if (fire) this.rt.unassign(fire); else { if (!this.rt.library.has('fire-pots')) this.rt.define('fire-pots', `export default {\n  name: 'Fire Pots',\n  description: 'Catapults throw burning pots instead of stone.',\n  roles: ['bomber', 'flagship'],\n  priority: 90,\n  tick(ship) { ship.ammo('fire'); },\n};\n`, true); this.rt.assign('fire-pots'); } break; }
      case 'pickship': { const id = Number(d.id); if (ev?.shiftKey) this.sel.delete(id); else { this.sel = new Set([id]); } break; } case 'role': this.port = null; this.sel = new Set(this.w.fleet(1).filter((s) => (d.v === 'war' ? s.role !== 'trader' : s.role === d.v)).map((s) => s.id)); break;
      case 'build': if (h && !this.w.build(1, h, d.v as Role)) this.say(this.w.canBuild(1, h, d.v as Role) ?? '', 'bad'); break; case 'cancel': if (h) this.w.cancelBuild(h, Number(d.v)); break; case 'upgrade': if (h) this.w.upgrade(1, h, d.v as Upgrade); break;
      case 'library': this.library = !this.library; this.html.delete('doc'); break;
      case 'assign': { const doc = this.rt.library.get(d.id!)!, needs = Object.values(doc.hooks?.params ?? {}).some((p) => p.type === 'region'); const fleet = !!doc.hooks?.admiral || !this.sel.size; const x = this.rt.assign(d.id!, { ships: fleet ? undefined : this.sel }); if (x.priority < DIRECT && !fleet) for (const s of this.ships()) s.orders = []; this.library = false; this.hinted.doctrine = true; this.say(`${doc.name} assigned to ${fleet ? 'the whole fleet' : `${this.sel.size} ship${this.sel.size > 1 ? 's' : ''}`}`, 'good'); if (needs && !this.w.regions.length) this.setMode('region'); break; }
      case 'toggle': if (L) L.enabled = !L.enabled; break; case 'drop': if (L) this.rt.unassign(L); break;
      case 'up': case 'down': if (L) { const s = this.stack(), i = s.indexOf(L), o = s[i + (a === 'up' ? -1 : 1)]; if (o) { L.priority = o.priority + (a === 'up' ? 1 : -1); if (a === 'up' && L.priority <= DIRECT && o.priority > DIRECT) L.priority = DIRECT + 1; this.rt.sort(); } else L.priority = a === 'up' ? Math.max(L.priority, DIRECT + 1) : Math.min(L.priority, DIRECT - 1); this.rt.sort(); } break;
      case 'cross': if (L) { L.priority = L.priority >= DIRECT ? 60 : 120; this.rt.sort(); } break;
      case 'code': this.openEditor(d.id ?? this.editing ?? this.stack().find((q) => !q.system)?.doctrine.id ?? 'protect-region'); break; case 'closeEditor': this.closeEditor(); break;
      case 'new': this.create(TEMPLATE); break; case 'fork': this.create(this.ed!.get().replace(/name: '([^']*)'/, "name: '$1 (mine)'")); break; case 'erase': { const q = this.rt.library.get(this.editing!); if (!q || q.builtin) { this.say('Built-in doctrines stay. Duplicate one to change it.', 'bad'); break; } this.rt.remove(q.id); const s = this.saved(); delete s[q.id]; localStorage.setItem(KEY, JSON.stringify(s)); this.openEditor('protect-region'); break; } case 'save': this.save(); break;
      case 'spawn': { const f = Number(d.f) as FactionId, p = this.w.map.randomWater(this.w.rng, f === 1 ? { x: -120, z: 170 } : { x: 150, z: -150 }, 60); spawnGroup(this.w, f, p, f === 1 ? 2.4 : -0.7, d.v === 'mix' ? ['ram', 'ram', 'boarder', 'boarder', 'bomber', 'bomber', 'fire'] : d.v === 'monster' ? ['monster'] : [d.v as Role, d.v as Role, d.v as Role]); if (d.v === 'monster' && !this.rt.assignments.some((q) => q.faction === 4)) this.rt.assign('kraken-mind', { faction: 4 }); break; } case 'clear': for (const s of this.w.ships) if (s.faction === Number(d.f)) { s.hull = 0; s.alive = false; s.sinkAt = this.w.time - 14; } break;
    }
    this.ui = 0;
  }
  private stack(): Assignment[] { return this.sel.size ? this.rt.stackFor(this.sel) : this.rt.assignments.filter((a) => a.faction === 1); }
  private param(t: HTMLInputElement) { const a = this.rt.assignments.find((q) => q.id === Number(t.dataset.a)); if (!a) return; const k = t.dataset.param!; a.params[k] = t.type === 'checkbox' ? t.checked : t.type === 'range' ? Number(t.value) : t.value || null; const b = t.parentElement!.querySelector('b'); if (b && t.type === 'range') b.textContent = this.fmt(a.doctrine.hooks?.params?.[k]?.type, Number(t.value)); }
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
    this.openEditor(id); this.stat(on ? 'Updated in the running battle.' : `Running on ${this.sel.size && !d.hooks?.admiral ? `${this.sel.size} selected ships` : 'the whole fleet'}.`, 'good'); this.html.delete('doc');
  }

  // ---------- hud
  private hud() {
    const w = this.w, r = w.realms[1], t = Math.floor(w.time), n = (x: number) => Math.floor(x).toLocaleString(), a = this.view.at.yaw;
    this.put('top', `<span><b class="num">${this.m.id === 'proving' ? '∞' : n(r.gold)}</b><small>gold, +${(w.income(1) * 60).toFixed(0)}/min</small></span><span><b class="num">${this.m.id === 'proving' ? '∞' : n(r.fish)}</b><small>provisions</small></span><span><b class="num">${w.fleet(1).length}/${w.fleetCap(1)}</b><small>ships</small></span><span data-tip="Sailing with the wind is faster. The arrow shows where it blows."><svg width="26" height="26" viewBox="-13 -13 26 26" style="vertical-align:-7px"><circle r="12" fill="none" stroke="#6d5830"/><path d="M0-10 5 6 0 3-5 6Z" fill="#d6a657" transform="rotate(${Math.round((180 - ((w.wind.dir - a) * 180) / Math.PI) / 5) * 5})"/></svg><small>${['calm', 'light', 'fresh', 'strong', 'gale'][Math.min(4, Math.floor(w.wind.strength * 5))]}</small></span><span class="speed"><button data-act="pause" class="${this.paused ? 'on' : ''}">${this.paused ? 'Paused' : 'Pause'}</button>${[1, 2, 4].map((s) => `<button data-act="speed" data-v="${s}" class="${this.speed === s && !this.paused ? 'on' : ''}">${s}×</button>`).join('')}</span><small class="num">${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</small><span><button class="bare" data-act="help">Help</button><button class="bare" data-act="menu">Missions</button></span>`);
    const mine = this.rt.assignments.some((q) => q.faction === 1 && !q.system); this.hinted.doctrine ||= mine;
    const hint = !this.hinted.doctrine && w.time < 200 ? 'Right-click the water to sail or an enemy to attack. Then add a doctrine on the right and let the fleet fight by it.' : '';
    this.put('goals', `<h3>${this.m.title}</h3><ul>${this.m.objectives(w).map((o) => `<li class="${o.done ? 'done' : ''}">${o.text}${o.progress && !o.done ? `<small>${o.progress}</small>` : ''}</li>`).join('')}</ul>${hint ? `<div class="hint">${hint}</div>` : ''}`);
    $('sand').classList.toggle('hide', this.m.id !== 'proving'); if (this.m.id === 'proving') this.put('sand', ([1, 2] as FactionId[]).map((f) => `<h3>${f === 1 ? 'Your side' : 'Enemy side'}</h3><div class="g">${(['mix', 'ram', 'boarder', 'bomber', 'fire', 'scout', ...(f === 2 ? ['monster'] : ['flagship'])] as string[]).map((v) => `<button data-act="spawn" data-f="${v === 'monster' ? 4 : f}" data-v="${v}">${v === 'mix' ? 'Mixed fleet' : v === 'monster' ? 'A kraken' : v === 'flagship' ? '3 flagships' : `3 ${CLASSES[v as Role].plural.toLowerCase()}`}</button>`).join('')}<button data-act="clear" data-f="${f}">Remove all</button></div>`).join('') + `<h3>Enemy doctrine</h3><select data-change="mind" aria-label="Enemy doctrine"><option value="">None: standard orders</option>${[...this.rt.library.values()].filter((d) => d.hooks && !d.id.startsWith('order-')).map((d) => `<option value="${d.id}" ${this.rt.assignments.some((q) => q.faction === 2 && !q.system && q.doctrine === d) ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>`);
    this.command(); this.doctrines(); this.minimap();
    if (this.editing && this.logN !== this.rt.logs.length) { this.logN = this.rt.logs.length; const l = $('editor').querySelector('.log')!; l.innerHTML = this.rt.logs.slice(-60).map((q) => `<div class="${q.error ? 'e' : ''}"><span>${q.t.toFixed(1)} ${esc(q.from)}</span> ${esc(q.text)}${q.error && q.line ? ` (line ${q.line})` : ''}</div>`).join('') || '<span>Output from log() and errors appear here.</span>'; l.scrollTop = l.scrollHeight; }
  }
  private command() {
    const w = this.w, s = this.ships(), hc = (v: number) => (v > 0.6 ? '#7fd19a' : v > 0.3 ? '#e8c05a' : '#ff6a4a'); const e = $('cmd'); let q = '';
    if (s.length) {
      const btn = (act: string, label: string, k: string, tip: string, extra = '', on = false) => `<button data-act="${act}" ${extra} class="${on ? 'on' : ''}" data-tip="${tip}">${label}<kbd>${k}</kbd></button>`, m = (v: Mode, l: string, k: string, tip: string) => btn('mode', l, k, tip, `data-v="${v}"`, this.mode === v);
      const one = s.length === 1 ? s[0] : null, order = [...s].sort((a, b) => a.role.localeCompare(b.role) || a.id - b.id);
      q = one ? `<div class="one num"><h3>${esc(one.name)}</h3><span>${one.cls.name}</span><span>Hull ${Math.ceil(one.hull)}/${one.maxHull}</span><span>Crew ${Math.ceil(one.crew)}/${one.maxCrew}</span><span>Stamina ${Math.round(one.stamina * 10) * 10}%</span>${one.kills ? `<span>${one.kills} sunk</span>` : ''}<span class="why">${one.helm ? `${this.verb(one)} (${esc(one.helm.by)})` : 'Idle'}</span></div>`
        : `<div class="cards">${order.map((x) => `<button class="card" data-act="pickship" data-id="${x.id}" style="--v:${Math.round((x.hull / x.maxHull) * 100)}%;--c:${hc(x.hull / x.maxHull)};--rc:${ROLE_COL[x.role]}">${esc(x.name)}<small>${x.burning > 0 ? 'On fire' : x.cls.name.split(' ').pop()}</small><i></i></button>`).join('')}</div>`;
      q += `<div class="row">${m('fight', 'Fight', 'F', 'Sail somewhere and attack anything met on the way.')}${m('board', 'Board', 'B', 'Grapple a ship and take it.')}${m('ram', 'Ram', 'R', 'Sprint into a hull. Flanks take the most damage.')}${m('escort', 'Escort', 'G', 'Stay with a friendly ship.')}${m('patrol', 'Patrol', 'T', 'Sail back and forth, attacking intruders.')}${btn('hold', 'Hold', 'H', 'Stay put and shoot.')}${btn('repair', 'Repair', 'X', 'Go to the nearest friendly dock.')}${btn('stop', 'Clear', '', 'Drop all direct orders. Doctrines take over.')}${btn('shape', this.shape[0].toUpperCase() + this.shape.slice(1), 'V', 'Formation used when you order a move.')}${s.some((x) => x.role === 'bomber' || x.role === 'flagship') ? btn('ammo', 'Fire pots', 'C', 'Less impact damage, but it sets ships alight.', '', this.rt.assignments.some((a) => a.doctrine.id === 'fire-pots')) : ''}</div>`;
    } else if (this.port !== null) {
      const h: Harbour = w.harbours[this.port], own = h.faction === 1;
      q = `<div class="one num"><h3>${h.name}</h3><span>${FACTIONS[h.faction].name}</span><span>Walls ${Math.ceil(h.hp)}/${h.maxHp}</span><span>Garrison ${Math.ceil(h.garrison)}/${h.maxGarrison}</span></div>`;
      if (own) q += `<div class="build">${BUILDABLE.map((r) => { const c = CLASSES[r], cost = w.price(1, r), no = w.canBuild(1, h, r); return `<button data-act="build" data-v="${r}" ${no ? 'disabled' : ''} data-tip="${esc(c.blurb)}${cost.gold > c.gold ? ` Price includes ${cost.gold - c.gold} gold for missing provisions.` : ''}${no ? ` ${esc(no)}.` : ''}">${c.name}<small><em>${cost.gold}</em> gold${cost.fish ? `, ${cost.fish} prov.` : ''}</small></button>`; }).join('')}</div><div class="queue">${h.queue.map((x, i) => `<button data-act="cancel" data-v="${i}" data-tip="Cancel and refund">${CLASSES[x.cls].name}${i ? '' : ` ${Math.ceil(x.t)}s`}</button>`).join('')}</div><div class="row">${(Object.keys(UPGRADES) as Upgrade[]).map((u) => { const c = w.upgradeCost(h, u); return `<button data-act="upgrade" data-v="${u}" ${c === null || w.realms[1].gold < c ? 'disabled' : ''}>${UPGRADES[u].name} ${h[u]}${c === null ? ' (max)' : ` → ${h[u] + 1}, ${c} gold`}</button>`; }).join('')}<span style="color:var(--dim)">Right-click to set the rally point</span></div>`;
    } else { const f = w.fleet(1), roles = [...new Set(f.map((x) => x.role))].sort(); q = `<div class="row"><button data-act="role" data-v="war">All warships</button>${roles.map((r) => `<button data-act="role" data-v="${r}" style="border-left:3px solid ${ROLE_COL[r]}">${f.filter((x) => x.role === r).length} ${(f.filter((x) => x.role === r).length === 1 ? CLASSES[r].plural.slice(0, -1) : CLASSES[r].plural).toLowerCase()}</button>`).join('')}</div>`; }
    if (this.port === null || s.length) q += `<form><input type="text" spellcheck="false" aria-label="Code order" placeholder="${s.length ? `Code for ${s.length} ship${s.length > 1 ? 's' : ''}` : 'Code for the fleet'}: for (const s of rams) s.ram(enemies.nearest(s))"><button>Order<kbd>↵</kbd></button></form>`;
    this.put('cmd', q); e.style.display = '';
  }
  private verb(s: Ship) { const h = s.helm!.v, nm = (i: number) => esc(this.w.get(i)?.name ?? ''); switch (h.k) { case 'move': return 'Sailing'; case 'engage': return `Fighting ${nm(h.target)}`; case 'keep': return `Escorting ${nm(h.target)}`; case 'board': return `Boarding ${nm(h.target)}`; case 'ram': return `Ramming ${nm(h.target)}`; case 'flee': return 'Fleeing'; case 'dock': return `Docking at ${this.w.harbours[h.harbour].name}`; case 'assault': return `Assaulting ${this.w.harbours[h.harbour].name}`; case 'steer': return 'Steering'; case 'fish': return 'Fishing'; case 'hold': return 'Holding'; } }
  private doctrines() {
    const s = this.stack(), n = this.sel.size;
    if (this.library) return this.put('doc', `<header><h3>Add a doctrine</h3><small>For ${n ? `${n} selected ship${n > 1 ? 's' : ''}` : 'the whole fleet'}</small></header><div class="list">${[...this.rt.library.values()].filter((d) => d.hooks && !d.id.startsWith('order-') && !['kraken-mind', 'standard-orders'].includes(d.id)).sort((a, b) => Number(a.builtin) - Number(b.builtin)).map((d) => `<button class="lib" data-act="assign" data-id="${d.id}">${esc(d.name)}<small>${esc(d.hooks!.description ?? '')}</small></button>`).join('')}</div><footer><button data-act="library">Back</button><button data-act="new">Write one</button></footer>`);
    const row = (a: Assignment) => { const P = a.doctrine.hooks?.params ?? {}, live = [...a.ships].filter((i) => this.w.get(i)?.faction === 1).length; return `<div class="layer ${a.enabled ? '' : 'off'} ${a.error ? 'err' : ''}"><div class="t"><input type="checkbox" ${a.enabled ? 'checked' : ''} data-act="toggle" data-a="${a.id}" aria-label="Enabled"><b>${esc(a.doctrine.name)}</b><button class="bare" data-act="code" data-id="${a.doctrine.id}">Code</button></div><div class="meta"><span>${a.scope === 'fleet' ? 'Whole fleet' : `${live} ship${live === 1 ? '' : 's'}`}</span><button class="bare" data-act="up" data-a="${a.id}" aria-label="Raise">↑</button><button class="bare" data-act="down" data-a="${a.id}" aria-label="Lower">↓</button>${a.system ? '' : `<button class="bare" data-act="drop" data-a="${a.id}">Remove</button>`}</div>${a.system ? '' : Object.entries(P).map(([k, p]) => { const v = a.params[k], D = `data-param="${k}" data-a="${a.id}"`, l = esc(p.label ?? k); if (p.type === 'boolean' || typeof p.value === 'boolean') return `<label><input type="checkbox" ${D} ${v ? 'checked' : ''}> ${l}</label>`; if (p.type === 'region' || p.type === 'harbour' || p.type === 'select') { const o = p.type === 'region' ? this.w.regions.map((r) => r.name) : p.type === 'harbour' ? this.w.harbours.map((r) => r.name) : p.options ?? []; return `<label>${l}<select ${D}>${o.length ? '' : '<option value="">Press Z to draw a region</option>'}${o.map((x) => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`; } return `<label>${l}<b class="num">${this.fmt(p.type, Number(v))}</b><input type="range" ${D} min="${p.min ?? 0}" max="${p.max ?? 100}" step="${p.step ?? 1}" value="${v}"></label>`; }).join('')}${a.error ? `<div class="msg">Line ${a.error.line}: ${esc(a.error.message)}</div>` : ''}</div>`; };
    this.put('doc', `<header><h3>Doctrines</h3><small>${n ? `Steering ${n} selected ship${n > 1 ? 's' : ''}` : 'Steering the whole fleet'}, strongest first</small></header><div class="list">${s.filter((a) => a.priority >= DIRECT).map(row).join('')}<div class="direct">Your orders</div>${s.filter((a) => a.priority < DIRECT).map(row).join('')}</div><footer><button class="main" data-act="library">Add doctrine</button><button data-act="mode" data-v="region">Region<kbd>Z</kbd></button><button data-act="code">Code<kbd>\`</kbd></button></footer>`);
  }
  private tip(t: Element) { const b = t?.closest?.('[data-tip]') ?? null, e = $('tip'); if (b === this.tipFor && (!b || b.isConnected)) return; this.tipFor = b; e.classList.toggle('hide', !b); if (b) { e.textContent = b.getAttribute('data-tip'); const r = b.getBoundingClientRect(), up = r.top > 200; e.style.left = clamp(r.left, 8, innerWidth - 280) + 'px'; e.style.top = up ? 'auto' : r.bottom + 8 + 'px'; e.style.bottom = up ? innerHeight - r.top + 8 + 'px' : 'auto'; } }
  private minimap() {
    const c = $('map').querySelector('canvas')!, g = c.getContext('2d')!, S = 452, k = S / WORLD, X = (v: number) => (v + HALF) * k, w = this.w, r = w.realms[1]; g.imageSmoothingEnabled = true; g.drawImage(this.land, 0, 0, S, S); const q = S / VIS; for (let j = 0; j < VIS; j++) for (let i = 0; i < VIS; i++) { const n = j * VIS + i; if (!r.visible[n]) { g.fillStyle = r.explored[n] ? 'rgba(8,16,22,.45)' : '#b9c4c6'; g.fillRect(i * q, j * q, q + 0.6, q + 0.6); } }
    g.lineWidth = 2; for (const R of w.regions) { g.strokeStyle = '#ffd27a'; g.beginPath(); g.arc(X(R.x), X(R.z), R.r * k, 0, 7); g.stroke(); }
    for (const h of w.harbours) if (r.explored[(((h.z + HALF) / 10) | 0) * VIS + (((h.x + HALF) / 10) | 0)]) { g.fillStyle = '#0b1216'; g.fillRect(X(h.x) - 8, X(h.z) - 8, 16, 16); g.fillStyle = FACTIONS[h.faction].css; g.fillRect(X(h.x) - 6, X(h.z) - 6, 12, 12); }
    for (const t of w.treasures) if (w.visible(1, t.x, t.z)) { g.fillStyle = '#ffd75e'; g.fillRect(X(t.x) - 3, X(t.z) - 3, 6, 6); }
    for (const s of w.ships) if (s.alive && w.sees(1, s)) { g.fillStyle = this.sel.has(s.id) ? '#fff' : FACTIONS[s.faction].css; g.beginPath(); g.arc(X(s.x), X(s.z), s.role === 'flagship' ? 6 : 4.5, 0, 7); g.fill(); }
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); for (const [x, y] of [[0, 0], [innerWidth, 0], [innerWidth, innerHeight], [0, innerHeight]]) { const p = this.view.ground(x, y); g.lineTo(X(p.x), X(p.z)); } g.closePath(); g.stroke();
  }

  // ---------- overlay
  private rings(dt: number) {
    const out: View['rings'] = []; if (!this.playing) return out; const over = this.drag ? undefined : this.under(this.mouse.x, this.mouse.y, () => true);
    const hull = (s: Ship, color: string, a: number) => { const q = this.view.ships.get(s.id)?.root; out.push({ k: 'hull', x: q?.position.x ?? s.x, z: q?.position.z ?? s.z, h: s.h, w: this.view.beamOf(s.id) + 3.7, l: s.cls.length / 2 + 3.6, color, a }); };
    for (const s of this.ships()) hull(s, '#ffd98a', 0.95); if (over && !this.sel.has(over.id)) hull(over, over.faction === 1 ? '#ffe9c0' : '#ff5a38', 0.75);
    const star = (p: Vec, r: number, color: string, a = 1) => out.push({ k: 'star', x: p.x, z: p.z, h: performance.now() * 0.0004, w: r, l: r, color, a });
    if (this.port !== null && !this.sel.size) { const h = this.w.harbours[this.port]; star(h.rally ?? h.dock, 5, '#ffd98a'); }
    this.pings = this.pings.filter((p) => (p.t += dt * 1.3) < 1); for (const p of this.pings) star(p, 3 + 5 * (1 - p.t), p.c, 1 - p.t * p.t);
    if (this.drag?.k === 'order' && this.drag.moved && this.sel.size) { const a = this.drag.at, b = this.view.ground(this.mouse.x, this.mouse.y), f = Math.atan2(-(b.z - a.z), b.x - a.x) + (this.facing(a, b) ? 0 : Math.PI); for (const [id, p] of this.w.formation(this.ships(), { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, f, this.shape, this.sel.size > 1 ? dist(a, b) : undefined)) out.push({ k: 'ghost', x: p.x, z: p.z, h: f, w: this.view.beamOf(id) + 3.4, l: this.w.get(id)!.cls.length / 2 + 3.4, color: '#ffe2a6', a: 0.8 }); }
    return out;
  }
  private overlay(dt: number) {
    const c = $('overlay') as HTMLCanvasElement, pr = Math.min(2, devicePixelRatio), g = this.g, W = innerWidth, H = innerHeight; if (c.width !== W * pr || c.height !== H * pr) { c.width = W * pr; c.height = H * pr; } g.setTransform(pr, 0, 0, pr, 0, 0); g.clearRect(0, 0, W, H); if (!this.playing) return;
    const w = this.w, P = (p: Vec, y = 1) => this.view.project(p.x, y, p.z), circle = (p: Vec, r: number, col: string, fill = '', dash: number[] = []) => { g.beginPath(); let any = false; for (let i = 0; i <= 60; i++) { const q = this.view.project(p.x + Math.sin(i * 0.10472) * r, 1, p.z + Math.cos(i * 0.10472) * r); any ||= q.on; g.lineTo(q.x, q.y); } if (!any) return; if (fill) { g.fillStyle = fill; g.fill(); } g.strokeStyle = col; g.setLineDash(dash); g.stroke(); g.setLineDash([]); };
    const text = (s: string, x: number, y: number, col: string, font = '500 14px "Alegreya Sans"') => { g.font = font; g.textAlign = 'center'; g.lineWidth = 3; g.strokeStyle = 'rgba(6,12,16,.8)'; g.strokeText(s, x, y); g.fillStyle = col; g.fillText(s, x, y); };
    g.lineJoin = 'round'; g.lineWidth = 2; for (const r of w.regions) { circle(r, r.r, '#ffd27a', 'rgba(255,210,122,.07)', [10, 7]); g.lineWidth = 2; const p = P({ x: r.x, z: r.z - r.r }); if (p.on) text(r.name, p.x, p.y - 6, '#ffe0a0', '19px Marcellus'); g.lineWidth = 2; }
    if (this.drag?.k === 'region') circle(this.drag.at, Math.max(35, dist(this.drag.at, this.view.ground(this.mouse.x, this.mouse.y))), '#ffd27a', 'rgba(255,210,122,.16)');
    g.globalAlpha = 0.6; g.lineWidth = 1.6; for (const a of this.stack()) for (const m of a.marks) { if (m.k === 'circle') circle(m, m.r!, m.color, '', [4, 6]); else if (m.k === 'line') { const p = P(m, 2), q = P({ x: m.x2!, z: m.z2! }, 2); if (p.on || q.on) { g.strokeStyle = m.color; g.setLineDash([3, 6]); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); g.setLineDash([]); } } else { const p = P(m); if (p.on) text(m.text!, p.x, p.y, m.color); } }
    g.globalAlpha = 0.75; for (const s of this.ships()) { if (!s.orders.length) continue; let p = P(s); for (const o of s.orders) { const t = o.k === 'move' ? o : o.k === 'patrol' ? { x: o.bx, z: o.bz } : 'target' in o ? w.get(o.target) : 'harbour' in o ? w.harbours[o.harbour] : null; if (!t) continue; const q = P(t); g.strokeStyle = o.k === 'move' && !o.attack || o.k === 'escort' || o.k === 'repair' || o.k === 'patrol' ? '#8fe6b0' : '#ff7a5c'; g.lineWidth = 1.2; g.setLineDash([7, 7]); g.lineDashOffset = -performance.now() * 0.02; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); p = q; } g.setLineDash([]); } g.globalAlpha = 1;
    const far = this.view.at.d > 330;
    for (const h of w.harbours) { if (!w.realms[1].explored[(((h.z + HALF) / 10) | 0) * VIS + (((h.x + HALF) / 10) | 0)]) continue; const p = this.view.project(h.x, 27, h.z); if (!p.on) continue; text(h.name, p.x, p.y, FACTIONS[h.faction].css, `${this.port === h.id ? 24 : 20}px Marcellus`); if (w.visible(1, h.x, h.z) && (h.hp < h.maxHp || h.garrison < h.maxGarrison)) { g.fillStyle = '#0b1216'; g.fillRect(p.x - 31, p.y + 5, 62, 9); g.fillStyle = '#d3c8b0'; g.fillRect(p.x - 30, p.y + 6, (60 * h.hp) / h.maxHp, 4); g.fillStyle = '#8fd0e8'; g.fillRect(p.x - 30, p.y + 11, (60 * h.garrison) / h.maxGarrison, 2); } if (h.faction === 1 && h.queue[0]) { const q = h.queue[0]; g.fillStyle = '#0b1216'; g.fillRect(p.x - 31, p.y + 16, 62, 5); g.fillStyle = '#d6a657'; g.fillRect(p.x - 30, p.y + 17, 60 * (1 - q.t / CLASSES[q.cls].time), 3); } }
    for (const s of w.ships) {
      if (!s.alive || !w.sees(1, s)) continue; const top = s.cls.length * (far ? 0.3 : 0.78) + 3, p = this.view.project(s.x, top, s.z); if (!p.on) continue; const hp = s.hull / s.maxHull, sel = this.sel.has(s.id), bw = clamp(5200 / this.view.at.d, 16, 44) * (s.role === 'flagship' || s.role === 'monster' ? 1.4 : 1);
      if (sel || hp < 0.995 || s.crew < s.maxCrew * 0.98 || s.faction !== 1) { g.fillStyle = 'rgba(8,14,18,.85)'; g.fillRect(p.x - bw / 2 - 1, p.y - 1, bw + 2, 8); g.fillStyle = s.faction === 1 ? (hp > 0.6 ? '#7fd19a' : hp > 0.3 ? '#e8c05a' : '#ff6a4a') : FACTIONS[s.faction].css; g.fillRect(p.x - bw / 2, p.y, bw * hp, 4); g.fillStyle = '#dfe8ea'; g.fillRect(p.x - bw / 2, p.y + 5, (bw * s.crew) / s.maxCrew, 1.5); }
      if (s.grapple) { const t = w.get(s.grapple); if (t) text(s.faction === 1 ? 'Boarding' : 'Being boarded', p.x, p.y - 6, s.faction === 1 ? '#a4ebba' : '#ffa38c'); } else if (s.say && s.faction === 1 && !far) text(s.say.text, p.x, p.y - 6, '#fff3d4');
    }
    this.floats = this.floats.filter((f) => (f.t += dt * 0.6) < 1); for (const f of this.floats) { const p = this.view.project(f.x, 8 + f.t * 10, f.z); g.globalAlpha = 1 - f.t * f.t; text(f.text, p.x, p.y, f.c, '700 18px "Alegreya Sans"'); } g.globalAlpha = 1;
    if (this.drag?.k === 'box' && this.drag.moved) { const d = this.drag; g.strokeStyle = '#8fffc0'; g.fillStyle = 'rgba(143,255,192,.1)'; g.lineWidth = 1.5; g.beginPath(); g.rect(d.x, d.y, this.mouse.x - d.x, this.mouse.y - d.y); g.fill(); g.stroke(); }
  }
}

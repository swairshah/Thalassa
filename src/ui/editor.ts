import { basicSetup } from 'codemirror';
import { EditorView, keymap } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { javascript, javascriptLanguage } from '@codemirror/lang-javascript';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { indentWithTab } from '@codemirror/commands';
import { linter } from '@codemirror/lint';
import { snippetCompletion, type CompletionContext } from '@codemirror/autocomplete';
import { tags as t } from '@lezer/highlight';
import { compile, locate } from '../doctrine/compile';

export const API: [string, [string, string][]][] = [
  ['Hooks', [['tick(ship, ctx)', 'Runs for each ship, 4 times a second.'], ['squad(group, ctx)', 'Runs once for all assigned ships.'], ['admiral(realm, ctx)', 'Runs once: build and upgrade.'], ['onHit(ship, attacker, ctx)', ''], ['onKill(ship, victim, ctx)', ''], ['onLost(ship, ctx)', '']]],
  ['ctx', [['world, realm, params', ''], ['mem', 'Your own state. Kept between ticks.'], ['draw.line(a, b, color)', ''], ['draw.circle(p, r, color)', ''], ['log(...)', '']]],
  ['Ship: orders', [['moveTo(point)', ''], ['engage(enemy, range?)', 'Fight at a sensible range.'], ['ram(enemy)', ''], ['board(enemy)', 'Grapple and capture.'], ['assault(harbour)', ''], ['repair() dock()', ''], ['flee(from) hold()', ''], ['follow(ship, gap?)', ''], ["fit('catapult')", 'Or scorpion. Needs a Workshop.'], ['settle(point)', 'Boats found a settlement on an empty coast.'], ['gather(bed)', 'Fish or amber. Boats and merchants.'], ['steer(heading, throttle)', '']]],
  ['Ship: guns', [['fireAt(enemy)', ''], ['holdFire() fireAtWill()', ''], ["ammo('stone' | 'fire' | 'lime')", 'Learn Power of Fire for fire pots, research Siegecraft for lime.'], ['sprint() say(text)', '']]],
  ['Ship: state', [['hull crew stamina', 'From 0 to 1.'], ['role name kills', ''], ['burning docked cargo', ''], ['grain freight', 'Sealed grain or supplies. freight.shot is ammunition aboard.'], ['supplyPort', 'Current Persian ammunition stop, if assigned.'], ['underAttack attacker', ''], ['ramReady beingBoarded', ''], ['distanceTo(p)', '']]],
  ['Groups', [['world.fleet world.enemies', ''], ['.boarders .bombers .rams', ''], ['.scouts .traders .warships', ''], ['.within(p, r) .inside(region)', ''], ['.nearest(p) .weakest()', ''], ['.below(0.3) .above(0.5)', ''], ['.without(ships) .center', '']]],
  ['Realm', [['amber fish', ''], ['build(role)', ''], ["upgrade(harbour, 'smithy', point?)", 'Raise a building. hall makes it a town.'], ["craft('armour')", 'Also speed, ram, power, range, siegecraft.'], ["learn('fire')  learned('fire')", 'Pay once to learn, or check what you know.'], ["call('wrath', point)", 'Sea: wrath, mending, wind. War: fire, fury, shield. Each cast costs amber.'], ["call('shield', ship)", "Or call('shield', harbour, harbour.forts[0]) for a tower."]]],
  ['World', [["region('Alpha')", 'Regions you drew.'], ['harbours treasures', ''], ['shoals amber', 'Beds you have found.'], ['grainRoute', 'Persian warning: destination of an active shipment, not the merchant’s position.'], ['explored(p)', ''], ['wind time isWater(p)', '']]],
];
export const TEMPLATE = `export default {
  name: 'My Doctrine',
  description: 'What it does, in one line.',
  priority: 60, // higher wins; your direct orders sit at 100
  params: {
    range: { label: 'React within', value: 100, min: 20, max: 300, step: 10 },
  },

  squad(group, { world, params, draw }) {
    for (const ship of group) {
      const foe = world.enemies.within(ship, params.range).nearest(ship);
      if (!foe) continue;
      draw.line(ship, foe);
      if (ship.role === 'boarder') ship.board(foe);
      else ship.engage(foe);
    }
  },
};
`;
const words = [...new Set(API.flatMap(([, l]) => l.flatMap(([s]) => s.match(/[a-zA-Z]{3,}/g) ?? [])))].concat(['heading', 'speed', 'marines', 'strength', 'neutral', 'hostile', 'mine', 'garrison', 'radius', 'spot', 'lastPort', 'range', 'post']);
const complete = (c: CompletionContext) => {
  const w = c.matchBefore(/[\w.]*/); if (!w || (w.from === w.to && !c.explicit)) return null;
  const dot = w.text.lastIndexOf('.');
  return { from: dot >= 0 ? w.from + dot + 1 : w.from, options: [...words.map((label) => ({ label, type: 'property' })), snippetCompletion('tick(ship, { world, params, mem }) {\n  ${}\n},', { label: 'tick', detail: 'hook', type: 'function' }), snippetCompletion('squad(group, { world, params, draw }) {\n  for (const ship of group) {\n    ${}\n  }\n},', { label: 'squad', detail: 'hook', type: 'function' })] };
};
const theme = EditorView.theme({
  '&': { backgroundColor: 'transparent', color: 'var(--ink)' },
  '.cm-gutters': { backgroundColor: '#1c1b1c', color: 'var(--soft)', border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: '#fff5dc12' },
  '.cm-cursor': { borderLeftColor: 'var(--red)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: '#485363 !important' },
  '.cm-tooltip': { backgroundColor: 'var(--stone-lit)', border: '1px solid var(--side)', color: 'var(--ink)' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--red)', color: 'var(--ground)' },
  '.cm-matchingBracket': { backgroundColor: '#634e29 !important', color: 'var(--ink) !important' },
}, { dark: true });
const hl = HighlightStyle.define([{ tag: [t.keyword, t.controlKeyword], color: 'var(--red)' }, { tag: [t.string, t.special(t.string)], color: '#ace0b2' }, { tag: [t.number, t.bool, t.null], color: 'var(--red)' }, { tag: t.comment, color: '#b7b1a8' }, { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--violet)' }, { tag: t.propertyName, color: 'var(--ink)' }, { tag: t.operator, color: 'var(--soft)' }]);

export function makeEditor(parent: HTMLElement, onSave: () => void) {
  const v = new EditorView({ parent, state: EditorState.create({ extensions: [
    keymap.of([{ key: 'Mod-Enter', run: () => (onSave(), true) }, { key: 'Mod-s', run: () => (onSave(), true), preventDefault: true }, indentWithTab]), basicSetup, javascript(), javascriptLanguage.data.of({ autocomplete: complete }), theme, syntaxHighlighting(hl),
    linter((w) => { try { compile(w.state.doc.toString(), Math.random); return []; } catch (e) { const d = locate(e), l = w.state.doc.line(Math.min(w.state.doc.lines, Math.max(1, d.line))), from = Math.min(l.to, l.from + d.column); return [{ from, to: Math.max(from, l.to), severity: 'error' as const, message: d.message }]; } }, { delay: 350 }),
  ] }) });
  return { view: v, get: () => v.state.doc.toString(), set: (s: string) => v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: s }, selection: { anchor: 0 }, scrollIntoView: true }), jump: (n: number) => { const l = v.state.doc.line(Math.min(v.state.doc.lines, Math.max(1, n))); v.dispatch({ selection: { anchor: l.from }, scrollIntoView: true }); } };
}

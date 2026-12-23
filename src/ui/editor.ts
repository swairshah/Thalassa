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
  ['Ship: guns', [['fireAt(enemy)', ''], ['holdFire() fireAtWill()', ''], ["ammo('stone' | 'fire' | 'lime')", 'Fire and lime need a Temple of the Sea.'], ['sprint() say(text)', '']]],
  ['Ship: state', [['hull crew stamina', 'From 0 to 1.'], ['role name kills', ''], ['burning docked cargo', ''], ['underAttack attacker', ''], ['ramReady beingBoarded', ''], ['distanceTo(p)', '']]],
  ['Groups', [['world.fleet world.enemies', ''], ['.boarders .bombers .rams', ''], ['.scouts .traders .warships', ''], ['.within(p, r) .inside(region)', ''], ['.nearest(p) .weakest()', ''], ['.below(0.3) .above(0.5)', ''], ['.without(ships) .center', '']]],
  ['Realm', [['gold amber fish', ''], ['build(role)', ''], ["upgrade(harbour, 'smithy', point?)", 'Raise a building. hall makes it a town.'], ['sell()', 'Sell 40 amber for gold.'], ["craft('armour')", 'Also speed, ram, power, range.'], ["call('wrath', point)", 'Also mending, fury, wind.']]],
  ['World', [["region('Alpha')", 'Regions you drew.'], ['harbours treasures', ''], ['shoals amber', 'Beds you have found.'], ['explored(p)', ''], ['wind time isWater(p)', '']]],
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
const theme = EditorView.theme({ '&': { backgroundColor: 'transparent', color: 'var(--ink)' }, '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--soft)', border: 'none' }, '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'rgba(152,29,18,.08)' }, '.cm-cursor': { borderLeftColor: 'var(--red)', borderLeftWidth: '2px' }, '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'rgba(152,29,18,.22) !important' }, '.cm-tooltip': { backgroundColor: 'var(--stone-lit)', border: '1px solid var(--side)', color: 'var(--ink)' }, '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--red)', color: '#fff3e2' }, '.cm-matchingBracket': { backgroundColor: 'rgba(152,29,18,.25) !important', color: 'var(--ink) !important' } }, { dark: false });
const hl = HighlightStyle.define([{ tag: [t.keyword, t.controlKeyword], color: 'var(--red)' }, { tag: [t.string, t.special(t.string)], color: '#5a4300' }, { tag: [t.number, t.bool, t.null], color: 'var(--red)' }, { tag: t.comment, color: 'var(--soft)' }, { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--violet)' }, { tag: t.propertyName, color: 'var(--ink)' }, { tag: t.operator, color: 'var(--soft)' }]);

export function makeEditor(parent: HTMLElement, onSave: () => void) {
  const v = new EditorView({ parent, state: EditorState.create({ extensions: [
    keymap.of([{ key: 'Mod-Enter', run: () => (onSave(), true) }, { key: 'Mod-s', run: () => (onSave(), true), preventDefault: true }, indentWithTab]), basicSetup, javascript(), javascriptLanguage.data.of({ autocomplete: complete }), theme, syntaxHighlighting(hl),
    linter((w) => { try { compile(w.state.doc.toString(), Math.random); return []; } catch (e) { const d = locate(e), l = w.state.doc.line(Math.min(w.state.doc.lines, Math.max(1, d.line))), from = Math.min(l.to, l.from + d.column); return [{ from, to: Math.max(from, l.to), severity: 'error' as const, message: d.message }]; } }, { delay: 350 }),
  ] }) });
  return { view: v, get: () => v.state.doc.toString(), set: (s: string) => v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: s }, selection: { anchor: 0 }, scrollIntoView: true }), jump: (n: number) => { const l = v.state.doc.line(Math.min(v.state.doc.lines, Math.max(1, n))); v.dispatch({ selection: { anchor: l.from }, scrollIntoView: true }); } };
}

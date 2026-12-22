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
  ['Ship: orders', [['moveTo(point)', ''], ['engage(enemy, range?)', 'Fight at a sensible range.'], ['ram(enemy)', ''], ['board(enemy)', 'Grapple and capture.'], ['assault(harbour)', ''], ['repair() dock()', ''], ['flee(from) hold()', ''], ['follow(ship, gap?)', ''], ['fish(shoal)', ''], ['steer(heading, throttle)', '']]],
  ['Ship: guns', [['fireAt(enemy)', ''], ['holdFire() fireAtWill()', ''], ["ammo('stone' | 'fire')", ''], ['sprint() say(text)', '']]],
  ['Ship: state', [['hull crew stamina', 'From 0 to 1.'], ['role name kills', ''], ['burning docked cargo', ''], ['underAttack attacker', ''], ['ramReady beingBoarded', ''], ['distanceTo(p)', '']]],
  ['Groups', [['world.fleet world.enemies', ''], ['.boarders .bombers .rams', ''], ['.scouts .traders .warships', ''], ['.within(p, r) .inside(region)', ''], ['.nearest(p) .weakest()', ''], ['.below(0.3) .above(0.5)', ''], ['.without(ships) .center', '']]],
  ['World', [["region('Alpha')", 'Regions you drew.'], ['harbours shoals treasures', ''], ['wind time isWater(p)', '']]],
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
const theme = EditorView.theme({ '&': { backgroundColor: 'transparent', color: '#fbf1db' }, '.cm-gutters': { backgroundColor: 'transparent', color: '#9c8f7c', border: 'none' }, '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'rgba(247,198,90,.09)' }, '.cm-cursor': { borderLeftColor: '#f7c65a', borderLeftWidth: '2px' }, '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'rgba(247,198,90,.32) !important' }, '.cm-tooltip': { backgroundColor: '#1d1220', border: 'none', color: '#e9e2d0' }, '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: '#f7c65a', color: '#130b16' }, '.cm-matchingBracket': { backgroundColor: '#5a4436 !important', color: '#fff !important' } }, { dark: true });
const hl = HighlightStyle.define([{ tag: [t.keyword, t.controlKeyword], color: '#ffab8a' }, { tag: [t.string, t.special(t.string)], color: '#ecd9a0' }, { tag: [t.number, t.bool, t.null], color: '#f7c65a' }, { tag: t.comment, color: '#bdb096' }, { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#c9b6ff' }, { tag: t.propertyName, color: '#f3e6cb' }, { tag: t.operator, color: '#b8bdb2' }]);

export function makeEditor(parent: HTMLElement, onSave: () => void) {
  const v = new EditorView({ parent, state: EditorState.create({ extensions: [
    keymap.of([{ key: 'Mod-Enter', run: () => (onSave(), true) }, { key: 'Mod-s', run: () => (onSave(), true), preventDefault: true }, indentWithTab]), basicSetup, javascript(), javascriptLanguage.data.of({ autocomplete: complete }), theme, syntaxHighlighting(hl),
    linter((w) => { try { compile(w.state.doc.toString(), Math.random); return []; } catch (e) { const d = locate(e), l = w.state.doc.line(Math.min(w.state.doc.lines, Math.max(1, d.line))), from = Math.min(l.to, l.from + d.column); return [{ from, to: Math.max(from, l.to), severity: 'error' as const, message: d.message }]; } }, { delay: 350 }),
  ] }) });
  return { view: v, get: () => v.state.doc.toString(), set: (s: string) => v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: s }, selection: { anchor: 0 }, scrollIntoView: true }), jump: (n: number) => { const l = v.state.doc.line(Math.min(v.state.doc.lines, Math.max(1, n))); v.dispatch({ selection: { anchor: l.from }, scrollIntoView: true }); } };
}

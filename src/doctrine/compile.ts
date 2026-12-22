import { parse, type Node } from 'acorn';

export interface ParamDef {
  label?: string;
  type?: 'number' | 'percent' | 'boolean' | 'select' | 'region' | 'harbour';
  value?: unknown;
  min?: number; max?: number; step?: number;
  options?: string[];
}
export interface Hooks {
  name?: string;
  description?: string;
  roles?: string[];
  priority?: number;
  params?: Record<string, ParamDef>;
  verbs?: Record<string, (...a: any[]) => unknown>;
  start?: (group: any, ctx: any) => void;
  admiral?: (realm: any, ctx: any) => void;
  squad?: (group: any, ctx: any) => void;
  tick?: (ship: any, ctx: any) => void;
  onHit?: (ship: any, attacker: any, ctx: any) => void;
  onLost?: (ship: any, ctx: any) => void;
  onKill?: (ship: any, victim: any, ctx: any) => void;
}
export class DoctrineError extends Error {
  constructor(message: string, public line = 0, public column = 0) { super(message); }
}

const BUDGET = 400_000;
const budget = { n: 0 };
const guard = () => { if (++budget.n > BUDGET) throw new DoctrineError('Took too many steps in one tick. Is there an endless loop?'); };
const HIDDEN = new Set(['constructor', '__proto__', 'prototype']);
/** Checks computed keys at run time, where `'con' + 'structor'` can no longer hide. */
const key = (k: unknown) => {
  if (typeof k === 'number' || typeof k === 'symbol') return k;
  const s = String(k);
  if (HIDDEN.has(s)) throw new DoctrineError(`\`${s}\` is not available to doctrines.`);
  return s;
};

const compileJs = Function;
// Second lock: even if a script reaches a function's constructor, it cannot build code from text.
for (const f of [function () {}, async function () {}, function* () {}, async function* () {}])
  Object.defineProperty(Object.getPrototypeOf(f), 'constructor', { value: function Blocked() { throw new DoctrineError('Building code from text is not available to doctrines.'); }, configurable: false, writable: false });

export const resetBudget = () => { budget.n = 0; };

const BANNED = new Set(['eval', 'Function', 'window', 'document', 'globalThis', 'self', 'top', 'parent', 'fetch', 'XMLHttpRequest', 'WebSocket', 'Worker', 'localStorage', 'sessionStorage', 'indexedDB', 'navigator', 'location', 'process', 'require', 'module', 'setTimeout', 'setInterval', 'requestAnimationFrame', 'queueMicrotask', 'Promise', 'Atomics', 'WebAssembly']);
const SHADOW = [...BANNED].filter((n) => n !== 'eval');
const HOOKS = ['start', 'admiral', 'squad', 'tick', 'onHit', 'onLost', 'onKill'] as const;

type Any = Node & Record<string, any>;
function walk(n: Any, visit: (n: Any, parent: Any | null, key: string) => void, parent: Any | null = null, key = '') {
  visit(n, parent, key);
  for (const k of Object.keys(n)) {
    const v = n[k];
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') walk(c, visit, n, k); }
    else if (v && typeof v.type === 'string') walk(v, visit, n, k);
  }
}

/** Compile player source. Guards are inserted without adding lines, so runtime errors map straight back to the editor. */
export function compile(source: string, random: () => number): Hooks {
  let ast: Any;
  try {
    ast = parse(source, { ecmaVersion: 2023, sourceType: 'module', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: false, locations: true }) as Any;
  } catch (e: any) {
    throw new DoctrineError(String(e.message).replace(/ \(\d+:\d+\)$/, ''), e.loc?.line, e.loc?.column);
  }
  const cuts: { at: number; del: number; text: string; order: number }[] = [];
  const put = (at: number, text: string, del = 0, order = 0) => cuts.push({ at, del, text, order });
  const fail = (n: Any, m: string) => { throw new DoctrineError(m, n.loc!.start.line, n.loc!.start.column); };
  let full = false;

  walk(ast, (n, p, key) => {
    switch (n.type) {
      case 'ImportDeclaration': case 'ImportExpression': case 'ExportNamedDeclaration': case 'ExportAllDeclaration':
        return fail(n, 'Doctrines are single files: only `export default { ... }` is supported.');
      case 'ExportDefaultDeclaration':
        if (n.declaration.type !== 'ObjectExpression') fail(n, 'Export an object: `export default { tick(ship, ctx) { ... } }`');
        full = true; put(n.start, '__out.default = ', n.declaration.start - n.start); return;
      case 'AwaitExpression': return fail(n, 'Doctrines run every tick and cannot wait. Keep state in `mem` instead.');
      case 'Identifier':
        if (BANNED.has(n.name) && !(p?.type === 'MemberExpression' && key === 'property' && !p.computed) && !(p?.type === 'Property' && key === 'key' && !p.shorthand)) fail(n, `\`${n.name}\` is not available to doctrines.`);
        return;
      case 'MemberExpression':
        if (!n.computed && HIDDEN.has(n.property.name)) fail(n, `\`.${n.property.name}\` is not available to doctrines.`);
        if (n.computed) { put(n.property.start, '__k('); put(n.property.end, ')', 0, -1); }
        return;
      case 'Property':
        if (p?.type !== 'ObjectPattern') return;
        if (n.computed) { put(n.key.start, '__k('); put(n.key.end, ')', 0, -1); }
        else if (HIDDEN.has(n.key.name ?? n.key.value)) fail(n, `\`${n.key.name ?? n.key.value}\` is not available to doctrines.`);
        return;
      case 'WhileStatement': case 'DoWhileStatement': case 'ForStatement': case 'ForInStatement': case 'ForOfStatement':
        if (n.body.type === 'BlockStatement') put(n.body.start + 1, '__g();');
        else { put(n.body.start, '{__g();'); put(n.body.end, '}', 0, -1); }
        return;
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression':
        if (n.async || n.generator) fail(n, 'Async and generator functions are not supported in doctrines.');
        if (n.body.type === 'BlockStatement') put(n.body.start + 1, '__g();');
        else { put(n.body.start, '(__g(),'); put(n.body.end, ')', 0, -1); }
    }
  });
  cuts.sort((a, b) => b.at - a.at || b.order - a.order);
  let code = source;
  for (const c of cuts) code = code.slice(0, c.at) + c.text + code.slice(c.at + c.del);

  const math = Object.create(Math); math.random = random;
  const shadows = SHADOW.map(() => undefined);
  try {
    if (!full) {
      const fn = new compileJs('__g', '__k', 'Math', ...SHADOW, `"use strict"; return function(group, ctx) { const { world, realm, mem, params, draw, log } = ctx; ${code}\n}`)(guard, key, math, ...shadows);
      return { squad: fn };
    }
    const out: { default?: Hooks } = {};
    resetBudget();
    new compileJs('__g', '__k', '__out', 'Math', ...SHADOW, `"use strict"; ${code}\n`)(guard, key, out, math, ...shadows);
    const h = out.default!;
    if (!HOOKS.some((k) => typeof h[k] === 'function') && !h.verbs) throw new DoctrineError('A doctrine needs at least one of: tick, squad, admiral, onHit, onKill, onLost, verbs.');
    for (const k of HOOKS) if (h[k] !== undefined && typeof h[k] !== 'function') throw new DoctrineError(`\`${k}\` must be a function.`);
    return h;
  } catch (e) { throw locate(e); }
}

export function locate(e: unknown): DoctrineError {
  if (e instanceof DoctrineError && e.line) return e;
  const err = e as Error;
  const m = /<anonymous>:(\d+):(\d+)/.exec(err?.stack ?? '');
  const msg = err instanceof RangeError ? 'Too much recursion.' : err?.message ?? String(e);
  return new DoctrineError(msg, m ? Math.max(1, Number(m[1]) - 2) : 0, m ? Number(m[2]) : 0);
}

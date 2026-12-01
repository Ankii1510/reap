import { parse } from 'acorn';

/**
 * Rewrites uses of Node.js APIs that newer Node versions removed or deprecated into equivalent code.
 * It parses the source, changes only the exact ranges it understands, and refuses anything unclear.
 * It never runs the code it reads.
 *
 * Covered (found by comparing the real API of Node 16, 22 and 24):
 *   util.isBoolean, isNull, isNullOrUndefined, isNumber, isString, isSymbol, isUndefined, isFunction,
 *   isObject, isPrimitive, isRegExp, isDate, isError, isBuffer  (also through require('sys'))
 *   fs.F_OK, fs.R_OK, fs.W_OK, fs.X_OK  (deprecated in Node 24 with warning DEP0176, undefined in Node 25)
 */

export interface TransformResult {
  code: string;
  /** Number of replacements per rule, for example `util.isString: 3`. */
  changes: Record<string, number>;
  /** Set when the file was left alone, with the reason. */
  skipped?: string;
}

interface N {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}
const isNode = (v: unknown): v is N => v !== null && typeof v === 'object' && typeof (v as N).type === 'string';

type Cls = 'call' | 'eq' | 'and' | 'or';
interface IsRule {
  cls: Cls;
  /** The argument text appears more than once, so it must be free of side effects. */
  dup: boolean;
  build: (a: string) => string;
}

const TYPES = "require('util').types";
const IS_RULES: Record<string, IsRule> = {
  isBoolean: { cls: 'eq', dup: false, build: (a) => `typeof ${a} === 'boolean'` },
  isNull: { cls: 'eq', dup: false, build: (a) => `${a} === null` },
  isNullOrUndefined: { cls: 'eq', dup: false, build: (a) => `${a} == null` },
  isNumber: { cls: 'eq', dup: false, build: (a) => `typeof ${a} === 'number'` },
  isString: { cls: 'eq', dup: false, build: (a) => `typeof ${a} === 'string'` },
  isSymbol: { cls: 'eq', dup: false, build: (a) => `typeof ${a} === 'symbol'` },
  isUndefined: { cls: 'eq', dup: false, build: (a) => `${a} === void 0` },
  isFunction: { cls: 'eq', dup: false, build: (a) => `typeof ${a} === 'function'` },
  isObject: { cls: 'and', dup: true, build: (a) => `${a} !== null && typeof ${a} === 'object'` },
  isPrimitive: { cls: 'or', dup: true, build: (a) => `${a} === null || (typeof ${a} !== 'object' && typeof ${a} !== 'function')` },
  // Same as Node 22's util.isError. A differential test against real Node 22 keeps this honest.
  isError: { cls: 'or', dup: true, build: (a) => `Object.prototype.toString.call(${a}) === '[object Error]' || ${a} instanceof Error` },
  isRegExp: { cls: 'call', dup: false, build: (a) => `${TYPES}.isRegExp(${a})` },
  isDate: { cls: 'call', dup: false, build: (a) => `${TYPES}.isDate(${a})` },
  isBuffer: { cls: 'call', dup: false, build: (a) => `Buffer.isBuffer(${a})` },
};
const FS_CONSTANTS = new Set(['F_OK', 'R_OK', 'W_OK', 'X_OK']);

type Target = 'util' | 'fs';
const MODULE_TARGET: Record<string, Target> = { util: 'util', 'node:util': 'util', sys: 'util', fs: 'fs', 'node:fs': 'fs' };

/** Operand types that can sit after `typeof`, before `===`, and so on without extra parentheses. */
const TIGHT = new Set([
  'Identifier', 'MemberExpression', 'CallExpression', 'Literal', 'ThisExpression', 'ParenthesizedExpression',
  'TemplateLiteral', 'ArrayExpression', 'NewExpression', 'UnaryExpression', 'UpdateExpression',
]);

function children(n: N): N[] {
  const out: N[] = [];
  for (const k of Object.keys(n)) {
    if (k === 'type' || k === 'start' || k === 'end') continue;
    const v = n[k];
    if (Array.isArray(v)) {
      for (const c of v) if (isNode(c)) out.push(c);
    } else if (isNode(v)) out.push(v);
  }
  return out;
}

interface Visit {
  node: N;
  parent: N | null;
  /** Property of the parent that holds this node, for example `test` or `arguments`. */
  key: string | null;
}

function walk(root: N): Visit[] {
  const out: Visit[] = [];
  const stack: Visit[] = [{ node: root, parent: null, key: null }];
  while (stack.length > 0) {
    const v = stack.pop() as Visit;
    out.push(v);
    for (const k of Object.keys(v.node)) {
      if (k === 'type' || k === 'start' || k === 'end') continue;
      const val = v.node[k];
      if (Array.isArray(val)) {
        for (const c of val) if (isNode(c)) stack.push({ node: c, parent: v.node, key: k });
      } else if (isNode(val)) stack.push({ node: val, parent: v.node, key: k });
    }
  }
  return out;
}

function patternNames(p: unknown): string[] {
  if (!isNode(p)) return [];
  switch (p.type) {
    case 'Identifier': return [p.name as string];
    case 'ObjectPattern': return (p.properties as N[]).flatMap((x) => patternNames(x.type === 'Property' ? x.value : x.argument));
    case 'ArrayPattern': return (p.elements as unknown[]).flatMap(patternNames);
    case 'AssignmentPattern': return patternNames(p.left);
    case 'RestElement': return patternNames(p.argument);
    default: return [];
  }
}

function requireTarget(n: unknown): Target | null {
  if (!isNode(n) || n.type !== 'CallExpression') return null;
  const callee = n.callee as N;
  const args = n.arguments as N[];
  if (callee.type !== 'Identifier' || callee.name !== 'require' || args.length !== 1) return null;
  const a = args[0] as N;
  if (a.type !== 'Literal' || typeof a.value !== 'string') return null;
  return MODULE_TARGET[a.value] ?? null;
}

const memberProp = (m: N): string | null => {
  if (m.type !== 'MemberExpression' || m.computed) return null;
  const p = m.property as N;
  return p.type === 'Identifier' ? (p.name as string) : null;
};

/** An expression that is safe to evaluate more than once. */
function isSimple(n: N): boolean {
  switch (n.type) {
    case 'Identifier': case 'ThisExpression': case 'Literal': return true;
    case 'ParenthesizedExpression': return isSimple(n.expression as N);
    case 'MemberExpression':
      return isSimple(n.object as N) && (n.computed ? isSimple(n.property as N) : true);
    default: return false;
  }
}

/** True when the replacement can stand in this position without surrounding parentheses. */
function safeInParent(cls: Cls, parent: N | null, key: string | null): boolean {
  if (cls === 'call') return true;
  if (!parent) return true;
  switch (parent.type) {
    case 'ExpressionStatement': case 'ReturnStatement': case 'ThrowStatement': case 'ArrayExpression':
    case 'TemplateLiteral': case 'ConditionalExpression': case 'SequenceExpression': case 'ParenthesizedExpression':
    case 'SpreadElement':
      return true;
    case 'IfStatement': case 'WhileStatement': case 'DoWhileStatement': case 'ForStatement':
      return key === 'test';
    case 'VariableDeclarator': return key === 'init';
    case 'AssignmentExpression': return key === 'right';
    case 'Property': return key === 'value';
    case 'CallExpression': case 'NewExpression': return key === 'arguments';
    case 'ArrowFunctionExpression': return key === 'body';
    case 'LogicalExpression': {
      const op = parent.operator as string;
      if (cls === 'eq') return true;
      if (cls === 'and') return op === '&&' || op === '||';
      return op === '||';
    }
    default: return false;
  }
}

interface Edit {
  start: number;
  end: number;
  text: string;
  rule: string;
}

interface Decl {
  kind: 'require' | 'bare' | 'other';
  target?: Target;
}

/** One pass: finds replacements in `src`. Returns an empty list when nothing applies. */
function findEdits(src: string, ast: N): Edit[] {
  const visits = walk(ast);

  // --- declarations and assignments, to know which names really mean the core modules ---
  const decls = new Map<string, Decl[]>();
  const addDecl = (name: string, d: Decl): void => {
    const list = decls.get(name);
    if (list) list.push(d);
    else decls.set(name, [d]);
  };
  const assigns = new Map<string, (Target | 'other')[]>();
  const localFns = new Map<string, { prop: string; target: Target }>();

  for (const { node: n } of visits) {
    switch (n.type) {
      case 'VariableDeclarator': {
        const id = n.id as N;
        const init = n.init as N | null;
        if (id.type === 'Identifier') {
          const t = requireTarget(init);
          if (t) addDecl(id.name as string, { kind: 'require', target: t });
          else if (init === null) addDecl(id.name as string, { kind: 'bare' });
          else if (isNode(init) && init.type === 'MemberExpression') {
            const t2 = requireTarget(init.object);
            const prop = memberProp(init);
            if (t2 && prop) {
              localFns.set(id.name as string, { prop, target: t2 });
              addDecl(id.name as string, { kind: 'other' });
            } else addDecl(id.name as string, { kind: 'other' });
          } else addDecl(id.name as string, { kind: 'other' });
        } else if (id.type === 'ObjectPattern' && requireTarget(init)) {
          const t = requireTarget(init) as Target;
          for (const prop of id.properties as N[]) {
            if (prop.type !== 'Property' || prop.computed) {
              for (const name of patternNames(prop.type === 'Property' ? prop.value : prop.argument)) addDecl(name, { kind: 'other' });
              continue;
            }
            const key = prop.key as N;
            const value = prop.value as N;
            if (key.type === 'Identifier' && value.type === 'Identifier') {
              localFns.set(value.name as string, { prop: key.name as string, target: t });
              addDecl(value.name as string, { kind: 'other' });
            } else for (const name of patternNames(value)) addDecl(name, { kind: 'other' });
          }
        } else for (const name of patternNames(id)) addDecl(name, { kind: 'other' });
        break;
      }
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': {
        if (isNode(n.id)) addDecl(n.id.name as string, { kind: 'other' });
        for (const p of n.params as N[]) for (const name of patternNames(p)) addDecl(name, { kind: 'other' });
        break;
      }
      case 'ClassDeclaration': case 'ClassExpression':
        if (isNode(n.id)) addDecl(n.id.name as string, { kind: 'other' });
        break;
      case 'CatchClause':
        for (const name of patternNames(n.param)) addDecl(name, { kind: 'other' });
        break;
      case 'ImportDeclaration':
        for (const s of n.specifiers as N[]) addDecl((s.local as N).name as string, { kind: 'other' });
        break;
      case 'AssignmentExpression': {
        const left = n.left as N;
        if (left.type === 'Identifier') {
          const list = assigns.get(left.name as string) ?? [];
          list.push(requireTarget(n.right) ?? 'other');
          assigns.set(left.name as string, list);
        }
        break;
      }
      case 'UpdateExpression': {
        const a = n.argument as N;
        if (a.type === 'Identifier') assigns.set(a.name as string, [...(assigns.get(a.name as string) ?? []), 'other']);
        break;
      }
      default: break;
    }
  }

  // If the file defines its own `require` or `Buffer` or `Object`, its meaning is unclear. Leave it alone.
  for (const reserved of ['require', 'Buffer', 'Object', 'Error', 'undefined']) {
    if (decls.has(reserved) || assigns.has(reserved)) return [];
  }

  /** The core module a plain name stands for, or null when the name is reused for anything else. */
  const namespaceTarget = (name: string): Target | null => {
    const d = decls.get(name) ?? [];
    const a = assigns.get(name) ?? [];
    const targets = new Set<Target>();
    for (const x of d) {
      if (x.kind === 'other') return null;
      if (x.kind === 'require') targets.add(x.target as Target);
    }
    for (const x of a) {
      if (x === 'other') return null;
      targets.add(x);
    }
    return targets.size === 1 ? ([...targets][0] as Target) : null;
  };
  const localTarget = (name: string): { prop: string; target: Target } | null => {
    const l = localFns.get(name);
    if (!l) return null;
    if ((decls.get(name) ?? []).length !== 1 || (assigns.get(name) ?? []).length > 0) return null;
    return l;
  };
  const targetOfObject = (obj: N): Target | null => {
    if (obj.type === 'Identifier') return namespaceTarget(obj.name as string);
    return requireTarget(obj);
  };

  // Names whose members are assigned somewhere (for example `util.isString = ...`) are patched by the code itself.
  const patched = new Set<string>();
  for (const { node: n } of visits) {
    if (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression') {
      const target = (n.type === 'AssignmentExpression' ? n.left : n.argument) as N;
      if (target.type === 'MemberExpression' && (target.object as N).type === 'Identifier') patched.add((target.object as N).name as string);
    }
    if (n.type === 'UnaryExpression' && n.operator === 'delete') {
      const a = n.argument as N;
      if (a.type === 'MemberExpression' && (a.object as N).type === 'Identifier') patched.add((a.object as N).name as string);
    }
  }

  const edits: Edit[] = [];

  const argText = (arg: N): string => {
    const t = src.slice(arg.start, arg.end);
    return TIGHT.has(arg.type) ? t : `(${t})`;
  };

  const replaceCall = (v: Visit, call: N, name: string): void => {
    const rule = IS_RULES[name];
    const args = call.arguments as N[];
    if (!rule || args.length !== 1 || (args[0] as N).type === 'SpreadElement') return;
    const arg = args[0] as N;
    if (rule.dup && !isSimple(arg)) return;
    const body = rule.build(argText(arg));
    const text = safeInParent(rule.cls, v.parent, v.key) ? body : `(${body})`;
    edits.push({ start: call.start, end: call.end, text, rule: `util.${name}` });
  };

  for (const v of visits) {
    const n = v.node;

    if (n.type === 'CallExpression') {
      const callee = n.callee as N;
      if (callee.type === 'MemberExpression') {
        const prop = memberProp(callee);
        const obj = callee.object as N;
        if (prop && IS_RULES[prop] && targetOfObject(obj) === 'util') {
          if (obj.type === 'Identifier' && patched.has(obj.name as string)) continue;
          replaceCall(v, n, prop);
        }
      } else if (callee.type === 'Identifier') {
        const l = localTarget(callee.name as string);
        if (l && l.target === 'util' && IS_RULES[l.prop]) replaceCall(v, n, l.prop);
      }
    }

    if (n.type === 'MemberExpression') {
      const prop = memberProp(n);
      const obj = n.object as N;
      if (!prop) continue;
      const isAssignTarget =
        v.parent !== null &&
        ((v.parent.type === 'AssignmentExpression' && v.key === 'left') || v.parent.type === 'UpdateExpression' ||
          (v.parent.type === 'UnaryExpression' && v.parent.operator === 'delete'));
      if (isAssignTarget) continue;
      const target = targetOfObject(obj);

      if (target === 'fs' && FS_CONSTANTS.has(prop)) {
        if (obj.type === 'Identifier' && patched.has(obj.name as string)) continue;
        edits.push({ start: n.start, end: n.end, text: `${src.slice(obj.start, obj.end)}.constants.${prop}`, rule: `fs.${prop}` });
      }

      // A reference such as `list.filter(util.isString)`, not a call.
      const isCallee = v.parent !== null && v.parent.type === 'CallExpression' && v.key === 'callee';
      if (target === 'util' && IS_RULES[prop] && !isCallee) {
        if (obj.type === 'Identifier' && patched.has(obj.name as string)) continue;
        const rule = IS_RULES[prop] as IsRule;
        edits.push({ start: n.start, end: n.end, text: `(function (v) { return ${rule.build('v')}; })`, rule: `util.${prop}` });
      }
    }
  }
  return edits;
}

/** Keeps the outermost edit of any overlapping group. Inner ones are handled by the next pass. */
function selectEdits(edits: Edit[]): Edit[] {
  const sorted = [...edits].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Edit[] = [];
  let lastEnd = -1;
  for (const e of sorted) {
    if (e.start >= lastEnd) {
      out.push(e);
      lastEnd = e.end;
    }
  }
  return out;
}

function parseSource(src: string): N | null {
  for (const sourceType of ['script', 'module'] as const) {
    try {
      return parse(src, {
        ecmaVersion: 'latest', sourceType, allowHashBang: true, allowReturnOutsideFunction: true, preserveParens: true,
      }) as unknown as N;
    } catch {
      // try the next source type
    }
  }
  return null;
}

const MAX_PASSES = 6;

export function transformSource(source: string): TransformResult {
  const changes: Record<string, number> = {};
  let code = source;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const ast = parseSource(code);
    if (!ast) return pass === 0 ? { code: source, changes: {}, skipped: 'could not be parsed' } : { code: source, changes: {}, skipped: 'produced invalid code' };
    const edits = selectEdits(findEdits(code, ast));
    if (edits.length === 0) break;
    for (const e of edits.sort((a, b) => b.start - a.start)) {
      code = code.slice(0, e.start) + e.text + code.slice(e.end);
      changes[e.rule] = (changes[e.rule] ?? 0) + 1;
    }
  }
  if (code !== source && !parseSource(code)) return { code: source, changes: {}, skipped: 'produced invalid code' };
  return { code, changes };
}

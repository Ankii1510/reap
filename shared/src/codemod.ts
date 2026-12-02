import { parse as acornParse } from 'acorn';
import { parse as babelParse, type ParserPlugin } from '@babel/parser';

/**
 * Rewrites uses of Node.js APIs that newer Node versions removed or deprecated into equivalent code.
 * It parses the source, changes only the exact ranges it understands, and refuses anything unclear.
 * It never runs the code it reads.
 *
 * Covered (found by comparing the real API of Node 16, 22 and 24):
 *   util.isBoolean, isNull, isNullOrUndefined, isNumber, isString, isSymbol, isUndefined, isFunction,
 *   isObject, isPrimitive, isRegExp, isDate, isError, isBuffer  (also through require('sys'))
 *   fs.F_OK, fs.R_OK, fs.W_OK, fs.X_OK  (deprecated in Node 24 with warning DEP0176, undefined in Node 25)
 *
 * Reads plain JavaScript with acorn, and TypeScript, TSX and JSX with Babel's parser. Both `require` and ES
 * `import` (default, namespace and named, and `import x = require()`) are understood.
 */

export interface TransformOptions {
  /** Path of the file. Its ending decides which parser reads it (`.ts`, `.tsx`, `.jsx`, or plain JavaScript). */
  path?: string;
}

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
const isNode = (v: unknown): v is N => v !== null && typeof v === 'object' && typeof (v as N).type === 'string' && typeof (v as N).start === 'number';

/** A string literal node of either parser (`Literal` in acorn, `StringLiteral` in Babel). */
const isStr = (n: unknown): n is N & { value: string } => isNode(n) && typeof n.value === 'string' && (n.type === 'Literal' || n.type === 'StringLiteral');
const isPropertyNode = (n: N): boolean => n.type === 'Property' || n.type === 'ObjectProperty';

type Cls = 'call' | 'eq' | 'and' | 'or';
interface IsRule {
  cls: Cls;
  /** The argument text appears more than once, so it must be free of side effects. */
  dup: boolean;
  /** `types` is an expression that names `util.types` at the place of use. */
  build: (a: string, types: string) => string;
}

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
  isRegExp: { cls: 'call', dup: false, build: (a, types) => `${types}.isRegExp(${a})` },
  isDate: { cls: 'call', dup: false, build: (a, types) => `${types}.isDate(${a})` },
  isBuffer: { cls: 'call', dup: false, build: (a) => `Buffer.isBuffer(${a})` },
};
/** The type each helper narrows to in the Node.js type definitions. A rewrite in TypeScript must narrow the same way, or code after it stops compiling. */
const GUARD: Record<string, string> = {
  isBoolean: 'boolean', isNull: 'null', isNullOrUndefined: 'null | undefined', isNumber: 'number', isString: 'string', isSymbol: 'symbol',
  isUndefined: 'undefined', isRegExp: 'RegExp', isDate: 'Date', isError: 'Error', isBuffer: 'Buffer',
};

/**
 * The rule for a helper. `util.isError(x)` narrows `x` to `Error`, but a plain boolean expression does not, so in
 * TypeScript it becomes a call of a small function with a type predicate. That also means `x` appears once.
 */
function ruleFor(name: string, ts: boolean): IsRule | undefined {
  const rule = IS_RULES[name];
  if (rule && ts && name === 'isError') {
    return { cls: 'call', dup: false, build: (a) => `((v: unknown): v is Error => Object.prototype.toString.call(v) === '[object Error]' || v instanceof Error)(${a})` };
  }
  return rule;
}

/** A bare reference such as `list.filter(util.isString)` becomes a small function; in TypeScript it keeps the type predicate. */
function bareFunction(name: string, rule: IsRule, types: string, ts: boolean): string {
  if (!ts) return `(function (v) { return ${rule.build('v', types)}; })`;
  const guard = GUARD[name];
  return `((v: unknown)${guard ? `: v is ${guard}` : ''} => ${rule.build('v', types)})`;
}

const FS_CONSTANTS = new Set(['F_OK', 'R_OK', 'W_OK', 'X_OK']);

type Target = 'util' | 'fs';
const MODULE_TARGET: Record<string, Target> = { util: 'util', 'node:util': 'util', sys: 'util', fs: 'fs', 'node:fs': 'fs' };

/** The name that `import { types as utilTypes }` gets when a file has no other way to reach `util.types`. */
const TYPES_IMPORT_NAME = 'utilTypes';
/** The same for `import { constants as fsConstants } from 'fs'`, which replaces a bare `F_OK`. */
const FS_CONSTANTS_IMPORT_NAME = 'fsConstants';

/** Operand types that can sit after `typeof`, before `===`, and so on without extra parentheses. */
const TIGHT = new Set([
  'Identifier', 'MemberExpression', 'CallExpression', 'Literal', 'ThisExpression', 'ParenthesizedExpression',
  'TemplateLiteral', 'ArrayExpression', 'NewExpression', 'UnaryExpression', 'UpdateExpression',
  'StringLiteral', 'NumericLiteral', 'BooleanLiteral', 'NullLiteral', 'RegExpLiteral', 'BigIntLiteral', 'TSNonNullExpression',
]);

const SKIP_KEYS = new Set(['type', 'start', 'end', 'loc', 'extra', 'range', 'leadingComments', 'trailingComments', 'innerComments', 'comments', 'tokens', 'errors']);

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
      if (SKIP_KEYS.has(k)) continue;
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
    case 'ObjectPattern': return (p.properties as N[]).flatMap((x) => patternNames(isPropertyNode(x) ? x.value : x.argument));
    case 'ArrayPattern': return (p.elements as unknown[]).flatMap(patternNames);
    case 'AssignmentPattern': return patternNames(p.left);
    case 'RestElement': return patternNames(p.argument);
    case 'TSParameterProperty': return patternNames(p.parameter);
    default: return [];
  }
}

function requireTarget(n: unknown): Target | null {
  if (!isNode(n) || n.type !== 'CallExpression') return null;
  const callee = n.callee as N;
  const args = n.arguments as N[];
  if (callee.type !== 'Identifier' || callee.name !== 'require' || args.length !== 1) return null;
  const a = args[0];
  return isStr(a) ? (MODULE_TARGET[a.value] ?? null) : null;
}

const memberProp = (m: N): string | null => {
  if (m.type !== 'MemberExpression' || m.computed) return null;
  const p = m.property as N;
  return p.type === 'Identifier' ? (p.name as string) : null;
};

/** An expression that is safe to evaluate more than once. */
function isSimple(n: N): boolean {
  switch (n.type) {
    case 'Identifier': case 'ThisExpression': case 'Literal': case 'StringLiteral': case 'NumericLiteral': case 'BooleanLiteral': case 'NullLiteral':
      return true;
    case 'ParenthesizedExpression': case 'TSNonNullExpression':
      return isSimple(n.expression as N);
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
    case 'Property': case 'ObjectProperty': return key === 'value';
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
  /** The name of the `util` or `fs` binding that this edit stopped using, so that an import that is now unused can go. */
  binding?: string;
}

interface Decl {
  kind: 'require' | 'bare' | 'other';
  target?: Target;
}

interface LocalFn {
  prop: string;
  target: Target;
  /** How the function got into this file. */
  origin: 'require' | 'import';
  /** The module text of the import, such as `node:util`. */
  spec: string;
}

/** One pass: finds replacements in `src`. Returns an empty list when nothing applies. */
function findEdits(src: string, ast: N, ts: boolean): Edit[] {
  const visits = walk(ast);

  // --- declarations and assignments, to know which names really mean the core modules ---
  const decls = new Map<string, Decl[]>();
  const addDecl = (name: string, d: Decl): void => {
    const list = decls.get(name);
    if (list) list.push(d);
    else decls.set(name, [d]);
  };
  const assigns = new Map<string, (Target | 'other')[]>();
  /** Names written in a destructuring pattern are declarations, never uses. */
  const patternValues = new Set<N>();
  const localFns = new Map<string, LocalFn>();
  const moduleOf = (lit: unknown): { target: Target; spec: string } | null => (isStr(lit) && MODULE_TARGET[lit.value] ? { target: MODULE_TARGET[lit.value] as Target, spec: lit.value } : null);
  const requireSpec = (n: unknown): string => {
    const arg = (n as N).arguments as N[];
    return (arg[0] as N & { value: string }).value;
  };

  for (const { node: n } of visits) {
    switch (n.type) {
      case 'VariableDeclarator': {
        const id = n.id as N;
        const init = n.init as N | null;
        if (id.type === 'Identifier') {
          const t = requireTarget(init);
          if (t) addDecl(id.name as string, { kind: 'require', target: t });
          else if (init === null || init === undefined) addDecl(id.name as string, { kind: 'bare' });
          else if (isNode(init) && init.type === 'MemberExpression') {
            const t2 = requireTarget(init.object);
            const prop = memberProp(init);
            if (t2 && prop) {
              localFns.set(id.name as string, { prop, target: t2, origin: 'require', spec: requireSpec(init.object) });
              addDecl(id.name as string, { kind: 'other' });
            } else addDecl(id.name as string, { kind: 'other' });
          } else addDecl(id.name as string, { kind: 'other' });
        } else if (id.type === 'ObjectPattern' && requireTarget(init)) {
          const t = requireTarget(init) as Target;
          for (const prop of id.properties as N[]) {
            if (!isPropertyNode(prop) || prop.computed) {
              for (const name of patternNames(isPropertyNode(prop) ? prop.value : prop.argument)) addDecl(name, { kind: 'other' });
              continue;
            }
            const key = prop.key as N;
            const value = prop.value as N;
            if (key.type === 'Identifier' && value.type === 'Identifier') {
              localFns.set(value.name as string, { prop: key.name as string, target: t, origin: 'require', spec: requireSpec(init) });
              addDecl(value.name as string, { kind: 'other' });
            } else for (const name of patternNames(value)) addDecl(name, { kind: 'other' });
          }
        } else for (const name of patternNames(id)) addDecl(name, { kind: 'other' });
        break;
      }
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression':
      case 'ClassMethod': case 'ClassPrivateMethod': case 'ObjectMethod': case 'TSDeclareMethod': case 'TSDeclareFunction': {
        if (isNode(n.id)) addDecl(n.id.name as string, { kind: 'other' });
        for (const p of (n.params as N[]) ?? []) for (const name of patternNames(p)) addDecl(name, { kind: 'other' });
        break;
      }
      case 'ClassDeclaration': case 'ClassExpression':
        if (isNode(n.id)) addDecl(n.id.name as string, { kind: 'other' });
        break;
      case 'ObjectPattern':
        for (const prop of n.properties as N[]) if (isPropertyNode(prop) && isNode(prop.value)) patternValues.add(prop.value);
        break;
      case 'CatchClause':
        for (const name of patternNames(n.param)) addDecl(name, { kind: 'other' });
        break;
      case 'ImportDeclaration': {
        const mod = moduleOf(n.source);
        const typeOnly = n.importKind === 'type' || n.importKind === 'typeof';
        for (const sp of n.specifiers as N[]) {
          const local = (sp.local as N).name as string;
          if (!mod || typeOnly || sp.importKind === 'type' || sp.importKind === 'typeof') {
            addDecl(local, { kind: 'other' });
          } else if (sp.type === 'ImportSpecifier') {
            const imported = sp.imported as N;
            const prop = (imported.type === 'Identifier' ? imported.name : imported.value) as string;
            localFns.set(local, { prop, target: mod.target, origin: 'import', spec: mod.spec });
            addDecl(local, { kind: 'other' });
          } else {
            // default import (`import util from 'util'`) or namespace import (`import * as util from 'util'`)
            addDecl(local, { kind: 'require', target: mod.target });
          }
        }
        break;
      }
      case 'TSImportEqualsDeclaration': {
        const ref = n.moduleReference as N | undefined;
        const mod = ref?.type === 'TSExternalModuleReference' && n.importKind !== 'type' ? moduleOf(ref.expression) : null;
        addDecl((n.id as N).name as string, mod ? { kind: 'require', target: mod.target } : { kind: 'other' });
        break;
      }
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
  const localTarget = (name: string): LocalFn | null => {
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

  const typesNameTaken = visits.some((v) => v.node.type === 'Identifier' && v.node.name === TYPES_IMPORT_NAME);
  const imports = (ast.body as N[]).filter((s) => s.type === 'ImportDeclaration');
  const fsNameTaken = visits.some((v) => v.node.type === 'Identifier' && v.node.name === FS_CONSTANTS_IMPORT_NAME);
  /** Imports that the edits need, by the local name they give. */
  const added = new Map<string, { imported: string; spec: string }>();

  const edits: Edit[] = [];

  const argText = (arg: N): string => {
    const t = src.slice(arg.start, arg.end);
    return TIGHT.has(arg.type) ? t : `(${t})`;
  };

  /** The expression that names `util.types` where `callee` is used, or null when this file has no safe way to reach it. */
  const typesFor = (callee: N): string | null => {
    if (callee.type === 'MemberExpression') {
      const obj = callee.object as N;
      return obj.type === 'Identifier' ? `${obj.name as string}.types` : `${src.slice(obj.start, obj.end)}.types`;
    }
    const l = localTarget(callee.name as string);
    if (!l) return null;
    if (l.origin === 'require') return `require(${JSON.stringify(l.spec).replace(/^"|"$/g, "'")}).types`;
    if (typesNameTaken || imports.length === 0) return null;
    added.set(TYPES_IMPORT_NAME, { imported: 'types', spec: l.spec === 'sys' ? 'util' : l.spec });
    return TYPES_IMPORT_NAME;
  };

  /** The expression that names `fs.constants` for a bare name such as `F_OK` that came from `fs`. */
  const fsConstantsFor = (l: LocalFn): string | null => {
    if (l.origin === 'require') return `require('${l.spec}').constants`;
    if (fsNameTaken || imports.length === 0) return null;
    added.set(FS_CONSTANTS_IMPORT_NAME, { imported: 'constants', spec: l.spec });
    return FS_CONSTANTS_IMPORT_NAME;
  };

  /** True when a bare name in this position is a plain use of its value, so that replacing it by an expression is safe. */
  const isValueUse = (parent: N | null, key: string | null): boolean => {
    if (!parent) return false;
    switch (parent.type) {
      case 'CallExpression': case 'NewExpression': return key === 'arguments';
      case 'ArrayExpression': return key === 'elements';
      case 'VariableDeclarator': return key === 'init';
      case 'AssignmentExpression': return key === 'right';
      case 'ReturnStatement': return key === 'argument';
      case 'ArrowFunctionExpression': return key === 'body';
      case 'ConditionalExpression': return key === 'consequent' || key === 'alternate';
      case 'LogicalExpression': return true;
      case 'Property': case 'ObjectProperty': return key === 'value' && parent.shorthand !== true;
      default: return false;
    }
  };

  const bindingOf = (callee: N): string | undefined => {
    if (callee.type === 'Identifier') return callee.name as string;
    const obj = callee.object as N;
    return obj.type === 'Identifier' ? (obj.name as string) : undefined;
  };

  const replaceCall = (v: Visit, call: N, name: string, callee: N): void => {
    const rule = ruleFor(name, ts);
    const args = call.arguments as N[];
    if (!rule || args.length !== 1 || (args[0] as N).type === 'SpreadElement') return;
    const arg = args[0] as N;
    if (rule.dup && !isSimple(arg)) return;
    const types = rule.cls === 'call' && (name === 'isRegExp' || name === 'isDate') ? typesFor(callee) : '';
    if (types === null) return;
    const body = rule.build(argText(arg), types);
    const text = safeInParent(rule.cls, v.parent, v.key) ? body : `(${body})`;
    edits.push({ start: call.start, end: call.end, text, rule: `util.${name}`, binding: bindingOf(callee) });
  };

  for (const v of visits) {
    const n = v.node;

    // A bare name from `import { isString } from 'util'` or `import { F_OK } from 'fs'` that is used as a value.
    if (n.type === 'Identifier' && !patternValues.has(n) && isValueUse(v.parent, v.key)) {
      const name = n.name as string;
      const l = localTarget(name);
      if (l && l.target === 'util' && IS_RULES[l.prop] && !patched.has(name)) {
        const types = l.prop === 'isRegExp' || l.prop === 'isDate' ? typesFor(n) : '';
        if (types !== null) edits.push({ start: n.start, end: n.end, text: bareFunction(l.prop, IS_RULES[l.prop] as IsRule, types, ts), rule: `util.${l.prop}`, binding: name });
      } else if (l && l.target === 'fs' && FS_CONSTANTS.has(l.prop) && !patched.has(name)) {
        const base = fsConstantsFor(l);
        if (base !== null) edits.push({ start: n.start, end: n.end, text: `${base}.${l.prop}`, rule: `fs.${l.prop}`, binding: name });
      }
    }

    if (n.type === 'CallExpression') {
      const callee = n.callee as N;
      if (callee.type === 'MemberExpression') {
        const prop = memberProp(callee);
        const obj = callee.object as N;
        if (prop && IS_RULES[prop] && targetOfObject(obj) === 'util') {
          if (obj.type === 'Identifier' && patched.has(obj.name as string)) continue;
          replaceCall(v, n, prop, callee);
        }
      } else if (callee.type === 'Identifier') {
        const l = localTarget(callee.name as string);
        if (l && l.target === 'util' && IS_RULES[l.prop]) replaceCall(v, n, l.prop, callee);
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
        edits.push({ start: n.start, end: n.end, text: `${src.slice(obj.start, obj.end)}.constants.${prop}`, rule: `fs.${prop}`, binding: obj.type === 'Identifier' ? (obj.name as string) : undefined });
      }

      // A reference such as `list.filter(util.isString)`, not a call.
      const isCallee = v.parent !== null && v.parent.type === 'CallExpression' && v.key === 'callee';
      if (target === 'util' && IS_RULES[prop] && !isCallee) {
        if (obj.type === 'Identifier' && patched.has(obj.name as string)) continue;
        const rule = IS_RULES[prop] as IsRule;
        const types = prop === 'isRegExp' || prop === 'isDate' ? typesFor(n) : '';
        if (types === null) continue;
        edits.push({ start: n.start, end: n.end, text: bareFunction(prop, rule, types, ts), rule: `util.${prop}`, binding: obj.type === 'Identifier' ? (obj.name as string) : undefined });
      }
    }
  }

  if (added.size > 0 && edits.length > 0) {
    const last = imports[imports.length - 1] as N;
    const lines = [...added].map(([local, { imported, spec }]) => `\nimport { ${imported} as ${local} } from '${spec}';`).join('');
    edits.push({ start: last.end, end: last.end, text: lines, rule: 'import' });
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

type Dialect = 'js' | 'ts' | 'tsx' | 'jsx';

function dialectOf(path: string | undefined): Dialect {
  if (!path) return 'js';
  if (/\.(ts|mts|cts)$/.test(path)) return 'ts';
  if (/\.tsx$/.test(path)) return 'tsx';
  if (/\.jsx$/.test(path)) return 'jsx';
  return 'js';
}

function parseWithAcorn(src: string): N | null {
  for (const sourceType of ['script', 'module'] as const) {
    try {
      return acornParse(src, {
        ecmaVersion: 'latest', sourceType, allowHashBang: true, allowReturnOutsideFunction: true, preserveParens: true,
      }) as unknown as N;
    } catch {
      // try the next source type
    }
  }
  return null;
}

function parseWithBabel(src: string, dialect: Exclude<Dialect, 'js'> | 'js'): N | null {
  const base: ParserPlugin[] = dialect === 'ts' ? ['typescript'] : dialect === 'tsx' ? ['typescript', 'jsx'] : ['jsx'];
  // Decorators (Angular, Nest) are tried first. Plain files without them parse under either set.
  for (const plugins of [[...base, 'decorators-legacy'], base] as ParserPlugin[][]) {
    try {
      return babelParse(src, {
        sourceType: 'unambiguous',
        plugins,
        createParenthesizedExpressions: true,
        allowReturnOutsideFunction: true,
        allowAwaitOutsideFunction: true,
        errorRecovery: false,
      }).program as unknown as N;
    } catch {
      // try the next plugin set
    }
  }
  return null;
}

/** Plain JavaScript goes to acorn, and to Babel (with JSX) only when acorn cannot read it, as with React code in `.js` files. */
function parseSource(src: string, dialect: Dialect): N | null {
  if (dialect === 'js') return parseWithAcorn(src) ?? parseWithBabel(src, 'jsx');
  return parseWithBabel(src, dialect);
}

/**
 * Removes imports of `util`, `fs` or `sys` that this rewrite left without any use. A whole import line goes only when
 * every name in it was one we stopped using. In a mixed line such as `import { isString, inspect } from 'util'`, only
 * the unused names that we touched go, because a name that the module no longer exports makes the import fail in
 * newer Node versions. A name that appears anywhere else in the file keeps its import.
 */
function pruneImports(code: string, dialect: Dialect, touched: ReadonlySet<string>): string {
  if (touched.size === 0) return code;
  const ast = parseSource(code, dialect);
  if (!ast) return code;
  interface Candidate { start: number; end: number; node: N; names: string[] }
  const candidates: Candidate[] = [];
  for (const s of ast.body as N[]) {
    if (s.type === 'ImportDeclaration' && isStr(s.source) && MODULE_TARGET[s.source.value] && s.importKind !== 'type' && s.importKind !== 'typeof') {
      const names = (s.specifiers as N[]).map((sp) => (sp.local as N).name as string);
      if (names.length > 0 && names.some((x) => touched.has(x))) candidates.push({ start: s.start, end: s.end, node: s, names });
    } else if (s.type === 'TSImportEqualsDeclaration' && s.importKind !== 'type') {
      const ref = s.moduleReference as N | undefined;
      const name = (s.id as N).name as string;
      if (ref?.type === 'TSExternalModuleReference' && isStr(ref.expression) && MODULE_TARGET[ref.expression.value] && touched.has(name)) candidates.push({ start: s.start, end: s.end, node: s, names: [name] });
    }
  }
  if (candidates.length === 0) return code;
  const used = new Set<string>();
  for (const { node, parent, key } of walk(ast)) {
    if ((node.type !== 'Identifier' && node.type !== 'JSXIdentifier') || typeof node.name !== 'string') continue;
    if (candidates.some((c) => node.start >= c.start && node.end <= c.end)) continue;
    // `a.F_OK` and `{ F_OK: 1 }` use the word, not the variable.
    if (parent && parent.type === 'MemberExpression' && key === 'property' && parent.computed !== true) continue;
    if (parent && (parent.type === 'Property' || parent.type === 'ObjectProperty') && key === 'key' && parent.computed !== true && parent.shorthand !== true) continue;
    used.add(node.name);
  }
  const cuts: { start: number; end: number; text: string }[] = [];
  for (const c of candidates) {
    const specs = c.node.type === 'ImportDeclaration' ? (c.node.specifiers as N[]) : [];
    const dead = (sp: N): boolean => touched.has((sp.local as N).name as string) && !used.has((sp.local as N).name as string);
    if (c.names.every((nm) => touched.has(nm) && !used.has(nm))) {
      let end = c.end;
      if (code[end] === '\r') end++;
      if (code[end] === '\n') end++;
      cuts.push({ start: c.start, end, text: '' });
      continue;
    }
    // A partly used line: drop only the dead named specifiers.
    const named = specs.filter((sp) => sp.type === 'ImportSpecifier');
    const keep = named.filter((sp) => !dead(sp));
    if (named.length === 0 || keep.length === named.length) continue;
    const first = named[0] as N;
    const last = named[named.length - 1] as N;
    if (keep.length > 0) {
      const multiline = code.slice(first.start, last.end).includes('\n');
      cuts.push({ start: first.start, end: last.end, text: keep.map((sp) => code.slice(sp.start, sp.end)).join(multiline ? ',\n  ' : ', ') });
    } else {
      // Only a default or namespace import stays: remove `, { ... }`.
      const before = specs.filter((sp) => sp.type !== 'ImportSpecifier');
      if (before.length === 0) continue;
      const close = code.indexOf('}', last.end);
      if (close < 0) continue;
      cuts.push({ start: (before[before.length - 1] as N).end, end: close + 1, text: '' });
    }
  }
  let out = code;
  for (const c of cuts.sort((x, y) => y.start - x.start)) out = out.slice(0, c.start) + c.text + out.slice(c.end);
  return out;
}

const MAX_PASSES = 6;

export function transformSource(source: string, options: TransformOptions = {}): TransformResult {
  const dialect = dialectOf(options.path);
  const changes: Record<string, number> = {};
  const touched = new Set<string>();
  let code = source;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const ast = parseSource(code, dialect);
    if (!ast) return pass === 0 ? { code: source, changes: {}, skipped: 'could not be parsed' } : { code: source, changes: {}, skipped: 'produced invalid code' };
    const edits = selectEdits(findEdits(code, ast, dialect === 'ts' || dialect === 'tsx'));
    if (edits.length === 0) break;
    for (const e of edits.sort((a, b) => b.start - a.start)) {
      code = code.slice(0, e.start) + e.text + code.slice(e.end);
      if (e.rule !== 'import') changes[e.rule] = (changes[e.rule] ?? 0) + 1;
      if (e.binding) touched.add(e.binding);
    }
  }
  if (code !== source) {
    code = pruneImports(code, dialect, touched);
    if (!parseSource(code, dialect)) return { code: source, changes: {}, skipped: 'produced invalid code' };
  }
  return { code, changes };
}

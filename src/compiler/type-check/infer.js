// Inference for L035-type-check: the type of a term under an environment of variable types, the types of
// rules and functions read off their definitions, and one body's checks (builtin and function arguments
// against their declarations, unification match errors, refs that statically cannot resolve). Messages
// are OPA v1.23.0's: "<name>: invalid argument(s)", "match error", "undefined ref: <ref>".

import { catalogueEntry } from '../../core/catalogue.js';
import { CODES } from '../../core/errors.js';
import { refPathText } from '../../core/text.js';
import { typeName } from '../../core/value.js';
import { ANY, BOOLEAN, isAny, keysOf, orAll, orType, selectType, unifies, valuesOf } from './type-ops.js';

const err = (errors, message) => errors.push({ code: CODES.type, message });
const pathKey = (path) => JSON.stringify(path);

/** Every rule set of the tree, in tree order. */
export function ruleSetsOf(tree) {
  const out = [];
  const visit = (node) => {
    if (node.rules) out.push(node.rules);
    for (const child of node.children.values()) visit(child);
  };
  if (tree) visit(tree);
  return out;
}

function refText(term) {
  if (term.head.kind === 'Var' && term.head.name === 'data'
    && term.path.every((seg) => seg.kind === 'Scalar')) {
    return refPathText(term.path.map((seg) => seg.value));
  }
  return term.text;
}

function selectPath(type, segs, term, env, ctx) {
  let t = type;
  for (const seg of segs) {
    if (isAny(t)) return ANY;
    if (seg.kind === 'Scalar') {
      const v = typeof seg.value === 'object' && seg.value !== null ? Number(seg.value.text) : seg.value;
      const next = selectType(t, v);
      if (next === null && term.head.kind === 'Var') {
        err(ctx.errors, `undefined ref: ${refText(term)}`);
        return ANY;
      }
      t = next;
    } else {
      const v = valuesOf(t);
      if (v === null && term.head.kind === 'Var') {
        err(ctx.errors, `undefined ref: ${refText(term)}`);
        return ANY;
      }
      bindPattern(seg, keysOf(t) ?? ANY, env, ctx);
      t = v;
    }
  }
  return t;
}

function dataRefType(term, env, ctx) {
  const segs = term.path;
  const ground = [];
  for (const seg of segs) {
    if (seg.kind !== 'Scalar') break;
    ground.push(seg.value);
  }
  let best = null;
  for (const rs of ctx.ruleSets) {
    if (rs.path.length <= ground.length && rs.path.every((p, i) => p === ground[i])) {
      if (best === null || rs.path.length > best.path.length) best = rs;
    }
  }
  if (best === null) return ANY;
  const type = ctx.ruleTypes.get(pathKey(best.path)) ?? ANY;
  return selectPath(type, segs.slice(best.path.length), term, env, ctx);
}

function callType(term, env, ctx) {
  checkCall(term, env, ctx);
  const { target } = term;
  if (target === null) return ANY;
  if (target.kind === 'builtin') return catalogueEntry(target.name)?.decl.result ?? ANY;
  return ctx.fnTypes.get(pathKey(target.path))?.result ?? ANY;
}

function compositeType(term, env, ctx) {
  if (term.kind === 'ArrayTerm') {
    const item = (i) => (i.kind === 'Call' && i.target?.name === 'or' ? ANY : infer(i, env, ctx));
    return { kind: 'array', static: term.items.map(item), dynamic: null };
  }
  if (term.kind === 'SetTerm') return { kind: 'set', of: orAll(term.items.map((i) => infer(i, env, ctx))) };
  const fields = [];
  let dynamic = null;
  for (const [k, v] of term.entries) {
    const kt = infer(k, env, ctx);
    const vt = infer(v, env, ctx);
    if (k.kind === 'Scalar' && typeof k.value === 'string') fields.push({ key: k.value, value: vt });
    else dynamic = { key: kt, value: vt };
  }
  return { kind: 'object', static: fields, dynamic };
}

function comprType(term, env, ctx) {
  const inner = new Map(env);
  checkBody(term.body, inner, ctx);
  if (term.kind === 'ObjectCompr') {
    return { kind: 'object', static: null, dynamic: { key: infer(term.key, inner, ctx), value: infer(term.value, inner, ctx) } };
  }
  const elem = infer(term.term, inner, ctx);
  return term.kind === 'ArrayCompr' ? { kind: 'array', static: null, dynamic: elem } : { kind: 'set', of: elem };
}

function refType(term, env, ctx) {
  if (term.head.kind === 'Var' && term.head.name === 'data') return dataRefType(term, env, ctx);
  if (term.head.kind === 'Var' && term.head.name === 'input') return ANY;
  const head = term.head.kind === 'Var' ? (env.get(term.head.name) ?? ANY) : infer(term.head, env, ctx);
  return selectPath(head, term.path, term, env, ctx);
}

/** The type of `term` under `env` (a Map of variable types); nested calls and refs are checked. */
export function infer(term, env, ctx) {
  switch (term.kind) {
    case 'Scalar': return { kind: typeName(term.value) };
    case 'Var': return env.get(term.name) ?? ANY;
    case 'ArrayTerm':
    case 'SetTerm':
    case 'ObjectTerm': return compositeType(term, env, ctx);
    case 'Ref': return refType(term, env, ctx);
    case 'Call': return callType(term, env, ctx);
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': return comprType(term, env, ctx);
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') infer(part, env, ctx);
      return { kind: 'string' };
    default: return ANY;
  }
}

/** Binds the variables of pattern `term` at type `type` in `env`; false when they cannot match. */
export function bindPattern(term, type, env, ctx) {
  if (term.kind === 'Var') {
    const have = env.get(term.name);
    if (have !== undefined && !isAny(have) && !unifies(have, type)) return false;
    env.set(term.name, have === undefined || isAny(have) ? type : orType(have, type));
    return true;
  }
  if (term.kind === 'ArrayTerm') {
    if (!unifies({ kind: 'array', static: term.items.map(() => ANY), dynamic: null }, type)
      && !isAny(type) && type.kind !== 'array') return false;
    return term.items.every((item, i) => bindPattern(item, selectType(type, i) ?? ANY, env, ctx));
  }
  if (term.kind === 'ObjectTerm') {
    return term.entries.every(([k, v]) => {
      const vt = k.kind === 'Scalar' ? (selectType(type, k.value) ?? ANY) : valuesOf(type) ?? ANY;
      return bindPattern(v, vt, env, ctx);
    });
  }
  if (term.kind === 'SetTerm') {
    return term.items.every((item) => bindPattern(item, valuesOf(type) ?? ANY, env, ctx));
  }
  const have = infer(term, env, ctx);
  return unifies(have, type);
}

function checkArgs(name, declArgs, result, args, env, ctx) {
  const want = result === null ? declArgs : [...declArgs, result];
  let bad = false;
  args.forEach((arg, i) => {
    if (i >= want.length) return;
    const have = infer(arg, env, ctx);
    if (!unifies(have, want[i])) bad = true;
    else if (arg.kind === 'Var' || i >= declArgs.length) bindPattern(arg, want[i], env, ctx);
  });
  if (bad) err(ctx.errors, `${name}: invalid argument(s)`);
}

function checkCall(term, env, ctx) {
  const { target } = term;
  if (target === null) {
    for (const arg of term.args) infer(arg, env, ctx);
    return;
  }
  if (target.kind === 'function') {
    const fn = ctx.fnTypes.get(pathKey(target.path));
    if (fn) checkArgs(refPathText(target.path), fn.args, fn.result, term.args, env, ctx);
    else for (const arg of term.args) infer(arg, env, ctx);
    return;
  }
  const entry = catalogueEntry(target.name);
  if (!entry) return;
  // `|` and `&` over refs are the seed's stubbed comprehension syntax, not set union yet.
  if ((target.name === 'or' || target.name === 'and')
    && term.args.some((a) => a.kind === 'Ref' || a.kind === 'Var')) {
    for (const arg of term.args) infer(arg, env, ctx);
    return;
  }
  checkArgs(target.name, entry.decl.args, entry.decl.result, term.args, env, ctx);
}

function checkEq(term, env, ctx, isAssign) {
  const [a, b] = term.args;
  const typeA = infer(a, env, ctx);
  const typeB = infer(b, env, ctx);
  const okA = bindPattern(a, typeB, env, ctx);
  const okB = bindPattern(b, typeA, env, ctx);
  if (!isAssign && (!unifies(typeA, typeB) || !okA || !okB)) err(ctx.errors, 'match error');
}

function checkMember(term, env, ctx) {
  const withKey = term.target.name === 'internal.member_3';
  const coll = infer(term.args[term.args.length - 1], env, ctx);
  const value = term.args[withKey ? 1 : 0];
  const valueType = infer(value, env, ctx);
  const values = valuesOf(coll);
  if (values !== null && !unifies(valueType, values)) err(ctx.errors, 'match error');
  else if (values !== null) bindPattern(value, values, env, ctx);
  if (withKey) {
    const keyType = infer(term.args[0], env, ctx);
    const keys = keysOf(coll);
    if (keys !== null && !unifies(keyType, keys)) err(ctx.errors, 'match error');
    else if (keys !== null) bindPattern(term.args[0], keys, env, ctx);
  }
}

function checkExpr(term, env, ctx) {
  if (term.kind !== 'Call') {
    infer(term, env, ctx);
    return;
  }
  const name = term.target?.kind === 'builtin' ? term.target.name : null;
  if (name === 'eq') checkEq(term, env, ctx, false);
  else if (name === 'assign') checkEq(term, env, ctx, true);
  else if (name === 'internal.member_2' || name === 'internal.member_3') checkMember(term, env, ctx);
  else checkCall(term, env, ctx);
}

/** Checks one body under `env`, binding variable types as it goes. */
export function checkBody(body, env, ctx) {
  for (const lit of body) {
    for (const mod of lit.with ?? []) infer(mod.value, env, ctx);
    if (lit.kind === 'Expr') checkExpr(lit.term, env, ctx);
    else if (lit.kind === 'Some') for (const v of lit.vars) if (!env.has(v.name)) env.set(v.name, ANY);
    else if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
      const domain = infer(lit.domain, env, ctx);
      const inner = lit.kind === 'Every' ? new Map(env) : env;
      if (lit.key) bindPattern(lit.key, keysOf(domain) ?? ANY, inner, ctx);
      bindPattern(lit.value, valuesOf(domain) ?? ANY, inner, ctx);
      if (lit.kind === 'Every') checkBody(lit.body, inner, ctx);
    } else if (lit.kind === 'And' || lit.kind === 'Or') {
      checkBody(lit.left, new Map(env), ctx);
      checkBody(lit.right, new Map(env), ctx);
    }
  }
}

function ruleEnv(rule, ctx) {
  const env = new Map();
  if (rule.args) for (const arg of rule.args) bindPattern(arg, ANY, env, ctx);
  checkBody(rule.body, env, ctx);
  return env;
}

function definitionType(rule, env, ctx) {
  const value = rule.value === null ? BOOLEAN : infer(rule.value, env, ctx);
  if (rule.kind === 'function') {
    return { args: rule.args.map((a) => infer(a, env, ctx)), result: value };
  }
  if (rule.kind === 'set') return { kind: 'set', of: rule.key ? infer(rule.key, env, ctx) : ANY };
  if (rule.kind === 'ref') return ANY;
  if (rule.kind === 'object') return { kind: 'object', static: null, dynamic: { key: ANY, value } };
  return value;
}

/**
 * The rule and function types of the program, by fixpoint over the definitions; body errors are
 * collected into `errors` once, on the last round.
 */
export function inferProgram(program, errors) {
  const ruleSets = ruleSetsOf(program.tree);
  const ctx = { ruleSets, ruleTypes: new Map(), fnTypes: new Map(), errors: [] };
  for (let round = 0; round < 4; round++) {
    ctx.errors = round === 3 ? errors : [];
    for (const rs of ruleSets) {
      const defs = [...rs.rules, ...(rs.default ? [rs.default] : [])];
      const types = defs.map((rule) => definitionType(rule, ruleEnv(rule, ctx), ctx));
      if (rs.kind === 'function') {
        const arity = defs[0]?.args?.length ?? 0;
        ctx.fnTypes.set(pathKey(rs.path), {
          args: Array.from({ length: arity }, (_, i) => orAll(types.map((t) => t.args[i] ?? ANY))),
          result: orAll(types.map((t) => t.result)),
        });
      } else if (types.length > 0) {
        ctx.ruleTypes.set(pathKey(rs.path), orAll(types));
      }
    }
  }
  return ctx;
}

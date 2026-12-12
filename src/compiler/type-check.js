// L035-type-check: The type checker (DESIGN.md "Compile stages"): the `functions` stage reports every
// call of an undefined function, and the `types` stage checks every body against the catalogue's builtin
// declarations and the rules' inferred types, both as rego_type_error in OPA v1.23.0's words
// ("undefined function %v", "<name>: invalid argument(s)", "match error", "undefined ref: <ref>").
// Inference lives in ./type-check/infer.js over ./type-check/type-ops.js.

import { walk } from '../core/ast-walk.js';
import { catalogueEntry } from '../core/catalogue.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { refPathText } from '../core/text.js';
import { checkBody, inferProgram, ruleSetsOf } from './type-check/infer.js';

function dottedName(fn) {
  if (fn.kind !== 'Ref' || fn.head.kind !== 'Var') return null;
  const parts = [fn.head.name];
  for (const seg of fn.path) {
    if (seg.kind !== 'Scalar' || typeof seg.value !== 'string') return null;
    parts.push(seg.value);
  }
  return parts.join('.');
}

function localNames(program) {
  const names = new Set();
  walk([...program.modules, { kind: 'Query', body: program.query }], (node) => {
    if (node.kind === 'Var') names.add(node.name);
  });
  return names;
}

function arityOf(term, program) {
  const { target } = term;
  if (target.kind === 'builtin') return catalogueEntry(target.name)?.arity ?? -1;
  const rs = ruleSetsOf(program.tree).find((r) => JSON.stringify(r.path) === JSON.stringify(target.path));
  return rs?.rules[0]?.args?.length ?? rs?.default?.args?.length ?? -1;
}

function checkCallTarget(term, program, locals, errors) {
  const { target } = term;
  if (target === null) {
    if (term.fn.kind === 'Ref' && term.fn.head.kind === 'Var' && locals.has(term.fn.head.name)
      && term.fn.path.length === 0) return;
    const name = dottedName(term.fn);
    if (name !== null) errors.push({ code: CODES.type, message: `undefined function ${name}` });
    return;
  }
  const arity = arityOf(term, program);
  if (arity < 0 || term.args.length === arity || term.args.length === arity + 1) return;
  if (target.kind === 'builtin') {
    errors.push({ code: CODES.type, message: `${target.name}: arity mismatch` });
  } else {
    const got = term.args.length;
    errors.push({
      code: CODES.type,
      message: `function ${refPathText(target.path)} has arity ${arity}, got ${got} argument${got === 1 ? '' : 's'}`,
    });
  }
}

/** checkFunctions(program): the `functions` stage: every call of an undefined function reported. */
export function checkFunctions(program) {
  const errors = [];
  const locals = localNames(program);
  walk([...program.modules, { kind: 'Query', body: program.query }], (node) => {
    if (node.kind === 'Call') checkCallTarget(node, program, locals, errors);
  });
  if (errors.length > 0) throw compileErrors(errors);
}

/** checkTypes(program): the `types` stage: every body type-checked. */
export function checkTypes(program) {
  const errors = [];
  const ctx = inferProgram(program, errors);
  ctx.errors = errors;
  checkBody(program.query, new Map(), ctx);
  const seen = new Set();
  const unique = errors.filter((e) => {
    const key = `${e.code}:${e.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (unique.length > 0) throw compileErrors(unique);
}

defineStage('functions', checkFunctions);
defineStage('types', checkTypes);

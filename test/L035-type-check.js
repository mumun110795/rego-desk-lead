// L035-type-check: the type checker (DESIGN.md "Compile stages"): undefined functions, builtin and
// function arguments against their declarations, unification match errors, refs that cannot resolve.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const typeError = (message) => (err) => err.code === 'rego_type_error' && err.message === message;

test('a call of an undefined function is reported by name', () => {
  assert.throws(() => run([], 'x := nosuchfn(1)'), typeError('undefined function nosuchfn'));
  assert.throws(() => run([], 'x := http.send(1)'), typeError('undefined function http.send'));
  assert.throws(
    () => run(['package test\np := nosuchfn(1)'], 'x := data.test.p'),
    typeError('undefined function nosuchfn'),
  );
});

test('builtin arguments are checked against the catalogue declaration', () => {
  assert.throws(() => run([], 'x := count(1)'), typeError('count: invalid argument(s)'));
  assert.throws(() => run([], 'count([1], "x")'), typeError('count: invalid argument(s)'));
  assert.throws(() => run([], 'x := sum([1, "a"])'), typeError('sum: invalid argument(s)'));
  assert.throws(() => run([], 'x := 1; y := x + "a"'), typeError('plus: invalid argument(s)'));
  assert.match(run([], 'x := count([1, 2])'), /"x":2/);
  assert.match(run([], 'x := count("abc")'), /"x":3/);
});

test('unification of incompatible types is a match error', () => {
  assert.throws(() => run([], 'x = 1; x = "a"'), typeError('match error'));
  assert.throws(() => run([], '[x, 2] = [1, "a"]'), typeError('match error'));
  assert.match(run([], 'x = 1; x = 1'), /"x":1/);
});

test('function arguments are checked against the inferred definition', () => {
  const modules = ['package test\nf(x) := x + 1'];
  assert.throws(() => run(modules, 'x := data.test.f("a")'), typeError('data.test.f: invalid argument(s)'));
  assert.match(run(modules, 'x := data.test.f(1)'), /"x":2/);
});

test('a ref into a rule value that statically cannot resolve is an undefined ref', () => {
  const modules = ['package test\np := {"a": 1}'];
  assert.throws(() => run(modules, 'x := data.test.p.b'), typeError('undefined ref: data.test.p.b'));
  assert.match(run(modules, 'x := data.test.p.a'), /"x":1/);
  assert.match(run([], 'x := input.a.b', { input: '{"a":{"b":7}}' }), /"x":7/);
});

test('valid programs keep evaluating', () => {
  const modules = ['package test\np contains x if { arr = [[1, 2], [1, null], [2, 2]]; arr[_] = [x, 2] }'];
  assert.match(run(modules, 'data.test.p = x'), /"x":\[1,2\]/);
  assert.match(run([], 'y := [1, "a"]; x := y[0] + 1'), /"x":2/);
});

// Examples-equivalent case table: no public examples file exists for L035, so each row is a
// desk-shaped case {modules, query, expect} whose expected record is the exact rego_type_error
// code and OPA v1.23.0 message (or a valid result that must keep evaluating). The same rows are
// run through the official runner (tools/run.mjs) as a local cases directory at deposit time.
const CASES = [
  { id: 'L035-type-check.local1', modules: [], query: 'x := nosuchfn(1)', expect: 'undefined function nosuchfn' },
  { id: 'L035-type-check.local2', modules: [], query: 'x := http.send(1)', expect: 'undefined function http.send' },
  { id: 'L035-type-check.local3', modules: ['package test\np := nosuch(1)'], query: 'x := data.test.p', expect: 'undefined function nosuch' },
  { id: 'L035-type-check.local4', modules: [], query: 'x := count()', expect: 'count: arity mismatch' },
  { id: 'L035-type-check.local5', modules: [], query: 'x := count([1], [2])', expect: 'count: arity mismatch' },
  { id: 'L035-type-check.local6', modules: ['package test\nf(x) := x + 1'], query: 'x := data.test.f(1, 2)', expect: 'data.test.f: arity mismatch' },
  { id: 'L035-type-check.local7', modules: [], query: 'x := count(1)', expect: 'count: invalid argument(s)' },
  { id: 'L035-type-check.local8', modules: [], query: 'x := sum([1, "a"])', expect: 'sum: invalid argument(s)' },
  { id: 'L035-type-check.local9', modules: [], query: 'x := 1; y := x + "a"', expect: 'plus: invalid argument(s)' },
  { id: 'L035-type-check.local10', modules: [], query: 'x := "a" / 2', expect: 'div: invalid argument(s)' },
  { id: 'L035-type-check.local11', modules: [], query: 'x := concat(1, ["a"])', expect: 'concat: invalid argument(s)' },
  { id: 'L035-type-check.local12', modules: [], query: 'x := concat(",", [1])', expect: 'concat: invalid argument(s)' },
  { id: 'L035-type-check.local13', modules: [], query: 'x := sort(1)', expect: 'sort: invalid argument(s)' },
  { id: 'L035-type-check.local14', modules: ['package test\nf(x) := x + 1'], query: 'x := data.test.f("a")', expect: 'data.test.f: invalid argument(s)' },
  { id: 'L035-type-check.local15', modules: [], query: 'x = 1; x = "a"', expect: 'match error' },
  { id: 'L035-type-check.local16', modules: [], query: '[x, 2] = [1, "a"]', expect: 'match error' },
  { id: 'L035-type-check.local17', modules: [], query: 'x = 1; x = [1]', expect: 'match error' },
  { id: 'L035-type-check.local18', modules: ['package test\np := {"a": 1}'], query: 'x := data.test.p.b', expect: 'undefined ref: data.test.p.b' },
  { id: 'L035-type-check.local19', modules: [], query: 'y := {"a": 1}; x := y.b', expect: 'undefined ref: y.b' },
  { id: 'L035-type-check.local20', modules: [], query: 'y := [1, 2]; x := y["a"]', expect: 'undefined ref: y["a"]' },
  { id: 'L035-type-check.local21', modules: ['package test\np := 1'], query: 'x := data.test.p(1)', expect: 'undefined function data.test.p' },
  { id: 'L035-type-check.local22', modules: [], query: 'x := count([1, 2, 3])', expect: /"x":3/ },
  { id: 'L035-type-check.local23', modules: [], query: 'x := 1 + 2', expect: /"x":3/ },
  { id: 'L035-type-check.local24', modules: ['package test\np := {"a": 1}'], query: 'x := data.test.p.a', expect: /"x":1/ },
];

test('examples-equivalent case table: exact rego_type_error wording, valid controls evaluate', () => {
  for (const c of CASES) {
    if (typeof c.expect === 'string') {
      assert.throws(() => run(c.modules, c.query), typeError(c.expect), c.id);
    } else {
      assert.match(run(c.modules, c.query), c.expect, c.id);
    }
  }
});

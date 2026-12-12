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

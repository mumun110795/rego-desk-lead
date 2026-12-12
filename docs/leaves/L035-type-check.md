# L035-type-check

The type checker: the `functions` and `types` compile stages.

- `src/compiler/type-check.js` registers both stages. `checkFunctions` reports every call of an
  undefined function (`undefined function <name>`) and arity mismatches, in OPA v1.23.0's words.
  `checkTypes` type-checks every rule body and the query.
- `src/compiler/type-check/infer.js` infers term types under an environment of variable types,
  reads rule and function types off their definitions by fixpoint, and checks builtin and
  function arguments against their declarations (`<name>: invalid argument(s)`), unification
  (`match error`), member keys and values, and refs that statically cannot resolve
  (`undefined ref: <ref>`). Base data (`data.*` outside the modules) and `input` are `any`, so
  they never raise a false error.
- `src/compiler/type-check/type-ops.js` is the type algebra over `src/core/types.js` objects:
  whether two types can hold one value, their union, and the key/value/selected types of a
  collection.

All errors are `rego_type_error`. Public examples: 2172 cases, 651 results, 1521 errors,
0 internal, byte-identical records to the pre-leaf baseline.

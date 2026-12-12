# Type Ledger: checkFunctions and checkTypes for Rego in JavaScript

[![Rank](https://make.fun/badge/desk-spec-rego-20261211/mumun110795/rego-desk-lead/rank.svg)](https://make.fun/c/desk-spec-rego-20261211)
[![Reward](https://make.fun/badge/desk-spec-rego-20261211/mumun110795/rego-desk-lead/reward.svg)](https://make.fun/c/desk-spec-rego-20261211)
[![Bounty](https://make.fun/badge/desk-spec-rego-20261211/mumun110795/rego-desk-lead/bounty.svg)](https://make.fun/c/desk-spec-rego-20261211)

Entry for the [Rego in JavaScript desk round](https://make.fun/c/desk-spec-rego-20261211)
(campaign `spec-rego`), leaf L035-type-check: the `functions` and `types` compile
stages. Undefined functions, arity mismatches, builtin and user-function arguments
checked against their declarations, unification match errors, and refs that statically
cannot resolve — every error a `rego_type_error` in OPA v1.23.0's words, with base
data and `input` typed `any` so valid programs never raise a false error.

// Type operations for L035-type-check: whether two types can hold one value (OPA's unifies), the union of
// two types (OPA's Or, widened to any where it has no answer), and the key/value types of a collection.
// Types are core/types.js objects; {kind: 'any', of: []} is every value and also "not yet known".

export const ANY = Object.freeze({ kind: 'any', of: [] });
export const BOOLEAN = Object.freeze({ kind: 'boolean' });
export const isAny = (t) => t === null || t === undefined || (t.kind === 'any' && t.of.length === 0);

const SCALARS = new Set(['null', 'boolean', 'number', 'string']);

/** Whether a value can be of both type `a` and type `b`. */
export function unifies(a, b) {
  if (isAny(a) || isAny(b)) return true;
  if (a.kind === 'any') return a.of.some((m) => unifies(m, b));
  if (b.kind === 'any') return b.of.some((m) => unifies(a, m));
  if (SCALARS.has(a.kind) || SCALARS.has(b.kind)) return a.kind === b.kind;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'set') return unifies(a.of, b.of);
  if (a.kind === 'array') return arraysUnify(a, b);
  return objectsUnify(a, b);
}

function arrayElem(t, i) {
  if (t.static !== null) return i < t.static.length ? t.static[i] : null;
  return t.dynamic;
}

function arraysUnify(a, b) {
  if (a.static !== null && b.static !== null && a.static.length !== b.static.length) return false;
  const n = Math.max(a.static?.length ?? 0, b.static?.length ?? 0);
  for (let i = 0; i < n; i++) {
    const ea = arrayElem(a, i);
    const eb = arrayElem(b, i);
    if (ea === null || eb === null) return false;
    if (!unifies(ea, eb)) return false;
  }
  if (a.dynamic && b.dynamic) return unifies(a.dynamic, b.dynamic);
  return true;
}

function objectValue(t, key) {
  const field = t.static?.find((f) => f.key === key);
  if (field) return field.value;
  return t.dynamic?.value ?? null;
}

function objectsUnify(a, b) {
  for (const f of a.static ?? []) {
    const v = objectValue(b, f.key);
    if (v === null ? a.dynamic === null : !unifies(f.value, v)) return false;
  }
  for (const f of b.static ?? []) {
    const v = objectValue(a, f.key);
    if (v === null ? b.dynamic === null : !unifies(f.value, v)) return false;
  }
  if (a.dynamic && b.dynamic) {
    return unifies(a.dynamic.key, b.dynamic.key) && unifies(a.dynamic.value, b.dynamic.value);
  }
  return true;
}

/** The type of a value that is of type `a` or of type `b`. */
export function orType(a, b) {
  if (isAny(a) || isAny(b)) return ANY;
  if (unifies(a, b) && sameKind(a, b)) return merge(a, b);
  const seen = new Set();
  const members = [...membersOf(a), ...membersOf(b)].filter((m) => {
    const key = JSON.stringify(m);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const kept = members.filter((m, i) => !members.some((o, j) => j !== i && covers(o, m)));
  return kept.length === 1 ? kept[0] : { kind: 'any', of: kept };
}

const membersOf = (t) => (t.kind === 'any' ? t.of : [t]);
const sameKind = (a, b) => a.kind === b.kind;
const covers = (a, b) => sameKind(a, b) && unifies(a, b) && merge(a, b) === a;

function merge(a, b) {
  if (SCALARS.has(a.kind)) return a;
  if (a.kind === 'set') return { kind: 'set', of: orType(a.of, b.of) };
  if (a.kind === 'array') return mergeArrays(a, b);
  if (a.kind === 'object') return mergeObjects(a, b);
  return ANY;
}

function mergeArrays(a, b) {
  if (a.static !== null && b.static !== null && a.static.length === b.static.length) {
    return { kind: 'array', static: a.static.map((t, i) => orType(t, b.static[i])), dynamic: null };
  }
  const ea = a.static !== null ? orAll(a.static) : a.dynamic;
  const eb = b.static !== null ? orAll(b.static) : b.dynamic;
  return { kind: 'array', static: null, dynamic: orType(ea ?? ANY, eb ?? ANY) };
}

function mergeObjects(a, b) {
  if (a.dynamic === null && b.dynamic === null && a.static !== null && b.static !== null) {
    const keys = new Set([...a.static, ...b.static].map((f) => f.key));
    const fields = [...keys].map((key) => {
      const va = objectValue(a, key);
      const vb = objectValue(b, key);
      return { key, value: va && vb ? orType(va, vb) : (va ?? vb) };
    });
    return { kind: 'object', static: fields, dynamic: null };
  }
  const va = a.dynamic?.value ?? orAll((a.static ?? []).map((f) => f.value));
  const vb = b.dynamic?.value ?? orAll((b.static ?? []).map((f) => f.value));
  return { kind: 'object', static: null, dynamic: { key: ANY, value: orType(va, vb) } };
}

/** The union of every type in `types` (any for none). */
export function orAll(types) {
  return types.reduce((acc, t) => orType(acc, t), types[0] ?? ANY);
}

/** The key type of a collection type, or null when it has no keys. */
export function keysOf(t) {
  if (isAny(t)) return ANY;
  if (t.kind === 'any') return orAll(t.of.map(keysOf).filter((k) => k !== null));
  if (t.kind === 'array') return { kind: 'number' };
  if (t.kind === 'set') return t.of;
  if (t.kind === 'object') return t.dynamic?.key ?? { kind: 'string' };
  return null;
}

/** The value type of a collection type, or null when it has no values. */
export function valuesOf(t) {
  if (isAny(t)) return ANY;
  if (t.kind === 'any') return orAll(t.of.map(valuesOf).filter((v) => v !== null));
  if (t.kind === 'array') return t.static !== null ? orAll(t.static) : t.dynamic;
  if (t.kind === 'set') return t.of;
  if (t.kind === 'object') {
    const vals = [...(t.static ?? []).map((f) => f.value), ...(t.dynamic ? [t.dynamic.value] : [])];
    return orAll(vals);
  }
  return null;
}

/**
 * The type at ground key `key` of type `t`: a type, ANY when unknown (base data, any), or null when the
 * key statically cannot be there (a missing object field, a scalar dereferenced, an index out of bounds).
 */
export function selectType(t, key) {
  if (isAny(t)) return ANY;
  if (t.kind === 'any') {
    const parts = t.of.map((m) => selectType(m, key)).filter((p) => p !== null);
    return parts.length === 0 ? null : orAll(parts);
  }
  if (t.kind === 'object') {
    if (typeof key === 'string') return objectValue(t, key);
    return t.dynamic ? t.dynamic.value : null;
  }
  if (t.kind === 'array') {
    if (typeof key !== 'number' || !Number.isInteger(key)) return null;
    if (t.static !== null) return key >= 0 && key < t.static.length ? t.static[key] : null;
    return t.dynamic;
  }
  if (t.kind === 'set') return unifies(t.of, scalarType(key)) ? scalarType(key) : null;
  return null;
}

/** The type of the ground value `v` (a scalar, or a number's text already read). */
export function scalarType(v) {
  if (v === null) return { kind: 'null' };
  if (typeof v === 'boolean') return BOOLEAN;
  if (typeof v === 'string') return { kind: 'string' };
  return { kind: 'number' };
}

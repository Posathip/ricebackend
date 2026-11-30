/**
 * Allowed differences per phase (doc/SPEC-DB-REFACTOR.md §Golden-master).
 * Each rule rewrites BOTH baseline and current output before comparing, so only the
 * declared representation changes are forgiven. Rules are cumulative: P3 includes P1–P2.
 */
const ORDER = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5'];
const RULES = {
  P0: [],
  P1: [],
  P2: [],
  // Float → Decimal(18,6): values equal at 6 decimal places (e.g. 80.00000000000114 vs 80).
  P3: [(key, value) => [key, typeof value === 'number' ? Math.round(value * 1e6) / 1e6 : value]],
  P4: [],
  P5: [],
};

function rewrite(value, fns) {
  if (Array.isArray(value)) return value.map((v) => rewrite(v, fns));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      let key = k;
      let val = rewrite(v, fns);
      for (const fn of fns) [key, val] = fn(key, val);
      if (key !== undefined) out[key] = val;
    }
    return out;
  }
  return value;
}

function apply(doc, phase) {
  const upto = ORDER.slice(0, ORDER.indexOf(phase) + 1);
  const fns = upto.flatMap((p) => RULES[p]);
  return fns.length ? rewrite(doc, fns) : doc;
}

module.exports = { apply, RULES };

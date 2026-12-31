import { lock, readNpm, diff, version } from './core.js';

export async function latestFit(name, versions, targets, get = readNpm) {
  if (
    !versions.length ||
    versions.length > 12 ||
    versions.some((v) => !/^\d+\.\d+\.\d+$/.test(v))
  )
    throw Error('Pass 1 to 12 stable candidate versions, e.g. 1.12.0 1.13.0');
  const tried = [];
  for (const v of [...new Set(versions)].sort(version).reverse()) {
    const pkg = await get(name, v);
    const { rows } = diff(pkg, pkg, targets);
    tried.push({ version: v, rows });
    if (rows.every((r) => r.after === 'fits')) return { name, tried, fit: pkg };
  }
  return { name, tried, fit: null };
}

// Never send every package name from a private project to the public registry.
export async function changes(
  previous,
  current,
  targets,
  allow,
  get = readNpm,
) {
  if (!allow.length || allow.length > 12)
    throw Error('Provide 1 to 12 public native package names to inspect');
  const before = lock(previous),
    after = lock(current);
  const results = [];
  const cache = new Map();
  async function fetchBuild(pkg, v) {
    const key = pkg + '@' + v;
    if (!cache.has(key)) cache.set(key, await get(pkg, v));
    return cache.get(key);
  }
  for (const name of new Set(allow)) {
    const variants = (view) =>
      new Map(view.refs.filter((r) => r.dep === name).map((r) => [r.from, r]));
    const old = variants(before),
      next = variants(after);
    for (const from of new Set([...old.keys(), ...next.keys()])) {
      const a = old.get(from),
        b = next.get(from);
      const item = { name, from, before: a?.resolved, after: b?.resolved };
      if (!a || !b || !a.resolved || !b.resolved) {
        results.push({
          ...item,
          status: !b ? 'removed' : !a ? 'added' : 'incomplete',
        });
      } else if (a.resolved !== b.resolved) {
        const pins = [a.resolved, b.resolved];
        if (
          !pins.every((v) => /^\d+\.\d+\.\d+[-+\w.]*$/.test(v)) ||
          cache.size > 22
        )
          throw Error('Too many versions or a non-exact resolution');
        const pair = await Promise.all(pins.map((v) => fetchBuild(name, v)));
        results.push({
          ...item,
          status: 'compared',
          report: diff(...pair, targets),
        });
      } else results.push({ ...item, status: 'unchanged' });
    }
  }
  return {
    results,
    beforeMissing: before.missing,
    afterMissing: after.missing,
  };
}

#!/usr/bin/env node
import { changes, latestFit } from './upgrade.js';
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { scan, diff, lock, readNpm, target, defaults } from './core.js';
const usage =
  'nativediff check [package-lock.json] | diff OLD NEW | npm NAME OLD NEW | locks OLD.json NEW.json NAME... | recommend NAME VERSION...\n  [--target x64:2.34 ...] [--json | --markdown] [--strict] [--badge FILE.svg]';
const clean = (value) => String(value).replace(/[^\w@+./:= -]/g, '?');
async function local(file) {
  if (fs.statSync(file).size > 64 * 1024 * 1024)
    throw Error('File exceeds 64 MiB');
  return scan(fs.readFileSync(file), file);
}
async function main() {
  const { values: v, positionals: args } = parseArgs({
    allowPositionals: true,
    options: {
      target: { type: 'string', multiple: true },
      json: { type: 'boolean' },
      markdown: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      strict: { type: 'boolean' },
      badge: { type: 'string' },
    },
  });
  if (v.help || !args.length) {
    console.log(usage);
    return;
  }
  const [cmd, a, b, c] = args,
    targets = v.target?.map(target) || defaults;
  let report, failed, review, summary, lines;
  if (cmd === 'locks' && args.length >= 4) {
    const read = (path) => {
      if (fs.statSync(path).size > 64 * 1024 * 1024)
        throw Error('Lockfile exceeds 64 MiB');
      return JSON.parse(fs.readFileSync(path, 'utf8'));
    };
    report = await changes(read(a), read(b), targets, args.slice(3));
    failed =
      !!report.afterMissing.length ||
      report.results.some(
        (r) =>
          r.report?.regressions || ['removed', 'incomplete'].includes(r.status),
      );
    review =
      !report.results.length ||
      report.results.some(
        (r) =>
          r.status !== 'compared' ||
          r.report?.rows.some((x) => x.after !== 'fits'),
      );
    summary =
      report.results.length +
      ' selected references, ' +
      report.afterMissing.length +
      ' unresolved references in new lockfile';
    lines = report.results.map((r) => [
      r.name,
      r.from,
      r.before || 'absent',
      'to',
      r.after || 'absent',
      r.status,
      r.report ? r.report.regressions + ' regressions' : '',
    ]);
  } else if (cmd === 'recommend' && args.length >= 3) {
    if (!v.target?.length) throw Error('Specify at least one --target');
    report = await latestFit(a, args.slice(2), targets);
    failed = !report.fit;
    review = false;
    summary = report.fit
      ? 'Highest tested version fitting glibc: ' + clean(report.fit.version)
      : 'No matching version among candidates';
    lines = report.tried.map((t) => [
      t.version,
      ...t.rows.map((r) => r.arch + ' ' + r.glibc + ' ' + r.after),
    ]);
  } else if (cmd === 'check' && args.length <= 2) {
    const file = a || 'package-lock.json';
    if (fs.statSync(file).size > 64 * 1024 * 1024)
      throw Error('Lockfile exceeds 64 MiB');
    report = lock(JSON.parse(fs.readFileSync(file, 'utf8')));
    failed = report.missing.length > 0;
    review =
      !report.refs.length || report.refs.some((r) => r.status === 'unverified');
    summary =
      report.refs.length +
      ' platform references, ' +
      report.missing.length +
      ' missing or mismatched';
    lines = report.refs
      .filter((r) => r.status !== 'present')
      .map((r) => [r.status, r.from, r.dep, r.want, r.resolved || 'absent']);
  } else if (
    (cmd === 'diff' && args.length === 3) ||
    (cmd === 'npm' && args.length === 4)
  ) {
    const pair = await Promise.all(
      cmd === 'diff' ? [local(a), local(b)] : [readNpm(a, b), readNpm(a, c)],
    );
    report = diff(...pair, targets);
    failed = report.regressions > 0;
    review = report.rows.some((r) => r.after !== 'fits');
    summary =
      pair.map((x) => clean(x.version)).join(' to ') +
      ', ' +
      report.regressions +
      ' glibc regressions';
    lines = report.rows.map((r) => [
      r.arch,
      'glibc ' + r.glibc,
      r.before,
      'to',
      r.after,
      r.regression ? 'REGRESSION' : r.coverageLost ? 'LOST COVERAGE' : '',
    ]);
  } else throw Error(usage);
  const message = [
    summary,
    ...lines.map((row) => row.map(clean).join('  ')),
  ].join('\n');
  console.log(
    v.json
      ? JSON.stringify(report, null, 2)
      : v.markdown
        ? '## NativeDiff\n\n~~~text\n' + message + '\n~~~'
        : message,
  );
  if (v.badge) {
    const state = failed ? 'issues' : review ? 'review' : 'clear';
    fs.writeFileSync(
      v.badge,
      '<svg xmlns="http://www.w3.org/2000/svg" width="172" height="24"><rect width="172" height="24" fill="#182537"/><rect x="103" width="69" height="24" fill="' +
        (failed ? '#ae3023' : review ? '#865111' : '#16614b') +
        '"/><text fill="white" font-family="sans-serif" font-size="13" x="9" y="17">NativeDiff</text><text fill="white" font-family="sans-serif" font-size="13" x="112" y="17">' +
        state +
        '</text></svg>',
      { flag: 'wx' },
    );
  }
  if (failed || (v.strict && review)) process.exitCode = 1;
}
main().catch((error) => {
  console.error('NativeDiff:', error.message);
  process.exitCode = 2;
});

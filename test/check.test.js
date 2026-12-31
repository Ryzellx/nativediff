import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  elf,
  scan,
  diff,
  lock,
  readNpm,
  version,
  target,
} from '../src/core.js';
import { gzipSync } from 'node:zlib';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';

test('glibc comparisons use numbers', () => assert(version('2.9', '2.31') < 0));
test(
  'read actual ELF dependencies in Linux',
  { skip: process.platform !== 'linux' },
  () => {
    const f = elf(fs.readFileSync('/bin/ls'));
    const text = execFileSync('readelf', ['-V', '/bin/ls']).toString();
    const floor = [...text.matchAll(/Name: GLIBC_([0-9.]+)/g)]
      .map((m) => m[1])
      .sort(version)
      .at(-1);
    assert.equal(f.glibc, floor);
    assert.ok(['arm64', 'x64'].includes(f.arch));
  },
);
test('corrupt input cannot yield a pass', async () => {
  assert.throws(() => elf(Uint8Array.from([127, 69, 76, 70])));
  await assert.rejects(scan(gzipSync('junk'), 'file.tgz'));
  await assert.rejects(scan(new Uint8Array(500), 'file'));
});
test('a string alone does not establish a runtime requirement', () => {
  assert.throws(() => elf(Buffer.from('ELF GLIBC_9.99')));
});
test('unknown is distinct from blocked', () => {
  const a = { version: '1.0.0', files: [{ arch: 'x64', glibc: '2.34' }] };
  const b = { version: '1.1.0', files: [{ arch: 'x64', glibc: '2.35' }] };
  const r = diff(a, b, [
    target('x64:2.34'),
    target('arm64:2.34'),
    target('x64:2.36'),
  ]);
  assert.deepEqual(
    r.rows.map((x) => x.after),
    ['blocked', 'unknown', 'fits'],
  );
  assert.equal(r.regressions, 1);
  assert.throws(() => target('x:2'));
});
const base = {
  lockfileVersion: 3,
  packages: {
    'node_modules/p': {
      version: '1',
      optionalDependencies: {
        'p-linux-x64-gnu': '1.0.0',
        'p-darwin-arm64': '1.0.0',
      },
    },
    'node_modules/p-darwin-arm64': { version: '1.0.0' },
  },
};
test('missing entries and nested copies with the wrong version', () => {
  const f = structuredClone(base);
  f.packages['node_modules/else/node_modules/p-linux-x64-gnu'] = {
    version: '1.0.0',
  };
  assert.equal(lock(f).missing.length, 1);
  f.packages['node_modules/p/node_modules/p-linux-x64-gnu'] = {
    version: '1.0.0',
  };
  assert.equal(lock(f).missing.length, 0);
  assert.throws(() => lock({ packages: {} }));
});
test('reject invalid registry input before fetching', async () => {
  await assert.rejects(readNpm('../../evil', '1.0.0'));
});
test('CLI returns machine readable lockfile result', () => {
  const dir = fs.mkdtempSync(tmpdir() + '/nd-');
  try {
    fs.writeFileSync(dir + '/lock.json', JSON.stringify(base));
    const res = spawnSync(
      process.execPath,
      ['src/cli.js', 'check', dir + '/lock.json', '--json'],
      { encoding: 'utf8' },
    );
    assert.equal(res.status, 1);
    assert.equal(JSON.parse(res.stdout).missing.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
import { changes, latestFit } from '../src/upgrade.js';
const load = (key) =>
  JSON.parse(fs.readFileSync('examples/' + key + '.json', 'utf8'));
test('lock comparison pairs matching variants and reads unique versions once', async () => {
  const data = load('releases');
  const seen = [];
  const pkg = data[0].name;
  const r = await changes(
    load('lock-before'),
    load('lock-after'),
    [target('x64:2.34')],
    [pkg],
    async (name, v) => {
      seen.push(v);
      return data.find((x) => x.version === v);
    },
  );
  assert.deepEqual(seen, ['1.12.0', '1.13.0']);
  assert.equal(r.results[0].report.regressions, 1);
  const result = await latestFit(
    pkg,
    ['1.12.0', '1.13.0'],
    [target('x64:2.34')],
    async (name, v) => data.find((x) => x.version === v),
  );
  assert.equal(result.fit.version, '1.12.0');
});
test('unlisted allowlist entry does not trigger a request', async () => {
  const r = await changes(
    load('lock-before'),
    load('lock-after'),
    [target('x64:2.34')],
    ['private'],
    () => assert.fail(),
  );
  assert.equal(r.results.length, 0);
});
test('detect removed build without guessing support', async () => {
  const r = await changes(
    load('lock-before'),
    { lockfileVersion: 3, packages: {} },
    [target('x64:2.34')],
    [load('releases')[0].name],
    () => assert.fail(),
  );
  assert.equal(r.results[0].status, 'removed');
});
test('malformed optional dependency structures are rejected', () => {
  for (const v of [null, 1, [], 'oops', { x: 2 }]) {
    assert.throws(() =>
      lock({
        lockfileVersion: 3,
        packages: { a: { optionalDependencies: v } },
      }),
    );
  }
});
test('damaged gzip explains the failure', async () => {
  await assert.rejects(scan(gzipSync('test').slice(0, 8)), /gzip/);
});
test('strict lock comparison cannot claim unchanged binaries passed', () => {
  const path = 'examples/lock-after.json';
  const result = spawnSync(process.execPath, [
    'src/cli.js',
    'locks',
    path,
    path,
    load('releases')[0].name,
    '--strict',
    '--target',
    'x64:2.31',
  ]);
  assert.equal(result.status, 1);
});
test('tar header must match checksum', async () => {
  const bytes = Buffer.alloc(2048);
  bytes.write('package/package.json');
  const pkg = '{"name":"test"}';
  bytes.write(pkg.length.toString(8), 124);
  bytes.write(pkg, 512);
  await assert.rejects(scan(gzipSync(bytes)), /checksum/);
  bytes.fill(32, 148, 156);
  bytes.write(
    bytes
      .subarray(0, 512)
      .reduce((a, b) => a + b, 0)
      .toString(8),
    148,
  );
  assert.equal((await scan(gzipSync(bytes))).name, 'test');
});

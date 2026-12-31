// Shared browser/CLI analyzer. Everything stays in memory, including tar entries.
const decoder = new TextDecoder();
const maxFile = 64 * 1024 * 1024;
const text = (bytes, start, length) =>
  decoder.decode(bytes.subarray(start, start + length)).split('\0')[0];
const isElf = (b) => b[0] === 127 && b[1] === 69 && b[2] === 76 && b[3] === 70;
function need(condition, message = 'Malformed binary or unsupported format') {
  if (!condition) throw Error(message);
}

export function version(a, b) {
  const x = a.split('.').map(Number),
    y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const delta = (x[i] || 0) - (y[i] || 0);
    if (delta) return delta;
  }
  return 0;
}

// Read SHT_GNU_verneed and its linked string table, never guess from arbitrary strings.
export function elf(b) {
  need(isElf(b) && [1, 2].includes(b[4]) && [1, 2].includes(b[5]));
  const data = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const little = b[5] === 1,
    wide = b[4] === 2;
  const u16 = (i) => data.getUint16(i, little),
    u32 = (i) => data.getUint32(i, little);
  const ptr = (i) => (wide ? Number(data.getBigUint64(i, little)) : u32(i));
  const arch =
    {
      3: 'ia32',
      40: 'arm',
      62: 'x64',
      183: 'arm64',
      243: 'riscv64',
      21: 'ppc64',
      22: 's390x',
    }[u16(18)] || 'unknown';
  const base = ptr(wide ? 40 : 32),
    step = u16(wide ? 58 : 46),
    n = u16(wide ? 60 : 48);
  need(
    step >= (wide ? 64 : 40) && n && base + n * step <= b.length,
    'ELF has no readable section table',
  );
  const section = (i) => {
    need(i < n);
    const p = base + i * step;
    const offset = ptr(p + (wide ? 24 : 16)),
      size = ptr(p + (wide ? 32 : 20));
    need(offset + size <= b.length);
    return { offset, end: offset + size, link: u32(p + (wide ? 40 : 24)) };
  };
  const required = new Set();
  let budget = 16000;
  for (let i = 0; i < n; i++) {
    if (u32(base + i * step + 4) !== 0x6ffffffe) continue;
    const s = section(i),
      strings = section(s.link);
    let p = s.offset;
    while (true) {
      need(p + 16 <= s.end && --budget > 0);
      let q = p + u32(p + 8);
      for (let k = u16(p + 2); k > 0; k--) {
        need(q + 16 <= s.end && --budget > 0);
        const start = strings.offset + u32(q + 8);
        need(start < strings.end);
        const name = text(b, start, Math.min(120, strings.end - start));
        if (/^GLIBC_\d+(\.\d+)+$/.test(name)) required.add(name.slice(6));
        const next = u32(q + 12);
        if (!next) break;
        q += next;
      }
      const next = u32(p + 12);
      if (!next) break;
      p += next;
    }
  }
  const symbols = [...required].sort(version);
  return {
    arch,
    glibc: symbols.at(-1) || null,
    requires: symbols,
    bytes: b.length,
  };
}

async function collect(stream, limit) {
  const chunks = [];
  let len = 0;
  const reader = stream.getReader();
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    len += value.length;
    if (len > limit) {
      await reader.cancel();
      throw Error('File exceeds the memory budget');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(len);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
export async function scan(bytes, name = 'local') {
  need(bytes.length <= maxFile, 'File exceeds 64 MiB');
  if (isElf(bytes))
    return { name, version: name, files: [{ path: name, ...elf(bytes) }] };
  need(
    bytes[0] === 31 && bytes[1] === 139,
    'Choose a gzip npm archive (.tgz) or a Linux ELF file',
  );
  let raw;
  try {
    raw = await collect(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
      128 * 1024 * 1024,
    );
  } catch {
    throw Error(
      'Invalid, truncated or oversized gzip file (128 MiB expanded limit)',
    );
  }
  let manifest = {};
  const files = [];
  for (let p = 0; p + 512 <= raw.length && raw[p]; ) {
    const path = text(raw, p, 100),
      octal = text(raw, p + 124, 12).trim();
    need(/^[0-7]+$/.test(octal), 'Invalid tar size');
    const checksum = text(raw, p + 148, 8).trim();
    let actual = 8 * 32;
    for (let j = 0; j < 512; j++) if (j < 148 || j >= 156) actual += raw[p + j];
    need(
      /^[0-7]+$/.test(checksum) && parseInt(checksum, 8) === actual,
      'Invalid tar header checksum',
    );
    const len = parseInt(octal, 8);
    need(p + 512 + len <= raw.length, 'Truncated tar');
    const entry = raw.subarray(p + 512, p + 512 + len);
    if ([0, 48].includes(raw[p + 156])) {
      if (path === 'package/package.json' && len < 1048576)
        manifest = JSON.parse(decoder.decode(entry));
      if (isElf(entry)) {
        need(files.length < 100, 'Too many binaries');
        files.push({ path, ...elf(entry) });
      }
    }
    p += 512 + Math.ceil(len / 512) * 512;
  }
  need(
    files.length || typeof manifest.name === 'string',
    'No npm manifest or ELF files found',
  );
  return {
    name: String(manifest.name || name),
    version: String(manifest.version || name),
    files,
  };
}

const platforms =
  /(?:^|[-/])(win32|darwin|android|linux|freebsd|openbsd|linuxmusl|sunos|aix)-(arm64|x64|arm|ia32|riscv64|s390x|ppc64)(?:-|$)/;
export function lock(input) {
  need(
    [2, 3].includes(input?.lockfileVersion) &&
      input.packages &&
      typeof input.packages === 'object' &&
      !Array.isArray(input.packages),
    'Expected a package-lock.json v2 or v3',
  );
  const refs = [];
  for (const [location, pkg] of Object.entries(input.packages)) {
    need(
      pkg && typeof pkg === 'object' && !Array.isArray(pkg),
      'Invalid package record',
    );
    const deps = pkg.optionalDependencies;
    if (deps === undefined) continue;
    need(
      deps &&
        typeof deps === 'object' &&
        !Array.isArray(deps) &&
        Object.values(deps).every((v) => typeof v === 'string'),
      'Invalid optionalDependencies',
    );
    for (const [dep, want] of Object.entries(deps)) {
      const m = dep.match(platforms);
      if (!m) continue;
      let prefix = location,
        found;
      while (true) {
        found =
          input.packages[(prefix ? prefix + '/' : '') + 'node_modules/' + dep];
        if (found || !prefix) break;
        const ix = prefix.lastIndexOf('/node_modules/');
        prefix = ix < 0 ? '' : prefix.slice(0, ix);
      }
      const exact =
        typeof want === 'string' && /^\d+\.\d+\.\d+([+-][\w.-]+)?$/.test(want);
      const status = !found?.version
        ? 'missing'
        : !exact
          ? 'unverified'
          : want === found.version
            ? 'present'
            : 'mismatch';
      refs.push({
        from: location || '.',
        dep,
        want: String(want),
        resolved: String(found?.version || ''),
        platform: m[1] + '-' + m[2],
        status,
      });
    }
  }
  return {
    name: String(input.name || 'project'),
    refs,
    missing: refs.filter((r) => ['missing', 'mismatch'].includes(r.status)),
  };
}

export function target(s) {
  need(
    /^(x64|arm64|arm|ia32|riscv64|s390x|ppc64):\d+\.\d+(\.\d+)?$/.test(s),
    'Expected architecture:glibc, e.g. x64:2.34',
  );
  const [arch, glibc] = s.split(':');
  return { arch, glibc };
}
export const defaults = [
  'x64:2.28',
  'x64:2.31',
  'x64:2.34',
  'x64:2.35',
  'x64:2.36',
  'arm64:2.34',
].map(target);
function verdict(pkg, t) {
  const binaries = pkg.files.filter((f) => f.arch === t.arch);
  const floor = binaries
    .map((f) => f.glibc)
    .filter(Boolean)
    .sort(version)
    .at(-1);
  if (floor && version(floor, t.glibc) > 0) return 'blocked';
  if (!binaries.length || binaries.some((f) => !f.glibc)) return 'unknown';
  return 'fits';
}
export function diff(previous, current, targets = defaults) {
  const rows = targets.map((t) => {
    const before = verdict(previous, t),
      after = verdict(current, t);
    return {
      ...t,
      before,
      after,
      regression: before === 'fits' && after === 'blocked',
      coverageLost: before === 'fits' && after === 'unknown',
    };
  });
  return {
    previous,
    current,
    rows,
    regressions: rows.filter((r) => r.regression).length,
  };
}

export async function readNpm(pkg, version) {
  need(
    /^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9_.-]*$/i.test(pkg) &&
      /^(latest|\d+\.\d+\.\d+[-+\w.]*)$/.test(version),
    'Enter a valid package and exact version or latest',
  );
  const base = 'https://registry.npmjs.org/';
  async function get(url, limit) {
    const r = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(35000),
    });
    need(r.ok, 'npm responded with HTTP ' + r.status);
    return collect(r.body, limit);
  }
  const meta = JSON.parse(
    decoder.decode(
      await get(
        base + pkg.replace('/', '%2f') + '/' + version,
        2 * 1024 * 1024,
      ),
    ),
  );
  need(
    meta.name === pkg && (version === 'latest' || meta.version === version),
    'Unexpected registry package',
  );
  need(
    new URL(meta.dist.tarball).origin === new URL(base).origin,
    'Only registry.npmjs.org tarballs are allowed',
  );
  const bytes = await get(meta.dist.tarball, maxFile);
  const expected = meta.dist.integrity;
  need(
    typeof expected === 'string' && expected.startsWith('sha512-'),
    'Missing SHA-512 integrity',
  );
  need(
    !!globalThis.crypto?.subtle,
    'SHA-512 needs HTTPS, localhost or the offline app',
  );
  const digest = await globalThis.crypto.subtle.digest('SHA-512', bytes);
  need(
    expected ===
      'sha512-' + btoa(String.fromCharCode(...new Uint8Array(digest))),
    'Integrity mismatch',
  );
  const result = await scan(bytes, pkg);
  need(
    result.name === pkg && result.version === meta.version,
    'Unexpected tarball manifest',
  );
  return { ...result, integrity: expected };
}

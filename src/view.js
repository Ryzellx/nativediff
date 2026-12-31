const $ = (id) => document.getElementById(id);
const esc = (v) =>
  String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
let report, source, targets;
function loadExample() {
  $('kind').value = 'registry';
  $('pkg').value = demo[0].name;
  $('old').value = demo[0].version;
  $('next').value = demo[1].version;
  targets = [...defaults];
  source = 'Saved example from npm';
  report = diff(...demo, targets);
  change();
  render();
}
function change() {
  const mode = $('kind').value;
  for (const id of ['registry', 'files', 'lockfile']) {
    $(id).hidden = id !== mode;
    $(id)
      .querySelectorAll('input,textarea')
      .forEach((i) => (i.disabled = id !== mode));
  }
  $('hint').textContent =
    mode === 'registry'
      ? 'Fetches two public archives from npm. Use a platform package that contains the binary.'
      : 'Your files stay on this device. Limit 64 MiB per file.';
  $('run').textContent =
    mode === 'lockfile' ? 'Audit references' : 'Compare releases';
  $('error').textContent = '';
}
function state(s) {
  return '<span class="state ' + s + '">' + s + '</span>';
}
function render() {
  $('options').hidden = !!report.refs;
  if (report.refs) {
    const { refs, missing, name } = report;
    $('report').innerHTML =
      '<article><div class="head"><small>Local lockfile</small><h2>' +
      esc(name) +
      '</h2><p>' +
      missing.length +
      ' missing or mismatched out of ' +
      refs.length +
      ' optional platform references. Ranges are unverified. Missing entries may be intentional.</p></div><table><thead><tr><th>Platform dependency</th><th>Requested</th><th>Result</th></tr></thead><tbody>' +
      refs
        .slice()
        .sort((a, b) => (a.status === 'present') - (b.status === 'present'))
        .slice(0, 300)
        .map(
          (r) =>
            '<tr><td>' +
            esc(r.dep) +
            '<br><small>' +
            esc(r.from) +
            '</small></td><td>' +
            esc(r.want) +
            '</td><td>' +
            state(r.status) +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table><div class="head"><p>' +
      (refs.length
        ? 'Showing up to 300 references. Export JSON for every entry.'
        : 'No recognized platform variants in this file.') +
      '</p></div></article>';
    return;
  }
  const { previous: p, current: c, rows, regressions: n } = report;
  const summary = n
    ? n + ' target' + (n === 1 ? '' : 's') + ' lost glibc compatibility'
    : 'No measured glibc regressions';
  const headers = ['Linux target', 'Before', 'After', 'Change'];
  const label = rows
    .filter((r) => r.regression)
    .map((r) => r.arch + ' / ' + r.glibc)
    .join(', ');
  const note = n
    ? 'For ' +
      label +
      ', the previous input (' +
      esc(p.version) +
      ') fits. Keep that build pending a compatible release or upgrade the target runtime.'
    : 'Only the glibc requirement is tested. An unknown result means there was no conclusive binary for that target.';
  const info =
    '<div class="head"><div id="tag">' +
    source +
    '</div><h2>' +
    esc(c.name) +
    '</h2><p class="num">' +
    esc(p.version) +
    ' &nbsp; → &nbsp; ' +
    esc(c.version) +
    '</p></div>';
  const chart = rows
    .map((r, i) => {
      const x = 42 + (i * 525) / Math.max(rows.length - 1, 1);
      const color = (s) =>
        s === 'unknown' ? '#839db3' : s === 'fits' ? '#77e3c1' : '#ffab7c';
      const y = (s) => (s === 'unknown' ? 47 : s === 'fits' ? 18 : 75);
      return (
        '<g><path d="M' +
        x +
        ' 10v74" stroke="#395266"/><path d="M' +
        (x - 9) +
        ' ' +
        y(r.before) +
        ' L' +
        (x + 9) +
        ' ' +
        y(r.after) +
        '" stroke="' +
        color(r.after) +
        '" stroke-width="3"/><circle cx="' +
        (x - 9) +
        '" cy="' +
        y(r.before) +
        '" r="6" stroke="' +
        color(r.before) +
        '" stroke-width="3" fill="#132b3e"/><circle cx="' +
        (x + 9) +
        '" cy="' +
        y(r.after) +
        '" r="6" fill="' +
        color(r.after) +
        '"/><text x="' +
        x +
        '" y="108" text-anchor="middle">' +
        r.glibc +
        '</text><text x="' +
        x +
        '" y="129" text-anchor="middle" fill="#bacfdd">' +
        r.arch +
        '</text></g>'
      );
    })
    .join('');
  const plot =
    '<div class="plot"><h2>' +
    summary +
    '</h2><p>' +
    note +
    '</p>' +
    (rows.length <= 8
      ? '<svg viewBox="0 0 610 140" aria-hidden="true" font-size="17" fill="white">' +
        chart +
        '</svg><small>Open dots show the baseline. A downward line marks a regression.</small>'
      : '') +
    '</div>';
  const table =
    '<table><thead><tr>' +
    headers.map((s) => '<th>' + s + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows
      .map(
        (r) =>
          '<tr class="' +
          (r.regression ? 'mark' : '') +
          '"><td class="num">' +
          r.arch +
          ' / ' +
          r.glibc +
          '</td><td>' +
          state(r.before) +
          '</td><td>' +
          state(r.after) +
          '</td><td>' +
          (r.regression
            ? 'Regression'
            : r.coverageLost
              ? 'Review'
              : r.before === r.after
                ? 'Unchanged'
                : 'Changed') +
          '</td></tr>',
      )
      .join('') +
    '</tbody></table>';
  $('report').innerHTML =
    '<article>' +
    info +
    plot +
    table +
    '</article><details open><summary>Binary evidence</summary>' +
    [p, c]
      .map(
        (pkg) =>
          '<p><strong>' +
          esc(pkg.version) +
          '</strong><br>' +
          (pkg.files
            .map(
              (f) =>
                esc(f.path) +
                '<br>' +
                f.arch +
                ' · ' +
                (f.bytes / 1048576).toFixed(2) +
                ' MiB · ' +
                (f.glibc
                  ? 'Requires glibc ' + f.glibc
                  : 'No measured glibc floor'),
            )
            .join('<br>') ||
            'No ELF found. Choose the platform-specific npm package.') +
          '</p>',
      )
      .join('') +
    '<p>Fits only checks glibc. Unknown means the file or its version requirements could not be matched.</p></details>';
}
async function file(id) {
  const f = $(id).files[0];
  if (!f || f.size > 64 * 1024 * 1024)
    throw Error('Select each required file under 64 MiB');
  return id === 'audit'
    ? lock(JSON.parse(await f.text()))
    : scan(new Uint8Array(await f.arrayBuffer()), f.name);
}
$('kind').onchange = change;
$('load').onsubmit = async (e) => {
  e.preventDefault();
  const mode = $('kind').value;
  $('error').textContent = '';
  $('run').disabled = $('kind').disabled = $('reset').disabled = true;
  $('run').textContent = 'Checking…';
  try {
    if (mode === 'lockfile') report = await file('audit');
    else {
      const pair = await Promise.all(
        mode === 'registry'
          ? ['old', 'next'].map((id) =>
              readNpm($('pkg').value.trim(), $(id).value.trim()),
            )
          : [file('prev'), file('curr')],
      );
      report = diff(...pair, targets);
      source = mode === 'registry' ? 'Fetched from npm' : 'Local comparison';
    }
    render();
    if (innerWidth < 870) $('report').scrollIntoView();
  } catch (err) {
    $('error').textContent =
      err.message.replace(/[.]+$/, '') + '. The last report is unchanged.';
  } finally {
    $('run').disabled = $('kind').disabled = $('reset').disabled = false;
    $('run').textContent =
      mode === 'lockfile' ? 'Audit references' : 'Compare releases';
  }
};
$('add').onsubmit = (e) => {
  e.preventDefault();
  try {
    const t = target($('arch').value);
    if (targets.some((r) => r.arch === t.arch && r.glibc === t.glibc))
      throw Error('Target already listed');
    targets.push(t);
    report = diff(report.previous, report.current, targets);
    $('error').textContent = '';
    render();
    if (innerWidth < 870) $('report').scrollIntoView();
  } catch (err) {
    $('error').textContent = err.message;
  }
};
$('jump').onclick = () => $('report').scrollIntoView();
$('reset').onclick = () => {
  loadExample();
  if (innerWidth < 870) $('report').scrollIntoView();
};
$('guide').onclick = () => {
  $('docs').open = true;
  $('docs').scrollIntoView();
  $('docs').querySelector('summary').focus();
};
$('download').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
  );
  a.download = 'nativediff.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
loadExample();

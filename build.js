import fs from 'node:fs';
const read = (f) => fs.readFileSync(f, 'utf8');
const html = read('src/view.html')
  .replace(
    'SPACE_FONT',
    fs.readFileSync('assets/space-grotesk.woff2').toString('base64'),
  )
  .replace(
    'MONO_FONT',
    fs.readFileSync('assets/ibm-plex-mono.woff2').toString('base64'),
  )
  .replace('/*CORE*/', () => read('src/core.js').replace(/^export /gm, ''))
  .replace('/*EXAMPLE*/', () =>
    read('examples/releases.json').replaceAll('<', '\\u003c'),
  )
  .replace('/*VIEW*/', () => read('src/view.js'));
fs.writeFileSync(
  'index.html',
  html +
    '\n<!--\n' +
    read('assets/space-grotesk.LICENSE') +
    read('assets/ibm-plex-mono.LICENSE') +
    read('LICENSE') +
    '\n-->\n',
);

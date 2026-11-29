// Checks the built tutorial (dist/) after `npm run build` (it runs as the postbuild script).
//
// The tutorial is published on yadflow.com under /tutorial/, and that site must make no request to
// Google (GDPR: EU visitors). So the build fails when:
// - any built file names fonts.googleapis.com or fonts.gstatic.com;
// - a font url() in the built CSS does not start with the build's base path, or names a file that
//   is not in dist/.
//
// The base path is read from dist/index.html (the folder in front of assets/), so the check holds for
// the default base and for the one yadflow.com passes (`npm run build -- --base=/tutorial/`).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const GOOGLE = /fonts\.(googleapis|gstatic)\.com/;
const FONT_URL = /url\(\s*['"]?([^'")]+\.(?:woff2?|ttf|otf|eot))(?:[?#][^'")]*)?['"]?\s*\)/g;

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}

const problems = [];
const html = existsSync(join(dist, 'index.html')) ? readFileSync(join(dist, 'index.html'), 'utf8') : '';
const base = html.match(/(?:src|href)="([^"]*?)assets\//)?.[1];
if (!html) problems.push('dist/index.html is missing: run the build first.');
else if (base === undefined) problems.push('dist/index.html links no assets/ file, so the base path is unknown.');

let fonts = 0;
for (const file of html ? files(dist) : []) {
  if (!/\.(html|css|js|mjs|json|svg|txt)$/.test(file)) continue;
  const text = readFileSync(file, 'utf8');
  const name = relative(dist, file);
  if (GOOGLE.test(text)) problems.push(`${name} names a Google Fonts host (fonts.googleapis.com / fonts.gstatic.com).`);
  if (!file.endsWith('.css') || base === undefined) continue;
  for (const [, url] of text.matchAll(FONT_URL)) {
    fonts += 1;
    if (!url.startsWith(base) || /^[a-z]+:/i.test(url)) {
      problems.push(`${name}: the font ${url} is not under the base path ${base}.`);
    } else if (!existsSync(join(dist, url.slice(base.length)))) {
      problems.push(`${name}: the font ${url} is not in dist/.`);
    }
  }
}
if (html && base !== undefined && fonts === 0) problems.push('the built CSS has no font url(): the bundled fonts are missing.');

if (problems.length) {
  console.error(`check-fonts: ${problems.length} problem(s) in dist/:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`check-fonts: ok, ${fonts} font url() under ${base}, no Google Fonts host.`);

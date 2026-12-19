import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { verifyWebBuildEnvironment } from './lib/web-build-environment.mjs';

const directory = process.argv[2];
if (!directory) throw new Error('EXPORT_DIRECTORY_REQUIRED');
const sha = execFileSync('git', ['rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim();
if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('INVALID_EXPORT_REVISION');
const html = readFileSync(join(directory, 'index.html'), 'utf8');
const entry = html.match(
  /src="\/(_expo\/static\/js\/web\/index-[a-f0-9]+\.js)"/
)?.[1];
if (!entry) throw new Error('PWA_ENTRY_NOT_FOUND');
verifyWebBuildEnvironment(
  readFileSync(join(directory, entry), 'utf8'),
  process.env
);
const manifest = JSON.parse(
  readFileSync(join(directory, 'manifest.webmanifest'), 'utf8')
);
if (
  !html.includes('lang="he"') ||
  !html.includes('dir="rtl"') ||
  !html.includes('href="/manifest.webmanifest"') ||
  !html.includes('href="/pwa/leaflet.css"')
)
  throw new Error('SPA_PWA_HTML_MISSING');
if (
  manifest.scope !== '/' ||
  manifest.start_url !== '/' ||
  manifest.display !== 'standalone' ||
  !manifest.icons.some((icon) => icon.src === '/pwa/icon.png')
)
  throw new Error('PWA_MANIFEST_INVALID');
for (const [src, size, purpose] of [
  ['/pwa/icon-192.png', 192, 'any'],
  ['/pwa/icon-512.png', 512, 'any'],
  ['/pwa/icon-maskable-512.png', 512, 'maskable'],
]) {
  const sizes = `${size}x${size}`;
  if (
    !manifest.icons.some(
      (icon) =>
        icon.src === src &&
        icon.sizes === sizes &&
        icon.type === 'image/png' &&
        icon.purpose === purpose
    )
  )
    throw new Error('PWA_INSTALL_ICON_MISSING');
  const png = readFileSync(join(directory, src.slice(1)));
  if (
    png.length < 24 ||
    png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    png.toString('ascii', 12, 16) !== 'IHDR' ||
    png.readUInt32BE(16) !== size ||
    png.readUInt32BE(20) !== size
  )
    throw new Error('PWA_INSTALL_ICON_INVALID');
}
for (const path of [
  'pwa/icon.png',
  'pwa/offline.html',
  'pwa/leaflet.css',
  'pwa/fonts/Heebo-Variable.ttf',
  'pwa/fonts/Heebo-OFL.txt',
])
  if (!existsSync(join(directory, path))) throw new Error('PWA_ASSET_MISSING');
if (
  !html.includes('/pwa/fonts/Heebo-Variable.ttf') ||
  createHash('sha256')
    .update(readFileSync(join(directory, 'pwa/fonts/Heebo-Variable.ttf')))
    .digest('hex') !==
    '18f930b583fa8fe6b40b2f8263b7ac6afbac07adc91a12467874e7467d3ace30'
)
  throw new Error('UPSTREAM_WEB_FONT_NOT_PROVEN');
const workerPath = join(directory, 'service-worker.js');
const worker = readFileSync(workerPath, 'utf8');
if (!worker.includes("const CACHE = 'stampaix-public-rc-v1';"))
  throw new Error('WORKER_VERSION_SHAPE_CHANGED');
writeFileSync(
  workerPath,
  worker.replace(
    "const CACHE = 'stampaix-public-rc-v1';",
    `const CACHE = 'stampaix-public-${sha}';`
  )
);
writeFileSync(
  join(directory, 'pwa/release.json'),
  JSON.stringify({
    revision: sha,
    scannerRollout:
      process.env.EXPO_PUBLIC_APP_ENV === 'production' &&
      process.env.EXPO_PUBLIC_PWA_RELEASE_GATE === 'accepted-web-public-v1' &&
      process.env.EXPO_PUBLIC_WEB_SCANNER_COMMANDS === 'true' &&
      process.env.EXPO_PUBLIC_WEB_SCANNER_BACKEND === 'verified-production'
        ? 'production-public-server-rbac'
        : 'preview-allowlist-device-gated',
    offlineWrites: false,
  }) + '\n'
);
// biome-ignore lint/suspicious/noConsole: public build identity, no user data or secrets.
console.log(
  'PWA exported assets verified; cache namespace matches exact source revision.'
);

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = join(fileURLToPath(new URL('.', import.meta.url)), 'dist');
const assets = join(dist, 'assets');
const indexPath = join(dist, 'index.html');
const index = readFileSync(indexPath, 'utf8');
const bundleName = index.match(/<script\b[^>]*\bsrc=["'](?:\/)?assets\/(index-[^"'/?]+\.js)["'][^>]*>/)?.[1];

if (!bundleName) throw new Error('Manager JavaScript bundle not found');

const bundlePath = join(assets, bundleName);
const localizedBundle = readFileSync(bundlePath, 'utf8');
const version = createHash('sha256').update(localizedBundle).digest('hex').slice(0, 12);
// A distinct path prevents caches that ignore query strings from serving the previous release.
const localBundleName = `index-local-assets-${version}.js`;
if (bundleName === localBundleName) process.exit(0);

writeFileSync(join(assets, localBundleName), localizedBundle);
for (const fileName of readdirSync(assets).filter((file) => file.endsWith('.js') && file !== localBundleName)) {
  const filePath = join(assets, fileName);
  const contents = readFileSync(filePath, 'utf8');
  if (contents.includes(bundleName)) {
    writeFileSync(filePath, contents.replaceAll(bundleName, localBundleName));
  }
}
unlinkSync(bundlePath);

writeFileSync(indexPath, index.replace(bundleName, localBundleName));

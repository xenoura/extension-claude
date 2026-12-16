import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const output = join(root, 'dist');
const source = join(root, 'src');

await rm(output, { recursive: true, force: true });

for (const target of ['chrome', 'firefox']) {
  const destination = join(output, target);
  await mkdir(destination, { recursive: true });
  await cp(source, destination, { recursive: true });

  const manifestName = target === 'chrome' ? 'chrome.json' : 'firefox.json';
  const manifest = await readFile(join(root, 'manifests', manifestName), 'utf8');
  await writeFile(join(destination, 'manifest.json'), manifest);
}

console.log(`Built Chrome and Firefox extensions in ${output}`);
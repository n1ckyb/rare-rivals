import { copyFile, mkdir, readdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const output = path.join(root, 'dist');
// Publish only game assets. Local tests, archives, and workspace files stay out.
const assets = ['index.html', 'styles.css', 'app.js', 'online.js', 'online.css', 'engine.js', 'questions.js', 'favicon.svg'];
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await Promise.all(assets.map(file => copyFile(path.join(root, file), path.join(output, file))));
console.log(`Built ${ (await readdir(output)).length } static game assets in dist/`);

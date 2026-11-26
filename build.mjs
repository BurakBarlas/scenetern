import { cp, mkdir, readdir } from 'node:fs/promises';
await mkdir('dist', { recursive: true });
for (const name of await readdir('src')) {
  await cp('src/' + name, 'dist/' + name, { recursive: true });
}
for (const name of await readdir('assets')) {
  await cp('assets/' + name, 'dist/' + name);
}
// Retain the original standalone script URL as well as the classic editor entry point.
const {readFile, writeFile} = await import('node:fs/promises');
const classicScript = await readFile('src/classic/app.js','utf8');
await writeFile('dist/app.js', classicScript.replaceAll("fetch('../", "fetch('"));

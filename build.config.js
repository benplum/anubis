import { build } from 'esbuild';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';

await mkdir('dist/js', { recursive: true });
await mkdir('dist/css', { recursive: true });

// The manifest and the integration modules must describe the same set.
const manifest = JSON.parse(await readFile('src/integrations.json', 'utf8'));
const builtIn = (await import('./src/js/integrations/index.js')).default.map((integration) => integration.id);
const listed = manifest.integrations.map((integration) => integration.id);
if (builtIn.join() !== listed.join()) {
  throw new Error(`src/integrations.json (${listed.join(', ')}) does not match src/js/integrations/index.js (${builtIn.join(', ')})`);
}

// Embed vendors the core holds until consent, for apps that list them (ids, names, categories).
const { EMBED_VENDORS } = await import('./src/js/embeds.js');
await writeFile('dist/embeds.json', `${JSON.stringify({
  embeds: EMBED_VENDORS.map(({ id, name, category, pattern }) => ({ id, name, category, pattern: pattern.source })),
}, null, 2)}\n`);

// Full builds: core + every built-in integration (each still off until enabled).
await build({
  entryPoints: ['src/js/index.js'],
  bundle: true,
  format: 'esm',
  minify: true,
  outfile: 'dist/js/consent.esm.js',
});

await build({
  entryPoints: ['src/js/index.js'],
  bundle: true,
  format: 'iife',
  globalName: 'Anubis',
  minify: true,
  outfile: 'dist/js/consent.js',
});

// Core builds: no integrations. Add the ones a site needs from dist/js/integrations/.
await build({
  entryPoints: ['src/js/core.js'],
  bundle: true,
  format: 'esm',
  minify: true,
  outfile: 'dist/js/consent.core.esm.js',
});

await build({
  entryPoints: ['src/js/core.js'],
  bundle: true,
  format: 'iife',
  globalName: 'Anubis',
  minify: true,
  outfile: 'dist/js/consent.core.js',
});

// Standalone integrations: each queues itself on window.AnubisIntegrations, which the
// core registers whether the file is placed before or after it.
await rm('dist/js/integrations', { recursive: true, force: true });
await mkdir('dist/js/integrations', { recursive: true });
for (const integration of manifest.integrations) {
  await build({
    stdin: {
      contents: `import integration from './src/js/integrations/${integration.module}.js';\n`
        + '(window.AnubisIntegrations = window.AnubisIntegrations || []).push(integration);\n',
      resolveDir: '.',
      loader: 'js',
    },
    bundle: true,
    format: 'iife',
    minify: true,
    outfile: `dist/js/integrations/${integration.id}.js`,
  });
}
await writeFile('dist/integrations.json', `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

await build({
  entryPoints: ['src/js/debugger.js'],
  bundle: true,
  format: 'iife',
  minify: true,
  outfile: 'dist/js/debugger.js',
});

const baseCss = await readFile('src/css/consent.css', 'utf8');
const themeLight = await readFile('src/css/theme-light.css', 'utf8');
const themeDark = await readFile('src/css/theme-dark.css', 'utf8');

const escapedBaseCss = JSON.stringify(baseCss);
const injectStyles = `(function(){if(typeof document==='undefined'||document.getElementById('consent-styles')){return;}var t=document.createElement('template');t.id='consent-styles';t.innerHTML='<style>'+${escapedBaseCss}+'</style>';(document.head||document.documentElement||document.body).appendChild(t);}());\n`;

await writeFile('dist/js/consent.bundled.js', injectStyles + await readFile('dist/js/consent.js', 'utf8'), 'utf8');
await writeFile('dist/js/consent.core.bundled.js', injectStyles + await readFile('dist/js/consent.core.js', 'utf8'), 'utf8');
await writeFile('dist/css/consent.css', baseCss, 'utf8');
await writeFile('dist/css/theme-light.css', themeLight, 'utf8');
await writeFile('dist/css/theme-dark.css', themeDark, 'utf8');

const sizes = await readdir('dist/js/integrations');
console.log(`Built full, core and ${sizes.length} integration files.`);

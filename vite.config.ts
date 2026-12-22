import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

/** Drop comments and indentation from the shaders we ship. `//#include` lines are instructions, so they stay. */
const slimShaders = (): Plugin => ({
  name: 'slim-shaders',
  apply: 'build',
  enforce: 'pre',
  load(id) {
    const [file, query] = id.split('?');
    if (!file.endsWith('.wgsl') || query !== 'raw') return null;
    const slim = readFileSync(file, 'utf8').split('\n')
      .map((l) => (/^\s*\/\/#/.test(l) ? l : l.replace(/\/\/.*$/, '')).trim())
      .filter(Boolean).join('\n');
    return `export default ${JSON.stringify(slim)}`;
  },
});

/** Write the zipped size of every built file, added up, into the page as `data-kb`. The start screen shows it. */
const filesize = (): Plugin => {
  const MARK = 'data-kb=""';
  let dev = false;
  return {
    name: 'filesize',
    configResolved(c) { dev = c.command === 'serve'; },
    transformIndexHtml(html) { // while developing, use the number from the last build, if there is one
      const last = dev && existsSync('dist/index.html') ? /data-kb="(\d+)"/.exec(readFileSync('dist/index.html', 'utf8')) : null;
      return last ? html.replace(MARK, `data-kb="${last[1]}"`) : html;
    },
    writeBundle: {
      order: 'post',
      handler(out, bundle) {
        const bytes = Object.keys(bundle).reduce((a, f) => a + gzipSync(readFileSync(join(out.dir!, f)), { level: 9 }).length, 0);
        const page = join(out.dir!, 'index.html');
        writeFileSync(page, readFileSync(page, 'utf8').replace(MARK, `data-kb="${Math.ceil(bytes / 1024)}"`));
        console.log(`everything, zipped: ${bytes} bytes`);
      },
    },
  };
};

export default defineConfig({
  base: './',
  server: { host: 'localhost' },
  worker: { format: 'es' },
  plugins: [slimShaders(), filesize()],
  build: { target: 'es2022', assetsInlineLimit: 0 },
});

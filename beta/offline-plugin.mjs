import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

export function offlinePlugin() {
  let outDir = 'dist';
  return {
    name: 'tiedown-offline', apply: 'build',
    configResolved(config) { outDir = config.build.outDir; },
    closeBundle() {
      const files = walk(outDir).map((file) => relative(outDir, file).split(sep).join('/')).filter((file) => file !== 'sw.js').sort();
      const template = readFileSync(new URL('./sw-template.js', import.meta.url), 'utf8');
      const hash = createHash('sha256').update(template);
      for (const file of files) hash.update(file).update(readFileSync(join(outDir, file)));
      writeFileSync(join(outDir, 'sw.js'), template.replace('__VERSION__', hash.digest('hex').slice(0, 16)).replace('__FILES__', JSON.stringify(files)));
    },
  };
}

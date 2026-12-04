import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { startCollector } from './service.ts';

const args = parseArgs({ options: {
  port: { type: 'string', default: '4173' },
  'sessions-home': { type: 'string' },
  'codex-bin': { type: 'string' },
  'data-dir': { type: 'string' },
} }).values;
const port = Number(args.port);
const root = fileURLToPath(new URL('../../', import.meta.url));

await startCollector({
  port, dist: resolve(root, 'dist'), dataDir: args['data-dir'] || resolve(root, '.local-data'),
  sessionsHome: args['sessions-home'], codexBin: args['codex-bin'],
});
console.log(`RoastMyTokens listening at http://127.0.0.1:${port}`);

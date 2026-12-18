import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { startNames } from './lan-names.mjs';

const require = createRequire(import.meta.url);
const nextBin = require.resolve('next/dist/bin/next');
const PORT = 3000;
const word = (process.env.HOTEL_SITE_NAME || 'hotelos').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'hotel';

const site = spawn(process.execPath, [nextBin, 'dev', '-p', String(PORT)], {
  env: { ...process.env, NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000' },
  stdio: 'inherit',
});
const stopNames = startNames(
  [{ host: `${word}.local`, port: PORT, label: 'everyone: manager, housekeeping and maintenance' }],
  { log: line => console.log('[names] ' + line) },
);

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  stopNames();
  site.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500);
}
site.on('exit', code => stop(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(0));

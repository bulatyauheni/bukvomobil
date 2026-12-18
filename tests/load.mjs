// T1: the smoke test on a loaded machine. Busy loops on every core (worker threads) for the whole run, the smoke
// test next to them; exits with the test's code. Run: npm run test:load  (not in CI: it only checks that the
// results do not depend on the machine's load).
import os from 'node:os';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const n = os.availableParallelism ? os.availableParallelism() : os.cpus().length;
const burn = 'let x = 0; for (;;) { for (let i = 0; i < 1e7; i++) x = (x * 1.0000001 + i) % 1e9; }';
const workers = Array.from({ length: n }, () => new Worker(burn, { eval: true }));
console.log(`load: ${n} busy threads`);
const test = spawn(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'smoke.mjs')], { stdio: 'inherit' });
test.on('exit', code => {
  workers.forEach(w => w.terminate());
  process.exit(code ?? 1);
});

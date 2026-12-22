// CPU time of entries, measured as the grader measures it: user and system
// time of the whole process (every thread), one run per case, net of the
// null entry (test/null/main.ts) timed beside it.
//
//   node test/bench.mjs [--input <file.in>] [--rounds 10] [--batch 20] [--cpu <n>] [main.ts ...]
//
// The clock is this process's count of its children's CPU time in
// /proc/self/stat, which moves in 10 ms ticks, so runs are timed in batches
// and the entries take turns, batch by batch, to share any drift.
// --cpu pins every run to one CPU with taskset, as the grader's one CPU does.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const opts = { input: null, rounds: 10, batch: 20, cpu: null };
const entries = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith('--')) opts[argv[i].slice(2)] = argv[++i];
  else entries.push(resolve(argv[i]));
}
if (entries.length === 0) entries.push(join(ROOT, 'main.ts'));
entries.unshift(join(ROOT, 'test/null/main.ts'));
if (opts.input === null) throw new Error('--input <file.in> is required');
const rounds = Number(opts.rounds);
const batch = Number(opts.batch);

const work = mkdtempSync(join(tmpdir(), 'phone-bench-'));
const inDir = join(work, 'input');
const outDir = join(work, 'output');
mkdirSync(inDir);
mkdirSync(outDir);
writeFileSync(join(inDir, basename(opts.input)), readFileSync(opts.input));
const env = { ...process.env, MAKEFUN_INPUT_DIR: inDir, MAKEFUN_OUTPUT_DIR: outDir };

// CPU time of the children waited for so far, user and system, in ms.
function childCpuMs() {
  const stat = readFileSync('/proc/self/stat', 'utf8');
  const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  return (Number(f[13]) + Number(f[14])) * 10;
}

function runOnce(main) {
  const r = opts.cpu === null
    ? spawnSync(process.execPath, [main], { env, stdio: 'inherit' })
    : spawnSync('taskset', ['-c', String(opts.cpu), process.execPath, main], { env, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${main} exited ${r.status}`);
}

const samples = entries.map(() => []);
const walls = entries.map(() => []);
for (const main of entries) runOnce(main); // an untimed warm-up of the file cache
for (let r = 0; r < rounds; r++) {
  for (let e = 0; e < entries.length; e++) {
    const before = childCpuMs();
    const t0 = performance.now();
    for (let k = 0; k < batch; k++) runOnce(entries[e]);
    walls[e].push((performance.now() - t0) / batch);
    samples[e].push((childCpuMs() - before) / batch);
  }
}
rmSync(work, { recursive: true, force: true });

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const control = median(samples[0]);
console.log(`${rounds} rounds of ${batch} runs each${opts.cpu === null ? '' : `, pinned to CPU ${opts.cpu}`}; CPU ms per run`);
console.log('   mean  median     min     net   wall  entry');
for (let e = 0; e < entries.length; e++) {
  const s = samples[e];
  const name = e === 0 ? 'null entry (control)' : entries[e].replace(/\/main\.ts$/, '').split('/').slice(-2).join('/');
  const cells = [mean(s), median(s), Math.min(...s), median(s) - control, median(walls[e])].map((v) => v.toFixed(2).padStart(7));
  console.log(`${cells.join(' ')}  ${name}`);
}

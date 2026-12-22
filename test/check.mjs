// Checks, all against the slow oracle of reference.mjs:
//   node test/check.mjs ref <kit dir>            the oracle itself against the kit's expected outputs
//   node test/check.mjs kit <kit dir>            the entry against the kit's expected outputs
//   node test/check.mjs fuzz [rounds] [lines]    the entry against the oracle on generated inputs
//   node test/check.mjs edge                     the entry on odd file shapes (no last LF, empty file, ...)
//   node test/check.mjs exhaustive               the entry on every short prefix and tail around fixed numbers
// The entry is always run as the grader runs it: `node main.ts`, one input
// file in MAKEFUN_INPUT_DIR, the answer read back from MAKEFUN_OUTPUT_DIR.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from './gen.mjs';
import { normalizeText } from './reference.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAIN = join(ROOT, 'main.ts');
const work = mkdtempSync(join(tmpdir(), 'phone-check-'));
const inDir = join(work, 'input');
const outDir = join(work, 'output');

// Run the entry once on `bytes`; return the bytes it wrote.
function runEntry(id, bytes) {
  rmSync(inDir, { recursive: true, force: true });
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(inDir);
  mkdirSync(outDir);
  writeFileSync(join(inDir, `${id}.in`), bytes);
  const r = spawnSync(process.execPath, [MAIN], {
    env: { ...process.env, MAKEFUN_INPUT_DIR: inDir, MAKEFUN_OUTPUT_DIR: outDir },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  if (r.status !== 0) throw new Error(`${id}: the entry exited ${r.status} ${r.signal ?? ''}`);
  return readFileSync(join(outDir, `${id}.out`));
}

// The rules' comparison: CR LF as LF, trailing blanks and trailing empty lines shed.
const judged = (buf) => buf.toString('latin1').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[\t\v\f ]+$/, '')).join('\n').replace(/\n+$/, '');

function firstDifference(input, expected, actual) {
  const inLines = input.split('\n');
  const e = expected.split('\n');
  const a = actual.split('\n');
  for (let i = 0; i < Math.max(e.length, a.length); i++) {
    if (e[i] !== a[i]) return `line ${i + 1}: input ${JSON.stringify(inLines[i])} expected ${JSON.stringify(e[i])} got ${JSON.stringify(a[i])} (${e.length} lines expected, ${a.length} written)`;
  }
  return 'same lines, different bytes';
}

let failures = 0;
function report(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? '  ' + detail : ''}`);
}

const [mode, ...args] = process.argv.slice(2);

if (mode === 'ref' || mode === 'kit') {
  const kit = args[0];
  const manifest = JSON.parse(readFileSync(join(kit, 'examples/reference/manifest.json'), 'utf8'));
  for (const c of manifest.cases) {
    const input = readFileSync(join(kit, `examples/input/${c.id}.in`));
    const expected = readFileSync(join(kit, `examples/reference/${c.id}.out`));
    const actual = mode === 'ref' ? Buffer.from(normalizeText(input.toString('latin1')), 'latin1') : runEntry(c.id, input);
    const ok = judged(actual) === judged(expected);
    report(`${mode} ${c.id}`, ok, ok ? `${actual.length} bytes` : firstDifference(input.toString('latin1'), judged(expected), judged(actual)));
  }
} else if (mode === 'fuzz') {
  const rounds = Number(args[0] ?? 6);
  const lines = Number(args[1] ?? 60000);
  for (let i = 0; i < rounds; i++) {
    const crlf = ['none', 'some', 'all'][i % 3];
    const seed = 1000 + i;
    const text = generate(seed, lines, crlf);
    const expected = normalizeText(text);
    const actual = runEntry(`fuzz${i}`, Buffer.from(text, 'latin1')).toString('latin1');
    const ok = actual === expected;
    const valid = expected.split('\n').filter((l) => l.startsWith('+')).length;
    report(`fuzz seed ${seed} crlf ${crlf}`, ok, ok ? `${lines} lines, ${valid} valid, byte-identical to the oracle` : firstDifference(text, expected, actual));
  }
} else if (mode === 'edge') {
  const cases = {
    'empty-file': '',
    'one-lf': '\n',
    'one-crlf': '\r\n',
    'no-last-lf': '+1 415 555 2671\n+44 20 7946 0958',
    'no-last-lf-crlf': '+1 415 555 2671\r\n(415) 555-2671 ext 9',
    'no-last-lf-invalid': '555-0199',
    'no-last-lf-extension-cut': '+1 415 555 2671 ext',
    'no-last-lf-marker-cut': '+1 415 555 2671 extens',
    'ends-in-cr': '+1 415 555 2671\r',
    'only-blanks': '   \n\t\n \t \r\n',
    'lone-cr-inside': '+1 415\r555 2671\n+1 415 555 2671\n',
    'high-bytes': '+1 415 555 2671\xe9\n\xff\n+1 415 555 2671\n',
    'nul-byte': '+1 415\x00555 2671\n',
    'long-digits': '1'.repeat(64) + '\n+' + '4'.repeat(63) + '\n' + '0'.repeat(64) + '\n' + '9'.repeat(200) + '\n',
    'long-noise': ' '.repeat(64) + '\n' + '-'.repeat(63) + '5\n',
    'many-empty': '\n'.repeat(5000),
    'short-digits': '0\n00\n01\n011\n1\n+1\n+4\n+44\n0044\n01144\n4\n44\n001\n0111\n',
    'extension-edges': 'x1\n#1\next1\next.1\nextension1\nEXTENSION 123456 \nExT.\t1\t\n5x1\n5 x 1234567\n5 x 123456\n+1 415 555 2671#123456\n+1 415 555 2671 # 1234567\n',
  };
  for (const [id, text] of Object.entries(cases)) {
    const expected = normalizeText(text);
    const actual = runEntry(id, Buffer.from(text, 'latin1')).toString('latin1');
    const ok = actual === expected;
    report(`edge ${id}`, ok, ok ? '' : firstDifference(text, expected, actual));
  }
} else if (mode === 'exhaustive') {
  // Every string of up to `depth` symbols of an alphabet, in front of or
  // behind fixed numbers: the prefix rules and the extension's grammar,
  // walked completely at small depth.
  const all = (alphabet, depth) => {
    let level = [''];
    const out = [''];
    for (let k = 0; k < depth; k++) {
      const next = [];
      for (const s of level) for (const ch of alphabet) next.push(s + ch);
      out.push(...next);
      level = next;
    }
    return out;
  };
  const sets = {
    prefixes: all('01+ (4', 5).flatMap((p) => ['442079460958', '4155552671', '2079460958', '390669821234', '49301234567'].map((b) => p + b)),
    tails: all('xet. 1#n\r', 5).flatMap((t) => ['+442079460958', '4155552671'].map((b) => b + t)),
    'tails-upper': all('XET.\t9#-', 5).map((t) => '011 61 2 9374 4000' + t),
    words: all('extnsio', 4).flatMap((w) => [`+1 415 555 2671 ext${w} 7`, `+1 415 555 2671 ${w}7`]),
  };
  for (const [id, lines] of Object.entries(sets)) {
    const text = lines.join('\n') + '\n';
    const expected = normalizeText(text);
    const actual = runEntry(id, Buffer.from(text, 'latin1')).toString('latin1');
    const ok = actual === expected;
    const valid = expected.split('\n').filter((l) => l.startsWith('+')).length;
    report(`exhaustive ${id}`, ok, ok ? `${lines.length} lines, ${valid} valid, byte-identical to the oracle` : firstDifference(text, expected, actual));
  }
} else {
  console.error('usage: node test/check.mjs ref <kit>|kit <kit>|fuzz [rounds] [lines]|edge|exhaustive');
  failures++;
}

rmSync(work, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);

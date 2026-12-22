// The control of the timing heat as the kit's command line carries it (its
// PACK_NULL_ENTRY for node22): an empty answer for the case, nothing else.
// test/bench.mjs times the entry net of this, as the grader does.
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const input = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const name of readdirSync(input)) if (name.endsWith('.in')) writeFileSync(join(output, `${name.slice(0, -3)}.out`), '');

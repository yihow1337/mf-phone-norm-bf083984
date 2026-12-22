// Fastest Phone Normalizer: one pass over the bytes of /input/<id>.in, the
// answers written to /output/<id>.out. No strings are built. Steps 1 to 3 of
// the rules (the extension, the characters, the prefix) are a small table of
// transitions walked one byte at a time, which copies the digits that count
// straight into the output buffer; steps 4 to 7 judge them there in place.
'use strict';
const fs = require('node:fs');

// The kind of each byte: a column of the transition table.
const OTHER = 0, D0 = 1, D1 = 2, DN = 3, BLANK = 4, DOT = 5, NOISE = 6, PLUS = 7, LF = 8, CR = 9;
const X = 10, E = 11, T = 12, N = 13, S = 14, I = 15, O = 16, HASH = 17;
const W = 18; // kinds: the width of a row
const KIND = new Uint8Array(256); // every byte not named here is OTHER
KIND[48] = D0;
KIND[49] = D1;
for (let c = 50; c <= 57; c++) KIND[c] = DN;
KIND[32] = KIND[9] = BLANK;
KIND[46] = DOT;
KIND[45] = KIND[47] = KIND[40] = KIND[41] = NOISE; // - / ( )
KIND[43] = PLUS;
KIND[10] = LF;
KIND[13] = CR;
KIND[120] = KIND[88] = X;
KIND[101] = KIND[69] = E;
KIND[116] = KIND[84] = T;
KIND[110] = KIND[78] = N;
KIND[115] = KIND[83] = S;
KIND[105] = KIND[73] = I;
KIND[111] = KIND[79] = O;
KIND[35] = HASH;

// The states: each is the offset of its row. A line starts in START.
//   START     nothing read but noise
//   INTL      after a +, a 00 or a 011: the calling code comes next
//   ZERO      no +, and the first digit was a 0
//   ZERO_ONE  no +, and the digits so far are 01
//   BAD       the line is INVALID whatever follows
// then, once for a number with no prefix (BARE) and once for one with a
// prefix (INTL), a block of 18 rows: the digits of the number; a CR; the
// extension's marker read; e, ex, ext, exte, exten, extens, extensi and
// extensio read; 1 to 6 digits of the extension read; the blanks after them.
// A line ends in one of three states that have no row:
const START = 0, INTL = W, ZERO = 2 * W, ZERO_ONE = 3 * W, BAD = 4 * W, BARE_BLOCK = 5 * W, INTL_BLOCK = 23 * W;
const END = 41 * W; // the line is INVALID
const END_BARE = END + 1; // digits with no prefix
const END_INTL = END + 2; // a calling code and a national part
// An entry is the next state twice, plus 1 when the byte read is a digit of
// the number and stays in the output.
const NEXT = new Uint16Array(END).fill(BAD << 1);
for (let row = 0; row < END; row += W) NEXT[row + LF] = END << 1;

function block(num, end) {
  const cr = num + W, marker = num + 2 * W, word = num + 3 * W, digit = num + 11 * W, blanks = num + 17 * W;
  // The number part: digits are kept, noise is dropped, a second + is BAD.
  NEXT[num + D0] = NEXT[num + D1] = NEXT[num + DN] = num << 1 | 1;
  NEXT[num + BLANK] = NEXT[num + DOT] = NEXT[num + NOISE] = num << 1;
  NEXT[num + LF] = end << 1;
  NEXT[num + CR] = cr << 1;
  NEXT[cr + LF] = end << 1;
  // The markers: x, #, ext, ext. and extension.
  NEXT[num + X] = NEXT[num + HASH] = marker << 1;
  NEXT[num + E] = word << 1;
  const letters = [X, T, E, N, S, I, O, N]; // what follows e, ex, ext, exte, ...
  for (let j = 0; j < 8; j++) NEXT[word + j * W + letters[j]] = (j === 7 ? marker : word + (j + 1) * W) << 1;
  const ext = word + 2 * W;
  NEXT[ext + DOT] = NEXT[ext + BLANK] = marker << 1;
  NEXT[marker + BLANK] = marker << 1;
  // 1 to 6 digits, then blanks, then the end of the line.
  NEXT[marker + D0] = NEXT[marker + D1] = NEXT[marker + DN] = digit << 1;
  NEXT[ext + D0] = NEXT[ext + D1] = NEXT[ext + DN] = digit << 1;
  for (let row = digit; row <= blanks; row += W) {
    if (row < digit + 5 * W) NEXT[row + D0] = NEXT[row + D1] = NEXT[row + DN] = row + W << 1;
    NEXT[row + BLANK] = blanks << 1;
    NEXT[row + LF] = end << 1;
    NEXT[row + CR] = cr << 1;
  }
}
block(BARE_BLOCK, END_BARE);
block(INTL_BLOCK, END_INTL);
for (const row of [START, INTL, ZERO, ZERO_ONE]) NEXT[row + BLANK] = NEXT[row + DOT] = NEXT[row + NOISE] = row << 1;
NEXT[START + PLUS] = INTL << 1;
NEXT[START + D0] = ZERO << 1;
NEXT[START + D1] = NEXT[START + DN] = BARE_BLOCK << 1 | 1;
NEXT[ZERO + D0] = INTL << 1; // 00
NEXT[ZERO + D1] = ZERO_ONE << 1;
NEXT[ZERO_ONE + D1] = INTL << 1; // 011
NEXT[INTL + D0] = NEXT[INTL + D1] = NEXT[INTL + DN] = INTL_BLOCK << 1 | 1;

// The table of calling codes, looked up by the first three digits after the
// prefix. An entry holds: bits 0-15 the allowed national number lengths (bit
// n set: n digits is a length), bits 16-17 the digits of the calling code,
// bit 18 a trunk prefix 0, bits 20-27 the least first digit of a national
// number as its byte (48: a 0 may begin it, Italy; 49: no 0; 50: no 0, no 1).
// Three digits that begin with no calling code of the table have a 0.
const INFO = new Int32Array(1000);
function country(code, trunk, least, lengths) {
  const size = code < 10 ? 1 : code < 100 ? 2 : 3;
  const span = code < 10 ? 100 : code < 100 ? 10 : 1;
  const info = lengths | size << 16 | trunk << 18 | least << 20;
  for (let v = code * span; v < (code + 1) * span; v++) INFO[v] = info;
}
const L6 = 64, L7 = 128, L8 = 256, L9 = 512, L10 = 1024, L11 = 2048;
country(1, 0, 50, L10);
country(20, 1, 49, L8 | L9 | L10);
country(27, 1, 49, L9);
country(30, 0, 49, L10);
country(31, 1, 49, L9);
country(32, 1, 49, L8 | L9);
country(33, 1, 49, L9);
country(34, 0, 49, L9);
country(39, 0, 48, L6 | L7 | L8 | L9 | L10 | L11);
country(40, 1, 49, L9);
country(41, 1, 49, L9);
country(44, 1, 49, L9 | L10);
country(45, 0, 49, L8);
country(46, 1, 49, L7 | L8 | L9);
country(47, 0, 49, L8);
country(48, 0, 49, L9);
country(49, 1, 49, L6 | L7 | L8 | L9 | L10 | L11);
country(51, 1, 49, L8 | L9);
country(52, 0, 49, L10);
country(55, 1, 49, L10 | L11);
country(56, 0, 49, L9);
country(60, 1, 49, L8 | L9 | L10);
country(61, 1, 49, L9);
country(64, 1, 49, L8 | L9 | L10);
country(65, 0, 49, L8);
country(66, 1, 49, L8 | L9);
country(81, 1, 49, L9 | L10);
country(82, 1, 49, L8 | L9 | L10);
country(84, 1, 49, L9 | L10);
country(86, 1, 49, L10 | L11);
country(90, 1, 49, L10);
country(91, 1, 49, L10);
country(92, 1, 49, L9 | L10);
country(94, 1, 49, L9);
country(212, 1, 49, L9);
country(234, 1, 49, L8 | L10);
country(254, 1, 49, L9);
country(351, 0, 49, L9);
country(353, 1, 49, L7 | L8 | L9);
country(380, 1, 49, L9);
country(420, 0, 49, L9);
country(852, 0, 49, L8);
country(886, 1, 49, L8 | L9);
country(966, 1, 49, L9);
country(971, 1, 49, L8 | L9);
country(972, 1, 49, L8 | L9);

// Reads src[0..end), whose last byte is an LF, and writes one answer line for
// each line into out. Returns the number of bytes written.
function normalize(src, end, out) {
  let i = 0; // the next byte of the input
  let o = 0; // where this line's answer begins
  while (i < end) {
    out[o] = 43; // the + of the answer
    const p = o + 1; // where the digits of the line begin
    let d = p; // where the next digit goes

    // Steps 1 to 3: every byte is written at d, and only a digit of the
    // number moves d on, so the next byte overwrites anything else.
    let s = START;
    do {
      const c = src[i++];
      const next = NEXT[s + KIND[c]];
      out[d] = c;
      d += next & 1;
      s = next >> 1;
    } while (s < END);

    if (s !== END) {
      const n = d - p;
      if (s === END_BARE && n === 10 && out[p] >= 50) {
        // Ten digits with no prefix, the first 2 to 9: a North American
        // national number. A 1 goes in front of them.
        for (let j = d; j > p; j--) out[j] = out[j - 1];
        out[p] = 49;
        out[d + 1] = 10;
        o = d + 2;
        continue;
      }
      // Step 4: the calling code. A valid number has 8 to 14 digits here,
      // the trunk 0 counted, so the three digits looked up are the line's.
      if (n >= 8 && n <= 14) {
        const info = INFO[out[p] * 100 + out[p + 1] * 10 + out[p + 2] - 5328];
        const q = p + (info >> 16 & 3); // where the national part begins
        // Step 5: one trunk 0 is dropped, the digits after it moved down.
        if ((info & 262144) !== 0 && out[q] === 48) {
          for (let j = q + 1; j < d; j++) out[j - 1] = out[j];
          d--;
        }
        // Step 6: the length and the first digit of the national number.
        if ((info >> d - q & 1) !== 0 && out[q] >= info >> 20) {
          out[d] = 10;
          o = d + 1;
          continue;
        }
      }
    }

    out[o] = 73; // INVALID
    out[o + 1] = 78;
    out[o + 2] = 86;
    out[o + 3] = 65;
    out[o + 4] = 76;
    out[o + 5] = 73;
    out[o + 6] = 68;
    out[o + 7] = 10;
    o += 8;
  }
  return o;
}

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR || '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR || '/output';
for (const name of fs.readdirSync(INPUT_DIR)) {
  if (!name.endsWith('.in')) continue;
  const fd = fs.openSync(INPUT_DIR + '/' + name, 'r');
  const size = fs.fstatSync(fd).size;
  const src = Buffer.allocUnsafe(size + 1);
  let end = 0;
  while (end < size) {
    const got = fs.readSync(fd, src, end, size - end, null);
    if (got === 0) break;
    end += got;
  }
  fs.closeSync(fd);
  // A last line without its LF is given one, so every line ends with an LF.
  if (end > 0 && src[end - 1] !== 10) src[end++] = 10;
  // An empty line (1 byte) becomes INVALID and its LF (8 bytes): 8 to 1 at most.
  const out = Buffer.allocUnsafe(end * 8 + 16);
  const length = end === 0 ? 0 : normalize(src, end, out);
  fs.writeFileSync(OUTPUT_DIR + '/' + name.slice(0, -3) + '.out', out.subarray(0, length));
}

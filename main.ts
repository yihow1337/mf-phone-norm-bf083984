// Fastest Phone Normalizer: one pass over the bytes of /input/<id>.in, the
// answers written to /output/<id>.out. No strings are built: the digits of a
// line go straight into the output buffer, and the line is judged in place.
const fs = require('node:fs');

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR || '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// What a byte that is no digit is: 0 anything else (INVALID), 1 noise, 2 LF,
// 3 the +, 4 CR, 5 a letter or # (where an extension must begin).
const KIND = new Uint8Array(256);
KIND[32] = KIND[9] = KIND[45] = KIND[46] = KIND[47] = KIND[40] = KIND[41] = 1;
KIND[10] = 2;
KIND[43] = 3;
KIND[13] = 4;
KIND[35] = 5;
for (let c = 65; c <= 90; c++) KIND[c] = KIND[c + 32] = 5;

// The table of calling codes, looked up by the first three digits after the
// prefix. An entry holds: bits 0-15 the allowed national number lengths (bit
// n set: n digits is a length), bits 16-17 the digits of the calling code,
// bit 18 a trunk prefix 0, bits 20-27 the least first digit of a national
// number as its byte (48: a 0 may begin it, Italy; 49: no 0; 50: no 0, no 1).
const INFO = new Int32Array(1000);
function country(code: number, trunk: number, least: number, lengths: number) {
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
function normalize(src: Uint8Array, end: number, out: Uint8Array): number {
  let i = 0; // the next byte of the input
  let o = 0; // where this line's answer begins
  while (i < end) {
    out[o] = 43; // the + of the answer
    let d = o + 1; // where the next digit of the line goes
    let plus = false;
    let ok = true;

    // Steps 1 and 2: the digits of the number part, the + and the extension.
    for (;;) {
      const c = src[i++];
      if (c >= 48 && c <= 57) {
        out[d++] = c;
        continue;
      }
      const k = KIND[c];
      if (k === 1) continue; // noise
      if (k === 2) break; // LF: the line is read
      if (k === 3) {
        // a +: only one, and no digit before it
        if (plus || d !== o + 1) ok = false;
        else {
          plus = true;
          continue;
        }
      } else if (k === 4) {
        // CR: not part of the line when the LF follows
        if (src[i] === 10) i++;
        else ok = false;
      } else if (k === 5) {
        // The first letter or #: from here to the end of the line there must
        // be a marker, blanks, 1 to 6 digits, blanks.
        let t = i;
        const m = c | 32;
        let marker = m === 120 || c === 35; // x or #
        if (m === 101 && (src[t] | 32) === 120 && (src[t + 1] | 32) === 116) {
          // ext, then a dot, or ension, or nothing more
          t += 2;
          marker = true;
          const u = src[t];
          if (u === 46) t++;
          else if ((u | 32) === 101) {
            if ((src[t + 1] | 32) === 110 && (src[t + 2] | 32) === 115 && (src[t + 3] | 32) === 105 && (src[t + 4] | 32) === 111 && (src[t + 5] | 32) === 110) t += 6;
            else marker = false;
          }
        }
        let u = src[t];
        while (u === 32 || u === 9) u = src[++t];
        const first = t;
        while (u >= 48 && u <= 57) u = src[++t];
        const count = t - first;
        while (u === 32 || u === 9) u = src[++t];
        if (u === 13) u = src[++t];
        if (marker && count >= 1 && count <= 6 && u === 10) i = t + 1;
        else {
          i = t;
          ok = false;
        }
      } else ok = false;
      break;
    }

    judged: {
      if (!ok) {
        while (src[i++] !== 10);
        break judged;
      }

      // Step 3: the international prefix.
      let p = o + 1; // where the calling code begins
      if (!plus) {
        const a = out[p];
        if (a === 48) {
          const b = out[p + 1];
          if (b === 48) p += 2;
          else if (b === 49 && out[p + 2] === 49) p += 3;
          else break judged;
        } else if (d - p === 10 && a >= 50) {
          // Ten digits, the first 2 to 9: a North American national number.
          for (let j = d; j > p; j--) out[j] = out[j - 1];
          out[p] = 49;
          out[d + 1] = 10;
          o = d + 2;
          continue;
        }
      }

      // Step 4: the calling code. A valid number has 8 to 14 digits from
      // here on, the trunk 0 counted, so the three digits read are the line's.
      const m = d - p;
      if (m < 8 || m > 14) break judged;
      const info = INFO[out[p] * 100 + out[p + 1] * 10 + out[p + 2] - 5328];
      if (info === 0) break judged;

      // Steps 5 and 6: the trunk prefix, then the national number.
      const e = p + (info >> 16 & 3); // the end of the calling code
      let q = e; // where the national number begins
      if ((info & 262144) !== 0 && out[q] === 48) q++;
      if ((info >> d - q & 1) === 0) break judged;
      if (out[q] < info >> 20) break judged;

      // Step 7: the answer, moved up against the + where digits were dropped.
      if (q === o + 1 + (e - p)) o = d;
      else {
        let w = o + 1;
        for (let j = p; j < e; j++) out[w++] = out[j];
        for (let j = q; j < d; j++) out[w++] = out[j];
        o = w;
      }
      out[o++] = 10;
      continue;
    }

    out[o] = 73;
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

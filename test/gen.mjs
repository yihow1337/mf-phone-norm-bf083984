// Seeded generator of test inputs: planned lines of every kind the rules name,
// plus mutated and purely random lines. Same seed, same bytes.
import { TABLE } from './reference.mjs';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MARKERS = ['x', 'ext', 'ext.', 'extension', '#'];
const SEPARATORS = [' ', ' ', ' ', '-', '.', '/', '\t', '  ', ' - ', '', ''];
const ODD = [',', ';', ':', '*', '_', '=', '!', '[', ']', '~', '&', '"', "'", '@', '%', '?', '|', '\\', '<', '>', '{', '}', '^', '`', '$'];
const FUZZ = '0123456789012345678901234567890123456789  \t-./()++xXeEtTnNsSiIoO##..,;:*_aZ';

export function generate(seed, count, crlf) {
  const r = rng(seed);
  const int = (n) => Math.floor(r() * n);
  const pick = (a) => a[int(a.length)];
  const chance = (p) => r() < p;
  const digits = (n, first) => {
    let s = '';
    for (let i = 0; i < n; i++) s += i === 0 && first !== undefined ? first : String(int(10));
    return s;
  };
  const mixCase = (s) => {
    let o = '';
    for (const ch of s) o += chance(0.5) ? ch.toUpperCase() : ch.toLowerCase();
    return o;
  };
  // Split a digit string into groups joined by separators.
  const group = (s) => {
    if (chance(0.15)) return s;
    let o = '';
    let i = 0;
    const sep = chance(0.6) ? pick(SEPARATORS) : null;
    while (i < s.length) {
      const n = 1 + int(4);
      o += s.slice(i, i + n);
      i += n;
      if (i < s.length) o += sep === null ? pick(SEPARATORS) : sep;
    }
    return o;
  };
  const extension = () => {
    const blank = () => (chance(0.5) ? '' : pick([' ', '  ', '\t', ' \t']));
    return pick(['', ' ', ' ', '  ', '\t']) + mixCase(pick(MARKERS)) + blank() + digits(1 + int(6)) + blank();
  };
  const badTail = () => {
    const m = mixCase(pick(MARKERS));
    return ' ' + pick([
      m, m + ' ', m + digits(7 + int(3)), m + digits(2) + ' ' + digits(2), m + ': ' + digits(2),
      m + '-' + digits(3), m + '.' + digits(3), m + digits(2) + ' ' + m + digits(2), 'extn ' + digits(2),
      'ex ' + digits(2), 'xt' + digits(2), 'e' + digits(2), 'ext..' + digits(2), 'extension.' + digits(2),
      'extensio ' + digits(2), 'extensions ' + digits(2), '(home)', 'mobile', 'x' + digits(2) + 'x',
      m + digits(3) + ',', m + ' ' + digits(2) + '-', m + '+' + digits(2), 'p' + digits(3), '##' + digits(2),
      'x x' + digits(2), 'ext ext' + digits(1), 'tel', m + ' (' + digits(2) + ')',
    ]);
  };
  const national = (row, len) => {
    const first = row[0] === '1' ? String(2 + int(8)) : row[0] === '39' && chance(0.4) ? '0' : String(1 + int(9));
    return digits(len, first);
  };
  const prefix = (code) => {
    const k = int(10);
    if (k < 4) return pick(['+', '+', '+ ', '(+', '+(', ' +']) + code + (chance(0.2) ? ')' : '');
    if (k < 6) return '00' + pick(['', ' ', '-']) + code;
    if (k < 8) return '011' + pick(['', ' ', '-']) + code;
    return code;
  };

  const planned = () => {
    const row = pick(TABLE);
    const [code, trunk, lengths] = row;
    const kind = int(40);
    const len = pick(lengths);
    const sp = () => pick(['', ' ', ' ', '-', '.', ' (', '/']);
    let s;
    switch (kind) {
      case 0: // one digit short of the shortest, or past the longest
        s = prefix(code) + sp() + group(national(row, chance(0.5) ? lengths[0] - 1 - int(2) : lengths[lengths.length - 1] + 1 + int(2)));
        break;
      case 1: { // a length between two allowed ones, or any length at all
        s = prefix(code) + sp() + group(national(row, 4 + int(10)));
        break;
      }
      case 2: // two zeros after the code
        s = prefix(code) + sp() + pick(['00', '0 0', '(0)0', '(0)(0)']) + group(national(row, len));
        break;
      case 3: // a zero after the code, trunk or not
        s = prefix(code) + sp() + pick(['0', '(0)', '(0) ', '0 ']) + group(national(row, len));
        break;
      case 4: // a national number with a trunk 0 and no country
        s = '0' + group(national(row, len));
        break;
      case 5: // two prefixes
        s = pick(['+00', '+011', '+0', '000', '011 00', '00 011', '0011', '+ 00 ', '++', '+ +']) + sp() + code + sp() + group(national(row, len));
        break;
      case 6: // another country's dialling prefix
        s = pick(['0011', '010', '810', '009', '001', '0', '01', '0111', '0100', '119']) + sp() + code + sp() + group(national(row, len));
        break;
      case 7: // one character that is no noise
        s = prefix(code) + sp() + group(national(row, len));
        { const at = int(s.length + 1); s = s.slice(0, at) + pick(ODD) + s.slice(at); }
        break;
      case 8: // a + in the wrong place
        s = prefix(code) + sp() + group(national(row, len));
        { const at = int(s.length + 1); s = s.slice(0, at) + '+' + s.slice(at); }
        break;
      case 9: // a tail that is no extension
        s = prefix(code) + sp() + group(national(row, len)) + badTail();
        break;
      case 10: // a word before the number, or letters inside it
        s = prefix(code) + sp() + group(national(row, len));
        s = chance(0.5) ? pick(['tel ', 'Tel: ', 'x ', '# ', 'ext 5 ', 'phone']) + s : s.slice(0, 3) + pick(['x', 'e', 'O', 'l', '#']) + s.slice(3);
        break;
      case 11: // ten digits with no prefix
        s = group(digits(10, chance(0.8) ? String(2 + int(8)) : pick(['0', '1'])));
        break;
      case 12: // ten digits with no prefix that begin with a calling code
        s = group((code + digits(10)).slice(0, 10));
        break;
      case 13: // local numbers and other short or long runs of digits
        s = group(digits(1 + int(chance(0.8) ? 9 : 22)));
        break;
      case 14: // nothing, blanks, noise alone
        s = pick(['', '', ' ', '   ', '\t', ' \t ', '+', '( ) -', '-', '()', '+ ', '.', '/', '+()', ' + ']);
        break;
      case 15: // a calling code outside the table
        s = pick(['+', '00', '011', '']) + pick(['7', '36', '358', '21', '23', '25', '35', '38', '42', '85', '88', '96', '97', '43', '62', '63', '93', '95', '98', '53', '54', '57', '58', '28', '29', '22', '211', '213', '233', '235', '350', '352', '381', '421', '850', '853', '880', '965', '970', '973']) + ' ' + group(digits(6 + int(6), String(1 + int(9))));
        break;
      case 16: // +1 numbers that begin with 0 or 1
        s = pick(['+1', '1', '001', '0111', '+1 ']) + sp() + group(digits(10, pick(['0', '1', '1', '2', '9'])));
        break;
      case 17: // an extension alone, or after noise
        s = pick(['', ' ', '(', '+']) + extension().trim();
        break;
      default: { // a valid number, written every way
        const nat = national(row, len);
        const zero = trunk && chance(0.35) ? pick(['0', '(0)', '(0) ', '0 ', '0-']) : '';
        s = prefix(code) + sp() + zero + group(nat);
        if (chance(0.15)) s = pick([' ', '  ', '\t', '(']) + s;
        if (chance(0.15)) s += pick([' ', '  ', '\t', ')', '.', ' -']);
      }
    }
    if (kind !== 9 && kind !== 17 && chance(0.25)) s += extension();
    return s;
  };

  const mutate = (s) => {
    const n = 1 + int(2);
    for (let i = 0; i < n; i++) {
      const at = int(s.length + 1);
      const k = int(4);
      if (k === 0) s = s.slice(0, at) + pick(FUZZ) + s.slice(at);
      else if (k === 1) s = s.slice(0, at) + s.slice(at + 1);
      else if (k === 2) s = s.slice(0, at) + pick(FUZZ) + s.slice(at + 1);
      else s = s.slice(0, at) + String.fromCharCode(32 + int(95)) + s.slice(at);
    }
    return s;
  };

  const random = () => {
    let s = '';
    const n = int(chance(0.9) ? 26 : 65);
    for (let i = 0; i < n; i++) s += chance(0.97) ? pick(FUZZ) : String.fromCharCode(32 + int(95));
    return s;
  };

  let text = '';
  for (let i = 0; i < count; i++) {
    const k = r();
    let line = k < 0.7 ? planned() : k < 0.88 ? mutate(planned()) : random();
    if (line.length > 64) line = line.slice(0, 64);
    const cr = crlf === 'all' || (crlf === 'some' && chance(0.3));
    text += line + (cr ? '\r\n' : '\n');
  }
  return text;
}

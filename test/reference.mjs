// Slow, literal reading of the seven steps of the rules. It is the oracle the
// fast program is compared with; it is never run by the entry itself.

// [calling code, trunk prefix 0?, allowed national number lengths]
export const TABLE = [
  ['1', false, [10]],
  ['20', true, [8, 9, 10]],
  ['27', true, [9]],
  ['30', false, [10]],
  ['31', true, [9]],
  ['32', true, [8, 9]],
  ['33', true, [9]],
  ['34', false, [9]],
  ['39', false, [6, 7, 8, 9, 10, 11]],
  ['40', true, [9]],
  ['41', true, [9]],
  ['44', true, [9, 10]],
  ['45', false, [8]],
  ['46', true, [7, 8, 9]],
  ['47', false, [8]],
  ['48', false, [9]],
  ['49', true, [6, 7, 8, 9, 10, 11]],
  ['51', true, [8, 9]],
  ['52', false, [10]],
  ['55', true, [10, 11]],
  ['56', false, [9]],
  ['60', true, [8, 9, 10]],
  ['61', true, [9]],
  ['64', true, [8, 9, 10]],
  ['65', false, [8]],
  ['66', true, [8, 9]],
  ['81', true, [9, 10]],
  ['82', true, [8, 9, 10]],
  ['84', true, [9, 10]],
  ['86', true, [10, 11]],
  ['90', true, [10]],
  ['91', true, [10]],
  ['92', true, [9, 10]],
  ['94', true, [9]],
  ['212', true, [9]],
  ['234', true, [8, 10]],
  ['254', true, [9]],
  ['351', false, [9]],
  ['353', true, [7, 8, 9]],
  ['380', true, [9]],
  ['420', false, [9]],
  ['852', false, [8]],
  ['886', true, [8, 9]],
  ['966', true, [9]],
  ['971', true, [8, 9]],
  ['972', true, [8, 9]],
];

const NOISE = ' \t-./()';
const EXTENSION = /^(?:x|ext|ext\.|extension|#)[ \t]*[0-9]{1,6}[ \t]*$/i;

export function normalizeLine(line) {
  // Step 1: the extension.
  let numberPart = line;
  const first = /[A-Za-z#]/.exec(line);
  if (first !== null) {
    const tail = line.slice(first.index);
    if (!EXTENSION.test(tail)) return 'INVALID';
    numberPart = line.slice(0, first.index);
  }

  // Step 2: the characters.
  let digits = '';
  let plus = false;
  for (const ch of numberPart) {
    if (ch >= '0' && ch <= '9') {
      digits += ch;
    } else if (ch === '+') {
      if (plus || digits.length > 0) return 'INVALID';
      plus = true;
    } else if (!NOISE.includes(ch)) {
      return 'INVALID';
    }
  }
  if (digits.length === 0) return 'INVALID';

  // Step 3: the international prefix.
  let rest;
  if (plus) {
    rest = digits;
  } else if (digits.startsWith('00')) {
    rest = digits.slice(2);
  } else if (digits.startsWith('011')) {
    rest = digits.slice(3);
  } else if (digits.startsWith('0')) {
    return 'INVALID';
  } else if (digits.length === 10 && digits[0] >= '2' && digits[0] <= '9') {
    return '+1' + digits;
  } else {
    rest = digits;
  }

  // Step 4: the calling code.
  const row = TABLE.find((r) => rest.startsWith(r[0]));
  if (row === undefined) return 'INVALID';
  const [code, trunk, lengths] = row;
  let national = rest.slice(code.length);

  // Step 5: the trunk prefix.
  if (trunk && national.startsWith('0')) national = national.slice(1);

  // Step 6: the national number.
  if (!lengths.includes(national.length)) return 'INVALID';
  if (national[0] === '0' && code !== '39') return 'INVALID';
  if (code === '1' && !(national[0] >= '2' && national[0] <= '9')) return 'INVALID';

  // Step 7: the answer.
  return '+' + code + national;
}

// The whole file: one answer per line, LF after each. A CR before the LF is
// not part of the line, and nothing follows the last LF.
export function normalizeText(text) {
  if (text.length === 0) return '';
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  let out = '';
  for (let line of lines) {
    if (line.endsWith('\r')) line = line.slice(0, -1);
    out += normalizeLine(line) + '\n';
  }
  return out;
}

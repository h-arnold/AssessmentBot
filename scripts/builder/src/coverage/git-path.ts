const GIT_PATH_QUOTE = '"';
const GIT_PATH_TRAILING_SEPARATOR = '\t';
const GIT_ESCAPE_PREFIX = '\\';
const QUOTE_LENGTH = 1;
const MAX_OCTAL_DIGITS = 3;
const OCTAL_RADIX = 8;
const SIMPLE_ESCAPES = new Map<string, string>([
  ['a', '\u0007'],
  ['b', '\b'],
  ['t', '\t'],
  ['n', '\n'],
  ['v', '\v'],
  ['f', '\f'],
  ['r', '\r'],
  ['"', '"'],
  ['\\', '\\'],
]);

/**
 * Decodes a git path header value, including C-quoted values.
 *
 * Git C-quotes paths containing special characters, for example
 * `"b/dir/na\303\257ve.txt"`. Octal escapes represent raw bytes and are
 * decoded as UTF-8.
 *
 * @param {string} headerValue - Raw path value from a diff header.
 * @returns {string} Decoded path.
 */
export function decodeGitPath(headerValue: string): string {
  if (!headerValue.startsWith(GIT_PATH_QUOTE)) {
    return headerValue;
  }

  const withoutTrailingTab = headerValue.endsWith(GIT_PATH_TRAILING_SEPARATOR)
    ? headerValue.slice(0, -QUOTE_LENGTH)
    : headerValue;

  if (
    withoutTrailingTab.length <= QUOTE_LENGTH ||
    !withoutTrailingTab.endsWith(GIT_PATH_QUOTE)
  ) {
    return headerValue;
  }

  return decodeGitQuotedPath(withoutTrailingTab.slice(QUOTE_LENGTH, -QUOTE_LENGTH));
}

/**
 * Decodes the body of a git C-quoted path into UTF-8 text.
 *
 * Octal escapes represent raw bytes, so they are collected as bytes and
 * decoded together with any literal text at the end.
 *
 * @param {string} quotedPath - Quoted path body without surrounding quotes.
 * @returns {string} Decoded path.
 */
function decodeGitQuotedPath(quotedPath: string): string {
  const bytes: number[] = [];
  let literalRun = '';

  for (let index = 0; index < quotedPath.length; index += 1) {
    const character = quotedPath.at(index);
    if (character !== GIT_ESCAPE_PREFIX) {
      literalRun += character ?? '';
      continue;
    }

    flushLiteralRun(bytes, literalRun);
    literalRun = '';

    const octalEscape = readOctalEscape(quotedPath, index + QUOTE_LENGTH);
    if (octalEscape !== null) {
      bytes.push(octalEscape.value);
      index += octalEscape.digits;
      continue;
    }

    const escapedCharacter = quotedPath.at(index + QUOTE_LENGTH);
    if (escapedCharacter === undefined) {
      literalRun += character;
      continue;
    }

    literalRun += SIMPLE_ESCAPES.get(escapedCharacter) ?? escapedCharacter;
    index += QUOTE_LENGTH;
  }

  flushLiteralRun(bytes, literalRun);

  return Buffer.from(bytes).toString('utf8');
}

/**
 * Appends a run of literal text to a byte buffer as UTF-8.
 *
 * @param {number[]} bytes - Byte accumulator.
 * @param {string} literalRun - Literal text to append.
 * @returns {void}
 */
function flushLiteralRun(bytes: number[], literalRun: string): void {
  if (literalRun.length === 0) {
    return;
  }

  bytes.push(...Buffer.from(literalRun, 'utf8'));
}

/**
 * Reads an octal escape sequence from a C-quoted path.
 *
 * @param {string} value - Quoted path body.
 * @param {number} startIndex - Index of the first potential octal digit.
 * @returns {{ value: number; digits: number } | null} Decoded byte and digit count.
 */
function readOctalEscape(
  value: string,
  startIndex: number
): { value: number; digits: number } | null {
  let digits = '';

  for (let offset = 0; offset < MAX_OCTAL_DIGITS; offset += 1) {
    const candidate = value.at(startIndex + offset);
    if (candidate === undefined || candidate < '0' || candidate > '7') {
      break;
    }
    digits += candidate;
  }

  if (digits.length === 0) {
    return null;
  }

  return { value: Number.parseInt(digits, OCTAL_RADIX), digits: digits.length };
}

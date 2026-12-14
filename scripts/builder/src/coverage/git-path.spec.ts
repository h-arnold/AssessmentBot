import { describe, expect, it } from 'vitest';

import { decodeGitPath } from './git-path.js';

describe('decodeGitPath', () => {
  it('returns unquoted paths unchanged', () => {
    expect(decodeGitPath('b/src/example.ts')).toBe('b/src/example.ts');
    expect(decodeGitPath('b/dir with space/example.ts')).toBe('b/dir with space/example.ts');
  });

  it('reconstructs UTF-8 from octal escapes', () => {
    expect(decodeGitPath(String.raw`"b/na\303\257ve.txt"`)).toBe('b/naïve.txt');
  });

  it('decodes escaped quotes and backslashes', () => {
    expect(decodeGitPath(String.raw`"b/quote\"name.ts"`)).toBe('b/quote"name.ts');
    expect(decodeGitPath(String.raw`"b/back\\slash.ts"`)).toBe(String.raw`b/back\slash.ts`);
  });

  it('decodes escaped tabs', () => {
    expect(decodeGitPath(String.raw`"b/tab\tname.ts"`)).toBe('b/tab\tname.ts');
  });

  it('mixes octal escapes with literal runs', () => {
    expect(decodeGitPath(String.raw`"b/mixed\303\257-literal.txt"`)).toBe('b/mixedï-literal.txt');
  });

  it('strips a trailing tab after a quoted value', () => {
    expect(decodeGitPath('"b/example.ts"\t')).toBe('b/example.ts');
  });

  it('returns unterminated quoted values unchanged', () => {
    expect(decodeGitPath('"b/unterminated.ts')).toBe('"b/unterminated.ts');
  });

  it('keeps an unknown escaped character literally', () => {
    expect(decodeGitPath(String.raw`"b/unknown\qescape.ts"`)).toBe('b/unknownqescape.ts');
  });
});

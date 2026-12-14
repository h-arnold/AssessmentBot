import { describe, expect, it } from 'vitest';

import { UNNAMED_CLASS_LABEL, resolveClassDisplayName } from './classDisplay';

describe('classDisplay', () => {
  it('resolves a nullish class name to the shared unnamed-class label', () => {
    expect(UNNAMED_CLASS_LABEL).toBe('(unnamed class)');
    expect(resolveClassDisplayName(null)).toBe(UNNAMED_CLASS_LABEL);
    expect(resolveClassDisplayName(undefined)).toBe(UNNAMED_CLASS_LABEL);
  });

  it('returns a defined class name unchanged', () => {
    expect(resolveClassDisplayName('7A')).toBe('7A');
  });
});

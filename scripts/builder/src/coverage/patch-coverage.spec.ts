import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  computePatchCoverage,
  evaluatePatchCoverage,
  formatPatchCoverageReport,
  parseUnifiedDiff,
  type PatchCoverageResult,
} from './patch-coverage.js';
import type { IstanbulFileCoverage } from './patch-coverage.zod.js';

const SECOND_LINE = 2;
const THIRD_LINE = 3;
const FOURTH_LINE = 4;
const FIFTH_LINE = 5;
const SEVENTH_LINE = 7;
const EIGHTH_LINE = 8;
const NINTH_LINE = 9;
const ELEVENTH_LINE = 11;
const TWELFTH_LINE = 12;

const SECOND_HIT_COUNT = 2;
const THIRD_HIT_COUNT = 3;

const TWO_STATEMENTS = 2;
const TEN_STATEMENTS = 10;
const NINE_COVERED_STATEMENTS = 9;
const EIGHT_COVERED_STATEMENTS = 8;

const PASS_THRESHOLD = 90;
const LOWER_THRESHOLD = 60;

type StatementFixture = {
  id: string;
  start: number;
  end: number;
  hits: number;
};

/**
 * Builds an Istanbul coverage entry from compact statement fixtures.
 *
 * @param {StatementFixture[]} statements - Statement fixtures.
 * @returns {IstanbulFileCoverage} Coverage entry for one file.
 */
function coverageEntry(statements: StatementFixture[]): IstanbulFileCoverage {
  return {
    statementMap: Object.fromEntries(
      statements.map((statement) => [
        statement.id,
        { start: { line: statement.start }, end: { line: statement.end } },
      ])
    ),
    s: Object.fromEntries(statements.map((statement) => [statement.id, statement.hits])),
  };
}

/**
 * Builds a patch-coverage result with the supplied totals.
 *
 * @param {number} coveredStatements - Covered statement count.
 * @param {number} totalStatements - Total statement count.
 * @returns {PatchCoverageResult} Patch-coverage result.
 */
function coverageResult(coveredStatements: number, totalStatements: number): PatchCoverageResult {
  return { files: [], coveredStatements, totalStatements, missingCoverageFiles: [] };
}

describe('parseUnifiedDiff', () => {
  it('returns an empty map for empty diff text', () => {
    expect(parseUnifiedDiff('')).toEqual(new Map());
  });

  it('parses a single hunk into added line numbers', () => {
    const diff = [
      'diff --git a/src/example.ts b/src/example.ts',
      'index 1111111..2222222 100644',
      '--- a/src/example.ts',
      '+++ b/src/example.ts',
      '@@ -1,1 +1,2 @@',
      '-old line',
      '+new line',
      '+another line',
    ].join('\n');

    expect(parseUnifiedDiff(diff)).toEqual(
      new Map([['src/example.ts', new Set([1, SECOND_LINE])]])
    );
  });

  it('accumulates multiple hunks for the same file', () => {
    const diff = [
      'diff --git a/src/example.ts b/src/example.ts',
      '--- a/src/example.ts',
      '+++ b/src/example.ts',
      '@@ -1 +1 @@',
      '-old',
      '+new',
      '@@ -10,0 +11,2 @@',
      '+first',
      '+second',
    ].join('\n');

    expect(parseUnifiedDiff(diff)).toEqual(
      new Map([['src/example.ts', new Set([1, ELEVENTH_LINE, TWELFTH_LINE])]])
    );
  });

  it('parses multiple files in one diff', () => {
    const diff = [
      'diff --git a/src/first.ts b/src/first.ts',
      '--- a/src/first.ts',
      '+++ b/src/first.ts',
      '@@ -2 +2 @@',
      '-old',
      '+new',
      'diff --git a/src/second.ts b/src/second.ts',
      '--- a/src/second.ts',
      '+++ b/src/second.ts',
      '@@ -7,0 +8 @@',
      '+added',
    ].join('\n');

    expect(parseUnifiedDiff(diff)).toEqual(
      new Map([
        ['src/first.ts', new Set([SECOND_LINE])],
        ['src/second.ts', new Set([EIGHTH_LINE])],
      ])
    );
  });

  it('parses new files', () => {
    const diff = [
      'diff --git a/src/new.ts b/src/new.ts',
      'new file mode 100644',
      'index 0000000..1111111',
      '--- /dev/null',
      '+++ b/src/new.ts',
      '@@ -0,0 +1,2 @@',
      '+one',
      '+two',
    ].join('\n');

    expect(parseUnifiedDiff(diff)).toEqual(new Map([['src/new.ts', new Set([1, SECOND_LINE])]]));
  });

  it('does not treat hunk content that looks like a file header as a new file', () => {
    const diff = [
      'diff --git a/src/example.ts b/src/example.ts',
      '--- a/src/example.ts',
      '+++ b/src/example.ts',
      '@@ -1,1 +1,1 @@',
      '-old line',
      '+++ still example.ts content',
    ].join('\n');

    expect(parseUnifiedDiff(diff)).toEqual(new Map([['src/example.ts', new Set([1])]]));
  });

  it('skips deleted files', () => {
    const diff = [
      'diff --git a/src/deleted.ts b/src/deleted.ts',
      'deleted file mode 100644',
      'index 1111111..0000000',
      '--- a/src/deleted.ts',
      '+++ /dev/null',
      '@@ -1,2 +0,0 @@',
      '-one',
      '-two',
    ].join('\n');

    expect(parseUnifiedDiff(diff).size).toBe(0);
  });

  it('skips binary file markers and keeps parsing later files', () => {
    const diff = [
      'diff --git a/assets/logo.png b/assets/logo.png',
      'index 1111111..2222222 100644',
      'Binary files a/assets/logo.png and b/assets/logo.png differ',
      'diff --git a/src/after.ts b/src/after.ts',
      '--- a/src/after.ts',
      '+++ b/src/after.ts',
      '@@ -3 +3 @@',
      '-old',
      '+new',
    ].join('\n');

    expect(parseUnifiedDiff(diff)).toEqual(new Map([['src/after.ts', new Set([THIRD_LINE])]]));
  });

  it('preserves spaces in file paths', () => {
    const diff = [
      'diff --git a/src/my component.ts b/src/my component.ts',
      '--- a/src/my component.ts',
      '+++ b/src/my component.ts',
      '@@ -4 +4 @@',
      '-old',
      '+new',
    ].join('\n');

    expect(parseUnifiedDiff(diff)).toEqual(
      new Map([['src/my component.ts', new Set([FOURTH_LINE])]])
    );
  });

  it('decodes git-quoted file paths', () => {
    const diff = [
      String.raw`diff --git "a/dir with space/na\303\257ve.txt" "b/dir with space/na\303\257ve.txt"`,
      String.raw`--- "a/dir with space/na\303\257ve.txt"`,
      String.raw`+++ "b/dir with space/na\303\257ve.txt"` + '\t',
      '@@ -1 +1 @@',
      '-old',
      '+new',
    ].join('\n');

    expect(parseUnifiedDiff(diff)).toEqual(
      new Map([['dir with space/naïve.txt', new Set([1])]])
    );
  });

  it('parses CRLF diff input', () => {
    const diff = [
      'diff --git a/src/example.ts b/src/example.ts',
      '--- a/src/example.ts',
      '+++ b/src/example.ts',
      '@@ -2 +2 @@',
      '-old',
      '+new',
    ].join('\r\n');

    expect(parseUnifiedDiff(diff)).toEqual(new Map([['src/example.ts', new Set([SECOND_LINE])]]));
  });

  it('ignores the no-newline marker', () => {
    const diff = [
      'diff --git a/src/example.ts b/src/example.ts',
      '--- a/src/example.ts',
      '+++ b/src/example.ts',
      '@@ -1,1 +1,1 @@',
      '-old',
      '+new',
      String.raw`\ No newline at end of file`,
    ].join('\n');

    expect(parseUnifiedDiff(diff)).toEqual(new Map([['src/example.ts', new Set([1])]]));
  });

  it('treats a hunk header without a count as one added line', () => {
    const diff = [
      'diff --git a/src/example.ts b/src/example.ts',
      '--- a/src/example.ts',
      '+++ b/src/example.ts',
      '@@ -5 +5 @@',
      '-old',
      '+new',
    ].join('\n');

    expect(parseUnifiedDiff(diff)).toEqual(new Map([['src/example.ts', new Set([FIFTH_LINE])]]));
  });

  it('does not record files without added lines', () => {
    const diff = [
      'diff --git a/src/renamed.ts b/src/renamed.ts',
      'similarity index 100%',
      'rename from src/original.ts',
      'rename to src/renamed.ts',
      'diff --git a/src/removed-lines.ts b/src/removed-lines.ts',
      '--- a/src/removed-lines.ts',
      '+++ b/src/removed-lines.ts',
      '@@ -1,2 +0,0 @@',
      '-one',
      '-two',
    ].join('\n');

    expect(parseUnifiedDiff(diff).size).toBe(0);
  });
});

describe('computePatchCoverage', () => {
  it('matches statements that overlap a changed line rather than only their start line', () => {
    const coverageByFile = {
      [path.resolve('src/example.ts')]: coverageEntry([
        { id: '0', start: FIFTH_LINE, end: EIGHTH_LINE, hits: 1 },
      ]),
    };

    const overlapping = computePatchCoverage({
      changedLinesByFile: new Map([['src/example.ts', new Set([SEVENTH_LINE])]]),
      coverageByFile,
    });
    expect(overlapping.coveredStatements).toBe(1);
    expect(overlapping.totalStatements).toBe(1);

    const outsideRange = computePatchCoverage({
      changedLinesByFile: new Map([['src/example.ts', new Set([NINTH_LINE])]]),
      coverageByFile,
    });
    expect(outsideRange.coveredStatements).toBe(0);
    expect(outsideRange.totalStatements).toBe(0);
  });

  it('counts covered and uncovered changed statements separately', () => {
    const result = computePatchCoverage({
      changedLinesByFile: new Map([['src/example.ts', new Set([1, SECOND_LINE])]]),
      coverageByFile: {
        [path.resolve('src/example.ts')]: coverageEntry([
          { id: '0', start: 1, end: 1, hits: THIRD_HIT_COUNT },
          { id: '1', start: SECOND_LINE, end: SECOND_LINE, hits: 0 },
        ]),
      },
    });

    expect(result.files).toEqual([
      { file: 'src/example.ts', coveredStatements: 1, totalStatements: TWO_STATEMENTS },
    ]);
    expect(result.coveredStatements).toBe(1);
    expect(result.totalStatements).toBe(TWO_STATEMENTS);
  });

  it('collects changed files without coverage data and excludes them from totals', () => {
    const result = computePatchCoverage({
      changedLinesByFile: new Map([
        ['src/covered.ts', new Set([1])],
        ['src/missing.ts', new Set([FOURTH_LINE])],
      ]),
      coverageByFile: {
        [path.resolve('src/covered.ts')]: coverageEntry([{ id: '0', start: 1, end: 1, hits: 1 }]),
      },
    });

    expect(result.missingCoverageFiles).toEqual(['src/missing.ts']);
    expect(result.files).toEqual([
      { file: 'src/covered.ts', coveredStatements: 1, totalStatements: 1 },
    ]);
    expect(result.totalStatements).toBe(1);
  });

  it('normalises relative coverage keys and absolute changed paths before matching', () => {
    const absolutePath = path.resolve('src/relative.ts');
    const result = computePatchCoverage({
      changedLinesByFile: new Map([[absolutePath, new Set([THIRD_LINE])]]),
      coverageByFile: {
        'src/relative.ts': coverageEntry([
          { id: '0', start: THIRD_LINE, end: THIRD_LINE, hits: SECOND_HIT_COUNT },
        ]),
      },
    });

    expect(result.missingCoverageFiles).toEqual([]);
    expect(result.coveredStatements).toBe(1);
    expect(result.totalStatements).toBe(1);
  });
});

describe('evaluatePatchCoverage', () => {
  it('passes an empty changed-statement set', () => {
    expect(evaluatePatchCoverage(coverageResult(0, 0), PASS_THRESHOLD)).toEqual({
      passed: true,
      percentage: 100,
    });
  });

  it('passes when the percentage is exactly at the threshold', () => {
    expect(
      evaluatePatchCoverage(
        coverageResult(NINE_COVERED_STATEMENTS, TEN_STATEMENTS),
        PASS_THRESHOLD
      )
    ).toEqual({ passed: true, percentage: PASS_THRESHOLD });
  });

  it('fails when the percentage is below the threshold', () => {
    expect(
      evaluatePatchCoverage(
        coverageResult(EIGHT_COVERED_STATEMENTS, TEN_STATEMENTS),
        PASS_THRESHOLD
      )
    ).toEqual({ passed: false, percentage: 80 });
  });
});

describe('formatPatchCoverageReport', () => {
  it('formats per-file totals, missing coverage data and a PASS line', () => {
    const result: PatchCoverageResult = {
      files: [
        { file: 'src/example.ts', coveredStatements: 1, totalStatements: TWO_STATEMENTS },
        { file: 'src/other.ts', coveredStatements: 1, totalStatements: 1 },
      ],
      coveredStatements: TWO_STATEMENTS,
      totalStatements: 3,
      missingCoverageFiles: ['src/missing.ts'],
    };

    const report = formatPatchCoverageReport(result, LOWER_THRESHOLD);

    expect(report).toContain('Patch coverage (threshold 60%):');
    expect(report).toContain('  src/example.ts: 1/2 statements covered');
    expect(report).toContain('  src/missing.ts: no coverage data');
    expect(report).toContain('Total: 2/3 statements covered (66.67%)');
    expect(report.endsWith('PASS: patch coverage 66.67% meets threshold 60%')).toBe(true);
  });

  it('ends with a FAIL line when the percentage is below the threshold', () => {
    const report = formatPatchCoverageReport(
      coverageResult(1, TWO_STATEMENTS),
      PASS_THRESHOLD
    );

    expect(report.endsWith('FAIL: patch coverage 50% is below threshold 90%')).toBe(true);
  });
});

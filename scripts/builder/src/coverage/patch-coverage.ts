import path from 'node:path';

import { decodeGitPath } from './git-path.js';
import type {
  CoverageByFile,
  IstanbulFileCoverage,
  IstanbulStatementLocation,
} from './patch-coverage.zod.js';

/**
 * Patch-coverage summary for a single changed file.
 */
export type PatchCoverageFile = {
  file: string;
  coveredStatements: number;
  totalStatements: number;
};

/**
 * Aggregate patch-coverage result for a diff.
 */
export type PatchCoverageResult = {
  files: PatchCoverageFile[];
  coveredStatements: number;
  totalStatements: number;
  missingCoverageFiles: string[];
};

/**
 * Inputs for computing patch coverage.
 */
export type ComputePatchCoverageOptions = {
  changedLinesByFile: Map<string, Set<number>>;
  coverageByFile: CoverageByFile;
};

/**
 * Threshold evaluation for a patch-coverage result.
 */
export type PatchCoverageEvaluation = {
  passed: boolean;
  percentage: number;
};

const DIFF_HEADER_PREFIX = 'diff --git ';
const NEW_FILE_HEADER_PREFIX = '+++ ';
const NEW_FILE_PATH_PREFIX = 'b/';
const DEV_NULL_PATH = '/dev/null';
const BINARY_FILES_PREFIX = 'Binary files ';
const GIT_BINARY_PATCH_HEADER = 'GIT binary patch';
const HUNK_HEADER_PREFIX = '@@ ';
const HUNK_RANGE_SEPARATOR = ' @@';
const OLD_RANGE_PREFIX = '-';
const NEW_RANGE_PREFIX = '+';
const RANGE_TOKEN_SEPARATOR = ' ';
const RANGE_VALUE_SEPARATOR = ',';
const DEFAULT_HUNK_LINE_COUNT = 1;
const PERCENTAGE_SCALE = 100;
const PERCENTAGE_DECIMAL_PLACES = 2;

type HunkRange = {
  oldCount: number;
  newStart: number;
  newCount: number;
};

/**
 * Parses `git diff --unified=0` output into changed line numbers per file.
 *
 * Only added lines on the new side of the diff are recorded. Deleted files,
 * binary files and rename-only entries produce no map entry.
 *
 * @param {string} diffText - Unified diff text produced with zero context.
 * @returns {Map<string, Set<number>>} Repo-relative file paths mapped to changed line numbers.
 */
export function parseUnifiedDiff(diffText: string): Map<string, Set<number>> {
  const changedLinesByFile = new Map<string, Set<number>>();
  let currentFile: string | null = null;
  let remainingHunkLines = 0;

  for (const line of diffText.split(/\r?\n/u)) {
    if (remainingHunkLines > 0) {
      remainingHunkLines -= 1;
      continue;
    }

    if (isFileBoundaryLine(line)) {
      currentFile = null;
      continue;
    }

    if (line.startsWith(NEW_FILE_HEADER_PREFIX)) {
      currentFile = parseNewFilePath(line.slice(NEW_FILE_HEADER_PREFIX.length));
      continue;
    }

    if (currentFile === null) {
      continue;
    }

    const hunkRange = parseHunkRange(line);
    if (hunkRange !== null) {
      addChangedLines(changedLinesByFile, currentFile, hunkRange);
      remainingHunkLines = hunkRange.oldCount + hunkRange.newCount;
    }
  }

  return changedLinesByFile;
}

/**
 * Detects diff lines that end the current file section.
 *
 * @param {string} line - Diff line to inspect.
 * @returns {boolean} `true` for diff headers and binary-file markers.
 */
function isFileBoundaryLine(line: string): boolean {
  return (
    line.startsWith(DIFF_HEADER_PREFIX) ||
    line.startsWith(BINARY_FILES_PREFIX) ||
    line === GIT_BINARY_PATCH_HEADER
  );
}

/**
 * Extracts the repo-relative new-side path from a `+++` diff header value.
 *
 * Git may C-quote paths containing special characters, for example
 * `"b/dir/na\303\257ve.txt"`. Quoted values are decoded to their UTF-8 form.
 *
 * @param {string} headerValue - Header text after the `+++ ` prefix.
 * @returns {string | null} Repo-relative path, or `null` for deleted files.
 */
function parseNewFilePath(headerValue: string): string | null {
  const decodedPath = decodeGitPath(headerValue);

  if (decodedPath === DEV_NULL_PATH) {
    return null;
  }

  return decodedPath.startsWith(NEW_FILE_PATH_PREFIX)
    ? decodedPath.slice(NEW_FILE_PATH_PREFIX.length)
    : decodedPath;
}

/**
 * Parses a hunk header into the added range on the new side.
 *
 * @param {string} line - Diff line to inspect.
 * @returns {HunkRange | null} New-side range, or `null` when the line is not a hunk with added lines.
 */
function parseHunkRange(line: string): HunkRange | null {
  if (!line.startsWith(HUNK_HEADER_PREFIX)) {
    return null;
  }

  const rangeText = readRangeText(line);
  const oldRange = findRangeToken(rangeText, OLD_RANGE_PREFIX);
  const newRange = findRangeToken(rangeText, NEW_RANGE_PREFIX);

  if (oldRange === undefined || newRange === undefined) {
    return null;
  }

  return buildHunkRange(oldRange, newRange);
}

/**
 * Builds a validated hunk range from old-side and new-side range tokens.
 *
 * @param {string} oldRange - Old-side range token such as `-1,2`.
 * @param {string} newRange - New-side range token such as `+3,4`.
 * @returns {HunkRange | null} Parsed range, or `null` when it has no added lines.
 */
function buildHunkRange(oldRange: string, newRange: string): HunkRange | null {
  const oldCount = readRangeCount(oldRange);
  const newStart = readRangeStart(newRange);
  const newCount = readRangeCount(newRange);

  if (oldCount === null || newStart === null || newCount === null || newCount < 1) {
    return null;
  }

  return { oldCount, newStart, newCount };
}

/**
 * Extracts the range section from a hunk header.
 *
 * @param {string} line - Hunk header line.
 * @returns {string} Range text such as `-1,2 +3,4`.
 */
function readRangeText(line: string): string {
  const headerBody = line.slice(HUNK_HEADER_PREFIX.length);
  const closingIndex = headerBody.indexOf(HUNK_RANGE_SEPARATOR);

  return closingIndex < 0 ? headerBody : headerBody.slice(0, closingIndex);
}

/**
 * Finds a side-specific range token in hunk range text.
 *
 * @param {string} rangeText - Range text such as `-1,2 +3,4`.
 * @param {string} prefix - Range prefix (`-` for old side, `+` for new side).
 * @returns {string | undefined} Range token, when present.
 */
function findRangeToken(rangeText: string, prefix: string): string | undefined {
  return rangeText
    .split(RANGE_TOKEN_SEPARATOR)
    .find((rangeToken) => rangeToken.startsWith(prefix));
}

/**
 * Reads the start line from a range token.
 *
 * @param {string} rangeToken - Range token such as `+3,4`.
 * @returns {number | null} Start line, or `null` when malformed.
 */
function readRangeStart(rangeToken: string): number | null {
  const start = Number(rangeToken.slice(1).split(RANGE_VALUE_SEPARATOR).at(0));

  return Number.isInteger(start) ? start : null;
}

/**
 * Reads the line count from a range token.
 *
 * @param {string} rangeToken - Range token such as `+3,4`.
 * @returns {number | null} Line count, defaulting to one when omitted.
 */
function readRangeCount(rangeToken: string): number | null {
  const countText = rangeToken.slice(1).split(RANGE_VALUE_SEPARATOR).at(1);
  const count = countText === undefined ? DEFAULT_HUNK_LINE_COUNT : Number(countText);

  return Number.isInteger(count) && count >= 0 ? count : null;
}

/**
 * Records the added lines of a hunk for the current file.
 *
 * @param {Map<string, Set<number>>} changedLinesByFile - Accumulator for changed lines.
 * @param {string} filePath - Repo-relative file path.
 * @param {HunkRange} hunkRange - Added range on the new side.
 * @returns {void}
 */
function addChangedLines(
  changedLinesByFile: Map<string, Set<number>>,
  filePath: string,
  hunkRange: HunkRange
): void {
  let changedLines = changedLinesByFile.get(filePath);
  if (changedLines === undefined) {
    changedLines = new Set<number>();
    changedLinesByFile.set(filePath, changedLines);
  }

  for (let offset = 0; offset < hunkRange.newCount; offset += 1) {
    changedLines.add(hunkRange.newStart + offset);
  }
}

/**
 * Computes patch coverage by matching changed lines against Istanbul statements.
 *
 * Coverage keys and changed paths are resolved to absolute paths before
 * matching. Changed files without coverage data are reported separately and
 * are excluded from the statement totals. File paths in the result retain the
 * form supplied in `changedLinesByFile`.
 *
 * @param {ComputePatchCoverageOptions} options - Changed lines and coverage data.
 * @returns {PatchCoverageResult} Per-file and aggregate patch-coverage totals.
 */
export function computePatchCoverage({
  changedLinesByFile,
  coverageByFile,
}: ComputePatchCoverageOptions): PatchCoverageResult {
  const coverageByAbsolutePath = new Map<string, IstanbulFileCoverage>();
  for (const [filePath, fileCoverage] of Object.entries(coverageByFile)) {
    coverageByAbsolutePath.set(path.resolve(filePath), fileCoverage);
  }

  const files: PatchCoverageFile[] = [];
  const missingCoverageFiles: string[] = [];
  let coveredStatements = 0;
  let totalStatements = 0;

  for (const [filePath, changedLines] of changedLinesByFile) {
    const fileCoverage = coverageByAbsolutePath.get(path.resolve(filePath));
    if (fileCoverage === undefined) {
      missingCoverageFiles.push(filePath);
      continue;
    }

    const { covered, total } = countChangedStatements(fileCoverage, changedLines);
    files.push({ file: filePath, coveredStatements: covered, totalStatements: total });
    coveredStatements += covered;
    totalStatements += total;
  }

  return { files, coveredStatements, totalStatements, missingCoverageFiles };
}

/**
 * Counts changed statements that are covered and uncovered for one file.
 *
 * A statement is changed when its line range overlaps a changed line, and is
 * covered when its hit count is greater than zero.
 *
 * @param {IstanbulFileCoverage} fileCoverage - Coverage entry for one file.
 * @param {Set<number>} changedLines - Changed line numbers for the file.
 * @returns {{ covered: number; total: number }} Covered and total changed statements.
 */
function countChangedStatements(
  fileCoverage: IstanbulFileCoverage,
  changedLines: Set<number>
): { covered: number; total: number } {
  const statements = new Map(Object.entries(fileCoverage.statementMap));
  const hitCounts = new Map(Object.entries(fileCoverage.s));
  let covered = 0;
  let total = 0;

  for (const [statementId, statement] of statements) {
    if (!overlapsChangedLines(statement, changedLines)) {
      continue;
    }

    total += 1;
    if ((hitCounts.get(statementId) ?? 0) > 0) {
      covered += 1;
    }
  }

  return { covered, total };
}

/**
 * Checks whether a statement line range overlaps any changed line.
 *
 * @param {IstanbulStatementLocation} statement - Statement start and end location.
 * @param {Set<number>} changedLines - Changed line numbers.
 * @returns {boolean} `true` when a changed line falls inside the statement range.
 */
function overlapsChangedLines(
  statement: IstanbulStatementLocation,
  changedLines: Set<number>
): boolean {
  for (const line of changedLines) {
    if (line >= statement.start.line && line <= statement.end.line) {
      return true;
    }
  }

  return false;
}

/**
 * Evaluates a patch-coverage result against a percentage threshold.
 *
 * An empty changed-statement set passes with 100%.
 *
 * @param {PatchCoverageResult} result - Patch-coverage result to evaluate.
 * @param {number} threshold - Minimum percentage required to pass.
 * @returns {PatchCoverageEvaluation} Pass/fail state and achieved percentage.
 */
export function evaluatePatchCoverage(
  result: PatchCoverageResult,
  threshold: number
): PatchCoverageEvaluation {
  if (result.totalStatements === 0) {
    return { passed: true, percentage: 100 };
  }

  const percentage = (result.coveredStatements / result.totalStatements) * PERCENTAGE_SCALE;
  const passed =
    result.coveredStatements * PERCENTAGE_SCALE >= threshold * result.totalStatements;

  return { passed, percentage };
}

/**
 * Formats a short human-readable patch-coverage report.
 *
 * @param {PatchCoverageResult} result - Patch-coverage result to report.
 * @param {number} threshold - Minimum percentage required to pass.
 * @returns {string} Multi-line report ending with a PASS or FAIL line.
 */
export function formatPatchCoverageReport(
  result: PatchCoverageResult,
  threshold: number
): string {
  const evaluation = evaluatePatchCoverage(result, threshold);
  const lines = [`Patch coverage (threshold ${formatNumber(threshold)}%):`];

  for (const file of result.files) {
    lines.push(
      `  ${file.file}: ${String(file.coveredStatements)}/${String(file.totalStatements)} statements covered`
    );
  }

  for (const missingFile of result.missingCoverageFiles) {
    lines.push(`  ${missingFile}: no coverage data`);
  }

  lines.push(
    `Total: ${String(result.coveredStatements)}/${String(result.totalStatements)} statements covered (${formatNumber(evaluation.percentage)}%)`
  );
  lines.push(
    evaluation.passed
      ? `PASS: patch coverage ${formatNumber(evaluation.percentage)}% meets threshold ${formatNumber(threshold)}%`
      : `FAIL: patch coverage ${formatNumber(evaluation.percentage)}% is below threshold ${formatNumber(threshold)}%`
  );

  return lines.join('\n');
}

/**
 * Formats a percentage value without unnecessary trailing decimal places.
 *
 * @param {number} value - Numeric value to format.
 * @returns {string} Formatted value.
 */
function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(PERCENTAGE_DECIMAL_PLACES);
}

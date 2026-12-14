import path from 'node:path';
import { promises as fs } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { runCommand, logError } from '../lib/process.js';
import type { CommandRunner } from './command-runner.js';
import {
  computePatchCoverage,
  evaluatePatchCoverage,
  formatPatchCoverageReport,
  parseUnifiedDiff,
} from './patch-coverage.js';
import {
  istanbulCoverageSchema,
  type CoverageByFile,
  type IstanbulFileCoverage,
} from './patch-coverage.zod.js';
import {
  formatPatchCoverageIssues,
  patchCoverageCliOptionsSchema,
  type PatchCoverageCliOptions,
} from './run-patch-coverage.zod.js';
import { readUntrackedFilesDiff } from './untracked-files.js';

/**
 * Outcome of a patch-coverage run.
 */
export type PatchCoverageRunResult = {
  exitCode: number;
  report: string;
};

/**
 * Inputs for the patch-coverage orchestration.
 */
export type RunPatchCoverageOptions = {
  diffText: string;
  coverageByFile: CoverageByFile;
  threshold: number;
};

type RawPatchCoverageArguments = {
  base: string | undefined;
  threshold: string | undefined;
  coverage: string[];
};

const PROCESS_ARGUMENT_OFFSET = 2;
const GIT_COMMAND = 'git';
const CONFIG_FLAG = '-c';
const QUOTE_PATH_CONFIG = 'core.quotePath=false';
const MERGE_BASE_ARGUMENT = 'merge-base';
const HEAD_REF = 'HEAD';
const DIFF_ARGUMENT = 'diff';
const UNIFIED_ARGUMENT = '--unified=0';
const NO_COLOR_ARGUMENT = '--no-color';

/**
 * Runs the patch-coverage gate using process arguments and the current directory.
 *
 * @returns {Promise<void>} Completion promise that sets the process exit code.
 */
async function main(): Promise<void> {
  const options = parsePatchCoverageArgs(process.argv.slice(PROCESS_ARGUMENT_OFFSET));
  const cwd = process.cwd();
  const trackedDiffText = await readUnifiedDiff(options.base, cwd, runCommand);
  const untrackedDiff = await readUntrackedFilesDiff(cwd, runCommand);
  for (const skippedFile of untrackedDiff.skippedFiles) {
    logError(
      `Skipping untracked file that cannot be gated (binary, too large or contains a line break): ${skippedFile}`
    );
  }
  const coverageByFile = await loadCoverageFiles(options.coverage, cwd);
  const runResult = runPatchCoverage({
    diffText: `${trackedDiffText}\n${untrackedDiff.diffText}`,
    coverageByFile,
    threshold: options.threshold,
  });

  process.stdout.write(`${runResult.report}\n`);
  process.exitCode = runResult.exitCode;
}

/**
 * Runs the patch-coverage gate over injected diff text and coverage data.
 *
 * @param {RunPatchCoverageOptions} options - Diff text, coverage data and threshold.
 * @returns {PatchCoverageRunResult} Exit code and formatted report.
 */
export function runPatchCoverage(options: RunPatchCoverageOptions): PatchCoverageRunResult {
  const changedLinesByFile = parseUnifiedDiff(options.diffText);
  const result = computePatchCoverage({
    changedLinesByFile,
    coverageByFile: options.coverageByFile,
  });
  const evaluation = evaluatePatchCoverage(result, options.threshold);

  return {
    exitCode: evaluation.passed ? 0 : 1,
    report: formatPatchCoverageReport(result, options.threshold),
  };
}

/**
 * Parses and validates patch-coverage CLI arguments.
 *
 * @param {string[]} args - Raw process arguments excluding node/script paths.
 * @returns {PatchCoverageCliOptions} Validated CLI options.
 */
export function parsePatchCoverageArgs(args: string[]): PatchCoverageCliOptions {
  const rawArguments = scanPatchCoverageArguments(args);

  if (rawArguments.base === undefined) {
    throw new Error('--base is required.');
  }

  if (rawArguments.threshold === undefined) {
    throw new Error('--threshold is required.');
  }

  if (rawArguments.coverage.length === 0) {
    throw new Error('At least one --coverage file is required.');
  }

  const parsedOptions = patchCoverageCliOptionsSchema.safeParse(rawArguments);
  if (!parsedOptions.success) {
    throw new Error(formatPatchCoverageIssues(parsedOptions.error));
  }

  return parsedOptions.data;
}

/**
 * Scans raw argument tokens into flag values, rejecting unknown or duplicate flags.
 *
 * @param {string[]} args - Raw process arguments excluding node/script paths.
 * @returns {RawPatchCoverageArguments} Scanned argument values.
 */
function scanPatchCoverageArguments(args: string[]): RawPatchCoverageArguments {
  const rawArguments: RawPatchCoverageArguments = {
    base: undefined,
    threshold: undefined,
    coverage: [],
  };

  for (let index = 0; index < args.length; index += 1) {
    const argument = args.at(index);
    if (argument === undefined) {
      continue;
    }

    switch (argument) {
      case '--base':
        rawArguments.base = readSingleArgumentValue(
          rawArguments.base,
          args,
          index,
          '--base'
        );
        index += 1;
        break;
      case '--threshold':
        rawArguments.threshold = readSingleArgumentValue(
          rawArguments.threshold,
          args,
          index,
          '--threshold'
        );
        index += 1;
        break;
      case '--coverage':
        rawArguments.coverage.push(readArgumentValue(args, index, '--coverage'));
        index += 1;
        break;
      default:
        throw new Error(`Unknown argument: ${argument}`);
    }
  }

  return rawArguments;
}

/**
 * Reads a flag value that may only be supplied once.
 *
 * @param {string | undefined} currentValue - Value already supplied for the flag.
 * @param {string[]} args - Raw process arguments.
 * @param {number} flagIndex - Index of the flag token.
 * @param {string} flag - Flag name for error messages.
 * @returns {string} Value token following the flag.
 */
function readSingleArgumentValue(
  currentValue: string | undefined,
  args: string[],
  flagIndex: number,
  flag: string
): string {
  if (currentValue !== undefined) {
    throw new Error(`Duplicate ${flag} argument.`);
  }

  return readArgumentValue(args, flagIndex, flag);
}

/**
 * Reads the value token that follows a CLI flag.
 *
 * @param {string[]} args - Raw process arguments.
 * @param {number} flagIndex - Index of the flag token.
 * @param {string} flag - Flag name for error messages.
 * @returns {string} Value token following the flag.
 */
function readArgumentValue(args: string[], flagIndex: number, flag: string): string {
  const value = args.at(flagIndex + 1);

  if (value === undefined || value.startsWith('--')) {
    throw new Error(`${flag} requires a value.`);
  }

  return value;
}

/**
 * Reads the unified diff between the merge base of a ref and HEAD, and the working tree.
 *
 * The diff is taken from the merge base rather than from HEAD so that
 * uncommitted tracked changes are included.
 *
 * @param {string} base - Git ref to compare against.
 * @param {string} cwd - Working directory for the git commands.
 * @param {CommandRunner} commandRunner - Runner used to execute git.
 * @returns {Promise<string>} Unified diff text with zero context lines.
 */
export async function readUnifiedDiff(
  base: string,
  cwd: string,
  commandRunner: CommandRunner
): Promise<string> {
  const mergeBase = await resolveMergeBase(base, cwd, commandRunner);
  const commandResult = await commandRunner(
    GIT_COMMAND,
    [CONFIG_FLAG, QUOTE_PATH_CONFIG, DIFF_ARGUMENT, UNIFIED_ARGUMENT, NO_COLOR_ARGUMENT, mergeBase],
    { cwd }
  );

  return commandResult.stdout;
}

/**
 * Resolves the merge base of a ref and HEAD.
 *
 * @param {string} base - Git ref to compare against.
 * @param {string} cwd - Working directory for the git command.
 * @param {CommandRunner} commandRunner - Runner used to execute git.
 * @returns {Promise<string>} Merge-base commit hash.
 */
async function resolveMergeBase(
  base: string,
  cwd: string,
  commandRunner: CommandRunner
): Promise<string> {
  const commandResult = await commandRunner(
    GIT_COMMAND,
    [MERGE_BASE_ARGUMENT, base, HEAD_REF],
    { cwd }
  );
  const mergeBase = commandResult.stdout.trim();

  if (mergeBase.length === 0) {
    throw new Error(`Unable to resolve a merge base for ${base} and ${HEAD_REF}.`);
  }

  return mergeBase;
}

/**
 * Reads and merges Istanbul coverage files into one map keyed by absolute path.
 *
 * @param {string[]} coveragePaths - Coverage file paths, resolved from `cwd`.
 * @param {string} cwd - Working directory used to resolve coverage paths.
 * @returns {Promise<CoverageByFile>} Merged coverage data keyed by absolute path.
 */
export async function loadCoverageFiles(
  coveragePaths: string[],
  cwd: string
): Promise<CoverageByFile> {
  const coverageFileReads = await Promise.all(
    coveragePaths.map(async (coveragePath) => ({
      coveragePath,
      fileText: await readCoverageFile(path.resolve(cwd, coveragePath), coveragePath),
    }))
  );
  const parsedCoverageFiles: CoverageByFile[] = [];

  for (const { coveragePath, fileText } of coverageFileReads) {
    const rawCoverage = parseCoverageJson(fileText, coveragePath);
    const parsedCoverage = istanbulCoverageSchema.safeParse(rawCoverage);

    if (!parsedCoverage.success) {
      throw new Error(
        `Coverage file is malformed: ${coveragePath}: ${formatPatchCoverageIssues(parsedCoverage.error)}`
      );
    }

    parsedCoverageFiles.push(parsedCoverage.data);
  }

  return mergeCoverageFiles(parsedCoverageFiles);
}

/**
 * Reads a coverage file, failing with the supplied path when it is missing.
 *
 * @param {string} absolutePath - Absolute coverage file path.
 * @param {string} coveragePath - Original coverage path for error messages.
 * @returns {Promise<string>} Coverage file text.
 */
async function readCoverageFile(absolutePath: string, coveragePath: string): Promise<string> {
  try {
    return await fs.readFile(absolutePath, 'utf8');
  } catch (error) {
    throw new Error(`Coverage file is missing or unreadable: ${coveragePath}`, { cause: error });
  }
}

/**
 * Parses coverage JSON, failing loudly on malformed content.
 *
 * @param {string} fileText - Raw coverage file text.
 * @param {string} coveragePath - Original coverage path for error messages.
 * @returns {unknown} Parsed JSON payload.
 */
function parseCoverageJson(fileText: string, coveragePath: string): unknown {
  try {
    return JSON.parse(fileText);
  } catch (error) {
    throw new Error(`Coverage file is not valid JSON: ${coveragePath}`, { cause: error });
  }
}

/**
 * Merges coverage files by absolute file path, summing hit counts on collisions.
 *
 * The statement map for a given source file is identical across coverage runs,
 * so the first map encountered is kept.
 *
 * @param {CoverageByFile[]} coverageFiles - Parsed coverage payloads.
 * @returns {CoverageByFile} Merged coverage data keyed by absolute path.
 */
export function mergeCoverageFiles(coverageFiles: CoverageByFile[]): CoverageByFile {
  const mergedCoverage = new Map<string, IstanbulFileCoverage>();

  for (const coverageFile of coverageFiles) {
    for (const [filePath, fileCoverage] of Object.entries(coverageFile)) {
      const absolutePath = path.resolve(filePath);
      const existingCoverage = mergedCoverage.get(absolutePath);

      mergedCoverage.set(
        absolutePath,
        existingCoverage === undefined
          ? fileCoverage
          : mergeFileCoverage(existingCoverage, fileCoverage)
      );
    }
  }

  return Object.fromEntries(mergedCoverage);
}

/**
 * Merges two coverage entries for the same file by summing statement hit counts.
 *
 * @param {IstanbulFileCoverage} existingCoverage - Coverage entry kept from the first file.
 * @param {IstanbulFileCoverage} incomingCoverage - Coverage entry from a later file.
 * @returns {IstanbulFileCoverage} Merged coverage entry.
 */
function mergeFileCoverage(
  existingCoverage: IstanbulFileCoverage,
  incomingCoverage: IstanbulFileCoverage
): IstanbulFileCoverage {
  const hitCounts = new Map(Object.entries(existingCoverage.s));

  for (const [statementId, hitCount] of Object.entries(incomingCoverage.s)) {
    hitCounts.set(statementId, (hitCounts.get(statementId) ?? 0) + hitCount);
  }

  return {
    statementMap: existingCoverage.statementMap,
    s: Object.fromEntries(hitCounts),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main();
}

import path from 'node:path';
import { promises as fs } from 'node:fs';

import type { CommandRunner } from './command-runner.js';

/**
 * Untracked-file diff output and the files that could not be gated.
 */
export type UntrackedFilesDiff = {
  diffText: string;
  skippedFiles: string[];
};

type UntrackedFileReadResult = {
  filePath: string;
  fileText: string | null;
};

/**
 * Maximum size in bytes of an untracked file that is turned into a synthetic diff.
 */
export const MAX_UNTRACKED_FILE_BYTES = 5_242_880;

const GIT_COMMAND = 'git';
const CONFIG_FLAG = '-c';
const QUOTE_PATH_CONFIG = 'core.quotePath=false';
const LIST_FILES_ARGUMENT = 'ls-files';
const OTHERS_ARGUMENT = '--others';
const EXCLUDE_STANDARD_ARGUMENT = '--exclude-standard';
const ZERO_TERMINATED_ARGUMENT = '-z';
const NUL_SEPARATOR = '\0';
const NUL_BYTE = 0;
const DIFF_GIT_PREFIX = 'diff --git ';
const NEW_FILE_MODE_HEADER = 'new file mode 100644';
const OLD_FILE_HEADER = '--- /dev/null';
const NEW_FILE_HEADER_PREFIX = '+++ ';
const HUNK_HEADER_PREFIX = '@@ -0,0 +1,';
const HUNK_HEADER_SUFFIX = ' @@';
const ADDED_LINE_PREFIX = '+';
const LINE_SEPARATOR_PATTERN = /\r?\n/u;
const NEWLINE_SUFFIX = '\n';
const CARRIAGE_RETURN = '\r';

/**
 * Builds diff text for untracked files so every line is treated as changed.
 *
 * File names are read NUL-separated, so tabs and quotes in names are preserved.
 * Binary files, files above the size cap and names containing line breaks are
 * skipped and returned in `skippedFiles` rather than being treated as gated.
 *
 * @param {string} cwd - Working directory for the git command and file reads.
 * @param {CommandRunner} commandRunner - Runner used to execute git.
 * @returns {Promise<UntrackedFilesDiff>} Synthetic diff text and skipped files.
 */
export async function readUntrackedFilesDiff(
  cwd: string,
  commandRunner: CommandRunner
): Promise<UntrackedFilesDiff> {
  const commandResult = await commandRunner(
    GIT_COMMAND,
    [
      CONFIG_FLAG,
      QUOTE_PATH_CONFIG,
      LIST_FILES_ARGUMENT,
      OTHERS_ARGUMENT,
      EXCLUDE_STANDARD_ARGUMENT,
      ZERO_TERMINATED_ARGUMENT,
    ],
    { cwd }
  );
  const filePaths = commandResult.stdout
    .split(NUL_SEPARATOR)
    .filter((filePath) => filePath.length > 0);
  const sections: string[] = [];
  const skippedFiles: string[] = [];
  const fileReads = await Promise.all(
    filePaths.map((filePath) => readUntrackedFile(cwd, filePath))
  );

  for (const { filePath, fileText } of fileReads) {
    if (fileText === null) {
      skippedFiles.push(filePath);
      continue;
    }

    const lines = splitFileLines(fileText);
    if (lines.length > 0) {
      sections.push(buildUntrackedFileDiff(filePath, lines));
    }
  }

  return { diffText: sections.join('\n'), skippedFiles };
}

/**
 * Reads an untracked text file, returning `null` text when it cannot be gated.
 *
 * Files with line breaks in their name, binary files and files above the size
 * cap are skipped so they cannot produce malformed diff headers or exhaust memory.
 *
 * @param {string} cwd - Repository working directory.
 * @param {string} filePath - Repo-relative file path.
 * @returns {Promise<UntrackedFileReadResult>} File path and text, or `null` text when skipped.
 */
async function readUntrackedFile(
  cwd: string,
  filePath: string
): Promise<UntrackedFileReadResult> {
  if (filePath.includes(NEWLINE_SUFFIX) || filePath.includes(CARRIAGE_RETURN)) {
    return { filePath, fileText: null };
  }

  const absolutePath = path.resolve(cwd, filePath);

  try {
    const fileStats = await fs.stat(absolutePath);
    if (fileStats.size > MAX_UNTRACKED_FILE_BYTES) {
      return { filePath, fileText: null };
    }

    const fileBuffer = await fs.readFile(absolutePath);
    if (fileBuffer.includes(NUL_BYTE)) {
      return { filePath, fileText: null };
    }

    return { filePath, fileText: fileBuffer.toString('utf8') };
  } catch (error) {
    throw new Error(`Unable to read untracked file: ${filePath}`, { cause: error });
  }
}

/**
 * Splits file text into lines without a trailing empty line.
 *
 * @param {string} fileText - File text to split.
 * @returns {string[]} File lines.
 */
function splitFileLines(fileText: string): string[] {
  if (fileText.length === 0) {
    return [];
  }

  const lines = fileText.split(LINE_SEPARATOR_PATTERN);
  if (fileText.endsWith(NEWLINE_SUFFIX)) {
    lines.pop();
  }

  return lines;
}

/**
 * Builds a synthetic new-file diff section for an untracked file.
 *
 * @param {string} filePath - Repo-relative file path.
 * @param {string[]} lines - File lines.
 * @returns {string} Unified diff section.
 */
function buildUntrackedFileDiff(filePath: string, lines: string[]): string {
  const headerLines = [
    `${DIFF_GIT_PREFIX}a/${filePath} b/${filePath}`,
    NEW_FILE_MODE_HEADER,
    OLD_FILE_HEADER,
    `${NEW_FILE_HEADER_PREFIX}b/${filePath}`,
    `${HUNK_HEADER_PREFIX}${String(lines.length)}${HUNK_HEADER_SUFFIX}`,
  ];
  const contentLines = lines.map((line) => `${ADDED_LINE_PREFIX}${line}`);

  return [...headerLines, ...contentLines].join('\n');
}

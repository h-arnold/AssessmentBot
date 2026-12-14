import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IstanbulFileCoverage } from './patch-coverage.zod.js';
import type { CommandRunner } from './command-runner.js';
import {
  loadCoverageFiles,
  mergeCoverageFiles,
  parsePatchCoverageArgs,
  readUnifiedDiff,
  runPatchCoverage,
} from './run-patch-coverage.js';

const FRACTIONAL_THRESHOLD = 89.5;
const MAX_THRESHOLD = 100;
const PATCH_THRESHOLD = 90;
const MERGE_BASE_HASH = 'abc123';

let tempRoot = '';

beforeEach(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'patch-coverage-cli-spec-'));
});

afterEach(async () => {
  await fs.rm(tempRoot, { recursive: true, force: true });
});

/**
 * Builds an Istanbul coverage entry with one statement per hit-count key.
 *
 * @param {Record<string, number>} hitsByStatementId - Hit counts keyed by statement id.
 * @returns {IstanbulFileCoverage} Coverage entry for one file.
 */
function coverageEntry(hitsByStatementId: Record<string, number>): IstanbulFileCoverage {
  const statementIds = Object.keys(hitsByStatementId);

  return {
    statementMap: Object.fromEntries(
      statementIds.map((statementId, index) => [
        statementId,
        { start: { line: index + 1 }, end: { line: index + 1 } },
      ])
    ),
    s: hitsByStatementId,
  };
}

describe('parsePatchCoverageArgs', () => {
  it('parses required flags and repeated coverage files', () => {
    expect(
      parsePatchCoverageArgs([
        '--base',
        'origin/main',
        '--threshold',
        '90',
        '--coverage',
        'coverage/coverage-final.json',
        '--coverage',
        'src/frontend/coverage/coverage-final.json',
      ])
    ).toEqual({
      base: 'origin/main',
      threshold: 90,
      coverage: ['coverage/coverage-final.json', 'src/frontend/coverage/coverage-final.json'],
    });
  });

  it('accepts fractional and boundary threshold values', () => {
    const parseThreshold = (threshold: string): number =>
      parsePatchCoverageArgs(['--base', 'main', '--threshold', threshold, '--coverage', 'a.json'])
        .threshold;

    expect(parseThreshold(FRACTIONAL_THRESHOLD.toString())).toBe(FRACTIONAL_THRESHOLD);
    expect(parseThreshold('0')).toBe(0);
    expect(parseThreshold(MAX_THRESHOLD.toString())).toBe(MAX_THRESHOLD);
  });

  it('rejects a missing --base', () => {
    expect(() =>
      parsePatchCoverageArgs(['--threshold', '90', '--coverage', 'a.json'])
    ).toThrow('--base is required.');
  });

  it('rejects a missing --threshold', () => {
    expect(() => parsePatchCoverageArgs(['--base', 'main', '--coverage', 'a.json'])).toThrow(
      '--threshold is required.'
    );
  });

  it('rejects an empty --coverage list', () => {
    expect(() => parsePatchCoverageArgs(['--base', 'main', '--threshold', '90'])).toThrow(
      'At least one --coverage file is required.'
    );
  });

  it('rejects duplicate --base and --threshold flags', () => {
    expect(() =>
      parsePatchCoverageArgs([
        '--base',
        'main',
        '--base',
        'origin/main',
        '--threshold',
        '90',
        '--coverage',
        'a.json',
      ])
    ).toThrow('Duplicate --base argument.');

    expect(() =>
      parsePatchCoverageArgs([
        '--base',
        'main',
        '--threshold',
        '90',
        '--threshold',
        '80',
        '--coverage',
        'a.json',
      ])
    ).toThrow('Duplicate --threshold argument.');
  });

  it('rejects unknown arguments', () => {
    expect(() =>
      parsePatchCoverageArgs(['--base', 'main', '--threshold', '90', '--coverage', 'a.json', '--wat'])
    ).toThrow('Unknown argument: --wat');
  });

  it('rejects flags without values', () => {
    expect(() => parsePatchCoverageArgs(['--base'])).toThrow('--base requires a value.');
    expect(() =>
      parsePatchCoverageArgs(['--base', 'main', '--threshold', '--coverage', 'a.json'])
    ).toThrow('--threshold requires a value.');
  });

  it('rejects non-numeric and out-of-range thresholds', () => {
    expect(() =>
      parsePatchCoverageArgs(['--base', 'main', '--threshold', 'abc', '--coverage', 'a.json'])
    ).toThrow('--threshold must be a number between 0 and 100.');

    expect(() =>
      parsePatchCoverageArgs(['--base', 'main', '--threshold', '-5', '--coverage', 'a.json'])
    ).toThrow('--threshold must be between 0 and 100.');

    expect(() =>
      parsePatchCoverageArgs(['--base', 'main', '--threshold', '101', '--coverage', 'a.json'])
    ).toThrow('--threshold must be between 0 and 100.');
  });
});

describe('runPatchCoverage', () => {
  const diffText = [
    'diff --git a/src/example.ts b/src/example.ts',
    '--- a/src/example.ts',
    '+++ b/src/example.ts',
    '@@ -1,1 +1,2 @@',
    '-old',
    '+new',
    '+another',
  ].join('\n');

  it('returns exit code 0 when patch coverage passes', () => {
    const result = runPatchCoverage({
      diffText,
      coverageByFile: { [path.resolve('src/example.ts')]: coverageEntry({ '0': 1 }) },
      threshold: PATCH_THRESHOLD,
    });

    expect(result.exitCode).toBe(0);
    expect(result.report).toContain('PASS:');
  });

  it('returns exit code 1 when patch coverage fails', () => {
    const result = runPatchCoverage({
      diffText,
      coverageByFile: { [path.resolve('src/example.ts')]: coverageEntry({ '0': 0 }) },
      threshold: PATCH_THRESHOLD,
    });

    expect(result.exitCode).toBe(1);
    expect(result.report).toContain('FAIL:');
  });
});

describe('readUnifiedDiff', () => {
  it('diffs the merge base against the working tree with git path quoting disabled', async () => {
    const calls: Array<{ command: string; args: string[]; cwd: string }> = [];
    const commandRunner: CommandRunner = async (command, args, options) => {
      calls.push({ command, args, cwd: options.cwd });
      return args.includes('merge-base')
        ? { stdout: `${MERGE_BASE_HASH}\n`, stderr: '' }
        : { stdout: 'diff output', stderr: '' };
    };

    await expect(readUnifiedDiff('origin/main', '/repo', commandRunner)).resolves.toBe(
      'diff output'
    );

    expect(calls).toEqual([
      { command: 'git', args: ['merge-base', 'origin/main', 'HEAD'], cwd: '/repo' },
      {
        command: 'git',
        args: [
          '-c',
          'core.quotePath=false',
          'diff',
          '--unified=0',
          '--no-color',
          MERGE_BASE_HASH,
        ],
        cwd: '/repo',
      },
    ]);
  });

  it('fails when no merge base can be resolved', async () => {
    const commandRunner: CommandRunner = async () => ({ stdout: '\n', stderr: '' });

    await expect(readUnifiedDiff('origin/main', '/repo', commandRunner)).rejects.toThrow(
      'Unable to resolve a merge base for origin/main and HEAD.'
    );
  });
});

describe('mergeCoverageFiles', () => {
  it('merges by absolute path and sums hit counts for duplicate files', () => {
    const absolutePath = path.resolve('src/example.ts');
    const merged = mergeCoverageFiles([
      { 'src/example.ts': coverageEntry({ '0': 1, '1': 0 }) },
      { [absolutePath]: coverageEntry({ '0': 2, '1': 3 }) },
    ]);

    expect(Object.keys(merged)).toEqual([absolutePath]);
    const mergedEntry = new Map(Object.entries(merged)).get(absolutePath);
    expect(mergedEntry?.s).toEqual({ '0': 3, '1': 3 });
  });
});

describe('loadCoverageFiles', () => {
  it('loads and merges coverage files from disk', async () => {
    await fs.writeFile(
      path.join(tempRoot, 'first.json'),
      JSON.stringify({ 'src/example.ts': coverageEntry({ '0': 1 }) })
    );
    await fs.writeFile(
      path.join(tempRoot, 'second.json'),
      JSON.stringify({ 'src/other.ts': coverageEntry({ '0': 1 }) })
    );

    const coverage = await loadCoverageFiles(['first.json', 'second.json'], tempRoot);

    expect(Object.keys(coverage).sort((first, second) => first.localeCompare(second))).toEqual([
      path.resolve('src/example.ts'),
      path.resolve('src/other.ts'),
    ]);
  });

  it('fails loudly when a coverage file is missing', async () => {
    await expect(loadCoverageFiles(['missing.json'], tempRoot)).rejects.toThrow(
      'Coverage file is missing or unreadable: missing.json'
    );
  });

  it('fails loudly when a coverage file is not valid JSON', async () => {
    await fs.writeFile(path.join(tempRoot, 'broken.json'), '{ not json');

    await expect(loadCoverageFiles(['broken.json'], tempRoot)).rejects.toThrow(
      'Coverage file is not valid JSON: broken.json'
    );
  });

  it('fails loudly when a coverage file has the wrong shape', async () => {
    await fs.writeFile(
      path.join(tempRoot, 'shape.json'),
      JSON.stringify({ 'src/example.ts': { statementMap: {}, s: [] } })
    );

    await expect(loadCoverageFiles(['shape.json'], tempRoot)).rejects.toThrow(
      'Coverage file is malformed: shape.json'
    );
  });
});

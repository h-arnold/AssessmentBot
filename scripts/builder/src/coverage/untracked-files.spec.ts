import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { CommandRunner } from './command-runner.js';
import { parseUnifiedDiff } from './patch-coverage.js';
import { MAX_UNTRACKED_FILE_BYTES, readUntrackedFilesDiff } from './untracked-files.js';

const SECOND_LINE = 2;

let tempRoot = '';

beforeEach(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'untracked-files-spec-'));
});

afterEach(async () => {
  await fs.rm(tempRoot, { recursive: true, force: true });
});

describe('readUntrackedFilesDiff', () => {
  it('builds a new-file diff so every untracked line is changed', async () => {
    await fs.writeFile(path.join(tempRoot, 'new file.ts'), 'first\nsecond\n');
    const calls: string[][] = [];
    const commandRunner: CommandRunner = async (_command, args) => {
      calls.push(args);
      return { stdout: 'new file.ts\0', stderr: '' };
    };

    const untrackedDiff = await readUntrackedFilesDiff(tempRoot, commandRunner);

    expect(calls).toEqual([
      ['-c', 'core.quotePath=false', 'ls-files', '--others', '--exclude-standard', '-z'],
    ]);
    expect(untrackedDiff.skippedFiles).toEqual([]);
    expect(parseUnifiedDiff(untrackedDiff.diffText)).toEqual(
      new Map([['new file.ts', new Set([1, SECOND_LINE])]])
    );
  });

  it('preserves file names containing tabs from NUL-separated output', async () => {
    const trickyName = 'tab\tname.ts';
    await fs.writeFile(path.join(tempRoot, trickyName), 'line\n');
    const commandRunner: CommandRunner = async () => ({
      stdout: `${trickyName}\0`,
      stderr: '',
    });

    const untrackedDiff = await readUntrackedFilesDiff(tempRoot, commandRunner);

    expect(parseUnifiedDiff(untrackedDiff.diffText)).toEqual(
      new Map([[trickyName, new Set([1])]])
    );
  });

  it('skips file names containing line breaks', async () => {
    const trickyName = 'a\nb.ts';
    await fs.writeFile(path.join(tempRoot, trickyName), 'line\n');
    const commandRunner: CommandRunner = async () => ({
      stdout: `${trickyName}\0`,
      stderr: '',
    });

    const untrackedDiff = await readUntrackedFilesDiff(tempRoot, commandRunner);

    expect(untrackedDiff.diffText).toBe('');
    expect(untrackedDiff.skippedFiles).toEqual([trickyName]);
  });

  it('skips binary untracked files', async () => {
    await fs.writeFile(path.join(tempRoot, 'image.bin'), Buffer.from('a\u0000b', 'utf8'));
    const commandRunner: CommandRunner = async () => ({ stdout: 'image.bin\0', stderr: '' });

    const untrackedDiff = await readUntrackedFilesDiff(tempRoot, commandRunner);

    expect(untrackedDiff.diffText).toBe('');
    expect(untrackedDiff.skippedFiles).toEqual(['image.bin']);
  });

  it('skips oversized untracked files', async () => {
    const largeFile = path.join(tempRoot, 'large.log');
    await fs.writeFile(largeFile, '');
    await fs.truncate(largeFile, MAX_UNTRACKED_FILE_BYTES + 1);
    const commandRunner: CommandRunner = async () => ({ stdout: 'large.log\0', stderr: '' });

    const untrackedDiff = await readUntrackedFilesDiff(tempRoot, commandRunner);

    expect(untrackedDiff.diffText).toBe('');
    expect(untrackedDiff.skippedFiles).toEqual(['large.log']);
  });
});

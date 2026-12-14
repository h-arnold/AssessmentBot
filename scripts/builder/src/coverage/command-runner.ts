import type { CommandRunOptions, CommandRunResult } from '../lib/process.js';

/**
 * Command runner signature used to execute git commands.
 */
export type CommandRunner = (
  command: string,
  args: string[],
  options: CommandRunOptions
) => Promise<CommandRunResult>;

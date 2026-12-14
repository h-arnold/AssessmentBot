import { z } from 'zod';

const statementLocationSchema = z.object({
  start: z.object({ line: z.number() }),
  end: z.object({ line: z.number() }),
});

const istanbulFileCoverageSchema = z.object({
  statementMap: z.record(z.string(), statementLocationSchema),
  s: z.record(z.string(), z.number()),
});

/**
 * Schema for the subset of Istanbul `coverage-final.json` data used by the gate.
 */
export const istanbulCoverageSchema = z.record(z.string(), istanbulFileCoverageSchema);

/**
 * Location of a statement in an Istanbul coverage report.
 */
export type IstanbulStatementLocation = z.infer<typeof statementLocationSchema>;

/**
 * Per-file Istanbul coverage data as found in `coverage-final.json`.
 */
export type IstanbulFileCoverage = z.infer<typeof istanbulFileCoverageSchema>;

/**
 * Istanbul coverage data keyed by file path.
 */
export type CoverageByFile = z.infer<typeof istanbulCoverageSchema>;

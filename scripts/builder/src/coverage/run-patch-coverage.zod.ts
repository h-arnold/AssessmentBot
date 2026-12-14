import { z } from 'zod';

const MAX_PERCENTAGE = 100;

const thresholdSchema = z
  .string()
  .trim()
  .refine(
    (value) => value.length > 0 && Number.isFinite(Number(value)),
    '--threshold must be a number between 0 and 100.'
  )
  .transform((value) => Number(value))
  .refine(
    (value) => value >= 0 && value <= MAX_PERCENTAGE,
    `--threshold must be between 0 and ${MAX_PERCENTAGE}.`
  );

/**
 * Schema for scanned patch-coverage CLI arguments.
 *
 * Missing flags are rejected before parsing so that each failure has a clear
 * message; this schema validates the values that were supplied.
 */
export const patchCoverageCliOptionsSchema = z.object({
  base: z.string().trim().min(1, '--base must be a non-empty git ref.'),
  threshold: thresholdSchema,
  coverage: z
    .array(z.string().trim().min(1, '--coverage must be a non-empty path.'))
    .nonempty('At least one --coverage file is required.'),
});

/**
 * Validated CLI options for the patch-coverage gate.
 */
export type PatchCoverageCliOptions = z.infer<typeof patchCoverageCliOptionsSchema>;

/**
 * Formats Zod issues from patch-coverage argument validation.
 *
 * @param {z.ZodError} error - Schema error produced by zod.
 * @returns {string} Human-readable issue list.
 */
export function formatPatchCoverageIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const issuePath = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
      return `${issuePath}${issue.message}`;
    })
    .join('; ');
}

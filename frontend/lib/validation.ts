import { z } from "zod";

export const usernameSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/, "Invalid GitHub username");

/**
 * POST /api/reports body. The snapshot is generated on the server; the client can only say
 * whose profile and whether it is public. `.strict()` rejects any client-supplied report data.
 */
export const createReportBody = z
  .object({
    githubUsername: usernameSchema,
    isPublic: z.boolean().default(false),
    note: z.string().trim().max(280).optional(),
  })
  .strict();
export type CreateReportBody = z.infer<typeof createReportBody>;

export const MAX_BODY_BYTES = 4 * 1024;

export const updateReportBody = z.object({ isPublic: z.boolean() });

export const deleteAccountBody = z.object({ confirm: z.literal("DELETE") }).strict();

export const shareTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
export const reportIdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);

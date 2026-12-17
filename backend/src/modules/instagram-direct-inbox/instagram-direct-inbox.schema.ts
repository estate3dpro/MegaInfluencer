import { z } from 'zod';
export const directConversationParamsSchema = z.object({ conversationId: z.string().cuid() });
export const sendDirectMessageSchema = z.object({ message: z.string().trim().min(1).max(1_000) });
export const directInboxQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  search: z.string().trim().max(100).default(''),
  threadId: z.string().cuid().optional(),
});
export const directMessagesQuerySchema = z.object({ before: z.string().cuid().optional() });

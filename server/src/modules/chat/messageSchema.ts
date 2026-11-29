import { z } from "zod";

export const chatMessageSchema = z.string().trim().min(1).max(1000);
export const sessionIdSchema = z.string().uuid();
export const chatSendSchema = z.object({
  requestId: z.string().uuid(),
  text: chatMessageSchema,
});

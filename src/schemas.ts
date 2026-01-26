import { z } from "zod";

/**
 * Schema for Slack reactions
 */
export const SlackReactionSchema = z.object({
  name: z
    .string()
    .describe("Emoji name without colons, e.g., 'thumbsup', 'eyes', 'rocket'"),
  timestamp: z
    .string()
    .describe("The timestamp of the message to react to"),
});

export type SlackReaction = z.infer<typeof SlackReactionSchema>;

/**
 * Schema for Slack thread response from the agent
 */
export const SlackResponseSchema = z.object({
  should_respond: z
    .boolean()
    .describe(
      "Whether a response is warranted. Skip for acknowledgments like 'thanks', emoji-only messages, or simple confirmations."
    ),
  response: z
    .string()
    .optional()
    .describe(
      "The response text to post to the thread. Keep under 500 characters for Slack readability."
    ),
  reactions: z
    .array(SlackReactionSchema)
    .optional()
    .describe(
      "Optional reactions to add to messages. Use sparingly - only when appropriate (e.g., acknowledge a thank you with thumbsup)."
    ),
});

export type SlackResponse = z.infer<typeof SlackResponseSchema>;

/**
 * Schema for poll-respond step state (persisted across iterations)
 */
export const PollStateSchema = z.object({
  start_time: z.string().describe("ISO timestamp when the session started"),
  last_activity_ts: z
    .string()
    .nullable()
    .describe("Slack timestamp of last processed message"),
  total_cost_usd: z.number().describe("Total LLM cost for this session"),
  total_replies_posted: z.number().describe("Total replies posted to thread"),
  should_exit: z.boolean().describe("Whether to exit the polling loop"),
  pr_url: z.string().nullable().describe("URL of created PR, if any"),
});

export type PollState = z.infer<typeof PollStateSchema>;

/**
 * Slack message structure
 */
export interface SlackMessage {
  user: string;
  text: string;
  ts: string;
}

/**
 * Convert Zod schema to JSON Schema (draft-07 for SDK compatibility)
 */
export function toJsonSchema(zodSchema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(zodSchema, { target: "draft-07" });
}

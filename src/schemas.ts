import { z } from "zod";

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
      "The response text to post to the thread. Keep under 2000 characters for Slack readability. Use markdown for code blocks."
    ),
  thinking: z
    .string()
    .optional()
    .describe(
      "Brief internal reasoning about what to do next. Not shown to user."
    ),
});

export type SlackResponse = z.infer<typeof SlackResponseSchema>;

/**
 * Schema for acknowledge step output
 */
export const AcknowledgeOutputSchema = z.object({
  channel_id: z.string().describe("The Slack channel ID"),
  thread_ts: z.string().describe("The thread timestamp to reply to"),
  initial_message: z.string().describe("The user's initial message text"),
});

export type AcknowledgeOutput = z.infer<typeof AcknowledgeOutputSchema>;

/**
 * Schema for poll-respond step state (persisted across iterations)
 */
export const PollStateSchema = z.object({
  // Core timing state
  start_time: z.string().describe("ISO timestamp when the session started"),
  last_activity_ts: z
    .string()
    .nullable()
    .describe("Slack timestamp of last processed message"),

  // Accumulated totals
  total_cost_usd: z.number().describe("Total LLM cost for this session"),
  total_replies_posted: z.number().describe("Total replies posted to thread"),

  // Workspace state
  repo_cloned: z.boolean().describe("Whether a repo has been cloned"),
  repo_path: z.string().optional().describe("Path to cloned repo"),
  branch_name: z.string().nullable().describe("Current working branch name"),
  pr_url: z.string().nullable().describe("URL of created PR, if any"),

  // Exit state
  should_exit: z.boolean().describe("Whether to exit the polling loop"),
  exit_reason: z
    .enum(["timeout", "no_thread", "user_done", "error"])
    .nullable()
    .describe("Reason for exiting"),

  // Per-iteration results
  responded: z.boolean().describe("Whether we posted a response this iteration"),
  response_text: z.string().nullable().describe("Text of last response"),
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

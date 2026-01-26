import { WebClient } from "@slack/web-api";
import { SlackResponseSchema, type SlackMessage, type SlackReaction, type SlackResponse } from "./schemas.js";

/**
 * Parse a Slack timestamp (e.g., "1234567890.123456") to a Date
 */
export function parseSlackTs(ts: string): Date {
  const [seconds] = ts.split(".");
  return new Date(parseInt(seconds, 10) * 1000);
}

/**
 * Add reactions to Slack messages
 */
export async function addReactions(
  slack: WebClient,
  channel: string,
  reactions: SlackReaction[]
): Promise<void> {
  if (reactions.length === 0) return;

  await Promise.all(
    reactions.map(async (reaction) => {
      try {
        await slack.reactions.add({
          channel,
          timestamp: reaction.timestamp,
          name: reaction.name,
        });
        console.error(`Added reaction :${reaction.name}: to ${reaction.timestamp}`);
      } catch (error) {
        console.error(`Failed to add reaction :${reaction.name}:`, error);
      }
    })
  );
}

/**
 * Parse Claude Agent SDK result message
 */
export function parseAgentResult(message: {
  type: string;
  subtype?: string;
  total_cost_usd?: number;
  structured_output?: unknown;
  errors?: unknown;
}): { response: SlackResponse | null; costUsd: number } {
  if (message.type !== "result") {
    return { response: null, costUsd: 0 };
  }

  const costUsd = message.total_cost_usd ?? 0;

  if (message.subtype === "success" && message.structured_output) {
    const parsed = SlackResponseSchema.safeParse(message.structured_output);
    if (parsed.success) {
      return { response: parsed.data, costUsd };
    }
    console.error("Failed to parse response:", parsed.error.issues);
  } else if (message.subtype === "error_max_structured_output_retries") {
    console.error("Failed to generate valid structured output after retries");
  } else if (message.subtype === "error_during_execution") {
    console.error("Error during execution:", message.errors);
  }

  return { response: null, costUsd };
}

export type FetchThreadResult =
  | { status: "success"; messages: SlackMessage[] }
  | { status: "thread_not_found" }
  | { status: "error" };

/**
 * Fetch new messages from a Slack thread, filtering out bot messages
 */
export async function fetchNewThreadMessages(
  slack: WebClient,
  channel: string,
  threadTs: string,
  oldest: string | null
): Promise<FetchThreadResult> {
  // Get bot's user ID to filter out own messages
  let botUserId: string | undefined;
  try {
    const authResult = await slack.auth.test();
    botUserId = authResult.user_id;
  } catch (error) {
    console.error("Failed to get bot user ID:", error);
  }

  try {
    const result = await slack.conversations.replies({
      channel,
      ts: threadTs,
      oldest: oldest || "0",
      inclusive: false,
    });

    if (!result.messages || result.messages.length === 0) {
      return { status: "success", messages: [] };
    }

    const messages = result.messages
      .filter((msg) => {
        if (msg.ts === threadTs) return false; // parent message
        if (botUserId && msg.user === botUserId) return false; // our bot
        if (msg.bot_id) return false; // any bot
        return true;
      })
      .map((msg) => ({
        user: msg.user || "unknown",
        text: msg.text || "",
        ts: msg.ts || "",
      }));

    return { status: "success", messages };
  } catch (error: unknown) {
    const slackError = error as { data?: { error?: string } };
    if (slackError.data?.error === "thread_not_found") {
      return { status: "thread_not_found" };
    }
    console.error("Failed to fetch thread replies:", error);
    return { status: "error" };
  }
}

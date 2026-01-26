import { query } from "@anthropic-ai/claude-agent-sdk";
import { WebClient } from "@slack/web-api";
import { slackifyMarkdown } from "slackify-markdown";
import { SlackResponseSchema, toJsonSchema, type SlackResponse } from "./schemas.js";
import { addReactions, parseAgentResult } from "./utils.js";

// Environment variables passed from workflow
const SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN!;
const SLACK_CHANNEL = process.env.SLACK_CHANNEL!;
const THREAD_TS = process.env.THREAD_TS!;
const SYSTEM_PROMPT = process.env.SYSTEM_PROMPT!;
const USER_MESSAGE = process.env.USER_MESSAGE!;
const MODEL = process.env.MODEL || "sonnet";

/**
 * Output schema for the respond step
 */
export interface RespondOutput {
  channel_id: string;
  thread_ts: string;
  responded: boolean;
  response_text: string | null;
  cost_usd: number;
}

/**
 * Acknowledge and respond to the initial thread message using Claude Agent SDK
 */
async function respond(): Promise<RespondOutput> {
  console.error(`Responding to thread ${THREAD_TS} in ${SLACK_CHANNEL}`);
  console.error(`User message: ${USER_MESSAGE.slice(0, 200)}`);

  const slack = new WebClient(SLACK_BOT_TOKEN);

  // Acknowledge with eyes reaction
  try {
    await slack.reactions.add({
      channel: SLACK_CHANNEL,
      timestamp: THREAD_TS,
      name: "eyes",
    });
    console.error("Added eyes reaction to acknowledge message");
  } catch (error) {
    console.error("Failed to add acknowledgment reaction:", error);
  }

  // Call Claude to generate response
  const schema = toJsonSchema(SlackResponseSchema);
  let response: SlackResponse | null = null;
  let costUsd = 0;

  for await (const message of query({
    prompt: USER_MESSAGE,
    options: {
      systemPrompt: SYSTEM_PROMPT,
      model: MODEL,
      allowDangerouslySkipPermissions: true,
      permissionMode: "bypassPermissions",
      outputFormat: {
        type: "json_schema",
        schema: schema as Record<string, unknown>,
      },
    },
  })) {
    const result = parseAgentResult(message);
    if (result.costUsd) costUsd = result.costUsd;
    if (result.response) response = result.response;
  }

  if (!response) {
    return {
      channel_id: SLACK_CHANNEL,
      thread_ts: THREAD_TS,
      responded: false,
      response_text: null,
      cost_usd: costUsd,
    };
  }

  // Add reactions if specified
  if (response.reactions) {
    await addReactions(slack, SLACK_CHANNEL, response.reactions);
  }

  // Post response if needed
  let responseText: string | null = null;
  if (response.should_respond && response.response) {
    try {
      // Convert markdown to Slack format
      const slackText = slackifyMarkdown(response.response);

      await slack.chat.postMessage({
        channel: SLACK_CHANNEL,
        thread_ts: THREAD_TS,
        text: slackText,
        unfurl_links: false,
        unfurl_media: false,
      });

      responseText = response.response;
      console.error("Response posted successfully");
    } catch (error) {
      console.error("Failed to post response:", error);
    }
  }

  return {
    channel_id: SLACK_CHANNEL,
    thread_ts: THREAD_TS,
    responded: response.should_respond && !!responseText,
    response_text: responseText,
    cost_usd: costUsd,
  };
}

async function main(): Promise<void> {
  const result = await respond();
  // Output result to stdout for workflow to capture
  console.log(JSON.stringify(result));
}

main().catch((error) => {
  console.error("Respond step failed:", error);
  process.exit(1);
});

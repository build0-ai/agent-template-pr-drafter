import { query } from "@anthropic-ai/claude-agent-sdk";
import { WebClient } from "@slack/web-api";
import { slackifyMarkdown } from "slackify-markdown";
import {
  SlackResponseSchema,
  toJsonSchema,
  type PollState,
  type SlackResponse,
} from "./schemas.js";
import { addReactions, fetchNewThreadMessages, parseAgentResult, parseSlackTs } from "./utils.js";

// Environment variables passed from workflow
const SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN!;
const SLACK_CHANNEL = process.env.SLACK_CHANNEL!;
const THREAD_TS = process.env.THREAD_TS!;
const PREV_STATE = process.env.PREV_STATE || "{}";
const SYSTEM_PROMPT = process.env.SYSTEM_PROMPT!;
const MODEL = process.env.MODEL || "sonnet";

// 24 hours in milliseconds
const TIMEOUT_MS = 24 * 60 * 60 * 1000;

/**
 * Check for new messages in the Slack thread and respond using Claude
 */
async function pollAndRespond(
  slack: WebClient,
  channel: string,
  threadTs: string,
  prevState: Partial<PollState>,
  systemPrompt: string
): Promise<PollState> {
  console.error(`prevState received: ${JSON.stringify(prevState)}`);
  const now = new Date();
  const startTime = prevState.start_time || now.toISOString();
  let lastActivityTs: string | null = prevState.last_activity_ts ?? null;

  // Initialize accumulated state from previous iteration
  let totalCostUsd = prevState.total_cost_usd ?? 0;
  let totalRepliesPosted = prevState.total_replies_posted ?? 0;
  let prUrl = prevState.pr_url ?? null;

  // Check if 24 hours have passed since last activity
  const lastActivityTime = lastActivityTs
    ? parseSlackTs(lastActivityTs)
    : new Date(startTime);
  const timeSinceActivity = now.getTime() - lastActivityTime.getTime();

  if (timeSinceActivity >= TIMEOUT_MS) {
    console.error("24 hour timeout reached, exiting");
    return {
      should_exit: true,
      last_activity_ts: lastActivityTs,
      start_time: startTime,
      total_cost_usd: totalCostUsd,
      total_replies_posted: totalRepliesPosted,
      pr_url: prUrl,
    };
  }

  // Fetch new thread messages
  const fetchResult = await fetchNewThreadMessages(slack, channel, threadTs, lastActivityTs);

  if (fetchResult.status === "thread_not_found") {
    return {
      should_exit: true,
      last_activity_ts: lastActivityTs,
      start_time: startTime,
      total_cost_usd: totalCostUsd,
      total_replies_posted: totalRepliesPosted,
      pr_url: prUrl,
    };
  }

  const newMessages = fetchResult.status === "success" ? fetchResult.messages : [];

  // Update last activity timestamp to newest user message
  if (newMessages.length > 0) {
    lastActivityTs = newMessages[newMessages.length - 1].ts;
  }

  // If no new messages, return early
  if (newMessages.length === 0) {
    return {
      should_exit: false,
      last_activity_ts: lastActivityTs,
      start_time: startTime,
      total_cost_usd: totalCostUsd,
      total_replies_posted: totalRepliesPosted,
      pr_url: prUrl,
    };
  }

  // Build prompt with new messages
  const userPrompt = `## New Messages from User
${JSON.stringify(newMessages, null, 2)}`;

  // Call Claude to generate response
  const schema = toJsonSchema(SlackResponseSchema);
  let response: SlackResponse | null = null;
  let iterationCostUsd = 0;

  for await (const message of query({
    prompt: userPrompt,
    options: {
      systemPrompt,
      model: MODEL,
      allowDangerouslySkipPermissions: true,
      continue: true,
      permissionMode: "bypassPermissions",
      outputFormat: {
        type: "json_schema",
        schema: schema as Record<string, unknown>,
      },
    },
  })) {
    const result = parseAgentResult(message);
    if (result.costUsd) iterationCostUsd = result.costUsd;
    if (result.response) response = result.response;
  }

  // Add this iteration's cost to the running total
  totalCostUsd += iterationCostUsd;
  console.error(
    `LLM cost this iteration: $${iterationCostUsd.toFixed(4)} (total: $${totalCostUsd.toFixed(4)})`
  );

  if (!response) {
    return {
      should_exit: false,
      last_activity_ts: lastActivityTs,
      start_time: startTime,
      total_cost_usd: totalCostUsd,
      total_replies_posted: totalRepliesPosted,
      pr_url: prUrl,
    };
  }

  // Add reactions if specified
  if (response.reactions) {
    await addReactions(slack, channel, response.reactions);
  }

  // Post response if needed
  if (response.should_respond && response.response) {
    try {
      const slackText = slackifyMarkdown(response.response);
      const postResult = await slack.chat.postMessage({
        channel,
        thread_ts: threadTs,
        text: slackText,
        unfurl_links: false,
        unfurl_media: false,
      });
      if (postResult.ts) {
        lastActivityTs = postResult.ts;
      }
      totalRepliesPosted++;

      // Check if response contains a PR URL
      const prUrlMatch = response.response.match(/https:\/\/github\.com\/[^\s]+\/pull\/\d+/);
      if (prUrlMatch) {
        prUrl = prUrlMatch[0];
      }
    } catch (error) {
      console.error("Failed to post response:", error);
    }
  }

  // Check for exit signals in user messages
  const lastMessage = newMessages[newMessages.length - 1].text.toLowerCase();
  const exitPhrases = ["thanks", "thank you", "done", "that's all", "goodbye", "bye"];
  const userDone = exitPhrases.some((phrase) => lastMessage.includes(phrase));

  return {
    should_exit: userDone,
    last_activity_ts: lastActivityTs,
    start_time: startTime,
    total_cost_usd: totalCostUsd,
    total_replies_posted: totalRepliesPosted,
    pr_url: prUrl,
  };
}

async function main(): Promise<void> {
  console.error(`Polling Slack thread ${THREAD_TS} in ${SLACK_CHANNEL}`);

  const slack = new WebClient(SLACK_BOT_TOKEN);

  let prevState: Partial<PollState>;
  try {
    prevState = JSON.parse(PREV_STATE);
  } catch {
    prevState = {};
  }

  const result = await pollAndRespond(
    slack,
    SLACK_CHANNEL,
    THREAD_TS,
    prevState,
    SYSTEM_PROMPT
  );

  // Output result to stdout for workflow to capture
  console.log(JSON.stringify(result));
}

main().catch((error) => {
  console.error("Poll failed:", error);
  process.exit(1);
});

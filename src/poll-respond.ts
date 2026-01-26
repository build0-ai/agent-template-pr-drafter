import { query } from "@anthropic-ai/claude-agent-sdk";
import { WebClient } from "@slack/web-api";
import { slackifyMarkdown } from "slackify-markdown";
import {
  SlackResponseSchema,
  toJsonSchema,
  type PollState,
  type SlackMessage,
  type SlackResponse,
} from "./schemas.js";

// Environment variables passed from workflow
const SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN!;
const SLACK_CHANNEL = process.env.SLACK_CHANNEL!;
const THREAD_TS = process.env.THREAD_TS!;
const PREV_STATE = process.env.PREV_STATE || "{}";
const PROMPT = process.env.PROMPT!;
const MODEL = process.env.MODEL || "sonnet";

// 24 hours in milliseconds
const TIMEOUT_MS = 24 * 60 * 60 * 1000;

/**
 * Parse a Slack timestamp (e.g., "1234567890.123456") to a Date
 */
function parseSlackTs(ts: string): Date {
  const [seconds] = ts.split(".");
  return new Date(parseInt(seconds, 10) * 1000);
}

/**
 * Check for new messages in the Slack thread and respond using Claude
 */
async function pollAndRespond(
  slack: WebClient,
  channel: string,
  threadTs: string,
  prevState: Partial<PollState>,
  prompt: string
): Promise<PollState> {
  console.error(`prevState received: ${JSON.stringify(prevState)}`);
  const now = new Date();
  const startTime = prevState.start_time || now.toISOString();
  let lastActivityTs: string | null = prevState.last_activity_ts ?? null;

  // Initialize accumulated state from previous iteration
  let totalCostUsd = prevState.total_cost_usd ?? 0;
  let totalRepliesPosted = prevState.total_replies_posted ?? 0;
  const repoCloned = prevState.repo_cloned ?? false;
  const repoPath = prevState.repo_path;
  const branchName = prevState.branch_name ?? null;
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
      exit_reason: "timeout",
      responded: false,
      response_text: null,
      last_activity_ts: lastActivityTs,
      start_time: startTime,
      total_cost_usd: totalCostUsd,
      total_replies_posted: totalRepliesPosted,
      repo_cloned: repoCloned,
      repo_path: repoPath,
      branch_name: branchName,
      pr_url: prUrl,
    };
  }

  // Get bot's user ID to filter out own messages
  let botUserId: string | undefined;
  try {
    const authResult = await slack.auth.test();
    botUserId = authResult.user_id;
    console.error(`Bot user ID: ${botUserId}`);
  } catch (error) {
    console.error("Failed to get bot user ID:", error);
  }

  // Fetch thread replies
  console.error(`Fetching replies with oldest: ${lastActivityTs || "0"}`);
  let newMessages: SlackMessage[] = [];
  try {
    const result = await slack.conversations.replies({
      channel,
      ts: threadTs,
      oldest: lastActivityTs || "0",
      inclusive: false,
    });

    if (!result.messages || result.messages.length === 0) {
      console.error("No messages found in thread");
    } else {
      console.error(`Slack returned ${result.messages.length} messages`);
      newMessages = result.messages
        .filter((msg) => {
          const isParent = msg.ts === threadTs;
          const isOurBot = botUserId && msg.user === botUserId;
          const isAnyBot = !!msg.bot_id;
          const shouldFilter = isParent || isOurBot || isAnyBot;
          console.error(
            `  Message ts=${msg.ts} user=${msg.user} bot_id=${msg.bot_id} -> ${shouldFilter ? "FILTERED" : "KEPT"}`
          );
          if (isParent) return false;
          if (isOurBot) return false;
          if (isAnyBot) return false;
          return true;
        })
        .map((msg) => ({
          user: msg.user || "unknown",
          text: msg.text || "",
          ts: msg.ts || "",
        }));

      console.error(
        `Found ${newMessages.length} new user messages after filtering`
      );
    }
  } catch (error: unknown) {
    const slackError = error as { data?: { error?: string } };
    if (slackError.data?.error === "thread_not_found") {
      console.error("Thread not found, exiting");
      return {
        should_exit: true,
        exit_reason: "no_thread",
        responded: false,
        response_text: null,
        last_activity_ts: lastActivityTs,
        start_time: startTime,
        total_cost_usd: totalCostUsd,
        total_replies_posted: totalRepliesPosted,
        repo_cloned: repoCloned,
        repo_path: repoPath,
        branch_name: branchName,
        pr_url: prUrl,
      };
    }
    console.error("Failed to fetch thread replies:", error);
  }

  // Update last activity timestamp to newest user message
  if (newMessages.length > 0) {
    lastActivityTs = newMessages[newMessages.length - 1].ts;
  }

  // If no new messages, return early
  if (newMessages.length === 0) {
    return {
      should_exit: false,
      exit_reason: null,
      responded: false,
      response_text: null,
      last_activity_ts: lastActivityTs,
      start_time: startTime,
      total_cost_usd: totalCostUsd,
      total_replies_posted: totalRepliesPosted,
      repo_cloned: repoCloned,
      repo_path: repoPath,
      branch_name: branchName,
      pr_url: prUrl,
    };
  }

  // Build context about current workspace state
  const workspaceContext = `
## Current Workspace State
- Repo cloned: ${repoCloned ? `Yes (${repoPath})` : "No"}
- Working branch: ${branchName || "None"}
- PR created: ${prUrl || "None"}
`;

  // Build prompt with new messages
  const fullPrompt = `${prompt}

${workspaceContext}

## New Messages from User
${JSON.stringify(newMessages, null, 2)}

Respond to the user's latest message. If they're asking you to do something, do it using your shell access. If they want a PR, create one with \`gh pr create\`.`;

  // Call Claude to generate response
  const schema = toJsonSchema(SlackResponseSchema);
  let response: SlackResponse | null = null;
  let iterationCostUsd = 0;

  console.error("Running Claude Agent SDK to formulate response...");

  for await (const message of query({
    prompt: fullPrompt,
    options: {
      model: MODEL,
      allowDangerouslySkipPermissions: true,
      continue: true, // KEY: Maintains context across iterations
      permissionMode: "bypassPermissions",
      outputFormat: {
        type: "json_schema",
        schema: schema as Record<string, unknown>,
      },
    },
  })) {
    console.error(JSON.stringify(message));

    if (message.type === "result") {
      iterationCostUsd = message.total_cost_usd;

      if (message.subtype === "success" && message.structured_output) {
        const parsed = SlackResponseSchema.safeParse(message.structured_output);
        if (parsed.success) {
          response = parsed.data;
          console.error(`Response generated:`);
          console.error(`  Should respond: ${response.should_respond}`);
          console.error(`  Response length: ${response.response?.length || 0}`);
        } else {
          console.error("Failed to parse response:", parsed.error.issues);
        }
      } else if (message.subtype === "error_max_structured_output_retries") {
        console.error("Failed to generate valid structured output after retries");
      } else if (message.subtype === "error_during_execution") {
        console.error("Error during execution:", message.errors);
      }
    }
  }

  // Add this iteration's cost to the running total
  totalCostUsd += iterationCostUsd;
  console.error(
    `LLM cost this iteration: $${iterationCostUsd.toFixed(4)} (total: $${totalCostUsd.toFixed(4)})`
  );

  if (!response) {
    return {
      should_exit: false,
      exit_reason: null,
      responded: false,
      response_text: null,
      last_activity_ts: lastActivityTs,
      start_time: startTime,
      total_cost_usd: totalCostUsd,
      total_replies_posted: totalRepliesPosted,
      repo_cloned: repoCloned,
      repo_path: repoPath,
      branch_name: branchName,
      pr_url: prUrl,
    };
  }

  // Post response if needed
  let didRespond = false;
  let responseText: string | null = null;
  if (response.should_respond && response.response) {
    console.error("Posting response to thread...");
    try {
      // Convert markdown to Slack format
      const slackText = slackifyMarkdown(response.response);

      const postResult = await slack.chat.postMessage({
        channel,
        thread_ts: threadTs,
        text: slackText,
        unfurl_links: false,
        unfurl_media: false,
      });

      // Update lastActivityTs to our response's timestamp
      if (postResult.ts) {
        lastActivityTs = postResult.ts;
      }
      didRespond = true;
      responseText = response.response;
      totalRepliesPosted++;
      console.error(
        `Response posted successfully (total replies: ${totalRepliesPosted})`
      );

      // Check if response contains a PR URL
      const prUrlMatch = response.response.match(
        /https:\/\/github\.com\/[^\s]+\/pull\/\d+/
      );
      if (prUrlMatch) {
        prUrl = prUrlMatch[0];
        console.error(`PR URL detected: ${prUrl}`);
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
    exit_reason: userDone ? "user_done" : null,
    responded: didRespond,
    response_text: responseText,
    last_activity_ts: lastActivityTs,
    start_time: startTime,
    total_cost_usd: totalCostUsd,
    total_replies_posted: totalRepliesPosted,
    repo_cloned: repoCloned,
    repo_path: repoPath,
    branch_name: branchName,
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
    PROMPT
  );

  // Output result to stdout for workflow to capture
  console.log(JSON.stringify(result));
}

// Only run main when executed directly
if (process.argv[1]?.includes("poll-respond")) {
  main().catch((error) => {
    console.error("Poll failed:", error);
    process.exit(1);
  });
}

import { WebClient } from "@slack/web-api";
import type { AcknowledgeOutput } from "./schemas.js";

// Environment variables from workflow
const SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN!;
const SLACK_CHANNEL = process.env.SLACK_CHANNEL!;
const SLACK_THREAD_TS = process.env.SLACK_THREAD_TS!;
const USER_MESSAGE = process.env.USER_MESSAGE || "";

/**
 * Post an initial acknowledgment to the Slack thread
 * This lets the user know the agent has received their request
 */
async function main(): Promise<void> {
  console.error(`Acknowledging mention in channel ${SLACK_CHANNEL}, thread ${SLACK_THREAD_TS}`);
  console.error(`User message: ${USER_MESSAGE.slice(0, 200)}`);

  const slack = new WebClient(SLACK_BOT_TOKEN);

  // Extract any repo mention from the message (e.g., "owner/repo" or "github.com/owner/repo")
  const repoMatch = USER_MESSAGE.match(
    /(?:github\.com\/)?([a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+)/
  );
  const mentionedRepo = repoMatch ? repoMatch[1] : null;

  // Build acknowledgment message
  let ackMessage: string;
  if (mentionedRepo) {
    ackMessage = `Got it! I'll help you with \`${mentionedRepo}\`. Let me take a look...`;
  } else {
    ackMessage = `Hey! I'm ready to help you draft a PR. Which repository would you like me to work on? (e.g., \`owner/repo\`)`;
  }

  try {
    // Post acknowledgment in thread
    const result = await slack.chat.postMessage({
      channel: SLACK_CHANNEL,
      thread_ts: SLACK_THREAD_TS,
      text: ackMessage,
      unfurl_links: false,
      unfurl_media: false,
    });

    if (!result.ok) {
      throw new Error(`Failed to post message: ${result.error}`);
    }

    console.error(`Posted acknowledgment: ${ackMessage}`);

    // Output structured data for workflow
    const output: AcknowledgeOutput = {
      channel_id: SLACK_CHANNEL,
      thread_ts: SLACK_THREAD_TS,
      initial_message: USER_MESSAGE,
    };

    // Output to stdout for workflow to capture
    console.log(JSON.stringify(output));
  } catch (error) {
    console.error("Failed to post acknowledgment:", error);
    throw error;
  }
}

main().catch((error) => {
  console.error("Acknowledge step failed:", error);
  process.exit(1);
});

# Slack PR Drafter Agent

Conversational PR drafting via Slack threads. Users tag `@build0` in a channel, converse in the thread, and the agent writes code and drafts PRs using `gh` CLI.

## Architecture

```
User tags @build0 in Slack channel
    ↓
Slack sends app_mention webhook → Nango
    ↓
Nango forwards to /api/webhooks/nango
    ↓
SlackEventHandler matches → triggers agent run
    ↓
workflow.json executes:
  1. React with eyes emoji + respond to initial message
  2. Poll loop (with Claude Agent SDK continue: true):
     - Wait 30 seconds
     - Fetch new thread messages
     - Claude responds (with shell access for coding)
     - Post response to thread
     - Repeat until timeout or user done
  3. Record analytics metrics
```

## Files

| File | Purpose |
|------|---------|
| `workflow.json` | Workflow definition with polling loop |
| `src/respond.ts` | Acknowledges and responds to initial message |
| `src/poll-respond.ts` | Polls for new messages and responds |
| `src/schemas.ts` | Zod schemas for structured output |
| `src/utils.ts` | Shared utilities (Slack helpers, agent result parsing) |

## Workflow Steps

1. **respond** - React with eyes emoji, respond to initial message using Claude Agent SDK
2. **poll-wait** - Sleep 30 seconds between polls
3. **poll-respond** - Fetch new messages, respond with Claude (uses `continue: true`)
4. **check-if-done** - Exit if user said "thanks"/"done" or 24h timeout, else loop to poll-wait
5. **wrap-up** - Record analytics metrics (PRs created, LLM cost, replies posted)

## Key Design Patterns

### Claude Agent SDK with `systemPrompt` and `continue: true`

Both `respond` and `poll-respond` use Claude Agent SDK with `systemPrompt` in options:

```typescript
for await (const message of query({
  prompt: userMessage,
  options: {
    systemPrompt: SYSTEM_PROMPT,
    model: MODEL,
    continue: true,  // Maintains context across poll iterations
    permissionMode: "bypassPermissions",
    outputFormat: { type: "json_schema", schema },
  },
})) {
  const result = parseAgentResult(message);
  if (result.response) response = result.response;
}
```

### Structured Output Schema

The agent outputs a structured `SlackResponse`:

```typescript
{
  should_respond: boolean,  // Whether to post a message
  response?: string,        // Message text (max 500 chars)
  reactions?: Array<{       // Optional emoji reactions
    name: string,           // e.g., "thumbsup"
    timestamp: string       // Message to react to
  }>
}
```

### State Persistence

State is passed between poll iterations via `PREV_STATE` environment variable:

- `start_time` - Session start timestamp
- `last_activity_ts` - Last processed Slack message timestamp
- `total_cost_usd` - Accumulated LLM cost
- `total_replies_posted` - Reply count
- `should_exit` - Whether to exit the polling loop
- `pr_url` - Created PR URL (if any)

### Shared Utilities (`src/utils.ts`)

| Function | Purpose |
|----------|---------|
| `parseSlackTs(ts)` | Convert Slack timestamp to Date |
| `addReactions(slack, channel, reactions)` | Add emoji reactions to messages |
| `parseAgentResult(message)` | Parse Claude Agent SDK result |
| `fetchNewThreadMessages(slack, channel, threadTs, oldest)` | Fetch and filter new thread messages |

### Exit Conditions

- **24-hour timeout** - No activity for 24 hours
- **User done** - User says "thanks", "done", "goodbye", etc.
- **Thread deleted** - Slack returns `thread_not_found`

## Required Integrations

| Integration | Purpose |
|-------------|---------|
| Slack | Post messages, add reactions, read thread replies |
| GitHub | Clone repos and create PRs via `gh` CLI |
| Anthropic | AI-powered code generation (Claude Agent SDK) |

## Environment Variables

Set by workflow from credentials:

| Variable | Source |
|----------|--------|
| `SLACK_BOT_TOKEN` | `credentials['slack'].access_token` |
| `GH_TOKEN` | `credentials['github-app-oauth'].access_token` |
| `ANTHROPIC_API_KEY` | `credentials['anthropic-api'].ANTHROPIC_API_KEY` |
| `ANTHROPIC_BASE_URL` | `credentials['anthropic-api'].ANTHROPIC_BASE_URL` |

## Related Documentation

- Platform integration: `platform/apps/web/src/be/integrations/AGENTS.md`
- Agent templates: `platform/apps/web/src/lib/AGENTS.md`
- Similar pattern: `agent-template-security-monitor/src/poll-slack.ts`

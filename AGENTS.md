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
  1. Post acknowledgment in thread
  2. Poll loop (with Claude Agent SDK continue: true):
     - Fetch new thread messages
     - Claude responds (with shell access for coding)
     - Post response to thread
     - Repeat until timeout or user done
```

## Files

| File | Purpose |
|------|---------|
| `workflow.json` | Workflow definition with polling loop |
| `src/acknowledge.ts` | Posts initial acknowledgment to Slack thread |
| `src/poll-respond.ts` | Main conversation loop using Claude Agent SDK |
| `src/schemas.ts` | Zod schemas for structured output |

## Workflow Steps

1. **acknowledge** - Post initial message to Slack thread
2. **poll-wait** - Sleep 30 seconds between polls
3. **poll-respond** - Check for new messages, respond with Claude
4. **check-if-done** - Exit if user said "thanks"/"done" or 24h timeout
5. **wrap-up** - Record analytics metrics

## Key Design Patterns

### Claude Agent SDK with `continue: true`

The `poll-respond` step uses Claude Agent SDK with `continue: true` to maintain conversation context across poll iterations. This is the same pattern used by `agent-template-security-monitor`.

```typescript
for await (const message of query({
  prompt: fullPrompt,
  options: {
    model: MODEL,
    continue: true,  // Maintains context across iterations
    permissionMode: "bypassPermissions",
    outputFormat: { type: "json_schema", schema },
  },
})) {
  // Handle response
}
```

### State Persistence

State is passed between workflow iterations via the `PREV_STATE` environment variable:

- `start_time` - Session start timestamp
- `last_activity_ts` - Last processed Slack message timestamp
- `total_cost_usd` - Accumulated LLM cost
- `total_replies_posted` - Reply count
- `repo_cloned` - Whether a repo has been cloned
- `branch_name` - Current working branch
- `pr_url` - Created PR URL (if any)

### Exit Conditions

- **24-hour timeout** - No activity for 24 hours
- **User done** - User says "thanks", "done", "goodbye", etc.
- **Thread deleted** - Slack returns `thread_not_found`

## Required Integrations

| Integration | Purpose |
|-------------|---------|
| Slack | Post messages and read thread replies |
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

import { describe, it, expect } from "vitest";
import {
  SlackReactionSchema,
  SlackResponseSchema,
  PollStateSchema,
  toJsonSchema,
} from "../src/schemas.js";

describe("SlackReactionSchema", () => {
  it("validates a valid reaction", () => {
    const reaction = {
      name: "thumbsup",
      timestamp: "1234567890.123456",
    };

    const result = SlackReactionSchema.safeParse(reaction);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(reaction);
    }
  });

  it("rejects reaction with missing name", () => {
    const reaction = {
      timestamp: "1234567890.123456",
    };

    const result = SlackReactionSchema.safeParse(reaction);
    expect(result.success).toBe(false);
  });

  it("rejects reaction with missing timestamp", () => {
    const reaction = {
      name: "thumbsup",
    };

    const result = SlackReactionSchema.safeParse(reaction);
    expect(result.success).toBe(false);
  });
});

describe("SlackResponseSchema", () => {
  it("validates minimal response with just should_respond", () => {
    const response = {
      should_respond: false,
    };

    const result = SlackResponseSchema.safeParse(response);
    expect(result.success).toBe(true);
  });

  it("validates response with all fields", () => {
    const response = {
      should_respond: true,
      response: "Hello!",
      reactions: [{ name: "eyes", timestamp: "1234567890.123456" }],
    };

    const result = SlackResponseSchema.safeParse(response);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(response);
    }
  });

  it("validates response with empty reactions array", () => {
    const response = {
      should_respond: true,
      response: "Hi there!",
      reactions: [],
    };

    const result = SlackResponseSchema.safeParse(response);
    expect(result.success).toBe(true);
  });

  it("rejects response without should_respond", () => {
    const response = {
      response: "Hello!",
    };

    const result = SlackResponseSchema.safeParse(response);
    expect(result.success).toBe(false);
  });

  it("rejects response with invalid reaction", () => {
    const response = {
      should_respond: true,
      reactions: [{ name: "thumbsup" }], // missing timestamp
    };

    const result = SlackResponseSchema.safeParse(response);
    expect(result.success).toBe(false);
  });
});

describe("PollStateSchema", () => {
  it("validates a complete poll state", () => {
    const state = {
      start_time: "2024-01-15T10:00:00Z",
      last_activity_ts: "1234567890.123456",
      total_cost_usd: 0.05,
      total_replies_posted: 3,
      should_exit: false,
      pr_url: "https://github.com/org/repo/pull/123",
    };

    const result = PollStateSchema.safeParse(state);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(state);
    }
  });

  it("validates state with null last_activity_ts", () => {
    const state = {
      start_time: "2024-01-15T10:00:00Z",
      last_activity_ts: null,
      total_cost_usd: 0,
      total_replies_posted: 0,
      should_exit: false,
      pr_url: null,
    };

    const result = PollStateSchema.safeParse(state);
    expect(result.success).toBe(true);
  });

  it("rejects state with missing required fields", () => {
    const state = {
      start_time: "2024-01-15T10:00:00Z",
    };

    const result = PollStateSchema.safeParse(state);
    expect(result.success).toBe(false);
  });

  it("rejects state with invalid cost type", () => {
    const state = {
      start_time: "2024-01-15T10:00:00Z",
      last_activity_ts: null,
      total_cost_usd: "not a number",
      total_replies_posted: 0,
      should_exit: false,
      pr_url: null,
    };

    const result = PollStateSchema.safeParse(state);
    expect(result.success).toBe(false);
  });
});

describe("toJsonSchema", () => {
  it("converts SlackReactionSchema to JSON Schema", () => {
    const jsonSchema = toJsonSchema(SlackReactionSchema);

    expect(jsonSchema).toHaveProperty("type", "object");
    expect(jsonSchema).toHaveProperty("properties");
    expect(jsonSchema).toHaveProperty("required");
  });

  it("converts SlackResponseSchema to JSON Schema", () => {
    const jsonSchema = toJsonSchema(SlackResponseSchema);

    expect(jsonSchema).toHaveProperty("type", "object");
    expect(jsonSchema).toHaveProperty("properties");

    const properties = jsonSchema.properties as Record<string, unknown>;
    expect(properties).toHaveProperty("should_respond");
    expect(properties).toHaveProperty("response");
    expect(properties).toHaveProperty("reactions");
  });

  it("includes descriptions in JSON Schema", () => {
    const jsonSchema = toJsonSchema(SlackReactionSchema);
    const properties = jsonSchema.properties as Record<string, { description?: string }>;

    expect(properties.name).toHaveProperty("description");
    expect(properties.timestamp).toHaveProperty("description");
  });
});

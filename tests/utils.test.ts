import { describe, it, expect, vi, beforeEach } from "vitest";
import { parseSlackTs, addReactions, parseAgentResult } from "../src/utils.js";

describe("parseSlackTs", () => {
  it("parses a Slack timestamp to a Date", () => {
    const ts = "1234567890.123456";
    const result = parseSlackTs(ts);
    expect(result).toBeInstanceOf(Date);
    expect(result.getTime()).toBe(1234567890 * 1000);
  });

  it("handles timestamps without decimal part", () => {
    const ts = "1609459200.000000";
    const result = parseSlackTs(ts);
    expect(result.getTime()).toBe(1609459200 * 1000);
  });

  it("ignores microseconds portion", () => {
    const ts1 = "1234567890.000000";
    const ts2 = "1234567890.999999";
    expect(parseSlackTs(ts1).getTime()).toBe(parseSlackTs(ts2).getTime());
  });
});

describe("addReactions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns early when reactions array is empty", async () => {
    const mockSlack = {
      reactions: {
        add: vi.fn(),
      },
    };

    await addReactions(mockSlack as any, "C123", []);
    expect(mockSlack.reactions.add).not.toHaveBeenCalled();
  });

  it("adds multiple reactions in parallel", async () => {
    const mockSlack = {
      reactions: {
        add: vi.fn().mockResolvedValue({}),
      },
    };

    const reactions = [
      { name: "thumbsup", timestamp: "1234567890.123456" },
      { name: "eyes", timestamp: "1234567890.123457" },
    ];

    await addReactions(mockSlack as any, "C123", reactions);

    expect(mockSlack.reactions.add).toHaveBeenCalledTimes(2);
    expect(mockSlack.reactions.add).toHaveBeenCalledWith({
      channel: "C123",
      timestamp: "1234567890.123456",
      name: "thumbsup",
    });
    expect(mockSlack.reactions.add).toHaveBeenCalledWith({
      channel: "C123",
      timestamp: "1234567890.123457",
      name: "eyes",
    });
  });

  it("continues even if one reaction fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mockSlack = {
      reactions: {
        add: vi
          .fn()
          .mockRejectedValueOnce(new Error("Rate limited"))
          .mockResolvedValueOnce({}),
      },
    };

    const reactions = [
      { name: "thumbsup", timestamp: "1234567890.123456" },
      { name: "eyes", timestamp: "1234567890.123457" },
    ];

    await addReactions(mockSlack as any, "C123", reactions);

    expect(mockSlack.reactions.add).toHaveBeenCalledTimes(2);
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});

describe("parseAgentResult", () => {
  it("returns null response for non-result messages", () => {
    const message = { type: "progress" };
    const result = parseAgentResult(message);
    expect(result).toEqual({ response: null, costUsd: 0 });
  });

  it("parses successful result with valid structured output", () => {
    const message = {
      type: "result",
      subtype: "success",
      total_cost_usd: 0.05,
      structured_output: {
        should_respond: true,
        response: "Hello there!",
      },
    };

    const result = parseAgentResult(message);
    expect(result.costUsd).toBe(0.05);
    expect(result.response).toEqual({
      should_respond: true,
      response: "Hello there!",
    });
  });

  it("returns cost but null response for invalid structured output", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const message = {
      type: "result",
      subtype: "success",
      total_cost_usd: 0.03,
      structured_output: {
        invalid: "schema",
      },
    };

    const result = parseAgentResult(message);
    expect(result.costUsd).toBe(0.03);
    expect(result.response).toBeNull();
    consoleSpy.mockRestore();
  });

  it("handles error_max_structured_output_retries subtype", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const message = {
      type: "result",
      subtype: "error_max_structured_output_retries",
      total_cost_usd: 0.02,
    };

    const result = parseAgentResult(message);
    expect(result.costUsd).toBe(0.02);
    expect(result.response).toBeNull();
    expect(consoleSpy).toHaveBeenCalledWith(
      "Failed to generate valid structured output after retries"
    );
    consoleSpy.mockRestore();
  });

  it("handles error_during_execution subtype", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const message = {
      type: "result",
      subtype: "error_during_execution",
      total_cost_usd: 0.01,
      errors: ["Something went wrong"],
    };

    const result = parseAgentResult(message);
    expect(result.costUsd).toBe(0.01);
    expect(result.response).toBeNull();
    expect(consoleSpy).toHaveBeenCalledWith("Error during execution:", [
      "Something went wrong",
    ]);
    consoleSpy.mockRestore();
  });

  it("defaults cost to 0 when not provided", () => {
    const message = {
      type: "result",
      subtype: "success",
      structured_output: {
        should_respond: false,
      },
    };

    const result = parseAgentResult(message);
    expect(result.costUsd).toBe(0);
    expect(result.response).toEqual({ should_respond: false });
  });

  it("parses response with reactions", () => {
    const message = {
      type: "result",
      subtype: "success",
      total_cost_usd: 0.04,
      structured_output: {
        should_respond: true,
        response: "Got it!",
        reactions: [{ name: "thumbsup", timestamp: "1234567890.123456" }],
      },
    };

    const result = parseAgentResult(message);
    expect(result.response).toEqual({
      should_respond: true,
      response: "Got it!",
      reactions: [{ name: "thumbsup", timestamp: "1234567890.123456" }],
    });
  });
});

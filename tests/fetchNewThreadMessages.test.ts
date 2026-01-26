import { describe, it, expect, vi, beforeEach } from "vitest";
import { fetchNewThreadMessages } from "../src/utils.js";

describe("fetchNewThreadMessages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty messages when thread has no replies", async () => {
    const mockSlack = {
      auth: {
        test: vi.fn().mockResolvedValue({ user_id: "U123BOT" }),
      },
      conversations: {
        replies: vi.fn().mockResolvedValue({ messages: [] }),
      },
    };

    const result = await fetchNewThreadMessages(
      mockSlack as any,
      "C123",
      "1234567890.000000",
      null
    );

    expect(result).toEqual({ status: "success", messages: [] });
  });

  it("filters out the parent message", async () => {
    const threadTs = "1234567890.000000";
    const mockSlack = {
      auth: {
        test: vi.fn().mockResolvedValue({ user_id: "U123BOT" }),
      },
      conversations: {
        replies: vi.fn().mockResolvedValue({
          messages: [
            { user: "U456USER", text: "Parent message", ts: threadTs },
            { user: "U789OTHER", text: "Reply", ts: "1234567891.000000" },
          ],
        }),
      },
    };

    const result = await fetchNewThreadMessages(
      mockSlack as any,
      "C123",
      threadTs,
      null
    );

    expect(result).toEqual({
      status: "success",
      messages: [{ user: "U789OTHER", text: "Reply", ts: "1234567891.000000" }],
    });
  });

  it("filters out bot messages", async () => {
    const mockSlack = {
      auth: {
        test: vi.fn().mockResolvedValue({ user_id: "U123BOT" }),
      },
      conversations: {
        replies: vi.fn().mockResolvedValue({
          messages: [
            { user: "U123BOT", text: "Bot reply", ts: "1234567891.000000" },
            { user: "U456USER", text: "User reply", ts: "1234567892.000000" },
            { bot_id: "B789", text: "Other bot", ts: "1234567893.000000" },
          ],
        }),
      },
    };

    const result = await fetchNewThreadMessages(
      mockSlack as any,
      "C123",
      "1234567890.000000",
      null
    );

    expect(result).toEqual({
      status: "success",
      messages: [
        { user: "U456USER", text: "User reply", ts: "1234567892.000000" },
      ],
    });
  });

  it("passes oldest parameter to fetch only new messages", async () => {
    const mockSlack = {
      auth: {
        test: vi.fn().mockResolvedValue({ user_id: "U123BOT" }),
      },
      conversations: {
        replies: vi.fn().mockResolvedValue({ messages: [] }),
      },
    };

    await fetchNewThreadMessages(
      mockSlack as any,
      "C123",
      "1234567890.000000",
      "1234567895.000000"
    );

    expect(mockSlack.conversations.replies).toHaveBeenCalledWith({
      channel: "C123",
      ts: "1234567890.000000",
      oldest: "1234567895.000000",
      inclusive: false,
    });
  });

  it("uses '0' as oldest when null is provided", async () => {
    const mockSlack = {
      auth: {
        test: vi.fn().mockResolvedValue({ user_id: "U123BOT" }),
      },
      conversations: {
        replies: vi.fn().mockResolvedValue({ messages: [] }),
      },
    };

    await fetchNewThreadMessages(
      mockSlack as any,
      "C123",
      "1234567890.000000",
      null
    );

    expect(mockSlack.conversations.replies).toHaveBeenCalledWith({
      channel: "C123",
      ts: "1234567890.000000",
      oldest: "0",
      inclusive: false,
    });
  });

  it("returns thread_not_found status when thread is deleted", async () => {
    const mockSlack = {
      auth: {
        test: vi.fn().mockResolvedValue({ user_id: "U123BOT" }),
      },
      conversations: {
        replies: vi.fn().mockRejectedValue({
          data: { error: "thread_not_found" },
        }),
      },
    };

    const result = await fetchNewThreadMessages(
      mockSlack as any,
      "C123",
      "1234567890.000000",
      null
    );

    expect(result).toEqual({ status: "thread_not_found" });
  });

  it("returns error status for other API errors", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mockSlack = {
      auth: {
        test: vi.fn().mockResolvedValue({ user_id: "U123BOT" }),
      },
      conversations: {
        replies: vi.fn().mockRejectedValue(new Error("Rate limited")),
      },
    };

    const result = await fetchNewThreadMessages(
      mockSlack as any,
      "C123",
      "1234567890.000000",
      null
    );

    expect(result).toEqual({ status: "error" });
    consoleSpy.mockRestore();
  });

  it("handles missing user or text fields gracefully", async () => {
    const mockSlack = {
      auth: {
        test: vi.fn().mockResolvedValue({ user_id: "U123BOT" }),
      },
      conversations: {
        replies: vi.fn().mockResolvedValue({
          messages: [
            { ts: "1234567891.000000" }, // no user or text
            { user: "U456USER", ts: "1234567892.000000" }, // no text
          ],
        }),
      },
    };

    const result = await fetchNewThreadMessages(
      mockSlack as any,
      "C123",
      "1234567890.000000",
      null
    );

    expect(result).toEqual({
      status: "success",
      messages: [
        { user: "unknown", text: "", ts: "1234567891.000000" },
        { user: "U456USER", text: "", ts: "1234567892.000000" },
      ],
    });
  });

  it("continues filtering even if auth.test fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mockSlack = {
      auth: {
        test: vi.fn().mockRejectedValue(new Error("Auth failed")),
      },
      conversations: {
        replies: vi.fn().mockResolvedValue({
          messages: [
            { user: "U456USER", text: "Reply", ts: "1234567891.000000" },
            { bot_id: "B789", text: "Bot msg", ts: "1234567892.000000" },
          ],
        }),
      },
    };

    const result = await fetchNewThreadMessages(
      mockSlack as any,
      "C123",
      "1234567890.000000",
      null
    );

    // Still filters out bot_id messages, but can't filter by user_id
    expect(result).toEqual({
      status: "success",
      messages: [
        { user: "U456USER", text: "Reply", ts: "1234567891.000000" },
      ],
    });
    consoleSpy.mockRestore();
  });
});

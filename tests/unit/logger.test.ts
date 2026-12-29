import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger } from "../../src/logger.js";

function createCapture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(chunk.toString("utf8").trim());
      callback();
    }
  });
  return { stream, lines };
}

describe("createLogger", () => {
  it("emits JSON lines and deep-redacts sensitive keys", () => {
    const { stream, lines } = createCapture();
    const logger = createLogger("info", stream);

    logger.info("provider_call", {
      model: "gemini-2.5-flash",
      GEMINI_API_KEY: "real-secret-key",
      DATABASE_URL: "postgresql://u:p@host/db",
      nested: {
        authorization: "Bearer abc",
        "x-goog-api-key": "xyz",
        apiKey: "123",
        safeField: "ok"
      },
      list: [{ password: "pw", token: "tk", note: "visible" }]
    });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(parsed.level).toBe("info");
    expect(parsed.event).toBe("provider_call");
    expect(parsed.model).toBe("gemini-2.5-flash");
    expect(parsed.GEMINI_API_KEY).toBe("[REDACTED]");
    expect(parsed.DATABASE_URL).toBe("[REDACTED]");
    expect(parsed.nested).toEqual({
      authorization: "[REDACTED]",
      "x-goog-api-key": "[REDACTED]",
      apiKey: "[REDACTED]",
      safeField: "ok"
    });
    expect(parsed.list).toEqual([{ password: "[REDACTED]", token: "[REDACTED]", note: "visible" }]);
    expect(lines[0]).not.toContain("real-secret-key");
    expect(lines[0]).not.toContain("Bearer abc");
  });

  it("filters messages below configured level", () => {
    const { stream, lines } = createCapture();
    const logger = createLogger("warn", stream);
    logger.info("ignored_event");
    logger.warn("kept_event", { code: "RETRY" });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(parsed.event).toBe("kept_event");
  });
});

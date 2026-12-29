import type { Writable } from "node:stream";

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};

const SENSITIVE_KEY_PATTERN =
  /authorization|api.?key|x-goog-api-key|gemini_api_key|database_url|password|token|secret/i;

export function redactValue(value: unknown, keyName?: string): unknown {
  if (keyName && SENSITIVE_KEY_PATTERN.test(keyName)) {
    return "[REDACTED]";
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item));
  }
  if (value !== null && typeof value === "object") {
    if (value instanceof Error) {
      return {
        name: value.name,
        message: value.message
      };
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactValue(v, k);
    }
    return out;
  }
  return value;
}

export interface Logger {
  debug(event: string, fields?: Record<string, unknown>): void;
  info(event: string, fields?: Record<string, unknown>): void;
  warn(event: string, fields?: Record<string, unknown>): void;
  error(event: string, fields?: Record<string, unknown>): void;
}

export function createLogger(level: LogLevel = "info", stream: Writable = process.stdout): Logger {
  const minOrder = LEVEL_ORDER[level];

  const write = (msgLevel: LogLevel, event: string, fields?: Record<string, unknown>) => {
    if (LEVEL_ORDER[msgLevel] < minOrder) {
      return;
    }
    const safeFields = fields ? (redactValue(fields) as Record<string, unknown>) : {};
    const entry = {
      timestamp: new Date().toISOString(),
      level: msgLevel,
      event,
      ...safeFields
    };
    stream.write(`${JSON.stringify(entry)}\n`);
  };

  return {
    debug: (event, fields) => write("debug", event, fields),
    info: (event, fields) => write("info", event, fields),
    warn: (event, fields) => write("warn", event, fields),
    error: (event, fields) => write("error", event, fields)
  };
}

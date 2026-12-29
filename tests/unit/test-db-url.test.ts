import { describe, expect, it } from "vitest";
import { resolveTestDatabaseUrl } from "../helpers/test-db.js";

describe("resolveTestDatabaseUrl", () => {
  it("preserves explicit TEST_DATABASE_URL", () => {
    expect(
      resolveTestDatabaseUrl({
        TEST_DATABASE_URL: "postgresql://u:p@db:5432/custom_test",
        DATABASE_URL: "postgresql://u:p@db:5432/image_relevance"
      })
    ).toBe("postgresql://u:p@db:5432/custom_test");
  });

  it("appends _test to DATABASE_URL when TEST_DATABASE_URL is unset", () => {
    expect(
      resolveTestDatabaseUrl({
        DATABASE_URL: "postgresql://postgres:postgres@db:5432/image_relevance"
      })
    ).toBe("postgresql://postgres:postgres@db:5432/image_relevance_test");
  });

  it("does not double-append _test when DATABASE_URL already ends with _test", () => {
    expect(
      resolveTestDatabaseUrl({
        DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/foo_test"
      })
    ).toBe("postgresql://postgres:postgres@localhost:5432/foo_test");
  });

  it("falls back to local image_relevance_test when no env vars are provided", () => {
    expect(resolveTestDatabaseUrl({})).toBe(
      "postgresql://postgres:postgres@localhost:5432/image_relevance_test"
    );
  });
});

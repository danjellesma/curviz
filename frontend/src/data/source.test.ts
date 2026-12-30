import { afterEach, describe, expect, it, vi } from "vitest";

import { errorMessage, HttpDataSource } from "./source";

describe("errorMessage", () => {
  it("explains an expired link on 403 instead of showing the raw token error", () => {
    expect(errorMessage(403, "bad token")).toBe(
      "This link has expired. Open the link that curviz printed in your terminal.",
    );
  });

  it("keeps the API body for other errors", () => {
    expect(errorMessage(400, "unknown measure 'bogus'")).toBe("unknown measure 'bogus'");
  });

  it("falls back to the link hint when the body is empty", () => {
    expect(errorMessage(400, "   ")).toBe("400: open the link that curviz printed");
  });
});

describe("HttpDataSource errors", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("surfaces the response text when the API rejects the request", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("unknown measure 'bogus'", { status: 400 })),
    );

    await expect(new HttpDataSource("token").meta()).rejects.toThrow("unknown measure 'bogus'");
  });
});

describe("HttpDataSource.query", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends the spec as encoded JSON with the token", async () => {
    const fetch = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit) =>
        new Response('{"columns": [], "rows": [], "ranking": [], "total": {}}', { status: 200 }),
    );
    vi.stubGlobal("fetch", fetch);

    const spec = {
      measure: "unblended",
      group_by: ["service"],
      granularity: "month" as const,
      top_n: 8,
    };
    const response = await new HttpDataSource("secret").query(spec);

    const [url, init] = fetch.mock.calls[0] ?? [];
    const parsed = new URL(String(url), "http://127.0.0.1");
    expect(parsed.pathname).toBe("/api/query");
    expect(JSON.parse(parsed.searchParams.get("spec") ?? "null")).toEqual(spec);
    expect((init as RequestInit).headers).toEqual({ "X-Curviz-Token": "secret" });
    expect(response.rows).toEqual([]);
  });

  it("surfaces the validation error text", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("unknown option 'metric'", { status: 400 })),
    );

    await expect(new HttpDataSource("token").query({})).rejects.toThrow("unknown option 'metric'");
  });
});

describe("HttpDataSource.values", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends only the key when nothing else is given", async () => {
    const fetch = vi.fn(
      async (_url: RequestInfo | URL) => new Response('{"values": []}', { status: 200 }),
    );
    vi.stubGlobal("fetch", fetch);

    await new HttpDataSource("token").values("service");

    const url = new URL(String(fetch.mock.calls[0]?.[0]), "http://127.0.0.1");
    expect(url.pathname).toBe("/api/values");
    expect(url.searchParams.get("key")).toBe("service");
    expect(url.searchParams.has("q")).toBe(false);
    expect(url.searchParams.has("limit")).toBe(false);
    expect(url.searchParams.has("measure")).toBe(false);
  });

  it("encodes a tag key, a search string and the options", async () => {
    const fetch = vi.fn(
      async (_url: RequestInfo | URL) => new Response('{"values": []}', { status: 200 }),
    );
    vi.stubGlobal("fetch", fetch);

    await new HttpDataSource("token").values("tag:Team & Cost", "Amazon S3", 25, "net");

    const request = String(fetch.mock.calls[0]?.[0]);
    const url = new URL(request, "http://127.0.0.1");
    expect(url.searchParams.get("key")).toBe("tag:Team & Cost");
    expect(url.searchParams.get("q")).toBe("Amazon S3");
    expect(url.searchParams.get("limit")).toBe("25");
    expect(url.searchParams.get("measure")).toBe("net");
    expect(request).toContain("key=tag%3ATeam+%26+Cost");
  });

  it("sends the ends of a date range that are set", async () => {
    const fetch = vi.fn(
      async (_url: RequestInfo | URL) => new Response('{"values": []}', { status: 200 }),
    );
    vi.stubGlobal("fetch", fetch);

    const source = new HttpDataSource("token");
    await source.values("service", "", 5, "net", "daily", { from: "2026-09-01", to: "2026-11-30" });
    await source.values("service", "", 5, "net", "daily", { from: "", to: "" });

    const first = new URL(String(fetch.mock.calls[0]?.[0]), "http://127.0.0.1");
    const second = new URL(String(fetch.mock.calls[1]?.[0]), "http://127.0.0.1");
    expect(first.searchParams.get("start")).toBe("2026-09-01");
    expect(first.searchParams.get("end")).toBe("2026-11-30");
    expect(second.searchParams.has("start")).toBe(false);
    expect(second.searchParams.has("end")).toBe(false);
  });

  it("sends the source only when it is not the default", async () => {
    const fetch = vi.fn(
      async (_url: RequestInfo | URL) => new Response('{"values": []}', { status: 200 }),
    );
    vi.stubGlobal("fetch", fetch);

    await new HttpDataSource("token").values("resource_id", "i-0", 200, "net", "resources");
    await new HttpDataSource("token").values("service", "", 5, "net", "daily");

    const first = new URL(String(fetch.mock.calls[0]?.[0]), "http://127.0.0.1");
    const second = new URL(String(fetch.mock.calls[1]?.[0]), "http://127.0.0.1");
    expect(first.searchParams.get("source")).toBe("resources");
    expect(second.searchParams.has("source")).toBe(false);
  });

  it("surfaces the validation error text", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("limit must be 1 to 200", { status: 400 })),
    );

    await expect(new HttpDataSource("token").values("service", "", 500)).rejects.toThrow(
      "limit must be 1 to 200",
    );
  });
});

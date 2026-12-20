import { describe, expect, it } from "vitest";

import { middleTruncate } from "./truncate";

describe("middleTruncate", () => {
  it("returns text that fits unchanged", () => {
    expect(middleTruncate("abcdef", 6)).toBe("abcdef");
    expect(middleTruncate("", 4)).toBe("");
  });

  it("keeps both ends within the budget, the end getting the odd character", () => {
    const out = middleTruncate("arn:aws:savingsplans::123456789012:savingsplan/abcd", 20);
    expect(out).toHaveLength(20);
    expect(out).toBe("arn:aws:s…splan/abcd");
    expect(out.startsWith("arn:aws:s")).toBe(true);
    expect(out.endsWith("splan/abcd")).toBe(true);
  });

  it("counts code points", () => {
    expect(middleTruncate("😀😀😀😀😀😀", 4)).toBe("😀…😀😀");
  });

  it("degrades to the ellipsis for a tiny budget", () => {
    expect(middleTruncate("abcdef", 1)).toBe("…");
    expect(middleTruncate("abcdef", 2)).toBe("…f");
  });
});

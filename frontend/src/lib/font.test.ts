import { describe, expect, it, vi } from "vitest";

import { loadPageFont } from "./font";

describe("loadPageFont", () => {
  it("waits for the font", async () => {
    let finish: (faces: FontFace[]) => void = () => {};
    const load = vi.fn(() => new Promise<FontFace[]>((resolve) => (finish = resolve)));
    let ready = false;
    const done = loadPageFont({ load }).then(() => (ready = true));
    await Promise.resolve();
    expect(ready).toBe(false);
    finish([]);
    await done;
    expect(ready).toBe(true);
    expect(load).toHaveBeenCalledWith('16px "Geist"');
  });

  it("carries on when the font fails or never arrives", async () => {
    await expect(
      loadPageFont({ load: () => Promise.reject(new Error("missing")) }),
    ).resolves.toBeUndefined();
    await expect(loadPageFont({ load: () => new Promise(() => {}) }, 5)).resolves.toBeUndefined();
  });
});

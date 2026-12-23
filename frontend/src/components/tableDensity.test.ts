import { afterEach, describe, expect, it, vi } from "vitest";

import { DENSITY_STORAGE_KEY } from "./tableDensity";

/** A fresh copy of the module, which reads storage once when it loads. */
async function load(storage: Partial<Storage>) {
  const dataset: Record<string, string> = {};
  vi.resetModules();
  vi.stubGlobal("window", { localStorage: storage });
  vi.stubGlobal("document", { documentElement: { dataset } });
  return { module: await import("./tableDensity"), dataset };
}

afterEach(() => vi.unstubAllGlobals());

describe("table density", () => {
  it("defaults to comfortable for an absent or unknown value", async () => {
    for (const value of [null, "", "cozy"]) {
      const { module, dataset } = await load({ getItem: () => value });
      expect(module.getDensity()).toBe("comfortable");
      expect(dataset.tableDensity).toBe("comfortable");
    }
  });

  it("applies the remembered choice on load", async () => {
    const { module, dataset } = await load({ getItem: () => "compact" });
    expect(module.getDensity()).toBe("compact");
    expect(dataset.tableDensity).toBe("compact");
  });

  it("saves, applies and announces a change", async () => {
    const setItem = vi.fn();
    const { module, dataset } = await load({ getItem: () => null, setItem });
    const listener = vi.fn();
    const unsubscribe = module.subscribeDensity(listener);
    module.setDensity("compact");
    expect(setItem).toHaveBeenCalledWith(DENSITY_STORAGE_KEY, "compact");
    expect(dataset.tableDensity).toBe("compact");
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
    module.setDensity("comfortable");
    expect(listener).toHaveBeenCalledOnce();
  });

  it("keeps the choice for the visit when storage throws", async () => {
    const refuse = () => {
      throw new Error("denied");
    };
    const { module, dataset } = await load({ getItem: refuse, setItem: refuse });
    expect(module.getDensity()).toBe("comfortable");
    module.setDensity("compact");
    expect(module.getDensity()).toBe("compact");
    expect(dataset.tableDensity).toBe("compact");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

import { getLeagueResults, publishedResultsChanged } from "./published";

// The cache itself is Next's, so it's stood in for: each read's tags, and the
// tags expired since. A cached answer survives until one of its tags expires.
const cache = vi.hoisted(() => ({
  read: [] as string[],
  expired: [] as string[],
  updateTag: vi.fn(),
  leagueBySlug: new Map<string, number>(),
}));

vi.mock("next/cache", () => ({
  cacheLife: () => {},
  cacheTag: (tag: string) => cache.read.push(tag),
  updateTag: cache.updateTag,
}));
vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    rpc: async (_name: string, { slug }: { slug: string }) => {
      const league = cache.leagueBySlug.get(slug);
      return {
        data: league === undefined ? null : { league_id: league },
        error: null,
      };
    },
  }),
}));

/** Reads the results at `slug`, giving what the cached answer depends on. */
async function tagsOf(slug: string): Promise<string[]> {
  cache.read = [];
  await getLeagueResults(slug);
  return cache.read;
}

const isExpired = (tags: string[]) =>
  tags.some((tag) => cache.expired.includes(tag));

beforeEach(() => {
  cache.expired = [];
  cache.updateTag.mockReset();
  cache.updateTag.mockImplementation((tag: string) => cache.expired.push(tag));
  cache.leagueBySlug = new Map([
    ["league-one", 1],
    ["league-two", 2],
  ]);
});

describe("publishedResultsChanged", () => {
  it("expires that League's results and leaves another's", async () => {
    const changed = await tagsOf("league-one");
    const other = await tagsOf("league-two");

    publishedResultsChanged(1);

    expect(isExpired(changed)).toBe(true);
    expect(isExpired(other)).toBe(false);
  });

  it("expires the old address and the not-found at the new one", async () => {
    const old = await tagsOf("league-one");
    const next = await tagsOf("renamed");

    publishedResultsChanged(1);

    expect(isExpired(old)).toBe(true);
    expect(isExpired(next)).toBe(true);
  });

  it("expires nothing when no League changed", async () => {
    publishedResultsChanged();

    expect(cache.expired).toEqual([]);
  });

  it("doesn't throw when the refresh fails, as the change is saved", () => {
    cache.updateTag.mockImplementation(() => {
      throw new Error("cache unavailable");
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => publishedResultsChanged(1)).not.toThrow();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

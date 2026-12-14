import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as current from "../src/lib/search";
import { ruleResults } from "../src/components/studio/shelvesModel";
import { suggest, defaults, inspectTitles } from "../src/components/studio/arrange";
import { steamIndex } from "../src/components/studio/transfersData";
import type { OwnedGame, GameDetails } from "../src/lib/types";
const base = Bun.argv[2] ?? "5974dd8b19fc476d66ca528fa31fe81317c21378";
const tmp = await mkdtemp(join(tmpdir(), "rp-bench-"));
try {
  const old = execFileSync("git", ["show", base + ":src/lib/search.ts"], { encoding: "utf8" });
  await Bun.write(join(tmp, "baseline.ts"), old.replaceAll('from "./', 'from "' + resolve("src/lib") + "/"));
  const before: typeof current = await import(join(tmp, "baseline.ts"));
  function measure(run: () => number) {
    const times: number[] = [];
    let count = 0;
    for (let i = 0; i < 15; i++) {
      const t = performance.now();
      count = run();
      if (i >= 4) times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    return { medianMs: +times[5].toFixed(3), p90Ms: +times[9].toFixed(3), count };
  }
  console.log(JSON.stringify({ base, engine: Bun.version, synthetic: true, warmup: 4, passes: 11 }));
  for (const size of [1000, 5000, 20000]) {
    const games: OwnedGame[] = [],
      details: Record<number, GameDetails> = {};
    for (let id = 1; id <= size; id++) {
      const name = (id % 5 ? "Moon Adventure " : "Portal ") + id;
      games.push({
        appid: id,
        name,
        img_icon_url: null,
        rtime_last_played: 0,
        playtime_forever: id % 3 ? 0 : 600,
      });
      details[id] = {
        app_id: id,
        name,
        genres: [id % 2 ? "RPG" : "Adventure"],
        tags: ["Indie", "Fantasy"],
        categories: ["Single-player"],
        release_date: "2021-06-02",
        metacritic_score: 70 + (id % 24),
        developers: ["Studio " + (id % 20)],
        publishers: ["Publisher"],
        supported_languages: ["English", "Italian"],
        platforms: { windows: true, linux: true, mac: false },
        header_image: null,
        capsule_image: null,
        price_initial: null,
        price_final: null,
        price_currency: null,
        is_free: false,
      };
    }
    const lib = Object.fromEntries(games.map((g) => [g.appid, g]));
    const tags = {},
      statuses = {},
      reviews = {};
    const match = (g: OwnedGame, f: current.SearchFilter) =>
      current.matchesFilter(g, details[g.appid], statuses, tags, reviews, f);
    for (const query of ["genre:RPG hours:0", "portal", "year:2021 meta:>=80"]) {
      const scan = (api: typeof current) => {
        const f = api.parseSearchQuery(query);
        return games.filter((g) => api.matchesFilter(g, details[g.appid], statuses, tags, reviews, f));
      };
      const t0 = performance.now();
      const oldIds = scan(before).map((g) => g.appid);
      const t1 = performance.now();
      const ids = scan(current).map((g) => g.appid);
      const firstPassMs = { before: +(t1-t0).toFixed(3), after: +(performance.now()-t1).toFixed(3) };
      if (JSON.stringify(ids) !== JSON.stringify(oldIds)) throw Error("Results changed for " + query);
      const a = measure(() => scan(before).length),
        b = measure(() => scan(current).length);
      console.log(
        JSON.stringify({ size, query, firstPassMs, before: a, after: b, ratio: +(a.medianMs / b.medianMs).toFixed(2) }),
      );
    }
    const source = {
      id: "test",
      key: "test",
      name: "Test",
      added: [1, 3, 7, 9],
      removed: [],
      timestamp: 0,
      is_deleted: false,
      is_dynamic: false,
    };
    console.log(
      JSON.stringify({
        size,
        rules: measure(
          () =>
            ruleResults(
              games,
              { id: "test", name: "test", lines: ["genre:RPG", "hours:0"], any: false, include: [], exclude: [] },
              match,
            ).length,
        ),
        autoCat: measure(() => suggest(lib, details, tags, source, defaults).suggestions.length),
        doctor: measure(() => inspectTitles(games).tools.length),
        importIndex: measure(() => {
          steamIndex(games);
          return games.length;
        }),
      }),
    );
  }
} finally {
  await rm(tmp, { recursive: true, force: true });
}

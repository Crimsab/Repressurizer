import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  externalKey, filterEntries, libraryEntries, maxBytes, maxFiles, maxRows,
  planImport, readImport, steamIndex, titleKey, type ExternalGame,
} from "./transfersData";
import { localKey, useLocal } from "./useLocal";
import { Transfers } from "./Transfers";

const steam = [
  { appid: 5, name: "À la carte™" },
  { appid: 9, name: "A & B" },
  { appid: 10, name: "猫 2" },
  { appid: 11, name: "Unowned", is_collection_only: true },
];
const match = steamIndex(steam);
const file = (name: string, text: string) => new File([text], name);
const json = (name: string, data: unknown) => file(name, JSON.stringify(data));
const read = (...files: File[]) => readImport(files, "Auto", match);

describe("external library import", () => {
  it("extracts only display metadata from Epic and GOG manifests", async () => {
    const { games } = await read(
      json("C:\\Games\\secret\\A.item", {
        AppName: "xyz", DisplayName: "A and B", CatalogItemId: "epic-id",
        InstallLocation: "/private", LaunchExecutable: "launch.exe",
      }),
      json("goggame-35.info", { gameId: 35, name: "A AND B", playTasks: [{ path: "hidden" }] }),
    );
    expect(games[0]).toMatchObject({
      name: "A and B", file: "A.item", source: "Epic", platform: "Epic Games", externalId: "epic-id", steamId: 9,
    });
    expect(games[1]).toMatchObject({ platform: "GOG", source: "GOG", externalId: "35", steamId: 9 });
    expect(JSON.stringify(games)).not.toMatch(/hidden|launch.exe|secret|private/);
  });

  it("recognizes GOG product lists, an explicit source and aliases", async () => {
    const { games } = await read(json("export.json", { products: [{ title: "Game", id: 21 }] }));
    expect(games[0]).toMatchObject({ platform: "GOG", externalId: "21" });
    const csv = await readImport([file("games.csv", "title,product_id\nGame,21")], "GOG", match);
    expect(csv.games[0].id).toBe(games[0].id);
  });

  it("reads JSON Playnite nested sources and explicit Steam IDs only from this library", async () => {
    const { games } = await read(json("playnite.json", { Games: [
      { Name: "Unrelated localized title", Source: { Name: "Steam" }, GameId: "5", Id: "local" },
      { Name: "A and B", Source: { Name: "Steam" }, GameId: 123 },
      { Name: "A and B", Source: "EGS", GameId: 9 },
      { Name: "猫 2", Source: "GOG Galaxy", GameId: 999 },
    ] }));
    expect(games[0]).toMatchObject({ platform: "Steam", externalId: "5", steamId: 5 });
    expect(games[1].steamId).toBeUndefined();
    expect(games[2]).toMatchObject({ source: "Playnite", platform: "Epic Games", steamId: 9 });
    expect(games[3]).toMatchObject({ platform: "GOG", steamId: 10 });
  });

  it("handles BOM, escaped quotes, CRLF, embedded newlines and regional separators", async () => {
    const csv = '\uFEFF"Name";"Source";"Game ID"\r\n"Hello; ""there""\nagain";"GOG";"725"\r\n;Epic;1\r\nBroken;row';
    const result = await read(file("playnite.csv", csv), file("export.tsv", "Game Title\tStore\n猫 2\titch.io"));
    expect(result.invalid).toBe(2);
    expect(result.games).toHaveLength(2);
    expect(result.games[0]).toMatchObject({ name: 'Hello; "there" again', source: "Playnite", externalId: "725" });
    expect(result.games[1]).toMatchObject({ platform: "itch.io", steamId: 10 });
  });

  it("respects Excel delimiter declarations and spaces around quoted fields", async () => {
    const data = 'sep=;\r\nName; "Source"\r\n"A; B";  "GOG" ';
    const { games } = await read(file("playnite.csv", data));
    expect(games[0]).toMatchObject({ name: "A; B", platform: "GOG" });
  });

  it("keeps Unicode titles and explicit editions, skipping malformed records", async () => {
    const { games, invalid } = await read(
      json("list.json", ["猫 2", "犬 2", { title: "A la carte - Ultimate Edition" }, {}, null, { name: "x".repeat(257) }]),
      file("titles.txt", "One, two\r\nThree"),
    );
    expect(invalid).toBe(3);
    expect(games.map(game => game.steamId)).toEqual([10, undefined, 5, undefined, undefined]);
    expect(games[3].name).toBe("One, two");
    expect(titleKey("Café® ’A' & B™")).toBe("cafe a and b");
  });

  it("avoids guessing about ambiguous titles or collection-only Steam games", () => {
    const identify = steamIndex([...steam, { appid: 8, name: "A la carte Remastered" }]);
    expect(identify("A la carte")).toBe(5);
    expect(identify("A la carte Complete Edition")).toBeUndefined();
    expect(identify("Unowned")).toBeUndefined();
    expect(identify("Other", "11")).toBeUndefined();
    expect(identify("A and B (Demo)")).toBeUndefined();
    expect(identify("A & B [DLC]")).toBeUndefined();
    expect(steamIndex([{ appid: 12, name: "App 12" }])("App 12")).toBeUndefined();
    expect(steamIndex([...steam, { appid: 2, name: "A and B" }])("A and B")).toBeUndefined();
  });

  it("preserves empty final columns and aliases without treating products mentioned in metadata as GOG", async () => {
    const { games } = await read(
      file("games.tsv", "Name\tSource\nOne\t"),
      json("list.json", { metadata: { products: [] }, games: [{ name: "Two", sourceName: "itch.io" }] }),
    );
    expect(games[0]).toMatchObject({ name: "One", platform: "Other" });
    expect(games[1]).toMatchObject({ name: "Two", platform: "itch.io", source: "JSON" });
  });

  it("rejects invalid UTF-8 before parsing", async () => {
    await expect(read(new File([new Uint8Array([0xFF])], "bad.txt"))).rejects.toMatchObject({ reason: "read" });
  });

  it("plans additions without overwriting existing copies, including during reimport", async () => {
    const { games } = await read(file("games.csv", [
      "title,store,id", "A & B,EGS,1", "Renamed,Epic Games,1", "A and B,Epic,", "A & B,GOG,1", "A & B,GOG,2",
    ].join("\n")));
    const { additions, duplicates } = planImport([], games);
    expect(additions).toEqual([games[0], games[3], games[4]]);
    expect(duplicates).toEqual([games[1], games[2]]);
    expect(planImport(additions, games).additions).toEqual([]);
    const linked = libraryEntries(steam, additions).find(entry => entry.steamId === 9);
    expect(linked?.copies).toEqual(additions);
    expect(linked?.platforms).toEqual(["Steam", "Epic Games", "GOG"]);
    expect(libraryEntries([], additions)).toHaveLength(3);
    expect(additions[0].steamId).toBe(9);
  });

  it("filters both the original and linked names across stores without losing unlinked copies", async () => {
    const { games } = await read(json("playnite.json", [
      { Name: "Un titolo", Source: "GOG", SteamAppId: 5 },
      { Name: "Another", Source: "GOG" },
      { Name: "A and B", Source: "Epic" },
    ]));
    const all = libraryEntries(steam, games);
    expect(filterEntries(all, "all", "Steam", "")).toHaveLength(3);
    expect(filterEntries(all, "imported", "GOG", "")).toHaveLength(2);
    expect(filterEntries(all, "linked", "GOG", "titolo").map(row => row.steamId)).toEqual([5]);
    expect(filterEntries(all, "linked", "GOG", "a la carte").map(row => row.steamId)).toEqual([5]);
    expect(filterEntries(all, "linked", "GOG", "another")).toEqual([]);
    expect(filterEntries(all, "linked", "Epic Games", "a & b").map(row => row.steamId)).toEqual([9]);
  });

  it.each([
    ["bad.csv", 'title,source\n"unfinished,foo', "format"],
    ["bad.json", "[", "format"],
    ["bad.csv", "wrong,header\na,b", "format"],
    ["bad.txt", "binary\0data", "format"],
    ["bad.info", "{}", "empty"],
    ["bad.exe", "game", "format"],
  ])("rejects malformed or unsupported %s files", async (name, data, reason) => {
    await expect(read(file(name, data))).rejects.toMatchObject({ reason });
  });

  it("bounds the entire selection before reading, and counts invalid records", async () => {
    const arrayBuffer = vi.fn();
    const input = { name: "one.txt", size: maxBytes / 2 + 1, arrayBuffer };
    await expect(readImport([input, input], "Auto", match)).rejects.toMatchObject({ reason: "limit" });
    await expect(readImport(Array(maxFiles + 1).fill({ ...input, size: 1 }), "Auto", match)).rejects.toMatchObject({ reason: "limit" });
    expect(arrayBuffer).not.toHaveBeenCalled();
    await expect(read(json("a.json", Array(maxRows).fill(null)), file("b.txt", "ok"))).rejects.toMatchObject({ reason: "limit" });
    await expect(read(file("a.txt", "a\n".repeat(maxRows + 1)))).rejects.toMatchObject({ reason: "limit" });
    await expect(read(file("a.csv", "name\n" + "x".repeat(65537)))).rejects.toMatchObject({ reason: "limit" });
  });
});

describe("account storage and undo", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("renders escaped imported titles and provenance only for the active account", async () => {
    const { games } = await read(file("pc.txt", "<b>Adventure</b>"));
    const raw = JSON.stringify({ value: games, previous: [] });
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => key === localKey("alice", externalKey) ? raw : null,
    });
    const render = (account: string, it: boolean) => renderToStaticMarkup(createElement(Transfers, {
      account, it, onGame: vi.fn(), onPlay: vi.fn(), demo: true,
    }));
    const html = render("alice", true);
    expect(html).toContain("Annulla importazione");
    expect(html).toContain("&lt;b&gt;Adventure&lt;/b&gt;");
    expect(html).toContain("pc.txt");
    const other = render("bob", false);
    expect(other).toContain("Choose files");
    expect(other).not.toContain("Adventure");
    expect(other).not.toContain("Undo import");
  });

  it("persists only confirmed additions and restores the previous account library", async () => {
    const memory = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
    });
    function snapshot(account: string) {
      let result!: ReturnType<typeof useLocal<ExternalGame[]>>;
      function Read() {
        result = useLocal<ExternalGame[]>(account, externalKey, []);
        return null;
      }
      renderToStaticMarkup(createElement(Read));
      return result;
    }
    const { games } = await read(file("titles.txt", "One\nTwo"));
    expect(snapshot("alice")[0]).toEqual([]);
    expect(memory.size).toBe(0);
    snapshot("alice")[1]([games[0]]);
    snapshot("alice")[1](previous => [...previous, ...planImport(previous, games).additions]);
    expect(snapshot("alice")[0]).toEqual(games);
    expect(snapshot("bob")[0]).toEqual([]);
    expect(snapshot("bob")[2]).toBeNull();
    snapshot("alice")[2]?.();
    expect(snapshot("alice")[0]).toEqual([games[0]]);
    expect(snapshot("alice")[2]).toBeNull();
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useGameStore } from "../../stores/gameStore";
import { Collections } from "./Collections";

const render = (seed?: string, italian = false) =>
  renderToStaticMarkup(
    <Collections
      account="local-test"
      it={italian}
      seed={seed}
      demo={false}
      onGame={vi.fn()}
      onPlay={vi.fn()}
    />,
  );

describe("collections dialog", () => {
  afterEach(() => useGameStore.getState().resetFilters());

  it("opens the list normally but captures toolbar filters even with an empty seed", () => {
    useGameStore.getState().setFilters({ onlyUnplayed: true, statuses: ["playing"] });
    expect(render()).toContain("New smart collection");
    const html = render("");
    expect(html).toContain("Remove Unplayed only");
    expect(html).toContain("Remove Playing");
    expect(html).toContain("Optional search");
    expect(html).not.toContain("New smart collection");
  });

  it("keeps the original search and removable conditions in Italian", () => {
    useGameStore.getState().setFilters({ onlyUnplayed: true });
    const html = render("Final Fantasy", true);
    expect(html).toContain("Final Fantasy");
    expect(html).toContain("Rimuovi Solo non giocati");
    expect(html).toContain("Salva dinamica");
  });
});

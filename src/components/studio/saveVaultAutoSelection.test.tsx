import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SaveVault } from "./SaveVault";

const profile = vi.hoisted(() => ({ write: vi.fn(), select: (_id: string) => {} }));
vi.mock("./useLocal", () => ({ useLocal: () => [2, profile.write] }));
vi.mock("../../stores/gameStore", () => ({
  useGameStore: () => ({
    1: { appid: 1, name: "First", rtime_last_played: 100 },
    2: { appid: 2, name: "Preferred", rtime_last_played: 20 },
    3: { appid: 3, name: "From details", rtime_last_played: 10 },
  }),
}));
vi.mock("./Cover", () => ({ Cover: () => null }));
vi.mock("../ui/SelectMenu", () => ({
  SelectMenu: ({ value, onChange }: { value: string; onChange: (id: string) => void }) => {
    profile.select = onChange;
    return <span>{value}</span>;
  },
}));

function render(initialGameId?: number, it = false) {
  return renderToStaticMarkup(<SaveVault account="user" demo it={it} initialGameId={initialGameId}
    onGame={vi.fn()} onPlay={vi.fn()}/>);
}

describe("opening backups from game details", () => {
  it("uses the supplied game without changing the saved preference", () => {
    expect(render(3, true)).toContain("Apri From details");
    profile.select("1");
    expect(profile.write).not.toHaveBeenCalled();
    expect(render()).toContain("View Preferred");
    profile.select("1");
    expect(profile.write).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("falls back to the profile for a missing game and keeps browser mode manual", () => {
    const html = render(123);
    expect(html).toContain("View Preferred");
    expect(html).toContain("Choose save files");
    expect(html).not.toContain("Automatic backups");
  });
});

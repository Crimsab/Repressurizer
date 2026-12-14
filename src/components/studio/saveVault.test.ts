import { describe, expect, it, vi } from "vitest";
import { downloadSave, packSaves, unpackSaves } from "./saveVaultPortable";

describe("portable browser saves", () => {
  const files = [new File([new Uint8Array([0, 128, 255])], "slot 1.sav"), new File([], "è.sav")];
  it("round trips arbitrary binary, empty files and Unicode without paths", async () => {
    const saves = await unpackSaves(42, await packSaves(42, files));
    expect(saves.map(item => item.name)).toEqual(files.map(item => item.name));
    for (const [i, save] of saves.entries()) {
      expect(await save.data.arrayBuffer()).toEqual(await files[i].arrayBuffer());
    }
  });

  it("downloads only the chosen file and releases the temporary blob URL", async () => {
    const saves = await unpackSaves(42, await packSaves(42, files));
    const link = { href: "", download: "", click: vi.fn() };
    const createObjectURL = vi.fn(() => "blob:local-copy");
    const revokeObjectURL = vi.fn();
    vi.useFakeTimers();
    vi.stubGlobal("document", { createElement: () => link });
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    try {
      downloadSave(saves[0].name, saves[0].data);
      expect(createObjectURL).toHaveBeenCalledWith(saves[0].data);
      expect(link.download).toBe("slot 1.sav");
      expect(link.href).toBe("blob:local-copy");
      expect(link.click).toHaveBeenCalledOnce();
      expect(revokeObjectURL).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:local-copy");
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("rejects wrong game, damaged payloads and truncated bundles", async () => {
    const archive = await packSaves(42, files);
    await expect(unpackSaves(41, archive)).rejects.toThrow("wrongGame");
    await expect(unpackSaves(42, archive.slice(0, 12))).rejects.toThrow("corrupt");
    for (const i of [0, 10, 52, archive.size - 1]) {
      const bytes = new Uint8Array(await archive.arrayBuffer());
      bytes[i] ^= 1;
      await expect(unpackSaves(42, new Blob([bytes]))).rejects.toThrow("corrupt");
    }
  });

  it("refuses traversal, duplicate names and excessive count or size before reading", async () => {
    for (const name of ["", "..", "sub/file", "C:\\file", "CON", "a\0b", "slot 1.SAV", "nul.txt", "foo:bar"]) {
      await expect(packSaves(42, [...files, new File([], name)])).rejects.toThrow("unsafe");
    }
    await expect(packSaves(42, [])).rejects.toThrow("manualLimit");
    await expect(packSaves(42, Array(129).fill(files[0]))).rejects.toThrow("manualLimit");
    await expect(packSaves(42, [{ name: "big", size: 16777217 } as File])).rejects.toThrow("manualLimit");
    await expect(unpackSaves(42, { size: 17000000 } as Blob)).rejects.toThrow("manualLimit");
  });

  it("validates names and lengths independently of the checksum", async () => {
    const archive = await packSaves(42, files);
    const prefix = new Uint8Array(await archive.slice(0, 8).arrayBuffer());
    for (const entry of [{ name: "../slot", size: 0 }, { name: "slot", size: 1 }]) {
      const header = JSON.stringify({ game: 42, entries: [entry] });
      const body = new Blob([new Uint8Array([0, 0, 0, header.length]), header]);
      const digest = await crypto.subtle.digest("SHA-256", await body.arrayBuffer());
      await expect(unpackSaves(42, new Blob([prefix, digest, body]))).rejects.toThrow(entry.size ? "corrupt" : "unsafe");
    }
  });
});

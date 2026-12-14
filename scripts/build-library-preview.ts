import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";
if (process.platform !== "linux" || process.arch !== "x64") throw new Error("Linux x86_64 required");
const output = resolve(Bun.argv[2] || "src-tauri/target/library-preview");
const version = "0.9.0-preview.1";
const config = await Bun.file("src-tauri/tauri.preview.conf.json").json();
config.identifier = "com.repressurizer.localpreview09";
config.version = version;
config.app.windows[0].dragDropEnabled = false;
// No MCP adapter, update channel or installer in the local trial.
config.bundle = { externalBin: [] };
const env = {
  ...Bun.env,
  REPRESSURIZER_CHANNEL: "preview",
  VITE_REPRESSURIZER_CHANNEL: "preview",
  REPRESSURIZER_PREVIEW_VERSION: version,
  REPRESSURIZER_PREVIEW_LABEL: version,
  REPRESSURIZER_LOCAL_PREVIEW: "1",
  VITE_LOCAL_PREVIEW: "1",
  TAURI_CONFIG: JSON.stringify(config),
};
async function run(...cmd: string[]) {
  const child = Bun.spawn(cmd, { env, stdout: "inherit", stderr: "inherit" });
  if (await child.exited) throw new Error("Failed: " + cmd.join(" "));
}
await mkdir(output, { recursive: true });
await run("bun", "run", "build");
await run("bun", "scripts/build-studio-demo.ts", resolve(output, "Repressurizer.html"));
await run(
  "cargo",
  "build",
  "--manifest-path",
  "src-tauri/Cargo.toml",
  "--locked",
  "--release",
  "--bin",
  "repressurizer",
  "--features",
  "tauri/custom-protocol",
);
const binary = resolve(Bun.env.CARGO_TARGET_DIR || "src-tauri/target", "release/repressurizer");
await run("install", "-m", "755", binary, resolve(output, "Repressurizer-Linux-x86_64"));

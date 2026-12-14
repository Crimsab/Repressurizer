import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { resolve } from "node:path";
import { readdir } from "node:fs/promises";
const version = process.env.REPRESSURIZER_PREVIEW_VERSION || "0.9.0-preview.1";
const result = await build({
  configFile: false,
  plugins: [react(), tailwind()],
  publicDir: false,
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_DISPLAY_VERSION__: JSON.stringify(version),
    __APP_CHANNEL__: '"preview"',
  },
  build: {
    write: false,
    target: "es2022",
    assetsInlineLimit: 1000000,
    cssCodeSplit: false,
    rolldownOptions: {
      input: resolve("src/components/studio/demo.tsx"),
      output: { codeSplitting: false },
    },
  },
});
if (Array.isArray(result) || !("output" in result)) throw new Error("Unexpected build");
const chunks = result.output.filter((file) => file.type === "chunk");
const css = result.output.find((file) => file.type === "asset" && file.fileName.endsWith(".css"));
if (chunks.length !== 1 || css?.type !== "asset") throw new Error("Expected one script and stylesheet");
const art: Record<string, string> = {};
const dir = process.env.DEMO_ART_DIR;
if (dir)
  for (const file of await readdir(dir)) {
    if (!/^\d+-(header|library_hero)\.jpg$/.test(file)) continue;
    art[file.slice(0, -4)] =
      "data:image/jpeg;base64," + Buffer.from(await Bun.file(resolve(dir, file)).arrayBuffer()).toString("base64");
  }
const js = chunks[0].code.replace(/<\/script/gi, "<\\/script");
const html = (await Bun.file("demo.html").text())
  .replace("</head>", () => "<style>" + css.source + "</style></head>")
  .replace(
    /<script type="module".*?<\/script>/,
    () =>
      '<script type="application/json" id="artwork">' +
      JSON.stringify(art) +
      '</script><script type="module">' +
      js +
      "</script>",
  );
await Bun.write(Bun.argv[2] || "dist/demo.html", html);

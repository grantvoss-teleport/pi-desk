// Bundles main, preload and renderer into dist/ and copies static files.
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { build } from "esbuild";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });

const common = { bundle: true, sourcemap: true, logLevel: "info", target: "es2023" };

await Promise.all([
  build({ ...common, entryPoints: ["src/main/main.ts"], outfile: "dist/main.js", platform: "node", format: "cjs", external: ["electron", "node-pty"] }),
  build({ ...common, entryPoints: ["src/preload.ts"], outfile: "dist/preload.js", platform: "node", format: "cjs", external: ["electron"] }),
  build({ ...common, entryPoints: ["src/renderer/renderer.ts"], outfile: "dist/renderer.js", platform: "browser", format: "iife" }),
]);

copyFileSync("src/renderer/index.html", "dist/index.html");
copyFileSync("src/renderer/styles.css", "dist/styles.css");
copyFileSync("node_modules/@xterm/xterm/css/xterm.css", "dist/xterm.css");

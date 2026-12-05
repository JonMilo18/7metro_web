import { mkdir, copyFile, rm, lstat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { prepareApp } from "./app-build.mjs";

const root = new URL("./", import.meta.url);
const output = new URL("dist/", root);
const rootPath = resolve(fileURLToPath(root));
const outputPath = resolve(fileURLToPath(output));
if (dirname(outputPath) !== rootPath) throw new Error("Build output must stay inside the presentation directory");
try {
  if ((await lstat(outputPath)).isSymbolicLink()) throw new Error("Build output must not be a symbolic link");
} catch (error) { if (error.code !== "ENOENT") throw error; }
await rm(outputPath, { recursive: true, force: true });
await mkdir(new URL("assets/", output), { recursive: true });
// Explicitly copy public files: database, server code and secrets stay outside dist.
for (const file of ["index.html", "styles.css", "main.js", "pwa-migration.js", "assets/logo-dark.png", "assets/logo-light.png", "assets/favicon.png", "assets/half-court.svg"]) {
  await copyFile(new URL(file, root), new URL(file, output));
}
await prepareApp(new URL("../", root), new URL("app/", output));
console.log("aurkezpena/dist prest. Ez da ezer argitaratu. / Preparado, sin publicar.");

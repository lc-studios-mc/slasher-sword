import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { ZipArchive } from "archiver";
import bpManifest from "../packs/bp/manifest.json" with { type: "json" };

mkdir("dist", { recursive: true });

const version = bpManifest.header.version.join(".");
const filename = `slasher-sword-${version}.mcaddon`;
const output = createWriteStream(path.join("dist", filename));

const archive = new ZipArchive({
	zlib: { level: 9 },
});

archive.on("error", (err) => {
	throw err;
});
archive.pipe(output);

archive.directory("packs/bp", "slasher-sword-bp");
archive.directory("packs/rp", "slasher-sword-rp");

await archive.finalize();

console.log("Created archive:", filename);

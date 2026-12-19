import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { ZipArchive } from "archiver";
import bpManifest from "../packs/bp/manifest.json" with { type: "json" };

await mkdir("dist", { recursive: true });

const version = bpManifest.header.version.join(".");
const filename = `slasher-sword-${version}.mcaddon`;
const output = createWriteStream(path.join("dist", filename));

const archive = new ZipArchive({
	zlib: { level: 9 },
});

// Resolves once the file is fully written, rejects if either stream fails.
const written = pipeline(archive, output);

archive.directory("packs/bp", "slasher-sword-bp");
archive.directory("packs/rp", "slasher-sword-rp");

await Promise.all([written, archive.finalize()]);

console.log("Created archive:", filename);

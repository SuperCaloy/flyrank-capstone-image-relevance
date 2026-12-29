import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export interface CorpusEntry {
  fileName: string;
  subjectSlug: string;
  category: string;
  source: "unsplash" | "pexels";
  sourceUrl: string;
  downloadUrl: string;
  photographer: string;
  license: string;
  licenseUrl: string;
  sha256: string;
  expectLowConfidence?: boolean;
  notes?: string;
}

export interface CorpusManifest {
  version: number;
  maxTotalBytes: number;
  entries: CorpusEntry[];
}

export function isValidImageMagicBytes(buf: Buffer): boolean {
  if (buf.length < 12) {
    return false;
  }
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng =
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isWebp =
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP";
  return isJpeg || isPng || isWebp;
}

export function computeSha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

export async function downloadCorpus(
  manifestPath = resolve(process.cwd(), "corpus/manifest.json"),
  outputDir = resolve(process.cwd(), "corpus/images")
): Promise<{ downloaded: number; skipped: number; totalBytes: number }> {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as CorpusManifest;
  mkdirSync(outputDir, { recursive: true });

  let downloaded = 0;
  let skipped = 0;
  let totalBytes = 0;
  let manifestDirty = false;

  for (const entry of manifest.entries) {
    const dest = resolve(outputDir, entry.fileName);
    if (existsSync(dest)) {
      const existing = readFileSync(dest);
      const hash = computeSha256(existing);
      if (entry.sha256 && entry.sha256 === hash) {
        skipped += 1;
        totalBytes += existing.byteLength;
        continue;
      }
      if (!entry.sha256 && isValidImageMagicBytes(existing)) {
        entry.sha256 = hash;
        manifestDirty = true;
        skipped += 1;
        totalBytes += existing.byteLength;
        continue;
      }
    }

    const response = await fetch(entry.downloadUrl, {
      headers: { "User-Agent": "flyrank-capstone-image-relevance/1.0" }
    });
    if (!response.ok) {
      throw new Error(`Failed to download ${entry.fileName}: HTTP ${response.status}`);
    }
    const buf = Buffer.from(await response.arrayBuffer());
    if (!isValidImageMagicBytes(buf)) {
      throw new Error(`Downloaded file ${entry.fileName} is not a valid JPEG, PNG, or WebP image`);
    }

    writeFileSync(dest, buf);
    const hash = computeSha256(buf);
    if (entry.sha256 !== hash) {
      entry.sha256 = hash;
      manifestDirty = true;
    }
    downloaded += 1;
    totalBytes += statSync(dest).size;
  }

  if (totalBytes > manifest.maxTotalBytes) {
    throw new Error(
      `Corpus size ${totalBytes} bytes exceeds maximum allowed ${manifest.maxTotalBytes} bytes`
    );
  }

  if (manifestDirty) {
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  }

  return { downloaded, skipped, totalBytes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  downloadCorpus()
    .then((summary) => {
      console.log(JSON.stringify(summary));
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    });
}

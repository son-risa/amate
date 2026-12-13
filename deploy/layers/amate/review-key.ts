import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export function contentKey(root: string): string | undefined {
  let listing: Buffer;
  try {
    listing = execFileSync("git", ["ls-files", "-z"], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return undefined;
  }
  if (listing.length === 0) return undefined;
  const digest = createHash("sha256");
  for (const name of splitNul(listing)) {
    digest.update(name);
    try {
      digest.update(
        createHash("sha256")
          .update(readFileSync(join(root, name.toString())))
          .digest(),
      );
    } catch {
      digest.update(Buffer.from("?"));
    }
  }
  return digest.digest("hex");
}

function splitNul(buffer: Buffer): Buffer[] {
  const out: Buffer[] = [];
  let start = 0;
  for (let i = 0; i < buffer.length; i++) {
    if (buffer[i] !== 0) continue;
    if (i > start) out.push(buffer.subarray(start, i));
    start = i + 1;
  }
  if (start < buffer.length) out.push(buffer.subarray(start));
  return out;
}

import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * A random pairing token, created once and kept in the data directory. Devices
 * other than this Mac must present it (the QR code carries it) before they can
 * read or change the inventory, so others on the same Wi-Fi cannot.
 */
export async function loadOrCreateAccessToken(tokenPath: string): Promise<string> {
  try {
    const existing = (await readFile(tokenPath, "utf8")).trim();
    if (existing) return existing;
  } catch {
    // fall through and create one
  }
  const token = randomBytes(18).toString("base64url");
  await mkdir(dirname(tokenPath), { recursive: true });
  await writeFile(tokenPath, token, { mode: 0o600 });
  return token;
}

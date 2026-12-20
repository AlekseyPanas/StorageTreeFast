import { networkInterfaces } from "node:os";
import QRCode from "qrcode";
import type { ConnectInfo } from "../../shared/api/contracts.ts";

/** IPv4 addresses of this machine on the local network (Wi-Fi, Ethernet, Tailscale). */
export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((address) => address !== undefined && address.family === "IPv4" && !address.internal)
    .map((address) => (address as NonNullable<typeof address>).address)
    .sort((first, second) => rankAddress(first) - rankAddress(second));
}

/** Prefer typical home network ranges first so the QR code points at the Wi-Fi address. */
function rankAddress(address: string): number {
  if (address.startsWith("192.168.")) return 0;
  if (address.startsWith("10.")) return 1;
  if (address.startsWith("172.")) return 2;
  if (address.startsWith("100.")) return 3; // Tailscale
  return 4;
}

export async function buildConnectInfo(port: number, accessToken: string): Promise<ConnectInfo> {
  const urls = lanAddresses().map((address) => `http://${address}:${port}`);
  const baseUrl = urls[0] ?? `http://localhost:${port}`;
  const pairingUrl = `${baseUrl}/?token=${accessToken}`;
  const qrSvg = await QRCode.toString(pairingUrl, { type: "svg", margin: 1, width: 240 });
  return { urls, pairingUrl, qrSvg };
}

export async function printConnectBanner(port: number, accessToken: string): Promise<void> {
  const info = await buildConnectInfo(port, accessToken);
  const terminalQr = await QRCode.toString(info.pairingUrl, { type: "terminal", small: true });

  console.log(`\nStorageTree is running.`);
  console.log(`  On this Mac:   http://localhost:${port}`);
  for (const url of info.urls) console.log(`  On your phone: ${url}`);
  console.log(`\nScan to open it on your phone (same Wi-Fi), already paired:\n`);
  console.log(terminalQr);
}

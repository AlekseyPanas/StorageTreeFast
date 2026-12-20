import type { MiddlewareHandler } from "hono";
import { getConnInfo } from "@hono/node-server/conninfo";
import { getCookie, setCookie } from "hono/cookie";
import { lanAddresses } from "../network/connectInfo.ts";

const COOKIE_NAME = "storage_tree_token";
const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Every state-changing API call must carry this header; browsers refuse to send it cross-site without CORS. */
export const CLIENT_HEADER = "x-storage-tree-client";

/**
 * Protects the API on the local network:
 * - The Host header must name this machine, which defeats DNS rebinding.
 * - Writes need a custom header, which a foreign web page cannot add (CSRF).
 * - The Mac itself is trusted only when both the connection and the Host are
 *   loopback; every other device must have paired via the QR link (?token=...).
 */
export function accessControl(accessToken: string): MiddlewareHandler {
  return async (context, next) => {
    const hostname = hostnameOf(context.req.header("host") ?? "");
    if (!isOwnHostname(hostname)) return context.text("Unknown host", 403);

    const isWrite = !["GET", "HEAD", "OPTIONS"].includes(context.req.method);
    if (isWrite && context.req.path.startsWith("/api/") && !context.req.header(CLIENT_HEADER)) {
      return context.json({ error: `Missing ${CLIENT_HEADER} header` }, 403);
    }

    const queryToken = context.req.query("token");
    if (queryToken === accessToken) {
      setCookie(context, COOKIE_NAME, accessToken, {
        httpOnly: true,
        sameSite: "Strict",
        maxAge: 60 * 60 * 24 * 365,
        path: "/",
      });
    }

    const presented =
      queryToken ?? getCookie(context, COOKIE_NAME) ?? context.req.header("x-access-token");
    const isLocal =
      LOOPBACK_HOSTNAMES.has(hostname) && LOOPBACK_ADDRESSES.has(remoteAddress(context));
    if (isLocal || presented === accessToken) return next();

    if (context.req.path.startsWith("/api/"))
      return context.json({ error: "Not paired. Scan the QR code shown on the Mac." }, 401);
    return context.html(
      "<h2 style='font-family:sans-serif'>Scan the QR code shown on your Mac to open StorageTree on this device.</h2>",
      401,
    );
  };
}

function hostnameOf(hostHeader: string): string {
  return hostHeader.startsWith("[")
    ? hostHeader.slice(0, hostHeader.indexOf("]") + 1)
    : (hostHeader.split(":")[0] ?? "");
}

function isOwnHostname(hostname: string): boolean {
  return (
    LOOPBACK_HOSTNAMES.has(hostname) ||
    lanAddresses().includes(hostname) ||
    hostname.endsWith(".local")
  );
}

/** Missing outside a real Node server (e.g. in-process tests); treated as non-local. */
function remoteAddress(context: Parameters<MiddlewareHandler>[0]): string {
  try {
    return getConnInfo(context).remote.address ?? "";
  } catch {
    return "";
  }
}

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname } from "node:path";
import { OAuth2Client, type Credentials } from "google-auth-library";

/**
 * Only files this app creates (its database sheet and photo folder) are
 * accessible. The app can never read or change any other Drive file,
 * including the original StorageTree sheet.
 */
export const GOOGLE_SCOPES = ["https://www.googleapis.com/auth/drive.file"];

export interface GoogleCredentialPaths {
  /** OAuth "Desktop app" client JSON downloaded from Google Cloud Console. */
  clientSecretPath: string;
  /** Where the refresh token is kept after login. */
  tokenPath: string;
}

interface InstalledClientFile {
  installed?: { client_id: string; client_secret: string };
  web?: { client_id: string; client_secret: string };
}

async function readClientIdentity(clientSecretPath: string) {
  let parsed: InstalledClientFile;
  try {
    parsed = JSON.parse(await readFile(clientSecretPath, "utf8")) as InstalledClientFile;
  } catch {
    throw new Error(
      `Google OAuth client file not found at ${clientSecretPath}. See docs/SETUP.md.`,
    );
  }
  const identity = parsed.installed ?? parsed.web;
  if (!identity)
    throw new Error(`${clientSecretPath} is not an OAuth client file (expected "installed").`);
  return identity;
}

/** Returns a client that refreshes its access token automatically and persists rotated tokens. */
export async function loadAuthorizedClient(paths: GoogleCredentialPaths): Promise<OAuth2Client> {
  const identity = await readClientIdentity(paths.clientSecretPath);
  const client = new OAuth2Client({
    clientId: identity.client_id,
    clientSecret: identity.client_secret,
  });

  let credentials: Credentials;
  try {
    credentials = JSON.parse(await readFile(paths.tokenPath, "utf8")) as Credentials;
  } catch {
    throw new Error("Not signed in to Google yet. Run: npm run google:login");
  }
  client.setCredentials(credentials);
  client.on("tokens", (tokens) => {
    void saveCredentials(paths.tokenPath, { ...credentials, ...tokens });
  });
  return client;
}

/**
 * Interactive login: starts a one-shot loopback server, prints the consent URL,
 * and stores the refresh token once Google redirects back.
 */
export async function runLoginFlow(paths: GoogleCredentialPaths): Promise<void> {
  const identity = await readClientIdentity(paths.clientSecretPath);

  const authorizationCode = await new Promise<{ code: string; redirectUri: string }>(
    (resolve, reject) => {
      // Captured while listening: once the server closes, its address (and port) is gone.
      let redirectUri = "";
      const server = createServer((request, response) => {
        const url = new URL(request.url ?? "/", "http://localhost");
        const code = url.searchParams.get("code");
        const error = url.searchParams.get("error");
        response.writeHead(200, { "content-type": "text/html" });
        response.end(
          code
            ? "<h2>Signed in. You can close this tab.</h2>"
            : `<h2>Sign in failed: ${error}</h2>`,
        );
        server.close();
        if (code) resolve({ code, redirectUri });
        else reject(new Error(`Google sign in failed: ${error}`));
      });

      // Google matches the redirect host exactly ("localhost" in Desktop clients); only the port may vary.
      server.listen(0, "localhost", () => {
        redirectUri = redirectUriFor(server);
        const client = new OAuth2Client({
          clientId: identity.client_id,
          clientSecret: identity.client_secret,
          redirectUri,
        });
        const consentUrl = client.generateAuthUrl({
          access_type: "offline",
          prompt: "consent",
          scope: GOOGLE_SCOPES,
        });
        console.log(`\nOpen this link to sign in to Google:\n\n${consentUrl}\n`);
      });
    },
  );

  const client = new OAuth2Client({
    clientId: identity.client_id,
    clientSecret: identity.client_secret,
    redirectUri: authorizationCode.redirectUri,
  });
  const { tokens } = await client.getToken(authorizationCode.code);
  await saveCredentials(paths.tokenPath, tokens);
  console.log(`Saved Google credentials to ${paths.tokenPath}`);
}

function redirectUriFor(server: ReturnType<typeof createServer>): string {
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return `http://localhost:${port}`;
}

async function saveCredentials(tokenPath: string, credentials: Credentials): Promise<void> {
  await mkdir(dirname(tokenPath), { recursive: true });
  await writeFile(tokenPath, JSON.stringify(credentials, null, 2), { mode: 0o600 });
}

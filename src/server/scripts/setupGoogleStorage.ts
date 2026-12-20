/**
 * Creates the app's Google storage: a "StorageTree App" Drive folder holding the
 * database spreadsheet and a photo folder. Run once: npm run google:setup
 */

import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { loadConfig } from "../config.ts";
import { GoogleApiClient } from "../storage/google/googleApiClient.ts";
import { loadAuthorizedClient } from "../storage/google/googleAuth.ts";
import { type GoogleStorageLocation, SHEET_TABS } from "../storage/google/googleSheetsStorage.ts";
import { runScript } from "./scriptSupport.ts";

runScript(async () => {
  const config = loadConfig();
  if (existsSync(config.google.locationPath)) {
    throw new Error(
      `Google storage already set up (${config.google.locationPath}). Delete that file to create a new one.`,
    );
  }

  const api = new GoogleApiClient(await loadAuthorizedClient(config.google));
  const appFolderId = await api.createFolder("StorageTree App");
  const photoFolderId = await api.createFolder("Photos", appFolderId);
  const spreadsheetId = await api.createSpreadsheet(
    "StorageTree Database",
    Object.values(SHEET_TABS),
  );
  await api.moveFileToFolder(spreadsheetId, appFolderId);

  const location: GoogleStorageLocation = { spreadsheetId, photoFolderId };
  await mkdir(dirname(config.google.locationPath), { recursive: true });
  await writeFile(config.google.locationPath, JSON.stringify(location, null, 2));

  console.log(`Created https://docs.google.com/spreadsheets/d/${spreadsheetId}`);
  console.log(
    "Next: copy your data in with `npm run storage:copy -- --from json --to google` (or migrate the legacy sheet).",
  );
});

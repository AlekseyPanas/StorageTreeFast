/**
 * Imports the original StorageTree sheet from CSV exports into the app's storage.
 *
 *   npm run migrate:legacy -- --items Items.csv --tags Tags.csv [--ideas Ideas.txt] [--target json|google] [--force]
 *
 * --ideas takes the text of the sheet's "Ideas Dump" tab and keeps it as an open feature request.
 * The original spreadsheet is only read from the exported files; it is never touched.
 */

import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadConfig } from "../config.ts";
import { Inventory } from "../domain/inventory.ts";
import { InventoryValidator } from "../domain/validation/inventoryValidator.ts";
import { parseCsv } from "../migration/csv.ts";
import { migrateLegacyRows, parseLegacyTagRows } from "../migration/legacySheetMigrator.ts";
import { openStorageOfKind, readArguments, runScript } from "./scriptSupport.ts";

runScript(async () => {
  const args = readArguments({
    items: { type: "string" },
    tags: { type: "string" },
    ideas: { type: "string" },
    target: { type: "string" },
    force: { type: "boolean" },
  });
  if (!args.items)
    throw new Error(
      "Usage: npm run migrate:legacy -- --items Items.csv [--tags Tags.csv] [--ideas Ideas.txt] [--target json|google]",
    );

  const config = loadConfig();
  const itemRows = parseCsv(await readFile(args.items, "utf8"));
  const legacyTags = args.tags
    ? parseLegacyTagRows(parseCsv(await readFile(args.tags, "utf8")))
    : [];
  const result = migrateLegacyRows(itemRows, legacyTags, new Date().toISOString());

  const storage = await openStorageOfKind(args.target, config);
  const existing = await storage.items.load();
  if (existing.length > 0 && !args.force) {
    throw new Error(
      `${storage.description} already has ${existing.length} items. Re-run with --force to overwrite.`,
    );
  }

  await storage.fields.save(result.fields);
  await storage.tags.save(result.tags);
  await storage.sections.save(result.sections);
  await storage.items.save(result.items);
  if (args.ideas) {
    await storage.featureRequests.save([
      {
        id: `FR-001-${randomUUID().slice(0, 4)}`,
        title: "Ideas from the original StorageTree sheet",
        request: (await readFile(args.ideas, "utf8")).trim(),
        context: 'Imported verbatim from the "Ideas Dump" tab of the original sheet.',
        status: "open",
        conversationId: "",
        createdAt: new Date().toISOString(),
      },
    ]);
  }

  const issues = new InventoryValidator().validate(
    new Inventory(result.items, result.fields, result.tags, result.sections),
  );
  const errors = issues.filter((issue) => issue.severity === "error");
  const reportLines = [
    `# Migration report`,
    ``,
    `Imported ${result.items.length} items, ${result.sections.length} sections, ${result.tags.length} tags, ${result.fields.length} columns into ${storage.description}.`,
    ``,
    `## Changes made while importing`,
    ...result.report.map((line) => `- ${line}`),
    ``,
    `## Remaining rule violations (${errors.length} errors, ${issues.length - errors.length} warnings)`,
    ...issues.map((issue) => `- [${issue.severity}] #${issue.itemId ?? "-"}: ${issue.message}`),
  ];
  const reportPath = join(config.dataDirectory, "migration-report.md");
  await writeFile(reportPath, reportLines.join("\n"));

  console.log(reportLines.slice(0, 3).join("\n"));
  console.log(
    `${result.report.length} import notes, ${errors.length} errors, ${issues.length - errors.length} warnings.`,
  );
  console.log(`Full report: ${reportPath}`);
});

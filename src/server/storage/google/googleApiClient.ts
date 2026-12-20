import type { OAuth2Client } from "google-auth-library";

export type CellValue = string | number | boolean;

const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const DRIVE_API = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files";

/** Minimal typed wrapper around the Sheets v4 and Drive v3 REST endpoints the app uses. */
export class GoogleApiClient {
  private readonly auth: OAuth2Client;

  constructor(auth: OAuth2Client) {
    this.auth = auth;
  }

  // ---- Sheets -------------------------------------------------------------

  async createSpreadsheet(title: string, tabTitles: string[]): Promise<string> {
    const body = {
      properties: { title },
      sheets: tabTitles.map((tabTitle) => ({
        properties: { title: tabTitle, gridProperties: { frozenRowCount: 1 } },
      })),
    };
    const created = await this.json<{ spreadsheetId: string }>({
      url: SHEETS_API,
      method: "POST",
      data: body,
    });
    return created.spreadsheetId;
  }

  async listTabs(spreadsheetId: string): Promise<string[]> {
    const response = await this.json<{ sheets: { properties: { title: string } }[] }>({
      url: `${SHEETS_API}/${spreadsheetId}?fields=sheets.properties.title`,
    });
    return response.sheets.map((sheet) => sheet.properties.title);
  }

  async addTab(spreadsheetId: string, title: string): Promise<void> {
    await this.json({
      url: `${SHEETS_API}/${spreadsheetId}:batchUpdate`,
      method: "POST",
      data: {
        requests: [{ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } }],
      },
    });
  }

  async readValues(spreadsheetId: string, tab: string): Promise<unknown[][]> {
    const range = encodeURIComponent(quoteTab(tab));
    const response = await this.json<{ values?: unknown[][] }>({
      url: `${SHEETS_API}/${spreadsheetId}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`,
    });
    return response.values ?? [];
  }

  /**
   * Replaces a tab's contents. New values are written first and only then is
   * leftover space cleared, so an interruption never leaves the tab empty.
   */
  async replaceValues(spreadsheetId: string, tab: string, rows: CellValue[][]): Promise<void> {
    const width = Math.max(1, ...rows.map((row) => row.length));
    const range = encodeURIComponent(`${quoteTab(tab)}!A1`);
    await this.json({
      url: `${SHEETS_API}/${spreadsheetId}/values/${range}?valueInputOption=RAW`,
      method: "PUT",
      data: { values: rows.map((row) => padRow(row, width)) },
    });

    const trailingRows = `${quoteTab(tab)}!A${rows.length + 1}:ZZZ`;
    const trailingColumns = `${quoteTab(tab)}!${columnLetter(width + 1)}1:ZZZ`;
    await this.json({
      url: `${SHEETS_API}/${spreadsheetId}/values:batchClear`,
      method: "POST",
      data: { ranges: [trailingRows, trailingColumns] },
    });
  }

  async appendValues(spreadsheetId: string, tab: string, rows: CellValue[][]): Promise<void> {
    if (rows.length === 0) return;
    const range = encodeURIComponent(`${quoteTab(tab)}!A1`);
    await this.json({
      url: `${SHEETS_API}/${spreadsheetId}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      method: "POST",
      data: { values: rows },
    });
  }

  // ---- Drive --------------------------------------------------------------

  async createFolder(name: string, parentFolderId?: string): Promise<string> {
    const created = await this.json<{ id: string }>({
      url: DRIVE_API,
      method: "POST",
      data: {
        name,
        mimeType: "application/vnd.google-apps.folder",
        parents: parentFolderId ? [parentFolderId] : undefined,
      },
    });
    return created.id;
  }

  async moveFileToFolder(fileId: string, folderId: string): Promise<void> {
    const metadata = await this.json<{ parents?: string[] }>({
      url: `${DRIVE_API}/${fileId}?fields=parents`,
    });
    const removeParents = (metadata.parents ?? []).join(",");
    await this.json({
      url: `${DRIVE_API}/${fileId}?addParents=${folderId}&removeParents=${removeParents}`,
      method: "PATCH",
      data: {},
    });
  }

  async uploadFile(
    folderId: string,
    fileName: string,
    mimeType: string,
    bytes: Buffer,
  ): Promise<string> {
    const boundary = `storage-tree-${Date.now().toString(36)}`;
    const metadata = JSON.stringify({ name: fileName, parents: [folderId] });
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
      ),
      Buffer.from(`--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`),
      bytes,
      Buffer.from(`\r\n--${boundary}--`),
    ]);
    const created = await this.json<{ id: string }>({
      url: `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id`,
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      data: body,
    });
    return created.id;
  }

  async downloadFile(fileId: string): Promise<{ bytes: Buffer; mimeType: string }> {
    const response = await this.auth.request<ArrayBuffer>({
      url: `${DRIVE_API}/${encodeURIComponent(fileId)}?alt=media`,
      responseType: "arraybuffer",
    });
    const mimeType = String(response.headers.get?.("content-type") ?? "image/jpeg");
    return { bytes: Buffer.from(response.data), mimeType };
  }

  private async json<ResponseType = unknown>(options: {
    url: string;
    method?: "GET" | "POST" | "PUT" | "PATCH";
    data?: unknown;
    headers?: Record<string, string>;
  }): Promise<ResponseType> {
    const response = await this.auth.request<ResponseType>({
      url: options.url,
      method: options.method ?? "GET",
      data: options.data,
      headers: options.headers,
    });
    return response.data;
  }
}

function quoteTab(tab: string): string {
  return `'${tab.replace(/'/g, "''")}'`;
}

function padRow(row: CellValue[], width: number): CellValue[] {
  return row.length >= width ? row : [...row, ...Array<CellValue>(width - row.length).fill("")];
}

/** 1 -> A, 27 -> AA */
export function columnLetter(columnNumber: number): string {
  let remaining = columnNumber;
  let letters = "";
  while (remaining > 0) {
    const remainder = (remaining - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    remaining = Math.floor((remaining - 1) / 26);
  }
  return letters;
}

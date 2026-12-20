import { Hono } from "hono";
import type { AppServices } from "../../appServices.ts";

const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
/** The web client converts camera photos to JPEG; HEIC is still accepted for attaching to items. */
const ACCEPTED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

export function photoRoutes(services: AppServices): Hono {
  const routes = new Hono();

  /** Multipart upload with a single "photo" file field. Returns the new photo id. */
  routes.post("/photos", async (context) => {
    const body = await context.req.parseBody();
    const file = body.photo;
    if (!(file instanceof File))
      return context.json({ error: 'Expected a "photo" file field' }, 400);
    if (!ACCEPTED_TYPES.has(file.type))
      return context.json({ error: `Unsupported image type ${file.type}` }, 415);
    if (file.size > MAX_PHOTO_BYTES)
      return context.json({ error: "Photo is larger than 15 MB" }, 413);

    const photoId = await services.storage.photos.save({
      bytes: Buffer.from(await file.arrayBuffer()),
      mimeType: file.type,
      fileName: file.name || "photo.jpg",
    });
    return context.json({ photoId });
  });

  routes.get("/photos/:id", async (context) => {
    try {
      const photo = await services.storage.photos.read(context.req.param("id"));
      return context.body(new Uint8Array(photo.bytes), 200, {
        "content-type": photo.mimeType,
        "cache-control": "private, max-age=31536000, immutable",
      });
    } catch {
      return context.json({ error: "Photo not found" }, 404);
    }
  });

  return routes;
}

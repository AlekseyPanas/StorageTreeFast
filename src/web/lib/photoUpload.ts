import { api } from "../api/apiClient.ts";

const MAX_DIMENSION = 1600;
const JPEG_QUALITY = 0.85;

/**
 * Shrinks a camera photo before uploading: phone photos are 4000px+ and several
 * MB, which is slow on Wi-Fi and wasteful for the AI. Falls back to the original
 * file if the browser cannot decode it (some HEIC files).
 */
export async function uploadPhoto(file: File): Promise<string> {
  const upload = await shrinkImage(file).catch(() => file);
  const fileName = upload === file ? file.name : file.name.replace(/\.\w+$/, "") + ".jpg";
  const { photoId } = await api.uploadPhoto(upload, fileName || "photo.jpg");
  return photoId;
}

async function shrinkImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode photo"))),
      "image/jpeg",
      JPEG_QUALITY,
    ),
  );
}

import { useRef, useState } from "preact/hooks";
import { uploadPhoto } from "../lib/photoUpload.ts";
import { useApp } from "../state/appContext.tsx";

interface PhotoButtonProps {
  label: string;
  onUploaded: (photoIds: string[]) => void;
  className?: string;
}

/**
 * Opens the camera on phones (capture="environment") or a file picker on the Mac,
 * then uploads the shrunken photos and reports their ids.
 */
export function PhotoButton({ label, onUploaded, className = "" }: PhotoButtonProps) {
  const { notify } = useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const photoIds = await Promise.all([...files].map((file) => uploadPhoto(file)));
      onUploaded(photoIds);
    } catch (error) {
      notify(`Photo upload failed: ${(error as Error).message}`, "error");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        hidden
        onChange={(event) => void handleFiles((event.target as HTMLInputElement).files)}
      />
      <button
        type="button"
        class={className}
        disabled={uploading}
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? "Uploading…" : label}
      </button>
    </>
  );
}

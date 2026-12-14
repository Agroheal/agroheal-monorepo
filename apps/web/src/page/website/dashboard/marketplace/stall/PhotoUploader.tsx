import { useEffect, useRef, useState, type DragEvent } from "react";
import { ImagePlus, Loader2, Star, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { showToast } from "@/components/ui/ToastComponent";
import {
  MAX_PRODUCT_PHOTOS,
  MAX_UPLOAD_MB,
  checkUploadFile,
  uploadMarketplaceFile,
} from "@/lib/marketplaceUploads";
import { errorMessage } from "./stallHelpers";

interface PhotoUploaderProps {
  stallId: string;
  /** Public URLs, in order. The first one is the cover photo. */
  photos: string[];
  /** Reorder / remove. */
  onChange: (photos: string[]) => void;
  /** Called once per successfully uploaded file (append it to the list). */
  onAdd: (url: string) => void;
  /** Lets the parent block "Save" while uploads are still running. */
  onBusyChange?: (busy: boolean) => void;
}

export default function PhotoUploader({
  stallId,
  photos,
  onChange,
  onAdd,
  onBusyChange,
}: PhotoUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    onBusyChange?.(uploading > 0);
  }, [uploading, onBusyChange]);

  const room = MAX_PRODUCT_PHOTOS - photos.length - uploading;

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);

    if (files.length > room) {
      showToast({
        title: `You can add ${room} more photo${room === 1 ? "" : "s"}`,
        description: `A product can have up to ${MAX_PRODUCT_PHOTOS} photos.`,
        variant: "warning",
      });
    }

    const accepted: File[] = [];
    for (const file of files.slice(0, Math.max(room, 0))) {
      const problem = checkUploadFile(file, "products");
      if (problem) showToast({ title: "Photo skipped", description: problem, variant: "warning" });
      else accepted.push(file);
    }
    if (accepted.length === 0) return;

    setUploading((n) => n + accepted.length);
    for (const file of accepted) {
      try {
        const url = await uploadMarketplaceFile(stallId, "products", file);
        onAdd(url);
      } catch (err) {
        showToast({
          title: "Photo not uploaded",
          description: errorMessage(err),
          variant: "error",
        });
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (inputRef.current) inputRef.current.value = "";
  };

  const removeAt = (index: number) => onChange(photos.filter((_, i) => i !== index));

  const makeCover = (index: number) => {
    if (index === 0) return;
    const next = [...photos];
    const [picked] = next.splice(index, 1);
    onChange([picked, ...next]);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    void handleFiles(e.dataTransfer.files);
  };

  return (
    <div className="space-y-3">
      {(photos.length > 0 || uploading > 0) && (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
          {photos.map((url, i) => (
            <div
              key={url}
              className="group relative aspect-square overflow-hidden rounded-xl border border-gray-200 bg-gray-50"
            >
              <img src={url} alt={`Product photo ${i + 1}`} className="h-full w-full object-cover" />
              {i === 0 ? (
                <span className="absolute left-1.5 top-1.5 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                  Cover
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => makeCover(i)}
                  className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-medium text-gray-700 shadow-sm hover:bg-white"
                >
                  <Star className="h-3 w-3" /> Make cover
                </button>
              )}
              <button
                type="button"
                onClick={() => removeAt(i)}
                aria-label={`Remove photo ${i + 1}`}
                className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-gray-700 shadow-sm hover:bg-white hover:text-red-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {Array.from({ length: uploading }).map((_, i) => (
            <div
              key={`up-${i}`}
              className="flex aspect-square items-center justify-center rounded-xl border border-dashed border-emerald-300 bg-emerald-50"
            >
              <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
            </div>
          ))}
        </div>
      )}

      {room > 0 && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
            dragOver ? "border-emerald-500 bg-emerald-50" : "border-gray-200 bg-white"
          }`}
        >
          <ImagePlus className="h-7 w-7 text-emerald-600" />
          <p className="text-sm text-gray-700">
            Drag photos here, or
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={uploading > 0}
            onClick={() => inputRef.current?.click()}
          >
            {uploading > 0 ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Uploading…
              </>
            ) : (
              "Choose photos"
            )}
          </Button>
          <p className="text-xs text-gray-500">
            JPG, PNG or WEBP · up to {MAX_UPLOAD_MB} MB each · {room} of {MAX_PRODUCT_PHOTOS} left.
            On a phone you can take a photo directly.
          </p>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />
        </div>
      )}
    </div>
  );
}

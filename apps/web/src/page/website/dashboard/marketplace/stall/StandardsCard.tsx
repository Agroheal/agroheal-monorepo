import { useRef, useState, type FormEvent } from "react";
import { FileCheck2, FileText, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { showToast } from "@/components/ui/ToastComponent";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import {
  MAX_UPLOAD_MB,
  checkUploadFile,
  removeMarketplaceFile,
  uploadMarketplaceFile,
} from "@/lib/marketplaceUploads";
import { errorMessage } from "./stallHelpers";
import type { MarketplaceStall } from "@shared";

export default function StandardsCard({
  stall,
  userId,
}: {
  stall: MarketplaceStall;
  userId: string;
}) {
  const { myStandards, addStandard } = useMarketplaceStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [docType, setDocType] = useState("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const pickFile = (f: File | null) => {
    if (!f) return setFile(null);
    const problem = checkUploadFile(f, "standards");
    if (problem) {
      showToast({ title: "File not accepted", description: problem, variant: "warning" });
      if (fileRef.current) fileRef.current.value = "";
      return setFile(null);
    }
    setFile(f);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!docType.trim()) {
      showToast({ title: "Say what the document is, e.g. Organic Certificate", variant: "warning" });
      return;
    }
    if (!file) {
      showToast({ title: "Choose the file to upload", variant: "warning" });
      return;
    }
    setSaving(true);
    let url: string | null = null;
    try {
      url = await uploadMarketplaceFile(stall.id, "standards", file);
      await addStandard({
        stall_id: stall.id,
        doc_type: docType.trim(),
        file_url: url,
        notes: notes.trim() || null,
        uploaded_by: userId,
      });
      showToast({ title: "Document uploaded", description: "AgroHeal will review it.", variant: "success" });
      setDocType("");
      setNotes("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
    } catch (err) {
      if (url) void removeMarketplaceFile(url); // file went up but the record failed
      showToast({
        title: "Could not upload document",
        description: errorMessage(err),
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="rounded-2xl border-gray-200">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FileCheck2 className="h-4 w-4 text-emerald-600" />
          Certificates and documents
        </CardTitle>
        <CardDescription>
          Upload certificates or permits that help AgroHeal verify your stall. Once your
          stall is verified, buyers can see these on your stall page.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 gap-4 rounded-2xl border border-gray-200 p-4 sm:grid-cols-2"
        >
          <div className="space-y-1.5">
            <Label htmlFor="sd-type">What is this document? *</Label>
            <Input
              id="sd-type"
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
              placeholder="e.g. Organic Certificate, NAFDAC permit"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sd-notes">Notes</Label>
            <Input
              id="sd-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Valid until June 2027"
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>File *</Label>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <Upload className="h-4 w-4" /> {file ? "Choose a different file" : "Choose file"}
              </Button>
              <span className="truncate text-sm text-gray-600">
                {file ? file.name : "No file chosen"}
              </span>
            </div>
            <p className="text-xs text-gray-500">PDF, JPG, PNG or WEBP · up to {MAX_UPLOAD_MB} MB.</p>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={saving} className="bg-emerald-600 hover:bg-emerald-700">
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Uploading…
                </>
              ) : (
                "Upload document"
              )}
            </Button>
          </div>
        </form>

        {myStandards.length === 0 ? (
          <p className="text-sm text-gray-500">No documents uploaded yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {myStandards.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <FileText className="h-4 w-4 text-gray-400" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-gray-900">{s.doc_type}</p>
                  <p className="text-xs text-gray-500">
                    {s.notes ? `${s.notes} · ` : ""}uploaded {new Date(s.created_at).toLocaleDateString()}
                  </p>
                </div>
                <a
                  href={s.file_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-700 underline-offset-4 hover:underline"
                >
                  View
                </a>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

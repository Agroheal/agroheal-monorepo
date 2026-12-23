import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  LifeBuoy,
  Paperclip,
  X,
  Loader2,
  CheckCircle2,
  AlertCircle,
  BookOpen,
  ArrowLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/hooks/useAuth";
import {
  checkSupportFile,
  uploadSupportFile,
  MAX_SUPPORT_FILES,
} from "@/lib/supportUploads";

const CATEGORIES = [
  "Payment & Billing",
  "Farm Slots",
  "Marketplace Orders",
  "Green Card / Account",
  "Technical Issue",
  "Other",
];

type Feedback = { variant: "success" | "error" | "warning"; text: string } | null;
type View = "menu" | "form" | "success";

const SupportWidget = () => {
  const { user, profile } = useAuth();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("menu");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const resetForm = () => {
    setCategory(CATEGORIES[0]);
    setSubject("");
    setMessage("");
    setFiles([]);
    setFeedback(null);
  };

  const toggleOpen = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        resetForm();
        setView("menu");
      }
      return next;
    });
  };

  const handleAddFiles = (selected: FileList | null) => {
    if (!selected?.length) return;
    const next = [...files];
    for (const file of Array.from(selected)) {
      if (next.length >= MAX_SUPPORT_FILES) {
        setFeedback({
          variant: "warning",
          text: `You can attach up to ${MAX_SUPPORT_FILES} files.`,
        });
        break;
      }
      const problem = checkSupportFile(file);
      if (problem) {
        setFeedback({ variant: "error", text: problem });
        continue;
      }
      next.push(file);
    }
    setFiles(next);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!subject.trim() || !message.trim()) {
      setFeedback({
        variant: "warning",
        text: "Please add a subject and describe your complaint.",
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const paths: string[] = [];
      for (const file of files) {
        paths.push(await uploadSupportFile(user.id, file));
      }

      const { error } = await supabase.from("support_tickets").insert({
        user_id: user.id,
        category,
        subject: subject.trim(),
        message: message.trim(),
        evidence_paths: paths,
      });
      if (error) throw new Error(error.message);

      resetForm();
      setView("success");
    } catch (err) {
      setFeedback({
        variant: "error",
        text: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const displayName = profile?.full_name || user?.email || "";

  return (
    <>
      {/* Floating launcher — visible on every page, responsive size */}
      <button
        type="button"
        onClick={toggleOpen}
        aria-label="Open customer support"
        aria-expanded={open}
        className="fixed bottom-5 right-5 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#0a7a35] to-[#041d0f] text-white shadow-lg shadow-emerald-900/30 ring-1 ring-emerald-400/40 transition-transform hover:scale-105 active:scale-95 sm:bottom-6 sm:right-6 sm:h-14 sm:w-14"
      >
        <LifeBuoy className="h-5 w-5 sm:h-6 sm:w-6" />
      </button>

      {open && (
        <>
          {/* Click-away layer — only exists while the panel is open */}
          <div
            className="fixed inset-0 z-30"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />

          {/* Panel anchored directly above the launcher */}
          <div
            role="dialog"
            aria-label="Customer support"
            className="fixed bottom-20 left-4 right-4 z-40 max-h-[70vh] overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xl shadow-emerald-900/15 sm:bottom-24 sm:left-auto sm:right-6 sm:w-[380px]"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 bg-gradient-to-br from-[#0a7a35] to-[#041d0f] px-4 py-3 text-white">
              <div className="flex items-center gap-2">
                {view === "form" && (
                  <button
                    type="button"
                    onClick={() => setView("menu")}
                    aria-label="Back"
                    className="rounded-md p-0.5 text-white/80 hover:text-white"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                )}
                <LifeBuoy className="h-4 w-4" />
                <span className="text-sm font-semibold">
                  {view === "form" ? "Customer Support" : "How can we help?"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="rounded-md p-0.5 text-white/80 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[calc(70vh-44px)] overflow-y-auto p-4">
              {view === "menu" && (
                <div className="space-y-2.5">
                  <Link
                    to="/dashboard/help/knowledge-base"
                    onClick={() => setOpen(false)}
                    className="flex items-start gap-3 rounded-xl border border-gray-100 bg-gray-50 p-3 transition-colors hover:border-emerald-200 hover:bg-emerald-50/60"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                      <BookOpen className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-gray-900">
                        Visit FAQ
                      </span>
                      <span className="block text-xs text-gray-500">
                        Browse answers to common questions.
                      </span>
                    </span>
                  </Link>

                  <button
                    type="button"
                    onClick={() => setView("form")}
                    className="flex w-full items-start gap-3 rounded-xl border border-gray-100 bg-gray-50 p-3 text-left transition-colors hover:border-emerald-200 hover:bg-emerald-50/60"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                      <LifeBuoy className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-gray-900">
                        Customer Support
                      </span>
                      <span className="block text-xs text-gray-500">
                        Report a complaint and attach evidence.
                      </span>
                    </span>
                  </button>
                </div>
              )}

              {view === "success" && (
                <div className="flex flex-col items-center gap-3 py-2 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                    <CheckCircle2 className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-gray-900">Complaint submitted</p>
                    <p className="text-sm text-gray-500">
                      Our support team will get back to you shortly.
                    </p>
                  </div>
                  <Button className="mt-1 w-full" onClick={() => setOpen(false)}>
                    Done
                  </Button>
                </div>
              )}

              {view === "form" && !user && (
                <div className="space-y-4 py-2">
                  <p className="text-sm text-gray-600">
                    Please sign in to your account to file a complaint.
                  </p>
                  <Button asChild className="w-full">
                    <Link to="/signin" onClick={() => setOpen(false)}>
                      Sign in
                    </Link>
                  </Button>
                </div>
              )}

              {view === "form" && user && (
                <form onSubmit={handleSubmit} className="space-y-4">
                  {displayName && (
                    <p className="text-xs text-gray-500">
                      Filing as <span className="font-medium text-gray-700">{displayName}</span>
                    </p>
                  )}

                  {feedback && (
                    <div
                      className={`flex items-start gap-2 rounded-md border px-3 py-2 text-xs ${
                        feedback.variant === "error"
                          ? "border-red-200 bg-red-50 text-red-700"
                          : feedback.variant === "warning"
                            ? "border-amber-200 bg-amber-50 text-amber-700"
                            : "border-emerald-200 bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{feedback.text}</span>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="support-category">Category</Label>
                    <select
                      id="support-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="flex h-10 w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="support-subject">Subject</Label>
                    <Input
                      id="support-subject"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Brief summary of your complaint"
                      maxLength={120}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="support-message">Complaint details</Label>
                    <textarea
                      id="support-message"
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      rows={4}
                      placeholder="Describe what happened, with any reference numbers."
                      className="flex w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Evidence (optional)</Label>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      multiple
                      className="hidden"
                      onChange={(e) => handleAddFiles(e.target.files)}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                      className="gap-1.5"
                    >
                      <Paperclip className="h-4 w-4" />
                      Attach files
                    </Button>
                    <p className="text-[11px] text-gray-400">
                      JPG, PNG, WEBP or PDF · up to {MAX_SUPPORT_FILES} files, 5 MB each.
                    </p>
                    {files.length > 0 && (
                      <ul className="space-y-1.5 pt-1">
                        {files.map((file, index) => (
                          <li
                            key={`${file.name}-${index}`}
                            className="flex items-center justify-between gap-2 rounded-md border border-gray-100 bg-gray-50 px-2.5 py-1.5 text-xs text-gray-600"
                          >
                            <span className="truncate">{file.name}</span>
                            <button
                              type="button"
                              onClick={() => removeFile(index)}
                              aria-label={`Remove ${file.name}`}
                              className="shrink-0 text-gray-400 hover:text-red-500"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <Button type="submit" disabled={submitting} className="w-full gap-2">
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    {submitting ? "Submitting..." : "Submit complaint"}
                  </Button>
                </form>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
};

export default SupportWidget;

"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { Badge } from "@/components/ui/badge";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { saveScannedTransactionsAction } from "@/lib/data/finance-actions";
import { cn } from "@/lib/utils/cn";
import {
  FINANCE_CATEGORIES,
  validateScanImageFile,
} from "@/lib/validations/finance-scan";
import { formatCurrencyAmount } from "@/lib/validations/finances";
import type { CalendarDate } from "@/types/date";
import type { MoneyTxType, ScannedTransactionDraft } from "@/types/finances";

export interface ScanPhotoModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: (count: number) => void;
  defaultCurrency: string;
}

const SOFT_INPUT =
  "min-h-[44px] w-full rounded-xl border border-transparent bg-bg px-3 text-sm text-ink outline-none transition focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15 focus-visible:outline-none";

export function ScanPhotoModal({
  open,
  onClose,
  onSaved,
  defaultCurrency,
}: ScanPhotoModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const descId = useId();

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<ScannedTransactionDraft[]>([]);
  const [hasScanned, setHasScanned] = useState(false);
  const [dragging, setDragging] = useState(false);

  const handleClose = () => {
    if (scanning || saving) return;
    setPreviewUrl(null);
    setRows([]);
    setError(null);
    setHasScanned(false);
    onClose();
  };

  useFocusTrap(open, modalRef, handleClose);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!previewUrl || !previewUrl.startsWith("blob:")) return;
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const selectedRows = useMemo(() => rows.filter((r) => r.selected), [rows]);

  const summaryText = useMemo(() => {
    if (selectedRows.length === 0) return "No transactions selected";
    const byCurrency = new Map<string, { total: number; count: number }>();
    for (const r of selectedRows) {
      const entry = byCurrency.get(r.currency) ?? { total: 0, count: 0 };
      entry.total += r.amount;
      entry.count += 1;
      byCurrency.set(r.currency, entry);
    }
    const parts = [...byCurrency.entries()].map(
      ([cur, val]) => formatCurrencyAmount(val.total, cur),
    );
    return `${selectedRows.length} selected · ${parts.join(" + ")}`;
  }, [selectedRows]);

  const processFile = async (file: File) => {
    setError(null);
    const checkError = validateScanImageFile(file);
    if (checkError) {
      setError(checkError);
      return;
    }

    setPreviewUrl(URL.createObjectURL(file));
    setRows([]);
    setHasScanned(false);
    setScanning(true);

    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch("/api/finance/scan", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as {
        transactions?: ScannedTransactionDraft[];
        error?: string;
      };
      if (!res.ok) {
        setError(json.error ?? "Could not read this photo.");
        return;
      }
      setRows(json.transactions ?? []);
      setHasScanned(true);
    } catch {
      setError("Network error while reading the photo. Please try again.");
    } finally {
      setScanning(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset value so re-selecting the exact same file still fires onChange.
    e.target.value = "";
    if (file) void processFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const updateRow = (
    clientId: string,
    patch: Partial<ScannedTransactionDraft>,
  ) => {
    setRows((prev) =>
      prev.map((row) => (row.clientId === clientId ? { ...row, ...patch } : row)),
    );
  };

  const handleSaveSelected = async () => {
    if (saving || selectedRows.length === 0) return;
    setError(null);
    setSaving(true);
    try {
      const res = await saveScannedTransactionsAction(
        selectedRows.map((r) => ({
          local_date: r.local_date,
          amount: r.amount,
          currency: r.currency || defaultCurrency,
          type: r.type,
          category: r.category,
          note: r.note,
        })),
      );
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const savedCount = res.count;
      setPreviewUrl(null);
      setRows([]);
      setHasScanned(false);
      onSaved(savedCount);
      onClose();
    } catch {
      setError("Could not save transactions. Your edits are preserved — tap Retry.");
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/25 backdrop-blur-sm tablet:items-center tablet:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className="safe-pb flex max-h-[90svh] w-full flex-col overflow-y-auto rounded-t-[28px] border border-divider/60 bg-surface p-6 text-ink shadow-xl shadow-[var(--shadow-3)] outline-none tablet:max-w-2xl tablet:rounded-[28px] tablet:p-7"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <h2
              id={titleId}
              className="font-heading text-[24px] font-medium leading-tight text-ink"
            >
              Scan photo
            </h2>
            <p id={descId} className="text-xs text-muted">
              Upload a receipt, bill, UPI screenshot, or bank statement. Review before saving.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={handleClose}
            disabled={scanning || saving}
            className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-divider/40 hover:text-ink cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-5 w-5">
              <path
                d="M5 5L15 15M15 5L5 15"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div className="mt-5 flex flex-col gap-4">
          {error ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-sm text-danger"
            >
              <span>{error}</span>
              {selectedRows.length > 0 && hasScanned ? (
                <button
                  type="button"
                  onClick={() => void handleSaveSelected()}
                  disabled={saving}
                  className="min-h-[36px] rounded-lg bg-danger/15 px-3 text-xs font-semibold text-danger hover:bg-danger/25 cursor-pointer"
                >
                  Retry
                </button>
              ) : null}
            </div>
          ) : null}

          {/* Drop zone / camera upload */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={cn(
              "flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-5 text-center transition",
              dragging
                ? "border-sage bg-sage-soft/50"
                : "border-divider bg-bg/60",
            )}
          >
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              disabled={scanning || saving}
              className="sr-only"
              onChange={handleFileChange}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              disabled={scanning || saving}
              className="sr-only"
              onChange={handleFileChange}
            />

            {previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt="Receipt preview"
                className="max-h-40 rounded-xl object-contain"
              />
            ) : (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-8 w-8 text-muted"
              >
                <rect x="3" y="4" width="18" height="16" rx="3" />
                <circle cx="8.5" cy="9.5" r="1.5" />
                <path d="m21 16-4.5-4.5L7 20" />
              </svg>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={scanning || saving}
                onClick={() => galleryInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-surface px-5 text-xs font-semibold text-ink shadow-[var(--shadow-1)] transition hover:bg-divider/30 disabled:opacity-55 cursor-pointer"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-4 w-4 text-muted"
                >
                  <rect x="3" y="4" width="18" height="16" rx="2.5" />
                  <circle cx="8.5" cy="9.5" r="1.5" />
                  <path d="m21 16-4.5-4.5L7 20" />
                </svg>
                <span>{previewUrl ? "Choose another photo" : "Upload from Gallery"}</span>
              </button>

              <button
                type="button"
                disabled={scanning || saving}
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-divider/80 bg-surface/80 px-5 text-xs font-semibold text-ink shadow-[var(--shadow-1)] transition hover:bg-divider/30 disabled:opacity-55 cursor-pointer"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-4 w-4 text-muted"
                >
                  <path d="M4 7a2 2 0 0 1 2-2h2l1.5-2h5L16 5h2a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z" />
                  <circle cx="12" cy="12.5" r="3.5" />
                </svg>
                <span>{previewUrl ? "Retake Photo" : "Take Photo"}</span>
              </button>
            </div>
            <span className="text-[11px] text-muted">
              JPG, PNG, or WebP · max 5 MB · processed server-side
            </span>
          </div>

          {scanning ? (
            <div className="flex items-center justify-center gap-3 rounded-2xl bg-bg px-4 py-6 text-sm text-muted">
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-sage border-t-transparent"
              />
              <span>Reading transactions...</span>
            </div>
          ) : null}

          {!scanning && hasScanned && rows.length === 0 ? (
            <div className="rounded-2xl border border-divider bg-bg/60 px-4 py-6 text-center text-sm text-muted">
              No transactions were detected in this image. Try a clearer crop or brighter photo.
            </div>
          ) : null}

          {/* Review editable list */}
          {rows.length > 0 ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span>Review &amp; edit before saving</span>
                <span className="tabular-nums font-semibold text-ink">{summaryText}</span>
              </div>

              <div className="flex max-h-[320px] flex-col gap-2.5 overflow-y-auto pr-1">
                {rows.map((row) => (
                  <div
                    key={row.clientId}
                    className={cn(
                      "flex flex-col gap-2.5 rounded-2xl border p-3 transition",
                      row.selected
                        ? "border-divider bg-surface shadow-[var(--shadow-1)]"
                        : "border-divider/50 bg-bg/50 opacity-65",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex min-h-[44px] items-center gap-2.5 text-xs font-semibold text-ink cursor-pointer">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          onChange={(e) =>
                            updateRow(row.clientId, { selected: e.target.checked })
                          }
                          className="h-4 w-4 accent-sage-deep"
                        />
                        <span>Include</span>
                      </label>
                      <div className="flex items-center gap-1.5">
                        {row.isDuplicate ? (
                          <Badge tone="apricot">Possible duplicate</Badge>
                        ) : null}
                        <Badge tone="neutral">{row.confidence}</Badge>
                      </div>
                    </div>

                    <div className="grid gap-2 tablet:grid-cols-2">
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        aria-label="Amount"
                        value={row.amount}
                        onChange={(e) =>
                          updateRow(row.clientId, {
                            amount: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className={SOFT_INPUT}
                      />
                      <select
                        aria-label="Type"
                        value={row.type}
                        onChange={(e) =>
                          updateRow(row.clientId, {
                            type: e.target.value as MoneyTxType,
                          })
                        }
                        className={SOFT_INPUT}
                      >
                        <option value="expense">Expense</option>
                        <option value="income">Income</option>
                      </select>
                      <select
                        aria-label="Category"
                        value={row.category}
                        onChange={(e) =>
                          updateRow(row.clientId, { category: e.target.value })
                        }
                        className={SOFT_INPUT}
                      >
                        {FINANCE_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <input
                        type="date"
                        aria-label="Date"
                        value={row.local_date}
                        onChange={(e) =>
                          updateRow(row.clientId, {
                            local_date: e.target.value as CalendarDate,
                          })
                        }
                        className={SOFT_INPUT}
                      />
                    </div>
                    <input
                      type="text"
                      aria-label="Note"
                      placeholder="Merchant or short description"
                      value={row.note}
                      onChange={(e) =>
                        updateRow(row.clientId, { note: e.target.value })
                      }
                      className={SOFT_INPUT}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center justify-end gap-2 border-t border-divider/60 pt-4">
            <button
              type="button"
              onClick={handleClose}
              disabled={scanning || saving}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-sm font-medium text-muted transition hover:bg-divider/40 hover:text-ink cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSaveSelected()}
              disabled={saving || scanning || selectedRows.length === 0}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] transition hover:bg-btn-primary-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
            >
              {saving
                ? "Saving…"
                : `Save ${selectedRows.length} ${selectedRows.length === 1 ? "transaction" : "transactions"}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";

import { Button, InlineErrorBanner } from "@/src/components/common";

import { fetchRows, runValidation } from "../../client/api";
import type { RowSummary, SponsorImportRow } from "../../client/types";
import { IMPORT_PROGRESS, importChunkProgressLabel } from "../../importProgress";
import { useSponsorImportWizard } from "../SponsorImportWizardContext";
import { useImportProgressLabel } from "../ImportFlowProgress";
import { ImportProgressMessage } from "../ImportProgressMessage";

type ValidationStepProps = {
  initialSummary: RowSummary;
};

export function ValidationStep({ initialSummary }: ValidationStepProps) {
  const { batch, goToStep, updateBatch } = useSponsorImportWizard();
  const [validationBatch] = useState(batch);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [progressDetail, setProgressDetail] = useState<string | null>(null);
  const [summary, setSummary] = useState<RowSummary>(initialSummary);
  const [rows, setRows] = useState<SponsorImportRow[]>([]);

  const progressMessage = progressDetail ?? IMPORT_PROGRESS.validating;
  useImportProgressLabel(loading, progressMessage);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      setLoading(true);
      setError(null);
      const val = await runValidation(validationBatch.id, {
        onProgress: ({ processedRows, totalRows }) =>
          setProgressDetail(
            importChunkProgressLabel("Checking rows", processedRows, totalRows),
          ),
      });
      if (cancelled) return;
      if (!val.ok) {
        setError(val.error);
        setLoading(false);
        return;
      }
      updateBatch({
        ...validationBatch,
        status: "review",
        processing_phase: null,
      });
      const listed = await fetchRows(validationBatch.id, { page: 1, pageSize: 50 });
      if (cancelled) return;
      if (!listed.ok) {
        setError(listed.error);
        setLoading(false);
        return;
      }
      setSummary(listed.summary);
      setRows(listed.rows);
      setLoading(false);
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [attempt, validationBatch, updateBatch]);

  const canContinue = summary.blocking_validation_count === 0;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Validation</h2>
        <p className="mt-1 text-sm text-slate-600">
          Checking the uploaded file for duplicate companies, missing required fields, invalid
          websites, and tier data.
        </p>
      </div>

      {loading ? (
        <ImportProgressMessage message={progressMessage} />
      ) : (
        <>
          <div className="flex flex-wrap gap-3 text-sm">
            <span className="rounded-md bg-slate-100 px-3 py-1">
              Total: {summary.total}
            </span>
            <span className="rounded-md bg-rose-50 px-3 py-1 text-rose-900">
              Blocking: {summary.blocking_validation_count}
            </span>
            <span className="rounded-md bg-amber-50 px-3 py-1 text-amber-950">
              Pending duplicates: {summary.pending_duplicate_count}
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Row</th>
                  <th className="px-4 py-2">Company</th>
                  <th className="px-4 py-2">Domain</th>
                  <th className="px-4 py-2">Tier</th>
                  <th className="px-4 py-2">Label</th>
                  <th className="px-4 py-2">Issues</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b border-slate-100">
                    <td className="px-4 py-2">{row.excel_row_number}</td>
                    <td className="px-4 py-2">{row.raw_company_name ?? "—"}</td>
                    <td className="px-4 py-2">{row.normalized_domain ?? "—"}</td>
                    <td className="px-4 py-2">{row.mapped_tier_rank ?? "—"}</td>
                    <td className="px-4 py-2">{row.mapped_tier_label ?? "—"}</td>
                    <td className="px-4 py-2 text-xs text-slate-600">
                      {row.has_blocking_validation
                        ? row.validation_issues
                            .filter((i) => i.severity === "blocking")
                            .map((i) => i.message)
                            .join("; ")
                        : row.duplicate_role === "duplicate"
                          ? "Duplicate in file"
                          : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {error ? <InlineErrorBanner message={error} /> : null}
      {error && !loading ? (
        <Button variant="secondary" onClick={() => setAttempt((current) => current + 1)}>
          Retry validation
        </Button>
      ) : null}

      <div className="flex gap-2">
        <Button
          variant="secondary"
          onClick={() => goToStep("mapping")}
          disabled={loading}
        >
          Back
        </Button>
        <Button
          onClick={() => goToStep("review")}
          disabled={loading || !canContinue}
        >
          Continue to review →
        </Button>
      </div>
      {!canContinue && !loading ? (
        <p className="text-sm text-amber-800">
          Fix blocking validation errors in the source file and re-upload, or adjust column
          mapping.
        </p>
      ) : null}
    </div>
  );
}

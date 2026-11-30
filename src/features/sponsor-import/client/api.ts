import {
  FINALIZE_IMPORT_TO_DRAFT_FAILED_MESSAGE,
  FINALIZE_IMPORT_TO_DRAFT_TIMEOUT_MS,
} from "../importToDraftClient";
import {
  MATCH_FAILED_MESSAGE,
  MATCH_TIMEOUT_MS,
} from "../matchClient";
import {
  MATERIALIZE_CHUNK_TIMEOUT_MS,
  MATERIALIZE_COMPANIES_FAILED_MESSAGE,
} from "../materializeCompaniesClient";
import { MATERIALIZE_DRAFT_LINKS_FAILED_MESSAGE } from "../materializeDraftLinksClient";
import { postSponsorImportJson } from "../sponsorImportRequestClient";
import {
  SPONSOR_IMPORT_PROCESS_CHUNK_SIZE,
  SPONSOR_IMPORT_REVIEW_PAGE_SIZE,
} from "../types";
import type {
  ColumnMapping,
  MaterializeCompaniesChunkResult,
  MaterializeDraftLinksChunkResult,
} from "../types";
import type {
  ApiErr,
  ApiOk,
  BatchListItem,
  DraftDiffSummary,
  DraftLinkRow,
  PublishResult,
  RowSummary,
  SponsorImportBatch,
  SponsorImportRow,
} from "./types";

async function parseJson<T>(response: Response): Promise<T | ApiErr> {
  return (await response.json()) as T | ApiErr;
}

export async function fetchActiveBatch(editionId: string) {
  const res = await fetch(
    `/api/admin/sponsor-imports/active-batch?editionId=${encodeURIComponent(editionId)}`,
  );
  return parseJson<ApiOk<{ batch: SponsorImportBatch | null }>>(res);
}

export async function fetchBatches(params?: {
  editionId?: string;
  status?: string;
  limit?: number;
}) {
  const sp = new URLSearchParams();
  if (params?.editionId) sp.set("editionId", params.editionId);
  if (params?.status) sp.set("status", params.status);
  if (params?.limit) sp.set("limit", String(params.limit));
  const res = await fetch(`/api/admin/sponsor-imports/batches?${sp.toString()}`);
  return parseJson<ApiOk<{ batches: BatchListItem[]; total: number }>>(res);
}

export async function fetchBatch(batchId: string) {
  const res = await fetch(`/api/admin/sponsor-imports/batches/${batchId}`);
  return parseJson<ApiOk<{ batch: SponsorImportBatch; summary: RowSummary }>>(res);
}

export async function uploadBatch(form: FormData) {
  const res = await fetch("/api/admin/sponsor-imports/batches", {
    method: "POST",
    body: form,
  });
  return parseJson<ApiOk<{ batch: SponsorImportBatch; rowCount: number }>>(res);
}

export async function saveColumnMapping(
  batchId: string,
  column_mapping: ColumnMapping,
  transition_to_review: boolean,
) {
  const res = await fetch(`/api/admin/sponsor-imports/batches/${batchId}/column-mapping`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ column_mapping, transition_to_review }),
  });
  return parseJson<ApiOk<{ batch: SponsorImportBatch }>>(res);
}

const MAX_IMPORT_CHUNK_REQUESTS = 40;

const VALIDATION_CHUNK_FAILED_MESSAGE =
  "Validation did not finish. Retry to continue from the last saved batch.";

export type ImportChunkProgress = {
  processedRows: number;
  totalRows: number;
};

type ChunkedRunFields = {
  done?: boolean;
  next_cursor?: number;
  total_rows?: number;
  processed_rows?: number;
};

function reportChunkProgress(
  result: ChunkedRunFields,
  onProgress?: (progress: ImportChunkProgress) => void,
) {
  if (typeof result.processed_rows === "number" && typeof result.total_rows === "number") {
    onProgress?.({ processedRows: result.processed_rows, totalRows: result.total_rows });
  }
}

export async function runValidation(
  batchId: string,
  options?: { onProgress?: (progress: ImportChunkProgress) => void },
) {
  let cursor: number | undefined;

  for (let attempt = 0; attempt < MAX_IMPORT_CHUNK_REQUESTS; attempt += 1) {
    const result = await postSponsorImportJson<
      ApiOk<{ validated_count: number } & ChunkedRunFields>
    >(`/api/admin/sponsor-imports/batches/${batchId}/validate`, {
      timeoutMs: MATCH_TIMEOUT_MS,
      retryMessage: VALIDATION_CHUNK_FAILED_MESSAGE,
      body: typeof cursor === "number" ? { cursor } : {},
    });
    if (!result.ok) return result;
    reportChunkProgress(result, options?.onProgress);
    if (result.done !== false) return result;
    if (typeof result.next_cursor !== "number") {
      return { ok: false as const, error: VALIDATION_CHUNK_FAILED_MESSAGE };
    }
    cursor = result.next_cursor;
  }

  return { ok: false as const, error: VALIDATION_CHUNK_FAILED_MESSAGE };
}

export async function runMatching(
  batchId: string,
  options?: { force?: boolean; onProgress?: (progress: ImportChunkProgress) => void },
): Promise<ApiOk<{ matched_count: number; skipped?: boolean }> | ApiErr> {
  let cursor: number | undefined;
  let matchedCount = 0;
  let skipped = false;

  for (let attempt = 0; attempt < MAX_IMPORT_CHUNK_REQUESTS; attempt += 1) {
    const body: Record<string, unknown> =
      options?.force === true && cursor === undefined ? { force: true } : {};
    if (typeof cursor === "number") body.cursor = cursor;

    const result = await postSponsorImportJson<
      ApiOk<{ matched_count: number; skipped?: boolean } & ChunkedRunFields>
    >(`/api/admin/sponsor-imports/batches/${batchId}/match`, {
      timeoutMs: MATCH_TIMEOUT_MS,
      retryMessage: MATCH_FAILED_MESSAGE,
      body,
    });
    if (!result.ok) return result;

    matchedCount += result.matched_count;
    if (result.skipped) skipped = true;
    reportChunkProgress(result, options?.onProgress);
    if (result.done !== false) {
      return { ok: true, matched_count: matchedCount, skipped };
    }
    if (typeof result.next_cursor !== "number") {
      return { ok: false, error: MATCH_FAILED_MESSAGE };
    }
    cursor = result.next_cursor;
  }

  return { ok: false, error: MATCH_FAILED_MESSAGE };
}

export async function bulkAcceptDomains(batchId: string) {
  let acceptedCount = 0;

  for (let attempt = 0; attempt < MAX_IMPORT_CHUNK_REQUESTS; attempt += 1) {
    const res = await fetch(
      `/api/admin/sponsor-imports/batches/${batchId}/rows/bulk-accept-domains`,
      { method: "POST" },
    );
    const result = await parseJson<ApiOk<{ accepted_count: number; fetched_count?: number }>>(res);
    if (!result.ok) return result;

    acceptedCount += result.accepted_count;
    const fetchedCount = result.fetched_count;
    const chunkFull =
      typeof fetchedCount === "number" && fetchedCount >= SPONSOR_IMPORT_PROCESS_CHUNK_SIZE;
    if (!chunkFull || result.accepted_count === 0) {
      return { ok: true as const, accepted_count: acceptedCount };
    }
  }

  return {
    ok: false as const,
    error: "Accepting auto-ready matches did not finish. Try again to continue.",
  };
}

export async function bulkApplyRowDecisions(
  batchId: string,
  body: { decision_type: "create_new" | "exclude"; row_ids: string[] },
) {
  let appliedCount = 0;
  let skippedCount = 0;

  for (let index = 0; index < body.row_ids.length; index += SPONSOR_IMPORT_PROCESS_CHUNK_SIZE) {
    const rowIds = body.row_ids.slice(index, index + SPONSOR_IMPORT_PROCESS_CHUNK_SIZE);
    const res = await fetch(
      `/api/admin/sponsor-imports/batches/${batchId}/rows/bulk-decisions`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision_type: body.decision_type, row_ids: rowIds }),
      },
    );
    const result = await parseJson<ApiOk<{ applied_count: number; skipped_count: number }>>(res);
    if (!result.ok) return result;
    appliedCount += result.applied_count;
    skippedCount += result.skipped_count;
  }

  return { ok: true as const, applied_count: appliedCount, skipped_count: skippedCount };
}

export async function fetchRows(
  batchId: string,
  params?: { status?: string; page?: number; pageSize?: number },
) {
  const sp = new URLSearchParams();
  if (params?.status) sp.set("status", params.status);
  if (params?.page) sp.set("page", String(params.page));
  if (params?.pageSize) sp.set("pageSize", String(params.pageSize));
  const res = await fetch(
    `/api/admin/sponsor-imports/batches/${batchId}/rows?${sp.toString()}`,
  );
  return parseJson<
    ApiOk<{
      rows: SponsorImportRow[];
      total: number;
      page: number;
      pageSize: number;
      summary: RowSummary;
    }>
  >(res);
}

export async function fetchAllRows(
  batchId: string,
  params?: { status?: string },
) {
  const rows: SponsorImportRow[] = [];
  let total = 0;
  let summary: RowSummary | null = null;

  for (let page = 1; page <= MAX_IMPORT_CHUNK_REQUESTS; page += 1) {
    const listed = await fetchRows(batchId, {
      status: params?.status,
      page,
      pageSize: SPONSOR_IMPORT_REVIEW_PAGE_SIZE,
    });
    if (!listed.ok) return listed;
    rows.push(...listed.rows);
    total = listed.total;
    summary = listed.summary;
    if (listed.rows.length === 0 || rows.length >= total) break;
  }

  return {
    ok: true as const,
    rows,
    total,
    page: 1,
    pageSize: rows.length,
    summary: summary ?? {
      total: 0,
      needs_review: 0,
      auto_ready: 0,
      resolved: 0,
      excluded: 0,
      blocking_validation_count: 0,
      pending_duplicate_count: 0,
    },
  };
}

export async function patchRowDecision(
  batchId: string,
  rowId: string,
  body: Record<string, unknown>,
) {
  const res = await fetch(`/api/admin/sponsor-imports/batches/${batchId}/rows/${rowId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return parseJson<ApiOk<{ row: SponsorImportRow }>>(res);
}

export async function materializeCompaniesChunk(
  batchId: string,
  body: { cursor?: number; limit?: number; claim_token?: string } = {},
): Promise<ApiOk<{ result: MaterializeCompaniesChunkResult }> | ApiErr> {
  return postSponsorImportJson<ApiOk<{ result: MaterializeCompaniesChunkResult }>>(
    `/api/admin/sponsor-imports/batches/${batchId}/materialize-companies/chunk`,
    {
      timeoutMs: MATERIALIZE_CHUNK_TIMEOUT_MS,
      retryMessage: MATERIALIZE_COMPANIES_FAILED_MESSAGE,
      body,
    },
  );
}

export async function materializeDraftLinksChunk(
  batchId: string,
  body: { cursor?: number; limit?: number; claim_token?: string } = {},
): Promise<ApiOk<{ result: MaterializeDraftLinksChunkResult }> | ApiErr> {
  return postSponsorImportJson<ApiOk<{ result: MaterializeDraftLinksChunkResult }>>(
    `/api/admin/sponsor-imports/batches/${batchId}/materialize-draft-links/chunk`,
    {
      timeoutMs: MATERIALIZE_CHUNK_TIMEOUT_MS,
      retryMessage: MATERIALIZE_DRAFT_LINKS_FAILED_MESSAGE,
      body,
    },
  );
}

export async function importToDraft(
  batchId: string,
): Promise<ApiOk<{ result: Record<string, number> }> | ApiErr> {
  return postSponsorImportJson<ApiOk<{ result: Record<string, number> }>>(
    `/api/admin/sponsor-imports/batches/${batchId}/import-to-draft`,
    {
      timeoutMs: FINALIZE_IMPORT_TO_DRAFT_TIMEOUT_MS,
      retryMessage: FINALIZE_IMPORT_TO_DRAFT_FAILED_MESSAGE,
    },
  );
}

export async function fetchDraftLinks(batchId: string) {
  const res = await fetch(`/api/admin/sponsor-imports/batches/${batchId}/draft-links`);
  return parseJson<
    ApiOk<{ links: DraftLinkRow[]; diff: DraftDiffSummary }>
  >(res);
}

export async function patchDraftLink(
  batchId: string,
  linkId: string,
  body: { tier_rank?: number; excluded_from_publish?: boolean },
) {
  const res = await fetch(
    `/api/admin/sponsor-imports/batches/${batchId}/draft-links/${linkId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return parseJson<ApiOk<{ link: DraftLinkRow }>>(res);
}

export async function acknowledgeReview(batchId: string) {
  const res = await fetch(
    `/api/admin/sponsor-imports/batches/${batchId}/acknowledge-review`,
    { method: "POST" },
  );
  return parseJson<ApiOk<{ batch: SponsorImportBatch }>>(res);
}

export async function publishBatch(batchId: string) {
  const res = await fetch(`/api/admin/sponsor-imports/batches/${batchId}/publish`, {
    method: "POST",
  });
  return parseJson<ApiOk<{ result: PublishResult }>>(res);
}

export async function discardBatch(batchId: string) {
  const res = await fetch(`/api/admin/sponsor-imports/batches/${batchId}/discard`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  return parseJson<ApiOk<{ event_edition_id: string }>>(res);
}

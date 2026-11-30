import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { selectImportProcessingChunk } from "../importProcessingChunk";
import { SPONSOR_IMPORT_PROCESS_CHUNK_SIZE } from "../types";
import {
  runBatchValidationWithDeps,
  type RunBatchValidationDeps,
  type ValidationSourceRow,
} from "./sponsorImportAdmin";

function excelRows(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 2);
}

function walkChunks(rows: readonly number[], failOnChunk?: number) {
  let cursor = 0;
  const processed: number[] = [];
  let chunks = 0;

  while (true) {
    const slice = selectImportProcessingChunk(
      rows,
      (excelRowNumber) => excelRowNumber,
      cursor,
      SPONSOR_IMPORT_PROCESS_CHUNK_SIZE,
    );
    chunks += 1;
    if (failOnChunk === chunks) {
      const error = new Error("chunk failed") as Error & { cursor: number; processed: number[] };
      error.cursor = cursor;
      error.processed = [...processed];
      throw error;
    }
    processed.push(...slice.chunk);
    if (slice.done) return { processed, chunks, cursor: slice.nextCursor };
    cursor = slice.nextCursor;
  }
}

function sourceRows(count: number, sharedWebsiteOn: number[] = []): ValidationSourceRow[] {
  const shared = new Set(sharedWebsiteOn);
  return Array.from({ length: count }, (_, index) => {
    const excelRowNumber = index + 1;
    return {
      id: `row-${excelRowNumber}`,
      excel_row_number: excelRowNumber,
      raw_company_name: `Company ${excelRowNumber}`,
      raw_website: shared.has(excelRowNumber)
        ? "https://shared.example"
        : `https://company-${excelRowNumber}.example`,
      raw_tier_rank: 1,
      raw_tier_label: "Gold",
      status: "needs_review",
    };
  });
}

function validationHarness(rows: ValidationSourceRow[], failOnId?: string) {
  const writes: string[] = [];
  const patches = new Map<string, Record<string, unknown>>();
  const state = { finished: false, logs: 0, released: 0 };
  const deps: RunBatchValidationDeps = {
    claimValidatingPhase: async () => "claim-token",
    readClaimState: async () => ({ status: "uploaded", processing_phase: null }),
    countDraftLinks: async () => 0,
    loadRows: async () => rows,
    updateRowIfStatusUnchanged: async (rowId, _readStatus, patch) => {
      if (failOnId === rowId) throw new Error("row update failed");
      writes.push(rowId);
      patches.set(rowId, patch);
      return true;
    },
    finishValidation: async () => {
      state.finished = true;
      return true;
    },
    releaseValidatingClaim: async () => {
      state.released += 1;
    },
    logValidationRun: async () => {
      state.logs += 1;
    },
  };
  return { deps, writes, patches, state };
}

describe("selectImportProcessingChunk", () => {
  it("splits 887 rows into 150-row slices and a short final slice", () => {
    const rows = excelRows(887);
    const first = selectImportProcessingChunk(
      rows,
      (excelRowNumber) => excelRowNumber,
      0,
      SPONSOR_IMPORT_PROCESS_CHUNK_SIZE,
    );
    assert.equal(first.chunk.length, 150);
    assert.equal(first.done, false);
    assert.equal(first.totalRows, 887);
    assert.equal(first.processedRows, 150);

    const finished = walkChunks(rows);
    assert.equal(finished.chunks, 6);
    assert.deepEqual(finished.processed, rows);
  });

  it("splits 2,000 rows into 14 slices", () => {
    const rows = excelRows(2000);
    const finished = walkChunks(rows);
    assert.equal(finished.chunks, 14);
    assert.equal(finished.processed.length, 2000);
    assert.deepEqual(finished.processed, rows);
  });

  it("retries a failed slice without repeating rows from earlier slices", () => {
    for (const count of [887, 2000]) {
      const rows = excelRows(count);
      let cursor = 0;
      let processed: number[] = [];
      assert.throws(() => walkChunks(rows, 4), (error: unknown) => {
        assert.ok(error instanceof Error);
        cursor = (error as Error & { cursor: number }).cursor;
        processed = (error as Error & { processed: number[] }).processed;
        return true;
      });
      assert.equal(processed.length, 450);

      const resumed: number[] = [];
      while (true) {
        const slice = selectImportProcessingChunk(
          rows,
          (excelRowNumber) => excelRowNumber,
          cursor,
          SPONSOR_IMPORT_PROCESS_CHUNK_SIZE,
        );
        resumed.push(...slice.chunk);
        if (slice.done) break;
        cursor = slice.nextCursor;
      }

      assert.deepEqual([...processed, ...resumed], rows);
      assert.equal(new Set(processed).size, processed.length);
      const repeated = resumed.filter((excelRowNumber) => processed.includes(excelRowNumber));
      assert.deepEqual(repeated, []);
    }
  });
});

describe("runBatchValidationWithDeps chunking", () => {
  it("keeps duplicate clusters across the whole file while writing one slice", async () => {
    const rows = sourceRows(200, [1, 200]);
    const { deps, writes, patches, state } = validationHarness(rows);

    const first = await runBatchValidationWithDeps(deps, {
      chunkSize: SPONSOR_IMPORT_PROCESS_CHUNK_SIZE,
      afterExcelRowNumber: 0,
    });

    assert.equal(first.done, false);
    assert.equal(first.validated_count, 150);
    assert.equal(writes.length, 150);
    assert.equal(state.finished, false);
    assert.equal(state.logs, 0);
    assert.equal(typeof patches.get("row-1")?.duplicate_cluster_key, "string");
    assert.notEqual(patches.get("row-1")?.duplicate_cluster_key, null);

    const last = await runBatchValidationWithDeps(deps, {
      chunkSize: SPONSOR_IMPORT_PROCESS_CHUNK_SIZE,
      afterExcelRowNumber: first.next_cursor,
    });
    assert.equal(last.done, true);
    assert.equal(state.finished, true);
    assert.equal(state.logs, 1);
    assert.equal(patches.get("row-1")?.duplicate_cluster_key, patches.get("row-200")?.duplicate_cluster_key);
    assert.equal(writes.filter((id) => id === "row-1").length, 1);
  });

  it("does not finish validation when a slice fails, then retries only that slice", async () => {
    const rows = sourceRows(887);
    const first = validationHarness(rows);
    const saved = await runBatchValidationWithDeps(first.deps, {
      chunkSize: SPONSOR_IMPORT_PROCESS_CHUNK_SIZE,
      afterExcelRowNumber: 0,
    });
    assert.equal(saved.done, false);

    const failed = validationHarness(rows, "row-151");
    await assert.rejects(
      runBatchValidationWithDeps(failed.deps, {
        chunkSize: SPONSOR_IMPORT_PROCESS_CHUNK_SIZE,
        afterExcelRowNumber: saved.next_cursor,
      }),
      /row update failed/,
    );
    assert.equal(failed.state.finished, false);
    assert.equal(failed.state.logs, 0);
    assert.deepEqual(failed.writes, []);

    let cursor = saved.next_cursor ?? 0;
    const retriedWrites: string[] = [];
    let done = false;
    while (!done) {
      const harness = validationHarness(rows);
      const result = await runBatchValidationWithDeps(harness.deps, {
        chunkSize: SPONSOR_IMPORT_PROCESS_CHUNK_SIZE,
        afterExcelRowNumber: cursor,
      });
      retriedWrites.push(...harness.writes);
      done = result.done === true;
      cursor = result.next_cursor ?? cursor;
      if (result.done === true) {
        assert.equal(harness.state.finished, true);
        assert.equal(harness.state.logs, 1);
      } else {
        assert.equal(harness.state.finished, false);
        assert.equal(harness.state.logs, 0);
      }
    }

    assert.equal(retriedWrites.includes("row-1"), false);
    assert.equal(retriedWrites.length, 887 - 150);
    assert.equal(new Set(retriedWrites).size, retriedWrites.length);
  });

  it("returns only validated_count when chunking is not requested", async () => {
    const { deps } = validationHarness(sourceRows(2));
    const result = await runBatchValidationWithDeps(deps);
    assert.deepEqual(result, { validated_count: 2 });
  });
});

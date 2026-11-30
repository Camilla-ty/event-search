/**
 * One processing slice of a sponsor import.
 * Rows at or below `afterExcelRowNumber` were already saved and are not returned.
 */
export function selectImportProcessingChunk<T>(
  rows: readonly T[],
  excelRowNumber: (row: T) => number,
  afterExcelRowNumber: number,
  chunkSize: number,
): {
  chunk: T[];
  done: boolean;
  nextCursor: number;
  processedRows: number;
  totalRows: number;
} {
  const ordered = [...rows].sort((a, b) => excelRowNumber(a) - excelRowNumber(b));
  const pending = ordered.filter((row) => excelRowNumber(row) > afterExcelRowNumber);
  const chunk = pending.slice(0, Math.max(0, chunkSize));
  const nextCursor =
    chunk.length > 0 ? excelRowNumber(chunk[chunk.length - 1]!) : afterExcelRowNumber;
  const processedRows = ordered.filter((row) => excelRowNumber(row) <= nextCursor).length;
  const done = chunk.length === 0 || processedRows >= ordered.length;

  return {
    chunk,
    done,
    nextCursor,
    processedRows,
    totalRows: ordered.length,
  };
}

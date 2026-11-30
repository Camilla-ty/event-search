import { NextResponse } from "next/server";

import { sponsorImportErrorResponse } from "@/src/features/sponsor-import/server/apiResponse";
import { runBatchValidation } from "@/src/features/sponsor-import/server/sponsorImportAdmin";
import { SPONSOR_IMPORT_PROCESS_CHUNK_SIZE } from "@/src/features/sponsor-import/types";
import { requireAdminApi } from "@/src/lib/auth/requireAdminApi";

type RouteContext = { params: Promise<{ batchId: string }> };

/** One chunk stays under the edge timeout. The client requests the next chunk. */
export const maxDuration = 300;

export async function POST(request: Request, context: RouteContext) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { batchId } = await context.params;
  let cursor: number | undefined;
  try {
    const body = (await request.json()) as { cursor?: unknown };
    if (typeof body?.cursor === "number" && Number.isFinite(body.cursor)) {
      cursor = body.cursor;
    }
  } catch {
    // Empty body: resume from the cursor stored on the batch.
  }

  try {
    const result = await runBatchValidation(batchId, auth.context.userId, {
      chunkSize: SPONSOR_IMPORT_PROCESS_CHUNK_SIZE,
      afterExcelRowNumber: cursor,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return sponsorImportErrorResponse(error);
  }
}

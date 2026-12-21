export type BoundedBodyReadResult = { ok: true; text: string } | { ok: false };

/**
 * Reads a request body as UTF-8 text while enforcing a hard byte limit.
 * Checks both declared `Content-Length` and actual streamed bytes to prevent
 * oversized payload memory exhaustion on chunked requests.
 */
export async function readBodyWithByteLimit(
  request: Request,
  maxBytes: number
): Promise<BoundedBodyReadResult> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return { ok: false };
    }
  }

  if (!request.body) {
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      return { ok: false };
    }
    return { ok: true, text };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false };
      }
      chunks.push(value);
    }
  }

  return { ok: true, text: Buffer.concat(chunks).toString("utf8") };
}

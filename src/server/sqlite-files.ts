import { nodeImport, uploadsEnv } from "./sqlite-db";
import { resolveUpload } from "./uploads";

export async function readSqliteFile(p: string, maxBytes?: number): Promise<Uint8Array | null> {
  const env = await uploadsEnv();
  const full = resolveUpload(env, p);
  if (!full || !env.fs.existsSync(full)) return null;
  const stat = env.fs.statSync(full);
  if (!stat.isFile()) return null;
  if (maxBytes !== undefined && stat.size > maxBytes) throw new Error("expenses.export_large");
  const bytes = new Uint8Array(env.fs.readFileSync(full));
  if (maxBytes !== undefined && bytes.byteLength > maxBytes)
    throw new Error("expenses.export_large");
  return bytes;
}

export async function putSqliteFileStream(
  name: string,
  source: ReadableStream<Uint8Array>,
  maxBytes: number,
  expectedBytes: number,
  folder: string,
) {
  const env = await uploadsEnv();
  const relative = `${folder}/${crypto.randomUUID()}-${safeName(name)}`;
  const full = resolveUpload(env, relative);
  if (!full) throw new Error("Ungültiger Speicherort.");
  const fs = await nodeImport<typeof import("node:fs/promises")>("node:" + "fs/promises");
  await fs.mkdir(env.path.dirname(full), { recursive: true });
  const handle = await fs.open(full, "wx");
  const reader = source.getReader();
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new Error("diary.media_too_large");
      let offset = 0;
      while (offset < value.byteLength) {
        const result = await handle.write(value, offset, value.byteLength - offset);
        offset += result.bytesWritten;
      }
    }
    if (size !== expectedBytes) throw new Error("diary.media_size_mismatch");
    await handle.close();
    return { storage_path: relative, size };
  } catch (error) {
    const cleanupErrors: unknown[] = [];
    try {
      await reader.cancel(error);
    } catch (cancelError) {
      cleanupErrors.push(cancelError);
    }
    try {
      await handle.close();
    } catch (closeError) {
      cleanupErrors.push(closeError);
    }
    try {
      await fs.unlink(full);
    } catch (unlinkError) {
      cleanupErrors.push(unlinkError);
    }
    if (cleanupErrors.length)
      throw new AggregateError([error, ...cleanupErrors], "Diary media upload cleanup failed.");
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function sqliteFileInfo(p: string): Promise<{ size: number } | null> {
  const env = await uploadsEnv();
  const full = resolveUpload(env, p);
  if (!full) return null;
  const fs = await nodeImport<typeof import("node:fs/promises")>("node:" + "fs/promises");
  try {
    const stat = await fs.stat(full);
    return stat.isFile() ? { size: stat.size } : null;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
      return null;
    throw error;
  }
}

export async function streamSqliteFile(
  p: string,
  start?: number,
  end?: number,
): Promise<ReadableStream<Uint8Array> | null> {
  const env = await uploadsEnv();
  const full = resolveUpload(env, p);
  if (!full) return null;
  const fs = await nodeImport<typeof import("node:fs")>("node:" + "fs");
  const stream = await nodeImport<typeof import("node:stream")>("node:" + "stream");
  const file = fs.createReadStream(full, {
    ...(start === undefined ? {} : { start }),
    ...(end === undefined ? {} : { end }),
  });
  return stream.Readable.toWeb(file) as ReadableStream<Uint8Array>;
}

export function safeName(n: string) {
  return n.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
}

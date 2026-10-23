import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { BSON, type Document } from 'mongodb';

const { EJSON } = BSON;

/** Canonical Extended JSON keeps exact BSON types (Int32 vs Double, ObjectId, Date). */
export function serializeDocument(doc: Document): string {
  return EJSON.stringify(doc, { relaxed: false });
}

/** Order-independent fingerprint of a collection: sha256 over the sorted per-document hashes. */
export function fingerprint(serializedDocs: string[]): string {
  const hashes = serializedDocs.map((s) => createHash('sha256').update(s).digest('hex')).sort();
  return createHash('sha256').update(hashes.join('\n')).digest('hex');
}

export interface ManifestEntry {
  file: string;
  count: number;
  sha256: string;
}

export interface Manifest {
  datasetVersion: string;
  seed: number;
  collections: Record<string, ManifestEntry>;
}

/** Writes a JSON array with one document per line, so diffs between dataset versions stay readable. */
export async function writeCollectionFile(
  path: string,
  docs: Document[],
): Promise<Omit<ManifestEntry, 'file'>> {
  const lines = docs.map(serializeDocument);
  await writeFile(path, `[\n${lines.join(',\n')}\n]\n`);
  return { count: lines.length, sha256: fingerprint(lines) };
}

/**
 * Reads a `.json` array or a `.jsonl` / `.ndjson` file (one document per line).
 * Accepts canonical or relaxed Extended JSON; numbers come back as Int32/Double wrappers.
 */
export async function readCollectionFile(path: string): Promise<Document[]> {
  const text = await readFile(path, 'utf8');
  if (/\.(jsonl|ndjson)$/i.test(path)) {
    return text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line, i) => {
        try {
          return EJSON.parse(line, { relaxed: false }) as Document;
        } catch (error) {
          throw new Error(`${path}:${i + 1}: ${(error as Error).message}`);
        }
      });
  }
  const parsed: unknown = EJSON.parse(text, { relaxed: false });
  if (!Array.isArray(parsed)) throw new Error(`${path}: expected a JSON array of documents`);
  return parsed as Document[];
}

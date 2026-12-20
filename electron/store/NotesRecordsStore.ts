import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { LocalStore } from './LocalStore';

export const SafeIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/, 'ID must contain only alphanumeric characters, underscores, or hyphens');

export const NoteSchema = z
  .object({
    id: SafeIdSchema,
    title: z.string().trim().min(1).max(300),
    content: z.string(),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1)
  })
  .strict();

export const NoteUpsertInputSchema = z
  .object({
    id: SafeIdSchema.optional(),
    title: z.string().trim().min(1).max(300),
    content: z.string()
  })
  .strict();

export const RecordEntrySchema = z
  .object({
    key: z.string().trim().min(1).max(200),
    value: z.string()
  })
  .strict();

export const RecordKindSchema = z.enum(['kv', 'table']);

export const DataRecordSchema = z
  .object({
    id: SafeIdSchema,
    title: z.string().trim().min(1).max(300),
    kind: RecordKindSchema,
    entries: z.array(RecordEntrySchema),
    columns: z.array(z.string()),
    rows: z.array(z.record(z.string(), z.string())),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1)
  })
  .strict();

export const DataRecordUpsertInputSchema = z
  .object({
    id: SafeIdSchema.optional(),
    title: z.string().trim().min(1).max(300),
    kind: RecordKindSchema.default('kv'),
    entries: z.array(RecordEntrySchema).optional(),
    columns: z.array(z.string()).optional(),
    rows: z.array(z.record(z.string(), z.string())).optional()
  })
  .strict();

export type Note = z.infer<typeof NoteSchema>;
export type NoteUpsertInput = z.infer<typeof NoteUpsertInputSchema>;
export type RecordEntry = z.infer<typeof RecordEntrySchema>;
export type RecordKind = z.infer<typeof RecordKindSchema>;
export type DataRecord = z.infer<typeof DataRecordSchema>;
export type DataRecordUpsertInput = z.input<typeof DataRecordUpsertInputSchema>;

const NOTES_DIR = 'notes';
const RECORDS_DIR = 'records';

/**
 * Persists Note (`data/notes/<noteId>.json`) and Record (`data/records/<recordId>.json`)
 * documents atomically outside of Session retention.
 */
export class NotesRecordsStore {
  private readonly localStore: LocalStore;

  constructor(localStore: LocalStore) {
    this.localStore = localStore;
  }

  private noteRelativePath(noteId: string): string {
    const validId = SafeIdSchema.parse(noteId);
    return path.posix.join(NOTES_DIR, `${validId}.json`);
  }

  private recordRelativePath(recordId: string): string {
    const validId = SafeIdSchema.parse(recordId);
    return path.posix.join(RECORDS_DIR, `${validId}.json`);
  }

  async getNote(noteId: string): Promise<Note | null> {
    return this.localStore.readJson(this.noteRelativePath(noteId), NoteSchema);
  }

  async listNotes(): Promise<Note[]> {
    return this.listCollection(NOTES_DIR, NoteSchema);
  }

  async upsertNote(input: NoteUpsertInput): Promise<Note> {
    const parsed = NoteUpsertInputSchema.parse(input);
    const id = parsed.id ?? `note-${crypto.randomUUID()}`;
    const existing = await this.getNote(id);
    const now = new Date().toISOString();

    const note: Note = NoteSchema.parse({
      id,
      title: parsed.title,
      content: parsed.content,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    });

    await this.localStore.writeJsonAtomic(this.noteRelativePath(id), note);
    return note;
  }

  async deleteNote(noteId: string): Promise<boolean> {
    return this.deleteFile(this.noteRelativePath(noteId));
  }

  async getRecord(recordId: string): Promise<DataRecord | null> {
    return this.localStore.readJson(this.recordRelativePath(recordId), DataRecordSchema);
  }

  async listRecords(): Promise<DataRecord[]> {
    return this.listCollection(RECORDS_DIR, DataRecordSchema);
  }

  async upsertRecord(input: DataRecordUpsertInput): Promise<DataRecord> {
    const parsed = DataRecordUpsertInputSchema.parse(input);
    const id = parsed.id ?? `rec-${crypto.randomUUID()}`;
    const existing = await this.getRecord(id);
    const now = new Date().toISOString();

    const record: DataRecord = DataRecordSchema.parse({
      id,
      title: parsed.title,
      kind: parsed.kind,
      entries: parsed.entries ?? [],
      columns: parsed.columns ?? [],
      rows: parsed.rows ?? [],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    });

    await this.localStore.writeJsonAtomic(this.recordRelativePath(id), record);
    return record;
  }

  async deleteRecord(recordId: string): Promise<boolean> {
    return this.deleteFile(this.recordRelativePath(recordId));
  }

  private async listCollection<T extends { updatedAt: string; id: string }>(
    dirName: string,
    schema: z.ZodType<T>
  ): Promise<T[]> {
    const dirPath = this.localStore.resolveSafePath(dirName);
    let entries: string[];
    try {
      entries = await fs.readdir(dirPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const items: T[] = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json')) {
        continue;
      }
      const rel = path.posix.join(dirName, entry);
      const parsed = await this.localStore.readJson(rel, schema).catch(() => null);
      if (parsed) {
        items.push(parsed);
      }
    }

    items.sort((a, b) => {
      const diff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      return diff !== 0 ? diff : b.id.localeCompare(a.id);
    });
    return items;
  }

  private async deleteFile(relativePath: string): Promise<boolean> {
    const targetPath = this.localStore.resolveSafePath(relativePath);
    try {
      await fs.unlink(targetPath);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return false;
      }
      throw error;
    }
  }
}

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { LocalStore } from './LocalStore';
import { SafeIdSchema } from './NotesRecordsStore';
import { ImageProviderSchema } from './settingsSchema';

export const MenuOptionSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    label: z.string().trim().min(1).max(200),
    value: z.string().trim().min(1).max(500),
    description: z.string().max(400).optional()
  })
  .strict();

export const ProgressStepSchema = z
  .object({
    label: z.string().trim().min(1).max(200),
    done: z.boolean()
  })
  .strict();

export const ProgressStatusSchema = z.enum(['running', 'completed', 'error']);

const BaseArtifactFields = {
  id: SafeIdSchema,
  sessionId: SafeIdSchema,
  title: z.string().trim().min(1).max(300),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1)
};

export const MarkdownArtifactSchema = z
  .object({
    ...BaseArtifactFields,
    type: z.literal('markdown'),
    content: z.string()
  })
  .strict();

export const MenuArtifactSchema = z
  .object({
    ...BaseArtifactFields,
    type: z.literal('menu'),
    prompt: z.string().max(1000).optional(),
    options: z.array(MenuOptionSchema).min(1),
    selectedOptionId: z.string().optional()
  })
  .strict();

export const MermaidArtifactSchema = z
  .object({
    ...BaseArtifactFields,
    type: z.literal('mermaid'),
    code: z.string().min(1)
  })
  .strict();

export const ProgressArtifactSchema = z
  .object({
    ...BaseArtifactFields,
    type: z.literal('progress'),
    percentage: z.number().min(0).max(100),
    status: ProgressStatusSchema,
    message: z.string().max(500).optional(),
    steps: z.array(ProgressStepSchema).optional()
  })
  .strict();

export const ImageArtifactSchema = z
  .object({
    ...BaseArtifactFields,
    type: z.literal('image'),
    prompt: z.string().min(1),
    provider: ImageProviderSchema,
    model: z.string().trim().min(1).max(120).optional(),
    assetPath: z.string().trim().min(1)
  })
  .strict();

export const ArtifactSchema = z.discriminatedUnion('type', [
  MarkdownArtifactSchema,
  MenuArtifactSchema,
  MermaidArtifactSchema,
  ProgressArtifactSchema,
  ImageArtifactSchema
]);

export const ArtifactCreateInputSchema = z.discriminatedUnion('type', [
  z
    .object({
      id: SafeIdSchema.optional(),
      sessionId: SafeIdSchema,
      type: z.literal('markdown'),
      title: z.string().trim().min(1).max(300),
      content: z.string()
    })
    .strict(),
  z
    .object({
      id: SafeIdSchema.optional(),
      sessionId: SafeIdSchema,
      type: z.literal('menu'),
      title: z.string().trim().min(1).max(300),
      prompt: z.string().max(1000).optional(),
      options: z.array(MenuOptionSchema).min(1),
      selectedOptionId: z.string().optional()
    })
    .strict(),
  z
    .object({
      id: SafeIdSchema.optional(),
      sessionId: SafeIdSchema,
      type: z.literal('mermaid'),
      title: z.string().trim().min(1).max(300),
      code: z.string().min(1)
    })
    .strict(),
  z
    .object({
      id: SafeIdSchema.optional(),
      sessionId: SafeIdSchema,
      type: z.literal('progress'),
      title: z.string().trim().min(1).max(300),
      percentage: z.number().min(0).max(100),
      status: ProgressStatusSchema.default('running'),
      message: z.string().max(500).optional(),
      steps: z.array(ProgressStepSchema).optional()
    })
    .strict(),
  z
    .object({
      id: SafeIdSchema.optional(),
      sessionId: SafeIdSchema,
      type: z.literal('image'),
      title: z.string().trim().min(1).max(300),
      prompt: z.string().min(1),
      provider: ImageProviderSchema,
      model: z.string().trim().min(1).max(120).optional(),
      assetPath: z.string().trim().min(1)
    })
    .strict()
]);

export const ProgressUpdateInputSchema = z
  .object({
    title: z.string().trim().min(1).max(300).optional(),
    percentage: z.number().min(0).max(100).optional(),
    status: ProgressStatusSchema.optional(),
    message: z.string().max(500).optional(),
    steps: z.array(ProgressStepSchema).optional()
  })
  .strict();

export type MenuOption = z.infer<typeof MenuOptionSchema>;
export type ProgressStep = z.infer<typeof ProgressStepSchema>;
export type ProgressStatus = z.infer<typeof ProgressStatusSchema>;
export type MarkdownArtifact = z.infer<typeof MarkdownArtifactSchema>;
export type MenuArtifact = z.infer<typeof MenuArtifactSchema>;
export type MermaidArtifact = z.infer<typeof MermaidArtifactSchema>;
export type ProgressArtifact = z.infer<typeof ProgressArtifactSchema>;
export type ImageArtifact = z.infer<typeof ImageArtifactSchema>;
export type Artifact = z.infer<typeof ArtifactSchema>;
export type ArtifactCreateInput = z.input<typeof ArtifactCreateInputSchema>;
export type ProgressUpdateInput = z.infer<typeof ProgressUpdateInputSchema>;

const ARTIFACTS_DIR = 'artifacts';

/**
 * Persists Session Artifacts atomically under `data/artifacts/<sessionId>/<artifactId>.json`.
 */
export class ArtifactStore {
  private readonly localStore: LocalStore;

  constructor(localStore: LocalStore) {
    this.localStore = localStore;
  }

  private getArtifactRelativePath(sessionId: string, artifactId: string): string {
    const validSessionId = SafeIdSchema.parse(sessionId);
    const validArtifactId = SafeIdSchema.parse(artifactId);
    return path.posix.join(ARTIFACTS_DIR, validSessionId, `${validArtifactId}.json`);
  }

  async saveArtifact(input: ArtifactCreateInput): Promise<Artifact> {
    const parsed = ArtifactCreateInputSchema.parse(input);
    const id = parsed.id ?? `art-${crypto.randomUUID()}`;
    const existing = await this.getArtifact(parsed.sessionId, id);
    const now = new Date().toISOString();

    const artifact = ArtifactSchema.parse({
      ...parsed,
      id,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    });

    await this.localStore.writeJsonAtomic(
      this.getArtifactRelativePath(artifact.sessionId, artifact.id),
      artifact
    );
    return artifact;
  }

  async getArtifact(sessionId: string, artifactId: string): Promise<Artifact | null> {
    const rel = this.getArtifactRelativePath(sessionId, artifactId);
    return this.localStore.readJson(rel, ArtifactSchema);
  }

  async saveImageBuffer(sessionId: string, fileName: string, buffer: Buffer): Promise<string> {
    const validSessionId = SafeIdSchema.parse(sessionId);
    const validFileName = SafeIdSchema.parse(fileName.replace(/\.png$/i, '')) + '.png';
    const relativePath = path.posix.join(ARTIFACTS_DIR, validSessionId, validFileName);
    const targetPath = this.localStore.resolveSafePath(relativePath);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.${process.pid}-${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tmpPath, buffer);
    try {
      await fs.rename(tmpPath, targetPath);
    } catch (error) {
      await fs.rm(tmpPath, { force: true }).catch(() => undefined);
      throw error;
    }
    return relativePath;
  }

  async readAssetBuffer(relativePath: string): Promise<Buffer> {
    const targetPath = this.localStore.resolveSafePath(relativePath);
    return fs.readFile(targetPath);
  }

  async listSessionArtifacts(sessionId: string): Promise<Artifact[]> {
    const validSessionId = SafeIdSchema.parse(sessionId);
    const sessionDir = this.localStore.resolveSafePath(
      path.posix.join(ARTIFACTS_DIR, validSessionId)
    );

    let entries: string[];
    try {
      entries = await fs.readdir(sessionDir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const artifacts: Artifact[] = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json')) {
        continue;
      }
      const rel = path.posix.join(ARTIFACTS_DIR, validSessionId, entry);
      const parsed = await this.localStore.readJson(rel, ArtifactSchema).catch(() => null);
      if (parsed) {
        artifacts.push(parsed);
      }
    }

    artifacts.sort((a, b) => {
      const diff = Date.parse(a.createdAt) - Date.parse(b.createdAt);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });
    return artifacts;
  }

  async updateProgress(
    sessionId: string,
    artifactId: string,
    patch: ProgressUpdateInput
  ): Promise<ProgressArtifact | null> {
    const validPatch = ProgressUpdateInputSchema.parse(patch);
    const existing = await this.getArtifact(sessionId, artifactId);
    if (!existing || existing.type !== 'progress') {
      return null;
    }

    const updated: ProgressArtifact = ProgressArtifactSchema.parse({
      ...existing,
      ...(validPatch.title !== undefined ? { title: validPatch.title } : {}),
      ...(validPatch.percentage !== undefined ? { percentage: validPatch.percentage } : {}),
      ...(validPatch.status !== undefined ? { status: validPatch.status } : {}),
      ...(validPatch.message !== undefined ? { message: validPatch.message } : {}),
      ...(validPatch.steps !== undefined ? { steps: validPatch.steps } : {}),
      updatedAt: new Date().toISOString()
    });

    await this.localStore.writeJsonAtomic(
      this.getArtifactRelativePath(updated.sessionId, updated.id),
      updated
    );
    return updated;
  }

  async markMenuSelected(
    sessionId: string,
    artifactId: string,
    optionId: string
  ): Promise<MenuArtifact | null> {
    const existing = await this.getArtifact(sessionId, artifactId);
    if (!existing || existing.type !== 'menu') {
      return null;
    }
    const updated: MenuArtifact = MenuArtifactSchema.parse({
      ...existing,
      selectedOptionId: optionId,
      updatedAt: new Date().toISOString()
    });
    await this.localStore.writeJsonAtomic(
      this.getArtifactRelativePath(updated.sessionId, updated.id),
      updated
    );
    return updated;
  }
}

import { z } from 'zod';
import type { WebSearchProvider } from '../providers/WebSearchProvider';
import {
  ArtifactCreateInputSchema,
  ArtifactSchema,
  ArtifactStore,
  ProgressStatusSchema,
  ProgressStepSchema,
  type Artifact
} from '../store/ArtifactStore';
import {
  DataRecordSchema,
  DataRecordUpsertInputSchema,
  NoteSchema,
  NotesRecordsStore,
  NoteUpsertInputSchema,
  SafeIdSchema,
  type DataRecord,
  type Note
} from '../store/NotesRecordsStore';

export const ArtifactEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('artifact_created'), artifact: ArtifactSchema }).strict(),
  z.object({ type: z.literal('artifact_updated'), artifact: ArtifactSchema }).strict(),
  z.object({ type: z.literal('note_saved'), note: NoteSchema }).strict(),
  z.object({ type: z.literal('note_deleted'), noteId: SafeIdSchema }).strict(),
  z.object({ type: z.literal('record_saved'), record: DataRecordSchema }).strict(),
  z.object({ type: z.literal('record_deleted'), recordId: SafeIdSchema }).strict()
]);

export type ArtifactEvent = z.infer<typeof ArtifactEventSchema>;

export interface ToolCallRequest {
  name: string;
  arguments: unknown;
  sessionId?: string;
}

export interface ToolExecutionResult {
  ok: boolean;
  data?: unknown;
  error?: string;
}

export interface ToolDefinition {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolRouterOptions {
  artifactStore: ArtifactStore;
  notesRecordsStore: NotesRecordsStore;
  webSearchProvider?: WebSearchProvider;
  onWorkingStateChange?: (working: boolean) => void;
}

const CreateArtifactToolArgsSchema = z.discriminatedUnion('type', [
  z
    .object({
      id: SafeIdSchema.optional(),
      type: z.literal('markdown'),
      title: z.string().trim().min(1).max(300),
      content: z.string()
    })
    .strict(),
  z
    .object({
      id: SafeIdSchema.optional(),
      type: z.literal('menu'),
      title: z.string().trim().min(1).max(300),
      prompt: z.string().max(1000).optional(),
      options: z
        .array(
          z
            .object({
              id: z.string().trim().min(1).max(128),
              label: z.string().trim().min(1).max(200),
              value: z.string().trim().min(1).max(500),
              description: z.string().max(400).optional()
            })
            .strict()
        )
        .min(1)
    })
    .strict(),
  z
    .object({
      id: SafeIdSchema.optional(),
      type: z.literal('mermaid'),
      title: z.string().trim().min(1).max(300),
      code: z.string().min(1)
    })
    .strict(),
  z
    .object({
      id: SafeIdSchema.optional(),
      type: z.literal('progress'),
      title: z.string().trim().min(1).max(300),
      percentage: z.number().min(0).max(100),
      status: ProgressStatusSchema.default('running'),
      message: z.string().max(500).optional(),
      steps: z.array(ProgressStepSchema).optional()
    })
    .strict()
]);

const UpdateProgressToolArgsSchema = z
  .object({
    artifactId: SafeIdSchema,
    title: z.string().trim().min(1).max(300).optional(),
    percentage: z.number().min(0).max(100).optional(),
    status: ProgressStatusSchema.optional(),
    message: z.string().max(500).optional(),
    steps: z.array(ProgressStepSchema).optional()
  })
  .strict();

const DeleteByIdArgsSchema = z
  .object({
    id: SafeIdSchema
  })
  .strict();

const WebSearchToolArgsSchema = z
  .object({
    query: z.string().trim().min(1).max(500),
    maxResults: z.number().int().min(1).max(10).optional()
  })
  .strict();

/**
 * Routes model tool calls in the Electron Main process, managing ArtifactStore
 * and NotesRecordsStore persistence, AvatarState `working` transitions, and
 * `artifact:event` broadcasts to the Renderer.
 */
export class ToolRouter {
  private readonly artifactStore: ArtifactStore;
  private readonly notesRecordsStore: NotesRecordsStore;
  private readonly webSearchProvider?: WebSearchProvider;
  private readonly onWorkingStateChange?: (working: boolean) => void;
  private listeners = new Set<(event: ArtifactEvent) => void>();

  constructor(options: ToolRouterOptions) {
    this.artifactStore = options.artifactStore;
    this.notesRecordsStore = options.notesRecordsStore;
    this.webSearchProvider = options.webSearchProvider;
    this.onWorkingStateChange = options.onWorkingStateChange;
  }

  onArtifactEvent(listener: (event: ArtifactEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitArtifactEvent(event: ArtifactEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  getToolDefinitions(): ToolDefinition[] {
    return [
      {
        type: 'function',
        name: 'create_artifact',
        description:
          'Cria um Artifact visual na sessão atual (markdown, menu interativo, diagrama mermaid ou indicador de progress).',
        parameters: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            type: { type: 'string', enum: ['markdown', 'menu', 'mermaid', 'progress'] },
            title: { type: 'string' },
            content: { type: 'string' },
            prompt: { type: 'string' },
            options: { type: 'array', items: { type: 'object' } },
            code: { type: 'string' },
            percentage: { type: 'number' },
            status: { type: 'string', enum: ['running', 'completed', 'error'] },
            message: { type: 'string' }
          },
          required: ['type', 'title']
        }
      },
      {
        type: 'function',
        name: 'update_progress',
        description: 'Atualiza um Artifact do tipo progress existente pelo artifactId.',
        parameters: {
          type: 'object',
          properties: {
            artifactId: { type: 'string' },
            title: { type: 'string' },
            percentage: { type: 'number' },
            status: { type: 'string', enum: ['running', 'completed', 'error'] },
            message: { type: 'string' }
          },
          required: ['artifactId']
        }
      },
      {
        type: 'function',
        name: 'save_note',
        description: 'Cria ou atualiza uma Note Markdown persistente fora do ciclo de sessão.',
        parameters: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            content: { type: 'string' }
          },
          required: ['title', 'content']
        }
      },
      {
        type: 'function',
        name: 'delete_note',
        description: 'Remove uma Note persistente pelo id.',
        parameters: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id']
        }
      },
      {
        type: 'function',
        name: 'upsert_record',
        description: 'Cria ou atualiza um Record estruturado (chave-valor ou tabela) persistente.',
        parameters: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            kind: { type: 'string', enum: ['kv', 'table'] },
            entries: { type: 'array', items: { type: 'object' } },
            columns: { type: 'array', items: { type: 'string' } },
            rows: { type: 'array', items: { type: 'object' } }
          },
          required: ['title']
        }
      },
      {
        type: 'function',
        name: 'delete_record',
        description: 'Remove um Record persistente pelo id.',
        parameters: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id']
        }
      },
      {
        type: 'function',
        name: 'list_notes',
        description: 'Lista todas as Notes persistidas.',
        parameters: { type: 'object', properties: {} }
      },
      {
        type: 'function',
        name: 'list_records',
        description: 'Lista todos os Records persistidos.',
        parameters: { type: 'object', properties: {} }
      },
      {
        type: 'function',
        name: 'web_search',
        description:
          'Realiza uma busca na web usando o provedor configurado (Exa ou Brave Search) e retorna resultados padronizados.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Consulta de busca na web.' },
            maxResults: {
              type: 'number',
              description: 'Número máximo de resultados (1 a 10).'
            }
          },
          required: ['query']
        }
      }
    ];
  }

  async executeTool(call: ToolCallRequest): Promise<ToolExecutionResult> {
    this.onWorkingStateChange?.(true);
    try {
      switch (call.name) {
        case 'create_artifact':
          return await this.handleCreateArtifact(call.arguments, call.sessionId);
        case 'update_progress':
          return await this.handleUpdateProgress(call.arguments, call.sessionId);
        case 'save_note':
          return await this.handleSaveNote(call.arguments);
        case 'delete_note':
          return await this.handleDeleteNote(call.arguments);
        case 'upsert_record':
          return await this.handleUpsertRecord(call.arguments);
        case 'delete_record':
          return await this.handleDeleteRecord(call.arguments);
        case 'list_notes': {
          const notes = await this.notesRecordsStore.listNotes();
          return { ok: true, data: notes };
        }
        case 'list_records': {
          const records = await this.notesRecordsStore.listRecords();
          return { ok: true, data: records };
        }
        case 'web_search':
          return await this.handleWebSearch(call.arguments);
        default:
          return { ok: false, error: `Unknown tool: ${call.name}` };
      }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      };
    } finally {
      this.onWorkingStateChange?.(false);
    }
  }

  private async handleCreateArtifact(
    rawArgs: unknown,
    sessionId?: string
  ): Promise<ToolExecutionResult> {
    if (!sessionId) {
      return { ok: false, error: 'Active sessionId is required for create_artifact.' };
    }
    const parsedArgs = CreateArtifactToolArgsSchema.parse(rawArgs);
    const input = ArtifactCreateInputSchema.parse({
      ...parsedArgs,
      sessionId
    });
    const artifact: Artifact = await this.artifactStore.saveArtifact(input);
    this.emitArtifactEvent({ type: 'artifact_created', artifact });
    return { ok: true, data: artifact };
  }

  private async handleUpdateProgress(
    rawArgs: unknown,
    sessionId?: string
  ): Promise<ToolExecutionResult> {
    if (!sessionId) {
      return { ok: false, error: 'Active sessionId is required for update_progress.' };
    }
    const { artifactId, ...patch } = UpdateProgressToolArgsSchema.parse(rawArgs);
    const updated = await this.artifactStore.updateProgress(sessionId, artifactId, patch);
    if (!updated) {
      return { ok: false, error: `Progress artifact not found: ${artifactId}` };
    }
    this.emitArtifactEvent({ type: 'artifact_updated', artifact: updated });
    return { ok: true, data: updated };
  }

  private async handleSaveNote(rawArgs: unknown): Promise<ToolExecutionResult> {
    const parsed = NoteUpsertInputSchema.parse(rawArgs);
    const note: Note = await this.notesRecordsStore.upsertNote(parsed);
    this.emitArtifactEvent({ type: 'note_saved', note });
    return { ok: true, data: note };
  }

  private async handleDeleteNote(rawArgs: unknown): Promise<ToolExecutionResult> {
    const { id } = DeleteByIdArgsSchema.parse(rawArgs);
    const deleted = await this.notesRecordsStore.deleteNote(id);
    if (deleted) {
      this.emitArtifactEvent({ type: 'note_deleted', noteId: id });
    }
    return { ok: true, data: { deleted, id } };
  }

  private async handleUpsertRecord(rawArgs: unknown): Promise<ToolExecutionResult> {
    const parsed = DataRecordUpsertInputSchema.parse(rawArgs);
    const record: DataRecord = await this.notesRecordsStore.upsertRecord(parsed);
    this.emitArtifactEvent({ type: 'record_saved', record });
    return { ok: true, data: record };
  }

  private async handleDeleteRecord(rawArgs: unknown): Promise<ToolExecutionResult> {
    const { id } = DeleteByIdArgsSchema.parse(rawArgs);
    const deleted = await this.notesRecordsStore.deleteRecord(id);
    if (deleted) {
      this.emitArtifactEvent({ type: 'record_deleted', recordId: id });
    }
    return { ok: true, data: { deleted, id } };
  }

  private async handleWebSearch(rawArgs: unknown): Promise<ToolExecutionResult> {
    if (!this.webSearchProvider) {
      return {
        ok: false,
        error: 'WebSearchProvider não está configurado. Verifique as Configurações.'
      };
    }
    const parsed = WebSearchToolArgsSchema.parse(rawArgs);
    const response = await this.webSearchProvider.search(parsed);
    return {
      ok: response.ok,
      data: response,
      ...(response.ok ? {} : { error: response.message })
    };
  }
}

import crypto from 'node:crypto';
import { z } from 'zod';
import { ImageProviderService } from '../providers/ImageProvider';
import type { WebSearchProvider } from '../providers/WebSearchProvider';
import {
  ArtifactCreateInputSchema,
  ArtifactSchema,
  ArtifactStore,
  ProgressStatusSchema,
  ProgressStepSchema,
  type Artifact
} from '../store/ArtifactStore';
import { LocalStore } from '../store/LocalStore';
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
import type { ComputerUseBridge } from '../windows/ComputerUseBridge';
import {
  classifyComputerUseAction,
  type UiaElementRef
} from '../windows/riskClassifier';
import {
  ThumbnailBoardSchema,
  ThumbnailBoardStore
} from '../store/ThumbnailBoardStore';

export const ArtifactEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('artifact_created'), artifact: ArtifactSchema }).strict(),
  z.object({ type: z.literal('artifact_updated'), artifact: ArtifactSchema }).strict(),
  z.object({ type: z.literal('note_saved'), note: NoteSchema }).strict(),
  z.object({ type: z.literal('note_deleted'), noteId: SafeIdSchema }).strict(),
  z.object({ type: z.literal('record_saved'), record: DataRecordSchema }).strict(),
  z.object({ type: z.literal('record_deleted'), recordId: SafeIdSchema }).strict(),
  z.object({ type: z.literal('thumbnail_board_updated'), board: ThumbnailBoardSchema }).strict()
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
  computerUseBridge?: ComputerUseBridge;
  localStore?: LocalStore;
  imageProvider?: ImageProviderService;
  thumbnailBoardStore?: ThumbnailBoardStore;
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

const ScreenshotToolArgsSchema = z
  .object({
    displayId: z.number().int().optional()
  })
  .strict();

const InspectUiToolArgsSchema = z
  .object({
    maxDepth: z.number().int().min(1).max(8).optional(),
    maxElements: z.number().int().min(1).max(300).optional()
  })
  .strict();

const ClickToolArgsSchema = z
  .object({
    x: z.number(),
    y: z.number(),
    button: z.enum(['left', 'right']).optional()
  })
  .strict();

const DoubleClickToolArgsSchema = z
  .object({
    x: z.number(),
    y: z.number()
  })
  .strict();

const TypeTextToolArgsSchema = z
  .object({
    text: z.string().min(1).max(4000)
  })
  .strict();

const PressEnterToolArgsSchema = z.object({}).strict();

const ScrollToolArgsSchema = z
  .object({
    deltaY: z.number().int(),
    x: z.number().optional(),
    y: z.number().optional()
  })
  .strict();

const OpenAppToolArgsSchema = z
  .object({
    target: z.string().trim().min(1).max(260)
  })
  .strict();

const PressHotkeyToolArgsSchema = z
  .object({
    shortcut: z.string().trim().min(1).max(100)
  })
  .strict();

const ImageSizeSchema = z.enum(['1024x1024', '1536x1024', '1024x1536', 'auto']);

const GenerateImageToolArgsSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    prompt: z.string().trim().min(1).max(4000),
    size: ImageSizeSchema.optional()
  })
  .strict();

const EditImageToolArgsSchema = z
  .object({
    artifactId: SafeIdSchema,
    prompt: z.string().trim().min(1).max(4000),
    title: z.string().trim().min(1).max(300).optional(),
    size: ImageSizeSchema.optional()
  })
  .strict();

const ThumbnailTargetSchema = z.union([
  z.number().int().positive(),
  z.string().trim().min(1).max(64)
]);

const CreateThumbnailToolArgsSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    prompt: z.string().trim().min(1).max(4000)
  })
  .strict();

const EditThumbnailToolArgsSchema = z
  .object({
    number: ThumbnailTargetSchema,
    prompt: z.string().trim().min(1).max(4000),
    title: z.string().trim().min(1).max(300).optional()
  })
  .strict();

const RevertThumbnailVersionToolArgsSchema = z
  .object({
    number: ThumbnailTargetSchema,
    versionId: z.string().trim().min(1).max(32)
  })
  .strict();

const WebSearchToolArgsSchema = z
  .object({
    query: z.string().trim().min(1).max(500),
    maxResults: z.number().int().min(1).max(10).optional()
  })
  .strict();

/**
 * Routes model tool calls in the Electron Main process, managing ArtifactStore,
 * NotesRecordsStore, ImageProviderService, and ThumbnailBoardStore persistence,
 * AvatarState `working` transitions, and `artifact:event` broadcasts to the Renderer.
 */
export class ToolRouter {
  private readonly artifactStore: ArtifactStore;
  private readonly notesRecordsStore: NotesRecordsStore;
  private readonly computerUseBridge?: ComputerUseBridge;
  private readonly imageProvider?: ImageProviderService;
  private readonly thumbnailBoardStore?: ThumbnailBoardStore;
  private readonly webSearchProvider?: WebSearchProvider;
  private readonly onWorkingStateChange?: (working: boolean) => void;
  private listeners = new Set<(event: ArtifactEvent) => void>();

  constructor(options: ToolRouterOptions) {
    this.artifactStore = options.artifactStore;
    this.notesRecordsStore = options.notesRecordsStore;
    this.computerUseBridge = options.computerUseBridge;
    this.imageProvider = options.imageProvider;
    this.thumbnailBoardStore = options.thumbnailBoardStore;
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
        name: 'generate_image',
        description:
          'Gera uma imagem com o provedor configurado (OpenAI ou Gemini) e cria um Artifact do tipo image.',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            prompt: { type: 'string' },
            size: { type: 'string', enum: ['1024x1024', '1536x1024', '1024x1536', 'auto'] }
          },
          required: ['title', 'prompt']
        }
      },
      {
        type: 'function',
        name: 'edit_image',
        description: 'Edita uma imagem existente (Artifact tipo image) aplicando novas instruções.',
        parameters: {
          type: 'object',
          properties: {
            artifactId: { type: 'string' },
            prompt: { type: 'string' },
            title: { type: 'string' },
            size: { type: 'string', enum: ['1024x1024', '1536x1024', '1024x1536', 'auto'] }
          },
          required: ['artifactId', 'prompt']
        }
      },
      {
        type: 'function',
        name: 'create_thumbnail',
        description: 'Cria uma nova thumbnail numerada (#1, #2, ...) no YouTube ThumbnailBoard.',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            prompt: { type: 'string' }
          },
          required: ['title', 'prompt']
        }
      },
      {
        type: 'function',
        name: 'edit_thumbnail',
        description:
          'Edita uma thumbnail existente do ThumbnailBoard por número (ex.: 2 ou #2), criando uma nova ThumbnailVersion.',
        parameters: {
          type: 'object',
          properties: {
            number: { type: ['number', 'string'] },
            prompt: { type: 'string' },
            title: { type: 'string' }
          },
          required: ['number', 'prompt']
        }
      },
      {
        type: 'function',
        name: 'revert_thumbnail_version',
        description: 'Reverte uma thumbnail do ThumbnailBoard para uma ThumbnailVersion anterior.',
        parameters: {
          type: 'object',
          properties: {
            number: { type: ['number', 'string'] },
            versionId: { type: 'string' }
          },
          required: ['number', 'versionId']
        }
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
      },
      ...(this.computerUseBridge ? this.getComputerUseLevel1Definitions() : [])
    ];
  }

  private getComputerUseLevel1Definitions(): ToolDefinition[] {
    return [
      {
        type: 'function',
        name: 'screenshot',
        description: 'Captura a tela atual no ComputerUseMode (máx. 1280px no maior lado).',
        parameters: {
          type: 'object',
          properties: { displayId: { type: 'number' } }
        }
      },
      {
        type: 'function',
        name: 'inspect_ui',
        description: 'Inspeciona a árvore de elementos do Windows UI Automation da janela ativa.',
        parameters: {
          type: 'object',
          properties: {
            maxDepth: { type: 'number' },
            maxElements: { type: 'number' }
          }
        }
      },
      {
        type: 'function',
        name: 'click',
        description: 'Clica nas coordenadas (x, y) da última captura de tela no ComputerUseMode.',
        parameters: {
          type: 'object',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
            button: { type: 'string', enum: ['left', 'right'] }
          },
          required: ['x', 'y']
        }
      },
      {
        type: 'function',
        name: 'double_click',
        description: 'Executa duplo clique nas coordenadas (x, y) da última captura de tela.',
        parameters: {
          type: 'object',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' }
          },
          required: ['x', 'y']
        }
      },
      {
        type: 'function',
        name: 'type_text',
        description: 'Digita texto Unicode na janela em foco no ComputerUseMode.',
        parameters: {
          type: 'object',
          properties: { text: { type: 'string' } },
          required: ['text']
        }
      },
      {
        type: 'function',
        name: 'press_enter',
        description: 'Pressiona a tecla Enter no ComputerUseMode.',
        parameters: { type: 'object', properties: {} }
      },
      {
        type: 'function',
        name: 'scroll',
        description: 'Rola a roda do mouse verticalmente (deltaY) no ComputerUseMode.',
        parameters: {
          type: 'object',
          properties: {
            deltaY: { type: 'number' },
            x: { type: 'number' },
            y: { type: 'number' }
          },
          required: ['deltaY']
        }
      },
      {
        type: 'function',
        name: 'open_app',
        description:
          'Abre um aplicativo no Windows pelo nome ou caminho executável validado (Nível 2 — requer ConfirmationRequest; nunca usa cmd /c ou shell livre).',
        parameters: {
          type: 'object',
          properties: {
            target: { type: 'string' }
          },
          required: ['target']
        }
      },
      {
        type: 'function',
        name: 'press_hotkey',
        description:
          'Envia um atalho de teclado no Windows (atalhos sensíveis como Alt+F4, Ctrl+W, Delete, Win+R exigem ConfirmationRequest; Ctrl+Alt+Del é bloqueado).',
        parameters: {
          type: 'object',
          properties: {
            shortcut: { type: 'string' }
          },
          required: ['shortcut']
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
        case 'generate_image':
          return await this.handleGenerateImage(call.arguments, call.sessionId);
        case 'edit_image':
          return await this.handleEditImage(call.arguments, call.sessionId);
        case 'create_thumbnail':
          return await this.handleCreateThumbnail(call.arguments);
        case 'edit_thumbnail':
          return await this.handleEditThumbnail(call.arguments);
        case 'revert_thumbnail_version':
          return await this.handleRevertThumbnailVersion(call.arguments);
        case 'web_search':
          return await this.handleWebSearch(call.arguments);
        case 'screenshot':
        case 'inspect_ui':
        case 'click':
        case 'double_click':
        case 'type_text':
        case 'press_enter':
        case 'scroll':
        case 'open_app':
        case 'press_hotkey':
          return await this.handleComputerUseTool(call.name, call.arguments);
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

  private requireImageProvider(): ImageProviderService {
    if (!this.imageProvider) {
      throw new Error('ImageProviderService não configurado no ToolRouter.');
    }
    return this.imageProvider;
  }

  private requireThumbnailBoardStore(): ThumbnailBoardStore {
    if (!this.thumbnailBoardStore) {
      throw new Error('ThumbnailBoardStore não configurado no ToolRouter.');
    }
    return this.thumbnailBoardStore;
  }

  private async handleGenerateImage(
    rawArgs: unknown,
    sessionId?: string
  ): Promise<ToolExecutionResult> {
    if (!sessionId) {
      return { ok: false, error: 'Active sessionId is required for generate_image.' };
    }
    const imageProvider = this.requireImageProvider();
    const { title, prompt, size } = GenerateImageToolArgsSchema.parse(rawArgs);
    const generated = await imageProvider.generateImage({ prompt, size });

    const artifactId = `art-${crypto.randomUUID()}`;
    const assetPath = await this.artifactStore.saveImageBuffer(
      sessionId,
      artifactId,
      generated.imageBuffer
    );

    const artifact = await this.artifactStore.saveArtifact({
      id: artifactId,
      sessionId,
      type: 'image',
      title,
      prompt,
      provider: generated.provider,
      model: generated.model,
      assetPath
    });
    this.emitArtifactEvent({ type: 'artifact_created', artifact });
    return { ok: true, data: artifact };
  }

  private async handleEditImage(
    rawArgs: unknown,
    sessionId?: string
  ): Promise<ToolExecutionResult> {
    if (!sessionId) {
      return { ok: false, error: 'Active sessionId is required for edit_image.' };
    }
    const imageProvider = this.requireImageProvider();
    const { artifactId, prompt, title, size } = EditImageToolArgsSchema.parse(rawArgs);
    const source = await this.artifactStore.getArtifact(sessionId, artifactId);
    if (!source || source.type !== 'image') {
      return { ok: false, error: `Image artifact not found: ${artifactId}` };
    }

    const sourceBuffer = await this.artifactStore.readAssetBuffer(source.assetPath);
    const edited = await imageProvider.editImage({
      prompt,
      sourceImage: sourceBuffer,
      size
    });

    const newArtifactId = `art-${crypto.randomUUID()}`;
    const assetPath = await this.artifactStore.saveImageBuffer(
      sessionId,
      newArtifactId,
      edited.imageBuffer
    );

    const artifact = await this.artifactStore.saveArtifact({
      id: newArtifactId,
      sessionId,
      type: 'image',
      title: title ?? `${source.title} (Editada)`,
      prompt,
      provider: edited.provider,
      model: edited.model,
      assetPath
    });
    this.emitArtifactEvent({ type: 'artifact_created', artifact });
    return { ok: true, data: artifact };
  }

  private async handleCreateThumbnail(rawArgs: unknown): Promise<ToolExecutionResult> {
    const imageProvider = this.requireImageProvider();
    const boardStore = this.requireThumbnailBoardStore();
    const { title, prompt } = CreateThumbnailToolArgsSchema.parse(rawArgs);

    const generated = await imageProvider.generateImage({
      prompt,
      size: '1536x1024'
    });
    const card = await boardStore.createThumbnail({
      title,
      prompt,
      provider: generated.provider,
      imageBuffer: generated.imageBuffer
    });
    const board = await boardStore.getBoard();
    this.emitArtifactEvent({ type: 'thumbnail_board_updated', board });
    return { ok: true, data: card };
  }

  private async handleEditThumbnail(rawArgs: unknown): Promise<ToolExecutionResult> {
    const imageProvider = this.requireImageProvider();
    const boardStore = this.requireThumbnailBoardStore();
    const { number, prompt, title } = EditThumbnailToolArgsSchema.parse(rawArgs);

    const current = await boardStore.getCurrentImageBuffer(number);
    const edited = await imageProvider.editImage({
      prompt,
      sourceImage: current.buffer,
      size: '1536x1024'
    });

    const result = await boardStore.editThumbnail({
      target: number,
      prompt,
      provider: edited.provider,
      imageBuffer: edited.imageBuffer,
      title
    });
    this.emitArtifactEvent({ type: 'thumbnail_board_updated', board: result.board });
    return { ok: true, data: result.card };
  }

  private async handleRevertThumbnailVersion(rawArgs: unknown): Promise<ToolExecutionResult> {
    const boardStore = this.requireThumbnailBoardStore();
    const { number, versionId } = RevertThumbnailVersionToolArgsSchema.parse(rawArgs);
    const card = await boardStore.revertVersion(number, versionId);
    const board = await boardStore.getBoard();
    this.emitArtifactEvent({ type: 'thumbnail_board_updated', board });
    return { ok: true, data: card };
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

  private async handleComputerUseTool(
    name: string,
    rawArgs: unknown
  ): Promise<ToolExecutionResult> {
    const bridge = this.computerUseBridge;
    if (!bridge) {
      return { ok: false, error: 'ComputerUseBridge is not configured.' };
    }
    if (!bridge.isEnabled()) {
      return {
        ok: false,
        error:
          'ComputerUseMode está desativado. Solicite ao usuário que ative o ComputerUseMode antes de usar ferramentas do sistema.'
      };
    }

    let parsedArgs: Record<string, unknown> = {};
    let uiaElement: UiaElementRef | null = null;

    switch (name) {
      case 'screenshot':
        parsedArgs = ScreenshotToolArgsSchema.parse(rawArgs ?? {});
        break;
      case 'inspect_ui':
        parsedArgs = InspectUiToolArgsSchema.parse(rawArgs ?? {});
        break;
      case 'click': {
        const args = ClickToolArgsSchema.parse(rawArgs);
        parsedArgs = args;
        uiaElement = await bridge.getElementAt(args.x, args.y);
        break;
      }
      case 'double_click': {
        const args = DoubleClickToolArgsSchema.parse(rawArgs);
        parsedArgs = args;
        uiaElement = await bridge.getElementAt(args.x, args.y);
        break;
      }
      case 'type_text':
        parsedArgs = TypeTextToolArgsSchema.parse(rawArgs);
        break;
      case 'press_enter':
        parsedArgs = PressEnterToolArgsSchema.parse(rawArgs ?? {});
        break;
      case 'scroll':
        parsedArgs = ScrollToolArgsSchema.parse(rawArgs);
        break;
      case 'open_app':
        parsedArgs = OpenAppToolArgsSchema.parse(rawArgs);
        break;
      case 'press_hotkey':
        parsedArgs = PressHotkeyToolArgsSchema.parse(rawArgs);
        break;
      default:
        return { ok: false, error: `Unsupported ComputerUseMode tool: ${name}` };
    }

    const classification = classifyComputerUseAction({
      action: name,
      args: parsedArgs,
      uiaElement
    });

    if (classification.level === 'blocked') {
      return {
        ok: false,
        error: classification.reason
      };
    }

    if (classification.level === 2) {
      const approved = await bridge.requestConfirmation({
        action: name,
        summary: classification.summary,
        riskReason: classification.riskReason,
        ...(classification.targetLabel ? { targetLabel: classification.targetLabel } : {}),
        ...(classification.shortcut ? { shortcut: classification.shortcut } : {})
      });
      if (!approved) {
        return {
          ok: false,
          error: 'Ação cancelada pelo usuário ou interrompida pelo KillSwitch.'
        };
      }
      if (!bridge.isEnabled()) {
        return {
          ok: false,
          error: 'ComputerUseMode foi desativado antes da execução da ação.'
        };
      }
    }

    try {
      switch (name) {
        case 'screenshot':
          return {
            ok: true,
            data: await bridge.screenshot(parsedArgs.displayId as number | undefined)
          };
        case 'inspect_ui':
          return {
            ok: true,
            data: await bridge.inspectUi(
              parsedArgs as { maxDepth?: number; maxElements?: number }
            )
          };
        case 'click':
          return {
            ok: true,
            data: await bridge.click(parsedArgs.x as number, parsedArgs.y as number, {
              button: parsedArgs.button as 'left' | 'right' | undefined
            })
          };
        case 'double_click':
          return {
            ok: true,
            data: await bridge.doubleClick(parsedArgs.x as number, parsedArgs.y as number)
          };
        case 'type_text':
          return { ok: true, data: await bridge.typeText(parsedArgs.text as string) };
        case 'press_enter':
          return { ok: true, data: await bridge.pressEnter() };
        case 'scroll':
          return {
            ok: true,
            data: await bridge.scroll(
              parsedArgs.deltaY as number,
              parsedArgs.x as number | undefined,
              parsedArgs.y as number | undefined
            )
          };
        case 'open_app':
          return { ok: true, data: await bridge.openApp(parsedArgs.target as string) };
        case 'press_hotkey':
          return { ok: true, data: await bridge.pressHotkey(parsedArgs.shortcut as string) };
        default:
          return { ok: false, error: `Unsupported ComputerUseMode tool: ${name}` };
      }
    } catch (error) {
      const errObj = error as Error & { code?: string; processName?: string };
      if (errObj?.code === 'ELEVATED_WINDOW_BLOCKED') {
        return {
          ok: false,
          error: errObj.message,
          data: {
            code: 'ELEVATED_WINDOW_BLOCKED',
            processName: errObj.processName ?? 'processo elevado'
          }
        };
      }
      throw error;
    }
  }
}

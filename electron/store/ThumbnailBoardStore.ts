import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { LocalStore } from './LocalStore';
import { ImageProviderSchema } from './settingsSchema';

export const ThumbnailVersionSchema = z
  .object({
    versionId: z.string().trim().min(1).max(32),
    prompt: z.string().min(1),
    provider: ImageProviderSchema,
    assetPath: z.string().trim().min(1),
    createdAt: z.string().min(1)
  })
  .strict();

export const ThumbnailCardSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    number: z.number().int().positive(),
    title: z.string().trim().min(1).max(300),
    currentVersionId: z.string().trim().min(1).max(32),
    versions: z.array(ThumbnailVersionSchema).min(1),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1)
  })
  .strict();

export const ThumbnailBoardSchema = z
  .object({
    nextNumber: z.number().int().positive(),
    cards: z.array(ThumbnailCardSchema)
  })
  .strict();

export type ThumbnailVersion = z.infer<typeof ThumbnailVersionSchema>;
export type ThumbnailCard = z.infer<typeof ThumbnailCardSchema>;
export type ThumbnailBoard = z.infer<typeof ThumbnailBoardSchema>;

export interface CreateThumbnailInput {
  title: string;
  prompt: string;
  provider: 'openai' | 'gemini';
  imageBuffer: Buffer;
}

export interface EditThumbnailInput {
  target: number | string;
  prompt: string;
  provider: 'openai' | 'gemini';
  imageBuffer: Buffer;
  title?: string;
}

const BOARD_FILE = 'thumbnails/board.json';
const IMAGES_DIR = 'thumbnails/images';

/**
 * Persists the YouTube ThumbnailBoard (`data/thumbnails/board.json`) and
 * versioned PNG assets (`data/thumbnails/images/<thumbId>-v<N>.png`).
 */
export class ThumbnailBoardStore {
  private readonly localStore: LocalStore;

  constructor(localStore: LocalStore) {
    this.localStore = localStore;
  }

  async getBoard(): Promise<ThumbnailBoard> {
    const existing = await this.localStore.readJson(BOARD_FILE, ThumbnailBoardSchema);
    if (existing) {
      return existing;
    }
    return { nextNumber: 1, cards: [] };
  }

  private async saveBoard(board: ThumbnailBoard): Promise<ThumbnailBoard> {
    const validated = ThumbnailBoardSchema.parse(board);
    await this.localStore.writeJsonAtomic(BOARD_FILE, validated);
    return validated;
  }

  private async writePngAtomic(relativePath: string, buffer: Buffer): Promise<void> {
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
  }

  private findCardIndex(board: ThumbnailBoard, target: number | string): number {
    if (typeof target === 'number') {
      return board.cards.findIndex((c) => c.number === target);
    }

    const trimmed = target.trim();
    const numericMatch = /^#?(\d+)$/.exec(trimmed);
    if (numericMatch) {
      const num = Number(numericMatch[1]);
      return board.cards.findIndex((c) => c.number === num);
    }

    return board.cards.findIndex((c) => c.id === trimmed);
  }

  private requireCard(board: ThumbnailBoard, target: number | string): { card: ThumbnailCard; index: number } {
    const index = this.findCardIndex(board, target);
    if (index === -1) {
      throw new Error(`Thumbnail not found: ${String(target)}`);
    }
    return { card: board.cards[index]!, index };
  }

  async createThumbnail(input: CreateThumbnailInput): Promise<ThumbnailCard> {
    const board = await this.getBoard();
    const number = board.nextNumber;
    const id = `thumb-${number}`;
    const versionId = 'v1';
    const assetPath = path.posix.join(IMAGES_DIR, `${id}-${versionId}.png`);
    const now = new Date().toISOString();

    await this.writePngAtomic(assetPath, input.imageBuffer);

    const card: ThumbnailCard = ThumbnailCardSchema.parse({
      id,
      number,
      title: input.title,
      currentVersionId: versionId,
      versions: [
        {
          versionId,
          prompt: input.prompt,
          provider: input.provider,
          assetPath,
          createdAt: now
        }
      ],
      createdAt: now,
      updatedAt: now
    });

    await this.saveBoard({
      nextNumber: number + 1,
      cards: [...board.cards, card]
    });

    return card;
  }

  async getCurrentImageBuffer(
    target: number | string
  ): Promise<{ card: ThumbnailCard; version: ThumbnailVersion; buffer: Buffer }> {
    const board = await this.getBoard();
    const { card } = this.requireCard(board, target);
    const version = card.versions.find((v) => v.versionId === card.currentVersionId);
    if (!version) {
      throw new Error(`Current version ${card.currentVersionId} missing for ${card.id}`);
    }
    const filePath = this.localStore.resolveSafePath(version.assetPath);
    const buffer = await fs.readFile(filePath);
    return { card, version, buffer };
  }

  async editThumbnail(
    input: EditThumbnailInput
  ): Promise<{ card: ThumbnailCard; version: ThumbnailVersion; board: ThumbnailBoard }> {
    const board = await this.getBoard();
    const { card, index } = this.requireCard(board, input.target);
    const nextVersionNumber = card.versions.length + 1;
    const versionId = `v${nextVersionNumber}`;
    const assetPath = path.posix.join(IMAGES_DIR, `${card.id}-${versionId}.png`);
    const now = new Date().toISOString();

    await this.writePngAtomic(assetPath, input.imageBuffer);

    const version: ThumbnailVersion = ThumbnailVersionSchema.parse({
      versionId,
      prompt: input.prompt,
      provider: input.provider,
      assetPath,
      createdAt: now
    });

    const updatedCard: ThumbnailCard = ThumbnailCardSchema.parse({
      ...card,
      title: input.title ?? card.title,
      currentVersionId: versionId,
      versions: [...card.versions, version],
      updatedAt: now
    });

    const nextCards = [...board.cards];
    nextCards[index] = updatedCard;
    const updatedBoard = await this.saveBoard({
      ...board,
      cards: nextCards
    });

    return { card: updatedCard, version, board: updatedBoard };
  }

  async revertVersion(target: number | string, versionId: string): Promise<ThumbnailCard> {
    const board = await this.getBoard();
    const { card, index } = this.requireCard(board, target);
    const exists = card.versions.some((v) => v.versionId === versionId);
    if (!exists) {
      throw new Error(`ThumbnailVersion ${versionId} not found for ${card.id}`);
    }

    const updatedCard: ThumbnailCard = ThumbnailCardSchema.parse({
      ...card,
      currentVersionId: versionId,
      updatedAt: new Date().toISOString()
    });

    const nextCards = [...board.cards];
    nextCards[index] = updatedCard;
    await this.saveBoard({
      ...board,
      cards: nextCards
    });

    return updatedCard;
  }

  async exportPng(target: number | string, destinationPath: string): Promise<string> {
    const { buffer } = await this.getCurrentImageBuffer(target);
    const resolvedDest = path.resolve(destinationPath);
    await fs.mkdir(path.dirname(resolvedDest), { recursive: true });
    await fs.writeFile(resolvedDest, buffer);
    return resolvedDest;
  }
}

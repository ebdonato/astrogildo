import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  BUILTIN_PRESETS,
  BUILTIN_PRESET_MAP,
  PersonalitySchema,
  PersonalitySlugSchema,
  type Personality
} from './presets';

export {
  BUILTIN_PRESETS,
  PersonalitySchema,
  PersonalitySlugSchema,
  type Personality
};

export const SavePersonalityInputSchema = z
  .object({
    slug: PersonalitySlugSchema,
    content: z.string().min(1).max(32000)
  })
  .strict();

export type SavePersonalityInput = z.infer<typeof SavePersonalityInputSchema>;

export const DeletePersonalityResultSchema = z
  .object({
    slug: PersonalitySlugSchema,
    deleted: z.boolean()
  })
  .strict();

export type DeletePersonalityResult = z.infer<typeof DeletePersonalityResultSchema>;

interface ParsedMarkdown {
  title: string;
  description: string;
  instructions: string;
}

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Parses optional YAML-like frontmatter (`title`, `description`) or the first `# Title` heading
 * from a custom Personality Markdown file.
 */
export function parsePersonalityMarkdown(slug: string, rawContent: string): ParsedMarkdown {
  const normalized = rawContent.replace(/\r\n/g, '\n');
  let title = '';
  let description = '';
  let body = normalized;

  const frontmatterMatch = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (frontmatterMatch) {
    const frontmatterLines = frontmatterMatch[1].split('\n');
    body = frontmatterMatch[2];
    for (const line of frontmatterLines) {
      const sepIndex = line.indexOf(':');
      if (sepIndex <= 0) {
        continue;
      }
      const key = line.slice(0, sepIndex).trim().toLowerCase();
      const val = stripQuotes(line.slice(sepIndex + 1));
      if (key === 'title' && val) {
        title = val;
      } else if (key === 'description' && val) {
        description = val;
      }
    }
  }

  if (!title) {
    const headingMatch = body.match(/^\s*#\s+(.+)$/m);
    if (headingMatch?.[1]) {
      title = headingMatch[1].trim();
    }
  }

  return {
    title: title || slug,
    description,
    instructions: body.trim()
  };
}

/**
 * Manages built-in read-only Personality presets and custom `.md` personalities
 * persisted under `data/personalities/<slug>.md`.
 */
export class PersonalityManager {
  private readonly personalitiesDir: string;

  constructor(personalitiesDir: string) {
    this.personalitiesDir = path.resolve(personalitiesDir);
  }

  private resolveSafeMarkdownPath(rawSlug: string): { slug: string; filePath: string } {
    const slug = PersonalitySlugSchema.parse(rawSlug);
    const filePath = path.resolve(this.personalitiesDir, `${slug}.md`);
    const relative = path.relative(this.personalitiesDir, filePath);
    if (relative.startsWith('..') || path.isAbsolute(relative) || path.dirname(relative) !== '.') {
      throw new Error(`Invalid personality path for slug: ${rawSlug}`);
    }
    return { slug, filePath };
  }

  async list(): Promise<Personality[]> {
    const customList: Personality[] = [];

    let entries: string[] = [];
    try {
      entries = await fs.readdir(this.personalitiesDir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }

    for (const entry of entries) {
      if (!entry.toLowerCase().endsWith('.md')) {
        continue;
      }
      const rawSlug = entry.slice(0, -3);
      const parsedSlug = PersonalitySlugSchema.safeParse(rawSlug);
      if (!parsedSlug.success || BUILTIN_PRESET_MAP.has(parsedSlug.data)) {
        continue;
      }

      const filePath = path.resolve(this.personalitiesDir, entry);
      const stat = await fs.stat(filePath).catch(() => null);
      if (!stat || !stat.isFile()) {
        continue;
      }

      const content = await fs.readFile(filePath, 'utf8');
      const parsed = parsePersonalityMarkdown(parsedSlug.data, content);
      customList.push({
        slug: parsedSlug.data,
        title: parsed.title,
        description: parsed.description,
        source: 'custom',
        readOnly: false,
        content,
        instructions: parsed.instructions
      });
    }

    customList.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
    return [...BUILTIN_PRESETS.map((preset) => ({ ...preset })), ...customList];
  }

  async get(slug: string): Promise<Personality | null> {
    const validSlug = PersonalitySlugSchema.parse(slug);
    const preset = BUILTIN_PRESET_MAP.get(validSlug);
    if (preset) {
      return { ...preset };
    }

    const { filePath } = this.resolveSafeMarkdownPath(validSlug);
    try {
      const content = await fs.readFile(filePath, 'utf8');
      const parsed = parsePersonalityMarkdown(validSlug, content);
      return {
        slug: validSlug,
        title: parsed.title,
        description: parsed.description,
        source: 'custom',
        readOnly: false,
        content,
        instructions: parsed.instructions
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  async save(input: SavePersonalityInput): Promise<Personality> {
    const { slug, content } = SavePersonalityInputSchema.parse(input);
    if (BUILTIN_PRESET_MAP.has(slug)) {
      throw new Error(`Preset embutido "${slug}" é somente leitura e não pode ser alterado.`);
    }

    const { filePath } = this.resolveSafeMarkdownPath(slug);
    await fs.mkdir(this.personalitiesDir, { recursive: true });

    const tmpPath = `${filePath}.${process.pid}-${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tmpPath, content, 'utf8');
    try {
      await fs.rename(tmpPath, filePath);
    } catch (error) {
      await fs.rm(tmpPath, { force: true }).catch(() => undefined);
      throw error;
    }

    const parsed = parsePersonalityMarkdown(slug, content);
    return {
      slug,
      title: parsed.title,
      description: parsed.description,
      source: 'custom',
      readOnly: false,
      content,
      instructions: parsed.instructions
    };
  }

  async delete(rawSlug: string): Promise<DeletePersonalityResult> {
    const slug = PersonalitySlugSchema.parse(rawSlug);
    if (BUILTIN_PRESET_MAP.has(slug)) {
      throw new Error(`Preset embutido "${slug}" é somente leitura e não pode ser excluído.`);
    }

    const { filePath } = this.resolveSafeMarkdownPath(slug);
    try {
      await fs.unlink(filePath);
      return { slug, deleted: true };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { slug, deleted: false };
      }
      throw error;
    }
  }
}

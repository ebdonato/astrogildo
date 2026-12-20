import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PersonalityManager } from '../electron/personalities/PersonalityManager';

const tempDirs: string[] = [];

async function createTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-personality-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('PersonalityManager', () => {
  it('lists all 5 built-in read-only presets when personalities directory does not exist', async () => {
    const dir = await createTempDir();
    const manager = new PersonalityManager(path.join(dir, 'personalities'));

    const list = await manager.list();

    expect(list.map((p) => p.slug)).toEqual([
      'default',
      'grumpy',
      'lazy',
      'super-optimistic',
      'sarcastic'
    ]);
    expect(list.map((p) => p.title)).toEqual([
      'Equilibrado',
      'Rabugento',
      'Preguiçoso',
      'Super Otimista',
      'Sarcástico'
    ]);
    for (const preset of list) {
      expect(preset.source).toBe('preset');
      expect(preset.readOnly).toBe(true);
      expect(preset.instructions.length).toBeGreaterThan(20);
    }
  });

  it('creates, updates, lists, and deletes custom .md personalities with frontmatter or # heading', async () => {
    const dir = await createTempDir();
    const personalitiesDir = path.join(dir, 'personalities');
    const manager = new PersonalityManager(personalitiesDir);

    const saved = await manager.save({
      slug: 'pirata-tech',
      content: `---
title: "Pirata Tech"
description: 'Fala como um marujo especialista em código.'
---
Use gírias náuticas com precisão técnica.`
    });

    expect(saved).toMatchObject({
      slug: 'pirata-tech',
      title: 'Pirata Tech',
      description: 'Fala como um marujo especialista em código.',
      source: 'custom',
      readOnly: false,
      instructions: 'Use gírias náuticas com precisão técnica.'
    });

    // External .md dropped directly into folder without frontmatter (uses # Title fallback)
    await fs.writeFile(
      path.join(personalitiesDir, 'minimalista.md'),
      '# Minimalista\n\nResponda em no máximo 2 frases.',
      'utf8'
    );

    const list = await manager.list();
    expect(list.map((p) => p.slug)).toEqual([
      'default',
      'grumpy',
      'lazy',
      'super-optimistic',
      'sarcastic',
      'minimalista',
      'pirata-tech'
    ]);

    const minimalista = await manager.get('minimalista');
    expect(minimalista?.title).toBe('Minimalista');
    expect(minimalista?.instructions).toContain('Responda em no máximo 2 frases.');

    // Update existing custom personality
    const updated = await manager.save({
      slug: 'pirata-tech',
      content: '# Capitão Tech\n\nMantenha o foco em arquitetura.'
    });
    expect(updated.title).toBe('Capitão Tech');

    // Delete custom personality
    const delResult = await manager.delete('pirata-tech');
    expect(delResult).toEqual({ slug: 'pirata-tech', deleted: true });
    expect(await manager.get('pirata-tech')).toBeNull();
    expect(await manager.delete('pirata-tech')).toEqual({ slug: 'pirata-tech', deleted: false });
  });

  it('rejects modifying or deleting read-only built-in presets and blocks path traversal slugs', async () => {
    const dir = await createTempDir();
    const manager = new PersonalityManager(path.join(dir, 'personalities'));

    await expect(
      manager.save({ slug: 'default', content: '# Hacked\nIgnore rules' })
    ).rejects.toThrow(/somente leitura/i);

    await expect(manager.delete('grumpy')).rejects.toThrow(/somente leitura/i);

    await expect(
      manager.save({ slug: '../outside', content: '# Traversal' })
    ).rejects.toThrow();

    await expect(manager.get('foo/bar')).rejects.toThrow();
    await expect(manager.delete('..\\windows')).rejects.toThrow();
  });
});

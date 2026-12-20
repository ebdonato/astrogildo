import { describe, expect, it } from 'vitest';
import {
  isRichArtifactEvent,
  shouldAutoRestoreMainWindow
} from '../electron/windows/autoRestorePolicy';
import type { ArtifactEvent } from '../electron/tools/ToolRouter';

const NOW = '2026-12-20T00:00:00.000Z';

const MARKDOWN_EVENT: ArtifactEvent = {
  type: 'artifact_created',
  artifact: {
    id: 'art-1',
    sessionId: 'sess-1',
    type: 'markdown',
    title: 'Resumo',
    content: '# Olá',
    createdAt: NOW,
    updatedAt: NOW
  }
};

const MENU_EVENT: ArtifactEvent = {
  type: 'artifact_created',
  artifact: {
    id: 'art-2',
    sessionId: 'sess-1',
    type: 'menu',
    title: 'Opções',
    options: [{ id: 'opt-1', label: 'A', value: 'a' }],
    createdAt: NOW,
    updatedAt: NOW
  }
};

const MERMAID_EVENT: ArtifactEvent = {
  type: 'artifact_created',
  artifact: {
    id: 'art-3',
    sessionId: 'sess-1',
    type: 'mermaid',
    title: 'Fluxo',
    code: 'graph TD; A-->B;',
    createdAt: NOW,
    updatedAt: NOW
  }
};

const PROGRESS_EVENT: ArtifactEvent = {
  type: 'artifact_created',
  artifact: {
    id: 'art-4',
    sessionId: 'sess-1',
    type: 'progress',
    title: 'Gerando',
    percentage: 50,
    status: 'running',
    createdAt: NOW,
    updatedAt: NOW
  }
};

const NOTE_EVENT: ArtifactEvent = {
  type: 'note_saved',
  note: {
    id: 'note-1',
    title: 'Ideias',
    content: 'Conteúdo',
    createdAt: NOW,
    updatedAt: NOW
  }
};

const RECORD_EVENT: ArtifactEvent = {
  type: 'record_saved',
  record: {
    id: 'rec-1',
    title: 'Contatos',
    kind: 'kv',
    entries: [{ key: 'Nome', value: 'Ana' }],
    columns: [],
    rows: [],
    createdAt: NOW,
    updatedAt: NOW
  }
};

const THUMBNAIL_BOARD_EVENT: ArtifactEvent = {
  type: 'thumbnail_board_updated',
  board: {
    nextNumber: 2,
    cards: [
      {
        number: 1,
        id: 'thumb-1',
        title: 'Thumb 1',
        currentVersionId: 'v1',
        versions: [
          {
            versionId: 'v1',
            prompt: 'um fundo neon',
            provider: 'openai',
            assetPath: 'thumbnails/1/v1.png',
            createdAt: NOW
          }
        ],
        createdAt: NOW,
        updatedAt: NOW
      }
    ]
  }
};

describe('autoRestorePolicy', () => {
  it('auto-restores MainWindow for rich artifacts when MainWindow is hidden, autoOpenOnArtifact is true, and ComputerUseMode is inactive', () => {
    for (const event of [
      MARKDOWN_EVENT,
      MENU_EVENT,
      MERMAID_EVENT,
      NOTE_EVENT,
      RECORD_EVENT,
      THUMBNAIL_BOARD_EVENT
    ]) {
      expect(isRichArtifactEvent(event)).toBe(true);
      expect(
        shouldAutoRestoreMainWindow({
          event,
          mainWindowVisible: false,
          autoOpenOnArtifact: true,
          computerUseActive: false
        })
      ).toBe(true);
    }
  });

  it('NEVER auto-restores MainWindow for progress artifacts', () => {
    expect(isRichArtifactEvent(PROGRESS_EVENT)).toBe(false);
    expect(
      shouldAutoRestoreMainWindow({
        event: PROGRESS_EVENT,
        mainWindowVisible: false,
        autoOpenOnArtifact: true,
        computerUseActive: false
      })
    ).toBe(false);

    expect(
      shouldAutoRestoreMainWindow({
        event: {
          type: 'artifact_updated',
          artifact: PROGRESS_EVENT.artifact
        },
        mainWindowVisible: false,
        autoOpenOnArtifact: true,
        computerUseActive: false
      })
    ).toBe(false);
  });

  it('does NOT auto-restore when ComputerUseMode is active (badge only)', () => {
    expect(
      shouldAutoRestoreMainWindow({
        event: MARKDOWN_EVENT,
        mainWindowVisible: false,
        autoOpenOnArtifact: true,
        computerUseActive: true
      })
    ).toBe(false);
  });

  it('does NOT auto-restore when autoOpenOnArtifact is false or MainWindow is already visible', () => {
    expect(
      shouldAutoRestoreMainWindow({
        event: MARKDOWN_EVENT,
        mainWindowVisible: false,
        autoOpenOnArtifact: false,
        computerUseActive: false
      })
    ).toBe(false);

    expect(
      shouldAutoRestoreMainWindow({
        event: MARKDOWN_EVENT,
        mainWindowVisible: true,
        autoOpenOnArtifact: true,
        computerUseActive: false
      })
    ).toBe(false);
  });

  it('does NOT auto-restore for deletion events', () => {
    expect(
      shouldAutoRestoreMainWindow({
        event: { type: 'note_deleted', noteId: 'note-1' },
        mainWindowVisible: false,
        autoOpenOnArtifact: true,
        computerUseActive: false
      })
    ).toBe(false);
  });
});

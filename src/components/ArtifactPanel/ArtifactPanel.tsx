import React, { useEffect, useState } from 'react';
import type { Artifact, MenuOption } from '../../../electron/store/ArtifactStore';
import type {
  DataRecord,
  DataRecordUpsertInput,
  Note,
  NoteUpsertInput
} from '../../../electron/store/NotesRecordsStore';
import type { ThumbnailBoard } from '../../../electron/store/ThumbnailBoardStore';
import { ImageArtifactView } from './ImageArtifactView';
import { MarkdownArtifactView } from './MarkdownArtifactView';
import { MenuArtifactView } from './MenuArtifactView';
import { MermaidArtifactView } from './MermaidArtifactView';
import { NotesRecordsView } from './NotesRecordsView';
import { ProgressArtifactView } from './ProgressArtifactView';
import { ThumbnailBoardView } from './ThumbnailBoardView';

export type ArtifactPanelTab = 'session' | 'notes_records' | 'thumbnails';

export interface ArtifactPanelProps {
  sessionActive: boolean;
  artifacts: Artifact[];
  notes: Note[];
  records: DataRecord[];
  thumbnailBoard?: ThumbnailBoard;
  onMenuSelect: (artifactId: string, option: MenuOption) => Promise<void>;
  onCopyImage?: (sessionId: string, artifactId: string) => Promise<void>;
  onExportImage?: (sessionId: string, artifactId: string) => Promise<void>;
  onUpsertNote: (input: NoteUpsertInput) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
  onUpsertRecord: (input: DataRecordUpsertInput) => Promise<void>;
  onDeleteRecord: (id: string) => Promise<void>;
  onRevertThumbnailVersion?: (number: number, versionId: string) => Promise<void>;
  onCopyThumbnail?: (number: number) => Promise<void>;
  onExportThumbnail?: (number: number) => Promise<void>;
  thumbnailBoardSlot?: React.ReactNode;
}

/**
 * MainWindow side panel rendering Session Artifacts, persistent Notes & Records,
 * and a slot ready for the YouTube ThumbnailBoard (Ticket 08).
 */
export const ArtifactPanel: React.FC<ArtifactPanelProps> = ({
  sessionActive,
  artifacts,
  notes,
  records,
  thumbnailBoard,
  onMenuSelect,
  onCopyImage,
  onExportImage,
  onUpsertNote,
  onDeleteNote,
  onUpsertRecord,
  onDeleteRecord,
  onRevertThumbnailVersion,
  onCopyThumbnail,
  onExportThumbnail,
  thumbnailBoardSlot
}) => {
  const [activeTab, setActiveTab] = useState<ArtifactPanelTab>('session');
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);

  useEffect(() => {
    if (artifacts.length === 0) {
      setSelectedArtifactId(null);
      return;
    }
    const exists = selectedArtifactId && artifacts.some((a) => a.id === selectedArtifactId);
    if (!exists) {
      setSelectedArtifactId(artifacts[artifacts.length - 1]?.id ?? null);
    }
  }, [artifacts, selectedArtifactId]);

  const activeArtifact =
    artifacts.find((a) => a.id === selectedArtifactId) ?? artifacts[artifacts.length - 1] ?? null;

  return (
    <section className="artifact-panel" aria-label="ArtifactPanel">
      <div className="artifact-panel-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'session'}
          className={`tab-btn ${activeTab === 'session' ? 'active' : ''}`}
          onClick={() => setActiveTab('session')}
        >
          Artefatos da Sessão ({artifacts.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'notes_records'}
          className={`tab-btn ${activeTab === 'notes_records' ? 'active' : ''}`}
          onClick={() => setActiveTab('notes_records')}
        >
          Notas &amp; Registros
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'thumbnails'}
          className={`tab-btn ${activeTab === 'thumbnails' ? 'active' : ''}`}
          onClick={() => setActiveTab('thumbnails')}
        >
          Thumbnails{thumbnailBoard ? ` (${thumbnailBoard.cards.length})` : ''}
        </button>
      </div>

      <div className="artifact-panel-body">
        {activeTab === 'session' ? (
          artifacts.length === 0 ? (
            <p className="transcript-empty">
              Nenhum Artifact gerado nesta Session. Peça ao Astrogildo para criar um resumo, menu,
              diagrama Mermaid ou progresso.
            </p>
          ) : (
            <div className="artifact-session-view">
              {artifacts.length > 1 ? (
                <div className="artifact-selector">
                  {artifacts.map((art) => (
                    <button
                      key={art.id}
                      type="button"
                      className={`artifact-chip ${activeArtifact?.id === art.id ? 'active' : ''}`}
                      onClick={() => setSelectedArtifactId(art.id)}
                    >
                      {art.title}
                    </button>
                  ))}
                </div>
              ) : null}

              {activeArtifact ? (
                <article className="artifact-card">
                  <header className="artifact-card-header">
                    <h3 className="artifact-card-title">{activeArtifact.title}</h3>
                    <span className="badge">{activeArtifact.type}</span>
                  </header>

                  {activeArtifact.type === 'markdown' ? (
                    <MarkdownArtifactView content={activeArtifact.content} />
                  ) : null}

                  {activeArtifact.type === 'mermaid' ? (
                    <MermaidArtifactView code={activeArtifact.code} />
                  ) : null}

                  {activeArtifact.type === 'progress' ? (
                    <ProgressArtifactView artifact={activeArtifact} />
                  ) : null}

                  {activeArtifact.type === 'image' ? (
                    <ImageArtifactView
                      artifact={activeArtifact}
                      onCopyImage={onCopyImage}
                      onExportImage={onExportImage}
                    />
                  ) : null}

                  {activeArtifact.type === 'menu' ? (
                    <MenuArtifactView
                      artifact={activeArtifact}
                      disabled={!sessionActive}
                      onSelectOption={(artifactId, option) =>
                        void onMenuSelect(artifactId, option)
                      }
                    />
                  ) : null}
                </article>
              ) : null}
            </div>
          )
        ) : null}

        {activeTab === 'notes_records' ? (
          <NotesRecordsView
            notes={notes}
            records={records}
            onUpsertNote={onUpsertNote}
            onDeleteNote={onDeleteNote}
            onUpsertRecord={onUpsertRecord}
            onDeleteRecord={onDeleteRecord}
          />
        ) : null}

        {activeTab === 'thumbnails' ? (
          thumbnailBoardSlot ?? (
            <ThumbnailBoardView
              board={thumbnailBoard ?? { nextNumber: 1, cards: [] }}
              onRevertVersion={
                onRevertThumbnailVersion ?? (async () => undefined)
              }
              onCopyThumbnail={onCopyThumbnail ?? (async () => undefined)}
              onExportThumbnail={onExportThumbnail ?? (async () => undefined)}
            />
          )
        ) : null}
      </div>
    </section>
  );
};

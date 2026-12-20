import React, { useState } from 'react';
import type { ThumbnailBoard, ThumbnailCard } from '../../../electron/store/ThumbnailBoardStore';
import { toAssetUrl } from './assetUrl';

export interface ThumbnailBoardViewProps {
  board: ThumbnailBoard;
  onRevertVersion: (number: number, versionId: string) => Promise<void>;
  onCopyThumbnail: (number: number) => Promise<void>;
  onExportThumbnail: (number: number) => Promise<void>;
}

const ThumbnailCardItem: React.FC<{
  card: ThumbnailCard;
  onRevertVersion: (number: number, versionId: string) => Promise<void>;
  onCopyThumbnail: (number: number) => Promise<void>;
  onExportThumbnail: (number: number) => Promise<void>;
}> = ({ card, onRevertVersion, onCopyThumbnail, onExportThumbnail }) => {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const activeVersion =
    card.versions.find((v) => v.versionId === card.currentVersionId) ??
    card.versions[card.versions.length - 1];

  if (!activeVersion) {
    return null;
  }

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      setFeedback(label);
      setTimeout(() => setFeedback(null), 2000);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="thumbnail-card" aria-label={`Thumbnail #${card.number}`}>
      <header className="thumbnail-card-header">
        <div className="thumbnail-card-title-row">
          <span className="thumbnail-number-badge">#{card.number}</span>
          <h4 className="thumbnail-card-title">{card.title}</h4>
        </div>
        <span className="badge">
          {activeVersion.versionId} · {activeVersion.provider}
        </span>
      </header>

      <div className="thumbnail-preview-frame">
        <img
          src={toAssetUrl(activeVersion.assetPath)}
          alt={`Thumbnail #${card.number}: ${card.title}`}
          className="thumbnail-preview-img"
        />
      </div>

      <p className="thumbnail-card-prompt">{activeVersion.prompt}</p>

      <div className="thumbnail-card-actions">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={busy}
          onClick={() => void runAction('Copiada!', () => onCopyThumbnail(card.number))}
        >
          Copiar
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={busy}
          onClick={() => void runAction('Exportado!', () => onExportThumbnail(card.number))}
        >
          Exportar PNG
        </button>
        {feedback ? <span className="image-action-feedback">{feedback}</span> : null}
      </div>

      {card.versions.length > 1 ? (
        <div className="thumbnail-versions">
          <div className="thumbnail-versions-heading">Histórico de ThumbnailVersion</div>
          <ul className="thumbnail-version-list">
            {card.versions.map((ver) => {
              const isCurrent = ver.versionId === card.currentVersionId;
              return (
                <li
                  key={ver.versionId}
                  className={`thumbnail-version-item ${isCurrent ? 'active' : ''}`}
                >
                  <div className="thumbnail-version-meta">
                    <strong>{ver.versionId}</strong> ({ver.provider}) — {ver.prompt}
                  </div>
                  {isCurrent ? (
                    <span className="badge">Atual</span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy}
                      onClick={() =>
                        void runAction(`Revertido para ${ver.versionId}`, () =>
                          onRevertVersion(card.number, ver.versionId)
                        )
                      }
                    >
                      Reverter
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </article>
  );
};

export const ThumbnailBoardView: React.FC<ThumbnailBoardViewProps> = ({
  board,
  onRevertVersion,
  onCopyThumbnail,
  onExportThumbnail
}) => {
  if (board.cards.length === 0) {
    return (
      <div className="thumbnail-board-empty">
        <p className="transcript-empty">
          Nenhuma thumbnail no ThumbnailBoard ainda. Peça ao Astrogildo para criar uma thumbnail
          (ex.: &ldquo;crie uma thumbnail #1 para o vídeo de React&rdquo;).
        </p>
      </div>
    );
  }

  return (
    <div className="thumbnail-board-grid">
      {board.cards.map((card) => (
        <ThumbnailCardItem
          key={card.id}
          card={card}
          onRevertVersion={onRevertVersion}
          onCopyThumbnail={onCopyThumbnail}
          onExportThumbnail={onExportThumbnail}
        />
      ))}
    </div>
  );
};

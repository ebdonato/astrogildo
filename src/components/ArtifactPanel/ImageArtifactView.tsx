import React, { useState } from 'react';
import type { ImageArtifact } from '../../../electron/store/ArtifactStore';
import { toAssetUrl } from './assetUrl';

export interface ImageArtifactViewProps {
  artifact: ImageArtifact;
  onCopyImage?: (sessionId: string, artifactId: string) => Promise<void>;
  onExportImage?: (sessionId: string, artifactId: string) => Promise<void>;
}

export const ImageArtifactView: React.FC<ImageArtifactViewProps> = ({
  artifact,
  onCopyImage,
  onExportImage
}) => {
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleCopy = async () => {
    if (!onCopyImage) return;
    await onCopyImage(artifact.sessionId, artifact.id);
    setFeedback('Copiada!');
    setTimeout(() => setFeedback(null), 2000);
  };

  const handleExport = async () => {
    if (!onExportImage) return;
    await onExportImage(artifact.sessionId, artifact.id);
    setFeedback('PNG exportado!');
    setTimeout(() => setFeedback(null), 2000);
  };

  return (
    <div className="image-artifact-view">
      <div className="image-artifact-frame">
        <img
          src={toAssetUrl(artifact.assetPath)}
          alt={artifact.title}
          className="image-artifact-img"
        />
      </div>
      <p className="image-artifact-prompt">{artifact.prompt}</p>
      <div className="image-artifact-actions">
        <span className="badge">
          {artifact.provider}
          {artifact.model ? ` · ${artifact.model}` : ''}
        </span>
        <div className="image-artifact-buttons">
          {onCopyImage ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleCopy()}>
              Copiar
            </button>
          ) : null}
          {onExportImage ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExport()}>
              Exportar PNG
            </button>
          ) : null}
          {feedback ? <span className="image-action-feedback">{feedback}</span> : null}
        </div>
      </div>
    </div>
  );
};

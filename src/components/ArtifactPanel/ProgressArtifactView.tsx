import React from 'react';
import type { ProgressArtifact } from '../../../electron/store/ArtifactStore';

export interface ProgressArtifactViewProps {
  artifact: ProgressArtifact;
}

/**
 * Displays an updatable progress Artifact with percentage bar, status, and optional steps.
 */
export const ProgressArtifactView: React.FC<ProgressArtifactViewProps> = ({ artifact }) => {
  const clamped = Math.max(0, Math.min(100, Math.round(artifact.percentage)));
  const statusLabel =
    artifact.status === 'completed'
      ? 'Concluído'
      : artifact.status === 'error'
        ? 'Erro'
        : 'Em andamento';

  return (
    <div className="artifact-progress">
      <div className="artifact-progress-header">
        <span className={`artifact-status-pill status-${artifact.status}`}>{statusLabel}</span>
        <strong>{clamped}%</strong>
      </div>

      <div
        className="artifact-progress-track"
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`artifact-progress-fill status-${artifact.status}`}
          style={{ width: `${clamped}%` }}
        />
      </div>

      {artifact.message ? <p className="artifact-progress-message">{artifact.message}</p> : null}

      {artifact.steps && artifact.steps.length > 0 ? (
        <ul className="artifact-progress-steps">
          {artifact.steps.map((step, index) => (
            <li key={`${index}-${step.label}`} className={step.done ? 'done' : ''}>
              <span>{step.done ? '✓' : '○'}</span>
              <span>{step.label}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};

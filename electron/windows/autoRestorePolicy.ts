import type { ArtifactEvent } from '../tools/ToolRouter';

export interface AutoRestoreCheckInput {
  event: ArtifactEvent;
  mainWindowVisible: boolean;
  autoOpenOnArtifact: boolean;
  computerUseActive: boolean;
}

/**
 * Determines whether an ArtifactEvent represents a rich visual/structured Artifact
 * (markdown, menu, mermaid, image, thumbnail_board, note, record) rather than
 * an ephemeral progress indicator or deletion event.
 */
export function isRichArtifactEvent(event: ArtifactEvent): boolean {
  if (event.type === 'artifact_created') {
    return event.artifact.type !== 'progress';
  }
  if (
    event.type === 'note_saved' ||
    event.type === 'record_saved' ||
    event.type === 'thumbnail_board_updated'
  ) {
    return true;
  }
  return false;
}

/**
 * Evaluates the MainWindow auto-restore rule when an ArtifactEvent occurs:
 * - Never restores if MainWindow is already visible.
 * - Never restores if autoOpenOnArtifact is disabled.
 * - Never restores if ComputerUseMode is active (MascotWindow shows badge only).
 * - Never restores for `progress` artifacts or deletion events.
 */
export function shouldAutoRestoreMainWindow({
  event,
  mainWindowVisible,
  autoOpenOnArtifact,
  computerUseActive
}: AutoRestoreCheckInput): boolean {
  if (mainWindowVisible || !autoOpenOnArtifact || computerUseActive) {
    return false;
  }

  return isRichArtifactEvent(event);
}

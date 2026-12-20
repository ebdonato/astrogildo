import React from 'react';
import type { MenuArtifact, MenuOption } from '../../../electron/store/ArtifactStore';

export interface MenuArtifactViewProps {
  artifact: MenuArtifact;
  disabled?: boolean;
  onSelectOption: (artifactId: string, option: MenuOption) => void;
}

/**
 * Renders an interactive menu Artifact whose options feed back into the active Session.
 */
export const MenuArtifactView: React.FC<MenuArtifactViewProps> = ({
  artifact,
  disabled = false,
  onSelectOption
}) => {
  return (
    <div className="artifact-menu">
      {artifact.prompt ? <p className="artifact-menu-prompt">{artifact.prompt}</p> : null}
      <div className="artifact-menu-options">
        {artifact.options.map((option) => {
          const isSelected = artifact.selectedOptionId === option.id;
          return (
            <button
              key={option.id}
              type="button"
              className={`artifact-menu-btn ${isSelected ? 'selected' : ''}`}
              disabled={disabled}
              onClick={() => onSelectOption(artifact.id, option)}
            >
              <span className="artifact-menu-label">{option.label}</span>
              {option.description ? (
                <span className="artifact-menu-desc">{option.description}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
};

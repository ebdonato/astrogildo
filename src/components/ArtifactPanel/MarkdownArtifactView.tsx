import React, { useMemo } from 'react';
import { renderSafeMarkdown } from './sanitizeMarkdown';

export interface MarkdownArtifactViewProps {
  content: string;
}

/**
 * Renders sanitized Markdown HTML without executable scripts or inline handlers.
 */
export const MarkdownArtifactView: React.FC<MarkdownArtifactViewProps> = ({ content }) => {
  const safeHtml = useMemo(() => renderSafeMarkdown(content), [content]);

  return (
    <div
      className="artifact-markdown"
      // Sanitized by DOMPurify in renderSafeMarkdown
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
};

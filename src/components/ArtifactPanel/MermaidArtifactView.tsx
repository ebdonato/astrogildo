import React, { useEffect, useId, useState } from 'react';
import mermaid from 'mermaid';
import { MERMAID_CONFIG } from './mermaidConfig';

export interface MermaidArtifactViewProps {
  code: string;
}

let mermaidInitialized = false;

function ensureMermaidInitialized(): void {
  if (!mermaidInitialized) {
    mermaid.initialize(MERMAID_CONFIG);
    mermaidInitialized = true;
  }
}

/**
 * Renders a Mermaid diagram in strict security mode (`securityLevel: 'strict'`).
 */
export const MermaidArtifactView: React.FC<MermaidArtifactViewProps> = ({ code }) => {
  const reactId = useId();
  const safeRenderId = `mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const renderDiagram = async () => {
      try {
        ensureMermaidInitialized();
        const result = await mermaid.render(safeRenderId, code);
        if (active) {
          setSvg(result.svg);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setSvg('');
          setError(err instanceof Error ? err.message : 'Erro ao renderizar diagrama Mermaid.');
        }
      }
    };
    void renderDiagram();
    return () => {
      active = false;
    };
  }, [code, safeRenderId]);

  if (error) {
    return (
      <div className="artifact-error" role="alert">
        <p>Não foi possível renderizar o diagrama Mermaid: {error}</p>
        <pre className="artifact-code-fallback">{code}</pre>
      </div>
    );
  }

  return (
    <div
      className="artifact-mermaid"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};

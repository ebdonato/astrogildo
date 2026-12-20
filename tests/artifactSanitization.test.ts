// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { MERMAID_CONFIG } from '../src/components/ArtifactPanel/mermaidConfig';
import { renderSafeMarkdown } from '../src/components/ArtifactPanel/sanitizeMarkdown';

describe('Artifact sanitization & Mermaid security', () => {
  it('renders valid Markdown safely while stripping executable scripts, event handlers, and javascript: URIs', () => {
    const maliciousMarkdown = [
      '# Título Seguro',
      '',
      'Texto com **negrito** e [link válido](https://example.com).',
      '',
      '<script>window.__xss = true; alert("xss")</script>',
      '<img src="x" onerror="alert(1)" />',
      '<a href="javascript:alert(2)">Clique aqui</a>',
      '<iframe src="https://evil.example"></iframe>',
      '<div onclick="steal()">Conteúdo</div>'
    ].join('\n');

    const html = renderSafeMarkdown(maliciousMarkdown);

    expect(html).toContain('<h1>Título Seguro</h1>');
    expect(html).toContain('<strong>negrito</strong>');
    expect(html).toContain('href="https://example.com"');

    expect(html.toLowerCase()).not.toContain('<script');
    expect(html.toLowerCase()).not.toContain('onerror');
    expect(html.toLowerCase()).not.toContain('onclick');
    expect(html.toLowerCase()).not.toContain('javascript:');
    expect(html.toLowerCase()).not.toContain('<iframe');
  });

  it('configures Mermaid with securityLevel strict', () => {
    expect(MERMAID_CONFIG.securityLevel).toBe('strict');
    expect(MERMAID_CONFIG.startOnLoad).toBe(false);
  });
});

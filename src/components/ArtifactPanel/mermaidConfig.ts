import type { MermaidConfig } from 'mermaid';

/**
 * Strict Mermaid configuration enforcing `securityLevel: 'strict'` per spec Section 10.
 */
export const MERMAID_CONFIG: MermaidConfig = {
  startOnLoad: false,
  securityLevel: 'strict',
  theme: 'dark'
};

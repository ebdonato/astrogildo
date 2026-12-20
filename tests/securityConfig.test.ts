import { describe, expect, it } from 'vitest';
import { buildCspHeader } from '../electron/security/csp';
import { getMainWindowWebPreferences } from '../electron/security/windowConfig';

describe('Electron security configuration', () => {
  it('enforces contextIsolation, sandbox, and disables nodeIntegration', () => {
    const prefs = getMainWindowWebPreferences('C:\\app\\preload.cjs');

    expect(prefs.contextIsolation).toBe(true);
    expect(prefs.nodeIntegration).toBe(false);
    expect(prefs.sandbox).toBe(true);
    expect(prefs.webSecurity).toBe(true);
    expect(prefs.preload).toBe('C:\\app\\preload.cjs');
  });

  it('builds a restrictive production CSP without unsafe-inline scripts or eval', () => {
    const csp = buildCspHeader(false);

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");

    const scriptDirective = csp
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('script-src'));
    expect(scriptDirective).toBe("script-src 'self'");
  });
});

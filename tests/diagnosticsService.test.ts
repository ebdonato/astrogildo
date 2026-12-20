import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  DiagnosticsService,
  MIC_PRIVACY_SETTINGS_URI
} from '../electron/diagnostics/DiagnosticsService';
import {
  detectUacPrivilege,
  parseUacElevationOutput
} from '../electron/diagnostics/uacDetector';
import { SecretsManager } from '../electron/store/SecretsManager';

describe('UAC / UIPI elevation detector', () => {
  it('parses PowerShell WindowsPrincipal administrator output', () => {
    expect(parseUacElevationOutput('True\r\n')).toBe('administrator');
    expect(parseUacElevationOutput('true')).toBe('administrator');
    expect(parseUacElevationOutput('False\r\n')).toBe('standard');
    expect(parseUacElevationOutput(' false ')).toBe('standard');
    expect(parseUacElevationOutput('unexpected-output')).toBe('unknown');
    expect(parseUacElevationOutput('')).toBe('unknown');
  });

  it('detects standard user and explains UIPI ElevatedWindowBlock impact', async () => {
    const result = await detectUacPrivilege({
      platform: 'win32',
      execCheck: async () => 'False\r\n'
    });

    expect(result.level).toBe('standard');
    expect(result.label).toBe('Usuário Padrão');
    expect(result.uipiImpact).toContain('ElevatedWindowBlock');
  });

  it('detects administrator privilege on Windows', async () => {
    const result = await detectUacPrivilege({
      platform: 'win32',
      execCheck: async () => 'True\r\n'
    });

    expect(result.level).toBe('administrator');
    expect(result.label).toBe('Administrador');
    expect(result.uipiImpact).toContain('UIPI');
  });

  it('returns unknown gracefully when command fails', async () => {
    const result = await detectUacPrivilege({
      platform: 'win32',
      execCheck: async () => {
        throw new Error('PowerShell unavailable');
      }
    });

    expect(result.level).toBe('unknown');
  });
});

describe('DiagnosticsService', () => {
  let tempDir: string;
  let envPath: string;
  let secretsManager: SecretsManager;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-diag-'));
    envPath = path.join(tempDir, '.env.local');
    secretsManager = new SecretsManager(envPath);
    await secretsManager.reload();
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('aggregates all 5 EnvironmentDiagnostic checks and flags missing voice key as critical', async () => {
    const service = new DiagnosticsService({
      secretsManager,
      detectUac: async () => ({
        level: 'standard',
        label: 'Usuário Padrão',
        uipiImpact: 'Restrição UIPI ativa (ElevatedWindowBlock).'
      }),
      getMicAccessStatus: () => 'granted',
      openExternal: async () => {}
    });

    const report = await service.run();

    expect(report.microphone.status).toBe('granted');
    expect(report.uac.level).toBe('standard');
    expect(report.secrets).toEqual({
      openai: false,
      gemini: false,
      exa: false,
      brave: false
    });
    expect(report.globalHotkey.status).toBe('pending');
    expect(report.computerUseWorker.status).toBe('pending');
    expect(report.criticalIssues.map((i) => i.id)).toContain('missing_voice_key');
  });

  it('reflects reloaded .env.local keys without exposing raw secret values', async () => {
    const secret = 'sk-secret-diagnostics-never-expose';
    await fs.writeFile(envPath, `OPENAI_API_KEY=${secret}\nBRAVE_API_KEY=brv-123\n`, 'utf8');
    await secretsManager.reload();

    const service = new DiagnosticsService({
      secretsManager,
      detectUac: async () => ({
        level: 'administrator',
        label: 'Administrador',
        uipiImpact: 'UIPI permitido.'
      }),
      getMicAccessStatus: () => 'granted',
      openExternal: async () => {}
    });

    const report = await service.run();

    expect(report.secrets).toEqual({
      openai: true,
      gemini: false,
      exa: false,
      brave: true
    });
    expect(report.criticalIssues).toEqual([]);
    expect(JSON.stringify(report)).not.toContain(secret);
    expect(JSON.stringify(report)).not.toContain('brv-123');
  });

  it('merges renderer microphone devices and flags denied microphone as critical', async () => {
    const service = new DiagnosticsService({
      secretsManager,
      detectUac: async () => ({
        level: 'standard',
        label: 'Usuário Padrão',
        uipiImpact: 'UIPI'
      }),
      getMicAccessStatus: () => 'denied',
      openExternal: async () => {}
    });

    const report = await service.run({
      devices: [{ deviceId: 'mic-1', label: 'Headset Astro' }]
    });

    expect(report.microphone.status).toBe('denied');
    expect(report.microphone.devices).toEqual([{ deviceId: 'mic-1', label: 'Headset Astro' }]);
    expect(report.criticalIssues.map((i) => i.id)).toContain('microphone_denied');
  });

  it('uses injected hotkey and computer-use worker status slots when wired', async () => {
    const service = new DiagnosticsService({
      secretsManager,
      detectUac: async () => ({
        level: 'standard',
        label: 'Usuário Padrão',
        uipiImpact: 'UIPI'
      }),
      getMicAccessStatus: () => 'granted',
      getGlobalHotkeyStatus: () => ({
        status: 'fallback',
        engine: 'globalShortcut',
        message: 'Fallback ativo: apenas Toggle disponível.'
      }),
      testComputerUseWorker: async () => ({
        status: 'ready',
        message: 'Worker PowerShell/.NET UIA operacional.'
      }),
      openExternal: async () => {}
    });

    const report = await service.run();
    expect(report.globalHotkey).toEqual({
      status: 'fallback',
      engine: 'globalShortcut',
      message: 'Fallback ativo: apenas Toggle disponível.'
    });
    expect(report.computerUseWorker).toEqual({
      status: 'ready',
      message: 'Worker PowerShell/.NET UIA operacional.'
    });
  });

  it('opens ms-settings:privacy-microphone via openMicSettings', async () => {
    const openExternal = vi.fn(async () => {});
    const service = new DiagnosticsService({
      secretsManager,
      openExternal
    });

    const res = await service.openMicSettings();
    expect(res).toEqual({ ok: true });
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(openExternal).toHaveBeenCalledWith(MIC_PRIVACY_SETTINGS_URI);
  });
});

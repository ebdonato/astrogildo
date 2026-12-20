import React, { useCallback, useEffect, useState } from 'react';
import type {
  DiagnosticsClientContext,
  EnvironmentDiagnosticReport,
  MicrophonePermissionStatus
} from '../electron/diagnostics/DiagnosticsService';
import type { AppSettings, AppSettingsPatch } from '../electron/store/settingsSchema';
import type { SecretsStatus } from '../electron/store/SecretsManager';
import { Avatar } from './components/Avatar/Avatar';
import { SettingsModal, type SettingsTab } from './components/Settings/SettingsModal';

async function collectMicrophoneContext(): Promise<DiagnosticsClientContext> {
  const context: DiagnosticsClientContext = {};

  if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
    try {
      const perm = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      const mapped: Record<PermissionState, MicrophonePermissionStatus> = {
        granted: 'granted',
        denied: 'denied',
        prompt: 'not-determined'
      };
      context.microphonePermission = mapped[perm.state];
    } catch {
      // Ignore unsupported permission query in older Chromium/Electron contexts
    }
  }

  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
    try {
      const allDevices = await navigator.mediaDevices.enumerateDevices();
      context.devices = allDevices
        .filter((d) => d.kind === 'audioinput')
        .map((d, index) => ({
          deviceId: d.deviceId || `audioinput-${index}`,
          label: d.label || `Microfone ${index + 1}`
        }));
    } catch {
      // Ignore enumeration errors when mediaDevices is unavailable
    }
  }

  return context;
}

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [secretsStatus, setSecretsStatus] = useState<SecretsStatus>({
    openai: false,
    gemini: false,
    exa: false,
    brave: false
  });
  const [diagnostics, setDiagnostics] = useState<EnvironmentDiagnosticReport | null>(null);
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');

  const runDiagnostics = useCallback(async () => {
    if (!window.astrogildo) {
      return;
    }
    setDiagnosticsLoading(true);
    try {
      const clientContext = await collectMicrophoneContext();
      const report = await window.astrogildo.diagnostics.run(clientContext);
      setDiagnostics(report);
      setSecretsStatus(report.secrets);
    } finally {
      setDiagnosticsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const loadInitialState = async () => {
      if (!window.astrogildo) {
        return;
      }
      const clientContext = await collectMicrophoneContext();
      const [loadedSettings, loadedSecrets, diagReport] = await Promise.all([
        window.astrogildo.settings.get(),
        window.astrogildo.secrets.status(),
        window.astrogildo.diagnostics.run(clientContext)
      ]);
      if (active) {
        setSettings(loadedSettings);
        setSecretsStatus(loadedSecrets);
        setDiagnostics(diagReport);
      }
    };
    void loadInitialState();
    return () => {
      active = false;
    };
  }, []);

  const handleSaveSettings = async (patch: AppSettingsPatch) => {
    if (!window.astrogildo) {
      return;
    }
    const updated = await window.astrogildo.settings.update(patch);
    setSettings(updated);
  };

  const handleReloadSecrets = async () => {
    if (!window.astrogildo) {
      return;
    }
    const refreshed = await window.astrogildo.secrets.reload();
    setSecretsStatus(refreshed);
    await runDiagnostics();
  };

  const handleOpenMicSettings = async () => {
    if (!window.astrogildo) {
      return;
    }
    await window.astrogildo.diagnostics.openMicSettings();
  };

  const openSettings = (tab: SettingsTab = 'general') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const hasAnyVoiceKey = secretsStatus.openai || secretsStatus.gemini;
  const criticalIssues = diagnostics?.criticalIssues ?? [];

  return (
    <div className="main-window">
      <header className="topbar">
        <div className="brand">
          <span className="brand-title">Astrogildo</span>
          <span className="badge">
            <span className={`badge-dot ${hasAnyVoiceKey ? 'ok' : 'missing'}`} />
            {hasAnyVoiceKey ? 'Chave de voz configurada' : 'Sem chave em .env.local'}
          </span>
        </div>

        <div className="topbar-actions">
          <button type="button" className="btn" onClick={() => openSettings('diagnostics')}>
            Diagnóstico
          </button>
          <button type="button" className="btn" onClick={() => openSettings('general')}>
            Configurações
          </button>
        </div>
      </header>

      {criticalIssues.length > 0 ? (
        <div className="alert-banner" role="alert">
          <div className="alert-banner-content">
            <strong>Pendência crítica no EnvironmentDiagnostic:</strong>{' '}
            <span>{criticalIssues[0].title} — {criticalIssues[0].message}</span>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => openSettings('diagnostics')}
          >
            Abrir EnvironmentDiagnostic
          </button>
        </div>
      ) : null}

      <main className="workspace">
        <section className="stage">
          <Avatar state="idle" />
          <p className="stage-caption">
            {hasAnyVoiceKey
              ? 'Astrogildo pronto em repouso. Configure seus provedores ou atalhos em Configurações.'
              : 'Nenhuma chave de API configurada em .env.local. Abra Configurações para verificar o status.'}
          </p>
        </section>

        <aside className="artifact-panel-placeholder" aria-label="ArtifactPanel">
          <h2 className="panel-heading">ArtifactPanel</h2>
          <div className="status-card">
            <div className="status-row">
              <span>Provedor de Voz</span>
              <strong>{settings?.providers.voice ?? 'openai'}</strong>
            </div>
            <div className="status-row">
              <span>Provedor de Imagem</span>
              <strong>{settings?.providers.image ?? 'openai'}</strong>
            </div>
            <div className="status-row">
              <span>Busca Web</span>
              <strong>{settings?.providers.search ?? 'disabled'}</strong>
            </div>
            <div className="status-row">
              <span>Push-to-Talk</span>
              <strong>{settings?.hotkeys.pushToTalk ?? 'F9'}</strong>
            </div>
          </div>
        </aside>
      </main>

      {settingsOpen && settings ? (
        <SettingsModal
          settings={settings}
          secretsStatus={secretsStatus}
          diagnostics={diagnostics}
          diagnosticsLoading={diagnosticsLoading}
          initialTab={settingsTab}
          onSave={handleSaveSettings}
          onReloadSecrets={handleReloadSecrets}
          onRunDiagnostics={runDiagnostics}
          onOpenMicSettings={handleOpenMicSettings}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
    </div>
  );
};

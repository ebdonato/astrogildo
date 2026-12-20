import React from 'react';
import type { EnvironmentDiagnosticReport } from '../../../electron/diagnostics/DiagnosticsService';
import type { SecretsStatus } from '../../../electron/store/SecretsManager';

export interface EnvironmentDiagnosticPanelProps {
  report: EnvironmentDiagnosticReport | null;
  secretsStatus: SecretsStatus;
  loading: boolean;
  onRunDiagnostics: () => Promise<void>;
  onTestWorker?: () => Promise<void>;
  onOpenMicSettings: () => Promise<void>;
  onReloadSecrets: () => Promise<void>;
}

const SECRET_LABELS: Array<{ key: keyof SecretsStatus; label: string; envVar: string }> = [
  { key: 'openai', label: 'OpenAI', envVar: 'OPENAI_API_KEY' },
  { key: 'gemini', label: 'Gemini', envVar: 'GEMINI_API_KEY' },
  { key: 'exa', label: 'Exa Search', envVar: 'EXA_API_KEY' },
  { key: 'brave', label: 'Brave Search', envVar: 'BRAVE_API_KEY' }
];

function getMicDotClass(status: string | undefined): string {
  if (status === 'granted') return 'ok';
  if (status === 'denied' || status === 'restricted') return 'danger';
  return 'missing';
}

function getUacDotClass(level: string | undefined): string {
  if (level === 'administrator') return 'ok';
  if (level === 'standard') return 'missing';
  return 'missing';
}

export const EnvironmentDiagnosticPanel: React.FC<EnvironmentDiagnosticPanelProps> = ({
  report,
  secretsStatus,
  loading,
  onRunDiagnostics,
  onTestWorker,
  onOpenMicSettings,
  onReloadSecrets
}) => {
  const effectiveSecrets = report?.secrets ?? secretsStatus;

  return (
    <div className="diagnostics-panel" aria-label="EnvironmentDiagnostic">
      <div className="status-row">
        <div>
          <h3 className="panel-heading">EnvironmentDiagnostic (Windows)</h3>
          {report?.checkedAt ? (
            <small className="diag-timestamp">
              Última verificação: {new Date(report.checkedAt).toLocaleTimeString()}
            </small>
          ) : null}
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void onRunDiagnostics()}
          disabled={loading}
        >
          {loading ? 'Verificando...' : 'Executar Diagnóstico'}
        </button>
      </div>

      {/* 1. Microfone */}
      <div className="status-card">
        <div className="status-row">
          <strong>1. Microfone</strong>
          <span className="badge">
            <span className={`badge-dot ${getMicDotClass(report?.microphone.status)}`} />
            {report?.microphone.status ?? 'unknown'}
          </span>
        </div>
        <p className="diag-description">
          {report?.microphone.message ?? 'Clique em "Executar Diagnóstico" para verificar o microfone.'}
        </p>
        {report && report.microphone.devices.length > 0 ? (
          <ul className="diag-device-list">
            {report.microphone.devices.map((dev) => (
              <li key={dev.deviceId}>{dev.label || dev.deviceId}</li>
            ))}
          </ul>
        ) : null}
        <div className="diag-actions">
          <button type="button" className="btn" onClick={() => void onOpenMicSettings()}>
            Abrir Privacidade do Microfone
          </button>
        </div>
      </div>

      {/* 2. Privilégios UAC / UIPI */}
      <div className="status-card">
        <div className="status-row">
          <strong>2. Privilégios (UAC / UIPI)</strong>
          <span className="badge">
            <span className={`badge-dot ${getUacDotClass(report?.uac.level)}`} />
            {report?.uac.label ?? 'Verificando...'}
          </span>
        </div>
        <p className="diag-description">
          {report?.uac.uipiImpact ??
            'Verifica se o processo roda como Usuário Padrão ou Administrador e o impacto do UIPI (ElevatedWindowBlock).'}
        </p>
      </div>

      {/* 3. Atalho Global */}
      <div className="status-card">
        <div className="status-row">
          <strong>3. Atalho Global (Push-to-Talk)</strong>
          <span className="badge">
            <span
              className={`badge-dot ${
                report?.globalHotkey.status === 'ready' ? 'ok' : 'missing'
              }`}
            />
            {report?.globalHotkey.engine ?? 'uninitialized'}
          </span>
        </div>
        <p className="diag-description">
          {report?.globalHotkey.message ??
            'Slot reservado para o HotkeyManager (uiohook-napi / fallback globalShortcut).'}
        </p>
      </div>

      {/* 4. Worker Computer-Use */}
      <div className="status-card">
        <div className="status-row">
          <strong>4. Worker ComputerUseMode</strong>
          <span className="badge">
            <span
              className={`badge-dot ${
                report?.computerUseWorker.status === 'ready'
                  ? 'ok'
                  : report?.computerUseWorker.status === 'error'
                    ? 'danger'
                    : 'missing'
              }`}
            />
            {report?.computerUseWorker.status ?? 'pending'}
          </span>
        </div>
        <p className="diag-description">
          {report?.computerUseWorker.message ??
            'Slot reservado para o worker PowerShell + .NET UIAutomationClient.'}
        </p>
        <div className="diag-actions">
          <button
            type="button"
            className="btn"
            onClick={() => void (onTestWorker ? onTestWorker() : onRunDiagnostics())}
            disabled={loading}
          >
            Testar Worker
          </button>
        </div>
      </div>

      {/* 5. Chaves de API (.env.local) */}
      <div className="status-card">
        <div className="status-row">
          <strong>5. Chaves de API (.env.local)</strong>
          <button type="button" className="btn" onClick={() => void onReloadSecrets()}>
            Recarregar .env.local
          </button>
        </div>
        {SECRET_LABELS.map(({ key, label, envVar }) => {
          const configured = effectiveSecrets[key];
          return (
            <div className="status-row" key={key}>
              <span>
                {label} <small style={{ color: 'var(--text-secondary)' }}>({envVar})</small>
              </span>
              <span className="badge">
                <span className={`badge-dot ${configured ? 'ok' : 'missing'}`} />
                {configured ? 'Configurada' : 'Ausente'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

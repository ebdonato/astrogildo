import React, { useState } from 'react';
import type { EnvironmentDiagnosticReport } from '../../../electron/diagnostics/DiagnosticsService';
import type {
  Personality,
  SavePersonalityInput
} from '../../../electron/personalities/PersonalityManager';
import type { AppSettings, AppSettingsPatch } from '../../../electron/store/settingsSchema';
import type { SecretsStatus } from '../../../electron/store/SecretsManager';
import { EnvironmentDiagnosticPanel } from './EnvironmentDiagnosticPanel';
import {
  getImageProviderOptions,
  getSearchProviderOptions,
  getVoiceProviderOptions
} from './providerOptions';
import { PersonalitiesTab } from './PersonalitiesTab';

export type SettingsTab = 'general' | 'personalities' | 'diagnostics';

export interface SettingsModalProps {
  settings: AppSettings;
  secretsStatus: SecretsStatus;
  diagnostics: EnvironmentDiagnosticReport | null;
  diagnosticsLoading: boolean;
  personalities: Personality[];
  initialTab?: SettingsTab;
  onSave: (patch: AppSettingsPatch) => Promise<void>;
  onSelectPersonality: (slug: string) => Promise<void>;
  onSavePersonality: (input: SavePersonalityInput) => Promise<Personality>;
  onDeletePersonality: (slug: string) => Promise<void>;
  onRefreshPersonalities: () => Promise<void>;
  onReloadSecrets: () => Promise<void>;
  onRunDiagnostics: () => Promise<void>;
  onTestWorker?: () => Promise<void>;
  onOpenMicSettings: () => Promise<void>;
  onClose: () => void;
}

const SECRET_LABELS: Array<{ key: keyof SecretsStatus; label: string; envVar: string }> = [
  { key: 'openai', label: 'OpenAI', envVar: 'OPENAI_API_KEY' },
  { key: 'gemini', label: 'Gemini', envVar: 'GEMINI_API_KEY' },
  { key: 'exa', label: 'Exa Search', envVar: 'EXA_API_KEY' },
  { key: 'brave', label: 'Brave Search', envVar: 'BRAVE_API_KEY' }
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  secretsStatus,
  diagnostics,
  diagnosticsLoading,
  personalities,
  initialTab = 'general',
  onSave,
  onSelectPersonality,
  onSavePersonality,
  onDeletePersonality,
  onRefreshPersonalities,
  onReloadSecrets,
  onRunDiagnostics,
  onTestWorker,
  onOpenMicSettings,
  onClose
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [voiceProvider, setVoiceProvider] = useState(settings.providers.voice);
  const [imageProvider, setImageProvider] = useState(settings.providers.image);
  const [searchProvider, setSearchProvider] = useState(settings.providers.search);
  const [openaiRealtimeModel, setOpenaiRealtimeModel] = useState(
    settings.models.openaiRealtime ?? ''
  );
  const [openaiImageModel, setOpenaiImageModel] = useState(settings.models.openaiImage ?? '');
  const [geminiLiveModel, setGeminiLiveModel] = useState(settings.models.geminiLive ?? '');
  const [geminiImageModel, setGeminiImageModel] = useState(settings.models.geminiImage ?? '');
  const [pushToTalk, setPushToTalk] = useState(settings.hotkeys.pushToTalk);
  const [toggleVoice, setToggleVoice] = useState(settings.hotkeys.toggleVoice);
  const [killSwitch, setKillSwitch] = useState(settings.hotkeys.killSwitch);
  const [voiceInputMode, setVoiceInputMode] = useState(settings.voiceInputMode);
  const [autoOpenOnArtifact, setAutoOpenOnArtifact] = useState(settings.autoOpenOnArtifact);
  const [sessionRetentionCount, setSessionRetentionCount] = useState(
    settings.sessionRetentionCount
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const voiceOptions = getVoiceProviderOptions(secretsStatus);
  const imageOptions = getImageProviderOptions(secretsStatus);
  const searchOptions = getSearchProviderOptions(secretsStatus);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({
        providers: {
          voice: voiceProvider,
          image: imageProvider,
          search: searchProvider
        },
        models: {
          openaiRealtime: openaiRealtimeModel.trim() || undefined,
          openaiImage: openaiImageModel.trim() || undefined,
          geminiLive: geminiLiveModel.trim() || undefined,
          geminiImage: geminiImageModel.trim() || undefined
        },
        hotkeys: {
          pushToTalk,
          toggleVoice,
          killSwitch
        },
        voiceInputMode,
        autoOpenOnArtifact,
        sessionRetentionCount: Math.max(
          1,
          Math.min(500, Math.round(Number(sessionRetentionCount) || 50))
        )
      });
      onClose();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Configurações">
      <form className="modal-card" onSubmit={handleSubmit}>
        <div className="modal-header">
          <h2 className="modal-title">Configurações</h2>
          <button type="button" className="btn" onClick={onClose}>
            Fechar
          </button>
        </div>

        <div className="settings-tabs" role="tablist" aria-label="Seções de Configurações">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'general'}
            className={`tab-btn ${activeTab === 'general' ? 'active' : ''}`}
            onClick={() => setActiveTab('general')}
          >
            Provedores &amp; Atalhos
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'personalities'}
            className={`tab-btn ${activeTab === 'personalities' ? 'active' : ''}`}
            onClick={() => setActiveTab('personalities')}
          >
            Personalities
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'diagnostics'}
            className={`tab-btn ${activeTab === 'diagnostics' ? 'active' : ''}`}
            onClick={() => setActiveTab('diagnostics')}
          >
            EnvironmentDiagnostic
            {diagnostics && diagnostics.criticalIssues.length > 0 ? (
              <span className="badge-dot danger" aria-label="Pendência crítica" />
            ) : null}
          </button>
        </div>

        {activeTab === 'diagnostics' ? (
          <EnvironmentDiagnosticPanel
            report={diagnostics}
            secretsStatus={secretsStatus}
            loading={diagnosticsLoading}
            onRunDiagnostics={onRunDiagnostics}
            onTestWorker={onTestWorker}
            onOpenMicSettings={onOpenMicSettings}
            onReloadSecrets={onReloadSecrets}
          />
        ) : activeTab === 'personalities' ? (
          <PersonalitiesTab
            personalities={personalities}
            activeSlug={settings.personality}
            onSelectPersonality={onSelectPersonality}
            onSavePersonality={onSavePersonality}
            onDeletePersonality={onDeletePersonality}
            onRefresh={onRefreshPersonalities}
          />
        ) : (
          <>

        <section className="settings-section">
          <div className="status-row">
            <h3 className="panel-heading">Chaves de API (.env.local)</h3>
            <button type="button" className="btn" onClick={() => void onReloadSecrets()}>
              Recarregar .env.local
            </button>
          </div>
          <div className="status-card">
            {SECRET_LABELS.map(({ key, label, envVar }) => {
              const configured = secretsStatus[key];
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
        </section>

        <section className="settings-section">
          <h3 className="panel-heading">Provedores Ativos</h3>
          <div className="settings-grid">
            <label className="field">
              <span className="field-label">Voz em Tempo Real</span>
              <select
                className="select"
                value={voiceProvider}
                onChange={(e) => setVoiceProvider(e.target.value as typeof voiceProvider)}
              >
                {voiceOptions.map((opt) => (
                  <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {!secretsStatus[voiceProvider] ? (
                <small style={{ color: 'var(--warning)' }}>
                  Chave ausente em .env.local para este provedor.
                </small>
              ) : null}
            </label>

            <label className="field">
              <span className="field-label">Geração / Edição de Imagens</span>
              <select
                className="select"
                value={imageProvider}
                onChange={(e) => setImageProvider(e.target.value as typeof imageProvider)}
              >
                {imageOptions.map((opt) => (
                  <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span className="field-label">Busca Web</span>
              <select
                className="select"
                value={searchProvider}
                onChange={(e) => setSearchProvider(e.target.value as typeof searchProvider)}
              >
                {searchOptions.map((opt) => (
                  <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span className="field-label">Modo de Entrada de Voz</span>
              <select
                className="select"
                value={voiceInputMode}
                onChange={(e) => setVoiceInputMode(e.target.value as typeof voiceInputMode)}
              >
                <option value="push_to_talk">Push-to-Talk</option>
                <option value="toggle">Toggle</option>
              </select>
            </label>
          </div>
        </section>

        <section className="settings-section">
          <h3 className="panel-heading">Sobrescrita de Modelos (Opcional)</h3>
          <div className="settings-grid">
            <label className="field">
              <span className="field-label">OPENAI_REALTIME_MODEL</span>
              <input
                className="input"
                value={openaiRealtimeModel}
                onChange={(e) => setOpenaiRealtimeModel(e.target.value)}
                placeholder="Padrão do registro"
              />
            </label>
            <label className="field">
              <span className="field-label">OPENAI_IMAGE_MODEL</span>
              <input
                className="input"
                value={openaiImageModel}
                onChange={(e) => setOpenaiImageModel(e.target.value)}
                placeholder="Padrão do registro"
              />
            </label>
            <label className="field">
              <span className="field-label">GEMINI_LIVE_MODEL</span>
              <input
                className="input"
                value={geminiLiveModel}
                onChange={(e) => setGeminiLiveModel(e.target.value)}
                placeholder="Padrão do registro"
              />
            </label>
            <label className="field">
              <span className="field-label">GEMINI_IMAGE_MODEL</span>
              <input
                className="input"
                value={geminiImageModel}
                onChange={(e) => setGeminiImageModel(e.target.value)}
                placeholder="Padrão do registro"
              />
            </label>
          </div>
        </section>

        <section className="settings-section">
          <h3 className="panel-heading">Atalhos Globais & Janela</h3>
          {diagnostics?.globalHotkey.status === 'fallback' ? (
            <p className="diag-description" role="status">
              Modo degradado ativo ({diagnostics.globalHotkey.engine}): apenas o atalho de Toggle
              funciona globalmente sem uiohook-napi.
            </p>
          ) : null}
          <div className="settings-grid">
            <label className="field">
              <span className="field-label">Push-to-Talk</span>
              <input
                className="input"
                value={pushToTalk}
                onChange={(e) => setPushToTalk(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span className="field-label">Toggle Voz</span>
              <input
                className="input"
                value={toggleVoice}
                onChange={(e) => setToggleVoice(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span className="field-label">KillSwitch (Computer-Use)</span>
              <input
                className="input"
                value={killSwitch}
                onChange={(e) => setKillSwitch(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span className="field-label">Retenção de Sessões (1–500)</span>
              <input
                type="number"
                min={1}
                max={500}
                step={1}
                className="input"
                value={sessionRetentionCount}
                onChange={(e) => setSessionRetentionCount(Number(e.target.value))}
                required
              />
            </label>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={autoOpenOnArtifact}
              onChange={(e) => setAutoOpenOnArtifact(e.target.checked)}
            />
            <span>Restaurar MainWindow automaticamente ao gerar novo Artifact</span>
          </label>
        </section>
          </>
        )}

        {saveError ? (
          <div className="alert-banner" role="alert">
            <span className="alert-banner-content">{saveError}</span>
          </div>
        ) : null}

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-danger"
            style={{ marginRight: 'auto' }}
            onClick={() => void window.astrogildo?.app.quit()}
          >
            Sair do Astrogildo
          </button>
          <button type="button" className="btn" onClick={onClose}>
            {activeTab === 'general' ? 'Cancelar' : 'Fechar'}
          </button>
          {activeTab === 'general' ? (
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar Configurações'}
            </button>
          ) : null}
        </div>
      </form>
    </div>
  );
};

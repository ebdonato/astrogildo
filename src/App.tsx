import React, { useEffect, useState } from 'react';
import type { AppSettings, AppSettingsPatch } from '../electron/store/settingsSchema';
import type { SecretsStatus } from '../electron/store/SecretsManager';
import { Avatar } from './components/Avatar/Avatar';
import { SettingsModal } from './components/Settings/SettingsModal';

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [secretsStatus, setSecretsStatus] = useState<SecretsStatus>({
    openai: false,
    gemini: false,
    exa: false,
    brave: false
  });
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const loadInitialState = async () => {
      if (!window.astrogildo) {
        return;
      }
      const [loadedSettings, loadedSecrets] = await Promise.all([
        window.astrogildo.settings.get(),
        window.astrogildo.secrets.status()
      ]);
      if (active) {
        setSettings(loadedSettings);
        setSecretsStatus(loadedSecrets);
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
  };

  const hasAnyVoiceKey = secretsStatus.openai || secretsStatus.gemini;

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

        <button type="button" className="btn" onClick={() => setSettingsOpen(true)}>
          Configurações
        </button>
      </header>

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
          onSave={handleSaveSettings}
          onReloadSecrets={handleReloadSecrets}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import type { SessionRuntimeState } from '../electron/realtime/RealtimeOrchestrator';
import type { AppSettings, AppSettingsPatch } from '../electron/store/settingsSchema';
import type { SecretsStatus } from '../electron/store/SecretsManager';
import { AudioEngine } from './audio/AudioEngine';
import { Avatar, type AvatarState } from './components/Avatar/Avatar';
import { SettingsModal } from './components/Settings/SettingsModal';

const INITIAL_SESSION_STATE: SessionRuntimeState = {
  active: false,
  muted: false,
  voiceInputMode: 'push_to_talk',
  avatarState: 'idle',
  errorMessage: null,
  streamingAssistantText: '',
  session: null
};

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [secretsStatus, setSecretsStatus] = useState<SecretsStatus>({
    openai: false,
    gemini: false,
    exa: false,
    brave: false
  });
  const [sessionState, setSessionState] = useState<SessionRuntimeState>(INITIAL_SESSION_STATE);
  const [inputRms, setInputRms] = useState(0);
  const [outputRms, setOutputRms] = useState(0);
  const [textDraft, setTextDraft] = useState('');
  const [sessionBusy, setSessionBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const audioEngineRef = useRef<AudioEngine | null>(null);

  useEffect(() => {
    let active = true;
    const loadInitialState = async () => {
      if (!window.astrogildo) {
        return;
      }
      const [loadedSettings, loadedSecrets, loadedSession] = await Promise.all([
        window.astrogildo.settings.get(),
        window.astrogildo.secrets.status(),
        window.astrogildo.session.getState()
      ]);
      if (active) {
        setSettings(loadedSettings);
        setSecretsStatus(loadedSecrets);
        setSessionState(loadedSession);
      }
    };
    void loadInitialState();

    const unsubState = window.astrogildo?.session.onStateSync((next) => {
      setSessionState(next);
    });
    const unsubAvatar = window.astrogildo?.session.onAvatarState((avatarState: AvatarState) => {
      setSessionState((prev) => ({ ...prev, avatarState }));
    });

    return () => {
      active = false;
      unsubState?.();
      unsubAvatar?.();
      void audioEngineRef.current?.stop();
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

  const handleToggleSession = async () => {
    if (!window.astrogildo || sessionBusy) {
      return;
    }
    setSessionBusy(true);
    setLocalError(null);
    try {
      if (sessionState.active) {
        await audioEngineRef.current?.stop();
        audioEngineRef.current = null;
        setInputRms(0);
        setOutputRms(0);
        const stopped = await window.astrogildo.session.stop();
        setSessionState(stopped);
      } else {
        const started = await window.astrogildo.session.start();
        setSessionState(started);

        const engine = new AudioEngine();
        audioEngineRef.current = engine;
        await engine.start((port) => window.astrogildo.audio.connectPort(port), {
          onInputRms: (rms) => setInputRms(rms),
          onOutputRms: (rms) => setOutputRms(rms)
        });
        engine.setMuted(started.muted);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      setLocalError(msg);
      await audioEngineRef.current?.stop();
      audioEngineRef.current = null;
    } finally {
      setSessionBusy(false);
    }
  };

  const handleToggleMute = async () => {
    if (!window.astrogildo) {
      return;
    }
    const nextMuted = !sessionState.muted;
    audioEngineRef.current?.setMuted(nextMuted);
    const updated = await window.astrogildo.voice.setMuted(nextMuted);
    setSessionState(updated);
  };

  const handleSendText = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = textDraft.trim();
    if (!trimmed || !window.astrogildo || !sessionState.active) {
      return;
    }
    setTextDraft('');
    setLocalError(null);
    try {
      const updated = await window.astrogildo.session.sendText(trimmed);
      setSessionState(updated);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  };

  const hasAnyVoiceKey = secretsStatus.openai || secretsStatus.gemini;
  const activeRms =
    sessionState.avatarState === 'speaking'
      ? outputRms
      : sessionState.avatarState === 'listening'
        ? inputRms
        : 0;
  const effectiveError = localError ?? sessionState.errorMessage;
  const messages = sessionState.session?.messages ?? [];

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
          <button
            type="button"
            className={`btn ${sessionState.active ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => void handleToggleSession()}
            disabled={sessionBusy}
          >
            {sessionState.active ? 'Encerrar Sessão' : 'Iniciar Sessão'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void handleToggleMute()}
            disabled={!sessionState.active}
          >
            {sessionState.muted ? 'Desmutar' : 'Mutar'}
          </button>
          <button type="button" className="btn" onClick={() => setSettingsOpen(true)}>
            Configurações
          </button>
        </div>
      </header>

      <main className="workspace">
        <section className="stage">
          <Avatar
            state={effectiveError && !sessionState.active ? 'error' : sessionState.avatarState}
            rms={activeRms}
            errorMessage={effectiveError}
          />

          <p className="stage-caption">
            {effectiveError
              ? effectiveError
              : sessionState.active
                ? `Session ativa (${sessionState.voiceInputMode === 'toggle' ? 'Toggle VAD' : 'Push-to-Talk'}).`
                : hasAnyVoiceKey
                  ? 'Clique em "Iniciar Sessão" para conversar por voz ou texto.'
                  : 'Nenhuma chave de API configurada em .env.local. Abra Configurações para verificar o status.'}
          </p>

          <form className="session-text-form" onSubmit={(e) => void handleSendText(e)}>
            <input
              type="text"
              className="input session-text-input"
              placeholder={
                sessionState.active
                  ? 'Digite uma mensagem na Session ativa...'
                  : 'Inicie uma Session para enviar texto...'
              }
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              disabled={!sessionState.active}
              aria-label="Mensagem de texto da Session"
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!sessionState.active || textDraft.trim().length === 0}
            >
              Enviar
            </button>
          </form>
        </section>

        <aside className="artifact-panel-placeholder" aria-label="Session e ArtifactPanel">
          <h2 className="panel-heading">Histórico da Session</h2>
          <div className="transcript-list">
            {messages.length === 0 && !sessionState.streamingAssistantText ? (
              <p className="transcript-empty">Nenhuma mensagem registrada nesta Session.</p>
            ) : (
              <>
                {messages.map((msg) => (
                  <div key={msg.id} className={`transcript-item transcript-${msg.role}`}>
                    <div className="transcript-meta">
                      <span>{msg.role === 'user' ? 'Você' : 'Astrogildo'}</span>
                      <span>{msg.modality === 'voice' ? 'voz' : 'texto'}</span>
                    </div>
                    <div className="transcript-body">{msg.text}</div>
                  </div>
                ))}
                {sessionState.streamingAssistantText ? (
                  <div className="transcript-item transcript-assistant">
                    <div className="transcript-meta">
                      <span>Astrogildo</span>
                      <span>ao vivo</span>
                    </div>
                    <div className="transcript-body">{sessionState.streamingAssistantText}</div>
                  </div>
                ) : null}
              </>
            )}
          </div>

          <h2 className="panel-heading">Status</h2>
          <div className="status-card">
            <div className="status-row">
              <span>Provedor de Voz</span>
              <strong>{settings?.providers.voice ?? 'openai'}</strong>
            </div>
            <div className="status-row">
              <span>Modo de Voz</span>
              <strong>{sessionState.voiceInputMode}</strong>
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

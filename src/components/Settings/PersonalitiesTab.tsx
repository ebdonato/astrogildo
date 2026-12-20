import React, { useState } from 'react';
import type { Personality, SavePersonalityInput } from '../../../electron/personalities/PersonalityManager';

export interface PersonalitiesTabProps {
  personalities: Personality[];
  activeSlug: string;
  onSelectPersonality: (slug: string) => Promise<void>;
  onSavePersonality: (input: SavePersonalityInput) => Promise<Personality>;
  onDeletePersonality: (slug: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}

const DEFAULT_NEW_CONTENT = `---
title: Minha Personalidade
description: Descrição curta do estilo e tom.
---

Descreva aqui como o Astrogildo deve se expressar (tom, vocabulário e estilo).`;

function sanitizeSlugDraft(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const PersonalitiesTab: React.FC<PersonalitiesTabProps> = ({
  personalities,
  activeSlug,
  onSelectPersonality,
  onSavePersonality,
  onDeletePersonality,
  onRefresh
}) => {
  const [selectedForEdit, setSelectedForEdit] = useState<string>(activeSlug);
  const [creatingNew, setCreatingNew] = useState(false);
  const [newSlug, setNewSlug] = useState('');
  const [draftContent, setDraftContent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const inspected =
    personalities.find((p) => p.slug === selectedForEdit) ??
    personalities.find((p) => p.slug === activeSlug) ??
    personalities[0] ??
    null;

  const handleInspect = (personality: Personality) => {
    setCreatingNew(false);
    setSelectedForEdit(personality.slug);
    setDraftContent(personality.content);
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const handleStartCreate = () => {
    setCreatingNew(true);
    setNewSlug('');
    setDraftContent(DEFAULT_NEW_CONTENT);
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const handleActivate = async (slug: string) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onSelectPersonality(slug);
      setStatusMsg(`Personalidade "${slug}" aplicada.`);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    const slug = creatingNew ? sanitizeSlugDraft(newSlug) : inspected?.slug ?? '';
    if (!slug) {
      setErrorMsg('Informe um slug válido (letras minúsculas, números e hífens).');
      return;
    }
    const contentToSave = draftContent ?? (!creatingNew ? inspected?.content ?? '' : '');
    if (!contentToSave.trim()) {
      setErrorMsg('O conteúdo Markdown não pode ficar vazio.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const saved = await onSavePersonality({ slug, content: contentToSave });
      setCreatingNew(false);
      setSelectedForEdit(saved.slug);
      setDraftContent(saved.content);
      setStatusMsg(`Personalidade "${saved.title}" salva em data/personalities/${saved.slug}.md.`);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (slug: string) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onDeletePersonality(slug);
      setSelectedForEdit('default');
      setDraftContent(null);
      setStatusMsg(`Personalidade "${slug}" excluída.`);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="personalities-panel">
      <div className="status-row">
        <div>
          <h3 className="panel-heading" style={{ margin: 0 }}>
            Personalidades (Presets &amp; Markdown)
          </h3>
          <span className="diag-timestamp">
            Mudanças são aplicadas imediatamente na Session ativa sem alterar regras de segurança.
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn"
            onClick={() => void onRefresh()}
            disabled={busy}
          >
            Recarregar .md
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleStartCreate}
            disabled={busy}
          >
            Nova Personalidade (.md)
          </button>
        </div>
      </div>

      {errorMsg ? (
        <div className="error-banner" role="alert">
          {errorMsg}
        </div>
      ) : null}

      {statusMsg ? (
        <div className="status-card" role="status">
          {statusMsg}
        </div>
      ) : null}

      <div className="personalities-layout">
        <div className="personalities-list" role="listbox" aria-label="Lista de Personalidades">
          {personalities.map((item) => {
            const isActive = item.slug === activeSlug;
            const isSelected = !creatingNew && inspected?.slug === item.slug;
            return (
              <div
                key={item.slug}
                className={`personality-item ${isSelected ? 'selected' : ''}`}
                onClick={() => handleInspect(item)}
                role="option"
                aria-selected={isSelected}
              >
                <div className="personality-item-header">
                  <strong>{item.title}</strong>
                  <span className="badge">
                    {item.readOnly ? 'Preset' : '.md'}
                    {isActive ? ' • Ativa' : ''}
                  </span>
                </div>
                {item.description ? (
                  <p className="diag-description">{item.description}</p>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="personality-editor">
          {creatingNew ? (
            <>
              <label className="field">
                <span className="field-label">Slug do arquivo (data/personalities/&lt;slug&gt;.md)</span>
                <input
                  className="input"
                  value={newSlug}
                  onChange={(e) => setNewSlug(e.target.value)}
                  placeholder="ex: mentor-tecnico"
                />
              </label>
              <label className="field">
                <span className="field-label">Conteúdo Markdown</span>
                <textarea
                  className="input personality-textarea"
                  value={draftContent ?? ''}
                  onChange={(e) => setDraftContent(e.target.value)}
                  rows={10}
                />
              </label>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setCreatingNew(false)}
                  disabled={busy}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleSave()}
                  disabled={busy}
                >
                  Criar .md
                </button>
              </div>
            </>
          ) : inspected ? (
            <>
              <div className="status-row">
                <div>
                  <strong>{inspected.title}</strong>{' '}
                  <small style={{ color: 'var(--text-secondary)' }}>({inspected.slug})</small>
                </div>
                <button
                  type="button"
                  className={`btn ${inspected.slug === activeSlug ? '' : 'btn-primary'}`}
                  onClick={() => void handleActivate(inspected.slug)}
                  disabled={busy || inspected.slug === activeSlug}
                >
                  {inspected.slug === activeSlug ? 'Em uso' : 'Usar esta Personality'}
                </button>
              </div>

              {inspected.readOnly ? (
                <div className="status-card">
                  <span className="field-label">Preset embutido (somente leitura)</span>
                  <p className="diag-description" style={{ whiteSpace: 'pre-wrap' }}>
                    {inspected.instructions}
                  </p>
                </div>
              ) : (
                <>
                  <label className="field">
                    <span className="field-label">
                      Editor Markdown (data/personalities/{inspected.slug}.md)
                    </span>
                    <textarea
                      className="input personality-textarea"
                      value={draftContent ?? inspected.content}
                      onChange={(e) => setDraftContent(e.target.value)}
                      rows={10}
                    />
                  </label>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => void handleDelete(inspected.slug)}
                      disabled={busy}
                    >
                      Excluir .md
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleSave()}
                      disabled={busy}
                    >
                      Salvar .md
                    </button>
                  </div>
                </>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};

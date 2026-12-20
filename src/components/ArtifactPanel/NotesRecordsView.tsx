import React, { useState } from 'react';
import type {
  DataRecord,
  DataRecordUpsertInput,
  Note,
  NoteUpsertInput,
  RecordEntry
} from '../../../electron/store/NotesRecordsStore';
import { MarkdownArtifactView } from './MarkdownArtifactView';

export interface NotesRecordsViewProps {
  notes: Note[];
  records: DataRecord[];
  onUpsertNote: (input: NoteUpsertInput) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
  onUpsertRecord: (input: DataRecordUpsertInput) => Promise<void>;
  onDeleteRecord: (id: string) => Promise<void>;
}

/**
 * Provides manual CRUD UI for persistent Note (Markdown) and Record (kv/table) items.
 */
export const NotesRecordsView: React.FC<NotesRecordsViewProps> = ({
  notes,
  records,
  onUpsertNote,
  onDeleteNote,
  onUpsertRecord,
  onDeleteRecord
}) => {
  const [subTab, setSubTab] = useState<'notes' | 'records'>('notes');

  // Note editor state
  const [editingNoteId, setEditingNoteId] = useState<string | undefined>(undefined);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteFormOpen, setNoteFormOpen] = useState(false);

  // Record editor state
  const [editingRecordId, setEditingRecordId] = useState<string | undefined>(undefined);
  const [recordTitle, setRecordTitle] = useState('');
  const [recordEntries, setRecordEntries] = useState<RecordEntry[]>([{ key: '', value: '' }]);
  const [recordFormOpen, setRecordFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const openNewNote = () => {
    setEditingNoteId(undefined);
    setNoteTitle('');
    setNoteContent('');
    setNoteFormOpen(true);
  };

  const openEditNote = (note: Note) => {
    setEditingNoteId(note.id);
    setNoteTitle(note.title);
    setNoteContent(note.content);
    setNoteFormOpen(true);
  };

  const submitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || busy) {
      return;
    }
    setBusy(true);
    try {
      await onUpsertNote({
        ...(editingNoteId ? { id: editingNoteId } : {}),
        title: noteTitle.trim(),
        content: noteContent
      });
      setNoteFormOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const openNewRecord = () => {
    setEditingRecordId(undefined);
    setRecordTitle('');
    setRecordEntries([{ key: '', value: '' }]);
    setRecordFormOpen(true);
  };

  const openEditRecord = (record: DataRecord) => {
    setEditingRecordId(record.id);
    setRecordTitle(record.title);
    setRecordEntries(
      record.entries.length > 0 ? record.entries.map((item) => ({ ...item })) : [{ key: '', value: '' }]
    );
    setRecordFormOpen(true);
  };

  const submitRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recordTitle.trim() || busy) {
      return;
    }
    const cleanEntries = recordEntries
      .map((entry) => ({ key: entry.key.trim(), value: entry.value }))
      .filter((entry) => entry.key.length > 0);
    setBusy(true);
    try {
      await onUpsertRecord({
        ...(editingRecordId ? { id: editingRecordId } : {}),
        title: recordTitle.trim(),
        kind: 'kv',
        entries: cleanEntries
      });
      setRecordFormOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="notes-records-view">
      <div className="subtab-bar">
        <button
          type="button"
          className={`tab-btn ${subTab === 'notes' ? 'active' : ''}`}
          onClick={() => setSubTab('notes')}
        >
          Notas ({notes.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${subTab === 'records' ? 'active' : ''}`}
          onClick={() => setSubTab('records')}
        >
          Registros ({records.length})
        </button>
      </div>

      {subTab === 'notes' ? (
        <div className="crud-section">
          <div className="crud-toolbar">
            <span className="panel-heading">Notas Persistentes</span>
            <button type="button" className="btn btn-primary btn-sm" onClick={openNewNote}>
              + Nova Nota
            </button>
          </div>

          {noteFormOpen ? (
            <form className="crud-form" onSubmit={(e) => void submitNote(e)}>
              <input
                type="text"
                className="input"
                placeholder="Título da Nota"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                required
              />
              <textarea
                className="input crud-textarea"
                placeholder="Conteúdo em Markdown..."
                rows={4}
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
              />
              <div className="crud-form-actions">
                <button type="button" className="btn btn-sm" onClick={() => setNoteFormOpen(false)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                  Salvar Nota
                </button>
              </div>
            </form>
          ) : null}

          {notes.length === 0 ? (
            <p className="transcript-empty">Nenhuma Nota salva ainda.</p>
          ) : (
            <div className="crud-list">
              {notes.map((note) => (
                <div key={note.id} className="crud-card">
                  <div className="crud-card-header">
                    <strong>{note.title}</strong>
                    <div className="crud-card-actions">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => openEditNote(note)}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => void onDeleteNote(note.id)}
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                  <MarkdownArtifactView content={note.content} />
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="crud-section">
          <div className="crud-toolbar">
            <span className="panel-heading">Registros Estruturados</span>
            <button type="button" className="btn btn-primary btn-sm" onClick={openNewRecord}>
              + Novo Registro
            </button>
          </div>

          {recordFormOpen ? (
            <form className="crud-form" onSubmit={(e) => void submitRecord(e)}>
              <input
                type="text"
                className="input"
                placeholder="Título do Registro"
                value={recordTitle}
                onChange={(e) => setRecordTitle(e.target.value)}
                required
              />
              {recordEntries.map((entry, idx) => (
                <div key={idx} className="record-entry-row">
                  <input
                    type="text"
                    className="input"
                    placeholder="Chave"
                    value={entry.key}
                    onChange={(e) => {
                      const next = [...recordEntries];
                      next[idx] = { ...entry, key: e.target.value };
                      setRecordEntries(next);
                    }}
                  />
                  <input
                    type="text"
                    className="input"
                    placeholder="Valor"
                    value={entry.value}
                    onChange={(e) => {
                      const next = [...recordEntries];
                      next[idx] = { ...entry, value: e.target.value };
                      setRecordEntries(next);
                    }}
                  />
                </div>
              ))}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setRecordEntries([...recordEntries, { key: '', value: '' }])}
              >
                + Adicionar campo
              </button>
              <div className="crud-form-actions">
                <button type="button" className="btn btn-sm" onClick={() => setRecordFormOpen(false)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                  Salvar Registro
                </button>
              </div>
            </form>
          ) : null}

          {records.length === 0 ? (
            <p className="transcript-empty">Nenhum Registro salvo ainda.</p>
          ) : (
            <div className="crud-list">
              {records.map((record) => (
                <div key={record.id} className="crud-card">
                  <div className="crud-card-header">
                    <strong>{record.title}</strong>
                    <div className="crud-card-actions">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => openEditRecord(record)}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => void onDeleteRecord(record.id)}
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                  {record.kind === 'table' && record.columns.length > 0 ? (
                    <table className="record-table">
                      <thead>
                        <tr>
                          {record.columns.map((col) => (
                            <th key={col}>{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {record.rows.map((row, rIdx) => (
                          <tr key={rIdx}>
                            {record.columns.map((col) => (
                              <td key={col}>{row[col] ?? ''}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div className="record-kv-list">
                      {record.entries.map((entry, idx) => (
                        <div key={`${entry.key}-${idx}`} className="status-row">
                          <span>{entry.key}</span>
                          <strong>{entry.value}</strong>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

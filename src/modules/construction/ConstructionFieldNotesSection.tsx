import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, Mic, MicOff, Plus, Trash2 } from 'lucide-react';
import {
  CommandButton,
  StatusPill,
} from '../../components/ui/TechnicalPrimitives';
import {
  appendDictatedTranscript,
  extractSpeechResults,
  getSpeechRecognitionConstructor,
  mapSpeechErrorMessage,
  type SpeechRecognitionInstanceLike,
} from '../../services/speechDictation';
import { useAppState } from '../../state/AppStateContext';
import type { KnowledgeNoteRecord, ProjectRecord } from '../../types/domain';

interface ConstructionFieldNotesSectionProps {
  project: ProjectRecord | null;
  canSave: boolean;
  onStatus: (status: { tone: 'ok' | 'err'; text: string } | null) => void;
}

export const ConstructionFieldNotesSection: React.FC<ConstructionFieldNotesSectionProps> = ({
  project,
  canSave,
  onStatus,
}) => {
  const {
    snapshot,
    createKnowledgeNote,
    deleteKnowledgeNote,
  } = useAppState();

  const [noteTitle, setNoteTitle] = useState('');
  const [stationRef, setStationRef] = useState('');
  const [observation, setObservation] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [usedVoice, setUsedVoice] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<{
    tone: 'vector' | 'warn' | 'err';
    text: string;
  } | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);

  const fieldNotes = useMemo(() => {
    const all = (snapshot?.knowledgeNotes ?? []).filter((n) => n.category === 'Field Notes');
    return [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [snapshot?.knowledgeNotes]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onresult = null;
          recognitionRef.current.onerror = null;
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // Ignore teardown errors when unmounting
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if already ended
      }
    }
    setIsListening(false);
    setInterimText('');
  };

  const handleToggleVoiceInput = () => {
    if (isListening) {
      stopListening();
      setVoiceFeedback({ tone: 'vector', text: 'Voice dictation paused.' });
      return;
    }

    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      setVoiceFeedback({
        tone: 'warn',
        text: 'Voice-to-text requires Web Speech API support (Chrome, Edge, or Safari). Type observations directly below.',
      });
      return;
    }

    try {
      const recognition = new RecognitionCtor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang =
        typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';

      recognition.onresult = (event) => {
        const { finalTranscript, interimTranscript } = extractSpeechResults(event);
        if (finalTranscript) {
          setObservation((prev) => appendDictatedTranscript(prev, finalTranscript));
          setUsedVoice(true);
        }
        setInterimText(interimTranscript);
      };

      recognition.onerror = (event) => {
        setIsListening(false);
        setInterimText('');
        setVoiceFeedback({
          tone: event.error === 'aborted' ? 'vector' : 'err',
          text: mapSpeechErrorMessage(event.error),
        });
      };

      recognition.onend = () => {
        setIsListening(false);
        setInterimText('');
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
      setInterimText('');
      setVoiceFeedback({
        tone: 'vector',
        text: 'Listening for site visit observations… Speak clearly, then click Stop Dictation when finished.',
      });
    } catch (err) {
      setIsListening(false);
      setInterimText('');
      setVoiceFeedback({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to start voice recognition on this device.',
      });
    }
  };

  const handleSaveFieldNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    if (isListening) {
      stopListening();
    }
    setSavingNote(true);
    onStatus(null);
    const projectCode = project?.code ?? 'SITE';
    const dateStamp = new Date().toISOString().slice(0, 10);
    const derivedTitle =
      noteTitle.trim() || `${projectCode} Site Observation (${dateStamp})`;
    const derivedCitation =
      stationRef.trim() ||
      `Site Visit · ${project ? `${project.code} (${project.name})` : 'General Site'} · ${dateStamp}`;

    try {
      const created = await createKnowledgeNote({
        codeRef: `FIELD-${projectCode}-${dateStamp}`,
        category: 'Field Notes',
        title: derivedTitle,
        sourceCitation: derivedCitation,
        content: observation.trim(),
        tags: [projectCode, 'site-visit', ...(usedVoice ? ['voice-dictated'] : [])],
      });
      setNoteTitle('');
      setStationRef('');
      setObservation('');
      setUsedVoice(false);
      setVoiceFeedback(null);
      onStatus({
        tone: 'ok',
        text: `Saved field observation '${created.title}' locally in IndexedDB.`,
      });
    } catch (err) {
      onStatus({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to save field note.',
      });
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteNote = async (note: KnowledgeNoteRecord) => {
    try {
      await deleteKnowledgeNote(note.id);
      onStatus({ tone: 'ok', text: `Removed field note '${note.title}'.` });
    } catch (err) {
      onStatus({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete field note.',
      });
    }
  };

  return (
    <section
      aria-label="Field Notes"
      data-testid="construction-field-notes"
      className="border border-[var(--cep-border)] bg-[var(--cep-surface)] rounded-[4px] p-3 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cep-border)] pb-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="label-caps text-[var(--cep-text)] flex items-center gap-1.5">
              <ClipboardList className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
              Field Notes
            </span>
            <StatusPill tone={isListening ? 'err' : 'neutral'}>
              {isListening ? 'Recording Voice' : `${fieldNotes.length} Logged`}
            </StatusPill>
            <StatusPill tone="ok">Local IndexedDB Mode</StatusPill>
          </div>
          <p className="text-[11px] text-[var(--cep-text-muted)] mt-0.5">
            Capture site visit observations, structural inspections, and QA remarks by keyboard or voice dictation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="field-notes-voice-btn"
            aria-pressed={isListening}
            aria-label={isListening ? 'Stop voice-to-text dictation' : 'Start voice-to-text dictation'}
            disabled={!canSave}
            onClick={handleToggleVoiceInput}
            className={`h-8 px-3 rounded-[4px] border inline-flex items-center gap-1.5 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 ${
              isListening
                ? 'border-[var(--cep-err)] bg-[var(--cep-err-bg)] text-[var(--cep-err)]'
                : 'border-[var(--cep-vector)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)] hover:brightness-110'
            }`}
          >
            {isListening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            <span>{isListening ? 'Stop Dictation' : 'Voice-to-Text'}</span>
          </button>
        </div>
      </div>

      {voiceFeedback ? (
        <div
          role="status"
          data-testid="field-notes-voice-status"
          className={`px-2.5 py-1.5 rounded-[4px] border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
            voiceFeedback.tone === 'err'
              ? 'border-[var(--cep-err)] bg-[var(--cep-err-bg)] text-[var(--cep-err)]'
              : voiceFeedback.tone === 'warn'
              ? 'border-[var(--cep-warn)] bg-[var(--cep-warn-bg)] text-[var(--cep-warn)]'
              : 'border-[var(--cep-vector)] bg-[var(--cep-vector-bg)] text-[var(--cep-vector)]'
          }`}
        >
          <span>{voiceFeedback.text}</span>
          {interimText ? (
            <span className="font-mono-tech text-[11px] text-[var(--cep-text)] truncate max-w-full">
              Interim: &ldquo;{interimText}&rdquo;
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <form onSubmit={(e) => void handleSaveFieldNote(e)} className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="field-note-title"
                className="block label-caps text-[var(--cep-text-muted)] mb-1"
              >
                Observation Title
              </label>
              <input
                id="field-note-title"
                type="text"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="e.g. Pier P4 Rebar Spacing & Cover Check"
                className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
            <div>
              <label
                htmlFor="field-note-station"
                className="block label-caps text-[var(--cep-text-muted)] mb-1"
              >
                Chainage / Zone
              </label>
              <input
                id="field-note-station"
                type="text"
                value={stationRef}
                onChange={(e) => setStationRef(e.target.value)}
                placeholder={project ? `${project.code} · Km 1+420 Pier P4` : 'e.g. Km 1+420 Pier P4'}
                className="w-full h-8 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)]"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="field-note-content"
                className="label-caps text-[var(--cep-text-muted)]"
              >
                Site Visit Observation
              </label>
              {usedVoice ? (
                <span className="font-mono-tech text-[10px] text-[var(--cep-vector)]">
                  Voice transcript attached
                </span>
              ) : null}
            </div>
            <textarea
              id="field-note-content"
              required
              rows={3}
              value={observation}
              onChange={(e) => setObservation(e.target.value)}
              placeholder="Dictate using Voice-to-Text or enter structural, formwork, slump, and safety observations..."
              className="w-full p-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] resize-y min-h-[76px]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={!observation && !noteTitle && !stationRef}
              onClick={() => {
                setNoteTitle('');
                setStationRef('');
                setObservation('');
                setUsedVoice(false);
              }}
              className="text-[11px] font-mono-tech text-[var(--cep-text-muted)] hover:text-[var(--cep-text)] disabled:opacity-40 cursor-pointer"
            >
              Clear Draft
            </button>
            <CommandButton
              type="submit"
              variant="primary"
              size="sm"
              disabled={!canSave || savingNote || observation.trim().length < 2}
            >
              <Plus className="h-3.5 w-3.5" />
              {savingNote ? 'Saving Note...' : 'Save Field Note'}
            </CommandButton>
          </div>
        </form>

        <div className="space-y-1.5 max-h-[240px] overflow-y-auto pr-1">
          {fieldNotes.length === 0 ? (
            <div className="border border-dashed border-[var(--cep-border)] rounded-[4px] p-4 text-[12px] text-[var(--cep-text-muted)]">
              No field notes logged yet. Click Voice-to-Text or type an observation to record a site visit note.
            </div>
          ) : (
            fieldNotes.map((note) => (
              <article
                key={note.id}
                className="border border-[var(--cep-border)] bg-[var(--cep-canvas)] rounded-[4px] px-2.5 py-2 space-y-1"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-[12px] font-semibold text-[var(--cep-text)] truncate">
                      {note.title}
                    </h3>
                    <p className="font-mono-tech text-[10px] text-[var(--cep-text-unit)] truncate">
                      {note.codeRef} · {note.sourceCitation}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <StatusPill tone={note.syncState === 'synced' ? 'ok' : 'warn'}>
                      {note.syncState === 'synced' ? 'Synced' : 'Pending'}
                    </StatusPill>
                    {canSave ? (
                      <button
                        type="button"
                        aria-label={`Delete field note ${note.title}`}
                        onClick={() => void handleDeleteNote(note)}
                        className="p-1 rounded-[3px] border border-[var(--cep-border)] text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] hover:border-[var(--cep-err)] cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    ) : null}
                  </div>
                </div>
                <p className="text-[12px] text-[var(--cep-text-secondary)] whitespace-pre-wrap break-words">
                  {note.content}
                </p>
              </article>
            ))
          )}
        </div>
      </div>
    </section>
  );
};

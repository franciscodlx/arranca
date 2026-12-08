import { useEffect, useId, useRef, useState } from 'react';
import { api, ApiError, type QuoteDraft } from '../api';
import { useAdminSession } from '../lib/admin-session';
import { announce } from '../lib/announcer';
import { canDictate, startDictation } from '../lib/dictation';

interface Props {
  onDraft: (draft: QuoteDraft, source: 'claude' | 'reglas') => void;
}

/**
 * «Cotizar hablando»: el negocio dicta o escribe el trabajo y la IA propone los conceptos.
 * Va dentro del formulario como un fieldset sin `name`: no se envía, solo llena los campos.
 */
export function Dictation({ onDraft }: Props) {
  const { reject } = useAdminSession();
  const id = useId();
  const [text, setText] = useState('');
  const [interim, setInterim] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const stop = useRef<(() => void) | null>(null);
  const before = useRef('');
  const micAvailable = canDictate();

  useEffect(() => () => stop.current?.(), []);

  const toggleMic = () => {
    if (listening) {
      stop.current?.();
      return;
    }
    setError(null);
    before.current = text ? `${text} ` : '';
    setListening(true);
    announce('Escuchando. Describe el trabajo y sus precios.');
    stop.current = startDictation({
      onText: (finalText, partial) => {
        setText(before.current + finalText);
        setInterim(partial);
      },
      onError: setError,
      onEnd: () => {
        setListening(false);
        setInterim('');
        stop.current = null;
      },
    });
  };

  const build = async () => {
    stop.current?.();
    const input = text.trim();
    if (input.length < 3) {
      setError('Dicta o escribe el trabajo primero.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { draft, source } = await api.draftQuote(input);
      setNotes(draft.notes);
      onDraft(draft, source);
      const n = draft.items.length;
      announce(
        `Borrador listo con ${n} ${n === 1 ? 'concepto' : 'conceptos'}. Revísalo antes de crear la cotización.`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        reject();
        return;
      }
      setError(err instanceof Error ? err.message : 'No pude armar el borrador');
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset className="dictation">
      <legend>Dicta el trabajo (opcional)</legend>
      <label htmlFor={`${id}-text`}>Cuéntalo como se lo dirías a tu cliente</label>
      <span id={`${id}-hint`} className="hint">
        Ej. «Cambiar calentador de 6 litros, 3200 más 800 de instalación, para Lupita, anticipo del 50 %».
      </span>
      <textarea
        id={`${id}-text`}
        aria-describedby={`${id}-hint`}
        maxLength={2000}
        rows={3}
        readOnly={listening}
        value={interim ? `${text} ${interim}` : text}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
      <div className="row">
        {micAvailable && (
          <button
            type="button"
            aria-pressed={listening}
            onClick={toggleMic}
            className={listening ? 'recording' : ''}
          >
            {listening ? '■ Detener dictado' : '🎤 Dictar'}
          </button>
        )}
        <button type="button" className="ai" disabled={busy} onClick={() => void build()}>
          {busy ? 'Armando…' : '✨ Armar cotización'}
        </button>
      </div>
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {notes.length > 0 && (
        <div className="draft-notes" data-testid="draft-notes">
          <p>Revisa antes de crear:</p>
          <ul>
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}
    </fieldset>
  );
}

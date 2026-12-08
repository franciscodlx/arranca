/**
 * Dictado con la Web Speech API (es-MX). Es una mejora progresiva: si el navegador no la tiene,
 * la UI no muestra el botón del micrófono y se escribe a mano.
 */
interface RecognitionResultList {
  readonly length: number;
  [index: number]: { readonly isFinal: boolean; 0: { readonly transcript: string } };
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: RecognitionResultList }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const canDictate = (): boolean => typeof window !== 'undefined' && ctor() !== null;

export interface DictationHandlers {
  /** Texto confirmado más el parcial en curso. */
  onText: (finalText: string, interim: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}

export function startDictation(handlers: DictationHandlers): () => void {
  const Ctor = ctor();
  if (!Ctor) {
    handlers.onError('Tu navegador no permite dictar; escribe el trabajo.');
    handlers.onEnd();
    return () => undefined;
  }
  const rec = new Ctor();
  rec.lang = 'es-MX';
  rec.continuous = true;
  rec.interimResults = true;
  let finalText = '';
  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (!result) continue;
      if (result.isFinal) finalText += `${result[0].transcript} `;
      else interim += result[0].transcript;
    }
    handlers.onText(finalText.trim(), interim.trim());
  };
  rec.onerror = (event) => {
    handlers.onError(
      event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Permite el micrófono para dictar.'
        : 'No te escuché bien; intenta de nuevo o escribe.',
    );
  };
  rec.onend = handlers.onEnd;
  rec.start();
  return () => {
    rec.stop();
  };
}

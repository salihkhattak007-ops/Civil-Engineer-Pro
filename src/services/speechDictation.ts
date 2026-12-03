export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

export interface SpeechRecognitionInstanceLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export type SpeechRecognitionConstructorLike = new () => SpeechRecognitionInstanceLike;

export function getSpeechRecognitionConstructor(
  targetWindow: unknown = typeof window !== 'undefined' ? window : undefined
): SpeechRecognitionConstructorLike | null {
  if (!targetWindow || typeof targetWindow !== 'object') {
    return null;
  }
  const win = targetWindow as {
    SpeechRecognition?: SpeechRecognitionConstructorLike;
    webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

/**
 * Appends a finalized dictated transcript phrase to existing field note text
 * without leaving double spaces or colliding adjacent sentences.
 */
export function appendDictatedTranscript(existingText: string, incomingTranscript: string): string {
  const cleanIncoming = incomingTranscript.trim().replace(/\s+/g, ' ');
  if (!cleanIncoming) {
    return existingText;
  }
  const normalizedIncoming =
    cleanIncoming.charAt(0).toUpperCase() + cleanIncoming.slice(1);

  const trimmedExisting = existingText.trimEnd();
  if (!trimmedExisting) {
    return normalizedIncoming;
  }

  const endsWithWhitespace = /\s$/.test(existingText);
  if (endsWithWhitespace) {
    return `${existingText}${normalizedIncoming}`;
  }
  return `${trimmedExisting} ${normalizedIncoming}`;
}

export function extractSpeechResults(event: SpeechRecognitionEventLike): {
  finalTranscript: string;
  interimTranscript: string;
} {
  const finalParts: string[] = [];
  const interimParts: string[] = [];

  for (let i = event.resultIndex; i < event.results.length; i += 1) {
    const result = event.results[i];
    if (!result || result.length === 0) continue;
    const transcript = result[0]?.transcript ?? '';
    if (!transcript.trim()) continue;
    if (result.isFinal) {
      finalParts.push(transcript.trim());
    } else {
      interimParts.push(transcript.trim());
    }
  }

  return {
    finalTranscript: finalParts.join(' ').trim(),
    interimTranscript: interimParts.join(' ').trim(),
  };
}

export function mapSpeechErrorMessage(errorCode: string): string {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was denied. Enable microphone access in browser settings to dictate field notes.';
    case 'audio-capture':
      return 'No active microphone was detected. Connect a microphone or type the observation directly.';
    case 'no-speech':
      return 'No speech detected. Speak clearly near the microphone and try again.';
    case 'network':
      return 'Browser speech recognition service is offline or unreachable right now. Type observations directly for offline persistence.';
    case 'aborted':
      return 'Voice dictation stopped.';
    default:
      return `Voice dictation error (${errorCode || 'unknown'}). Type observations directly if needed.`;
  }
}

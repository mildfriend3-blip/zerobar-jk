import { useEffect, useState } from 'react';

type SpeechListener = (activeId: string | null) => void;

let currentSpeakingId: string | null = null;
const listeners = new Set<SpeechListener>();

function notify(id: string | null) {
  currentSpeakingId = id;
  listeners.forEach((fn) => fn(id));
}

function pickVoice(lang: 'hi-IN' | 'en-IN'): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  if (lang === 'hi-IN') {
    return (
      voices.find((v) => v.lang.toLowerCase() === 'hi-in') ||
      voices.find((v) => v.lang.toLowerCase().startsWith('hi')) ||
      voices.find((v) => v.lang.toLowerCase() === 'en-in') ||
      null
    );
  }
  return (
    voices.find((v) => v.lang.toLowerCase() === 'en-in') ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
    null
  );
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser quirks
    }
  }
  notify(null);
}

export function speakText(
  id: string,
  text: string,
  lang: 'hi-IN' | 'en-IN' = 'hi-IN'
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    notify(null);
    return;
  }

  // If tapping the currently playing button, toggle stop
  if (currentSpeakingId === id) {
    stopSpeaking();
    return;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 0.92; // Slightly slower for clarity in noisy stations
    utterance.pitch = 1;

    const voice = pickVoice(lang);
    if (voice) utterance.voice = voice;

    utterance.onstart = () => notify(id);
    utterance.onend = () => {
      if (currentSpeakingId === id) notify(null);
    };
    utterance.onerror = () => {
      if (currentSpeakingId === id) notify(null);
    };

    notify(id);
    window.speechSynthesis.speak(utterance);
  } catch {
    notify(null);
  }
}

export function useSpeech() {
  const [speakingId, setSpeakingId] = useState<string | null>(currentSpeakingId);
  const [hasHindiVoice, setHasHindiVoice] = useState<boolean>(true);

  useEffect(() => {
    const handler: SpeechListener = (id) => setSpeakingId(id);
    listeners.add(handler);

    const checkVoices = () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const voices = window.speechSynthesis.getVoices();
        if (voices.length > 0) {
          setHasHindiVoice(voices.some((v) => v.lang.toLowerCase().startsWith('hi')));
        }
      }
    };

    checkVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', checkVoices);
    }

    return () => {
      listeners.delete(handler);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.removeEventListener?.('voiceschanged', checkVoices);
      }
    };
  }, []);

  return {
    speakingId,
    speak: speakText,
    stop: stopSpeaking,
    supported: typeof window !== 'undefined' && 'speechSynthesis' in window,
    hasHindiVoice,
  };
}

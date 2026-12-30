import { useCallback, useEffect, useRef, useState } from 'react'

const RECOGNITION_LANGUAGE = 'en-US'

interface SpeechRecognitionAlternativeLike {
  transcript: string
}

interface SpeechRecognitionResultLike {
  isFinal: boolean
  length: number
  [index: number]: SpeechRecognitionAlternativeLike
}

interface SpeechRecognitionResultListLike {
  length: number
  [index: number]: SpeechRecognitionResultLike
}

interface SpeechRecognitionEventLike {
  results: SpeechRecognitionResultListLike
}

interface SpeechRecognitionErrorEventLike {
  error: string
}

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: (() => void) | null
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const candidate = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null
}

function mapSpeechError(code: string): string | null {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone access was denied. Type the order below instead.'
    case 'no-speech':
      return 'No speech detected. Try again or type the order below.'
    case 'network':
      return 'Speech recognition is unavailable offline. Check the connection or type the order below.'
    case 'audio-capture':
      return 'No microphone was found. Type the order below instead.'
    case 'aborted':
      return null
    case 'unsupported':
      return 'Voice recognition is not supported in this browser. Type the order below.'
    default:
      return 'Voice recognition failed. Try again or type the order below.'
  }
}

function detachHandlers(recognition: SpeechRecognitionLike) {
  recognition.onstart = null
  recognition.onresult = null
  recognition.onerror = null
  recognition.onend = null
}

export interface UseVoiceOrderOptions {
  onTranscript?: (transcript: string) => void
}

export interface VoiceOrderSpeech {
  supported: boolean
  listening: boolean
  transcript: string
  interimTranscript: string
  error: string | null
  start: () => void
  stop: () => void
  reset: () => void
  clearError: () => void
}

export function useVoiceOrder(options: UseVoiceOrderOptions = {}): VoiceOrderSpeech {
  const { onTranscript } = options
  const [supported] = useState(() => getSpeechRecognitionCtor() !== null)
  const [listening, setListening] = useState(false)
  const [finalTranscript, setFinalTranscript] = useState('')
  const [interimTranscript, setInterimTranscript] = useState('')
  const [error, setError] = useState<string | null>(null)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const mountedRef = useRef(true)
  const onTranscriptRef = useRef(onTranscript)

  useEffect(() => {
    onTranscriptRef.current = onTranscript
  }, [onTranscript])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      const recognition = recognitionRef.current
      recognitionRef.current = null
      if (!recognition) return
      detachHandlers(recognition)
      try {
        recognition.abort()
      } catch {
        // The recognition instance may already be closed.
      }
    }
  }, [])

  const stop = useCallback(() => {
    const recognition = recognitionRef.current
    recognitionRef.current = null
    if (recognition) {
      detachHandlers(recognition)
      try {
        recognition.stop()
      } catch {
        try {
          recognition.abort()
        } catch {
          // The recognition instance may already be closed.
        }
      }
    }
    if (mountedRef.current) {
      setListening(false)
      setInterimTranscript('')
    }
  }, [])

  const start = useCallback(() => {
    if (!supported) {
      setError('Voice recognition is not supported in this browser. Type the order below.')
      return
    }
    if (recognitionRef.current) return
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      setError('Voice recognition is not supported in this browser. Type the order below.')
      return
    }

    const recognition = new Ctor()
    recognition.lang = RECOGNITION_LANGUAGE
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 1
    setFinalTranscript('')
    setInterimTranscript('')
    setError(null)

    recognition.onstart = () => {
      if (recognitionRef.current !== recognition) return
      if (mountedRef.current) setListening(true)
    }

    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) return
      let finalText = ''
      let interimText = ''
      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i]
        const alternative = result?.[0]
        if (!alternative) continue
        const text = alternative.transcript.trim()
        if (!text) continue
        if (result.isFinal) {
          finalText = finalText ? `${finalText} ${text}` : text
        } else {
          interimText = interimText ? `${interimText} ${text}` : text
        }
      }
      if (!mountedRef.current) return
      setFinalTranscript(finalText)
      setInterimTranscript(interimText)
      const combined = [finalText, interimText]
        .filter((part) => part.trim().length > 0)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (combined) onTranscriptRef.current?.(combined)
    }

    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition) return
      const message = mapSpeechError(event.error)
      if (mountedRef.current && message) setError(message)
      const fatal =
        event.error === 'not-allowed' ||
        event.error === 'service-not-allowed' ||
        event.error === 'audio-capture' ||
        event.error === 'unsupported'
      if (fatal) {
        recognitionRef.current = null
        detachHandlers(recognition)
        try {
          recognition.abort()
        } catch {
          // The recognition instance may already be closed.
        }
        if (mountedRef.current) {
          setListening(false)
          setInterimTranscript('')
        }
      }
    }

    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return
      recognitionRef.current = null
      if (mountedRef.current) {
        setListening(false)
        setInterimTranscript('')
      }
    }

    recognitionRef.current = recognition
    try {
      recognition.start()
    } catch {
      recognitionRef.current = null
      detachHandlers(recognition)
      if (mountedRef.current) {
        setListening(false)
        setError('Voice recognition could not start. Type the order below.')
      }
    }
  }, [supported])

  const reset = useCallback(() => {
    setFinalTranscript('')
    setInterimTranscript('')
    setError(null)
  }, [])

  const clearError = useCallback(() => {
    setError(null)
  }, [])

  const transcript = [finalTranscript, interimTranscript]
    .filter((part) => part.trim().length > 0)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()

  return {
    supported,
    listening,
    transcript,
    interimTranscript,
    error,
    start,
    stop,
    reset,
    clearError,
  }
}

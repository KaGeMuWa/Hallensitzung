"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"

// The parts of the Web Speech API used here, TypeScript does not know it
interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  onresult:
    | ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void)
    | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

function getSpeechRecognition(): SpeechRecognitionConstructor | undefined {
  const w = window as unknown as Record<string, SpeechRecognitionConstructor | undefined>
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

const noSubscription = () => () => {}

export type SpeechError = "denied" | "nothing" | "failed"

interface UseSpeechInputOptions {
  lang: string
  /** Called while speaking, and a last time with isFinal set */
  onText: (text: string, isFinal: boolean) => void
  onError: (error: SpeechError) => void
}

/** Speech recognition of the browser. Not every browser has it, see `supported`. */
export function useSpeechInput({ lang, onText, onError }: UseSpeechInputOptions) {
  const supported = useSyncExternalStore(
    noSubscription,
    () => getSpeechRecognition() !== undefined,
    () => false
  )
  const [listening, setListening] = useState(false)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const callbacks = useRef({ onText, onError })
  useEffect(() => {
    callbacks.current = { onText, onError }
  })

  useEffect(() => () => recognitionRef.current?.abort(), [])

  const start = useCallback(() => {
    const Recognition = getSpeechRecognition()
    if (!Recognition || recognitionRef.current) return

    const recognition = new Recognition()
    recognition.lang = lang
    recognition.interimResults = true
    let text = ""
    let failed = false

    recognition.onresult = (event) => {
      text = Array.from(event.results, (result) => result[0].transcript)
        .join(" ")
        .trim()
      callbacks.current.onText(text, false)
    }
    recognition.onerror = ({ error }) => {
      failed = true
      if (error === "aborted") return
      if (error === "not-allowed" || error === "service-not-allowed") {
        callbacks.current.onError("denied")
      } else {
        callbacks.current.onError(error === "no-speech" ? "nothing" : "failed")
      }
    }
    // Some browsers never mark a result as final, so the end is what counts
    recognition.onend = () => {
      recognitionRef.current = null
      setListening(false)
      if (text) callbacks.current.onText(text, true)
      else if (!failed) callbacks.current.onError("nothing")
    }

    recognitionRef.current = recognition
    setListening(true)
    try {
      recognition.start()
    } catch {
      recognitionRef.current = null
      setListening(false)
      callbacks.current.onError("failed")
    }
  }, [lang])

  const stop = useCallback(() => recognitionRef.current?.stop(), [])

  return { supported, listening, start, stop }
}

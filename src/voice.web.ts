// Never fall back to a cloud recognizer. Only use an installed local model
// and the same mic track that is already active for the current take.
type ResultEvent = { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }>> }
type Recognizer = {
  processLocally: boolean
  continuous: boolean
  interimResults: boolean
  lang: string
  start(track: MediaStreamTrack): void
  abort(): void
  onresult: ((e: ResultEvent) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
}
type SpeechAPI = {
  new (): Recognizer
  available?(options: { langs: string[]; processLocally: true }): Promise<string>
}

function localSpeech() {
  const web = globalThis as typeof globalThis & {
    SpeechRecognition?: SpeechAPI
    webkitSpeechRecognition?: SpeechAPI
  }
  const api = web.SpeechRecognition ?? web.webkitSpeechRecognition
  if (api?.available && 'processLocally' in api.prototype) return api
}

export async function voiceAvailable() {
  try {
    return (await localSpeech()?.available?.({ langs: ['en-US'], processLocally: true })) === 'available'
  } catch {
    return false
  }
}

export function listenForStop(track: MediaStreamTrack, finish: () => void, failed: () => void) {
  const api = localSpeech()
  if (!api) {
    failed()
    return
  }
  let recognizer: Recognizer | undefined
  function close() {
    if (!recognizer) return
    recognizer.onresult = null
    recognizer.onerror = null
    recognizer.onend = null
    recognizer.abort()
    recognizer = undefined
  }
  try {
    recognizer = new api()
    recognizer.lang = 'en-US'
    recognizer.processLocally = true
    if (!recognizer.processLocally) {
      failed()
      return
    }
    recognizer.continuous = true
    recognizer.interimResults = true
    recognizer.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (/\bstop loop\b/i.test(event.results[i][0]?.transcript ?? '')) {
          close()
          finish()
          return
        }
      }
    }
    recognizer.onend = recognizer.onerror = () => {
      close()
      failed()
    }
    recognizer.start(track)
    return close
  } catch {
    close()
    failed()
  }
}

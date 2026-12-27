import type { Child, ChildPiece, PromptBox, PromptEditInput, Timer } from 'claude-code'
import { type Phase, Frames, Hold, insertion, languages, parseSettings, sameDraftOrRepeats, spaceEdit } from './voice'

const RELEASE = 180
const HELP = 'Usage: /local-voice setup | on | off | demo | settings | status | language <auto or code> | languages | vocabulary <words or clear>'

export type Host = {
  now(): Promise<number>
  after(ms: number, fn: () => void): Timer
  every(ms: number, fn: () => void): Timer
  refresh(): void
  toast(message: string): void
  open(): Promise<{token: Child}>
  close(token: Child): Promise<void>
  send(token: Child, text: string): Promise<void>
  read(token: Child): Promise<ChildPiece>
  draft(): Promise<PromptBox>
  insert(text: string, repair?: PromptBox): Promise<{isFilled:boolean; refusal?: string}>
}

type Session = {
  host: Host
  draft: PromptBox
  phase: Phase
  level: string
  preview: string
  token?: Child
  release?: Timer
  timeout?: Timer
  heartbeat?: Timer
  receivedRepeat?: boolean
  reusable?: boolean
  retry?: Timer
}

// State belongs to one terminal session. Only preferences go in the mod store.
export class Voice {
  settings = parseSettings(undefined)
  demo = false
  active?: Session
  // Session-only diagnostics. Never keep speech, draft contents or raw exceptions.
  private status = 'No dictation attempted in this session.'
  private hold = new Hold()
  private drain?: Timer
  private idle?: { token: Child; host: Host; timer: Timer }

  closeIdle() {
    const idle = this.idle
    if (!idle) return
    this.idle = undefined
    idle.timer.cancel()
    void idle.host.close(idle.token).catch(() => {})
  }

  private park(s: Session) {
    if (!s.reusable || !s.token) return
    const token = s.token
    const timer = s.host.after(45000, () => {
      if (this.idle?.token === token) this.closeIdle()
    })
    this.idle = {token, timer, host:s.host}
    s.token = undefined
  }

  command(args: string): string {
    const [verb, ...rest] = args.trim().split(/\s+/)
    const value = rest.join(' ')
    if (verb === 'status') return `Local Voice: ${this.active?.phase ?? this.status}`
    if (!verb || verb === 'settings') {
      const mode = this.demo ? 'demo' : this.settings.enabled ? 'on' : 'off'
      return `Local Voice: ${mode} | Language: ${this.settings.language} | Vocabulary: ${this.settings.vocabulary || 'empty'}\n${HELP}`
    }
    if (verb === 'languages') return languages.join(', ')
    if (verb === 'demo') {
      this.cancel()
      this.closeIdle()
      this.demo = true
      return 'Hold Space for a test phrase. No microphone. Use /local-voice off to exit.'
    }
    const s = { ...this.settings }
    if (verb === 'language' && languages.includes(value)) s.language = value
    else if (verb === 'vocabulary' && value && value.length <= 512) s.vocabulary = value === 'clear' ? '' : value
    else if ((verb === 'on' || verb === 'off') && !value) s.enabled = verb === 'on'
    else return HELP
    this.cancel()
    if (verb === 'on' || verb === 'off') this.demo = false
    if (!s.enabled) this.closeIdle()
    this.settings = s
    return `Local Voice ${s.enabled ? 'on. Hold Space to dictate. Release to insert. Esc cancels.' : 'off.'} Language: ${s.language}.`
  }

  // Fast path: consume individual repeats before the editor moves its caret.
  repeat(): boolean {
    const s = this.active
    if (!s || s.phase === 'Finishing') return false
    s.receivedRepeat = true
    this.armRelease(s)
    return true
  }

  async edit(host: Host, e: PromptEditInput): Promise<PromptBox | null> {
    if (!this.settings.enabled && !this.demo) return null
    // A redraw can report an empty splice. It is not a user edit.
    if (this.active && !e.key && !e.inputText && e.start === e.end &&
        e.start === e.cursor && sameDraftOrRepeats(this.active.draft, e)) return null
    if (!spaceEdit(e)) {
      this.cancel(false, 'Cancelled: the draft or cursor changed.')
      return null
    }
    if (this.drain) {
      this.drainRepeats(host)
      return {text:e.text, cursor:e.cursor}
    }
    const current = this.active
    if (current) {
      if (sameDraftOrRepeats(current.draft, e) && this.repeat()) return current.draft
      this.cancel(false, 'Cancelled: the draft or cursor changed.')
      return null
    }
    const draft = this.hold.push(e, await host.now())
    if (!draft) return null
    const s: Session = {host, draft, phase: this.demo ? 'Listening' : 'Starting', level:'', preview:''}
    this.status = 'Starting voice helper.'
    this.active = s
    this.armRelease(s)
    host.after(0, () => {
      if (this.active !== s) return
      host.refresh()
      if (!this.demo) void this.capture(s)
    })
    return draft
  }

  private drainRepeats(host: Host) {
    this.drain?.cancel()
    this.drain = host.after(RELEASE, () => {this.drain = undefined})
  }

  cancel(drain = false, reason = 'Cancelled.') {
    this.hold.clear()
    const s = this.active
    if (!s) return
    this.status = reason
    this.active = undefined
    if (drain && s.phase !== 'Finishing') this.drainRepeats(s.host)
    s.release?.cancel()
    s.heartbeat?.cancel()
    s.timeout?.cancel()
    s.retry?.cancel()
    if (s.token) void s.host.close(s.token).catch(() => {})
    s.host.refresh()
  }

  private fail(s: Session, message: string) {
    if (s !== this.active) return
    this.cancel(true, message)
    s.host.toast(message)
  }

  private armRelease(s: Session) {
    const {host} = s
    s.release?.cancel()
    s.release = host.after(RELEASE, () => {
      if (s !== this.active) return
      s.phase = 'Finishing'
      s.heartbeat?.cancel()
      host.refresh()
      if (this.demo) { void this.finish(s, 'Local voice test.'); return }
      if (!s.token) { this.fail(s, 'Release after the listening indicator appears.'); return }
      void host.send(s.token, 'stop\n').catch(() => this.fail(s, 'Could not stop recording.'))
      s.timeout = host.after(30000, () => this.fail(s, 'Transcription timed out.'))
    })
  }

  private async finish(s: Session, raw: string, attempt = 0) {
    if (s !== this.active || s.phase !== 'Finishing') return
    const {host} = s
    try {
      const text = insertion(s.draft, raw)
      if (!text) { this.fail(s, 'Whisper returned no words. Check input volume or select a language.'); return }
      const current = await host.draft()
      if (this.active !== s) return
      if (!sameDraftOrRepeats(s.draft, current)) {
        this.fail(s, 'Draft changed. Dictation discarded.')
        return
      }
      this.status = 'Waiting for the editor to confirm insertion.'
      // Repair only verified repeat drift. Normal insertion never replaces the draft.
      const {text: original, cursor} = s.draft
      const repair = current.cursor === cursor ? undefined : {
        text: original.slice(0, cursor) + text + original.slice(cursor),
        cursor: cursor + text.length,
      }
      const result = await host.insert(text, repair)
      if (this.active !== s) return
      // Only a missing editor is a definite non-write. Never duplicate a
      // delayed or unconfirmed insertion or type through a permission dialog.
      if (!result.isFilled && result.refusal === 'no_composer' && attempt < 4) {
        s.retry = host.after(120, () => { void this.finish(s, raw, attempt + 1) })
        return
      }
      this.cancel()
      this.status = result.isFilled ? 'Inserted into the draft.' : 'The editor did not confirm insertion. Check the draft.'
      if (!result.isFilled) host.toast(this.status)
    } catch {
      if (s === this.active) this.cancel()
      this.status = 'Could not access the prompt.'
      host.toast(this.status)
    }
  }

  private async capture(s: Session) {
    const {host} = s
    let step = 'start the helper'
    try {
      const idle = this.idle
      this.idle = undefined
      idle?.timer.cancel()
      const {token} = idle ?? await host.open()
      if (s !== this.active) { await host.close(token); return }
      step = 'send the start command'
      s.token = token
      const {language, vocabulary} = this.settings
      await host.send(token, JSON.stringify({language, vocabulary}) + '\n')
      if (s !== this.active) return
      if (s.phase !== 'Finishing') {
        s.heartbeat = host.every(400, () => {
          // A timer without new input cannot keep the microphone open.
          if (s !== this.active || s.phase === 'Finishing' || !s.receivedRepeat) return
          s.receivedRepeat = false
          void host.send(token, 'hold\n').catch(() => this.fail(s, 'Voice helper stopped.'))
        })
      }
      const frames = new Frames()
      while (s === this.active) {
        step = 'read the helper output'
        const piece = await host.read(token)
        if (s !== this.active) return
        if ('exit' in piece) break
        if (piece.stream !== 'stdout' || !('text' in piece)) continue
        step = 'parse the helper output'
        for (const event of frames.accept(piece.text)) {
          if (event.type === 'error') {
            // Store only known diagnostic categories, never data from the audio stream.
            const diagnostic = event.text.startsWith('No input signal') ? 'No input signal. Check microphone and input volume.'
              : event.text.startsWith('No audio') || event.text.startsWith('Check microphone') ? 'Check microphone access.'
              : event.text.startsWith('Recording too short') ? 'Recording too short.'
              : event.text.startsWith('Recording stopped') ? 'Recording stopped: no key signal.'
              : 'Voice helper reported an error.'
            this.cancel(true, diagnostic)
            host.toast(event.text)
            return
          }
          if (event.type === 'ready') { s.reusable = true; continue }
          if (event.type === 'final') {
            this.park(s)
            await this.finish(s, event.text)
            return
          }
          if (s.phase === 'Finishing') continue
          if (event.type === 'recording') s.phase = 'Listening'
          if (event.type === 'level') s.level = event.text
          if (event.type === 'partial') s.preview = event.text.slice(-140)
          host.refresh()
        }
      }
      this.fail(s, 'Voice helper stopped. Run /local-voice setup.')
    } catch { this.fail(s, `Could not ${step}. Check process permissions.`) }
  }
}

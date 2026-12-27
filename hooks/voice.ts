import type { PromptBox, PromptDecoration, PromptEditInput } from 'claude-code'

export const languages = ('auto en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su yue').split(' ')
export type Phase = 'Starting' | 'Listening' | 'Finishing'

// Paint a zero-width marker, never a character in the user's draft.
export function voiceMarker(cursor: number, phase: Phase): PromptDecoration {
  const listening = phase === 'Listening'
  return {
    start: cursor, end: cursor, bold: true,
    virtualText: listening ? '●' : '…',
    color: listening ? 'error' : 'warning',
  }
}

// The editor suppresses virtual text in an empty box. Use the same row as
// the preview so the marker is visible even before the first words arrive.
export function previewRow(session?: { draft: PromptBox; phase: Phase; preview: string }) {
  if (!session) return null
  const marker = session.draft.text ? undefined : voiceMarker(0, session.phase)
  if (!marker && !session.preview) return null
  return { marker, text: session.preview }
}

export type Settings = { enabled: boolean; language: string; vocabulary: string }
export function parseSettings(value: unknown): Settings {
  const s = (value ?? {}) as Partial<Settings>
  return {
    enabled: s.enabled === true,
    language: s.language && languages.includes(s.language) ? s.language : 'auto',
    vocabulary: typeof s.vocabulary === 'string' ? s.vocabulary.slice(0, 512) : '',
  }
}

// A terminal may merge several repeats into one edit without key metadata.
// Such edits can continue an existing hold, never start a new one.
export function spaceEdit(e: PromptEditInput): boolean {
  return !e.key?.meta && !e.key?.ctrl && !e.key?.shift &&
    /^ +$/.test(e.inputText) && e.start === e.end && e.start === e.cursor
}

export function plainSpace(e: PromptEditInput): boolean {
  return !!e.key && e.inputText === ' ' && spaceEdit(e)
}

// Only tolerate extra ASCII spaces at the original caret. A cursor move,
// a deletion or a change to either side of the draft is a real edit.
export function sameDraftOrRepeats(before: PromptBox, after: PromptBox): boolean {
  const n = after.cursor - before.cursor
  if (n === 0) return before.text === after.text
  return n > 0 && after.text.length === before.text.length + n &&
    after.text.startsWith(before.text.slice(0, before.cursor)) &&
    /^ +$/.test(after.text.slice(before.cursor, after.cursor)) &&
    after.text.slice(after.cursor) === before.text.slice(before.cursor)
}

// A terminal sends repeats, not key-up. Let the editor handle normal taps.
// Track only contiguous spaces. Never strip whitespace from an earlier edit.
export class Hold {
  private last = -Infinity
  private count = 0
  private fast = 0
  private before?: PromptBox

  clear() {
    this.before = undefined
    this.count = this.fast = 0
  }

  push(edit: PromptEditInput, now: number): PromptBox | null {
    if (!plainSpace(edit)) { this.clear(); return null }
    const gap = now - this.last
    this.last = now
    const b = this.before
    if (!b || gap > 900 || gap < 0 || (this.count > 1 && gap > 100) ||
        edit.cursor !== b.cursor + this.count ||
        edit.text !== b.text.slice(0, b.cursor) + ' '.repeat(this.count) + b.text.slice(b.cursor)) {
      this.before = { text: edit.text, cursor: edit.cursor }
      this.count = 1
      this.fast = 0
      return null
    }
    this.count++
    this.fast = gap <= 100 ? this.fast + 1 : 0
    if (this.count < 4 || this.fast < 2) return null
    this.clear()
    return b
  }
}

export function insertion(box: PromptBox, raw: string): string {
  const text = raw.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]+/g, ' ').trim()
  if (!text) return ''
  const left = box.text.slice(0, box.cursor), right = box.text.slice(box.cursor)
  const prefix = /[\p{L}\p{N}\p{So}.,!?;:)\]]$/u.test(left) && !/^[.,!?;:)}\]]/.test(text)
  const suffix = /^[\p{L}\p{N}\p{So}]/u.test(right)
  return (prefix ? ' ' : '') + text + (suffix ? ' ' : '')
}

export type Event = { type: 'recording' | 'level' | 'partial' | 'ready' | 'final' | 'error'; text: string }
export class Frames {
  private pending = ''
  accept(chunk: string): Event[] {
    const lines = (this.pending + chunk).split('\n')
    this.pending = lines.pop() ?? ''
    if (this.pending.length > 65536) throw Error('Oversized frame')
    return lines.map(line => {
      if (line.length > 65536) throw Error('Oversized frame')
      const e = JSON.parse(line)
      if (!e || !['recording','level','partial','ready','final','error'].includes(e.type) ||
          typeof e.text !== 'string') throw Error('Invalid frame')
      return e as Event
    })
  }
}

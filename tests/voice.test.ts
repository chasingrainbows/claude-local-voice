import { expect, test, mock } from 'claude-code/testing'
import { Hold, Frames, insertion, parseSettings, sameDraftOrRepeats, voiceMarker, previewRow } from '../hooks/voice'

const press = (count: number, cursor = count + 1) => ({
  cursor, text: 'a' + ' '.repeat(count) + 'b', start: cursor, end: cursor,
  inputText: ' ', key: { key: 'space' }, origin: { kind: 'composer' as const },
})

test('hold removes only the warmup spaces, even in the middle of a draft', () => {
  const h = new Hold()
  const results = [0, 410, 448, 487].map((t, i) => h.push(press(i), t))
  expect(results).toEqual([null, null, null, { text: 'ab', cursor: 1 }])
})

test('ordinary spaces, pasted spaces, modifiers and caret jumps do not start a hold', () => {
  for (const kind of ['slow', 'paste', 'shift', 'jump']) {
    const h = new Hold()
    for (let n = 0; n < 8; n++) {
      const e = press(n, kind === 'jump' ? 0 : n + 1)
      const key = kind === 'paste' ? undefined : { ...e.key, shift: kind === 'shift' ? true as const : undefined }
      expect(h.push({ ...e, key }, n * (kind === 'slow' ? 200 : 32))).toBe(null)
    }
  }
})

test('preserve spaces that were already present and handle UTF-16 offsets', () => {
  expect(insertion({ text: 'one two', cursor: 4 }, '  test\ncase ')).toBe('test case ')
  expect(insertion({ text: '🍎!', cursor: 2 }, 'fruit')).toBe(' fruit')
  expect(insertion({ text: 'yes', cursor: 3 }, ', please')).toBe(', please')
  expect(insertion({ text: '', cursor: 0 }, '\n\r')).toBe('')
})

test('parse split and combined helper events and reject invalid frames', () => {
  const f = new Frames()
  expect(f.accept('{"type":"par')).toEqual([])
  expect(f.accept('tial","text":"hi"}\n{"type":"final","text":"ok"}\n')).toEqual([
    { type: 'partial', text: 'hi' }, { type: 'final', text: 'ok' },
  ])
  expect(() => f.accept('{"type":"final","text":73}\n')).toThrow()
  expect(() => f.accept('x'.repeat(70000))).toThrow()
})

test('defaults are opt-in and saved options are checked', () => {
  expect(parseSettings(undefined).enabled).toBe(false)
  expect(parseSettings({enabled: 'yes', language: 'unknown'}).language).toBe('auto')
  expect(parseSettings({enabled: true, language: 'ru'}).language).toBe('ru')
})

test('the terminal registers a local command without opening a microphone', async ($, on) => {
  mock.store(on)
  on('command.register', () => ({ value: { command: 'local-voice' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({cwd: '/', surface: 'terminal', isInteractive: true})
  const result = await $.command.run({command:'local-voice', args:'settings', origin:{kind:'composer'}, presentation:{isFullscreen:false, columns:80}})
  expect(result.text).toContain('off')
})

test('other plugins cannot enable the microphone or inspect private settings', async $ => {
  const result = await $.command.run({command:'local-voice', args:'on', origin:{kind:'plugin', name:'other'}, presentation:{isFullscreen:false,columns:80}})
  expect(result.text).toContain('directly')
})

test('drift repair accepts only spaces at the original cursor, preserving the suffix', () => {
  const box = {text:'one  two',cursor:4}
  expect(sameDraftOrRepeats(box,{text:'one     two',cursor:7})).toBe(true)
  expect(sameDraftOrRepeats(box,{text:'one  two',cursor:5})).toBe(false)
  expect(sameDraftOrRepeats(box,{text:'one x two',cursor:5})).toBe(false)
  expect(sameDraftOrRepeats(box,{text:'one   six',cursor:5})).toBe(false)
  expect(sameDraftOrRepeats(box,{text:'one \t two',cursor:5})).toBe(false)
})


test('voice marker stays virtual at the UTF-16 caret and changes on release', () => {
  const offset = '🍎'.length
  expect(voiceMarker(offset, 'Listening')).toEqual({
    start:2, end:2, bold:true, virtualText:'●', color:'error',
  })
  expect(voiceMarker(offset, 'Finishing')).toEqual({
    start:2, end:2, bold:true, virtualText:'…', color:'warning',
  })
  expect(voiceMarker(0, 'Starting').virtualText).toBe('…')
})


test('empty drafts show the recording marker before a preview, with no second meter', () => {
  const empty = {draft:{text:'', cursor:0}, phase:'Listening' as const, preview:''}
  expect(previewRow(empty)?.marker?.virtualText).toBe('●')
  expect(previewRow({...empty, preview:'hello'})?.text).toBe('hello')
  expect(previewRow({...empty, phase:'Finishing'})?.marker?.virtualText).toBe('…')
  expect(previewRow({...empty, draft:{text:'hello', cursor:5}})).toBe(null)
  expect(previewRow()).toBe(null)
})

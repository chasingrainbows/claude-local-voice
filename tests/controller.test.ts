import {expect, test} from 'claude-code/testing'
import type {Child, ChildPiece, PromptBox} from 'claude-code'
import {Voice, type Host} from '../hooks/controller'

function fixture(refusals: string[] = []) {
  const voice = new Voice()
  const sent: string[] = [], inserted: string[] = [], notices: string[] = []
  const jobs = new Set<{time:number; fn:()=>void}>()
  let now = 0, closed = 0, opens = 0
  let draft: PromptBox = {text:'test', cursor:4}
  let deliver: (piece:ChildPiece) => void = () => { throw Error('Not reading') }
  let heartbeat = () => {}
  const host: Host = {
    now: async () => now,
    after(ms,fn) {
      const job = {time:now+ms,fn}
      jobs.add(job)
      return {cancel(){jobs.delete(job)}}
    },
    every: (_, fn) => {heartbeat = fn; return {cancel(){heartbeat=()=>{}}}}, refresh() {}, toast: message => notices.push(message),
    open: async () => {opens++; return {token:'test' as unknown as Child}},
    close: async () => {closed++}, send: async (_, line) => {sent.push(line)},
    read: () => new Promise(resolve => {deliver=resolve}),
    draft: async () => draft,
    insert: async (text, repair) => {
      const refusal = refusals.shift()
      if (refusal) return {isFilled:false, refusal}
      inserted.push(text)
      if (repair) draft = repair
      return {isFilled:true}
    },
  }
  async function advance(ms: number) {
    now += ms
    for (const job of [...jobs]) if (job.time<=now) {jobs.delete(job);job.fn()}
    for (let i=0;i<6;i++) await Promise.resolve()
  }
  async function hold() {
    for (const ms of [0,450,35,35,35]) {
      await advance(ms)
      const pos = draft.cursor
      draft = await voice.edit(host, {...draft, start:pos, end:pos, origin:{kind:'composer'},key:{key:'space'},inputText:' '}) ?? {text:draft.text+' ', cursor:pos+1}
    }
    await advance(0)
  }
  async function event(type:string, text='') {
    deliver({stream:'stdout', text:JSON.stringify({type,text})+'\n'})
    await advance(0)
  }
  async function burst(spaces: string) {
    const pos = draft.cursor
    draft = await voice.edit(host, {...draft, start:pos, end:pos, origin:{kind:'composer'}, inputText:spaces}) ??
      {text:draft.text+spaces, cursor:pos+spaces.length}
  }
  async function redraw() {
    const pos = draft.cursor
    await voice.edit(host, {...draft, start:pos, end:pos, origin:{kind:'composer'}, inputText:''})
  }
  return {voice, sent, inserted, notices, advance, hold, event, burst, redraw,
    box:()=>draft, leak:(spaces:string)=>{draft={text:draft.text+spaces,cursor:draft.cursor+spaces.length}}, pulse:()=>heartbeat(), opens:()=>opens, closed:()=>closed, change:()=>{draft={text:'new',cursor:3}}}
}

test('demo and disabled mode never start a helper',async () => {
  const f = fixture()
  await f.hold()
  f.voice.command('demo')
  await f.hold()
  await f.advance(210)
  expect(f.inserted.length).toBe(1)
  expect(f.opens()).toBe(0)
})

test('release stops capture and inserts only a final, not a preview',async () => {
  const f = fixture()
  f.voice.command('on')
  f.voice.command('language ru')
  await f.hold()
  await f.event('recording')
  await f.event('partial','try')
  expect(f.voice.active?.preview).toBe('try')
  expect(f.inserted.length).toBe(0)
  await f.advance(210)
  expect(f.sent[1]).toBe('stop\n')
  expect(JSON.parse(f.sent[0]!).language).toBe('ru')
  await f.event('final','ready')
  expect(f.inserted).toEqual([' ready'])
  expect(f.closed()).toBe(1)
})

test('discard late results on Escape, modified drafts, errors and timeout',async () => {
  for (const reason of ['escape','edit','error','timeout']) {
    const f = fixture()
    f.voice.command('on')
    await f.hold()
    await f.advance(200)
    if (reason==='escape') f.voice.cancel(true)
    if (reason==='edit') f.change()
    if (reason==='error') await f.event('error','Access denied')
    if (reason==='timeout') await f.advance(31000)
    await f.event('final','late')
    expect(f.inserted).toEqual([])
    expect(f.closed()).toBe(1)
  }
})

test('no timer can renew the microphone lease without fresh repeats', async () => {
  const f = fixture()
  f.voice.command('on')
  await f.hold()
  f.pulse()
  f.pulse()
  f.pulse()
  expect(f.sent.filter(line => line === 'hold\n').length).toBe(1)
  f.voice.cancel(true)
  expect(f.closed()).toBe(1)
})

test('changing language during a demo cannot open the microphone', async () => {
  const f = fixture()
  f.voice.command('on')
  f.voice.command('demo')
  f.voice.command('language de')
  await f.hold()
  await f.advance(210)
  expect(f.opens()).toBe(0)
  expect(f.inserted.length).toBe(1)
})

test('status distinguishes silence, editor refusal and successful insertion without retaining text', async () => {
  for (const outcome of ['silence', 'changed', 'inserted', 'no signal']) {
    const f = fixture()
    f.voice.command('on')
    await f.hold()
    await f.advance(210)
    if (outcome === 'changed') f.change()
    if (outcome === 'no signal') await f.event('error','No input signal. Private details')
    else await f.event('final',outcome === 'silence' ? '' : 'Private details')
    const status = f.voice.command('status')
    expect(status.includes('Private details')).toBe(false)
    expect(status).toContain(outcome === 'no signal' ? 'No input signal' : outcome === 'silence' ? 'no words' : outcome === 'changed' ? 'Draft changed' : 'Inserted')
  }
})

test('a long hold with batched repeats stays at the original cursor and inserts once', async () => {
  const f = fixture()
  f.voice.command('on')
  await f.hold()
  await f.event('recording')
  await f.event('partial','preview')
  for (let n=0; n<80; n++) {
    await f.advance(60)
    await f.burst(n % 2 ? '   ' : ' ')
    expect(f.box()).toEqual({text:'test',cursor:4})
  }
  expect(f.opens()).toBe(1)
  await f.advance(210)
  await f.event('final','finished')
  expect(f.inserted).toEqual([' finished'])
})

test('unkeyed whitespace cannot start dictation or swallow a genuine edit', async () => {
  const f = fixture()
  f.voice.command('on')
  await f.burst('    ')
  expect(f.opens()).toBe(0)
  expect(f.box().text).toBe('test    ')
  await f.hold()
  await f.burst('  new input')
  expect(f.closed()).toBe(1)
  expect(f.box().text).toBe('test      new input')
})

test('individual repeats refresh the hold and late spaces do not discard speech', async () => {
  const f = fixture()
  f.voice.command('on')
  expect(f.voice.repeat()).toBe(false)
  await f.hold()
  for (let i=0; i<35; i++) {
    await f.advance(75)
    expect(f.voice.repeat()).toBe(true)
  }
  f.leak('   ')
  await f.advance(210)
  expect(f.voice.repeat()).toBe(false)
  await f.event('final','finished')
  expect(f.box()).toEqual({text:'test finished', cursor:13})
  expect(f.sent.filter(x => x==='stop\n').length).toBe(1)
})

test('terminal redraws preserve capture; retry only when the editor was absent', async () => {
  for (const reason of ['no_composer', 'unanswered', 'dialog']) {
    const f = fixture([reason])
    f.voice.command('on')
    await f.hold()
    await f.event('partial','preview')
    await f.redraw()
    expect(f.voice.active?.preview).toBe('preview')
    await f.advance(210)
    await f.event('final','finished')
    await f.advance(150)
    expect(f.inserted.length).toBe(reason === 'no_composer' ? 1 : 0)
  }
})

test('the warm helper starts once, receives two stop requests and expires', async () => {
  const f = fixture()
  f.voice.command('on')
  for (let n=0; n<2; n++) {
    await f.hold()
    await f.event('recording')
    await f.advance(210)
    await f.event('ready')
    await f.event('final','finished')
    await f.advance(1000)
  }
  expect(f.opens()).toBe(1)
  expect(f.inserted.length).toBe(2)
  expect(f.sent.filter(line => line === 'stop\n').length).toBe(2)
  expect(f.closed()).toBe(0)
  await f.advance(45000)
  expect(f.closed()).toBe(1)
})

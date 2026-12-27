import type { Register } from 'claude-code'
import { Voice } from './controller'
import { type Phase, parseSettings, previewRow, voiceMarker } from './voice'

export const register: Register = on => {
  const voice = new Voice()
  let preview = ''
  let markerPhase: Phase | undefined
  on('session.start', async ($, e, next) => {
    if (e.surface === 'terminal' && e.isInteractive) {
      voice.settings = parseSettings(await $.store.get('preferences'))
      await $.command.register({name:'local-voice', description:'Local dictation: setup, on, off, demo, settings, status, language or vocabulary'})
    }
    return next(e)
  })
  on('command.run', {command:'local-voice'}, async ($, e) => {
    if (e.origin.kind !== 'composer') return {text:'Run Local Voice directly at the terminal prompt.'}
    if (e.args.trim() === 'setup') {
      voice.cancel()
      voice.closeIdle()
      const root = $.plugin.root
      const result = await $.process.run(['/bin/bash', `${root}/native/setup.sh`], {cwd:root, timeoutMs:600000})
      return {text:result.exitCode === 0 ? 'Ready. Run /local-voice on.' : `Setup failed: ${result.stderr.slice(-400)}`}
    }
    const previous = voice.settings
    const text = voice.command(e.args)
    if (previous !== voice.settings) await $.store.set('preferences', voice.settings)
    return {text}
  })
  on('prompt.edit', async ($, e, next) => {
    if (!voice.settings.enabled && !voice.demo) return next(e)
    const result = await voice.edit({
      now: () => $.clock.now(),
      after: (ms, fn) => $.clock.after(ms, fn),
      every: (ms, fn) => $.clock.every(ms, fn),
      refresh: () => {
        const s = voice.active
        const phase = voice.demo ? 'Voice test' : s?.phase
        const meter = s?.phase === 'Listening' && s.level ? ` ${s.level}` : ''
        $.ui.status(s ? `Local Voice: ${phase}${meter} · Esc to cancel` : undefined)
        // Level ticks only update the pinned status, not the prompt area.
        const text = s?.preview ?? ''
        const phaseChanged = markerPhase !== s?.phase
        if (phaseChanged) {
          markerPhase = s?.phase
          const paint = s && s.draft.text
            ? {text:s.draft.text, decorations:[voiceMarker(s.draft.cursor, s.phase)]}
            : {decorations:[]}
          // Decoration support is optional. It must not block capture or insertion.
          void $.prompt.paint(paint).catch(() => {})
        }
        if (phaseChanged || text !== preview) {
          preview = text
          $.ui.invalidate('ui.render')
        }
      },
      toast: message => $.ui.toast(message),
      open: () => $.process.open({argv: ['/bin/sh', `${$.plugin.root}/native/run.sh`], cwd: $.plugin.root}),
      close: token => $.process.close({token}),
      send: (token, text) => $.process.send({token, text}),
      read: token => $.process.read({token}),
      draft: () => $.prompt.read(),
      insert: (text, repair) => repair
        ? $.prompt.fill({text:repair.text, cursor:repair.cursor, mode:'replace'})
        : $.prompt.fill({text, mode:'insert'}),
    }, e)
    const s = voice.active
    if (result && s && result.text) {
      return {...result, decorations:[voiceMarker(result.cursor, s.phase)]}
    }
    return result ?? next(e)
  })
  on('ui.key', {component:'Prompt', key:['space', ' ']}, (_, e, next) => {
    if (e.ctrl || e.meta || e.shift || !voice.repeat()) return next(e)
    return {}
  })
  on('ui.key', {component:'Prompt', key:'escape'}, ($, e, next) => {
    if (!voice.active) return next(e)
    voice.cancel(true)
    return {}
  })
  on('prompt.submit', (_, e, next) => {
    if (e.origin.kind === 'composer') voice.cancel(true, 'Cancelled: prompt submitted.')
    return next(e)
  })
  on('prompt.change', (_, e, next) => {
    // The engine can redraw a temporary draft while a turn is running.
    // The final fill checks the current text and cursor again.
    if (voice.active && e.origin.kind === 'engine') return next(e)
    if (e.origin.kind === 'plugin' && e.origin.name === 'local-voice') return next(e)
    voice.cancel(true, 'Cancelled: the editor changed the draft.')
    return next(e)
  })
  on('session.stop', ($, e, next) => { voice.cancel(true); return next(e) })
  on('session.end', (_, e, next) => { voice.cancel(true); voice.closeIdle(); return next(e) })
  on('ui.render', {component:'AbovePrompt'}, ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.hasSurvey) return next(e)
    const row = previewRow(voice.active)
    if (!row) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box gap="sm">
        {row.marker && <Text bold color={row.marker.color}>{'  ' + row.marker.virtualText}</Text>}
        {row.text !== '' && <Text dimColor>{row.text}</Text>}
      </Box>
    )
  })
}

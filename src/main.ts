import { mount } from 'svelte'
import './app.css'
import { parsePublicPath, publicServer } from './public/public-path.ts'
import { initI18n } from './lib/i18n/core.svelte.ts'

const target = document.getElementById('app')!

// /p/:slug — the anonymous public reader (M3). Mounted INSTEAD of the
// app: no session boots, no account is loaded, so the logged-in token
// can never reach a public endpoint.
const pub = typeof location !== 'undefined' ? parsePublicPath(location.pathname) : null

// The language (Settings → Geral → Idioma) resolves first, so an English
// reader never sees a flash of pt-BR: the en catalog chunk loads in
// parallel with the view chunk.
const i18nReady = initI18n()

/** The view chunk, with its theme on the page before anything mounts: the
 *  colours load first when this device does not have them yet. */
async function ready<M extends { theme: { init(): Promise<void> | void } }>(view: Promise<M>): Promise<M> {
  const m = await view
  await Promise.all([m.theme.init(), i18nReady])
  return m
}

const app = pub
  ? ready(import('./public/PublicReader.svelte')).then((m) =>
      mount(m.default, {
        target,
        props: {
          ...pub,
          server: publicServer((import.meta.env.VITE_LUMI_SERVER_URL as string | undefined) || null, location.origin),
        },
      }),
    )
  : ready(import('./App.svelte')).then((m) => mount(m.default, { target }))

export default app

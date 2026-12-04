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

const app = pub
  ? Promise.all([import('./public/PublicReader.svelte'), i18nReady]).then(([m]) =>
      mount(m.default, {
        target,
        props: {
          ...pub,
          server: publicServer((import.meta.env.VITE_LUMI_SERVER_URL as string | undefined) || null, location.origin),
        },
      }),
    )
  : Promise.all([import('./App.svelte'), i18nReady]).then(([m]) => mount(m.default, { target }))

export default app

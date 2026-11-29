import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
// Fonts are bundled, not loaded from Google: the build emits the woff2 files under its own base
// path, so the published tutorial (on yadflow.com it is copied to /tutorial/) asks no third party
// for them. Only the weights the pages use, Latin subset.
import '@fontsource/space-grotesk/latin-400.css'
import '@fontsource/space-grotesk/latin-500.css'
import '@fontsource/space-grotesk/latin-600.css'
import '@fontsource/space-grotesk/latin-700.css'
import '@fontsource/noto-sans/latin-400.css'
import '@fontsource/noto-sans/latin-500.css'
import '@fontsource/noto-sans/latin-600.css'
import '@fontsource/noto-sans/latin-700.css'
// The icon font with the weight and FILL axes (Icon.tsx sets FILL), as Google served it.
import '@fontsource-variable/material-symbols-outlined/fill.css'
import './index.css'
import App from './App'

// HashRouter (not BrowserRouter): the tutorial is published as static files on
// GitHub Pages alongside the report (/yadflow/) and the overview app
// (/yadflow/app/). Pages only honors a single root-level 404.html, so a
// path-based router would 404 on a refreshed or shared lesson URL. Hash routing
// keeps deep links working with no server rewrite and no per-site 404 fallback.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
)

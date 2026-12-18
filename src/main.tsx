import '../shared/i18n/bootstrap.mjs'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import './enhancements.css'
import './styles/visual-system.css'
import '../shared/shell/design.css'
import '../shared/theme/controls.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

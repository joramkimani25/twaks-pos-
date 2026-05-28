import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { registerSW } from 'virtual:pwa-register'
import { AuthProvider } from './context/AuthContext'
import { OfflineProvider } from './context/OfflineContext'
import App from './App'
import './index.css'

// Prompt mode: never auto-reload. Show a toast when an update is ready,
// and activate it on next page open (no jarring mid-session reload).
registerSW({
  onNeedRefresh() {
    // A new service worker is ready — activate on next browser open.
    // We intentionally do NOT call location.reload() here to avoid
    // the page "disappearing" mid-session.
  },
  onOfflineReady() {
    // App cached and ready for offline use — silently OK.
  },
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <OfflineProvider>
        <App />
        <Toaster
          position="top-right"
          toastOptions={{
            style: {
              background: '#1e2d4d',
              color: '#e8e8e8',
              border: '1px solid #2a3f6a',
            },
            success: { iconTheme: { primary: '#c07b3e', secondary: '#fff' } },
            error:   { iconTheme: { primary: '#ef4444', secondary: '#fff' } },
          }}
        />
        </OfflineProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
)

import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

/** Shows a readable message instead of a blank window if rendering breaks. */
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ui] render error', error, info)
  }

  render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div style={{ padding: 40, fontFamily: 'Segoe UI, sans-serif', color: '#eee8dc' }}>
          <h1 style={{ fontSize: 16, marginBottom: 8 }}>Meetsum hit a problem while drawing the interface</h1>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, color: '#87919a' }}>
            {this.state.error.message}
          </pre>
          <p style={{ fontSize: 12, color: '#87919a' }}>Restart the app. Details are in the developer console.</p>
        </div>
      )
    }
    return this.props.children
  }
}

function Root(): React.ReactElement {
  // The preload bridge must be present before any hooks touch it.
  if (typeof window.meetsum === 'undefined') {
    return (
      <div style={{ padding: 40, fontFamily: 'Segoe UI, sans-serif', color: '#eee8dc' }}>
        <h1 style={{ fontSize: 16, marginBottom: 8 }}>The app bridge failed to load</h1>
        <p style={{ fontSize: 12, color: '#87919a' }}>
          Restart Meetsum. If the problem persists, reinstall the application.
        </p>
      </div>
    )
  }
  return <App />
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </React.StrictMode>
)

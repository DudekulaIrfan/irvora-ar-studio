import { Component, type ErrorInfo, type ReactNode } from 'react'
import { RotateCcw, TriangleAlert } from 'lucide-react'
import { sceneManager } from '../three/SceneManager'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
  detail: string | null
}

/**
 * Keeps a renderer/AR failure from blanking the whole app. "Retry viewer" rebuilds
 * the three.js view from the model library (which is stored in IndexedDB), so a
 * crashed canvas never costs the user their uploads.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, detail: null }

  static getDerivedStateFromError(error: Error): State {
    return { error, detail: null }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AR Studio] UI crashed:', error, info.componentStack)
    this.setState({ detail: info.componentStack ?? null })
  }

  private retry = () => {
    try {
      sceneManager.recover()
    } catch (error) {
      console.warn('[AR Studio] viewer recovery failed:', error)
    }
    this.setState({ error: null, detail: null })
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="grid min-h-[60dvh] place-items-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-red-400/30 bg-ink-900/80 p-5 text-center">
          <TriangleAlert size={22} className="mx-auto text-amber-300" />
          <h2 className="mt-2 text-sm font-bold text-white">Something went wrong in the viewer</h2>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            Your models are safe — they live in local storage, not in the crashed view. Retry rebuilds the viewer from them.
          </p>
          <p className="mt-2 break-words rounded-lg bg-black/40 p-2 font-mono text-[9px] leading-relaxed text-red-200/70">
            {this.state.error.message}
          </p>
          <div className="mt-3 flex justify-center gap-2">
            <button type="button" onClick={this.retry} className="btn-primary !text-xs">
              <RotateCcw size={12} /> Retry viewer
            </button>
            <button type="button" onClick={() => window.location.reload()} className="btn-ghost !text-xs">
              Reload app
            </button>
          </div>
        </div>
      </div>
    )
  }
}

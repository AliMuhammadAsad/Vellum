'use client'

import React from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'

interface StudioErrorBoundaryProps {
  studioName: string
  children: React.ReactNode
}

interface StudioErrorBoundaryState {
  hasError: boolean
  message: string
  resetKey: number
}

export class StudioErrorBoundary extends React.Component<
  StudioErrorBoundaryProps,
  StudioErrorBoundaryState
> {
  constructor(props: StudioErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, message: '', resetKey: 0 }
  }

  static getDerivedStateFromError(error: Error): Partial<StudioErrorBoundaryState> {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-12 max-w-lg rounded-3xl border border-rose-200 bg-white p-8 text-center shadow-sm dark:border-rose-900/60 dark:bg-slate-900">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            {this.props.studioName} ran into an issue
          </h2>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{this.state.message}</p>
          <button
            onClick={() =>
              this.setState((prev) => ({
                hasError: false,
                message: '',
                resetKey: prev.resetKey + 1,
              }))
            }
            className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-600 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset {this.props.studioName}
          </button>
        </div>
      )
    }
    return <React.Fragment key={this.state.resetKey}>{this.props.children}</React.Fragment>
  }
}

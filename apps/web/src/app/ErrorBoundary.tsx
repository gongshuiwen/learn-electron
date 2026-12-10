import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { Button } from '@/components'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Renderer failed:', error, info.componentStack)
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-8 text-center text-foreground">
          <h1 className="text-2xl font-semibold tracking-tight">页面暂时无法显示</h1>
          <p role="alert" className="text-sm leading-6 text-muted-foreground">
            界面发生了错误，请重新加载后再试。
          </p>
          <Button onClick={() => window.location.reload()}>重新加载</Button>
        </main>
      )
    }

    return this.props.children
  }
}

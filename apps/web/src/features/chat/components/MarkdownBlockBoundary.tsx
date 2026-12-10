import { Component, type ReactNode } from 'react'
import { CircleAlert, RotateCcw } from 'lucide-react'

type BoundaryProps = {
  raw: string
  label?: string
  children: ReactNode
}

type BoundaryState = {
  hasError: boolean
  retryCount: number
}

/**
 * 局部 Markdown 渲染块错误边界：
 * 单块内容异常时仅降级该块并保留可展开原文与重试入口，不影响同条回复中的其余内容。
 */
export class MarkdownBlockBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { hasError: false, retryCount: 0 }

  static getDerivedStateFromError(): Partial<BoundaryState> {
    return { hasError: true }
  }

  override componentDidUpdate(prevProps: BoundaryProps): void {
    if (this.state.hasError && prevProps.raw !== this.props.raw) {
      this.setState({ hasError: false })
    }
  }

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <div
        className="markdown-fallback overflow-hidden rounded-lg border border-border border-s-[2.5px] border-s-destructive-text bg-card text-sm"
        role="status"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 bg-destructive-soft px-3 py-2 text-xs text-destructive-text">
          <span className="flex min-w-0 items-center gap-1.5">
            <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
            <span>{this.props.label ?? '这段内容暂时无法渲染，已保留原文。'}</span>
          </span>
          <button
            type="button"
            className="inline-flex min-h-[26px] shrink-0 items-center gap-1 rounded-sm px-2 text-xs text-foreground transition-colors duration-100 hover:bg-accent"
            onClick={() =>
              this.setState((current) => ({
                hasError: false,
                retryCount: current.retryCount + 1,
              }))
            }
          >
            <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
            <span>重试</span>
          </button>
        </div>
        <details className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          <summary className="inline-flex items-center font-medium text-muted-foreground hover:text-foreground">
            查看原文
          </summary>
          <pre
            className="thin-scroll mt-2 max-h-60 overflow-auto rounded-md border border-border bg-muted p-2.5 text-sm leading-relaxed text-foreground"
            tabIndex={0}
          >
            <code>{this.props.raw}</code>
          </pre>
        </details>
      </div>
    )
  }
}

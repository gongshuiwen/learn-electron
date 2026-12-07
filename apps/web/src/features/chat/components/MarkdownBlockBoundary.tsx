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
      <div className="markdown-fallback" role="status">
        <div className="markdown-fallback-header">
          <span className="markdown-fallback-title">
            <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{this.props.label ?? '这段内容暂时无法渲染，已保留原文。'}</span>
          </span>
          <button
            type="button"
            className="markdown-fallback-retry"
            onClick={() =>
              this.setState((current) => ({
                hasError: false,
                retryCount: current.retryCount + 1,
              }))
            }
          >
            <RotateCcw className="size-3 shrink-0" aria-hidden="true" />
            <span>重试</span>
          </button>
        </div>
        <details className="markdown-fallback-raw">
          <summary>查看原文</summary>
          <pre tabIndex={0}>
            <code>{this.props.raw}</code>
          </pre>
        </details>
      </div>
    )
  }
}

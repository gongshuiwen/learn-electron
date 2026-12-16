import { Component, type ReactNode } from 'react'
import { ChevronRight, CircleAlert, RotateCcw } from 'lucide-react'
import { Button } from '../../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../ui/collapsible'
import { InlineBanner } from '../status'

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
      <div className="markdown-fallback overflow-hidden rounded-lg border border-border border-s-[2.5px] border-s-destructive-text bg-card text-sm">
        <InlineBanner
          kind="error"
          strip
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border-b-border text-xs"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
            <span>{this.props.label ?? '这段内容暂时无法渲染，已保留原文。'}</span>
          </span>
          <Button
            variant="ghost"
            size="xs"
            className="min-h-[26px] font-normal text-foreground"
            onClick={() =>
              this.setState((current) => ({
                hasError: false,
                retryCount: current.retryCount + 1,
              }))
            }
          >
            <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
            <span>重试</span>
          </Button>
        </InlineBanner>
        <Collapsible className="px-3 py-2 text-xs text-muted-foreground">
          <CollapsibleTrigger className="group inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground">
            <ChevronRight
              className="size-3.5 shrink-0 transition-transform duration-100 group-aria-expanded:rotate-90"
              aria-hidden="true"
            />
            <span>查看原文</span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre
              className="thin-scroll mt-2 max-h-60 overflow-auto rounded-md border border-border bg-muted p-2.5 text-code leading-relaxed text-foreground"
              tabIndex={0}
            >
              <code>{this.props.raw}</code>
            </pre>
          </CollapsibleContent>
        </Collapsible>
      </div>
    )
  }
}

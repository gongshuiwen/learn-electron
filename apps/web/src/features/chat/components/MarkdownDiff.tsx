import type { ComponentProps } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { highlightCode } from '../code-highlight'
import { remarkDiff, type DocumentMode, type MarkdownPreview } from '../markdown-diff'
import { isCalloutKind, rehypeGfmCallout } from '../rehype-gfm-callout'
import { MarkdownCallout } from './MarkdownCallout'

const rehypePlugins: ComponentProps<typeof ReactMarkdown>['rehypePlugins'] = [rehypeGfmCallout]

function extractText(node: unknown): string {
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(extractText).join('')
  return ''
}

const components: Components = {
  blockquote: ({ node: _node, children, ...props }) => {
    const rawKind = (props as Record<string, unknown>)['data-callout']
    if (isCalloutKind(rawKind)) {
      return <MarkdownCallout kind={rawKind}>{children}</MarkdownCallout>
    }
    return <blockquote {...props}>{children}</blockquote>
  },
  table: ({ children }) => (
    <div className="table-scroll" tabIndex={0} role="region" aria-label="文档表格">
      <table>{children}</table>
    </div>
  ),
  img: ({ alt }) => <span>〔图片{alt ? ' · ' + alt : ''}〕</span>,
  // 弱化虚线下划线，避免与 ins.diff-edit 的 2px 实底新增下划线混淆。
  a: ({ children }) => (
    <span className="text-muted-foreground underline decoration-dotted decoration-1 underline-offset-2">
      {children}
    </span>
  ),
  pre: ({ children }) => (
    <pre className="md-diff-code thin-scroll overflow-x-auto rounded-lg border border-border bg-muted p-3 text-sm">
      {children}
    </pre>
  ),
  code: ({ className, children, ...props }) => {
    const language = /^language-([\w+-]+)/i.exec(className ?? '')?.[1]
    if (!language) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      )
    }
    const raw = extractText(children).replace(/\n$/, '')
    const tokens = highlightCode(raw, language)
    return (
      <code className={className} {...props}>
        {tokens.map((token, index) =>
          token.kind === 'plain' ? (
            token.text
          ) : (
            <span key={index} className={`tok-${token.kind}`}>
              {token.text}
            </span>
          ),
        )}
      </code>
    )
  },
}

export default function MarkdownDiff({
  preview,
  mode,
}: {
  preview: MarkdownPreview
  mode: DocumentMode
}) {
  const content = mode === 'before' ? preview.before : preview.after
  if (!content && (mode !== 'compare' || !preview.before))
    return <div className="p-4 text-sm text-muted-foreground">此版本没有对应内容</div>
  return (
    <article className="markdown mx-auto w-full max-w-(--reading-width) px-4 py-4 text-base wrap-anywhere">
      <ReactMarkdown
        components={components}
        skipHtml
        remarkPlugins={mode === 'compare' ? [remarkGfm, [remarkDiff, preview.before]] : [remarkGfm]}
        rehypePlugins={rehypePlugins}
      >
        {content}
      </ReactMarkdown>
    </article>
  )
}

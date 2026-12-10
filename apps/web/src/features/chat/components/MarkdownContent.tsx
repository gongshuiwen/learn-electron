import { memo, useMemo, useState, type ComponentProps, type CSSProperties } from 'react'
import 'katex/dist/katex.min.css'
import {
  ChevronDown,
  CircleAlert,
  Download,
  Info,
  Lightbulb,
  OctagonAlert,
  TriangleAlert,
  WrapText,
} from 'lucide-react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { CopyButton, iconButtonVariants } from '@/components'
import { cn } from '@/lib'
import { classifyDiffLine, formatCodeLanguage, highlightCode } from '../code-highlight'
import { prepareMarkdownContent, splitMarkdownBlocks } from '../markdown-blocks'
import { codeFilename, downloadTextFile } from '../markdown-export'
import { rehypeGfmCallout, type CalloutKind } from '../rehype-gfm-callout'
import { rehypeKatexCsp } from '../rehype-katex-csp'
import { MarkdownBlockBoundary } from './MarkdownBlockBoundary'
import { MarkdownTable } from './MarkdownTable'
import { MermaidBlock } from './MermaidBlock'

const remarkPlugins: ComponentProps<typeof ReactMarkdown>['remarkPlugins'] = [remarkGfm, remarkMath]

const thinkingRehypePlugins: ComponentProps<typeof ReactMarkdown>['rehypePlugins'] = [
  rehypeKatexCsp,
]

const contentRehypePlugins: ComponentProps<typeof ReactMarkdown>['rehypePlugins'] = [
  rehypeKatexCsp,
  rehypeGfmCallout,
]

const calloutMeta: Record<
  CalloutKind,
  {
    tone: 'info' | 'success' | 'important' | 'warning' | 'danger'
    label: string
    Icon: typeof Info
  }
> = {
  note: { tone: 'info', label: '说明', Icon: Info },
  tip: { tone: 'success', label: '提示', Icon: Lightbulb },
  important: { tone: 'important', label: '重要', Icon: CircleAlert },
  warning: { tone: 'warning', label: '注意', Icon: TriangleAlert },
  caution: { tone: 'danger', label: '警示', Icon: OctagonAlert },
}

function isCalloutKind(value: unknown): value is CalloutKind {
  return typeof value === 'string' && Object.hasOwn(calloutMeta, value)
}

function resolveTdAlign(style: CSSProperties | undefined): 'right' | 'center' | undefined {
  const raw = typeof style?.textAlign === 'string' ? style.textAlign.toLowerCase() : undefined
  if (raw === 'right' || raw === 'end') return 'right'
  if (raw === 'center') return 'center'
  return undefined
}

const thinkingComponents: Components = {
  a: ({ node: _node, children, href, ...props }) => {
    const external = typeof href === 'string' && !href.startsWith('#')
    return (
      <a
        href={href}
        target={external ? '_blank' : undefined}
        rel={external ? 'noreferrer' : undefined}
        {...props}
      >
        {children}
      </a>
    )
  },
  table: ({ children }) => (
    <div className="table-scroll" tabIndex={0} role="region" aria-label="表格">
      <table>{children}</table>
    </div>
  ),
  th: ({ node: _node, scope, children, ...props }) => (
    <th scope={scope ?? 'col'} {...props}>
      {children}
    </th>
  ),
  td: ({ node: _node, style, children, ...props }) => (
    <td style={style} data-align={resolveTdAlign(style)} {...props}>
      {children}
    </td>
  ),
}

function countCodeLines(text: string): number {
  if (!text) return 0
  const trimmed = text.endsWith('\n') ? text.slice(0, -1) : text
  return trimmed ? trimmed.split('\n').length : 0
}

const collapsibleCodeLineLimit = 36

function CodeBlock({
  text,
  identifier,
  languageClass,
  streaming,
}: {
  text: string
  identifier: string
  languageClass?: string | undefined
  streaming: boolean
}) {
  const [wrapped, setWrapped] = useState(false)
  const [expanded, setExpanded] = useState(streaming)
  const normalizedLang = identifier.trim().toLocaleLowerCase()
  const isDiff = normalizedLang === 'diff' || normalizedLang === 'patch'
  const displayText = text.endsWith('\n') ? text.slice(0, -1) : text
  const diffLines = useMemo(() => {
    if (!isDiff) return null
    return displayText
      ? displayText.split('\n').map((line) => ({ line, ...classifyDiffLine(line) }))
      : []
  }, [isDiff, displayText])
  const tokens = useMemo(
    () => (isDiff ? [] : highlightCode(displayText, identifier)),
    [isDiff, displayText, identifier],
  )
  const lineCount = countCodeLines(text)
  const compact = !isDiff && lineCount > 0 && lineCount <= 3
  const collapsible = !streaming && lineCount > collapsibleCodeLineLimit
  const collapsed = collapsible && !expanded

  return (
    <div className="code-block" data-diff={isDiff || undefined} data-compact={compact || undefined}>
      <div className="code-header">
        {!compact ? (
          <span className="flex min-w-0 items-center gap-1.5 font-mono text-[0.71875rem] font-medium tracking-[0.01em] text-muted-foreground">
            <span className="min-w-0 truncate">{formatCodeLanguage(identifier)}</span>
            {collapsible ? (
              <span
                data-slot="code-header-meta"
                className="shrink-0 font-mono text-xs font-normal text-muted-foreground tabular-nums"
                aria-hidden="true"
              >
                {lineCount} 行
              </span>
            ) : null}
          </span>
        ) : null}
        <div className="code-header-actions">
          <button
            type="button"
            className={cn(
              iconButtonVariants({ size: 'xs' }),
              'code-wrap-toggle aria-pressed:bg-primary-soft aria-pressed:text-primary-text aria-pressed:inset-ring aria-pressed:inset-ring-primary-text/25',
            )}
            aria-label={wrapped ? '取消自动换行' : '自动换行'}
            aria-pressed={wrapped}
            title={wrapped ? '取消自动换行' : '自动换行'}
            onClick={() => setWrapped((value) => !value)}
          >
            <WrapText aria-hidden="true" />
          </button>
          <CopyButton text={text} subject="代码" />
          <button
            type="button"
            className={iconButtonVariants({ size: 'xs' })}
            aria-label="下载代码"
            title="下载代码"
            disabled={!text.trim()}
            onClick={() =>
              downloadTextFile(text, codeFilename(identifier), 'text/plain;charset=utf-8')
            }
          >
            <Download aria-hidden="true" />
          </button>
        </div>
      </div>
      <pre
        className="scroll-fade-x"
        tabIndex={0}
        data-wrap={wrapped || undefined}
        data-collapsed={collapsed || undefined}
      >
        <code className={languageClass}>
          {diffLines
            ? diffLines.map((entry, index) => (
                <span key={index} className="code-diff-line" data-diff={entry.diff}>
                  {entry.tokenKind === 'plain' ? (
                    entry.line
                  ) : (
                    <span className={`tok-${entry.tokenKind}`}>{entry.line}</span>
                  )}
                </span>
              ))
            : tokens.map((token, index) =>
                token.kind === 'plain' ? (
                  token.text
                ) : (
                  <span key={index} className={`tok-${token.kind}`}>
                    {token.text}
                  </span>
                ),
              )}
        </code>
      </pre>
      {collapsible ? (
        <button
          type="button"
          className="code-fold-toggle group relative flex w-full items-center justify-center gap-1.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground"
          aria-expanded={!collapsed}
          onClick={() => setExpanded((value) => !value)}
        >
          <ChevronDown
            className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-aria-expanded:rotate-180"
            aria-hidden="true"
          />
          <span>{collapsed ? `展开全部 ${lineCount} 行` : '收起代码'}</span>
        </button>
      ) : null}
    </div>
  )
}

function createContentComponents(streaming: boolean): Components {
  return {
    ...thinkingComponents,
    blockquote: ({ node: _node, children, ...props }) => {
      const rawKind = (props as Record<string, unknown>)['data-callout']
      if (isCalloutKind(rawKind)) {
        const { tone, label, Icon } = calloutMeta[rawKind]
        return (
          <aside className="markdown-callout" data-tone={tone} role="note">
            <div className="markdown-callout-title inline-flex items-center gap-1.5 text-[0.8125rem] leading-[1.35] font-semibold [&_svg]:size-[15px] [&_svg]:shrink-0">
              <Icon aria-hidden="true" />
              <span>{label}</span>
            </div>
            <div className="markdown-callout-body min-w-0 text-[0.935em] leading-[1.58]">
              {children}
            </div>
          </aside>
        )
      }
      return <blockquote {...props}>{children}</blockquote>
    },
    div: ({ node: _node, children, ...props }) => {
      const mathSource = (props as Record<string, unknown>)['data-math-source']
      if (typeof mathSource === 'string' && mathSource.length > 0) {
        return (
          <div className="math-block">
            <div
              className="math-block-scroll thin-scroll scroll-fade-x"
              tabIndex={0}
              role="region"
              aria-label="数学公式"
            >
              {children}
            </div>
            <span className="math-block-copy">
              <CopyButton text={mathSource} subject="公式" />
            </span>
          </div>
        )
      }
      return <div {...props}>{children}</div>
    },
    table: ({ children }) => <MarkdownTable>{children}</MarkdownTable>,
    pre: ({ node, children }) => {
      const code = node?.children[0]
      if (code?.type !== 'element' || code.tagName !== 'code') return <pre>{children}</pre>
      const classNames = code.properties.className
      const language = Array.isArray(classNames)
        ? classNames.find((name) => typeof name === 'string' && name.startsWith('language-'))
        : undefined
      const identifier = typeof language === 'string' ? language.slice('language-'.length) : ''
      const text = code.children.map((token) => (token.type === 'text' ? token.value : '')).join('')

      if (identifier.trim().toLocaleLowerCase() === 'mermaid') {
        return <MermaidBlock code={text} streaming={streaming} />
      }

      return (
        <CodeBlock
          text={text}
          identifier={identifier}
          languageClass={language}
          streaming={streaming}
        />
      )
    },
  }
}

const settledComponents = createContentComponents(false)
const streamingComponents = createContentComponents(true)

const MemoMarkdownBlock = memo(function MemoMarkdownBlock({
  block,
  streaming,
}: {
  block: string
  streaming: boolean
}) {
  return (
    <MarkdownBlockBoundary raw={block}>
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={contentRehypePlugins}
        skipHtml
        components={streaming ? streamingComponents : settledComponents}
      >
        {block}
      </ReactMarkdown>
    </MarkdownBlockBoundary>
  )
})

export function ThinkingMarkdown({
  content,
  streaming = false,
}: {
  content: string
  streaming?: boolean
}) {
  const prepared = useMemo(() => prepareMarkdownContent(content, streaming), [content, streaming])
  return (
    <MarkdownBlockBoundary raw={content}>
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={thinkingRehypePlugins}
        skipHtml
        components={thinkingComponents}
      >
        {prepared}
      </ReactMarkdown>
    </MarkdownBlockBoundary>
  )
}

export default function MarkdownContent({
  content,
  streaming = false,
}: {
  content: string
  streaming?: boolean
}) {
  const prepared = useMemo(() => prepareMarkdownContent(content, streaming), [content, streaming])
  const blocks = useMemo(() => splitMarkdownBlocks(prepared), [prepared])
  const lastIndex = blocks.length - 1

  return (
    <>
      {blocks.map((block, index) => (
        <MemoMarkdownBlock key={index} block={block} streaming={streaming && index === lastIndex} />
      ))}
    </>
  )
}

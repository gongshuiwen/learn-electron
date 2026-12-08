import { memo, useMemo, useState, type ComponentProps } from 'react'
import 'katex/dist/katex.min.css'
import { Download, WrapText } from 'lucide-react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { CopyButton } from '@/components'
import { formatCodeLanguage, highlightCode } from '../code-highlight'
import { prepareMarkdownContent, splitMarkdownBlocks } from '../markdown-blocks'
import { codeFilename, downloadTextFile } from '../markdown-export'
import { rehypeKatexCsp } from '../rehype-katex-csp'
import { MarkdownBlockBoundary } from './MarkdownBlockBoundary'
import { MarkdownTable } from './MarkdownTable'
import { MermaidBlock } from './MermaidBlock'

const remarkPlugins: ComponentProps<typeof ReactMarkdown>['remarkPlugins'] = [remarkGfm, remarkMath]

const rehypePlugins: ComponentProps<typeof ReactMarkdown>['rehypePlugins'] = [rehypeKatexCsp]

const thinkingComponents: Components = {
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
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
}

function countCodeLines(text: string): number {
  if (!text) return 0
  const trimmed = text.endsWith('\n') ? text.slice(0, -1) : text
  return trimmed ? trimmed.split('\n').length : 0
}

function CodeBlock({
  text,
  identifier,
  languageClass,
}: {
  text: string
  identifier: string
  languageClass?: string | undefined
}) {
  const [wrapped, setWrapped] = useState(false)
  const tokens = useMemo(() => highlightCode(text, identifier), [text, identifier])
  const lineCount = countCodeLines(text)

  return (
    <div className="code-block">
      <div className="code-header">
        <span className="code-language">
          <span className="code-language-name">{formatCodeLanguage(identifier)}</span>
          {lineCount > 0 ? (
            <span className="code-header-meta" aria-hidden="true">
              · {lineCount} 行
            </span>
          ) : null}
        </span>
        <div className="code-header-actions">
          <button
            type="button"
            className="icon-button code-wrap-toggle"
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
            className="icon-button"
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
      <pre tabIndex={0} data-wrap={wrapped || undefined}>
        <code className={languageClass}>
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
      </pre>
    </div>
  )
}

function createContentComponents(streaming: boolean): Components {
  return {
    ...thinkingComponents,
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

      return <CodeBlock text={text} identifier={identifier} languageClass={language} />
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
        rehypePlugins={rehypePlugins}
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
        rehypePlugins={rehypePlugins}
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

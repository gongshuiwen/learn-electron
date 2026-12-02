import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { CopyButton } from '@/components'
import { formatCodeLanguage, highlightCode } from '../code-highlight'

const plugins = [remarkGfm]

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
}

const components: Components = {
  ...thinkingComponents,
  pre: ({ node, children }) => {
    const code = node?.children[0]
    if (code?.type !== 'element' || code.tagName !== 'code') return <pre>{children}</pre>
    const classNames = code.properties.className
    const language = Array.isArray(classNames)
      ? classNames.find((name) => typeof name === 'string' && name.startsWith('language-'))
      : undefined
    const identifier = typeof language === 'string' ? language.slice('language-'.length) : ''
    const text = code.children.map((token) => (token.type === 'text' ? token.value : '')).join('')
    const tokens = highlightCode(text, identifier)
    return (
      <div className="code-block">
        <div className="code-header">
          <span className="code-language">{formatCodeLanguage(identifier)}</span>
          <div className="code-header-actions">
            <CopyButton text={text} subject="代码" />
          </div>
        </div>
        <pre tabIndex={0}>
          <code className={language}>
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
  },
}

export function ThinkingMarkdown({ content }: { content: string }) {
  return (
    <ReactMarkdown remarkPlugins={plugins} skipHtml components={thinkingComponents}>
      {content}
    </ReactMarkdown>
  )
}

export default function MarkdownContent({ content }: { content: string }) {
  return (
    <ReactMarkdown remarkPlugins={plugins} skipHtml components={components}>
      {content}
    </ReactMarkdown>
  )
}

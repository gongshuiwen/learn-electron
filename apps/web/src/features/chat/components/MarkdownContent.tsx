import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { CopyButton } from '@/components'

const plugins = [remarkGfm]
const languages: Record<string, string> = {
  ts: 'TypeScript',
  typescript: 'TypeScript',
  js: 'JavaScript',
  javascript: 'JavaScript',
  json: 'JSON',
  html: 'HTML',
  css: 'CSS',
  bash: 'Bash',
  powershell: 'PowerShell',
}
const components: Components = {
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
  pre: ({ node, children }) => {
    const code = node?.children[0]
    if (code?.type !== 'element' || code.tagName !== 'code') return <pre>{children}</pre>
    const classNames = code.properties.className
    const language = Array.isArray(classNames)
      ? classNames.find((name) => typeof name === 'string' && name.startsWith('language-'))
      : undefined
    const identifier = typeof language === 'string' ? language.slice('language-'.length) : ''
    const text = code.children.map((token) => (token.type === 'text' ? token.value : '')).join('')
    return (
      <div className="code-block">
        <div className="code-header">
          <span>
            {(Object.hasOwn(languages, identifier) ? languages[identifier] : identifier) || '代码'}
          </span>
          <div className="code-header-actions">
            <CopyButton text={text} subject="代码" />
          </div>
        </div>
        <pre tabIndex={0}>{children}</pre>
      </div>
    )
  },
}

export default function MarkdownContent({ content }: { content: string }) {
  return (
    <ReactMarkdown remarkPlugins={plugins} skipHtml components={components}>
      {content}
    </ReactMarkdown>
  )
}

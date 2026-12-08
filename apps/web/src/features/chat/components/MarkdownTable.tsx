import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Copy, Download, Maximize2 } from 'lucide-react'
import { platform } from '@/platform'
import {
  downloadTextFile,
  extractTableData,
  formatTableAsCsv,
  formatTableAsMarkdown,
  formatTableAsTsv,
} from '../markdown-export'
import { MarkdownActionMenu } from './MarkdownActionMenu'
import { MarkdownFullscreenDialog } from './MarkdownFullscreenDialog'

export function MarkdownTable({ children }: { children: ReactNode }) {
  const tableRef = useRef<HTMLTableElement>(null)
  const [copiedFormat, setCopiedFormat] = useState<string | null>(null)
  const [copyError, setCopyError] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [dimensions, setDimensions] = useState<{ rows: number; cols: number } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  useLayoutEffect(() => {
    const table = tableRef.current
    if (!table) {
      setDimensions(null)
      return
    }
    const bodyRows = table.tBodies[0]?.rows.length ?? 0
    const headerCells = table.tHead?.rows[0]?.cells.length ?? table.rows[0]?.cells.length ?? 0
    const next = bodyRows > 0 && headerCells > 0 ? { rows: bodyRows, cols: headerCells } : null
    setDimensions((previous) =>
      previous?.rows === next?.rows && previous?.cols === next?.cols ? previous : next,
    )
  }, [children])

  async function copyTable(format: 'markdown' | 'csv' | 'tsv'): Promise<void> {
    const table = tableRef.current
    if (!table) return
    clearTimeout(timer.current)
    setCopyError(false)
    const data = extractTableData(table)
    const text =
      format === 'markdown'
        ? formatTableAsMarkdown(data)
        : format === 'csv'
          ? formatTableAsCsv(data)
          : formatTableAsTsv(data)
    try {
      await platform.copyText(text)
      setCopiedFormat(format)
      timer.current = setTimeout(() => setCopiedFormat(null), 1600)
    } catch {
      setCopiedFormat(null)
      setCopyError(true)
    }
  }

  function downloadTable(format: 'csv' | 'markdown'): void {
    const table = tableRef.current
    if (!table) return
    const data = extractTableData(table)
    if (format === 'csv') {
      downloadTextFile(formatTableAsCsv(data, true), 'table.csv', 'text/csv;charset=utf-8')
    } else {
      downloadTextFile(formatTableAsMarkdown(data), 'table.md', 'text/markdown;charset=utf-8')
    }
  }

  const copyItems = [
    {
      id: 'markdown',
      label: '复制为 Markdown',
      onSelect: () => copyTable('markdown'),
    },
    {
      id: 'csv',
      label: '复制为 CSV',
      onSelect: () => copyTable('csv'),
    },
    {
      id: 'tsv',
      label: '复制为 TSV',
      onSelect: () => copyTable('tsv'),
    },
  ]

  const downloadItems = [
    {
      id: 'csv',
      label: '下载 CSV',
      onSelect: () => downloadTable('csv'),
    },
    {
      id: 'markdown',
      label: '下载 Markdown',
      onSelect: () => downloadTable('markdown'),
    },
  ]

  const actionControls = (inDialog: boolean) => (
    <>
      <span className="relative inline-flex items-center gap-1">
        <MarkdownActionMenu
          label="复制表格"
          title={copiedFormat ? '表格已复制' : '复制表格'}
          buttonClassName={copiedFormat ? 'is-copied' : undefined}
          icon={copiedFormat ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          items={copyItems}
        />
        <span className="sr-only" role="status">
          {copiedFormat ? '已复制表格' : ''}
        </span>
        {copyError ? (
          <span className="copy-error" role="alert">
            复制失败
          </span>
        ) : null}
      </span>
      <MarkdownActionMenu
        label="下载表格"
        title="下载表格"
        icon={<Download aria-hidden="true" />}
        items={downloadItems}
      />
      {!inDialog ? (
        <button
          type="button"
          className="icon-button"
          aria-label="全屏查看表格"
          title="全屏查看"
          onClick={() => setFullscreen(true)}
        >
          <Maximize2 aria-hidden="true" />
        </button>
      ) : null}
    </>
  )

  return (
    <div className="markdown-table-card">
      <div className="table-header">
        <span className="table-header-label">
          <span className="table-header-title">表格</span>
          {dimensions ? (
            <span className="table-header-meta" aria-hidden="true">
              · {dimensions.rows} 行 × {dimensions.cols} 列
            </span>
          ) : null}
        </span>
        <div className="table-header-actions">{actionControls(false)}</div>
      </div>
      <div className="table-scroll scroll-fade-x" tabIndex={0} role="region" aria-label="表格">
        <table ref={tableRef}>{children}</table>
      </div>
      {fullscreen ? (
        <MarkdownFullscreenDialog
          title="表格详情"
          actions={actionControls(true)}
          onClose={() => setFullscreen(false)}
        >
          <div
            className="table-scroll table-fullscreen-scroll"
            tabIndex={0}
            role="region"
            aria-label="全屏表格"
          >
            <table>{children}</table>
          </div>
        </MarkdownFullscreenDialog>
      ) : null}
    </div>
  )
}

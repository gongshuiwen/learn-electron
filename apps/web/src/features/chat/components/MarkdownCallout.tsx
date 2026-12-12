import type { ReactNode } from 'react'
import { CircleAlert, Info, Lightbulb, OctagonAlert, TriangleAlert } from 'lucide-react'
import type { CalloutKind } from '../rehype-gfm-callout'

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

export function MarkdownCallout({ kind, children }: { kind: CalloutKind; children: ReactNode }) {
  const { tone, label, Icon } = calloutMeta[kind]
  return (
    <aside className="markdown-callout" data-tone={tone} role="note">
      <div className="markdown-callout-title inline-flex items-center gap-1.5 text-sm leading-[1.35] font-semibold [&_svg]:size-[15px] [&_svg]:shrink-0">
        <Icon aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="markdown-callout-body min-w-0 leading-[1.58]">{children}</div>
    </aside>
  )
}

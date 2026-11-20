import { lazy, memo, Suspense, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ArrowDown, CircleAlert, FileDiff, LoaderCircle, RotateCcw, Terminal } from 'lucide-react'
import type { Message, ApprovalRequest, Run } from '@/api/generated/schemas'
import { Button } from '@/components/ui/button'
import { CopyButton } from './CopyButton'

import { AttachmentList } from './AttachmentList'

const MarkdownContent = lazy(() => import('./MarkdownContent'))

const toolLabels = {
  list_files: '列目录',
  search_text: '搜索文本',
  read_file: '读文件',
  edit_file: '修改文件',
  create_file: '创建文件',
  delete_file: '删除文件',
  run_command: '执行命令',
}
const fileApprovalLabels = {
  edit_file: { heading: '审批文件修改', action: '修改', confirm: '批准并写入' },
  create_file: { heading: '审批创建文件', action: '创建', confirm: '批准并创建' },
  delete_file: { heading: '审批删除文件', action: '永久删除', confirm: '批准并删除' },
}
const toolStatuses = {
  running: '进行中',
  waiting_approval: '待审批',
  applying: '正在写入',
  completed: '已完成',
  rejected: '已拒绝',
  failed: '失败',
  interrupted: '已中断',
}

type ApprovalDecision = ((request: ApprovalRequest) => Promise<boolean>) | undefined

function stepStatus(step: NonNullable<Message['toolSteps']>[number]): string {
  if (step.status === 'applying') {
    if (step.tool === 'run_command') return '正在执行'
    if (step.tool === 'delete_file') return '正在删除'
  }
  return toolStatuses[step.status]
}

const MessageCard = memo(function MessageCard({
  message,
  decideApproval,
  run,
  reconnect,
  repairHref,
  regenerate,
  regenerateDisabled,
}: {
  message: Message
  decideApproval: ApprovalDecision
  run: Run | undefined
  reconnect: (() => void) | undefined
  repairHref: string | undefined
  regenerate: (() => Promise<boolean>) | undefined
  regenerateDisabled: boolean
}) {
  const steps = message.toolSteps
  const latest = steps?.at(-1)
  const approval = latest?.status === 'waiting_approval' ? latest.approval : undefined
  const command = latest?.tool === 'run_command'
  const fileLabels =
    fileApprovalLabels[
      latest?.tool === 'create_file' || latest?.tool === 'delete_file' ? latest.tool : 'edit_file'
    ]
  const finishReason =
    message.status === 'interrupted' ? (message.finishReason ?? run?.status) : undefined
  const serviceInterrupted = finishReason === 'interrupted'
  const copyable =
    message.role === 'assistant' &&
    message.status !== 'streaming' &&
    Boolean(message.content.trim())
  let statusText
  if (reconnect) statusText = '正在重连…'
  else if (message.status === 'interrupted') {
    if (serviceInterrupted)
      statusText = copyable ? '服务中断，已保留部分回复' : '回复因服务中断而结束'
    else if (finishReason === 'cancelled') statusText = '回复已停止'
    else if (finishReason === 'failed') statusText = run?.error ?? '生成失败'
    else statusText = '回复未完成'
  }

  return (
    <article
      className={`message message-${message.role}`}
      aria-label={message.role === 'user' ? '你的消息' : '助手回复'}
      tabIndex={message.role === 'assistant' ? -1 : undefined}
      data-streaming={message.status === 'streaming'}
    >
      <div className="message-content">
        {approval ? (
          <section aria-label={command ? '命令预览' : '补丁预览'} className="approval-card">
            <h3>
              {command ? <Terminal aria-hidden="true" /> : <FileDiff aria-hidden="true" />}
              {command ? '审批命令执行' : fileLabels.heading}
            </h3>
            {'program' in approval ? (
              <>
                <dl className="approval-meta">
                  <div>
                    <dt>程序</dt>
                    <dd aria-label="程序">{approval.program}</dd>
                  </div>
                  <div>
                    <dt>工作目录</dt>
                    <dd>{latest?.path}</dd>
                  </div>
                </dl>
                <p className="approval-note">
                  命令以当前 Windows 用户的权限运行，可能访问工作区之外的路径和网络。
                </p>
              </>
            ) : (
              <p className="break-all text-sm font-semibold">
                {fileLabels.action} {latest?.path}
              </p>
            )}
            <pre
              aria-label={command ? '命令参数' : '补丁差异'}
              tabIndex={0}
              className="tool-preview"
            >
              {'diff' in approval ? approval.diff : JSON.stringify(approval.args, null, 2)}
            </pre>
            <div className="approval-actions">
              <Button
                variant="outline"
                disabled={!decideApproval}
                onClick={() =>
                  void decideApproval?.({ approvalId: approval.id, decision: 'reject' })
                }
              >
                拒绝
              </Button>
              <Button
                disabled={!decideApproval}
                onClick={() =>
                  void decideApproval?.({ approvalId: approval.id, decision: 'approve' })
                }
              >
                {command ? '批准并执行' : fileLabels.confirm}
              </Button>
            </div>
          </section>
        ) : null}
        {latest ? (
          <details className="tool-steps">
            <summary className="cursor-pointer">
              工具步骤 · {steps?.length} · {toolLabels[latest.tool]}
              {latest.path ? ' ' + latest.path : ''}
              {' · '}
              {stepStatus(latest)}
            </summary>
            <ol className="mt-2 space-y-1">
              {steps?.map((step, index) => (
                <li key={index} className="break-all">
                  {toolLabels[step.tool]}
                  {step.path ? ' ' + step.path : ''} · {stepStatus(step)}
                  {step.summary ? ' · ' + step.summary : ''}
                  {step.appliedDiff ? (
                    <details className="mt-1">
                      <summary className="cursor-pointer">查看补丁</summary>
                      <pre aria-label="已应用补丁" tabIndex={0} className="tool-preview">
                        {step.appliedDiff}
                      </pre>
                    </details>
                  ) : null}
                </li>
              ))}
            </ol>
          </details>
        ) : null}
        {message.role === 'assistant' ? (
          <div className="markdown">
            <Suspense fallback={<p className="whitespace-pre-wrap">{message.content}</p>}>
              <MarkdownContent content={message.content} />
            </Suspense>
            {message.status === 'streaming' && !reconnect ? (
              <span className="stream-cursor" aria-label="正在生成" />
            ) : null}
          </div>
        ) : (
          <>
            <AttachmentList files={message.attachments ?? []} />
            {message.content ? <p className="whitespace-pre-wrap">{message.content}</p> : null}
          </>
        )}
      </div>
      {statusText ? (
        <div className="reply-status">
          <span
            className="reply-status-label"
            role={run ? (finishReason === 'failed' ? 'alert' : 'status') : undefined}
          >
            {reconnect ? (
              <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
            ) : serviceInterrupted ? (
              <CircleAlert className="size-4" aria-hidden="true" />
            ) : null}
            {statusText}
          </span>
          {reconnect ? (
            <button
              className="recovery-action"
              type="button"
              onClick={(event) => {
                event.currentTarget.closest('article')?.focus({ preventScroll: true })
                reconnect()
              }}
            >
              立即重连
            </button>
          ) : null}
          {finishReason === 'failed' && repairHref ? (
            <a className="recovery-action" href={repairHref}>
              检查连接
            </a>
          ) : null}
        </div>
      ) : null}
      {copyable || regenerate ? (
        <div className="message-actions">
          {copyable ? <CopyButton text={message.content} subject="回复" /> : null}
          {regenerate ? (
            <button
              type="button"
              className="icon-button"
              title="重新生成"
              aria-label="重新生成"
              disabled={regenerateDisabled}
              onClick={(event) => {
                event.currentTarget.closest('article')?.focus({ preventScroll: true })
                void regenerate()
              }}
            >
              <RotateCcw aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  )
})

export function MessageList({
  conversationId,
  readingPositions,
  messages,
  run,
  reconnect,
  repairHref,
  regenerate,
  regenerateDisabled,
  decideApproval,
}: {
  conversationId: string
  readingPositions: RefObject<Map<string, number>>
  messages: Message[]
  run: Run | null
  reconnect: (() => void) | undefined
  repairHref: string | undefined
  regenerate: (() => Promise<boolean>) | undefined
  regenerateDisabled: boolean
  decideApproval: ApprovalDecision
}) {
  const container = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  // null waits for layout, a number holds the clamped offset, and undefined is settled.
  const restoreOffset = useRef<number | null | undefined>(null)
  const [showJump, setShowJump] = useState(false)

  function rememberReading(top?: number): void {
    restoreOffset.current = undefined
    const positions = readingPositions.current
    const reading = top !== undefined
    if (positions.has(conversationId) !== reading) setShowJump(reading)
    if (reading) positions.set(conversationId, top)
    else positions.delete(conversationId)
  }

  useLayoutEffect(() => {
    const element = container.current
    const transcript = content.current
    if (!element || !transcript) return
    const alignScroll = () => {
      if (!element.clientHeight) {
        restoreOffset.current = null
        return
      }
      const top = readingPositions.current.get(conversationId)
      const offset = restoreOffset.current
      if (top !== undefined && offset === undefined) return
      element.scrollTop = top ?? element.scrollHeight
      restoreOffset.current =
        top !== undefined && element.scrollTop + 1 < top ? element.scrollTop : undefined
      if (top !== undefined && offset === null) setShowJump(true)
    }
    alignScroll()
    const observer = new ResizeObserver(alignScroll)
    observer.observe(element)
    observer.observe(transcript)
    return () => observer.disconnect()
  }, [conversationId, readingPositions])

  const latestReply = messages.at(-1)
  return (
    <div className="transcript">
      <div
        className="messages-scroll"
        ref={container}
        tabIndex={-1}
        onScroll={(event) => {
          const element = event.currentTarget
          const { clientHeight, scrollHeight, scrollTop } = element
          const offset = restoreOffset.current
          if (!clientHeight || offset === null || offset === scrollTop) return
          const following = scrollHeight - clientHeight - scrollTop <= 48
          rememberReading(following ? undefined : Math.max(0, scrollTop))
        }}
      >
        <div className="messages" ref={content} role="log" aria-label="聊天消息" aria-live="off">
          {messages.map((message) => {
            const latest = message === latestReply && message.role === 'assistant'
            return (
              <MessageCard
                key={message.id}
                message={message}
                run={latest ? (run ?? undefined) : undefined}
                reconnect={latest && message.status === 'streaming' ? reconnect : undefined}
                repairHref={latest ? repairHref : undefined}
                regenerate={latest ? regenerate : undefined}
                regenerateDisabled={latest && regenerateDisabled}
                decideApproval={message.toolSteps?.at(-1)?.approval ? decideApproval : undefined}
              />
            )
          })}
        </div>
      </div>
      {showJump ? (
        <button
          type="button"
          className="jump-to-latest"
          aria-label="回到底部"
          title="回到底部"
          onClick={() => {
            const element = container.current
            if (!element) return
            rememberReading()
            element.focus({ preventScroll: true })
            element.scrollTop = element.scrollHeight
          }}
        >
          <ArrowDown className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

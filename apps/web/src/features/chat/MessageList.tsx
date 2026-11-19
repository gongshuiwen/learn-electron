import { lazy, memo, Suspense, useEffect, useRef } from 'react'
import type { Message, ApprovalRequest } from '@/api/generated/schemas'
import { Button } from '@/components/ui/button'

const MarkdownContent = lazy(() => import('./MarkdownContent'))
const toolPreviewClassName =
  'my-3 max-h-72 overflow-auto rounded-md bg-stone-100 p-3 text-xs leading-5 dark:bg-stone-900'

const toolLabels = {
  list_files: '列目录',
  search_text: '搜索文本',
  read_file: '读文件',
  edit_file: '修改文件',
  run_command: '执行命令',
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
  return step.tool === 'run_command' && step.status === 'applying'
    ? '正在执行'
    : toolStatuses[step.status]
}

const MessageCard = memo(function MessageCard({
  message,
  decideApproval,
}: {
  message: Message
  decideApproval: ApprovalDecision
}) {
  const steps = message.toolSteps
  const latest = steps?.at(-1)
  const approval = latest?.status === 'waiting_approval' ? latest.approval : undefined
  const command = latest?.tool === 'run_command'
  return (
    <article
      className={`message message-${message.role}`}
      aria-label={message.role === 'user' ? '你的消息' : '助手回复'}
    >
      <div className="message-author">
        {message.role === 'user' ? (
          '你'
        ) : (
          <>
            <span className="message-avatar">π</span>Pi
          </>
        )}
      </div>
      <div className="message-content">
        {approval ? (
          <section
            aria-label={command ? '命令预览' : '补丁预览'}
            className="mb-3 rounded-md border border-stone-500/25 p-3"
          >
            {'program' in approval ? (
              <>
                <p aria-label="程序" className="break-all text-sm font-semibold">
                  {approval.program}
                </p>
                <p className="break-all text-xs">工作目录 {latest?.path}</p>
                <p className="text-xs">
                  命令以当前 Windows 用户的权限运行，可能访问工作区之外的路径和网络。
                </p>
              </>
            ) : (
              <p className="break-all text-sm font-semibold">修改 {latest?.path}</p>
            )}
            <pre
              aria-label={command ? '命令参数' : '补丁差异'}
              tabIndex={0}
              className={toolPreviewClassName}
            >
              {'diff' in approval ? approval.diff : JSON.stringify(approval.args, null, 2)}
            </pre>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={!decideApproval}
                onClick={() =>
                  void decideApproval?.({ approvalId: approval.id, decision: 'approve' })
                }
              >
                {command ? '批准并执行' : '批准并写入'}
              </Button>
              <Button
                variant="outline"
                disabled={!decideApproval}
                onClick={() =>
                  void decideApproval?.({ approvalId: approval.id, decision: 'reject' })
                }
              >
                拒绝
              </Button>
            </div>
          </section>
        ) : null}
        {latest ? (
          <details className="mb-3 rounded-md border border-stone-500/25 px-3 py-2 text-xs">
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
                      <pre aria-label="已写入补丁" tabIndex={0} className={toolPreviewClassName}>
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
            {message.status === 'streaming' ? (
              <span className="stream-cursor" aria-label="正在生成" />
            ) : null}
          </div>
        ) : (
          <p className="whitespace-pre-wrap">{message.content}</p>
        )}
      </div>
      {message.status === 'interrupted' ? (
        <p className="mt-2 text-xs text-stone-400">回复已停止</p>
      ) : null}
    </article>
  )
})

export function MessageList({
  messages,
  decideApproval,
}: {
  messages: Message[]
  decideApproval: ApprovalDecision
}) {
  const container = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  useEffect(() => {
    const element = container.current
    if (element && follow.current) element.scrollTop = element.scrollHeight
  }, [messages])
  return (
    <div
      className="messages-scroll"
      ref={container}
      onScroll={() => {
        const element = container.current
        if (element)
          follow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100
      }}
    >
      <div className="messages" role="log" aria-label="聊天消息" aria-live="off">
        {messages.map((message) => (
          <MessageCard
            key={message.id}
            message={message}
            decideApproval={message.toolSteps?.at(-1)?.approval ? decideApproval : undefined}
          />
        ))}
      </div>
    </div>
  )
}

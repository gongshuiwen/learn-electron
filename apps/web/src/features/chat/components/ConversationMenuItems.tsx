import { useRef } from 'react'
import { Pencil, Pin, PinOff, Trash2 } from 'lucide-react'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components'

/** 顶栏与侧栏会话操作菜单共用的下拉菜单内容 */
export function ConversationMenuItems({
  className,
  title,
  pinned,
  disabled,
  deleteDisabled,
  deleteDisabledReason,
  skipFocusOnRename = false,
  onRename,
  onTogglePin,
  onDelete,
}: {
  className?: string | undefined
  title: string
  pinned: boolean
  disabled: boolean
  deleteDisabled: boolean
  deleteDisabledReason?: string | undefined
  skipFocusOnRename?: boolean | undefined
  onRename: () => void
  onTogglePin: () => void
  onDelete: () => void
}) {
  const skipFinalFocusRef = useRef(false)

  return (
    <DropdownMenuContent
      aria-label={`「${title}」的操作`}
      align="end"
      sideOffset={4}
      className={className}
      finalFocus={() => {
        if (skipFinalFocusRef.current) {
          skipFinalFocusRef.current = false
          return false
        }
        return true
      }}
    >
      <DropdownMenuItem
        disabled={disabled}
        onClick={() => {
          if (skipFocusOnRename) skipFinalFocusRef.current = true
          onRename()
        }}
      >
        <Pencil aria-hidden="true" />
        重命名
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={disabled}
        onClick={() => {
          skipFinalFocusRef.current = true
          onTogglePin()
        }}
      >
        {pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
        {pinned ? '取消置顶' : '置顶会话'}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        variant="destructive"
        disabled={deleteDisabled}
        title={deleteDisabled ? deleteDisabledReason : undefined}
        onClick={onDelete}
      >
        <Trash2 aria-hidden="true" />
        删除对话
      </DropdownMenuItem>
    </DropdownMenuContent>
  )
}

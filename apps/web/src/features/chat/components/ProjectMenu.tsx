import { useRef, type ComponentType, type ReactElement, type ReactNode } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  SidebarComposeIcon,
  SidebarMoreIcon,
} from '@/components'

interface ProjectMenuProps {
  name: string
  newConversationDisabled?: boolean
  onEdit?: (() => void) | undefined
  onNewConversation?: (() => void) | undefined
  onDelete?: (() => void) | undefined
}

type MenuItemComponent = ComponentType<{
  variant?: 'default' | 'destructive'
  disabled?: boolean | undefined
  onClick?: () => void
  children?: ReactNode
}>

function renderProjectMenuItems(
  Item: MenuItemComponent,
  Separator: ComponentType,
  { newConversationDisabled, onEdit, onNewConversation, onDelete }: Omit<ProjectMenuProps, 'name'>,
  skipFinalFocus: () => void,
) {
  return (
    <>
      {onEdit ? (
        <Item onClick={onEdit}>
          <Pencil aria-hidden="true" />
          编辑项目
        </Item>
      ) : null}
      {onNewConversation ? (
        <Item
          disabled={newConversationDisabled}
          onClick={() => {
            skipFinalFocus()
            onNewConversation()
          }}
        >
          <SidebarComposeIcon />
          新建项目对话
        </Item>
      ) : null}
      {onDelete ? (
        <>
          {onEdit || onNewConversation ? <Separator /> : null}
          <Item variant="destructive" onClick={onDelete}>
            <Trash2 aria-hidden="true" />
            移除项目
          </Item>
        </>
      ) : null}
    </>
  )
}

function useSkipFinalFocus() {
  const skipRef = useRef(false)
  return {
    skip: () => {
      skipRef.current = true
    },
    finalFocus: () => {
      if (!skipRef.current) return true
      skipRef.current = false
      return false
    },
  }
}

export function ProjectContextMenu({
  onOpenChange,
  children,
  ...props
}: ProjectMenuProps & {
  onOpenChange?: ((open: boolean) => void) | undefined
  children: ReactElement
}) {
  const focus = useSkipFinalFocus()
  if (!props.onEdit && !props.onNewConversation && !props.onDelete) return children

  return (
    <ContextMenu onOpenChange={(open) => onOpenChange?.(open)}>
      <ContextMenuTrigger render={children} />
      <ContextMenuContent
        aria-label={`项目菜单「${props.name}」`}
        className="w-[164px]"
        finalFocus={focus.finalFocus}
      >
        {renderProjectMenuItems(ContextMenuItem, ContextMenuSeparator, props, focus.skip)}
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function ProjectMenuButton(props: ProjectMenuProps) {
  const focus = useSkipFinalFocus()
  if (!props.onEdit && !props.onNewConversation && !props.onDelete) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-(--sidebar-tool-size) rounded-lg text-muted-foreground hover:bg-foreground/5 hover:text-foreground active:bg-foreground/13"
            aria-label={`项目菜单「${props.name}」`}
            title="项目菜单"
          />
        }
      >
        <SidebarMoreIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        aria-label={`项目菜单「${props.name}」`}
        align="end"
        sideOffset={6}
        className="w-[164px]"
        finalFocus={focus.finalFocus}
      >
        {renderProjectMenuItems(DropdownMenuItem, DropdownMenuSeparator, props, focus.skip)}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

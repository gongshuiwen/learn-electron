import { useId } from 'react'
import { Ellipsis } from 'lucide-react'
import type { ModelDefinition } from '@/api'
import {
  Button,
  iconButtonVariants,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Switch,
} from '@/components'
import { cn } from '@/lib'

const contextPresets = [
  [32768, '32K'],
  [65536, '64K'],
  [131072, '128K'],
  [200000, '200K'],
  [400000, '400K'],
  [1000000, '1M'],
] as const

export function ModelRowMenu({
  model,
  open,
  disabled,
  onOpenChange,
  onChange,
  onRemove,
}: {
  model: ModelDefinition
  open: boolean
  disabled: boolean
  onOpenChange: (open: boolean) => void
  onChange: (patch: {
    supportsImages?: boolean
    supportsThinking?: boolean
    contextWindow?: number
  }) => void
  onRemove: () => void
}) {
  const baseId = useId()
  const imageSwitchId = `${baseId}-images`
  const thinkingSwitchId = `${baseId}-thinking`
  const hasPreset = contextPresets.some(([value]) => value === model.contextWindow)
  const supportsImages = Boolean(model.supportsImages)
  const supportsThinking = Boolean(model.thinkingLevels?.length)

  return (
    <div className="relative shrink-0">
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (disabled && next) return
          onOpenChange(next)
        }}
      >
        <PopoverTrigger
          disabled={disabled}
          render={
            <button
              type="button"
              className={cn(
                iconButtonVariants({ size: 'sm' }),
                'rounded-md opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-focus-within:opacity-100 data-[pin]:opacity-100 max-[680px]:opacity-100 pointer-coarse:opacity-100',
              )}
              data-pin={open || undefined}
              aria-label={`${model.name}的参数设置`}
              aria-haspopup="dialog"
              disabled={disabled}
            />
          }
        >
          <Ellipsis aria-hidden="true" />
        </PopoverTrigger>

        <PopoverContent
          align="end"
          sideOffset={4}
          role="dialog"
          aria-label={`${model.name} 参数`}
          className="grid w-[236px] gap-2.5 p-3 text-sm"
        >
          <p className="truncate font-medium text-foreground" title={model.name}>
            {model.name}
          </p>

          <label
            htmlFor={imageSwitchId}
            className="flex w-full cursor-pointer items-center justify-between gap-2 text-muted-foreground transition-colors duration-100 hover:text-foreground has-data-disabled:cursor-default has-data-disabled:opacity-50"
          >
            <span>支持图片输入</span>
            <Switch
              id={imageSwitchId}
              size="sm"
              checked={supportsImages}
              disabled={disabled}
              onCheckedChange={(checked) => onChange({ supportsImages: checked })}
            />
          </label>

          <label
            htmlFor={thinkingSwitchId}
            className="flex w-full cursor-pointer items-center justify-between gap-2 text-muted-foreground transition-colors duration-100 hover:text-foreground has-data-disabled:cursor-default has-data-disabled:opacity-50"
          >
            <span>支持思考等级</span>
            <Switch
              id={thinkingSwitchId}
              size="sm"
              checked={supportsThinking}
              disabled={disabled}
              onCheckedChange={(checked) => onChange({ supportsThinking: checked })}
            />
          </label>

          <div className="flex items-center justify-between gap-2 border-t border-border pt-2 text-muted-foreground">
            <Label htmlFor={`model-ctx-${model.id}`} className="font-normal">
              上下文长度
            </Label>
            <Select
              value={String(model.contextWindow)}
              disabled={disabled}
              onValueChange={(next) => {
                if (next) onChange({ contextWindow: Number(next) })
              }}
            >
              <SelectTrigger
                id={`model-ctx-${model.id}`}
                size="sm"
                className="w-24 font-mono"
                aria-label="上下文长度"
              >
                <SelectValue>
                  {contextPresets.find(([value]) => value === model.contextWindow)?.[1] ??
                    String(model.contextWindow)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent align="end">
                {!hasPreset ? (
                  <SelectItem value={String(model.contextWindow)}>{model.contextWindow}</SelectItem>
                ) : null}
                {contextPresets.map(([value, label]) => (
                  <SelectItem key={value} value={String(value)}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Separator className="mx-1" />

          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start px-1.5 font-normal text-destructive-text hover:bg-destructive-soft hover:text-destructive-text"
            disabled={disabled}
            onClick={() => {
              onOpenChange(false)
              onRemove()
            }}
          >
            移除此模型
          </Button>
        </PopoverContent>
      </Popover>
    </div>
  )
}

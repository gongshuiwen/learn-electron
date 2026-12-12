import { Fragment } from 'react'
import type { ShortcutKeys } from '@/lib'
import { Kbd, KbdGroup } from '../ui/kbd'

export function ShortcutCaps({
  shortcut,
  ...props
}: {
  shortcut: ShortcutKeys
  'aria-hidden'?: boolean
}) {
  return (
    <KbdGroup className="shrink-0" role="group" aria-label={shortcut.label} {...props}>
      {shortcut.modifiers.map((modifier) => (
        <Kbd key={modifier} aria-hidden="true" className="bg-card text-foreground">
          {modifier}
        </Kbd>
      ))}
      {shortcut.keys.map((key, index) => (
        <Fragment key={key}>
          {index > 0 ? (
            <span aria-hidden="true" className="text-xs text-muted-foreground">
              /
            </span>
          ) : null}
          <Kbd
            aria-hidden="true"
            className={
              key.length === 1 ? 'w-[22px] bg-card px-0 text-foreground' : 'bg-card text-foreground'
            }
          >
            {key}
          </Kbd>
        </Fragment>
      ))}
    </KbdGroup>
  )
}

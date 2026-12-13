export const processDurationClass = 'shrink-0 font-mono text-xs text-muted-foreground tabular-nums'

export const processCollapsibleContentClass =
  'h-(--collapsible-panel-height) overflow-hidden transition-[height,opacity] duration-(--duration-slow) ease-(--ease-panel) data-[starting-style]:h-0 data-[starting-style]:opacity-0 data-[ending-style]:h-0 data-[ending-style]:opacity-0'

export const processHeaderClass =
  'group/hdr -ms-1.5 flex min-h-[30px] w-[calc(100%+6px)] max-w-[calc(100%+6px)] min-w-0 items-center gap-2.5 rounded-lg py-[3px] ps-1.5 pe-2 text-start text-sm text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground pointer-coarse:min-h-9'

export const processHeaderChevronClass =
  'size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none group-aria-expanded/hdr:rotate-90'

export const processThinkingBodyClass =
  'thinking-markdown thin-scroll max-h-[min(360px,45dvh)] overflow-y-auto py-0.5 pe-1 text-sm leading-[1.62] text-muted-foreground wrap-anywhere'

import { ashoreMark } from '@/assets/icons/ashore-mark'
import { cn } from '@/lib'

export function BrandWordmark() {
  return (
    <span
      className="text-title leading-6 font-semibold whitespace-nowrap"
      role="img"
      aria-label="Ashore"
    >
      <span
        className="brand-wordmark-initial relative inline-block h-[0.73em] w-[0.703em] align-baseline"
        aria-hidden="true"
      >
        <span className="absolute opacity-0">A</span>
      </span>
      shore
    </span>
  )
}

export function BrandMark({ small = false, className }: { small?: boolean; className?: string }) {
  const { bodyPath, bodyStroke, outerPath, innerPath, ring, dot } = small
    ? ashoreMark.small
    : ashoreMark.regular
  return (
    <svg
      className={cn('ashore-mark size-[26px] shrink-0 text-foreground', className)}
      viewBox={ashoreMark.viewBox}
      focusable="false"
      aria-hidden="true"
    >
      <g fill="none" stroke="currentColor" strokeLinejoin="round">
        <path d={bodyPath} strokeWidth={bodyStroke} strokeLinecap="round" />
        <path d={outerPath} fill="currentColor" stroke="none" />
        <path d={innerPath} fill="currentColor" stroke="none" />
        <circle
          className="ashore-ring ashore-ring-upper transition-[stroke,opacity] duration-150"
          {...ring}
        />
        <circle {...dot} fill="currentColor" stroke="none" />
      </g>
    </svg>
  )
}

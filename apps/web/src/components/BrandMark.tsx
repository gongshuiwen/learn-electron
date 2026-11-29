import { athenaMark } from '@/assets/icons/athena-mark'

export function BrandWordmark() {
  return (
    <span className="brand-wordmark" role="img" aria-label="Athena">
      <span className="brand-wordmark-initial" aria-hidden="true">
        <span>A</span>
      </span>
      thena
    </span>
  )
}

export function BrandMark({ small = false }: { small?: boolean }) {
  const { bodyPath, bodyStroke, outerPath, innerPath, ring, dot } = small
    ? athenaMark.small
    : athenaMark.regular
  return (
    <svg className="athena-mark" viewBox={athenaMark.viewBox} focusable="false" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeLinejoin="round">
        <path d={bodyPath} strokeWidth={bodyStroke} strokeLinecap="round" />
        <path d={outerPath} fill="currentColor" stroke="none" />
        <path d={innerPath} fill="currentColor" stroke="none" />
        <circle className="athena-ring athena-ring-upper" {...ring} />
        <circle {...dot} fill="currentColor" stroke="none" />
      </g>
    </svg>
  )
}

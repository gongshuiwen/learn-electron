import { ashoreMark } from '@/assets/icons/ashore-mark'

export function BrandWordmark() {
  return (
    <span className="brand-wordmark" role="img" aria-label="Ashore">
      <span className="brand-wordmark-initial" aria-hidden="true">
        <span>A</span>
      </span>
      shore
    </span>
  )
}

export function BrandMark({ small = false }: { small?: boolean }) {
  const { bodyPath, bodyStroke, outerPath, innerPath, ring, dot } = small
    ? ashoreMark.small
    : ashoreMark.regular
  return (
    <svg className="ashore-mark" viewBox={ashoreMark.viewBox} focusable="false" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeLinejoin="round">
        <path d={bodyPath} strokeWidth={bodyStroke} strokeLinecap="round" />
        <path d={outerPath} fill="currentColor" stroke="none" />
        <path d={innerPath} fill="currentColor" stroke="none" />
        <circle className="ashore-ring ashore-ring-upper" {...ring} />
        <circle {...dot} fill="currentColor" stroke="none" />
      </g>
    </svg>
  )
}

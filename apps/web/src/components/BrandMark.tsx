import logo from '@/assets/athena-88.svg?no-inline'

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

export function BrandMark() {
  return (
    <svg className="athena-mark" viewBox="56 56 400 400" focusable="false" aria-hidden="true">
      <use href={logo + '#glyph'} />
      <use className="athena-focus-ring" href={logo + '#upper-ring'} />
    </svg>
  )
}

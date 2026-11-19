import logo from '@/assets/athena-88.svg?no-inline'

export function BrandMark() {
  return (
    <svg className="athena-mark" viewBox="56 56 400 400" focusable="false" aria-hidden="true">
      <use href={logo + '#glyph'} />
    </svg>
  )
}

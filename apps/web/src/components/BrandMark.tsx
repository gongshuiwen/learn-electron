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

// Geometry matches the approved 88 optical master. The small variant is used at 24 px.
export function BrandMark({ small = false }: { small?: boolean }) {
  return (
    <svg className="athena-mark" viewBox="56 56 400 400" focusable="false" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeLinejoin="round">
        <path
          d="M 428 394 L 340 394 L 212 138 L 84 394 L 172 394"
          strokeWidth={small ? 32 : 30}
          strokeLinecap="round"
        />
        <path
          d={
            small
              ? 'M 301.788854 172.88266 L 316.099689 205.976467 L 413.689165 401.155418 L 442.310835 386.844582 L 344.72136 191.665631 L 326.832816 160.36068 Z'
              : 'M 302.236068 171.54102 L 316.546903 204.634826 L 414.583592 400.708204 L 441.416408 387.291796 L 343.379719 191.218418 L 325.491175 159.913466 Z'
          }
          fill="currentColor"
          stroke="none"
        />
        <path
          d={
            small
              ? 'M 185.167184 336.36068 L 171.818206 358.586501 L 157.689165 386.844582 L 186.310835 401.155418 L 200.439876 372.897336 L 210.211146 348.88266 Z'
              : 'M 186.508825 335.913466 L 172.9586 358.54178 L 158.583592 387.291796 L 185.416408 400.708204 L 199.791416 371.958188 L 209.763932 347.54102 Z'
          }
          fill="currentColor"
          stroke="none"
        />
        <circle
          className="athena-ring athena-ring-upper"
          cx="300"
          cy="138"
          r={small ? 32 : 31}
          strokeWidth={small ? 28 : 26}
        />
        <circle
          className="athena-ring athena-ring-lower"
          cx="212"
          cy="314"
          r={small ? 32 : 31}
          strokeWidth={small ? 28 : 26}
        />
      </g>
    </svg>
  )
}

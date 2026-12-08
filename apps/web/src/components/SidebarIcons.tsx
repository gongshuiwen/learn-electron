import type { SVGProps } from 'react'
import { Info, Keyboard, Plug, Settings, SquarePen, type LucideProps } from 'lucide-react'

type IconProps = Omit<SVGProps<SVGSVGElement>, 'viewBox' | 'fill' | 'children'>

function StrokeIcon({
  strokeWidth = 1.85,
  children,
  ...props
}: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  )
}

export function SidebarInboxIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M3 13h5l1.5 2.5h5L16 13h5" />
    </StrokeIcon>
  )
}

export function SidebarMessageIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M21 12a8.5 8.5 0 0 1-12.5 7.5L4 20.5l1-4.2A8.5 8.5 0 1 1 21 12z" />
    </StrokeIcon>
  )
}

export function SidebarPinIcon(props: IconProps) {
  return (
    <StrokeIcon strokeWidth={1.9} {...props}>
      <path d="M12 17v5" />
      <path d="M9 11V4.5a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 .5.5V11l2.5 3v2H6.5v-2z" />
    </StrokeIcon>
  )
}

export function SidebarFolderPlusIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v8A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z" />
      <path d="M12 11v5M9.5 13.5h5" />
    </StrokeIcon>
  )
}

export function SidebarComposeIcon({ strokeWidth = 1.85, ...props }: LucideProps) {
  return <SquarePen strokeWidth={strokeWidth} focusable="false" aria-hidden="true" {...props} />
}

export function SidebarSearchIcon(props: IconProps) {
  return (
    <StrokeIcon strokeWidth={1.9} {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </StrokeIcon>
  )
}

export function SidebarSettingsIcon({ strokeWidth = 1.85, ...props }: LucideProps) {
  return <Settings strokeWidth={strokeWidth} focusable="false" aria-hidden="true" {...props} />
}

export function SidebarSlidersIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </StrokeIcon>
  )
}

export function SidebarMcpIcon({ strokeWidth = 1.85, ...props }: LucideProps) {
  return <Plug strokeWidth={strokeWidth} focusable="false" aria-hidden="true" {...props} />
}

export function SidebarKeyboardIcon({ strokeWidth = 1.85, ...props }: LucideProps) {
  return <Keyboard strokeWidth={strokeWidth} focusable="false" aria-hidden="true" {...props} />
}

export function SidebarInfoIcon({ strokeWidth = 1.85, ...props }: LucideProps) {
  return <Info strokeWidth={strokeWidth} focusable="false" aria-hidden="true" {...props} />
}

export function SidebarPanelCloseIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
      <path d="m15 10-2 2 2 2" />
    </StrokeIcon>
  )
}

export function SidebarPanelOpenIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
      <path d="m13 10 2 2-2 2" />
    </StrokeIcon>
  )
}

export function SidebarMenuIcon(props: IconProps) {
  return (
    <StrokeIcon strokeWidth={1.9} {...props}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </StrokeIcon>
  )
}

export function SidebarChevronRightIcon(props: IconProps) {
  return (
    <StrokeIcon strokeWidth={1.9} {...props}>
      <path d="m9 6 6 6-6 6" />
    </StrokeIcon>
  )
}

export function SidebarArrowLeftIcon(props: IconProps) {
  return (
    <StrokeIcon strokeWidth={1.9} {...props}>
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </StrokeIcon>
  )
}

export function SidebarMoreIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" focusable="false" aria-hidden="true" {...props}>
      <circle cx="5" cy="12" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="19" cy="12" r="1.5" />
    </svg>
  )
}

export function SidebarGripIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" focusable="false" aria-hidden="true" {...props}>
      <circle cx="9" cy="6" r="1.4" />
      <circle cx="15" cy="6" r="1.4" />
      <circle cx="9" cy="12" r="1.4" />
      <circle cx="15" cy="12" r="1.4" />
      <circle cx="9" cy="18" r="1.4" />
      <circle cx="15" cy="18" r="1.4" />
    </svg>
  )
}

export function SidebarLayersIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m12 3 9 5-9 5-9-5 9-5z" />
      <path d="m3 13 9 5 9-5" />
      <path d="m3 17.5 9 5 9-5" />
    </StrokeIcon>
  )
}

export function SidebarResetIcon(props: IconProps) {
  return (
    <StrokeIcon strokeWidth={1.9} {...props}>
      <path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.5" />
      <path d="M4 4v4.5h4.5" />
    </StrokeIcon>
  )
}

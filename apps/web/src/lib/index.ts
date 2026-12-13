export {
  acpProfileIdFromAgentId,
  BUILTIN_PI_AGENT_ID,
  isAcpAgentId,
  isValidAgentId,
  normalizeAgentId,
  toAcpAgentId,
  type AcpAgentId,
  type AgentId,
  type BuiltinAgentId,
} from './agent-id'
export {
  classifyDiffLine,
  formatCodeLanguage,
  highlightCode,
  type CodeToken,
  type DiffLineKind,
  type TokenKind,
} from './code-highlight'
export {
  analyzeDiff,
  buildSplitDiffRows,
  computeDiffStats,
  hunkTitle,
  isMarkdownPath,
  parseDiffHunks,
  type DiffAnalysis,
  type DiffDocument,
  type DiffHunk,
  type DiffRow,
  type DiffStats,
  type SplitDiffRow,
} from './diff'
export { alignTextLines, textChanges, type TextPart } from './diff-text'
export { revealElement } from './dom-reveal'
export { prepareMarkdownContent, splitMarkdownBlocks } from './markdown-blocks'
export {
  prepareMarkdown,
  remarkDiff,
  type DocumentMode,
  type MarkdownPreview,
} from './markdown-diff'
export {
  codeFilename,
  downloadBlob,
  downloadTextFile,
  extractTableData,
  formatTableAsCsv,
  formatTableAsMarkdown,
  formatTableAsTsv,
  sanitizeMermaidSvg,
  svgToDataUrl,
  svgToPngBlob,
} from './markdown-export'
export { pathBaseName, splitDisplayPath } from './path-display'
export { isCalloutKind, rehypeGfmCallout, type CalloutKind } from './rehype-gfm-callout'
export { rehypeKatexCsp } from './rehype-katex-csp'
export { useScrollMemory, type ScrollPositions } from './scroll-memory'
export { readScrollTop } from './scroll-position'
export {
  fullScreenShortcutLabel,
  isNewConversationShortcut,
  isPrimaryShortcut,
  isShiftedPrimaryShortcut,
  newConversationShortcutLabel,
  shiftedShortcutLabel,
  shortcutKeys,
  shortcutLabel,
  type ShortcutKeys,
  zoomShortcutLabel,
} from './shortcuts'
export {
  APPEARANCE_STORAGE_KEY,
  applyThemeToDocument,
  clearDocumentTheme,
  DEFAULT_THEME_APPEARANCE,
  deriveThemeTokens,
  isDefaultThemeAppearance,
  isThemeContrast,
  matchThemePreset,
  parseThemeAppearance,
  readStoredAppearance,
  resolveMermaidThemeColors,
  saveStoredAppearance,
  THEME_ACCENT_SWATCHES,
  THEME_MIX_RATIOS,
  THEME_PRESETS,
  toWindowThemeChrome,
  type DerivedThemeTokens,
  type ThemeAppearance,
  type ThemeContrast,
  type ThemeMode,
  type ThemePresetId,
  type ThemeSeedColors,
  type ThemeSource,
} from './theme'
export { cn } from './utils'

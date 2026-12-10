import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { checkWebStyles, MAX_CSS_FILE_LINES, MAX_THEME_TOKENS } from '../web-styles.mjs'

const THEME_BLOCK = [
  '--canvas: #fff;',
  '--ink: #242424;',
  '--line: #e5e5e5;',
  '--strong-line: #d6d6d6;',
  '--action-soft: #17665b18;',
  '--overlay: #00000059;',
  '--scroll-shadow: rgb(0 0 0 / 0.11);',
  '--badge-pine-fg: #13564c;',
  ...['xs', 'sm', 'md', 'lg', 'xl'].map((l) => `--elevation-${l}: 0 1px 2px #00000010;`),
].join('\n  ')

const VALID_THEME_CSS = `:root {\n  ${THEME_BLOCK}\n}\n:root.dark {\n  ${THEME_BLOCK}\n}\n`

const VALID_GLOBAL_CSS = `@font-face { font-family: Inter; src: local('Arial'); font-weight: 100 900; }
@theme {
  --color-*: initial; --radius-*: initial; --shadow-*: initial; --font-weight-*: initial;
  --radius-2xs: 4px; --radius-xs: 5px; --radius-sm: 6px; --radius-md: 7px;
  --radius-lg: 10px; --radius-xl: 12px; --radius-2xl: 16px;
  --radius-composer: 22px; --radius-composer-home: 24px;
  --ease-standard: cubic-bezier(0.2, 0, 0, 1); --ease-panel: cubic-bezier(0.22, 0.72, 0.28, 1);
}
@theme inline {
  --shadow-xs: var(--elevation-xs); --shadow-sm: var(--elevation-sm);
  --shadow-md: var(--elevation-md); --shadow-lg: var(--elevation-lg); --shadow-xl: var(--elevation-xl);
}
@layer base {
  :root {
    --weight-regular: 400; --weight-medium: 500; --weight-semibold: 600;
    --duration-fast: 100ms; --duration-normal: 150ms; --duration-panel: 180ms; --duration-slow: 220ms;
    --motion-fast: var(--duration-fast) var(--ease-standard);
    --motion-panel: var(--duration-normal) var(--ease-panel);
    --sidebar-motion: var(--duration-panel) var(--ease-panel);
    --z-base: 1; --z-sticky: 2; --z-edge: 3; --z-rail: 5; --z-float: 6;
    --z-header: 10; --z-resizer: 20; --z-dropdown: 30; --z-sheet: 70; --z-dialog: 80;
    --z-popover: 90; --z-menu: 95; --z-alert-dialog: 100; --z-tooltip: 110;
  }
  :root.dark { --weight-regular: 380; }
}
`

const VALID_PRIMITIVES_CSS = `@utility thin-scroll { scrollbar-width: thin; }
@layer components {
  .ui-dialog { border-radius: var(--radius-xl); box-shadow: var(--elevation-xl); }
  .icon-button { border-radius: var(--radius-sm); transition: color var(--duration-fast) ease; }
  @keyframes status-dot-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
}
`

async function fixture(t, overrides = {}, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'web-style-boundary-'))
  t.after(async () => {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()))
    assert.ok(basename(root).startsWith('web-style-boundary-'))
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  })
  const files = {
    'apps/web/src/styles/theme.css': VALID_THEME_CSS,
    'apps/web/src/styles/global.css': VALID_GLOBAL_CSS,
    'apps/web/src/styles/primitives.css': VALID_PRIMITIVES_CSS,
    ...overrides,
  }
  for (const [name, content] of Object.entries(files)) {
    const filePath = join(root, name)
    await mkdir(dirname(filePath), { recursive: true })
    await writeFile(filePath, content)
  }
  return checkWebStyles(root, { checkUnusedThemeTokens: false, ...options })
}

test('real frontend styles pass all token, layer isolation and cross-module boundary checks', () => {
  assert.deepEqual(checkWebStyles(fileURLToPath(new URL('../../../', import.meta.url))), [])
})

test('valid tokens, mask alpha, allowed radii/shadows/motion and shared styles primitives pass', async (t) => {
  assert.deepEqual(
    await fixture(t, {
      'apps/web/src/components/ui/Dialog.tsx': `
        import { cva } from 'class-variance-authority'
        const v = cva('icon-button rounded-md duration-100 duration-(--duration-panel) font-ui font-ui-strong z-(--z-header)')
        export const Dialog = () => <div className={v() + ' ui-dialog thin-scroll rounded-[1px] rounded-[inherit]'} />
      `,
      'apps/web/src/features/models/styles/model-picker.css': `
        @layer components {
          .model-pill {
            border-radius: var(--radius-2xs);
            z-index: var(--z-popover);
            background: color-mix(in oklab, var(--ink) 6%, transparent);
            box-shadow: var(--elevation-lg), inset 0 0 0 1px var(--line), 0 0 0 2px var(--action-soft);
            transition: opacity var(--duration-normal) ease;
          }
          .model-dot { animation: status-dot-pulse 1.5s ease-in-out infinite; }
        }
      `,
      'apps/web/src/features/chat/styles/sidebar.css': `
        @layer components {
          .project-badge { color: var(--badge-pine-fg); border-radius: 9999px; }
          .drop-line { border-radius: 1px; }
        }
      `,
      'apps/web/src/features/chat/styles/transcript.css': `
        @layer components {
          .user-bubble { border-radius: 18px 18px 5px 18px; box-shadow: 0 1px 0 var(--strong-line); }
          .nested-card {
            border-radius: calc(var(--radius-composer) - 4px);
            box-shadow: 0 3px 8px -1px var(--scroll-shadow);
            mask-image: linear-gradient(to bottom, transparent 0, #000 12px, rgb(0 0 0 / 0.5) 100%);
            animation: local-fade var(--motion-fast);
          }
          @keyframes local-fade { from { opacity: 0; } to { opacity: 1; } }
        }
        @media (max-width: 800px) {
          .user-bubble { padding: 8px; }
        }
      `,
      'apps/web/src/features/chat/components/ChatView.tsx':
        'export const ChatView = ({ ok }: { ok: boolean }) => <div className={ok ? "user-bubble ui-dialog" : "nested-card"} />',
    }),
    [],
  )
})

test('design token invariants (Rules 1-7) reject violations across CSS and TSX', async (t) => {
  const cases = [
    [
      'R1: missing :root.dark variable',
      {
        'apps/web/src/styles/theme.css': VALID_THEME_CSS.replace(
          /(:root\.dark \{[\s\S]*?)--canvas: #fff;\n/,
          '$1',
        ),
      },
      [/:root\.dark 缺少浅色变量 "--canvas"/],
    ],
    [
      'R1: contrast override requires symmetric light/dark blocks and known base tokens',
      {
        'apps/web/src/styles/theme.css':
          VALID_THEME_CSS +
          `:root[data-contrast='strong'] { --canvas: #fafafa; --unknown-var: #111; }\n` +
          `:root.dark[data-contrast='strong'] { --ink: #fafafa; }\n` +
          `:root[data-contrast='orphan'] { --canvas: #fff; }\n`,
      },
      [
        /对比度档位 "strong" 禁止声明未在基础 :root 中定义的令牌 "--unknown-var"/,
        /:root\.dark\[data-contrast='strong'\] 缺少浅色覆写变量 "--canvas"/,
        /:root\[data-contrast='strong'\] 缺少深色覆写变量 "--ink"/,
        /对比度档位 "orphan" 必须同时声明/,
      ],
    ],
    [
      'R1: theme.css self-references var(--badge-*)',
      {
        'apps/web/src/styles/theme.css': VALID_THEME_CSS.replace(
          '--ink: #242424;',
          '--ink: var(--badge-pine-fg);',
        ),
      },
      [/theme\.css 禁止自引用 var\(--badge-\*\)/],
    ],
    [
      'R1: --badge-* and :root.dark scope leaks',
      {
        'apps/web/src/features/models/styles/a.css': '.chip { color: var(--badge-pine-fg); }',
        'apps/web/src/features/chat/styles/a.css': ':root.dark .msg { color: var(--ink); }',
      },
      [/--badge-\* 项目色标变量仅允许出现在/, /:root\.dark 仅允许出现在/],
    ],
    [
      'R2: hardcoded colors, non-black mask color, srgb color-mix and raw palette utilities',
      {
        'apps/web/src/features/chat/styles/a.css': `
          .a { background: #00000073; color: rgb(255 0 0 / 0.5); border-color: color-mix(in srgb, var(--ink) 12%, transparent); @apply hover:text-white; }
          .b { mask-image: linear-gradient(to bottom, #ff0000, transparent); background: color-mix(in srgb-linear, var(--ink) 8%, transparent); }
        `,
        'apps/web/src/features/chat/components/A.tsx':
          'export const A = () => <div className="bg-gray-500 text-[#fff]" />',
      },
      [
        /#00000073/,
        /rgb\(/,
        /color-mix\(in srgb/,
        /#ff0000/,
        /hover:text-white/,
        /bg-gray-500/,
        /text-\[#fff\]/,
      ],
    ],
    [
      'R3: raw numeric font-weight and off-scale weight utilities',
      {
        'apps/web/src/features/chat/styles/a.css': '.title { font-weight: 600; }',
        'apps/web/src/features/chat/components/A.tsx':
          'export const A = () => <span className="font-bold font-[550]" />',
      },
      [/font-weight: 600/, /font-bold/, /font-\[550\]/],
    ],
    [
      'R4: duplicate base :root radius, bare rounded and off-scale px',
      {
        'apps/web/src/styles/global.css': VALID_GLOBAL_CSS.replace(
          '--weight-regular: 400;',
          '--weight-regular: 400; --radius-md: 7px;',
        ),
        'apps/web/src/features/chat/styles/a.css':
          '.a { @apply rounded rounded-[9px]; border-radius: 8px; } .b { border-radius: 999px; }',
        'apps/web/src/features/chat/components/A.tsx':
          'export const A = () => <div className="hover:rounded rounded-[var(--radius-md)]" />',
      },
      [
        /@layer base :root 禁止重复声明 "--radius-md"/,
        /禁止使用裸 "rounded"/,
        /rounded-\[9px\]/,
        /border-radius: 8px/,
        /border-radius: 999px/,
        /hover:rounded/,
        /rounded-\[var\(--radius-md\)\]/,
      ],
    ],
    [
      'R5: missing @theme inline shadow mapping, legacy var(--shadow-*) and raw shadows',
      {
        'apps/web/src/styles/global.css': VALID_GLOBAL_CSS.replace(
          '--shadow-lg: var(--elevation-lg);',
          '',
        ),
        'apps/web/src/features/chat/styles/a.css':
          '.a { box-shadow: var(--shadow-md); } .b { box-shadow: 0 4px 12px var(--overlay); }',
        'apps/web/src/features/chat/components/A.tsx':
          'export const A = () => <div className="shadow-[0_2px_8px_var(--overlay)]" />',
      },
      [
        /@theme inline 必须将 "--shadow-lg" 映射为 "var\(--elevation-lg\)"/,
        /引用 var\(--elevation-\*\) 而非 var\(--shadow-\*\)/,
        /非令牌投影 "0 4px 12px var\(--overlay\)"/,
        /shadow-\[0_2px_8px_var\(--overlay\)\]/,
      ],
    ],
    [
      'R6: raw z-index and undeclared --z-* tokens',
      {
        'apps/web/src/features/chat/styles/a.css':
          '.a { @apply z-30; z-index: 10; } .b { z-index: var(--z-ghost); }',
        'apps/web/src/features/chat/components/A.tsx':
          'export const A = () => <div className="z-[55] z-(--z-unknown)" />',
      },
      [/z-30/, /裸 z-index 数值 "10"/, /--z-ghost/, /z-\[55\]/, /--z-unknown/],
    ],
    [
      'R7: off-scale motion durations and magic ms literals',
      {
        'apps/web/src/features/chat/styles/a.css':
          '.a { @apply duration-120; transition: opacity 140ms ease; } .b { animation: pop 160ms ease; } @keyframes pop { from { opacity: 0; } to { opacity: 1; } }',
        'apps/web/src/features/chat/components/A.tsx':
          'export const A = () => <div className="duration-200 duration-[180ms] duration-(--duration-ghost)" />',
      },
      [/duration-120/, /140ms/, /160ms/, /duration-200/, /duration-\[180ms\]/, /--duration-ghost/],
    ],
    [
      'R7b: missing @theme namespace resets and hard-banned @apply in any stylesheet',
      {
        'apps/web/src/styles/global.css': VALID_GLOBAL_CSS.replace('--color-*: initial; ', ''),
        'apps/web/src/features/chat/styles/markdown.css':
          '@layer components { .md-box { @apply flex gap-2; } }',
        'apps/web/src/app/shell/shell.css': '@layer components { .shell-box { @apply block; } }',
      },
      [
        /--color-\*: initial/,
        /markdown\.css:1: 禁止在样式表中使用 @apply/,
        /shell\.css:1: 禁止在样式表中使用 @apply/,
      ],
    ],
  ]

  for (const [name, overrides, patterns] of cases) {
    await t.test(name, async (t) => {
      const output = (await fixture(t, overrides)).join('\n')
      for (const pattern of patterns) assert.match(output, pattern)
    })
  }
})

test('Rule 8: base-layer reverse dependencies (0 exemptions) and private cross-file @keyframes fail', async (t) => {
  await t.test('styles/ referencing feature classes fails', async (t) => {
    const output = (
      await fixture(t, {
        'apps/web/src/features/chat/styles/project-dialog.css':
          '.project-dialog { color: var(--ink); } .chat-title { color: var(--ink); }',
        'apps/web/src/styles/primitives.css':
          VALID_PRIMITIVES_CSS + '\n.project-dialog[open] { opacity: 1; }\n',
        'apps/web/src/styles/global.css':
          VALID_GLOBAL_CSS + '\n.header-title h1:not(.chat-title) { color: var(--ink); }\n',
      })
    ).join('\n')
    assert.match(
      output,
      /禁止基础层反向依赖上层样式类名 styles -> features\/chat \(\.project-dialog\)/,
    )
    assert.match(output, /禁止基础层反向依赖上层样式类名 styles -> features\/chat \(\.chat-title\)/)
  })

  await t.test('components/ referencing feature class fails', async (t) => {
    const output = (
      await fixture(t, {
        'apps/web/src/features/chat/styles/composer.css':
          '@layer components { .chat-card { color: var(--ink); } }',
        'apps/web/src/components/ui/Probe.tsx':
          'export const Probe = () => <div className="chat-card" />',
      })
    ).join('\n')
    assert.match(
      output,
      /禁止基础层反向依赖上层样式类名 components -> features\/chat \(\.chat-card\)/,
    )
  })

  await t.test(
    'cross-file private @keyframes rejected unless defined in primitives.css',
    async (t) => {
      const output = (
        await fixture(t, {
          'apps/web/src/features/chat/styles/sidebar.css':
            '@keyframes private-pulse { from { opacity: 0; } to { opacity: 1; } }',
          'apps/web/src/features/chat/styles/inspector.css':
            '.dot { animation: private-pulse 1.5s ease infinite; }',
        })
      ).join('\n')
      assert.match(output, /跨文件私有或未定义的 @keyframes "private-pulse"/)
    },
  )
})

test('Rule 9: module-private CSS encapsulation rejects all cross-module private class references (even along JS dependency edges)', async (t) => {
  const base = {
    'apps/web/src/features/settings/settings.css':
      '@layer components { .settings-row { display: flex; } }',
    'apps/web/src/features/models/styles/model-picker.css':
      '@layer components { .model-trigger { display: flex; } }',
    'apps/web/src/features/chat/styles/composer.css':
      '@layer components { .composer { display: block; } .composer .model-trigger { gap: 4px; } }',
    'apps/web/src/app/App.tsx': 'export const App = () => <div className="composer ui-dialog" />',
    'apps/web/src/features/mcp/mcp.css':
      '@layer components { .composer .mcp-item { color: var(--ink); } }',
    'apps/web/src/features/mcp/McpView.tsx':
      'export const McpView = () => <div className="settings-row mcp-item ui-dialog" />',
  }

  const output = (await fixture(t, base)).join('\n')
  assert.match(
    output,
    /禁止跨模块引用私有样式类名 features\/chat -> features\/models \(\.model-trigger\)/,
  )
  assert.match(output, /禁止跨模块引用私有样式类名 app -> features\/chat \(\.composer\)/)
  assert.match(output, /禁止跨模块引用私有样式类名 features\/mcp -> features\/chat \(\.composer\)/)
  assert.match(
    output,
    /禁止跨模块引用私有样式类名 features\/mcp -> features\/settings \(\.settings-row\)/,
  )
})

test('Rule 10 & Rule 11: @layer cascade discipline and single-stylesheet line cap', async (t) => {
  await t.test(
    'rejects bare unlayered top-level selector rules in component/feature CSS',
    async (t) => {
      const output = (
        await fixture(t, {
          'apps/web/src/features/chat/styles/project-dialog.css': `
          @layer components {
            .project-dialog { display: grid; }
          }
          .project-dialog-danger-outline:enabled { color: var(--ink); }
        `,
        })
      ).join('\n')
      assert.match(
        output,
        /禁止在 @layer 外声明顶层选择器规则 "\.project-dialog-danger-outline:enabled"/,
      )
    },
  )

  await t.test('allows @layer, top-level @media and font declarations under Rule 10', async (t) => {
    assert.deepEqual(
      await fixture(t, {
        'apps/web/src/assets/fonts/custom.css':
          "@font-face { font-family: Custom; src: local('Arial'); }",
        'apps/web/src/features/chat/styles/chat-chrome.css': `
          @layer components {
            .chat-header { display: flex; }
          }
          @media (max-width: 640px) {
            .chat-header { gap: 4px; }
          }
        `,
      }),
      [],
    )
  })

  await t.test('rejects stylesheets exceeding MAX_CSS_FILE_LINES cap', async (t) => {
    assert.equal(MAX_CSS_FILE_LINES, 1000)
    const oversized = [
      '@layer components {',
      ...Array.from({ length: 12 }, (_, i) => `  .row-${i} { display: flex; }`),
      '}',
    ].join('\n')
    const output = (
      await fixture(
        t,
        { 'apps/web/src/features/chat/styles/oversized.css': oversized },
        { maxCssFileLines: 10 },
      )
    ).join('\n')
    assert.match(output, /单个样式表行数 14 超过上限 10 行/)
  })

  await t.test('rejects theme.css exceeding MAX_THEME_TOKENS budget cap', async (t) => {
    assert.equal(MAX_THEME_TOKENS, 100)
    const output = (await fixture(t, {}, { maxThemeTokens: 10 })).join('\n')
    assert.match(output, /单主题令牌数 13 超过上限 10/)
  })

  await t.test(
    'dead theme token gate accepts reachable CSS/utility/JS tokens and rejects unused tokens or dead chains',
    async (t) => {
      const miniTheme = [
        '--base-hue: #136264;',
        '--soft-hue: color-mix(in oklab, var(--base-hue) 12%, var(--canvas));',
        '--canvas: #f9faf9;',
        '--accent-hover: #0f5355;',
        '--js-read: #1d2120;',
        '--orphan: #abcdef;',
        '--dead-base: #123456;',
        '--dead-derived: color-mix(in oklab, var(--dead-base) 10%, var(--canvas));',
        '--dead-bridge: #654321;',
        '--comment-only: #111111;',
        ...['xs', 'sm', 'md', 'lg', 'xl'].map((l) => `--elevation-${l}: 0 1px 2px #00000010;`),
      ].join('\n  ')
      const themeCss = `:root {\n  ${miniTheme}\n}\n:root.dark {\n  ${miniTheme}\n}\n`
      const globalCss = VALID_GLOBAL_CSS.replace(
        '--shadow-xs: var(--elevation-xs);',
        '--color-accent-hover: var(--accent-hover); --color-dead-bridge: var(--dead-bridge); --shadow-xs: var(--elevation-xs);',
      )
      const primitivesCss = `@layer components {
        .box {
          background: var(--soft-hue);
          box-shadow: var(--elevation-sm), var(--elevation-md), var(--elevation-lg), var(--elevation-xl);
        }
      }`
      const viewTsx = `
        // --comment-only should not mark a token as used
        const read = (name: string) => name
        export const View = () => <div className="box shadow-xs hover:bg-accent-hover" data-c={read('--js-read')} />
      `

      const violations = await fixture(
        t,
        {
          'apps/web/src/styles/theme.css': themeCss,
          'apps/web/src/styles/global.css': globalCss,
          'apps/web/src/styles/primitives.css': primitivesCss,
          'apps/web/src/features/chat/components/View.tsx': viewTsx,
        },
        { checkUnusedThemeTokens: true },
      )
      const output = violations.join('\n')
      assert.match(output, /未被业务代码引用的主题令牌 "--orphan"/)
      assert.match(output, /未被业务代码引用的主题令牌 "--dead-base"/)
      assert.match(output, /未被业务代码引用的主题令牌 "--dead-derived"/)
      assert.match(output, /未被业务代码引用的主题令牌 "--dead-bridge"/)
      assert.match(output, /未被业务代码引用的主题令牌 "--comment-only"/)
      assert.equal(violations.length, 5)
    },
  )

  await t.test('rejects raw native <dialog> JSX elements while ignoring comments', async (t) => {
    const violations = await fixture(t, {
      'apps/web/src/features/chat/components/LegacyModal.tsx': `
        // 原生 <dialog> 注释不触发误报
        export const LegacyModal = () => <dialog open>legacy</dialog>
      `,
    })
    assert.equal(violations.length, 1)
    assert.match(violations[0], /LegacyModal\.tsx:3.*禁止直接使用原生 <dialog>/)
  })
})

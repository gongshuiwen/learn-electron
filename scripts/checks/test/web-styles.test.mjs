import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { checkWebStyles } from '../web-styles.mjs'

const THEME_BLOCK = [
  '--background: #fff;',
  '--foreground: #0a0a0a;',
  '--card: #fff;',
  '--border: #e5e5e5;',
  '--input: #d6d6d6;',
  '--ring: #171717;',
  '--primary-soft: #17665b18;',
  '--overlay: #00000059;',
  '--scroll-shadow: rgb(0 0 0 / 0.11);',
  '--badge-pine-fg: #13564c;',
].join('\n  ')

const VALID_THEME_CSS = `:root {\n  ${THEME_BLOCK}\n}\n:root.dark {\n  ${THEME_BLOCK}\n}\n`

const VALID_GLOBAL_CSS = `@font-face { font-family: Inter; src: local('Arial'); font-weight: 100 900; }
@theme {
  --color-*: initial;
}
@theme inline {
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-primary-soft: var(--primary-soft);
  --color-overlay: var(--overlay);
}
@layer base {
  :root {
    --radius: 0.625rem;
    --z-base: 1; --z-sticky: 2; --z-edge: 3; --z-rail: 5; --z-float: 6;
    --z-header: 10; --z-resizer: 20; --z-dropdown: 30; --z-sheet: 70; --z-dialog: 80;
    --z-popover: 90; --z-menu: 95; --z-alert-dialog: 100; --z-tooltip: 110;
  }
  :root.dark { color-scheme: dark; }
}
`

const VALID_PRIMITIVES_CSS = `@utility thin-scroll { scrollbar-width: thin; }
@layer components {
  .ui-dialog { border-radius: var(--radius-lg); }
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
  for (const [rel, content] of Object.entries(files)) {
    const filePath = join(root, rel)
    await mkdir(dirname(filePath), { recursive: true })
    await writeFile(filePath, content, 'utf8')
  }
  return checkWebStyles(root, { checkUnusedThemeTokens: false, ...options })
}

test('frontend design token and CSS boundary checker', async (t) => {
  await t.test(
    'real frontend styles pass all token, layer isolation and cross-module boundary checks',
    () => {
      assert.deepEqual(checkWebStyles(fileURLToPath(new URL('../../../', import.meta.url))), [])
    },
  )

  await t.test(
    'valid tokens, mask alpha, stock shadcn utilities and shared styles primitives pass',
    async (t) => {
      const violations = await fixture(t, {
        'apps/web/src/features/chat/styles/sidebar.css': `@layer components {
          .sidebar-row {
            color: var(--badge-pine-fg);
            mask-image: linear-gradient(to bottom, transparent, #000 12px, rgba(0, 0, 0, 1));
            z-index: var(--z-header);
            animation: status-dot-pulse 1.5s ease-in-out infinite;
          }
        }`,
        'apps/web/src/features/chat/components/View.tsx': `
          export function View() {
            return (
              <div className="sidebar-row thin-scroll rounded shadow-xs font-bold duration-200 z-50 bg-card text-foreground border-input ring-ring/50 z-(--z-dialog)">
                ok
              </div>
            )
          }
        `,
      })
      assert.deepEqual(violations, [])
    },
  )

  await t.test('design token invariants reject violations across CSS and TSX', async (t) => {
    await t.test('missing :root.dark variable', async (t) => {
      const violations = await fixture(t, {
        'apps/web/src/styles/theme.css': VALID_THEME_CSS.replace(
          ':root.dark {\n  --background: #fff;\n',
          ':root.dark {\n',
        ),
      })
      assert.ok(violations.some((v) => v.includes(':root.dark 缺少浅色变量 "--background"')))
    })

    await t.test(
      'contrast override requires symmetric light/dark blocks and known base tokens',
      async (t) => {
        const missingDark = await fixture(t, {
          'apps/web/src/styles/theme.css': `${VALID_THEME_CSS}\n:root[data-contrast='strong'] { --border: #111; }\n`,
        })
        assert.ok(missingDark.some((v) => v.includes('对比度档位 "strong" 必须同时声明')))

        const asymmetricAndUnknown = await fixture(t, {
          'apps/web/src/styles/theme.css': [
            VALID_THEME_CSS,
            `:root[data-contrast='strong'] { --border: #111; --unknown-token: #222; }`,
            `:root.dark[data-contrast='strong'] { --input: #333; }`,
          ].join('\n'),
        })
        const output = asymmetricAndUnknown.join('\n')
        assert.match(output, /禁止声明未在基础 :root 中定义的令牌 "--unknown-token"/)
        assert.match(output, /:root\.dark\[data-contrast='strong'\] 缺少浅色覆写变量 "--border"/)
        assert.match(output, /:root\[data-contrast='strong'\] 缺少深色覆写变量 "--input"/)
      },
    )

    await t.test('theme.css self-references var(--badge-*)', async (t) => {
      const violations = await fixture(t, {
        'apps/web/src/styles/theme.css': VALID_THEME_CSS.replaceAll(
          '--overlay: #00000059;',
          '--overlay: var(--badge-pine-fg);',
        ),
      })
      assert.ok(violations.some((v) => v.includes('theme.css 禁止自引用 var(--badge-*)')))
    })

    await t.test('--badge-* and :root.dark scope leaks', async (t) => {
      const violations = await fixture(t, {
        'apps/web/src/features/chat/styles/chat.css': `@layer components {
          :root.dark .leak { color: var(--badge-pine-fg); }
        }`,
      })
      const output = violations.join('\n')
      assert.match(output, /:root\.dark 仅允许出现在 styles\/theme\.css 与 styles\/global\.css/)
      assert.match(output, /--badge-\* 项目色标变量仅允许出现在/)
    })

    await t.test(
      'hardcoded colors, non-black mask color, srgb color-mix and raw palette utilities',
      async (t) => {
        const violations = await fixture(t, {
          'apps/web/src/features/chat/styles/chat.css': `@layer components {
          .bad {
            color: #123456;
            background: oklch(0.5 0.1 180);
            border-color: color-mix(in srgb, var(--foreground) 12%, transparent);
            mask-image: linear-gradient(to bottom, #fff, transparent);
          }
        }`,
          'apps/web/src/features/chat/components/Bad.tsx': `
          export const Bad = () => <div className="bg-blue-500 hover:text-zinc-400 border-[#fff] bg-[rgb(1,2,3)]" />
        `,
        })
        const output = violations.join('\n')
        assert.match(output, /硬编码颜色 "#123456"/)
        assert.match(output, /硬编码颜色 "oklch\("/)
        assert.match(output, /禁止使用 color-mix\(in srgb/)
        assert.match(output, /硬编码颜色 "#fff"/)
        assert.match(output, /裸调色板或硬编码颜色工具类 "bg-blue-500"/)
        assert.match(output, /裸调色板或硬编码颜色工具类 "hover:text-zinc-400"/)
        assert.match(output, /裸调色板或硬编码颜色工具类 "border-\[#fff\]"/)
        assert.match(output, /裸调色板或硬编码颜色工具类 "bg-\[rgb\(1,2,3\)\]"/)
      },
    )

    await t.test('undeclared --z-* tokens', async (t) => {
      const violations = await fixture(t, {
        'apps/web/src/features/chat/styles/chat.css': `@layer components {
          .z { z-index: var(--z-ghost); }
        }`,
        'apps/web/src/features/chat/components/Z.tsx': `
          export const Z = () => <div className="z-(--z-nope)" />
        `,
      })
      const output = violations.join('\n')
      assert.match(output, /未在 global\.css 中声明的层级令牌 "--z-ghost"/)
      assert.match(output, /未在 global\.css 中声明的层级令牌 "--z-nope"/)
    })

    await t.test(
      'missing @theme color reset, missing --radius, and hard-banned @apply',
      async (t) => {
        const violations = await fixture(t, {
          'apps/web/src/styles/global.css': VALID_GLOBAL_CSS.replace(
            '--color-*: initial;',
            '',
          ).replace('--radius: 0.625rem;', ''),
          'apps/web/src/features/chat/styles/chat.css': `@layer components {
          .bad-apply { @apply bg-blue-500; }
        }`,
        })
        const output = violations.join('\n')
        assert.match(output, /--color-\*: initial/)
        assert.match(output, /缺少 shadcn\/ui 圆角基准 "--radius"/)
        assert.match(output, /禁止在样式表中使用 @apply/)
        assert.match(output, /裸调色板或硬编码颜色工具类 "bg-blue-500"/)
      },
    )
  })

  await t.test(
    'base-layer reverse dependencies and private cross-file @keyframes fail',
    async (t) => {
      await t.test('styles/ referencing feature classes fails', async (t) => {
        const violations = await fixture(t, {
          'apps/web/src/features/chat/styles/chat.css':
            '@layer components { .chat-only { color: inherit; } }',
          'apps/web/src/styles/primitives.css': `${VALID_PRIMITIVES_CSS}\n@layer components { .chat-only { opacity: 0.9; } }`,
        })
        assert.ok(
          violations.some((v) =>
            v.includes('基础层 styles 与业务模块重复声明顶层样式类名 ".chat-only"'),
          ),
        )
      })

      await t.test('components/ referencing feature class fails', async (t) => {
        const violations = await fixture(t, {
          'apps/web/src/features/chat/styles/chat.css':
            '@layer components { .chat-box { color: inherit; } }',
          'apps/web/src/components/ui/Widget.tsx': `export const Widget = () => <div className="chat-box" />`,
        })
        assert.ok(
          violations.some((v) =>
            v.includes('禁止基础层反向依赖上层样式类名 components -> features/chat (.chat-box)'),
          ),
        )
      })

      await t.test(
        'cross-file private @keyframes rejected unless defined in primitives.css',
        async (t) => {
          const violations = await fixture(t, {
            'apps/web/src/features/chat/styles/a.css': `@layer components { @keyframes local-spin { from { opacity: 0; } to { opacity: 1; } } }`,
            'apps/web/src/features/chat/styles/b.css': `@layer components { .b { animation: local-spin 1s ease; } }`,
          })
          assert.ok(
            violations.some((v) => v.includes('跨文件私有或未定义的 @keyframes "local-spin"')),
          )
        },
      )
    },
  )

  await t.test(
    'module-private CSS encapsulation rejects cross-module private class references',
    async (t) => {
      const violations = await fixture(t, {
        'apps/web/src/features/chat/styles/chat.css':
          '@layer components { .chat-private { color: inherit; } }',
        'apps/web/src/app/App.tsx': `export const App = () => <div className="chat-private" />`,
      })
      assert.ok(
        violations.some((v) =>
          v.includes('禁止跨模块引用私有样式类名 app -> features/chat (.chat-private)'),
        ),
      )
    },
  )

  await t.test(
    '@layer cascade discipline, line cap, token budget, dead tokens, <dialog> and alias guards',
    async (t) => {
      await t.test(
        'rejects bare unlayered top-level selector rules in component/feature CSS',
        async (t) => {
          const violations = await fixture(t, {
            'apps/web/src/features/chat/styles/chat.css': `.unlayered { color: inherit; }`,
          })
          assert.ok(
            violations.some((v) => v.includes('禁止在 @layer 外声明顶层选择器规则 ".unlayered"')),
          )
        },
      )

      await t.test('rejects stylesheets exceeding MAX_CSS_FILE_LINES cap', async (t) => {
        const violations = await fixture(
          t,
          {
            'apps/web/src/features/chat/styles/huge.css': `@layer components {\n${'  /* pad */\n'.repeat(20)}}\n`,
          },
          { maxCssFileLines: 10 },
        )
        assert.ok(
          violations.some((v) => v.includes('单个样式表行数') && v.includes('超过上限 10 行')),
        )
      })

      await t.test('rejects theme.css exceeding MAX_THEME_TOKENS budget cap', async (t) => {
        const extra = Array.from({ length: 12 }, (_, i) => `--extra-${i}: #111;`).join('\n  ')
        const violations = await fixture(
          t,
          {
            'apps/web/src/styles/theme.css': `:root {\n  ${THEME_BLOCK}\n  ${extra}\n}\n:root.dark {\n  ${THEME_BLOCK}\n  ${extra}\n}\n`,
          },
          { maxThemeTokens: 15 },
        )
        assert.ok(violations.some((v) => v.includes('单主题令牌数') && v.includes('超过上限 15')))
      })

      await t.test(
        'dead theme token gate exempts standard shadcn tokens while rejecting unused custom tokens',
        async (t) => {
          const miniTheme = [
            '--background: #ffffff;',
            '--sidebar-ring: #171717;',
            '--custom-base: #123456;',
            '--custom-derived: color-mix(in oklab, var(--custom-base) 10%, transparent);',
            '--custom-utility: #abcdef;',
            '--js-read: #445566;',
            '--dead-custom: #fedcba;',
            '--dead-bridge: #654321;',
            '--comment-only: #111111;',
          ].join('\n  ')
          const themeCss = `:root {\n  ${miniTheme}\n}\n:root.dark {\n  ${miniTheme}\n}\n`
          const globalCss = VALID_GLOBAL_CSS.replace(
            '--color-overlay: var(--overlay);',
            '--color-custom-utility: var(--custom-utility); --color-dead-bridge: var(--dead-bridge);',
          )
          const primitivesCss = `@layer components { .box { background: var(--custom-derived); } }`
          const viewTsx = `
          // --comment-only should not mark a token as used
          const read = (name: string) => name
          export const View = () => <div className="box hover:bg-custom-utility" data-c={read('--js-read')} />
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
          assert.doesNotMatch(output, /--background/)
          assert.doesNotMatch(output, /--sidebar-ring/)
          assert.match(output, /未被业务代码引用的主题令牌 "--dead-custom"/)
          assert.match(output, /未被业务代码引用的主题令牌 "--dead-bridge"/)
          assert.match(output, /未被业务代码引用的主题令牌 "--comment-only"/)
          assert.equal(violations.length, 3)
        },
      )

      await t.test(
        'rejects raw native <dialog> JSX elements while ignoring comments',
        async (t) => {
          const violations = await fixture(t, {
            'apps/web/src/features/chat/components/LegacyModal.tsx': `
          // 原生 <dialog> 注释不触发误报
          export const LegacyModal = () => <dialog open>legacy</dialog>
        `,
          })
          assert.equal(violations.length, 1)
          assert.match(violations[0], /LegacyModal\.tsx:3.*禁止直接使用原生 <dialog>/)
        },
      )

      await t.test('rejects parallel or split color aliases in @theme inline', async (t) => {
        const violations = await fixture(t, {
          'apps/web/src/styles/global.css': VALID_GLOBAL_CSS.replace(
            '--color-overlay: var(--overlay);',
            '--color-canvas: var(--background); --background-color-muted: var(--card);',
          ),
        })
        const output = violations.join('\n')
        assert.equal(violations.length, 2)
        assert.match(output, /--color-canvas.*var\(--canvas\)/)
        assert.match(output, /独立颜色命名空间别名 "--background-color-muted"/)
      })
    },
  )
})

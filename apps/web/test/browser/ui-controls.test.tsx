import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Badge,
  BusyLabel,
  Button,
  ButtonGroup,
  ButtonGroupSeparator,
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  CommandPalette,
  ComposerTrigger,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  EmptyState,
  InlineBanner,
  InlineStatus,
  Input,
  Kbd,
  KbdGroup,
  Label,
  PasswordInput,
  Popover,
  PopoverContent,
  PopoverTrigger,
  RadioCardGroup,
  RadioCardItem,
  SearchField,
  SegmentedControl,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  Separator,
  Sheet,
  SheetContent,
  Skeleton,
  Spinner,
  StatusBadge,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  Toggle,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components'

test('Switch toggles aria-checked on pointer and keyboard activation and respects disabled', async () => {
  function Demo() {
    const [enabled, setEnabled] = useState(false)
    const [vision, setVision] = useState(false)
    const [locked, setLocked] = useState(false)
    return (
      <div>
        <Switch aria-label="自动更新" checked={enabled} onCheckedChange={setEnabled} />
        <label htmlFor="demo-vision-switch">
          <span>支持图片输入</span>
          <Switch id="demo-vision-switch" size="sm" checked={vision} onCheckedChange={setVision} />
        </label>
        <Switch aria-label="锁定开关" checked={locked} disabled onCheckedChange={setLocked} />
      </div>
    )
  }

  await render(<Demo />)
  const toggle = page.getByRole('switch', { name: '自动更新', exact: true })
  const visionToggle = page.getByRole('switch', { name: '支持图片输入', exact: true })
  const disabledToggle = page.getByRole('switch', { name: '锁定开关', exact: true })

  await expect.element(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect.element(toggle).toHaveAttribute('aria-checked', 'true')

  await userEvent.keyboard(' ')
  await expect.element(toggle).toHaveAttribute('aria-checked', 'false')

  await expect.element(visionToggle).toHaveAttribute('aria-checked', 'false')
  await page.getByText('支持图片输入', { exact: true }).click()
  await expect.element(visionToggle).toHaveAttribute('aria-checked', 'true')

  await expect.element(disabledToggle).toBeDisabled()
  await expect.element(disabledToggle).toHaveAttribute('aria-checked', 'false')
})

test('SegmentedControl keeps option and group widths stable across selection changes', async () => {
  const options = [
    { value: 'http', label: 'Streamable HTTP' },
    { value: 'stdio', label: '本地 Stdio' },
    { value: 'system', label: '跟随系统' },
  ] as const

  function Demo() {
    const [value, setValue] = useState<'http' | 'stdio' | 'system'>('http')
    return (
      <SegmentedControl aria-label="传输方式" value={value} options={options} onChange={setValue} />
    )
  }

  await render(<Demo />)
  const group = page.getByRole('group', { name: '传输方式', exact: true })
  const httpBtn = page.getByRole('button', { name: 'Streamable HTTP', exact: true })
  const stdioBtn = page.getByRole('button', { name: '本地 Stdio', exact: true })
  const systemBtn = page.getByRole('button', { name: '跟随系统', exact: true })

  const groupWidthBefore = group.element().getBoundingClientRect().width
  const httpWidthBefore = httpBtn.element().getBoundingClientRect().width
  const stdioWidthBefore = stdioBtn.element().getBoundingClientRect().width

  await expect.element(httpBtn).toHaveAttribute('aria-pressed', 'true')
  await stdioBtn.click()
  await expect.element(stdioBtn).toHaveAttribute('aria-pressed', 'true')
  await expect.element(httpBtn).toHaveAttribute('aria-pressed', 'false')

  await userEvent.keyboard('{ArrowRight}{Enter}')
  await expect.element(systemBtn).toHaveAttribute('aria-pressed', 'true')
  await expect.element(stdioBtn).toHaveAttribute('aria-pressed', 'false')

  expect(Math.abs(group.element().getBoundingClientRect().width - groupWidthBefore)).toBeLessThan(
    0.5,
  )
  expect(Math.abs(httpBtn.element().getBoundingClientRect().width - httpWidthBefore)).toBeLessThan(
    0.5,
  )
  expect(
    Math.abs(stdioBtn.element().getBoundingClientRect().width - stdioWidthBefore),
  ).toBeLessThan(0.5)
})

test('BusyLabel preserves parent button width when toggling busy state', async () => {
  function Demo() {
    const [busy, setBusy] = useState(false)
    return (
      <Button aria-busy={busy} onClick={() => setBusy((current) => !current)}>
        <BusyLabel busy={busy} idle="测试连接" pending="正在测试连接…" />
      </Button>
    )
  }

  await render(<Demo />)
  const button = page.getByRole('button')
  const widthBefore = button.element().getBoundingClientRect().width

  await button.click()
  await expect.element(button).toHaveAttribute('aria-busy', 'true')
  const widthBusy = button.element().getBoundingClientRect().width

  expect(Math.abs(widthBusy - widthBefore)).toBeLessThan(0.5)
})

test('PasswordInput synchronizes input type, aria-pressed and toggle labels', async () => {
  await render(
    <PasswordInput
      aria-label="API Key"
      defaultValue="sk-test-token"
      showLabel="显示密钥"
      hideLabel="隐藏密钥"
    />,
  )

  const input = document.querySelector<HTMLInputElement>('input[aria-label="API Key"]')!
  expect(input.type).toBe('password')

  const showBtn = page.getByRole('button', { name: '显示密钥', exact: true })
  await expect.element(showBtn).toHaveAttribute('aria-pressed', 'false')
  await showBtn.click()

  expect(input.type).toBe('text')
  const hideBtn = page.getByRole('button', { name: '隐藏密钥', exact: true })
  await expect.element(hideBtn).toHaveAttribute('aria-pressed', 'true')
})

test('InlineStatus automatically maps error to role=alert and other kinds to role=status', async () => {
  await render(
    <div>
      <InlineStatus kind="error">连接失败</InlineStatus>
      <InlineStatus kind="success">已保存</InlineStatus>
      <InlineStatus>未保存更改</InlineStatus>
    </div>,
  )

  await expect.element(page.getByRole('alert')).toHaveTextContent('连接失败')
  const statuses = page.getByRole('status').elements()
  expect(statuses.map((node) => node.textContent)).toEqual(['已保存', '未保存更改'])
})

test('Checkbox supports wrapping label activation, keyboard toggling, and disabled guard', async () => {
  function Demo() {
    const [checked, setChecked] = useState(false)
    return (
      <div>
        <label>
          <Checkbox checked={checked} onCheckedChange={setChecked} />
          <span>启用本地工具</span>
        </label>
        <label>
          <Checkbox checked={false} disabled onCheckedChange={() => {}} />
          <span>禁用选项</span>
        </label>
      </div>
    )
  }

  await render(<Demo />)
  const checkbox = page.getByRole('checkbox', { name: '启用本地工具', exact: true })
  const disabledBox = page.getByRole('checkbox', { name: '禁用选项', exact: true })

  await expect.element(checkbox).toHaveAttribute('aria-checked', 'false')
  await page.getByText('启用本地工具', { exact: true }).click()
  await expect.element(checkbox).toHaveAttribute('aria-checked', 'true')

  await checkbox.click()
  await expect.element(checkbox).toHaveAttribute('aria-checked', 'false')
  await userEvent.keyboard(' ')
  await expect.element(checkbox).toHaveAttribute('aria-checked', 'true')

  await expect.element(disabledBox).toBeDisabled()
  await expect.element(disabledBox).toHaveAttribute('aria-checked', 'false')
})

test('Input, Textarea, Select, Badge and Button share unified slot attributes and geometry', async () => {
  await render(
    <div className="grid gap-2">
      <Input aria-label="名称" defaultValue="Ashore" />
      <Select defaultValue="openai">
        <SelectTrigger aria-label="协议" className="w-full">
          <SelectValue>OpenAI</SelectValue>
        </SelectTrigger>
        <SelectContent aria-label="协议列表">
          <SelectGroup>
            <SelectLabel>云端</SelectLabel>
            <SelectItem value="openai">OpenAI</SelectItem>
          </SelectGroup>
          <SelectSeparator />
          <SelectGroup>
            <SelectLabel>本地</SelectLabel>
            <SelectItem value="ollama">Ollama</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      <Textarea aria-label="参数" defaultValue="-y" />
      <Badge variant="secondary" className="bg-warning-soft text-warning-text">
        高风险
      </Badge>
      <StatusBadge tone="warning" compact>
        待审批
      </StatusBadge>
      <Separator />
      <Button size="xs" className="bg-warning text-warning-foreground hover:bg-warning/90">
        确认开启
      </Button>
    </div>,
  )

  const inputEl = page.getByRole('textbox', { name: '名称', exact: true }).element()
  const selectEl = page.getByRole('combobox', { name: '协议', exact: true }).element()
  expect(Math.round(inputEl.getBoundingClientRect().height)).toBe(32)
  expect(Math.round(selectEl.getBoundingClientRect().height)).toBe(32)
  expect(window.getComputedStyle(inputEl).borderRadius).toBe(
    window.getComputedStyle(selectEl).borderRadius,
  )
  await expect
    .element(page.getByText('高风险', { exact: true }))
    .toHaveAttribute('data-slot', 'badge')
  const statusBadgeEl = page.getByText('待审批', { exact: true })
  await expect.element(statusBadgeEl).toHaveAttribute('data-slot', 'badge')
  await expect.element(statusBadgeEl).toHaveAttribute('data-tone', 'warning')
  expect(Math.round(statusBadgeEl.element().getBoundingClientRect().height)).toBe(20)
  await expect.element(page.getByRole('separator')).toHaveAttribute('data-slot', 'separator')

  await page.getByRole('combobox', { name: '协议', exact: true }).click()
  const listbox = page.getByRole('listbox', { name: '协议列表', exact: true })
  await expect.element(listbox).toBeVisible()
  await expect.element(listbox.getByRole('option', { name: 'Ollama', exact: true })).toBeVisible()
  await userEvent.keyboard('{Escape}')
})

test('Dialog layers DropdownMenu, Popover, ContextMenu, Tooltip and sibling AlertDialog with LIFO Escape isolation', async () => {
  const onAction = vi.fn()
  const onContext = vi.fn()

  function DialogOverlayDemo() {
    const [dialogOpen, setDialogOpen] = useState(true)
    const [alertOpen, setAlertOpen] = useState(false)
    return (
      <TooltipProvider delay={0}>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent aria-label="测试弹窗">
            <DialogTitle>测试弹窗</DialogTitle>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button size="sm" />}>弹窗内菜单</DropdownMenuTrigger>
                <DropdownMenuContent aria-label="弹窗操作">
                  <DropdownMenuItem onClick={onAction}>执行操作</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <Popover>
                <PopoverTrigger render={<ComposerTrigger />}>输入胶囊</PopoverTrigger>
                <PopoverContent role="dialog" aria-label="测试弹层" className="p-2">
                  弹层内容
                </PopoverContent>
              </Popover>

              <ContextMenu>
                <ContextMenuTrigger render={<button type="button" />}>右键目标</ContextMenuTrigger>
                <ContextMenuContent aria-label="右键操作">
                  <ContextMenuItem onClick={onContext}>右键执行</ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>

              <Tooltip>
                <TooltipTrigger render={<button type="button" aria-label="提示按钮" />}>
                  提示
                </TooltipTrigger>
                <TooltipContent>快捷提示内容</TooltipContent>
              </Tooltip>

              <Select defaultValue="a">
                <SelectTrigger aria-label="弹窗内下拉">
                  <SelectValue>选项 A</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="a">选项 A</SelectItem>
                  <SelectItem value="b">选项 B</SelectItem>
                </SelectContent>
              </Select>

              <Button size="sm" variant="destructive" onClick={() => setAlertOpen(true)}>
                打开二次确认
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {alertOpen ? (
          <AlertDialog
            open
            onOpenChange={(next) => {
              if (!next) setAlertOpen(false)
            }}
          >
            <AlertDialogContent>
              <AlertDialogTitle>确认操作？</AlertDialogTitle>
              <AlertDialogDescription>此操作仅关闭顶层确认框。</AlertDialogDescription>
              <AlertDialogFooter>
                <Button variant="outline" onClick={() => setAlertOpen(false)}>
                  取消
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : null}
      </TooltipProvider>
    )
  }

  await render(<DialogOverlayDemo />)
  const dialog = page.getByRole('dialog', { name: '测试弹窗', exact: true })
  await expect.element(dialog).toBeVisible()
  expect(document.querySelectorAll('dialog')).toHaveLength(0)

  // DropdownMenu stacks above Dialog on the unified portal layer without native <dialog> top-layer conflicts.
  await page.getByRole('button', { name: '弹窗内菜单', exact: true }).click()
  const menu = page.getByRole('menu', { name: '弹窗操作', exact: true })
  await expect.element(menu).toBeVisible()
  await menu.getByRole('menuitem', { name: '执行操作', exact: true }).click()
  expect(onAction).toHaveBeenCalledTimes(1)

  // ComposerTrigger maintains 28px height and Popover dismisses on Escape without closing the parent Dialog.
  const pill = page.getByRole('button', { name: '输入胶囊', exact: true })
  expect(Math.round(pill.element().getBoundingClientRect().height)).toBe(28)
  await pill.click()
  const pop = page.getByRole('dialog', { name: '测试弹层', exact: true })
  await expect.element(pop).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(pop).not.toBeInTheDocument()
  await expect.element(dialog).toBeVisible()
  await expect.element(pill).toHaveFocus()

  // ContextMenu opens and executes cleanly above Dialog.
  const ctxTarget = page.getByRole('button', { name: '右键目标', exact: true })
  ctxTarget
    .element()
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  const ctxMenu = page.getByRole('menu', { name: '右键操作', exact: true })
  await expect.element(ctxMenu).toBeVisible()
  await ctxMenu.getByRole('menuitem', { name: '右键执行', exact: true }).click()
  expect(onContext).toHaveBeenCalledTimes(1)

  // Tooltip reveals on hover and dismisses on Escape without closing the parent Dialog.
  await userEvent.hover(page.getByRole('button', { name: '提示按钮', exact: true }))
  await expect.element(page.getByText('快捷提示内容', { exact: true })).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(page.getByText('快捷提示内容', { exact: true })).not.toBeInTheDocument()
  await expect.element(dialog).toBeVisible()

  // Select popup stacks above Dialog and dismisses on Escape without closing the parent Dialog.
  const selectTrigger = page.getByRole('combobox', { name: '弹窗内下拉', exact: true })
  await selectTrigger.click()
  const selectOption = page.getByRole('option', { name: '选项 B', exact: true })
  await expect.element(selectOption).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(selectOption).not.toBeInTheDocument()
  await expect.element(dialog).toBeVisible()

  // Sibling AlertDialog stacks above Dialog; Escape closes only AlertDialog while keeping Dialog open.
  await page.getByRole('button', { name: '打开二次确认', exact: true }).click()
  const alert = page.getByRole('alertdialog', { name: '确认操作？', exact: true })
  await expect.element(alert).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(alert).not.toBeInTheDocument()
  await expect.element(dialog).toBeVisible()
})

test('Sheet honors --chrome-top safe area and CommandPalette guards IME Escape and Enter', async () => {
  const onSelect = vi.fn()
  const onClose = vi.fn()

  function Demo() {
    const [sheetOpen, setSheetOpen] = useState(true)
    const [paletteOpen, setPaletteOpen] = useState(false)
    const [query, setQuery] = useState('')
    return (
      <div className="app-shell" data-window-chrome="overlay">
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetContent side="right" aria-label="测试抽屉" className="w-[260px] bg-sidebar p-3">
            <Button size="sm" onClick={() => setPaletteOpen(true)}>
              打开搜索
            </Button>
          </SheetContent>
        </Sheet>
        {paletteOpen ? (
          <CommandPalette
            label="命令搜索"
            inputLabel="搜索命令"
            placeholder="输入关键词"
            clearLabel="清除"
            listLabel="命令结果"
            emptyMessage="无结果"
            query={query}
            onQueryChange={setQuery}
            items={[{ id: 'one', title: '目标命令', onSelect }]}
            onClose={() => {
              onClose()
              setPaletteOpen(false)
            }}
          />
        ) : null}
      </div>
    )
  }

  await render(<Demo />)
  const sheet = page.getByRole('dialog', { name: '测试抽屉', exact: true })
  await expect.element(sheet).toBeVisible()
  expect(Math.round(sheet.element().getBoundingClientRect().top)).toBe(32)

  // CommandPalette opens above Sheet and ignores IME composing Escape / Enter.
  await sheet.getByRole('button', { name: '打开搜索', exact: true }).click()
  const palette = page.getByRole('dialog', { name: '命令搜索', exact: true })
  const input = palette.getByRole('combobox', { name: '搜索命令', exact: true })
  await expect.element(input).toHaveFocus()

  input.element().dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
      isComposing: true,
    }),
  )
  input.element().dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      isComposing: true,
    }),
  )
  await expect.element(palette).toBeVisible()
  expect(onClose).not.toHaveBeenCalled()
  expect(onSelect).not.toHaveBeenCalled()

  // Non-composing Escape closes only CommandPalette and keeps underlying Sheet open.
  await userEvent.keyboard('{Escape}')
  await expect.element(palette).not.toBeInTheDocument()
  await expect.element(sheet).toBeVisible()
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('RadioCardGroup and Tabs support keyboard selection with zero layout shift', async () => {
  function Demo() {
    const [policy, setPolicy] = useState('always')
    const [tab, setTab] = useState('a')
    return (
      <div className="grid gap-3">
        <RadioCardGroup
          aria-label="审批策略"
          value={policy}
          onValueChange={(next) => setPolicy(String(next))}
        >
          <RadioCardItem
            value="always"
            title="逐次审批"
            description="每次调用确认"
            checked={policy === 'always'}
          />
          <RadioCardItem
            value="never"
            title="全部免审批"
            description="高风险自动执行"
            tone="warning"
            checked={policy === 'never'}
          />
          <RadioCardItem
            value="disabled"
            title="不可用模式"
            disabled
            checked={policy === 'disabled'}
          />
        </RadioCardGroup>

        <Tabs value={tab} onValueChange={(next) => setTab(String(next))}>
          <TabsList activateOnFocus aria-label="演示标签">
            <TabsTrigger value="a">标签一</TabsTrigger>
            <TabsTrigger value="b">标签二</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
    )
  }

  await render(<Demo />)
  const alwaysRadio = page.getByRole('radio', { name: /逐次审批/ })
  const neverRadio = page.getByRole('radio', { name: /全部免审批/ })
  const disabledRadio = page.getByRole('radio', { name: /不可用模式/ })

  const groupRectBefore = document
    .querySelector<HTMLElement>('[data-slot="radio-card-group"]')!
    .getBoundingClientRect()
  await expect.element(alwaysRadio).toHaveAttribute('aria-checked', 'true')
  await expect.element(disabledRadio).toHaveAttribute('aria-disabled', 'true')
  await neverRadio.click()
  await expect.element(neverRadio).toHaveAttribute('aria-checked', 'true')
  const groupRectAfter = document
    .querySelector<HTMLElement>('[data-slot="radio-card-group"]')!
    .getBoundingClientRect()
  expect(Math.abs(groupRectAfter.height - groupRectBefore.height)).toBeLessThan(0.5)

  const tabA = page.getByRole('tab', { name: '标签一', exact: true })
  const tabB = page.getByRole('tab', { name: '标签二', exact: true })
  await tabA.click()
  await expect.element(tabA).toHaveAttribute('aria-selected', 'true')
  await userEvent.keyboard('{ArrowRight}')
  await expect.element(tabB).toHaveAttribute('aria-selected', 'true')
})

test('Collapsible, Toggle, InputGroup SearchField, ButtonGroup, Kbd, Spinner, Skeleton, EmptyState and InlineBanner preserve slot and a11y contracts', async () => {
  function Demo() {
    const [open, setOpen] = useState(false)
    const [pinned, setPinned] = useState(false)
    const [query, setQuery] = useState('alpha')
    return (
      <div className="grid gap-3">
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleTrigger>高级选项</CollapsibleTrigger>
          <CollapsibleContent>隐藏详情内容</CollapsibleContent>
        </Collapsible>

        <Toggle pressed={pinned} onPressedChange={setPinned} aria-label="置顶开关">
          置顶
        </Toggle>

        <SearchField
          compact
          aria-label="筛选条目"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onClear={query ? () => setQuery('') : undefined}
        />

        <ButtonGroup aria-label="审批组合">
          <Button size="sm">批准</Button>
          <ButtonGroupSeparator />
          <Button size="icon-sm" aria-label="更多审批">
            v
          </Button>
        </ButtonGroup>

        <KbdGroup>
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
        <Spinner aria-hidden="true" />
        <Skeleton className="h-4 w-24" />
        <EmptyState
          variant="box"
          compact
          icon={<span aria-hidden="true">!</span>}
          title="暂无数据"
          hint="可稍后重试"
        />
        <InlineBanner kind="warn" strip role="note">
          提示横幅内容
        </InlineBanner>
      </div>
    )
  }

  await render(<Demo />)

  const trigger = page.getByRole('button', { name: '高级选项', exact: true })
  await expect.element(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect.element(page.getByText('隐藏详情内容', { exact: true })).not.toBeInTheDocument()
  await trigger.click()
  await expect.element(trigger).toHaveAttribute('aria-expanded', 'true')
  await expect.element(page.getByText('隐藏详情内容', { exact: true })).toBeVisible()

  const toggle = page.getByRole('button', { name: '置顶开关', exact: true })
  await expect.element(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()
  await expect.element(toggle).toHaveAttribute('aria-pressed', 'true')

  const searchInput = page.getByRole('searchbox', { name: '筛选条目', exact: true })
  await expect.element(searchInput).toHaveValue('alpha')
  await page.getByRole('button', { name: '清除搜索词', exact: true }).click()
  await expect.element(searchInput).toHaveValue('')

  expect(document.querySelector('[data-slot="button-group"]')).not.toBeNull()
  expect(document.querySelector('[data-slot="kbd-group"] [data-slot="kbd"]')).not.toBeNull()
  expect(document.querySelector('[data-slot="spinner"]')).not.toBeNull()
  expect(document.querySelector('[data-slot="skeleton"]')).not.toBeNull()
  expect(
    document.querySelector('[data-slot="empty-state"] [data-slot="empty-header"]'),
  ).not.toBeNull()
  expect(
    document.querySelector('[data-slot="empty-state"] [data-slot="empty-icon"]'),
  ).not.toBeNull()
  expect(document.querySelector('[data-slot="inline-banner"][data-layout="strip"]')).not.toBeNull()
})

test('Label and DropdownMenu radio group preserve a11y association, anchor and 16px indicator slot', async () => {
  function Demo() {
    const [mode, setMode] = useState('alpha')
    return (
      <div className="grid gap-3 pt-16">
        <div className="flex items-center gap-2">
          <Label htmlFor="demo-label-input">字段名称</Label>
          <Input id="demo-label-input" defaultValue="hello" />
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger render={<Button size="sm" />}>选择模式</DropdownMenuTrigger>
          <DropdownMenuContent aria-label="演示模式">
            <DropdownMenuGroup>
              <DropdownMenuLabel>模式</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={mode} onValueChange={(next) => setMode(String(next))}>
                <DropdownMenuRadioItem value="alpha" closeOnClick>
                  选项甲
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="beta" closeOnClick>
                  选项乙
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    )
  }

  await render(<Demo />)

  expect(document.querySelector('[data-slot="label"]')).not.toBeNull()
  await expect
    .element(page.getByRole('textbox', { name: '字段名称', exact: true }))
    .toHaveValue('hello')

  await page.getByRole('button', { name: '选择模式', exact: true }).click()
  const menu = page.getByRole('menu', { name: '演示模式', exact: true })
  await expect.element(menu).toBeVisible()
  const alpha = menu.getByRole('menuitemradio', { name: '选项甲', exact: true }).element()
  const beta = menu.getByRole('menuitemradio', { name: '选项乙', exact: true }).element()
  const alphaIndicator = alpha.querySelector<HTMLElement>(
    '[data-slot="dropdown-menu-radio-indicator"]',
  )!
  const betaIndicator = beta.querySelector<HTMLElement>(
    '[data-slot="dropdown-menu-radio-indicator"]',
  )!
  expect(alphaIndicator.querySelector('svg')).not.toBeNull()
  expect(betaIndicator.querySelector('svg')).toBeNull()
  expect(Math.round(alphaIndicator.getBoundingClientRect().width)).toBe(16)
  expect(Math.round(betaIndicator.getBoundingClientRect().width)).toBe(16)

  await menu.getByRole('menuitemradio', { name: '选项乙', exact: true }).click()
  await expect.element(menu).not.toBeInTheDocument()
})

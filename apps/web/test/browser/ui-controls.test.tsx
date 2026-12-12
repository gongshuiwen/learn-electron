import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { cdp, page, userEvent } from 'vitest/browser'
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
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Combobox,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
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
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FormField,
  InlineBanner,
  InlineStatus,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemSeparator,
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

function expectAligned(first: Element, second: Element) {
  const a = first.getBoundingClientRect()
  const b = second.getBoundingClientRect()
  expect(Math.abs(a.top + a.height / 2 - b.top - b.height / 2)).toBeLessThan(0.5)
}

function expectInset(group: Element, item: Element) {
  const outer = group.getBoundingClientRect()
  const inner = item.getBoundingClientRect()
  expect(outer.height).toBe(32)
  expect(inner.height).toBe(26)
  expect(inner.top - outer.top).toBe(3)
  expect(outer.bottom - inner.bottom).toBe(3)
  expect(parseFloat(getComputedStyle(item).borderRadius)).toBe(
    parseFloat(getComputedStyle(group).borderRadius) - 3,
  )
}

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
  expect(Math.round(toggle.element().getBoundingClientRect().height)).toBe(20)
  expect(Math.round(visionToggle.element().getBoundingClientRect().height)).toBe(16)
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
    const [layout, setLayout] = useState<'unified' | 'split'>('unified')
    return (
      <div className="flex flex-col items-start gap-2">
        <SegmentedControl
          aria-label="传输方式"
          value={value}
          options={options}
          onChange={setValue}
        />
        <SegmentedControl
          compact
          aria-label="对比视图"
          value={layout}
          options={[
            { value: 'unified', label: '行内' },
            { value: 'split', label: '并排' },
          ]}
          onChange={setLayout}
        />
      </div>
    )
  }

  await render(<Demo />)
  const group = page.getByRole('group', { name: '传输方式', exact: true })
  const compactGroup = page.getByRole('group', { name: '对比视图', exact: true })
  const httpBtn = page.getByRole('button', { name: 'Streamable HTTP', exact: true })
  const stdioBtn = page.getByRole('button', { name: '本地 Stdio', exact: true })
  const systemBtn = page.getByRole('button', { name: '跟随系统', exact: true })

  expect(Math.round(group.element().getBoundingClientRect().height)).toBe(32)
  expect(Math.round(compactGroup.element().getBoundingClientRect().height)).toBe(26)

  expectInset(group.element(), httpBtn.element())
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

test('disabled controls dim once, including the password text and reveal button', async () => {
  await render(
    <div>
      <Input aria-label="普通输入" disabled />
      <Switch aria-label="开关" disabled />
      <Checkbox aria-label="复选" disabled checked />
      <PasswordInput aria-label="密钥" showLabel="显示密钥" disabled />
    </div>,
  )
  const opacity = (el: Element) => getComputedStyle(el).opacity
  const disabledOpacity = opacity(page.getByRole('switch').element())
  expect(disabledOpacity).toBe('0.5')
  expect(opacity(page.getByRole('textbox', { name: '普通输入' }).element())).toBe(disabledOpacity)
  const password = page.getByLabelText('密钥', { exact: true }).element()
  expect(opacity(page.getByRole('checkbox').element())).toBe(disabledOpacity)
  expect(opacity(password.closest('[data-slot="password-input"]')!)).toBe(disabledOpacity)
  expect(opacity(password)).toBe('1')
  const reveal = page.getByRole('button', { name: '显示密钥' }).element()
  expect(opacity(reveal)).toBe('1')
  expect(reveal.getBoundingClientRect().width).toBe(24)
  expect(
    password.parentElement!.getBoundingClientRect().right - reveal.getBoundingClientRect().right,
  ).toBe(5)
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
  const ollamaOption = listbox.getByRole('option', { name: 'Ollama', exact: true })
  await expect.element(ollamaOption).toBeVisible()
  expect(window.getComputedStyle(ollamaOption.element()).cursor).toBe('pointer')
  await userEvent.keyboard('{Escape}')
})

test('FormField anchors labels to the first control and only reserves inline validation space', async () => {
  function Demo() {
    const [error, setError] = useState('')
    return (
      <div style={{ width: 400, maxWidth: '100%' }}>
        <FormField
          label="单次超时（秒）"
          htmlFor="timeout"
          errorId="timeout-error"
          error={error}
          hint={'多行说明'.repeat(12)}
        >
          <Input id="timeout" />
        </FormField>
        <FormField label="实例名称" errorId="name-error" error={error} htmlFor="name">
          <Input id="name" />
        </FormField>
        <FormField label="普通字段" htmlFor="next">
          <Input id="next" />
        </FormField>
        <Button onClick={() => setError(error ? '错误'.repeat(64) : '请填写名称')}>校验</Button>
      </div>
    )
  }
  await page.viewport(1024, 768)
  await render(<Demo />)
  const timeout = document.getElementById('timeout')!
  const label = page.getByText('单次超时（秒）').element()
  expectAligned(label, timeout)
  expect(label.getBoundingClientRect().height).toBe(20)
  expect(timeout.getBoundingClientRect().left - label.getBoundingClientRect().left).toBe(112)
  const messages = document.querySelectorAll('[data-slot="field-message"]')
  expect(messages).toHaveLength(2)
  expect(messages[0]!.getBoundingClientRect().height).toBeGreaterThan(20)
  expect(messages[1]!.getBoundingClientRect().height).toBe(20)
  expect(getComputedStyle(messages[1]!).fontSize).toBe('12px')
  const next = document.getElementById('next')!
  const top = next.getBoundingClientRect().top
  const submit = page.getByRole('button', { name: '校验' })
  await submit.click()
  expect(next.getBoundingClientRect().top).toBe(top)
  await submit.click()
  expect(messages[1]!.getBoundingClientRect().height).toBeGreaterThan(20)
  expectAligned(label, timeout)
  await page.viewport(320, 640)
  expect(label.getBoundingClientRect().bottom).toBeLessThan(timeout.getBoundingClientRect().top)
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320)
})

test('long select labels truncate before the arrow and check mark, retaining plain, numeric and compound names', async () => {
  const long = '长名称模型以及供应商详情'.repeat(6)
  await render(
    <Select defaultValue="long">
      <SelectTrigger style={{ width: 192 }} aria-label="目录">
        <SelectValue>{long}</SelectValue>
      </SelectTrigger>
      <SelectContent aria-label="选项">
        <SelectItem value="long">{long}</SelectItem>
        <SelectItem value="zero">{0}</SelectItem>
        <SelectItem value="icon">
          <svg aria-hidden="true" />
          {long + ' 图标'}
        </SelectItem>
      </SelectContent>
    </Select>,
  )
  const trigger = page.getByRole('combobox', { name: '目录' })
  const name = trigger.element().querySelector('[title]')!
  expect(name.getAttribute('title')).toBe(long)
  expect(name.scrollWidth).toBeGreaterThan(name.clientWidth)
  await trigger.click()
  await expect.element(page.getByRole('option', { name: '0', exact: true })).toBeVisible()
  const popup = document.querySelector('[data-slot="select-content"]')!
  await Promise.all(popup.getAnimations().map((animation) => animation.finished))
  for (const text of [long, long + ' 图标']) {
    const option = page.getByRole('option', { name: text, exact: true }).element()
    const label = option.querySelector('[title]')!
    expect(label.getAttribute('title')).toBe(text)
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth)
    expect(getComputedStyle(label).textOverflow).toBe('ellipsis')
    await expect.poll(() => option.getBoundingClientRect().height).toBe(32)
    expect(
      option.getBoundingClientRect().right - label.getBoundingClientRect().right,
    ).toBeGreaterThanOrEqual(32)
  }
  await userEvent.keyboard('{Escape}')
  await expect.element(trigger).toHaveFocus()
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
  expect(Math.round(sheet.element().getBoundingClientRect().top)).toBe(40)

  // CommandPalette opens above Sheet and ignores IME composing Escape / Enter.
  await sheet.getByRole('button', { name: '打开搜索', exact: true }).click()
  const palette = page.getByRole('dialog', { name: '命令搜索', exact: true })
  const input = palette.getByRole('combobox', { name: '搜索命令', exact: true })
  await expect.element(input).toHaveFocus()

  await Promise.all(
    palette
      .element()
      .getAnimations()
      .map((animation) => animation.finished),
  )
  const emptyWidth = input.element().getBoundingClientRect().width
  await input.fill('目标')
  expect(input.element().getBoundingClientRect().width).toBe(emptyWidth)
  await palette.getByRole('button', { name: '清除', exact: true }).click()
  await expect.element(input).toHaveFocus()
  expect(input.element().getBoundingClientRect().width).toBe(emptyWidth)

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
            icon={<svg aria-hidden="true" />}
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
  expect(getComputedStyle(disabledRadio.element()).opacity).toBe('1')
  expect(getComputedStyle(disabledRadio.element().closest('label')!).opacity).toBe('0.5')
  expectAligned(neverRadio.element(), page.getByText('全部免审批').element())
  expectAligned(neverRadio.element(), neverRadio.element().closest('label')!.querySelector('svg')!)
  await neverRadio.click()
  await expect.element(neverRadio).toHaveAttribute('aria-checked', 'true')
  const dot = neverRadio.element().querySelector('[data-slot="radio-group-indicator"] > span')!
  const probe = document.createElement('span')
  probe.style.color = 'var(--warning-foreground)'
  document.body.append(probe)
  expect(getComputedStyle(dot).backgroundColor).toBe(getComputedStyle(probe).color)
  probe.remove()
  const groupRectAfter = document
    .querySelector<HTMLElement>('[data-slot="radio-card-group"]')!
    .getBoundingClientRect()
  expect(Math.abs(groupRectAfter.height - groupRectBefore.height)).toBeLessThan(0.5)

  const tabA = page.getByRole('tab', { name: '标签一', exact: true })
  const tabB = page.getByRole('tab', { name: '标签二', exact: true })
  expectInset(tabA.element().closest('[data-slot="tabs-list"]')!, tabA.element())
  await tabA.click()
  await expect.element(tabA).toHaveAttribute('aria-selected', 'true')
  await userEvent.keyboard('{ArrowRight}')
  await expect.element(tabB).toHaveAttribute('aria-selected', 'true')
})

test('Collapsible, Toggle, InputGroup SearchField, Item, Field, inline Combobox, Kbd, Spinner, Skeleton, EmptyState and InlineBanner preserve slot and a11y contracts', async () => {
  function Demo() {
    const [open, setOpen] = useState(false)
    const [pinned, setPinned] = useState(false)
    const [query, setQuery] = useState('alpha')
    const [picked, setPicked] = useState<string | null>('gpt-5')
    const comboOptions = ['gpt-5', 'claude-sonnet']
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

        <ItemGroup aria-label="示例条目列表" className="gap-0 rounded-lg border border-border">
          <Item role="listitem">
            <ItemContent>
              <span className="font-medium">条目甲</span>
              <ItemDescription>条目说明</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button size="xs" variant="outline">
                详情
              </Button>
            </ItemActions>
          </Item>
          <ItemSeparator className="my-0" />
          <Item role="listitem">
            <ItemContent>
              <span className="font-medium">条目乙</span>
            </ItemContent>
          </Item>
        </ItemGroup>

        <Field data-invalid>
          <FieldLabel htmlFor="demo-field-input">接口地址</FieldLabel>
          <Input id="demo-field-input" aria-invalid defaultValue="" />
          <FieldDescription>填写服务地址</FieldDescription>
          <FieldError>地址不能为空</FieldError>
        </Field>

        <Combobox
          inline
          open
          items={comboOptions}
          filter={null}
          value={picked}
          onValueChange={(next) => setPicked(next)}
        >
          <ComboboxInput showTrigger={false} aria-label="示例组合框" />
          <ComboboxList aria-label="示例组合框列表">
            {(item: string) => (
              <ComboboxItem key={item} value={item}>
                {item}
              </ComboboxItem>
            )}
          </ComboboxList>
        </Combobox>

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
        <InlineBanner kind="warn" flush role="note" className="gap-2 py-2.5" data-test-warn-banner>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" />
          <div data-test-warn-body>单块内容无多余底部行距</div>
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
  const field = searchInput.element().closest('[data-slot="search-field"]')!
  const rect = field.getBoundingClientRect()
  const icon = field.querySelector('svg')!.getBoundingClientRect()
  const clear = page.getByRole('button', { name: '清除搜索词', exact: true })
  const tail = clear.element().getBoundingClientRect()
  expect(icon.left + icon.width / 2 - rect.left).toBe(17)
  expect(rect.right - tail.left - tail.width / 2).toBe(17)
  expect(tail.width).toBe(24)
  expect(tail.height).toBe(24)
  expectAligned(clear.element(), field)
  const inputWidth = searchInput.element().getBoundingClientRect().width
  await clear.click()
  await expect.element(searchInput).toHaveValue('')
  await expect.element(searchInput).toHaveFocus()
  await expect.element(clear).not.toBeInTheDocument()
  expect(searchInput.element().getBoundingClientRect().width).toBe(inputWidth)

  expect(
    document.querySelector('[data-slot="item-group"] [data-slot="item-separator"]'),
  ).not.toBeNull()
  await expect.element(page.getByRole('list', { name: '示例条目列表', exact: true })).toBeVisible()
  expect(document.querySelector('[data-slot="field"][data-invalid="true"]')).not.toBeNull()
  await expect.element(page.getByRole('alert')).toHaveTextContent('地址不能为空')

  const comboInput = page.getByRole('combobox', { name: '示例组合框', exact: true })
  const comboList = page.getByRole('listbox', { name: '示例组合框列表', exact: true })
  await expect.element(comboInput).toBeVisible()
  await expect
    .element(comboList.getByRole('option', { name: 'claude-sonnet', exact: true }))
    .toBeVisible()
  await comboList.getByRole('option', { name: 'claude-sonnet', exact: true }).click()
  await expect
    .element(comboList.getByRole('option', { name: 'claude-sonnet', exact: true }))
    .toHaveAttribute('aria-selected', 'true')

  const kbdEl = document.querySelector<HTMLElement>('[data-slot="kbd-group"] [data-slot="kbd"]')!
  expect(kbdEl).not.toBeNull()
  expect(window.getComputedStyle(kbdEl).borderTopWidth).not.toBe('0px')
  expect(window.getComputedStyle(kbdEl).fontFamily).toMatch(/JetBrains Mono|monospace/i)

  expect(document.querySelector('[data-slot="spinner"]')).not.toBeNull()
  expect(document.querySelector('[data-slot="skeleton"]')).not.toBeNull()
  expect(
    document.querySelector('[data-slot="empty-state"] [data-slot="empty-header"]'),
  ).not.toBeNull()
  expect(
    document.querySelector('[data-slot="empty-state"] [data-slot="empty-icon"]'),
  ).not.toBeNull()
  expect(document.querySelector('[data-slot="inline-banner"][data-layout="strip"]')).not.toBeNull()

  const warnBannerEl = document.querySelector<HTMLElement>('[data-test-warn-banner]')!
  const warnBodyEl = document.querySelector<HTMLElement>('[data-test-warn-body]')!
  const bannerRect = warnBannerEl.getBoundingClientRect()
  const bodyRect = warnBodyEl.getBoundingClientRect()
  expect(
    Math.abs(bodyRect.top - bannerRect.top - (bannerRect.bottom - bodyRect.bottom)),
  ).toBeLessThan(1)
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
  await expect.poll(() => Math.round(alphaIndicator.getBoundingClientRect().width)).toBe(16)
  await expect.poll(() => Math.round(betaIndicator.getBoundingClientRect().width)).toBe(16)

  await menu.getByRole('menuitemradio', { name: '选项乙', exact: true }).click()
  await expect.element(menu).not.toBeInTheDocument()
})

test('controls preserve forced-colors visibility, invalid/focus borders on hover, and wide button edge clicks', async () => {
  const onEdgeClick = vi.fn()
  const style = { transition: 'none' } as const

  function Demo() {
    const [checked, setChecked] = useState(false)
    const [seg, setSeg] = useState<'a' | 'b'>('a')
    return (
      <div className="grid gap-3 p-4">
        <RadioCardGroup aria-label="高对比审批" value="warning">
          <RadioCardItem value="warning" title="警示选项" checked tone="warning" />
        </RadioCardGroup>
        <Switch aria-label="高对比开关" checked={checked} onCheckedChange={setChecked} />
        <Switch aria-label="禁用开启开关" checked disabled />
        <SegmentedControl
          aria-label="高对比分段"
          value={seg}
          options={[
            { value: 'a', label: '标准' },
            { value: 'b', label: '增强' },
          ]}
          onChange={setSeg}
        />
        <Input aria-label="常规输入框" defaultValue="ok" style={style} />
        <Input aria-label="错误输入框" aria-invalid="true" defaultValue="bad" style={style} />
        <Input aria-label="聚焦输入框" defaultValue="focus" style={style} />
        <Textarea aria-label="错误文本域" aria-invalid="true" defaultValue="bad" style={style} />
        <Select defaultValue="openai">
          <SelectTrigger aria-label="错误选择器" aria-invalid="true" style={style}>
            <SelectValue>OpenAI</SelectValue>
          </SelectTrigger>
          <SelectContent aria-label="错误选择器列表">
            <SelectItem value="openai">OpenAI</SelectItem>
          </SelectContent>
        </Select>
        <Button style={{ width: 272 }} onClick={onEdgeClick}>
          宽按钮边缘点击
        </Button>
      </div>
    )
  }

  await render(<Demo />)
  const css = (el: Element) => window.getComputedStyle(el)

  // 1. Wide 272px button 1px edge click stays inside stable hit-box
  const wideButton = page.getByRole('button', { name: '宽按钮边缘点击', exact: true })
  expect(Math.round(wideButton.element().getBoundingClientRect().width)).toBe(272)
  await wideButton.click({ position: { x: 0, y: 16 } })
  expect(onEdgeClick).toHaveBeenCalledTimes(1)

  // 2. Hover darkens idle valid input, but never overrides aria-invalid or focus-visible borders
  const idleInput = page.getByRole('textbox', { name: '常规输入框', exact: true })
  const idleBorder = css(idleInput.element()).borderTopColor
  await userEvent.hover(idleInput)
  expect(css(idleInput.element()).borderTopColor).not.toBe(idleBorder)

  for (const control of [
    page.getByRole('textbox', { name: '错误输入框', exact: true }),
    page.getByRole('textbox', { name: '错误文本域', exact: true }),
    page.getByRole('combobox', { name: '错误选择器', exact: true }),
  ]) {
    const before = css(control.element()).borderTopColor
    await userEvent.hover(control)
    expect(css(control.element()).borderTopColor).toBe(before)
  }

  const focusInput = page.getByRole('textbox', { name: '聚焦输入框', exact: true })
  await focusInput.click()
  await userEvent.unhover(focusInput)
  const focusBorder = css(focusInput.element()).borderTopColor
  expect(focusBorder).not.toBe(idleBorder)
  await userEvent.hover(focusInput)
  expect(css(focusInput.element()).borderTopColor).toBe(focusBorder)
  await userEvent.unhover(focusInput)

  // The invalid border stays visible when the keyboard focus ring appears.
  const invalid = page.getByRole('textbox', { name: '错误文本域' }).element()
  const errorBorder = css(invalid).borderTopColor
  const unfocusedShadow = css(invalid).boxShadow
  await userEvent.keyboard('{Tab}')
  expect(document.activeElement).toBe(invalid)
  expect(css(invalid).borderTopColor).toBe(errorBorder)
  expect(css(invalid).boxShadow).not.toBe(unfocusedShadow)

  // 3. forced-colors: active preserves Switch & SegmentedControl outlines and selected cues
  const session = cdp()
  await session.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'forced-colors', value: 'active' }],
  })
  try {
    await expect.poll(() => window.matchMedia('(forced-colors: active)').matches).toBe(true)

    const dot = page
      .getByRole('radio', { name: '警示选项' })
      .element()
      .querySelector('[data-slot="radio-group-indicator"] > span')!
    expect(css(dot).forcedColorAdjust).toBe('none')
    expect(css(dot).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
    const switchLoc = page.getByRole('switch', { name: '高对比开关', exact: true })
    const switchEl = switchLoc.element()
    const thumbEl = switchEl.querySelector<HTMLElement>('[data-slot="switch-thumb"]')!
    await expect.poll(() => css(switchEl).backgroundColor).toMatch(/^rgb\(/)
    expect(css(switchEl).borderTopStyle).toBe('solid')
    expect(css(switchEl).borderTopWidth).not.toBe('0px')
    const trackBgUnchecked = css(switchEl).backgroundColor
    expect(css(thumbEl).backgroundColor).not.toBe(trackBgUnchecked)

    await switchLoc.click()
    await expect.element(switchLoc).toHaveAttribute('aria-checked', 'true')
    await expect.poll(() => css(switchEl).backgroundColor).not.toBe(trackBgUnchecked)
    expect(css(thumbEl).backgroundColor).not.toBe(css(switchEl).backgroundColor)

    const disabledCheckedEl = page
      .getByRole('switch', { name: '禁用开启开关', exact: true })
      .element()
    const disabledThumbEl = disabledCheckedEl.querySelector<HTMLElement>(
      '[data-slot="switch-thumb"]',
    )!
    expect(css(disabledCheckedEl).borderTopStyle).toBe('solid')
    expect(css(disabledCheckedEl).backgroundColor).toMatch(/^rgb\(/)
    expect(css(disabledThumbEl).backgroundColor).not.toBe(css(disabledCheckedEl).backgroundColor)

    const segGroup = page.getByRole('group', { name: '高对比分段', exact: true }).element()
    expect(css(segGroup).outlineStyle).toBe('solid')
    expect(css(segGroup).outlineWidth).not.toBe('0px')

    const activeSeg = page.getByRole('button', { name: '标准', exact: true }).element()
    const inactiveSeg = page.getByRole('button', { name: '增强', exact: true }).element()
    expect(css(activeSeg).outlineStyle).toBe('solid')
    expect(css(activeSeg).outlineWidth).not.toBe('0px')
    expect(css(activeSeg).backgroundColor).not.toBe(css(inactiveSeg).backgroundColor)
  } finally {
    await session.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'forced-colors', value: 'none' }],
    })
  }
})

test('Popover, DropdownMenu and Select honor --chrome-top safe area when opening near top edge', async () => {
  await page.viewport(800, 420)
  document.documentElement.style.setProperty('--chrome-top', '40px')
  try {
    function Demo() {
      return (
        <div className="flex items-end gap-3 px-4" style={{ height: 420, paddingBottom: 16 }}>
          <Popover>
            <PopoverTrigger render={<Button size="sm" />}>打开弹层</PopoverTrigger>
            <PopoverContent
              side="top"
              aria-label="高弹层"
              className="max-h-[min(420px,var(--available-height))] w-64 overflow-y-auto p-2"
            >
              <div style={{ height: 400 }}>弹层长内容</div>
            </PopoverContent>
          </Popover>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button size="sm" />}>打开菜单</DropdownMenuTrigger>
            <DropdownMenuContent side="top" aria-label="高菜单">
              {Array.from({ length: 16 }, (_, index) => (
                <DropdownMenuItem key={index}>菜单项 {index + 1}</DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <Select defaultValue="item-1">
            <SelectTrigger aria-label="长下拉">
              <SelectValue>选项 1</SelectValue>
            </SelectTrigger>
            <SelectContent side="top" aria-label="长下拉列表">
              {Array.from({ length: 16 }, (_, index) => (
                <SelectItem key={index} value={`item-${index + 1}`}>
                  选项 {index + 1}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )
    }

    await render(<Demo />)

    await page.getByRole('button', { name: '打开弹层', exact: true }).click()
    const popover = document.querySelector<HTMLElement>('[data-slot="popover-content"]')!
    await expect.poll(() => popover.getBoundingClientRect().top).toBeGreaterThanOrEqual(47)
    await userEvent.keyboard('{Escape}')

    await page.getByRole('button', { name: '打开菜单', exact: true }).click()
    const menu = page.getByRole('menu', { name: '高菜单', exact: true })
    await expect.element(menu).toBeVisible()
    await expect.poll(() => menu.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(47)
    await userEvent.keyboard('{Escape}')

    await page.getByRole('combobox', { name: '长下拉', exact: true }).click()
    const selectList = page.getByRole('listbox', { name: '长下拉列表', exact: true })
    await expect.element(selectList).toBeVisible()
    const selectPopup = document.querySelector<HTMLElement>('[data-slot="select-content"]')!
    await expect.poll(() => selectPopup.getBoundingClientRect().top).toBeGreaterThanOrEqual(47)
    await userEvent.keyboard('{Escape}')
  } finally {
    document.documentElement.style.removeProperty('--chrome-top')
    await page.viewport(1280, 720)
  }
})

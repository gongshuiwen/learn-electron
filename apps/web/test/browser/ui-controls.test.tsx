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
  BusyLabel,
  Button,
  CommandPalette,
  ComposerTrigger,
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FormField,
  InlineStatus,
  Input,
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
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components'

test('SegmentedControl and BusyLabel keep widths stable across state and keyboard changes', async () => {
  const options = [
    { value: 'http', label: 'Streamable HTTP' },
    { value: 'stdio', label: '本地 Stdio' },
    { value: 'system', label: '跟随系统' },
  ] as const

  function Demo() {
    const [value, setValue] = useState<'http' | 'stdio' | 'system'>('http')
    const [busy, setBusy] = useState(false)
    return (
      <div className="flex flex-col items-start gap-2">
        <SegmentedControl
          aria-label="传输方式"
          value={value}
          options={options}
          onChange={setValue}
        />
        <Button aria-busy={busy} onClick={() => setBusy((current) => !current)}>
          <BusyLabel busy={busy} idle="测试连接" pending="正在测试连接…" />
        </Button>
      </div>
    )
  }

  await render(<Demo />)
  await document.fonts.ready
  const group = page.getByRole('group', { name: '传输方式', exact: true })
  const httpBtn = page.getByRole('button', { name: 'Streamable HTTP', exact: true })
  const stdioBtn = page.getByRole('button', { name: '本地 Stdio', exact: true })
  const systemBtn = page.getByRole('button', { name: '跟随系统', exact: true })

  const groupWidthBefore = group.element().getBoundingClientRect().width
  const httpWidthBefore = httpBtn.element().getBoundingClientRect().width

  await expect.element(httpBtn).toHaveAttribute('aria-pressed', 'true')
  await stdioBtn.click()
  await expect.element(stdioBtn).toHaveAttribute('aria-pressed', 'true')
  await userEvent.keyboard('{ArrowRight}{Enter}')
  await expect.element(systemBtn).toHaveAttribute('aria-pressed', 'true')

  expect(Math.abs(group.element().getBoundingClientRect().width - groupWidthBefore)).toBeLessThan(
    0.5,
  )
  expect(Math.abs(httpBtn.element().getBoundingClientRect().width - httpWidthBefore)).toBeLessThan(
    0.5,
  )

  const busyButton = page.getByRole('button', { name: '测试连接', exact: true })
  const busyWidthBefore = busyButton.element().getBoundingClientRect().width
  await busyButton.click()
  const pendingButton = page.getByRole('button', { name: '正在测试连接…', exact: true })
  await expect.element(pendingButton).toHaveAttribute('aria-busy', 'true')
  expect(
    Math.abs(pendingButton.element().getBoundingClientRect().width - busyWidthBefore),
  ).toBeLessThan(0.5)
})

test('PasswordInput, SearchField and InlineStatus preserve interaction and a11y contracts', async () => {
  function Demo() {
    const [query, setQuery] = useState('alpha')
    return (
      <div className="grid gap-3">
        <PasswordInput
          aria-label="API Key"
          defaultValue="sk-test-token"
          showLabel="显示密钥"
          hideLabel="隐藏密钥"
        />
        <SearchField
          compact
          aria-label="筛选条目"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onClear={query ? () => setQuery('') : undefined}
        />
        <InlineStatus kind="error">连接失败</InlineStatus>
        <InlineStatus kind="success">已保存</InlineStatus>
        <InlineStatus>未保存更改</InlineStatus>
      </div>
    )
  }

  await render(<Demo />)
  const input = document.querySelector<HTMLInputElement>('input[aria-label="API Key"]')!
  expect(input.type).toBe('password')
  const showBtn = page.getByRole('button', { name: '显示密钥', exact: true })
  await expect.element(showBtn).toHaveAttribute('aria-pressed', 'false')
  await showBtn.click()
  expect(input.type).toBe('text')
  await expect
    .element(page.getByRole('button', { name: '隐藏密钥', exact: true }))
    .toHaveAttribute('aria-pressed', 'true')

  const searchInput = page.getByRole('searchbox', { name: '筛选条目', exact: true })
  const widthBefore = searchInput.element().getBoundingClientRect().width
  const clear = page.getByRole('button', { name: '清除搜索词', exact: true })
  await clear.click()
  await expect.element(searchInput).toHaveValue('')
  await expect.element(searchInput).toHaveFocus()
  await expect.element(clear).not.toBeInTheDocument()
  expect(searchInput.element().getBoundingClientRect().width).toBe(widthBefore)

  await expect.element(page.getByRole('alert')).toHaveTextContent('连接失败')
  expect(
    page
      .getByRole('status')
      .elements()
      .map((node) => node.textContent),
  ).toEqual(['已保存', '未保存更改'])
})

test('FormField reserves inline validation space without shifting following controls and stacks on narrow viewports', async () => {
  function Demo() {
    const [error, setError] = useState('')
    return (
      <div style={{ width: 400, maxWidth: '100%' }}>
        <FormField label="实例名称" errorId="name-error" error={error} htmlFor="name">
          <Input id="name" />
        </FormField>
        <FormField label="普通字段" htmlFor="next">
          <Input id="next" />
        </FormField>
        <Button onClick={() => setError('请填写名称')}>校验</Button>
      </div>
    )
  }

  await page.viewport(1024, 768)
  await render(<Demo />)
  const nameInput = document.getElementById('name')!
  const label = page.getByText('实例名称', { exact: true }).element()
  const nextTop = document.getElementById('next')!.getBoundingClientRect().top

  await page.getByRole('button', { name: '校验', exact: true }).click()
  await expect.element(page.getByText('请填写名称', { exact: true })).toBeVisible()
  expect(document.getElementById('next')!.getBoundingClientRect().top).toBe(nextTop)

  await page.viewport(320, 640)
  expect(label.getBoundingClientRect().bottom).toBeLessThan(nameInput.getBoundingClientRect().top)
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320)
})

test('long select labels truncate cleanly with title fallback for plain, numeric and compound items', async () => {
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
  for (const text of [long, long + ' 图标']) {
    const option = page.getByRole('option', { name: text, exact: true }).element()
    const label = option.querySelector('[title]')!
    expect(label.getAttribute('title')).toBe(text)
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth)
  }
  await userEvent.keyboard('{Escape}')
  await expect.element(trigger).toHaveFocus()
})

test('Dialog layers Popover and sibling AlertDialog on the unified Portal stack with LIFO Escape isolation', async () => {
  function DialogOverlayDemo() {
    const [dialogOpen, setDialogOpen] = useState(true)
    const [alertOpen, setAlertOpen] = useState(false)
    return (
      <>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent aria-label="测试弹窗">
            <DialogTitle>测试弹窗</DialogTitle>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Popover>
                <PopoverTrigger render={<ComposerTrigger />}>输入胶囊</PopoverTrigger>
                <PopoverContent role="dialog" aria-label="测试弹层" className="p-2">
                  弹层内容
                </PopoverContent>
              </Popover>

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
      </>
    )
  }

  await render(<DialogOverlayDemo />)
  const dialog = page.getByRole('dialog', { name: '测试弹窗', exact: true })
  await expect.element(dialog).toBeVisible()
  expect(document.querySelectorAll('dialog')).toHaveLength(0)

  const pill = page.getByRole('button', { name: '输入胶囊', exact: true })
  await pill.click()
  const pop = page.getByRole('dialog', { name: '测试弹层', exact: true })
  await expect.element(pop).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(pop).not.toBeInTheDocument()
  await expect.element(dialog).toBeVisible()
  await expect.element(pill).toHaveFocus()

  await page.getByRole('button', { name: '打开二次确认', exact: true }).click()
  const alert = page.getByRole('alertdialog', { name: '确认操作？', exact: true })
  await expect.element(alert).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(alert).not.toBeInTheDocument()
  await expect.element(dialog).toBeVisible()
})

test('Sheet and popups honor --chrome-top safe area and CommandPalette guards IME Escape and Enter', async () => {
  const onSelect = vi.fn()
  const onClose = vi.fn()

  function Demo() {
    const [sheetOpen, setSheetOpen] = useState(true)
    const [paletteOpen, setPaletteOpen] = useState(false)
    const [query, setQuery] = useState('')
    return (
      <div className="app-shell" data-window-chrome="overlay">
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

  await page.viewport(800, 420)
  document.documentElement.style.setProperty('--chrome-top', '40px')
  try {
    await render(<Demo />)
    const sheet = page.getByRole('dialog', { name: '测试抽屉', exact: true })
    await expect.element(sheet).toBeVisible()
    expect(Math.round(sheet.element().getBoundingClientRect().top)).toBe(40)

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

    await userEvent.keyboard('{Escape}')
    await expect.element(palette).not.toBeInTheDocument()
    await expect.element(sheet).toBeVisible()
    expect(onClose).toHaveBeenCalledTimes(1)

    await userEvent.keyboard('{Escape}')
    await expect.element(sheet).not.toBeInTheDocument()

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
    await expect
      .element(page.getByRole('listbox', { name: '长下拉列表', exact: true }))
      .toBeVisible()
    const selectPopup = document.querySelector<HTMLElement>('[data-slot="select-content"]')!
    await expect.poll(() => selectPopup.getBoundingClientRect().top).toBeGreaterThanOrEqual(47)
    await userEvent.keyboard('{Escape}')
  } finally {
    document.documentElement.style.removeProperty('--chrome-top')
    await page.viewport(1280, 720)
  }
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

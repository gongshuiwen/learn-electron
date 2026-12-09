import { useState } from 'react'
import { expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import {
  BusyLabel,
  Button,
  InlineStatus,
  PasswordInput,
  SegmentedControl,
  Switch,
} from '@/components'

test('Switch toggles aria-checked on pointer and keyboard activation and respects disabled', async () => {
  function Demo() {
    const [enabled, setEnabled] = useState(false)
    const [locked, setLocked] = useState(false)
    return (
      <div>
        <Switch aria-label="自动更新" checked={enabled} onCheckedChange={setEnabled} />
        <Switch aria-label="锁定开关" checked={locked} disabled onCheckedChange={setLocked} />
      </div>
    )
  }

  await render(<Demo />)
  const toggle = page.getByRole('switch', { name: '自动更新', exact: true })
  const disabledToggle = page.getByRole('switch', { name: '锁定开关', exact: true })

  await expect.element(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect.element(toggle).toHaveAttribute('aria-checked', 'true')

  await userEvent.keyboard(' ')
  await expect.element(toggle).toHaveAttribute('aria-checked', 'false')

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

  const groupWidthBefore = group.element().getBoundingClientRect().width
  const httpWidthBefore = httpBtn.element().getBoundingClientRect().width
  const stdioWidthBefore = stdioBtn.element().getBoundingClientRect().width

  await expect.element(httpBtn).toHaveAttribute('aria-pressed', 'true')
  await stdioBtn.click()
  await expect.element(stdioBtn).toHaveAttribute('aria-pressed', 'true')
  await expect.element(httpBtn).toHaveAttribute('aria-pressed', 'false')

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

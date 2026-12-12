export type TextPart = { kind: 'same' | 'add' | 'remove'; text: string }

function words(text: string): string[] {
  return text.match(/[a-zA-Z_$][\w$]*|\p{L}\p{M}*|\d+(?:[._]\d+)*|\s+|./gu) ?? []
}

// 在矩阵中找总权重最大的保序配对。零分表示没有足够证据配成一行。
function align<T>(
  left: T[],
  right: T[],
  weight: (a: T, b: T) => number,
): { left?: T; right?: T }[] {
  const width = right.length + 1
  const scores = new Float64Array((left.length + 1) * width)
  const moves = new Uint8Array(scores.length)
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      const k = i * width + j
      const remove = scores[k + width]!
      const add = scores[k + 1]!
      const w = weight(left[i]!, right[j]!)
      const paired = w + scores[k + width + 1]!
      const match = w > 0 && paired >= Math.max(remove, add)
      scores[k] = match ? paired : Math.max(remove, add)
      moves[k] = match ? 3 : remove >= add ? 1 : 2
    }
  }
  const result: { left?: T; right?: T }[] = []
  let i = 0,
    j = 0
  while (i < left.length || j < right.length) {
    const move = i === left.length ? 2 : j === right.length ? 1 : moves[i * width + j]
    result.push({
      ...(move !== 2 ? { left: left[i++]! } : {}),
      ...(move !== 1 ? { right: right[j++]! } : {}),
    })
  }
  return result
}

export function textChanges(before: string, after: string): TextPart[] {
  if (before === after) return [{ kind: 'same', text: before }]
  const whole: TextPart[] = [
    { kind: 'remove', text: before },
    { kind: 'add', text: after },
  ]
  if (before.length + after.length > 4096) return whole
  const a = words(before),
    b = words(after)
  if ((a.length + 1) * (b.length + 1) > 65536) return whole
  const changes: TextPart[] = []
  for (const { left, right } of align(a, b, (x, y) => Number(x === y))) {
    const kind = left === undefined ? 'add' : right === undefined ? 'remove' : 'same'
    const text = left ?? right!
    const last = changes.at(-1)
    if (last?.kind === kind) last.text += text
    else changes.push({ kind, text })
  }
  return changes
}

export function alignTextLines<T extends { text: string }>(
  left: T[],
  right: T[],
): { left?: T; right?: T }[] {
  if (!left.length || !right.length || left.length * right.length > 4096) {
    return [...left.map((line) => ({ left: line })), ...right.map((line) => ({ right: line }))]
  }
  const tokens = new Map(
    [...left, ...right].map((line) => [
      line,
      new Set(
        line.text.length > 2048 ? [] : words(line.text).filter((t) => /[\p{L}\p{N}]/u.test(t)),
      ),
    ]),
  )
  return align(left, right, (a, b) => {
    if (a.text === b.text) return 1
    const x = tokens.get(a)!,
      y = tokens.get(b)!
    let common = 0
    for (const word of x) if (y.has(word)) common++
    const score = (2 * common) / (x.size + y.size)
    return score >= 0.4 ? score : 0
  })
}

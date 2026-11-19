import { MAX_CONVERSATION_TITLE_LENGTH } from '../contracts/index.ts'

const sentences = new Intl.Segmenter('zh-CN', { granularity: 'sentence' })
const graphemes = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' })
const introduction =
  /^(?:(?:你好|您好|大家好|请问|(?:请)?(?:帮我|帮忙)(?:看看|看一下)|hi(?: there)?|hello(?: there)?|hey)(?:[\s，,。.!！?？:：、…]+|$))+/iu

function shortTitle(text: string): string | null {
  let length = 0
  for (const { index, segment } of graphemes.segment(text)) {
    if (length === 45 || index + segment.length > MAX_CONVERSATION_TITLE_LENGTH)
      return text.slice(0, index).trimEnd() || null
    length++
  }
  return text || null
}

export function conversationTitle(message: string): string | null {
  let fallback = ''
  let fence = ''
  for (const raw of message.split(/\r\n?|\n/u)) {
    const line = raw.trim()
    const marker = /^(\x60{3,}|~{3,})(.*)$/u.exec(line)
    if (fence) {
      if (marker?.[1]?.startsWith(fence) && !marker[2]?.trim()) fence = ''
      continue
    }
    if (marker?.[1]) {
      fence = marker[1]
      fallback = '代码讨论'
      continue
    }
    const plain = line
      .replace(/^(?:#{1,6}|>|[-*+]|\d+[.)])\s+/u, '')
      .replace(/\s+/gu, ' ')
      .trim()
    if (!plain) continue
    const topic = plain.replace(introduction, '')
    if (topic) return shortTitle((sentences.segment(topic).containing(0)?.segment ?? topic).trim())
    fallback ||= plain
  }
  return shortTitle(fallback)
}

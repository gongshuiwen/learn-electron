import type { Conversation } from '@/api'

export const recentTimeGroupMinItems = 6

export type ConversationTimeBucketId = 'today' | 'yesterday' | 'last7Days' | 'last30Days' | 'older'

export interface ConversationTimeSection {
  id: ConversationTimeBucketId | 'all'
  label: string | null
  items: Conversation[]
}

const bucketMeta: ReadonlyArray<{ id: ConversationTimeBucketId; label: string }> = [
  { id: 'today', label: '今天' },
  { id: 'yesterday', label: '昨天' },
  { id: 'last7Days', label: '7 天内' },
  { id: 'last30Days', label: '30 天内' },
  { id: 'older', label: '更早' },
]

function bucketForTimestamp(
  updatedAt: string,
  boundaries: {
    today: number
    yesterday: number
    last7Days: number
    last30Days: number
  },
): ConversationTimeBucketId {
  const time = Date.parse(updatedAt)
  if (Number.isNaN(time)) return 'older'
  if (time >= boundaries.today) return 'today'
  if (time >= boundaries.yesterday) return 'yesterday'
  if (time >= boundaries.last7Days) return 'last7Days'
  if (time >= boundaries.last30Days) return 'last30Days'
  return 'older'
}

export function groupRecentConversations(
  conversations: readonly Conversation[],
  now: Date = new Date(),
): ConversationTimeSection[] {
  if (!conversations.length) return []
  if (conversations.length < recentTimeGroupMinItems) {
    return [{ id: 'all', label: null, items: [...conversations] }]
  }

  const year = now.getFullYear()
  const month = now.getMonth()
  const day = now.getDate()
  const boundaries = {
    today: new Date(year, month, day).getTime(),
    yesterday: new Date(year, month, day - 1).getTime(),
    last7Days: new Date(year, month, day - 6).getTime(),
    last30Days: new Date(year, month, day - 29).getTime(),
  }

  const buckets = new Map<ConversationTimeBucketId, Conversation[]>(
    bucketMeta.map(({ id }) => [id, []]),
  )
  for (const conversation of conversations) {
    buckets.get(bucketForTimestamp(conversation.updatedAt, boundaries))?.push(conversation)
  }

  const sections: ConversationTimeSection[] = []
  for (const { id, label } of bucketMeta) {
    const items = buckets.get(id)
    if (items?.length) sections.push({ id, label, items })
  }

  return sections.length >= 2 ? sections : [{ id: 'all', label: null, items: [...conversations] }]
}

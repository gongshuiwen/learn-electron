export type SecretEntryDraft = {
  id: string
  key: string
  value: string
}

export function newSecretEntry(key = '', value = ''): SecretEntryDraft {
  return { id: crypto.randomUUID(), key, value }
}

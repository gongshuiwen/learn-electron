export async function observeDraftSaves(page) {
  await page.evaluate(() => {
    const put = window.IDBObjectStore.prototype.put
    window.IDBObjectStore.prototype.put = function (draft, ...args) {
      const request = put.call(this, draft, ...args)
      this.transaction.addEventListener('complete', () => {
        window.savedChatDraft = draft
      })
      return request
    }
  })
}

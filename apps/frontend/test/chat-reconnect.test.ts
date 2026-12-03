import assert from 'node:assert/strict'
import test from 'node:test'
import { ChatApiError, isTransientError } from '../src/chat/chat-api.ts'
import type { Message, PendingMessage } from '../src/chat/local-chat.ts'
import { mergeMessages, recoverHistory } from '../src/chat/message-history.ts'
import { getSendableMessages } from '../src/chat/use-outbox.ts'

function message(number: number, conversation_id = 'A'): Message {
  return {
    id: 'm' + number, conversation_id, auteur_id: 'auteur',
    envoye_le: new Date(number * 1_000).toISOString(),
  }
}

function pending(number: number, room: string): PendingMessage {
  const value = message(number, room)
  return { ...value, id_envoi_client: value.id, pending: true }
}

test('un échec bloque uniquement la file du salon concerné', () => {
  const rejected = { message: pending(1, 'A'), error: { text: 'Rejet définitif', transient: false } }
  const next = { message: pending(2, 'A') }
  const other = { message: pending(3, 'B') }
  const entries = [rejected, next, other]
  assert.deepEqual(getSendableMessages(entries, new Map()), [other.message])
  assert.deepEqual(getSendableMessages(entries.slice(1), new Map([['B', true]])), [next.message])
})

test('rattrape les 60 messages en plusieurs pages et conserve l’historique chargé', async () => {
  const initial = Array.from({ length: 10 }, (_, index) => message(index + 1))
  const arrivals = Array.from({ length: 60 }, (_, index) => message(index + 11))
  const cursors: (string | undefined)[] = []
  const api = {
    async messages(_id: string, query: { after?: string } = {}) {
      cursors.push(query.after)
      return query.after === 'm10'
        ? { items: arrivals.slice(0, 50), has_more: true }
        : { items: arrivals.slice(50), has_more: false }
    },
  }
  const { history, replace } = await recoverHistory(api, 'A', {
    messages: initial, hasMore: true, after: 'm10',
  }, new AbortController().signal)
  assert.deepEqual(cursors, ['m10', 'm60'])
  assert.equal(replace, false)
  assert.equal(history.hasMore, true)
  assert.equal(history.after, 'm70')
  // Un message peut déjà figurer dans le fil à la suite d’un accusé d’envoi.
  assert.deepEqual(mergeMessages([...initial, arrivals[0]!], history.messages), [...initial, ...arrivals])
})

test('un curseur devenu invisible recharge uniquement la nouvelle fenêtre autorisée', async () => {
  const api = {
    async messages(_id: string, query: { after?: string } = {}) {
      if (query.after) throw new ChatApiError(400, 'Curseur invalide', 'invalid_cursor')
      return { items: [message(20)], has_more: false }
    },
  }
  const update = await recoverHistory(api, 'A', {
    messages: [message(10)], hasMore: true, after: 'm10',
  }, new AbortController().signal)
  assert.deepEqual(update, { history: { messages: [message(20)], hasMore: false, after: 'm20' }, replace: true })
})

test('rattrape les premières pages d’un salon qui était vide avant la coupure', async () => {
  const first = message(1)
  const second = message(2)
  const api = {
    async messages(_id: string, query: { before?: string } = {}) {
      if (query.before === second.id) return { items: [first], has_more: false }
      return { items: [second], has_more: true }
    },
  }
  const { history } = await recoverHistory(api, 'A', { messages: [], hasMore: false }, new AbortController().signal)
  assert.deepEqual(history, { messages: [first, second], hasMore: false, after: second.id })
})

test('les erreurs réseau et 503 sont transitoires, un rejet 400 ne repart pas automatiquement', () => {
  assert.equal(isTransientError(new TypeError('Réseau inaccessible')), true)
  assert.equal(isTransientError(new ChatApiError(503, 'Indisponible')), true)
  assert.equal(isTransientError(new ChatApiError(400, 'Rejeté')), false)
})

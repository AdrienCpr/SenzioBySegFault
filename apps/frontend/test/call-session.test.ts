import assert from 'node:assert/strict'
import test from 'node:test'
import { getCallParticipantId } from '../src/calls/call-session.ts'
import type { Conversation } from '../src/chat/local-chat.ts'

const conversation: Conversation = {
  id: 'conversation',
  type: 'privee',
  participant_ids: ['alice', 'bob'],
  creee_par_id: 'alice',
  creee_le: '2026-12-04T10:00:00.000000Z',
  derniere_activite: '2026-12-04T10:00:00.000000Z',
  non_lus: 0,
}

test('prend l’autre membre de la paire privée comme interlocuteur', () => {
  assert.equal(getCallParticipantId(conversation, 'alice'), 'bob')
  assert.equal(getCallParticipantId(conversation, 'bob'), 'alice')
  assert.equal(getCallParticipantId(conversation, 'charlie'), undefined)
})

test('refuse un groupe, une conversation archivée ou une paire incomplète', () => {
  assert.equal(getCallParticipantId({ ...conversation, type: 'groupe' }, 'alice'), undefined)
  assert.equal(getCallParticipantId({ ...conversation, archivee_le: conversation.creee_le }, 'alice'), undefined)
  assert.equal(getCallParticipantId({ ...conversation, participant_ids: ['alice'] }, 'alice'), undefined)
  assert.equal(getCallParticipantId({ ...conversation, participant_ids: ['alice', 'alice'] }, 'alice'), undefined)
})

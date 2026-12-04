import type { Conversation, Member } from '../chat/local-chat.ts'

export type CallType = 'audio' | 'video'
export type CallOutcome = 'abouti' | 'refuse' | 'manque' | 'annule' | 'interrompu'

export type CallTarget = {
  conversation_id: string
  type: CallType
  participant: Member
}

export type CallSession =
  | { phase: 'preparation' | 'incoming' | 'outgoing' }
  | { phase: 'active'; debut_le: string; remoteStream?: MediaStream }
  | { phase: 'ended'; issue: CallOutcome }

export type CallAction = 'start' | 'accept' | 'decline' | 'cancel' | 'hangup' | 'close'

export function getCallParticipantId(conversation: Conversation, myId: string): string | undefined {
  const pair = conversation.participant_ids
  if (conversation.type !== 'privee' || conversation.archivee_le || !myId || pair?.length !== 2 || !pair.includes(myId)) return
  return pair.find((id) => id !== myId)
}

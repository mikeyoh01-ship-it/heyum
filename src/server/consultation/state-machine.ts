import { DomainError } from '@/server/http/domain-error';

export type ConsultStatus =
  | 'RECEIVED'
  | 'ACCEPTED'
  | 'IN_REVIEW'
  | 'NEED_INFO'
  | 'ANSWERED'
  | 'CLOSED'
  | 'CANCELLED';

export type StatusActor = 'MEMBER' | 'GUEST' | 'STAFF';

const ALLOWED_TRANSITIONS: Record<ConsultStatus, Partial<Record<ConsultStatus, StatusActor[]>>> = {
  RECEIVED: {
    ACCEPTED: ['STAFF'],
    CANCELLED: ['MEMBER', 'GUEST', 'STAFF'],
  },
  ACCEPTED: {
    IN_REVIEW: ['STAFF'],
    CANCELLED: ['MEMBER', 'GUEST', 'STAFF'],
  },
  IN_REVIEW: {
    NEED_INFO: ['STAFF'],
    ANSWERED: ['STAFF'],
  },
  NEED_INFO: {
    IN_REVIEW: ['MEMBER', 'GUEST'],
  },
  ANSWERED: {
    IN_REVIEW: ['MEMBER', 'GUEST'],
    CLOSED: ['MEMBER', 'GUEST', 'STAFF'],
  },
  CLOSED: {},
  CANCELLED: {},
};

export function canTransitionStatus(
  from: ConsultStatus,
  to: ConsultStatus,
  actor: StatusActor,
): boolean {
  const allowedActors = ALLOWED_TRANSITIONS[from]?.[to];
  return Boolean(allowedActors && allowedActors.includes(actor));
}

export function assertStatusTransition(
  from: ConsultStatus,
  to: ConsultStatus,
  actor: StatusActor,
): void {
  if (!canTransitionStatus(from, to, actor)) {
    throw new DomainError(
      409,
      'INVALID_STATUS_TRANSITION',
      `현재 상태(${from})에서는 ${to} 상태로 변경할 수 없습니다.`,
    );
  }
}

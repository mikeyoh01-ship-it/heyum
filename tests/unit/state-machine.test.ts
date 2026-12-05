import { describe, expect, it } from 'vitest';
import {
  assertStatusTransition,
  canTransitionStatus,
  type ConsultStatus,
} from '@/server/consultation/state-machine';

describe('Consultation state machine', () => {
  const allowedCases: Array<[ConsultStatus, ConsultStatus, 'MEMBER' | 'GUEST' | 'STAFF']> = [
    ['RECEIVED', 'ACCEPTED', 'STAFF'],
    ['RECEIVED', 'CANCELLED', 'MEMBER'],
    ['RECEIVED', 'CANCELLED', 'GUEST'],
    ['RECEIVED', 'CANCELLED', 'STAFF'],
    ['ACCEPTED', 'IN_REVIEW', 'STAFF'],
    ['ACCEPTED', 'CANCELLED', 'MEMBER'],
    ['ACCEPTED', 'CANCELLED', 'GUEST'],
    ['ACCEPTED', 'CANCELLED', 'STAFF'],
    ['IN_REVIEW', 'NEED_INFO', 'STAFF'],
    ['IN_REVIEW', 'ANSWERED', 'STAFF'],
    ['NEED_INFO', 'IN_REVIEW', 'MEMBER'],
    ['NEED_INFO', 'IN_REVIEW', 'GUEST'],
    ['ANSWERED', 'IN_REVIEW', 'MEMBER'],
    ['ANSWERED', 'IN_REVIEW', 'GUEST'],
    ['ANSWERED', 'CLOSED', 'MEMBER'],
    ['ANSWERED', 'CLOSED', 'GUEST'],
    ['ANSWERED', 'CLOSED', 'STAFF'],
  ];

  it.each(allowedCases)('allows %s -> %s by %s', (from, to, actor) => {
    expect(canTransitionStatus(from, to, actor)).toBe(true);
    expect(() => assertStatusTransition(from, to, actor)).not.toThrow();
  });

  const forbiddenCases: Array<[ConsultStatus, ConsultStatus, 'MEMBER' | 'GUEST' | 'STAFF']> = [
    ['RECEIVED', 'ANSWERED', 'STAFF'],
    ['RECEIVED', 'IN_REVIEW', 'MEMBER'],
    ['ACCEPTED', 'ANSWERED', 'STAFF'],
    ['IN_REVIEW', 'CANCELLED', 'MEMBER'],
    ['IN_REVIEW', 'CLOSED', 'MEMBER'],
    ['NEED_INFO', 'ANSWERED', 'STAFF'],
    ['CLOSED', 'IN_REVIEW', 'MEMBER'],
    ['CLOSED', 'IN_REVIEW', 'STAFF'],
    ['CLOSED', 'ANSWERED', 'STAFF'],
    ['CANCELLED', 'ACCEPTED', 'STAFF'],
    ['CANCELLED', 'IN_REVIEW', 'MEMBER'],
    ['ANSWERED', 'CANCELLED', 'MEMBER'],
  ];

  it.each(forbiddenCases)('forbids %s -> %s by %s', (from, to, actor) => {
    expect(canTransitionStatus(from, to, actor)).toBe(false);
    expect(() => assertStatusTransition(from, to, actor)).toThrow();
  });
});

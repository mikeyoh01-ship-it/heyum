import {
  bigint,
  boolean,
  char,
  date,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core';

export const member = pgTable('member', {
  memberId: bigint('member_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  emailNorm: varchar('email_norm', { length: 254 }),
  name: varchar('name', { length: 100 }).notNull(),
  loginId: varchar('login_id', { length: 60 }),
  birthDate: date('birth_date'),
  mobileCipher: text('mobile_cipher'),
  passwordHash: text('password_hash').notNull(),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
  locale: varchar('locale', { length: 5 }).notNull().default('ko'),
  withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const staff = pgTable('staff', {
  staffId: bigint('staff_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  memberId: bigint('member_id', { mode: 'bigint' }).notNull().unique().references(() => member.memberId),
  active: boolean('active').notNull().default(true),
  mfaSecretCipher: text('mfa_secret_cipher'),
  mfaEnabledAt: timestamp('mfa_enabled_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const staffRecoveryCode = pgTable('staff_recovery_code', {
  codeId: bigint('code_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  staffId: bigint('staff_id', { mode: 'bigint' }).notNull().references(() => staff.staffId, { onDelete: 'cascade' }),
  codeHash: char('code_hash', { length: 64 }).notNull().unique(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const role = pgTable('role', {
  roleId: bigint('role_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  labelKo: varchar('label_ko', { length: 80 }).notNull(),
  labelEn: varchar('label_en', { length: 80 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const memberRole = pgTable(
  'member_role',
  {
    memberId: bigint('member_id', { mode: 'bigint' }).notNull().references(() => member.memberId, { onDelete: 'cascade' }),
    roleId: bigint('role_id', { mode: 'bigint' }).notNull().references(() => role.roleId, { onDelete: 'cascade' }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.memberId, t.roleId] })],
);

export const guestContact = pgTable('guest_contact', {
  guestId: bigint('guest_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  emailCipher: text('email_cipher'),
  emailLookupHmac: char('email_lookup_hmac', { length: 64 }),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  purgeAt: timestamp('purge_at', { withTimezone: true }),
  purgedAt: timestamp('purged_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const taxCategory = pgTable('tax_category', {
  categoryId: bigint('category_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const service = pgTable('service', {
  serviceId: bigint('service_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  categoryId: bigint('category_id', { mode: 'bigint' }).notNull().references(() => taxCategory.categoryId),
  groupCode: varchar('group_code', { length: 20 }).notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const consultation = pgTable('consultation', {
  consultId: bigint('consult_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  publicNo: varchar('public_no', { length: 40 }).notNull().unique(),
  memberId: bigint('member_id', { mode: 'bigint' }).references(() => member.memberId),
  guestId: bigint('guest_id', { mode: 'bigint' }).references(() => guestContact.guestId),
  categoryId: bigint('category_id', { mode: 'bigint' }).notNull().references(() => taxCategory.categoryId),
  serviceId: bigint('service_id', { mode: 'bigint' }).references(() => service.serviceId),
  applicantType: varchar('applicant_type', { length: 30 }).notNull(),
  subject: varchar('subject', { length: 120 }).notNull(),
  status: varchar('status', { length: 20 }).notNull().default('RECEIVED'),
  visibilityRequest: varchar('visibility_request', { length: 20 }).notNull().default('PRIVATE'),
  version: integer('version').notNull().default(1),
  idempotencyKey: varchar('idempotency_key', { length: 128 }).unique(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const authChallenge = pgTable('auth_challenge', {
  challengeId: bigint('challenge_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  purpose: varchar('purpose', { length: 30 }).notNull(),
  subjectRef: varchar('subject_ref', { length: 255 }).notNull(),
  scopeConsultId: bigint('scope_consult_id', { mode: 'bigint' }).references(() => consultation.consultId),
  codeHmac: char('code_hmac', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  attempts: integer('attempts').notNull().default(0),
  maxAttempts: integer('max_attempts').notNull().default(5),
  usedAt: timestamp('used_at', { withTimezone: true }),
  ipHash: char('ip_hash', { length: 64 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const authToken = pgTable('auth_token', {
  tokenId: bigint('token_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  memberId: bigint('member_id', { mode: 'bigint' }).notNull().references(() => member.memberId, { onDelete: 'cascade' }),
  tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
  purpose: varchar('purpose', { length: 30 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const userSession = pgTable('user_session', {
  sessionId: bigint('session_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
  subjectType: varchar('subject_type', { length: 20 }).notNull(),
  memberId: bigint('member_id', { mode: 'bigint' }).references(() => member.memberId, { onDelete: 'cascade' }),
  guestId: bigint('guest_id', { mode: 'bigint' }).references(() => guestContact.guestId, { onDelete: 'cascade' }),
  scopeConsultId: bigint('scope_consult_id', { mode: 'bigint' }).references(() => consultation.consultId, { onDelete: 'cascade' }),
  authStage: varchar('auth_stage', { length: 30 }).notNull().default('ACTIVE'),
  mfaVerifiedAt: timestamp('mfa_verified_at', { withTimezone: true }),
  csrfSecret: char('csrf_secret', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const consultMessage = pgTable('consult_message', {
  messageId: bigint('message_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  consultId: bigint('consult_id', { mode: 'bigint' }).notNull().references(() => consultation.consultId),
  authorId: bigint('author_id', { mode: 'bigint' }).references(() => member.memberId),
  guestId: bigint('guest_id', { mode: 'bigint' }).references(() => guestContact.guestId),
  body: text('body'),
  type: varchar('type', { length: 30 }).notNull(),
  idempotencyKey: varchar('idempotency_key', { length: 128 }).unique(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const consultAssignment = pgTable('consult_assignment', {
  assignmentId: bigint('assignment_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  consultId: bigint('consult_id', { mode: 'bigint' }).notNull().references(() => consultation.consultId),
  staffId: bigint('staff_id', { mode: 'bigint' }).notNull().references(() => staff.staffId),
  assignedBy: bigint('assigned_by', { mode: 'bigint' }).notNull().references(() => member.memberId),
  assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
});

export const consultStatusHistory = pgTable('consult_status_history', {
  historyId: bigint('history_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  consultId: bigint('consult_id', { mode: 'bigint' }).notNull().references(() => consultation.consultId),
  actorId: bigint('actor_id', { mode: 'bigint' }).references(() => member.memberId),
  guestId: bigint('guest_id', { mode: 'bigint' }).references(() => guestContact.guestId),
  fromStatus: varchar('from_status', { length: 20 }),
  toStatus: varchar('to_status', { length: 20 }).notNull(),
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const content = pgTable('content', {
  contentId: bigint('content_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  kind: varchar('kind', { length: 30 }).notNull(),
  code: varchar('code', { length: 100 }).notNull().unique(),
  status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
  ownerId: bigint('owner_id', { mode: 'bigint' }).references(() => member.memberId),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const contentRevision = pgTable('content_revision', {
  revisionId: bigint('revision_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  contentId: bigint('content_id', { mode: 'bigint' }).notNull().references(() => content.contentId),
  locale: varchar('locale', { length: 5 }).notNull(),
  revNo: integer('rev_no').notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  bodyJson: jsonb('body_json').notNull().default({}),
  sourceUrl: text('source_url'),
  effectiveDate: date('effective_date'),
  createdBy: bigint('created_by', { mode: 'bigint' }).references(() => member.memberId),
  reviewedBy: bigint('reviewed_by', { mode: 'bigint' }).references(() => member.memberId),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const contentRelease = pgTable(
  'content_release',
  {
    contentId: bigint('content_id', { mode: 'bigint' }).notNull(),
    locale: varchar('locale', { length: 5 }).notNull(),
    revisionId: bigint('revision_id', { mode: 'bigint' }).notNull(),
    publishedBy: bigint('published_by', { mode: 'bigint' }).references(() => member.memberId),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.contentId, t.locale] })],
);

export const consultPublication = pgTable('consult_publication', {
  pubId: bigint('pub_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  consultId: bigint('consult_id', { mode: 'bigint' }).notNull().unique().references(() => consultation.consultId),
  contentId: bigint('content_id', { mode: 'bigint' }).notNull().unique().references(() => content.contentId),
  status: varchar('status', { length: 20 }).notNull().default('PRIVATE'),
  approvedRevisionId: bigint('approved_revision_id', { mode: 'bigint' }).references(() => contentRevision.revisionId),
  approvedBy: bigint('approved_by', { mode: 'bigint' }).references(() => member.memberId),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const policyVersion = pgTable('policy_version', {
  policyId: bigint('policy_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  kind: varchar('kind', { length: 30 }).notNull(),
  locale: varchar('locale', { length: 5 }).notNull(),
  version: varchar('version', { length: 40 }).notNull(),
  body: text('body').notNull(),
  effectiveAt: timestamp('effective_at', { withTimezone: true }).notNull(),
  status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const consentRecord = pgTable('consent_record', {
  consentId: bigint('consent_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  memberId: bigint('member_id', { mode: 'bigint' }).references(() => member.memberId),
  guestId: bigint('guest_id', { mode: 'bigint' }).references(() => guestContact.guestId),
  consultId: bigint('consult_id', { mode: 'bigint' }).references(() => consultation.consultId),
  policyId: bigint('policy_id', { mode: 'bigint' }).notNull().references(() => policyVersion.policyId),
  purpose: varchar('purpose', { length: 40 }).notNull(),
  granted: boolean('granted').notNull(),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
});

export const fileAsset = pgTable('file_asset', {
  fileId: bigint('file_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  visibility: varchar('visibility', { length: 20 }).notNull().default('PRIVATE'),
  objectKey: varchar('object_key', { length: 255 }).notNull().unique(),
  originalName: varchar('original_name', { length: 255 }).notNull(),
  mime: varchar('mime', { length: 120 }).notNull(),
  bytes: bigint('bytes', { mode: 'bigint' }).notNull(),
  sha256: char('sha256', { length: 64 }).notNull(),
  scanStatus: varchar('scan_status', { length: 20 }).notNull().default('PENDING'),
  uploadedByMemberId: bigint('uploaded_by_member_id', { mode: 'bigint' }).references(() => member.memberId),
  uploadedByGuestId: bigint('uploaded_by_guest_id', { mode: 'bigint' }).references(() => guestContact.guestId),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const caseStudy = pgTable('case_study', {
  caseId: bigint('case_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  consultId: bigint('consult_id', { mode: 'bigint' }).references(() => consultation.consultId),
  contentId: bigint('content_id', { mode: 'bigint' }).notNull().unique().references(() => content.contentId),
  consentId: bigint('consent_id', { mode: 'bigint' }).references(() => consentRecord.consentId),
  categoryId: bigint('category_id', { mode: 'bigint' }).notNull().references(() => taxCategory.categoryId),
  illustrationKey: varchar('illustration_key', { length: 100 }).notNull(),
  imageFileId: bigint('image_file_id', { mode: 'bigint' }).references(() => fileAsset.fileId),
  displayOrder: integer('display_order').notNull().default(0),
  featuredYn: boolean('featured_yn').notNull().default(false),
  sourceType: varchar('source_type', { length: 20 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const taxSchedule = pgTable('tax_schedule', {
  scheduleId: bigint('schedule_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  categoryId: bigint('category_id', { mode: 'bigint' }).notNull().references(() => taxCategory.categoryId),
  dueDate: date('due_date').notNull(),
  startDate: date('start_date'),
  contentId: bigint('content_id', { mode: 'bigint' }).notNull().unique().references(() => content.contentId),
  sourceUrl: text('source_url').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const messageFile = pgTable(
  'message_file',
  {
    messageId: bigint('message_id', { mode: 'bigint' }).notNull().references(() => consultMessage.messageId, { onDelete: 'cascade' }),
    fileId: bigint('file_id', { mode: 'bigint' }).notNull().references(() => fileAsset.fileId, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.fileId] })],
);

export const notificationOutbox = pgTable('notification_outbox', {
  eventId: bigint('event_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  memberId: bigint('member_id', { mode: 'bigint' }).references(() => member.memberId),
  guestId: bigint('guest_id', { mode: 'bigint' }).references(() => guestContact.guestId),
  eventType: varchar('event_type', { length: 60 }).notNull(),
  payloadJson: jsonb('payload_json').notNull().default({}),
  status: varchar('status', { length: 20 }).notNull().default('PENDING'),
  attempts: integer('attempts').notNull().default(0),
  nextRetryAt: timestamp('next_retry_at', { withTimezone: true }).notNull().defaultNow(),
  dedupeKey: varchar('dedupe_key', { length: 160 }).notNull().unique(),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const auditLog = pgTable('audit_log', {
  auditId: bigint('audit_id', { mode: 'bigint' }).primaryKey().generatedByDefaultAsIdentity(),
  actorType: varchar('actor_type', { length: 20 }).notNull(),
  actorId: bigint('actor_id', { mode: 'bigint' }),
  action: varchar('action', { length: 80 }).notNull(),
  targetType: varchar('target_type', { length: 40 }).notNull(),
  targetId: varchar('target_id', { length: 100 }),
  result: varchar('result', { length: 20 }).notNull(),
  requestId: varchar('request_id', { length: 64 }).notNull(),
  ipHash: char('ip_hash', { length: 64 }),
  metadataJson: jsonb('metadata_json').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** M5a product data layer — typed facade over the mobile node. */
export { ApiError, me, type ApiErrorCode } from './common';
export {
  listCommunities, getCommunity, joinCommunity, createCommunity, describeRules,
  GLOBAL_COMMUNITY_ID, GLOBAL_COMMUNITY_NAME, GLOBAL_COMMUNITY_DESCRIPTION,
  type CommunitySummary, type CommunityDetail, type CommunityMember, type CommunityRole,
} from './communities';
export {
  listProposals, getProposal, createProposal, proposeLinksChange, editProposal, proposalHistory,
  secondProposal, inviteCollaborator, answerCollaboratorInvite, revokeCollaborator,
  addAttachment, getRegister, PROPOSAL_FROZEN_MESSAGE, STAGE_LABEL, OUTCOME_LABEL,
  getChallenge, submitChallenge, supportChallenge,
  getFollowThrough, nameFollowThrough, updateFollowThrough,
  listSuggestions, suggestChange, respondToSuggestion, putForwardAlternative,
  type ChallengeState, type FollowThrough, type SuggestionBoard, type SuggestionItem,
  type ProposalSummary, type ProposalDetail, type ProposalStage, type ProposalOutcome, type RegisterEntry,
  type ProposalSection, type ProposalDraftInput, type ProposalRevision,
  type CollaboratorItem, type CollaboratorRole, type AttachmentItem,
} from './proposals';
export {
  listVotes, getVote, getVoteStatus, pollStatus, electionStatus, publishArgument,
  VOTE_STATUS_LABEL, CONTEXT_LABEL, METHOD_LABEL,
  getMyAnonVote, castAnonVote, changeVote, withdrawMyVote, verifyMyReceipt, votingClosedReason,
  type VoteKind, type VoteStatus, type VoteSummary, type VoteDetail, type AnonBlock, type AnonProgress,
  type MyAnonVote, type AnonChoice, type ReceiptResult, type VoteOption,
} from './votes';
export {
  listComments, addComment, editComment, deleteComment, type CommentItem,
} from './comments';
export {
  REPORT_TARGET_TYPES, REPORT_CATEGORIES, REPORT_LABELS, REPORT_LABELS_INLINE,
  moderationStatus, canReportTarget, reportContent, reportSummary,
  moderationLedger, castAttributedVote, myAttributedBallot, isCommunityMember,
  purgeFromNode, nodePurgedCids,
  type ReportTargetType, type ReportCategory, type ModerationStatus,
  type ReportResult, type ReportSummary, type LedgerEntry,
} from './moderation';
export {
  activityFeed, ACTIVITY_KIND_LABEL, type ActivityItem, type ActivityKind,
} from './activity';
export {
  listGlobalPolls, getGlobalPoll, answerGlobalPoll, gpollState,
  GPOLL_SECTIONS, GPOLL_SECTION_ORDER,
  type GpollState, type GpollPollView,
} from './gpolls';
export {
  getMutedCommunities, setMutedCommunities, isCommunityMuted, setCommunityMuted,
} from './mutes';
export {
  getRoles, postRoleAction,
  type RolesView, type MobileRole, type MobileRoleTerm, type RoleAction,
} from './roles';

import { getAuthenticatedProfile } from '../services/auth.service.js';
import {
  createHouseholdMember,
  getHouseholdDatabaseStatus,
  getHouseholdMemberById,
  getHouseholdSettings,
  listHouseholdAuditLogs,
  listHouseholdMembers,
  regenerateHouseholdInviteCode,
  resetHouseholdMemberPassword,
  setHouseholdMemberStatus,
  updateAuthenticatedUserProfile,
  updateHouseholdMember,
  updateHouseholdSettings
} from '../services/household.service.js';
import { asyncHandler, sendCreated, sendPaginated, sendSuccess } from '../utils/apiResponse.js';

export const listMembersController = asyncHandler(async (req, res) => {
  const members = await listHouseholdMembers(req.auth.householdId);
  return sendSuccess(res, members, 'Members retrieved');
});

export const getMemberController = asyncHandler(async (req, res) => {
  const member = await getHouseholdMemberById(req.auth.householdId, req.params.memberId);
  return sendSuccess(res, member, 'Member details retrieved');
});

export const createMemberController = asyncHandler(async (req, res) => {
  const member = await createHouseholdMember(req.auth, req.body, req.app.locals.config, req.requestId);
  return sendCreated(res, member, 'Member added to household');
});

export const updateMemberController = asyncHandler(async (req, res) => {
  const member = await updateHouseholdMember(req.auth, req.params.memberId, req.body, req.requestId);
  return sendSuccess(res, member, 'Member updated successfully');
});

export const toggleMemberStatusController = asyncHandler(async (req, res) => {
  const member = await setHouseholdMemberStatus(req.auth, req.params.memberId, req.body, req.requestId);
  return sendSuccess(res, member, 'Member status updated');
});

export const deactivateMemberController = asyncHandler(async (req, res) => {
  const member = await setHouseholdMemberStatus(
    req.auth,
    req.params.memberId,
    { isActive: false, effectiveDate: req.body?.effectiveDate },
    req.requestId
  );
  return sendSuccess(res, member, 'Member account deactivated');
});

export const reactivateMemberController = asyncHandler(async (req, res) => {
  const member = await setHouseholdMemberStatus(
    req.auth,
    req.params.memberId,
    { isActive: true, effectiveDate: req.body?.effectiveDate },
    req.requestId
  );
  return sendSuccess(res, member, 'Member account reactivated');
});

export const resetMemberPasswordController = asyncHandler(async (req, res) => {
  const result = await resetHouseholdMemberPassword(
    req.auth,
    req.params.memberId,
    req.body,
    req.app.locals.config,
    req.requestId
  );
  return sendSuccess(
    res,
    result,
    'Member password reset successfully. Member must set a new password on next login.'
  );
});

export const getProfileController = asyncHandler(async (req, res) => {
  const profile = await getAuthenticatedProfile(req.auth);
  return sendSuccess(res, profile, 'Profile retrieved');
});

export const updateProfileController = asyncHandler(async (req, res) => {
  const profile = await updateAuthenticatedUserProfile(req.auth, req.body, req.requestId);
  return sendSuccess(res, profile, 'Profile updated successfully');
});

export const getHouseholdSettingsController = asyncHandler(async (req, res) => {
  const settings = await getHouseholdSettings(req.auth);
  return sendSuccess(res, settings, 'Household settings retrieved');
});

export const updateHouseholdSettingsController = asyncHandler(async (req, res) => {
  const settings = await updateHouseholdSettings(req.auth, req.body, req.requestId);
  return sendSuccess(res, settings, 'Household settings updated');
});

export const regenerateInviteCodeController = asyncHandler(async (req, res) => {
  const result = await regenerateHouseholdInviteCode(req.auth, req.requestId);
  return sendSuccess(res, result, 'Invite code regenerated');
});

export const listAuditLogsController = asyncHandler(async (req, res) => {
  const result = await listHouseholdAuditLogs(req.auth.householdId, req.query);
  return sendPaginated(res, result.items, result, 'Audit logs retrieved');
});

export const getDatabaseStatusController = asyncHandler(async (req, res) => {
  const status = await getHouseholdDatabaseStatus(req.auth);
  return sendSuccess(res, status, status.statusLabel);
});


import {
  changeUserPassword,
  getAuthenticatedProfile,
  loginUser,
  logoutUser,
  refreshUserSession
} from '../services/auth.service.js';
import { asyncHandler, sendSuccess } from '../utils/apiResponse.js';

export const loginController = asyncHandler(async (req, res) => {
  const result = await loginUser(req.body, req.app.locals.config);
  const message = result.mustChangePassword
    ? 'Password change required before accessing your household ledger'
    : 'Signed in successfully';
  return sendSuccess(res, result, message);
});

export const refreshController = asyncHandler(async (req, res) => {
  const result = await refreshUserSession(req.body, req.app.locals.config);
  return sendSuccess(res, result, 'Session refreshed successfully');
});

export const logoutController = asyncHandler(async (req, res) => {
  await logoutUser({
    userId: req.auth.userId,
    refreshToken: req.body.refreshToken
  });
  return sendSuccess(res, null, 'Signed out successfully');
});

export const meController = asyncHandler(async (req, res) => {
  const profile = await getAuthenticatedProfile(req.auth);
  return sendSuccess(res, profile, 'Profile retrieved');
});

export const changePasswordController = asyncHandler(async (req, res) => {
  const result = await changeUserPassword(
    {
      userId: req.auth.userId,
      householdId: req.auth.householdId,
      membershipId: req.auth.membershipId,
      currentPassword: req.body.currentPassword,
      newPassword: req.body.newPassword,
      deviceInfo: req.body.deviceInfo || '',
      requestId: req.requestId
    },
    req.app.locals.config
  );
  return sendSuccess(res, result, 'Password updated successfully');
});

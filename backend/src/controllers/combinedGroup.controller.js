import {
  createCombinedGroup,
  getCombinedGroupById,
  getCombinedGroupDashboard,
  getUncombinePreview,
  listCombinedGroups,
  uncombineCombinedGroup
} from '../services/combinedGroup.service.js';
import { asyncHandler, sendCreated, sendSuccess } from '../utils/apiResponse.js';

export const listCombinedGroupsController = asyncHandler(async (req, res) => {
  const groups = await listCombinedGroups(req.auth.householdId, req.query);
  return sendSuccess(res, groups, 'Combined groups retrieved');
});

export const getCombinedGroupController = asyncHandler(async (req, res) => {
  const group = await getCombinedGroupById(req.auth.householdId, req.params.groupId);
  return sendSuccess(res, group, 'Combined group details retrieved');
});

export const createCombinedGroupController = asyncHandler(async (req, res) => {
  const group = await createCombinedGroup(req.auth, req.body, req.requestId);
  return sendCreated(res, group, 'Members combined successfully');
});

export const getUncombinePreviewController = asyncHandler(async (req, res) => {
  const preview = await getUncombinePreview(req.auth.householdId, req.params.groupId);
  return sendSuccess(res, preview, 'Uncombine split preview calculated');
});

export const uncombineCombinedGroupController = asyncHandler(async (req, res) => {
  const result = await uncombineCombinedGroup(req.auth, req.params.groupId, req.requestId);
  return sendSuccess(res, result, 'Combined group uncombined successfully');
});

export const getCombinedGroupDashboardController = asyncHandler(async (req, res) => {
  const dashboard = await getCombinedGroupDashboard(
    req.auth.householdId,
    req.params.groupId,
    req.query
  );
  return sendSuccess(res, dashboard, 'Combined group dashboard retrieved');
});

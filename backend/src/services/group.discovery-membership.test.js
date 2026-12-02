import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import { createGroupService } from "./group.service.js";

const userId = "507f1f77bcf86cd799439012";
const groupId = "507f1f77bcf86cd799439013";
const requestId = "507f1f77bcf86cd799439014";
const principal = { id: userId, role: "user" };
const group = {
  _id: new mongoose.Types.ObjectId(groupId), groupReference: "public-ref", name: "Hiking Group",
  description: "Weekend walks", category: "Outdoors", owner: { username: "owner_name", email: "private@example.test" },
  targetAmountCents: 12345, currency: "ZAR", currentMemberCount: 2, maxMembers: 8,
  visibility: "PUBLIC", status: "ACTIVE", createdAt: new Date("2026-01-01T00:00:00Z"),
};

test("group discovery validates pagination and serializes only public fields", async () => {
  let query;
  const service = createGroupService({ repository: {
    discoverGroups: async (filters) => { query = filters; return { groups: [group], total: 1, page: 2, limit: 5, pages: 1 }; },
  } });
  const response = await service.discover({ page: "2", limit: "5", search: "hike", category: "Outdoors" });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(query, { page: 2, limit: 5, search: "hike", category: "Outdoors", status: "ACTIVE" });
  assert.deepEqual(response.payload.pagination, { page: 2, limit: 5, total: 1, pages: 1 });
  assert.deepEqual(response.payload.data[0].owner, { username: "owner_name" });
  assert.equal(Object.hasOwn(response.payload.data[0].owner, "email"), false);
  assert.equal(Object.hasOwn(response.payload.data[0], "account"), false);
  assert.equal(response.payload.data[0].targetAmount, 123.45);
  assert.equal((await service.discover({ page: "0" })).statusCode, 400);
  assert.equal((await service.discover({ limit: "101" })).statusCode, 400);
  assert.equal((await service.discover({ page: "1002", limit: "100" })).statusCode, 400);
});

test("group details support guests and reveal only the caller's own membership status", async () => {
  const service = createGroupService({ repository: {
    getPublicGroup: async ({ userId: requester }) => ({
      group,
      ownMembership: requester ? { status: "APPROVED", createdAt: new Date() } : null,
      members: requester ? [{ user: { username: "approved_member" }, createdAt: new Date() }] : null,
      virtualAccount: requester ? { balanceCents: 0, currency: "ZAR", status: "ACTIVE", accountReference: "private" } : null,
      permissions: requester ? { isOwner: false, isMember: true, canViewMembers: true } : { isOwner: false, isMember: false, canViewMembers: false },
    }),
  } });
  const guestResult = await service.getDetails(null, groupId);
  assert.equal(guestResult.statusCode, 200);
  assert.equal(guestResult.payload.data.membership, null);
  assert.equal(Object.hasOwn(guestResult.payload.data, "members"), false);
  assert.equal(Object.hasOwn(guestResult.payload.data, "virtualAccount"), false);
  assert.equal(guestResult.payload.data.permissions.canViewMembers, false);
  const memberResult = await service.getDetails(principal, groupId);
  assert.equal(memberResult.payload.data.membership.status, "APPROVED");
  assert.deepEqual(memberResult.payload.data.virtualAccount, { balance: 0, currency: "ZAR", status: "ACTIVE" });
  assert.equal(Object.hasOwn(memberResult.payload.data.virtualAccount, "accountReference"), false);
  assert.equal(memberResult.payload.data.permissions.canViewMembers, true);
  assert.deepEqual(memberResult.payload.data.members[0], { username: "approved_member", joinedAt: memberResult.payload.data.members[0].joinedAt });
  assert.equal((await service.getDetails(null, "not-an-id")).statusCode, 400);
});

test("membership service validates identity, decisions, and maps repository authorization and capacity results", async () => {
  const calls = [];
  const repository = {
    requestMembership: async (params) => { calls.push(["request", params]); return { kind: "created", membership: { _id: requestId, status: "PENDING", createdAt: new Date() } }; },
    listMembershipRequests: async () => ({ kind: "forbidden" }),
    decideMembership: async (params) => { calls.push(["decision", params]); return { kind: "full" }; },
  };
  const service = createGroupService({ repository });
  assert.equal((await service.requestToJoin(null, groupId)).statusCode, 401);
  assert.equal((await service.requestToJoin(principal, "invalid")).statusCode, 400);
  assert.equal((await service.requestToJoin(principal, groupId)).statusCode, 201);
  assert.deepEqual(calls[0][1], { groupId, userId });
  assert.equal((await service.getMembershipRequests(principal, groupId)).statusCode, 403);
  assert.equal((await service.decideRequest(principal, groupId, requestId, { decision: "maybe" })).statusCode, 400);
  assert.equal((await service.decideRequest(principal, groupId, requestId, { decision: "APPROVED", userId: "forged" })).statusCode, 400);
  assert.equal((await service.decideRequest(principal, groupId, requestId, { decision: "APPROVED" })).statusCode, 409);
  assert.deepEqual(calls.at(-1)[1], { groupId, requestId, ownerId: userId, decision: "APPROVED" });
});

import { User } from "../models/user.model.js";
import { Post } from "../models/post.model.js";

const createUser = async (payload) => User.create(payload);

const findUserByEmail = async (email) => User.findOne({ email });

const findUserById = async (id) => User.findById(id);

const buildVerificationTokenConsumeQuery = (token, now = new Date()) => ({
  verificationToken: token,
  verified: false,
  $or: [
    { verificationTokenExpires: { $gt: now } },
    { verificationTokenExpires: null },
  ],
});

const consumeUserVerificationToken = async (token, now = new Date()) =>
  User.findOneAndUpdate(
    buildVerificationTokenConsumeQuery(token, now),
    {
      $set: { verified: true },
      $unset: { verificationToken: 1, verificationTokenExpires: 1 },
    },
    { new: true },
  );

const buildActiveResetTokenQuery = (token, now = new Date()) => ({
  resetPasswordToken: token,
  resetPasswordExpires: { $gt: now },
});

const findUserByResetToken = async (token, now = new Date()) =>
  User.findOne(buildActiveResetTokenQuery(token, now));

const replacePasswordUsingResetToken = async (userId, token, passwordHash, now = new Date()) => {
  const result = await User.updateOne(
    { _id: userId, ...buildActiveResetTokenQuery(token, now) },
    { $set: { password: passwordHash }, $unset: { resetPasswordToken: 1, resetPasswordExpires: 1 } },
  );
  return result.modifiedCount === 1;
};

const findUsers = async ({ query = {}, skip = 0, limit = 20, sort = { createdAt: -1 } }) => {
  const [items, totalItems] = await Promise.all([
    User.find(query).select("-password -verificationToken -verificationTokenExpires -resetPasswordToken -resetPasswordExpires").sort(sort).skip(skip).limit(limit),
    User.countDocuments(query),
  ]);

  return { items, totalItems };
};

const countUsers = async (query = {}) => User.countDocuments(query);

const countPosts = async (query = {}) => Post.countDocuments(query);

const deleteUserByEmail = async (email) => User.findOneAndDelete({ email });

const saveUser = async (user) => user.save();

export {
  createUser,
  findUserByEmail,
  findUserById,
  buildVerificationTokenConsumeQuery,
  consumeUserVerificationToken,
  buildActiveResetTokenQuery,
  findUserByResetToken,
  replacePasswordUsingResetToken,
  findUsers,
  countUsers,
  countPosts,
  deleteUserByEmail,
  saveUser,
};

export default {
  createUser,
  findUserByEmail,
  findUserById,
  buildVerificationTokenConsumeQuery,
  consumeUserVerificationToken,
  buildActiveResetTokenQuery,
  findUserByResetToken,
  replacePasswordUsingResetToken,
  findUsers,
  countUsers,
  countPosts,
  deleteUserByEmail,
  saveUser,
};
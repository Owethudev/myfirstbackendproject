import {
    registerUser as registerUserService,
    verifyUser as verifyUserService,
    loginUser as loginUserService,
    logoutUser as logoutUserService,
    updateUser as updateUserService,
    deleteUser as deleteUserService,
    listUsers as listUsersService,
    updateUserStatus as updateUserStatusService,
    updateUserRole as updateUserRoleService,
    getAdminStats as getAdminStatsService,
} from "../services/user.service.js";
import { handleControllerError } from "../utils/controllerResponse.js";
import { parseExpiryToMilliseconds } from "../utils/auth.js";
import { clearSessionCookie, setSessionCookie } from "../utils/sessionCookies.js";

// This registers a new user and sends a verification email.
const registerUser = async (req, res) => {
    try {
        const result = await registerUserService(req.body);
        if (result.statusCode === 200 || result.statusCode === 201) {
            return res.status(result.statusCode).json(result.payload);
        }
        return res.status(result.statusCode).json(result.payload);
    } catch (error) {
        return handleControllerError(res, error, "Unable to register user");
    }
};

// This verifies a user's email using the token sent in the verification email.
const verifyUser = async (req, res) => {
    try {
        const result = await verifyUserService(req.params.token);
        if (result.statusCode === 200 && result.payload.redirectUrl) {
            return res.redirect(result.payload.redirectUrl);
        }
        return res.status(result.statusCode).json(result.payload);
    } catch (error) {
        return handleControllerError(res, error, "Unable to verify user");
    }
};

// This logs in a user by checking their email and password.
const loginUser = async (req, res) => {
    try {
        const result = await loginUserService(req.body);
        const payload = { ...result.payload };
        const { token } = payload;
        delete payload.token;
        delete payload.sessionId;
        if (token && result.statusCode === 200) {
            setSessionCookie(
                res,
                token,
                parseExpiryToMilliseconds(process.env.JWT_ACCESS_TOKEN_EXPIRY || "30m"),
            );
        }
        return res.status(result.statusCode).json(payload);
    } catch (error) {
        return handleControllerError(res, error, "Unable to log in");
    }
};

// This logs out a user by simply acknowledging the request.
const logoutUser = async (req, res) => {
    try {
        const result = await logoutUserService(
            req.user.id,
            req.session?.sessionId,
            Boolean(req.body?.logoutAll || req.body?.logout_all),
        );
        if (result.statusCode === 200) {
            clearSessionCookie(res);
        }
        return res.status(result.statusCode).json(result.payload);
    } catch (error) {
        return handleControllerError(res, error, "Unable to log out");
    }
};

const getSession = async (_req, res) =>
    res.status(200).json({ success: true });

// This updates a user's profile information.
const updateUser = async (req, res) => {
    try {
        const result = await updateUserService(req.user, req.body);
        return res.status(result.statusCode).json(result.payload);
    } catch (error) {
        return handleControllerError(res, error, "Unable to update profile");
    }
};

// This deletes a user from the database.
const deleteUser = async (req, res) => {
    try {
        const result = await deleteUserService(req.body.email, req.user);
        return res.status(result.statusCode).json(result.payload);
    } catch (error) {
        return handleControllerError(res, error, "Unable to delete user");
    }
};

const listUsers = async (req, res) => {
    try {
        const result = await listUsersService(req.query);
        return res.status(result.statusCode).json(result.payload);
    } catch (error) {
        return handleControllerError(res, error, "Unable to list users");
    }
};

const updateUserStatus = async (req, res) => {
    try {
        const result = await updateUserStatusService(req.params.id, req.body.suspended);
        return res.status(result.statusCode).json(result.payload);
    } catch (error) {
        return handleControllerError(res, error, "Unable to update user status");
    }
};

const updateUserRole = async (req, res) => {
    try {
        const result = await updateUserRoleService(req.params.id, req.body.role);
        return res.status(result.statusCode).json(result.payload);
    } catch (error) {
        return handleControllerError(res, error, "Unable to update user role");
    }
};

const getAdminStats = async (req, res) => {
    try {
        const result = await getAdminStatsService();
        return res.status(result.statusCode).json(result.payload);
    } catch (error) {
        return handleControllerError(res, error, "Unable to fetch admin stats");
    }
};

export { registerUser, verifyUser, loginUser, logoutUser, getSession, updateUser, deleteUser, listUsers, updateUserStatus, updateUserRole, getAdminStats };

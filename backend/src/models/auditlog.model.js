import mongoose, { Schema } from "mongoose";

export const AUDIT_LOG_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export const buildAuditLogExpiry = (timestamp = new Date()) =>
    new Date(new Date(timestamp).getTime() + AUDIT_LOG_RETENTION_DAYS * DAY_MS);

const auditLogSchema = new Schema(
    {
        timestamp: {
            type: Date,
            default: Date.now,
        },
        expiresAt: {
            type: Date,
            default: function () {
                return buildAuditLogExpiry(this.timestamp);
            },
        },
        userId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        role: {
            type: String,
            enum: ["user", "admin", "guest"],
            default: "guest",
        },
        method: {
            type: String,
            required: true,
        },
        path: {
            type: String,
            required: true,
        },
        action: {
            type: String,
            trim: true,
            maxlength: 100,
            default: null,
        },
        resourceType: {
            type: String,
            trim: true,
            maxlength: 50,
            default: null,
        },
        resourceId: {
            type: Schema.Types.ObjectId,
            default: null,
        },
        statusCode: {
            type: Number,
            default: null,
        },
        durationMs: {
            type: Number,
            default: null,
        },
    },
    {
        timestamps: false,
    }
);

auditLogSchema.index({ timestamp: -1 }, { name: "audit_log_timestamp_desc" });
auditLogSchema.index(
    { resourceType: 1, resourceId: 1, timestamp: -1 },
    { name: "audit_log_resource_history" },
);
auditLogSchema.index(
    { expiresAt: 1 },
    { expireAfterSeconds: 0, name: "audit_log_expires_at_ttl" },
);

export const AuditLog = mongoose.model("AuditLog", auditLogSchema);

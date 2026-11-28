import dotenv from "dotenv";
import mongoose from "mongoose";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AUDIT_LOG_RETENTION_DAYS, AuditLog } from "../models/auditlog.model.js";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(scriptDirectory, "../../.env") });
dotenv.config({ path: path.resolve(scriptDirectory, "../../../.env") });

const migrateAuditLogRetention = async () => {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error("MONGODB_URI must be configured to migrate audit log retention.");
  }

  await mongoose.connect(mongoUri, { autoIndex: false });
  try {
    const legacyMetadata = await AuditLog.collection.updateMany(
      {},
      {
        $unset: {
          username: "",
          email: "",
          ipAddress: "",
          query: "",
          params: "",
          body: "",
        },
      },
    );
    const expirationBackfill = await AuditLog.collection.updateMany(
      { expiresAt: { $exists: false } },
      [
        {
          $set: {
            expiresAt: {
              $dateAdd: {
                startDate: { $ifNull: ["$timestamp", "$$NOW"] },
                unit: "day",
                amount: AUDIT_LOG_RETENTION_DAYS,
              },
            },
          },
        },
      ],
    );

    await AuditLog.collection.createIndex(
      { timestamp: -1 },
      { name: "audit_log_timestamp_desc" },
    );
    await AuditLog.collection.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: "audit_log_expires_at_ttl" },
    );

    return {
      metadataRecordsUpdated: legacyMetadata.modifiedCount,
      expirationRecordsUpdated: expirationBackfill.modifiedCount,
      retentionDays: AUDIT_LOG_RETENTION_DAYS,
    };
  } finally {
    await mongoose.disconnect();
  }
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  migrateAuditLogRetention()
    .then((result) => console.log("Audit log retention migration complete.", result))
    .catch((error) => {
      console.error("Audit log retention migration failed.", {
        errorType: error instanceof Error ? error.name : "UnknownError",
      });
      process.exitCode = 1;
    });
}

export { migrateAuditLogRetention };

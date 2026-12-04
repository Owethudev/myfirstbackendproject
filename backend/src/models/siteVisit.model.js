import mongoose, { Schema } from "mongoose";

export const SITE_VISIT_RETENTION_DAYS = 90;
export const SITE_VISIT_PAGES = [
  "home",
  "events",
  "groups",
  "group-details",
  "group-invitation",
  "forgot-password",
  "reset-password",
];

const siteVisitSchema = new Schema({
  page: { type: String, enum: SITE_VISIT_PAGES, required: true },
  createdAt: { type: Date, default: Date.now, required: true },
  expiresAt: {
    type: Date,
    default() {
      return new Date(this.createdAt.getTime() + SITE_VISIT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    },
    required: true,
  },
}, { versionKey: false });

siteVisitSchema.index({ createdAt: -1 }, { name: "site_visit_created_at_desc" });
siteVisitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "site_visit_expires_at_ttl" });

export const SiteVisit = mongoose.model("SiteVisit", siteVisitSchema);

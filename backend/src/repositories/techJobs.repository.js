import mongoose from "mongoose";

const jobSchema = new mongoose.Schema({
  id: Number, title: String, company: String, location: String, level: String,
  arrangement: String, source: String, url: String, category: String,
  publishedAt: String, expiresAt: String,
}, { _id: false });

const snapshots = mongoose.model("TechJobsSnapshot", new mongoose.Schema({
  _id: String,
  syncedAt: Date,
  jobs: [jobSchema],
}, { versionKey: false }));

const key = "jobicy";
export const readTechJobs = () => snapshots.findById(key).lean();
export const saveTechJobs = async (next, expectedSyncedAt) => {
  try {
    // Compare-and-swap so an overlapping process cannot overwrite a newer snapshot.
    await snapshots.updateOne(
      { _id: key, syncedAt: expectedSyncedAt },
      { $set: next },
      { upsert: expectedSyncedAt === null },
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
  }
};

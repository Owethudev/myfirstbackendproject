import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { Post } from "../models/post.model.js";
import { EventPost } from "../models/eventpost.model.js";
import { User } from "../models/user.model.js";

const objectIdPattern = /^[a-f0-9]{24}$/i;
const kinds = new Set(["post", "event"]);

export function validateMappings(input) {
  if (!Array.isArray(input) || input.length === 0 || input.length > 250) {
    throw new Error("Provide between 1 and 250 verified mappings.");
  }
  const seen = new Set();
  return input.map((entry, index) => {
    const { kind, contentId, ownerId, expectedAuthor } = entry || {};
    if (!kinds.has(kind) || typeof contentId !== "string" || !objectIdPattern.test(contentId) ||
      typeof ownerId !== "string" || !objectIdPattern.test(ownerId) ||
      typeof expectedAuthor !== "string" || !expectedAuthor.trim()) {
      throw new Error(`Invalid mapping at row ${index + 1}.`);
    }
    const key = `${kind}:${contentId.toLowerCase()}`;
    if (seen.has(key)) throw new Error(`Duplicate content at row ${index + 1}.`);
    seen.add(key);
    return { kind, contentId: contentId.toLowerCase(), ownerId: ownerId.toLowerCase(), expectedAuthor };
  });
}

const models = { post: Post, event: EventPost };
const toId = (id) => new mongoose.Types.ObjectId(id);
const filterFor = ({ contentId, expectedAuthor }) => ({
  _id: toId(contentId),
  author: expectedAuthor,
  ownerId: null,
});

async function checkMappings(rows, session) {
  for (const [index, mapping] of rows.entries()) {
    const model = models[mapping.kind];
    const account = await User.collection.findOne({ _id: toId(mapping.ownerId) }, { projection: { _id: 1 }, session });
    if (!account) throw new Error(`Owner account missing at row ${index + 1}.`);
    const record = await model.collection.findOne(filterFor(mapping), { projection: { _id: 1 }, session });
    if (!record) throw new Error(`Content missing, already assigned, or changed at row ${index + 1}.`);
  }
}

async function main(args) {
  if (!args[0] || args.length > 2 || (args.length === 2 && args[1] !== "--apply")) {
    throw new Error("Usage: node src/scripts/assign-legacy-content-owners.js <verified-mapping.json> [--apply]");
  }
  const rows = validateMappings(JSON.parse(await readFile(args[0], "utf8")));
  const apply = args[1] === "--apply";
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is required.");
  try {
    await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
    if (!apply) {
      await checkMappings(rows);
      console.log(`Dry run: ${rows.length} verified mappings validated; no records changed.`);
      return;
    }

    await mongoose.connection.transaction(async (session) => {
      await checkMappings(rows, session);
      for (const [index, mapping] of rows.entries()) {
        const model = models[mapping.kind];
        // Use the native collection deliberately: ordinary app updates cannot set immutable ownerId.
        const result = await model.collection.updateOne(
          filterFor(mapping),
          { $set: { ownerId: toId(mapping.ownerId) } },
          { session },
        );
        if (result.modifiedCount !== 1) throw new Error(`Content changed at row ${index + 1}; nothing applied.`);
      }
    });
    console.log(`Applied ${rows.length} verified ownership assignments.`);
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main(process.argv.slice(2)).catch((error) => {
    const safe = typeof error?.message === "string" && /^(Usage: |Provide between|Invalid mapping at row \d+\.$|Duplicate content at row \d+\.$|Owner account missing at row \d+\.$|Content (missing|changed)|MONGODB_URI is required\.$)/.test(error.message);
    console.error(safe ? error.message : "Ownership migration failed. No connection or record details were printed.");
    process.exitCode = 1;
  });
}

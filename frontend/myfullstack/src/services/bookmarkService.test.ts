import { beforeEach, describe, expect, it, vi } from "vitest";
import { getBookmarkStatuses, listSavedProjects, setProjectSaved } from "./bookmarkService.ts";

const apiClient = vi.hoisted(() => ({
  get: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  post: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  del: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));
vi.mock("./apiClient.ts", () => ({ apiClient }));

const project = { _id: "project-1", name: "Green gardens", description: "Grow things", portfolio: "https://example.com/" };
const snapshot = { success: true, items: [project], hasNextPage: false };

beforeEach(() => vi.resetAllMocks());

describe("saved project API responses", () => {
  it.each([
    { ...snapshot, items: [null] },
    { ...snapshot, items: [{ ...project, portfolio: 123 }] },
    { ...snapshot, items: [{ ...project, name: { label: "Invalid" } }] },
    { ...snapshot, items: [{ ...project, description: {} }] },
    { ...snapshot, items: [{ ...project, author: {} }] },
    { ...snapshot, items: [{ ...project, _id: "" }] },
    { ...snapshot, items: [project, project] },
    { ...snapshot, success: false, items: [] },
    { items: [], hasNextPage: false },
  ])("rejects a malformed or unconfirmed saved list %#", async (response) => {
    apiClient.get.mockResolvedValue(response);
    await expect(listSavedProjects(1)).rejects.toThrow("Unable to load saved projects.");
  });

  it("preserves valid pagination, optional authors and confirmed empty results", async () => {
    apiClient.get
      .mockResolvedValueOnce({ ...snapshot, items: [project, { ...project, _id: "2", author: "Creator" }], hasNextPage: true })
      .mockResolvedValueOnce({ success: true, items: [], hasNextPage: false });
    await expect(listSavedProjects(1)).resolves.toEqual({ items: [project, { ...project, _id: "2", author: "Creator" }], hasNextPage: true });
    await expect(listSavedProjects(2)).resolves.toEqual({ items: [], hasNextPage: false });
  });

  it("keeps legacy cards with a missing author or portfolio usable", async () => {
    apiClient.get.mockResolvedValue({ ...snapshot, items: [{ ...project, portfolio: null, author: null }] });
    await expect(listSavedProjects(1)).resolves.toEqual({ items: [{ ...project, portfolio: "" }], hasNextPage: false });
  });

  it.each([
    { success: false, savedIds: [] },
    { savedIds: [] },
    { success: true, savedIds: [null] },
    { success: true, savedIds: ["unrequested"] },
    { success: true, savedIds: ["project-1", "project-1"] },
  ])("rejects an invalid bookmark status snapshot %#", async (response) => {
    apiClient.get.mockResolvedValue(response);
    await expect(getBookmarkStatuses(["project-1"])).rejects.toThrow("Unable to load saved projects.");
  });

  it("accepts valid status batches and empty matches", async () => {
    const ids = Array.from({ length: 51 }, (_, i) => `project-${i}`);
    apiClient.get
      .mockResolvedValueOnce({ success: true, savedIds: [ids[0]] })
      .mockResolvedValueOnce({ success: true, savedIds: [] });
    await expect(getBookmarkStatuses(ids)).resolves.toEqual([ids[0]]);
    expect(apiClient.get).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])("requires an explicit successful acknowledgement for saved=%s", async (saved) => {
    const endpoint = saved ? apiClient.post : apiClient.del;
    endpoint
      .mockResolvedValueOnce({ success: false, saved })
      .mockResolvedValueOnce({ saved })
      .mockResolvedValueOnce({ success: true, saved });
    await expect(setProjectSaved(project._id, saved)).rejects.toThrow("Unable to update saved projects.");
    await expect(setProjectSaved(project._id, saved)).rejects.toThrow("Unable to update saved projects.");
    await expect(setProjectSaved(project._id, saved)).resolves.toBeUndefined();
  });
});

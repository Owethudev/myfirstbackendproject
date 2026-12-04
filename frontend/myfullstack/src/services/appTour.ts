import type { UserProfile } from "../types.ts";

const GUEST_TOUR_KEY = "snpl_tour_completed_guest";
const userTourKey = (user: UserProfile) => `snpl_tour_completed_user_${user.id || user.username}`;

export const hasCompletedAppTour = (user: UserProfile | null) => {
  try {
    const storage = user ? localStorage : sessionStorage;
    return storage.getItem(user ? userTourKey(user) : GUEST_TOUR_KEY) === "1";
  } catch {
    return false;
  }
};

export const markAppTourCompleted = (user: UserProfile | null) => {
  try {
    const storage = user ? localStorage : sessionStorage;
    storage.setItem(user ? userTourKey(user) : GUEST_TOUR_KEY, "1");
  } catch {
    // The tour still works if browser storage is unavailable.
  }
};

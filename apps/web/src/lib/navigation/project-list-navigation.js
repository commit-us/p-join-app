export const PROJECT_LIST_REENTRY_EVENT = "pjoin:project-list-reentry";

export function notifyProjectListReentry() {
  if (window.location.pathname === "/project") {
    window.dispatchEvent(new Event(PROJECT_LIST_REENTRY_EVENT));
  }
}

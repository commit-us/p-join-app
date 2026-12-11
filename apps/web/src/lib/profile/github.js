import { apiRequest } from "../api/client.js";
import { API_PATHS } from "../api/paths.js";
import { authenticatedMutation } from "../auth/client.js";

const path = API_PATHS.profileGitHub;

export async function getGitHubSettings(signal) {
  const { data } = await apiRequest(path, { cache: "no-store", signal });
  return data;
}

export async function getGitHubRepositories(page, signal) {
  const { data } = await apiRequest(`${path}/repositories?page=${page}`, { cache: "no-store", signal });
  return data;
}

export async function startGitHubConnection() {
  const { data } = await authenticatedMutation(`${path}/connect`);
  return data.authorizationUrl;
}

export function removeGitHubConnection() {
  return authenticatedMutation(path, undefined, { method: "DELETE" });
}

export async function saveGitHubSelection(repositoryIds) {
  const { data } = await authenticatedMutation(
    `${path}/featured-repositories`, { repositoryIds }, { method: "PUT" },
  );
  return data;
}

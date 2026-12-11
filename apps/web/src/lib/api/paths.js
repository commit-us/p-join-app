/** Shared API paths and payload conventions for the web and API workspaces. */
export const API_PATHS = Object.freeze({
  projects: "/api/projects",
  techStacks: "/api/tech-stacks",
  health: "/health",
  csrfToken: "/api/auth/csrf-token",
  signup: "/api/auth/signup",
  login: "/api/auth/login",
  logout: "/api/auth/logout",
  me: "/api/auth/me",
  profile: "/api/users/me",
  profileGitHub: "/api/users/me/github",
  profileAvatar: "/api/users/me/avatar",
  profilePassword: "/api/users/me/password",
});

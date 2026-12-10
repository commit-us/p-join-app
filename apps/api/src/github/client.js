import { ApiError } from "../errors.js";

const API = "https://api.github.com";
const OAUTH_PROVIDER_ERRORS = new Set([
  "incorrect_client_credentials",
  "redirect_uri_mismatch",
  "bad_verification_code",
  "bad_code_verifier",
  "unverified_user_email",
]);

export function githubUnavailable() {
  return ApiError.fromCode("SERVICE_UNAVAILABLE", "GitHub에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.");
}

export function githubId(value) {
  if (typeof value === "number" && Number.isSafeInteger(value)) value = String(value);
  return typeof value === "string" && /^[1-9][0-9]{0,19}$/.test(value) ? value : null;
}

async function request(url, options, fetcher) {
  try {
    return await fetcher(url, { ...options, signal: AbortSignal.timeout(5000) });
  } catch {
    throw githubUnavailable();
  }
}

async function payload(response) {
  if (!response.ok) throw githubUnavailable();
  try {
    return await response.json();
  } catch {
    throw githubUnavailable();
  }
}

export function createGitHubClient({ fetcher = fetch, token = process.env.GITHUB_PUBLIC_API_TOKEN } = {}) {
  function get(path, accessToken = token) {
    const headers = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    return request(`${API}${path}`, { headers }, fetcher);
  }

  function identity(user) {
    const id = githubId(user?.id);
    if (!id || typeof user.login !== "string" || !/^[a-z\d-]{1,39}$/i.test(user.login)) {
      throw githubUnavailable();
    }
    return { id, login: user.login };
  }

  function publicRepository(repo, ownerId) {
    const id = githubId(repo?.id);
    if (!id || !githubId(repo.owner?.id) || typeof repo.private !== "boolean") {
      throw githubUnavailable();
    }
    if (githubId(repo.owner.id) !== ownerId || repo.private || (repo.visibility && repo.visibility !== "public")) {
      return null;
    }
    const url = typeof repo.html_url === "string" && URL.parse(repo.html_url);
    if (typeof repo.name !== "string" || !url || url.origin !== "https://github.com" || url.username || url.password) {
      throw githubUnavailable();
    }
    return {
      repositoryId: id,
      name: repo.name,
      url: url.href,
      description: typeof repo.description === "string" ? repo.description : null,
      language: typeof repo.language === "string" ? repo.language : null,
    };
  }

  return {
    async exchangeIdentity({ code, codeVerifier, clientId, clientSecret, redirectUri }) {
      const response = await request("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { Accept: "application/json" },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          code_verifier: codeVerifier,
          redirect_uri: redirectUri,
        }),
      }, fetcher);
      const grant = await response.json().catch(() => null);
      if (OAUTH_PROVIDER_ERRORS.has(grant?.error)) {
        throw Object.assign(ApiError.fromCode("GITHUB_AUTH_INVALID"), { githubProviderCode: grant.error });
      }
      if (!response.ok || typeof grant?.access_token !== "string" || !grant.access_token) {
        throw githubUnavailable();
      }
      try {
        return identity(await payload(await get("/user", grant.access_token)));
      } catch (error) {
        error.githubStage = "identity";
        throw error;
      }
    },

    async listRepositories(ownerId, page) {
      const ownerResponse = await get(`/user/${ownerId}`);
      if (ownerResponse.status === 404) return { repositories: [], nextPage: null };
      const owner = identity(await payload(ownerResponse));
      if (owner.id !== ownerId) throw githubUnavailable();

      const response = await get(`/users/${encodeURIComponent(owner.login)}/repos?type=owner&sort=pushed&direction=desc&per_page=20&page=${page}`);
      if (response.status === 404) return { repositories: [], nextPage: null };
      const repositories = await payload(response);
      if (!Array.isArray(repositories)) throw githubUnavailable();
      return {
        repositories: repositories.map((repo) => publicRepository(repo, ownerId)).filter(Boolean),
        nextPage: /;\s*rel="next"/.test(response.headers.get("link") || "") ? page + 1 : null,
      };
    },

    async getRepository(repositoryId, ownerId) {
      const response = await get(`/repositories/${repositoryId}`);
      if (response.status === 404 || response.status === 410 || response.status === 451) return null;
      const data = await payload(response);
      const repo = publicRepository(data, ownerId);
      if (repo && repo.repositoryId !== repositoryId) throw githubUnavailable();
      return repo && { ...repo, ownerLogin: identity(data.owner).login };
    },
  };
}

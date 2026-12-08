import { ApiClientError } from "./client.js";

export const PAGE_ERROR_KIND = Object.freeze({
  UNAUTHENTICATED: "unauthenticated",
  FORBIDDEN: "forbidden",
  NOT_FOUND: "not-found",
  NETWORK: "network",
  INVALID_RESPONSE: "invalid-response",
  TEMPORARY: "temporary",
  UNEXPECTED: "unexpected",
});

export const PAGE_ERROR_PRESETS = Object.freeze({
  [PAGE_ERROR_KIND.UNAUTHENTICATED]: {
    status: "401",
    title: "로그인이 필요합니다",
    description: "이 화면을 보려면 로그인해 주세요.",
    icon: "/ic-alert-circle.svg",
  },
  [PAGE_ERROR_KIND.FORBIDDEN]: {
    status: "403",
    title: "접근 권한이 없습니다",
    description: "현재 계정으로는 이 화면을 열 수 없습니다.",
    icon: "/ic-alert-circle.svg",
  },
  [PAGE_ERROR_KIND.NOT_FOUND]: {
    status: "404",
    title: "페이지를 찾을 수 없습니다",
    description: "주소를 확인하거나 프로젝트 목록에서 원하는 프로젝트를 찾아보세요.",
    icon: "/error-file-question.svg",
  },
  [PAGE_ERROR_KIND.NETWORK]: {
    status: "연결 오류",
    title: "서버에 연결할 수 없습니다",
    description: "네트워크 연결을 확인한 뒤 다시 시도해 주세요.",
    icon: "/ic-alert-circle.svg",
  },
  [PAGE_ERROR_KIND.INVALID_RESPONSE]: {
    status: "응답 오류",
    title: "서버 응답을 확인할 수 없습니다",
    description: "잠시 후 다시 시도해 주세요.",
    icon: "/ic-alert-circle.svg",
  },
  [PAGE_ERROR_KIND.TEMPORARY]: {
    status: "503",
    title: "일시적인 오류가 발생했습니다",
    description: "잠시 후 다시 시도해 주세요.",
    icon: "/ic-alert-circle.svg",
  },
  [PAGE_ERROR_KIND.UNEXPECTED]: {
    status: "오류",
    title: "요청을 처리할 수 없습니다",
    description: "요청 내용을 확인하거나 이전 화면으로 돌아가 주세요.",
    icon: "/ic-alert-circle.svg",
  },
});

const NOT_FOUND_CODES = new Set([
  "APPLICATION_NOT_FOUND",
  "INVALID_PROJECT_ID",
  "NOT_FOUND",
  "PROJECT_NOT_FOUND",
  "USER_NOT_FOUND",
]);

export function classifyPageError(error) {
  if (!(error instanceof ApiClientError)) return PAGE_ERROR_KIND.UNEXPECTED;
  if (error.code === "UNAUTHENTICATED") return PAGE_ERROR_KIND.UNAUTHENTICATED;
  if (error.status === 403 || error.code === "FORBIDDEN") return PAGE_ERROR_KIND.FORBIDDEN;
  if (error.status === 404 || NOT_FOUND_CODES.has(error.code)) return PAGE_ERROR_KIND.NOT_FOUND;
  if (error.code === "INVALID_RESPONSE") return PAGE_ERROR_KIND.INVALID_RESPONSE;
  if (error.status === 0 || error.code === "NETWORK_ERROR") return PAGE_ERROR_KIND.NETWORK;
  if (error.status >= 500 || error.code === "SERVICE_UNAVAILABLE") {
    return PAGE_ERROR_KIND.TEMPORARY;
  }
  return PAGE_ERROR_KIND.UNEXPECTED;
}

export function pageErrorStatus(error, kind = classifyPageError(error)) {
  if (kind === PAGE_ERROR_KIND.UNAUTHENTICATED) return "401";
  if (kind === PAGE_ERROR_KIND.FORBIDDEN) return "403";
  if (kind === PAGE_ERROR_KIND.NOT_FOUND) return "404";
  if (kind === PAGE_ERROR_KIND.NETWORK) return PAGE_ERROR_PRESETS[kind].status;
  if (kind === PAGE_ERROR_KIND.INVALID_RESPONSE) return PAGE_ERROR_PRESETS[kind].status;
  if (error instanceof ApiClientError && error.status >= 500 && error.status <= 599) {
    return String(error.status);
  }
  if (error instanceof ApiClientError && error.status >= 400 && error.status <= 499) {
    return String(error.status);
  }
  return PAGE_ERROR_PRESETS[kind]?.status ?? PAGE_ERROR_PRESETS[PAGE_ERROR_KIND.UNEXPECTED].status;
}

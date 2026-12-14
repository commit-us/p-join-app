import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { getPublicProject } from "../../../features/projects/public-project";
import Page from "./page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), notFound: vi.fn() }));
vi.mock("../../../features/projects/public-project", () => ({ getPublicProject: vi.fn() }));
vi.mock("../../../components/auth-session", () => ({
  useAuthSession: () => ({ status: "authenticated", user: { userId: "applicant" } }),
}));
vi.mock("./_components/ProjectLinkCopy", () => ({ default: () => null }));
vi.mock("./_components/ProjectReactionState", () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test.each([null, "2099-12-31"])("blocks applications after immediate closure with deadline %s", async (recruitmentEndAt) => {
  const id = "01234567-89ab-4cde-8fab-0123456789ab";
  getPublicProject.mockResolvedValueOnce({
    id,
    title: "프로젝트",
    description: "프로젝트 소개입니다.",
    owner: { userId: "owner", nickname: "모집자" },
    lifecycleStatus: "active",
    recruitmentEndAt,
    recruitmentClosedAt: "2026-12-11T03:00:00.000Z",
    techStacks: [],
    currentRecruitmentCount: 1,
    recruitmentTarget: 3,
    likeCount: 0,
  });

  const page = await Page({ params: Promise.resolve({ id }) });
  const { container } = render(<QueryClientProvider client={new QueryClient()}>{page}</QueryClientProvider>);

  expect(screen.getByText("모집 마감", { exact: true })).toBeTruthy();
  const apply = screen.getByRole("button", { name: "모집이 마감됐어요" });
  expect(apply.disabled).toBe(true);
  fireEvent.click(apply);
  expect(container.querySelector("dialog")).toBeNull();
});

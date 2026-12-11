import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import MyProjects from "./MyProjects";
import { getProjectOverview, participatingProjectsQuery } from "./project-api";

const projectId = "00000000-0000-4000-8000-000000000001";
const project = {
  title: "테스트 프로젝트",
  description: "프로젝트 설명",
  lifecycleStatus: "active",
  recruitmentEndAt: null,
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(`projectId=${projectId}`),
}));
vi.mock("../../components/auth-session", () => ({ useAuthSession: () => ({ user: { id: "viewer" } }) }));
vi.mock("./project-api", async (importOriginal) => ({
  ...await importOriginal(),
  getProjectOverview: vi.fn(),
  participatingProjectsQuery: vi.fn(),
}));

afterEach(cleanup);

function mount(node) {
  participatingProjectsQuery.mockReturnValue({
    queryKey: ["participating-projects", "viewer"],
    queryFn: async () => ({ items: [{ ...project, projectId }], nextCursor: null }),
    initialPageParam: null,
    getNextPageParam: () => undefined,
  });
  render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);
}

test.each([true, false])("S08 shows management links only for an owner (%s)", async (isOwner) => {
  getProjectOverview.mockResolvedValue({
    ...project, id: projectId, createdAt: "2026-12-01T00:00:00Z", techStacks: [], isOwner,
  });
  mount(<MyProjects />);
  await screen.findByRole("heading", { name: project.title });
  expect(participatingProjectsQuery).toHaveBeenCalledWith("viewer", { includeOwned: true });
  for (const name of ["프로젝트 설정", "지원자 관리", "모집 설정"]) {
    expect(Boolean(screen.queryByRole("link", { name }))).toBe(isOwner);
  }
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import PublicProjectDetail from "./PublicProjectDetail";
import { getProject } from "./project-api";

vi.mock("./project-api", () => ({ getProject: vi.fn() }));

test("shows the project owner's public GitHub links in selection order", async () => {
  getProject.mockResolvedValue({
    title: "공개 프로젝트",
    owner: {
      nickname: "민지",
      githubUrl: "https://github.com/minji",
      featuredRepositories: [
        { name: "Beta", url: "https://github.com/minji/beta" },
        { name: "Alpha", url: "https://github.com/minji/alpha" },
      ],
    },
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PublicProjectDetail id="project-1" />
    </QueryClientProvider>,
  );

  const profile = await screen.findByRole("region", { name: "소유자 프로필" });
  expect(within(profile).getByRole("link", { name: "GitHub 프로필 열기" }).getAttribute("href"))
    .toBe("https://github.com/minji");
  expect(within(within(profile).getByRole("list")).getAllByRole("link").map((link) => link.textContent))
    .toEqual(["Beta", "Alpha"]);
});

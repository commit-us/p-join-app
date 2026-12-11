import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import QueryProvider from "../../providers/QueryProvider";
import GitHubSettings from "./github-settings";

const github = vi.hoisted(() => ({
  getGitHubSettings: vi.fn(),
  getGitHubRepositories: vi.fn(),
  saveGitHubSelection: vi.fn(),
}));

vi.mock("../../lib/profile/github", () => github);

beforeEach(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value() { this.open = true; } },
    close: { configurable: true, value() { this.open = false; } },
  });
});

afterEach(() => {
  cleanup();
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
  window.sessionStorage.clear();
  vi.resetAllMocks();
});

test("selects across pages, enforces three projects, and saves the displayed order", async () => {
  const user = userEvent.setup();
  github.getGitHubSettings.mockResolvedValue({ connected: true, connectionId: "connection-a", login: "octocat", selections: [] });
  const repositories = ["Alpha", "Beta", "Gamma", "Delta"].map((name, index) => ({
    repositoryId: String(index + 1), name,
  }));
  github.getGitHubRepositories
    .mockResolvedValueOnce({ repositories: repositories.slice(0, 2), nextPage: 2 })
    .mockResolvedValueOnce({ repositories: repositories.slice(2), nextPage: null });
  github.saveGitHubSelection.mockResolvedValue({
    connected: true, connectionId: "connection-a", login: "octocat", selections: [repositories[2], repositories[0], repositories[1]],
  });

  render(<QueryProvider><GitHubSettings userId="user-a" /></QueryProvider>);
  await user.click(await screen.findByRole("button", { name: "저장소 선택" }));
  await user.click(await screen.findByRole("checkbox", { name: "Alpha" }));
  await user.click(screen.getByRole("checkbox", { name: "Beta" }));
  await user.click(screen.getByRole("button", { name: "저장소 더 보기" }));
  await user.click(await screen.findByRole("checkbox", { name: "Gamma" }));
  expect(screen.getByRole("checkbox", { name: "Delta" }).disabled).toBe(true);
  expect(screen.getByRole("dialog", { name: "공개 저장소 선택" })).toBeTruthy();
  expect(screen.getByText("3 / 3개 선택")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "선택 완료" }));
  await user.click(screen.getByRole("button", { name: "Gamma 위로 이동" }));
  await user.click(screen.getByRole("button", { name: "Gamma 위로 이동" }));
  await user.click(screen.getByRole("button", { name: "대표 프로젝트 저장" }));

  expect(await screen.findByText("대표 프로젝트를 저장했습니다.")).toBeTruthy();
  expect(github.saveGitHubSelection).toHaveBeenCalledWith(["3", "1", "2"]);
});

test("restores the current user's ordered draft after an unauthenticated save and remount", async () => {
  const user = userEvent.setup();
  const settings = { connected: true, connectionId: "connection-a", login: "octocat", selections: [] };
  github.getGitHubSettings.mockResolvedValue(settings);
  github.getGitHubRepositories.mockResolvedValue({
    repositories: [{ repositoryId: "1", name: "Alpha" }, { repositoryId: "2", name: "Beta" }], nextPage: null,
  });
  github.saveGitHubSelection.mockRejectedValueOnce(Object.assign(new Error("로그인이 필요합니다."), {
    code: "UNAUTHENTICATED",
  })).mockResolvedValueOnce(settings);

  function mount(userId) {
    return render(<QueryProvider><GitHubSettings userId={userId} /></QueryProvider>);
  }

  const first = mount("user-a");
  await user.click(await screen.findByRole("button", { name: "저장소 선택" }));
  await user.click(await screen.findByRole("checkbox", { name: "Beta" }));
  await user.click(screen.getByRole("checkbox", { name: "Alpha" }));
  await user.click(screen.getByRole("button", { name: "선택 완료" }));
  await user.click(screen.getByRole("button", { name: "대표 프로젝트 저장" }));
  await screen.findByText("로그인이 필요합니다.");
  first.unmount();

  const other = mount("user-b");
  expect((await screen.findByRole("button", { name: "대표 프로젝트 저장" })).disabled).toBe(true);
  other.unmount();

  mount("user-a");
  await screen.findByRole("button", { name: "Beta 아래로 이동" });
  expect(github.saveGitHubSelection).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "대표 프로젝트 저장" }));
  await screen.findByText("대표 프로젝트를 저장했습니다.");
  expect(github.saveGitHubSelection).toHaveBeenLastCalledWith(["2", "1"]);
});

test("closing the repository dialog discards tentative changes", async () => {
  const user = userEvent.setup();
  const repo = { repositoryId: "1", name: "Alpha", url: "https://github.com/octocat/Alpha" };
  github.getGitHubSettings.mockResolvedValue({
    connected: true, connectionId: "connection-a", login: "octocat", selections: [repo],
  });
  github.getGitHubRepositories.mockResolvedValue({ repositories: [repo], nextPage: null });

  render(<QueryProvider><GitHubSettings userId="user-a" /></QueryProvider>);
  const link = await screen.findByRole("link", { name: "Alpha" });
  expect(link.getAttribute("href")).toBe("https://github.com/octocat/Alpha");
  expect(link.getAttribute("target")).toBe("_blank");
  await user.click(await screen.findByRole("button", { name: "저장소 선택" }));
  await user.click(await screen.findByRole("checkbox", { name: "Alpha" }));
  await user.click(screen.getByRole("button", { name: "취소" }));

  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: "Alpha 선택 해제" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "대표 프로젝트 저장" }).disabled).toBe(true);
});

test("drags a repository to a new position and saves that order", async () => {
  const user = userEvent.setup();
  const selections = [{ repositoryId: "1", name: "Alpha" }, { repositoryId: "2", name: "Beta" }];
  const settings = { connected: true, connectionId: "connection-a", login: "octocat", selections };
  github.getGitHubSettings.mockResolvedValue(settings);
  github.saveGitHubSelection.mockResolvedValue({ ...settings, selections: [...selections].reverse() });

  render(<QueryProvider><GitHubSettings userId="user-a" /></QueryProvider>);
  const list = await screen.findByRole("list", { name: "대표 프로젝트 표시 순서" });
  const [alpha, beta] = within(list).getAllByRole("listitem");
  const dataTransfer = { setData: vi.fn() };
  fireEvent.dragStart(beta, { dataTransfer });
  fireEvent.dragOver(alpha, { dataTransfer });
  fireEvent.drop(alpha, { dataTransfer });

  expect(within(list).getAllByRole("listitem")[0].textContent).toContain("Beta");
  await user.click(screen.getByRole("button", { name: "대표 프로젝트 저장" }));
  expect(github.saveGitHubSelection).toHaveBeenCalledWith(["2", "1"]);
});

test("reconciles restored selections against the server before saving", async () => {
  const user = userEvent.setup();
  const alpha = { repositoryId: "1", name: "Alpha" };
  const beta = { repositoryId: "2", name: "Beta" };
  const settings = {
    connected: true, connectionId: "connection-a", login: "octocat",
    selections: [{ ...alpha, unavailable: true }, beta],
  };
  window.sessionStorage.setItem("pjoin:github-featured-draft:user-a", JSON.stringify({
    connectionId: "connection-a", selections: [beta, alpha],
  }));
  github.getGitHubSettings.mockResolvedValue(settings);
  github.saveGitHubSelection.mockResolvedValue({ ...settings, selections: [beta] });

  render(<QueryProvider><GitHubSettings userId="user-a" /></QueryProvider>);
  expect(await screen.findByText("Alpha · 사용할 수 없는 저장소")).toBeTruthy();
  const selected = screen.getByRole("list", { name: "대표 프로젝트 표시 순서" });
  expect(within(selected).getAllByRole("listitem")).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "대표 프로젝트 저장" }));
  expect(github.saveGitHubSelection).toHaveBeenCalledWith(["2"]);
});

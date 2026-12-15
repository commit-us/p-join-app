import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ApplyDialog from "./ApplyDialog";
import { projectMyStateQueryKey } from "../../../../lib/api/projects";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../../../../components/auth-session", () => ({
  useAuthSession: () => ({ status: "authenticated", user: { userId: "applicant" } }),
}));

const project = {
  projectId: "project",
  projectTitle: "프로젝트",
  ownerId: "owner",
};

beforeEach(() => {
  const dialog = HTMLDialogElement.prototype;
  Object.defineProperties(dialog, {
    showModal: { configurable: true, value() { this.open = true; } },
    close: { configurable: true, value() { this.open = false; } },
  });
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
});

function renderDialog() {
  const client = new QueryClient();
  client.setQueryData(projectMyStateQueryKey("applicant", project.projectId), {
    isLiked: false,
    isBookmarked: false,
    myApplication: null,
  });
  return render(<QueryClientProvider client={client}><ApplyDialog {...project} /></QueryClientProvider>);
}

test("mounts the application form on first open and preserves the draft on reopen", () => {
  const { container } = renderDialog();
  const openButton = screen.getByRole("button", { name: "지원하기" });
  expect(container.querySelector("dialog")).toBeNull();

  fireEvent.click(openButton);
  const comment = screen.getByRole("textbox", { name: "지원 코멘트" });
  const consent = screen.getByRole("checkbox", { name: "개인정보 수집·이용에 동의합니다." });
  fireEvent.change(comment, { target: { value: "함께 만들고 싶습니다." } });
  fireEvent.click(consent);

  fireEvent.click(screen.getByRole("button", { name: "닫기" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(openButton);

  expect(screen.getByRole("textbox").value).toBe("함께 만들고 싶습니다.");
  expect(screen.getByRole("checkbox").checked).toBe(true);
});

test("mounts and opens the form after returning from login", async () => {
  window.history.replaceState(null, "", "/project/project?apply=1");
  renderDialog();

  expect(await screen.findByRole("dialog", { name: "프로젝트 지원하기" })).toBeTruthy();
  expect(window.location.search).toBe("");
});

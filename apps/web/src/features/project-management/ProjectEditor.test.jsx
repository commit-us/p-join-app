import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ProjectEditor from "./ProjectEditor";
import { saveProject } from "./project-api";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("../../components/auth-session", () => ({ useAuthSession: () => ({ user: { id: "owner" } }) }));
vi.mock("../../components/toast/ToastProvider", () => ({ useToast: () => vi.fn() }));
vi.mock("./project-api", async (importOriginal) => ({ ...await importOriginal(), saveProject: vi.fn() }));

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
});

test("S09 fixes recruitment start to today and saves a selected end date separately from immediate closure", async () => {
  const project = { id: "project-1", title: "테스트 프로젝트", lifecycleStatus: "active", description: "테스트 프로젝트의 상세 설명입니다." };
  saveProject.mockImplementation(async (_id, fields) => ({ ...project, ...fields }));
  render(<QueryClientProvider client={new QueryClient()}><ProjectEditor project={project} /></QueryClientProvider>);

  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" }).format(new Date());
  const start = screen.getByRole("textbox", { name: "모집 시작일" });
  expect(start.disabled).toBe(true);
  expect(start.value).toBe(`${today.replaceAll("-", ". ")}. (오늘)`);

  const end = screen.getByLabelText("모집 마감일");
  expect(end.disabled).toBe(false);
  fireEvent.change(end, { target: { value: "2099-12-31" } });
  fireEvent.click(screen.getByRole("button", { name: "변경사항 저장" }));
  await waitFor(() => expect(saveProject).toHaveBeenLastCalledWith(project.id, { recruitmentEndAt: "2099-12-31" }));

  await screen.findByRole("dialog", { name: "저장되었습니다" });
  fireEvent.click(screen.getByRole("button", { name: "확인" }));

  const close = screen.getByRole("button", { name: "지금 마감하기" });
  await waitFor(() => expect(close.disabled).toBe(false));
  const target = screen.getByRole("textbox", { name: "모집 예정 인원" });
  expect(target.disabled).toBe(false);
  fireEvent.change(target, { target: { value: "6" } });
  fireEvent.click(close);
  const previousDay = new Date(today);
  previousDay.setUTCDate(previousDay.getUTCDate() - 1);
  await waitFor(() => expect(saveProject).toHaveBeenLastCalledWith(project.id, {
    recruitmentEndAt: previousDay.toISOString().slice(0, 10),
  }));
  await waitFor(() => expect(target.disabled).toBe(true));
  expect(target.value).toBe("");
  expect(screen.getByText("모집 마감 후에는 인원을 수정할 수 없습니다.")).toBeTruthy();
});

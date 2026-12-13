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
  saveProject.mockImplementation(async (_id, fields) => ({
    ...project,
    ...(fields.closeRecruitment
      ? { recruitmentEndAt: "2099-12-31", recruitmentClosedAt: new Date().toISOString() }
      : fields),
  }));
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
  await waitFor(() => expect(saveProject).toHaveBeenLastCalledWith(project.id, { closeRecruitment: true }));
  await screen.findByText(`실제 마감일 ${today.replaceAll("-", ". ")}.`);
  expect(end.value).toBe("2099-12-31");
  expect(close.disabled).toBe(true);
  expect(target.disabled).toBe(true);
  expect(target.value).toBe("");
  expect(screen.getByText("모집 마감 후에는 인원을 수정할 수 없습니다.")).toBeTruthy();
});

test("S09 locks recruitment target when refreshed project data reports closure", () => {
  const project = {
    id: "project-refreshed",
    title: "테스트 프로젝트",
    description: "테스트 프로젝트의 상세 설명입니다.",
    lifecycleStatus: "active",
    recruitmentEndAt: "2099-12-31",
    recruitmentTarget: 5,
  };
  const client = new QueryClient();
  const editor = (value) => <QueryClientProvider client={client}><ProjectEditor project={value} /></QueryClientProvider>;
  const { rerender } = render(editor(project));
  const target = screen.getByRole("textbox", { name: "모집 예정 인원" });
  expect(target.disabled).toBe(false);
  fireEvent.change(target, { target: { value: "7" } });

  rerender(editor({ ...project, recruitmentClosedAt: new Date().toISOString(), recruitmentTarget: 6 }));

  expect(target.disabled).toBe(true);
  expect(target.value).toBe("6");
  expect(screen.getByRole("button", { name: "변경사항 저장" }).disabled).toBe(true);
});


test("S07 allows an omitted target or at least two recruits", () => {
  render(<QueryClientProvider client={new QueryClient()}><ProjectEditor /></QueryClientProvider>);
  fireEvent.change(screen.getByRole("textbox", { name: "프로젝트 제목" }), { target: { value: "테스트 프로젝트" } });
  fireEvent.change(screen.getByRole("textbox", { name: "상세 설명" }), { target: { value: "테스트 프로젝트의 상세 설명입니다." } });
  const target = screen.getByRole("textbox", { name: "모집 예정 인원" });
  const create = screen.getByRole("button", { name: "프로젝트 만들기" });
  expect(create.disabled).toBe(false);
  for (const value of ["0", "1"]) {
    fireEvent.change(target, { target: { value } });
    expect(create.disabled).toBe(true);
    expect(screen.getByText("모집 예정 인원은 2명 이상의 정수로 입력해 주세요.")).toBeTruthy();
  }
  fireEvent.change(target, { target: { value: "2" } });
  expect(create.disabled).toBe(false);
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Link from "next/link";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { meBookmarksQueryKey } from "../../lib/api/bookmark-cache";
import { meApplicationsQueryKey, meParticipatingProjectsQueryKey, projectListQueryKey } from "../../lib/api/project-list-query-keys";
import ProjectEditor from "./ProjectEditor";
import { deleteProject, MY_PROJECTS_PATH, myProjectPath, saveProject } from "./project-api";

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
const projectListKeys = [
  projectListQueryKey({ status: "unauthenticated", userId: null }, {
    q: "", sort: "createdAt_desc", recruitmentStatus: "all",
  }, []),
  projectListQueryKey({ status: "authenticated", userId: "owner" }, {
    q: "프로젝트", sort: "likeCount_desc", recruitmentStatus: "open",
  }, []),
];
const dashboardListKeys = [
  meParticipatingProjectsQueryKey("owner"),
  meApplicationsQueryKey("owner"),
  meBookmarksQueryKey("owner"),
];

function createClientWithLists() {
  const client = new QueryClient();
  for (const key of [...projectListKeys, ...dashboardListKeys]) {
    client.setQueryData(key, { pages: [], pageParams: [] });
  }
  return client;
}

function expectListInvalidation(client, dashboardInvalidated) {
  for (const key of projectListKeys) {
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  }
  for (const key of dashboardListKeys) {
    expect(client.getQueryState(key)?.isInvalidated).toBe(dashboardInvalidated);
  }
}

test("4/5 to 4/3 rejection shows the capacity popup and keeps the entered draft", async () => {
  saveProject.mockReset();
  saveProject.mockRejectedValue(Object.assign(new Error("현재 참여 인원보다 모집인원은 적을 수 없습니다."), {
    code: "RECRUITMENT_TARGET_BELOW_MEMBER_COUNT", status: 409,
  }));
  const project = { id: "capacity-project", title: "인원 검증 프로젝트", description: "모집 정원을 검증하는 프로젝트입니다.",
    lifecycleStatus: "active", recruitmentTarget: 5, memberCount: 4 };
  render(<QueryClientProvider client={new QueryClient()}><ProjectEditor project={project} /></QueryClientProvider>);
  const target = screen.getByRole("textbox", { name: "모집 예정 인원" });
  fireEvent.change(target, { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "변경사항 저장" }));
  const dialog = await screen.findByRole("dialog", { name: "모집인원 변경 불가" });
  expect(dialog.textContent).toContain("현재 참여 인원보다 모집인원은 적을 수 없습니다.");
  expect(saveProject).toHaveBeenCalledWith(project.id, expect.objectContaining({ recruitmentTarget: 3 }));
  fireEvent.click(screen.getByRole("button", { name: "확인" }));
  expect(target.value).toBe("3");
  expect(replace).not.toHaveBeenCalled();
});

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

test("discarding project edits returns to the participating-project screen with the same project selected", async () => {
  const project = { id: "discard-project", title: "폐기 경로 프로젝트", lifecycleStatus: "active",
    description: "변경사항 폐기 경로를 확인하는 프로젝트입니다." };
  window.sessionStorage.removeItem(`pjoin:project-draft:owner:${project.id}`);
  render(<QueryClientProvider client={new QueryClient()}>
    <Link href="/">메인으로 이동 테스트</Link>
    <ProjectEditor project={project} />
  </QueryClientProvider>);
  fireEvent.change(screen.getByLabelText("프로젝트 제목"), { target: { value: "수정한 프로젝트 제목" } });
  fireEvent.click(screen.getByRole("link", { name: "메인으로 이동 테스트" }));
  fireEvent.click(await screen.findByRole("button", { name: "변경사항 폐기" }));
  expect(replace).toHaveBeenCalledWith(myProjectPath(project.id));
  expect(replace).not.toHaveBeenCalledWith("/");
  expect(window.sessionStorage.getItem(`pjoin:project-draft:owner:${project.id}`)).toBeNull();
});

test("settings offer two optional collaboration slots and omit unused slots from saving", async () => {
  const project = { id: "optional-links-project", title: "선택 링크 프로젝트", lifecycleStatus: "active",
    description: "협업 링크 선택 입력을 확인하는 프로젝트입니다.", collaborationLinks: [] };
  window.sessionStorage.removeItem(`pjoin:project-draft:owner:${project.id}`);
  saveProject.mockReset();
  saveProject.mockImplementation(async (_id, fields) => ({ ...project, ...fields }));
  render(<QueryClientProvider client={new QueryClient()}><ProjectEditor project={project} /></QueryClientProvider>);
  const names = screen.getAllByRole("textbox", { name: "링크 이름" });
  const urls = screen.getAllByRole("textbox", { name: "링크 주소" });
  expect(names).toHaveLength(2);
  expect(urls).toHaveLength(2);
  expect(names.every(input => !input.required)).toBe(true);
  expect(urls.every(input => !input.required)).toBe(true);
  fireEvent.change(names[0], { target: { value: "문서" } });
  expect(urls[0].required).toBe(true);
  fireEvent.change(urls[0], { target: { value: "https://example.com/docs" } });
  fireEvent.click(screen.getByRole("button", { name: "변경사항 저장" }));
  await waitFor(() => expect(saveProject).toHaveBeenCalledWith(project.id,
    expect.objectContaining({ collaborationLinks: [{ title: "문서", url: "https://example.com/docs" }] })));
});
vi.mock("../../components/auth-session", () => ({ useAuthSession: () => ({ user: { id: "owner" } }) }));
vi.mock("../../components/toast/ToastProvider", () => ({ useToast: () => vi.fn() }));
vi.mock("./project-api", async (importOriginal) => ({
  ...await importOriginal(),
  deleteProject: vi.fn(),
  saveProject: vi.fn(),
}));

beforeEach(() => {
  replace.mockClear();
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

test("S09 previews formatted Markdown and saves the original source", async () => {
  const project = {
    id: "project-markdown",
    title: "마크다운 프로젝트",
    description: "테스트 프로젝트의 상세 설명입니다.",
    lifecycleStatus: "active",
  };
  const description = "# 함께 만들어요\n\n- **첫 번째 작업**\n\n[외부 링크](https://example.com)\n\n[위험 링크](javascript:alert%281%29)\n\n<script>alert(1)</script>";
  saveProject.mockImplementation(async (_id, fields) => ({ ...project, ...fields }));
  render(<QueryClientProvider client={new QueryClient()}><ProjectEditor project={project} /></QueryClientProvider>);

  fireEvent.change(screen.getByRole("textbox", { name: "상세 설명" }), { target: { value: description } });
  screen.getByText("마크다운 미리보기").closest("details").open = true;

  expect(screen.getByRole("heading", { name: "함께 만들어요" })).toBeTruthy();
  expect(screen.getByRole("listitem").querySelector("strong")?.textContent).toBe("첫 번째 작업");
  expect(screen.getByRole("link", { name: "외부 링크" }).getAttribute("href")).toBe("https://example.com");
  expect(screen.getByText("위험 링크").getAttribute("href")).toBeNull();
  expect(screen.queryByText("alert(1)")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "변경사항 저장" }));
  await waitFor(() => expect(saveProject).toHaveBeenLastCalledWith(project.id, { description }));
  await screen.findByRole("dialog", { name: "저장되었습니다" });
  expect(replace).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "확인" }));
  expect(replace).toHaveBeenCalledWith(myProjectPath(project.id));
});

test("S07 creates a project with recruitment dates, project dates, and a collaboration link", async () => {
  window.sessionStorage.removeItem("pjoin:project-draft:owner:new");
  saveProject.mockImplementation(async (_id, fields) => ({ id: "created-project", ...fields }));
  const client = createClientWithLists();
  render(<QueryClientProvider client={client}><ProjectEditor /></QueryClientProvider>);

  const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  expect(screen.getByRole("textbox", { name: "모집 시작일" }).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "지금 마감하기" })).toBeNull();
  change("프로젝트 제목", "테스트 프로젝트");
  change("상세 설명", "**테스트 프로젝트의 상세 설명입니다.**");
  change("모집 마감일", "2099-01-31");
  change("모집 예정 인원", "3");
  change("프로젝트 시작일", "2099-02-01");
  change("프로젝트 마감일", "2099-01-31");

  const create = screen.getByRole("button", { name: "프로젝트 만들기" });
  expect(create.disabled).toBe(true);
  change("프로젝트 마감일", "2099-03-01");
  fireEvent.click(screen.getByRole("button", { name: "+ 링크 추가" }));
  change("링크 이름", "협업 문서");
  change("링크 주소", "https://example.com/docs");
  fireEvent.click(create);

  await waitFor(() => expect(saveProject).toHaveBeenLastCalledWith(undefined, {
    title: "테스트 프로젝트",
    description: "**테스트 프로젝트의 상세 설명입니다.**",
    techStackIds: [],
    recruitmentEndAt: "2099-01-31",
    recruitmentTarget: 3,
    projectStartAt: "2099-02-01",
    projectEndAt: "2099-03-01",
    collaborationLinks: [{ title: "협업 문서", url: "https://example.com/docs" }],
  }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith(myProjectPath("created-project")));
  expectListInvalidation(client, false);
});

test.each([
  { label: "프로젝트 제목", value: "수정한 프로젝트", fields: { title: "수정한 프로젝트" }, response: {} },
  {
    label: "모집 예정 인원",
    value: "3",
    fields: { recruitmentTarget: 3 },
    response: { recruitmentClosedAt: "2026-12-15T03:00:00.000Z" },
  },
])("S09 invalidates S01 and S06 after updating $label", async ({ label, value, fields, response }) => {
  const project = {
    id: "update-project",
    title: "수정할 프로젝트",
    description: "수정할 프로젝트의 상세 설명입니다.",
    lifecycleStatus: "active",
    recruitmentTarget: 5,
    memberCount: 3,
  };
  saveProject.mockImplementation(async (_id, payload) => ({ ...project, ...payload, ...response }));
  const client = createClientWithLists();
  render(<QueryClientProvider client={client}><ProjectEditor project={project} /></QueryClientProvider>);

  fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "변경사항 저장" }));
  await screen.findByRole("dialog", { name: "저장되었습니다" });

  expect(saveProject).toHaveBeenLastCalledWith(project.id, expect.objectContaining(fields));
  expectListInvalidation(client, true);
});

test("S09 invalidates S01 and S06 after deleting a project", async () => {
  const project = {
    id: "delete-project",
    title: "삭제할 프로젝트",
    description: "삭제할 프로젝트의 상세 설명입니다.",
    lifecycleStatus: "active",
  };
  deleteProject.mockResolvedValue(undefined);
  const client = createClientWithLists();
  render(<QueryClientProvider client={client}><ProjectEditor project={project} /></QueryClientProvider>);

  fireEvent.click(screen.getByRole("button", { name: "프로젝트 삭제" }));
  const dialog = await screen.findByRole("dialog", { name: "프로젝트를 삭제할까요?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "프로젝트 삭제" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith(MY_PROJECTS_PATH));

  expect(deleteProject).toHaveBeenLastCalledWith(project.id);
  expectListInvalidation(client, true);
});

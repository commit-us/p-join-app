"use client";

import { useRef, useState } from "react";
import ConfirmDialog from "../../../components/overlay/ConfirmDialog";
import Dialog from "../../../components/overlay/Dialog";
import Popover from "../../../components/overlay/Popover";
import { useToast } from "../../../components/toast/ToastProvider";
import styles from "./OverlayPreview.module.css";

function ConfirmationPreview() {
  const [open, setOpen] = useState(false);
  const [failNext, setFailNext] = useState(false);
  const [result, setResult] = useState("");
  const [hasBody, setHasBody] = useState(true);

  function openConfirmation(shouldFail, includeBody = true) {
    setResult("");
    setFailNext(shouldFail);
    setHasBody(includeBody);
    setOpen(true);
  }

  async function confirmCancellation() {
    await new Promise((resolve) => window.setTimeout(resolve, 800));
    if (failNext) {
      setFailNext(false);
      throw new Error("목 요청 실패");
    }

    setResult("지원 취소를 확인했습니다.");
  }

  return (
    <>
      <div className={styles.actions}>
        <button className={styles.button} type="button" onClick={() => openConfirmation(false)}>
          확인 모달 열기
        </button>
        <button className={styles.button} type="button" onClick={() => openConfirmation(true)}>
          실패 후 재시도해 보기
        </button>
        <button className={styles.button} type="button" onClick={() => openConfirmation(false, false)}>
          본문 없는 확인 모달 열기
        </button>
      </div>
      {result && <p className={styles.result} role="status">{result}</p>}

      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="지원을 취소하시겠습니까?"
        description="선택한 프로젝트의 검토 대기 중인 지원을 취소합니다."
        confirmLabel="지원 취소"
        onConfirm={confirmCancellation}
        width={440}
        destructive
      >
        {hasBody ? <p className={styles.summary}>팀 협업 플랫폼 · 검토 대기</p> : null}
      </ConfirmDialog>
    </>
  );
}

function SchedulePreview() {
  const showToast = useToast();
  const titleRef = useRef(null);
  const dateRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [date, setDate] = useState("");
  const [draftDate, setDraftDate] = useState("");

  function openDateDialog() {
    setDraftDate(date);
    setDateOpen(true);
  }

  function selectDate(event) {
    event.preventDefault();
    setDate(draftDate);
    setDateOpen(false);
  }

  function saveSchedule(event) {
    event.preventDefault();
    setOpen(false);
    showToast("일정을 저장했습니다.");
  }

  return (
    <>
      <button className={styles.button} type="button" onClick={() => setOpen(true)}>
        일정 입력 모달 열기
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="위클리 일정 등록"
        description="일정 이름을 입력하고 날짜 선택 모달을 열어 보세요."
        initialFocusRef={titleRef}
        width={520}
        footer={(
          <div className={`${styles.actions} ${styles.footerActions}`}>
            <button className={styles.button} type="button" onClick={() => setOpen(false)}>취소</button>
            <button className={styles.primary} type="submit" form="preview-schedule" disabled={!date}>저장</button>
          </div>
        )}
      >
        <form className={styles.fields} id="preview-schedule" onSubmit={saveSchedule}>
          <label className={styles.field}>
            일정 이름
            <input ref={titleRef} name="title" placeholder="예: 팀 정기 회의" required />
          </label>
          <div className={styles.field}>
            <span>날짜</span>
            <button className={styles.button} type="button" onClick={openDateDialog}>
              {date ? `날짜 변경 · ${date}` : "날짜 선택 모달 열기"}
            </button>
          </div>
        </form>

        <Dialog
          open={dateOpen}
          onOpenChange={setDateOpen}
          title="날짜 선택"
          initialFocusRef={dateRef}
          width={360}
          footer={(
            <div className={`${styles.actions} ${styles.footerActions}`}>
              <button className={styles.button} type="button" onClick={() => setDateOpen(false)}>취소</button>
              <button className={styles.primary} type="submit" form="preview-date">선택</button>
            </div>
          )}
        >
          <form className={styles.fields} id="preview-date" onSubmit={selectDate}>
            <label className={styles.field}>
              일정 날짜
              <input
                ref={dateRef}
                type="date"
                required
                value={draftDate}
                onChange={(event) => setDraftDate(event.target.value)}
              />
            </label>
          </form>
        </Dialog>
      </Dialog>
    </>
  );
}

function OptionalSectionsPreview() {
  const [bodylessOpen, setBodylessOpen] = useState(false);
  const [footerlessOpen, setFooterlessOpen] = useState(false);

  return (
    <>
      <div className={styles.actions}>
        <button className={styles.button} type="button" onClick={() => setBodylessOpen(true)}>
          본문 없는 안내 모달 열기
        </button>
        <button className={styles.button} type="button" onClick={() => setFooterlessOpen(true)}>
          푸터 없는 정보 모달 열기
        </button>
      </div>

      <Dialog
        open={bodylessOpen}
        onOpenChange={setBodylessOpen}
        title="저장 완료"
        description="바뀐 내용을 저장했습니다."
        showCloseButton={false}
        width={380}
        footer={(
          <div className={`${styles.actions} ${styles.footerActions}`}>
            <button className={styles.primary} type="button" onClick={() => setBodylessOpen(false)}>확인</button>
          </div>
        )}
      />

      <Dialog open={footerlessOpen} onOpenChange={setFooterlessOpen} title="팀원 정보" width={380}>
        <p className={styles.summary}>김민지 · 프런트엔드</p>
      </Dialog>
    </>
  );
}

function PopoverPreview() {
  const anchorRef = useRef(null);
  const panelTriggerRef = useRef(null);
  const [anchorOpen, setAnchorOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);

  return (
    <>
      <div className={styles.popupList} role="region" aria-label="팝업 위치 확인용 스크롤 영역" tabIndex={0}>
        <button
          ref={anchorRef}
          className={styles.button}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={anchorOpen}
          aria-controls={anchorOpen ? "preview-anchor-popover" : undefined}
          onClick={() => setAnchorOpen((current) => !current)}
        >
          버튼 옆 팝업 열기
        </button>
        <ul>
          {Array.from({ length: 8 }, (_, index) => (
            <li key={index}>예시 프로젝트 {index + 1}</li>
          ))}
        </ul>
      </div>

      <Popover
        open={anchorOpen}
        onOpenChange={setAnchorOpen}
        anchorRef={anchorRef}
        placement="right"
        id="preview-anchor-popover"
        aria-labelledby="preview-anchor-popover-title"
      >
        <div className={styles.popupContent}>
          <h3 id="preview-anchor-popover-title">버튼 기준 팝업</h3>
          <button className={styles.button} type="button" onClick={() => setAnchorOpen(false)}>닫기</button>
        </div>
      </Popover>

      <p>보조 패널을 띄우고 페이지를 스크롤하면 같은 화면 위치에 남습니다.</p>
      <button
        ref={panelTriggerRef}
        className={styles.button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={panelOpen}
        aria-controls={panelOpen ? "preview-viewport-panel" : undefined}
        onClick={() => setPanelOpen((current) => !current)}
      >
        화면 고정 패널 {panelOpen ? "닫기" : "열기"}
      </button>

      <Popover
        open={panelOpen}
        onOpenChange={setPanelOpen}
        anchorRef={panelTriggerRef}
        mode="viewport"
        id="preview-viewport-panel"
        aria-labelledby="preview-viewport-panel-title"
      >
        <div className={styles.popupContent}>
          <h3 id="preview-viewport-panel-title">화면 고정 패널</h3>
          <button className={styles.button} type="button" onClick={() => setPanelOpen(false)}>닫기</button>
        </div>
      </Popover>
    </>
  );
}

export default function OverlayPreview() {
  const showToast = useToast();

  return (
    <main className={styles.page}>
      <header className={styles.heading}>
        <h1>모달·팝업·토스트 미리보기</h1>
        <p>개발 환경에서 예시 데이터로 각 컴포넌트의 동작을 확인할 수 있습니다.</p>
      </header>

      <section className={styles.section} aria-labelledby="confirm-heading">
        <h2 id="confirm-heading">확인 모달</h2>
        <p>확인 버튼의 처리 중 상태와 실패 후 재시도를 확인합니다.</p>
        <ConfirmationPreview />
      </section>

      <section className={styles.section} aria-labelledby="schedule-heading">
        <h2 id="schedule-heading">입력·중첩 모달</h2>
        <p>일정 이름을 입력하고 날짜 선택 모달을 연 뒤 검은 배경을 눌러 보세요. 날짜 선택만 닫히고 일정 이름은 유지됩니다.</p>
        <SchedulePreview />
      </section>

      <section className={styles.section} aria-labelledby="optional-sections-heading">
        <h2 id="optional-sections-heading">본문·푸터 생략</h2>
        <OptionalSectionsPreview />
      </section>

      <section className={styles.section} aria-labelledby="popover-heading">
        <h2 id="popover-heading">팝업·고정 패널</h2>
        <p>버튼 옆 팝업을 열고 아래 목록을 스크롤해 보세요. 버튼이 가려지면 팝업이 닫힙니다.</p>
        <PopoverPreview />
      </section>

      <section className={styles.section} aria-labelledby="toast-heading">
        <h2 id="toast-heading">토스트</h2>
        <p>연속으로 눌러 최신 메시지가 맨 아래에 쌓이는지 확인합니다.</p>
        <div className={styles.actions}>
          <button className={styles.button} type="button" onClick={() => showToast("알림을 삭제했습니다.")}>
            성공 토스트 띄우기
          </button>
          <button
            className={styles.button}
            type="button"
            onClick={() => showToast("알림을 삭제하지 못했습니다.", { tone: "error" })}
          >
            실패 토스트 띄우기
          </button>
        </div>
      </section>
    </main>
  );
}

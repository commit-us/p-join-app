import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import ChatWidget from "../../src/features/chat/chat-widget.js";
import { createPreviewClient } from "./client.js";
import "../../src/styles/variables.css";

function Preview() {
  const [client] = useState(createPreviewClient);
  const [armed, setArmed] = useState(false);
  return <main style={{ fontFamily: "sans-serif", padding: 24, maxWidth: 700, lineHeight: 1.8 }}>
    <small>LOCAL DEVELOPMENT ONLY · 가상 데이터</small>
    <h1>지원 ID별 1:1 채팅 미리보기</h1>
    <p>오른쪽 아래 채팅 버튼을 열어 두 가상 지원 건을 선택하세요.</p>
    <h2>여기서 확인 가능</h2>
    <p>대화 목록, 메시지, 입력, 전송 성공, 실패 후 같은 키로 재시도, 위젯 열기·닫기, 임시 입력 유지, 로컬 안 읽은 수.</p>
    <button onClick={() => { client.failNextSend(); setArmed(true); }}>다음 전송 1회 실패</button>
    {armed && <p role="status">다음 전송이 한 번 실패합니다. 실패 뒤 위젯의 재시도 버튼을 누르세요.</p>}
    <p>읽기 전용: 종료 프로젝트에서 전송을 시도하면 CHAT_READ_ONLY 응답을 모사해 입력이 잠깁니다. 새로고침하면 초기화됩니다.</p>
    <h2>실제 연결이 필요한 기능</h2>
    <p>로그인·권한, Application·지원 당시 공고주 조회, DB 저장·동시성, 사용자 간 읽음 동기화와 Outbox 전달은 검증하지 않습니다.</p>
    <p>모든 데이터는 브라우저 메모리에만 있으며 새로고침하면 사라집니다.</p>
    <ChatWidget client={client} />
  </main>;
}
createRoot(document.getElementById("root")).render(<Preview />);

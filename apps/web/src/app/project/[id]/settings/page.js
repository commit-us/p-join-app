"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { getMembershipSettings, updateMembership } from "../../../../lib/auth/client.js";

export default function Page() {
  const router = useRouter();
  const { id } = useParams();
  const [settings, setSettings] = useState(null);
  const [targetId, setTargetId] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    getMembershipSettings(id).then(({ data }) => setSettings(data)).catch(({ message }) => setError(message));
  }, [id]);

  async function submit(event) {
    event.preventDefault();
    const label = settings.isOwner ? "소유권을 이전할까요?" : "프로젝트에서 나갈까요?";
    if (!window.confirm(label)) return;
    setPending(true);
    setError("");
    try {
      await updateMembership(id, settings.isOwner ? "transfer" : "leave", targetId);
      router.push("/account");
    } catch ({ message }) {
      setError(message);
      setPending(false);
    }
  }

  return <main className="page">
    <h1>멤버 설정</h1>
    {settings && <form onSubmit={submit}>
      {settings.isOwner && <label>
        이전할 멤버
        <select value={targetId} onChange={(event) => setTargetId(event.target.value)} required>
          <option value="">멤버 선택</option>
          {settings.candidates.map(({ id, nickname }) => <option key={id} value={id}>{nickname}</option>)}
        </select>
      </label>}
      {settings.isOwner && settings.candidates.length === 0 && <p>소유권을 이전할 멤버가 없습니다.</p>}
      <button disabled={pending || (settings.isOwner && !targetId)}>
        {settings.isOwner ? "소유권 이전" : "프로젝트 나가기"}
      </button>
    </form>}
    {error && <p role="alert">{error}</p>}
  </main>;
}

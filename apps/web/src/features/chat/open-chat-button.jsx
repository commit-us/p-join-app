"use client";

import { openSupportChat } from "./open-chat.js";

export default function OpenChatButton({ applicationId, inquiryChatId, projectId, participantId, className,
  label = "메시지 보내기", children, onOpen }) {
  return <button type="button" className={className} aria-label={label} title={label}
    onClick={() => {
      if (onOpen) {
        // Close a modal member list before focusing the non-modal chat widget.
        onOpen();
        requestAnimationFrame(() => openSupportChat({ applicationId, inquiryChatId, projectId, participantId }));
      } else openSupportChat({ applicationId, inquiryChatId, projectId, participantId });
    }}>{children ?? label}</button>;
}

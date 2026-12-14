import ConfirmDialog from "../../components/overlay/ConfirmDialog";

export default function CancelApplicationDialog({ project, onClose, onConfirm }) {
  if (!project) return null;

  return (
    <ConfirmDialog
      open
      title="지원 취소 확인"
      description={`${project.title} 지원을 취소할까요? 취소 후 상태가 갱신됩니다.`}
      width={480}
      cancelLabel="돌아가기"
      confirmLabel="지원 취소"
      destructive
      onOpenChange={onClose}
      onConfirm={onConfirm}
    />
  );
}

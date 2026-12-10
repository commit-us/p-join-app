import ConfirmDialog from "../../../components/overlay/ConfirmDialog";

const titles = {
  like: "로그인하고 좋아요를 눌러보세요",
  bookmark: "로그인하고 프로젝트를 저장해 보세요",
};

export default function LoginPromptDialog({ reaction, onClose, onLogin }) {
  return (
    <ConfirmDialog
      open={Boolean(reaction)}
      title={titles[reaction]}
      cancelLabel="계속 둘러보기"
      confirmLabel="로그인하기"
      onOpenChange={open => { if (!open) onClose(); }}
      onConfirm={onLogin}
    />
  );
}

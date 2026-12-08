import { notFound } from "next/navigation";
import OverlayPreview from "./OverlayPreview";

export const metadata = {
  title: "오버레이 미리보기 · P Join",
};

export default function OverlayPreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();

  return <OverlayPreview />;
}

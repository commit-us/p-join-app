import { Suspense } from "react";
import AuthRouteGuard from "../../components/AuthRouteGuard";

export default function ProtectedLayout({ children }) {
  return (
    <Suspense fallback={<main className="page" aria-live="polite">세션을 확인하고 있습니다.</main>}>
      <AuthRouteGuard>{children}</AuthRouteGuard>
    </Suspense>
  );
}

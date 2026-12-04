import { Suspense } from "react";
import PublicHeader from "../../components/public-header";
import LoginForm from "./login-form";

export default function Page() {
  return (
    <>
      <PublicHeader />
      <main>
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </main>
    </>
  );
}

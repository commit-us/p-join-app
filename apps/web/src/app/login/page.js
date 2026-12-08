import { Suspense } from "react";
import LoginForm from "./login-form";

export default function Page() {
  return (
    <main>
      <Suspense fallback={null}>
        <LoginForm />
      </Suspense>
    </main>
  );
}

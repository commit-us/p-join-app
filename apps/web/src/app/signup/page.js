import { Suspense } from "react";
import SignupForm from "./signup-form";

export default function Page() {
  return (
    <main>
      <Suspense fallback={null}>
        <SignupForm />
      </Suspense>
    </main>
  );
}

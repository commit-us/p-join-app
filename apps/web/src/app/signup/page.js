import { Suspense } from "react";
import PublicHeader from "../../components/public-header";
import SignupForm from "./signup-form";

export default function Page() {
  return (
    <>
      <PublicHeader />
      <main>
        <Suspense fallback={null}>
          <SignupForm />
        </Suspense>
      </main>
    </>
  );
}

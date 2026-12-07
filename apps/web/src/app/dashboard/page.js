import AuthenticatedHeader from "../../components/authenticated-header";
import RequireAuthentication from "../../components/require-authentication";

export default function Page() {
  return (
    <RequireAuthentication>
      <AuthenticatedHeader />
      <main className="page"><h1>내 대시보드</h1></main>
    </RequireAuthentication>
  );
}

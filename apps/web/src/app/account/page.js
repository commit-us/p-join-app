import RequireAuthentication from "../../components/require-authentication";
import AccountForm from "./account-form";

export const metadata = { title: "내 프로필 | P Join" };

export default function Page() {
  return (
    <RequireAuthentication>
      <AccountForm />
    </RequireAuthentication>
  );
}

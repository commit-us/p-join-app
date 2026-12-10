import AccountForm from "../../account/account-form";

export const metadata = { title: "내 프로필 | P Join" };

export default async function Page({ searchParams }) {
  const { github } = await searchParams;
  return <AccountForm githubResult={typeof github === "string" ? github : undefined} />;
}

import { notFound } from "next/navigation";
import PublicProjectDetail from "../../../features/project-management/PublicProjectDetail";

const PROJECT_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function Page({ params }) {
  const { id } = await params;
  if (!PROJECT_ID.test(id)) notFound();
  return <PublicProjectDetail id={id} />;
}

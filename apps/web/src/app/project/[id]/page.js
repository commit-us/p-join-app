import { notFound } from "next/navigation";

const PROJECT_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function Page({ params }) {
  const { id } = await params;
  if (!PROJECT_ID.test(id)) notFound();
  return <main className="page"><h1>프로젝트 상세</h1></main>;
}

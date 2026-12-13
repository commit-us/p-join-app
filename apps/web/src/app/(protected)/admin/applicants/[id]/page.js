import ProjectSupportChats from "../../../../../features/chat/project-support-chats.jsx";

export default async function Page({ params }) {
  const { id } = await params;
  return <main className="page"><h1>지원자 관리</h1><ProjectSupportChats projectId={id} /></main>;
}

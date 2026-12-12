import "./globals.css";
import { Suspense } from "react";
import AppHeader from "../components/app-header";
import { AuthSessionCacheBridge } from "../components/auth-session";
import InternalNavigationTracker from "../components/internal-navigation-tracker";
import { ToastProvider } from "../components/toast/ToastProvider";
import QueryProvider from "../providers/QueryProvider";
import ChatWidget from "../features/chat/chat-widget.js";

export const metadata = {
  title: "P Join",
  description: "함께 만들 프로젝트와 팀원을 찾는 P Join",
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body>
        <QueryProvider>
          <ToastProvider>
            <AuthSessionCacheBridge />
            <Suspense fallback={null}>
              <InternalNavigationTracker />
            </Suspense>
            <AppHeader />
            {children}
            <ChatWidget />
          </ToastProvider>
        </QueryProvider>
      </body>
    </html>
  );
}

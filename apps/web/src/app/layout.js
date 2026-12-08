import "./globals.css";
import AuthBoundary from "../components/auth-boundary";
import AppHeader from "../components/app-header";
import { AuthSessionProvider } from "../components/auth-session";

export const metadata = {
  title: "P Join",
  description: "함께 만들 프로젝트와 팀원을 찾는 P Join",
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body>
        <AuthSessionProvider>
          <AuthBoundary>
            <AppHeader />
            {children}
          </AuthBoundary>
        </AuthSessionProvider>
      </body>
    </html>
  );
}

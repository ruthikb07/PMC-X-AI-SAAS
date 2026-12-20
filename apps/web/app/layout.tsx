import type { ReactNode } from "react";
import { WorkspaceProvider } from "./components/workspace-context";
import "./style.css";
import "./workspace.css";
import "./daylight.css";
export const metadata = {
  title: "Construction OS · Project control",
  appleWebApp: {
    capable: true,
    title: "Construction OS",
    statusBarStyle: "default",
  },
  icons: { apple: "/construction.png" },
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WorkspaceProvider>{children}</WorkspaceProvider>
        <footer aria-label="Construction OS policies" className="policy-links">
          <a href="/privacy">Privacy policy</a>
          <a href="/delete-account">Delete account</a>
        </footer>
      </body>
    </html>
  );
}

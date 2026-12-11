import type { ReactNode } from "react";
import { WorkspaceProvider } from "./components/workspace-context";
import "./style.css";
export const metadata = { title: "Construction OS · Project control" };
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

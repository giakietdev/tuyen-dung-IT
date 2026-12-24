import * as React from "react";
import { LocaleNamespaceProvider } from "@/components/i18n/locale-provider";
import { WORKSPACE_CLIENT_NAMESPACES } from "@/lib/i18n-namespaces";
import { getClientMessages } from "@/lib/i18n-server";

/**
 * Thin Server Layout that overlays workspace-scoped i18n namespaces onto all
 * `/workspace`, `/workspace/invitations/*`, and `/workspace/[orgSlug]/*` routes.
 * Auth and URL-scoped multi-tenant RBAC remain enforced in child layouts/pages.
 */
export default async function WorkspaceRootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const messages = await getClientMessages(WORKSPACE_CLIENT_NAMESPACES);

  return (
    <LocaleNamespaceProvider messages={messages}>
      {children}
    </LocaleNamespaceProvider>
  );
}

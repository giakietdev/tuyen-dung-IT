import * as React from "react";
import { LocaleNamespaceProvider } from "@/components/i18n/locale-provider";
import { EMPLOYERS_CLIENT_NAMESPACES } from "@/lib/i18n-namespaces";
import { getClientMessages } from "@/lib/i18n-server";

export default async function EmployersLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const employerMessages = await getClientMessages(EMPLOYERS_CLIENT_NAMESPACES);

  return (
    <LocaleNamespaceProvider messages={employerMessages}>
      {children}
    </LocaleNamespaceProvider>
  );
}

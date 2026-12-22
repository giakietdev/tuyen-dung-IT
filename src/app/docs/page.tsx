import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowUpRight,
  Bot,
  Code2,
  FileCode2,
  Globe,
  Search,
  Server,
  Terminal,
} from "lucide-react";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { APP_DOMAIN, APP_URL_DEFAULT } from "@/lib/constants";
import type { MessageKey } from "@/lib/i18n";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = await getServerI18n();
  return {
    title: t("staticPages.docsTitle"),
    description: t("staticPages.docsSubtitle"),
    alternates: {
      canonical: `${APP_URL_DEFAULT}/docs`,
    },
    openGraph: {
      title: t("staticPages.docsTitle"),
      description: t("staticPages.docsSubtitle"),
      url: `${APP_URL_DEFAULT}/docs`,
      siteName: "VN.ITJobs",
      type: "website",
      locale: locale === "en" ? "en_US" : "vi_VN",
    },
  };
}

const DISCOVERY_ENDPOINTS: ReadonlyArray<{
  path: string;
  title: string;
  standard: string;
  descriptionKey: MessageKey;
  icon: typeof Bot;
}> = [
  {
    path: "/llms.txt",
    title: "llms.txt",
    standard: "LLM Site Guide",
    descriptionKey: "staticUi.docsEpLlmsDesc",
    icon: Bot,
  },
  {
    path: "/openapi.json",
    title: "OpenAPI 3.1 Specification",
    standard: "OpenAPI 3.1",
    descriptionKey: "staticUi.docsEpOpenApiDesc",
    icon: FileCode2,
  },
  {
    path: "/.well-known/api-catalog",
    title: "RFC 9727 API Catalog",
    standard: "RFC 9727 (linkset+json)",
    descriptionKey: "staticUi.docsEpApiCatalogDesc",
    icon: Globe,
  },
  {
    path: "/.well-known/ai-catalog.json",
    title: "AI Agent Readiness Catalog",
    standard: "ARD JSON",
    descriptionKey: "staticUi.docsEpAiCatalogDesc",
    icon: Code2,
  },
  {
    path: "/.well-known/agent-skills/index.json",
    title: "Agent Skills Manifest",
    standard: "Agent Skills v1",
    descriptionKey: "staticUi.docsEpAgentSkillsDesc",
    icon: Terminal,
  },
  {
    path: "/.well-known/search",
    title: "Agent Search Discovery",
    standard: "Well-Known Search",
    descriptionKey: "staticUi.docsEpSearchDesc",
    icon: Search,
  },
  {
    path: "/.well-known/mcp/server-card.json",
    title: "MCP Server Card",
    standard: "Model Context Protocol",
    descriptionKey: "staticUi.docsEpMcpCardDesc",
    icon: Server,
  },
  {
    path: "/mcp",
    title: "MCP Streamable HTTP Endpoint",
    standard: "JSON-RPC 2.0 / MCP",
    descriptionKey: "staticUi.docsEpMcpEndpointDesc",
    icon: Server,
  },
];

const CURL_API_CATALOG = `curl -sS https://${APP_DOMAIN}/.well-known/api-catalog`;

const CURL_MCP_LIST_TOOLS = `curl -sS -X POST https://${APP_DOMAIN}/mcp \\
  -H "Content-Type: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/list",
    "params": {}
  }'`;

const CURL_MCP_SALARY = `curl -sS -X POST https://${APP_DOMAIN}/mcp \\
  -H "Content-Type: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 2,
    "method": "tools/call",
    "params": {
      "name": "calculate_salary_2026",
      "arguments": {
        "mode": "gross_to_net",
        "amountVnd": 50000000,
        "dependents": 1,
        "region": 1,
        "effectiveDate": "2026-07-01"
      }
    }
  }'`;

export default async function DocsPage() {
  const { t } = await getServerI18n();
  return (
    <PublicShellServer>
      <div className="mx-auto max-w-[960px] space-y-10 py-4">
        <header className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="sky">
              <Code2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("staticUi.docsBadge")}</span>
            </Badge>
            <Badge variant="outline">
              <span className="font-mono text-xs">{APP_DOMAIN}</span>
            </Badge>
          </div>

          <h1 className="font-display text-[30px] font-bold leading-[1.15] tracking-[-0.01em] text-[var(--text-primary)] sm:text-[38px]">
            {t("staticPages.docsTitle")}
          </h1>

          <p className="max-w-[68ch] text-base leading-relaxed text-[var(--text-secondary)]">
            {t("staticPages.docsSubtitle")}
          </p>
        </header>

        {/* Live Discovery Endpoints */}
        <section className="space-y-4">
          <div className="max-w-[68ch] space-y-1">
            <h2 className="font-display text-2xl font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              {t("staticUi.docsEndpointsTitle")}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {t("staticUi.docsEndpointsDesc")}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {DISCOVERY_ENDPOINTS.map(({ path, title, standard, descriptionKey, icon: Icon }, idx) => (
              <Card key={path} className="flex flex-col justify-between shadow-[var(--shadow-crisp)]">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={
                        idx % 2 === 0
                          ? "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky)]"
                          : "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--accent-primary)]/20 bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                      }
                    >
                      <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </div>
                    <Badge variant="secondary" className="font-mono text-[11px]">
                      {standard}
                    </Badge>
                  </div>
                  <CardTitle className="mt-2 text-base">{title}</CardTitle>
                  <CardDescription>{t(descriptionKey)}</CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <a
                    href={path}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 font-mono text-xs font-medium text-[var(--accent-sky-text)] transition-colors duration-150 hover:border-[#bae6fd] hover:bg-[var(--accent-sky-soft)]"
                  >
                    <span>{path}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </a>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* cURL Examples */}
        <section className="space-y-5">
          <div className="max-w-[68ch] space-y-1">
            <h2 className="font-display text-2xl font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              {t("staticUi.docsCurlTitle")}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {t("staticUi.docsCurlDescPrefix")}{" "}
              <code className="font-mono text-xs text-[var(--text-primary)]">
                https://{APP_DOMAIN}
              </code>
              .
            </p>
          </div>

          <div className="space-y-4">
            <Card className="shadow-[var(--shadow-crisp)]">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{t("staticUi.docsCurl1Title")}</CardTitle>
              </CardHeader>
              <CardContent>
                <pre className="overflow-x-auto rounded-lg border border-[var(--stage-border)] bg-[var(--stage-bg)] p-4 font-mono text-xs leading-relaxed text-[var(--stage-text)]">
                  <code>{CURL_API_CATALOG}</code>
                </pre>
              </CardContent>
            </Card>

            <Card className="shadow-[var(--shadow-crisp)]">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{t("staticUi.docsCurl2Title")}</CardTitle>
              </CardHeader>
              <CardContent>
                <pre className="overflow-x-auto rounded-lg border border-[var(--stage-border)] bg-[var(--stage-bg)] p-4 font-mono text-xs leading-relaxed text-[var(--stage-text)]">
                  <code>{CURL_MCP_LIST_TOOLS}</code>
                </pre>
              </CardContent>
            </Card>

            <Card className="shadow-[var(--shadow-crisp)]">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{t("staticUi.docsCurl3Title")}</CardTitle>
              </CardHeader>
              <CardContent>
                <pre className="overflow-x-auto rounded-lg border border-[var(--stage-border)] bg-[var(--stage-bg)] p-4 font-mono text-xs leading-relaxed text-[var(--stage-text)]">
                  <code>{CURL_MCP_SALARY}</code>
                </pre>
              </CardContent>
            </Card>
          </div>
        </section>

        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-sm text-[var(--text-secondary)]">
          <p className="max-w-[68ch] leading-relaxed">
            {t("staticUi.docsFooterBefore")}{" "}
            <Link href="/contact" className="font-medium text-[var(--accent-primary)] hover:underline">
              {t("staticUi.docsFooterContactLink")}
            </Link>{" "}
            {t("staticUi.docsFooterMid")}{" "}
            <Link href="/salary" className="font-medium text-[var(--accent-primary)] hover:underline">
              {t("staticUi.docsFooterSalaryLink")}
            </Link>
            .
          </p>
        </section>
      </div>
    </PublicShellServer>
  );
}

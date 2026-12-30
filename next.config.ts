import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["pdfkit"],
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  env: {
    NEXT_PUBLIC_VERCEL_RUNTIME: process.env.VERCEL === "1" ? "1" : "0",
  },
  images: {
    unoptimized: false,
  },
  async redirects() {
    return [
      // v1 -> v2 Permanent 301 Redirects (Spec 7.2)
      {
        source: "/candidate/login",
        destination: "/auth/sign-in",
        permanent: true,
      },
      {
        source: "/employer/login",
        destination: "/auth/sign-in",
        permanent: true,
      },
      {
        source: "/candidate/signup",
        destination: "/auth/sign-up",
        permanent: true,
      },
      {
        source: "/employer/signup",
        destination: "/auth/sign-up",
        permanent: true,
      },
      {
        source: "/candidate/applied-jobs",
        destination: "/candidate/applications",
        permanent: true,
      },
      {
        source: "/candidate/it-profile",
        destination: "/candidate/profile",
        permanent: true,
      },
      {
        source: "/candidate/saved-jobs",
        destination: "/candidate/saved",
        permanent: true,
      },
      {
        source: "/candidate/job-alerts",
        destination: "/candidate/alerts",
        permanent: true,
      },
      {
        source: "/candidate/followed-companies",
        destination: "/candidate/following",
        permanent: true,
      },
      {
        source: "/feedback",
        destination: "/contact",
        permanent: true,
      },
      // v1 -> v2 Temporary 302 Redirects for legacy /employer/*
      {
        source: "/employer/:path*",
        destination: "/workspace",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;

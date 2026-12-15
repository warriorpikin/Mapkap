/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The engine is published as TypeScript source inside the monorepo.
  transpilePackages: ['@kampusone/map-engine'],
  poweredByHeader: false,
  // Type errors still fail the build; linting is left to your editor/CI.
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;

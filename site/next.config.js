/** @type {import('next').NextConfig} */
const nextConfig = {
  // Fully static export for Cloudflare Pages — there is no server side.
  output: 'export',
  trailingSlash: true,
  // Mirrors demos/app/next.config.js: the repo type check is run
  // separately (`npm run typecheck` here, tsc for demos/app).
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
};

module.exports = nextConfig;

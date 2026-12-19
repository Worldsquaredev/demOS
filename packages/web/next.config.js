/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@socra/shared'],
  experimental: {
    appDir: true,
  },
}

module.exports = nextConfig

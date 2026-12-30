import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  transpilePackages: ['@mci/api-client', '@mci/ui'],
  serverExternalPackages: ['@node-rs/argon2', 'pdfkit', 'exceljs', 'mongodb', 'yauzl', 'web-push'],
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ];
  },
};

export default config;

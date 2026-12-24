import type { NextConfig } from 'next'
import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare'

initOpenNextCloudflareForDev()

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'www.culture.go.kr',
        pathname: '/**',
      },
      { protocol: 'https', hostname: 'tong.visitkorea.or.kr', pathname: '/**' },
      { protocol: 'https', hostname: 'kopis.or.kr', pathname: '/upload/**' },
    ],
  },
}

export default nextConfig

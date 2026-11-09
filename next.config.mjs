const allowedDevOrigins = [
  "localhost",
  "127.0.0.1",
  "xenon.localhost",
  "*.xenon.localhost",
]

const nextConfig = {
  allowedDevOrigins,
  async redirects() {
    return [{ source: "/gitlab/:path*", destination: "/", permanent: false }]
  },
  async headers() {
    return [
      {
        headers: [
          {
            key: "Vary",
            value: "Accept",
          },
        ],
        source: "/:path*",
      },
    ]
  },
}

export default nextConfig

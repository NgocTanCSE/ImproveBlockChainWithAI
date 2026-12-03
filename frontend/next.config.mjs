const nextConfig = {
  output: "standalone",
  swcMinify: true,
  typescript: { ignoreBuildErrors: false },
  eslint: { ignoreDuringBuilds: false },
  // `/api/*` is intentionally NOT rewritten here. Every backend call goes
  // through `src/app/api/[...path]/route.ts`, which is the only place that
  // exchanges the httpOnly login cookie for an `Authorization: Bearer` header.
  // A blanket rewrite would bypass that exchange and forward unauthenticated
  // requests straight to the backend.
};

export default nextConfig;

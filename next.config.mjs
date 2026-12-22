const nextConfig = {
  distDir: process.env.FORMA_TEST_SERVICE === "1" ? ".test-next" : ".next",
  devIndicators: false,
};

export default nextConfig;

import http from "node:http";
const origin = new URL(
  process.env.DAEDLO_PUBLIC_ORIGIN ?? "http://127.0.0.1:43110",
);
const request = http.get(
  {
    host: "127.0.0.1",
    port: Number(process.env.DAEDLO_PORT ?? 43110),
    path: "/",
    headers: { Host: origin.host },
    timeout: 3000,
  },
  (res) => {
    res.resume();
    process.exitCode = res.statusCode === 200 ? 0 : 1;
  },
);
request.on("timeout", () => request.destroy(Error("Readiness timed out")));
request.on("error", () => {
  process.exitCode = 1;
});

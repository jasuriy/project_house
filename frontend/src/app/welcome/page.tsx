import { Landing } from "@/components/landing/landing";

// The landing. Visitors reach it at "/" (src/proxy.ts rewrites there); the page itself needs no request.
export default function WelcomePage() {
  return <Landing />;
}

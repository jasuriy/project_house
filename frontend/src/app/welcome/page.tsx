import { Landing } from "@/components/landing/landing";
import builder from "@/components/landing/img/builder.jpg";
import { shareMetadata } from "@/lib/share-metadata";

// The link preview for "/": preview services send no login cookie, so they always get this page.
export const metadata = shareMetadata(
  "Prostagram - Be known for what you build",
  "Prostagram is the place to show real projects, and to see the real ability behind them.",
  { url: builder.src, large: true },
);

// The landing. Visitors reach it at "/" (src/proxy.ts rewrites there); the page itself needs no request.
export default function WelcomePage() {
  return <Landing />;
}

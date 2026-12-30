import { auth } from "@/lib/auth";
import { isSelfHosted } from "@/lib/edition";
import { origin } from "./types";

export async function ownerId() {
  if (!isSelfHosted() || process.env.SDR_REVIEW_ONLY !== "1") return null;
  const session = await auth();
  return session?.user?.isAdmin && session.user.id === process.env.SDR_WORKSPACE_ID
    ? session.user.id
    : null;
}

export function sameSite(request: Request) {
  return (
    request.headers.get("origin") === origin &&
    request.headers.get("content-type")?.split(";")[0] === "application/json" &&
    request.headers.get("x-linkedgrow-review") === "1"
  );
}

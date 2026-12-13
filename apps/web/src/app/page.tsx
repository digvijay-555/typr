import { ProtectedShell } from "@/components/ProtectedShell";
import { SinglePlayerView } from "@/components/SinglePlayerView";

export default function HomePage() {
  return (
    <ProtectedShell>
      <SinglePlayerView />
    </ProtectedShell>
  );
}

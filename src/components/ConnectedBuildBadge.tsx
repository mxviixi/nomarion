export function ConnectedBuildBadge() {
  if (import.meta.env.MODE !== "ios-prerelease") return null;
  return (
    <div className="connected-build-badge" role="status">
      Live account · pre-release
    </div>
  );
}

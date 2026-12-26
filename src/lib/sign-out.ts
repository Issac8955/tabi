export interface PerformSignOutDeps {
  beforeSignOut?: () => Promise<void>;
  signOut: () => Promise<unknown>;
  clearOfflineState: () => Promise<void>;
  navigate: (url: string) => void;
}

export async function performSignOut(deps: PerformSignOutDeps): Promise<void> {
  if (deps.beforeSignOut) {
    try {
      await deps.beforeSignOut();
    } catch {
      // Pre-sign-out cleanup (e.g. Web Push unsubscribe) must never block sign-out
    }
  }
  await deps.signOut();
  await deps.clearOfflineState();
  deps.navigate("/");
}

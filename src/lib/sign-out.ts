export interface PerformSignOutDeps {
  signOut: () => Promise<unknown>;
  clearOfflineState: () => Promise<void>;
  navigate: (url: string) => void;
}

export async function performSignOut(deps: PerformSignOutDeps): Promise<void> {
  await deps.signOut();
  await deps.clearOfflineState();
  deps.navigate("/");
}

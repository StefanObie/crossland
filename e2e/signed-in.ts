type SignedInState = Awaited<
  ReturnType<(typeof import("../scripts/sign-in.mjs"))["signedInState"]>
>;

/** For `test.use({ storageState })`: signed in as a seeded user. */
export function signedInAs(role: string) {
  return async (
    { baseURL }: { baseURL: string | undefined },
    provide: (state: SignedInState) => Promise<void>,
  ) => {
    // Imported here, because Playwright can't load an ES module at the top.
    const { signedInState } = await import("../scripts/sign-in.mjs");
    await provide(await signedInState(role, baseURL));
  };
}

// Somebody already signed in followed an organization's sign-in link
// (`#/entrar/<code>`): the "add" window opens with it, when the server this
// app starts with finds organizations. On any other nothing shows.

import { auth } from './auth.svelte.ts';
import { uiState } from './uistate.svelte.ts';

export async function offerOrgLink(): Promise<void> {
  if (uiState.accountModal) return; // open already: it takes the code
  const r = await auth.probeServer(uiState.orgServer ?? location.origin);
  if (uiState.orgCode === null) return;
  if (r.ok && r.info?.sso_find === true) uiState.openAddServer();
  else uiState.orgCode = null;
}

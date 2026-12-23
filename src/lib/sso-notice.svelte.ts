// The server kept the request of someone who signed in with a provider and has
// no account yet (`#sso_error=sso_request_pending`): nothing went wrong, an
// administrator decides. The login view says so until the person goes on.
export const ssoNotice = $state({ waiting: false });

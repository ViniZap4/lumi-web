import type { Catalog } from '../core.svelte.ts';
import type { messages } from './sso.ts';

export default {
  second: {
    mfaLead: 'Enter the code from your authenticator app.',
    linkLead: 'This sign-in is not linked to an account yet. Sign in with your account on this server to link it.',
    code: 'Code',
    recovery: 'Recovery code',
    useRecovery: 'Use a recovery code',
    useTotp: 'Use the authenticator app',
    confirm: 'Confirm',
    noMethod: 'This account only has a passkey. Sign in from the web app once passkeys are available here.',
  },
  sso: {
    or: 'or',
    with: 'Sign in with {name}',
  },
  waiting: {
    title: 'Request sent to the administrators.',
    body: 'You have no account here yet. Try again once they accept.',
  },
  identities: {
    title: 'External sign-ins',
    since: 'Linked on {date}',
    waiting: 'Linked by an administrator. Confirm only if it is yours.',
    refuse: 'Refuse',
    done: 'Done.',
    gone: 'No longer waiting.',
  },
  org: {
    open: 'Sign in with my organization',
    label: 'Your organization’s domain or e-mail',
    placeholder: 'example.com',
    hint: 'Of an e-mail address, only what comes after the @ is sent.',
    go: 'Continue',
    looking: 'Looking…',
    ask: 'Is this your organization’s sign-in? Continue only if you know the name: that is where you will type your password.',
    none: 'No organization sign-in was found for that link or domain. Check with whoever looks after lumi in your organization.',
    retry: 'Try again',
    used: 'Used before on this device.',
    forget: 'Forget',
  },
  stepUp: {
    lead: 'Confirm it is you to continue.',
    password: 'Password',
    cancel: 'Cancel',
  },
  code: {
    sso_cancelled: 'Sign-in with the provider was cancelled.',
    mfa_invalid_code: 'Invalid code. Check your authenticator app and try again.',
    mfa_token_invalid: 'The confirmation expired. Sign in again.',
    mfa_enrolment_required: 'This server requires a second factor. Set it up from the web app once the server offers enrolment.',
    step_up_required: 'Confirm your password to continue.',
    sso_not_provisioned: 'This provider account has no access to this server.',
    sso_state_invalid: 'The sign-in expired or was already used. Try again.',
    sso_token_invalid: 'The sign-in provider answered something invalid. Try again.',
    sso_provider_unavailable: 'The sign-in provider did not answer. Try again shortly.',
    sso_handoff_lost: 'The sign-in started in another tab or expired. Try again.',
    identity_in_use: 'That identity is already linked to another account.',
    link_confirm_required: 'Confirm your account password to link this sign-in.',
  },
} satisfies Catalog<typeof messages>;

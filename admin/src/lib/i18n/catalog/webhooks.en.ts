import type { Catalog } from '../types.ts';
import type { messages } from './webhooks.ts';

export default {
	title: 'Webhooks',
	eyebrow: 'Integrations',
	subtitle: 'The book integrations on this server. Only the receiver (host and masked path), the state and the counts: never the full address, the secret or the content sent.',
	unavailableTitle: 'This server does not send webhooks',
	unavailableDesc: 'The webhook layer is off (LUMI_WEBHOOKS_ENABLED).',
	emptyTitle: 'No integrations',
	emptyDesc: 'Book admins create integrations in Book settings → Integrations.',
	filterLabel: 'State',
	filterAll: 'All',
	stats: {
		active: 'Active',
		paused: 'Paused',
		disabled: 'Disabled',
		pending: 'Queued deliveries',
		dead: 'Dead letters',
		oldest: 'Oldest queued'
	},
	cols: {
		destination: 'Receiver',
		book: 'Book',
		types: 'Events',
		state: 'State',
		lastOk: 'Last delivery',
		rate: 'Success 24 h',
		queue: 'Queue / failed',
		actions: 'Actions'
	},
	states: { active: 'active', paused: 'paused', disabled: 'disabled' },
	reasons: {
		failing: 'failing for 5 days',
		owner_lost_access: 'owner lost access',
		gone: 'receiver answered 410',
		admin: 'disabled by an admin',
		policy: 'organization policy'
	},
	failingSince: 'failing since {when}',
	never: 'never',
	owner: 'owner {id}',
	actions: { pause: 'Pause', resume: 'Resume', disable: 'Disable', delete: 'Delete' },
	dialog: {
		pauseTitle: 'Pause the integration with {host}?',
		pauseBody: 'Nothing is sent or queued until it resumes; on resume it catches up from the log within the retention.',
		resumeTitle: 'Resume the integration with {host}?',
		resumeBody: 'A disabled integration is verified again (challenge ping) before it comes back.',
		disableTitle: 'Disable the integration with {host}?',
		disableBody: 'Queued deliveries are dropped. The owner and the book admins are told.',
		deleteTitle: 'Delete the integration with {host}?',
		deleteBody: 'Its secret and deliveries go too. The owner and the book admins are told.',
		typeHost: 'Type the host to confirm'
	},
	done: {
		pause: 'Integration with {host} paused.',
		resume: 'Integration with {host} resumed.',
		disable: 'Integration with {host} disabled.',
		delete: 'Integration with {host} deleted.'
	},
	errors: {
		gone: 'That integration no longer exists.',
		unverified: 'The receiver did not confirm the challenge; the integration stays disabled.'
	}
} satisfies Catalog<typeof messages>;

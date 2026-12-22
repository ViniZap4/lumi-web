// Replies captured from a running lumi-server (ids swapped), decoded as the panel does. A hand-written fixture repeats
// what the panel expects; these repeat what the server sends.
import { describe, expect, it } from 'vitest';
import { decodeGroupMember } from '#lib/enterprise.ts';

const U = '00000001-1111-4111-8111-111111111111';

describe('shapes of the real server', () => {
	it('a group member says with a boolean whether an identity provider put them there', () => {
		const row = { added_at: '2026-12-21T23:55:07Z', display_name: 'Ana', idp: false, manual: true, role: 'member', user_id: U, username: 'ana' };
		expect(decodeGroupMember(row)).toMatchObject({ idp: false, manual: true, role: 'member' });
		expect(decodeGroupMember({ ...row, idp: true, manual: false })).toMatchObject({ idp: true, manual: false });
	});
});

<script lang="ts">
  // The role of a new grant (invite, federated member, group): nothing is
  // chosen until the person chooses, so no key press gives a role by itself.
  import type { RemoteRole } from '../../lib/types.ts';
  import { takeFocus } from './focus.ts';
  import tb from '../../lib/i18n/catalog/bookSettings.ts';

  interface Props {
    value: string;
    roles: RemoteRole[];
    disabled?: boolean;
    /** Its label, when no <label> holds it. */
    label?: string;
    /** Take the keyboard when it opens. */
    autofocus?: boolean;
  }
  let { value = $bindable(), roles, disabled = false, label, autofocus = false }: Props = $props();
  const start = (el: HTMLElement): void => void (autofocus && takeFocus(el));
</script>

<select class="select" bind:value {disabled} aria-label={label} use:start data-testid="new-grant-role">
  <option value="" disabled>{tb.common.pickRole}</option>
  {#each roles as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
</select>

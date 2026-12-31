<script lang="ts">
  import Icon from '#lib/components/ui/Icon.svelte';
  import type { AdminDataFor } from '../admin';
  import { goto, refreshAll } from '$app/navigation';
  import { adminApi, adminJson, adminUpload, AdminApiError } from '#lib/core/admin/client.js';
  import { confirmDialog } from '#lib/core/ui/confirm.js';
  import type { PersonPrivate } from '#lib/core/dive/types.js';
  import { toast } from '#lib/components/stores/toast.svelte.js';
  import Field from '#lib/components/ui/Field.svelte';
  import { getDivelog } from '#lib/core/dive/context.js';
  import { PHOTO_TYPES } from '../../core/admin/uploads.js';

  const { urls } = getDivelog();

  let { data }: { data: AdminDataFor<'person-edit'> } = $props();

  function fromPerson(p: PersonPrivate) {
    return {
      first_name: p.first_name,
      last_name: p.last_name ?? '',
      alias: p.alias ?? '',
      aliases: p.aliases.join(', '),
      email: p.email ?? '',
      // Older files can say `full`, which shows the same as the default.
      display: p.display === 'hidden' ? 'hidden' : 'alias-or-first',
      notes: p.notes ?? '',
    };
  }

  // Initialised once from the load data; the id in the URL never changes under us, and our own
  // actions (save, avatar upload) already know what they just sent.
  // svelte-ignore state_referenced_locally
  let form = $state(fromPerson(data.person));
  let error = $state('');
  let fieldErrors = $state<Record<string, string>>({});
  let deleteError = $state('');

  function body() {
    return {
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim() || null,
      alias: form.alias.trim() || null,
      aliases: form.aliases
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean),
      email: form.email.trim() || null,
      display: form.display,
      notes: form.notes.trim() || null,
    };
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    fieldErrors = {};
    try {
      await adminJson(adminApi('people', data.person.id), 'PUT', body());
      toast.show({ kind: 'success', message: `${form.first_name} saved` });
      await refreshAll();
    } catch (err) {
      error = err instanceof AdminApiError ? err.message : 'Save failed';
      fieldErrors = err instanceof AdminApiError ? err.fieldErrors : {};
    }
  }

  async function uploadAvatar(files: FileList | null) {
    if (!files?.length) return;
    try {
      await adminUpload(adminApi('people', data.person.id, 'avatar'), files[0]);
      toast.show({ kind: 'success', message: 'Avatar updated' });
      await refreshAll();
    } catch (err) {
      error = err instanceof AdminApiError ? err.message : 'Upload failed';
    }
  }

  async function remove() {
    if (data.person.dives) return;
    if (!(await confirmDialog({ title: `Delete ${data.person.name}?`, danger: true }))) return;
    deleteError = '';
    try {
      await adminJson(adminApi('people', data.person.id), 'DELETE');
      await goto(urls.admin.people());
    } catch (err) {
      deleteError = err instanceof AdminApiError ? err.message : 'Could not delete';
    }
  }
</script>

<p class="breadcrumb"><a href={urls.admin.people()}>People</a> › {data.person.name}</p>
<div class="head">
  <h1>{data.person.name}</h1>
  <a
    class="dl-btn dl-btn-ghost dl-btn-sm"
    href={urls.person(data.person.slug)}
    target="_blank"
    rel="noopener"
  >
    View <Icon name="external" />
  </a>
</div>

<form class="dl-card form" onsubmit={save}>
  <div class="field-row">
    <Field label="First name" error={fieldErrors.first_name} required>
      {#snippet children(c)}<input {...c} type="text" bind:value={form.first_name} />{/snippet}
    </Field>
    <Field label="Last name (private)" error={fieldErrors.last_name}>
      {#snippet children(c)}<input {...c} type="text" bind:value={form.last_name} />{/snippet}
    </Field>
    <Field label="Alias (shown instead of first name)" error={fieldErrors.alias}>
      {#snippet children(c)}<input {...c} type="text" bind:value={form.alias} />{/snippet}
    </Field>
    <Field label="Shown as" error={fieldErrors.display}>
      {#snippet children(c)}
        <select {...c} bind:value={form.display}>
          <option value="alias-or-first">alias, else first name</option>
          <option value="hidden">hidden everywhere</option>
        </select>
      {/snippet}
    </Field>
  </div>
  <div class="field-row">
    <Field label="Other / former names (comma separated)" error={fieldErrors.aliases}>
      {#snippet children(c)}
        <input {...c} type="text" bind:value={form.aliases} placeholder="Kim Jansen, K. Jansen" />
      {/snippet}
    </Field>
    <Field label="E-mail (private)" error={fieldErrors.email}>
      {#snippet children(c)}<input {...c} type="email" bind:value={form.email} />{/snippet}
    </Field>
  </div>
  <Field label="Notes (private)" error={fieldErrors.notes}>
    {#snippet children(c)}<textarea {...c} rows="2" bind:value={form.notes}></textarea>{/snippet}
  </Field>

  <div class="avatar-row">
    <span class="avatar">
      {#if data.person.avatar_url}<img src={data.person.avatar_url} alt="" />{:else}{data.person
          .first_name[0]}{/if}
    </span>
    <label class="file">
      <span class="dl-btn dl-btn-ghost dl-btn-sm">Upload avatar</span>
      <input
        type="file"
        accept={PHOTO_TYPES}
        onchange={(e) => {
          void uploadAvatar(e.currentTarget.files);
          e.currentTarget.value = '';
        }}
      />
    </label>
    <span class="muted">Square-cropped to 256 px, EXIF stripped.</span>
  </div>

  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <div class="actions">
    <button type="submit" class="dl-btn dl-btn-solid dl-btn-sm">Save</button>
  </div>
</form>

<section class="dl-card danger-zone">
  <h2>Delete person</h2>
  <p class="muted">
    {#if data.person.dives}
      Named on {data.person.dives} dive{data.person.dives === 1 ? '' : 's'} — remove them from those dives
      first.
    {:else}
      Not named on any dive — safe to delete.
    {/if}
  </p>
  {#if deleteError}<p class="error" role="alert">{deleteError}</p>{/if}
  <button
    type="button"
    class="dl-btn dl-btn-ghost dl-btn-sm danger"
    disabled={data.person.dives > 0}
    title={data.person.dives
      ? `Named on ${data.person.dives} ${data.person.dives === 1 ? 'dive' : 'dives'}`
      : ''}
    onclick={remove}
  >
    {data.person.dives
      ? `Named on ${data.person.dives} ${data.person.dives === 1 ? 'dive' : 'dives'}`
      : 'Delete'}
  </button>
</section>

<style>
  .breadcrumb {
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
    margin-bottom: 6px;
  }
  .breadcrumb a {
    color: inherit;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .muted {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
  }
  .form {
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin: 16px 0 24px;
    background: var(--dl-color-bg-elevated);
  }
  .avatar-row {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }
  .avatar {
    width: 56px;
    height: 56px;
    border-radius: 50%;
    background: var(--dl-color-surface-2);
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--dl-font-display);
    font-weight: 600;
    color: var(--dl-color-accent);
    overflow: hidden;
    flex: none;
  }
  .avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .file input {
    display: none;
  }
  .actions {
    display: flex;
    gap: 8px;
  }
  .danger-zone {
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    border: 1px dashed var(--dl-color-border-strong);
  }
  .danger-zone h2 {
    font-size: var(--dl-text-small);
    margin: 0;
  }
  .danger-zone .danger {
    align-self: flex-start;
  }
  .danger:not(:disabled):hover {
    border-color: var(--dl-color-error);
    color: var(--dl-color-error);
  }
  .danger:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
</style>

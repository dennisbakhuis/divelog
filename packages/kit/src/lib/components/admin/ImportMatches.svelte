<script lang="ts" module>
  import type { ImportMatch } from '#lib/core/dive/types.js';

  type Side = ImportMatch['logged'];

  /** What one side of a possible match is, in one line. */
  export function matchLine(side: Side): string {
    return [
      side.number === null ? 'no number' : `#${side.number}`,
      side.time_in ? `${side.date} ${side.time_in}` : side.date,
      side.site,
      side.duration_min === null ? null : `${Math.round(side.duration_min)} min`,
      side.max_depth_m === null ? null : `${side.max_depth_m} m`,
    ]
      .filter(Boolean)
      .join(' · ');
  }
</script>

<script lang="ts">
  let {
    matches,
    disabled = false,
    onchoose,
  }: {
    matches: ImportMatch[];
    disabled?: boolean;
    onchoose: (index: number, choice: ImportMatch['choice']) => void;
  } = $props();

  function options(match: ImportMatch): [ImportMatch['choice'], string][] {
    return [
      ['new', 'Import as a new draft'],
      ...(match.can_attach
        ? [['attach', `Same dive: attach the profile to #${match.logged.number}`] as const]
        : []),
      ['skip', 'Leave out'],
    ] as [ImportMatch['choice'], string][];
  }
</script>

{#if matches.length}
  <section class="matches" aria-labelledby="dl-import-matches">
    <h3 id="dl-import-matches">Is this the same dive?</h3>
    {#each matches as match (match.index)}
      <fieldset {disabled}>
        <legend>
          {match.agrees === 'number'
            ? `Same number #${match.logged.number}, another moment`
            : 'Same moment, another number'}
        </legend>
        <dl>
          <dt>In the file</dt>
          <dd class="dl-num">{matchLine(match.in_file)}</dd>
          <dt>In your log</dt>
          <dd class="dl-num">{matchLine(match.logged)}</dd>
        </dl>
        {#each options(match) as [choice, label] (choice)}
          <label>
            <input
              type="radio"
              name="dl-match-{match.index}"
              value={choice}
              checked={match.choice === choice}
              onchange={() => onchoose(match.index, choice)}
            />
            {label}
          </label>
        {/each}
      </fieldset>
    {/each}
  </section>
{/if}

<style>
  .matches {
    display: grid;
    gap: 12px;
    margin: 12px 0;
  }
  h3 {
    margin: 0;
    font-size: var(--dl-text-body);
  }
  fieldset {
    min-width: 0;
    margin: 0;
    padding: 10px 12px;
    border: 1px solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius);
  }
  legend {
    padding: 0 4px;
    font-weight: 500;
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 2px 12px;
    margin: 0 0 6px;
  }
  dt {
    color: var(--dl-color-text-muted);
  }
  dd {
    margin: 0;
  }
  label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    cursor: pointer;
  }
  @media (max-width: 480px) {
    dl {
      grid-template-columns: 1fr;
    }
    dd {
      margin-bottom: 4px;
    }
  }
</style>

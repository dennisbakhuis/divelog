<script lang="ts">
  import { GLOSSARY } from './glossary';
</script>

<section class="glossary" id="glossary" aria-labelledby="glossary-title">
  <h2 id="glossary-title">Dive words</h2>
  <p class="intro">What the log means by the short words it uses.</p>
  <dl>
    {#each GLOSSARY as entry (entry.id)}
      <div id="term-{entry.id}">
        <dt>{entry.term}</dt>
        <dd>{entry.long}</dd>
      </div>
    {/each}
  </dl>
</section>

<style>
  .glossary {
    margin-top: var(--dl-space-section);
  }
  h2 {
    font-size: var(--dl-text-h2);
    margin-bottom: 8px;
  }
  .intro {
    margin: 0 0 24px;
    color: var(--dl-color-text-muted);
  }
  dl {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
    gap: 20px 40px;
    margin: 0;
    max-width: 960px;
  }
  dt {
    font-family: var(--dl-font-display);
    font-weight: 600;
    font-stretch: var(--dl-h3-wdth);
    font-size: var(--dl-text-body);
    margin-bottom: 2px;
  }
  dd {
    margin: 0;
    font-size: var(--dl-text-small);
    line-height: 1.55;
    color: var(--dl-color-text-muted);
  }
</style>

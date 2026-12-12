import { useState } from 'react';
import { domainOf, safeUrl } from '../../lib/urls';
import type { ToolPart } from '../../types';
import { SearchIcon, SpinnerIcon } from '../common/icons';
import { ExternalLink } from './ExternalLink';
import { ToolRow } from './ToolRow';

/** A web search the model ran: one line with the query, which opens the pages it found. */
export function SearchCall({ part: p, running }: { part: ToolPart; running: boolean }) {
  const [open, setOpen] = useState(false);
  const query = p.result?.query || p.args?.query;
  const results = Array.isArray(p.result?.results) ? p.result.results : [];
  const label = (
    <span className="t-text">
      {running ? 'Searching the web' : 'Searched the web'}
      {query ? (
        <>
          {' for '}
          <b>{query}</b>
        </>
      ) : (
        ''
      )}
      {running ? '…' : ''}
    </span>
  );
  if (running || !results.length)
    return (
      <ToolRow icon={running ? <SpinnerIcon /> : <SearchIcon />}>
        {label}
        {!running && <span className="t-aside">No results</span>}
      </ToolRow>
    );
  return (
    <div className="search-call">
      <ToolRow icon={<SearchIcon />} open={open} onToggle={() => setOpen(!open)}>
        {label}
        <span className="t-aside">{results.length === 1 ? '1 result' : `${results.length} results`}</span>
      </ToolRow>
      {open && (
        <ol className="search-results">
          {results.map((r, i) => (
            <li key={i}>
              <ExternalLink url={r.url} className="search-link">
                <span className="search-title">{r.title || domainOf(r.url)}</span>
                <span className="search-host">{safeUrl(r.url) ? domainOf(r.url) : 'link not shown'}</span>
                {r.snippet && <span className="search-snippet">{r.snippet}</span>}
              </ExternalLink>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

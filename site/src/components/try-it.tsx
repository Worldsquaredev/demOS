'use client';

import { useMemo, useState } from 'react';
import { RotateCcw, Trash2 } from './icons';
import {
  FIXTURE, FIXTURE_TOTAL, OPTIONS, demoBallots, label, rankedAccount, runDemo,
  type OptionId, type Vote,
} from '../lib/demo';

/**
 * "Try it now": cast one vote alongside 23 example ballots and compare two
 * counting methods. Runs entirely in the browser on the shared decision
 * engine (demos/lib/core/decisions, the module the apps use). Nothing is
 * saved or sent anywhere, and the example ballots are illustrative.
 */

const votesWord = (n: number) => `${n} vote${n === 1 ? '' : 's'}`;

function ChoiceGroup({ legend, value, onChange, exclude, allowNone }: {
  legend: string; value: string; onChange: (id: string) => void;
  /** Already chosen at another rank: shown, but not selectable. */
  exclude?: string; allowNone?: boolean;
}) {
  const choices: Array<{ id: string; label: string }> = [
    ...OPTIONS.map((o) => ({ id: o.id as string, label: o.label })),
    ...(allowNone ? [{ id: '', label: 'No second choice' }] : []),
  ];
  return (
    <fieldset className="try-fieldset">
      <legend className="try-legend">{legend}</legend>
      <div role="radiogroup" aria-label={legend} className="chip-row">
        {choices.map((o) => {
          const excluded = !!o.id && o.id === exclude;
          return (
            <button
              key={o.id || 'none'}
              type="button"
              role="radio"
              aria-checked={value === o.id}
              disabled={excluded}
              title={excluded ? 'Already your first choice' : undefined}
              onClick={() => onChange(o.id)}
              className={`chip chip-btn${value === o.id ? ' chip-checked' : ''}`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function ResultBar({ text, count, total, note }: { text: string; count: number; total: number; note?: string }) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <div className="rb">
      <div className="rb-head">
        <span className="rb-label">{text}{note ? <span className="badge">{note}</span> : null}</span>
        <span className="rb-count">{votesWord(count)}</span>
      </div>
      <div className="rb-track" role="img" aria-label={`${text}: ${votesWord(count)}`}>
        <div className="rb-fill anim-grow-x" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function TryItDemo() {
  const [counts, setCounts] = useState<number[]>(FIXTURE.map((g) => g.n));
  const [first, setFirst] = useState<OptionId | ''>('');
  const [second, setSecond] = useState<OptionId | ''>('');
  const [mine, setMine] = useState<Vote | null>(null);

  const examples = counts.reduce((a, n) => a + n, 0);
  const ballots = useMemo(() => demoBallots(counts, mine), [counts, mine]);
  const result = useMemo(() => runDemo(ballots), [ballots]);
  const rounds = useMemo(() => rankedAccount(ballots, result.ranked), [ballots, result]);
  const eliminated = new Set(rounds.map((r) => r.eliminated).filter(Boolean) as string[]);
  const pending = !!first && (!mine || mine.first !== first || mine.second !== second);

  const cast = () => { if (first) setMine({ first, second }); };
  const removeMine = () => { setMine(null); setFirst(''); setSecond(''); };
  const removeOne = (i: number) => setCounts((c) => c.map((n, k) => (k === i && n > 0 ? n - 1 : n)));

  const winnerP = result.plurality.winners[0];
  const winnerR = result.ranked.winners[0];
  const comparison =
    result.comparison === 'empty' ? { title: 'No ballots to count.', text: 'Cast a vote or restore the example ballots.' }
    : result.comparison === 'different' ? { title: 'Same voters. Same preferences. Different outcomes.', text: 'The way your group makes decisions can influence what it decides.' }
    : result.comparison === 'same' ? { title: 'Both methods produced the same winner.', text: 'Try changing your preferences to see how each method responds.' }
    : {
      title: !winnerP && !winnerR ? 'Neither method produced a winner.' : !winnerP ? 'Plurality voting produced no winner.' : 'Ranked-choice voting produced no winner.',
      text: 'A tie is reported as a tie. The explanations below say what happened under each method.',
    };

  return (
    <div className="card-elevated try-demo">
      <div className="try-head">
        <div className="chip-row">
          <span className="badge badge-info">Runs in your browser · nothing is saved</span>
          <span className="badge">Example ballots</span>
        </div>
        <h3 className="try-title">How should we use our $18,000 surplus?</h3>
        <p className="muted try-sub">
          Imagine you’re one of 24 members of a worker-owned cooperative. Business has been good this year, and
          your cooperative has $18,000 left over. Your fellow members have proposed three ways to use it.
        </p>
        <ul className="try-options">
          {OPTIONS.map((o) => <li key={o.id}><strong>{o.label}</strong> <span className="muted">{o.detail}</span></li>)}
        </ul>
      </div>

      <div className="try-grid">
        <div className="try-left">
          <p className="try-prompt">
            {examples === FIXTURE_TOTAL
              ? '23 of your fellow members have already voted. How would you vote?'
              : `${examples} example ballot${examples === 1 ? ' is' : 's are'} in the count. How would you vote?`}
          </p>
          <ChoiceGroup
            legend="Your first choice"
            value={first}
            onChange={(id) => { setFirst(id as OptionId); if (id === second) setSecond(''); }}
          />
          <ChoiceGroup
            legend="Your second choice (optional)"
            value={second}
            onChange={(id) => setSecond(id as OptionId | '')}
            exclude={first || undefined}
            allowNone
          />
          <div className="chip-row">
            <button type="button" className="btn btn-brand" onClick={cast} disabled={!first || !pending}>
              {mine ? 'Change my vote' : 'Cast my vote'}
            </button>
            {mine && (
              <button type="button" className="btn btn-outline" onClick={removeMine}>
                <Trash2 size={16} /> Remove my vote
              </button>
            )}
          </div>
          <p className="muted try-status" role="status" aria-live="polite">
            {mine
              ? `Your vote is counted: ${label(mine.first)}${mine.second ? `, then ${label(mine.second)}` : ', with no second choice'}. ${votesWord(ballots.length)} in all.`
              : `${votesWord(ballots.length)} counted so far. Yours is not one of them yet.`}
          </p>

          <details className="qa try-examples">
            <summary>The example ballots ({examples})</summary>
            <p className="muted">These ballots are made up for this example. Remove some to see how the count responds.</p>
            <ul className="try-example-list">
              {FIXTURE.map((g, i) => (
                <li key={`${g.first}${g.second}`}>
                  <span><strong>{counts[i]}</strong> × {label(g.first)}, then {label(g.second)}</span>
                  <button
                    type="button" className="btn btn-ghost btn-sm" disabled={counts[i] === 0}
                    onClick={() => removeOne(i)}
                    aria-label={`Remove one example ballot: ${label(g.first)}, then ${label(g.second)}`}
                  >
                    Remove one
                  </button>
                </li>
              ))}
            </ul>
            <div className="chip-row">
              <button type="button" className="btn btn-outline" onClick={() => setCounts(FIXTURE.map(() => 0))} disabled={examples === 0}>
                <Trash2 size={16} /> Clear example ballots
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setCounts(FIXTURE.map((g) => g.n))} disabled={examples === FIXTURE_TOTAL}>
                <RotateCcw size={16} /> Restore the 23 example ballots
              </button>
            </div>
          </details>
        </div>

        <div>
          <div className="try-results">
            <section aria-label="Plurality voting" className="card try-method">
              <h4>Plurality voting</h4>
              <p className="muted try-def">The option with the most first-choice votes wins.</p>
              <div className="rb-list">
                {result.plurality.results.map((c) => (
                  <ResultBar
                    key={c.candidateId} text={label(c.candidateId)} count={c.votes} total={ballots.length}
                    note={c.isWinner ? 'Wins under this method' : undefined}
                  />
                ))}
              </div>
              <p className="muted try-expl">{result.pluralityText}</p>
            </section>
            <section aria-label="Ranked-choice voting" className="card try-method">
              <h4>Ranked-choice voting</h4>
              <p className="muted try-def">
                If no option receives a majority, the option with the fewest votes is eliminated. Those votes move to
                each voter’s next available preference. This continues until an option receives a majority or only
                one remains.
              </p>
              <div className="rb-list">
                {result.ranked.results.map((c) => (
                  <ResultBar
                    key={c.candidateId} text={label(c.candidateId)} count={c.votes} total={ballots.length}
                    note={c.isWinner ? 'Wins under this method' : eliminated.has(c.candidateId) ? 'Eliminated' : undefined}
                  />
                ))}
              </div>
              <p className="muted try-expl">{result.rankedText}</p>
            </section>
          </div>

          <div className="try-compare" role="status" aria-live="polite">
            <p className="try-compare-title">{comparison.title}</p>
            <p className="muted">{comparison.text}</p>
          </div>

          <details className="qa">
            <summary>How were these results calculated?</summary>
            <p className="muted">
              <strong>Plurality voting</strong> counts first choices only: {result.plurality.results.map((c) => `${label(c.candidateId)} ${c.votes}`).join(', ')}.
              {result.plurality.tied && ballots.length > 0 ? ' The leaders are tied, so no winner is declared.' : ''}
            </p>
            {rounds.length === 0 ? (
              <p className="muted"><strong>Ranked-choice voting</strong> has no ballots to count.</p>
            ) : (
              <ol className="try-rounds">
                {rounds.map((r) => (
                  <li key={r.round}>
                    <p>
                      <strong>Round {r.round}.</strong> {votesWord(r.continuing)} still counting. A majority is {Math.floor(r.continuing / 2) + 1}.
                    </p>
                    <ul>
                      {r.tallies.filter((t) => !t.eliminatedEarlier).map((t) => (
                        <li key={t.id}>{label(t.id)}: {t.votes}</li>
                      ))}
                    </ul>
                    {r.winner && <p>{label(r.winner)} has a majority and wins.</p>}
                    {r.eliminated && (
                      <p>
                        No option has a majority. {r.tieBroken
                          ? `Two options are tied for last place. The tie is broken by a fixed rule, so every device counts the same way: the option whose internal ID sorts last is eliminated. Here that is ${label(r.eliminated)}.`
                          : `${label(r.eliminated)} has the fewest votes and is eliminated.`}
                        {' '}
                        {r.transfers.length > 0
                          ? `Its ballots move to their next choice: ${r.transfers.map((t) => `${t.votes} to ${label(t.to)}`).join(', ')}.`
                          : 'None of its ballots has another choice still in the count.'}
                        {r.exhausted > 0 ? ` ${votesWord(r.exhausted).replace('vote', 'ballot')} with no remaining choice stop${r.exhausted === 1 ? 's' : ''} counting.` : ''}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {rounds.length > 0 && !winnerR && <p className="muted">No option reached a majority of the ballots still counting, so ranked-choice voting declares no winner.</p>}
            <p className="muted">Final ranked-choice tally: {result.ranked.results.map((c) => `${label(c.candidateId)} ${c.votes}`).join(', ')}.</p>
          </details>
        </div>
      </div>
    </div>
  );
}
